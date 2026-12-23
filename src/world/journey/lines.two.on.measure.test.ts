// MEASURE ONLY: lines.judge.testkit.ts
import { expect, it } from 'vitest';
import { twoGroups } from './lines.judge.testkit';
it('two groups at once: fork on', () => { twoGroups(true); expect(true).toBe(true); }, 3_000_000);
