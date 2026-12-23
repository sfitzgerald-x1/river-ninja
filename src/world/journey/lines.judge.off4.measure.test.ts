// MEASURE ONLY: lines.judge.testkit.ts
import { expect, it } from 'vitest';
import { judge } from './lines.judge.testkit';
it('judge: fork off, 4 hearts', () => { judge(false, 4); expect(true).toBe(true); }, 3_000_000);
