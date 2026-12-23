#!/bin/bash
S=/Users/scott/workspace/river-ninja-arena-audit-out/hole
r() { node node_modules/vitest/vitest.mjs run --testTimeout=14400000 --maxWorkers=1 $1 2>&1 | sed 's/\x1b\[[0-9;]*m//g' | grep -E '×|Error|Tests |Duration' | cut -c1-300; }
cd $S/m14; for s in 1 2; do SEED=$s OUT=$S/out15/tops-s$s.json r src/world/ascent/tops.probe.test.ts; done; (cd $S/m15; for s in 1 2; do SEED=$s OUT=$S/out15/tops-gate2-s$s.json r src/world/ascent/tops.probe.test.ts; done); echo "level read $(date -u +%H:%M:%S)"
cd $S/m14; for s in 1 2; do SEED=$s NOCONTROL=1 STAGES=0 OUT=$S/out15/west-s$s.json r src/world/ascent/west.probe.test.ts; done; echo "search done $(date -u +%H:%M:%S)"
