#!/bin/bash
# Build the benchmark for QNX 8.0. Needs QNX SDP 8.0 on a Linux x86-64 host
# (or inside docker/Dockerfile) with the environment loaded:
#   source ~/qnx800/qnxsdp-env.sh
# usage: scripts/build-qnx.sh [x86_64|aarch64]
set -euo pipefail
cd "$(dirname "$0")/.."
arch="${1:-x86_64}"
case "$arch" in
  x86_64) target=x86_64-pc-qnx ;;
  aarch64) target=aarch64-unknown-qnx ;;
  *) echo "unknown arch $arch" >&2; exit 2 ;;
esac
: "${QNX_HOST:?QNX SDP environment not loaded: source qnxsdp-env.sh first}"
: "${QNX_TARGET:?QNX SDP environment not loaded: source qnxsdp-env.sh first}"
command -v qcc >/dev/null || { echo "qcc not on PATH" >&2; exit 1; }
cargo build --release -Zbuild-std=std,panic_abort --target "$target" -p tract-qnx-bench --bins
echo "built: target/$target/release/{tract-qnx-bench,tractd,tract-client,balance}"
