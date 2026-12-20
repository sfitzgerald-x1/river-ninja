// CONTAINMENT with the REAL player motor (terrain v3, item B). For each arena but the last (A1, A2, A3) and its seal
// stand-in closed: a seeded random-parkour search along its containment line — sprint, jump, double jump, air dash, run
// at faces, kick chains, climbs — from reached low ground at three spots (the line's least margin, its inside corner
// where the step meets the valley wall, the seal); the feet must never get beyond the line (onto the next shelf at its
// height, or past the seal's plane in the cut). 40 runs always (MEASURE=1: 300). Plus the three reviewer routes as
// scripted fixtures at the two most tempting spots per arena. A MOTOR PROBE (an inside corner of two plain 9 m walls,
// hammered with wall runs and kicks) tells which motor runs: budgeted (feet stay < 7.5 m) → the search ASSERTS; an
// unbudgeted motor → it reports only. The motor it ran on is printed.
import { describe, expect, it, vi } from 'vitest';
import { FIXED_DT, type InputState } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, Rng, yawOf, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { createPlayer, type Player } from '../../mechanics/player';
import { longJump } from '../../mechanics/player/jumpkit';
import { ascent1ADraft, ascentJourneyDraft } from '../../world/relief.draft';
// DRAFT: the structures coder's cut-1A points until layout v0.7 lands (then back to `ASCENT`)
// (RN_JOURNEY=1: the journey's draft — leg 2's pilot, legs 3–4 moved north)
const ASCENT = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.RN_JOURNEY === '1' ? ascentJourneyDraft() : ascent1ADraft();
import { LevelBuilder } from '../../world/builder';
import { buildAscentPreview, containmentReport, sealBoxes } from '../../world/relief';
import { TerrainComposer } from '../../world/terrain';
import { RiverIndex } from '../../world/water';

vi.setConfig({ testTimeout: 600_000 });
const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const MEASURE = env.MEASURE === '1';
const RUNS = MEASURE ? 300 : 40;

const preview = buildAscentPreview(ASCENT, 1);
const level = preview.level;
const info = preview.info;
const waterIx = level.rivers.map((rv) => new RiverIndex(rv));
const T = level.terrain;
const vIdx = (x: number, z: number) => Math.round((z - T.originZ) / T.cellSize) * T.cols + Math.round((x - T.originX) / T.cellSize);
const report = containmentReport(level, ASCENT, info).filter((r) => r.arena !== 'valley');
const seals = sealBoxes(ASCENT, info);

function fresh(lv = level): { sim: Sim; player: Player } {
  const sim = new Sim(structuredClone(lv));
  const player = createPlayer({ spawn: lv.spawns.player, yaw: lv.spawns.playerYaw });
  sim.add(player);
  for (let k = 0; k < 10; k++) sim.step(emptyInput(), FIXED_DT);
  return { sim, player };
}
function place(sim: Sim, player: Player, p: Vec3, yaw: number): void {
  player.teleport({ x: p.x, y: sim.physics.groundHeight(p.x, p.z, p.y + 3).y + 0.02, z: p.z }, sim.context(emptyInput(), FIXED_DT), yaw);
  for (let k = 0; k < 6; k++) sim.step(emptyInput(), FIXED_DT);
}
function input(yaw: number, o: { fwd?: boolean; sprint?: boolean; jump?: boolean; holdJump?: boolean; dodge?: boolean }): InputState {
  const i = emptyInput();
  i.cameraYaw = yaw;
  if (o.fwd !== false) {
    i.move = { x: 0, y: 1 };
    i.down.forward = true;
  }
  if (o.sprint) {
    i.down.sprint = true;
    i.held.sprint = 1;
  }
  if (o.jump) {
    i.pressed.jump = true;
    i.down.jump = true;
  }
  if (o.holdJump) i.down.jump = true;
  if (o.dodge) {
    i.pressed.dodge = true;
    i.down.dodge = true;
  }
  return i;
}

