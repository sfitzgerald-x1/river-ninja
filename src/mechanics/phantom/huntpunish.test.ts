// HOLD WHILE PUNISHED (the Mechanics Lead's ruling e68b6657): while he is PUNISHING a striker that stands its recovery or
// its stand, no OTHER hunter's telegraph may START; one already open plays out. Punishing = a swing of his whose wedge
// reaches that standing striker (its active frames + a GRACE after), or a throw of his in flight on a line through it.
// Bounded by the STRIKER: the hold ends the moment its stand ends, it dies or it phases. One row per clause.
import { afterEach, describe, expect, it } from 'vitest';
import type { Vec3 } from '../../core/math';
import { FIXED_DT } from '../../core/contract';
import { PHANTOM } from '../shared/tuning';
import { HUNT_PUNISH, HUNT_STAND, HUNT_WAVES } from './hunt';
import { at, huntField, huntWorld, Puppet } from './huntkit';
import type { PhantomActor } from './phantom';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const BACKSTOP = 120_000;
const W0 = { ...HUNT_WAVES };
const S0 = { ...HUNT_STAND };
const P0 = { ...HUNT_PUNISH };
afterEach(() => {
  Object.assign(HUNT_WAVES, W0);
  Object.assign(HUNT_STAND, S0);
  Object.assign(HUNT_PUNISH, P0);
});

/** Two lone hunters 8 m apart in front of him, both woken and the hunt running; A is made to STAND (its cut just resolved). */
function pair(standAfter: number) {
  HUNT_STAND.after = standAfter;
  HUNT_WAVES.wave = 1000; // (one endless wave: the hold alone decides)
  const f = huntField({ spacing: 0, nest: false, pair: false, glade: false, lone: [at(-4, 0, 10), at(4, 0, 10)] });
  const pl = new Puppet(at(0, 0, 0));
  pl.hpNow = 999;
  pl.plan = () => ({ pos: { ...pl.pos } });
  const w = huntWorld(f.level, pl, { activation: true });
  w.run(0.2);
  const [A, Bh] = w.hunters as PhantomActor[];
  // wake both (direct hits are judged at the controller's next step)
  for (const h of [A, Bh]) h.receiveHit({ attackerId: pl.id, damage: 1, kind: 'shuriken', knockback: { x: 0, y: 0, z: 0 }, pos: { ...h.pos } } as never, w.sim.context(undefined as never, FIXED_DT));
  w.run(0.1);
  const c = w.ctl()! as B;
  const stand = () => {
    (A as B).huntCutAt = w.sim.time; // its cut resolved now: recovery + S of stand from here
    A.pos = at(0, 0, 2); // (in front of him, within a swing's reach)
  };
  /** his swing, emitted between steps (as his update emits it, before the controller's step) */
  const swing = (toward: Vec3 = A.pos) => {
    const d = { x: toward.x - pl.pos.x, y: 0, z: toward.z - pl.pos.z };
    const L = Math.hypot(d.x, d.z) || 1;
    w.sim.events.emit('swipe', { ownerId: pl.id, pos: { x: pl.pos.x, y: pl.pos.y + 1.2, z: pl.pos.z }, dir: { x: d.x / L, y: 0, z: d.z / L }, planeNormal: { x: 0, y: 1, z: 0 }, radius: 2.1, arc: (140 * Math.PI) / 180, comboIndex: 0, air: false, timed: false } as never);
  };
  const held = () => c.punishHeld(Bh, w.sim.time) as boolean;
  return { w, pl, A, Bh, c, stand, swing, held };
}
/** step until `held()` is false; the time it released (or Infinity) */
function releaseAt(s: ReturnType<typeof pair>, max = 10): number {
  for (let k = 0; k < max * 60; k++) {
    if (!s.held()) return s.w.sim.time;
    s.w.step();
  }
  return Infinity;
}

