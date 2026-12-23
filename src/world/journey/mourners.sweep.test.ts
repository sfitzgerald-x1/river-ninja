// A MEASUREMENT, NOT A TEST (never merged): where in the hollow of the mourners' graveyard the player is safe from the white ninja and from
// the knight, and whether the stones cause it or the classes. It prints, and fails only when it measured nothing.
//  - Seven layouts of the stones on seed 1, each its own level and its own `Sim`. The helpers are copied from `mourners.fight.test.ts`.
//  - EVERY PLACE HAS ITS OWN ID for each enemy, the same in every layout: speed, cooldown and dice hang on the id, so two layouts differ by
//    their stones and not by another man.
//  - A STRIKE is what row 5 counts: a leap that ran to its end. Whether its cut reached him is counted apart (`cuts`).
import { describe, expect, it } from 'vitest';
import { BODY_SIZE, FIXED_DT, MAX_WALK_SLOPE_DEG, type Level, type Solid } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { forwardFromYaw, yawOf } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { Sim } from '../../core/sim';
import { Heightfield } from '../../core/terrain';
import { createCombatKit } from '../../mechanics/combat';
import { createHeavy, HEAVY_AI, type HeavyActor } from '../../mechanics/heavy';
import { HEAVY_V2 } from '../../mechanics/heavy/heavy';
import { createPhantom, type PhantomActor } from '../../mechanics/phantom';
import { EVADED } from '../../mechanics/shared/damage';
import { classVariance } from '../../mechanics/shared/enemy';
import { HEAVY } from '../../mechanics/shared/tuning';
import { buildJourney, JOURNEY_PARTS } from '../ascent/journey';
import { realPlayer } from '../realTries.testkit';
import { STRETCH_OF } from '../stretch';
import { inMourners, MOURNERS, MOURNERS_OF, mournersAfterStretch, type Gravestone } from './mourners';

let SEED = 1;
const T = 1_800_000;
type XZ = readonly [x: number, z: number];
const SECOND = Math.round(1 / FIXED_DT);
const ATTACK_DISTANCE = HEAVY_AI.closeRange;
/** the places: every metre */
const [PX0, PX1, PZ0, PZ1] = [109, 122, 551, 575];
/** 1: the knight is tried at every place; 2: at every second one, as on a chessboard (when the file takes too long) */
const KNIGHT_EVERY: number = 1;
const WHITE_SECONDS = 30;
const WHITE_STRIKES = 2;
/** the knight's starts: his post (or the one beside it when the player stands too near), and the two of the fight's row 1 */
const POST: XZ = [112.7, 563.8];
const BESIDE_POST: XZ = [106, 563];
const OTHER_STARTS: readonly XZ[] = [[111.0, 572.8], [112.3, 553.5]];
const [START_MIN, START_MAX] = [4, 13.5];
const STEEP = 35;
const FIRST = 12;

// ---------------------------------------------------------------- the layouts
const at = (list: readonly Gravestone[], [x, z]: XZ): Gravestone => {
  const s = list.find((g) => g.x === x && g.z === z);
  if (!s) throw new Error(`no stone at (${x}, ${z})`);
  return s;
};
const without = (...gone: XZ[]) => (list: readonly Gravestone[]): Gravestone[] => {
  const out = gone.map((q) => at(list, q));
  return list.filter((g) => !out.includes(g));
};
const MOVED: readonly { from: XZ; to: XZ }[] = [
  { from: [120.2, 562.6], to: [121.4, 563.2] },
  { from: [120.4, 560.3], to: [121.4, 559.8] },
];
interface Layout { name: string; stones: (list: readonly Gravestone[]) => readonly Gravestone[]; moved?: readonly { from: XZ; to: XZ }[]; trunks?: boolean }
const LAYOUTS: readonly Layout[] = [
  { name: 'today', stones: (l) => l },
  { name: 'no stones', stones: () => [] },
  { name: 'without the last two', stones: without([120.2, 562.6], [120.4, 560.3]) },
  { name: 'without the middle one', stones: without([118.3, 563.6]) },
  { name: 'without both of these', stones: without([118.3, 563.6], [120.2, 562.6]) },
  { name: 'one tall row', stones: without([118.0, 559.0], [118.0, 561.3], [118.3, 563.6]) },
  {
    name: 'last two at the rock',
    moved: MOVED,
    stones: (l) => {
      const goes = new Map(MOVED.map((m): [Gravestone, XZ] => [at(l, m.from), m.to]));
      return l.map((g) => {
        const to = goes.get(g);
        return to ? { ...g, x: to[0], z: to[1] } : g;
      });
    },
  },
  // (the same stones, but the steering takes them for tree trunks: it looks for the gap beside one, and never for a jump over it.
  // If the knight gets through here and not in `today`, it is the steering that stops him, not the graves)
  { name: 'today, as trunks', stones: (l) => l, trunks: true },
];

