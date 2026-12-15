#!/usr/bin/env python3
"""Re-derive the headline numbers in README.md from the raw logs in results/.

Needs only Python 3: no QNX licence, no build, no packages.

    python3 scripts/verify-results.py

Each check reads a log that was written on the target, recomputes one number
and compares it with the figure the README states. Exits non-zero if any
check disagrees.
"""
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RESULTS = os.path.join(ROOT, "results")
failures = 0


def read(name):
    with open(os.path.join(RESULTS, name), encoding="utf-8", errors="replace") as f:
        return f.read().splitlines()


def check(what, got, want, source):
    global failures
    ok = got == want
    if not ok:
        failures += 1
    print(f"{'PASS' if ok else 'FAIL'}  {what}")
    if isinstance(got, list):
        print(f"      {len(got)} lines against {len(want)}, "
              f"{'identical' if ok else 'different'}   [{source}]")
    else:
        print(f"      log says {got}, README says {want}   [{source}]")


def test_totals(name):
    passed = failed = ignored = 0
    for line in read(name):
        m = re.match(r"test result: \w+\. (\d+) passed; (\d+) failed; (\d+) ignored", line)
        if m:
            passed += int(m.group(1))
            failed += int(m.group(2))
            ignored += int(m.group(3))
    return (passed, failed, ignored)


def top5(name):
    return [l.strip() for l in read(name) if re.match(r"\s+\d+\.\d%\s+\[\d+\]", l)]


def value(lines, key):
    for l in lines:
        m = re.match(rf"\s*{re.escape(key)}\s+([\d.]+)", l)
        if m:
            return float(m.group(1))
    return None


def inversion(name):
    """(missed, max_us) for the inheriting and the fixed-priority channel."""
    out = {}
    section = None
    started = False
    for l in read(name):
        if l.startswith("--- INVERSION"):
            started = True
            continue
        if not started:
            continue
        if l.startswith("--- inheriting channel"):
            section = "inherit"
        elif l.startswith("--- fixed-priority channel"):
            section = "fixed"
        elif l.startswith("---"):
            section = None
        if section is None or section in out and len(out[section]) == 2:
            continue
        m = re.search(r"round trip over \d+ requests \(us\):.* max ([\d.]+)", l)
        if m:
            out.setdefault(section, []).append(float(m.group(1)))
        m = re.match(r"deadline: \d+ us, missed (\d+) of (\d+)", l)
        if m:
            out.setdefault(section, []).append((int(m.group(1)), int(m.group(2))))
    return out


print("tract's own unit tests on QNX 8.0 (passed, failed, ignored)")
check("Raspberry Pi 5", test_totals("tract-tests-qnx-rpi5.log"), (5355, 0, 6),
      "tract-tests-qnx-rpi5.log")
check("x86_64, QEMU", test_totals("tract-tests-qnx-x86_64.log"), (5809, 0, 7),
      "tract-tests-qnx-x86_64.log")
check("aarch64, QEMU", test_totals("tract-tests-qnx-aarch64.log"), (5355, 0, 6),
      "tract-tests-qnx-aarch64.log")

print("\nMobileNetV2 on the Raspberry Pi 5")
qnx = top5("mobilenet-qnx-rpi5.log")
check("top answer on QNX", qnx[0] if qnx else None,
      "74.4%  [652] n03763968 military uniform", "mobilenet-qnx-rpi5.log")
check("top-5 on QNX is the same as on Linux, same board", qnx,
      top5("mobilenet-linux-rpi5.log"), "mobilenet-linux-rpi5.log")
p50 = value(read("mobilenet-qnx-rpi5.log"), "p50")
check("median time per picture on QNX, ms", round(p50 / 1000) if p50 else None, 67,
      "mobilenet-qnx-rpi5.log")

print("\n/dev/tract with a busy load between server and client, Raspberry Pi 5")
worst = {"inherit": 0.0, "fixed": 0.0}
for run in (1, 2, 3):
    name = f"service-control-qnx-rpi5-{run}.log"
    r = inversion(name)
    check(f"run {run}: inheriting channel, requests over 1 ms",
          r.get("inherit", [None, None])[1], (0, 5000), name)
    check(f"run {run}: fixed-priority channel, requests over 1 ms",
          r.get("fixed", [None, None])[1], (501, 5000), name)
    for k in worst:
        if k in r:
            worst[k] = max(worst[k], r[k][0])
check("worst round trip with inheritance, ms (3 runs)", round(worst["inherit"] / 1000, 2),
      0.24, "service-control-qnx-rpi5-{1,2,3}.log")
check("worst round trip without it, ms (3 runs)", round(worst["fixed"] / 1000, 1),
      8.2, "service-control-qnx-rpi5-{1,2,3}.log")

print("\ntractd gives up its privileges, Raspberry Pi 5")
text = "\n".join(read("service-abilities-qnx-rpi5.log"))
check("abilities denied and locked",
      "abilities denied and locked: pathspace spawn fork setuid setgid reboot interrupt io" in text,
      True, "service-abilities-qnx-rpi5.log")
check("registering another name is then refused",
      "registering another name is now refused" in text, True,
      "service-abilities-qnx-rpi5.log")

