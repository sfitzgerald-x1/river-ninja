# SCRATCH: input held at the gorge's corner WITH attack presses in the air, seed $1 (must find the audit's place, about 60.17, 86.25, 916.86)
O=$(mktemp -d); T=src/mechanics/combat/traps.measure.test.ts; bad=0
run() { local f=$1; shift; env MEASURE=1 TR_ATTACK=1 TR_SEED=1 TR_HOLD=5 "$@" npx vitest run $T --maxWorkers=1 > $O/$f.raw 2>&1 || { bad=1; echo "ZZ $f FAILED"; tail -30 $O/$f.raw; }; sed 's/\x1b\[[0-9;]*m//g' $O/$f.raw | grep "^TRH" | sed "s/^/ZZ $f /" | cut -c1-500; }
run grid TR_STEP=0.1 TR_BOX=58.5,61.5,914.5,918 TR_YS=80,82,84,85,86,87,88 TR_FROM=57.6,908,86.5
run jump "TR_JUMPS=60.05,84.17,916.3@57.6,900,86.5;57.6,908,86.5;57.6,913,86.5;57.6,915.5,86.5;52.4,905,86.5;52.4,914,86.5"
echo "ZZ done, bad $bad"; exit $bad
