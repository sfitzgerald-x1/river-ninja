#!/bin/bash
# limited.sh <seconds> <vitest args…>: one vitest run, stopped at <seconds> by its OWN process group id only (never a name pattern).
s=$1; shift
set -m
node node_modules/vitest/vitest.mjs run --maxWorkers=1 "$@" & p=$!
( sleep "$s"; echo "[limited] stopped at ${s}s"; kill -TERM -- -$p; sleep 5; kill -KILL -- -$p ) 2>/dev/null & w=$!
trap 'kill -TERM -- -$p 2>/dev/null; kill -TERM -- -$w 2>/dev/null' TERM INT HUP
wait $p; rc=$?
kill -TERM -- -$w 2>/dev/null
exit $rc
