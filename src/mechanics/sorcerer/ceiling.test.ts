// UNDER A ROOF. In the open every roof is a wall to him and he never flies in under one; but his post may lie under one. There he hangs as
// low as the roof makes him, never in it, he casts from there, finds the way out, and rises to his height outside. (Sol's review of
// 9c17cac5: under 3.2 m his body hung inside the roof, under 5 m he was shut in and cast nothing for 18 s)
import { expect, it, vi } from 'vitest';
import type { InputState, Solid } from '../../core/contract';
import { BODY_SIZE, FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, distXZ } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { SORCERER } from './spells';
import { arena, at, flat, solid, spawn, type Arena } from './testkit';

vi.setConfig({ testTimeout: 300_000 });
const facing = (w: Arena, forward = false): InputState => {
  const s = w.sorcerers[0].pos;
  const p = w.player.pos;
  return scriptedInput(forward ? ['forward'] : [], [], [], Math.atan2(s.x - p.x, s.z - p.z));
};
/** A roof 0.3 m thick over x0..x1 / z0..z1, its underside `under` m over the ground. */
const roof = (id: number, under: number, x0: number, z0: number, x1: number, z1: number): Solid => solid(box3(x0, under, z0, x1, under + 0.3, z1), { id, tag: 'roof' });
const inSolid = (w: Arena): boolean => {
  const { radius, height } = BODY_SIZE.ninja;
  return w.sim.physics.querySolids(bodyBox({ pos: { ...w.sorcerers[0].pos }, radius, height })).length > 0;
};
interface Seen { inside: number; spells: number; silent: number; high: number }
/** `seconds` of a fight, the player on the bearing `a`, 10 m off; he stands, or runs at him. */
function fight(roofs: Solid[], a: number, runs: boolean, seconds = 30, post = at(0, 0, 0)): Seen & { w: Arena } {
  const w = arena([spawn(301, { ...post }, a)], at(post.x + Math.sin(a) * 10, 0, post.z + Math.cos(a) * 10), { level: flat({ solids: roofs }), yaw: a + Math.PI, maxHp: 5000 });
  const s = w.sorcerers[0];
  w.step();
  w.alertAll();
  const r: Seen = { inside: 0, spells: 0, silent: 0, high: 0 };
  let quiet = 0;
  w.run(seconds, () => facing(w, runs), () => {
    if (inSolid(w)) r.inside++;
    const n = s.stats.casts.fan + s.stats.casts.ring;
    quiet = n > r.spells ? 0 : quiet + FIXED_DT;
    r.spells = n;
    r.silent = Math.max(r.silent, quiet);
    r.high = Math.max(r.high, s.pos.y);
    return false;
  });
  return { ...r, w };
}
const ALL = Array.from({ length: 8 }, (_, k) => (k * Math.PI) / 4);

for (const under of [3.2, 5])
  it(`posted under a roof ${under} m high he never hangs in it, and he fights`, () => {
    for (const runs of [false, true]) {
      const f = ALL.map((a) => fight([roof(1, under, -5, -5, 5, 5)], a, runs));
      const max = (k: keyof Seen) => Math.max(...f.map((x) => x[k]));
      console.log(`[ceiling] posted under a roof ${under} m high, the player ${runs ? 'runs at him' : 'stands'}, 8 x 30 s: ${max('inside')} steps in the roof at most, `
        + `${f.map((x) => x.spells).join(' ')} spells, silent for ${max('silent').toFixed(1)} s at most, up to ${max('high').toFixed(1)} m`);
      expect(max('inside')).toBe(0);
      if (runs) continue; // (one who runs at him without a pause breaks many of his charges: stance.test.ts counts those)
      expect(Math.min(...f.map((x) => x.spells))).toBeGreaterThanOrEqual(3);
      expect(max('silent')).toBeLessThan(10);
    }
  });

it('driven in the middle of the fight from under one roof toward the next, a lower one, he is never in either', () => {
  const roofs = () => [roof(1, 5, -5, -5, 5, 5), roof(2, 3.2, -5, 5, 5, 15), roof(3, 2.6, 5, -5, 15, 5)];
  const f = ALL.map((a) => fight(roofs(), a, true, 40));
  console.log(`[ceiling] three roofs side by side, 5, 3.2 and 2.6 m high, chased for 8 x 40 s: ${Math.max(...f.map((x) => x.inside))} steps in a roof at most, ${f.map((x) => x.spells).join(' ')} spells`);
  expect(Math.max(...f.map((x) => x.inside))).toBe(0);
  expect(f.reduce((n, x) => n + x.spells, 0)).toBeGreaterThan(8);
});

it('posted in the open beside a roof, and driven toward it, he does not fly in under it', () => {
  let [under, inside] = [0, 0];
  for (const a of ALL) {
    const w = fight([roof(1, 5, 3, -8, 15, 8)], a, true, 0).w;
    w.run(40, () => facing(w, true), () => {
      const p = w.sorcerers[0].pos;
      if (p.x > 3 && p.x < 15 && Math.abs(p.z) < 8) under++;
      if (inSolid(w)) inside++;
      return false;
    });
  }
  console.log(`[ceiling] posted 3 m from the edge of a roof 5 m high, chased for 8 x 40 s: ${under} steps under it, ${inside} in it`);
  expect(under).toBe(0);
  expect(inside).toBe(0);
});

it('out from under his roof he rises to his height, and when he has lost the player he comes to rest on the ground beside it', () => {
  const { w } = fight([roof(1, 5, -5, -5, 5, 5)], 0, true, 40);
  const s = w.sorcerers[0];
  const out = Math.abs(s.pos.x) > 5 || Math.abs(s.pos.z) > 5;
  w.player.respawn(at(0, 0, 120), w.ctx());
  const calm = w.run(90, undefined, () => s.awareness() === 'unaware' && s.view().grounded === true);
  console.log(`[ceiling] after 40 s of being chased he is ${out ? 'out from under' : 'still under'} his roof; the player gone, he ${calm ? 'stands' : 'does NOT stand'} at ${s.pos.x.toFixed(1)}, ${s.pos.y.toFixed(2)}, ${s.pos.z.toFixed(1)}`);
  expect(calm).toBe(true);
  expect(s.pos.y).toBeCloseTo(0, 3);
  expect(inSolid(w)).toBe(false);
  expect(distXZ(s.pos, at(0, 0, 0))).toBeLessThan(SORCERER.leash);
});