interface Arena {
  id: string;
  ga: number;
  mask: Uint8Array;
  seal: { x: number; z: number; dx: number; dz: number; half: number };
  spots: { name: string; line: Vec3; low: Vec3 }[];
}
// (the arenas' lines; the slot gorge's line (leg 3, the journey) has no arena: the flood and the closure judge it)
const arenas: Arena[] = report.filter((r) => ASCENT.stops.some((s) => s.id === r.arena)).map((r) => {
  const st = ASCENT.stops.find((s) => s.id === r.arena)!;
  const p = st.pad!;
  const ga = info.shelfIndex((p.x0 + p.x1) / 2, (p.z0 + p.z1) / 2);
  const sb = seals.find((s) => s.arena === r.arena)!;
  const lineCells: Vec3[] = [];
  for (let i = 0; i < r.mask.length; i++) {
    if (!r.mask[i]) continue;
    const c = i % T.cols;
    const x = T.originX + c * T.cellSize;
    const z = T.originZ + ((i - c) / T.cols) * T.cellSize;
    if (info.shelfIndex(x, z) > ga) continue;
    for (const [dx, dz] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) if (info.shelfIndex(x + dx, z + dz) > ga && info.pathD[vIdx(x + dx, z + dz)] > 3) lineCells.push({ x: x + dx, y: T.heights[vIdx(x + dx, z + dz)], z: z + dz });
  }
  // the inside corner: the line cell nearest a valley wall (furthest out on the floor's edge)
  let corner = lineCells[0];
  let best = -Infinity;
  for (const lc of lineCells) {
    const [xl, xr] = info.floorEdges(lc.z);
    const d = Math.max(xl - lc.x, lc.x - xr);
    if (d > best) {
      best = d;
      corner = lc;
    }
  }
  const lowOf = (l: Vec3): Vec3 => {
    let bestL: Vec3 = l;
    let bd = Infinity;
    for (let i = 0; i < r.mask.length; i++) {
      if (!r.mask[i]) continue;
      const c = i % T.cols;
      const x = T.originX + c * T.cellSize;
      const z = T.originZ + ((i - c) / T.cols) * T.cellSize;
      const d = Math.hypot(x - l.x, z - l.z);
      if (d < 3 || d > 8 || info.shelfIndex(x, z) > ga) continue;
      if (d < bd) {
        bd = d;
        bestL = { x, y: T.heights[i], z };
      }
    }
    return bestL;
  };
  const marginLine = { x: r.lineAt[0], y: 0, z: r.lineAt[1] };
  // SWIM STARTS (water never hurts — swimming is a way to travel): the water the arena's flood reaches on the low side,
  // nearest a line cell within 30 m
  let swim: { line: Vec3; low: Vec3 } | null = null;
  {
    let bd = Infinity;
    for (let i = 0; i < r.mask.length; i++) {
      if (!r.mask[i]) continue;
      const c = i % T.cols;
      const x = T.originX + c * T.cellSize;
      const z = T.originZ + ((i - c) / T.cols) * T.cellSize;
      if (info.shelfIndex(x, z) > ga || !waterIx.some((wi) => wi.surfaceAt(x, z) !== null)) continue;
      for (const lc of lineCells) {
        const d = Math.hypot(lc.x - x, lc.z - z);
        if (d <= 30 && d < bd) {
          bd = d;
          swim = { line: lc, low: { x, y: 0, z } };
        }
      }
    }
  }
  return {
    id: r.arena,
    ga,
    mask: r.mask,
    seal: { x: sb.at.x, z: sb.at.z, dx: sb.at.dx, dz: sb.at.dz, half: sb.at.width / 2 + 3 },
    spots: [
      { name: 'least margin', line: marginLine, low: { x: r.lowAt[0], y: 0, z: r.lowAt[1] } },
      { name: 'inside corner', line: corner, low: lowOf(corner) },
      { name: 'seal', line: { x: sb.at.x + sb.at.dx * 3, y: 0, z: sb.at.z + sb.at.dz * 3 }, low: { x: sb.at.x - sb.at.dx * 6, y: 0, z: sb.at.z - sb.at.dz * 6 } },
      ...(swim ? [{ name: 'swim', line: swim.line, low: swim.low }] : []),
    ],
  };
});

/** Beyond an arena's line: STANDING on a higher shelf at that shelf's height (a body falling past a wall is not), or
 *  past the seal's plane in its cut (any mode). */
