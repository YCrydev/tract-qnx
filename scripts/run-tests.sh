#!/bin/bash
# Run tract's own unit tests on QNX 8.0 in QEMU.
# Build the test programs first with scripts/build-tests.sh.
# The image gets a RAM disk for /tmp, because the tests create directories
# and symlinks there.
# usage: scripts/run-tests.sh [path to tract checkout]
set -euo pipefail
cd "$(dirname "$0")/.."
src="${1:-$HOME/tract-src}"
# ARCH=aarch64 runs the ARM build (fully emulated, so allow hours: set QEMU_TIMEOUT).
case "${ARCH:-x86_64}" in x86_64) triple=x86_64-pc-qnx ;; aarch64) triple=aarch64-unknown-qnx ;; *) echo "unknown ARCH" >&2; exit 2 ;; esac
stage=target/qnx-tests; rm -rf "$stage"; mkdir -p "$stage"
run=""
for c in data linalg core hir nnef onnx_opl onnx; do
  bin=$(find "$src/target/$triple/release" -type f -name "tract_${c}-*" ! -name "*.d" -perm -u+x | head -1)
  [ -n "$bin" ] || { echo "no test program for tract_$c" >&2; exit 1; }
  cp "$bin" "$stage/test_tract_$c"
  run+="    display_msg \"== tract_$c\"
    test_tract_$c --format terse
"
done
export EXEC_FILES="$(echo $stage/test_tract_*)"
# The tests need a real /tmp with directories, and one of them reads a model
# file by its source-tree path. Both live on a RAM disk.
data="$src/onnx/test_cases/linear_regressor/model.onnx"
export IFS_EXTRA="devb-ram
libcam.so.2
io-blk.so
cam-disk.so
fs-qnx6.so
mkqnx6fs
mount
slogger2
[type=link] mkdir=toybox
[type=link] cp=toybox
[perms=0444] lr_model.onnx=$data"
export RUN_SCRIPT="    slogger2
    waitfor /dev/slog2 5
    devb-ram ram capacity=131072 mem name=sysram &
    waitfor /dev/hd0 10
    mkqnx6fs -q /dev/hd0
    mount -t qnx6 -o sync=none /dev/hd0 /ramdisk
    mkdir -p /ramdisk/tmp /ramdisk$(dirname "$data")
    cp /proc/boot/lr_model.onnx /ramdisk$data
    procmgr_symlink /ramdisk/tmp /tmp
    procmgr_symlink /ramdisk/home /home
    TMPDIR=/ramdisk/tmp
$run"
QEMU_MEM="${QEMU_MEM:-4G}" QEMU_TIMEOUT="${QEMU_TIMEOUT:-3000}" scripts/run-qemu.sh
