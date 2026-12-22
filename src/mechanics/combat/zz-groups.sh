# SCRATCH: groups of blades and three squads in a row, the old pick against the closest enemy, five test players
MEASURE=1 npx vitest run src/mechanics/combat/autotarget.measure.test.ts --maxWorkers=1 > /tmp/o.raw 2>&1; r=$?
sed 's/\x1b\[[0-9;]*m//g' /tmp/o.raw | grep "^AUTO" | sed 's/^/ZZ /'; [ $r = 0 ] || tail -40 /tmp/o.raw; exit $r
