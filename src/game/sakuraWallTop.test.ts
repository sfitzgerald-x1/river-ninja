// THE KING'S WALL AT THE MEADOW (runs `meadow` and `meadow-step`, beside the high shelf that leads past the Bandit King, its lowest edge at y 21): the real player does not get to that top at all, from
// any place on the maze's side; and let go on it, he does not get onto the shelf. (Here the top sheds him before he can jump. How high he comes from a touch in flight, with every move left, is
// World Terrain's row, and it sets the height, on fdc13f63: from a touch of any top beside the shelf with every move left, 0 of 6,000 onto it, 2.99 m under its
// edge at best (`cliff`, 16.25); in play 0 of 10,000 touch `cliff` at all, 3.2 m under its top; along its edge 0 of 3,000. From the fort's tower, on the King's side, he does reach the top of `meadow`, or
// comes within 12 cm of it: from there 0 of 6,000 get onto the shelf.
// Settled by the Mechanics Lead (bec78339) with these conditions: his touch row's control shows a way (218 of 1,500), his glide row's is weak, so the glides run again when Movement's cure for
// gliding along an edge is on main; and whatever changes what can be stood on near the fort's tower at (14.5, 16, -118.5) runs the first link again, for that leap is the one that comes so near.) Each with a control that shows a way. SEEDS=1,2,… for more grounds.
import { describe, expect, it } from 'vitest';
import type { Action, Actor, Level } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { emptyInput } from '../core/input';
import { Rng, type Vec3 } from '../core/math';
import { PhysicsWorld } from '../core/physics';
import { Sim } from '../core/sim';
import { inp } from '../mechanics/player/testkit';
import { buildJourney } from '../world/ascent/journey';
import { KING_WALL as W, SAKURA_MAZE_ON } from '../world/journey/sakuraMaze';
import { SAKURA_GROUND_ON } from '../world/sakuraGround';
import { components } from './registry';

