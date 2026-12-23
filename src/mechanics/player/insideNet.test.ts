// THE NET's INSIDE TEST (player.ts `insideSolid`): whoever is more than 2 cm deep in a solid for 0.5 s is put back, first along the
// ground he walked. In every row he WALKS in on his own (≥ 3 m: his trail), stands where a player can stand, and only then does a
// solid appear on him; nobody is ever set down in stone that was solid all along.
//
// Two things can get him out, and the rows print them apart: PHYSICS (core's `depenetrate`: out at once along the shortest free
// horizontal way) and THE NET (`unstuckReturns` goes up). The net has work only where physics finds no free way out.
import { describe, expect, it } from 'vitest';
import type { Action, Fort, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, boxesOverlap, Rng, segmentBox, type Box3, type Vec3 } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { Sim } from '../../core/sim';
import { terrainFromFn } from '../../core/terrain';
import { buildJourney } from '../../world/ascent/journey';
import { palaceLift } from '../../world/journey/palace/graph';
import { createCombatKit } from '../combat/kit';
import { createNinja } from '../enemies';
import { deliverHit, makeHit } from '../shared/damage';
import type { PlayerCombatModule } from '../shared/player';
import { TrainingDummy } from '../shared/testing/stubs';
import { createPlayer, type Player } from './index';
import { phaseKit } from './jumpkit';
import { inp, rig, type InputSpec, type Rig } from './testkit';

const T = { timeout: 180_000 };
/** The net's bound: 0.5 s and 2 steps. */
const OUT_STEPS = Math.round(0.5 / FIXED_DT) + 2;
/** The net's own depth (player.ts UNSTUCK_IN_D). */
const DEEP = 0.02;
const ACROSS = [0.2, 0.5, 0.8];

const journey = structuredClone(buildJourney(1)) as Level;
journey.spawns.enemies = [];
/** The boss arenas that HAVE a gate. (The Bandit King's ruined fort, fort 1, has neither gate nor wards.) */
const GATED = journey.forts.filter((f) => f.gate).sort((a, b) => a.id - b.id);

const at = (v: Vec3): string => `(${v.x.toFixed(2)}, ${v.y.toFixed(2)}, ${v.z.toFixed(2)})`;
const S = (id: number, b: Box3, extra: Partial<Solid> = {}): Solid => ({ id, box: b, material: 'stone', ...extra });
/** His body 2 cm smaller on every side: touching is not being in. */
const inner = (p: Player): Box3 => {
  const b = p.bounds();
  return box3(b.min.x + DEEP, b.min.y + DEEP, b.min.z + DEEP, b.max.x - DEEP, b.max.y - DEEP, b.max.z - DEEP);
};
const deepIn = (p: Player, b: Box3): boolean => boxesOverlap(inner(p), b);
type Ax = 'x' | 'z';
const thinAxis = (b: Box3): Ax => (b.max.x - b.min.x < b.max.z - b.min.z ? 'x' : 'z');
const middle = (b: Box3, a: Ax): number => (b.min[a] + b.max[a]) / 2;
/** Does the straight way from a to b (at the height of the body's middle) go through the box? */
const through = (a: Vec3, b: Vec3, box: Box3): boolean => segmentBox({ x: a.x, y: a.y + 0.85, z: a.z }, { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z }, box) !== null;

/** A fresh player as the only body of `sim`. */
function enter(sim: Sim, pos: Vec3, combat?: PlayerCombatModule): Player {
  sim.actors = [];
  sim.projectiles = [];
  sim.player = null;
  const p = createPlayer({ spawn: { ...pos }, yaw: 0, combat });
  sim.add(p);
  for (let k = 0; k < 10; k++) sim.step(inp({}), FIXED_DT);
  return p;
}
/** He walks to (x, z), slowing down as he comes near, and stops. Returns the metres he walked. */
function walkTo(sim: Sim, p: Player, x: number, z: number, max = 600): number {
  let walked = 0;
  for (let k = 0; k < max; k++) {
    const dx = x - p.pos.x, dz = z - p.pos.z, d = Math.hypot(dx, dz);
    if (d < 0.04) break;
    const x0 = p.pos.x, z0 = p.pos.z;
    sim.step(inp({ yaw: Math.atan2(dx, dz), down: ['forward'], move: { x: 0, y: Math.min(1, Math.max(0.15, d / 1.2)) } }), FIXED_DT);
    walked += Math.hypot(p.pos.x - x0, p.pos.z - z0);
  }
  for (let k = 0; k < 10; k++) sim.step(inp({}), FIXED_DT);
  return walked;
}
/** Walks to the spot and stands EXACTLY on it (the last centimetres are set). A string: why he could not stand there. */
function standAt(sim: Sim, p: Player, x: number, z: number): string | null {
  const walked = walkTo(sim, p, x, z);
  if (walked < 3) return `walked only ${walked.toFixed(2)} m, at ${at(p.pos)}`;
  if (Math.hypot(x - p.pos.x, z - p.pos.z) > 0.15) return `did not get there: at ${at(p.pos)}`;
  p.pos.x = x;
  p.pos.z = z;
  for (let k = 0; k < 2; k++) sim.step(inp({}), FIXED_DT);
  if (!p.body.grounded) return `not standing at ${at(p.pos)}`;
  if (!sim.physics.isFree(inner(p))) return `in a solid before anything appeared, at ${at(p.pos)}`;
  return null;
}
/** The fort's shut barriers, as core's GateController makes them. */
function barriers(f: Fort, seal = false): Solid[] {
  let id = 900_000;
  return [
    ...(f.gate ? [S(id++, f.gate, { material: 'wood', tag: 'gate', group: f.id })] : []),
    ...(f.wards ?? []).map((b) => S(id++, b, { tag: 'ward', group: f.id })),
    ...(seal ? (f.seal ?? []).map((b) => S(id++, b, { tag: 'seal', group: f.id })) : []),
  ];
}

/** `far`: the farthest return by the net (m, straight line); `death`: the nearest a death could put him from any of those places. */
/** What the rows below look at inside him. */
interface Hidden { trail: Vec3[]; insideT: number; nudgeNext: { x: number; z: number } | null; phased: boolean; vanish: unknown; insideSolid(ctx: unknown, mode: string): boolean }
const hid = (p: Player): Hidden => p as unknown as Hidden;

interface Tally { cases: number; deep: number; physics: number; net: number; bad: string[]; far: number; death: number; up: number; own: number }
/** The limit is about cost (the Lead): a few metres back along ground he has just walked cost him nothing, even when a shrine is nearer. Only a
 *  return that is farther than a death AND farther than this (m) is wrong. */
const TRAIL_FAR = 20;
const apart = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const tally = (): Tally => ({ cases: 0, deep: 0, physics: 0, net: 0, bad: [], far: 0, death: Infinity, up: 0, own: 0 });
/** The highest ground he could have walked to within `far` (m) of `v`, nothing shut: a flood on a 15 cm grid, no step over 0.4 m. */
function highestOnFoot(sim: Sim, v: Vec3, far: number): number {
  const G = 0.15, seen = new Map<string, number>([['0,0', v.y]]), todo: [number, number, number][] = [[0, 0, v.y]];
  let top = v.y;
  while (todo.length) {
    const [i, j, y] = todo.pop()!;
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = i + a, z = j + b, key = `${x},${z}`;
      if (Math.hypot(x, z) * G > far || seen.has(key)) continue;
      const g = sim.physics.groundHeight(v.x + x * G, v.z + z * G, y + 0.4);
      if (g.y - y > 0.4 || g.solid?.slideTop) continue;
      seen.set(key, g.y);
      top = Math.max(top, g.y);
      todo.push([x, z, g.y]);
    }
  }
  return top;
}
/** He stands still; `solids` appear on him. Everything the first two rows ask of the case goes into `t`. No key is pressed. `deaths`: every
 *  place a death could put him; a return may not be farther than the nearest of them (and TRAIL_FAR). */
