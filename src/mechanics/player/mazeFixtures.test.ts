// The Mechanics Lead's 5870ea96 / b0e4c40c: the numbers the bamboo-maze forest and the fortress interior rest on, pinned
// on plain-box fixtures with the real Player (with and without Phase).
//  FIXTURE 1 — a stand as a wall: in a 3 / 4 m trail (and a dead end, a 90° corner, a T-junction) stands of 6.6 m are
//    topped (competent 52–60 / 60; an untimed Space rhythm up to 89 / 96); from 6.8 m NOTHING tops them (every class,
//    every shape, 3–6 m wide, 2–3 m thick): the kick budget (4 a airtime) caps a chimney at a single wall's reach.
//  PHASE never carries him through a solid 1–3 m thick: he stops at the face.
//  FIXTURE 2 — the highest top he stands on is 6.5 m (a free 2 × 2 block 60 / 60; in a trail 0.8–2 s to get up).
//  GAPS — from a 1–2 m wide top he crosses 14 m to a far top level / +2.5 / +4.5 (sprint jump, double jump, air dash);
//    with the chains searched here (jump at the edge; double jump and dash early or late; ONE Phase press) the longest
//    crossing without Phase is 22 m level (20 m to +2.5, 18 m to +4.5, 24 m to −2.5) and with Phase 28 m level (26 / 24 /
//    30). These are NOT upper bounds: the shared table (MOTOR_REACH.air / airPhase, airReach.ts: a coyote take-off past
//    the edge, presses ticked out to 110, TWO Phase air steps) reaches 24.45 m level without Phase and 34.99 m with it;
//    containment uses that table. The "0 at 24 / 30 m" rows below mean "0 with the chains searched in this file".
// The full tables were taken with the probes this file condenses (the techniques searched per cell, 60 tries a cell).
import { describe, expect, it } from 'vitest';
import type { Action, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { flatLevel, kicksOf } from './kickkit';
import { phaseKit } from './jumpkit';
import { rig, type InputSpec } from './testkit';
const S = (id: number, x0: number, z0: number, x1: number, z1: number, h: number): Solid => ({ id, box: box3(x0, 0, z0, x1, h, z1), material: 'wood' } as Solid);
type Shape = 'trail' | 'corner' | 'tee' | 'deadend';
type Fix = { solids: Solid[]; inTrail: (x: number, z: number) => boolean; targets: { lab: string; x: number; z: number; nx: number; nz: number }[] };
// trail A runs along z between x = ±w/2; the shapes close or turn it at z = 20
function fixture(shape: Shape, w: number, H: number, T: number): Fix {
  const a = w / 2;
  if (shape === 'trail') return { solids: [S(1, -a - T, -200, -a, 200, H), S(2, a, -200, a + T, 200, H)], inTrail: (x) => Math.abs(x) < a, targets: [{ lab: 'a face', x: -a, z: 0, nx: 1, nz: 0 }] };
  if (shape === 'deadend') return { solids: [S(1, -a - T, -200, -a, 20, H), S(2, a, -200, a + T, 20, H), S(3, -a - T, 20, a + T, 20 + T, H)], inTrail: (x, z) => Math.abs(x) < a && z < 20, targets: [{ lab: 'the end face', x: 0, z: 20, nx: 0, nz: -1 }, { lab: 'an inside corner', x: -a, z: 20, nx: Math.SQRT1_2, nz: -Math.SQRT1_2 }] };
  if (shape === 'corner') return { // A turns into B (along +x, z 20…20+w): the concave corner is at (−a, 20+w)
    solids: [S(1, -a - T, -200, -a, 20 + w + T, H), S(2, -a, 20 + w, 200, 20 + w + T, H), S(3, a, -200, a + T, 20, H), S(4, a, 20 - T, 200, 20, H)],
    inTrail: (x, z) => (Math.abs(x) < a && z < 20 + w) || (z > 20 && z < 20 + w && x > -a), targets: [{ lab: 'the inside corner', x: -a, z: 20 + w, nx: Math.SQRT1_2, nz: -Math.SQRT1_2 }, { lab: 'the outer face', x: -a, z: 18, nx: 1, nz: 0 }] };
  return { // tee: A meets B (along x, z 20…20+w) head-on; the far face of B is the stand at z 20+w
    solids: [S(1, -a - T, -200, -a, 20, H), S(2, a, -200, a + T, 20, H), S(3, -200, 20 - T, -a, 20, H), S(4, a, 20 - T, 200, 20, H), S(5, -200, 20 + w, 200, 20 + w + T, H)],
    inTrail: (x, z) => (Math.abs(x) < a && z < 20) || (z > 20 && z < 20 + w), targets: [{ lab: 'the far face', x: 0, z: 20 + w, nx: 0, nz: -1 }, { lab: 'a corner of the junction', x: -a, z: 20, nx: Math.SQRT1_2, nz: Math.SQRT1_2 }] };
}
type Tech = { th: number; gait: 'run' | 'sprint'; jumpAt: number; steer: 'hold' | 'follow' | 'apex'; dj: boolean };
const TECHS = (): Tech[] => { const o: Tech[] = []; for (const th of [0, 25, 45, 65, 80]) for (const gait of ['run', 'sprint'] as const) for (const jumpAt of [0.6, 1.3, 2.2]) for (const steer of ['hold', 'follow', 'apex'] as const) for (const dj of [false, true]) o.push({ th, gait, jumpAt, steer, dj }); return o; };
type Res = { top: boolean; over: boolean; stood: number; feet: number; t: number };
// one climb at target `tg` with technique `t`; jitter: start ±, angle ±, kick delay
function climb(f: Fix, w: number, H: number, tg: Fix['targets'][number], t: Tech, j: { d: number; da: number; delay: number }, phase: boolean): Res {
  const side = (j.d >= 0 ? 1 : -1); const th = ((t.th * side + j.da) * Math.PI) / 180;
  // run direction: into the face (−n) turned by θ about the vertical
  const dx = -(tg.nx * Math.cos(th) - tg.nz * Math.sin(th)), dz = -(tg.nz * Math.cos(th) + tg.nx * Math.sin(th));
  let D = 12; for (let s = 0.5; s <= 12; s += 0.25) { const sx = tg.x - dx * s + tg.nx * 0.4, sz = tg.z - dz * s + tg.nz * 0.4; if (!f.inTrail(sx, sz) || Math.min(...f.solids.map((q) => Math.max(q.box.min.x - sx, 0, sx - q.box.max.x, q.box.min.z - sz, 0, sz - q.box.max.z))) < 0.4) { D = s - 0.25; break; } }
  D = Math.max(0.6, D - Math.abs(j.d) * 0.3);
  const start = { x: tg.x - dx * D + tg.nx * 0.4, z: tg.z - dz * D + tg.nz * 0.4 };
  const yaw0 = Math.atan2(dx, dz);
  const r = rig({ x: start.x, y: 0, z: start.z }, { yaw: yaw0, level: flatLevel(f.solids), ...(phase ? { combat: phaseKit() } : {}) });
  let yaw = yaw0, jumped = false, contactT = -1, djDone = false, dashDone = false, phDone = false, lastK = 0, stood = 0, feet = 0;
  for (let i = 0; i < 480; i++) {
    const m = r.p.motor; const time = i / 60; const onWall = m.mode === 'wallRun' || m.mode === 'wallSlide';
    const base: InputSpec = { down: t.gait === 'sprint' ? ['forward', 'sprint'] : ['forward'], yaw };
    const J = (p: boolean): InputSpec => ({ ...base, down: [...(base.down ?? []), 'jump'], pressed: p ? ['jump'] : [] });
    let spec: InputSpec = base;
    const dist = Math.hypot(r.p.pos.x - (tg.x + tg.nx * 0.36), r.p.pos.z - (tg.z + tg.nz * 0.36));
    if (!jumped && m.grounded && (dist <= t.jumpAt || i > 150)) { spec = J(true); jumped = true; }
    else if (jumped) {
      if (onWall && contactT < 0) contactT = time; if (!onWall) contactT = -1;
      if (onWall && contactT >= 0 && time - contactT >= j.delay && r.p.body.kickCount < 4) { spec = J(true); contactT = 1e9; }
      else if (m.mode === 'ledgeHang') spec = J(true);
      else if (t.dj && !djDone && m.mode === 'air' && (kicksOf(r) >= 4 || (kicksOf(r) >= 1 && r.p.vel.y < 0.5))) { spec = J(true); djDone = true; }
      else if (t.dj && djDone && !dashDone && m.mode === 'air' && r.p.vel.y < 0.3) { spec = { ...base, pressed: ['dodge'], down: [...(base.down ?? []), 'dodge'] }; dashDone = true; }
      else if (phase && !phDone && (dashDone || (!t.dj && kicksOf(r) >= 1)) && m.mode === 'air' && r.p.vel.y < 0.2) { spec = { ...base, pressed: ['ability3'] as Action[] }; phDone = true; }
      else if (m.mode === 'air' && r.p.vel.y > 0) spec = J(false);
    }
    r.step(spec);
    const k = kicksOf(r);
    if (k > lastK) { if (t.steer === 'follow') yaw = Math.atan2(r.p.vel.x, r.p.vel.z); else if (t.steer === 'apex') yaw = Math.atan2(tg.x - r.p.pos.x, tg.z - r.p.pos.z); }
    lastK = k;
    const p = r.p.pos; feet = Math.max(feet, p.y);
    if (r.p.motor.grounded) {
      stood = Math.max(stood, p.y);
      if (p.y > H - 0.3) return { top: true, over: false, stood, feet, t: time };
      if (p.y < 0.5 && !f.inTrail(p.x, p.z)) return { top: false, over: true, stood, feet, t: time };
      if (jumped && i > 40 && p.y < 0.05) return { top: false, over: false, stood, feet, t: time };
    }
  }
  return { top: false, over: false, stood, feet, t: 8 };
}
function jits(n: number, seed: number, sloppy: boolean) { let s = seed; const r = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff); const o: { d: number; da: number; delay: number }[] = []; for (let i = 0; i < n; i++) o.push({ d: (r() - 0.5) * 2, da: (r() - 0.5) * 10, delay: sloppy ? 0.1 + r() * 0.1 : 0.02 + r() * 0.06 }); return o; }