// ---------------------------------------------------------------- the level (as in the fight's test)
/** the hollow's floor, row by row: [z, the farthest x] */
const HOLLOW = [[552, 112], [554, 116], [556, 118], [558, 122], [560, 122], [562, 122], [564, 122], [566, 122], [568, 118], [570, 116], [572, 114], [574, 112]];
/** `f` with the place on, the five off and the layout's stones, and everything put back whatever happens */
function switched<R>(layout: Layout, f: () => R): R {
  const was = { on: MOURNERS.on, guards: MOURNERS.guards };
  const graves = MOURNERS.graves as { stones: readonly Gravestone[] };
  const list = graves.stones;
  try {
    graves.stones = layout.stones(list);
    Object.assign(MOURNERS, { on: true, guards: false });
    return f();
  } finally {
    graves.stones = list;
    Object.assign(MOURNERS, was);
  }
}
/** the missing hollow, where World Terrain's is not on this branch */
function lower(L: Level): void {
  const t = L.terrain;
  const i = (x: number, z: number) => Math.round((z - t.originZ) / t.cellSize) * t.cols + Math.round((x - t.originX) / t.cellSize);
  for (const [z, reach] of HOLLOW) for (let x = 112; x <= reach; x += 2) t.heights[i(x, z)] = t.heights[i(110, z)];
}
const built = (layout: Layout): Level =>
  switched(layout, () => {
    const L = buildJourney(SEED);
    if (MOURNERS_OF.get(L)?.missing === 'hollow') {
      lower(L);
      mournersAfterStretch(L, JOURNEY_PARTS.get(L)!, STRETCH_OF.get(L));
    }
    const r = MOURNERS_OF.get(L);
    if (!r || r.missing) throw new Error(`the graveyard was not built: ${r?.missing ?? 'no record'}`);
    return L;
  });

const planDist = (s: Solid, x: number, z: number): number => {
  const b = s.box;
  if (s.shape === 'cylinder') return Math.hypot(x - (b.min.x + b.max.x) / 2, z - (b.min.z + b.max.z) / 2) - Math.min(b.max.x - b.min.x, b.max.z - b.min.z) / 2;
  return Math.hypot(Math.max(0, b.min.x - x, x - b.max.x), Math.max(0, b.min.z - z, z - b.max.z));
};
const dist = (a: XZ, b: XZ): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
const say = ([x, z]: XZ): string => `(${x.toFixed(1)}, ${z.toFixed(1)})`;
const yawTo = (a: XZ, b: XZ): number => yawOf({ x: b[0] - a[0], y: 0, z: b[1] - a[1] });
const secs = (ticks: number): string => (ticks * FIXED_DT).toFixed(2);

// ---------------------------------------------------------------- the ways: a grid of 0.25 m, eight neighbours
const STEP = 0.25;
const [X0, Z0] = [85, 545];
const key = (i: number, k: number) => i * 1000 + k;
const cell = ([x, z]: XZ) => key(Math.round((x - X0) / STEP), Math.round((z - Z0) / STEP));
const spot = (c: number): XZ => [X0 + Math.floor(c / 1000) * STEP, Z0 + (c % 1000) * STEP];
/** the least cost in steps from one point to EVERY free one (the fight's `steps`, once for each start) */
function field(free: ReadonlySet<number>, from: number): Map<number, number> {
  const best = new Map([[from, 0]]);
  const lists: number[][] = [[from]];
  for (let b = 0; b < lists.length; b++)
    for (const c of lists[b] ?? []) {
      const d = best.get(c)!;
      if (Math.floor(d) !== b) continue;
      for (const di of [-1, 0, 1])
        for (const dk of [-1, 0, 1]) {
          const n = c + key(di, dk);
          const nd = d + Math.hypot(di, dk);
          if (n === c || !free.has(n) || nd >= (best.get(n) ?? Infinity) - 1e-9) continue;
          best.set(n, nd);
          (lists[Math.floor(nd)] ??= []).push(n);
        }
    }
  return best;
}
/** The way's length in metres. The player fits where the knight does not: it leads to the nearest point the knight can get to within his reach
 *  of the place, and straight on from there. `closed`: there is no such point, and the length is the straight one */
