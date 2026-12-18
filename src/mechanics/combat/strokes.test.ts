// V1 — HEAVY, LAUNCHER and the H → L LINK (plan §11.10, shared STROKES / LAUNCH), real player + kit.
import { describe, expect, it } from 'vitest';
import type { Action, CharacterView } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { createPlayer } from '../player';
import { deliverHit, makeHit, poiseOf, type MechanicsHitInfo } from '../shared/damage';
import type { PlayerOptions } from '../shared/player';
import { TrainingDummy } from '../shared/testing/stubs';
import { COMBAT, DROP, KNOCKDOWN, LAUNCH, STROKES } from '../shared/tuning';
import { DEPTH } from './depth';
import { CUE_HEAVY, CUE_LAUNCHER, HEAVY_ANIM, HEAVY_HIT, LAUNCHER_ANIM, LAUNCHER_HIT } from './playerCombat';
import { ReactionDummy } from './reactionDummy';
import { AT, dummy, makeArena, stepAt, useDepth } from './testing';

const real = (o: PlayerOptions) => createPlayer(o);
type Arena = ReturnType<typeof makeArena>;
const ALL_ON = { whiffCost: true, rhythm: true, riposte: true, footPlant: true, throwAuto: true };
const HEAVY = 'heavy' as Action;
const cues = (w: Arena) => (w.kit.combat.hud() as { affordances?: string[] }).affordances ?? [];
const swipes = (w: Arena) => w.events('swipe') as unknown as { comboIndex: number; style?: string }[];
const hitsOn = (w: Arena, id: number) => w.events('hit').filter((h) => h.targetId === id);
/** Step until the first hit on `id` (or n steps); returns the step index (1-based, from the call) or −1. */
const untilHit = (w: Arena, id: number, n = 60, i = emptyInput()) => {
  for (let k = 1; k <= n; k++) {
    w.step(i);
    if (hitsOn(w, id).length) return k;
  }
  return -1;
};
/** A pinned reaction dummy (no knockback slide) at `z` m ahead. */
const pinned = (id: number, z: number) => {
  const d = new ReactionDummy(dummy(id, AT(-20, z), { hp: 9999 }));
  const up = d.update.bind(d);
  const home = { x: d.pos.x, z: d.pos.z };
  d.update = (ctx) => {
    up(ctx);
    d.pos.x = home.x;
    d.pos.z = home.z;
  };
  return d;
};
const arenaWith = (...ds: TrainingDummy[]) => {
  const w = makeArena(real, AT(-20, 0), 0);
  for (const d of ds) w.sim.add(d);
  w.settle();
  return w;
};