print("\nMobileNetV2 on 1 to 4 cores, Raspberry Pi 5")
lines = read("threads-qnx-rpi5.log")
med, n = {}, None
for l in lines:
    m = re.match(r"--- run \d, (\d) thread", l)
    if m:
        n = int(m.group(1))
    m = re.match(r"\s*p50\s+([\d.]+)", l)
    if m and n:
        med.setdefault(n, []).append(float(m.group(1)) / 1000)
check("middle of three medians for 1, 2, 3 and 4 threads, ms",
      [round(sorted(med[k])[1], 1) for k in sorted(med)], [70.5, 56.5, 53.0, 53.1],
      "threads-qnx-rpi5.log")
check("runs that name the photo correctly",
      sum("74.4%" in l and "military uniform" in l for l in lines), 12, "threads-qnx-rpi5.log")

print("\nPole demo with and without priority inheritance, Raspberry Pi 5")
for name, want in (("pole-inheritance-qnx-rpi5.log", [0.11, 44.7, 3, 3]),
                   ("pole-inheritance-light-qnx-rpi5.log", [0.10, 7.9, 3, 0])):
    wait, up, fell, dev = {}, 0, 0, None
    for l in read(name):
        m = re.match(r"--- run \d, (\S+)", l)
        if m:
            dev = m.group(1)
        m = re.search(r"answer time .* max ([\d.]+)", l)
        if m:
            wait[dev] = max(wait.get(dev, 0), float(m.group(1)) / 1000)
        up += dev == "/dev/tract" and "BALANCED" in l
        fell += dev == "/dev/tract-fixed" and "FELL" in l
    check("longest wait with and without it (ms), runs balanced with it, runs fallen without it",
          [round(wait["/dev/tract"], 2), round(wait["/dev/tract-fixed"], 1), up, fell], want, name)

print("\ntractd under a QNX security policy, Raspberry Pi 5")
lines = read("service-secpol-qnx-rpi5.log")


def after(marker, n=4):
    for i, l in enumerate(lines):
        if marker in l:
            return "\n".join(lines[i:i + n])
    return ""


check("tractd runs in the type tractd_t",
      any(re.match(r"\s*\d+ tractd_t\s+proc/boot/tractd", l) for l in lines), True,
      "service-secpol-qnx-rpi5.log")
check("client in the allowed type gets its answers",
      "requests: 5000" in after("$ on -T tract_client_t", 6), True,
      "service-secpol-qnx-rpi5.log")
check("client in a type with no rule is refused",
      "Operation not permitted" in after("$ on -T tract_denied_t /proc/boot/tract-client", 3),
      True, "service-secpol-qnx-rpi5.log")
check("a name the policy does not list is refused",
      "Permission denied" in after("$ on -T tractd_t /proc/boot/tractd --dev /dev/tract-other", 4),
      True, "service-secpol-qnx-rpi5.log")
m = re.search(r"deadline: 1000 us, missed (\d+) of (\d+)", "\n".join(lines))
check("requests over 1 ms through the confined server, load on all cores",
      (int(m.group(1)), int(m.group(2))) if m else None, (0, 5000),
      "service-secpol-qnx-rpi5.log")

print("\ntractd restarted by SLM after SIGKILL, Raspberry Pi 5")
lines = read("service-slm-qnx-rpi5.log")
back = [int(m.group(1)) for l in lines
        for m in [re.search(r"SLM started pid \d+; /dev/tract answering again after (\d+) ms", l)] if m]
check("restarts recorded", len(back), 5, "service-slm-qnx-rpi5.log")
check("fastest and slowest return of /dev/tract, ms", (min(back), max(back)) if back else None,
      (13, 16), "service-slm-qnx-rpi5.log")
check("deaths logged by SLM",
      sum("terminated by uncaught signal 9" in l for l in lines), 5, "service-slm-qnx-rpi5.log")
check("still in the type tractd_t after the last restart",
      bool(re.match(r"\s*\d+ tractd_t\s+proc/boot/tractd", after("--- after 5 kills", 5).splitlines()[-1])),
      True, "service-slm-qnx-rpi5.log")

print("\nPolicy loaded at boot and five restarts, QEMU x86-64")
lines = read("service-protect-qnx-x86_64.log")
back = [int(m.group(1)) for l in lines
        for m in [re.search(r"answering again after (\d+) ms", l)] if m]
check("restarts, fastest and slowest return, ms", (len(back), min(back), max(back)) if back else None,
      (5, 33, 49), "service-protect-qnx-x86_64.log")
check("client in a type with no rule is refused",
      "Operation not permitted" in after("$ on -T tract_denied_t tract-client", 3), True,
      "service-protect-qnx-x86_64.log")

print("\nPole demo through /dev/tract, Raspberry Pi 5")
lines = read("balance-qnx-rpi5.log")
rate = result = None
for i, l in enumerate(lines):
    if l.startswith("$ /proc/boot/balance") and "--hog 4" in l and "--fifo 50" in l:
        block = "\n".join(lines[i:i + 6])
        m = re.search(r"\((\d+) per second\)", block)
        rate = int(m.group(1)) if m else None
        result = "BALANCED" in block
        break
check("commands per second at SCHED_FIFO 50, four busy threads", rate, 500,
      "balance-qnx-rpi5.log")
check("pole stays balanced", result, True, "balance-qnx-rpi5.log")

print()
if failures:
    print(f"{failures} check(s) disagree with the README.")
    sys.exit(1)
print("Every number above matches the README.")
