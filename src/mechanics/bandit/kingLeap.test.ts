// THE BANDIT KING's leap with something solid moved into its way AFTER take-off (a gate leaf, a bar): the chop and the
// plain hop down on his way home. Blocked, he stays at the last free place of the arc and drops from there: the chop's
// warning is called off once and nothing strikes; the hop goes on home. Each has its twin, the same solid standing just
// beside the arc, which changes nothing.
// (The test world's own body check throws when he is inside a solid: on a flight that does not look, the walls end there.)
import { describe, expect, it } from 'vitest';
import type { EnemySpawn } from '../../core/contract';
import { box3, boxesOverlap, distXZ, type Box3, type Vec3 } from '../../core/math';
import { BANDIT_KING as K } from '../shared/tuning';
import { KING_AI, KING_R } from './king';
import { at, flatLevel, setup, solid } from './kingkit';

const ID = 900;
const STEPS = 36; // KING_AI.leapFlight at 60 Hz
type World = ReturnType<typeof setup>;
type King = ReturnType<World['king']>;
type Priv = { state: string; grounded: boolean; leapFrom: Vec3 | null; leapTo: Vec3 | null; chopTell: unknown; setState(s: string, len: number): void; beginLeap(ctx: unknown, at: Vec3): void };
const priv = (k: King) => k as unknown as Priv;
const spawnAt = (pos: Vec3): EnemySpawn => ({ id: ID, kind: 'shogun', boss: 'banditKing', pos, yaw: 0, groupId: 9 });

/** Where the flight puts him at `f` (his arc, written out again here: a changed flight must show). */
function arc(a: Vec3, b: Vec3, f: number): Vec3 {
  const top = Math.max(a.y, b.y) + KING_AI.leapApex;
  return { x: a.x + (b.x - a.x) * f, y: (1 - f) ** 2 * a.y + 2 * f * (1 - f) * (2 * top - (a.y + b.y) / 2) + f * f * b.y, z: a.z + (b.z - a.z) * f };
}
/** What a leap can say from take-off on, in order, as the bus heard it (the player's own landings left out). */
const SAID = ['groundTell', 'groundTellCancel', 'groundTellLit', 'groundTellEnd', 'hit', 'land', 'shake'];
function said(w: World, from: number): string[] {
  return w.log
    .slice(from)
    .filter((e) => SAID.includes(e.type) && (e.type !== 'land' || e.p.id === ID))
    .map((e) => (e.type === 'land' ? `land ${e.p.impact}` : e.type === 'shake' ? `shake ${e.p.trauma}` : e.type));
}
const STRIKE = ['groundTellLit', 'hit', 'shake 0.35', 'groundTellEnd', 'land 14', 'shake 0.55']; // (0.35: the hit's own)

/** Put the player down at `p`, whole, for the next step. */
function hold(w: World, p: Vec3): void {
  w.player.health.hp = w.player.health.max;
  Object.assign(w.player.pos, p);
  Object.assign(w.player.vel, at(0, 0, 0));
}

/** The chop, taken off from (0, 0, 0) for (0, 0, 8); `before` runs just ahead of the take-off. The player stands 1 m
 *  beyond the landing point, well inside the ring. */
function chop(before?: (w: World, k: King) => void) {
  const w = setup([spawnAt(at(0, 0, 0))], at(0, 0, 30), flatLevel(), 0, { henchmen: false });
  w.run(0.2);
  const k = w.king();
  k.notice(w.ctx(), w.player.pos, 'hit');
  before?.(w, k);
  priv(k).beginLeap(w.ctx(), at(0, 0, 8));
  expect(k.currentState()).toBe('leap');
  const a = { ...priv(k).leapFrom! };
  const b = { ...priv(k).leapTo! };
  expect([b.x, b.z]).toEqual([0, 8]);
  const n = w.log.length;
  return { w, k, a, b, n, step: () => (hold(w, at(0, 0.001, 9)), w.step()) };
}

