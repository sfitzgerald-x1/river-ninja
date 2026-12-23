// @ts-nocheck
// MEASURING ONLY, NEVER MERGED.
// The journey, seed 1, his path tick for tick (run on main and with the cure, then compared): every slide-off top, trunk and ward top; then ordinary play.
import { expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { buildJourney } from '../../world/ascent/journey';
import { createPlayer } from './index';
import { Motor } from './motor';
import { Motor as MotorMain } from './motorMain';
let out = [];
const say = (t) => { out.push(...String(t).split('\n')); };
const idle = () => scriptedInput([], [], [], 0);
function trace(old) {
  out = [];
  const L = structuredClone(buildJourney(1)); L.spawns.enemies = [];
  // (each fort's wards as standing solids: in play they stand only in a fight)
  let id = Math.max(...L.solids.map((s) => s.id)); for (const f of L.forts) for (const w of f.wards ?? []) L.solids.push({ id: ++id, box: w, material: 'stone', tag: 'ward' });
  const sim = new Sim(L), ph = sim.physics, p = createPlayer({ spawn: { ...L.spawns.player }, yaw: 0 }); sim.add(p);
  if (Object.getPrototypeOf(p.body) !== Motor.prototype) throw new Error('not the motor'); if (old) Object.setPrototypeOf(p.body, MotorMain.prototype); // (the same fields; main's methods)
  for (let k = 0; k < 20; k++) sim.step(idle(), FIXED_DT);
  const m = p.body;
  let h = 0; const mix = (q) => { h ^= Math.round(q * 1e5); h = Math.imul(h, 16777619) >>> 0; };
  const put = (x, y, z, vx, vz, yaw) => { Object.assign(m.pos, { x, y, z }); Object.assign(m.vel, { x: vx, y: 0, z: vz }); m.yaw = yaw; m.grounded = false; m.airJumpAvailable = false; m.airDashAvailable = false; m.setMode('air'); };
  const tops = L.solids.filter((s) => s.slideTop === true || s.tag === 'trunk' || s.tag === 'ward'), kinds = {};
  let trunks = 0;
  for (const s of tops) {
    if (!s.slideTop && s.tag === 'trunk' && trunks++ % 8) continue;
    const kind = s.slideTop ? 'slideTop' : s.tag, b = s.box, w = b.max.x - b.min.x, d = b.max.z - b.min.z, g = kind === 'trunk' ? 2 : 6; let n = 0, back = 0, stay = 0; h = 2166136261;
    kinds[kind] = (kinds[kind] ?? 0) + 1;
    const nx = kind === 'trunk' ? 2 : Math.min(g, Math.max(2, Math.round(w / 0.5))), nz = kind === 'trunk' ? 2 : Math.min(g, Math.max(2, Math.round(d / 0.5)));
    for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) for (const [vx, vz] of [[0, 0], [9, 0], [0, -9]]) {
      const r0 = p.unstuckReturns; put(b.min.x + (w * i) / nx, b.max.y + 0.3, b.min.z + (d * j) / nz, vx, vz, 0); n++;
      for (let k = 0; k < 90; k++) { sim.step(idle(), FIXED_DT); mix(m.pos.x); mix(m.pos.y); mix(m.pos.z); if (Math.abs(m.pos.y - b.max.y) < 0.03) stay++; }
      back += p.unstuckReturns - r0;
      if (kind !== 'trunk') say(`DROP #${s.id} ${s.tag} ${i},${j},${vx},${vz} ${m.pos.x.toFixed(2)} ${m.pos.y.toFixed(2)} ${m.pos.z.toFixed(2)}`);
    }
    say(`TOP ${kind} #${s.id} ${s.tag ?? '-'} ${w.toFixed(2)} x ${d.toFixed(2)} top ${b.max.y.toFixed(2)} at (${((b.min.x + b.max.x) / 2).toFixed(1)}, ${((b.min.z + b.max.z) / 2).toFixed(1)}): ${n} drops, sent back ${back}, ${(stay * FIXED_DT / n).toFixed(3)} s at its height on average, path ${h.toString(16)}`);
  }
  // ordinary play: from the foot of walls, posts, rocks, roofs all over the level, 8 s of random keys each
  let s = 12345; const rnd = () => ((s = (s * 48271) % 2147483647) / 2147483647), R = 0.36;
  const seen = { grounded: 0, landings: 0, ledgeHang: 0, mantle: 0, wallRun: 0, climb: 0, wallSlide: 0, onTop: 0 }, big = L.solids.filter((o) => o.box.max.y - o.box.min.y >= 1.2);
  let tries = 0;
  for (let guard = 0; tries < 60 && guard < 20000; guard++) {
    const b = big[Math.floor(rnd() * big.length)].box, u = rnd(), side = Math.floor(rnd() * 4);
    const x = side < 2 ? b.min.x + u * (b.max.x - b.min.x) : side === 2 ? b.min.x - 3 : b.max.x + 3, z = side === 0 ? b.min.z - 3 : side === 1 ? b.max.z + 3 : b.min.z + u * (b.max.z - b.min.z), y = ph.groundHeight(x, z, b.min.y + 3).y;
    if (!Number.isFinite(y) || !ph.isFree({ min: { x: x - R, y: y + 0.02, z: z - R }, max: { x: x + R, y: y + 1.8, z: z + R } })) continue;
    let yaw = side === 0 ? 0 : side === 1 ? Math.PI : side === 2 ? Math.PI / 2 : -Math.PI / 2; put(x, y + 0.05, z, 0, 0, yaw); m.airJumpAvailable = true; m.airDashAvailable = true;
    h = 2166136261; let hold = new Set(['forward', 'sprint']), was = true, touched = -1;
    for (let k = 0; k < 480; k++) {
      const pr = [];
      if (k % 12 === 0) { if (rnd() < 0.3) yaw += (rnd() - 0.5) * 2.4; hold = new Set(rnd() < 0.9 ? ['forward'] : ['back']); if (rnd() < 0.8) hold.add('sprint'); if (rnd() < 0.45) { hold.add('jump'); pr.push('jump'); } if (rnd() < 0.1) pr.push('dodge'); if (rnd() < 0.15) pr.push('attack'); if (rnd() < 0.05) hold.add('sneak'); }
      sim.step(scriptedInput([...hold], pr, [], yaw), FIXED_DT); mix(m.pos.x); mix(m.pos.y); mix(m.pos.z); mix(m.grounded ? 1 : 0); for (const c of m.mode) mix(c.charCodeAt(0));
      if (m.grounded) { seen.grounded++; if (!was) seen.landings++; } was = m.grounded; if (m.mode in seen) seen[m.mode]++; if (m.topExitActive) { seen.onTop++; if (touched < 0) touched = k; }
    }
    say(`PLAY ${tries} from (${x.toFixed(1)}, ${y.toFixed(1)}, ${z.toFixed(1)}) ${touched < 0 ? 'never on such a top' : `on such a top from tick ${touched}`}: ends (${m.pos.x.toFixed(3)}, ${m.pos.y.toFixed(3)}, ${m.pos.z.toFixed(3)}), path ${h.toString(16)}`); tries++;
  }
  say(`SEEN ${JSON.stringify(kinds)}; ${tries} tries of 8 s: ticks ${JSON.stringify(seen)}`);
  return out;
}
it('every drop onto a top nobody may stand on, and 60 tries of ordinary play: main against the cure', () => {
  console.warn = () => {};
  const a = trace(true), b = trace(false), kind = (l) => l.split(' ')[0], N = (x, k) => x.filter((l) => kind(l) === k).length;
  const diff = a.map((l, i) => [l, b[i]]).filter(([x, y]) => x !== y);
  console.log(`GLIDECMP ${a.length} lines on main, ${b.length} with the cure; tops ${N(a, 'TOP')}, drops listed ${N(a, 'DROP')}, ${diff.length} lines differ`);
  const by = {}; for (const [x] of diff) by[kind(x)] = (by[kind(x)] ?? 0) + 1;
  console.log(`GLIDECMP different by kind: ${JSON.stringify(by)}`);
  for (const [x, y] of diff.slice(0, 120)) console.log(`GLIDECMP main: ${x}\nGLIDECMP cure: ${y}`);
  for (const l of b.filter((q) => kind(q) !== 'TOP' && kind(q) !== 'DROP').slice(-14)) console.log(`GLIDECMP play: ${l}`);
  expect(b.length).toBe(a.length);
  expect(N(a, 'TOP')).toBeGreaterThan(50);
}, 1_800_000);
