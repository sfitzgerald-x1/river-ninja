// MEASURE ONLY: lines.judge.testkit.ts
import { expect, it } from 'vitest';
import { judge } from './lines.judge.testkit';
it('judge: fork on, 6 hearts', () => { judge(true, 6); expect(true).toBe(true); }, 3_000_000);
