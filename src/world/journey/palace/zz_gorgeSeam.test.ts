// PROBE ONLY: how high and how wide must the slot gorge's fill be, so that a player pushing towards the hill on a run-rock stops at its face instead of
// walking on to it and being shed for as long as he pushes (the Movement Audit: 25 of 41 headings at (57.9, 86.5, 915.3))? The first variant is today's.
import { expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { buildJourney } from '../../ascent/journey';
import { capDrops, realPlayer } from '../../realTries.testkit';
import { capExitProblems, slideTopProblems } from '../../slideTop';
import { GORGE_FILL, gorgeRocks } from './gorgeFill';
import { PALACE_STAGES } from './palace';

const alone = (L: Level): Level => ({ ...L, spawns: { ...L.spawns, enemies: [] }, checkpoints: [], barredGates: [] });
type P3 = { x: number; y: number; z: number };
const show = (q: P3) => `(${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`;

/** One player for many tries. HELD: a second without moving 3 cm and without ground, water or an edge in his hands; or the game had to free him. */
function tries(L: Level) {
  const sim = new Sim(alone(L)), { p } = realPlayer(sim), held: string[] = [];
  let freed = 0, n = 0;
  sim.events.on('playerReturned', () => void freed++);
  const go = (what: string, start: P3, vel: P3, input: (k: number) => { yaw: number; walk: boolean; jump?: boolean; hold?: boolean; dash?: boolean }, ticks: number) => {
    // (on the upper ward's floor first: there he last stood)
    p.respawn({ x: 40, y: 78, z: 940 }, sim.context(emptyInput(), FIXED_DT));
    for (let i = 0; i < 20; i++) sim.step(emptyInput(), FIXED_DT);
    Object.assign(p.pos, start);
    Object.assign(p.vel, vel);
    const was = freed;
    let spot = { ...p.pos }, still = 0;
    n++;
    for (let k = 0; k < ticks; k++) {
      const { yaw, walk, jump, hold, dash } = input(k), i = { ...emptyInput(), cameraYaw: yaw } as ReturnType<typeof emptyInput>;
      if (walk) (i.move = { x: 0, y: 1 }), (i.down = { ...i.down, forward: true, sprint: hold !== undefined, jump: !!hold });
      i.pressed = { ...i.pressed, jump: !!jump, dodge: !!dash };
      sim.step(i, FIXED_DT);
      const m = Math.hypot(p.pos.x - spot.x, p.pos.y - spot.y, p.pos.z - spot.z) >= 0.03;
      const loose = !p.body.grounded && p.body.mode !== 'swim' && p.body.mode !== 'ledgeHang';
      if (m || !loose) (still = 0), (spot = { ...p.pos }); else still++;
      if (still >= 60 || freed > was) { held.push(`${what}, from ${show(start)}: ${freed > was ? 'the game freed him' : 'held'} at ${show(spot)}`); return; }
    }
  };
  return { go, held, count: () => n };
}


/** the last 3 s: never more than 1.5 m apart on any axis, off the ground in a tenth of the ticks or more, ground and air changing 6 times or more (the Movement Audit's) */
const shakes = (all: { q: P3; g: boolean }[]): boolean => {
  const w = all.slice(-180), wide = Math.max(...(['x', 'y', 'z'] as const).map((a) => Math.max(...w.map((o) => o.q[a])) - Math.min(...w.map((o) => o.q[a]))));
  let flips = 0;
  for (let i = 1; i < w.length; i++) if (w[i].g !== w[i - 1].g) flips++;
  return wide < 1.5 && w.filter((o) => !o.g).length >= 18 && flips >= 6;
};
it('the fill, in several heights and widths', { timeout: 7_200_000 }, () => {
  let control = 0;
  const was = { up: GORGE_FILL.up, wide: GORGE_FILL.wide };
  try {
    for (const [up, wide] of [[0, 1.5], [-0.3, 1.5], [0.5, 1.5], [0.5, 1.7], [0.6, 1.5], [0.6, 1.8], [0.9, 1.8]]) {
      Object.assign(GORGE_FILL, { up, wide });
      Object.assign(PALACE_STAGES, { outerWall: false });
      let L: Level;
      try { L = buildJourney(1); } finally { Object.assign(PALACE_STAGES, { outerWall: true }); }
      const name = `up ${up}, wide ${wide}`, ph = new PhysicsWorld(L), [W, E] = gorgeRocks(L)!.map((s) => s.box), fills = L.solids.filter((s) => s.tag === GORGE_FILL.tag);
      // 1. pushing one way for 6 s from the rocks
      const sim = new Sim(alone(L)), { p } = realPlayer(sim);
      let n = 0, bad = 0; const at = new Map<string, number>(), dirs = new Set<number>();
      for (const [side, R] of [['west', W], ['east', E]] as const) for (const z of [R.min.z + 1, R.min.z + 5, 890, 900, 908, 912, 914, 915.5]) for (let deg = 0; deg < 360; deg += 10) for (const sprint of [false, true]) {
        p.respawn({ x: (R.min.x + R.max.x) / 2, y: R.max.y + 0.02, z }, sim.context(emptyInput(), FIXED_DT));
        for (let i = 0; i < 4; i++) sim.step(emptyInput(), FIXED_DT);
        const log: { q: P3; g: boolean }[] = [];
        for (let k = 0; k < 360; k++) {
          const i = { ...emptyInput(), cameraYaw: (deg * Math.PI) / 180 } as ReturnType<typeof emptyInput>;
          (i.move = { x: 0, y: 1 }), (i.down = { ...i.down, forward: true, sprint });
          sim.step(i, FIXED_DT);
          log.push({ q: { ...p.pos }, g: p.body.grounded });
        }
        n++;
        if (shakes(log)) { bad++; dirs.add(deg); const s = `${side} ${show(p.pos)}`; at.set(s, (at.get(s) ?? 0) + 1); }
      }
      if (!up) control = bad;
      console.log(`SEAM ${name}: pushing one way for 6 s: ${bad} of ${n} shake on the spot; headings ${[...dirs].sort((a, b) => a - b).join(' ') || '-'}; ${[...at].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([s, m]) => `${m} x ${s}`).join(', ')}`);
      // 2. held: falls on to the fill and behind it, and over the rim
      const t = tries(L);
      for (const [side, R, face, d] of [['west', W, W.min.x, -1], ['east', E, E.max.x, 1]] as const) for (let z = R.min.z + 0.25; z < R.max.z; z += 1) {
        const hill = side === 'west' || z > GORGE_FILL.eastFrom;
        for (const off of [0.2, 0.7, 1.1, 1.4, 1.6, 1.8, 2.0, 2.2]) for (const v of [0, 5, -5]) {
          const x = face + d * off, y = Math.max(R.max.y, ...[-0.35, 0, 0.35].map((a) => ph.groundHeight(x + a, z, 100).y)) + 1.2;
          if (hill || off < 1) t.go(`fall ${side}, ${off} m out`, { x, y, z }, { x: d * v, y: 0, z: 0 }, () => ({ yaw: 0, walk: false }), 300);
        }
      }
      console.log(`SEAM ${name}: falls: ${t.held.length} of ${t.count()} held; ${t.held.slice(0, 4).join(' | ')}`);
      // 3. footholds on it
      const sim2 = new Sim(alone(L)), { p: p2 } = realPlayer(sim2), top = E.max.y + up;
      const on = (q: P3) => q.y > top - 0.5 && q.y < top + 0.3 && (q.x < W.min.x - 0.36 || q.x > E.max.x + 0.36)
        && fills.some(({ box: b }) => q.x > b.min.x - 0.35 && q.x < b.max.x + 0.35 && q.z > b.min.z - 0.35 && q.z < b.max.z + 0.35);
      const buried = (q: P3) => [-0.35, 0, 0.35].some((c) => [-0.35, 0, 0.35].some((e) => ph.terrainHeight(q.x + c, q.z + e) > q.y + 0.4));
      const r = capDrops(sim2, p2, fills.slice(0, 2).map((s) => s.box), 13, on, { grid: 1, skip: buried });
      console.log(`SEAM ${name}: drops ${r.drops}, touched ${r.touched}, returns ${r.pieces.map((q) => q.returns).join('/')}, faults ${r.faults.length}: ${r.faults.slice(0, 4).join(' | ')}`);
      // 4. how the hill meets its outer edge, and the rules
      const gapAt = (s: (typeof fills)[number], d: number) => { let low = Infinity, n0 = 0, m = 0; const x = d < 0 ? s.box.min.x : s.box.max.x; for (let z = s.box.min.z + 0.5; z < s.box.max.z - 1.75; z += 0.25) { const h = ph.terrainHeight(x, z) - s.box.max.y; low = Math.min(low, h); m++; if (h < 0) n0++; } return `${low.toFixed(2)} m at the lowest, ${n0} of ${m} places below its top`; };
      console.log(`SEAM ${name}: the hill at its outer edge against its top: west ${gapAt(fills[0], -1)}; east ${gapAt(fills[1], 1)}; rules: ${[...slideTopProblems(L), ...capExitProblems(L, ph)].slice(0, 4).join(' | ') || 'clean'}`);
    }
  } finally { Object.assign(GORGE_FILL, was); }
  expect(control, 'the control: on today’s fill he shakes').toBeGreaterThan(0);
});
