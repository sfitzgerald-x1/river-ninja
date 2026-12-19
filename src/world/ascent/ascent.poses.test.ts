import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { ascentOf } from './memo';
import { validateAscent } from './validate';

const level = ascentOf(1);
// (split from ascent.test.ts so vitest can run its heavy validations in parallel: CI wall time)

describe('the ascent: return poses (the motor falls back on the checkpoint, then the spawn)', () => {
  it('the spawn, every checkpoint and every section is a valid return pose — a spawn against a 10 m shelf, a checkpoint in a kill volume and a section on a 55° slope are caught', () => {
    const poseProblems = (l: Level) => validateAscent(l, { order: false }).filter((p) => /return pose|hazard zone/.test(p));
    expect(poseProblems(level)).toEqual([]);
    const phys = new PhysicsWorld(level);
    // a spawn 0.3 m from a 10 m shelf's face, its footprint reaching under the shelf's foot
    const a = structuredClone(level);
    const sp = a.spawns.player;
    a.solids.push({ id: 99400, box: box3(sp.x + 0.05, sp.y - 2, sp.z - 3, sp.x + 6, sp.y + 10, sp.z + 3), material: 'rock', tag: 'cliff' });
    expect(poseProblems(a).concat(validateAscent(a, { order: false })).join('\n')).toMatch(/player start .*(not a return pose — a footprint sample|no 1\.9 m clearance)/);
    // a checkpoint inside a kill volume
    const b = structuredClone(level);
    const cp = b.checkpoints[0].pos;
    b.zones.push({ id: 99401, kind: 'killVolume', box: box3(cp.x - 1, cp.y - 1, cp.z - 1, cp.x + 1, cp.y + 2, cp.z + 1) });
    expect(poseProblems(b).join('\n')).toMatch(/checkpoint .*(inside a hazard zone|hazard zone within 0\.5 m)/);
    // a section on a ≥ 55° slope (a hillside's slide band)
    let steep: { x: number; z: number } | null = null;
    for (let x = 20; x < 110 && !steep; x += 1) for (let z = -400; z < -200 && !steep; z += 1) if (level.terrain && phys.terrain.slopeDeg(x, z) >= 55) steep = { x, z };
    expect(steep).not.toBeNull();
    const c = structuredClone(level);
    c.sections!.push({ id: 'steep', name: 'on the slide band', pos: { x: steep!.x, y: phys.terrainHeight(steep!.x, steep!.z) + 0.02, z: steep!.z }, yaw: 0 });
    expect(poseProblems(c).join('\n')).toMatch(/section 'steep' .*not a return pose/);
    // the motor's numbers (RETURN_POSE): the kill cutoff at the floor — bounds.min.y 1 m under the spawn
    const d = structuredClone(level);
    d.bounds.min.y = d.spawns.player.y - 1;
    const pd = validateAscent(d, { order: false }).join('\n');
    expect(pd).toMatch(/player start .*at or below the kill cutoff/);
    expect(pd).toMatch(/bounds: min\.y .* within 3 m of the lowest ground/);
    // an opening between two kill volumes round the spawn: 1.30 m is rejected (the centre must be ≥ 0.85 m from a
    // hazard sideways), 1.90 m accepted
    const opening = (w: number) => {
      const l = structuredClone(level);
      const q = l.spawns.player;
      l.zones.push({ id: 99410, kind: 'killVolume', box: box3(q.x - w / 2 - 2, q.y - 3, q.z - 3, q.x - w / 2, q.y + 3, q.z + 3) });
      l.zones.push({ id: 99411, kind: 'killVolume', box: box3(q.x + w / 2, q.y - 3, q.z - 3, q.x + w / 2 + 2, q.y + 3, q.z + 3) });
      return poseProblems(l).filter((p) => /player start/.test(p));
    };
    expect(opening(1.3).join('\n')).toMatch(/player start .*a hazard zone within 0\.5 m/);
    expect(opening(1.9)).toEqual([]);
  }, 900_000);
});
