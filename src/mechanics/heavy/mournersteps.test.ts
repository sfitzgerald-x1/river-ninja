// THE KNIGHT ON THE MOURNERS' GRAVEYARD: IS THERE A STEP DOWN HE CANNOT TAKE? (The Mechanics Lead's condition for him in this battle, as long as a
// heavy does not walk down ordinary stairs: he stops where the ground under his middle drops by more than STEP_DOWN, about 0.45 m.)
// From his post his whole footprint is moved over the battle's ground in steps of a quarter of a metre, by the class's own question
// (`HeavyActor.supported`). Asked: every step down it refuses there, and every free place of the ground he does not get to.
// Not asked here: whether his steering finds the way (the gravestones), and what the other members do. Seeds 1 – 3.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn, Level } from '../../core/contract';
import { boxCenter } from '../../core/math';
import type { Vec3 } from '../../core/math';
import { setup } from './testkit';
import { onGround } from '../shared/battle';
import { H, R } from './heavy';
import { MOVE } from '../shared/tuning';
import { buildJourney } from '../../world/ascent/journey';
import { MOURNERS, MOURNERS_OF, mournersGround } from '../../world/journey/mourners';

const KNIGHT = 7712;
const S = 0.25;
/** m2 of free ground out of his reach that say nothing: a gap between two stones his body does not fit through */
const POCKET = 1;

function built(seed: number): Level {
  const was = { on: MOURNERS.on, guards: MOURNERS.guards };
  Object.assign(MOURNERS, { on: true, guards: false });
  try {
    return buildJourney(seed);
  } finally {
    Object.assign(MOURNERS, was);
  }
}
/** what he gets to from his post, the steps down that are refused him, and the free places he does not get to */
function survey(level: Level) {
  const he = MOURNERS.five.find((p) => p.id === KNIGHT)!, ground = mournersGround(), inside = (x: number, z: number) => onGround(ground, x, z);
  const spawn: EnemySpawn = { id: KNIGHT, class: 'heavy', groupId: MOURNERS.group, pos: { x: he.x, y: 0, z: he.z }, yaw: he.yaw } as EnemySpawn;
  const probe = setup([], level.spawns.player, level), ph0 = probe.sim.physics;
  spawn.pos.y = ph0.groundHeight(he.x, he.z, 90).y;
  const w = setup([spawn], level.spawns.player, level);
  w.step();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const knight = w.heavies[0] as any, ph = w.sim.physics, ctx = w.ctx();
  /** the height his square foot rests at */
  const rest = (x: number, z: number, top: number): number => {
    let y = -Infinity;
    for (let i = -2; i <= 2; i++) for (let k = -2; k <= 2; k++) {
      const g = ph.groundHeight(x + (i * (R - 0.01)) / 2, z + (k * (R - 0.01)) / 2, top).y;
      if (Number.isFinite(g) && g > y) y = g;
    }
    return y;
  };
  const free = (p: Vec3) => ph.isFree({ min: { x: p.x - R + 0.02, y: p.y + 0.03, z: p.z - R + 0.02 }, max: { x: p.x + R - 0.02, y: p.y + H - 0.02, z: p.z + R - 0.02 } });
  const cell = (v: number, o: number) => Math.round((v - o) / S), key = (x: number, z: number) => `${cell(x, he.x)},${cell(z, he.z)}`;
  const start = { x: he.x, y: rest(he.x, he.z, spawn.pos.y + 0.3), z: he.z }, got = new Map([[key(he.x, he.z), start]]), todo = [start];
  const refused: { from: Vec3; to: Vec3 }[] = [];
  while (todo.length) {
    const p = todo.pop()!;
    for (let d = 0; d < 8; d++) {
      const x = p.x + Math.round(Math.sin((d * Math.PI) / 4)) * S, z = p.z + Math.round(Math.cos((d * Math.PI) / 4)) * S;
      if (!inside(x, z) || got.has(key(x, z))) continue;
      const q = { x, y: rest(x, z, p.y + MOVE.stepHeight + 0.02), z };
      // (groundHeight limits stones by height, never the terrain: a sheer face is no step up)
      if (!Number.isFinite(q.y) || q.y > p.y + MOVE.stepHeight + 0.02 || !free(q)) continue;
      if (!knight.supported(ctx, p, x, z)) {
        if (p.y - q.y > 0.05) refused.push({ from: p, to: q });
        continue;
      }
      got.set(key(x, z), q);
      todo.push(q);
    }
  }
  // (every free place of the ground, from above the highest stone; who stands on a stone's top is not on the ground)
  const floor = Math.min(...[...got.values()].map((p) => p.y)), missed: Vec3[] = [];
  let places = 0;
  const x0 = Math.min(...ground.map((b) => b.min.x)), x1 = Math.max(...ground.map((b) => b.max.x)), z0 = Math.min(...ground.map((b) => b.min.z)), z1 = Math.max(...ground.map((b) => b.max.z));
  for (let i = cell(x0, he.x); i <= cell(x1, he.x); i++) for (let k = cell(z0, he.z); k <= cell(z1, he.z); k++) {
    const x = he.x + i * S, z = he.z + k * S;
    if (!inside(x, z)) continue;
    const y = ph.terrain.height(x, z), p = { x, y: rest(x, z, y + MOVE.stepHeight), z };
    if (!Number.isFinite(p.y) || p.y > y + MOVE.stepHeight + 0.02 || !free(p)) continue; // (his edge over a sheer face: nobody stands there)
    places++;
    if (!got.has(`${i},${k}`)) missed.push(p);
  }
  return { got, refused: refused.filter((r) => !got.has(key(r.to.x, r.to.z))), passed: refused.length, missed, places, floor, ground, start };
}

describe("the knight on the mourners' graveyard: steps down", () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: he gets to every free place of the battle's ground, and no step down there holds him`, () => {
      const level = built(seed);
      expect(MOURNERS_OF.get(level)).toBeDefined();
      expect((MOURNERS_OF.get(level) as { missing?: string }).missing, 'the hollow is there').toBeUndefined();
      const s = survey(level), at = (p: Vec3) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`, ys = [...s.got.values()].map((p) => p.y), m2 = s.missed.length * S * S;
      console.log(`[mourners' steps] seed ${seed}: from ${at(s.start)} he gets to ${(s.got.size * S * S).toFixed(0)} m2 (heights ${Math.min(...ys).toFixed(2)} to ${Math.max(...ys).toFixed(2)}); free places he does not get to ${m2.toFixed(1)} of ${(s.places * S * S).toFixed(0)} m2${s.missed.length ? `, at ${s.missed.filter((_, i) => i % Math.ceil(s.missed.length / 6) === 0).map(at).join(' ')}` : ''}; steps down refused ${s.passed}, ${s.refused.length} of them to places he gets to no other way${s.refused.length ? `: ${s.refused.slice(0, 6).map((r) => `${at(r.from)} to ${at(r.to)}`).join(' ')}` : ''}; the ground's middle ${at(boxCenter(s.ground[0]))}`);
      expect(s.places * S * S).toBeGreaterThan(300); // (else the row looked at next to nothing)
      expect(s.refused).toEqual([]);
      expect(m2).toBeLessThanOrEqual(POCKET);
    }, 600_000);
});
