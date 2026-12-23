// MEASURE ONLY: lines.oldwalker.testkit.ts
import { expect, it } from 'vitest';
import { judge } from './lines.oldwalker.testkit';
it('the old walker on the straightened trail, fork off', () => { judge(false, 6); expect(true).toBe(true); }, 3_000_000);
