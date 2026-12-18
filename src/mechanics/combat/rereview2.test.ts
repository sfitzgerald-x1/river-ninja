// Regressions for the Sol review of ecc1daa (reviewer 4a68318a): B1 downhill steps, B2 a live lock owns the swipe's
// yaw, S2 the cutArrow cue never advertises a press another action takes, S3 an occluded lock and the throw, S4 a water
// edge ends an attack step. (B4 roof matrix / valley repro: rereview.test.ts.)
import { describe, expect, it } from 'vitest';
import type { ControlCue, InputState, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { clamp } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { createPlayer } from '../player';
import { throwShuriken } from '../shared/enemy';
import type { PlayerOptions } from '../shared/player';
import { chestOf } from '../shared/targeting';
import { COMBAT } from '../shared/tuning';
import { AT, dummy, makeArena, stepAt, useDepth, wall } from './testing';

const real = (o: PlayerOptions) => createPlayer(o);
type Arena = ReturnType<typeof makeArena>;
const ALL_ON = { whiffCost: true, rhythm: true, riposte: true, footPlant: true, throwAuto: true };
const cues = (w: Arena): ControlCue[] => (w.kit.combat.hud() as { affordances?: ControlCue[] }).affordances ?? [];
const throwTarget = (w: Arena) => (w.kit.combat.hud() as { throwTarget?: Vec3 | null }).throwTarget ?? null;
const flatDist = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.z - b.z);
const D = (deg: number) => (deg * Math.PI) / 180;
const windows = (w: Arena) => w.log.filter((e) => (e[0] as string) === 'swipeWindow').length;

type Move = 'swipe 1' | 'swipe 2' | 'swipe 3' | 'riposte' | 'spin';
const MOVES: Move[] = ['swipe 1', 'swipe 2', 'swipe 3', 'riposte', 'spin'];

/** Play `move` (no target) and return the horizontal distance the move itself carried the body. */
function moveDistance(w: Arena, move: Move): number {
  w.settle();
  const settle = () => {
    let n = 0;
    while (w.kit.combat.phase() !== 'idle' && n++ < 120) w.step();
  };
  if (move === 'spin') {
    w.step(w.input([], ['attack']));
    w.step(w.input(['attack']), stepAt(COMBAT.chargeFull) + 2);
    const p0 = { ...w.p.pos };
    w.step(w.input([], [], ['attack']));
    settle();
    return flatDist(p0, w.p.pos);
  }
  if (move === 'riposte') {
    w.sim.events.emit('perfectDodge', { id: w.p.id, pos: { ...w.p.pos } });
    const p0 = { ...w.p.pos };
    w.tap('attack');
    settle();
    return flatDist(p0, w.p.pos);
  }
  const k = Number(move.slice(-1));
  let p0 = { ...w.p.pos };
  for (let s = 0; s < k; s++) {
    if (s > 0) {
      const seen = windows(w);
      let n = 0;
      while (windows(w) === seen && n++ < 60) w.step();
      w.step();
    }
    p0 = { ...w.p.pos };
    w.tap('attack');
  }
  // until this swipe's recovery (the step is complete by then), plus two steps of the planted body
  let n = 0;
  while ((w.directives.at(-1)?.anim as { attackPhase?: string } | undefined)?.attackPhase !== 'recovery' && n++ < 60) w.step();
  w.step(emptyInput(), 2);
  return flatDist(p0, w.p.pos);
}

/** A slope falling toward +Z at `deg` (feet at y 10 at z 0), the player facing down it. */
const downhill = (deg: number) => (l: Level) => {
  const g = Math.tan(D(deg));
  l.terrain = terrainFromFn(-60, -30, 1, 81, 61, (_x, z) => 10 - g * clamp(z, -20, 30));
};