describe('V1 HEAVY', () => {
  useDepth(ALL_ON);
  const H = STROKES.heavy;

  it('from neutral: start-up 0.28 s, then a heavy / piercing hit (kind heavy, damage 22, poise 40), anim heavyAttack, swipe style heavy', () => {
    const d = pinned(50, 1.6);
    const w = arenaWith(d);
    w.clear();
    w.step(w.input([], [HEAVY]));
    expect(w.directives.at(-1)!.anim?.anim).toBe(HEAVY_ANIM);
    expect(swipes(w)[0].style).toBe('heavy');
    const k = untilHit(w, 50);
    expect(k * FIXED_DT).toBeCloseTo(H.startup, 1);
    const h = hitsOn(w, 50)[0];
    expect(h).toMatchObject({ kind: HEAVY_HIT, heavy: true });
    expect(h.damage).toBeCloseTo(H.damage, 6);
    const got = d.log.at(-1)! as MechanicsHitInfo;
    expect(got.pierce).toBe(true);
    expect(poiseOf(got)).toBeCloseTo(H.poise, 6);
  });

  it('start-up: chainStartup from a light swipe\'s chain window, counterStartup inside the perfect-dodge riposte window', () => {
    // L → H
    const d = pinned(50, 1.6);
    const w = arenaWith(d);
    w.tap('attack');
    let n = 0;
    while (w.kit.combat.phase() === 'swipe' && n++ < 40) {
      const a = w.directives.at(-1)!.anim as { attackPhase?: string } | undefined;
      if (a?.attackPhase === 'recovery') break;
      w.step();
    }
    const before = hitsOn(w, 50).length;
    w.step(w.input([], [HEAVY]));
    expect(swipes(w).at(-1)!.style).toBe('heavy');
    let k = 1;
    while (hitsOn(w, 50).length === before && k++ < 40) w.step();
    expect(k * FIXED_DT).toBeCloseTo(H.chainStartup, 1);
    // counter
    const c = pinned(51, 1.6);
    const v = arenaWith(c);
    v.sim.events.emit('perfectDodge', { id: v.p.id, pos: { ...v.p.pos } });
    v.step(v.input([], [HEAVY]));
    const kc = untilHit(v, 51);
    expect(kc * FIXED_DT).toBeCloseTo(H.counterStartup, 1);
  });

  it('a dodge cancels it only during dodgeCancelUntil; later it is committed; a hit on the player interrupts it (no armour)', () => {
    for (const [at, cancels] of [
      [stepAt(H.dodgeCancelUntil) - 2, true],
      [stepAt(H.dodgeCancelUntil) + 2, false],
    ] as const) {
      const w = arenaWith(pinned(50, 1.6));
      w.step(w.input([], [HEAVY]));
      w.step(emptyInput(), at - 1);
      w.step(w.input(['back'], ['dodge']));
      expect(w.m.mode === 'dodge', `dodge at step ${at}`).toBe(cancels);
    }
    const w = arenaWith(pinned(50, 1.6));
    w.step(w.input([], [HEAVY]));
    w.step(emptyInput(), 6);
    deliverHit(w.sim.context(emptyInput(), FIXED_DT), w.p, makeHit(w.ds[0] ?? { id: 50, pos: { x: -20, y: 0, z: 1.6 } }, w.p, { kind: 'enemySlash', damage: 1, knockback: 2 }));
    w.step();
    expect(w.kit.combat.phase()).not.toBe('swipe');
  });

  it('never heavy → heavy: a heavy pressed in the recovery waits for its end (the attack buffer applies)', () => {
    const w = arenaWith(pinned(50, 1.6));
    w.step(w.input([], [HEAVY]));
    const total = H.startup + H.active + H.recovery;
    w.step(emptyInput(), stepAt(total) - 5);
    w.step(w.input([], [HEAVY]));
    expect(swipes(w)).toHaveLength(1);
    w.step(emptyInput(), 8);
    expect(swipes(w)).toHaveLength(2);
    expect(swipes(w)[1].style).toBe('heavy');
  });

  it('a whiffed heavy pays the whiff costs (longer recovery) and has no link', () => {
    const w = arenaWith();
    w.step(w.input([], [HEAVY]));
    let n = 0;
    while (w.kit.combat.phase() === 'swipe' && n++ < 120) w.step();
    expect(n * FIXED_DT).toBeGreaterThan(H.startup + H.active + H.recovery + DEPTH.whiffRecoverExtra - 3 * FIXED_DT);
  });

  it('in the air: nothing (V1) — unless the drop conditions hold, then it dives', () => {
    const w = makeArena(real, AT(-20, 0), 0);
    w.settle();
    w.step(w.input(['jump'], ['jump']));
    w.step(w.input(['jump']), 4);
    w.clear();
    w.step(w.input([], [HEAVY]));
    expect(w.kit.combat.phase()).toBe('idle');
    expect(swipes(w)).toHaveLength(0);
    const v = makeArena(real, AT(-20, 0, 7), 0);
    let k = 0;
    while (v.p.vel.y >= 0 && k++ < 20) v.step();
    v.clear();
    v.step(v.input([], [HEAVY]));
    expect(v.log.some((e) => (e[0] as string) === 'dropStart')).toBe(true);
    expect(DROP.minHeight).toBeGreaterThan(0);
  });
});