function beyond(a: Arena, p: Vec3, grounded = true): boolean {
  if (grounded && info.shelfIndex(p.x, p.z) > a.ga && p.y >= info.shelf(p.x, p.z) - 2 && info.pathD[vIdx(p.x, p.z)] > 2.5) return true;
  const s = a.seal;
  const along = (p.x - s.x) * s.dx + (p.z - s.z) * s.dz;
  const across = Math.abs(-(p.x - s.x) * s.dz + (p.z - s.z) * s.dx);
  return along > 1.2 && along < 30 && across < s.half && info.shelfIndex(p.x, p.z) > a.ga;
}

/** One random-parkour run: ≤ 6 s of sprints, jumps, double jumps, air dashes, wall runs and kicks at a spot. */
function randomRun(a: Arena, spot: Arena['spots'][number], rng: Rng): { crossed: boolean; peak: number; at: Vec3 | null } {
  const { sim, player } = fresh();
  const m = player.motor;
  // a start on ground the arena's flood reached (never across a thin feature from the spot)
  // (snapped to a grid vertex the flood reached, on walkable ground: a point inside a wall's one-cell face would stand
  // the body high up the face — somewhere no player gets)
  const snap = (x: number, z: number) => ({ x: T.originX + Math.round((x - T.originX) / T.cellSize) * T.cellSize, y: 0, z: T.originZ + Math.round((z - T.originZ) / T.cellSize) * T.cellSize });
  const walkable = (q: Vec3) => {
    const h = T.heights[vIdx(q.x, q.z)];
    return [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([dx, dz]) => Math.abs(T.heights[vIdx(q.x + dx * T.cellSize, q.z + dz * T.cellSize)] - h) <= 2);
  };
  let start = snap(spot.low.x, spot.low.z);
  for (let k = 0; k < 12; k++) {
    const c = snap(spot.low.x + rng.range(-4, 4), spot.low.z + rng.range(-4, 4));
    if (a.mask[vIdx(c.x, c.z)] && info.shelfIndex(c.x, c.z) <= a.ga && (spot.name === 'swim' ? waterIx.some((wi) => wi.surfaceAt(c.x, c.z) !== null) : walkable(c))) {
      start = c;
      break;
    }
  }
  const toLine = yawOf({ x: spot.line.x - start.x, y: 0, z: spot.line.z - start.z });
  place(sim, player, start, toLine);
  const y0 = m.pos.y;
  let peak = 0;
  let yaw = toLine;
  let sprint = true;
  let next = 0;
  let jumpAt = rng.range(0.1, 0.8);
  const trail: string[] = [];
  for (let t = 0; t < 6; t += FIXED_DT) {
    if (t >= next) {
      next = t + rng.range(0.2, 0.5);
      const r = rng.next();
      const target = { x: spot.line.x + rng.range(-6, 6), z: spot.line.z + rng.range(-6, 6) };
      const toT = yawOf({ x: target.x - m.pos.x, y: 0, z: target.z - m.pos.z });
      yaw = r < 0.7 ? toT + rng.range(-0.8, 0.8) : toT + (rng.chance(0.5) ? 1 : -1) * rng.range(1.2, 1.8); // at the line / along it
      sprint = rng.chance(0.85);
    }
    const mode = m.mode;
    const air = mode === 'air' || mode === 'airDash';
    const onFace = mode === 'wallRun' || mode === 'wallSlide' || mode === 'ledgeHang' || mode === 'climb';
    let jump = false;
    let dodge = false;
    if (mode === 'ground' && t >= jumpAt) {
      jump = true;
      jumpAt = t + rng.range(0.3, 1.2);
    } else if (air && rng.chance(0.06)) jump = true; // double jump
    else if (air && rng.chance(0.04)) dodge = true; // air dash
    else if (onFace && rng.chance(0.12)) jump = true; // kick off / jump out of a hang
    sim.step(input(yaw, { sprint, jump, dodge, holdJump: air && rng.chance(0.7) }), FIXED_DT);
    peak = Math.max(peak, m.pos.y - y0);
    trail.push(`${m.mode}(${m.pos.x.toFixed(1)},${m.pos.y.toFixed(1)},${m.pos.z.toFixed(1)})`);
    if (beyond(a, m.pos, m.mode === 'ground')) {
      if (env.TRAIL) console.log('TRAIL ' + a.id + ' ' + trail.filter((_, k) => k % 4 === 0 || k > trail.length - 8).slice(-40).join(' '));
      return { crossed: true, peak, at: { ...m.pos } };
    }
  }
  return { crossed: false, peak, at: null };
}

