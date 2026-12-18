// R4 — the Sol review of ecb1701 (reviewer 4a68318a): B1 stairs (one riser per snap, from the current feet; never
// airborne), B2 shallows (no skim started by an attack step), S1 the throw mark names the first body it would hit, S2
// no sticky pick across death, S3 a plunge stamps lastAttackAt at its press; plus the widened projectile kinds.
import { describe, expect, it } from 'vitest';
import type { Level, ProjectileView } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { clamp } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { createPlayer } from '../player';
import { throwShuriken } from '../shared/enemy';
import type { PlayerOptions } from '../shared/player';
import { chestOf } from '../shared/targeting';
import { TrainingDummy } from '../shared/testing/stubs';
import { COMBAT } from '../shared/tuning';
import { DEPTH_OFF } from './depth';
import { AT, dummy, makeArena, stepAt, useDepth, wall } from './testing';

const real = (o: PlayerOptions) => createPlayer(o);
type Arena = ReturnType<typeof makeArena>;
const ALL_ON = { whiffCost: true, rhythm: true, riposte: true, footPlant: true, throwAuto: true };
const flatDist = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.z - b.z);
const windows = (w: Arena) => w.log.filter((e) => (e[0] as string) === 'swipeWindow').length;
const throwTarget = (w: Arena) => (w.kit.combat.hud() as { throwTarget?: Vec3 | null }).throwTarget ?? null;

type Move = 'swipe 1' | 'swipe 2' | 'swipe 3' | 'riposte' | 'spin' | 'sprint' | 'slide';
interface Track {
  dist: number;
  airborne: number;
  skimmed: boolean;
}

/**
 * Play `move` with no target, facing +Z. Sprint / slide first run up from where the arena spawned the player to
 * `pressZ`; the others start where they stand. Returns the move's own horizontal travel, how many steps the body was
 * airborne from the press to the move's end, and whether a skim ever started.
 */
function play(w: Arena, move: Move, pressZ = 0): Track {
  w.settle();
  let airborne = 0;
  let skimmed = false;
  const watch = () => {
    if (!w.m.grounded && w.m.mode !== 'swim') airborne++;
    if (w.m.skimming) skimmed = true;
  };
  const until = () => {
    let n = 0;
    while (w.kit.combat.phase() !== 'idle' && n++ < 150) {
      w.step();
      watch();
    }
  };
  if (move === 'sprint' || move === 'slide') {
    let n = 0;
    while (w.p.pos.z < pressZ - (move === 'slide' ? 1.6 : 0) && n++ < 400) w.step(w.input(['forward', 'sprint']));
    if (move === 'slide') {
      w.step(w.input(['forward', 'sprint', 'sneak'], ['sneak']));
      n = 0;
      while ((w.m.mode !== 'slide' || w.m.modeTime < COMBAT.slideAttack.minSlideTime) && n++ < 40) w.step(w.input(['forward', 'sneak']));
    }
    const p0 = { ...w.p.pos };
    w.step(w.input(move === 'slide' ? ['forward', 'sneak'] : ['forward', 'sprint'], ['attack']));
    watch();
    n = 0;
    while (w.kit.combat.phase() !== 'idle' && n++ < 150) {
      w.step();
      watch();
    }
    return { dist: flatDist(p0, w.p.pos), airborne, skimmed };
  }
  if (move === 'spin') {
    w.step(w.input([], ['attack']));
    w.step(w.input(['attack']), stepAt(COMBAT.chargeFull) + 2);
    const p0 = { ...w.p.pos };
    w.step(w.input([], [], ['attack']));
    watch();
    until();
    return { dist: flatDist(p0, w.p.pos), airborne, skimmed };
  }
  if (move === 'riposte') {
    w.sim.events.emit('perfectDodge', { id: w.p.id, pos: { ...w.p.pos } });
    const p0 = { ...w.p.pos };
    w.tap('attack');
    watch();
    until();
    return { dist: flatDist(p0, w.p.pos), airborne, skimmed };
  }
  const k = Number(move.slice(-1));
  let p0 = { ...w.p.pos };
  for (let s = 0; s < k; s++) {
    if (s > 0) {
      const seen = windows(w);
      let n = 0;
      while (windows(w) === seen && n++ < 60) {
        w.step();
        watch();
      }
      w.step();
      watch();
    }
    p0 = { ...w.p.pos };
    airborne = 0;
    w.tap('attack');
    watch();
  }
  let n = 0;
  while ((w.directives.at(-1)?.anim as { attackPhase?: string } | undefined)?.attackPhase !== 'recovery' && n++ < 60) {
    w.step();
    watch();
  }
  w.step(emptyInput(), 2);
  return { dist: flatDist(p0, w.p.pos), airborne, skimmed };
}