/** The hop down on his way home, begun by his own walkHome: from a 3 m deck at the origin toward his post 8 m off. */
function hop() {
  const deck = solid(box3(-1.5, 0, -1.5, 1.5, 3, 1.5));
  const w = setup([spawnAt(at(0, 0, 8))], at(0, 0, -50), flatLevel([deck]), 0, { henchmen: false });
  w.step();
  const k = w.king();
  Object.assign(k.pos, at(0, 3.001, 0));
  priv(k).grounded = true;
  priv(k).setState('return', 0);
  w.step();
  expect(k.currentState()).toBe('leap');
  const a = { ...priv(k).leapFrom! };
  const b = { ...priv(k).leapTo! };
  expect([b.x, b.z]).toEqual([0, 4]);
  const n = w.log.length;
  return { w, k, a, b, n, step: () => w.step() };
}

/** Five steps into the flight the solid appears; then on to the end of the leap: never inside it, and on the arc to the
 *  last. Returns the flight steps he made in all, and where the last one left him. */
function flyInto(r: ReturnType<typeof chop> | ReturnType<typeof hop>, box: Box3) {
  let i = 0;
  let last = { ...r.k.pos };
  for (; i < STEPS + 2; i++) {
    if (i === 5) r.w.sim.physics.addSolid(solid(box));
    r.step();
    if (i >= 5) expect(boxesOverlap(r.k.bounds(), box), `inside it on step ${i + 1}`).toBe(false);
    if (r.k.currentState() !== 'leap') break;
    const p = arc(r.a, r.b, (i + 1) / STEPS);
    expect(r.k.pos.x).toBeCloseTo(p.x, 9);
    expect(r.k.pos.y).toBeCloseTo(p.y, 9);
    expect(r.k.pos.z).toBeCloseTo(p.z, 9);
    last = { ...r.k.pos };
  }
  return { steps: i + 1, last };
}

/** The same solid moved aside: its near face 5 cm from his flank all the way. */
const beside = (b: Box3): Box3 => box3(KING_R + 0.05, b.min.y, b.min.z, 6, b.max.y, b.max.z);

const ACROSS = box3(-6, 0, 3.8, 6, 8, 4.2); // over the arc's middle, taller than he flies
const OVER_LANDING = box3(-6, 0, 7.9, 6, 8, 8.1); // a wall through the landing point
const LANDING_SLAB = box3(-1, 0, 7.9, 1, 0.2, 8.1); // a sill at the landing point: only the last step meets it

