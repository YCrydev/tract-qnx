#!/bin/bash
# Build tract's own unit tests for QNX 8.0, ready for scripts/run-tests.sh.
# ARCH=aarch64 builds them for the ARM target (default x86_64).
# The tests pull in three crates the benchmark does not need (getrandom 0.3,
# rustix, wait-timeout); each gets a small QNX patch from patches/tests/.
# usage: source ~/qnx800/qnxsdp-env.sh && scripts/build-tests.sh [tract checkout dir]
set -euo pipefail
here=$(cd "$(dirname "$0")/.." && pwd)
src="${1:-$HOME/tract-src}"
: "${QNX_TARGET:?QNX SDP environment not loaded: source qnxsdp-env.sh first}"
[ -d "$src" ] || git clone --depth 1 --branch v0.23.11 https://github.com/sonos/tract "$src"

tp="$here/third_party/tests"; mkdir -p "$tp"
for c in getrandom-0.3.4 rustix-1.1.6 wait-timeout-0.2.1; do
  [ -d "$tp/$c" ] && continue
  name=${c%-*}; ver=${c##*-}
  curl -sSfL "https://static.crates.io/crates/$name/$name-$ver.crate" | tar -xz -C "$tp"
  patch -s -p1 -d "$tp/$c" < "$here/patches/tests/$c-qnx.patch"
done

cp "$here/rust-toolchain.toml" "$src/"
cd "$src"
if ! grep -q "third_party/tests" Cargo.toml; then
  cat >> Cargo.toml <<EOF

[patch.crates-io]
memmap2 = { path = "$here/third_party/memmap2" }
inventory = { path = "$here/third_party/inventory" }
getrandom = { path = "$tp/getrandom-0.3.4" }
rustix = { path = "$tp/rustix-1.1.6" }
wait-timeout = { path = "$tp/wait-timeout-0.2.1" }
EOF
fi
# Newer releases of these two already know about target_os = "qnx".
if grep -A1 'name = "getrandom"' Cargo.lock | grep -q '"0.4.3"'; then cargo update -p getrandom@0.4.3; fi
cargo update -p filetime
case "${ARCH:-x86_64}" in x86_64) triple=x86_64-pc-qnx ;; aarch64) triple=aarch64-unknown-qnx ;; *) echo "unknown ARCH" >&2; exit 2 ;; esac
cargo test --no-run --release -Zbuild-std --target $triple --lib \
  -p tract-data -p tract-linalg -p tract-core -p tract-hir -p tract-nnef -p tract-onnx-opl -p tract-onnx
echo "built. Now run: scripts/run-tests.sh $src"
