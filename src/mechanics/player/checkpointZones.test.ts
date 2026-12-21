// A PLAIN checkpoint's `activateZones` (the captain, 87dd4d29; the fortress shell's checkpoint 19, whose pose stands
// off the strip where the player actually passes): his feet inside a zone box arm it like the radius does, a zone hit
// wins over proximity, and it stays plain — the respawn point and hazard-return anchor at its own `pos`, one event.
import { describe, expect, it } from 'vitest';
import type { Checkpoint, Level } from '../../core/contract';
import type { Box3 } from '../../core/math';
import { flatLevel } from './kickkit';
import { rig } from './testkit';

const at = (x: number, z = 0, y = 0) => ({ x, y, z });
const lvl = (cps: Checkpoint[]) => (l: Level) => {
  flatLevel([])(l);
  l.checkpoints = cps;
};
const ids = (r: ReturnType<typeof rig>) => r.events('checkpoint').map((e) => (e as { id: number }).id);
/** A zone 10 m from the checkpoint's own pose (well outside PLAYER.checkpointRadius = 3): x 9…11, z −1…1, feet y −0.5…2. */
const ZONE: Box3 = { min: { x: 9, y: -0.5, z: -1 }, max: { x: 11, y: 2, z: 1 } };
const cp19: Checkpoint = { id: 19, pos: at(0), activateZones: [ZONE] };

