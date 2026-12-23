// M-8DIR 2 repro kit (review of db0daba): the keyboard release grace must be FACING-ONLY — propulsion and every
// parkour decision use the keys held now, exactly as before M-8DIR. Each function returns a signature that the tests
// compare with values measured on main's motor (origin/main before M-8DIR).
import type { Action, Level, Solid, Zone } from '../../core/contract';
import { box3 } from '../../core/math';
import { flatLevel } from './kickkit';
import { rig, type InputSpec, type Rig } from './testkit';

const P = (id: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, extra: Partial<Solid> = {}): Solid => ({ id, box: box3(x0, y0, z0, x1, y1, z1), material: 'stone' as Solid['material'], ...extra });
const K = (k: string, sprint = true, extra: Action[] = [], pressed: Action[] = []): InputSpec => {
  const down: Action[] = [...extra];
  if (k.includes('W')) down.push('forward');
  if (k.includes('S')) down.push('back');
  if (k.includes('A')) down.push('left');
  if (k.includes('D')) down.push('right');
  if (sprint) down.push('sprint');
  return { down, pressed, yaw: 0 };
};
const withZones = (solids: Solid[], zones: Zone[]) => (l: Level) => {
  flatLevel(solids)(l);
  l.zones = zones;
};

/** Sprint W + D for 60 ticks from (0, y, 0), then release D holding W for 30 ticks: x at the release and at the end. */
function sprintRelease(level?: (l: Level) => void, y = 0, after = 30) {
  const r = rig({ x: 0, y, z: 0 }, { yaw: 0, level: level ?? flatLevel([]) });
  r.run(60, K('WD'));
  const x0 = r.p.pos.x;
  const z0 = r.p.pos.z;
  let minY = r.p.pos.y;
  for (let i = 0; i < after; i++) {
    r.step(K('W'));
    minY = Math.min(minY, r.p.pos.y);
  }
  return { r, x0, z0, x1: r.p.pos.x, minY };
}
/** B1: the sideways drift after releasing D (m, signed along x). */
export function drift(): number {
  const o = sprintRelease();
  return o.x1 - o.x0;
}
/** B1 fixtures: a kill volume 0.40 m beyond the body's side / a deck edge 0.20 m beyond it (from the release pose). */
export function sideFixtures(R = 0.35) {
  const base = sprintRelease();
  const side = base.x0 + (base.x1 > base.x0 ? R : -R); // (the side the drift goes toward)
  const s = Math.sign(base.x1 - base.x0) || 1;
  const kx = side + s * 0.4;
  const kill: Zone = { id: 970, kind: 'killVolume', box: box3(Math.min(kx, kx + s * 3), -1, base.z0 - 1, Math.max(kx, kx + s * 3), 3, base.z0 + 40) } as Zone;
  const k = sprintRelease(withZones([], [kill]));
  const hpLost = k.r.p.hud().maxHp - k.r.p.hud().hp;
  const ex = side + s * 0.2;
  const deck = P(9701, Math.min(ex, ex - s * 30), -1, -30, Math.max(ex, ex - s * 30), 1, base.z0 + 40);
  const d = sprintRelease(flatLevel([deck]), 1);
  return { drift: base.x1 - base.x0, killPip: hpLost > 0, dropped: d.minY < 0.9 };
}

/** B2 (vine): climbing a vine, W + D for five ticks, release D, press W + Space: the modes after. */
export function vineLeap(): string {
  const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel([P(9801, -3, -1, 4, 3, 9, 5, { climbable: true, material: 'vine' as Solid['material'] })]) });
  r.run(14, K('W', false));
  r.step(K('W', false, ['jump'], ['jump']));
  const k = r.until(() => r.p.motor.mode === 'climb', K('W', false, ['jump']), 90);
  if (k < 0) return `no climb (${r.p.motor.mode})`;
  r.run(20, K('W', false));
  for (let i = 0; i < 5; i++) r.step(K('WD', false));
  r.step(K('W', false, ['jump'], ['jump']));
  const modes: string[] = [];
  for (let i = 0; i < 30; i++) {
    r.step(K('W', false));
    if (modes.at(-1) !== r.p.motor.mode) modes.push(r.p.motor.mode);
  }
  return `${modes.join('>')} z ${r.p.pos.z.toFixed(2)}`;
}

/** B2 (hang): hanging on the 4.1 m house's eave; on hang tick 4 tap W + D, then hold only D: the modes after. */
export function hangTap(): string {
  const house = [P(8001, -4, 0, -3, 4, 3.6, 3), P(8002, -4.6, 3.6, -3.6, 4.6, 4.1, 3.6, { material: 'roof' as Solid['material'], tag: 'roof' })];
  const r = rig({ x: 0, y: 0, z: -6 }, { yaw: 0, level: flatLevel(house) });
  r.run(20, { move: { x: 0, y: 0.4 }, yaw: 0 });
  r.step({ move: { x: 0, y: 0.4 }, yaw: 0, down: ['jump'], pressed: ['jump'] });
  const k = r.until(() => r.p.motor.mode === 'ledgeHang', { move: { x: 0, y: 0.4 }, yaw: 0, down: ['jump'] }, 120);
  if (k < 0) return `no hang (${r.p.motor.mode})`;
  for (let i = 0; i < 4; i++) r.step({ yaw: 0 });
  r.step(K('WD', false));
  const modes: string[] = [];
  for (let i = 0; i < 40; i++) {
    r.step(K('D', false));
    if (modes.at(-1) !== r.p.motor.mode) modes.push(r.p.motor.mode);
  }
  return modes.join('>');
}

