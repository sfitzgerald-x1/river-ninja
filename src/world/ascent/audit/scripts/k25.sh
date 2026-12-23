#!/bin/bash
# the palace, seed 1, on the head meant for main (cc670c87), the generous search: what STAYS (the Lead 44fa92bf: from the garden gate on everything is rebuilt): three states + the control
S=/Users/scott/workspace/river-ninja-arena-audit-out/hole; cd $S/m13
SEED=1 STAGES=0,1,2 OUT=$S/out13/palace-s1-first.json node node_modules/vitest/vitest.mjs run --testTimeout=14400000 --maxWorkers=1 src/world/ascent/palace.probe.test.ts 2>&1 | sed 's/\x1b\[[0-9;]*m//g' | grep -E '×|Error|Tests |Duration' | cut -c1-300