describe('plain checkpoints: activateZones arm them', () => {
  it('feet inside the zone arm it (one event, its id); the respawn point and the motor anchor go to its own pos, not the zone', () => {
    const r = rig(at(10), { settle: 0, level: lvl([cp19]) });
    r.run(120, {});
    expect(ids(r)).toEqual([19]);
    expect(r.p.respawnPoint).toEqual(cp19.pos);
    expect((r.p.body as unknown as { checkpoint?: unknown }).checkpoint).toEqual(cp19.pos);
    expect((r.p as unknown as { checkpointId: number | null }).checkpointId).toBe(19);
  });
  it('outside the zone (just past each face) and outside the radius: never armed', () => {
    for (const p of [at(8.6), at(11.4), at(10, 1.4), at(10, -1.4), at(5)]) {
      const r = rig(p, { settle: 0, level: lvl([cp19]) });
      r.run(120, {});
      expect(ids(r), `at (${p.x}, ${p.z})`).toEqual([]);
    }
  });
  it('the faces are INCLUSIVE: feet exactly on each of the six faces arm it; just past min.y / max.y does not', () => {
    const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Box3 => ({ min: { x: x0, y: y0, z: z0 }, max: { x: x1, y: y1, z: z1 } });
    // he stands still at (10, Y, 0) on the floor; Y is his measured standing height (the motor's skin over y 0): each
    // zone puts one face exactly through his feet. He SETTLES with no checkpoint installed (spawn settling passes his feet
    // through other heights first — Sol, #435 r2: armed at y 0.010 during it, a strict `>` on min.y still passed); only
    // then is the zone installed, and ONE step decides it, his feet exactly on the face.
    const settled = (cps: Checkpoint[]) => {
      const r = rig(at(10), { settle: 0, level: lvl([]) });
      r.run(30, {});
      const at0 = { ...r.p.pos };
      r.sim.level.checkpoints = cps;
      r.run(1, {});
      return { r, at0 };
    };
    const Y = settled([]).at0.y;
    const onFace: [string, Box3][] = [
      ['min.x', box(10, -1, -1, 12, 1, 1)], ['max.x', box(8, -1, -1, 10, 1, 1)],
      ['min.z', box(9, -1, 0, 11, 1, 2)], ['max.z', box(9, -1, -2, 11, 1, 0)],
      ['min.y', box(9, Y, -1, 11, 2, 1)], ['max.y', box(9, -2, -1, 11, Y, 1)],
    ];
    for (const [face, zone] of onFace) {
      const { r, at0 } = settled([{ id: 19, pos: at(0), activateZones: [zone] }]);
      expect(at0, `settled on the face (${face})`).toEqual({ x: 10, y: Y, z: 0 });
      expect(r.p.pos, `feet stayed put (${face})`).toEqual({ x: 10, y: Y, z: 0 });
      expect(ids(r), `feet on ${face}`).toEqual([19]);
    }
    const offFace: [string, Box3][] = [
      ['just below min.y (min.y 0.01 over his feet)', box(9, Y + 0.01, -1, 11, 2, 1)],
      ['just above max.y (max.y 0.01 under his feet)', box(9, -2, -1, 11, Y - 0.01, 1)],
    ];
    for (const [lab, zone] of offFace) {
      const { r } = settled([{ id: 19, pos: at(0), activateZones: [zone] }]);
      r.run(30, {});
      expect(ids(r), lab).toEqual([]);
    }
  });
  it('an anchor reset while he stands in the zone (outside the radius) KEEPS the id: no second event, the reset anchor stands', () => {
    const r = rig(at(10), { settle: 0, level: lvl([cp19]) });
    r.run(30, {});
    expect(ids(r)).toEqual([19]);
    r.p.resetHazardReturnAnchors();
    const anchor = { ...r.p.respawnPoint };
    expect(anchor).not.toEqual(cp19.pos); // (the reset moved the anchor to where he stands)
    r.run(120, {});
    expect(ids(r)).toEqual([19]); // (Sol #435: was [19, 19], the anchor overwritten with cp.pos on the next tick)
    expect(r.p.respawnPoint).toEqual(anchor);
    expect((r.p as unknown as { checkpointId: number | null }).checkpointId).toBe(19);
  });
  it('an anchor reset OUTSIDE the zone and the radius clears the id: walking back into the zone arms it again (one more event)', () => {
    const r = rig(at(10), { settle: 0, level: lvl([cp19]) });
    r.run(30, {});
    r.p.teleport(at(16), r.sim.context({} as never, 1 / 60));
    r.run(5, {});
    r.p.resetHazardReturnAnchors();
    r.run(5, {});
    expect((r.p as unknown as { checkpointId: number | null }).checkpointId).toBeNull();
    for (let k = 0; k < 300 && ids(r).length < 2; k++) r.run(1, { yaw: -Math.PI / 2, down: ['forward'] });
    expect(ids(r)).toEqual([19, 19]);
    expect(r.p.respawnPoint).toEqual(cp19.pos);
  });
  it('above the zone (feet over its top, airborne): not armed until the feet come down into it', () => {
    const r = rig(at(10, 0, 0), { settle: 0, level: lvl([cp19]) });
    r.p.teleport(at(10, 0, 4), r.sim.context({} as never, 1 / 60)); // feet at 4 > the zone's top 2: in the air
    r.run(10, {});
    expect(ids(r)).toEqual([]);
    r.run(120, {}); // he lands on the floor (y 0): inside the zone
    expect(ids(r)).toEqual([19]);
  });
  it('walking through the zone arms it on entry, once', () => {
    const r = rig(at(4), { settle: 0, level: lvl([cp19]) });
    const entered: number[] = [];
    for (let k = 0; k < 240; k++) {
      r.run(1, { yaw: Math.PI / 2, down: ['forward'] });
      if (ids(r).length && !entered.length) entered.push(r.p.pos.x);
    }
    expect(ids(r)).toEqual([19]);
    expect(entered[0]).toBeGreaterThanOrEqual(9);
    expect(entered[0]).toBeLessThan(9.5);
  });
  it('a zone hit wins over proximity: inside cp 19\u2019s zone AND within the radius of another plain checkpoint, 19 arms', () => {
    const r = rig(at(10), { settle: 0, level: lvl([{ id: 7, pos: at(11) }, cp19]) });
    r.run(120, {});
    expect(ids(r)).toEqual([19]);
  });
  it('without zones nothing changes: the nearer in radius arms, as before', () => {
    const r = rig(at(1), { settle: 0, level: lvl([{ id: 7, pos: at(0) }, { id: 8, pos: at(2.5) }]) });
    r.run(120, {});
    expect(ids(r)).toEqual([7]);
  });
  it('a SHRINE\u2019s zones still do not arm the plain loop (shrines stay out of it)', () => {
    const r = rig(at(10), { settle: 0, level: lvl([{ id: 12, pos: at(0), shrine: true, activateZones: [ZONE] }]) });
    r.run(120, {});
    expect(ids(r)).toEqual([]);
  });
});
