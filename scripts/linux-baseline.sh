#!/bin/bash
# Build the benchmark natively on a Linux machine (for example Raspberry Pi OS
# on the same board that later runs QNX) and time MobileNetV2 with the same
# arguments scripts/run-mobilenet.sh uses on QNX.
# usage: scripts/linux-baseline.sh [extra benchmark args...]
set -euo pipefail
cd "$(dirname "$0")/.."
if ! command -v cargo >/dev/null; then
  [ -f ~/.cargo/env ] || curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs |
    sh -s -- -y --profile minimal --default-toolchain none
  . ~/.cargo/env
fi
scripts/fetch-model.sh >/dev/null
cargo build --release -p tract-qnx-bench --bin tract-qnx-bench
bin=$(pwd)/target/release/tract-qnx-bench
echo "== $(tr -d '\0' </proc/device-tree/model 2>/dev/null || uname -m), $(uname -sr)"
# Real-time priority and mlock need root on Linux.
sudo "$bin" --model models/mobilenetv2-7.onnx \
  --image assets/grace_hopper_224.ppm --labels models/synset.txt \
  --iters "${ITERS:-500}" --warmup 50 --mlock --fifo 50 "$@"