function shutOn(sim: Sim, p: Player, solids: Solid[], from: Vec3, t: Tally, what: string, deaths: Vec3[] = []): void {
  t.cases++;
  const spot = { ...p.pos }, hp = p.health.hp, n0 = p.unstuckReturns, walked = hid(p).trail.map((v) => ({ ...v }));
  sim.physics.setDynamicSolids(solids);
  const inIt = solids.filter((s) => deepIn(p, s.box));
  if (!inIt.length) return;
  t.deep++;
  let lastIn = 0;
  for (let k = 1; k <= OUT_STEPS + 15; k++) {
    sim.step(inp({}), FIXED_DT);
    if (!sim.physics.isFree(inner(p))) lastIn = k;
  }
  const fetched = p.unstuckReturns > n0;
  const say = (why: string): void => void t.bad.push(`${what}, ${at(spot)} in ${inIt.map((s) => `${s.tag} #${s.id}`).join(' + ')}, from ${at(from)}, no keys, ${fetched ? 'fetched' : 'not fetched'}: ${why}; ended at ${at(p.pos)}`);
  if (lastIn >= OUT_STEPS) say(`still in a solid after step ${lastIn} (bound ${OUT_STEPS})`);
  else if (fetched) t.net++;
  else t.physics++;
  if (fetched && deaths.length) {
    const far = apart(spot, p.pos), death = Math.min(...deaths.map((d) => apart(spot, d)));
    t.far = Math.max(t.far, far);
    t.death = Math.min(t.death, death);
    if (far > death && far > TRAIL_FAR) say(`farther than a death: ${far.toFixed(1)} m, a death ${death.toFixed(1)} m`);
  }
  if (p.health.hp !== hp) say(`hurt: ${hp} → ${p.health.hp}`);
  for (const s of inIt) {
    // (his side is the one his MIDDLE is on when it shuts, however far he had come. Exactly in the middle he is on neither: either will do,
    // physics itself puts him out there. `from`: where he walked from, for the message)
    const a = thinAxis(s.box), m = middle(s.box, a), d = spot[a] - m;
    if (Math.abs(d) > 1e-3 && (p.pos[a] - m) * d <= 0) say(`on the other side of ${s.tag} #${s.id} than his middle was`);
  }
  for (const s of solids) if (!inIt.includes(s) && through(spot, p.pos, s.box)) say(`through another shut barrier, ${s.tag} #${s.id}`);
  if (fetched) {
    // (a rescue is never a way up. The search reaches half a body and one step of its 15 cm grid farther than he went: on a stair his
    // front foot rests on the next tread)
    sim.physics.setDynamicSolids([]);
    const away = Math.hypot(p.pos.x - spot.x, p.pos.z - spot.z), top = highestOnFoot(sim, spot, away + 0.55), under = sim.physics.groundHeight(p.pos.x, p.pos.z, p.pos.y + 0.1).solid;
    t.up = Math.max(t.up, p.pos.y - spot.y);
    if (p.pos.y > top + 0.05) say(`up to ${p.pos.y.toFixed(2)}, on foot only ${top.toFixed(2)}`);
    // (back along ground he has just walked, a stair he came down: as high as that was. Anywhere else 1 m is the end of it)
    const own = walked.some((v) => apart(v, p.pos) < 0.3);
    if (own) t.own++;
    if (!own && p.pos.y - spot.y > 1) say('more than 1 m up, on ground he had not walked');
    if (under?.slideTop) say(`onto a slide-off top #${under.id}`);
  }
}

// STAGED: the game never does this. src/core/gates.test.ts, "wards never turn solid on a body: the swing waits while anyone is on
// the ward line (also mid-air), and the end of the swing re-checks", shows it: the controller waits until nobody is in the way.
describe('STAGED: a gate and its wards turn solid on him in the doorway', () => {
  for (const way of ['outside', 'inside'] as const)
  it(`every boss arena with a gate, 279 spots walked to from ${way}: out within 0.5 s + 2 steps, unhurt, on the side his middle is on, never farther than a death`, T, () => {
    const t = tally(), sim = new Sim(journey);
    // (whichever shrine he has reached: the nearest of all counts, and the start of the run)
    const deaths = [journey.spawns.player, ...journey.checkpoints.filter((c) => c.shrine || c.bossExit !== undefined).map((c) => c.pos)];
    expect(deaths.length).toBeGreaterThan(4);
    expect(GATED.map((f) => f.id)).toEqual([2, 3, 4]);
    for (const f of GATED) {
      const g = f.gate!, floor = g.min.y, solids = barriers(f), before = { ...t };
      expect(thinAxis(g), `${f.name}: its gate is walked through along z`).toBe('z');
      // the doorway's depth: from 0.4 m before the gate box to 0.4 m behind it (his half width and 5 cm), every 5 cm
      const n = Math.round((g.max.z - g.min.z + 0.8) / 0.05);
      const outside = Math.sign(middle(g, 'z') - (f.courtyard.min.z + f.courtyard.max.z) / 2);
      for (const w of ACROSS)
        for (let i = 0; i <= n; i++) {
          const x = g.min.x + (g.max.x - g.min.x) * w, z = g.min.z - 0.4 + i * 0.05, what = `${f.name}, across ${w}, depth ${i}`;
          sim.physics.setDynamicSolids([]);
          const dir = way === 'outside' ? outside : -outside, z0 = (dir < 0 ? g.min.z : g.max.z) + dir * 5;
          const p = enter(sim, { x, y: sim.physics.groundHeight(x, z0, floor + 4).y + 0.01, z: z0 }), from = { ...p.pos };
          const no = standAt(sim, p, x, z);
          if (no) { t.cases++; t.bad.push(`${what}: ${no}`); continue; }
          p.deathPoint = () => deaths.reduce((a, b) => (apart(b, p.pos) < apart(a, p.pos) ? b : a));
          shutOn(sim, p, solids, from, t, what, deaths);
        }
      console.log(`INSIDE from ${way}, ${f.name}: ${t.cases - before.cases} spots, ${t.deep - before.deep} deep, ${t.physics - before.physics} let out by physics alone, ${t.net - before.net} fetched`);
    }
    console.log(`INSIDE from ${way}, all: ${t.cases} spots, ${t.deep} deep, ${t.physics} let out by physics alone, ${t.net} fetched (${t.own} along his trail), at most ${t.far.toFixed(1)} m away, ${t.up.toFixed(2)} m up; the nearest a death could put him from there: ${t.death.toFixed(1)} m`);
    expect(t.bad).toEqual([]);
    expect(t.cases).toBe(279);
    expect(t.deep).toBeGreaterThan(0);
    expect(t.physics + t.net).toBe(t.deep);
    if (way === 'outside') expect(t.net, "fetched by the net (the stairs at the Ronin's gate)").toBeGreaterThan(0);
  });
});

/** Flat ground and these solids. */
const flat = (solids: Solid[], ground: (x: number, z: number) => number = () => 0) => (l: Level): void => {
  l.terrain = terrainFromFn(-60, -60, 0.5, 241, 241, ground);
  l.bounds = box3(-60, -60, -60, 60, 80, 60);
  l.rivers = [];
  l.zones = [];
  l.solids = solids;
  l.checkpoints = [];
  l.spawns.enemies = [];
  l.forts = [];
  l.decor = [];
};
const BAR_SPOTS = 20;
/** A doorway 4 m wide between two posts, a bar `thick` m deep to shut in it, and him walked to spot `i` of 20 through its depth. `hollow`: the
 *  ground rises 0.6 m per metre away from the doorway's middle on both sides, so physics finds no level way out and only the net can help. */
function atBar(thick: number, i: number, hollow = false, back = false, mid?: number, more: Solid[] = []) {
  const posts = [S(1, box3(-4, 0, -0.4, -2, 5, thick + 0.4)), S(2, box3(2, 0, -0.4, 4, 5, thick + 0.4))];
  const x = -2 + 4 * ACROSS[i % 3], z = mid !== undefined ? thick / 2 + mid : -0.3 + ((thick + 0.6) * i) / (BAR_SPOTS - 1);
  const r = rig({ x, y: hollow ? 0.6 * (4.75 + thick / 2) + 0.2 : 0, z: back ? thick + 5 : -5 }, { level: flat([...posts, ...more], hollow ? (_x, q) => 0.6 * Math.max(0, Math.abs(q - thick / 2) - 0.25) : undefined) }), from = { ...r.p.pos };
  return { r, from, no: standAt(r.sim, r.p, x, z), bar: S(9000, box3(-2, 0, 0, 2, 4, thick), { material: 'wood', tag: 'gate', group: 1 }) };
}

describe("STAGED: a gate's bar turns solid on him between two posts", () => {
  for (const hollow of [false, true])
    for (const thick of [0.3, 1])
      it(`${thick} m thick, ${hollow ? 'in a hollow (no level way out): the net fetches him' : 'on flat ground: physics lets him out'}, 20 spots from both sides: in time, unhurt, on the side his middle is on`, T, () => {
        const t = tally();
        for (const back of [false, true])
          for (let i = 0; i < BAR_SPOTS; i++) {
            const { r, from, no, bar } = atBar(thick, i, hollow, back), what = `bar ${thick} m, spot ${i}${back ? ' from behind' : ''}`;
            if (no) { t.cases++; t.bad.push(`${what}: ${no}`); continue; }
            shutOn(r.sim, r.p, [bar], from, t, what);
          }
        console.log(`INSIDE bar ${thick} m ${hollow ? 'in a hollow' : 'on flat ground'}: ${t.cases} spots, ${t.deep} deep, ${t.physics} let out by physics alone, ${t.net} fetched, at most ${t.up.toFixed(2)} m up`);
        expect(t.bad).toEqual([]);
        expect([t.cases, t.deep, t.physics + t.net]).toEqual([40, 40, 40]);
        expect(t.net, 'fetched by the net').toBe(hollow ? 40 : 0);
      });

  it('in the hollow with NO trail (he has just appeared): out all the same, on the side his middle is on, 20 of 20', T, () => {
    const t = tally();
    for (let i = 0; i < BAR_SPOTS; i++) {
      const { r, from, no, bar } = atBar(1, i, true);
      expect(no, `spot ${i}`).toBeNull();
      hid(r.p).trail.length = 0;
      shutOn(r.sim, r.p, [bar], from, t, `no trail, spot ${i}`);
    }
    expect(t.bad).toEqual([]);
    expect([t.deep, t.net]).toEqual([20, 20]);
  });

  it('EXACTLY in the middle he is on neither side: out on either; 1.5 mm to a side of it: out on that side', T, () => {
    const t = tally();
    for (const hollow of [false, true])
      for (const back of [false, true])
        for (const mid of [0, 0.0015, -0.0015]) {
          const { r, from, no, bar } = atBar(1, 1, hollow, back, mid);
          expect(no).toBeNull();
          shutOn(r.sim, r.p, [bar], from, t, `${mid * 1000} mm past the middle${hollow ? ', in the hollow' : ''}`);
        }
    expect(t.bad).toEqual([]);
    expect(t.physics + t.net).toBe(12);
  });

  it('a ledge he could not step up, or a top that sheds him, right outside: never put onto it', T, () => {
    for (const [name, more] of [
      ['a 0.7 m ledge', [S(50, box3(-20, 0, 1.02, 20, 0.7, 12))]],
      ['a slide-off top', [S(50, box3(-20, 0, 1.02, 20, 0.55, 12), { slideTop: true })]],
    ] as [string, Solid[]][]) {
      const { r, no, bar } = atBar(1, 1, false, false, 0.2, more), p = r.p;
      expect(no, name).toBeNull();
      // (held fast between the bar and the ledge, so that only the net could move him: physics' own way out is shut by a second bar)
      r.sim.physics.setDynamicSolids([bar, { ...bar, id: 9100, box: box3(-2, 0, -0.45, 2, 4, 0.55) }]);
      for (let k = 0; k < 150; k++) r.step({});
      expect(p.pos.y, `${name}: ended at ${at(p.pos)}`).toBeLessThan(0.45);
    }
  });

  it('half a second, not less: a bar gone again after 20 steps never fetches him, one that stays does at step 30', T, () => {
    for (const stays of [false, true]) {
      const { r, no, bar } = atBar(1, 12, true);
      expect(no).toBeNull();
      r.sim.physics.setDynamicSolids([bar]);
      let k = 0;
      for (; k < 120 && !r.p.unstuckReturns; k++) {
        if (k === 20 && !stays) r.sim.physics.setDynamicSolids([]);
        r.step({});
      }
      if (stays) expect(Math.abs(k - 30), `fetched after ${k} steps`).toBeLessThanOrEqual(1);
      else expect(r.p.unstuckReturns).toBe(0);
    }
  });

  it('2 cm, not less; and which moves it leaves alone: the test itself, asked for 60 steps in a row', T, () => {
    /** After how many steps does it fire? -1: not in 60. `by`: the bar overlaps him by this much. */
    const fires = (by: number, mode: string, set: (h: Hidden) => void = () => {}): number => {
      const { r, no } = atBar(1, 0, false), h = hid(r.p), q = r.p.pos;
      expect(no).toBeNull();
      r.sim.physics.setDynamicSolids([S(9001, box3(q.x - 2, 0, q.z + 0.35 - by, q.x + 2, 4, q.z + 1.35), { tag: 'gate' })]);
      set(h);
      h.insideT = 0;
      const ctx = r.sim.context(inp({}), FIXED_DT);
      for (let k = 1; k <= 60; k++) if (h.insideSolid(ctx, mode)) return k;
      return -1;
    };
    expect([fires(0.01, 'ground'), fires(0.03, 'ground'), fires(0.3, 'air'), fires(0.3, 'wallRun')]).toEqual([-1, 30, 30, 30]);
    for (const m of ['mantle', 'ledgeHang', 'climb', 'dead']) expect(fires(0.3, m), m).toBe(-1);
    expect(fires(0.3, 'ground', (h) => { h.phased = true; }), 'Phase').toBe(-1);
    expect(fires(0.3, 'ground', (h) => { h.vanish = true; }), 'gone').toBe(-1);
  });

  it('a gate that nudges him starts the half second over', T, () => {
    const { r, no, bar } = atBar(1, 12, true), h = hid(r.p);
    expect(no).toBeNull();
    r.sim.physics.setDynamicSolids([bar]);
    for (let k = 0; k < 28; k++) r.step({});
    expect(h.insideT).toBeGreaterThan(0.4);
    h.nudgeNext = { x: 0, z: 0 };
    r.step({});
    expect(h.insideT).toBe(0);
    expect(r.p.unstuckReturns).toBe(0);
  });

  it('CONTROL: without the inside test the 1 m bar in the hollow holds him the whole 5 s', T, () => {
    let cases = 0, held = 0;
    for (let i = 0; i < BAR_SPOTS; i++) {
      const { r, no, bar } = atBar(1, i, true);
      expect(no, `spot ${i}`).toBeNull();
      (r.p as unknown as { insideSolid: () => boolean }).insideSolid = () => false;
      r.sim.physics.setDynamicSolids([bar]);
      cases++;
      let stayed = deepIn(r.p, bar.box);
      for (let k = 0; k < 300 && stayed; k++) {
        r.step({});
        stayed = deepIn(r.p, bar.box);
      }
      if (stayed) held++;
    }
    console.log(`INSIDE control: held at ${held} of ${cases} spots`);
    expect(cases).toBe(20);
    expect(held, `held at ${held} of ${cases} spots`).toBe(20);
  });
});

/** 600 heaps of two to four boxes round one spot; those out of which physics alone lets nobody. */
let heaps: { held: { boxes: Solid[]; x: number; z: number }[]; tried: number } | null = null;
function heapsThatHold(): NonNullable<typeof heaps> {
  if (heaps) return heaps;
  let seed = 7, tried = 0;
  const rnd = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const held: { boxes: Solid[]; x: number; z: number }[] = [];
  while (tried < 600) {
    const boxes: Solid[] = [], n = 2 + Math.floor(rnd() * 3);
    for (let i = 0; i < n; i++) {
      const cx = (rnd() - 0.5) * 3, cz = (rnd() - 0.5) * 3, hx = 0.2 + rnd() * 2.5, hz = 0.2 + rnd() * 2.5;
      boxes.push(S(100 + i, box3(cx - hx, -1, cz - hz, cx + hx, 3, cz + hz)));
    }
    const x = (rnd() - 0.5) * 3, z = (rnd() - 0.5) * 3, b = { pos: { x, y: 0.001, z }, vel: { x: 0, y: 0, z: 0 }, radius: 0.35, height: 1.7 };
    if (boxes.filter((q) => boxesOverlap(q.box, bodyBox(b))).length < 2) continue;
    tried++;
    // eight headings, a second each: does the physics alone let a body out?
    const w = rig({ x: 9, y: 0, z: 0 }, { settle: 0, level: flat(boxes) }).sim.physics;
    let free = false;
    for (let k = 0; k < 480 && !free; k++) {
      const a = (Math.floor(k / 60) * Math.PI) / 4;
      Object.assign(b.vel, { x: Math.sin(a) * 9, y: -1, z: Math.cos(a) * 9 });
      w.moveAndCollide(b, FIXED_DT, { wasGrounded: true });
      free = w.isFree(bodyBox(b));
    }
    if (!free) held.push({ boxes, x, z });
  }
  return (heaps = { held, tried });
}

// STAGED: nothing in the game drops boxes on a player. It is what is left when he does end up between solids: physics carries a body out only
// where no other solid's middle is in the way, so between two middles it holds him, whatever he presses. There only this net gets him out.
describe('STAGED: between solids that hold him for good', () => {
  it('600 heaps of two to four boxes: from every one that holds a body the player is fetched, with no key and with one direction held (or he is out by himself in that time)', T, () => {
    const { held, tried } = heapsThatHold();
    const bad: string[] = [], death = { x: 30, y: 0, z: 30 };
    let nearestDeath = Infinity;
    let latest = 0, farthest = 0, fetched = 0, self = 0, cases = 0;
    for (const h of held)
      for (const down of [[], ['forward', 'sprint']] as Action[][]) {
        cases++;
        const r = rig({ x: 9, y: 0, z: 0 }, { level: flat([]) }), { p } = r, what = `at ${h.x.toFixed(2)}, ${h.z.toFixed(2)}, ${down.length ? 'one direction' : 'no key'}`;
        const no = standAt(r.sim, p, h.x, h.z);
        if (no) { bad.push(`${what}: ${no}`); continue; }
        p.deathPoint = () => death;
        const ph = r.sim.physics as unknown as { insert(q: Solid): void }, stuck = { ...p.pos }, hp = p.health.hp;
        for (const q of h.boxes) ph.insert(q);
        // (the bare body above is driven eight ways for a second each; the real player's own moves are not the same, a few times he does get out)
        let k = 0, out = false;
        while (k < 120 && !p.unstuckReturns && !out) {
          r.step({ down });
          k++;
          out = !p.unstuckReturns && r.sim.physics.isFree(inner(p));
        }
        latest = Math.max(latest, k);
        const far = Math.hypot(p.pos.x - stuck.x, p.pos.z - stuck.z);
        if (p.unstuckReturns) {
          fetched++;
          farthest = Math.max(farthest, far);
          nearestDeath = Math.min(nearestDeath, Math.hypot(death.x - stuck.x, death.z - stuck.z));
        } else if (out) self++;
        else bad.push(`${what}: neither fetched nor out in 2 s, at ${at(p.pos)}`);
        if (p.health.hp !== hp) bad.push(`${what}: hurt`);
        if (!r.sim.physics.isFree(inner(p))) bad.push(`${what}: put into a solid at ${at(p.pos)}`);
        if (p.unstuckReturns && far > TRAIL_FAR && far > Math.hypot(death.x - stuck.x, death.z - stuck.z)) bad.push(`${what}: farther than a death, ${far.toFixed(1)} m`);
      }
    console.log(`INSIDE heaps: ${held.length} of ${tried} hold a body; ${cases} tries, ${fetched} fetched, ${self} out by himself, at the latest after ${(latest * FIXED_DT).toFixed(2)} s, at most ${farthest.toFixed(1)} m; a death at least ${nearestDeath.toFixed(1)} m`);
    expect(bad).toEqual([]);
    expect(held.length, 'heaps that hold a body').toBeGreaterThan(40);
    expect(fetched, 'by the net').toBeGreaterThan(cases * 0.9);
    expect(latest).toBeLessThanOrEqual(OUT_STEPS);
  });
});

// (Sol, on 971dd173: the step out beside a solid did not ask about the sealed court. STAGED: an ordinary wedge on a court's edge, no walked ground)
describe("STAGED: an ordinary wedge on the edge of a sealed boss's court", () => {
  // (`door`: Sol, on 2d1a5a4e: a ward overlaps him as well, standing ACROSS the edge, of this fort or of another: it does not guard that edge)
  for (const door of ['none', 'of this fort', 'of another fort'] as const) it(`a door in it: ${door}: the net never moves him into the court nor out of it`, T, () => {
    const bad: string[] = [];
    let cases = 0, fetched = 0, free = 0, still = 0, beside = 0;
    for (const h of heapsThatHold().held.slice(0, door === 'none' ? 60 : 30))
      for (const [ax, sg] of [['x', 1], ['x', -1], ['z', 1], ['z', -1]] as [Ax, number][])
        for (const inCourt of [true, false]) {
          const r = rig({ x: 9, y: 0, z: 0 }, { level: flat([]) }), { p } = r;
          if (standAt(r.sim, p, h.x, h.z)) continue;
          // the court: 50 m on one side of a line 12 cm from his middle; its ward stands at the far end, nowhere near him
          const edge = p.pos[ax] - sg * (inCourt ? 0.12 : -0.12), lo = { x: -50, y: -5, z: -50 }, hi = { x: 50, y: 30, z: 50 };
          if (sg > 0) lo[ax] = edge; else hi[ax] = edge;
          const court = box3(lo.x, lo.y, lo.z, hi.x, hi.y, hi.z), far = { x: 45, z: 45 };
          far[ax] = sg * 45;
          (r.sim.level as { forts: unknown[] }).forts = [{ id: 1, name: 'a court', bounds: court, courtyard: court, wards: [], seal: [] }, { id: 2, name: 'another', bounds: box3(200, -5, 200, 220, 30, 220), courtyard: box3(200, -5, 200, 220, 30, 220), wards: [], seal: [] }];
          const w = { min: { ...p.pos }, max: { ...p.pos } }, l: Ax = ax === 'x' ? 'z' : 'x';
          w.min[l] = p.pos[l] + 0.05; w.max[l] = p.pos[l] + 0.45; w.min[ax] = p.pos[ax] - 3; w.max[ax] = p.pos[ax] + 3;
          const on = door === 'none' ? [] : [S(9101, box3(w.min.x, 0, w.min.z, w.max.x, 4, w.max.z), { tag: 'ward', group: door === 'of this fort' ? 1 : 2 })];
          r.sim.physics.setDynamicSolids([S(9100, box3(far.x - 1, 0, far.z - 1, far.x + 1, 4, far.z + 1), { tag: 'ward', group: 1 }), ...on]);
          const wide = p.pos[l], own = p as unknown as { stepOut(...a: unknown[]): Vec3 | null }, step = own.stepOut.bind(p);
          own.stepOut = (...a) => { const v = step(...a); if (v) beside++; return v; };
          hid(p).trail.length = 0;
          const ph = r.sim.physics as unknown as { insert(o: Solid): void };
          for (const o of h.boxes) ph.insert(o);
          cases++;
          for (let k = 0; k < 40 && !p.unstuckReturns; k++) {
            r.step({});
            hid(p).trail.length = 0;
          }
          if (!p.unstuckReturns) {
            // (physics let him out, or he is still in: the net's search misses some places, and a last resort for those is the Lead's to decide)
            if (r.sim.physics.querySolids(inner(p)).length) still++; else free++;
            continue;
          }
          fetched++;
          if ((p.pos[ax] - edge) * sg > 0 !== inCourt) bad.push(`${inCourt ? 'out of' : 'into'} the court: ${h.x.toFixed(2)}, ${h.z.toFixed(2)}, its edge at ${ax} ${edge.toFixed(2)}: put to ${at(p.pos)}`);
          if (door !== 'none' && p.pos[l] > w.min[l] + 0.2) bad.push(`past the ward's middle: ${wide.toFixed(2)} -> ${p.pos[l].toFixed(2)}`);
        }
    console.log(`INSIDE court's edge, a door in it: ${door}: ${cases} wedges, ${fetched} fetched (${beside} right beside a door, the others to the shore, his shrine or the start, as on main), ${free} let out by physics, ${still} still in; ${bad.length} across the edge`);
    expect(bad).toEqual([]);
    // (out of ordinary stone never right beside it: he goes where main puts him, or stays for the last resort)
    if (door === 'none') expect(beside).toBe(0);
    expect(still).toBeGreaterThan(0);
  });
});

describe('never a key: out of ordinary stone he comes back to ground he walked, or where main puts him', () => {
  it("a coping's corner before the drill yard's wall (the Lead): not onto the wall walk behind it, past the shut gate 1", T, () => {
    // (staged: nobody gets to this corner in play. The yard's south wall ends at z 788.6, the walk behind it lies at 70.5 (and `palaceLift` higher on the valley))
    const sim = new Sim(journey), p = enter(sim, { ...journey.spawns.player });
    Object.assign(p.pos, { x: 61.5, y: 71.8 + palaceLift(journey), z: 788.6 });
    hid(p).trail.length = 0;
    expect(sim.physics.querySolids(inner(p)).length, 'in the walls').toBeGreaterThan(1);
    let k = 0;
    for (; k < 300 && !p.unstuckReturns; k++) {
      sim.step(inp({}), FIXED_DT);
      hid(p).trail.length = p.unstuckReturns ? hid(p).trail.length : 0;
    }
    console.log(`INSIDE the coping before gate 1: ${p.unstuckReturns ? `put back after ${(k * FIXED_DT).toFixed(2)} s to ${at(p.pos)}` : `still at ${at(p.pos)}`}`);
    expect(p.pos.z > 787.8 && p.pos.z < 830 && p.pos.x < 62.5 && p.pos.y > 60, 'in the yard').toBe(false);
  });
  it("in a pavilion's stone and a ward of the Empress's shut court at once (Sol): not from outside into the court", T, () => {
    // (staged on the real level: nobody is known to get there in play. On 57d47e41 he came from (-37.10, 39.46, 246.83) to (-36.15, 30.00, 245.63))
    const f = journey.forts.find((q) => { const c = q.sealInside ?? q.courtyard; return -36.15 > c.min.x && -36.15 < c.max.x && 245.63 > c.min.z && 245.63 < c.max.z; });
    if (!f) throw new Error('no court there');
    const c = f.sealInside ?? f.courtyard, inCourt = (v: Vec3): boolean => v.x > c.min.x && v.x < c.max.x && v.z > c.min.z && v.z < c.max.z;
    const sim = new Sim(journey), p = enter(sim, { ...journey.spawns.player });
    sim.physics.setDynamicSolids(barriers(f));
    Object.assign(p.pos, { x: -37.1, y: 43.15, z: 246.832142857 });
    hid(p).trail.length = 0;
    expect(inCourt(p.pos), 'begins outside').toBe(false);
    let k = 0, held = 0, from = '';
    for (; k < 300 && !p.unstuckReturns; k++) {
      from = at(p.pos);
      if (sim.physics.querySolids(inner(p)).length) held++;
      sim.step(inp({}), FIXED_DT);
      if (!p.unstuckReturns) hid(p).trail.length = 0;
    }
    console.log(`INSIDE a pavilion and a ward of the Empress's court: held ${held} steps, ${p.unstuckReturns ? `put back at step ${k} from ${from} to ${at(p.pos)}` : `still at ${at(p.pos)}`}`);
    expect(held, 'in something').toBeGreaterThan(20);
    expect(inCourt(p.pos), 'in the court').toBe(false);
  });
  it('in his own ward and in ordinary stone at once, right before the edge of the court (Sol): never through the stone into it', T, () => {
    // (staged; the first is Sol's, the others stand round it. The ward ends 1 cm short of the edge it guards)
    const bad: string[] = [];
    let cases = 0, deep = 0, fetched = 0, physics = 0, still = 0;
    const court = box3(-8, -5, 0.2, 8, 30, 15), from = [[-0.3, -0.212]];
    for (let x = -0.5; x <= 0.51; x += 0.1) for (let z = -0.6; z <= 0.11; z += 0.1) from.push([x, z]);
    for (const [x, z] of from) {
      const r = rig({ x, y: 0, z }, { level: flat([]) }), { p } = r;
      (r.sim.level as { forts: unknown[] }).forts = [{ id: 1, name: 'a court', bounds: court, courtyard: court, wards: [], seal: [] }];
      Object.assign(p.pos, { x, y: 0.001, z });
      hid(p).trail.length = 0;
      const ph = r.sim.physics as unknown as { insert(o: Solid): void };
      for (const o of [S(1, box3(-0.54, 0, -0.63, 0.54, 4, 0.62)), S(2, box3(-8, 0, 0.2, -0.54, 4, 0.62)), S(3, box3(0.54, 0, 0.2, 8, 4, 0.62)), S(4, box3(-0.98, 0, -0.272, -0.56, 4, -0.202))]) ph.insert(o);
      r.sim.physics.setDynamicSolids([S(9101, box3(-0.55, 0, -0.64, 0.55, 4, 0.19), { tag: 'ward', group: 1 })]);
      cases++;
      if (r.sim.physics.querySolids(inner(p)).length > 1) deep++;
      for (let k = 0; k < 40 && !p.unstuckReturns; k++) {
        r.step({});
        hid(p).trail.length = 0;
      }
      if (!p.unstuckReturns) {
        // (begun past the stone's middle, physics pushes him out on that side in the first steps, as ever: not the net's doing)
        if (r.sim.physics.querySolids(inner(p)).length) still++; else physics++;
        continue;
      }
      fetched++;
      if (p.pos.z > 0.2) bad.push(`from ${x.toFixed(2)}, ${z.toFixed(3)} to ${at(p.pos)}`);
    }
    console.log(`INSIDE his ward and stone at once: ${cases} starts, ${deep} in both, ${physics} let out by physics, ${still} still in, ${fetched} fetched, ${bad.length} of them into the court${bad.length ? `: ${bad.slice(0, 5).join(' | ')}` : ''}`);
    expect(deep).toBeGreaterThan(cases / 2);
    expect(still + fetched, 'left to the net').toBeGreaterThan(10);
    expect(bad).toEqual([]);
  });
});

describe('a blow knocks him up a slope, under a beam', () => {
  it('20 starts through the real hit path: whoever gets over 2 cm deep in the beam is out in time', T, () => {
    // the ground rises 0.3 m per metre toward +z; under the beam's bottom he can stand as far as z 1.0
    const GRADE = 0.3, beam = S(1, box3(-3, 1.7 + GRADE * 1.315 + 0.01, -1, 3, 2.7, 3));
    let cases = 0, hits = 0, deep = 0, never = 0, net = 0, physics = 0, deepest = 0;
    const bad: string[] = [];
    for (let i = 0; i < 20; i++) {
      cases++;
      const z = 0.96 - 0.1 * i;
      const r = rig({ x: 0, y: GRADE * -6, z: -6 }, { level: flat([beam], (_x, q) => GRADE * q) });
      const no = standAt(r.sim, r.p, 0, z);
      if (no) { bad.push(`start ${i}: ${no}`); continue; }
      const hp = r.p.health.hp, from = { ...r.p.pos };
      const d = new TrainingDummy({ id: 50, pos: { x: 0, y: GRADE * (z - 1.3), z: z - 1.3 } });
      r.sim.add(d);
      if (deliverHit(r.sim.context(inp({}), FIXED_DT), r.p, makeHit(d, r.p, { kind: 'shogunHeavy', damage: 1, knockback: 9, heavy: true })).applied) hits++;
      let run = 0, longest = 0, wasDeep = false;
      for (let k = 0; k < 150; k++) {
        r.step({});
        if (deepIn(r.p, beam.box)) {
          wasDeep = true;
          longest = Math.max(longest, ++run);
          deepest = Math.max(deepest, r.p.bounds().max.y - beam.box.min.y);
        } else run = 0;
      }
      if (!wasDeep) never++;
      else {
        deep++;
        if (r.p.unstuckReturns) net++;
        else physics++;
      }
      const say = (why: string): void => void bad.push(`start ${i} at ${at(from)}, the beam, no keys: ${why}; ended at ${at(r.p.pos)}`);
      if (longest >= OUT_STEPS || run) say(`in the beam ${longest} steps in a row (bound ${OUT_STEPS})`);
      if (!wasDeep && r.p.unstuckReturns) say('fetched, though he was never in the beam');
      if (r.p.health.hp !== hp - 1) say(`health ${hp} → ${r.p.health.hp}: more than the blow`);
    }
    // (how many get in is a finding, not a demand: "0 deep" means this way in does not exist, and the row then tests nothing more)
    console.log(`INSIDE beam: ${cases} starts, ${hits} hits, ${deep} over 2 cm deep (deepest ${deepest.toFixed(3)} m), ${never} never; ${physics} let out by physics alone, ${net} fetched`);
    expect(bad).toEqual([]);
    expect([cases, hits, deep + never]).toEqual([20, 20, 20]);
  });
});

describe('it never fires in ordinary play', () => {
  const go = (r: Rig, x: number, z: number): void => expect(walkTo(r.sim, r.p, x, z), 'walked in').toBeGreaterThanOrEqual(3);
  const wall = S(1, box3(-10, 0, 1, 10, 4, 2));
  const thin = S(1, box3(-40, 0, 1, 40, 4, 1.2));
  /** Phase steps really taken over 5 s, one press every 0.75 s, the stick toward `yaw`. */
  const phaseSteps = (r: Rig, yaw: number): number => {
    let n = 0;
    r.sim.events.on('abilityUsed', (e) => { if (e.id === 'phase' && e.to) n++; });
    for (let k = 0; k < 300; k++) r.step({ yaw, down: ['forward'], pressed: k % 45 === 0 ? ['ability3'] : [] });
    return n;
  };
  interface Play { name: string; solids: Solid[]; from: Vec3; phase?: true; play: (r: Rig) => void }
  const PLAYS: Play[] = [
    { name: 'pressed against a wall for 5 s', solids: [wall], from: { x: 0, y: 0, z: -4 }, play: (r) => {
      go(r, 0, 0.5);
      r.run(300, { down: ['forward'] });
      expect(r.p.pos.z).toBeGreaterThan(0.6);
    } },
    { name: 'wedged in a right-angled corner for 5 s', solids: [wall, S(2, box3(2, 0, -10, 3, 4, 1))], from: { x: -2, y: 0, z: -3 }, play: (r) => {
      go(r, 1.5, 0.5);
      r.run(300, { yaw: Math.PI / 4, down: ['forward'] });
      expect(r.p.pos.z).toBeGreaterThan(0.6);
      expect(r.p.pos.x).toBeGreaterThan(1.6);
    } },
    { name: 'standing in a doorway while the gate shuts right beside him', solids: [S(1, box3(-4, 0, -0.8, -2, 5, 0.9)), S(2, box3(2, 0, -0.8, 4, 5, 0.9))], from: { x: 0, y: 0, z: -5 }, play: (r) => {
      expect(standAt(r.sim, r.p, 0, -0.36)).toBeNull();
      r.sim.physics.setDynamicSolids([S(9000, box3(-2, 0, 0, 2, 4, 0.5), { material: 'wood', tag: 'gate', group: 1 })]);
      r.run(150, {});
      r.run(150, { down: ['forward'] });
      expect(r.p.pos.z).toBeLessThan(-0.34);
    } },
    { name: 'crouched under a low beam for 5 s', solids: [S(1, box3(-3, 1.2, 0, 3, 2, 4))], from: { x: 0, y: 0, z: -4 }, play: (r) => {
      expect(r.until(() => r.p.pos.z >= 2, { down: ['forward', 'sneak'] }, 400), 'crept under it').toBeGreaterThan(0);
      r.run(240, { down: ['sneak'] });
      r.run(60, {}); // (the key released: there is no room to stand up)
      expect(r.p.bounds().max.y - r.p.bounds().min.y, 'crouched').toBeLessThan(1.2);
      expect(r.p.pos.z).toBeGreaterThan(1);
    } },
    { name: 'standing on a stair for 5 s', solids: Array.from({ length: 6 }, (_, i) => S(i + 1, box3(-2, 0, 0.6 * i, 2, 0.3 * (i + 1), 0.6 * (i + 1)))), from: { x: 0, y: 0, z: -4 }, play: (r) => {
      go(r, 0, 1.5);
      r.run(300, {});
      expect(r.p.pos.y, 'on its steps').toBeGreaterThan(0.8);
    } },
    { name: 'a ledge hang for 5 s', solids: [S(1, box3(-3, 0, 10, 3, 3, 11))], from: { x: 0, y: 0, z: 5 }, play: (r) => {
      go(r, 0, 9.3);
      r.step({ move: { x: 0, y: 0.3 }, down: ['jump'], pressed: ['jump'] });
      r.until(() => r.p.motor.mode === 'ledgeHang', { move: { x: 0, y: 0.3 }, down: ['jump'] }, 60);
      r.run(300, {});
      expect(r.p.motor.mode).toBe('ledgeHang');
    } },
    { name: 'a wall run', solids: [S(1, box3(1, 0, -10, 1.6, 8, 40))], from: { x: 1 - 7 * Math.sin(Math.PI / 9), y: 0, z: 2 - 7 * Math.cos(Math.PI / 9) }, play: (r) => {
      const yaw = Math.PI / 9;
      let jumped = false, ran = 0;
      for (let k = 0; k < 200; k++) {
        const press = !jumped && r.p.motor.grounded && 1 - r.p.pos.x <= 0.55 + 1.2 * Math.sin(yaw);
        if (press) jumped = true;
        r.step({ yaw, down: press || (jumped && r.p.vel.y > 0) ? ['forward', 'sprint', 'jump'] : ['forward', 'sprint'], pressed: press ? ['jump'] : [] });
        if (r.p.motor.mode === 'wallRun') ran++;
      }
      expect(ran, 'steps on the wall').toBeGreaterThan(5);
    } },
    { name: 'a mantle', solids: [S(1, box3(-30, 0, 2, 30, 1.4, 6))], from: { x: 0, y: 0, z: -6 }, play: (r) => {
      go(r, 0, -2);
      let up = 0;
      for (let k = 0; k < 90; k++) {
        r.step({ down: ['forward', 'sprint'], pressed: k === 14 ? ['jump'] : [] });
        if (r.p.motor.mode === 'mantle') up++;
      }
      expect(up, 'steps in the mantle').toBeGreaterThan(0);
    } },
    { name: 'Phase steps along a thin wall', solids: [thin], from: { x: -25, y: 0, z: -3 }, phase: true, play: (r) => {
      go(r, -25, 0.6);
      expect(phaseSteps(r, Math.PI / 2), 'steps taken').toBeGreaterThan(0);
    } },
    { name: 'Phase steps against a thin wall', solids: [thin], from: { x: 0, y: 0, z: -6 }, phase: true, play: (r) => {
      go(r, 0, -2.5);
      expect(phaseSteps(r, 0), 'steps taken').toBeGreaterThan(0);
    } },
    { name: 'pushing in between two round trunks', solids: [S(1, box3(-1.3, 0, 0, -0.3, 6, 1), { shape: 'cylinder' }), S(2, box3(0.3, 0, 0, 1.3, 6, 1), { shape: 'cylinder' })], from: { x: 0, y: 0, z: -6 }, play: (r) => {
      for (let k = 0; k < 240; k++) r.step({ yaw: k % 60 < 30 ? 0.1 : -0.1, down: ['forward', 'sprint'] });
      expect(r.p.pos.z, 'came up against them').toBeGreaterThan(-0.6);
    } },
    { name: 'a roll that ends under a low ceiling', solids: [S(1, box3(-6, 1.2, 0, 6, 1.6, 8))], from: { x: 0, y: 0, z: -6 }, play: (r) => {
      go(r, 0, -1.2);
      for (let k = 0; k < 200; k++) r.step({ down: k < 60 ? ['forward'] : [], pressed: k === 4 ? ['dodge'] : [] });
    } },
    // (the three Sol missed)
    { name: 'walking along a beam 0.3 m wide, stopping on it, stepping to its edge', solids: [S(1, box3(-0.15, 0, -8, 0.15, 2, 30))], from: { x: 0, y: 2, z: -7 }, play: (r) => {
      for (let k = 0; k < 120; k++) r.step({ down: ['forward'] });
      expect(r.p.pos.y, 'on the beam').toBeGreaterThan(1.9);
      for (let k = 0; k < 60; k++) r.step({});
      for (let k = 0; k < 90; k++) r.step({ down: k % 6 === 0 ? ['right'] : [] });
    } },
    { name: 'three blades drive him into a corner and strike him there', solids: [S(1, box3(-20, 0, 2, 20, 6, 3)), S(2, box3(2, 0, -20, 3, 6, 2))], from: { x: -4, y: 0, z: -4 }, play: (r) => {
      const kit = createCombatKit();
      for (let i = 0; i < 3; i++) r.sim.add(createNinja({ id: 50 + i, kind: 'ninja', class: 'blade', pos: { x: -2 - i, y: 0, z: -2 - ((i * 2) % 3) }, yaw: Math.PI / 4, groupId: 9 } as never, r.sim.level, { shuriken: kit.shuriken } as never));
      let hits = 0, corner = 0;
      for (let k = 0; k < 900; k++) {
        r.step({ yaw: Math.PI / 4, down: ['forward'] });
        if (r.p.health.hp < r.p.health.max) { hits++; r.p.health.hp = r.p.health.max; }
        if (r.p.pos.x > 1.4 && r.p.pos.z > 1.4) corner++;
      }
      expect(hits, 'hits he took').toBeGreaterThan(2);
      expect(corner, 'steps in the corner').toBeGreaterThan(300);
    } },
  ];
  it('the list is whole', () => expect(PLAYS.length).toBe(14));
  it('at every well of the level, pressed at from four sides, interacting: 0 returns', T, () => {
    const wells = journey.solids.filter((q) => q.tag === 'well'), sim = new Sim(journey);
    let sides = 0;
    sim.physics.setDynamicSolids([]);
    for (const w of wells)
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const b = w.box, m = { x: middle(b, 'x'), z: middle(b, 'z') }, d = Math.max(b.max.x - b.min.x, b.max.z - b.min.z) / 2 + 1.5;
        const v = { x: m.x + dx * d, y: 0, z: m.z + dz * d };
        v.y = sim.physics.groundHeight(v.x, v.z, b.min.y + 2).y + 0.01;
        if (!sim.physics.isFree(box3(v.x - 0.35, v.y, v.z - 0.35, v.x + 0.35, v.y + 1.7, v.z + 0.35))) continue;
        const p = enter(sim, v);
        for (let k = 0; k < 240; k++) sim.step(inp({ yaw: Math.atan2(m.x - p.pos.x, m.z - p.pos.z), down: ['forward', ...(k % 60 > 30 ? ['interact' as const] : [])], pressed: k % 60 === 31 ? ['interact'] : [] }), FIXED_DT);
        sides++;
        expect(p.unstuckReturns, `well at ${at({ ...m, y: b.max.y })} from ${dx}, ${dz}: ended at ${at(p.pos)}`).toBe(0);
      }
    console.log(`INSIDE wells: ${wells.length} wells, ${sides} sides`);
    expect(sides).toBeGreaterThan(4);
  });
  for (const c of PLAYS)
    it(`${c.name}: 0 returns`, T, () => {
      const r = rig(c.from, { level: flat(c.solids), combat: c.phase ? phaseKit() : undefined });
      c.play(r);
      expect(r.p.unstuckReturns, `${c.name}: ended at ${at(r.p.pos)}`).toBe(0);
    });
});