const MOVES: Move[] = ['swipe 1', 'swipe 2', 'swipe 3', 'riposte', 'spin', 'sprint', 'slide'];
/** Flat ground reference (sprint / slide: the same run-up from z −12). */
const flatRef = (m: Move) => play(makeArena(real, AT(-20, m === 'sprint' || m === 'slide' ? -12 : 0), 0), m).dist;

describe('B1: stairs down — one riser per snap, measured from the feet; never airborne', () => {
  useDepth(ALL_ON);
  // ten treads 0.45 m deep, 0.25 m risers, descending toward +Z from y 3; the top tread runs back to z −14 (run-ups);
  // `shift` moves the riser phase (the "shifted fixture")
  const stairs = (shift: number) => (l: Level) => {
    for (let k = 0; k < 10; k++) l.solids.push(wall(9990 + k, -24, 0, k === 0 ? -14 : -1 + shift + 0.45 * k, -16, 3 - 0.25 * k, -1 + shift + 0.45 * (k + 1)) as never);
  };
  for (const shift of [0, 0.2]) {
    it(`fixture shift ${shift} m: all seven moves travel 80–110 % of flat ground, with no airborne frame`, () => {
      const rows: string[] = [];
      for (const m of MOVES) {
        const f = flatRef(m);
        const sprinting = m === 'sprint' || m === 'slide';
        const t = play(makeArena(real, AT(-20, sprinting ? -12 : -0.6, 3), 0, [], stairs(shift)), m, -0.6);
        rows.push(`${m} ${t.dist.toFixed(2)}/${f.toFixed(2)} air ${t.airborne}`);
        expect(t.dist / f, `${m}: ${t.dist.toFixed(3)} vs flat ${f.toFixed(3)}`).toBeGreaterThanOrEqual(0.8);
        expect(t.dist / f, `${m}`).toBeLessThanOrEqual(1.1);
        expect(t.airborne, `${m}: airborne steps`).toBe(0);
      }
      console.log(`[stairs shift ${shift}] ${rows.join(' · ')}`);
    });
  }
});

describe('B2: shallow water — an attack step never starts a skim', () => {
  useDepth(ALL_ON);
  // a 0.15-grade bank from z 0 into water `depth` deep (a calm river over everything ahead)
  const bank = (depth: number) => (l: Level) => {
    l.terrain = terrainFromFn(-60, -30, 1, 81, 91, (_x, z) => -0.15 * clamp(z, 0, depth / 0.15));
    l.rivers = [{ points: [{ x: -100, y: 30 }, { x: 100, y: 30 }], widths: [58, 58], surfaceY: [0, 0], flow: 0 }];
  };
  it('0.02 / 0.08 / 0.19 m × spin, swipe 3, riposte, sprint attack: no skim, travel ≤ 110 % of flat', () => {
    const rows: string[] = [];
    for (const depth of [0.02, 0.08, 0.19]) {
      for (const m of ['spin', 'swipe 3', 'riposte', 'sprint'] as Move[]) {
        const f = flatRef(m);
        const t = play(makeArena(real, AT(-20, m === 'sprint' ? -12 : -0.2), 0, [], bank(depth)), m, -0.6);
        rows.push(`${depth} m ${m} ${t.dist.toFixed(2)}/${f.toFixed(2)}${t.skimmed ? ' SKIM' : ''}`);
        expect(t.skimmed, `${depth} m ${m}`).toBe(false);
        expect(t.dist / f, `${depth} m ${m}: ${t.dist.toFixed(3)} vs ${f.toFixed(3)}`).toBeLessThanOrEqual(1.1);
      }
    }
    console.log(`[shallows] ${rows.join(' · ')}`);
  });
});

