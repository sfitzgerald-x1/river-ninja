// HOW TALL MUST A STONE WALL BE so that a fleeing player does not cross it without meaning to? (the Mechanics Lead,
// 102dc37f). A single straight stone wall, 0.6 m thick, 30 m long, flat ground, a 10 m run-up; the real motor; 60 tries with
// human jitter (start ±0.5 m, angle ±5°, take-off ±0.15 m, the kick 0.02–0.08 s after contact / sloppy 0.12–0.22 s).
// Measured: W + sprint ALONE runs up and over every wall up to 5.0 m square on (60 / 60; 34 / 60 at 30°) and none from
// 5.5 m. BUT A STEADY SPACE RHYTHM (a press every 0.30–0.50 s, from 1.5–7 m out) crosses 5.5 m in 8–18 / 60 and 6.0 m in
// 0–5 / 60: a jump about 4 m out plus the next press at its apex (a double jump) grabs a ~6 m edge (on the real 5.5 m forest
// walls the skips start at that distance: 20 / 20). From 6.5 m the rhythm crosses 0 / 60 at every distance and angle,
// while the competent technique still tops it 37 / 60 square on (29 at 30°): 6.5 m is the deliberate climb only. At 7.0 m
// nobody gets over.
// A 60° approach never crosses: the run turns into a wall run along the face (on a 30 m wall, round its end).
import { describe, expect, it } from 'vitest';
import type { Action, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { flatLevel, type Trick } from './kickkit';
import { phaseKit } from './jumpkit';
import { rig, type InputSpec } from './testkit';

const T = 0.6, FACE = 10;
const wall = (h: number): Solid[] => [{ id: 1, box: box3(-15, 0, FACE, 15, h, FACE + T), material: 'stone' } as Solid];
type Out = { res: 'over' | 'top' | 'fail' | 'round'; t: number };
type Jit = { dx: number; da: number; dj: number; delay: number; mashK: number };
function jits(n: number, seed: number, sloppy: boolean): Jit[] { let s = seed; const r = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff); const o: Jit[] = []; for (let i = 0; i < n; i++) o.push({ dx: (r() - 0.5), da: (r() - 0.5) * 10, dj: (r() - 0.5) * 0.3, delay: sloppy ? 0.12 + r() * 0.1 : 0.02 + r() * 0.06, mashK: 4 + Math.floor(r() * 9) }); return o; }
// one run: start 10 m from the face at angle θ (from the normal); `mode`: 'a' W+sprint, 'held' Space held, 'mash', or a Trick
function run(h: number, theta: number, mode: 'a' | 'held' | 'mash' | Trick | number, j: Jit, phase: boolean, noWall = false, startD = 10, heldJump = false): Out {
  const a = ((theta + j.da) * Math.PI) / 180; const dirx = Math.sin(a), dirz = Math.cos(a);
  const sx = j.dx - dirx * startD, sz = FACE - 0.36 - dirz * startD;
  const r = rig({ x: sx, y: 0, z: sz }, { yaw: a, level: flatLevel(noWall ? [] : wall(h)), ...(phase ? { combat: phaseKit() } : {}) });
  const t = typeof mode === 'object' ? mode : null; const per = typeof mode === 'number' ? mode : 0; const off = Math.floor(j.dx * 1000) % Math.max(1, per);
  const base: InputSpec = { down: t && !t.sprint ? ['forward'] : ['forward', 'sprint'], yaw: a };
  let phaseS: 'run' | 'rise' = 'run', djDone = false, dashDone = false, kicked = false, wallT = -1, kickT = -1, djApexWait = false;
  let crossX: number | null = null;
  for (let i = 0; i < 480; i++) {
    const m = r.p.motor; const time = i / 60; const onWall = m.mode === 'wallRun' || m.mode === 'wallSlide';
    let spec: InputSpec = base;
    if (per) spec = { ...base, down: [...(base.down ?? []), ...(heldJump || (i + off) % per < 2 ? ['jump'] as Action[] : [])], pressed: (i + off) % per === 0 ? ['jump'] : [] };
    else if (mode === 'held') spec = { ...base, down: [...(base.down ?? []), 'jump'], pressed: i === 0 ? ['jump'] : [] };
    else if (mode === 'mash') spec = { ...base, down: [...(base.down ?? []), ...(i % j.mashK < 2 ? ['jump'] as Action[] : [])], pressed: i % j.mashK === 0 ? ['jump'] : [] };
    else if (t) {
      const J = (p: boolean): InputSpec => ({ ...base, down: [...(base.down ?? []), 'jump'], pressed: p ? ['jump'] : [] });
      if (m.mode === 'ledgeHang') spec = J(true);
      else if (phaseS === 'run' && m.grounded && FACE - 0.36 - r.p.pos.z <= (t.jumpAt + j.dj) * Math.cos(a) + 1e-6) { spec = J(true); phaseS = 'rise'; }
      else if (phaseS !== 'run') {
        if (onWall && wallT < 0) wallT = time;
        if (onWall && !kicked && t.kick !== 'never' && time - wallT >= (t.kick === 'now' ? j.delay : 0.25 + (j.delay - 0.02))) { spec = J(true); kicked = true; kickT = time; }
        else if (!djDone && t.dj === 'beforeWall' && wallT < 0 && m.mode === 'air' && r.p.vel.y < 1) { spec = J(true); djDone = true; djApexWait = true; }
        else if (!djDone && kicked && t.dj === 'afterKick' && time - kickT >= 0.1 && !onWall) { spec = J(true); djDone = true; djApexWait = true; }
        else if (!djDone && kicked && t.dj === 'afterKickApex' && r.p.vel.y < 0.5 && m.mode === 'air') { spec = J(true); djDone = true; djApexWait = true; }
        else if (!djDone && t.dj !== 'never' && t.kick === 'never' && wallT >= 0 && !onWall && m.mode === 'air') { spec = J(true); djDone = true; djApexWait = true; }
        else if (t.dash && djDone && !dashDone && djApexWait && r.p.vel.y < 0.3 && m.mode === 'air') { spec = { ...base, pressed: ['dodge'], down: [...(base.down ?? []), 'dodge'] }; dashDone = true; }
        else if (phase && kicked && !djDone && m.mode === 'air' && r.p.vel.y < 0.2) { spec = { ...base, pressed: ['ability3'] }; }
        else if (m.mode === 'air' && r.p.vel.y > 0) spec = J(false);
      }
    }
    r.step(spec);
    const p = r.p.pos;
    if (crossX === null && p.z > FACE + T / 2) crossX = p.x;
    if (r.p.motor.grounded && p.z > FACE + T + 0.3 && p.y < 0.5) return { res: crossX !== null && Math.abs(crossX) > 14.6 ? 'round' : 'over', t: time };
    if (noWall && p.z > FACE + T + 3) return { res: 'over', t: time };
    if (!noWall && r.p.motor.grounded && p.y > h - 0.25 && p.z > FACE - 0.1 && p.z < FACE + T + 0.1) {
      // standing on the top: keep holding W — does he come down on the far side?
      for (let k = 0; k < 120; k++) { r.step(base); if (r.p.motor.grounded && r.p.pos.z > FACE + T + 0.3 && r.p.pos.y < 0.5) return { res: Math.abs(r.p.pos.x) > 14.6 ? 'round' : 'over', t: time + (k + 1) / 60 }; }
      return { res: 'top', t: time };
    }
    if (i > 60 && r.p.motor.grounded && p.y < 0.05 && p.z < FACE && time > 2.5) return { res: 'fail', t: time };
  }
  return { res: 'fail', t: 8 };
}