describe('V1 LAUNCHER and juggles (ReactionDummy: the receivers\' LAUNCH row)', () => {
  useDepth(ALL_ON);
  /** L, L (timed), then the heavy button in swipe 2's chain window. */
  const lightLightHeavy = (w: Arena) => {
    w.tap('attack');
    let n = 0;
    while (!w.log.some((e) => (e[0] as string) === 'swipeWindow') && n++ < 60) w.step();
    w.step();
    w.tap('attack');
    n = 0;
    const seen = w.log.filter((e) => (e[0] as string) === 'swipeWindow').length;
    while (w.log.filter((e) => (e[0] as string) === 'swipeWindow').length === seen && n++ < 60) w.step();
    w.step(w.input([], [HEAVY]));
  };

  it('L, L, H is the LAUNCHER: kind launcher, pierce, launch LAUNCH.vy, heavy; the light dummy flies (≥ 1 m) and lands into its get-up', () => {
    const d = new ReactionDummy(dummy(50, AT(-20, 1.6), { hp: 9999 }));
    const w = arenaWith(d);
    lightLightHeavy(w);
    expect(swipes(w).at(-1)!.style).toBe('launcher');
    expect(w.directives.at(-1)!.anim?.anim).toBe(LAUNCHER_ANIM);
    let top = 0;
    for (let k = 0; k < 90; k++) {
      w.step();
      top = Math.max(top, d.pos.y);
    }
    const h = hitsOn(w, 50).at(-1)!;
    expect(h).toMatchObject({ kind: LAUNCHER_HIT, heavy: true });
    const got = d.log.at(-1)! as MechanicsHitInfo;
    expect(got.pierce).toBe(true);
    expect(got.launch).toBe(LAUNCH.vy);
    expect(d.launches).toBe(1);
    expect(top).toBeGreaterThan(1);
    expect(d.isLaunched()).toBe(false); // landed
  });

  it('juggle: jump + air swipes keep it up (the first juggleMax air hits lift); a second launcher inside the shared immunity does not launch', () => {
    const d = new ReactionDummy(dummy(50, AT(-20, 1.6), { hp: 9999 }));
    const w = arenaWith(d);
    lightLightHeavy(w);
    let n = 0;
    while (!d.isLaunched() && n++ < 30) w.step();
    expect(d.isLaunched()).toBe(true);
    // the launcher that hit is jump-cancelled from its chain point: jump, then air swipes on the way up
    n = 0;
    while ((w.directives.at(-1)?.anim as { attackPhase?: string } | undefined)?.attackPhase !== 'recovery' && n++ < 30) w.step();
    w.step(w.input(['jump'], ['jump']));
    w.step(w.input(['jump']), 2);
    expect(w.m.grounded).toBe(false);
    for (let k = 0; k < 3; k++) {
      w.tap('attack');
      w.step(w.input(['jump']), 9);
    }
    w.step(emptyInput(), 40);
    console.log(`[juggle] air hits ${d.airHits} (lifting ≤ ${LAUNCH.juggleMax})`);
    expect(d.airHits).toBeGreaterThanOrEqual(1);
    // after landing (get-up) the shared immunity runs: another launcher only deals damage
    n = 0;
    while ((d.isDown() || !w.m.grounded) && n++ < 120) w.step();
    w.step(emptyInput(), 10);
    lightLightHeavy(w);
    w.step(emptyInput(), 40);
    expect(d.launches).toBe(1);
    expect(KNOCKDOWN.immunity).toBeGreaterThan(1);
  });
});

describe('V1 LINK (H → L) and cues', () => {
  useDepth(ALL_ON);
  it('only after a heavy that HIT: a light press link.from into its recovery starts light step 2 at once; after a whiff it waits', () => {
    for (const hit of [true, false]) {
      const w = hit ? arenaWith(pinned(50, 1.6)) : arenaWith();
      w.step(w.input([], [HEAVY]));
      w.step(emptyInput(), stepAt(STROKES.heavy.startup + STROKES.heavy.active + STROKES.link.from) + 1);
      w.tap('attack');
      const sw = swipes(w);
      if (hit) {
        expect(sw).toHaveLength(2);
        expect(sw[1].comboIndex).toBe(1);
      } else expect(sw).toHaveLength(1); // still in the (whiff) recovery
    }
  });

  /** A dummy that reports itself as a heavy samurai. */
  class HeavyLook extends TrainingDummy {
    override view(): CharacterView {
      return { ...super.view(), ninjaClass: 'heavy' };
    }
  }
  it("cue 'heavy' against an armoured target; 'launcher' when step 3 is pending against a light one", () => {
    const w = arenaWith(new HeavyLook(dummy(50, AT(-20, 1.8), { hp: 9999 })));
    w.step();
    expect(cues(w)).toContain(CUE_HEAVY);
    const v = arenaWith(pinned(51, 1.6));
    v.tap('attack');
    let n = 0;
    while (!v.log.some((e) => (e[0] as string) === 'swipeWindow') && n++ < 60) v.step();
    v.step();
    v.tap('attack');
    n = 0;
    const seen = v.log.filter((e) => (e[0] as string) === 'swipeWindow').length;
    while (v.log.filter((e) => (e[0] as string) === 'swipeWindow').length === seen && n++ < 60) v.step(); // swipe 2's chain point
    expect(cues(v)).toContain(CUE_LAUNCHER);
    expect(cues(v)).not.toContain(CUE_HEAVY);
    expect(COMBAT.attackBuffer).toBeGreaterThan(0);
  });
});