describe('the chop, something solid moved into its way after take-off', () => {
  // As found: the two walls throw (`inside geometry`: he flies into them); the sill is landed in, lit and struck from.
  for (const [name, box] of [['a wall across the arc', ACROSS], ['a wall over the landing point', OVER_LANDING], ['a sill filling only the landing point', LANDING_SLAB]] as const) {
    it(`${name}: he stops short and drops, the warning is called off once, nobody is hit, he recovers`, () => {
      const r = chop();
      const { steps, last } = flyInto(r, box);
      expect(steps).toBeLessThanOrEqual(STEPS);
      if (box === LANDING_SLAB) expect(steps).toBe(STEPS); // (the landing itself: every step before it was free)
      else expect(last.z).toBeLessThanOrEqual(box.min.z - KING_R);
      // handed over at the last free place of the arc, to his recovery; no ring is shown
      expect(r.k.currentState()).toBe('recover');
      expect(distXZ(r.k.pos, last)).toBeLessThan(1e-9);
      expect(r.k.pos.y).toBeLessThanOrEqual(last.y);
      expect(r.k.debugInfo().ring).toBeNull();
      expect(priv(r.k).chopTell).toBeNull();
      // straight down from there, and through his whole recovery
      let i = 0;
      for (; i < 120 && r.k.currentState() === 'recover'; i++) {
        expect(distXZ(r.k.pos, last)).toBeLessThan(1e-6);
        r.step();
        expect(boxesOverlap(r.k.bounds(), box)).toBe(false);
      }
      expect(Math.abs(i - K.chop.recover * 60)).toBeLessThanOrEqual(1);
      expect(r.k.currentState()).not.toBe('leap');
      expect(r.k.pos.y).toBeLessThan(box === LANDING_SLAB ? 0.21 : 0.01);
      expect(said(r.w, r.n)).toEqual(['groundTellCancel']);
    });

    it(`${name} (twin: just beside it): he lands on the same step and strikes`, () => {
      const r = chop();
      const { steps } = flyInto(r, beside(box));
      expect(steps).toBe(STEPS);
      expect(distXZ(r.k.pos, r.b)).toBeLessThan(1e-9);
      expect(r.k.currentState()).toBe('recover');
      expect(said(r.w, r.n)).toEqual(STRIKE);
    });
  }

  // As found this passes too (nothing looked in flight). It fails on a check in flight stricter than the take-off's: one
  // with his bare body box, without the 2 cm the take-off allows under his feet.
  it('a beam his feet only brush from above, there before take-off and let pass by it: he flies on, lands and strikes', () => {
    let beam = box3(-6, 0, 3.9, 6, 1, 4.1);
    const r = chop((w, k) => {
      const a = { ...k.pos };
      let low = Infinity; // the lowest his feet are over the beam, at the points the take-off looks at
      for (let i = 1; i <= STEPS * 2; i++) {
        const p = arc(a, at(0, 0, 8), i / (STEPS * 2));
        if (p.z + KING_R > beam.min.z && p.z - KING_R < beam.max.z) low = Math.min(low, p.y);
      }
      beam = box3(-6, 0, 3.9, 6, low + 0.015, 4.1);
      w.sim.physics.addSolid(solid(beam));
    });
    let brushed = 0;
    let steps = 0;
    while (r.k.currentState() === 'leap' && steps < STEPS + 2) {
      r.step();
      steps++;
      if (boxesOverlap(r.k.bounds(), beam)) brushed++;
    }
    expect(brushed).toBeGreaterThan(0); // (it does touch his outline)
    expect(steps).toBe(STEPS);
    expect(distXZ(r.k.pos, r.b)).toBeLessThan(1e-9);
    expect(said(r.w, r.n)).toEqual(STRIKE);
  });
});

describe('the hop down on his way home, something solid moved into its way after take-off', () => {
  const WALL = box3(-1.5, 0, 3.7, 1.5, 8, 4); // (narrow: there is a way round it)
  // As found: it throws (`inside geometry`: he flies into the wall).
  it('a wall across it: he comes down before it without a landing, and goes on home', () => {
    const r = hop();
    const { steps, last } = flyInto(r, WALL);
    expect(steps).toBeLessThan(STEPS);
    expect(last.z).toBeLessThanOrEqual(WALL.min.z - KING_R);
    expect(r.k.currentState()).toBe('return');
    expect(distXZ(r.k.pos, last)).toBeLessThan(1e-9);
    let down = -1;
    // (home on foot, or placed there by his own rule after returnCap s)
    for (let i = 0; i < (KING_AI.returnCap + 2) * 60 && r.k.currentState() !== 'dormant'; i++) {
      r.step();
      expect(boxesOverlap(r.k.bounds(), WALL)).toBe(false);
      if (down < 0 && r.k.pos.y < 0.01) down = i;
    }
    expect(down).toBeGreaterThanOrEqual(0);
    expect(down).toBeLessThan(60);
    expect(r.k.currentState()).toBe('dormant');
    expect(distXZ(r.k.pos, at(0, 0, 8))).toBeLessThanOrEqual(0.61);
    expect(said(r.w, r.n)).toEqual([]);
  });

  it('(twin: just beside it) he lands on the same step, and goes on home', () => {
    const r = hop();
    const { steps } = flyInto(r, beside(WALL));
    expect(steps).toBe(STEPS);
    expect(distXZ(r.k.pos, r.b)).toBeLessThan(1e-9);
    expect(r.k.currentState()).toBe('return');
    expect(said(r.w, r.n)).toEqual(['land 10']);
  });
});
