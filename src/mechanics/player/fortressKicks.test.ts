// THE SHOGUN FORTRESS's TWO KICK SHAPES, proven on plain-box fixtures before they are built (PLAN-fortress.md B4 / B5;
// the Mechanics Lead, a607a5e2). The real motor; 60 tries = one technique with human jitter (start ±0.5 m, angle ±5°, the
// Space on each wall contact 0.02–0.08 s after it — sloppy: 0.12–0.22 s, i.e. late by 0.1–0.2 s), with and without Phase.
//
// K2 (W2's north-west corner): the terrace's retaining wall A (long, its top = the landing, h = 4.5 m over the garden: 68 →
// 72.5, ruled) and a BUTTRESS B w = 3 m away, 6 m long, its top at the landing + 3 m (75.5 in the level); rampart 2 at 78
// set back 2.5 m from A's lip. Proven: 60 / 60 competent and sloppy, both kits (the technique: a run in at 65° to the alley, jump 1.2 m
// out, Space on each wall contact, a double jump after the second kick); nobody stands on B's top or rampart 2; a miss
// ends on the floor; nothing confines a body between the faces. (B's top at the landing + 0 or + 1.5 IS stood on: 292 and
// 10 of 480 tries; at + 0 a sloppy miss can leave him hanging on B — keep B ≥ landing + 3.)
//
// THE WATCHTOWER's way up (T1–T3): the 3.5 × 3.5 m tower, platform 6.5 m up (70 over 63.5), a 1 m parapet (71) — OPEN for
// at least 2 m, centred, on the edge over the kick pair — and a timber screen w = 3 m away, as wide as the tower, its top at
// 7.5 m (71: the parapet's height). Proven: ≥ 50 / 60 both ways and kits, nothing stands on the screen or the parapet. With
// the parapet closed on all four edges NOTHING gets up (0 / 60 in every spacing and screen height: the edge is then the
// 0.3 m parapet top at 7.5 m); a 1.5 m gap gives only 38–44 / 60; a screen at 4.5–6 m is itself stood on.
import { describe, expect, it } from 'vitest';
import type { Action, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, type Box3 } from '../../core/math';
import { flatLevel, kicksOf } from './kickkit';
import { phaseKit } from './jumpkit';
import { rig, type InputSpec } from './testkit';

