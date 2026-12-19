// AIR-STEP (lead ruling on the landing band). Before it, an airborne body FALLING into a face with its feet 0–25 cm
// under the top (0–32.5 cm at run speed) started a wall slide — on a face shorter than the hang depth (a crate, a
// strip, a low wall) it slid to the ground with no way up: forward, jump and Phase all 0 of 50; and a jump in any wall
// slide was a wall jump AWAY, even with the top 0.25–0.6 m above the feet.
//  (A) AIR STEP-UP: falling into a face whose top is within MOVE.stepHeight (0.4 m) above the feet → stand on it.
//  (D) a jump in a wall slide with forward held and the top ≤ 0.6 m above the feet → mantle (a press buffered just
//      before the contact too); without forward, or higher, the wall jump is unchanged.
// The arrivals: a sprint (or run) jump at the face on a fixed trajectory, the obstacle's TOP moved in 2 cm steps so the
// feet arrive at every depth under it (the contact tick's height only changes tick by tick otherwise). "Under" is
// measured from the feet at the START of the contact step — the rule's window is a true 0.4 m at every fall speed
// (review: judged after the fall it was 0.4 m minus one tick of fall), also when the fall reaches the floor that step.
import { describe, expect, it } from 'vitest';
import type { Action, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { createCombatKit } from '../combat/kit';
import { BODY_R } from './motor';
import { inp, rig, type Rig } from './testkit';

const DT = FIXED_DT;
const flat = (solids: Solid[]) => (l: Level) => {
  l.terrain = terrainFromFn(-40, -60, 1, 81, 121, () => 0);
  l.rivers = []; l.zones = []; l.solids = solids; l.checkpoints = []; l.spawns.enemies = []; l.forts = []; l.decor = [];
};
interface Face { name: string; nominal: number; build: (top: number) => Solid[] }
const FACES: Face[] = [
  { name: 'a 1 m crate (1.2 m wide)', nominal: 1.0, build: (t) => [{ id: 9001, box: box3(-0.6, 0, 0, 0.6, t, 1.2), material: 'wood' }] },
  { name: 'a 0.47 m strip on a deck (the gorge lip)', nominal: 1.0, build: (t) => [{ id: 9005, box: box3(-6, t - 0.47, 0, 6, t, 2), material: 'wood' }, { id: 9006, box: box3(-6, 0, 0.6, 6, t - 0.03, 8), material: 'wood' }] },
  { name: 'a deck edge (12 m wide, ≈ 2 m)', nominal: 1.9, build: (t) => [{ id: 9002, box: box3(-6, 0, 0, 6, t, 8), material: 'wood' }] },
];
type Resp = 'forward' | 'jump' | 'phase' | 'jumpNoForward';
interface Arrival { under: number; onTop: boolean; modes: string[]; end: string }

/** A sprint / run jump from `takeoff` m before the face; `resp` 2 ticks after the contact. */
function arrive(r: Rig, top: number, takeoff: number, sprint: boolean, resp: Resp, dj: number | null = null, extraDown: Action[] = [], pressWithin: number | null = null): Arrival | null {
  r.p.respawn({ x: 0, y: 0, z: -takeoff - 9 }, r.sim.context(inp({}), DT));
  (r.p.body as unknown as { yaw: number }).yaw = 0;
  for (let i = 0; i < 40; i++) r.step({ yaw: 0 });
  let jt = -1, contact = -1, under = NaN;
  const modes: string[] = [];
  let onTop = false;
  const base: Action[] = sprint ? ['forward', 'sprint', ...extraDown] : ['forward', ...extraDown];
  for (let i = 0; i < 260; i++) {
    const pressed: Action[] = [];
    if (jt < 0 && r.p.pos.z >= -takeoff) { jt = i; pressed.push('jump'); }
    if (dj !== null && jt >= 0 && i === jt + dj) pressed.push('jump');
    if (pressWithin !== null && jt >= 0 && contact < 0 && i > jt + (dj ?? 0) + 2 && r.p.pos.z + BODY_R >= -pressWithin && r.p.pos.z + BODY_R < -pressWithin + 0.2) pressed.push('jump');
    let down = base;
    if (contact >= 0 && i === contact + 2) {
      if (resp === 'jump' || resp === 'jumpNoForward') pressed.push('jump');
      if (resp === 'phase') pressed.push('ability3');
    }
    if (resp === 'jumpNoForward' && contact >= 0) down = sprint ? ['sprint'] : [];
    const held = jt >= 0 && i < jt + 14;
    const y0 = r.p.pos.y;
    r.step({ yaw: 0, down: [...down, ...(held || pressed.includes('jump') ? (['jump'] as Action[]) : [])], pressed });
    if (jt >= 0 && contact < 0 && r.p.pos.z + BODY_R >= -0.03) {
      under = top - y0; // (the feet BEFORE this step's fall: the window the rule judges)
      contact = i;
    }
    if (contact >= 0) {
      const m = r.p.motor.mode;
      if (modes[modes.length - 1] !== m) modes.push(m);
      if (r.p.motor.grounded && Math.abs(r.p.pos.y - top) < 0.05 && r.p.pos.z + BODY_R > 0.05) { onTop = true; break; } // (his footprint over the top)
      if (r.p.motor.grounded && r.p.pos.y < top - 0.3 && i > contact + 12) break;
      if (i > contact + 90) break;
    }
    if (jt >= 0 && contact < 0 && r.p.motor.grounded && i > jt + 6) return null;
  }
  if (contact < 0) return null;
  return { under, onTop, modes, end: `${r.p.motor.mode} (${r.p.pos.x.toFixed(2)}, ${r.p.pos.y.toFixed(2)}, ${r.p.pos.z.toFixed(2)})` };
}
/** The take-off distance at which an open-ground flight's feet pass `h` FALLING. */
function takeoffFor(h: number, sprint: boolean, dj: number | null = null): number {
  const r = rig({ x: 0, y: 0, z: -40 }, { level: flat([]), settle: 0 });
  for (let i = 0; i < 40; i++) r.step({ yaw: 0 });
  const base: Action[] = sprint ? ['forward', 'sprint'] : ['forward'];
  for (let i = 0; i < 60; i++) r.step({ yaw: 0, down: base });
  const z0 = r.p.pos.z;
  let prevY = r.p.pos.y;
  for (let i = 0; i < 160; i++) {
    const pj = i === 0 || i === dj;
    r.step({ yaw: 0, down: [...base, ...(i < 14 || pj ? (['jump'] as Action[]) : [])], pressed: pj ? ['jump'] : [] });
    if (r.p.vel.y < 0 && prevY > h && r.p.pos.y <= h) return r.p.pos.z - z0 + BODY_R;
    prevY = r.p.pos.y;
  }
  throw new Error(`the flight never falls through ${h}`);
}
function phaseRig(level: (l: Level) => void): Rig {
  const kit = createCombatKit();
  kit.combat.ab.grant('phase');
  return rig({ x: 0, y: 0, z: -30 }, { level, combat: kit.combat, settle: 0 });
}

describe('AIR-STEP (A): the landing band — falling 0–40 cm under the top → on top', () => {
  for (const f of FACES)
    for (const sprint of [true, false])
      it(`${f.name}, ${sprint ? 'sprint' : 'run'} jump: forward, jump and Phase all end on top`, () => {
        const takeoff = takeoffFor(f.nominal, sprint);
        let n = 0;
        const fails: string[] = [];
        for (let d = 0.01; d <= 0.62 + 1e-9; d += 0.02) {
          const top = f.nominal + d; // (the trajectory fixed, the top moved up: the feet arrive about d under it)
          for (const resp of ['forward', 'jump', 'phase'] as const) {
            const r = phaseRig(flat(f.build(top)));
            const a = arrive(r, top, takeoff, sprint, resp);
            if (!a || a.under <= 0 || a.under > 0.4) continue;
            n++;
            if (!a.onTop) fails.push(`${resp} ${(a.under * 100).toFixed(1)} cm under: ${a.modes.join('→')} → ${a.end}`);
          }
        }
        expect(n).toBeGreaterThanOrEqual(30);
        expect(fails, fails.slice(0, 4).join(' | ')).toEqual([]);
      });
});

describe('AIR-STEP (D): a jump in a wall slide mantles a top ≤ 0.6 m above the feet when forward is held', () => {
  const deck = (t: number) => flat([{ id: 9002, box: box3(-6, 0, 0, 6, t, 8), material: 'wood' }]);
  it('falling 41–52 cm under a ≈ 2 m deck edge: jump with forward → on top; jump without forward → the wall jump (never on top)', () => {
    const takeoff = takeoffFor(1.9, true);
    let n = 0;
    for (let d = 0.42; d <= 0.80 + 1e-9; d += 0.02) {
      const top = 1.9 + d;
      const a = arrive(phaseRig(deck(top)), top, takeoff, true, 'jump');
      const b = arrive(phaseRig(deck(top)), top, takeoff, true, 'jumpNoForward');
      if (!a || !b || a.under <= 0.41 || a.under > 0.52) continue;
      n++;
      expect(a.modes, `${d}`).toContain('wallSlide');
      expect(a.modes, `${d}`).toContain('mantle');
      expect(a.onTop, `${d}: ${a.modes.join('→')}`).toBe(true);
      expect(b.onTop, `${d} no forward: ${b.modes.join('→')}`).toBe(false);
      expect(b.modes.includes('mantle'), `${d} no forward`).toBe(false);
    }
    expect(n).toBeGreaterThanOrEqual(3);
  });
  it('a jump BUFFERED just before the contact (double jump spent), the top 41–52 cm up: mantles, not a wall jump away', () => {
    // (the press lands ≈ 1–2 ticks before the face: no double jump left, so it waits and fires on the wall slide's
    //  first step — it follows the same rule as a press in the slide)
    const takeoff = takeoffFor(1.9, true, 8);
    let n = 0;
    for (let d = 0.42; d <= 0.80 + 1e-9; d += 0.02) {
      const top = 1.9 + d;
      const a = arrive(phaseRig(deck(top)), top, takeoff, true, 'forward', 8, [], 0.3);
      if (!a || a.under <= 0.41 || a.under > 0.52 || !a.modes.includes('wallSlide')) continue;
      n++;
      expect(a.modes, `${d}: ${a.modes.join('→')} → ${a.end}`).toContain('mantle');
      expect(a.onTop, `${d}: ${a.modes.join('→')} → ${a.end}`).toBe(true);
    }
    expect(n).toBeGreaterThanOrEqual(2);
  });
});

describe('AIR-STEP (A) never onto a trunk or ward top', () => {
  it('falling 5–35 cm under a 1 m trunk column and a 1 m ward slab: never stands on it', () => {
    const takeoff = takeoffFor(1.0, true);
    for (const kind of ['trunk', 'ward'] as const)
      for (let d = 0.05; d <= 0.35 + 1e-9; d += 0.05) {
        const top = 1.0 + d;
        const s: Solid = kind === 'trunk'
          ? { id: 9101, box: box3(-0.3, 0, 0, 0.3, top, 0.6), material: 'wood', shape: 'cylinder', tag: 'trunk', climbable: false }
          : { id: 9102, box: box3(-6, 0, 0, 6, top, 0.4), material: 'stone', tag: 'ward' };
        const r = phaseRig(flat([s]));
        const a = arrive(r, top, takeoff, true, 'forward');
        if (!a) continue;
        expect(a.onTop, `${kind} ${d}: ${a.modes.join('→')} → ${a.end}`).toBe(false);
      }
  });
});
