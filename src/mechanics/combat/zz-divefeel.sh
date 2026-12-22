# SCRATCH: ordinary dives step for step, with the fix and then with the fix taken out again (zz-dive.patch reversed); every hash must be the same
T=src/mechanics/combat/divefeel.measure.test.ts; bad=0
one() { MEASURE=1 npx vitest run $T --maxWorkers=1 > /tmp/$1.raw 2>&1 || { bad=1; tail -40 /tmp/$1.raw; }; sed 's/\x1b\[[0-9;]*m//g' /tmp/$1.raw | grep "^DF " > /tmp/$1.txt; }
one new; patch -R -p1 < src/mechanics/combat/zz-dive.patch || bad=1; one old
grep -v STALL /tmp/new.txt > /tmp/n; grep -v STALL /tmp/old.txt > /tmp/o; echo "ZZ scenes: new $(wc -l < /tmp/n), old $(wc -l < /tmp/o)"; diff /tmp/o /tmp/n | sed 's/^/ZZ differs /'; cmp -s /tmp/o /tmp/n && [ -s /tmp/n ] && echo "ZZ every ordinary dive is the same" || bad=1
grep plunge /tmp/n | sed 's/^/ZZ /'; grep STALL /tmp/old.txt | sed 's/^/ZZ old /'; grep STALL /tmp/new.txt | sed 's/^/ZZ new /'; exit $bad
