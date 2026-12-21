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
