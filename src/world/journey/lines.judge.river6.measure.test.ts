// MEASURE ONLY: lines.judge.testkit.ts
import { expect, it } from 'vitest';
import { judge } from './lines.judge.testkit';
it('judge: river6', () => { judge(true, 6, true); expect(true).toBe(true); }, 3_000_000);
