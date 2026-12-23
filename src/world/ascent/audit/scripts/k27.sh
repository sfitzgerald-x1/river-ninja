#!/bin/bash
# holes at the seals (with holes planted in the seals), the forts' doors and courts, the palace's gates and courts up to the garden gate: seed 1, main ee00e5f3
S=/Users/scott/workspace/river-ninja-arena-audit-out/hole; cd /Users/scott/workspace/river-ninja-arena-audit-holes
COMMIT=$(git rev-parse --short HEAD) SEED=1 OUT=$S/out15/holes-s1.json node node_modules/vitest/vitest.mjs run --testTimeout=14400000 --maxWorkers=1 src/world/ascent/audit/holes.probe.test.ts 2>&1 | sed 's/\x1b\[[0-9;]*m//g' | grep -E 'HOLES|×|Error|Tests |Duration' | cut -c1-420
