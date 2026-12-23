// MEASURE ONLY: lines.judge.testkit.ts
import { expect, it } from 'vitest';
import { mouth } from './lines.judge.testkit';
it('his steps at the mouth of the footbridge', () => { mouth(); expect(true).toBe(true); }, 3_000_000);