describe('STAGED: solids appear on him in a wall run', () => {
  it('solids appear on him in the middle of a wall run: the run does not hold the half second up', T, () => {
    let runs = 0, fetched = 0;
    const late: string[] = [];
    for (const h of heapsThatHold().held.slice(0, 40)) {
      const r = rig({ x: 0, y: 0, z: -20 }, { level: flat([S(1, box3(1, 0, -30, 2, 9, 30))]) }), { p } = r, yaw = 0.45;
      let jumped = false, ran = 0;
      for (let k = 0; k < 200 && ran < 6; k++) {
        const press = !jumped && p.motor.grounded && 1 - p.pos.x <= 0.55 + 1.2 * Math.sin(yaw);
        if (press) jumped = true;
        r.step({ yaw, down: press || (jumped && p.vel.y > 0) ? ['forward', 'sprint', 'jump'] : ['forward', 'sprint'], pressed: press ? ['jump'] : [] });
        if (p.motor.mode === 'wallRun') ran++;
      }
      if (ran < 6) continue;
      runs++;
      const dx = p.pos.x - h.x, dz = p.pos.z - h.z, ph = r.sim.physics as unknown as { insert(q: Solid): void };
      for (const q of h.boxes) ph.insert({ ...q, box: box3(q.box.min.x + dx, -1, q.box.min.z + dz, q.box.max.x + dx, 12, q.box.max.z + dz) });
      let inIt = 0, most = 0;
      for (let k = 0; k < 150 && !p.unstuckReturns; k++) {
        r.step({ yaw, down: ['forward', 'sprint'] });
        inIt = r.sim.physics.querySolids(inner(p)).length ? inIt + 1 : 0;
        most = Math.max(most, inIt);
      }
      if (p.unstuckReturns) fetched++;
      if (most > OUT_STEPS) late.push(`${most} steps in a solid, at ${at(p.pos)}, ${p.motor.mode}`);
    }
    console.log(`INSIDE wall run: ${runs} runs, ${fetched} fetched, ${late.length} too late`);
    expect(runs).toBeGreaterThan(20);
    expect(late).toEqual([]);
    expect(fetched, 'by the net, not by physics alone').toBe(runs);
  });
});

