# SCRATCH: the garden (507), whites unseen: the time to the first strike at the worst place of each of the five patches he can walk to,
# from the first facing that goes unstruck for 20 s (the bench picks it); 215 s each
O=$(mktemp -d)
env MEASURE=1 CS=507 CS_LINES=3000 "CS_TRACES=-24.75,65.00,838.25;-25.25,66.80,865.75;-22.91,67.10,858.41;-22.75,67.37,842.75;-22.91,67.10,867.59" npx vitest run src/mechanics/combat/courtsweep.measure.test.ts --maxWorkers=1 > $O/late.raw 2>&1; bad=$?
sed -i 's/\x1b\[[0-9;]*m//g' $O/late.raw; grep "^CU TRACE" $O/late.raw | sed 's/^/ZL /' | cut -c1-400
n=$(grep -c "^CU TRACE" $O/late.raw); [ "$n" = 5 ] || { bad=1; tail -30 $O/late.raw; }
echo "ZL done, places $n, bad $bad"; exit $bad
