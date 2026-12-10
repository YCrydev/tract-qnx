# Linux x86-64 build host for QNX SDP 8.0 (QNX does not support macOS or ARM hosts).
# The SDP itself is licensed per user and is NOT baked into this image:
# install it on the host side into ./qnx800 (or any folder) and mount it.
#
#   docker build --platform linux/amd64 -t tract-qnx-build docker/
#   docker run --platform linux/amd64 --rm -it \
#     -v "$PWD":/work -v "$HOME/qnx800":/opt/qnx800 tract-qnx-build
#   # inside: source /opt/qnx800/qnxsdp-env.sh && scripts/build-qnx.sh x86_64
FROM ubuntu:22.04
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates curl build-essential clang git pkg-config \
      qemu-system-x86 qemu-system-arm bridge-utils net-tools \
    && rm -rf /var/lib/apt/lists/*
ENV RUSTUP_HOME=/opt/rustup CARGO_HOME=/opt/cargo PATH=/opt/cargo/bin:$PATH
RUN curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | \
      sh -s -- -y --profile minimal --default-toolchain none
WORKDIR /work