/** B2 (climbable walls): 168 W + D approaches to a climbable wall with a late D release — the first attached mode. */
export function climbableApproaches(): string[] {
  const out: string[] = [];
  for (const sprint of [false, true])
    for (const sx of [0, 1])
      for (const jumpAt of [10, 14, 18, 22, 26, 30, 34])
        for (const rel of [0, 2, 4, 6, 8, 10]) {
          const r = rig({ x: sx, y: 0, z: 0 }, { yaw: 0, level: flatLevel([P(9901, -20, -1, 9, 20, 9, 10, { climbable: true })]) });
          let first = '';
          for (let i = 0; i < 120 && !first; i++) {
            const keys = i < jumpAt + rel ? 'WD' : 'W';
            r.step(K(keys, sprint, i >= jumpAt && i < jumpAt + 16 ? ['jump'] : [], i === jumpAt ? ['jump'] : []));
            const m = r.p.motor.mode;
            if (i > jumpAt && m !== 'air' && m !== 'ground') first = m;
          }
          out.push(first || 'none');
        }
  return out;
}

/** The keyboard POSITION trace of a mixed script (turns, releases, jumps): propulsion must equal main's. */
export function keyboardTrace(): string {
  const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel([]) });
  const script: [string, number, boolean][] = [['W', 30, true], ['WD', 25, true], ['W', 3, true], ['', 20, true], ['WA', 20, false], ['A', 2, false], ['', 10, false], ['SD', 30, true], ['D', 4, true], ['WD', 8, true], ['', 30, false]];
  const out: string[] = [];
  let t = 0;
  for (const [k, n, sp] of script)
    for (let i = 0; i < n; i++, t++) {
      const jump = t % 37 === 20;
      r.step(K(k, sp, t % 37 >= 20 && t % 37 < 32 ? ['jump'] : [], jump ? ['jump'] : []));
      out.push(`${r.p.pos.x.toFixed(5)},${r.p.pos.y.toFixed(5)},${r.p.pos.z.toFixed(5)}`);
    }
  return out.join(';');
}
export const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

/** A dodge pressed one tick after releasing W of a sprinted W + D (D still held): the dodge direction's yaw. */
export function dodgeAfterRelease(): number {
  const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel([]) });
  r.run(60, K('WD'));
  r.step(K('D'));
  r.step({ ...K('D', false, ['dodge'], ['dodge']) });
  const ev = r.events('dodge').at(-1) as { dir: { x: number; z: number } } | undefined;
  return ev ? Math.atan2(ev.dir.x, ev.dir.z) : NaN;
}
export type { Rig };

/** Analog sticks at EXACT axis / diagonal values (a full-tilt touch diagonal, a normalised square-pad diagonal then a
 *  cardinal): the position trace — propulsion is the stick's, as on main (only the facing rules see them as keys). */
export function analogExactTrace(): string {
  const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel([]) });
  const seq: [number, number, number][] = [[0, 1, 30], [Math.SQRT1_2, Math.SQRT1_2, 30], [1, 0, 4], [0, 0, 20], [-Math.SQRT1_2, Math.SQRT1_2, 20], [0, 1, 3], [0, 0, 20]];
  const out: string[] = [];
  for (const [x, y, n] of seq)
    for (let i = 0; i < n; i++) {
      r.step({ move: { x, y }, yaw: 0 });
      out.push(`${r.p.pos.x.toFixed(5)},${r.p.pos.z.toFixed(5)}`);
    }
  return out.join(';');
}

/** Finding 2 (review of 259c4dd): run W + D off an 8 m deck ending at z = 3, W alone for four ticks, release, turn the
 *  camera to +135° for 17 ticks (airborne), then an air dash with no movement input: the dash direction's yaw (deg). */
export function airDashAfterCamera(): { dash: number; pos: string } {
  const r = rig({ x: 0, y: 8, z: 0 }, { yaw: 0, level: flatLevel([P(9951, -30, -1, -40, 30, 8, 3)]) });
  r.run(44, K('WD', false));
  r.run(4, K('W', false));
  const cam = (135 * Math.PI) / 180;
  for (let i = 0; i < 17; i++) r.step({ yaw: cam });
  const pos = `${r.p.pos.x.toFixed(4)},${r.p.pos.y.toFixed(4)},${r.p.pos.z.toFixed(4)} ${r.p.motor.mode}`;
  r.step({ yaw: cam, down: ['dodge'], pressed: ['dodge'] });
  r.step({ yaw: cam });
  return { dash: (Math.atan2(r.p.vel.x, r.p.vel.z) * 180) / Math.PI, pos };
}
/** Finding 1: after W + D for 50 ticks, W alone for `gap` ticks, release, then a dodge with no key — the backstep's
 *  travel yaw vs the published view yaw (deg). */
export function backstepAfterRelease(gap: number): { travel: number; view: number } {
  const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel([]) });
  r.run(50, K('WD', false));
  r.run(gap, K('W', false));
  r.step({ yaw: 0 });
  const view = r.p.view().yaw;
  const p0 = { ...r.p.pos };
  r.step({ yaw: 0, down: ['dodge'], pressed: ['dodge'] });
  r.run(6, { yaw: 0 });
  return { travel: Math.atan2(r.p.pos.x - p0.x, r.p.pos.z - p0.z), view };
}
