set -eu
mkdir -p shots
node_modules/.bin/vite --host 127.0.0.1 --port 5197 --strictPort >shots/vite.log 2>&1 & pid=$!
trap 'kill $pid' EXIT
export SHOT_BASE=http://127.0.0.1:5197/
curl -fs --retry-connrefused --retry 4 "$SHOT_BASE" >/dev/null
node scripts/shot.mjs "docs/art/palace-study/study.html?$1" "shots/$1.png" --wait 16000 --size 1781x1600
sips -Z 1360 "shots/$1.png" --out "shots/$1-preview.png"