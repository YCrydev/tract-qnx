#!/bin/sh
# MobileNetV2 on 1 to 4 cores of the Raspberry Pi 5 under QNX 8.0.
# Needs a tract-qnx-bench built with `--features multithread` in $T.
T=${T:-/dev/shmem}
B=${B:-/proc/boot}
uname -a
for run in 1 2 3; do
  for n in 1 2 3 4; do
    echo "--- run $run, $n thread(s)"
    $T/tract-qnx-bench-mt --model $B/mobilenetv2-7.onnx --image $B/grace_hopper_224.ppm \
      --labels $B/synset.txt --iters 300 --warmup 50 --mlock --fifo 50 --threads $n
  done
done
echo THREADS_DONE
