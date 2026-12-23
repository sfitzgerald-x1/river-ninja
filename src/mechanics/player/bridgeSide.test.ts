// MEASURING ONLY, NEVER MERGED: the trap at the side of the first bridge (seed 1, Sol's places): what he stands on there, what stops him, and which way
// leads out. He is put on the bank and walks into it by himself; nothing else is staged.
import { expect, it } from 'vitest';
import type { Action, Level } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { BODY_SIZE, FIXED_DT, MAX_WALK_SLOPE_DEG } from '../../core/contract';
import { Sim } from '../../core/sim';
import { buildJourney } from '../../world/ascent/journey';
import { createCombatKit } from '../combat/kit';
import { createPlayer } from './index';
import { inp } from './testkit';

// (Sol's wedge-compare.log, REPRO lines whose `without` is a return: today's bridge does it too. The last column: where the game put him back from)
const CASES: readonly [string, Vec3, number, string][] = [
  ['west 1', { x: 54.43, y: 2.53014, z: -357.86 }, 135.0, '55.88, 2.04, -365.81'],
  ['west 2', { x: 54.43, y: 2.53014, z: -357.86 }, 157.5, '55.88, 2.38, -366.68'],
  ['west 3', { x: 54.43, y: 4.52014, z: -357.86 }, 135.0, '55.88, 2.02, -365.77'],
  ['west 4', { x: 54.43, y: 4.52014, z: -357.86 }, 157.5, '55.88, 2.42, -366.79'],
  // (from his full list of the changed bridge: whether they trap him on today's, the trace shows)
  ['east 1', { x: 61.33, y: 2.7, z: -370.36 }, 337.5, '60.98, 2.27, -360.48'],
  ['east 2', { x: 61.33, y: 2.66, z: -370.18 }, 292.5, '60.98, 1.63, -362.40'],
  ['east 3', { x: 61.33, y: 2.66, z: -370.18 }, 315, '60.98, 1.97, -361.36'],
];
const LEVEL = structuredClone(buildJourney(1)) as Level;
LEVEL.spawns.enemies = [];
const at = (v: Vec3): string => `(${v.x.toFixed(2)}, ${v.y.toFixed(2)}, ${v.z.toFixed(2)})`;
const start = (q: Vec3, deg: number) => {
  // (as Sol starts him: he stands on the bridge for 5 steps and is then put at the place)
  const sim = new Sim(LEVEL), p = createPlayer({ spawn: { x: 58.43, y: 3.071, z: -363.56 }, yaw: (deg * Math.PI) / 180, combat: createCombatKit().combat });
  sim.add(p);
  for (let k = 0; k < 5; k++) sim.step(inp({}), FIXED_DT);
  Object.assign(p.pos, q);
  Object.assign(p.vel, { x: 0, y: 0, z: 0 });
  return { sim, p };
};
type Run = ReturnType<typeof start>;
/** Forward until he has stayed within 30 cm for a second and a half, whatever he does there (the net asks for 2 s), or is put back: the step, or null. */
function intoTrap(r: Run, deg: number): number | null {
  const yaw = (deg * Math.PI) / 180, past: Vec3[] = [];
  for (let k = 0; k < 400 && Math.abs(r.p.pos.x - 58.43) < 6; k++) {
    r.sim.step(inp({ yaw, down: ['forward'] }), FIXED_DT);
    if (r.p.unstuckReturns) return null;
    past.push({ ...r.p.pos });
    const o = past.slice(-91);
    if (o.length === 91 && o.every((v) => Math.hypot(v.x - r.p.pos.x, v.y - r.p.pos.y, v.z - r.p.pos.z) < 0.3)) return k;
  }
  return null;
}
it("step by step from under the rail on: is he pushed up into it, and which of the net's tests brings him back", () => {
  for (const [name, q, deg, sols] of CASES) {
    const r = start(q, deg), yaw = (deg * Math.PI) / 180, p = r.p, ph = r.sim.physics, track: string[] = [];
    let why = 'not put back', first = -1, k = 0, deepest = 0;
    const net = p as unknown as { unstuckReturn(c: unknown, w: string, s: number): boolean }, own = net.unstuckReturn.bind(p);
    net.unstuckReturn = (c, w, sec) => { const did = own(c, w, sec); if (did) why = `${w}, ${sec} s`; return did; };
    for (; k < 400 && !p.unstuckReturns; k++) {
      const was = { ...p.pos };
      r.sim.step(inp({ yaw, down: ['forward'] }), FIXED_DT);
      if (p.unstuckReturns) { why += `, from ${at(was)} to ${at(p.pos)}`; break; }
      const under = name.startsWith('west') ? p.pos.x > 55.6 && p.pos.x < 58 : p.pos.x < 61.26 && p.pos.x > 59;
      if (!under) continue;
      if (first < 0) first = k;
      const b = p.bounds(), over = ph.querySolids({ min: { x: b.min.x + 0.02, y: b.min.y + 0.02, z: b.min.z + 0.02 }, max: { x: b.max.x - 0.02, y: b.max.y - 0.02, z: b.max.z - 0.02 } });
      const deep = Math.max(0, ...over.map((o) => b.max.y - o.box.min.y));
      deepest = Math.max(deepest, deep);
      if ((k - first) % 4 === 0) track.push(`${k - first}: ${p.pos.x.toFixed(2)} ${p.pos.y.toFixed(2)} ${p.pos.z.toFixed(2)} ${p.body.mode}${p.body.grounded ? '+' : ''} ${(b.max.y - b.min.y).toFixed(2)}m ground ${ph.terrainHeight(p.pos.x, p.pos.z).toFixed(2)} ${over.length ? `IN ${over.map((o) => `${o.tag} ${(b.max.y - o.box.min.y).toFixed(2)}`).join(', ')}` : 'free'}`);
    }
    console.log(`BRIDGE LOG ${name} (Sol: ${sols}): under the rail from step ${first} on, ${k - first} steps; ${why}; his head at most ${deepest.toFixed(2)} m inside a solid`);
    console.log(`BRIDGE LOG ${name}: ${track.join(' | ')}`);
  }
}, 900_000);
it('what he stands on, what stops him, and the ways out', () => {
  let trapped = 0;
  for (const [name, q, deg, sols] of CASES) {
    const r = start(q, deg), k = intoTrap(r, deg);
    if (k === null) { console.log(`BRIDGE ${name}: from ${at(q)} toward ${deg} deg: not trapped, at ${at(r.p.pos)}, put back ${r.p.unstuckReturns}`); continue; }
    trapped++;
    // (what he does there: the next 24 steps, still forward)
    const track: string[] = [], t0 = start(q, deg);
    if (intoTrap(t0, deg) !== null) for (let j = 0; j < 24; j++) {
      t0.sim.step(inp({ yaw: (deg * Math.PI) / 180, down: ['forward'] }), FIXED_DT);
      const b = t0.p.bounds();
      track.push(`${t0.p.pos.x.toFixed(3)} ${t0.p.pos.y.toFixed(3)} ${t0.p.pos.z.toFixed(3)} ${t0.p.body.mode}${t0.p.body.grounded ? '+' : ''} ${(b.max.y - b.min.y).toFixed(1)}m v ${t0.p.vel.x.toFixed(1)} ${t0.p.vel.y.toFixed(1)} ${t0.p.vel.z.toFixed(1)}`);
    }
    console.log(`BRIDGE ${name}: step by step: ${track.join(' | ')}`);
    const ph = r.sim.physics, m = r.p.body, h = 0.1, R = BODY_SIZE.player.radius, P = { ...r.p.pos }, own = r.p.bounds(), tall = own.max.y - own.min.y;
    const slope = (x: number, z: number): string => {
      const gx = (ph.terrainHeight(x + h, z) - ph.terrainHeight(x - h, z)) / (2 * h), gz = (ph.terrainHeight(x, z + h) - ph.terrainHeight(x, z - h)) / (2 * h);
      return `${ph.terrainHeight(x, z).toFixed(2)} m, ${((Math.atan(Math.hypot(gx, gz)) * 180) / Math.PI).toFixed(0)} deg, falls toward ${(((Math.atan2(-gx, -gz) * 180) / Math.PI + 360) % 360).toFixed(0)}`;
    };
    const touch = ph.querySolids({ min: { x: P.x - R - 0.03, y: P.y - 0.05, z: P.z - R - 0.03 }, max: { x: P.x + R + 0.03, y: P.y + tall + 0.05, z: P.z + R + 0.03 } });
    const w = ph.waterAt(P.x, P.z);
    console.log(`BRIDGE ${name} (Sol: put back from ${sols}): trapped after ${(k * FIXED_DT).toFixed(1)} s at ${at(P)}, mode ${m.mode}, grounded ${m.grounded}, body ${tall.toFixed(2)} m high (he stands ${BODY_SIZE.player.height}), a standing body fits there: ${ph.isFree({ min: { x: P.x - R, y: P.y + 0.02, z: P.z - R }, max: { x: P.x + R, y: P.y + BODY_SIZE.player.height, z: P.z + R } })}, speed ${Math.hypot(m.vel.x, m.vel.y, m.vel.z).toFixed(2)}, water ${w ? (w.surfaceY - P.y).toFixed(2) + ' m deep at his feet' : 'none'}; he walks up to ${MAX_WALK_SLOPE_DEG} deg`);
    console.log(`BRIDGE ${name}: ground under his middle ${slope(P.x, P.z)}; his corners ${[[-R, -R], [R, -R], [-R, R], [R, R]].map(([a, b]) => ph.terrainHeight(P.x + a, P.z + b).toFixed(2)).join(' ')}`);
    for (const s of touch) console.log(`BRIDGE ${name}: touches #${s.id} ${s.tag ?? '-'} ${s.shape ?? 'box'}, y ${s.box.min.y.toFixed(2)}..${s.box.max.y.toFixed(2)} = ${(s.box.min.y - P.y).toFixed(2)} to ${(s.box.max.y - P.y).toFixed(2)} m over his feet${s.box.min.y > P.y + 0.3 && s.box.min.x < P.x + R - 0.01 && s.box.max.x > P.x - R + 0.01 && s.box.min.z < P.z + R && s.box.max.z > P.z - R ? ' (OVER HIM)' : ' (beside him)'}, x ${s.box.min.x.toFixed(2)}..${s.box.max.x.toFixed(2)}, z ${s.box.min.z.toFixed(2)}..${s.box.max.z.toFixed(2)}`);
    // the ways out: the same walk in again each time, then one way for 1.5 s (less than the net's 2 s in all is not needed: a return is counted apart)
    const ways: Record<string, (j: number) => { down: Action[]; pressed: Action[] }> = {
      walk: () => ({ down: ['forward'], pressed: [] }),
      sprint: () => ({ down: ['forward', 'sprint'], pressed: [] }),
      jump: (j) => ({ down: ['forward', 'jump'], pressed: j === 0 || j === 25 ? ['jump'] : [] }),
      roll: (j) => ({ down: ['forward'], pressed: j === 0 ? ['dodge'] : [] }),
    };
    for (const [way, press] of Object.entries(ways)) {
      const out: string[] = [], held: number[] = [];
      let back = 0;
      for (let a = 0; a < 16; a++) {
        const t = start(q, deg), yaw = (a * Math.PI) / 8;
        if (intoTrap(t, deg) === null) continue;
        let far = 0;
        for (let j = 0; j < 90 && !t.p.unstuckReturns; j++) { t.sim.step(inp({ yaw, ...press(j) }), FIXED_DT); if (!t.p.unstuckReturns) far = Math.max(far, Math.hypot(t.p.pos.x - P.x, t.p.pos.z - P.z)); }
        if (far >= 1) out.push(`${(a * 22.5).toFixed(0)}`); else if (t.p.unstuckReturns) back++; else held.push(a * 22.5);
      }
      console.log(`BRIDGE ${name}: ${way}: out by 1 m in 1.5 s toward ${out.length} of 16 (${out.join(', ')} deg); held toward ${held.join(', ') || 'none'}; put back first ${back}`);
    }
  }
  console.log(`BRIDGE ${trapped} of ${CASES.length} trapped`);
  expect(trapped).toBeGreaterThanOrEqual(0); // (a measurement: the log above says what happens)
}, 900_000);
