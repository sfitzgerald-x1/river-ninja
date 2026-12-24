// THE KNIGHT ON THE MOURNERS' GRAVEYARD: IS THERE A STEP DOWN HE CANNOT TAKE? (The Mechanics Lead's condition for him in this battle, as long as a
// heavy does not walk down ordinary stairs: he stops where the ground under his middle drops by more than STEP_DOWN, about 0.45 m.)
// From his post his whole footprint is moved over the battle's ground in steps of a quarter of a metre, by the class's own question
// (`HeavyActor.supported`). Asked: every step down it refuses there, and every free place of the ground he does not get to.
// THE MEASURE (the Mechanics Lead): no place a PLAYER can stand lies beyond the knight's answer. So the player's own body is set down all over the
// ground, on the stones too, and rests where the physics leaves it; from each such place it must be no farther than the reach at which he begins a
// cut to a place he gets to. A step he refuses may lead to a place within that reach; each is printed with its distance.
// Not asked here: whether his steering finds the way (the gravestones), and what the other members do. Seeds 1 – 3.
import { describe, expect, it } from 'vitest';
import { BODY_SIZE, FIXED_DT, type EnemySpawn, type Level } from '../../core/contract';
import { distXZ } from '../../core/math';
import type { Vec3 } from '../../core/math';
import { setup } from './testkit';
import { onGround } from '../shared/battle';
import { H, HEAVY_AI, R } from './heavy';
import { MOVE } from '../shared/tuning';
import { buildJourney } from '../../world/ascent/journey';
import { MOURNERS, MOURNERS_OF, mournersGround } from '../../world/journey/mourners';

const KNIGHT = 7712;
const S = 0.25;
/** m BETWEEN THEIR MIDDLES up to which he begins a close cut (HEAVY_AI.closeRange; the cut itself covers more: the sweep 3.2 m from his middle), and how
 *  far above him he still fights (overhead) */
const REACH = HEAVY_AI.closeRange, UP = HEAVY_AI.overhead;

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
  const cells = [...got.values()], byCell = new Map<string, Vec3[]>(), sq = (v: number) => Math.floor(v / 3);
  for (const p of cells) byCell.set(`${sq(p.x)},${sq(p.z)}`, [...(byCell.get(`${sq(p.x)},${sq(p.z)}`) ?? []), p]);
  /** m from here to the nearest place he gets to from which he would begin a cut at a player here; Infinity: none within 3 m */
  const answer = (q: Vec3): number => {
    let best = Infinity;
    for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) for (const p of byCell.get(`${sq(q.x) + i},${sq(q.z) + k}`) ?? []) if (q.y - p.y <= UP && p.y - q.y <= UP) best = Math.min(best, distXZ(p, q));
    return best;
  };
  // the player's own body, let down from 5 m over the ground and from the ground itself (under a branch, beside a stone), every half metre
  const B = BODY_SIZE.player, stands: Vec3[] = [], P = 0.5;
  const x0 = Math.min(...ground.map((b) => b.min.x)), x1 = Math.max(...ground.map((b) => b.max.x)), z0 = Math.min(...ground.map((b) => b.min.z)), z1 = Math.max(...ground.map((b) => b.max.z));
  for (let x = x0 + P / 2; x < x1; x += P) for (let z = z0 + P / 2; z < z1; z += P) {
    if (!inside(x, z)) continue;
    const y = ph.terrain.height(x, z);
    for (const from of [y + 5, rest(x, z, y + MOVE.stepHeight) + 0.05]) {
      const b = { pos: { x, y: from, z }, vel: { x: 0, y: 0, z: 0 }, radius: B.radius, height: B.height };
      if (!ph.isFree({ min: { x: x - B.radius + 0.01, y: from, z: z - B.radius + 0.01 }, max: { x: x + B.radius - 0.01, y: from + B.height, z: z + B.radius - 0.01 } })) continue;
      let down = false;
      for (let t = 0; t < 120; t++) {
        b.vel.x = b.vel.z = 0;
        b.vel.y = down ? 0 : b.vel.y - 25 * FIXED_DT;
        down = ph.moveAndCollide(b, FIXED_DT, { wasGrounded: down, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown }).grounded;
      }
      if (down && inside(b.pos.x, b.pos.z) && !stands.some((q) => distXZ(q, b.pos) < 0.05 && Math.abs(q.y - b.pos.y) < 0.05)) stands.push({ ...b.pos });
    }
  }
  const floor = Math.min(...cells.map((p) => p.y)), far = stands.map((p) => ({ p, d: answer(p) })).sort((a, b) => b.d - a.d);
  return { got, refused: refused.filter((r) => !got.has(key(r.to.x, r.to.z))).map((r) => ({ ...r, d: answer(r.to) })), passed: refused.length, stands, far, floor, ground, start };
}

describe("the knight on the mourners' graveyard: steps down", () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: wherever the player can stand on the battle's ground, he gets within his reach of him`, () => {
      const level = built(seed);
      expect(MOURNERS_OF.get(level)).toBeDefined();
      expect((MOURNERS_OF.get(level) as { missing?: string }).missing, 'the hollow is there').toBeUndefined();
      const s = survey(level), at = (p: Vec3) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`, m = (d: number) => (Number.isFinite(d) ? `${d.toFixed(2)} m` : 'over 3 m');
      const beyond = s.far.filter((q) => q.d > REACH), onStones = s.stands.filter((p) => p.y - s.floor > 1.4).length;
      console.log(`[mourners' steps] seed ${seed}: from ${at(s.start)} he gets to ${(s.got.size * S * S).toFixed(0)} m2; the player can stand at ${s.stands.length} of the places tried every 0.5 m (${(s.stands.length * 0.25).toFixed(0)} m2, ${onStones} more than 1.4 m over the lowest ground); the farthest from any place of his: ${s.far.slice(0, 3).map((q) => `${m(q.d)} at ${at(q.p)}`).join(', ')}; beyond his ${REACH} m: ${beyond.length}`);
      console.log(`[mourners' steps] seed ${seed}: steps down refused ${s.passed}, ${s.refused.length} of them to places he gets to no other way: ${s.refused.map((q) => `${at(q.from)} to ${at(q.to)}, ${m(q.d)} from the nearest place of his`).join('; ') || 'none'}`);
      expect(s.stands.length * 0.25).toBeGreaterThan(300); // (else the row looked at next to nothing)
      expect(beyond.map((q) => at(q.p))).toEqual([]);
      expect(s.refused.filter((q) => q.d > REACH)).toEqual([]);
    }, 600_000);
});
