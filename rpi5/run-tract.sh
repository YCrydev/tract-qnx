#!/bin/ksh
# Runs once at boot on the Raspberry Pi 5: the tract-qnx demos, with the output
# kept in /dev/shmem/tract-results.txt and copied to the SD card's FAT partition.
R=/dev/shmem/tract-results.txt
cd /proc/boot
/usr/bin/toybox sleep 15          # let the network and the SD driver settle
(
uname -a
echo "board revision: $(mbox-bcm revision)"
echo "temperature (millidegrees C): $(mbox-bcm temperature)"

echo "=== MobileNetV2: 200 inferences after 20 warm-up"
tract-qnx-bench --model mobilenetv2-7.onnx --image grace_hopper_224.ppm --labels synset.txt --iters 200 --warmup 20 --mlock --fifo 50

echo "=== Pole demo through /dev/tract"
tractd --model /proc/boot/balance-policy.onnx --shape 1,4 --mlock &
waitfor /dev/tract 10
echo "--- controller at default priority, CPUs idle"
balance --seconds 5
echo "--- controller at default priority, CPUs busy"
balance --seconds 5 --hog 4
echo "--- controller at SCHED_FIFO 50, CPUs busy"
balance --seconds 5 --hog 4 --fifo 50
cat /dev/tract-info
slay -f tractd >/dev/null 2>&1

echo "=== Priority inheritance and its control: load at SCHED_FIFO 30 on all 4 cores, one request per millisecond"
tractd --mlock &
waitfor /dev/tract 10
tractd --mlock --dev /dev/tract-fixed --fixed-priority &
waitfor /dev/tract-fixed 10
echo "--- inheriting channel"
tract-client --iters 5000 --period 1000 --deadline 1000 --fifo 50 --hog 4 --hog-fifo 30
cat /dev/tract-info
echo "--- fixed-priority channel"
tract-client --dev /dev/tract-fixed --iters 5000 --period 1000 --deadline 1000 --fifo 50 --hog 4 --hog-fifo 30
cat /dev/tract-fixed-info
slay -f tractd >/dev/null 2>&1
echo "=== MobileNetV2 per-operator profile (tract's own profiler, one thread)"
tract-profile --model mobilenetv2-7.onnx --iters 200 --warmup 20
echo "temperature (millidegrees C): $(mbox-bcm temperature)"
echo "=== done"
) > $R 2>&1

# Save to the FAT partition (type 12 = FAT32 LBA, 11 = FAT32).
if mount -t dos /dev/sd0t12 /fat 2>/dev/null || mount -t dos /dev/sd0t11 /fat 2>/dev/null; then
  cp $R /fat/tract-results.txt && sync && umount /fat && echo ok > /dev/shmem/tract.saved
fi
[ -e /dev/shmem/tract.saved ] || echo no > /dev/shmem/tract.failed
cat $R
