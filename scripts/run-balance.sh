#!/bin/bash
# Closed-loop demo on QNX 8.0: a cart balances a 3 cm pole, and every motor
# command comes from the policy network behind /dev/tract. Three runs: default
# priority with idle CPUs (the control), then with the CPUs busy at default
# priority and at SCHED_FIFO 50.
# usage: scripts/run-balance.sh        (SECONDS_EACH=10, CSV=1 to print the trajectories)
set -euo pipefail
cd "$(dirname "$0")/.."
case "${ARCH:-x86_64}" in aarch64) t=target/aarch64-unknown-qnx/release ;; *) t=target/x86_64-pc-qnx/release ;; esac
s="${SECONDS_EACH:-10}"; csv=""; [ -n "${CSV:-}" ] && csv="--csv"
export EXEC_FILES="$t/tractd $t/balance"
export BENCH_FILES="assets/balance-policy.onnx"
export RUN_SCRIPT="    tractd --model /proc/boot/balance-policy.onnx --shape 1,4 --mlock &
    waitfor /dev/tract 10
    display_msg \"--- controller at default priority, CPUs idle\"
    balance --seconds $s $csv
    display_msg \"--- controller at default priority, CPUs busy\"
    balance --seconds $s --hog 4 $csv
    cat /dev/tract-info
    display_msg \"--- controller at SCHED_FIFO 50, CPUs busy\"
    balance --seconds $s --hog 4 --fifo 50 $csv
    cat /dev/tract-info"
scripts/run-qemu.sh