describe('B1: stepped attacks go DOWN slopes and stairs (the support footprint, not a centre sample)', () => {
  useDepth(ALL_ON);
  it('downhill 15° / 25° / 35° / 45° × swipe 1–3, riposte, spin: the full distance (± 10 % of flat ground)', () => {
    const flat: Record<string, number> = {};
    for (const m of MOVES) flat[m] = moveDistance(makeArena(real, AT(-20, 0), 0), m);
    const rows: string[] = [];
    for (const deg of [15, 25, 35, 45]) {
      const row: string[] = [];
      for (const m of MOVES) {
        const d = moveDistance(makeArena(real, AT(-20, 0, 10), 0, [], downhill(deg)), m);
        row.push(`${m} ${d.toFixed(2)}/${flat[m].toFixed(2)}`);
        expect(d / flat[m], `${deg}° ${m}: ${d.toFixed(3)} vs flat ${flat[m].toFixed(3)}`).toBeGreaterThanOrEqual(0.9);
        expect(d / flat[m], `${deg}° ${m}`).toBeLessThanOrEqual(1.1);
      }
      rows.push(`${deg}°: ${row.join(' · ')}`);
    }
    console.log(`[downhill]\n${rows.join('\n')}`);
  });

  it('stairs down (0.25 m risers, 0.45 m treads): swipe 3 and the spin step their full distance; a ≥ 1 m ledge still stops them', () => {
    const stairs = (l: Level) => {
      for (let k = 0; k < 10; k++) l.solids.push(wall(9990 + k, -24, 0, -1 + 0.45 * k - (k === 0 ? 3 : 0), -16, 3 - 0.25 * k, -1 + 0.45 * (k + 1)) as never);
    };
    for (const m of ['swipe 3', 'spin'] as Move[]) {
      const f = moveDistance(makeArena(real, AT(-20, 0), 0), m);
      const d = moveDistance(makeArena(real, AT(-20, -0.6, 3), 0, [], stairs), m);
      expect(d / f, `${m}: ${d.toFixed(3)} vs flat ${f.toFixed(3)}`).toBeGreaterThanOrEqual(0.9);
    }
    // a 3 m platform whose edge is 0.3 m ahead: nothing goes over it
    const edge = (l: Level) => l.solids.push(wall(9989, -24, 0, -6, -16, 3, 0.3) as never);
    for (const m of MOVES) {
      const w = makeArena(real, AT(-20, 0, 3), 0, [], edge);
      moveDistance(w, m);
      expect(w.p.pos.y, m).toBeGreaterThan(2.9);
    }
  });
});

describe('B2: a live lock owns the swipe yaw', () => {
  useDepth(ALL_ON);
  it('lock a dummy 8 m ahead, a second 1.3 m right / 1.5 m ahead: the swipe snaps toward the LOCK and free-steps toward it; unlocked, the soft target wins', () => {
    for (const locked of [true, false]) {
      const w = makeArena(real, AT(-20, 0), 0, [dummy(50, AT(-20, 8), { hp: 999 }), dummy(51, AT(-21.3, 1.5), { hp: 999 })]);
      w.settle();
      if (locked) {
        const i = w.input([], ['lock']);
        i.cameraPos = { x: -20, y: 2.5, z: -5 };
        w.step(i);
        expect(w.kit.combat.lock.target?.id).toBe(50);
      }
      w.clear();
      const p0 = { ...w.p.pos };
      w.tap('attack');
      const snap = w.directives.find((d) => d.snapYaw !== undefined)!.snapYaw!;
      if (locked) {
        expect(Math.abs(snap)).toBeLessThan(0.02); // straight at the lock (+Z)
        let n = 0;
        while (w.kit.combat.phase() !== 'idle' && n++ < 60) w.step();
        expect(Math.abs(w.p.yaw)).toBeLessThan(0.05);
        expect(flatDist(p0, w.p.pos)).toBeCloseTo(COMBAT.swipeStepFree[0], 1); // the lock is beyond the lunge: a free step toward it
      } else expect(snap).toBeCloseTo(Math.atan2(-1.3, 1.5), 1);
    }
  });
});