const over = (h: number, theta: number, mode: 'a' | 'held' | 'mash' | Trick, sloppy = false, phase = false) => jits(60, sloppy ? 13 : typeof mode === 'object' ? 11 : mode === 'a' ? 5 : 7, sloppy).map((j, i) => run(h, theta, mode === 'held' || mode === 'mash' ? (i % 2 ? 'held' : 'mash') : mode, j, phase)).filter((o) => o.res === 'over' || o.res === 'top').length;
const SQUARE: Trick = { angle: 0, sprint: false, jumpAt: 0.6, kick: 'now', dj: 'afterKickApex', dash: true };
const AT30: Trick = { angle: 30, sprint: false, jumpAt: 2.2, kick: 'now', dj: 'afterKickApex', dash: true };

describe('the stone-wall height (a single 0.6 m wall, 30 m long)', () => {
  it('5.0 m: W + sprint alone runs up and over it square on (the forest walls at 2.8 m are far below this)', () => {
    expect(over(5.0, 0, 'a')).toBe(60);
  }, 120_000);
  for (const theta of [0, 30, 60])
    it(`5.5 m at ${theta}°: W + sprint alone, and Space held / mashed with no timing, cross it 0 of 60 (with Phase too)`, () => {
      expect(over(5.5, theta, 'a')).toBe(0);
      expect(over(5.5, theta, 'held')).toBe(0);
      expect(over(5.5, theta, 'a', false, true)).toBe(0);
    }, 120_000);
  it('5.5 m: the deliberate climb still tops it — competent ≥ 50 / 60 square on and at 30°', () => {
    expect(over(5.5, 0, SQUARE)).toBeGreaterThanOrEqual(50);
    expect(over(5.5, 30, AT30)).toBeGreaterThanOrEqual(50);
  }, 120_000);
  it('a steady Space rhythm (0.4 s) from 4.5 m out crosses 5.5 m; from 6.5 m it crosses nothing at any distance (1.5–7 m) or period (0.30–0.50 s)', () => {
    const rhythm = (h: number, d: number, per: number, held: boolean) => jits(6, 31 + per, false).map((j, i) => run(h, 0, per, { ...j, dx: j.dx + i * 0.01 }, false, false, d, held)).filter((o) => o.res === 'over' || o.res === 'top').length;
    let at55 = 0; for (const per of [18, 21, 24, 27, 30]) for (const held of [false, true]) at55 += rhythm(5.5, 4.5, per, held);
    expect(at55).toBeGreaterThan(0);
    for (const d of [1.5, 3.5, 4.5, 7]) for (const per of [18, 24, 30]) for (const held of [false, true]) expect(rhythm(6.5, d, per, held)).toBe(0);
  }, 300_000);
  it('7.0 m: nobody gets over, square on', () => {
    expect(over(7.0, 0, SQUARE)).toBe(0);
    expect(over(7.0, 0, 'a')).toBe(0);
  }, 120_000);
});
