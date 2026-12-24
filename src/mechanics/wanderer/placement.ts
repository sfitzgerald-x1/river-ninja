// THE RONIN's PLACEMENT CHECK, for the level validators (the mechanics lead's ruling, 2026-12-22): a post of his in clear line of a
// resume shrine is unlawful within `RONIN_POST_CLEAR` m. From a shrine's ground no attack of his may answer, so a post in its line of
// fire would only be a target. Pure: a level in, problems out ([] = lawful).
import type { Level } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import type { ShrineQuiet } from '../shared/shrineQuiet';
import { WANDERER as W, WANDERER_AI as AI } from './tuning';

/** m between a shrine and a post of his in clear line of it. MEASURED, thrown from the near edge of its ground at a ronin who has
 *  not noticed: at 30 m a shuriken and Fire still hit him, at 33 m a charged Fire does, at 36 m nothing. */
export const RONIN_POST_CLEAR = 36;

/** Every ronin post (patrol points too) outside the ground its level drew for him, or in clear line of a resume shrine's ground, nearer than RONIN_POST_CLEAR. */
export function roninPostProblems(level: Level, phys: PhysicsWorld = new PhysicsWorld(level)): string[] {
  const out: string[] = [];
  const shrines = (level.checkpoints ?? []).filter((c) => c.shrine === true);
  for (const s of level.spawns.enemies) {
    if (s.kind !== 'ninja' || s.class !== 'wanderer') continue;
    if (s.ground)
      for (const post of [s.pos, ...(s.patrol ?? [])])
        if (!s.ground.some((b) => post.x >= b.min.x && post.x <= b.max.x && post.z >= b.min.z && post.z <= b.max.z)) out.push(`ronin ${s.id}: post (${post.x.toFixed(1)}, ${post.z.toFixed(1)}) lies outside his own ground (EnemySpawn.ground)`);
    for (const post of [s.pos, ...(s.patrol ?? [])])
      for (const c of shrines) {
        const d = Math.hypot(post.x - c.pos.x, post.z - c.pos.z);
        if (d >= RONIN_POST_CLEAR || !inLine(phys, c.pos, post, (c as ShrineQuiet).quiet)) continue;
        out.push(`ronin ${s.id}: post (${post.x.toFixed(1)}, ${post.z.toFixed(1)}) is ${d.toFixed(1)} m from shrine ${c.id} "${c.name}" in clear line of its ground (at least ${RONIN_POST_CLEAR} m, or out of its sight)`);
      }
  }
  return out;
}
/** Can a player anywhere on the shrine's ground (AI.shrineClear round it; the boxes of one that names its own quiet) see any of a body standing at `post`? */
function inLine(phys: PhysicsWorld, shrine: Vec3, post: Vec3, own?: ShrineQuiet['quiet']): boolean {
  const seesFrom = (x: number, y: number, z: number): boolean => {
    for (const eye of [1.2, 1.6]) for (const h of [0.4, 1.2, W.height - 0.05]) if (phys.lineOfSight({ x, y: y + eye, z }, { x: post.x, y: post.y + h, z: post.z })) return true;
    return false;
  };
  if (own) {
    // (nine places in each box, its corners and its middle among them, on every floor in it)
    for (const { min, max } of own) for (const x of [min.x, (min.x + max.x) / 2, max.x]) for (const z of [min.z, (min.z + max.z) / 2, max.z]) {
      const earth = phys.terrainHeight(x, z);
      for (let y = phys.groundHeight(x, z, max.y).y; y >= min.y && y <= max.y; y = phys.groundHeight(x, z, y - 0.05).y) {
        if (seesFrom(x, y, z)) return true;
        if (y <= earth + 0.05) break;
      }
    }
    return false;
  }
  for (let k = 0; k < 9; k++) {
    const r = k ? AI.shrineClear : 0;
    const x = shrine.x + Math.sin((k * Math.PI) / 4) * r;
    const z = shrine.z + Math.cos((k * Math.PI) / 4) * r;
    const y = phys.groundHeight(x, z, shrine.y + 1).y;
    if (!Number.isFinite(y) || Math.abs(y - shrine.y) > 1.5) continue;
    if (seesFrom(x, y, z)) return true;
  }
  return false;
}
