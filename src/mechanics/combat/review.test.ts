// Regressions for the review of 6db7c3f (reviewer 224ad52a): B3 whiff lock + dodge buffer, B4 support sweep, S3
// interrupt hygiene, S4 monotonic progress / plantAt / attackPhase, S5 truthful cues, the rhythm clock under hit-stop,
// and the nits (arrow cut window, buffered spin release).
import { describe, expect, it } from 'vitest';
import type { ControlCue, InputState } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { createPlayer } from '../player';
import { deliverHit, makeHit } from '../shared/damage';
import { throwShuriken } from '../shared/enemy';
import type { MotorMode, PlayerOptions } from '../shared/player';
import { chestOf } from '../shared/targeting';
import { StubPlayer, type TrainingDummy } from '../shared/testing/stubs';
import { COMBAT, DROP } from '../shared/tuning';
import { DEPTH } from './depth';
import { DODGE_LOCK_BUFFER } from './playerCombat';
import { AT, dummy, makeArena, stepAt, useDepth, wall } from './testing';

const real = (o: PlayerOptions) => createPlayer(o);
const stub = (o: PlayerOptions) => new StubPlayer(o);
type Arena = ReturnType<typeof makeArena>;
const swipes = (w: Arena) => w.events('swipe') as { comboIndex: number; rhythm?: string }[];
const cues = (w: Arena): ControlCue[] => (w.kit.combat.hud() as { affordances?: ControlCue[] }).affordances ?? [];
const mode = (w: Arena): MotorMode => w.m.mode;
const windows = (w: Arena) => w.log.filter((e) => (e[0] as string) === 'swipeWindow');
const perfect = (w: Arena) => w.sim.events.emit('perfectDodge', { id: w.p.id, pos: { ...w.p.pos } });
const telegraphing = (d: TrainingDummy, kind: 'slash' | 'throw' = 'slash') => {
  const v0 = d.view.bind(d);
  d.view = () => ({ ...v0(), telegraph: kind });
};
/** Input with the camera behind the chest looking at `target`. */
const look = (w: Arena, target: Vec3, down: string[] = [], pressed: string[] = []): InputState => {
  const i = w.input(down as never, pressed as never);
  const c = chestOf(w.p);
  const cam = { x: c.x, y: c.y + 0.5, z: c.z - 3 };
  const d = { x: target.x - cam.x, y: target.y - cam.y, z: target.z - cam.z };
  const l = Math.hypot(d.x, d.y, d.z);
  i.cameraPos = cam;
  i.aimDir = { x: d.x / l, y: d.y / l, z: d.z / l };
  return i;
};
const ALL_ON = { whiffCost: true, rhythm: true, riposte: true, footPlant: true };

// ---------------------------------------------------------------------------------------------------------- B3
describe('B3: the whiff dodge lock belongs to combat (a buffered next swipe cannot shed it); a dodge in its last 0.1 s is buffered', () => {
  useDepth(ALL_ON);
  const s0 = COMBAT.swipes[0];
  /** Step index (from the press) of the first step after the whiff lock (allowDodge true again). */
  const lockEndOf = () => {
    const w = makeArena(real, AT(-20, 0), 0);
    w.settle();
    w.clear();
    w.tap('attack');
    w.step(emptyInput(), 40);
    const d = w.directives;
    const from = stepAt(s0.startup + s0.active);
    let k = from;
    while (k < d.length && d[k].allowDodge === false) k++;
    expect(k).toBeGreaterThan(from);
    return { start: from, end: k };
  };

  for (const how of ['attack + dodge together as the lock starts', 'attack buffered during the active frames, dodge as swipe 2 starts'] as const) {
    it(how, () => {
      const { start, end } = lockEndOf();
      const w = makeArena(real, AT(-20, 0), 0);
      w.settle();
      w.clear();
      w.step(w.input([], ['attack'])); // step 0
      const modes: MotorMode[] = [];
      for (let k = 1; k < end + 12; k++) {
        let i = emptyInput();
        if (how.startsWith('attack + dodge') && k === start) i = w.input([], ['attack', 'dodge']);
        if (!how.startsWith('attack + dodge') && k === 5) i = w.input([], ['attack']);
        if (!how.startsWith('attack + dodge') && k === stepAt(COMBAT.comboChainFrom)) i = w.input([], ['dodge']);
        w.step(i);
        modes.push(mode(w));
      }
      const d = w.directives;
      // a second swipe started inside the lock — and the lock held for all of it
      expect(swipes(w).length).toBeGreaterThanOrEqual(2);
      expect(d.slice(start, end).every((x) => x.allowDodge === false && x.allowJump === false)).toBe(true);
      expect(modes.slice(0, end - 1).includes('dodge')).toBe(false);
    });
  }

  it(`buffer window: a dodge pressed ≤ ${Math.round(DODGE_LOCK_BUFFER / FIXED_DT)} frames before the lock ends fires on the step it ends; earlier presses are dropped`, () => {
    const { start, end } = lockEndOf();
    const fired: number[] = [];
    for (let k = 1; k < end - start; k++) {
      const w = makeArena(real, AT(-20, 0), 0);
      w.settle();
      w.clear();
      w.step(w.input([], ['attack']));
      for (let s = 1; s < end - k; s++) w.step();
      w.step(w.input([], ['dodge'])); // pressed k steps before the lock ends
      for (let s = end - k + 1; s < end; s++) {
        w.step();
        expect(mode(w)).not.toBe('dodge');
      }
      w.step(); // the step the lock ends
      if (mode(w) === 'dodge') {
        fired.push(k);
        // A2.2: the directive itself requests it (MotorDirective.dodgeNow)
        expect((w.directives.at(-1) as { dodgeNow?: boolean }).dodgeNow).toBe(true);
      }
    }
    expect(fired).toEqual([1, 2, 3, 4, 5, 6]);
  });
});