describe('S1–S4', () => {
  useDepth(ALL_ON);
  const view = (w: Arena, pressed: string[] = []) => {
    const i = w.input([], pressed as never);
    const c = chestOf(w.p);
    i.cameraPos = { x: c.x, y: c.y + 0.4, z: c.z - 3 };
    i.aimDir = { x: 0, y: 0, z: 1 };
    i.cameraYaw = 0;
    return i;
  };

  it('S1: locked on a dummy 15 m ahead with another directly in line at 7 m — the mark names the near one, which takes the hit', () => {
    const w = makeArena(real, AT(-20, 0), 0, [dummy(50, AT(-20, 15), { hp: 999 }), dummy(51, AT(-30, 30), { hp: 999 })]);
    w.settle();
    w.step(view(w, ['lock']));
    expect(w.kit.combat.lock.target?.id).toBe(50);
    w.ds[1].pos = { x: -20, y: 0, z: 7 };
    w.step(view(w));
    expect(flatDist(throwTarget(w)!, chestOf(w.ds[1]))).toBeLessThan(1e-6);
    w.step(view(w, ['throw']));
    w.step(view(w), 60);
    expect(w.events('hit').map((h) => h.targetId)).toEqual([51]);
  });

  it('S2: death clears the sticky auto pick, the throw state and the occlusion clock', () => {
    const w = makeArena(real, AT(-20, 0), 0, [dummy(50, AT(-20, 8), { hp: 999 })]);
    w.settle();
    w.step(view(w));
    const c = w.kit.combat as unknown as { autoAim: { target: unknown }; lockOccludedT: number; throwPossible: boolean };
    expect(c.autoAim.target).not.toBeNull();
    w.kit.combat.interrupt('dead');
    expect(c.autoAim.target).toBeNull();
    expect(c.throwPossible).toBe(false);
    expect(c.lockOccludedT).toBe(0);
  });

  it('S3: a plunge stamps lastAttackAt on the press, not at the impact', () => {
    const w = makeArena(real, AT(-20, 0, 6), 0, [dummy(50, AT(-20, 1.0), { awareness: 'unaware', hp: 30 })]);
    let n = 0;
    while (w.kit.combat.hud().prompt !== 'Assassinate' && n++ < 60) w.step();
    expect(w.kit.combat.hud().prompt).toBe('Assassinate');
    const c = w.kit.combat as unknown as { lastAttackAt: number };
    expect(c.lastAttackAt).toBe(-Infinity);
    w.step(w.input([], ['attack']));
    expect(w.kit.combat.phase()).toBe('plunge');
    expect(Number.isFinite(c.lastAttackAt)).toBe(true);
  });

  it('S4: DEPTH_OFF turns the auto-aim off too', () => {
    expect(DEPTH_OFF.throwAuto).toBe(false);
  });

  it("every contract projectile kind flies with the same rules (cleaver, fireBolt, kunai): it hits, it sticks pointing along its flight", () => {
    for (const kind of ['cleaver', 'fireBolt', 'kunai'] as ProjectileView['kind'][]) {
      const w = makeArena(real, AT(-20, 0), 0, [], (l) => l.solids.push(wall(9997, -22, 0, 6, -18, 4, 6.3) as never));
      w.settle();
      const p = throwShuriken(w.sim.context(emptyInput(), FIXED_DT), w.kit.shuriken, { ownerId: 900, faction: 'enemy', pos: { x: -20, y: 1.2, z: 1 }, vel: { x: 0, y: 0, z: 20 }, damage: 1, hitKind: 'enemyShuriken', gravity: 0, kind: kind as never, radius: 0.2 });
      w.step(emptyInput(), 30);
      const v = p.view();
      expect(v.kind, kind).toBe(kind);
      expect(v.stuck, kind).toBe(true);
      if (kind !== 'cleaver') expect(v.vel.z, kind).toBeGreaterThan(0); // pointed kinds keep their direction (1 mm/s)
    }
  });
});