const S = (id: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, material = 'stone'): Solid => ({ id, box: box3(x0, y0, z0, x1, y1, z1), material: material as Solid['material'] });
type Fix = { solids: Solid[]; w: number; zLo: number; zHi: number; landing: (x: number, y: number, z: number) => boolean; extra: Record<string, (x: number, y: number, z: number) => boolean> };
const k2 = (w: number, h: number, m: number, rb = 2.5): Fix => ({
  solids: [S(1, -w / 2 - 8, 0, -15, -w / 2, h, 21), S(2, w / 2, 0, 0, w / 2 + 2, h + m, 6), S(3, -w / 2 - 8, h, -15, -w / 2 - rb, h + 5, 21)],
  w, zLo: 0, zHi: 6, landing: (x, y) => x < -w / 2 && Math.abs(y - h) < 0.25,
  extra: { "B's top": (x, y) => x > w / 2 - 0.1 && y > h + m - 0.3, 'rampart 2 (+5)': (x, y) => y > h + 4.8 },
});
const tower = (w: number, hs: number, gap = 0): Fix => {
  const x1 = -w / 2, x0 = x1 - 3.5, h = 6.5, ph = 1, t = 0.3;
  return {
    solids: [S(1, x0, 0, 0, x1, h, 3.5), S(2, x0, h, 0, x1, h + ph, t), S(3, x0, h, 3.5 - t, x1, h + ph, 3.5), S(4, x0, h, 0, x0 + t, h + ph, 3.5), ...(gap >= 3.5 ? [] : gap > 0 ? [S(5, x1 - t, h, 0, x1, h + ph, (3.5 - gap) / 2), S(7, x1 - t, h, (3.5 + gap) / 2, x1, h + ph, 3.5)] : [S(5, x1 - t, h, 0, x1, h + ph, 3.5)]), S(6, w / 2, 0, 0, w / 2 + 0.3, hs, 3.5, 'wood')],
    w, zLo: 0, zHi: 3.5, landing: (x, y, z) => x < x1 && x > x0 && Math.abs(y - h) < 0.25 && z > 0 && z < 3.5,
    extra: { "the screen's top": (x, y) => x > w / 2 - 0.1 && y > hs - 0.3, 'the parapet top': (x, y) => y > h + ph - 0.2 },
  };
};
type Tech = { entry: 'side' | 'across'; a: number; gait: 'run' | 'sprint'; jumpAt: number; steer: 'holdA' | 'flip'; dj: boolean };
function climb(f: Fix, t: Tech, jit: { dz: number; da: number; delay: number }, phase: boolean) {
  const w = f.w; const mid = (f.zLo + f.zHi) / 2;
  const a = ((t.a + jit.da) * Math.PI) / 180; // angle between the run and the alley's axis (side) / the normal (across)
  let start: { x: number; z: number }, yawA: number;
  if (t.entry === 'side') { const dx = w - 0.86; const dz = dx / Math.tan(Math.max(a, 0.25)); start = { x: w / 2 - 0.5, z: mid - dz + jit.dz }; yawA = Math.atan2(-Math.sin(a), Math.cos(a)); }
  else { start = { x: w / 2 - 0.45, z: mid + jit.dz }; yawA = -Math.PI / 2 + a * 0.5; }
  const r = rig({ x: start.x, y: 0, z: start.z }, { yaw: yawA, level: flatLevel(f.solids), ...(phase ? { combat: phaseKit() } : {}) });
  let yaw = yawA; const yawB = Math.PI - yawA; // mirror across the alley's axis
  let jumped = false, contactT = -1, djDone = false, phDone = false, landed = false, lastKicks = 0; const hit: Record<string, boolean> = {};
  for (let i = 0; i < 420; i++) {
    const m = r.p.motor; const time = i / 60; const onWall = m.mode === 'wallRun' || m.mode === 'wallSlide';
    const base: InputSpec = { down: t.gait === 'sprint' ? ['forward', 'sprint'] : ['forward'], yaw };
    const J = (press: boolean): InputSpec => ({ ...base, down: [...(base.down ?? []), 'jump'], pressed: press ? ['jump'] : [] });
    let spec: InputSpec = base;
    if (!jumped && m.grounded && (r.p.pos.x <= -w / 2 + 0.36 + t.jumpAt * (t.entry === 'side' ? Math.sin(a) : 1) || i > 90)) { spec = J(true); jumped = true; }
    else if (jumped) {
      const touching = onWall || (m.mode === 'air' && Math.abs(r.p.pos.x) >= w / 2 - 0.42);
      if (touching && contactT < 0) contactT = time; if (!touching) contactT = -1;
      if (touching && contactT >= 0 && time - contactT >= jit.delay && r.p.body.kickCount < 4) { spec = J(true); contactT = 1e9; }
      else if (m.mode === 'ledgeHang') spec = J(true);
      else if (t.dj && !djDone && m.mode === 'air' && kicksOf(r) >= 2 && r.p.vel.y < 0.5) { spec = J(true); djDone = true; }
      else if (phase && !phDone && m.mode === 'air' && kicksOf(r) >= 2 && r.p.vel.y < 0.3) { spec = { ...base, pressed: ['ability3'] }; phDone = true; }
      else if (m.mode === 'air' && r.p.vel.y > 0) spec = J(false);
    }
    r.step(spec);
    const k = kicksOf(r);
    if (t.steer === 'flip' && k > lastKicks) yaw = r.p.pos.x < 0 ? yawB : yawA; // aim at the OTHER wall after each kick…
    if (t.steer === 'flip' && k >= 2 && r.p.vel.y < 1 && r.p.pos.x > 0) yaw = yawA; // …and at A (the landing) for the finish
    lastKicks = k;
    const p = r.p.pos;
    if (r.p.motor.grounded) { if (f.landing(p.x, p.y, p.z)) landed = true; for (const [kk, fn] of Object.entries(f.extra)) if (fn(p.x, p.y, p.z)) hit[kk] = true; }
    if (landed) break;
    if (jumped && i > 40 && r.p.motor.grounded && p.y < 0.05) break;
  }
  for (let k = 0; k < 180; k++) r.step({});
  return { landed, hit, rest: { x: r.p.pos.x, y: r.p.pos.y, z: r.p.pos.z, mode: r.p.motor.mode, grounded: r.p.motor.grounded } };
}
const techs = (): Tech[] => { const o: Tech[] = []; for (const entry of ['side', 'across'] as const) for (const a of entry === 'side' ? [25, 35, 45, 55, 65] : [0, 20, 40, 60]) for (const gait of ['run', 'sprint'] as const) for (const jumpAt of [0.6, 1.2, 1.8]) for (const steer of ['holdA', 'flip'] as const) for (const dj of [false, true]) o.push({ entry, a, gait, jumpAt, steer, dj }); return o; };
function jits(n: number, seed: number, sloppy: boolean) { let s = seed; const r = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff); const o: { dz: number; da: number; delay: number }[] = []; for (let i = 0; i < n; i++) o.push({ dz: (r() - 0.5) * 1.0, da: (r() - 0.5) * 10, delay: sloppy ? 0.12 + r() * 0.1 : 0.02 + r() * 0.06 }); return o; }
function fuzz(f: Fix, seed: number) {
  let s = seed; const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff); let runs = 0, stuck = 0; const ex: string[] = [];
  for (let i = 0; i < 20; i++) {
    const r = rig({ x: (rnd() - 0.5) * (f.w - 0.8), y: 0, z: f.zLo + rnd() * (f.zHi - f.zLo) }, { yaw: rnd() * 6.283, level: flatLevel(f.solids), combat: phaseKit() });
    if (!r.sim.physics.isFree((r.p.body as unknown as { bounds(): Box3 }).bounds())) continue; runs++;
    let cur: InputSpec = {}; let next = 0; const T: { x: number; z: number; g: boolean }[] = [];
    for (let k = 0; k < 1200; k++) { if (k >= next) { const pr: string[] = []; const q = rnd(); if (q < 0.45) pr.push('jump'); else if (q < 0.58) pr.push('dodge'); else if (q < 0.64) pr.push('ability3'); cur = { yaw: rnd() * 6.283, down: ['forward', ...(rnd() < 0.5 ? ['sprint'] : []), ...(rnd() < 0.5 ? ['jump'] : [])] as Action[], pressed: pr as Action[] }; next = k + 3 + Math.floor(rnd() * 14); r.step(cur); } else r.step({ ...cur, pressed: [] }); T.push({ x: r.p.pos.x, z: r.p.pos.z, g: r.p.motor.grounded && r.p.motor.mode === 'ground' }); }
    const ww = T.slice(-480); const box = Math.max(Math.max(...ww.map((t) => t.x)) - Math.min(...ww.map((t) => t.x)), Math.max(...ww.map((t) => t.z)) - Math.min(...ww.map((t) => t.z))); const gf = ww.filter((t) => t.g).length / ww.length;
    if (box <= 2 && gf < 0.2) { const at = { ...r.p.pos }; let open = 0; for (let h = 0; h < 8; h++) { r.p.respawn({ ...at }, r.sim.context(emptyInput(), FIXED_DT)); for (let k = 0; k < 90; k++) r.step({ yaw: (h * Math.PI) / 4, down: ['forward'] }); if (Math.hypot(r.p.pos.x - at.x, r.p.pos.z - at.z) > 1.5) open++; } if (open < 5) { stuck++; if (ex.length < 2) ex.push(`(${at.x.toFixed(1)}, ${at.y.toFixed(1)}, ${at.z.toFixed(1)}) open ${open}/8`); } }
  }
  return `fuzzer ${runs} × 20 s: confined & enclosed ${stuck}${ex.length ? ' — ' + ex.join(' | ') : ''}`;
}