// ---------------------------------------------------------------------------------------------------------- B4
describe('B4: an attack step never carries the player off a ledge or through thin cover (support swept along the whole step)', () => {
  useDepth(ALL_ON);
  // a 5 m platform whose edge is z = 0 (top for z −6 … 0)
  const platform = (l: { solids: unknown[] }) => (l.solids as ReturnType<typeof wall>[]).push(wall(9900, -26, 0, -6, -14, 5, 0));
  const DISTS = Array.from({ length: 14 }, (_, k) => 0.1 + 0.2 * k); // 0.1 … 2.7 m from the edge

  const riposteRun = (w: Arena) => {
    perfect(w);
    w.tap('attack');
    let maxZ = -Infinity;
    let minY = Infinity;
    let peak = 0;
    for (let k = 0; k < 60; k++) {
      w.step();
      maxZ = Math.max(maxZ, w.p.pos.z);
      minY = Math.min(minY, w.p.pos.y);
      const v = w.directives.at(-1)?.setVelXZ;
      if (v) peak = Math.max(peak, Math.hypot(v.x, v.z));
    }
    return { maxZ, minY, peak };
  };
  const spinRun = (w: Arena) => {
    w.step(w.input([], ['attack']));
    w.step(w.input(['attack']), stepAt(COMBAT.chargeFull) + 2);
    const z0 = w.p.pos.z;
    w.step(w.input([], [], ['attack']));
    let maxZ = -Infinity;
    let minY = Infinity;
    for (let k = 0; k < 60; k++) {
      w.step();
      maxZ = Math.max(maxZ, w.p.pos.z);
      minY = Math.min(minY, w.p.pos.y);
    }
    return { z0, maxZ, minY };
  };

  it('riposte at 14 distances from a 5 m edge: stays on top; its dash peaks ≤ 40 m/s', () => {
    for (const d of DISTS) {
      const w = makeArena(real, AT(-20, -d, 5), 0, [], platform as never);
      w.settle();
      w.clear();
      const r = riposteRun(w);
      expect(swipes(w)[0].rhythm, `${d}`).toBe('riposte');
      expect(r.minY, `${d} m`).toBeGreaterThan(4.9);
      expect(r.maxZ, `${d} m`).toBeLessThan(0);
      expect(r.peak).toBeLessThanOrEqual(40);
    }
  });

  it('charge spin at 14 distances from a 5 m edge: stays on top', () => {
    for (const d of DISTS) {
      const w = makeArena(real, AT(-20, -d - 1.3, 5), 0, [], platform as never);
      w.settle();
      const r = spinRun(w);
      expect(r.minY, `${d} m`).toBeGreaterThan(4.9);
      expect(r.maxZ, `${d} m`).toBeLessThan(0);
    }
  });

  it('no tunnelling: riposte and spin into 0.1 / 0.2 m fences and a gate closed at runtime', () => {
    for (const kind of ['fence 0.1', 'fence 0.2', 'gate'] as const) {
      for (const move of ['riposte', 'spin'] as const) {
        const th = kind === 'fence 0.1' ? 0.1 : kind === 'fence 0.2' ? 0.2 : 0.4;
        const zf = move === 'riposte' ? 1.2 : 2.6; // (the spin's swipe steps first)
        const fence = wall(9910, -22, 0, zf, -18, 2.5, zf + th);
        const w = makeArena(real, AT(-20, 0), 0, [], kind === 'gate' ? undefined : (l) => l.solids.push(fence));
        w.settle();
        if (kind === 'gate') w.sim.physics.addSolid(fence);
        const r = move === 'riposte' ? riposteRun(w) : spinRun(w);
        expect(r.maxZ, `${kind} ${move}`).toBeLessThan(zf);
      }
    }
  });
});