/** A dummy whose CharacterView presence the test sets (a phantom mid-teleport, the Ronin's feint). */
class FadingDummy extends TrainingDummy {
  presence = 1;
  override view() {
    return { ...super.view(), presence: this.presence };
  }
}

describe('R4: an UNSEEN lock target is aimed at where it was last seen (presence < PHANTOM.hittablePresence)', () => {
  useDepth(ALL_ON);
  const lockView = (w: Arena, pressed: string[] = []) => {
    const i = w.input([], pressed as never);
    const c = chestOf(w.p);
    i.cameraPos = { x: c.x, y: c.y + 0.4, z: c.z - 3 };
    i.aimDir = { x: 0, y: 0, z: 1 };
    i.cameraYaw = 0;
    return i;
  };
  /** Lock a fading dummy 8 m ahead, then fade it out and move its body to `to` while unseen. */
  const setup = (to: Vec3) => {
    const w = makeArena(real, AT(-20, 0), 0);
    const d = new FadingDummy(dummy(50, AT(-20, 8), { hp: 999 }));
    w.sim.add(d);
    w.settle();
    w.step(lockView(w, ['lock']));
    expect(w.kit.combat.lock.target?.id).toBe(50);
    const frozen = chestOf(d);
    d.presence = 0;
    d.pos = { ...to };
    return { w, d, frozen };
  };
  const bearing = (from: Vec3, to: Vec3) => Math.atan2(to.x - from.x, to.z - from.z);
  const angle = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

  it('unseen 0.5 s with the body 6 m aside: swipe yaw, faceYaw, the throw and hud.lockOn stay on the frozen point (> 30° from the live bearing); the lock survives; all follow the live target when it reappears', () => {
    const { w, d, frozen } = setup(AT(-14, 8));
    const seen: { snap?: number; face: number[]; throwDir?: Vec3 } = { face: [] };
    w.clear();
    w.step(lockView(w, ['attack']));
    seen.snap = w.directives.at(-1)!.snapYaw;
    for (let k = 0; k < stepAt(0.5) - 2; k++) {
      w.step(lockView(w, k === 10 ? ['throw'] : []));
      const dd = w.directives.at(-1)!;
      if (dd.faceYaw !== undefined) seen.face.push(dd.faceYaw);
      const lo = w.kit.combat.hud().lockOn!;
      expect(flatDist(lo, frozen), `hud.lockOn at ${k}`).toBeLessThan(1e-6);
      expect(w.kit.combat.lock.target?.id).toBe(50);
    }
    const thr = w.events('throw')[0];
    expect(thr).toBeDefined();
    const live = bearing(w.p.pos, d.pos);
    expect(angle(seen.snap!, live)).toBeGreaterThan((30 * Math.PI) / 180);
    expect(angle(seen.snap!, bearing(w.p.pos, frozen))).toBeLessThan(0.05);
    expect(seen.face.length).toBeGreaterThan(0);
    for (const f of seen.face) expect(angle(f, live)).toBeGreaterThan((30 * Math.PI) / 180);
    expect(angle(Math.atan2(thr.vel.x, thr.vel.z), live)).toBeGreaterThan((30 * Math.PI) / 180);
    // it reappears: everything follows the live target on that step
    d.presence = 1;
    w.step(lockView(w, ['attack']));
    expect(flatDist(w.kit.combat.hud().lockOn!, chestOf(d))).toBeLessThan(1e-6);
    const snap2 = w.directives.filter((x) => x.snapYaw !== undefined).at(-1)?.snapYaw;
    if (w.kit.combat.phase() === 'swipe' && snap2 !== undefined && w.directives.at(-1)!.snapYaw !== undefined) expect(angle(snap2, bearing(w.p.pos, d.pos))).toBeLessThan(0.05);
    const f2 = w.directives.at(-1)!.faceYaw;
    if (f2 !== undefined) expect(angle(f2, bearing(w.p.pos, d.pos))).toBeLessThan(0.05);
  });

  it('the feint: three decoy exits — nothing combat publishes while the target is unseen tells them apart', () => {
    const runs = [AT(-26, 6), AT(-14, 9), AT(-20, 14)].map((to) => {
      const { w } = setup(to);
      const out: string[] = [];
      for (let k = 0; k < 24; k++) {
        w.step(lockView(w, k === 2 ? ['attack'] : k === 12 ? ['throw'] : []));
        const dd = w.directives.at(-1)!;
        const hud = w.kit.combat.hud() as { lockOn: Vec3 | null; throwTarget?: Vec3 | null; affordances?: string[] };
        const r = (v?: number) => (v === undefined ? '-' : v.toFixed(6));
        out.push([r(dd.faceYaw), r(dd.snapYaw), dd.setVelXZ ? `${r(dd.setVelXZ.x)},${r(dd.setVelXZ.z)}` : '-', hud.lockOn ? `${r(hud.lockOn.x)},${r(hud.lockOn.z)}` : '-', hud.throwTarget ? 'mark' : '-', (hud.affordances ?? []).join('+')].join(' '));
      }
      const t = w.events('throw')[0];
      out.push(t ? `${t.vel.x.toFixed(6)},${t.vel.y.toFixed(6)},${t.vel.z.toFixed(6)}` : 'no throw');
      return out.join('\n');
    });
    expect(runs[1]).toBe(runs[0]);
    expect(runs[2]).toBe(runs[0]);
  });
});