describe('S2: the cutArrow cue never advertises a press that another action would take', () => {
  useDepth(ALL_ON);
  it('sneaking behind an unaware dummy with an arrow inbound from 12 m: never "Assassinate" and cutArrow together', () => {
    const w = makeArena(real, AT(-20, 0), 0, [dummy(50, AT(-20, 1.6), { awareness: 'unaware', yaw: 0, hp: 999 })]);
    w.settle();
    w.step(w.input(['sneak']), 12);
    expect(w.kit.combat.hud().prompt).toBe('Assassinate');
    throwShuriken(w.sim.context(emptyInput(), FIXED_DT), w.kit.shuriken, { ownerId: 900, faction: 'neutral' as never, pos: { x: -20.6, y: 1.1, z: 12 }, vel: { x: 0, y: 0, z: -34 }, damage: 1, hitKind: 'enemyArrow', gravity: 0, kind: 'arrow', radius: 0.12, life: 1.6 });
    let both = 0;
    let prompts = 0;
    for (let k = 0; k < 24; k++) {
      w.step(w.input(['sneak']));
      if (w.kit.combat.hud().prompt === 'Assassinate') {
        prompts++;
        if (cues(w).includes('cutArrow')) both++;
      }
    }
    expect(prompts).toBeGreaterThan(0);
    expect(both).toBe(0);
  });
});

describe('S3: an occluded lock and the throw', () => {
  useDepth(ALL_ON);
  const view = (w: Arena, pressed: string[] = []): InputState => {
    const i = w.input([], pressed as never);
    const c = chestOf(w.p);
    i.cameraPos = { x: c.x, y: c.y + 0.4, z: c.z - 3 };
    i.aimDir = { x: 0, y: 0, z: 1 };
    i.cameraYaw = 0;
    return i;
  };
  it('locked behind a gate with a visible enemy off-axis: no throw cue / mark at first; after LOCK_THROW_YIELD the throw goes to the visible one (the camera lock is kept)', () => {
    const w = makeArena(real, AT(-20, 0), 0, [dummy(50, AT(-20, 4), { hp: 999 }), dummy(51, AT(-17, 5), { hp: 999 })]);
    w.settle();
    w.step(view(w, ['lock']));
    expect(w.kit.combat.lock.target?.id).toBe(50);
    w.sim.physics.addSolid(wall(9995, -20.8, 0, 2.0, -19.2, 3, 2.2));
    w.step(view(w));
    expect(cues(w)).not.toContain('throw');
    expect(throwTarget(w)).toBeNull();
    w.step(view(w), stepAt(0.5) + 2);
    expect(w.kit.combat.lock.target?.id).toBe(50);
    const mark = throwTarget(w)!;
    expect(mark).not.toBeNull();
    expect(flatDist(mark, chestOf(w.ds[1]))).toBeLessThan(1e-6);
    expect(cues(w)).toContain('throw');
    w.step(view(w, ['throw']));
    w.step(view(w), 60);
    expect(w.events('hit').map((h) => h.targetId)).toEqual([51]);
  });
});

describe('S4: a water edge ahead ends a stepped attack (the motor would skim off on it)', () => {
  useDepth(ALL_ON);
  it('a full spin released down a 0.15-grade bank into 0.19 m of water travels ≤ 2.6 m', () => {
    const bank = (l: Level) => {
      l.terrain = terrainFromFn(-60, -30, 1, 81, 91, (_x, z) => -0.15 * clamp(z, 0, 1.27));
      l.rivers = [{ points: [{ x: -100, y: 30 }, { x: 100, y: 30 }], widths: [58, 58], surfaceY: [0, 0], flow: 0 }];
    };
    const w = makeArena(real, AT(-20, -0.2), 0, [], bank);
    expect(w.sim.physics.waterAt(-20, 3)?.depth).toBeCloseTo(0.19, 2);
    const d = moveDistance(w, 'spin');
    expect(d).toBeLessThanOrEqual(2.6);
  });
});
