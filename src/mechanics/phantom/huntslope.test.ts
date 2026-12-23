// A HUNTER ARRIVES ON ANY GROUND A BODY CAN STAND ON (the Mechanics Lead's ruling on the slope facts, variant b1): a hunt
// member's appear point / landing footprint tolerance is R·√2·tan(MAX_WALK_SLOPE_DEG) (HUNT_EDGE_TOLERANCE, 0.59 m) —
// scoped to a hunt member's own update, canSleep and arrival probe (edgeToleranceFor); every other phantom keeps
// APPEAR.edgeTolerance (0.3 m), so no ordinary trace moves. `huntArrivalExists` runs the same constant path.
import { afterEach, describe, expect, it } from 'vitest';
import { FIXED_DT, MAX_WALK_SLOPE_DEG } from '../../core/contract';
import { APPEAR, edgeToleranceFor, HUNT_EDGE_TOLERANCE, R, standable } from './appear';
import { HUNT_WAVES } from './hunt';
import { at, huntField, huntWorld, Puppet } from './huntkit';
import { huntArrivalExists, type PhantomActor } from './phantom';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const BACKSTOP = 120_000;
const W0 = { ...HUNT_WAVES };
afterEach(() => Object.assign(HUNT_WAVES, W0));

// a 46° ramp (as the run gap's rims and the bridge's ends: 44–48°) rising east from x 30 to a 4 m bench
const TAN = Math.tan((46 * Math.PI) / 180);
const ramp = (x: number) => Math.max(0, Math.min(4, (x - 30) * TAN));
const SPOT = at(32.9, ramp(32.9), -30); // 3.0 m up the ramp: beyond the 2 m drop band to the floor, 1 m under the bench

describe('(b1) A HUNTER ARRIVES ON A SLOPE A BODY STANDS ON; NO OTHER PHANTOM CHANGES', () => {
  it('the tolerance is derived (R·√2·tan of the walk limit), and only inside a hunt member\'s scope: a 45° point is refused by the default (a road ambusher\'s) and taken by a hunter', () => {
    expect(HUNT_EDGE_TOLERANCE).toBeCloseTo(R * Math.SQRT2 * Math.tan((MAX_WALK_SLOPE_DEG * Math.PI) / 180), 12);
    expect(APPEAR.edgeTolerance).toBe(0.3);
    const f = huntField({ spacing: 0, nest: false, pair: false, lone: [at(10, 0, -30)], ground: (x) => ramp(x) });
    const pl = new Puppet(at(0, 0, -60));
    const w = huntWorld(f.level, pl, { activation: true });
    const ctx = w.sim.context(undefined as never, FIXED_DT);
    const p = at(31.5, ramp(31.5), -40); // mid-ramp, 45°+ ground
    const road = standable(ctx, p);
    const hunter = edgeToleranceFor(HUNT_EDGE_TOLERANCE, () => standable(ctx, p));
    const after = standable(ctx, p);
    console.log(`[slope] tolerance ${HUNT_EDGE_TOLERANCE.toFixed(4)} m; a point on the 46° ramp: default ${road ?? 'standable'}, hunter ${hunter ?? 'standable'}, default again ${after ?? 'standable'}`);
    expect(road).toBe('edge');
    expect(hunter).toBeNull();
    expect(after).toBe('edge');
  });
  it('the arrival exists for a player standing 3 m up a 46° ramp (none did at 0.3 m); a live hunt tells on him there within 4 s of the wake, from a mark on the slope or the bench', () => {
    HUNT_WAVES.wave = 1000; // (one endless wave: the measure is the arrival, not a lull)
    const f = huntField({ spacing: 0, nest: false, pair: false, lone: [at(36, 4, -22)], ground: (x) => ramp(x) });
    const exists = huntArrivalExists(f.level, SPOT);
    const pl = new Puppet(SPOT);
    pl.hpNow = 999;
    pl.plan = () => ({ pos: { ...SPOT } });
    const w = huntWorld(f.level, pl, { activation: true });
    const h = w.hunters[0] as PhantomActor;
    w.run(0.3);
    const r = h.receiveHit({ attackerId: pl.id, damage: 12, kind: 'shuriken', knockback: { x: 0, y: 0, z: 0 }, pos: { ...h.pos } } as never, w.sim.context(undefined as never, FIXED_DT)) as B;
    const wake = w.sim.time;
    w.run(6);
    const tell = w.ev('enemyTelegraph').find((e: B) => e.time >= wake);
    const mark = w.ev('teleport').find((e: B) => e.time >= wake && (e.p.phase === 'appearTell' || e.p.to));
    console.log(`[slope] arrival on the ramp ${exists}; woken ${r?.applied}; first telegraph ${tell ? (tell.time - wake).toFixed(2) + ' s' : 'none'} after the wake${mark ? `, mark at y ${((mark.p.to ?? mark.p.pos) as B)?.y?.toFixed?.(2)}` : ''}`);
    expect(exists).toBe(true);
    expect(r?.applied).toBe(true);
    expect(tell).toBeDefined();
    expect((tell as B).time - wake).toBeLessThanOrEqual(4 + 1e-9);
  }, BACKSTOP);
});
