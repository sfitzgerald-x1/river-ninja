// THE WAY UP THROUGH A GAP HE DOES NOT FIT (berserker.ts `shunLeg`): the planner tries a body of radius × GRID.bodyMul, 0.798 m wide, and he is 0.84 m. A gap of 0.81 m
// between them is a way to it and a wall to him: once he has jammed there, that leg is shut for a while and he is sent round. Real steering, planner and physics;
// the player is held on his spot and made whole every step. The same gap on level ground, for the near planner (up to 40 m) and the far one (beyond).
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import type { PhysicsWorld } from '../../core/physics';
import { GRID, GroundPlanner, isPartial, PENDING } from '../bandit/groundPath';
import { BERSERKER as B, type BerserkerActor } from './index';
import { alert, at, flat, setup, solid, spawn } from './testkit';

vi.setConfig({ testTimeout: 60_000 });
afterEach(() => vi.restoreAllMocks());

const ID = 701, TOP = 3.6, TREAD = 0.42, STEPS = 15, MOST = 25;
const HEAD = -TREAD * STEPS;
const wood = { material: 'wood' } as const;
/** The deck and its one stair: its foot at x = 0, up toward -x; the player stands on the deck, he starts at x = 12 straight before the stair. */
const HE = at(-10, TOP, 0), FROM = at(12, 0, 0);
const deckAndStair = (): Solid[] => [
  solid(-14, TOP - 0.4, -2, HEAD, TOP, 2, wood),
  ...Array.from({ length: STEPS }, (_, k) => solid(HEAD + TREAD * k, -1, -1.5, HEAD + TREAD * (k + 1), TOP - (TOP / STEPS) * k, 1.5, wood)),
];

/** THE GAP, on the straight line to the stair, its middle on a cell of the planner's grid (one a hand's breadth aside holds no body 0.798 m wide). */
const GAP = 0.81, GAP_X = 4 * GRID.cell, WIDE = 6.4;
const pillars = (): Solid[] => [
  solid(GAP_X - 0.5, 0, GAP / 2, GAP_X + 0.5, 4, WIDE),
  solid(GAP_X - 0.5, 0, -WIDE, GAP_X + 0.5, 4, -GAP / 2),
];
/** A lane 1.2 m wide and 2 m long before it, which he does fit: it keeps him square to the gap. On open ground he slides to and fro along the pillars, and a question
 *  asked from beside the gap finds the way round by luck, with no leg shut. */
const lane = (): Solid[] => [
  solid(GAP_X + 0.5, 0, 0.6, GAP_X + 2.5, 4, 1.6),
  solid(GAP_X + 0.5, 0, -1.6, GAP_X + 2.5, 4, -0.6),
];
const inGap = (p: Vec3) => Math.round(p.x / GRID.cell) === GAP_X / GRID.cell && Math.round(p.z / GRID.cell) === 0;

interface Priv {
  wayGround?: GroundPlanner | null;
  planner: GroundPlanner | null;
  farPlanner: GroundPlanner | null;
}
const priv = (b: BerserkerActor) => b as unknown as Priv;

