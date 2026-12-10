#!/bin/bash
# Boot QNX 8.0 x86-64 in QEMU and run the benchmark inside it.
# Needs: source ~/qnx800/qnxsdp-env.sh, scripts/build-qnx.sh x86_64 already run,
# and qemu-system-x86_64 (KVM is used when /dev/kvm is writable).
# usage: scripts/run-qemu.sh [benchmark args...]
#   e.g. scripts/run-qemu.sh --iters 10000 --warmup 1000 --mlock --fifo 50
# Extra files for the target go in BENCH_FILES (space separated); each one
# appears on QNX as /proc/boot/<file name>. EXEC_FILES does the same for
# programs; RUN_SCRIPT replaces the commands run after boot.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${QNX_TARGET:?QNX SDP environment not loaded: source qnxsdp-env.sh first}"
# ARCH=aarch64 boots the ARM build on QEMU's "virt" machine instead (emulated,
# so much slower than x86-64 with KVM).
arch="${ARCH:-x86_64}"
case "$arch" in
  x86_64) triple=x86_64-pc-qnx; tmpl=qemu/bench.build.in ;;
  aarch64) triple=aarch64-unknown-qnx; tmpl=qemu/bench-aarch64.build.in ;;
  *) echo "unknown ARCH $arch" >&2; exit 2 ;;
esac
bin="$PWD/target/$triple/release/tract-qnx-bench"
[ -x "$bin" ] || { echo "missing $bin: run scripts/build-qnx.sh $arch" >&2; exit 1; }
args="${*:---iters 10000 --warmup 1000 --mlock --fifo 50}"
out=target/qemu; mkdir -p "$out"
# RUN_SCRIPT replaces the default command list (one QNX command per line).
run="${RUN_SCRIPT:-    display_msg \"tract-qnx: QNX 8.0 is up, starting benchmark\"
    tract-qnx-bench $args}"
shopt -u patsub_replacement 2>/dev/null || true   # keep "&" literal in the replacement
build=$(<"$tmpl")
build=${build//@BENCH_BIN@/$bin}
build=${build//@RUN@/$run}
printf '%s\n' "$build" > "$out/bench.build"
printf '%s\n' "${IFS_EXTRA:-}" >> "$out/bench.build"   # extra mkifs lines, verbatim
for f in ${EXEC_FILES:-}; do
  echo "[perms=0555] $(basename "$f")=$(realpath "$f")" >> "$out/bench.build"
done
for f in ${BENCH_FILES:-}; do
  echo "[perms=0444] $(basename "$f")=$(realpath "$f")" >> "$out/bench.build"
done
mkifs "$out/bench.build" "$out/ifs.bin"
log="$out/serial.log"; : > "$log"
if [ "$arch" = aarch64 ]; then
  qemu-system-aarch64 -machine virt-4.2 -cpu cortex-a57 -smp "${QEMU_SMP:-2}" -m "${QEMU_MEM:-1G}" \
    -kernel "$out/ifs.bin" -display none -monitor none -serial "file:$log" \
    -object rng-random,filename=/dev/urandom,id=rng0 -device virtio-rng-device,rng=rng0 &
else
  if [ -w /dev/kvm ]; then cpu=(-enable-kvm -cpu host); else cpu=(-cpu max); echo "note: no KVM, timings will be slow" >&2; fi
  qemu-system-x86_64 "${cpu[@]}" -smp "${QEMU_SMP:-2}" -m "${QEMU_MEM:-1G}" \
    -kernel "$out/ifs.bin" -display none -monitor none -serial "file:$log" &
fi
qpid=$!
trap 'kill $qpid 2>/dev/null || true' EXIT
for _ in $(seq "${QEMU_TIMEOUT:-180}"); do
  grep -q TRACT_QNX_DONE "$log" && break
  kill -0 $qpid 2>/dev/null || break
  sleep 1
done
cat "$log"
grep -q TRACT_QNX_DONE "$log" || { echo "benchmark did not finish (see $log)" >&2; exit 1; }