function wayTo(ways: ReadonlyMap<number, number>, from: XZ, to: XZ): { m: number; closed: boolean } {
  let near: { d: number; m: number } | null = null;
  const n = Math.floor(ATTACK_DISTANCE / STEP);
  for (let i = -n; i <= n; i++)
    for (let k = -n; k <= n; k++) {
      const c = cell(to) + key(i, k);
      const s = ways.get(c);
      const d = dist(spot(c), to);
      if (s === undefined || d > ATTACK_DISTANCE || (near && d >= near.d)) continue;
      near = { d, m: (s * STEP) / 1.0824 + d };
    }
  return { m: Math.max(dist(from, to), near?.m ?? 0), closed: !near };
}

// ---------------------------------------------------------------- the sweep
/** one place, and what came of it */
interface Place {
  at: XZ;
  /** its number on the whole grid, the same in every layout */
  n: number;
  white?: { portal: number; foot: number; cuts: number; first: number; end: string };
  knight?: { tried: number; failed: number };
}

describe('a sweep of the hollow on the graveyard of the mourners', () => {
  for (const seed of [1, 2, 3]) for (const layout of LAYOUTS.slice(0, 1))
    it(`seed ${seed}, ${layout.name}`, () => {
      SEED = seed;
      const began = Date.now();
      const print = (line: string) => console.log(`SWEEP seed ${seed}, ${layout.name}: ${line}`.slice(0, 900));
      const L = built(layout);
      if (layout.trunks) for (const q of L.solids) if (q.tag === 'mourners-grave' || q.tag === 'mourners-headstone') q.tag = 'trunk';
      const hf = new Heightfield(L.terrain);
      const feet = ([x, z]: XZ, up = 0) => ({ x, y: hf.height(x, z) + up, z });
      for (const { from, to } of layout.moved ?? []) {
        const slope = hf.slopeDeg(...to);
        print(`the stone of ${say(from)} at ${say(to)} stands on ground of ${slope.toFixed(0)} degrees${slope > STEEP ? `: STEEPER THAN ${STEEP}` : ''}`);
      }

      // THE STAGE: the level without its enemies, and the real player, whom no hit reaches. The cuts that would have are counted
      const sim = new Sim({ ...L, solids: [...L.solids], zones: [...L.zones], spawns: { ...L.spawns, enemies: [] }, checkpoints: [] });
      const { p } = realPlayer(sim);
      const cutsBy = new Map<number, number>();
      p.receiveHit = (hit) => {
        cutsBy.set(hit.attackerId, (cutsBy.get(hit.attackerId) ?? 0) + 1);
        return EVADED;
      };
      const ctx = () => sim.context(emptyInput(), FIXED_DT);
      const his = (): XZ => [p.pos.x, p.pos.z];
      const setDown = (q: XZ, ticks: number): void => {
        p.respawn(feet(q, 0.05), ctx());
        for (let k = 0; k < ticks; k++) sim.step(emptyInput(), FIXED_DT);
      };
      const remove = (a: HeavyActor | PhantomActor): void => {
        a.retire(ctx());
        const n = sim.actors.indexOf(a);
        if (n >= 0) sim.actors.splice(n, 1);
      };
      const stands = (q: XZ, radius: number, height: number) => hf.slopeDeg(...q) <= MAX_WALK_SLOPE_DEG && sim.physics.querySolids(bodyBox({ pos: feet(q, 0.05), radius, height })).length === 0;

      // THE PLACES
      const places: Place[] = [];
      let slid = 0;
      for (let x = PX0; x <= PX1; x++)
        for (let z = PZ0; z <= PZ1; z++) {
          const q: XZ = [x, z];
          if (!inMourners(x, z) || !stands(q, BODY_SIZE.player.radius + 0.02, BODY_SIZE.player.height)) continue;
          // (and he really stays there)
          setDown(q, 12);
          if (p.body.mode === 'ground' && p.body.grounded && !p.body.groundSolid && dist(his(), q) < 0.3) places.push({ at: q, n: (x - PX0) * (PZ1 - PZ0 + 1) + z - PZ0 });
          else slid++;
        }
      print(`${places.length} places; ${slid} more left out, where he fits but does not stay`);

      /** a small map, north above, x from 109 on the left to 122 */
      const map = (what: string, sign: (c: Place) => string) => {
        for (let z = PZ1; z >= PZ0; z--) {
          let row = '';
          for (let x = PX0; x <= PX1; x++) {
            const c = places.find((q) => q.at[0] === x && q.at[1] === z);
            row += c ? sign(c) : ' ';
          }
          print(`${what} z ${z} |${row}|`);
        }
      };

      // A. THE WHITE NINJA, from his post
      const post = MOURNERS.five.find((m) => m.name === 'phantom')!;
      let putBack = 0;
      for (const c of places) {
        setDown(c.at, 12);
        const id = 5000 + c.n;
        const g = createPhantom({ id, kind: 'ninja', class: 'phantom', pos: feet([post.x, post.z]), yaw: post.yaw, groupId: id }, sim.level, { shuriken: createCombatKit().shuriken }) as PhantomActor;
        sim.add(g);
        let [portal, foot, first, was] = [0, 0, -1, 'none'];
        for (let k = 0; k < WHITE_SECONDS * SECOND && portal + foot < WHITE_STRIKES; k++) {
          // (one more look round after each arrival: he keeps out of the camera's view)
          const yaw = portal * 2.4;
          const f = forwardFromYaw(yaw);
          sim.step({ ...emptyInput(), cameraYaw: yaw, cameraPos: { x: p.pos.x - f.x * 4.5, y: p.pos.y + 2.4, z: p.pos.z - f.z * 4.5 } }, FIXED_DT);
          if (dist(his(), c.at) > 0.5) {
            p.teleport(feet(c.at, 0.02), ctx());
            putBack++;
          }
          const d = g.debug();
          if (d.awareness !== 'alert') g.notice(ctx(), { ...p.pos }, 'group');
          // (the tick on which the leap ends is the tick of its cut)
          if (d.seq === 'recover' && was !== 'recover') {
            if (d.ground) foot++;
            else portal++;
            if (first < 0) first = k + 1;
          }
          was = d.seq;
        }
        c.white = { portal, foot, cuts: cutsBy.get(id) ?? 0, first, end: `he at ${say([g.pos.x, g.pos.z])}, seq ${g.debug().seq}, ${g.awareness()}` };
        remove(g);
      }
      const struck = places.filter((c) => c.white!.first >= 0);
      const never = places.filter((c) => c.white!.first < 0);
      const uncut = struck.filter((c) => c.white!.cuts === 0);
      const slowest = struck.reduce<Place | null>((a, c) => (!a || c.white!.first > a.white!.first ? c : a), null);
      const sum = (f: (w: NonNullable<Place['white']>) => number) => places.reduce((n, c) => n + f(c.white!), 0);
      print(`white: ${never.length} of ${places.length} places without any strike in ${WHITE_SECONDS} s; the slowest first strike ${slowest ? `${secs(slowest.white!.first)} s at ${say(slowest.at)}` : 'none'}; ${sum((w) => w.portal)} strikes out of a portal, ${sum((w) => w.foot)} on foot, ${sum((w) => w.cuts)} cuts reached him; the player put back ${putBack} times`);
      print(`white: strikes but no cut that reached him at ${uncut.length} places: ${uncut.slice(0, 40).map((c) => say(c.at)).join(' ') || 'none'}`);
      map('white', (c) => (c.white!.first >= 0 ? '.' : '0'));
      for (const c of never.slice(0, FIRST)) print(`white never strikes: the player at ${say(c.at)}, ${c.white!.end}`);

      // B. THE KNIGHT, from up to three starts
      const near = L.solids.filter((s) => planDist(s, 104, 563) < 40);
      const free = new Set<number>();
      for (let i = 0; i <= (123 - X0) / STEP; i++)
        for (let k = 0; k <= (581 - Z0) / STEP; k++) {
          const [x, z] = spot(key(i, k));
          if (!inMourners(x, z) || hf.slopeDeg(x, z) > MAX_WALK_SLOPE_DEG) continue;
          const y = hf.height(x, z);
          if (near.every((s) => s.box.max.y <= y + 0.05 || s.box.min.y >= y + HEAVY.height || planDist(s, x, z) >= 0.6)) free.add(key(i, k));
        }
      const all = [POST, BESIDE_POST, ...OTHER_STARTS];
      const waysFrom = new Map(all.map((s): [XZ, Map<number, number>] => [s, field(free, cell(s))]));
      const noRoom = all.filter((s) => !stands(s, HEAVY.radius + 0.05, HEAVY.height));
      const lost: string[] = [];
      const moved: string[] = [];
      const stood: string[] = [];
      const across: string[] = [];
      let [tries, arrivals, closed, unnoticed, late, longest] = [0, 0, 0, 0, 0, 0];
      for (const c of places) {
        if ((c.at[0] + c.at[1]) % KNIGHT_EVERY !== 0) continue;
        c.knight = { tried: 0, failed: 0 };
        const starts = [dist(POST, c.at) < START_MIN ? BESIDE_POST : POST, ...OTHER_STARTS];
        for (const [s, from] of starts.entries()) {
          if (dist(from, c.at) < START_MIN || dist(from, c.at) > START_MAX) continue;
          setDown(c.at, 30);
          const id = 6000 + c.n * 3 + s;
          const h = createHeavy({ id, kind: 'ninja', class: 'heavy', pos: feet(from), yaw: yawTo(from, c.at), groupId: id }, sim.level, { shuriken: createCombatKit().shuriken }) as HeavyActor;
          sim.add(h);
          sim.step(emptyInput(), FIXED_DT);
          h.notice(ctx(), { ...p.pos }, 'group');
          const noticed = h.awareness() === 'alert';
          const way = wayTo(waysFrom.get(from)!, from, c.at);
          const limit = ((way.m / (HEAVY_V2.walkSpeed * classVariance(id).speed)) * 2 + 3) * SECOND;
          const gap = () => dist([h.pos.x, h.pos.z], his());
          let reached = false;
          let t = 0;
          // (the lead's bar: how long he stands, alert, on one spot of 0.3 m before he is there. Watched 7 s past the limit, so that a stop near its end shows)
          let [still, stillMost] = [0, 0];
          let anchor: XZ = [h.pos.x, h.pos.z];
          for (; !reached && t < limit + 7 * SECOND; t++) {
            sim.step(emptyInput(), FIXED_DT);
            reached = gap() <= ATTACK_DISTANCE;
            const now: XZ = [h.pos.x, h.pos.z];
            if (dist(now, anchor) > 0.3) [anchor, still] = [now, 0];
            else if (h.awareness() === 'alert') stillMost = Math.max(stillMost, ++still);
          }
          if (reached && t > limit) late++;
          // (he counts as there within 2.6 m: is a solid higher than his step in the straight line to him?)
          if (reached && near.some((q) => Array.from({ length: 21 }, (_, k) => k / 20).some((f) => {
            const [x, z] = [h.pos.x + f * (p.pos.x - h.pos.x), h.pos.z + f * (p.pos.z - h.pos.z)];
            return planDist(q, x, z) <= 0 && q.box.max.y > hf.height(x, z) + 0.4 && q.box.min.y < hf.height(x, z) + 1.8;
          }))) across.push(`${say(c.at)} from ${say([h.pos.x, h.pos.z])}`);
          if (stillMost > longest) longest = stillMost;
          const text = `the player at ${say(c.at)}, from ${say(from)}, a way of ${way.m.toFixed(1)} m${way.closed ? ' (straight: no way for his body)' : ''}: after ${secs(t)} s he at ${say([h.pos.x, h.pos.z])}, ${gap().toFixed(1)} m from him, ${h.awareness()}`;
          const drift = dist(his(), c.at);
          remove(h);
          // (a player who was moved says nothing about the place: not counted as a try)
          if (drift > 0.3) {
            moved.push(`${text}; the player ${drift.toFixed(2)} m off`);
            continue;
          }
          tries++;
          if (stillMost > 5 * SECOND) stood.push(`${secs(stillMost)} s on one spot; ${text}`);
          c.knight.tried++;
          if (way.closed) closed++;
          if (!noticed) unnoticed++;
          if (reached) arrivals++;
          else {
            c.knight.failed++;
            lost.push(text);
          }
        }
      }
      print(`knight: ${lost.length} of ${tries} tries not reached to ${ATTACK_DISTANCE} m, ${((100 * lost.length) / Math.max(1, tries)).toFixed(1)} %; ${closed} tries without a way for his body, ${unnoticed} he did not notice, ${moved.length} not counted (the player was moved); starts without room for him: ${noRoom.map(say).join(' ') || 'none'}${KNIGHT_EVERY > 1 ? `; only every ${KNIGHT_EVERY}. place` : ''}`);
      map('knight', (c) => (!c.knight?.tried ? '-' : c.knight.failed ? String(c.knight.failed) : '.'));
      print(`knight stands: ${stood.length} of ${tries} tries with more than 5 s on one spot, the longest ${secs(longest)} s; ${late} arrivals after the limit; ${across.length} arrivals with a stone between him and the player`);
      print(`knight across a stone: ${across.slice(0, 30).join(', ') || 'none'}`);
      for (const l of stood.slice(0, 20)) print(`knight stands: ${l}`);
      for (const l of lost.slice(0, 20)) print(`knight not there: ${l}`);
      for (const l of moved.slice(0, FIRST)) print(`knight not counted: ${l}`);
      print(`took ${((Date.now() - began) / 1000).toFixed(0)} s`);

      expect(places.length, 'places').toBeGreaterThanOrEqual(60);
      expect(struck.length, 'places with a strike of the white ninja').toBeGreaterThan(0);
      expect(arrivals, 'arrivals of the knight').toBeGreaterThan(0);
    }, T);
});
