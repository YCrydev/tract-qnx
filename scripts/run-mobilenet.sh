#!/bin/bash
# Classify a picture with MobileNetV2 on QNX 8.0 in QEMU, then time it.
# usage: scripts/run-mobilenet.sh [extra benchmark args...]
set -euo pipefail
cd "$(dirname "$0")/.."
scripts/fetch-model.sh >/dev/null
BENCH_FILES="models/mobilenetv2-7.onnx models/synset.txt assets/grace_hopper_224.ppm" \
  scripts/run-qemu.sh --model /proc/boot/mobilenetv2-7.onnx \
  --image /proc/boot/grace_hopper_224.ppm --labels /proc/boot/synset.txt \
  --iters "${ITERS:-500}" --warmup 50 --mlock --fifo 50 "$@"
