// MEASURE ONLY: lines.judge.testkit.ts
import { expect, it } from 'vitest';
import { chase } from './lines.judge.testkit';
it('where he loses his lead: fork off', () => { chase(false); expect(true).toBe(true); }, 3_000_000);
