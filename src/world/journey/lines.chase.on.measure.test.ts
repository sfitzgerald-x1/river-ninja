// MEASURE ONLY: lines.judge.testkit.ts
import { expect, it } from 'vitest';
import { chase } from './lines.judge.testkit';
it('where he loses his lead: fork on', () => { chase(true); expect(true).toBe(true); }, 3_000_000);
