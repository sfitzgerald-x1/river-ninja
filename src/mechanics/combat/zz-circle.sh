# SCRATCH: the circle attack at 22..40 (old) against 20..30 (new): fights = the skilled player with 5 + 5 and 4 + 3; guard = the heavy against the two flankers
if [ "$1" = fights ]; then
  MEASURE=1 npx vitest run src/mechanics/combat/circlefights.measure.test.ts --maxWorkers=1 > /tmp/o.raw 2>&1; r=$?
  sed 's/\x1b\[[0-9;]*m//g' /tmp/o.raw | grep "^CF" | sed 's/^/ZZ /'; [ $r = 0 ] || tail -40 /tmp/o.raw; exit $r
fi
bad=0
for C in old new; do CIRCLE=$C MEASURE=1 GSEEDS=60 GBOTS=flanker,flanker-skilled npx vitest run src/mechanics/heavy/zz-guardbench.test.ts --maxWorkers=1 -t 'per bot' > /tmp/g$C.raw 2>&1 || { bad=1; tail -40 /tmp/g$C.raw; }
sed 's/\x1b\[[0-9;]*m//g' /tmp/g$C.raw | grep "GUARD" | sed "s/^/ZZ $C /"; done; exit $bad