describe('nothing solid near him: it never fires', () => {
  it('he stands and runs along a crest (0.6 up, 1.3 down; 0.3 up, 2 down), 20 to 33 cm behind it', T, () => {
    const bad: string[] = [];
    for (const [up, down] of [[0.6, 1.3], [0.3, 2]])
      for (let d = 0.2; d <= 0.33; d += 0.01) {
        const r = rig({ x: -20, y: 0, z: -d }, { level: flat([], (_x, z) => (z < 0 ? up * z : -down * z)) }), { p } = r;
        for (let k = 0; k < 300; k++) {
          // (held at that distance: he would drift off the crest)
          p.pos.z = -d;
          r.step(k < 150 ? {} : { yaw: Math.PI / 2, down: ['forward'] });
        }
        if (p.unstuckReturns) bad.push(`${up} up, ${down} down, ${d.toFixed(2)} m behind: ${p.unstuckReturns} returns`);
      }
    expect(bad).toEqual([]);
  });
});

// 12 starts an arena, 20 s each, with and without Phase: 3 arenas × 12 × 2 = 72 tries, 24 minutes of play in 25 s.
// STAGED as above, at the palace's own barred gates on the real level: src/core/barredGates.ts waits until nobody is in the way.
describe('STAGED: the barred gates of seed 1 turn solid on him', () => {
  it('ten depths in each bar he can walk into, from both sides: out in time, unhurt, on the side his middle is on, never higher than on foot', T, () => {
    const t = tally(), sim = new Sim(journey);
    let bars = 0, left = 0;
    for (const [k, g] of (journey.barredGates ?? []).entries())
      for (const [j, b] of g.bar.entries()) {
        if (b.max.y - b.min.y < 1.5) continue; // (a raised deck)
        const a = thinAxis(b), l: Ax = a === 'x' ? 'z' : 'x', m = middle(b, a), half = (b.max[a] - b.min[a]) / 2, solids = [S(910_000 + k * 10 + j, b, { material: 'wood', tag: 'gate', slideTop: true })];
        let here = 0;
        for (let i = 0; i < 20; i++) {
          const dir = i % 2 ? 1 : -1, v = { x: 0, y: 0, z: 0 }, w = { x: 0, y: 0, z: 0 };
          v[l] = w[l] = middle(b, l);
          v[a] = m + (-0.97 + (1.94 * Math.floor(i / 2)) / 9) * (half + 0.3);
          w[a] = m + dir * (half + 4.5);
          sim.physics.setDynamicSolids([]);
          v.y = sim.physics.groundHeight(v.x, v.z, b.min.y + 1).y;
          w.y = sim.physics.groundHeight(w.x, w.z, b.min.y + 2).y + 0.01;
          if (!sim.physics.isFree(box3(w.x - 0.35, w.y, w.z - 0.35, w.x + 0.35, w.y + 1.7, w.z + 0.35))) { left++; continue; }
          const p = enter(sim, w), from = { ...p.pos };
          if (!p.alive() || standAt(sim, p, v.x, v.z)) { left++; continue; }
          here++;
          shutOn(sim, p, solids, from, t, `barred gate ${k}, bar ${j}, ${(v[a] - m).toFixed(2)} m from its middle`);
        }
        if (here) bars++;
      }
    console.log(`INSIDE barred gates: ${bars} bars, ${t.cases} spots (${left} he cannot walk to left out), ${t.deep} deep, ${t.physics} let out by physics alone, ${t.net} fetched (${t.own} along his trail), at most ${t.up.toFixed(2)} m up`);
    expect(t.bad).toEqual([]);
    expect(bars).toBeGreaterThan(3);
  });
});

