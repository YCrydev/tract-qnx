#!/bin/ksh
# Status on the Raspberry Pi 5's green light (ACT LED: AON GPIO 9, active low),
# so the board can be read without a serial cable or a network:
#   slow blink (1 s on, 1 s off)    QNX is up and the demos are running
#   rapid flicker                   finished, results saved to the SD card
#   long on, short off              finished, but the card could not be written
while true; do
  if [ -e /dev/shmem/tract.saved ]; then on=0.1; off=0.1
  elif [ -e /dev/shmem/tract.failed ]; then on=2; off=0.3
  else on=1; off=1; fi
  gpio-aon-bcm set 9 op dl >/dev/null 2>&1; /usr/bin/toybox sleep $on
  gpio-aon-bcm set 9 op dh >/dev/null 2>&1; /usr/bin/toybox sleep $off
done