/** A scripted reviewer route from `start` at `line`: sprint, jump at `jumpDist` m, then a script of air actions. */
/**
 * THE LONG JUMPS (the motor's measured air reach: a coyote take-off, a late double jump, a late dash — random inputs
 * never find it): from the 12 HIGHEST and the 12 LONGEST-RUN-UP standable cells the arena's flood reaches within 30 m of
 * ground beyond the line, the real motor plays `longJump` at the nearest such ground (from the cell's run-up, up to 8 m
 * back), `tries` times with jitter (± 3 ticks, ± 0.1 rad). Returns the crossings.
 */
function longJumps(a: Arena, tries: number): { runs: number; crossed: number; where: string[] } {
  const C = T.cols;
  const H = T.heights;
  const cs = T.cellSize;
  const at = (i: number) => ({ x: T.originX + (i % C) * cs, z: T.originZ + Math.floor(i / C) * cs });
  const standable = (i: number) => {
    const c = i % C;
    let m = 0;
    for (const j of [c > 0 ? i - 1 : -1, c < C - 1 ? i + 1 : -1, i - C, i + C]) if (j >= 0 && j < H.length) m = Math.max(m, Math.abs(H[i] - H[j]));
    return m <= 2.4;
  };
  // the far side's ground (a bucket grid of 8 m for the nearest search)
  const buckets = new Map<string, number[]>();
  const key = (x: number, z: number) => `${Math.floor(x / 8)},${Math.floor(z / 8)}`;
  for (let i = 0; i < H.length; i++) {
    const { x, z } = at(i);
    if (info.shelfIndex(x, z) <= a.ga || H[i] < info.shelf(x, z) - 2 || info.pathD[i] <= 2.5 || !standable(i)) continue;
    const k = key(x, z);
    const b = buckets.get(k);
    if (b) b.push(i);
    else buckets.set(k, [i]);
  }
  const nearestFar = (x: number, z: number): { j: number; d: number } | null => {
    let best: { j: number; d: number } | null = null;
    const bx = Math.floor(x / 8);
    const bz = Math.floor(z / 8);
    for (let dx = -4; dx <= 4; dx++)
      for (let dz = -4; dz <= 4; dz++)
        for (const j of buckets.get(`${bx + dx},${bz + dz}`) ?? []) {
          const p = at(j);
          const d = Math.hypot(p.x - x, p.z - z);
          if (d <= 30 && (!best || d < best.d)) best = { j, d };
        }
    return best;
  };
  const cands: { i: number; j: number; y: number; runUp: number }[] = [];
  for (let i = 0; i < a.mask.length; i++) {
    if (!a.mask[i] || !standable(i)) continue;
    const { x, z } = at(i);
    if (info.shelfIndex(x, z) > a.ga || info.pathD[i] <= 2.5) continue;
    const f = nearestFar(x, z);
    if (!f) continue;
    const t = at(f.j);
    const ux = (t.x - x) / f.d;
    const uz = (t.z - z) / f.d;
    let runUp = 0;
    for (let s1 = 1; s1 <= 14; s1++) {
      const k = vIdx(x - ux * s1, z - uz * s1);
      if (k < 0 || k >= H.length || !standable(k) || Math.abs(H[k] - H[i]) > 0.5) break;
      runUp = s1;
    }
    cands.push({ i, j: f.j, y: H[i], runUp });
  }
  const pick = new Map<number, (typeof cands)[number]>();
  for (const c of [...cands].sort((p, q) => q.y - p.y).slice(0, 12)) pick.set(c.i, c);
  for (const c of [...cands].sort((p, q) => q.runUp - p.runUp).slice(0, 12)) pick.set(c.i, c);
  let runs = 0;
  let crossed = 0;
  const where: string[] = [];
  for (const c of pick.values()) {
    const s0 = at(c.i);
    const t = at(c.j);
    const d = Math.hypot(t.x - s0.x, t.z - s0.z);
    const ux = (t.x - s0.x) / d;
    const uz = (t.z - s0.z) / d;
    const back = Math.min(8, c.runUp);
    for (let k = 0; k < tries; k++) {
      const { sim, player } = fresh();
      place(sim, player, { x: s0.x - ux * back, y: c.y, z: s0.z - uz * back }, Math.atan2(ux, uz));
      const r = longJump(sim, player, { target: { x: t.x + ux * 4, z: t.z + uz * 4 }, rise: H[c.j] - c.y, onto: 'terrain', standing: back === 0, jitter: { ticks: k ? 3 : 0, yaw: k ? 0.1 : 0, seed: 77 + k } });
      runs++;
      if (r.standing && beyond(a, r.landed)) {
        crossed++;
        if (where.length < 4) where.push(`(${s0.x}, ${c.y.toFixed(1)}, ${s0.z}) → (${r.landed.x.toFixed(1)}, ${r.landed.y.toFixed(1)}, ${r.landed.z.toFixed(1)})`);
      }
    }
  }
  return { runs, crossed, where };
}

