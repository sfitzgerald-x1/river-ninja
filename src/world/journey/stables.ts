// THE FORTRESS's STABLES (the user, 2026-12-22, on the village before the Shogun's gate: "The village in front of the fortress
// should be more of a stable, rather than a proper village, it would be more thematic - people dont live outside the walls
// traditionally"). One step of the new valley's build (`newValley.ts`), after the lift, on the finished ground: leg 4's own
// village is built as before and turned into the yard here, so leg 4 and every level without the valley stay as they are.
//
//  - three houses go (the lodging, the watchtower, the storehouse: they stand where the rock face comes, foot to foot 10 m from
//    (58, 703) to (12, 684) and up the gorge's rim); their ids are left unused;
//  - the teahouse becomes THE LONG STABLE, the farmhouse THE HAY BARN, on their footprints; THE SMITH's AND TACK SHED is new;
//  - a yard beside the gate road (a trough, hitching rails, two carts, hay) and a fenced paddock west of it;
//  - THE ARCHER (2209) leaves with the watchtower. A board on the barn's ridge is ready for him (the Lead's ruling: he may neither see nor
//    notice a player at the landing or on the broken bridge — the rock face stands between), but he and it are switched off: the yard
//    is the four gatekeepers' (gatekeepers.ts).
//
// Every record it removes, adds or changes is in the stretch's `replaced` list (by 'the stables').
import type { Decor, Level, Solid } from '../../core/contract';
import { box3, yawOf, type Box3 } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import type { StretchRecord } from '../stretch';
import { GATEKEEPERS, GATEKEEPERS_ON } from './gatekeepers';
import { Parts } from './kit';
import type { LegStructures } from './types';

export const STABLES_ON = { on: true };
/** the archer on the barn. OFF, since the yard became the gatekeepers': neither he nor his board is on the level. (Switched on, he keeps
 *  the forest owner's and the lead's conditions: `stablesArcher.test.ts`, `stablesYard.test.ts`) */
export const STABLES_ARCHER = { on: false };
const BY = 'the stables';

/** The yard's ink cache: its id is FIXED (saves name the spent ones). Counted up from the highest, it changed with every cache built before it.
 *  From 100 up, by World Construction: the older lines count from 1 */
export const YARD_CACHE_ID = 100;

