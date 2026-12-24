// THE SAKURA MAZE OFF IS THE LEVEL WITHOUT IT: its switches ship on, all alike; switched off, a build with it on leaves nothing behind for the next one, no record
// names it. (Its ground has a switch of its own so that lateEdits.test.ts can judge the fill without the maze: the two ship alike.) Each level is compared field by field, by hash, every number in full. (That the
// level without it is main's own: palaceOff.test.ts.) SEEDS=1,2,… for others than 1–3.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { buildJourney } from '../ascent/journey';
import { CAMPFIRE_GROUND_ON } from '../campfireGround';
import { SAKURA_HIDDEN_ON } from './sakuraHidden';
import { SAKURA_BANK_ON } from '../sakuraBank';
import { SAKURA_GROUND_ON } from '../sakuraGround';
import { CAMPFIRE_ON } from './campfire';
import { CAMP_WOODS } from './campWoods';
import { SAKURA_MAZE_ON } from './sakuraMaze';
import { SUMMER_WOOD } from './summerWood';

/** as shipped: read before anything here sets them */
const SWITCHES = { maze: SAKURA_MAZE_ON, ground: SAKURA_GROUND_ON, bank: SAKURA_BANK_ON, hidden: SAKURA_HIDDEN_ON, campfire: CAMPFIRE_ON, campfireGround: CAMPFIRE_GROUND_ON };
const SHIPPED = Object.fromEntries(Object.entries(SWITCHES).map(([k, s]) => [k, s.on]));
const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const SEEDS = env.SEEDS ? env.SEEDS.split(',').map(Number) : [1, 2, 3];

/** all six together: what any of them left behind would show in the next build */
const build = (seed: number, on: boolean): Level => {
  const all = Object.values(SWITCHES), was = all.map((s) => s.on);
  for (const s of all) s.on = on;
  try { return buildJourney(seed); } finally { all.forEach((s, i) => (s.on = was[i])); }
};
const hash = async (v: unknown): Promise<string> =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(v))))].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
/** a hash for every field the level has, so a difference names its field (and one added later counts too) */
const digest = async (l: Level): Promise<Record<string, string>> => {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(l)) if (v !== undefined) out[k] = await hash(v);
  return out;
};

/** every tag of the maze's in the level, wherever it hangs. The woods behind the bandit camp and the summer's three groves (#861) may use its two cherries: there, and on
 *  decor only; none of their boxes lies on the maze's ground */
const GROVES = [CAMP_WOODS.box, ...[SUMMER_WOOD.pool.box, SUMMER_WOOD.terrace.box, SUMMER_WOOD.grove.box].map(([x0, z0, x1, z1]) => ({ x0, z0, x1, z1 }))];
const tagged = (l: Level): string[] => {
  const out: string[] = [];
  const camps = (tag: string, p?: Vec3) => (tag === 'sakura-trail' || tag === 'sakura-wall') && !!p && GROVES.some((W) => p.x >= W.x0 && p.x <= W.x1 && p.z >= W.z0 && p.z <= W.z1);
  const walk = (field: string, v: unknown): void => {
    if (!v || typeof v !== 'object') return;
    const { tag, pos } = v as { tag?: unknown; pos?: Vec3 };
    if (typeof tag === 'string' && /^(sakura-|king-wall|camp-watch-)/.test(tag) && !(field === 'decor' && camps(tag, pos))) out.push(`${field}: ${tag}`);
    for (const q of Object.values(v)) walk(field, q);
  };
  for (const [field, v] of Object.entries(l)) if (field !== 'terrain' && field !== 'farTerrain') walk(field, v); // (numbers only)
  return [...new Set(out)];
};

describe('with the sakura maze off, nothing of it is left', () => {
  it('ships on: the maze, its ground and hidden path, the campfire and its ground', () => expect(SHIPPED).toEqual({ maze: true, ground: true, bank: true, hidden: true, campfire: true, campfireGround: true }));

  it.each(SEEDS)('seed %i: the same level before and after a build with the maze on; no record names it', async (seed) => {
    const first = build(seed, false), was = await digest(first);
    expect(tagged(first)).toEqual([]);

    // (and both looks do see the maze when it is there)
    const maze = build(seed, true), on = await digest(maze);
    for (const k of ['solids', 'decor', 'spawns', 'paths', 'barredGates']) expect(on[k], k).not.toBe(was[k]);
    expect(tagged(maze)).toEqual(expect.arrayContaining(['solids: king-wall', 'solids: sakura-toll-wall', 'decor: sakura-trail']));

    expect(await digest(build(seed, false)), 'after it').toEqual(was);
  }, 600_000);
});
