# SCRATCH: places that HOLD him with a direction held and with attacks pressed (TR_HELD), seed 1, part $1 of 4 (the palace shared out).
# The boxes (x0,x1,z0,z1, all heights) are the spaces' own of palace/graph.ts. Cases = points beside something × 3 starts × 9 headings × 5
# presses = 135 a point at most; the points are ESTIMATED from the plans, not counted: the first TRF line of each box has the real number.
# A case here is 5 s long, not a short one: TR_MINS ends each part after about 300 minutes, before the job's limit, and prints what it has.
O=$(mktemp -d); T=src/mechanics/combat/traps.measure.test.ts; bad=0
run() { local f=$1 step=$2 box=$3 mins=$4; echo "TRF box $f: $box, step $step m"; env MEASURE=1 TR_HELD=1 TR_SEED=1 TR_STEP=$step TR_BOX=$box TR_MINS=$mins npx vitest run $T --maxWorkers=1 > $O/$f.raw 2>&1 || { bad=1; echo "TRF $f FAILED"; tail -30 $O/$f.raw | sed 's/^/TRF ! /'; }; sed 's/\x1b\[[0-9;]*m//g' $O/$f.raw | grep "^TRF" | cut -c1-1200; }
case "$1" in
  # the slot gorge and its corner: about 1,400 points, 190,000 cases
  1) run gorge 0.5 49,62,860,920 300 ;;
  # the drill yard and the lane (KD, W1, W2, K3, W3 in one box): about 2,000 points, 265,000 cases. STEP WIDENED TO 1 m: at 0.5 m it is over 1,000,000
  2) run yard-lane 1 -40,61.5,788.6,831.5 300 ;;
  # the garden (K5 with W4, the moat and the terrace's face), the gorge stair (the south end of K5-K9), the hall stair (S3), S4's stairwell (K7):
  # about 1,250 + 225 + 60 + 200 points, 235,000 cases. STEP WIDENED TO 1 m: at 0.5 m it is over 900,000
  3) run garden 1 -28,38,833,900 200
     run gorge-stair 1 38,62,836.5,860 45
     run hall-stair 1 -37,-32,864,876 15
     run s4-stair 1 -32.6,-22,903.6,934.4 40 ;;
  # the forecourt (K8) and the upper ward (K9): about 870 + 640 points, 205,000 cases. STEP WIDENED TO 0.75 m: at 0.5 m it is about 460,000
  4) run forecourt 0.75 -21.4,21.4,906,934.5 170
     run upper-ward 0.75 22,60,916,954 130 ;;
  *) echo "TRF no part '$1'"; bad=1 ;;
esac
echo "TRF part $1 done, bad $bad"; exit $bad
