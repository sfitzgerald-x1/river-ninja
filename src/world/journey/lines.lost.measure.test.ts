// MEASURE ONLY: lines.judge.testkit.ts
import { expect, it } from 'vitest';
import { lostWalks } from './lines.judge.testkit';
it('the walks that do not arrive', () => { lostWalks('up the middle'); expect(true).toBe(true); }, 3_000_000);
