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
import { createCombatKit } from '../combat/kit';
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

interface Tally { cases: number; deep: number; physics: number; net: number; bad: string[] }
const tally = (): Tally => ({ cases: 0, deep: 0, physics: 0, net: 0, bad: [] });
/** He stands still; `solids` appear on him. Everything the first two rows ask of the case goes into `t`. No key is pressed. */
function shutOn(sim: Sim, p: Player, solids: Solid[], from: Vec3, t: Tally, what: string): void {
  t.cases++;
  const spot = { ...p.pos }, hp = p.health.hp, n0 = p.unstuckReturns;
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
  const say = (why: string): void => void t.bad.push(`${what}, ${at(spot)} in ${inIt.map((s) => `${s.tag} #${s.id}`).join(' + ')}, no keys, ${fetched ? 'fetched' : 'not fetched'}: ${why}; ended at ${at(p.pos)}`);
  if (lastIn >= OUT_STEPS) say(`still in a solid after step ${lastIn} (bound ${OUT_STEPS})`);
  else if (fetched) t.net++;
  else t.physics++;
  if (p.health.hp !== hp) say(`hurt: ${hp} → ${p.health.hp}`);
  for (const s of inIt) {
    const a = thinAxis(s.box), m = middle(s.box, a), side = Math.sign(from[a] - m);
    if ((spot[a] - m) * side > 1e-6 && (p.pos[a] - m) * side <= 0) say(`on the far side of ${s.tag} #${s.id} he had not half passed`);
  }
  for (const s of solids) if (!inIt.includes(s) && through(spot, p.pos, s.box)) say(`through another shut barrier, ${s.tag} #${s.id}`);
}

// STAGED: the game never does this. src/core/gates.test.ts, "wards never turn solid on a body: the swing waits while anyone is on
// the ward line (also mid-air), and the end of the swing re-checks", shows it: the controller waits until nobody is in the way.
describe('STAGED: a gate and its wards turn solid on him in the doorway', () => {
  it('every boss arena with a gate, 279 spots: out within 0.5 s + 2 steps, unhurt, never on the wrong side', T, () => {
    const t = tally(), sim = new Sim(journey);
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
          const z0 = (outside < 0 ? g.min.z : g.max.z) + outside * 5;
          const p = enter(sim, { x, y: sim.physics.groundHeight(x, z0, floor + 4).y + 0.01, z: z0 }), from = { ...p.pos };
          const no = standAt(sim, p, x, z);
          if (no) { t.cases++; t.bad.push(`${what}: ${no}`); continue; }
          shutOn(sim, p, solids, from, t, what);
        }
      console.log(`INSIDE ${f.name}: ${t.cases - before.cases} spots, ${t.deep - before.deep} deep, ${t.physics - before.physics} let out by physics alone, ${t.net - before.net} fetched`);
    }
    console.log(`INSIDE all: ${t.cases} spots, ${t.deep} deep, ${t.physics} let out by physics alone, ${t.net} fetched`);
    expect(t.bad).toEqual([]);
    expect(t.cases).toBe(279);
    expect(t.deep).toBeGreaterThan(0);
    expect(t.physics + t.net).toBe(t.deep);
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
function atBar(thick: number, i: number, hollow = false) {
  const posts = [S(1, box3(-4, 0, -0.4, -2, 5, thick + 0.4)), S(2, box3(2, 0, -0.4, 4, 5, thick + 0.4))];
  const x = -2 + 4 * ACROSS[i % 3], z = -0.3 + ((thick + 0.6) * i) / (BAR_SPOTS - 1);
  const r = rig({ x, y: hollow ? 0.6 * (4.75 + thick / 2) + 0.2 : 0, z: -5 }, { level: flat(posts, hollow ? (_x, q) => 0.6 * Math.max(0, Math.abs(q - thick / 2) - 0.25) : undefined) }), from = { ...r.p.pos };
  return { r, from, no: standAt(r.sim, r.p, x, z), bar: S(9000, box3(-2, 0, 0, 2, 4, thick), { material: 'wood', tag: 'gate', group: 1 }) };
}

describe("STAGED: a gate's bar turns solid on him between two posts, on flat ground", () => {
  for (const hollow of [false, true])
    for (const thick of [0.3, 1])
      it(`${thick} m thick, ${hollow ? 'in a hollow (no level way out): the net fetches him' : 'on flat ground: physics lets him out'}, 20 of 20 in time, unhurt, on the right side`, T, () => {
        const t = tally();
        for (let i = 0; i < BAR_SPOTS; i++) {
          const { r, from, no, bar } = atBar(thick, i, hollow);
          if (no) { t.cases++; t.bad.push(`spot ${i}: ${no}`); continue; }
          shutOn(r.sim, r.p, [bar], from, t, `bar ${thick} m, spot ${i}`);
        }
        console.log(`INSIDE bar ${thick} m ${hollow ? 'in a hollow' : 'on flat ground'}: ${t.cases} spots, ${t.deep} deep, ${t.physics} let out by physics alone, ${t.net} fetched`);
        expect(t.bad).toEqual([]);
        expect([t.cases, t.deep, t.physics + t.net]).toEqual([20, 20, 20]);
        if (hollow) expect(t.net, 'fetched by the net').toBeGreaterThan(0);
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
    expect(held, `held at ${held} of ${cases} spots`).toBeGreaterThanOrEqual(1);
  });
});

// STAGED: nothing in the game drops boxes on a player. It is what is left when he does end up between solids: physics carries a body out only
// where no other solid's middle is in the way, so between two middles it holds him, whatever he presses. There only this net gets him out.
describe('STAGED: between solids that hold him for good', () => {
  it('600 heaps of two to four boxes: from every one that holds a body the player is fetched, with no key and with one direction held (or he is out by himself in that time)', T, () => {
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
    const bad: string[] = [], death = { x: 30, y: 0, z: 30 };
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
        } else if (out) self++;
        else bad.push(`${what}: neither fetched nor out in 2 s, at ${at(p.pos)}`);
        if (p.health.hp !== hp) bad.push(`${what}: hurt`);
        if (!r.sim.physics.isFree(inner(p))) bad.push(`${what}: put into a solid at ${at(p.pos)}`);
        if (p.unstuckReturns && far > Math.hypot(death.x - stuck.x, death.z - stuck.z)) bad.push(`${what}: farther than a death, ${far.toFixed(1)} m`);
      }
    console.log(`INSIDE heaps: ${held.length} of ${tried} hold a body; ${cases} tries, ${fetched} fetched, ${self} out by himself, at the latest after ${(latest * FIXED_DT).toFixed(2)} s, at most ${farthest.toFixed(1)} m`);
    expect(bad).toEqual([]);
    expect(held.length, 'heaps that hold a body').toBeGreaterThan(40);
    expect(fetched, 'by the net').toBeGreaterThan(cases * 0.9);
    expect(latest).toBeLessThanOrEqual(OUT_STEPS);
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
  ];
  it('the list is whole', () => expect(PLAYS.length).toBe(10));
  for (const c of PLAYS)
    it(`${c.name}: 0 returns`, T, () => {
      const r = rig(c.from, { level: flat(c.solids), combat: c.phase ? phaseKit() : undefined });
      c.play(r);
      expect(r.p.unstuckReturns, `${c.name}: ended at ${at(r.p.pos)}`).toBe(0);
    });
});

// 12 starts an arena, 20 s each, with and without Phase: 3 arenas × 12 × 2 = 72 tries, 24 minutes of play in 25 s.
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
      expect(touched, 'tries that reached a barrier').toBeGreaterThan(0);
      if (phase) expect(steps, 'Phase steps taken').toBeGreaterThan(0);
      else expect(steps, 'Phase steps taken').toBe(0);
    });
});