const Y0 = 20;
const G = (id: number, x0: number, y1: number, z0: number, x1: number, z1: number, y0 = 0): Solid => ({ id, box: box3(x0, y0, z0, x1, y1, z1), material: 'stone' } as Solid);
type GTech = { app: 'square' | 'turn'; jumpAt: number; chain: 'j' | 'jd' | 'ja' | 'jda' | 'jad'; late: boolean; ph?: boolean; lv?: number };
const GTECHS: GTech[] = []; for (const app of ['square', 'turn'] as const) for (const jumpAt of [0.05, 0.3, 0.6]) for (const chain of ['j', 'jd', 'ja', 'jda', 'jad'] as const) for (const late of [false, true]) { if (late && chain === 'j') continue; GTECHS.push({ app, jumpAt, chain, late }); }
const GALL: GTech[] = GTECHS.flatMap((q) => [q, { ...q, late: true, lv: -5 }, { ...q, late: true, lv: -8 }]);
function cross(wT: number, dh: number, gap: number, t: GTech, j: { dx: number; dt: number; da: number }, phase: boolean, slab = false): { ok: boolean; t: number } {
  // launch wall: z −wT…0, top Y0; far wall: z gap…gap+3, top Y0+dh; both 40 m long along x
  const L = [G(1, -20, Y0, -wT, 20, 0), slab ? G(2, -20, Y0 + dh, gap, 20, gap + 3, Y0 + dh - 0.5) : G(2, -20, Y0 + dh, gap, 20, gap + 3)];
  const sq = t.app === 'square';
  const start = sq ? { x: j.dx, z: -wT + 0.37 } : { x: -14 + j.dx, z: -wT / 2 };
  const r = rig({ x: start.x, y: Y0, z: start.z }, { yaw: sq ? 0 : Math.PI / 2, level: flatLevel(L), ...(phase ? { combat: phaseKit() } : {}) });
  let jumped = false, dj = false, dash = false, ph = false, turned = sq, turnAt = 9 + j.dx * 0.5;
  for (let i = 0; i < 480; i++) {
    const m = r.p.motor, p = r.p.pos; let yaw = sq ? (j.da * Math.PI) / 180 : Math.PI / 2;
    if (!turned && p.x >= turnAt) turned = true;
    if (turned && !sq) yaw = (j.da * Math.PI) / 180;
    const base: InputSpec = { down: ['forward', 'sprint'], yaw };
    const J = (press: boolean): InputSpec => ({ ...base, down: ['forward', 'sprint', 'jump'], pressed: press ? ['jump'] : [] });
    let spec: InputSpec = base;
    const toEdge = -p.z - 0.36; // distance from his front to the launch edge (z 0)
    if (!jumped && turned && m.grounded && (toEdge <= t.jumpAt + j.dt || (sq && i > 120))) { spec = J(true); jumped = true; }
    else if (jumped) {
      const wantD = t.chain.includes('d'), wantA = t.chain.includes('a'); const dFirst = t.chain === 'jd' || t.chain === 'jda';
      const djNow = r.p.vel.y < (t.lv ?? (t.late ? -2 : 0.5)), aNow = r.p.vel.y < (t.lv !== undefined ? t.lv + 0.5 : t.late ? -1.5 : 0.3);
      if (m.mode === 'ledgeHang') spec = J(true);
      else if (wantD && !dj && m.mode === 'air' && djNow && (dFirst || dash || !wantA)) { spec = J(true); dj = true; }
      else if (wantA && !dash && m.mode === 'air' && aNow && (!dFirst || dj || !wantD)) { spec = { ...base, pressed: ['dodge'], down: ['forward', 'sprint', 'dodge'] }; dash = true; }
      else if (phase && t.ph && !ph && m.mode === 'air' && (dash || !wantA) && (dj || !wantD) && r.p.vel.y < 0) { spec = { ...base, pressed: ['ability3'] as Action[] }; ph = true; }
      else if (m.mode === 'air' && r.p.vel.y > 0) spec = J(false);
    }
    r.step(spec);
    if (r.p.motor.grounded && r.p.pos.z > gap + 0.05 && Math.abs(r.p.pos.y - (Y0 + dh)) < 0.3) return { ok: true, t: i / 60 };
    if (r.p.pos.y < Math.min(Y0, Y0 + dh) - 4) return { ok: false, t: i / 60 };
    if (jumped && r.p.motor.grounded && r.p.pos.z < 0 && i > 30) return { ok: false, t: i / 60 };
  }
  return { ok: false, t: 8 };
}
function gjits(n: number, seed: number, sloppy: boolean) { let s = seed; const r = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff); const o: { dx: number; dt: number; da: number }[] = []; for (let i = 0; i < n; i++) o.push({ dx: (r() - 0.5) * 2, dt: sloppy ? 0.25 + r() * 0.45 : (r() - 0.5) * 0.12, da: (r() - 0.5) * (sloppy ? 12 : 6) }); return o; }