export const STABLES = {
  /** the village's houses by their bodies' centres (the stretched map) */
  gone: { lodging: [45, 699], watchtower: [53.25, 697.25], 'village storehouse': [16, 690] } as Record<string, [number, number]>,
  kept: { teahouse: { at: [42, 713], tag: 'stable-long' }, farmhouse: { at: [16, 716], tag: 'stable-barn', lower: 0.7, to: [7, 718] } } as Record<string, { at: [number, number]; tag: string; lower?: number; to?: [number, number] }>,
  // (`to`: THE HAY BARN STANDS 9 m WEST of the farmhouse it was: there it hid the gate and the sorcerer from the road, and whoever comes in
  // is to see all four gatekeepers, the gate and its lock in one picture before the first blow (the forest owner, 2026-12-22); and 2 m
  // north, or its roof's edge just covers the lock from the road)
  // (`lower`: the barn's walls 2.7 m, not 3.4: the rock face's crest, 89.3, must stand 9.5 m over every place he can stand within 50 m
  // (the lead's reach rules, 2026-12-22 09:50); the archer's board on this roof is the highest)
  shed: { name: "the smith's shed", tag: 'stable-shed', at: [42, 726] as [number, number], w: 6, d: 6, h: 3.4 },
  /** the lookout board on the barn's ridge (it runs along z): level, 1.8 × 2.4 m */
  lookout: { hx: 0.9, hz: 1.2, thick: 0.12 },
  archer: 2209,
  /** the paddock's rails, their opening on the road's side by the old well */
  paddock: { x0: -12, x1: 2, z0: 696, z1: 720, h: 1, thick: 0.12, gate: [706, 710] as [number, number], piece: 3.5 },
  yard: { x0: 4, x1: 36, z0: 696, z1: 732 },
  /** [tag, x0, z0, x1, z1, height] — each ≥ 1.6 m from every other solid (no slot that holds a body) */
  props: [
    ['stable-trough', 33.2, 711, 34, 714, 0.7],
    ['stable-rail', 30.5, 709, 30.64, 716, 1],
    ['stable-cart', 31, 704, 32.8, 707, 1.3],
    ['stable-cart', 34.4, 724, 36.2, 727, 1.3],
    ['stable-hay', 14, 707.6, 17, 709.6, 1.6],
    // THE GATEKEEPERS' COVER against the sorcerer's bolts (gatekeepers.ts): each a line of its own, to be moved as the fights ask
    ['stable-crates', 20, 709, 21.8, 710.8, 1.6],
    ['stable-crates', 18, 727, 19.8, 728.8, 1.6],
    ['stable-hay', 30, 729.5, 32.5, 731, 1.6],
    // (the stack that stood out by the cliff, among the bamboo; the user: "move the hay back towards the stables and out of the bamboo": in the
    //  paddock, flush with its eastern rail, before the barn)
    ['stable-hay', 0.28, 715, 1.88, 718, 1.6],
  ] as [string, number, number, number, number, number][],
  /** COVER beside the trail south of the rock face, as if left on the way here (the forest owner: an enemy on the open ground
   *  must be approachable from behind, through cover; the trail coder's spots, map v9): a crouching player close behind one is
   *  hidden from the enemy it is named for. [tag, x0, z0, x1, z1, height, round]. `slideTop` (contract #470, ≤ 1.5 m across): no
   *  place to stand and no hold, so none shortens the climb up the rock face */
  cover: [
    ['stable-cart', -5.55, 671.1, -4.05, 674.1, 1.3], // blue 3, (8, 669.9)
  ] as [string, number, number, number, number, number, boolean][],
  /** the village's snow reeds, both strips, drawn and hiding alike: before the teahouse, where the stalls open, and along the bank
   *  between the barn and the well, a sneaking line past a square nobody watched (the captain: out of place on trampled ground) */
  reeds: [{ x0: 35, x1: 37.5, z0: 703.5, z1: 720.5 }, { x0: 9, x1: 11.5, z0: 695.5, z1: 712.5 }],
  /** where the road's torii stands (its two posts) */
  torii: { x0: -5, x1: 5, z0: 680, z1: 692 },
  /** the stone lantern that stood 0.7 m from the middle of the road: to the road's east edge */
  lantern: { from: [24, 712] as [number, number], to: [27.2, 710] as [number, number] },
  names: { shrine: ['Village shrine', 'Stables shrine'], section: ['leg4-village', 'Leg 4: the stables'] },
} as const;

export interface StablesRecord {
  removed: number[];
  added: { id: number; tag: string; box: Box3 }[];
  archer: { x: number; y: number; z: number };
  /** the ground's spread under the shed (m) */
  shedGround: { min: number; max: number };
}
export const STABLES_OF = new WeakMap<Level, StablesRecord>();

const mid = (b: Box3) => ({ x: (b.min.x + b.max.x) / 2, z: (b.min.z + b.max.z) / 2 });

