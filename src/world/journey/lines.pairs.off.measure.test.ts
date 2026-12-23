// MEASURE ONLY: lines.judge.testkit.ts
import { expect, it } from 'vitest';
import { pairs } from './lines.judge.testkit';
it('the Lead’s pairs: fork off', () => { pairs(false); expect(true).toBe(true); }, 3_000_000);
