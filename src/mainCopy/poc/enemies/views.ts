// Pure helpers of the enemies POC (unit-tested in views.test.ts; no DOM, no three).
import type { Actor, CharacterView } from '../../core/contract';
import { isNinja } from '../../mechanics/enemies';

/** Views to render this frame: every actor except ninjas whose corpse time has expired ('dead' and 'assassinated'). */
export function renderableViews(actors: readonly Actor[]): CharacterView[] {
  return actors.filter((a) => !(isNinja(a) && a.corpseExpired())).map((a) => a.view());
}

/** `?spot=` URL value → a valid spot index (integers only; anything else → 0). */
export function parseSpot(raw: string | null, count: number): number {
  const n = Math.trunc(Number(raw ?? 0));
  return Number.isFinite(n) ? Math.min(count - 1, Math.max(0, n)) : 0;
}