export function addStables(level: Level, parts?: { legs: LegStructures[] } | null, rec?: StretchRecord): StablesRecord | null {
  if (!STABLES_ON.on) return null;
  const S = STABLES;
  const replaced = rec ? (rec.replaced ??= []) : [];
  const leg4 = parts?.legs.find((l) => l.leg === 4);
  const checks = leg4?.checks;
  const houseAt = (name: string, [x, z]: readonly [number, number]): Solid[] => {
    const body = level.solids.find((s) => s.leg === 4 && s.group !== undefined && s.material === 'wood' && s.tag !== 'porch' && s.box.max.y - s.box.min.y > 2.5 && Math.hypot(mid(s.box).x - x, mid(s.box).z - z) < 0.3);
    if (!body) throw new Error(`the stables: no ${name} at (${x}, ${z})`);
    return level.solids.filter((s) => s.leg === 4 && s.group === body.group && Math.hypot(mid(s.box).x - x, mid(s.box).z - z) < 8);
  };
  const drop = (ss: readonly Solid[]) => {
    const ids = new Set(ss.map((s) => s.id));
    level.solids = level.solids.filter((s) => !ids.has(s.id));
    for (const id of ids) replaced.push({ kind: 'solid', id, by: BY, removed: true });
    return [...ids];
  };
  const dropDecor = (gone: (d: Decor) => boolean) => {
    level.decor = level.decor.filter((d) => !gone(d) || !replaced.push({ kind: 'decor', id: d.id, by: BY, removed: true }));
  };
  const within = (p: { x: number; z: number }, r: { x0: number; x1: number; z0: number; z1: number }, m = 0) => p.x > r.x0 - m && p.x < r.x1 + m && p.z > r.z0 - m && p.z < r.z1 + m;

  // 1. THE HOUSES: three go, two are kept under their new names
  const removed: number[] = [];
  for (const [name, at] of Object.entries(S.gone)) {
    removed.push(...drop(houseAt(name, at)));
    dropDecor((d) => d.tag === 'village-front' && Math.hypot(d.pos.x - at[0], d.pos.z - at[1]) < 0.3);
  }
  for (const [name, k] of Object.entries(S.kept)) {
    const body = houseAt(name, k.at).find((s) => s.tag !== 'porch' && s.tag !== 'village-roof')!;
    body.tag = k.tag;
    replaced.push({ kind: 'solid', id: body.id, by: BY });
    if (k.lower) {
      const down = (b: Box3, floor: boolean): Box3 => ({ min: { ...b.min, y: b.min.y - (floor ? k.lower! : 0) }, max: { ...b.max, y: b.max.y - k.lower! } });
      for (const s of houseAt(name, k.at)) if (s.tag === 'village-roof') (s.box = down(s.box, true)), replaced.push({ kind: 'solid', id: s.id, by: BY });
      body.box = down(body.box, false);
      if (checks) checks.buildings = checks.buildings.map((b) => (b.name === name ? { ...b, body: down(b.body, false) } : b));
    }
    if (k.to) {
      // (whole, as it stands: its walls as high over the highest ground under them, its floor and porch let into the lowest)
      const G = new Parts(level.terrain, 4, 0);
      const [dx, dz] = [k.to[0] - k.at[0], k.to[1] - k.at[1]];
      const under = (b: Box3) => G.range(b.min.x, b.min.z, b.max.x, b.max.z);
      const moved = (b: Box3): Box3 => ({ min: { x: b.min.x + dx, y: b.min.y, z: b.min.z + dz }, max: { x: b.max.x + dx, y: b.max.y, z: b.max.z + dz } });
      const dy = Math.round((under(moved(body.box)).max - under(body.box).max) * 1000) / 1000;
      for (const s of houseAt(name, k.at)) {
        const b = moved(s.box);
        s.box = { min: { ...b.min, y: s.tag === 'village-roof' ? b.min.y + dy : under(b).min - 0.13 }, max: { ...b.max, y: b.max.y + dy } };
        replaced.push({ kind: 'solid', id: s.id, by: BY });
      }
      if (checks) checks.buildings = checks.buildings.map((b) => (b.name === name ? { ...b, body: body.box } : b));
    }
  }

  // 2. THE GROUND THEY STAND ON: loose rocks, trunks and undergrowth out of the yard, the shed and along the paddock's rails
  const P = new Parts(level.terrain, 4, level.solids.reduce((m, s) => Math.max(m, s.group ?? 0), 0) + 1);
  const Q = S.paddock;
  const shedRect = { x0: S.shed.at[0] - 4.5, x1: S.shed.at[0] + 4.5, z0: S.shed.at[1] - 4.5, z1: S.shed.at[1] + 4.5 };
  const barnAt = S.kept.farmhouse.to ?? S.kept.farmhouse.at;
  const barnRect = { x0: barnAt[0] - 4.5, x1: barnAt[0] + 4.5, z0: barnAt[1] - 4.5, z1: barnAt[1] + 4.5 };
  const onRails = (p: { x: number; z: number }, m: number) => within(p, Q, m) && !within(p, { x0: Q.x0 + 2 * m, x1: Q.x1 - 2 * m, z0: Q.z0 + 2 * m, z1: Q.z1 - 2 * m }, m);
  const cleared = (p: { x: number; z: number }, m: number) => within(p, S.yard, m) || within(p, shedRect, m) || within(p, barnRect, m) || onRails(p, m) || S.cover.some(([, x0, z0, x1, z1]) => within(p, { x0, x1, z0, z1 }, m));
  const natural = (s: Solid) => s.tag === 'trunk' || (s.material === 'rock' && (s.tag === undefined || s.tag === 'rock'));
  removed.push(...drop(level.solids.filter((s) => natural(s) && cleared(mid(s.box), 1.5))));
  dropDecor((d) => ['pine', 'bamboo', 'grass', 'reeds', 'rock', 'maple', 'blossom'].includes(d.kind) && (cleared(d.pos, 0.6) || S.reeds.some((r) => within(d.pos, r))));
  level.zones = level.zones.filter((z) => !(z.kind === 'grass' && S.reeds.some((r) => within(mid(z.box), r))) || !replaced.push({ kind: 'zone', id: z.id, by: BY, removed: true }));

  for (const d of level.decor)
    if (d.kind === 'stoneLantern' && Math.hypot(d.pos.x - S.lantern.from[0], d.pos.z - S.lantern.from[1]) < 0.3) {
      const [x, z] = S.lantern.to;
      d.pos = { x, y: P.hf.height(x, z), z };
      replaced.push({ kind: 'decor', id: d.id, by: BY });
    }

  // THE TORII ON THE ROAD: its posts' tops (≈ 5 m) are no place to stand or hold: from one, Phase took him to y 87, 2 m under the
  // rock face's crest (the movement audit). It lifts him as high 15 m away as 3 m away, so the tops change and the torii stays
  for (const s of level.solids)
    if (s.tag === 'torii-post' && within(mid(s.box), S.torii)) (s.slideTop = true), replaced.push({ kind: 'solid', id: s.id, by: BY });

  // 3. WHAT IS NEW
  const shedGround = P.range(S.shed.at[0] - 3, S.shed.at[1] - 3, S.shed.at[0] + 3, S.shed.at[1] + 3);
  const shed = P.house(S.shed.name, S.shed.tag, S.shed.at[0], S.shed.at[1], S.shed.w, S.shed.d, S.shed.h, '-x');
  // (no porch: carts and the forge stand at its open front; the front marker says which way it faces)
  P.out.solids.splice(P.out.solids.findIndex((s) => s.tag === 'porch'), 1);
  P.decor('house', S.shed.at[0], S.shed.at[1], { y: shedGround.max, yaw: -Math.PI / 2, tag: 'village-front' });
  const low = (tag: string, x0: number, z0: number, x1: number, z1: number, h: number) => {
    const g = P.range(x0, z0, x1, z1);
    P.solid(box3(x0, g.min - 0.13, z0, x1, g.max + h, z1), 'wood', { tag });
  };
  const rail = (x0: number, z0: number, x1: number, z1: number) => {
    const L = Math.max(x1 - x0, z1 - z0);
    const n = Math.max(1, Math.round(L / Q.piece));
    for (let i = 0; i < n; i++) {
      const a = (L * i) / n;
      const b = (L * (i + 1)) / n;
      if (x1 - x0 > z1 - z0) low('stable-fence', x0 + a, z0, x0 + b, z0 + Q.thick, Q.h);
      else low('stable-fence', x0, z0 + a, x0 + Q.thick, z0 + b, Q.h);
    }
  };
  rail(Q.x0, Q.z0, Q.x1, Q.z0);
  rail(Q.x0, Q.z1 - Q.thick, Q.x1, Q.z1 - Q.thick);
  rail(Q.x0, Q.z0 + Q.thick, Q.x0, Q.z1 - Q.thick);
  rail(Q.x1 - Q.thick, Q.z0 + Q.thick, Q.x1 - Q.thick, Q.gate[0]);
  rail(Q.x1 - Q.thick, Q.gate[1], Q.x1 - Q.thick, Q.z1 - Q.thick);
  for (const [tag, x0, z0, x1, z1, h] of S.props) low(tag, x0, z0, x1, z1, h);
  for (const [tag, x0, z0, x1, z1, h, round] of S.cover) {
    low(tag, x0, z0, x1, z1, h);
    const s = P.out.solids[P.out.solids.length - 1];
    s.slideTop = true;
    if (round) s.shape = 'cylinder';
  }
  const barn = houseAt('farmhouse', barnAt);
  // NO ROOF OF THE YARD IS A PLACE TO STAND, with or without the gatekeepers (the captain, the lead): barn, long stable and shed slide him off,
  // course by course, down to the ground (allowed wider than the fence by name: src/world/slideTop.ts). From the barn's ridge the rock's
  // crest would stand only 8.7 m over him, and the lead asks for 9.5 (gatekeepers.test.ts)
  if (!STABLES_ARCHER.on) {
    // (the gatekeepers' shut gate needs it: barn ridge would leave only 8.7 m under the crest vs the 9.5 m rule)
    for (const s of [...barn, ...houseAt('teahouse', S.kept.teahouse.at)]) if (s.tag === 'village-roof') (s.slideTop = true), replaced.push({ kind: 'solid', id: s.id, by: BY });
    for (const s of P.out.solids) if (s.tag === 'village-roof') s.slideTop = true;
  }
  const ridge = barn.filter((s) => s.tag === 'village-roof').reduce((m, s) => (s.box.max.y > m.box.max.y ? s : m)).box;
  const c = mid(ridge);
  if (STABLES_ARCHER.on) P.solid(box3(c.x - S.lookout.hx, ridge.max.y, c.z - S.lookout.hz, c.x + S.lookout.hx, ridge.max.y + S.lookout.thick, c.z + S.lookout.hz), 'wood', { tag: 'stable-lookout' });

  const added: StablesRecord['added'] = [];
  let sid = level.solids.reduce((m, s) => Math.max(m, s.id), Math.max(0, ...removed)) + 1;
  for (const { key: _key, ...s } of P.out.solids) {
    level.solids.push({ ...s, id: sid, leg: 4 });
    added.push({ id: sid, tag: s.tag ?? '', box: s.box });
    replaced.push({ kind: 'solid', id: sid++, by: BY, added: true });
  }
  let did = Math.max(level.decor.reduce((m, d) => Math.max(m, d.id), 0), ...replaced.filter((q) => q.kind === 'decor').map((q) => Number(q.id))) + 1;
  for (const d of P.out.decor) {
    level.decor.push({ ...d, id: did, leg: 4 });
    replaced.push({ kind: 'decor', id: did++, by: BY, added: true });
  }

  // 4. THE ARCHER on his board, facing the road he watches
  const pos = { x: c.x, y: ridge.max.y + S.lookout.thick, z: c.z };
  const archer = level.spawns.enemies.find((e) => e.id === S.archer);
  const member = leg4?.squads.find((q) => q.key === 'tower')?.members[0];
  if (archer) {
    const w = archer.watch ?? [];
    const look = { x: w.reduce((m, p) => m + p.x, 0) / (w.length || 1), z: w.reduce((m, p) => m + p.z, 0) / (w.length || 1) };
    for (const e of [archer, member]) if (e) (e.pos = { ...pos }), (e.yaw = yawOf({ x: look.x - pos.x, y: 0, z: look.z - pos.z }));
    replaced.push({ kind: 'enemy', id: S.archer, by: BY, ...(STABLES_ARCHER.on ? {} : { removed: true }) });
    if (!STABLES_ARCHER.on) {
      level.spawns.enemies = level.spawns.enemies.filter((e) => e !== archer);
      if (leg4) leg4.squads = leg4.squads.filter((q) => q.key !== 'tower');
    }
  }

  // 5. THE NAMES THE PLAYER SEES
  for (const q of level.checkpoints) if (q.name === S.names.shrine[0]) (q.name = S.names.shrine[1]), replaced.push({ kind: 'checkpoint', id: q.id, by: BY });
  for (const list of [level.sections, leg4?.sections]) for (const q of list ?? []) if (q.id === S.names.section[0]) q.name = S.names.section[1];
  for (const q of leg4?.checkpoints ?? []) if (q.name === S.names.shrine[0]) q.name = S.names.shrine[1];
  for (const q of checks?.shrines ?? []) if (q.name === S.names.shrine[0]) q.name = S.names.shrine[1];
  if (checks) {
    checks.buildings = [...checks.buildings.filter((b) => !(b.name in S.gone)), shed];
    checks.roofLines = checks.roofLines.filter((r) => !r.houses.some((h) => h in S.gone));
    // THE WAY UP TO THE ARCHER: the barn's own roof — its eave is a jump-grab from the yard, its courses steps up to his board
    // (with Phase, straight from the ground: the lead's yes). The validator proves it as it does every roof line
    if (STABLES_ARCHER.on) checks.roofLines.push({ name: "the barn's roof", houses: ['farmhouse'], archerOn: 'farmhouse' });
  }

  // 6. THE GATEKEEPERS' INK CACHE (gatekeepers.ts), while they hold the yard
  if (GATEKEEPERS_ON.on) {
    const [x, z] = GATEKEEPERS.cache.at;
    (level.pickups ??= []).push({ id: YARD_CACHE_ID, leg: 4, kind: 'pip', pos: { x, y: P.hf.height(x, z), z } });
  }

  const record: StablesRecord = { removed, added, archer: pos, shedGround };
  STABLES_OF.set(level, record);
  return record;
}
/** how high the ground lies at (x, z): the probe's and the tests' */
export const groundAt = (level: Level) => { const hf = new Heightfield(level.terrain); return (x: number, z: number) => hf.height(x, z); };