// K2 as ruled: garden 68 → terrace 72.5 (4.5 m); the buttress top at the landing + 3 (75.5); rampart 2 at 78 (the landing + 5.5)
const K2: Fix = (() => { const f = k2(3.0, 4.5, 3.0, 2.5); f.solids = f.solids.map((q) => (q.id === 3 ? { ...q, box: { ...q.box, max: { ...q.box.max, y: 4.5 + 5.5 } } } : q)); return f; })();
const TOWER: Fix = tower(3.0, 7.5, 2.0);
// the techniques that the search (216 techniques × 8 jittered tries) found best for each shape
const K2_TECH: Tech = { entry: 'side', a: 65, gait: 'run', jumpAt: 1.2, steer: 'flip', dj: true };
const TOWER_TECH: Tech = { entry: 'across', a: 0, gait: 'run', jumpAt: 1.2, steer: 'holdA', dj: false };

function sixty(f: Fix, t: Tech, sloppy: boolean, phase: boolean) {
  let ok = 0, offFloor = 0; const hits: Record<string, number> = {};
  for (const j of jits(60, 101, sloppy)) { const r = climb(f, t, j, phase); if (r.landed) ok++; else if (!(r.rest.grounded && r.rest.mode === 'ground')) offFloor++; for (const k of Object.keys(r.hit)) hits[k] = (hits[k] ?? 0) + 1; }
  return { ok, offFloor, hits };
}
function anyTechnique(f: Fix) {
  const hits: Record<string, number> = {}; let n = 0;
  for (const t of techs()) for (const phase of [false, true]) { n++; const r = climb(f, t, jits(1, 9, false)[0], phase); for (const k of Object.keys(r.hit)) hits[k] = (hits[k] ?? 0) + 1; }
  return { n, hits };
}

