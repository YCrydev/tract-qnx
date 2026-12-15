# tract-qnx

Port of [tract](https://github.com/sonos/tract), Sonos' pure-Rust neural-network
inference engine, to **QNX 8.0**, with a latency and jitter benchmark for
running inference under real-time scheduling.

Upstream: https://github.com/sonos/tract (pinned to `tract-onnx 0.23.11`).
This repository holds only the porting layer; tract itself is pulled from
crates.io.

Demo video (2:57): https://youtu.be/GimyEt6OIn0 ·
Tutorial site: https://ycrydev.github.io/tract-qnx/

[![The Raspberry Pi 5 that runs QNX 8.0 and tract in this project, filmed on a phone](docs/assets/pi5-boot.jpg)](https://youtu.be/GimyEt6OIn0)

*A frame from the demo video: the Raspberry Pi 5 that ran everything in the
"On real hardware" section below.*

## Where to look

| What to check | In the video | In this repository |
|---|---|---|
| It runs on QNX 8.0 on a real board | 0:16 | [`results/probe-qnx-rpi5.log`](results/probe-qnx-rpi5.log), [`scripts/build-rpi5-image.sh`](scripts/build-rpi5-image.sh) |
| The boot fault found by blinking the LED | 0:36 | [`patches/bsp-rpi5-startup-led-stages.patch`](patches/bsp-rpi5-startup-led-stages.patch), [tutorial step 7](docs/tutorial/07-hardware.html) |
| MobileNetV2 gives the right answer on the board | 0:46 | [`results/mobilenet-qnx-rpi5.log`](results/mobilenet-qnx-rpi5.log) |
| `/dev/tract` and the priority-inheritance control (0 against 501 of 5,000 late) | 1:04 | [`bench/c/resmgr.c`](bench/c/resmgr.c), [`results/service-control-qnx-rpi5-1.log`](results/service-control-qnx-rpi5-1.log) (also `-2`, `-3`) |
| The service gives up its privileges | 1:34 | [`results/service-abilities-qnx-rpi5.log`](results/service-abilities-qnx-rpi5.log) |
| `tractd` confined by a QNX security policy on the board | 1:46 | [`secpol/tractd.secpol`](secpol/tractd.secpol), [`results/service-secpol-qnx-rpi5.log`](results/service-secpol-qnx-rpi5.log) |
| `tractd` restarted by SLM after a kill, on the board | 1:53 | [`rpi5/tractd.slm.xml`](rpi5/tractd.slm.xml), [`results/service-slm-qnx-rpi5.log`](results/service-slm-qnx-rpi5.log) |
| tract's own tests pass on the board (5,355 pass, 0 fail) | 2:01 | [`results/tract-tests-qnx-rpi5.log`](results/tract-tests-qnx-rpi5.log), [`scripts/run-tests.sh`](scripts/run-tests.sh) |
| What went upstream | 2:18 | [What needed porting](#what-needed-porting) |
| Every tutorial step in one command | | [`scripts/check-tutorial.sh`](scripts/check-tutorial.sh) |

### Check the numbers without QNX

No QNX licence, no build, only Python 3:

```sh
git clone https://github.com/YCrydev/tract-qnx && cd tract-qnx
python3 scripts/verify-results.py
```

It reads the raw logs in `results/` and recomputes the figures this page
states: the test totals on the Raspberry Pi 5 and both QEMU targets (it adds up
every `test result:` line), the MobileNetV2 answer on QNX against Linux on the
same board, the late requests and worst round trips in all three runs of the
priority-inheritance control, the abilities `tractd` gives up, the allowed and
refused cases under the security policy, the five restarts by SLM, and the
pole demo's command rate. It exits non-zero if any of them disagrees.

## Status

| Step | x86_64 (`x86_64-pc-qnx`) | aarch64 (`aarch64-unknown-qnx`) |
|---|---|---|
| Whole tree type-checks (`scripts/check-nosdk.sh`) | yes | yes |
| Builds and links with `qcc` from QNX SDP 8.0 | yes | yes |
| Benchmark runs on QNX 8.0 in QEMU (`scripts/run-qemu.sh`) | yes | yes (`ARCH=aarch64`, emulated CPU) |
| MobileNetV2 output matches the Linux host | yes | yes, served by `/dev/tract` (74.4% military uniform) |
| `/dev/tract` service and pole-balancing demo | yes | yes (`ARCH=aarch64 scripts/run-balance.sh`) |
| tract's own unit tests on QNX (`scripts/run-tests.sh`) | 5,809 pass, 0 fail, 7 ignored upstream | 5,355 pass, 0 fail, 6 ignored upstream (`ARCH=aarch64`, emulated CPU; the ARM build has fewer processor-specific kernel tests) |
| Runs on real hardware | not tried | yes, Raspberry Pi 5 with QNX 8.0: MobileNetV2, `/dev/tract` with its inheritance control, the pole demo, and tract's unit tests (5,355 pass, 0 fail) ([results](#on-real-hardware-raspberry-pi-5)) |

## Where QNX is used

| QNX feature | What it does here | Files |
|---|---|---|
| Resource manager (`resmgr_attach`, `dispatch_create`, `iofunc_func_init`) | serves the model as `/dev/tract` and `/dev/tract-info`, so any process runs inference with `open`, `write`, `read` | `bench/c/resmgr.c`, `bench/src/bin/tractd.rs`, client `bench/src/bin/tract-client.rs` |
| Priority inheritance over message passing, and its control `ChannelCreate(_NTO_CHF_FIXED_PRIORITY)` | the server answers at the client's priority; the fixed-priority channel shows what happens without it (0 against 501 of 5,000 requests late) | `bench/c/resmgr.c`, `ITERS=2000 scripts/run-service.sh priority`, `results/service-control-qnx-*.log` |
| `procmgr_ability` | once `/dev/tract` is registered, `tractd` denies and locks the root abilities it no longer needs (pathspace, spawn, fork, setuid, setgid, reboot, interrupt, io), then checks that registering another name is refused | `bench/c/resmgr.c`, `results/service-abilities-qnx-x86_64.log` |
| Security policy (`secpolcompile`, `secpolpush`, `on -T`) | on the Raspberry Pi 5, `tractd` runs in its own type, `tractd_t`, which may register `/dev/tract` and `/dev/tract-info` and nothing else. A client in a type the policy allows gets answers; a client in a type it does not is refused | [`secpol/tractd.secpol`](secpol/tractd.secpol), [`rpi5/secpol-demo.sh`](rpi5/secpol-demo.sh), [`results/service-secpol-qnx-rpi5.log`](results/service-secpol-qnx-rpi5.log) |
| System Launch and Monitor (`slm`) | on the Raspberry Pi 5, SLM starts `tractd` in its security type and starts it again when it dies: killed five times, `/dev/tract` answered again within 13 to 16 ms each time | [`rpi5/tractd.slm.xml`](rpi5/tractd.slm.xml), [`rpi5/slm-demo.sh`](rpi5/slm-demo.sh), [`results/service-slm-qnx-rpi5.log`](results/service-slm-qnx-rpi5.log) |
| `mlockall` and `SCHED_FIFO` | memory locked and real-time priority for the inference thread and the pole controller | `bench/src/lib.rs`, `bench/src/main.rs`, `bench/src/bin/balance.rs` |
| `qcc` toolchain and the `x86_64-pc-qnx` / `aarch64-unknown-qnx` Rust targets | builds tract and its SIMD kernels for QNX 8.0 | `scripts/build-qnx.sh`, `rust-toolchain.toml`, `patches/inventory-0.3.25-qnx.patch`, `patches/memmap2-0.9.12-qnx.patch` |
| `mkifs` boot images | QEMU images that boot QNX 8.0 and run the benchmark, the service and tract's tests | `qemu/bench.build.in`, `qemu/bench-aarch64.build.in`, `scripts/run-qemu.sh`, `scripts/run-tests.sh` |
| Raspberry Pi 5 BSP | self-running boot image built from QNX's BSP; startup code patched to flash the status light at each boot stage | `scripts/build-rpi5-image.sh`, `rpi5/run-tract.sh`, `rpi5/blink.sh`, `patches/bsp-rpi5-startup-led-stages.patch` |

Output from QNX 8.0 itself is in `results/`: the QEMU guests and a real
Raspberry Pi 5 ([results](#on-real-hardware-raspberry-pi-5)).

## What needed porting

| Crate | Problem on QNX 8.0 | Fix |
|---|---|---|
| `memmap2 0.9.12` | calls `madvise()` and `MADV_*`, which QNX does not have | use `posix_madvise()` / `POSIX_MADV_*` ([patch](patches/memmap2-0.9.12-qnx.patch)); the same fix is open upstream as [RazrFalcon/memmap2-rs#182](https://github.com/RazrFalcon/memmap2-rs/pull/182) |
| `inventory 0.3.25` | registers tract's kernels before `main`, but only for `target_os = "nto"`; on the renamed `qnx` target nothing is registered and tract fails at run time with no matmul kernel | add `target_os = "qnx"` ([patch](patches/inventory-0.3.25-qnx.patch)); sent upstream as [dtolnay/inventory#94](https://github.com/dtolnay/inventory/pull/94) |
| `tract-linalg 0.23.11` | build script assembles SIMD kernels with the C compiler | works unchanged once `qcc` and `nto<arch>-ar` are on `PATH` |

The patched crates live in `third_party/` and are wired in through
`[patch.crates-io]` in `Cargo.toml`.

Sent upstream (all open, none reviewed yet):

- [qnx-ports/build-files#381](https://github.com/qnx-ports/build-files/pull/381): adds tract to the QNX ports collection.
- [sonos/tract#3850](https://github.com/sonos/tract/issues/3850): reports the port and the silent missing-kernels failure to the tract maintainers.
- [dtolnay/inventory#94](https://github.com/dtolnay/inventory/pull/94): the one-line `inventory` fix. Another hackathon project, [Iceport](https://github.com/GelidGeorge/qnx-iceport#the-patches) (iceoryx2 on QNX 8.0), already applies it and credits this pull request: without it their test executables ran 0 tests on QNX.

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

The guest pays for two layers of virtualization, so this shows that the
port works, not how fast QNX is. This repository reports timings on QNX
only and does not compare speed with other systems. Site with tutorial and full results:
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
ITERS=2000 scripts/run-service.sh priority   # who gets served first when the CPUs are busy
```

`tractd` (`bench/src/bin/tractd.rs` plus the C shim `bench/c/resmgr.c`)
registers `/dev/tract` and `/dev/tract-info`. A client writes one input tensor
as raw f32 and reads the output tensor back; `cat /dev/tract-info` shows
request counts, timings and the priority requests were served at.

Requests are QNX messages, so the server thread inherits each client's
priority. With four busy threads on both CPUs, 2,000 requests per client,
median of three runs:

| Client | Server ran at | Round trip p50 | p99 | worst |
|---|---|---|---|---|
| default priority (10) | priority 10 | 13,000 us | 21,022 us | 22,063 us |
| `SCHED_FIFO` priority 50 | priority 50 | 22.0 us | 125 us | 308 us |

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
The tutorial command uses 2,000 requests for each opening client run. The
periodic comparison still runs 5,000 requests per channel. See the
[recorded guest output](results/service-control-qnx-x86_64-1.log).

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
per picture on the QNX guest: 85.2 ms (single thread, 300 runs, two layers
of virtualization).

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

## On real hardware: Raspberry Pi 5

Everything above was measured in QEMU. On 11 December 2026 the same AArch64
binaries ran on a Raspberry Pi 5 Model B rev 1.1 (8 GB, Cortex-A76 at
2.4 GHz) under QNX 8.0 (BSP build 738), with the boot image loaded into RAM.

**MobileNetV2**, 500 inferences after 50 warm-up, memory locked,
`SCHED_FIFO` 50, milliseconds:

| Raspberry Pi 5 | top-1 | min | p50 | p99 | max | stddev |
|---|---|---|---|---|---|---|
| QNX 8.0 | 74.4% military uniform | 62.76 | 67.15 | 70.66 | 71.23 | 1.82 |

The Linux build of the same program, run on the same board under Raspberry
Pi OS, gives the same top-5 classes with the same scores. Things tried on
the board that did not lower the median:

- CPU detection: tract has no special kernels for the Cortex-A76, so it
  uses its generic ARM ones.
- Core clock: a dependency-chain loop gives a time consistent with 2.4 GHz.
- QNX allocator settings (`MALLOC_MEMORY_HOLD`, arena size and cache): no change.
- tract's cache-size override (`TRACT_LLC_BYTES`): no change.
- Keeping and reusing large buffers instead of freeing them: median got
  worse (75.5 ms), jitter got better (stddev 0.85 ms).
- Overheating: 73 C under load, below the point where the Pi slows itself.

Repeat runs later in the session gave medians of 69 to 71 ms.
`bench/src/bin/probe.rs`, which contains no tract code, measured 3.4 GiB/s
for `memcpy` and 4.5 GiB/s for `memset` (`results/probe-qnx-rpi5.log`).
Whether memory speed is what limits this model is an open question.

**On more than one core.** tract can split its matrix multiplies over several
threads. Built with `--features multithread` and run with `--threads N`
([`rpi5/threads-demo.sh`](rpi5/threads-demo.sh)), three runs of 300 pictures per
setting, interleaved, `SCHED_FIFO` 50
([`results/threads-qnx-rpi5.log`](results/threads-qnx-rpi5.log)):

| Threads | Median per picture, three runs (ms) | Middle run |
|---|---|---|
| 1 | 70.5, 69.6, 70.8 | 70.5 |
| 2 | 56.2, 56.5, 56.8 | 56.5 |
| 3 | 50.5, 53.4, 53.0 | 53.0 |
| 4 | 51.6, 53.9, 53.1 | 53.1 |

The answer is the same in every run (military uniform, 74.4%). Three cores take
25% off the time and the fourth adds nothing. Only the matrix multiplies are
split; the rest of the model still runs on one core. This is the benchmark
program only: `tractd` stays on one thread, because worker threads would not
inherit the priority of the client.

**Pole demo through `/dev/tract`**, 10 seconds per case, one command every 2 ms:

| Controller | Commands per second | Answer time p99 | Largest tilt | Result |
|---|---|---|---|---|
| default priority, CPUs idle | 500 | 42.7 us | 1.1 degrees | balanced |
| default priority, 4 busy threads | 237 | 8,000 us | 9.3 degrees | balanced, badly degraded |
| `SCHED_FIFO` 50, 4 busy threads | 500 | 28.2 us | 1.1 degrees | balanced |

On the four-core Pi the default-priority controller loses more than half its
commands but does not drop the pole, unlike on the two-CPU QEMU guest. With
`SCHED_FIFO` 50, `/dev/tract-info` shows the server answering at priority 50
and the loop is as good as on an idle machine.

**The pole falls without priority inheritance.** The controller always runs at
`SCHED_FIFO` 50; four threads at `SCHED_FIFO` 30 hold all four cores. Only the
server's channel differs: one inherits the client's priority, the other stays at
priority 10. Ten seconds per run, three runs per row
([`rpi5/pole-demo.sh`](rpi5/pole-demo.sh)):

| Load, busy time | Channel | Longest wait for an answer | Result |
|---|---|---|---|
| 45 of every 50 ms | inherits | 0.11 ms | balanced in 3 of 3 runs, 1.1 degrees |
| 45 of every 50 ms | fixed priority | 44.7 ms | fell in 3 of 3 runs, after 0.10 to 0.16 s |
| 8 of every 10 ms | inherits | 0.10 ms | balanced in 3 of 3 runs, 1.2 degrees |
| 8 of every 10 ms | fixed priority | 7.9 ms | balanced in 3 of 3 runs, 4.4 degrees |

So the lighter load makes the loop worse but does not drop the pole; the heavy
one does. Logs: [`pole-inheritance-qnx-rpi5.log`](results/pole-inheritance-qnx-rpi5.log),
[`pole-inheritance-light-qnx-rpi5.log`](results/pole-inheritance-light-qnx-rpi5.log).
The opening scene of the website replays run 1 of the heavy load.

**MobileNetV2 behind `/dev/tract`**: 20 requests, same answer, round trip
p50 69.3 ms.

**Priority inheritance and its control.** Same test as in QEMU, with the
load on all four cores: four threads at `SCHED_FIFO` 30, busy 8 ms of every
10 ms, between the server (10) and the client (50). One request per
millisecond, three runs of 5,000 requests:

| Channel | Server ran at | Requests over 1 ms | p99 | worst |
|---|---|---|---|---|
| inherits the client's priority | priority 50 | 0 of 5,000 in every run | 62 to 64 us | 195 to 243 us |
| fixed priority (control) | priority 10 | 501 of 5,000 in every run | 7.4 to 8.0 ms | 7.4 to 8.2 ms |

With the load on only two of the four cores, as in the QEMU script, neither
channel is late: the fixed-priority server finds a free core. With four
default-priority busy threads, a default-priority client gets a 4.0 ms median
round trip and a `SCHED_FIFO` 50 client 26.6 us.

**Under a QNX security policy.** [`secpol/tractd.secpol`](secpol/tractd.secpol)
gives `tractd` its own type. Compiled with `secpolcompile`, pushed into the
running kernel with `secpolpush`, and `tractd` started with `on -T tractd_t`
([`rpi5/secpol-demo.sh`](rpi5/secpol-demo.sh),
[`results/service-secpol-qnx-rpi5.log`](results/service-secpol-qnx-rpi5.log)):

| Who | Asks for | Result |
|---|---|---|
| `tractd` in `tractd_t` | `/dev/tract`, `/dev/tract-info`, locked memory | serves; `pidin` shows the type `tractd_t` |
| client in `tract_client_t` | connect to `/dev/tract` | 5,000 answers |
| client in `tract_denied_t` | connect to `/dev/tract` | refused, "Operation not permitted" |
| a second `tractd` in `tractd_t` | `/dev/tract-other`, a name the policy does not list | refused, "Permission denied" |
| a `tractd` in `tract_denied_t` | any name | refused, "Operation not permitted" |
| `SCHED_FIFO` 50 client, load at 30 on all four cores | 5,000 requests, one per millisecond | 0 over 1 ms, so priority inheritance still works through the confined server |

Limits: the policy is pushed after boot, from the RAM disk, on a system that
started without one. It is not built into the boot image. Everything that was
already running keeps the default type; only `tractd` and the test clients are
confined. In QEMU, `scripts/run-protect.sh` repeats the allowed and refused
cases and the restarts below with the policy loaded by the boot script
([`results/service-protect-qnx-x86_64.log`](results/service-protect-qnx-x86_64.log);
tractd was back 33 to 49 ms after each of five kills there).

**Restart on crash.** QNX's System Launch and Monitor starts `tractd` from
[`rpi5/tractd.slm.xml`](rpi5/tractd.slm.xml), in the type `tractd_t`, and
starts it again when it dies. `tractd` was killed with `SIGKILL` five times
([`rpi5/slm-demo.sh`](rpi5/slm-demo.sh),
[`results/service-slm-qnx-rpi5.log`](results/service-slm-qnx-rpi5.log)):

| Kill | `/dev/tract` answering again after | New process |
|---|---|---|
| 1 | 13 ms | new pid, still in `tractd_t` |
| 2 | 14 ms | new pid, still in `tractd_t` |
| 3 | 14 ms | new pid, still in `tractd_t` |
| 4 | 14 ms | new pid, still in `tractd_t` |
| 5 | 16 ms | new pid, still in `tractd_t` |

After each restart a `SCHED_FIFO` 50 client got 2,000 answers at the usual
round trip (p50 26 to 27 us). SLM logged each death ("terminated by uncaught
signal 9").

Limits: the time is measured by a shell loop on the board that polls
`/dev/tract-info`, so it includes the loop's own few milliseconds. The model
is the small synthetic network, which loads at once; a large model takes
longer to load after a restart. What a client sees for a request in flight
at the moment of the kill was not tested. SLM was started by hand after
boot; it is not in the boot image.

**tract's own unit tests** on the board: 5,355 passed, 0 failed, 6 ignored
upstream, the same counts as in the emulated ARM guest
(`results/tract-tests-qnx-rpi5.log`).

Logs: `results/{mobilenet,balance,service,probe}-qnx-rpi5.log`,
`results/service-control-qnx-rpi5-{1,2,3}.log` and
`results/mobilenet-linux-rpi5.log` (the Linux answer for the same picture,
`scripts/linux-baseline.sh`).

**Reproduce it.** `scripts/build-rpi5-image.sh /path/to/bsp` builds one boot
file from QNX's Raspberry Pi 5 BSP with tract, the models and the demos
inside. At power-on it runs MobileNetV2, the pole demo and the inheritance
control, saves the output to `tract-results.txt` on the card, and reports
progress on the board's green light, so no serial cable or network is needed
(`results/auto-run-qnx-rpi5.log` is one such file). Tutorial step 7,
`docs/tutorial/07-hardware.html`, walks through it, including a patch that
makes QNX's startup code flash the light at each stage
(`patches/bsp-rpi5-startup-led-stages.patch`) for boards that show nothing.

**Booting QNX 8.0 on this Pi 5.** The `config.txt` in QNX's Raspberry Pi 5
image sets `kernel_address=0x8000000`, but the first instructions of the
boot image jump to a fixed address near `0x80000`. On this board (bootloader
of 25 September 2026) that gave a black screen and no network. Setting
`kernel_address=0x80000` fixed it. The same holds for QNX's own Quick Start
image with nothing else changed: its boot file (startup address `0x83808`)
started with that one line edited, and its SSH server answered about a
minute after power-on.

## License

MIT for the code in this repository. `third_party/memmap2` keeps its upstream
MIT / Apache-2.0 licenses.
