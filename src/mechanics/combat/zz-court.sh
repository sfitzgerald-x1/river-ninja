# SCRATCH: the counts with the whites unseen, one court ($1): every place, the missed ones from 20 facings, then who really stays there
G=$1; O=$(mktemp -d); T=src/mechanics/combat/courtsweep.measure.test.ts; bad=0
run() { local f=$1; shift; env MEASURE=1 CS=$G "$@" npx vitest run $T --maxWorkers=1 > $O/$f.raw 2>&1 || { bad=1; echo "ZZ $G $f FAILED"; tail -30 $O/$f.raw; }; sed -i 's/\x1b\[[0-9;]*m//g' $O/$f.raw; }
run first A=1
grep "^CS group" $O/first.raw | tail -1 | sed 's/^/ZZ /'
grep "^CSM" $O/first.raw > $O/miss.txt; echo "ZZ $G missed places: $(wc -l < $O/miss.txt)"
if [ -s $O/miss.txt ]; then
  run deep CS_DEEP=1 CS_K2=20 CS_REST=0 CS_ONLYUP=0,0,0 CS_MISS="$(awk '{printf "%s%s,%s,%s", (NR>1?";":""), $3, $4, $5}' $O/miss.txt)"
  grep "^CSP" $O/deep.raw | awk '$9>0' > $O/rest.txt; echo "ZZ $G places with a missed facing: $(wc -l < $O/rest.txt)"; sed 's/^/ZZ /' $O/rest.txt | cut -c1-400
  if [ -s $O/rest.txt ]; then run holds CS_HOLDS="$(awk '{print $3","$4","$5}' $O/rest.txt | paste -sd';' -)"; grep "^CHL" $O/holds.raw | sed 's/^/ZZ /' | cut -c1-400; fi
fi
if [ $G = 507 ]; then run late CS_LINES=3000 CS_TRACEYAW=4.697762 CS_TRACES=-22.91,67.10,858.41; grep -E "^C[A-Z]+ " $O/late.raw | sed 's/^/ZL /' | cut -c1-300 | head -400; fi
echo "ZZ $G done, bad $bad"; exit $bad
