#!/bin/bash
# Boot QNX 8.0 in QEMU, start tractd (the /dev/tract resource manager), and
# call it from a separate client program.
# usage: scripts/run-service.sh            MobileNetV2: classify a picture through /dev/tract
#        scripts/run-service.sh priority   small model: who gets served first under CPU load
set -euo pipefail
cd "$(dirname "$0")/.."
case "${ARCH:-x86_64}" in aarch64) t=target/aarch64-unknown-qnx/release ;; *) t=target/x86_64-pc-qnx/release ;; esac
export EXEC_FILES="$t/tractd $t/tract-client"
if [ "${1:-classify}" = priority ]; then
  # 2,000 keeps the whole run well inside run-qemu.sh's 180 s limit: the
  # default-priority client manages only about 75 requests a second under load.
  n="${ITERS:-2000}"
  m="${PERIODIC_ITERS:-5000}"
  export RUN_SCRIPT="    tractd --mlock &
    waitfor /dev/tract
    ls -l /dev/tract /dev/tract-info
    display_msg \"--- client at default priority, CPUs busy\"
    tract-client --iters $n --deadline 100 --hog 4
    cat /dev/tract-info
    display_msg \"--- client at SCHED_FIFO 50, CPUs busy\"
    tract-client --iters $n --deadline 100 --hog 4 --fifo 50
    cat /dev/tract-info
    display_msg \"--- CONTROL A: same server on a fixed-priority channel, client at SCHED_FIFO 50, CPUs busy\"
    tractd --mlock --dev /dev/tract-fixed --fixed-priority &
    waitfor /dev/tract-fixed
    tract-client --dev /dev/tract-fixed --iters ${CONTROL_ITERS:-2000} --deadline 100 --hog 4 --fifo 50
    cat /dev/tract-fixed-info
    display_msg \"--- INVERSION: load at SCHED_FIFO 30, between the server (10) and the client (50). One request per millisecond.\"
    display_msg \"--- inheriting channel\"
    tract-client --iters $m --period 1000 --deadline 1000 --fifo 50 --hog 2 --hog-fifo 30
    cat /dev/tract-info
    display_msg \"--- fixed-priority channel\"
    tract-client --dev /dev/tract-fixed --iters $m --period 1000 --deadline 1000 --fifo 50 --hog 2 --hog-fifo 30
    cat /dev/tract-fixed-info"
else
  scripts/fetch-model.sh >/dev/null
  export BENCH_FILES="models/mobilenetv2-7.onnx models/synset.txt assets/grace_hopper_224.ppm"
  export RUN_SCRIPT="    tractd --model /proc/boot/mobilenetv2-7.onnx --shape 1,3,224,224 &
    waitfor /dev/tract 30
    ls -l /dev/tract /dev/tract-info
    cat /dev/tract-info
    tract-client --image /proc/boot/grace_hopper_224.ppm --labels /proc/boot/synset.txt --iters 20
    cat /dev/tract-info"
fi
scripts/run-qemu.sh
