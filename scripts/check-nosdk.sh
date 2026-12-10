#!/bin/bash
# Type-check the whole dependency tree against the QNX 8.0 Rust targets
# without a QNX SDP installed. Catches every Rust-level porting error.
set -euo pipefail
cd "$(dirname "$0")/.."
for arch in x86_64 aarch64; do
  case "$arch" in x86_64) t=x86_64-pc-qnx ;; aarch64) t=aarch64-unknown-qnx ;; esac
  u=${t//-/_}
  echo "== cargo check --target $t"
  env STUB_CC_ARCH=$arch "CC_$u=$PWD/scripts/stub-cc.sh" "AR_$u=${STUB_AR:-ar}" \
    cargo check -Zbuild-std=std,panic_abort --target "$t"
done
