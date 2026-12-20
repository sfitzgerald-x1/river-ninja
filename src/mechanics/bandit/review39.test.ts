// THE TABLE TEST (the lead, after the reviewer's south-west nook: a detour's goal is an ATTACK POSITION, not the
// player). On his REAL arena-1 fort: the player standing still at every standable cell of a grid over his court, the
// hall and its nooks, behind each wall of the U, the palisade's inner feet, and east of it the gate passage and the bank
// lips within 6 m; the King started from four spots. For every (cell, start) INSIDE THE COURT (the fort record's courtyard): within 20 s (the lead's bound; a stall detour begins
// only after his stall count, as on main) he has STARTED A STRIKE
// WITH A CLEAR LANE at its tell, or he is in his walled-off hold (no attack position he can walk to: listed — each is a
// place he cannot answer). The cells outside the court are run and listed, not failed. Default form: a 4.5 m grid, two starts; REVIEW39=full: a 1.5 m grid, four starts.
import { describe, expect, it, vi } from 'vitest';
import type { Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { distXZ } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { buildAscent } from '../../world/ascent';
import { KING_H } from './king';
import { at, setupReal } from './kingkit';

vi.setConfig({ testTimeout: 3_600_000 });
/** s: the lead's bound (a stall detour only begins after his stall count, as on main) */
const BOUND = 20;
const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
const FULL = env.REVIEW39 === 'full';

const lv0 = buildAscent(1);
const fort = lv0.forts.find((f) => f.bossSpawnId === 900)!;
const C = { x: (fort.courtyard.min.x + fort.courtyard.max.x) / 2, z: (fort.courtyard.min.z + fort.courtyard.max.z) / 2 };
const half = { x: (fort.courtyard.max.x - fort.courtyard.min.x) / 2, z: (fort.courtyard.max.z - fort.courtyard.min.z) / 2 };
const floorY = fort.courtyard.min.y + 0.5;
const phys0 = new PhysicsWorld(lv0);
const ksp0 = lv0.spawns.enemies.find((e) => e.id === 900)!;
/** A spot the player's body stands on (court-relative x / z), at court-floor height give or take (bank lips below). */
function playerSpot(x: number, z: number) {
  const wx = C.x + x;
  const wz = C.z + z;
  const g = phys0.groundHeight(wx, wz, floorY + 1.7);
  if (!Number.isFinite(g.y) || g.y > floorY + 1.6 || g.y < floorY - 3.5) return null;
  const free = phys0.isFree({ min: { x: wx - 0.37, y: g.y + 0.05, z: wz - 0.37 }, max: { x: wx + 0.37, y: g.y + 1.75, z: wz + 0.37 } });
  return free ? at(wx, g.y + 0.01, wz) : null;
}
const STARTS: [string, { x: number; z: number }][] = [
  ['inside the U', { x: -7.9, z: -4.14 }],
  ["the court's centre", { x: 0, z: 0 }],
  ['the gate', { x: 12.5, z: -5 }],
  ['the north-east stair', { x: 10.5, z: 11 }],
];

/** One (cell, start): the King engaged, the player standing still (kept alive) up to 12 s. */
function trial(level: Level, k0: ReturnType<typeof at>, p0: ReturnType<typeof at>) {
  const w = setupReal([{ ...ksp0, pos: k0, yaw: 0 }], p0, level, 0, { autoRespawn: false, check: false, henchmen: false });
  const k = w.king();
  w.step();
  k.notice(w.ctx(), w.player.pos, 'hit');
  let laned = -1;
  let walled = false;
  w.sim.events.on('enemyTelegraph', (e) => {
    if (e.enemyId !== k.id || laned >= 0) return;
    const kp = k.pos;
    const pp = w.player.pos;
    if (w.sim.physics.lineOfSight({ x: kp.x, y: kp.y + KING_H * 0.9, z: kp.z }, { x: pp.x, y: pp.y + 1.1, z: pp.z })) laned = w.sim.time;
  });
  const t0 = w.sim.time;
  let detourAt = -1;
  const states = new Map<string, number>();
  for (let i = 0; i < BOUND * 60 && laned < 0; i++) {
    w.player.health.hp = w.player.health.max;
    w.step(scriptedInput([]));
    if (k.noAttackPosition()) walled = true;
    if (detourAt < 0 && k.detouring()) detourAt = w.sim.time - t0;
    const st = k.currentState();
    states.set(st, (states.get(st) ?? 0) + 1 / 60);
  }
  const doing = [...states].sort((a, b) => b[1] - a[1]).map(([st, t]) => `${st} ${t.toFixed(1)} s`).join(', ');
  return { laned: laned >= 0 ? laned - t0 : -1, walled, end: { ...k.pos }, state: k.currentState(), detourAt, doing };
}

describe('review39: the King answers a standing player from every cell of his fort', () => {
  it(`the table (${FULL ? 'full: 1.5 m grid, four starts' : 'default: 4.5 m grid, two starts'})`, () => {
    const step = FULL ? 1.5 : 4.5;
    const starts = FULL ? STARTS : [STARTS[0], STARTS[2]];
    const cells: { x: number; z: number; p: ReturnType<typeof at>; inCourt: boolean }[] = [];
    const outside: string[] = [];
    for (let x = -half.x - 6; x <= half.x + 6 + 1e-6; x += step)
      for (let z = -half.z - 6; z <= half.z + 6 + 1e-6; z += step) {
        // his court (the hall, its nooks, behind the U's walls, the palisade's inner feet) and, east of it, the gate
        // passage and the bank lips (within his engage range); not the ground outside the other walls
        const inCourt = Math.abs(x) <= half.x && Math.abs(z) <= half.z;
        const east = x > half.x && Math.abs(z) <= half.z;
        if (!inCourt && !east) continue;
        const p = playerSpot(x, z);
        if (p) cells.push({ x, z, p, inCourt });
      }
    const fails: string[] = [];
    const walledCells = new Map<string, string[]>();
    const times: number[] = [];
    const slow: string[] = [];
    let n = 0;
    for (const [sname, s] of starts) {
      // the nearest standable spot to the named one (a fire seat or the well may stand on it)
      let k0: ReturnType<typeof at> | null = null;
      for (let r = 0; r <= 3 && !k0; r += 0.5)
        for (let i = 0; i < 8 && !k0; i++) k0 = playerSpot(s.x + Math.sin((i * Math.PI) / 4) * r, s.z + Math.cos((i * Math.PI) / 4) * r);
      expect(k0, sname).not.toBeNull();
      if (!k0) continue;
      for (const c of cells) {
        if (distXZ(c.p, k0) < 1.5) continue;
        n++;
        const r = trial(structuredClone(lv0), k0, c.p);
        const key = `(${c.x.toFixed(1)}, ${c.z.toFixed(1)})`;
        if (r.laned >= 0) times.push(r.laned);
        else if (r.walled) (walledCells.get(key) ?? walledCells.set(key, []).get(key)!).push(sname);
        else (c.inCourt ? fails : outside).push(`${key} from ${sname}: nothing laned in ${BOUND} s; he ended at (${(r.end.x - C.x).toFixed(1)}, ${(r.end.z - C.z).toFixed(1)}) in ${r.state}`);
        if (r.laned > 12) slow.push(`${key} from ${sname}: laned strike at ${r.laned.toFixed(2)} s; detour from ${r.detourAt >= 0 ? `${r.detourAt.toFixed(2)} s` : '-'}; ${r.doing}`);
      }
    }
    times.sort((a, b) => a - b);
    console.log(`[review39] ${cells.length} cells × ${starts.length} starts = ${n} trials: laned strike in ${times.length} (median ${times[Math.floor(times.length / 2)]?.toFixed(2)} s, p90 ${times[Math.floor(times.length * 0.9)]?.toFixed(2)} s, worst ${times[times.length - 1]?.toFixed(2)} s); walled off ${[...walledCells.values()].reduce((a, v) => a + v.length, 0)} at ${walledCells.size} cells; FAILED (inside the court) ${fails.length}`);
    for (const [k, v] of walledCells) console.log(`[review39]   walled off ${k} (court-relative) from ${v.join(', ')}`);
    console.log(`[review39] over 12 s: ${slow.length}`);
    for (const x of slow) console.log(`[review39]   over 12 s: ${x}`);
    // OUTSIDE his court (the gate passage and bank lip east of it) his stall rule does not run: those cells are run and
    // LISTED, not failed (the lead: the parked east-bank finding)
    console.log(`[review39] outside the court, no laned strike in ${BOUND} s: ${outside.length}`);
    for (const x of outside) console.log(`[review39]   outside: ${x}`);
    for (const f of fails) console.log(`[review39]   FAIL ${f}`);
    expect(fails).toEqual([]);
  });
});