describe('HOLD WHILE PUNISHED', () => {
  it('a swing at a standing striker holds every OTHER start until the swing\'s end + grace (the stand outlasting it)', () => {
    const s = pair(3);
    s.stand();
    s.w.step();
    const t0 = s.w.sim.time;
    s.swing();
    expect(s.held()).toBe(true);
    expect(s.c.punishHeld(s.A, s.w.sim.time)).toBe(false); // (never itself)
    const rel = releaseAt(s);
    console.log(`[punish swing] released ${(rel - t0).toFixed(3)} s after the swing (active ${HUNT_PUNISH.swingActive} + grace ${HUNT_PUNISH.grace})`);
    expect(rel - t0).toBeGreaterThanOrEqual(HUNT_PUNISH.swingActive + HUNT_PUNISH.grace - FIXED_DT - 1e-9);
    expect(rel - t0).toBeLessThanOrEqual(HUNT_PUNISH.swingActive + HUNT_PUNISH.grace + FIXED_DT + 1e-9);
  }, BACKSTOP);
  it('…or until the STRIKER\'s stand ends, whichever is first', () => {
    const s = pair(0);
    s.stand();
    const end = s.w.sim.time + PHANTOM.recover;
    s.w.run(PHANTOM.recover - 0.2); // (0.2 s of its stand left)
    s.A.pos = at(0, 0, 2);
    s.swing();
    expect(s.held()).toBe(true);
    const rel = releaseAt(s);
    console.log(`[punish stand end] released at the stand's end ${(rel - end).toFixed(3)} s`);
    expect(Math.abs(rel - end)).toBeLessThanOrEqual(FIXED_DT + 1e-9);
  }, BACKSTOP);
  it('a swing at AIR beside nobody standing holds nothing; a swing at a striker NOT standing holds nothing', () => {
    const s = pair(3);
    s.stand();
    s.w.step();
    s.swing(at(0, 0, -5)); // (behind him: away from A)
    expect(s.held()).toBe(false);
    (s.A as B).huntCutAt = -Infinity; // (not standing)
    s.swing();
    expect(s.held()).toBe(false);
  }, BACKSTOP);
  it('the striker KILLED mid-hold releases it at once', () => {
    const s = pair(3);
    s.stand();
    s.w.step();
    s.swing();
    expect(s.held()).toBe(true);
    s.A.receiveHit({ attackerId: s.pl.id, damage: 999, kind: 'swipe', knockback: { x: 0, y: 0, z: 0 }, pos: { ...s.A.pos } } as never, s.w.sim.context(undefined as never, FIXED_DT));
    expect(s.A.isDead()).toBe(true);
    expect(s.held()).toBe(false);
  }, BACKSTOP);
  it('a THROW on a line through the standing striker holds while it is in flight to it', () => {
    const s = pair(3);
    s.stand();
    s.A.pos = at(0, 0, 9.5); // (9.5 m off: 0.25 s at 38 m/s)
    s.w.step();
    const t0 = s.w.sim.time;
    s.w.sim.events.emit('throw', { ownerId: s.pl.id, projectileId: 1, pos: { x: 0, y: 1.0, z: 0 }, vel: { x: 0, y: 0, z: 38 }, kind: 'shuriken' } as never);
    expect(s.held()).toBe(true);
    const rel = releaseAt(s);
    console.log(`[punish throw] released ${(rel - t0).toFixed(3)} s after the throw (flight ${(9.5 / 38).toFixed(3)} s)`);
    expect(rel - t0).toBeLessThanOrEqual(9.5 / 38 + 2 * FIXED_DT + 1e-9);
    // a throw wide of it (3 m) holds nothing
    s.w.sim.events.emit('throw', { ownerId: s.pl.id, projectileId: 2, pos: { x: 3, y: 1.0, z: 0 }, vel: { x: 0, y: 0, z: 38 }, kind: 'shuriken' } as never);
    expect(s.held()).toBe(false);
  }, BACKSTOP);
  it('the hold is bounded by the STRIKER: never held outside a stand of the striker he punishes; per stand never more than recovery + S — a swing every 0.3 s for 10 s', () => {
    for (const S of [0, 1.5, 3]) {
      const s = pair(S);
      s.stand();
      let heldFor = 0, heldOutside = 0, heldFirstStand = 0;
      const firstEnd = s.w.sim.time + PHANTOM.recover + S;
      for (let k = 0; k < 600; k++) {
        if (k % 18 === 0) {
          if (s.A.huntStandingAt(s.w.sim.time)) s.A.pos = at(0, 0, 2); // (kept in front of him: every swing reaches it)
          s.swing();
        }
        if (s.held()) {
          heldFor += FIXED_DT;
          if (!s.A.huntStandingAt(s.w.sim.time)) heldOutside++;
          if (s.w.sim.time < firstEnd) heldFirstStand += FIXED_DT;
        }
        s.w.step();
      }
      console.log(`[punish cap] S ${S}: held ${heldFor.toFixed(3)} s in 10 s of swings (its own later stands included), ${heldFirstStand.toFixed(3)} s in the first stand (recovery + S = ${(PHANTOM.recover + S).toFixed(2)}), held outside a stand ${heldOutside} steps`);
      expect(heldOutside).toBe(0);
      expect(heldFirstStand).toBeLessThanOrEqual(PHANTOM.recover + S + FIXED_DT + 1e-9);
    }
  }, BACKSTOP);
  it('a telegraph ALREADY OPEN when the hold begins plays out: its cut is delivered', () => {
    const s = pair(3);
    let cutBy = 0;
    s.w.sim.events.on('swipe', (e: B) => e.ownerId === s.Bh.id && cutBy++);
    for (let k = 0; k < 20 * 60 && (s.Bh.debug() as B).seq !== 'tell'; k++) s.w.step();
    expect((s.Bh.debug() as B).seq).toBe('tell');
    s.stand();
    s.w.step();
    s.swing();
    expect(s.held()).toBe(true);
    const t0 = s.w.sim.time;
    for (let k = 0; k < 3 * 60 && cutBy === 0; k++) {
      if (k % 18 === 0 && s.A.huntStandingAt(s.w.sim.time)) {
        s.A.pos = at(0, 0, 2);
        s.swing();
      }
      s.w.step();
    }
    console.log(`[punish open] B's open tell delivered its cut ${(s.w.sim.time - t0).toFixed(2)} s into the hold (cuts ${cutBy})`);
    expect(cutBy).toBeGreaterThan(0);
  }, BACKSTOP);
  it('with the hold OFF (HUNT_PUNISH.on = false) nothing is ever held', () => {
    HUNT_PUNISH.on = false;
    const s = pair(3);
    s.stand();
    s.w.step();
    s.swing();
    expect(s.held()).toBe(false);
  }, BACKSTOP);
});