describe('R5 B2: a walkable 0.30 m kerb is one legal step; 0.31 m stops the step', () => {
  useDepth(ALL_ON);
  // a platform ending at z 0 (its top `h`), flat ground below; the run-up for sprint / slide is on the platform
  const kerb = (h: number) => (l: Level) => l.solids.push(wall(9985, -24, 0, -14, -16, h, 0) as never);
  for (const h of [0.3, 0.31]) {
    it(`kerb ${h} m: all seven moves ${h <= 0.3 ? 'travel their full distance, never airborne' : 'stop at the edge'}`, () => {
      const rows: string[] = [];
      for (const m of MOVES) {
        const f = flatRef(m);
        const sprinting = m === 'sprint' || m === 'slide';
        const w = makeArena(real, AT(-20, sprinting ? -12 : -0.6, h), 0, [], kerb(h));
        const t = play(w, m, -0.6);
        rows.push(`${m} ${t.dist.toFixed(2)}/${f.toFixed(2)}`);
        if (h <= 0.3) {
          expect(t.dist / f, `${m}: ${t.dist.toFixed(3)} vs ${f.toFixed(3)}`).toBeGreaterThanOrEqual(0.95);
          expect(t.airborne, `${m} airborne`).toBe(0);
        } else {
          expect(w.p.pos.y, `${m} stays on the platform`).toBeGreaterThan(h - 0.01);
          expect(w.p.pos.z, `${m}`).toBeLessThan(0.05);
        }
      }
      console.log(`[kerb ${h}] ${rows.join(' · ')}`);
    });
  }
});