/** The climb to the player, until he is on the deck and has warned him, or for MOST s. */
function climb(solids: Solid[]) {
  const w = setup([spawn(ID, FROM)], HE, flat(solids)), b = w.berserkers()[0], ph = w.sim.physics;
  const out = {
    b, reached: Infinity, warned: Infinity,
    /** the first way he was given; the legs shut, and when the first was; the steps in which a leg was shut */
    first: null as Vec3[] | null, shut: [] as { a: Vec3; b: Vec3 }[], shutAt: Infinity, excluding: 0,
    /** the world's queries (groundHeight + isFree) in the dearest step of a question asked with a leg shut, and how many steps such questions took */
    dearest: 0, reasked: 0,
  };

  let counting = false, queries = 0;
  const ground = ph.groundHeight.bind(ph), free = ph.isFree.bind(ph);
  ph.groundHeight = (...a: Parameters<PhysicsWorld['groundHeight']>) => {
    if (counting) queries++;
    return ground(...a);
  };
  ph.isFree = (...a: Parameters<PhysicsWorld['isFree']>) => {
    if (counting) queries++;
    return free(...a);
  };
  const path = GroundPlanner.prototype.path, exclude = GroundPlanner.prototype.excludeLeg;
  vi.spyOn(GroundPlanner.prototype, 'path').mockImplementation(function (this: GroundPlanner, ...a: Parameters<typeof path>) {
    if (!this.gentle) return path.apply(this, a); // (his ordinary planner; the far one, gentle too, is never made here: checked below)
    queries = 0;
    counting = true;
    const r = path.apply(this, a);
    counting = false;
    if (r !== PENDING && r !== null && !isPartial(r)) out.first ??= r.map((p) => ({ ...p }));
    if (this.excluding(w.sim.time)) {
      out.reasked++;
      out.dearest = Math.max(out.dearest, queries);
    }
    return r;
  });
  vi.spyOn(GroundPlanner.prototype, 'excludeLeg').mockImplementation(function (this: GroundPlanner, ...a: Parameters<typeof exclude>) {
    const ok = exclude.apply(this, a);
    if (ok) {
      out.shut.push({ a: { ...a[0] }, b: { ...a[1] } });
      out.shutAt = Math.min(out.shutAt, w.sim.time);
    }
    return ok;
  });

  const step = () => {
    w.player.health.hp = w.player.health.max;
    Object.assign(w.player.pos, HE);
    Object.assign(w.player.vel, at(0, 0, 0));
    w.step();
  };
  step(); // (everybody is placed)
  alert(w, b);
  const t0 = w.sim.time;
  for (let t = 0; t < MOST && !(out.reached < Infinity && out.warned < Infinity); t += FIXED_DT) {
    step();
    if (priv(b).wayGround?.excluding(w.sim.time)) out.excluding++;
    if (b.pos.y > TOP - 0.1 && b.pos.x < HEAD + TREAD) out.reached = Math.min(out.reached, w.sim.time - t0);
    out.warned = Math.min(out.warned, (w.events('enemyTelegraph', (p) => p.enemyId === ID)[0]?.time ?? Infinity) - t0);
  }
  expect(priv(b).farPlanner, 'the only gentle planner is the one for the way up').toBeNull();
  return out;
}

describe('a leg of the way up on which he jams', () => {
  it('a gap of 0.81 m on the straight line to the stair: he jams once, is sent round it, and is on the deck and at the player within 25 s', () => {
    expect(GAP, 'too narrow for him').toBeLessThan(2 * B.radius);
    expect(GAP, 'wide enough for the planner').toBeGreaterThan(2 * B.radius * GRID.bodyMul);
    const r = climb([...deckAndStair(), ...pillars(), ...lane()]);
    const s = (t: number) => (t < Infinity ? `${t.toFixed(2)} s` : 'never');
    console.log(`[wayShun 0.81m] on the deck ${s(r.reached)}, first warning ${s(r.warned)}; first leg shut ${s(r.shutAt)} (${r.shut.length} in all); dearest re-ask step ${r.dearest} queries (groundHeight + isFree), over ${r.reasked} steps; ends at ${r.b.pos.x.toFixed(1)}, ${r.b.pos.y.toFixed(1)}, ${r.b.pos.z.toFixed(1)}`);
    expect(r.first?.some(inGap), 'the first way leads through the gap').toBe(true);
    expect(r.reached, 'on the deck').toBeLessThan(MOST);
    expect(r.warned, 'the player warned').toBeLessThan(MOST);
    expect(r.shut.some((l) => inGap(l.a) || inGap(l.b)), 'the leg shut is the one into the gap').toBe(true);
    expect(r.reasked, 'asked again with it shut').toBeGreaterThan(0);
  });

  it('an open stair: no leg is ever shut', () => {
    const r = climb(deckAndStair());
    expect(r.reached, 'on the deck').toBeLessThan(MOST);
    expect(priv(r.b).wayGround, 'he did ask').toBeTruthy();
    expect(r.excluding, 'steps with a leg shut').toBe(0);
    expect(r.shut).toEqual([]);
  });
});

/** THE GAP ON LEVEL GROUND, on the straight line from `from` to a player at `he` more than a rush (11 m) beyond it: until he has warned that player, or for `most` s.
 *  He is told of the player every half second, as a battle tells him: at 52 m he sees nobody. */