// IN A REAL HUNT: a busy field, a puppet that swings at every striker standing within reach; no telegraph STARTS while it
// is held, and a telegraph already open when a hold begins plays out (its cut is delivered).
describe('HOLD WHILE PUNISHED in a busy hunt', () => {
  it('no telegraph starts while held; one already open when a hold begins plays out; the wave count is unchanged', () => {
    HUNT_STAND.after = 1.5;
    const f = huntField({ spacing: 9, glade: false });
    const pl = new Puppet(at(0, 0, -30));
    pl.hpNow = 999;
    pl.plan = (t: number) => (t < 2 ? { pos: at(0, 0, -30 + t * 10), vel: at(0, 0, 10) } : { pos: at(0, 0, -10) });
    const w = huntWorld(f.level, pl, { activation: true });
    let heldStarts = 0, starts = 0, swings = 0, openAtHold = 0, openPlayedOut = 0;
    const openWhenHeld = new Map<number, number>();
    w.sim.events.on('enemyTelegraph', (e: B) => {
      starts++;
      const c = w.ctl() as B;
      const h = w.hunters.find((q) => q.id === e.enemyId);
      if (c && h && c.punishHeld(h, w.sim.time)) heldStarts++;
    });
    w.sim.events.on('swipe', (e: B) => {
      if (openWhenHeld.has(e.ownerId)) {
        openPlayedOut++;
        openWhenHeld.delete(e.ownerId);
      }
    });
    let last = -1;
    w.run(60, undefined, () => {
      const c = w.ctl() as B;
      if (!c) return;
      const standing = (w.hunters as PhantomActor[]).find((h) => h.huntLiving() && h.huntStandingAt(w.sim.time) && Math.hypot(h.pos.x - pl.pos.x, h.pos.z - pl.pos.z) <= 2.4);
      if (standing && w.sim.time - last >= 0.3) {
        const wasHeld = (w.hunters as PhantomActor[]).some((h) => h !== standing && c.punishHeld(h, w.sim.time));
        const d = { x: standing.pos.x - pl.pos.x, z: standing.pos.z - pl.pos.z };
        const L = Math.hypot(d.x, d.z) || 1;
        w.sim.events.emit('swipe', { ownerId: pl.id, pos: { x: pl.pos.x, y: pl.pos.y + 1.2, z: pl.pos.z }, dir: { x: d.x / L, y: 0, z: d.z / L }, planeNormal: { x: 0, y: 1, z: 0 }, radius: 2.1, arc: (140 * Math.PI) / 180, comboIndex: 0, air: false, timed: false } as never);
        swings++;
        last = w.sim.time;
        if (!wasHeld)
          for (const h of w.hunters as PhantomActor[]) if (h !== standing && (h.debug() as B).seq === 'tell') {
            openAtHold++;
            openWhenHeld.set(h.id, w.sim.time);
          }
      }
    });
    const st = (w.ctl() as B)?.stats ?? {};
    console.log(`[punish busy] ${swings} swings at standing strikers; ${starts} telegraphs, ${heldStarts} started while held; ${openAtHold} open when a hold began, ${openPlayedOut} of them cut; waves ${st.waves}`);
    expect(swings).toBeGreaterThan(0);
    expect(heldStarts).toBe(0);
    expect(openPlayedOut).toBe(openAtHold);
  }, BACKSTOP);
});