const tops = (shape: Shape, w: number, H: number, phase: boolean, T = 2) => {
  const f = fixture(shape, w, H, T); let any = 0;
  for (const tg of f.targets) for (const t of TECHS()) if (jits(2, 3, false).some((j) => { const r = climb(f, w, H, tg, t, j, phase); return r.top || r.over; })) any++;
  return any;
};
describe('fixture 1: a bamboo stand as a wall', () => {
  it('6.5 m stands in a 3 m trail are topped (a competent chain 60 / 60)', () => {
    const f = fixture('trail', 3, 6.5, 2); const t: Tech = { th: 0, gait: 'run', jumpAt: 1.3, steer: 'hold', dj: false };
    expect(jits(60, 11, false).filter((j) => climb(f, 3, 6.5, f.targets[0], t, j, false).top).length).toBeGreaterThanOrEqual(50);
  });
  for (const shape of ['trail', 'deadend', 'corner', 'tee'] as Shape[]) for (const w of [3, 4])
    it(`7 m stands, ${shape}, ${w} m: no technique tops or crosses one (with or without Phase)`, () => {
      expect(tops(shape, w, 7, false)).toBe(0);
      expect(tops(shape, w, 7, true)).toBe(0);
    }, 120_000);
});
describe('Phase vs a thick solid', () => {
  for (const T of [1, 2, 3]) it(`a ${T} m solid: Phase pressed 0.3–4 m out never passes him through`, () => {
    for (const d of [0.3, 1, 2, 4]) {
      const r = rig({ x: 0, y: 0, z: -8 }, { yaw: 0, level: flatLevel([S(1, -15, 0, 15, T, 12)]), combat: phaseKit() });
      let pressed = false;
      for (let i = 0; i < 240; i++) { const pr: Action[] = []; if (!pressed && -r.p.pos.z - 0.36 <= d) { pr.push('ability3'); pressed = true; } r.step({ yaw: 0, down: ['forward', 'sprint'], pressed: pr }); expect(r.p.pos.z).toBeLessThan(0); }
    }
  });
});
describe('fixture 2: the highest top he stands on', () => {
  const blk = (h: number): Fix => ({ solids: [S(1, -1, -1, 1, 1, h)], inTrail: () => true, targets: [{ lab: 'a face', x: 0, z: -1, nx: 0, nz: -1 }, { lab: 'a corner', x: -1, z: -1, nx: -Math.SQRT1_2, nz: -Math.SQRT1_2 }] });
  const best = (h: number) => { let n = 0; const f = blk(h); for (const tg of f.targets) for (const t of TECHS()) n += jits(2, 5, false).filter((j) => climb(f, 3, h, tg, t, j, false).top).length; return n; };
  it('a free 2 × 2 m block: 6.5 m is reached, 7 m never', () => {
    expect(best(6.5)).toBeGreaterThan(0);
    expect(best(7)).toBe(0);
  }, 120_000);
});
describe('gaps between tops', () => {
  const C = (wT: number, dh: number, gap: number, t: GTech, slab = false) => gjits(60, 11, false).filter((j) => cross(wT, dh, gap, t, j, false, slab).ok).length;
  it('the Arrow Walk: an 8 m lane, level tops, from a 1 m top: a sprint jump crosses (≥ 50 / 60)', () => {
    expect(C(1, 0, 8, { app: 'square', jumpAt: 0.05, chain: 'j', late: false })).toBeGreaterThanOrEqual(50);
  });
  it('the storehouse row: 14 m to a top 4.5 m higher, from a 2 m roof edge: jump + double jump + dash crosses (≥ 50 / 60)', () => {
    expect(C(2, 4.5, 14, { app: 'square', jumpAt: 0.05, chain: 'jda', late: false })).toBeGreaterThanOrEqual(50);
  });
  it('to a level slab top (no face below its lip) from a 2 m top: 22 m crosses without Phase, 24 m not with these chains; with Phase 28 m crosses, 30 m not with these chains (bound: MOTOR_REACH.air / airPhase)', () => {
    expect(C(2, 0, 22, { app: 'square', jumpAt: 0.05, chain: 'jda', late: true, lv: -8 }, true)).toBeGreaterThanOrEqual(50);
    let n24 = 0; for (const t of GALL) n24 += gjits(2, 3, false).filter((j) => cross(2, 0, 24, t, j, false, true).ok).length;
    expect(n24).toBe(0);
    expect(gjits(60, 11, false).filter((j) => cross(2, 0, 28, { app: 'square', jumpAt: 0.05, chain: 'jda', late: true, lv: -8, ph: true }, j, true, true).ok).length).toBeGreaterThanOrEqual(50);
    let n30 = 0; for (const t of [...GALL, ...GALL.map((q) => ({ ...q, ph: true }))]) n30 += gjits(2, 3, false).filter((j) => cross(2, 0, 30, t, j, true, true).ok).length;
    expect(n30).toBe(0);
  }, 300_000);
});
