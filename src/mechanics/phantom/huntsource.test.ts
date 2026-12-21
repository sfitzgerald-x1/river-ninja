// THE GLADE's TRUCE RIDES ON THE THING THROWN (the Mechanics Lead's ruling on the boss reviewer's re-check of b8e43637):
// every damage source he creates with his centre inside a glade carries "from the glade" from its creation to its end;
// a hunter refuses damage and wake from it. The hunter side: the controller records the `projectileId` of each throw
// released inside a glade; a hit naming that source (`sourceId`: the projectile, on its direct hit and its burst /
// splash) is refused — no prediction. Here the hits carry `sourceId` as the combat coder's stamp will (the exact diff is
// with the Lead): on b8e43637 the release-line prediction let these through.
import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../core/math';
import { FIXED_DT } from '../../core/contract';
import { at, GLADE, huntField, huntWorld, Puppet } from './huntkit';
import type { PhantomActor } from './phantom';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const BACKSTOP = 120_000;
const EDGE = GLADE.pos.z + GLADE.radius;

/** A lone hunter at `post`; he stands `z0` (inside or outside the glade), releases a throw (`kind`) flat along +z, then
 *  steps out; the hit arrives at `hitPos` after `flight` s carrying `sourceId` (the throw's id, or another). */
function throwAt(o: { post: Vec3; z0: number; kind: 'shuriken' | 'fireBolt'; flight: number; hit: (p0: Vec3, t: number) => { pos: Vec3; splash?: boolean }; sourceOf?: (id: number) => number }) {
  const f = huntField({ spacing: 0, nest: false, pair: false, lone: [o.post] });
  const pl = new Puppet(at(0, 0, o.z0));
  pl.hpNow = 999;
  pl.plan = () => ({ pos: { ...pl.pos } });
  const w = huntWorld(f.level, pl, { activation: true });
  const h = w.hunters[0] as PhantomActor;
  w.run(0.3);
  const hp0 = h.hp();
  const p0 = { x: 0, y: 1.2, z: o.z0 };
  const id = 5150;
  w.sim.events.emit('throw', { ownerId: pl.id, projectileId: id, pos: p0, vel: { x: 0, y: 0, z: 38 }, kind: o.kind } as never);
  pl.plan = () => ({ pos: at(0, 0, EDGE + 1.0) }); // (he walks out of the glade before it lands)
  w.run(o.flight - FIXED_DT);
  const hh = o.hit(p0, o.flight);
  const kind = o.kind === 'shuriken' ? 'shuriken' : 'fire';
  const r = h.receiveHit({ attackerId: pl.id, damage: 12, kind, knockback: { x: 0, y: 0, z: 0 }, pos: hh.pos, ...(o.kind === 'fireBolt' ? { thrown: true } : {}), ...(hh.splash ? { splash: true } : {}), sourceId: o.sourceOf ? o.sourceOf(id) : id } as never, w.sim.context(undefined as never, FIXED_DT)) as B;
  w.run(1.5);
  return { applied: !!r?.applied, hp0, hp: h.hp(), ambush: w.ev('ambush').length, role: h.huntRole() };
}

describe('THE TRUCE RIDES ON THE SOURCE: a hit from a thing released inside a glade neither hurts nor wakes, wherever he is when it lands', () => {
  it('the reviewer\'s throw: post at z 82.475, released 0.18 m inside the glade, its impact 0.625 m ahead of the release line\'s prediction — refused, no wake', () => {
    const z0 = EDGE - 0.18, post = at(0, 0, 82.475);
    const flight = (post.z - z0) / 38;
    const r = throwAt({ post, z0, kind: 'shuriken', flight, hit: (p0, t) => ({ pos: { x: 0, y: 1.0, z: p0.z + 38 * t + 0.625 } }) });
    console.log(`[source] shuriken z 82.475: ${r.applied ? 'APPLIED' : 'refused'} (hp ${r.hp0} → ${r.hp}); ambush ${r.ambush}, role ${r.role}`);
    expect(r.applied).toBe(false);
    expect(r.hp).toBe(r.hp0);
    expect(r.ambush).toBe(0);
    expect(r.role).toBe('asleep');
  }, BACKSTOP);
  it('Ink Fire, DIRECT: a bolt released inside the glade, its direct hit after he stepped out — refused, no wake', () => {
    const z0 = EDGE - 0.18, post = at(0, 0, 82.475);
    const flight = (post.z - z0) / 38;
    // (a real bolt bursts on the body's front, not where the release line predicts it at that time: 0.7 m ahead)
    const r = throwAt({ post, z0, kind: 'fireBolt', flight: flight - 0.3, hit: (p0, t) => ({ pos: { x: 0, y: 1.0, z: p0.z + 38 * t + 0.7 } }) });
    console.log(`[source] fire direct: ${r.applied ? 'APPLIED' : 'refused'} (hp ${r.hp0} → ${r.hp}); ambush ${r.ambush}`);
    expect(r.applied).toBe(false);
    expect(r.ambush).toBe(0);
  }, BACKSTOP);
  it('Ink Fire, SPLASH off a wall: the burst lands 3 m to the side of the line, the hunter in its radius — refused, no wake', () => {
    const z0 = EDGE - 0.18, post = at(2.5, 0, 75);
    const r = throwAt({ post, z0, kind: 'fireBolt', flight: 0.6, hit: () => ({ pos: { x: 3.0, y: 1.0, z: 74 }, splash: true }) });
    console.log(`[source] fire splash: ${r.applied ? 'APPLIED' : 'refused'} (hp ${r.hp0} → ${r.hp}); ambush ${r.ambush}`);
    expect(r.applied).toBe(false);
    expect(r.ambush).toBe(0);
  }, BACKSTOP);
  it('the control: the same throw released OUTSIDE the glade, and a source the glade never stamped, hurt and wake as ever', () => {
    const post = at(0, 0, 82.475);
    const out = throwAt({ post, z0: EDGE + 0.5, kind: 'shuriken', flight: (post.z - EDGE - 0.5) / 38, hit: (p0, t) => ({ pos: { x: 0, y: 1.0, z: p0.z + 38 * t + 0.625 } }) });
    const other = throwAt({ post, z0: EDGE - 0.18, kind: 'shuriken', flight: (post.z - EDGE + 0.18) / 38, hit: (p0, t) => ({ pos: { x: 0, y: 1.0, z: p0.z + 38 * t } }), sourceOf: (id) => id + 1 });
    console.log(`[source] control: released outside ${out.applied ? 'APPLIED' : 'refused'} (ambush ${out.ambush}); another source ${other.applied ? 'APPLIED' : 'refused'} (ambush ${other.ambush})`);
    expect(out.applied).toBe(true);
    expect(out.ambush).toBeGreaterThan(0);
    expect(other.applied).toBe(true);
    expect(other.ambush).toBeGreaterThan(0);
  }, BACKSTOP);
});
