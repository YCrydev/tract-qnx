#!/bin/bash
# Boot QNX 8.0 in QEMU with a security policy in the boot image, let QNX's
# System Launch and Monitor (SLM) start tractd in its own security type, check
# who may talk to it, then kill it and watch it come back.
# Needs the same setup as scripts/run-service.sh.
# usage: scripts/run-protect.sh
set -euo pipefail
cd "$(dirname "$0")/.."
: "${QNX_TARGET:?QNX SDP environment not loaded: source qnxsdp-env.sh first}"
case "${ARCH:-x86_64}" in
  aarch64) t=target/aarch64-unknown-qnx/release; q="$QNX_TARGET/aarch64le" ;;
  *) t=target/x86_64-pc-qnx/release; q="$QNX_TARGET/x86_64" ;;
esac
mkdir -p target/qemu
secpolcompile -m -o target/qemu/secpol.bin secpol/tractd.secpol

cat > target/qemu/protect.sh <<'SH'
show() { echo "\$ $*"; eval "$*"; echo "exit status $?"; }
pid() { pidin -f a_n | grep 'proc/boot/tractd' | { read p rest; echo "$p"; }; }
fresh() { cat /dev/tract-info 2>/dev/null | grep -q '^requests:   0$'; }
ms() { d=$(date +%s%N); echo "${d%??????}"; }
echo "--- the policy in force, and the types programs run in"
show "pidin -f a_n | grep -E 'type|slm|tractd'"
echo "--- a client in a type the policy allows"
show "on -T tract_client_t tract-client --iters 1000"
echo "--- a client in a type it does not"
show "on -T tract_denied_t tract-client --iters 1000"
echo "--- the server's own type, asking for a name the policy does not list"
show "on -T tractd_t tractd --dev /dev/tract-other"
n=1
while [ $n -le 5 ]; do
  old=$(pid); t0=$(ms)
  slay -s KILL tractd > /dev/null 2>&1
  i=0; until fresh || [ $i -gt 3000 ]; do i=$((i + 1)); done
  t1=$(ms); new=$(pid)
  fresh && [ "$old" != "$new" ] && echo "kill $n: tractd pid $old killed, SLM started pid $new, /dev/tract answering again after $((t1 - t0)) ms"
  on -T tract_client_t tract-client --iters 1000 > /dev/null || echo "kill $n: client FAILED after the restart"
  n=$((n + 1))
done
show "pidin -f a_n | grep -E 'type|slm|tractd'"
SH

export EXEC_FILES="$t/tractd $t/tract-client $q/bin/secpolpush $q/bin/on $q/bin/slay $q/bin/pidin $q/sbin/pipe $q/usr/sbin/slm"
export BENCH_FILES="target/qemu/secpol.bin target/qemu/protect.sh rpi5/tractd.slm.xml"
export IFS_EXTRA="[perms=0555] libexpat.so.2=$q/usr/lib/libexpat.so.2
[type=link] grep=toybox
[type=link] date=toybox
[perms=0555] sh=$q/bin/sh"
export RUN_SCRIPT="    pipe
    waitfor /dev/pipe
    secpolpush
    slm -V -R 30/min /proc/boot/tractd.slm.xml &
    waitfor /dev/tract 10
    sh /proc/boot/protect.sh"
scripts/run-qemu.sh