// ---------------------------------------------------------------------------------------------------------- S3
describe('S3: interrupt() leaves nothing behind (window, riposte, kick, cues)', () => {
  useDepth(ALL_ON);
  it('an unused riposte does not survive death / respawn (control: without them the swipe IS a riposte)', () => {
    for (const died of [false, true]) {
      const w = makeArena(real, AT(-20, 0), 0);
      w.settle();
      perfect(w);
      if (died) {
        w.kit.combat.interrupt('dead');
        w.kit.combat.interrupt('respawn');
      }
      w.clear();
      w.tap('attack');
      w.step(emptyInput(), 5);
      expect(swipes(w)[0].rhythm, `died ${died}`).toBe(died ? 'normal' : 'riposte');
    }
  });
  it('a swipe cancelled by a dodge or a hit never emits a later swipeWindow (control: uncancelled → one)', () => {
    for (const cancel of ['none', 'dodge', 'hurt'] as const) {
      const w = makeArena(real, AT(-20, 0), 0, [dummy(50, AT(-20, 1.8), { hp: 999 })]);
      w.settle();
      w.clear();
      w.tap('attack');
      w.step(emptyInput(), stepAt(COMBAT.comboChainFrom) - 1);
      if (cancel === 'dodge') w.step(w.input([], ['dodge']));
      if (cancel === 'hurt') deliverHit(w.sim.context(emptyInput(), FIXED_DT), w.p, makeHit(w.ds[0], w.p, { kind: 'enemySlash', damage: 1, knockback: 1 }));
      w.step(emptyInput(), 40);
      expect(windows(w).length, cancel).toBe(cancel === 'none' ? 1 : 0);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------- S4
describe('S4: animProgress is monotonic for timed, mashed, whiffed and riposte swipes; plantAt and attackPhase published', () => {
  useDepth(ALL_ON);
  type Anim = { anim: string; time: number; progress: number; comboIndex?: number; plantAt?: number; attackPhase?: string };
  /** The anim overrides of the swipe whose rhythm is `which`, in order. */
  const track = (w: Arena, index: number) => {
    const out: Anim[] = [];
    for (const d of w.directives) {
      const a = d.anim as Anim | undefined;
      if (a?.anim === 'swipe' && a.comboIndex === index) out.push(a);
    }
    // the last run of that index (time restarting = a new swipe)
    let s = out.length - 1;
    while (s > 0 && out[s - 1].time < out[s].time) s--;
    return out.slice(s);
  };
  const check = (seq: Anim[], label: string) => {
    expect(seq.length, label).toBeGreaterThan(5);
    const PH = ['startup', 'active', 'recovery'];
    for (let k = 1; k < seq.length; k++) {
      expect(seq[k].progress, `${label} step ${k}`).toBeGreaterThanOrEqual(seq[k - 1].progress);
      expect(PH.indexOf(seq[k].attackPhase!)).toBeGreaterThanOrEqual(PH.indexOf(seq[k - 1].attackPhase!));
    }
    expect(seq[0].attackPhase).toBe('startup');
    expect(seq.at(-1)!.attackPhase).toBe('recovery');
    expect(seq.at(-1)!.progress).toBeGreaterThan(0.9);
    expect(seq[0].plantAt).toBeGreaterThan(0);
    expect(seq.every((a) => a.plantAt === seq[0].plantAt)).toBe(true);
  };
  it('timed / mashed (a target to connect), whiffed, riposte', () => {
    // timed: swipe 2 pressed one step into its window
    const t = makeArena(real, AT(-20, 0), 0, [dummy(50, AT(-20, 2.2), { hp: 999 })]);
    t.settle();
    t.tap('attack');
    let n = 0;
    while (!windows(t).length && n++ < 60) t.step();
    t.step();
    t.tap('attack');
    t.step(emptyInput(), 40);
    expect(swipes(t)[1].rhythm).toBe('timed');
    check(track(t, 1), 'timed');
    // mashed: swipe 2 pressed 8 steps after the first
    const m = makeArena(real, AT(-20, 0), 0, [dummy(50, AT(-20, 2.2), { hp: 999 })]);
    m.settle();
    m.tap('attack');
    m.step(emptyInput(), 6);
    m.tap('attack');
    m.step(emptyInput(), 40);
    expect(swipes(m)[1].rhythm).toBe('mash');
    check(track(m, 1), 'mash');
    // whiffed (the longer recovery used to rewind progress)
    const wf = makeArena(real, AT(-20, 0), 0);
    wf.settle();
    wf.tap('attack');
    wf.step(emptyInput(), 40);
    check(track(wf, 0), 'whiff');
    // riposte
    const r = makeArena(real, AT(-20, 0), 0);
    r.settle();
    perfect(r);
    r.tap('attack');
    r.step(emptyInput(), 40);
    expect(swipes(r)[0].rhythm).toBe('riposte');
    check(track(r, 0), 'riposte');
  });
});

// ---------------------------------------------------------------------------------------------------------- rhythm
describe('RHYTHM vs HIT-STOP: the rhythm clock is real time (a host applying hit-stop does not move the window)', () => {
  useDepth(ALL_ON);
  /** Three presses at a fixed real cadence; a host that scales dt by timeScale events (as src/game/main.ts does). */
  const cadence = (rate: number, connect: boolean) => {
    const w = makeArena(real, AT(-20, 0), 0, connect ? [dummy(50, AT(-20, 1.8), { hp: 9999 })] : []);
    w.settle();
    let slowT = 0;
    let slowScale = 1;
    let froze = false;
    w.sim.events.on('timeScale', (e) => {
      slowScale = e.scale;
      slowT = e.duration;
      froze = true;
    });
    w.clear();
    const presses = [0, Math.round(60 / rate), Math.round(120 / rate)];
    for (let f = 0; f < presses[2] + 40; f++) {
      let dt = FIXED_DT;
      if (slowT > 0) {
        slowT -= FIXED_DT;
        dt = FIXED_DT * slowScale;
      }
      w.step(w.input([], presses.includes(f) ? ['attack'] : [], presses.includes(f - 1) ? ['attack'] : []), 1, dt);
    }
    return { rhythms: swipes(w).slice(1).map((s) => s.rhythm), froze };
  };
  it('cadences 2.8 – 5 presses / s classify the same with and without a connecting first hit (hit-stop)', () => {
    const table: string[] = [];
    for (const rate of [2.8, 3, 3.5, 4, 4.5, 5]) {
      const free = cadence(rate, false);
      const hit = cadence(rate, true);
      expect(hit.froze).toBe(true);
      expect(free.froze).toBe(false);
      table.push(`${rate}/s: no hit ${free.rhythms.join(',')} · hit ${hit.rhythms.join(',')}`);
      expect(hit.rhythms, `${rate}/s`).toEqual(free.rhythms);
      if (rate <= 4) expect(free.rhythms, `${rate}/s`).toEqual(['timed', 'timed']);
      else expect(free.rhythms, `${rate}/s`).toEqual(['mash', 'mash']);
    }
    console.log(`[rhythm cadence]\n${table.join('\n')}`);
  });
});

// ---------------------------------------------------------------------------------------------------------- S5
describe('S5: every cue uses the predicate of the action it advertises (no false positives)', () => {
  useDepth(ALL_ON);
  it('attack: not for a soft target above the blade band (control: the same target at the player\'s level)', () => {
    for (const high of [false, true]) {
      const w = makeArena(stub, AT(-20, 0), 0, [dummy(50, AT(-20, 2.0, high ? 2.2 : 0))], high ? (l) => l.solids.push(wall(9920, -21, 0, 1.4, -19, 2.2, 2.6)) : undefined);
      w.settle();
      expect(cues(w).includes('attack'), `high ${high}`).toBe(!high);
    }
  });
  it('attack: no stale timed window after an interruption (control: the window shows it)', () => {
    for (const interrupted of [false, true]) {
      const w = makeArena(stub, AT(-20, 0), 0);
      w.settle();
      w.tap('attack');
      let n = 0;
      while (!windows(w).length && n++ < 60) w.step();
      if (interrupted) w.kit.combat.interrupt('hurt');
      w.step();
      expect(cues(w).includes('attack'), `interrupted ${interrupted}`).toBe(!interrupted);
    }
  });
  it('charge: not for an alert enemy behind a wall or 3 m above (control: in sight at the player\'s level)', () => {
    for (const where of ['open', 'walled', 'above'] as const) {
      const w = makeArena(stub, AT(-20, 0), 0, [dummy(50, AT(-20, 4, where === 'above' ? 3 : 0), { awareness: 'alert' })], (l) => {
        if (where === 'walled') l.solids.push(wall(9921, -22, 0, 1.8, -18, 3, 2.2));
        if (where === 'above') l.solids.push(wall(9922, -21, 0, 3.4, -19, 3, 4.6));
      });
      w.settle();
      expect(cues(w).includes('charge'), where).toBe(where === 'open');
    }
  });
  it('throw: not while a throw is pending or cooling down (control: ready)', () => {
    const w = makeArena(stub, AT(-20, -8), 0, [dummy(50, AT(-20, 0))]);
    w.settle();
    const at = chestOf(w.ds[0]);
    w.step(look(w, at));
    expect(cues(w)).toContain('throw');
    w.step(look(w, at, [], ['throw'])); // pressed: pending until its release, then the cooldown
    expect(cues(w)).not.toContain('throw');
    let k = 0;
    while (cues(w).includes('throw') === false && k++ < 60) w.step(look(w, at));
    expect(k * FIXED_DT).toBeGreaterThanOrEqual(Math.max(COMBAT.throwCooldown, COMBAT.throwStartup) - 2 * FIXED_DT);
  });
  it('cutArrow: not for a projectile that cover stops first, nor one too close to cut before it hits (control: head-on in the open)', () => {
    for (const how of ['open', 'covered', 'too close'] as const) {
      const w = makeArena(stub, AT(-20, 0), 0, [], how === 'covered' ? (l) => l.solids.push(wall(9923, -22, 0, 2.5, -18, 3, 2.7)) : undefined);
      w.settle();
      const z = how === 'too close' ? 0.9 : 14;
      throwShuriken(w.sim.context(emptyInput(), FIXED_DT), w.kit.shuriken, { ownerId: 900, faction: 'enemy', pos: { x: -20, y: 1.1, z }, vel: { x: 0, y: 0, z: -22 }, damage: 1, hitKind: 'enemyShuriken', gravity: 0 });
      const seen: boolean[] = [];
      for (let k = 0; k < 40; k++) {
        w.step();
        seen.push(cues(w).includes('cutArrow'));
      }
      expect(seen.some(Boolean), how).toBe(how === 'open');
    }
  });
  it('dodge: not for a wind-up behind a wall, nor a slash wind-up out of its reach; yes for a throw wind-up in sight at 12 m', () => {
    for (const [z, kind, walled, on] of [
      [3, 'slash', false, true],
      [3, 'slash', true, false],
      [4.5, 'slash', false, false],
      [12, 'throw', false, true],
    ] as const) {
      const w = makeArena(stub, AT(-20, 0), 0, [dummy(50, AT(-20, z))], walled ? (l) => l.solids.push(wall(9924, -22, 0, 1.4, -18, 3, 1.6)) : undefined);
      telegraphing(w.ds[0], kind);
      w.settle();
      expect(cues(w).includes('dodge'), `${z} m ${kind} walled ${walled}`).toBe(on);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------- nits
describe('nits', () => {
  useDepth(ALL_ON);
  it('the head-on arrow cut window (18 m, 34 m/s) is at least 8 ticks (133 ms) — the accepted range', () => {
    const cut: number[] = [];
    for (let k = 0; k < 32; k++) {
      const w = makeArena(stub, AT(-20, 0), 0);
      w.settle();
      const s = throwShuriken(w.sim.context(emptyInput(), FIXED_DT), w.kit.shuriken, { ownerId: 900, faction: 'enemy', pos: { x: -20, y: 1.1, z: 18 }, vel: { x: 0, y: 0, z: -34 }, damage: 1, hitKind: 'enemyArrow', gravity: 0, kind: 'arrow', radius: 0.12, life: 1.6 });
      w.step(emptyInput(), k);
      w.tap('attack');
      w.step(emptyInput(), 30);
      if (w.events('deflect').some((e) => e.targetId === s.id)) cut.push(k);
    }
    expect(cut.length).toBeGreaterThanOrEqual(8);
    expect(cut.at(-1)! - cut[0] + 1).toBe(cut.length); // one contiguous band
  });
  it('a charge release while a WHIFFED swipe still recovers is kept: the spin starts as that swipe ends (ticks 18 – 25)', () => {
    for (const rel of [18, 21, 25]) {
      const w = makeArena(real, AT(-20, 0), 0);
      w.settle();
      w.clear();
      w.step(w.input([], ['attack']));
      w.step(w.input(['attack']), rel - 1);
      w.step(w.input([], [], ['attack'])); // released `rel` ticks after the press
      w.step(emptyInput(), 30);
      expect(w.events('chargeRelease').length, `release at ${rel}`).toBe(1);
    }
  });
  it('(DROP shared values this pass reads)', () => {
    expect(DROP.landMissLock).toBeGreaterThan(0);
    expect(DEPTH.riposteCurveK).toBe(4);
  });
});