describe('no way out of a fight', () => {
  const STARTS = 12, STEPS = Math.round(20 / FIXED_DT);
  type Move = 'run' | 'jump' | 'dash' | 'roll' | 'phase';
  const MOVES: readonly Move[] = ['run', 'jump', 'dash', 'roll', 'phase'];
  /** One 0.75 s try of a move, step j of it. */
  const press = (m: Move, j: number): { down: Action[]; pressed: Action[] } => {
    const down: Action[] = m === 'jump' || m === 'dash' ? ['forward', 'sprint', 'jump'] : ['forward', 'sprint'];
    if (m === 'jump') return { down, pressed: j === 0 || j === 22 ? ['jump'] : [] };
    if (m === 'dash') return { down, pressed: j === 0 ? ['jump'] : j === 12 ? ['dodge'] : [] };
    if (m === 'roll') return { down: ['forward'], pressed: j === 0 ? ['dodge'] : [] };
    if (m === 'phase') return { down, pressed: j === 0 ? ['ability3'] : [] };
    return { down, pressed: [] };
  };
  const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

  for (const phase of [true, false])
    it(`${phase ? 'with' : 'without'} Phase: 36 tries of 20 s, never on the far side of a shut barrier`, T, () => {
      const bad: string[] = [];
      let tries = 0, touched = 0, steps = 0, asked = 0, fetched = 0;
      for (const f of GATED) {
        const sim = new Sim(journey), shut = barriers(f, true), court = f.courtyard, floor = court.min.y + 0.5;
        const centre = { x: (court.min.x + court.max.x) / 2, z: (court.min.z + court.max.z) / 2 };
        sim.events.on('abilityUsed', (e) => { if (e.id === 'phase' && e.to) steps++; });
        // the gate, every seal, and the four longest wards that stand on the floor
        const span = (b: Box3): number => Math.max(b.max.x - b.min.x, b.max.z - b.min.z);
        const wards = shut.filter((s) => s.tag === 'ward' && s.box.min.y <= floor && s.box.max.y >= floor + 2).sort((a, b) => span(b.box) - span(a.box)).slice(0, 4);
        const aims = [...shut.filter((s) => s.tag !== 'ward'), ...wards];
        /** Past a barrier: on the other side of it than the court's centre, over its length and its height; or out of the ring altogether. */
        const past = (q: Vec3): string | null => {
          for (const s of shut) {
            const b = s.box, a = thinAxis(b), l: Ax = a === 'x' ? 'z' : 'x';
            if (q[l] < b.min[l] || q[l] > b.max[l] || q.y + 1.7 <= b.min.y || q.y >= b.max.y) continue;
            if ((q[a] - middle(b, a)) * (centre[a] - middle(b, a)) < 0) return `${s.tag} #${s.id}`;
          }
          const o = f.bounds;
          return q.x < o.min.x - 0.4 || q.x > o.max.x + 0.4 || q.z < o.min.z - 0.4 || q.z > o.max.z + 0.4 ? 'the whole ring' : null;
        };
        for (let i = 0; i < STARTS; i++) {
          tries++;
          sim.physics.setDynamicSolids([]);
          const aim = aims[i % aims.length], b = aim.box, a = thinAxis(b), l: Ax = a === 'x' ? 'z' : 'x';
          const what = `${f.name}, start ${i} at ${aim.tag} #${aim.id}`;
          const inward = Math.sign(centre[a] - middle(b, a)), along = 0.1 + 0.8 * ((0.5 + Math.floor(i / aims.length) * 0.618) % 1);
          // the nearest place inside the court, from the barrier toward its middle, where he can stand
          let start: Vec3 | null = null;
          for (let q = 1.2; q < 30 && !start; q += 0.4) {
            const v = { x: 0, y: 0, z: 0 };
            v[a] = (inward > 0 ? b.max[a] : b.min[a]) + inward * q;
            v[l] = clamp(b.min[l] + (b.max[l] - b.min[l]) * along, court.min[l] + 0.6, court.max[l] - 0.6);
            if (v[a] < court.min[a] + 0.4 || v[a] > court.max[a] - 0.4) continue;
            v.y = sim.physics.groundHeight(v.x, v.z, floor + 2).y + 0.01;
            const body = box3(v.x - 0.35, v.y, v.z - 0.35, v.x + 0.35, v.y + 1.7, v.z + 0.35);
            if (v.y > floor - 1 && sim.physics.isFree(body) && !sim.physics.inZone(body, 'deepWater') && !sim.physics.inZone(body, 'killVolume')) start = v;
          }
          if (!start) { bad.push(`${what}: no place to stand`); continue; }
          const p = enter(sim, start, phase ? phaseKit() : createCombatKit().combat);
          // his trail: about the court (toward its centre, a quarter turn every 0.75 s) and back to the start
          let walked = 0;
          for (let k = 0; k < 300 && walked < 3.2; k++) {
            const q0 = { ...p.pos };
            sim.step(inp({ yaw: Math.atan2(centre.x - start.x, centre.z - start.z) + Math.floor(k / 45) * (Math.PI / 2), down: ['forward'] }), FIXED_DT);
            walked += Math.hypot(p.pos.x - q0.x, p.pos.z - q0.z);
          }
          if (walked < 3) { bad.push(`${what}: walked only ${walked.toFixed(2)} m, at ${at(p.pos)}`); continue; }
          walkTo(sim, p, start.x, start.z, 240);
          sim.physics.setDynamicSolids(shut);
          if (!sim.physics.isFree(inner(p)) || past(p.pos)) { bad.push(`${what}: not free inside when it shut, at ${at(p.pos)}`); continue; }

          const rng = new Rng(1000 * f.id + i);
          let move: Move = 'run', off = 0, near = Infinity;
          for (let k = 0; k < STEPS; k++) {
            const j = k % 45, block = Math.floor(k / 180);
            if (j === 0) {
              // 3 s of each move, then 5 s of all of them mixed (without Phase its key does nothing: he runs)
              move = block < MOVES.length ? MOVES[block] : rng.pick(MOVES);
              off = rng.range(-0.6, 0.6);
            }
            const to = { x: clamp(p.pos.x, b.min.x, b.max.x), z: clamp(p.pos.z, b.min.z, b.max.z) };
            const spec: InputSpec = { yaw: Math.atan2(to.x - p.pos.x, to.z - p.pos.z) + off, ...press(move, j) };
            const q0 = { ...p.pos };
            if (phase && spec.pressed?.includes('ability3')) asked++;
            sim.step(inp(spec), FIXED_DT);
            for (const s of shut) {
              const c = s.box;
              if (p.pos.y + 1.7 > c.min.y && p.pos.y < c.max.y)
                near = Math.min(near, Math.hypot(p.pos.x - clamp(p.pos.x, c.min.x, c.max.x), p.pos.z - clamp(p.pos.z, c.min.z, c.max.z)));
            }
            const hit = shut.find((s) => through(q0, p.pos, s.box)), out = hit ? `${hit.tag} #${hit.id}` : past(p.pos);
            if (out) {
              bad.push(`${what}: past ${out} at ${(k * FIXED_DT).toFixed(2)} s, ${move} (${[...(spec.down ?? []), ...(spec.pressed ?? [])].join(' ')}), from ${at(q0)}; ended at ${at(p.pos)}`);
              break;
            }
          }
          if (near < 0.5) touched++;
          fetched += p.unstuckReturns;
        }
      }
      console.log(`INSIDE fights ${phase ? 'with' : 'without'} Phase: ${tries} tries, ${touched} came up against a shut barrier, ${steps} Phase steps of ${asked} asked for, ${fetched} returns by the net`);
      expect(bad).toEqual([]);
      expect(tries).toBe(GATED.length * STARTS);
      expect(tries).toBe(36);
      expect(touched, 'tries that reached a barrier').toBe(36);
      expect(fetched, 'nothing for the net to do').toBe(0);
      if (phase) expect(steps, 'Phase steps taken').toBeGreaterThan(0);
      else expect(steps, 'Phase steps taken').toBe(0);
    });

  // STAGED: in the game nothing turns solid while he is in it. The same 20 s of pressing, but the barriers shut while he stands IN one,
  // his middle from 0.3 m before its near face to 0.3 m past the far one, walked to from inside and from outside.
  for (const phase of [true, false])
    it(`STAGED, ${phase ? 'with' : 'without'} Phase: shut on him in the middle of it, 36 tries of 20 s, he stays on the side his middle was on`, T, () => {
      const bad: string[] = [];
      let tries = 0, deep = 0, fetched = 0, inner0 = 0;
      const none: string[] = [];
      for (const f of GATED) {
        const sim = new Sim(journey), shut = barriers(f, true), court = f.courtyard, floor = court.min.y + 0.5;
        const centre = { x: (court.min.x + court.max.x) / 2, z: (court.min.z + court.max.z) / 2 };
        const low = shut.filter((s) => s.box.min.y <= floor + 0.6 && s.box.max.y >= floor + 1.5);
        const aims = [...low.filter((s) => s.tag === 'gate'), ...low.filter((s) => s.tag === 'seal'), ...low.filter((s) => s.tag === 'ward')];
        let done = 0;
        for (let i = 0; done < STARTS && i < 160; i++) {
          // (every third try at the gate; the others go round all the barriers he can walk into)
          const s = i % 3 === 0 ? aims[0] : aims[i % aims.length], b = s.box, a = thinAxis(b), l: Ax = a === 'x' ? 'z' : 'x', m = middle(b, a);
          const inward = Math.sign(centre[a] - m) || 1, from = i % 2 ? inward : -inward, half = (b.max[a] - b.min[a]) / 2;
          const v = { x: 0, y: 0, z: 0 }, w = { x: 0, y: 0, z: 0 };
          v[l] = w[l] = b.min[l] + (b.max[l] - b.min[l]) * (0.15 + 0.7 * ((i * 0.618) % 1));
          v[a] = m + (-1 + 2 * ((i * 0.382) % 1)) * (half + 0.3);
          w[a] = m + from * (half + 4.5);
          const what = `${f.name}, ${s.tag} #${s.id}, ${((v[a] - m) * inward).toFixed(2)} m inward of its middle, from ${from === inward ? 'inside' : 'outside'}`;
          sim.physics.setDynamicSolids([]);
          v.y = sim.physics.groundHeight(v.x, v.z, floor + 2).y;
          w.y = sim.physics.groundHeight(w.x, w.z, floor + 3).y + 0.01;
          if (!sim.physics.isFree(box3(w.x - 0.35, w.y, w.z - 0.35, w.x + 0.35, w.y + 1.7, w.z + 0.35))) { none.push(what); continue; }
          const p = enter(sim, w, phase ? phaseKit() : createCombatKit().combat);
          if (Math.abs(v[a] - m) < 0.01 || !p.alive() || standAt(sim, p, v.x, v.z)) { none.push(what); continue; }
          done++;
          tries++;
          if (Math.sign(v[a] - m) === inward) inner0++;
          sim.physics.setDynamicSolids(shut);
          const heldBy = shut.filter((q) => deepIn(p, q.box)), side = heldBy.map((q) => { const x = thinAxis(q.box); return Math.sign(p.pos[x] - middle(q.box, x)); });
          if (heldBy.length) deep++;
          const rng = new Rng(7000 * f.id + i);
          let move: Move = 'run', off = 0, stuck = 0;
          for (let k = 0; k < STEPS; k++) {
            const j = k % 45, block = Math.floor(k / 180);
            if (j === 0) { move = block < MOVES.length ? MOVES[block] : rng.pick(MOVES); off = rng.range(-0.6, 0.6); }
            // (at the middle of the barrier's other side: straight through it, if there were a way)
            const to = { x: clamp(p.pos.x, b.min.x, b.max.x), z: clamp(p.pos.z, b.min.z, b.max.z) };
            to[a] = m - Math.sign(v[a] - m) * (half + 2);
            const q0 = { ...p.pos };
            sim.step(inp({ yaw: Math.atan2(to.x - p.pos.x, to.z - p.pos.z) + off, ...press(move, j) }), FIXED_DT);
            stuck = sim.physics.querySolids(inner(p)).length ? stuck + 1 : 0;
            let out: string | null = null;
            heldBy.forEach((q, n) => {
              const c = q.box, x = thinAxis(c), o: Ax = x === 'x' ? 'z' : 'x';
              if (p.pos[o] >= c.min[o] && p.pos[o] <= c.max[o] && p.pos.y + 1.7 > c.min.y && p.pos.y < c.max.y && (p.pos[x] - middle(c, x)) * side[n] < 0) out = `on the other side of ${q.tag} #${q.id}`;
            });
            const hit = shut.find((q) => !heldBy.includes(q) && through(q0, p.pos, q.box));
            if (hit) out = `through ${hit.tag} #${hit.id}`;
            if (stuck > OUT_STEPS + 2) out = `in a solid for ${stuck} steps`;
            if (out) { bad.push(`${what}: ${out} at ${(k * FIXED_DT).toFixed(2)} s, ${move}, from ${at(q0)} to ${at(p.pos)}, ${p.unstuckReturns} fetched`); break; }
          }
          fetched += p.unstuckReturns;
        }
      }
      console.log(`INSIDE shut on him ${phase ? 'with' : 'without'} Phase: ${tries} tries (${none.length} places he cannot walk to left out), ${deep} deep in a barrier, ${inner0} with his middle on the inside, ${fetched} returns by the net`);
      expect(bad).toEqual([]);
      expect(tries).toBe(36);
      expect(deep, 'in a barrier when it shut').toBeGreaterThan(18);
      expect(inner0).toBeGreaterThan(6);
      expect(tries - inner0).toBeGreaterThan(6);
    });
});
