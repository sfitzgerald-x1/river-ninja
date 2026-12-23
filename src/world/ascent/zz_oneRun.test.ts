// @ts-nocheck
// PROBE ONLY: at the Hollow Ronin's fort on the journey main's reach search gets on to 4,600 places by ONE wall run, from (15.2, 51.0, 433.9) off its end round the
// rock to (33.5, 51.1, 431.5); the mended search does not (6dd7733f). Can the real player do it? Seed 1, no Phase.
import { expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { realPlayer } from '../realTries.testkit';
import * as fresh from './closure';
import { buildJourney } from './journey';
import * as main from './zz_closureMain';
const at = (q) => `(${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`;
it('the one wall run at the Ronin’s fort', { timeout: 7_200_000 }, () => {
  const L = buildJourney(1), f = L.forts.find((q) => q.id === 3), b = f.bounds, ph = new PhysicsWorld(L);
  const say = (s) => console.log(`RUN1 ${s}`);
  say(`bounds ${at(b.min)} … ${at(b.max)}; shut: ${[...(f.gate ? [f.gate] : []), ...(f.seal ?? [])].map((q) => `${at(q.min)} … ${at(q.max)}`).join(' | ')}`);
  for (const s of L.solids) if (s.box.min.x < 38 && s.box.max.x > 8 && s.box.min.z < 444 && s.box.max.z > 420 && s.box.max.y > 50) say(`solid #${s.id} ${s.tag ?? s.material} ${s.shape ?? 'box'} ${at(s.box.min)} … ${at(s.box.max)}${s.slideTop ? ' slideTop' : ''}${s.climbable ? ' climbable' : ''}`);
  for (let z = 424; z <= 442; z += 1) say(`ground z ${z}: ${Array.from({ length: 28 }, (_, i) => ph.terrainHeight(10 + i, z).toFixed(0)).join(' ')} (x 10 … 37)`);
  // what each search has, and the hop itself
  const dom = { x0: b.min.x - 60, z0: b.min.z - 60, x1: b.max.x + 60, z1: b.max.z + 60 };
  const starts = [...L.checkpoints.map((c) => c.pos), L.spawns.player].filter((p) => p.x >= dom.x0 && p.x <= dom.x1 && p.z >= dom.z0 && p.z <= dom.z1).map((p) => ({ ...p }));
  say(`starts: ${starts.map(at).join(' ')}`);
  const shut = [...(f.gate ? [f.gate] : []), ...(f.seal ?? [])];
  const run = (m, more = {}) => { const was = { ...m.CLOSURE_OPTS }; Object.assign(m.CLOSURE_OPTS, { phase: 'never' }, more); try { return m.reachClosure(L, dom, starts, shut); } finally { Object.assign(m.CLOSURE_OPTS, was); } };
  const old = run(main), now = run(fresh, { slideTops: 'stand' });
  const key = (n) => `${n.x},${n.z},${n.y.toFixed(1)}`, has = new Set(now.nodes.filter((_, i) => now.reached[i]).map(key));
  const lost = old.nodes.filter((n, i) => old.reached[i] && !has.has(key(n)));
  say(`main ${old.nodes.filter((_, i) => old.reached[i]).length}, mended ${has.size}, lost ${lost.length}`);
  const near = now.nodes.filter((n, i) => now.reached[i] && n.x > 5 && n.x < 42 && n.z > 418 && n.z < 448);
  say(`the mended search near it: ${near.length} places, x ${Math.min(...near.map((n) => n.x))} … ${Math.max(...near.map((n) => n.x))}, z ${Math.min(...near.map((n) => n.z))} … ${Math.max(...near.map((n) => n.z))}, y ${Math.min(...near.map((n) => n.y)).toFixed(1)} … ${Math.max(...near.map((n) => n.y)).toFixed(1)}`);
  const cells = new Set(lost.flatMap((n) => [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => `${Math.floor(n.x) + i} ${Math.floor(n.z) + j}`))));
  const isLost = (q) => cells.has(`${Math.floor(q.x)} ${Math.floor(q.z)}`) && lost.some((n) => Math.hypot(n.x - q.x, n.z - q.z) < 0.8 && Math.abs(n.y - q.y) < 0.8) && !near.some((n) => Math.hypot(n.x - q.x, n.z - q.z) < 0.8 && Math.abs(n.y - q.y) < 0.8);
  // THE TRIES: from every reached place within 14 m of the take-off
  const from = near.filter((n) => Math.hypot(n.x - 15.2, n.z - 433.9) < 14 && Math.abs(n.y - 51) < 5);
  let r = 12345;
  const rnd = (a, z) => { r = (Math.imul(r, 1103515245) + 12345) & 0x7fffffff; return a + ((z - a) * r) / 0x7fffffff; };
  const TARGET = { x: 33.5, y: 51.1, z: 431.5 };
  const attempt = (world, sim, p, t) => {
    p.respawn({ x: t.n.x, y: t.n.y + 0.02, z: t.n.z }, sim.context(emptyInput(), FIXED_DT));
    let ran = 0, best = Infinity, end = null, left = -1;
    for (let k = 0; k < 330; k++) {
      const input = emptyInput(), wall = p.body.mode === 'wallRun';
      if (wall) ran++;
      if (ran > 0 && !wall && left < 0) left = k;
      const a = left < 0 ? -1 : k - left, off = wall && ran >= t.hold;
      input.cameraYaw = left >= 0 || off ? (a >= t.turn ? t.yaw3 : t.yaw2) : k < t.lean ? t.yaw0 : t.yaw1;
      input.move = { x: 0, y: 1 };
      input.down = { ...input.down, forward: true, sprint: true, jump: (k >= t.jump && k < t.jump + 50) || a >= 0 };
      input.held = { ...input.held, sprint: 1, jump: input.down.jump ? 0.3 : 0 };
      if (k === t.jump || (off && ran === t.hold) || a === t.dj) input.pressed = { ...input.pressed, jump: true };
      if (a === t.dash) input.pressed = { ...input.pressed, dodge: true };
      if (t.spin && a >= t.spin && a < t.spin + 24) (input.down.attack = true), (input.held.attack = (a - t.spin) * FIXED_DT);
      sim.step(input, FIXED_DT);
      const q = p.pos;
      if (ran > 0 && q.y > 50.5) best = Math.min(best, Math.hypot(q.x - TARGET.x, q.z - TARGET.z));
      if (k > t.jump + 10 && p.body.grounded) { end = { ...q }; if (isLost(q)) return { ran, best, end, hit: true }; if (a > 20) break; }
    }
    return { ran, best, end, hit: false };
  };
  const random = () => ({ n: from[Math.floor(rnd(0, from.length - 0.001))], yaw0: rnd(0, 2 * Math.PI), lean: Math.floor(rnd(0, 40)), yaw1: rnd(0, 2 * Math.PI), jump: Math.floor(rnd(0, 45)), hold: Math.floor(rnd(4, 110)), yaw2: rnd(0, 2 * Math.PI), turn: Math.floor(rnd(0, 40)), yaw3: rnd(0, 2 * Math.PI), dj: Math.floor(rnd(2, 60)), dash: Math.floor(rnd(2, 70)), spin: rnd(0, 1) < 0.5 ? 0 : Math.floor(rnd(2, 60)) });
  const vary = (t) => { const o = { ...t, n: rnd(0, 1) < 0.3 ? from[Math.floor(rnd(0, from.length - 0.001))] : t.n }; for (const k of ['yaw0', 'yaw1', 'yaw2', 'yaw3']) if (rnd(0, 1) < 0.5) o[k] += rnd(-0.35, 0.35); for (const k of ['lean', 'jump', 'hold', 'turn', 'dj', 'dash']) if (rnd(0, 1) < 0.5) o[k] = Math.max(0, o[k] + Math.round(rnd(-8, 8))); return o; };
  const east = L.solids.filter((s) => s.box.min.x < 32 && s.box.max.x > 15.3 && s.box.min.z < 440 && s.box.max.z > 426 && s.box.max.y > 52 && s.box.max.x - s.box.min.x < 30);
  for (const [name, solids] of [['as it is', L.solids], [`CONTROL, without ${east.map((s) => `#${s.id} ${s.tag ?? s.material}`).join(', ')}`, L.solids.filter((s) => !east.includes(s))]]) {
    const M = { ...L, solids, spawns: { ...L.spawns, enemies: [] }, checkpoints: [], barredGates: [] }, sim = new Sim(M), { p } = realPlayer(sim);
    const top = [], hits = [];
    let n = 0, runs = 0;
    const one = (t) => { const q = attempt(M, sim, p, t); n++; if (q.ran > 6) runs++; if (q.hit) hits.push({ t, q }); if (q.ran > 6 && q.best < Infinity) top.push({ t, q }); };
    for (let i = 0; i < 30000 && hits.length < 40; i++) one(random());
    for (let round = 0; round < 12 && hits.length < 40; round++) {
      top.sort((a, c) => a.q.best - c.q.best);
      top.length = Math.min(top.length, 60);
      for (const c of [...top]) for (let i = 0; i < 40; i++) one(vary(c.t));
    }
    top.sort((a, c) => a.q.best - c.q.best);
    say(`${name}: ${n} tries from ${from.length} places, ${runs} with a wall run; ${hits.length} stand on lost ground${hits.length ? `: ${hits.slice(0, 5).map((h) => `from ${at(h.t.n)} to ${at(h.q.end)} (${h.q.ran} ticks on the wall)`).join(' | ')}` : ''}`);
    say(`${name}: the nearest to the landing after a wall run, his feet over 50.5: ${top.slice(0, 5).map((h) => `${h.q.best.toFixed(1)} m from ${at(h.t.n)}, he ends at ${h.q.end ? at(h.q.end) : 'nowhere'}`).join(' | ')}`);
    if (hits.length) say(`${name}: the first: ${JSON.stringify({ ...hits[0].t, n: at(hits[0].t.n) })}`);
  }
  expect(from.length).toBeGreaterThan(5);
});
