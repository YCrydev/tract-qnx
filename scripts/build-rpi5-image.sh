#!/bin/bash
# Build a QNX 8.0 boot image for the Raspberry Pi 5 that carries tract-qnx and
# runs the demos by itself at power-on.
#
# The image is QNX's own Raspberry Pi 5 board support package (BSP) boot file
# with three changes:
#   - the benchmark, tractd, the clients and the models are inside the image,
#     so everything runs from memory and nothing depends on a QNX file system;
#   - networking starts before the SD-card driver, and the watchdog is off;
#   - at boot it runs MobileNetV2, the pole demo and the priority-inheritance
#     control, writes the output to tract-results.txt on the card's FAT
#     partition, and shows progress on the board's green light.
#
# usage: source ~/qnx800/qnxsdp-env.sh
#        scripts/build-rpi5-image.sh /path/to/bsp
# where /path/to/bsp is the unpacked "QNX SDP 8.0 BSP for Raspberry Pi 5"
# (the directory that holds images/rpi5.build and prebuilt/).
#
# Optional: EXTRA_BUILD=file appends your own mkifs lines to the image, and
#           EXTRA_STARTUP='command &' runs a command once the network is up.
set -euo pipefail
bsp="$(cd "${1:?usage: scripts/build-rpi5-image.sh /path/to/bsp}" && pwd)"
[ -f "$bsp/images/rpi5.build" ] || { echo "no images/rpi5.build under $bsp" >&2; exit 1; }
: "${QNX_TARGET:?source qnxsdp-env.sh first}"
cd "$(dirname "$0")/.."
repo="$PWD"

scripts/build-qnx.sh aarch64
scripts/fetch-model.sh >/dev/null
out=target/rpi5; mkdir -p "$out"

REPO="$repo" BSP="$bsp" OUT="$out" python3 - <<'PY'
import os
repo, bsp, out = os.environ["REPO"], os.environ["BSP"], os.environ["OUT"]
rel = f"{repo}/target/aarch64-unknown-qnx/release"
extra_startup = os.environ.get("EXTRA_STARTUP", "")
lines = open(f"{bsp}/images/rpi5.build").read().split("\n")
res, done = [], set()
for l in lines:
    s = l.strip()
    if s.startswith("startup-bcm2712-rpi5 "):
        # No watchdog: a long SCHED_FIFO benchmark must not reset the board.
        l = l.replace(" -W 5000", ""); done.add("startup")
    elif s.startswith("wdtkick -W"):
        done.add("wdtkick"); continue
    elif s in ("gpio-rp1 set 7-8 a0 pu", "gpio-rp1 set 9-11 a0 pd") or s.startswith("spi-dwc -c"):
        done.add("spi"); continue
    elif s.startswith("procmgr_symlink") and "ldqnx-64.so.2" in s:
        res += [l, "    ksh /proc/boot/blink.sh &"]; done.add("blink"); continue
    elif s.startswith('sh -c "devb-sdmmc-bcm2712'):
        # Storage and network first, then the SD driver in the background,
        # so a missing or unreadable card cannot stop the boot.
        res += ["    /proc/boot/.storage-server.sh",
                "    ksh /proc/boot/net_start.sh"]
        if extra_startup:
            res.append("    " + extra_startup)
        res += ['    sh -c "devb-sdmmc-bcm2712 sdio addr=0x1000fff000,irq=305 disk name=sd > /dev/shmem/sdmmc.log 2>&1 &"',
                "    ksh /proc/boot/run-tract.sh &"]
        done.add("sd"); continue
    elif s == "waitfor /dev/sd0":
        done.add("waitsd"); continue
    elif s in ("/proc/boot/.storage-server.sh", "ksh /proc/boot/net_start.sh") and "sd" in done:
        done.add(s); continue
    res.append(l)
need = {"startup", "wdtkick", "spi", "blink", "sd", "waitsd",
        "/proc/boot/.storage-server.sh", "ksh /proc/boot/net_start.sh"}
assert need <= done, f"this BSP's rpi5.build differs from build 738; not found: {need - done}"

res.append(f'''
## tract-qnx: programs and models, run from memory
[perms=0755] tract-qnx-bench={rel}/tract-qnx-bench
[perms=0755] balance={rel}/balance
[perms=0755] tractd={rel}/tractd
[perms=0755] tract-client={rel}/tract-client
[perms=0755] tract-profile={rel}/tract-profile
mobilenetv2-7.onnx={repo}/models/mobilenetv2-7.onnx
synset.txt={repo}/models/synset.txt
grace_hopper_224.ppm={repo}/assets/grace_hopper_224.ppm
balance-policy.onnx={repo}/assets/balance-policy.onnx
[perms=0755] blink.sh={repo}/rpi5/blink.sh
[perms=0755] run-tract.sh={repo}/rpi5/run-tract.sh
''')
if os.environ.get("EXTRA_BUILD"):
    res.append(open(os.environ["EXTRA_BUILD"]).read())
open(f"{out}/tract-rpi5.build", "w").write("\n".join(res))
PY

P="$bsp/prebuilt/aarch64le"; T="$QNX_TARGET/aarch64le"
export MKIFS_PATH="$P/sbin:$P/bin:$P/usr/bin:$P/usr/sbin:$P/lib:$P/lib/dll:$P/usr/lib:$P/boot/sys:$bsp/prebuilt:$T/sbin:$T/bin:$T/usr/bin:$T/usr/sbin:$T/lib:$T/lib/dll:$T/usr/lib:$T/boot/sys:$T/usr/libexec:$T:$QNX_TARGET"
(cd "$bsp/images" && mkifs "$repo/$out/tract-rpi5.build" "$repo/$out/tract-rpi5.ifs")
ls -l "$out/tract-rpi5.ifs"
cat <<EOF

built: $out/tract-rpi5.ifs
Put it on the FAT partition of a QNX Raspberry Pi 5 SD card:
  1. copy $out/tract-rpi5.ifs to the card
  2. in config.txt set:   kernel=tract-rpi5.ifs
                          kernel_address=0x80000
  3. power on and watch the green light (see docs/tutorial/07-hardware.html)
EOF