for (const [name, f, tech] of [['K2 (3 m apart, 4.5 m up: 68 → 72.5, buttress + 3, rampart 2 at 78 set back 2.5)', K2, K2_TECH], ['the watchtower (3 m to the screen, platform 6.5, parapet open 2 m, screen 7.5)', TOWER, TOWER_TECH]] as [string, Fix, Tech][])
  describe(`fortress kick shape: ${name}`, () => {
    for (const [kind, sloppy, phase] of [['competent', false, false], ['competent + Phase', false, true], ['sloppy (late 0.1–0.2 s)', true, false], ['sloppy + Phase', true, true]] as [string, boolean, boolean][])
      it(`${kind}: ≥ 50 of 60 reach the top; nothing else is stood on; every miss ends on the floor`, () => {
        const r = sixty(f, tech, sloppy, phase);
        console.info(`${name} ${kind}: ${r.ok}/60${Object.keys(r.hits).length ? ' ' + JSON.stringify(r.hits) : ''}`);
        expect(r.ok).toBeGreaterThanOrEqual(50);
        expect(r.hits).toEqual({});
        expect(r.offFloor).toBe(0);
      }, 120_000);
    it('every one of the 216 techniques, both kits: nothing else is stood on', () => {
      const r = anyTechnique(f);
      expect(r.hits, JSON.stringify(r.hits)).toEqual({});
    }, 300_000);
    it('the fuzzer between the faces (net off): nothing confined and enclosed', () => {
      expect(fuzz(f, 11)).toMatch(/confined & enclosed 0/);
    }, 300_000);
  });

describe('the shapes that do NOT work (pinned so nobody builds them)', () => {
  it('a watchtower whose parapet is closed on all four edges: nobody gets up', () => {
    expect(sixty(tower(3.0, 7.5, 0), TOWER_TECH, false, false).ok).toBe(0);
  }, 120_000);
  it('a K2 buttress only as tall as the landing: its top is stood on', () => {
    expect(sixty(k2(3.0, 4.5, 0), K2_TECH, false, false).hits["B's top"] ?? 0).toBeGreaterThan(0);
  }, 120_000);
});
