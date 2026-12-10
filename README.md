# tract-qnx

Port of [tract](https://github.com/sonos/tract), Sonos' pure-Rust neural-network
inference engine, to **QNX 8.0**, with a latency and jitter benchmark for
running inference under real-time scheduling.

Upstream: https://github.com/sonos/tract (pinned to `tract-onnx 0.23.11`).
This repository holds only the porting layer; tract itself is pulled from
crates.io.

## Status

| Step | x86_64 (`x86_64-pc-qnx`) | aarch64 (`aarch64-unknown-qnx`) |
|---|---|---|
| Whole tree type-checks (`scripts/check-nosdk.sh`) | yes | yes |
| Builds and links with `qcc` from QNX SDP 8.0 | yes | yes |
| Benchmark runs on QNX 8.0 in QEMU (`scripts/run-qemu.sh`) | yes | yes (`ARCH=aarch64`, emulated CPU) |
| MobileNetV2 output matches the Linux host | yes | yes, served by `/dev/tract` (74.4% military uniform) |
| `/dev/tract` service and pole-balancing demo | yes | yes (`ARCH=aarch64 scripts/run-balance.sh`) |
| tract's own unit tests on QNX (`scripts/run-tests.sh`) | 5,809 pass, 0 fail, 7 ignored upstream | 5,355 pass, 0 fail, 6 ignored upstream (`ARCH=aarch64`, emulated CPU; the ARM build has fewer processor-specific kernel tests) |

## What needed porting

| Crate | Problem on QNX 8.0 | Fix |
|---|---|---|
| `memmap2 0.9.12` | calls `madvise()` and `MADV_*`, which QNX does not have | use `posix_madvise()` / `POSIX_MADV_*` ([patch](patches/memmap2-0.9.12-qnx.patch)); the same fix is open upstream as [RazrFalcon/memmap2-rs#182](https://github.com/RazrFalcon/memmap2-rs/pull/182) |
| `inventory 0.3.25` | registers tract's kernels before `main`, but only for `target_os = "nto"`; on the renamed `qnx` target nothing is registered and tract fails at run time with no matmul kernel | add `target_os = "qnx"` ([patch](patches/inventory-0.3.25-qnx.patch)); sent upstream as [dtolnay/inventory#94](https://github.com/dtolnay/inventory/pull/94) |
| `tract-linalg 0.23.11` | build script assembles SIMD kernels with the C compiler | works unchanged once `qcc` and `nto<arch>-ar` are on `PATH` |

The patched crates live in `third_party/` and are wired in through
`[patch.crates-io]` in `Cargo.toml`.

Note: current Rust nightlies name the QNX 8.0 targets `x86_64-pc-qnx` and
`aarch64-unknown-qnx` with `target_os = "qnx"`. Older nightlies used
`*-nto-qnx800` and `target_os = "nto"`. The toolchain is pinned in
`rust-toolchain.toml`.

## Build

Toolchain: Rust `nightly-2026-12-01` with `-Zbuild-std`, linking with `qcc`
from QNX SDP 8.0. QNX SDP runs only on Linux or Windows x86-64 hosts.

```
source ~/qnx800/qnxsdp-env.sh
scripts/build-qnx.sh x86_64      # or aarch64
```

## Run on QNX 8.0 in QEMU

```
scripts/run-qemu.sh --iters 10000 --warmup 1000 --mlock --fifo 50
```

This builds a minimal QNX 8.0 x86-64 boot image (`qemu/bench.build.in`) with
`mkifs`, boots it in QEMU (KVM when available) and prints the benchmark output
from the serial port. Rust programs need `/dev/random`, so the image starts
the `random` service.

Results on a Google Cloud `n2-standard-4` VM, QNX 8.0 as a QEMU/KVM guest
(nested virtualization), median of three runs, microseconds:

| System | min | p50 | p99 | p99.9 | max | stddev |
|---|---|---|---|---|---|---|
| QNX 8.0 guest | 12.95 | 13.35 | 46.21 | 73.99 | 225.13 | 6.81 |
| Linux host | 9.21 | 9.51 | 19.36 | 31.86 | 54.72 | 1.96 |

The QNX row pays for two layers of virtualization, so this shows that the
port works, not which system is faster. Site with tutorial and full results:
`docs/`.

## Deadline under load

Four busy threads keep both CPUs of the QNX guest at 100% (`--hog 4`); the
network runs with default scheduling and then with `--fifo 50`. Median of
three runs of 200,000 inferences, 100 us deadline:

| QNX 8.0 guest, CPUs busy | p50 | p99.9 | worst | missed deadline |
|---|---|---|---|---|
| default scheduling | 13.75 us | 7,174 us | 7,369 us | 827 of 200,000 |
| `SCHED_FIFO` priority 50 | 13.44 us | 66 us | 346 us | 28 of 200,000 |

```
scripts/run-qemu.sh --iters 200000 --warmup 1000 --mlock --deadline 100 --hog 4
scripts/run-qemu.sh --iters 200000 --warmup 1000 --mlock --deadline 100 --hog 4 --fifo 50
```

## /dev/tract: inference as a QNX resource manager

```
scripts/run-service.sh            # MobileNetV2 behind /dev/tract, called by a client process
scripts/run-service.sh priority   # who gets served first when the CPUs are busy
```

`tractd` (`bench/src/bin/tractd.rs` plus the C shim `bench/c/resmgr.c`)
registers `/dev/tract` and `/dev/tract-info`. A client writes one input tensor
as raw f32 and reads the output tensor back; `cat /dev/tract-info` shows
request counts, timings and the priority requests were served at.

Requests are QNX messages, so the server thread inherits each client's
priority. With four busy threads on both CPUs, 5,000 requests per client,
median of three runs:

| Client | Server ran at | Round trip p50 | p99 | worst |
|---|---|---|---|---|
| default priority (10) | priority 10 | 13,000 us | 21,032 us | 25,009 us |
| `SCHED_FIFO` priority 50 | priority 50 | 21.9 us | 129 us | 341 us |

**Control: is it really priority inheritance?** The table above compares two
clients at different priorities. The control runs the same server on a channel
created with `_NTO_CHF_FIXED_PRIORITY` (`tractd --fixed-priority`), so the
server thread keeps its own priority 10. The client is at `SCHED_FIFO` 50 and
sends one request every millisecond; the load runs at `SCHED_FIFO` 30, between
the two, busy 8 ms of every 10 ms on both CPUs. Three runs of 5,000 requests:

| Channel | Server ran at | Requests over 1 ms | p99 | worst |
|---|---|---|---|---|
| inherits the client's priority | priority 50 | 0 of 5,000 in every run | 208 to 290 us | 337 to 380 us |
| fixed priority (control) | priority 10 | 501 of 5,000 in every run | 7.2 to 8.0 ms | 7.7 to 8.2 ms |

The channel flag is the only difference. With the load at default priority
instead, the fixed-priority server still has a 21 us median but its worst
answers take 8 to 15 ms, against 0.3 ms with inheritance.
`scripts/run-service.sh priority` runs all of it; raw logs are in
`results/service-control-qnx-x86_64-{1,2,3}.log`.

Limits: one request at a time, one stored result (one client per model).

## Closed loop: balancing a pole through /dev/tract

`scripts/run-balance.sh` runs a control loop on QNX. A cart balances a 3 cm
pole, and every motor command is an answer from a small policy network
([assets/balance-policy.onnx](assets/balance-policy.onnx), trained by
[tools/train-balance-policy.py](tools/train-balance-policy.py)) served by
`tractd`. Three runs of 10 seconds each:

| Controller | Answer time (p50) | Commands per second | Result |
|---|---:|---:|---|
| Default priority, CPUs idle | 150 to 166 µs | 500 | Balanced 10 s, 3 of 3 runs |
| Default priority, CPUs busy | 13 to 14 ms | 71 to 73 | Fell after 0.75 s, 0.29 s, 1.67 s |
| `SCHED_FIFO` 50, CPUs busy | 48 to 65 µs | 500 | Balanced 10 s, 3 of 3 runs |

The network, the server and the load are the same in the last two rows; only
the controller's priority differs. The pole and cart are a physics model
stepped in real time on QNX ([bench/src/bin/balance.rs](bench/src/bin/balance.rs));
the inference, `/dev/tract`, the scheduling and the timings are real. Logs
with full trajectories: `results/balance-qnx-x86_64-*.log`.

## Run a real model: MobileNetV2

```
scripts/run-mobilenet.sh
```

Downloads MobileNetV2 from the ONNX model zoo, packs it into the boot image
with a test photo, and classifies the photo on QNX 8.0:

```
QNX localhost 8.0.0 2026/10/30-09:10:05EDT x86pc x86_64
image:   /proc/boot/grace_hopper_224.ppm
top-5:
   74.4%  [652] n03763968 military uniform
    8.1%  [834] n04350905 suit, suit of clothes
    4.0%  [457] n02883205 bow tie, bow-tie, bowtie
```

The Linux host gives the same five classes with the same scores. Median time
per picture: 85.2 ms on the QNX guest, 40.5 ms on the Linux host (single
thread, 300 runs). The reason for the larger gap on this model is not yet
known.

`--csv -` prints every sample to the serial port; 10,000 samples per system
are in `docs/data/samples.js` and drawn on the site.

On macOS or an ARM machine, use the container in `docker/Dockerfile`
(instructions in the file header).

Without the SDP you can still verify the Rust side of the port:

```
scripts/check-nosdk.sh
```

## Check everything in one go

```
scripts/check-tutorial.sh            # every tutorial step, PASS/FAIL per step (under a minute with KVM)
scripts/check-tutorial.sh --tests    # also build and run tract's own tests
```

## tract's own tests on QNX

tract's unit tests for the seven crates the port uses, cross-compiled for
`x86_64-pc-qnx` and run inside the QNX 8.0 guest:

```
scripts/build-tests.sh     # clone tract v0.23.11, patch, cross-compile the tests
scripts/run-tests.sh       # boot QNX with a RAM disk and run them
```

| Crate | Passed | Failed | Ignored |
|---|---:|---:|---:|
| `tract-data` | 213 | 0 | 0 |
| `tract-linalg` | 5,025 | 0 | 3 |
| `tract-core` | 413 | 0 | 3 |
| `tract-hir` | 70 | 0 | 0 |
| `tract-nnef` | 49 | 0 | 0 |
| `tract-onnx-opl` | 0 | 0 | 1 |
| `tract-onnx` | 39 | 0 | 0 |
| **Total** | **5,809** | **0** | **7** |

The ignored tests are `#[ignore]` in tract's source. Full output:
[results/tract-tests-qnx-x86_64.log](results/tract-tests-qnx-x86_64.log).

The test image differs from the benchmark image in two ways. It mounts a RAM
disk (`devb-ram` + `mkqnx6fs`, mounted with `-o sync=none`) because the tests
create directories and symlinks in `/tmp`, and QNX's default `/dev/shmem`
holds flat files only. And three test-only crates need QNX patches, in
[patches/tests/](patches/tests/): `getrandom 0.3.4`, `rustix 1.1.6`
(`target_os = "nto"` checks) and `wait-timeout 0.2.1` (no `SA_RESTART` on QNX).

## Benchmark

```
tract-qnx-bench [--model m.onnx] [--iters N] [--warmup N] [--fifo PRIO] [--mlock] [--csv out.csv]
```

With no `--model` it runs a built-in 64-256-256-16 MLP (the size of a small
control policy), so nothing needs to be copied to the target. `--fifo` moves
the thread to `SCHED_FIFO` at the given priority and `--mlock` locks memory,
which is how a real-time control loop would run it. Output is min / p50 / p99
/ p99.9 / max latency plus jitter.

## License

MIT for the code in this repository. `third_party/memmap2` keeps its upstream
MIT / Apache-2.0 licenses.
