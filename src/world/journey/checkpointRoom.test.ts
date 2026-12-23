// THERE IS ROOM FOR HIM AT EVERY CHECKPOINT AND DEBUG START OF THE FINISHED JOURNEY. "The gorge deck" stood inside a run-rock on every seed
// (found by World Construction): whoever was put back there began inside stone. At each place: no solid in his body, ground under his
// feet that he can stand on, and he walks away from it on foot. `querySolids`, not `isFree`: that one counts the ground too, which on a
// slope is higher under a corner (Movement's check).
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { isUnstandableTop } from '../../mechanics/shared/kinematics';
import { buildJourney } from '../ascent/journey';
import { longForm } from './mode';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 2, 3];
type Place = { name: string; pos: Vec3 };

/** what is wrong with each place, by name */
function faults(ph: PhysicsWorld, places: readonly Place[]): string[] {
  return places.flatMap(({ name, pos: p }) => {
    const inside = ph.querySolids({ min: { x: p.x - 0.33, y: p.y + 0.02, z: p.z - 0.33 }, max: { x: p.x + 0.33, y: p.y + 1.68, z: p.z + 0.33 } });
    const ground = ph.groundHeight(p.x, p.z, p.y + 0.15);
    return [
      ...inside.map((s) => `${name}: inside ${s.tag ?? s.material} #${s.id}`),
      ...(p.y - ground.y > 0.2 ? [`${name}: ${(p.y - ground.y).toFixed(2)} m over the ground`] : []),
      ...(isUnstandableTop(ground.solid) ? [`${name}: on ${ground.solid!.tag} #${ground.solid!.id}, which sheds him`] : []),
    ];
  });
}
/** Does he get 2 m away on foot within 1.5 s, in at least one of eight directions? */
function walksOff(l: Level, { pos }: Place): boolean {
  for (let k = 0; k < 8; k++) {
    const yaw = (k * Math.PI) / 4;
    const sim = new Sim(l);
    const p = createPlayer({ spawn: { ...pos }, yaw });
    sim.add(p);
    for (let f = 0; f < 90; f++) {
      const i = emptyInput();
      i.move = { x: 0, y: 1 };
      i.cameraYaw = yaw;
      i.down.forward = true;
      sim.step(i, FIXED_DT);
      if (Math.hypot(p.pos.x - pos.x, p.pos.z - pos.z) > 2) return true;
    }
  }
  return false;
}

describe('there is room for him at every checkpoint and debug start', () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, { timeout: 600_000 }, () => {
      const l = buildJourney(seed);
      const ph = new PhysicsWorld(l);
      const checkpoints = l.checkpoints.map((c) => ({ name: `checkpoint ${c.id} (${c.name ?? 'no name'})`, pos: c.pos }));
      const starts = (l.sections ?? []).map((q) => ({ name: `debug start ${q.id}`, pos: q.pos }));
      expect(checkpoints.length).toBeGreaterThan(15);
      expect(starts.length).toBeGreaterThan(5);
      const places = [...checkpoints, ...starts];
      expect(faults(ph, places)).toEqual([]);
      expect(places.filter((q) => !walksOff(l, q)).map((q) => q.name), 'he does not get away from').toEqual([]);
      // THE CONTROLS: the gorge deck's old place, inside its rock; and its place now, half a metre up
      const deck = l.checkpoints.find((c) => c.name === 'the gorge deck')!.pos;
      expect(faults(ph, [{ name: 'the old place', pos: { x: 18, y: deck.y, z: 428 } }]).join()).toMatch(/^the old place: inside run-rock/);
      expect(faults(ph, [{ name: 'half a metre up', pos: { ...deck, y: deck.y + 0.5 } }])).toEqual(['half a metre up: 0.50 m over the ground']);
    });
});
