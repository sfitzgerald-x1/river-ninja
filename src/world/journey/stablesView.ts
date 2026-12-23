// For the older leg-4 tests: does the village's watchtower still stand on this level? It does when leg 4 is composed alone and when
// the new valley is off. Where it does not, ./stables.ts must have taken it out ON RECORD (the stretch's `replaced`): a tower gone
// for any other reason fails the test that asks (World Terrain's condition, 2026-12-22).
import type { Level } from '../../core/contract';
import { STRETCH_OF } from '../stretch';
import { STABLES } from './stables';

export function towerStands(level: Level): boolean {
  const rec = STRETCH_OF.get(level);
  if (!rec) return true; // (leg 4 composed alone: never stretched, no valley)
  const [x, z] = STABLES.gone.watchtower;
  const over = level.solids.filter((s) => s.leg === 4 && s.material === 'wood' && x > s.box.min.x && x < s.box.max.x && z > s.box.min.z && z < s.box.max.z);
  if (over.length) return true;
  if (!(rec.replaced ?? []).some((q) => q.kind === 'solid' && q.removed && q.by === 'the stables')) throw new Error('the watchtower is gone, and the stables did not record taking it out');
  return false;
}
/** the shrine beside the road, under either of its names */
export const isRoadShrine = (c: { shrine?: unknown; name?: string }): boolean => !!c.shrine && (STABLES.names.shrine as readonly string[]).includes(c.name ?? '');
/** the archer, where the tower is gone: not in the level, or on the barn's board */
export function barnArcherProblem(level: Level): string | null {
  const a = level.spawns.enemies.find((e) => e.id === STABLES.archer);
  if (!a) return null;
  const board = level.solids.find((s) => s.tag === 'stable-lookout');
  if (!board) return 'no lookout board on the barn';
  const b = board.box;
  return a.pos.x > b.min.x && a.pos.x < b.max.x && a.pos.z > b.min.z && a.pos.z < b.max.z && Math.abs(a.pos.y - b.max.y) < 0.05 ? null : `archer ${a.id} at (${a.pos.x}, ${a.pos.y}, ${a.pos.z}) is not on the board`;
}