type Held = Actor & { vel: Vec3; health: { hp: number; max: number; invuln: number }; grantAbility(a: string): void };
type P2 = readonly [number, number];
const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const SEEDS = env.SEEDS ? env.SEEDS.split(',').map(Number) : [1];
const HOWS = ['jump', 'double jump', 'double jump and dash', 'dash, then double jump', 'wall kicks', 'wall kicks and dash', 'spin', 'drop attack', 'Phase', 'Phase and everything'] as const;
const RUNS = W.runs.filter((q) => q.key === 'meadow' || q.key === 'meadow-step');
const secs = (s: number) => Math.round(s / FIXED_DT);
const text = (p: Vec3) => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`;
/** the nearest point of the two runs' middle lines, and how far it is */
const nearest = (x: number, z: number): { to: P2; m: number } => RUNS.map(({ run: [a, b, c, d] }) => {
  const dx = c - a, dz = d - b, t = Math.max(0, Math.min(1, ((x - a) * dx + (z - b) * dz) / (dx * dx + dz * dz))), to: P2 = [a + dx * t, b + dz * t];
  return { to, m: Math.hypot(x - to[0], z - to[1]) };
}).reduce((p, q) => (q.m < p.m ? q : p));

const build = (seed: number): Level => {
  const was = [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on];
  SAKURA_MAZE_ON.on = SAKURA_GROUND_ON.on = true;
  try { return buildJourney(seed); } finally { [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on] = was; }
};

/** the real player from `at`, sprinting towards `yaw` with one of the ways; `each` sees him after every step and ends the try by returning true */
function flight(level: Level, n: number, at: Vec3, yaw: number, how: (typeof HOWS)[number], each: (p: Held) => boolean, stand = true): void {
  const rng = new Rng(4401 + n), sim = new Sim(level), p = components.createPlayer(sim, { ...level, spawns: { ...level.spawns, player: at, playerYaw: yaw } }) as unknown as Held;
  if (how.startsWith('Phase')) p.grantAbility('phase');
  for (let i = 0; i < (stand ? 10 : 1); i++) {
    Object.assign(p.pos, at); Object.assign(p.vel, { x: 0, y: 0, z: 0 }); p.health.hp = p.health.max; p.health.invuln = 5;
    sim.step(emptyInput(), FIXED_DT);
  }
  const all = how === 'Phase and everything', kicks = how.startsWith('wall') || all, dashes = how.includes('dash') || all, spins = how === 'spin' || all;
  const go = Math.round(rng.range(0, stand ? 20 : 3)), two = go + Math.round(rng.range(8, 34)), dash = how === 'dash, then double jump' ? go + Math.round(rng.range(3, 9)) : two + Math.round(rng.range(2, 22)), beat = Math.round(rng.range(9, 20));
  const steps = how.startsWith('Phase') ? [two + 4, two + 4 + Math.round(rng.range(31, 44))] : [], spin = [Math.max(0, go - 6), go + Math.round(rng.range(16, 34))];
  for (let i = 0; i < secs(3.5); i++) {
    const jump = i === go || (how !== 'jump' && i === two) || (kicks && i > two && (i - two) % beat === 0), turn = kicks && i > two && Math.floor((i - two) / (beat * 2)) % 2 ? Math.PI : 0;
    p.health.hp = p.health.max;
    sim.step(inp({
      yaw: yaw + turn, down: ['forward', 'sprint', ...(i >= go && i < go + 70 ? ['jump' as Action] : []), ...(spins && i >= spin[0] && i < spin[1] ? ['attack' as Action] : [])],
      pressed: [...(jump ? ['jump' as Action] : []), ...(dashes && i === dash ? ['dodge' as Action] : []), ...(how === 'drop attack' && i === two + 12 ? ['attack' as Action] : []), ...(spins && i === spin[0] ? ['attack' as Action] : []), ...(steps.includes(i) ? ['ability3' as Action] : [])],
      released: spins && i === spin[1] ? ['attack'] : [],
    }), FIXED_DT);
    if (each(p)) return;
  }
}

describe.each(SEEDS)('the King’s wall at the meadow, seed %i', (seed) => {
  const level = build(seed), ph = new PhysicsWorld(level), top = RUNS[0].top;
  /** the maze's side of it */
  const front = (x: number, z: number) => (z < -84.75 ? x > 28.75 : x > 24.75);

  it('from no place on the maze’s side does he get to its top', () => {
    // (every place to stand within 14 m: the ground each 1.5 m, and every solid's top, the slide-off ones too, for he may touch and jump)
    const from: { at: Vec3; what: string }[] = [];
    for (let x = 25; x <= 44; x += 1.5) for (let z = -118; z <= -66; z += 1.5) if (front(x, z) && nearest(x, z).m < 14) { const g = ph.groundHeight(x, z, 14); if (!g.solid) from.push({ at: { x, y: g.y + 0.02, z }, what: 'the ground' }); }
    for (const s of level.solids) {
      const x = (s.box.min.x + s.box.max.x) / 2, z = (s.box.min.z + s.box.max.z) / 2;
      if (s.tag !== 'king-wall' && front(x, z) && nearest(x, z).m < 14 && s.box.max.y < top) from.push({ at: { x, y: s.box.max.y + 0.02, z }, what: `${s.tag} ${s.id}` });
    }
    /** how near his feet get to a top at `y`, within half a metre of the stone or over it; and how many tries get there */
    const at = (on: Level, y: number, each: number) => {
      const out = { tries: 0, high: -Infinity, how: '', there: 0 };
      from.forEach(({ at: p0, what }, k) => {
        for (let j = 0; j < each; j++) {
          const n = k * 31 + j, how = HOWS[(k + j) % HOWS.length], { to } = nearest(p0.x, p0.z), rng = new Rng(977 + n), yaw = Math.atan2(to[0] - p0.x, to[1] - p0.z) + rng.range(-0.7, 0.7);
          let hit = false;
          out.tries++;
          flight(on, n, p0, yaw, how, (p) => {
            if (nearest(p.pos.x, p.pos.z).m > 1.6) return false;
            if (p.pos.y > out.high) (out.high = p.pos.y), (out.how = `${how} from ${what} ${text(p0)}, at ${text(p.pos)}`);
            return (hit = p.pos.y >= y - 0.05);
          });
          if (hit) out.there++;
        }
      });
      return out;
    };
    const r = at(level, top, 10);
    console.log(`WALLTOP seed ${seed}: ${from.length} places, ${r.tries} tries: at its top ${r.there}; his feet at most at y ${r.high.toFixed(2)} by the stone, ${(top - r.high).toFixed(2)} m under it: ${r.how}`);
    expect(from.length).toBeGreaterThan(100);
    expect(r.there, r.how).toBe(0);
    // (the control: the same two runs made lower, until somebody gets there)
    let gets = 0;
    const said: string[] = [];
    for (const low of [15, 13, 12, 11, 10, 9]) {
      const c = at({ ...level, solids: level.solids.map((q) => (q.tag === 'king-wall' && nearest((q.box.min.x + q.box.max.x) / 2, (q.box.min.z + q.box.max.z) / 2).m < 2.5 ? { ...q, box: { min: q.box.min, max: { ...q.box.max, y: Math.max(q.box.min.y + 0.2, low) } } } : q)) }, low, 3);
      said.push(`${low}: ${c.there} of ${c.tries}`);
      if (c.there) { gets = low; break; }
    }
    console.log(`WALLTOP seed ${seed}, made lower: at its top ${said.join(', ')}`);
    expect(gets, 'no top is low enough: this row shows nothing').toBeGreaterThan(0);
  }, 3_600_000);

  it('let go on its top, he does not get onto the shelf', () => {
    // (the shelf: ground from y 19.5 up, north of z -72. From each half metre of the two tops, towards places along its edge)
    const EDGE: P2[] = [[25.5, -65.5], [27, -64.5], [30, -64], [34, -63.5]], shelf = (p: Held) => p.pos.y > 20 && p.pos.z > -74 && ph.terrainHeight(p.pos.x, p.pos.z) > 19.5 && p.pos.y - ph.terrainHeight(p.pos.x, p.pos.z) < 0.4;
    const start: Vec3[] = [];
    for (const { run: [a, b, c, d] } of RUNS) { const l = Math.hypot(c - a, d - b); for (let m = 0; m <= l; m += 0.5) start.push({ x: a + ((c - a) * m) / l, y: top + 0.02, z: b + ((d - b) * m) / l }); }
    const from = (lift: number, each: number) => {
      const out = { tries: 0, on: 0, near: Infinity, how: '', high: -Infinity };
      start.forEach((q, k) => {
        for (let j = 0; j < each; j++) {
          const n = 50_000 + k * 97 + j, to = EDGE[j % EDGE.length], how = HOWS[Math.floor(j / EDGE.length + k) % HOWS.length], rng = new Rng(n), p0 = { ...q, y: q.y + lift };
          let hit = false;
          out.tries++;
          flight(level, n, p0, Math.atan2(to[0] - q.x, to[1] - q.z) + rng.range(-0.25, 0.25), how, (p) => {
            const m = Math.hypot(p.pos.x - to[0], p.pos.z - to[1]);
            out.high = Math.max(out.high, p.pos.y);
            if (p.pos.y > 19 && m < out.near) (out.near = m), (out.how = `${how} from ${text(p0)}, at ${text(p.pos)}`);
            return (hit = shelf(p));
          }, false);
          if (hit) out.on++;
        }
      });
      return out;
    };
    const r = from(0, 40);
    console.log(`WALLTOP seed ${seed}, let go on its top: ${r.tries} tries, on the shelf ${r.on}; feet at most at y ${r.high.toFixed(2)}; ${Number.isFinite(r.near) ? `over y 19 never nearer to its edge than ${r.near.toFixed(1)} m: ${r.how}` : 'never over y 19'}`);
    expect(r.tries).toBeGreaterThan(1000);
    // (what the wall's own rule asks of the two runs: 8.2 m over every place to stand before them, 3 m less from beyond 26 m; and over the watchtower's roof, told apart)
    const need = { y: -Infinity, why: '' }, roof = { y: -Infinity, why: '' };
    for (const { key, run: [a, b, c, d] } of RUNS) {
      const away = (x: number, z: number) => { const dx = c - a, dz = d - b, t = Math.max(0, Math.min(1, ((x - a) * dx + (z - b) * dz) / (dx * dx + dz * dz))); return Math.hypot(x - a - dx * t, z - b - dz * t); };
      const ask = (to: typeof need, y: number, m: number, why: string) => { const n = y + W.over - (m > W.within ? W.farther : 0); if (m > 1 && m <= W.reach && n > to.y) (to.y = n), (to.why = `${key}: ${why} at y ${y.toFixed(2)}, ${m.toFixed(1)} m off`); };
      const steep = (x: number, z: number) => (Math.atan(Math.hypot(ph.terrainHeight(x + 1, z) - ph.terrainHeight(x - 1, z), ph.terrainHeight(x, z + 1) - ph.terrainHeight(x, z - 1)) / 2) * 180) / Math.PI;
      for (let x = 25; x < 76; x++) for (let z = -130; z < -60; z++) if (front(x, z) && steep(x, z) < 46 && ph.terrainHeight(x, z) < 14.5) ask(need, ph.terrainHeight(x, z), away(x, z), `ground (${x}, ${z})`);
      for (const q of level.solids) if (!q.slideTop && q.tag !== 'camp-watch-run' && q.tag !== 'trunk' && q.tag !== 'king-wall' && !q.tag?.startsWith('sakura-') && q.box.max.y < 22) {
        const x = (q.box.min.x + q.box.max.x) / 2, z = (q.box.min.z + q.box.max.z) / 2, m = away(x, z) - Math.max(q.box.max.x - q.box.min.x, q.box.max.z - q.box.min.z) / 2;
        if (front(x, z) && z < -60 && z > -130) ask(q.tag === 'camp-watch-roof' ? roof : need, q.box.max.y, m, `${q.tag} ${q.id} (${x.toFixed(0)}, ${z.toFixed(0)})`);
      }
    }
    console.log(`WALLTOP seed ${seed}: the rule asks these two for a top of ${need.y.toFixed(2)} (${need.why}); from the watchtower's roof, the exception by name, ${roof.y.toFixed(2)} (${roof.why}); they stand at ${top}`);
    expect(need.y, need.why).toBeLessThanOrEqual(top + 0.05);
    expect(roof.y - top).toBeLessThanOrEqual(W.roofShort.meadow);
    expect(r.on, r.how).toBe(0);
    let gets = 0;
    const said: string[] = [];
    for (const lift of [3, 6, 9, 12]) { const c = from(lift, 8); said.push(`${lift} m higher: ${c.on} of ${c.tries}`); if (c.on) { gets = lift; break; } }
    console.log(`WALLTOP seed ${seed}, let go over it, on the shelf ${said.join(', ')}`);
    expect(gets, 'from no height does he get there: this row shows nothing').toBeGreaterThan(0);
  }, 3_600_000);
});
