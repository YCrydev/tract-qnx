#!/bin/sh
# tractd under a QNX security policy. Run on the QNX 8.0 target as root.
#
# Expects in $T (default /dev/shmem):
#   secpol.bin   compiled on the host from secpol/tractd.secpol:
#                  secpolcompile -m -o secpol.bin secpol/tractd.secpol
#   secpolpush, secpol   copied from $QNX_TARGET/aarch64le/bin
# The target image already has on, pidin and libsecpol.so.1.
#
# The policy is pushed into the running kernel, tractd is started in the type
# tractd_t, and then each rule is tried from both sides: what the policy
# allows must work, what it does not list must be refused.
T=${T:-/dev/shmem}
B=${B:-/proc/boot}
C=$B/tract-client

say() { echo "--- $*"; }
show() { echo "\$ $*"; eval "$*"; echo "exit status $?"; }

uname -a
say "push the policy into the running kernel"
show "$T/secpolpush $T/secpol.bin"
# on(1) and pidin look the type names up in /proc/boot/secpol.bin
show "ln -sPf $T/secpol.bin /proc/boot/secpol.bin"
show "$T/secpol -Q"

say "start tractd in type tractd_t"
slay -f tractd 2>/dev/null
echo "\$ on -T tractd_t $B/tractd --mlock &"
on -T tractd_t $B/tractd --mlock > $T/tractd.log 2>&1 &
waitfor /dev/tract 10
cat $T/tractd.log
show "ls -l /dev/tract /dev/tract-info"
show "pidin -f a_n | grep -E 'type|tractd|io-sock|sshd'"

say "client with no type (root shell), SCHED_FIFO 50, CPUs busy (4 threads)"
show "$C --iters 5000 --deadline 100 --hog 4 --fifo 50"

say "client in type tract_client_t: the policy allows it to connect"
show "on -T tract_client_t $C --iters 5000 --deadline 100 --hog 4 --fifo 50"

say "client in type tract_denied_t: no rule lets it connect, must be refused"
show "on -T tract_denied_t $C --iters 10"
show "on -T tract_denied_t cat /dev/tract-info"

say "a second tractd in type tractd_t asks for a name the policy does not list: must be refused"
show "on -T tractd_t $B/tractd --dev /dev/tract-other"
show "ls /dev/tract-other"

say "a tractd in type tract_denied_t, which has no attach rule: must be refused"
show "on -T tract_denied_t $B/tractd --dev /dev/tract-other"
show "ls /dev/tract-other"

say "priority inheritance through the confined server: load at SCHED_FIFO 30 on all 4 cores, one request per millisecond"
show "$C --iters 5000 --period 1000 --deadline 1000 --fifo 50 --hog 4 --hog-fifo 30"
show "cat /dev/tract-info"
show "pidin -f a_n | grep -E 'type|tractd'"
slay -f tractd
echo stopped
