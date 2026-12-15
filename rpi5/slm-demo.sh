#!/bin/sh
# tractd restarted by QNX's System Launch and Monitor (SLM) after it is killed.
# Run on the QNX 8.0 target as root, after rpi5/secpol-demo.sh has pushed the
# security policy (SLM starts tractd in the type tractd_t).
#
# Expects in $T (default /dev/shmem):
#   slm            copied from $QNX_TARGET/aarch64le/usr/sbin
#   tractd.slm.xml rpi5/tractd.slm.xml from this repository
T=${T:-/dev/shmem}
B=${B:-/proc/boot}
C=$B/tract-client
KILLS=${KILLS:-5}

say() { echo "--- $*"; }
show() { echo "\$ $*"; eval "$*"; echo "exit status $?"; }
# milliseconds since boot (the board has no clock battery)
ms() { d=$(date +%s%N); echo "${d%??????}"; }
tractd_pid() { pidin -f a_n | grep 'proc/boot/tractd' | { read p rest; echo "$p"; }; }
# a fresh tractd answers /dev/tract-info with a request count of 0
fresh() { cat /dev/tract-info 2>/dev/null | grep -q '^requests:   0$'; }

uname -a
show "$T/secpol -Q"
slay -f tractd 2>/dev/null
slay -f slm 2>/dev/null

say "SLM starts tractd, in type tractd_t, and watches it"
show "cat $T/tractd.slm.xml"
echo "\$ slm -V -R 30/min $T/tractd.slm.xml &"
$T/slm -V -R 30/min $T/tractd.slm.xml > $T/slm.log 2>&1 &
waitfor /dev/tract 10
show "pidin -f a_n | grep -E 'type|slm|tractd'"
show "$C --iters 2000 --deadline 100 --fifo 50"

n=1
while [ $n -le $KILLS ]; do
  say "kill $n of $KILLS: slay -s KILL tractd"
  old=$(tractd_pid)
  t0=$(ms)
  slay -s KILL tractd > /dev/null 2>&1
  i=0
  until fresh || [ $i -gt 3000 ]; do i=$((i + 1)); done
  t1=$(ms)
  new=$(tractd_pid)
  echo "tractd pid $old killed; SLM started pid $new; /dev/tract answering again after $((t1 - t0)) ms"
  $C --iters 2000 --deadline 100 --fifo 50 | grep -E 'round trip|deadline'
  n=$((n + 1))
done

say "after $KILLS kills"
show "pidin -f a_n | grep -E 'type|slm|tractd'"
show "cat /dev/tract-info"
show "cat $T/slm.log"
slay -f slm 2>/dev/null
slay -f tractd 2>/dev/null
echo stopped