function chase(from: Vec3, he: Vec3, most: number, which: 'planner' | 'farPlanner') {
  const w = setup([spawn(ID, from)], he, flat([...pillars(), ...lane()])), b = w.berserkers()[0], ph = w.sim.physics;
  const out = {
    b, warned: Infinity, warnedAt: null as Vec3 | null,
    /** the legs shut on the planner asked about, when the first was, and those shut on any other */
    shut: [] as { a: Vec3; b: Vec3 }[], shutAt: Infinity, others: 0,
    /** he was in the gap's mouth; the most he was off the straight line (the way round is more than WIDE) */
    jammed: false, aside: 0,
    dearest: 0, reasked: 0,
  };
  let counting = false, queries = 0;
  const ground = ph.groundHeight.bind(ph), free = ph.isFree.bind(ph);
  ph.groundHeight = (...a: Parameters<PhysicsWorld['groundHeight']>) => {
    if (counting) queries++;
    return ground(...a);
  };
  ph.isFree = (...a: Parameters<PhysicsWorld['isFree']>) => {
    if (counting) queries++;
    return free(...a);
  };
  const path = GroundPlanner.prototype.path, exclude = GroundPlanner.prototype.excludeLeg;
  vi.spyOn(GroundPlanner.prototype, 'path').mockImplementation(function (this: GroundPlanner, ...a: Parameters<typeof path>) {
    if (this !== priv(b)[which] || !this.excluding(w.sim.time)) return path.apply(this, a);
    queries = 0;
    counting = true;
    const r = path.apply(this, a);
    counting = false;
    out.reasked++;
    out.dearest = Math.max(out.dearest, queries);
    return r;
  });
  vi.spyOn(GroundPlanner.prototype, 'excludeLeg').mockImplementation(function (this: GroundPlanner, ...a: Parameters<typeof exclude>) {
    const ok = exclude.apply(this, a);
    if (ok && this !== priv(b)[which]) out.others++;
    else if (ok) {
      out.shut.push({ a: { ...a[0] }, b: { ...a[1] } });
      out.shutAt = Math.min(out.shutAt, w.sim.time - t0);
    }
    return ok;
  });

  const step = () => {
    w.player.health.hp = w.player.health.max;
    Object.assign(w.player.pos, he);
    Object.assign(w.player.vel, at(0, 0, 0));
    w.step();
  };
  step(); // (everybody is placed)
  const t0 = w.sim.time, tell = Math.round(0.5 / FIXED_DT);
  for (let k = 0; k * FIXED_DT < most && out.warned === Infinity; k++) {
    if (k % tell === 0) alert(w, b);
    step();
    if (Math.abs(b.pos.x - (GAP_X + 0.5 + B.radius)) < 0.1 && Math.abs(b.pos.z) < 0.3) out.jammed = true;
    out.aside = Math.max(out.aside, Math.abs(b.pos.z));
    const warning = w.events('enemyTelegraph', (p) => p.enemyId === ID)[0];
    if (warning) {
      out.warned = warning.time - t0;
      out.warnedAt = { ...b.pos };
    }
  }
  return out;
}

describe('a leg on level ground on which he jams', () => {
  const rows = [
    { name: 'near-ground', which: 'planner', from: at(10, 0, 0), he: at(-6, 0, 0), most: 20 },
    { name: 'far-ground', which: 'farPlanner', from: at(12, 0, 0), he: at(-40, 0, 0), most: 30 },
  ] as const;
  for (const { name, which, from, he, most } of rows)
    it(`${name}: a gap of 0.81 m on the straight line to a player ${from.x - he.x} m off: he jams, is sent round it, and warns him within ${most} s`, () => {
      expect(GAP_X - he.x, 'no rush from the gap reaches the player').toBeGreaterThan(B.rush.maxRange);
      const r = chase(from, he, most, which);
      const s = (t: number) => (t < Infinity ? `${t.toFixed(2)} s` : 'never');
      console.log(`[wayShun ${name}] first warning ${s(r.warned)}${r.warnedAt ? ` from ${r.warnedAt.x.toFixed(1)}, ${r.warnedAt.z.toFixed(1)}` : ''}; first leg shut ${s(r.shutAt)} (${r.shut.length} in all); dearest re-ask step ${r.dearest} queries (groundHeight + isFree), over ${r.reasked} steps; ends at ${r.b.pos.x.toFixed(1)}, ${r.b.pos.y.toFixed(1)}, ${r.b.pos.z.toFixed(1)}`);
      expect(r.jammed, 'he does stand jammed in the mouth of the gap').toBe(true);
      expect(r.warned, 'the player warned').toBeLessThan(most);
      expect(r.aside, 'he went round the end of the wall').toBeGreaterThan(WIDE);
      expect(r.shut.some((l) => inGap(l.a) || inGap(l.b)), 'the leg shut is the one into the gap').toBe(true);
      expect(r.others, 'legs shut on another planner').toBe(0);
      expect(r.reasked, 'asked again with it shut').toBeGreaterThan(0);
    });
});