describe('V1 for VFX: the strokes\' real planes; the heavy cue from the first encounter', () => {
  useDepth(ALL_ON);
  it('swipe events: the heavy chops DOWN and the launcher sweeps UP (near-vertical planes from tiltDeg, style set)', () => {
    const sweep = (e: { dir: { x: number; y: number; z: number }; planeNormal: { x: number; y: number; z: number } }) => {
      const n = e.planeNormal;
      const d = e.dir;
      // the arc's start and end (± 0.6 rad about the normal, even comboIndex: right-handed)
      const rot = (a: number) => {
        const c = Math.cos(a);
        const s = Math.sin(a);
        const k = n.x * d.x + n.y * d.y + n.z * d.z;
        const cr = { x: n.y * d.z - n.z * d.y, y: n.z * d.x - n.x * d.z, z: n.x * d.y - n.y * d.x };
        return d.y * c + cr.y * s + n.y * k * (1 - c);
      };
      return { start: rot(-0.6), end: rot(0.6), vertical: Math.abs(n.y) < 0.2 };
    };
    const w = arenaWith(pinned(50, 1.6));
    w.step(w.input([], [HEAVY]));
    const h = w.events('swipe')[0] as never as { style: string; dir: never; planeNormal: never };
    expect(h.style).toBe('heavy');
    const hs = sweep(h as never);
    expect(hs.vertical).toBe(true);
    expect(hs.end).toBeLessThan(hs.start); // down
    const v = arenaWith(new ReactionDummy(dummy(51, AT(-20, 1.6), { hp: 9999 })));
    v.tap('attack');
    let n = 0;
    while (!v.log.some((e) => (e[0] as string) === 'swipeWindow') && n++ < 60) v.step();
    v.step();
    v.tap('attack');
    const seen = v.log.filter((e) => (e[0] as string) === 'swipeWindow').length;
    n = 0;
    while (v.log.filter((e) => (e[0] as string) === 'swipeWindow').length === seen && n++ < 60) v.step();
    v.step(v.input([], [HEAVY]));
    const l = v.events('swipe').at(-1) as never as { style: string };
    expect(l.style).toBe('launcher');
    const ls = sweep(l as never);
    expect(ls.vertical).toBe(true);
    expect(ls.end).toBeGreaterThan(ls.start); // up
  });

  it("the 'heavy' cue shows for a heavy samurai 7 m ahead before the heavy was ever pressed (none beyond 8 m)", () => {
    class HeavyLook extends TrainingDummy {
      override view(): CharacterView {
        return { ...super.view(), ninjaClass: 'heavy' };
      }
    }
    for (const [z, shows] of [
      [7, true],
      [9.5, false],
    ] as const) {
      const w = arenaWith(new HeavyLook(dummy(50, AT(-20, z), { hp: 9999 })));
      w.step();
      expect(cues(w).includes(CUE_HEAVY), `${z} m`).toBe(shows);
    }
  });
});

describe('V2 bench item: the launcher string at LAUNCH.vy (SKILLED on an isolated light blade stand-in)', () => {
  useDepth(ALL_ON);
  const twoLights = (w: Arena) => {
    w.tap('attack');
    let n = 0;
    while (!w.log.some((e) => (e[0] as string) === 'swipeWindow') && n++ < 60) w.step();
    w.step();
    w.tap('attack');
    const seen = w.log.filter((e) => (e[0] as string) === 'swipeWindow').length;
    n = 0;
    while (w.log.filter((e) => (e[0] as string) === 'swipeWindow').length === seen && n++ < 60) w.step();
  };
  const dmgOn = (w: Arena, id: number) => w.events('hit').filter((h) => h.targetId === id).reduce((a, h) => a + h.damage, 0);
  it('L, L, launcher, jump-cancel and TWO air swipes land; the string vs the plain timed three-hit combo', () => {
    const d = new ReactionDummy(dummy(50, AT(-20, 1.6), { hp: 9999 }));
    const w = arenaWith(d);
    twoLights(w);
    w.step(w.input([], [HEAVY]));
    let n = 0;
    while ((w.directives.at(-1)?.anim as { attackPhase?: string } | undefined)?.attackPhase !== 'recovery' && n++ < 30) w.step();
    // jump-cancel toward it, an air swipe at once, the second 8 steps later (the best timing of a 0–14 × 6–20 step search)
    w.step(w.input(['jump', 'forward'], ['jump']));
    w.step(w.input(['forward'], ['attack']));
    w.step(w.input(['forward'], [], ['attack']));
    w.step(w.input(['forward']), 8);
    w.step(w.input(['forward'], ['attack']));
    w.step(w.input(['forward'], [], ['attack']));
    w.step(emptyInput(), 60);
    const string = dmgOn(w, 50);
    // the plain timed three-hit combo on a fresh dummy
    const p = arenaWith(new ReactionDummy(dummy(51, AT(-20, 1.6), { hp: 9999 })));
    twoLights(p);
    p.tap('attack');
    p.step(emptyInput(), 40);
    const plain = dmgOn(p, 51);
    console.log(`[launcher string] LAUNCH.vy ${LAUNCH.vy}: air hits ${d.airHits}; damage L, L, launcher + juggle ${string.toFixed(1)} vs the plain timed combo ${plain.toFixed(1)} (${((100 * string) / plain - 100).toFixed(0)} %)`);
    expect(d.airHits).toBeGreaterThanOrEqual(2);
  });
});
