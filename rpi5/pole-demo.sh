#!/bin/sh
# The pole demo as a priority-inheritance test on the Raspberry Pi 5.
# The same controller (SCHED_FIFO 50), the same network and the same load at
# SCHED_FIFO 30 on all four cores. The only difference is the channel of the
# server: one inherits the client's priority, the other stays at priority 10.
B=${B:-/proc/boot}
DUTY=${DUTY:-45,50}
SECS=${SECS:-5}
RUNS=${RUNS:-"1 2 3"}
M="--model $B/balance-policy.onnx --shape 1,4 --mlock"
uname -a
slay -f tractd >/dev/null 2>&1
$B/tractd $M >/dev/null 2>&1 &
$B/tractd $M --dev /dev/tract-fixed --fixed-priority >/dev/null 2>&1 &
waitfor /dev/tract 10
waitfor /dev/tract-fixed 10
echo "load: 4 threads at SCHED_FIFO 30, busy/period ms: $DUTY"
for run in $RUNS; do
  for dev in /dev/tract /dev/tract-fixed; do
    echo "--- run $run, $dev"
    $B/tract-client --floats 4 --iters 60000 --period 1000 --hog 4 --hog-fifo 30 --hog-duty $DUTY >/dev/null 2>&1 &
    L=$!
    sleep 1
    $B/balance --dev $dev --seconds $SECS --fifo 50 $CSV
    kill -9 $L >/dev/null 2>&1
    wait $L 2>/dev/null
  done
done
slay -f tractd >/dev/null 2>&1
echo POLE_DONE