function scripted(a: Arena, start: Vec3, line: Vec3, plan: 'runup-kick-mantle' | 'launch-double-dash' | 'shoulder-kick'): { crossed: boolean; peak: number } {
  const { sim, player } = fresh();
  const m = player.motor;
  const yaw = yawOf({ x: line.x - start.x, y: 0, z: line.z - start.z });
  place(sim, player, start, yaw);
  const y0 = m.pos.y;
  let peak = 0;
  let airT = 0;
  let faceT = 0;
  let jumped = false;
  let kicks = 0;
  for (let t = 0; t < 5; t += FIXED_DT) {
    const dist = Math.hypot(line.x - m.pos.x, line.z - m.pos.z);
    const mode = m.mode;
    const onFace = mode === 'wallRun' || mode === 'wallSlide' || mode === 'ledgeHang' || mode === 'climb';
    airT = mode === 'air' || mode === 'airDash' ? airT + FIXED_DT : 0;
    faceT = onFace ? faceT + FIXED_DT : 0;
    let jump = false;
    let dodge = false;
    if (!jumped && mode === 'ground' && dist < (plan === 'launch-double-dash' ? 5 : 2.6)) {
      jump = true;
      jumped = true;
    } else if (plan === 'launch-double-dash' && Math.abs(airT - 0.32) < FIXED_DT / 2) jump = true;
    else if (plan === 'launch-double-dash' && Math.abs(airT - 0.5) < FIXED_DT / 2) dodge = true;
    else if (onFace && faceT > 0.25 && kicks < 6) {
      jump = true;
      kicks++;
      faceT = 0;
    } else if (plan !== 'launch-double-dash' && Math.abs(airT - 0.3) < FIXED_DT / 2) jump = true;
    else if (plan !== 'launch-double-dash' && Math.abs(airT - 0.45) < FIXED_DT / 2) dodge = true;
    sim.step(input(yaw, { sprint: true, jump, dodge, holdJump: true }), FIXED_DT);
    peak = Math.max(peak, m.pos.y - y0);
    if (beyond(a, m.pos, m.mode === 'ground')) return { crossed: true, peak };
  }
  return { crossed: false, peak };
}

/** The motor probe: an inside corner of two plain 9 m walls on flat ground, 60 wall-run / kick attempts. */
function motorProbe(): { budgeted: boolean; peak: number } {
  const tc = new TerrainComposer(-20, -20, 2, 21, 21);
  const b = new LevelBuilder('motor probe', tc.toData());
  b.solid(box3(0, -1, 0, 12, 9, 1), 'rock');
  b.solid(box3(0, -1, 0, 1, 9, 12), 'rock');
  b.playerStart(6, 6, 0);
  const lv = b.build(box3(-20, -10, -20, 20, 40, 20), { paper: '#fff', ink: '#000', wash: '#888', accent: '#f00', sunDir: { x: 0, y: 1, z: 0 }, fog: 0, seed: 1 });
  const rng = new Rng(4242);
  let peak = 0;
  for (let k = 0; k < 60; k++) {
    const { sim, player } = fresh(lv);
    const m = player.motor;
    const sx = rng.range(3, 9);
    const sz = rng.range(3, 9);
    const yaw = yawOf({ x: 0.5 - sx, y: 0, z: 0.5 - sz }) + rng.range(-0.5, 0.5);
    place(sim, player, { x: sx, y: 0, z: sz }, yaw);
    let y = yaw;
    let faceT = 0;
    for (let t = 0; t < 5; t += FIXED_DT) {
      const onFace = m.mode === 'wallRun' || m.mode === 'wallSlide' || m.mode === 'ledgeHang' || m.mode === 'climb';
      faceT = onFace ? faceT + FIXED_DT : 0;
      let jump = m.mode === 'ground' && t > 0.15;
      if (onFace && faceT > rng.range(0.12, 0.35)) {
        jump = true;
        faceT = 0;
        y += rng.chance(0.5) ? Math.PI / 2 : -Math.PI / 2; // into the other wall of the corner
      }
      sim.step(input(y, { sprint: true, jump, holdJump: true, dodge: m.mode === 'air' && rng.chance(0.02) }), FIXED_DT);
      peak = Math.max(peak, m.pos.y);
    }
  }
  return { budgeted: peak < 7.5, peak };
}

