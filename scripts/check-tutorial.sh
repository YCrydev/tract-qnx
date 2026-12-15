#!/bin/bash
# Run every step of the tutorial and check its result. Prints PASS or FAIL per
# step and exits non-zero if any step failed. Takes under a minute with
# KVM (add --tests to also run tract's own test suite, about a minute more
# after the one-off test build).
# usage: source ~/qnx800/qnxsdp-env.sh && scripts/check-tutorial.sh [--tests]
set -uo pipefail
cd "$(dirname "$0")/.."
log=target/check; mkdir -p "$log"
fails=0
step() {            # step "title" "text that must appear" command...
  local title=$1 want=$2 out; shift 2
  out="$log/$(echo "$title" | tr -c 'a-zA-Z0-9\n' '_').log"
  if "$@" > "$out" 2>&1 && grep -Eq -- "$want" "$out"; then
    printf 'PASS  %s\n      %s\n' "$title" "$(grep -E -m1 -- "$want" "$out" | cut -c1-110)"
  else
    printf 'FAIL  %s  (wanted /%s/, see %s)\n' "$title" "$want" "$out"; fails=$((fails + 1))
  fi
}
bin=target/x86_64-pc-qnx/release/tract-qnx-bench

step "1 toolchain: qcc from QNX SDP 8.0 is on PATH"        'qcc|8\.' \
  bash -c 'command -v qcc && qcc -V 2>&1 | head -5'
step "1 toolchain: pinned Rust nightly with rust-src"      'nightly' \
  bash -c 'rustc --version && test -d "$(rustc --print sysroot)/lib/rustlib/src/rust/library"'
step "2 port: tract cross-compiles for x86_64-pc-qnx"      'built: ' \
  scripts/build-qnx.sh x86_64
step "2 port: the binary asks for the QNX program loader"  'ldqnx-64\.so\.2' \
  bash -c "ntox86_64-readelf -l $bin | grep interpreter"
step "3 boot: QNX 8.0 boots in QEMU and runs the model"    'QNX localhost 8\.0\.0' \
  scripts/run-qemu.sh --iters 2000 --warmup 200 --mlock --fifo 50
step "4 classify: MobileNetV2 names the test photo on QNX" 'military uniform' \
  env ITERS=50 scripts/run-mobilenet.sh
step "5 measure: deadline misses are counted under load"   'deadline: 100 us, missed [0-9]+ of 20000' \
  scripts/run-qemu.sh --iters 20000 --warmup 1000 --mlock --fifo 50 --hog 4 --deadline 100
step "6 service: /dev/tract serves at the caller priority" 'served at: +priority 50' \
  env ITERS=2000 scripts/run-service.sh priority
step "6 service: the real-time controller keeps the pole up" 'FIFO 50: result: +BALANCED' \
  bash -c 'SECONDS_EACH=4 scripts/run-balance.sh | awk "/SCHED_FIFO 50/{f=1} f&&/^result/{print \"FIFO 50: \" \$0}"'
step "extra: a client the security policy does not list is refused" 'Operation not permitted' \
  scripts/run-protect.sh
step "extra: SLM brings tractd back after every one of five kills" 'kill 5: .* answering again' \
  bash -c "! grep -q 'client FAILED' target/qemu/serial.log && [ \$(grep -c 'answering again after' target/qemu/serial.log) = 5 ] && cat target/qemu/serial.log"
if [ "${1:-}" = --tests ]; then
  step "extra: tract's test programs build for QNX"        'built\. Now run' scripts/build-tests.sh
  step "extra: tract's own tests pass on QNX"              'TRACT_QNX_DONE'  scripts/run-tests.sh
  if grep -q 'test result: FAILED' "$log"/extra__tract_s_own_tests_pass_on_QNX.log 2>/dev/null; then
    echo "FAIL  extra: at least one tract test program reported failures"; fails=$((fails + 1))
  else
    awk '/test result:/ {p+=$4; f+=$6; i+=$8} END {printf "      %d passed, %d failed, %d ignored\n", p, f, i}' "$log"/extra__tract_s_own_tests_pass_on_QNX.log 2>/dev/null
  fi
fi
echo
if [ "$fails" = 0 ]; then echo "All steps passed."; else echo "$fails step(s) failed."; exit 1; fi
