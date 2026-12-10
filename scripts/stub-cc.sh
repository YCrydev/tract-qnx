#!/bin/bash
# Stand-in for qcc so `cargo check` can run on a machine with no QNX SDP
# (CI, macOS). It only assembles tract-linalg's .S kernels into ELF objects;
# nothing it produces is ever linked or run. Real builds use qcc.
arch="${STUB_CC_ARCH:?set STUB_CC_ARCH to x86_64 or aarch64}"
args=()
for a in "$@"; do
  case "$a" in -V*|--target=*) ;; *) args+=("$a") ;; esac
done
exec clang --target="${arch}-unknown-linux-gnu" "${args[@]}"