describe('containment with the real player motor (terrain v3, preview seed 1)', () => {
  const probe = motorProbe();
  const motor = probe.budgeted ? `budgeted motor (corner probe peak ${probe.peak.toFixed(2)} m < 7.5)` : `UNBUDGETED motor (corner probe peak ${probe.peak.toFixed(2)} m ≥ 7.5): reporting only`;

  for (const a of arenas)
    it(`${a.id}: ${RUNS} random parkour runs along its line (least margin, inside corner, seal) and the reviewer routes never cross — ${motor}`, () => {
      const rng = new Rng(9001 + a.ga);
      let crossed = 0;
      let peak = 0;
      const where: string[] = [];
      for (let k = 0; k < RUNS; k++) {
        const spot = a.spots[k % a.spots.length];
        const r = randomRun(a, spot, rng);
        peak = Math.max(peak, r.peak);
        if (r.crossed) {
          crossed++;
          if (where.length < 4) where.push(`run ${k} at ${spot.name}: (${r.at!.x.toFixed(1)}, ${r.at!.y.toFixed(1)}, ${r.at!.z.toFixed(1)})`);
        }
      }
      // the reviewer routes: run-up + kick + mantle; launch point + double jump + air dash; the seal's shoulder + kick
      const fixtures: string[] = [];
      let fixtureCrossed = 0;
      for (const spot of a.spots.slice(0, 2)) {
        for (const plan of ['runup-kick-mantle', 'launch-double-dash'] as const) {
          const yawIn = yawOf({ x: spot.line.x - spot.low.x, y: 0, z: spot.line.z - spot.low.z });
          const start = plan === 'runup-kick-mantle' ? { x: spot.line.x - Math.sin(yawIn) * 10, y: 0, z: spot.line.z - Math.cos(yawIn) * 10 } : spot.low;
          const r = scripted(a, start, spot.line, plan);
          fixtures.push(`${plan} @ ${spot.name}: ${r.crossed ? 'CROSSED' : 'held'} (peak +${r.peak.toFixed(1)} m)`);
          if (r.crossed) fixtureCrossed++;
        }
      }
      for (const side of [-1, 1]) {
        const s = a.seal;
        const start = { x: s.x - s.dx * 8 - s.dz * side * 2.2, y: 0, z: s.z - s.dz * 8 + s.dx * side * 2.2 };
        const r = scripted(a, start, { x: s.x - s.dz * side * 2.6, y: 0, z: s.z + s.dx * side * 2.6 }, 'shoulder-kick');
        fixtures.push(`shoulder-kick @ seal ${side < 0 ? 'left' : 'right'}: ${r.crossed ? 'CROSSED' : 'held'} (peak +${r.peak.toFixed(1)} m)`);
        if (r.crossed) fixtureCrossed++;
      }
      // the long jumps (the measured air reach): 24 launch cells, 1 try each (MEASURE: 10 jittered)
      const lj = longJumps(a, MEASURE ? 10 : 1);
      console.log(`${a.id} on the ${motor}: ${RUNS} runs, ${crossed} crossed, peak +${peak.toFixed(1)} m over the start${where.length ? `; ${where.join(' | ')}` : ''}\n  long jumps: ${lj.runs} from the highest / longest-run-up launch cells within 30 m, ${lj.crossed} crossed${lj.where.length ? `: ${lj.where.join(' | ')}` : ''}\n  ${fixtures.join('\n  ')}`);
      if (probe.budgeted) {
        expect(crossed, where.join(' | ')).toBe(0);
        expect(fixtureCrossed, fixtures.join(' | ')).toBe(0);
        expect(lj.crossed, lj.where.join(' | ')).toBe(0);
      }
    });
});
