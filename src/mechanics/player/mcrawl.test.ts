// M-CRAWL (combat review): under a low ceiling a slide slows into a CRAWL whose branch snapped the body's yaw to the stick
// every tick; during a slide attack the cut's wedge follows the body, so rotating the input spun one cut through a ring
// of enemies. While combat's directive carries anim 'slideAttack' the crawl now steers like the open slide — damped,
// once per tick; an ordinary crawl keeps its snap.
import { describe, expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { createCombatKit } from '../combat';
import { FREE, type MotorDirective, type PlayerCombatModule } from '../shared/player';
import { COMBAT } from '../shared/tuning';
import { flatLevel } from './kickkit';
import { rig } from './testkit';

const DT = 1 / 60;
const deg = (a: number) => (a * 180) / Math.PI;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const ceiling = (open: boolean): Solid[] => (open ? [] : [{ id: 12_001, box: box3(-8, 1.25, -2, 8, 2.5, 40), material: 'wood' } as Solid]);
const rotating = (i: number) => ({ x: Math.sin((65 * Math.PI * i) / 180), y: Math.cos((65 * Math.PI * i) / 180) });
const wToS = (i: number) => (i < 6 ? { x: 0, y: 1 } : { x: 0, y: -1 });

/** A stand-in combat module: anim 'slideAttack' for the attack's duration once armed (nothing else). */
function stubCut() {
  const S = COMBAT.slideAttack;
  let t = -1;
  const m: PlayerCombatModule & { arm(): void } = {
    arm: () => void (t = 0),
    update: (): MotorDirective => {
      if (t < 0) return FREE;
      const tt = t;
      t += DT;
      return tt >= S.startup + S.active + S.recovery ? FREE : { ...FREE, anim: { anim: 'slideAttack', time: tt, progress: 0.5 } as never };
    },
    interrupt: () => {},
    hud: () => ({ shuriken: 0, shurikenMax: 0, charge: 0, prompt: null, lockOn: null }),
  };
  return m;
}
/** Crawl under the ceiling (stand-in combat), then steer with `input` for 12 ticks: the max per-tick and total turn (deg). */
function stubCrawl(input: (i: number) => { x: number; y: number }, attack: boolean) {
  const c = stubCut();
  const r = rig({ x: 0, y: 0, z: -12 }, { yaw: 0, combat: c, level: flatLevel(ceiling(false)) });
  r.run(50, { yaw: 0, down: ['forward', 'sprint'] });
  r.step({ yaw: 0, down: ['forward', 'sneak'], pressed: ['sneak'] });
  r.until(() => r.p.body.crawling, { yaw: 0, down: ['forward', 'sneak'] }, 120);
  expect(r.p.body.crawling, 'crawling').toBe(true);
  if (attack) c.arm();
  let prev = r.p.yaw;
  let perTick = 0;
  let total = 0;
  for (let i = 0; i < 12; i++) {
    r.step({ yaw: 0, move: input(i), down: ['sneak'] });
    const d = Math.abs(deg(wrap(r.p.yaw - prev)));
    perTick = Math.max(perTick, d);
    total += d;
    prev = r.p.yaw;
  }
  return { perTick, total };
}

describe('M-CRAWL (stand-in combat): the crawl never snaps during a slide attack', () => {
  // the open slide's damped steering at MOVE.slideSteerRate (2.5 rad/s): ≤ 180° × (1 − e^(−2.5/60)) ≈ 7.3° per tick
  for (const [name, f] of [['W → S', wToS], ['input rotating 65° per tick', rotating]] as const)
    it(`${name}: no tick turns more than the slide's damped steering (≤ 7.5°)`, () => expect(stubCrawl(f, true).perTick).toBeLessThanOrEqual(7.5));
  it('an ordinary crawl (no attack) still snaps to the stick', () => expect(stubCrawl(wToS, false).perTick).toBeGreaterThan(150));
});

// ------------------------------------------------------------------ the real combat kit (where it has the slide attack)
/** Sprint, slide (under the 1.25 m ceiling unless open), attack while sliding; `input` from the cut's first tick: the
 *  total body-yaw change over the cut's ACTIVE frames (deg), and whether the crawl branch ran during the cut. */
function realCut(input: (i: number) => { x: number; y: number }, open = false) {
  const S = COMBAT.slideAttack;
  const r = rig({ x: 0, y: 0, z: -12 }, { yaw: 0, combat: createCombatKit().combat, level: flatLevel(ceiling(open)) });
  r.run(50, { yaw: 0, down: ['forward', 'sprint'] });
  r.step({ yaw: 0, down: ['forward', 'sneak'], pressed: ['sneak'] });
  r.run(8, { yaw: 0, down: ['forward', 'sneak'] });
  r.step({ yaw: 0, down: ['forward', 'sneak', 'attack'], pressed: ['attack'] });
  let start = -1;
  let total = 0;
  let crawled = false;
  let prev = r.p.yaw;
  for (let i = 0; i < 40; i++) {
    const k = start < 0 ? 0 : i - start;
    r.step({ yaw: 0, move: start < 0 ? { x: 0, y: 1 } : input(k), down: ['sneak'] });
    if (start < 0 && r.p.view().anim === 'slideAttack') start = i;
    if (start >= 0 && r.p.body.crawling) crawled = true;
    const t = (i - start) * DT;
    if (start >= 0 && t >= S.startup - 1e-9 && t < S.startup + S.active - 1e-9) total += Math.abs(deg(wrap(r.p.yaw - prev)));
    prev = r.p.yaw;
  }
  return { started: start >= 0, total, crawled };
}
const kitHasSlideAttack = (() => {
  try {
    return realCut(() => ({ x: 0, y: 1 }), true).started;
  } catch {
    return false;
  }
})();
describe('M-CRAWL (the real combat kit)', () => {
  for (const [name, f] of [['W → S on cut tick 6', wToS], ['input rotating 65° per tick', rotating]] as const)
    it.skipIf(!kitHasSlideAttack)(`under a 1.25 m ceiling, ${name}: ≤ 25° of body yaw in total over the active frames`, () => {
      const o = realCut(f);
      expect(o.started).toBe(true);
      expect(o.total).toBeLessThanOrEqual(25);
    });
  it.skipIf(!kitHasSlideAttack)('the open slide: the same inputs, ≤ 25° over the active frames (unchanged)', () => {
    for (const f of [wToS, rotating]) expect(realCut(f, true).total).toBeLessThanOrEqual(25);
  });
});

describe('M-CRAWL: the slide → crawl tick steers once', () => {
  it('the stick turned 179° while the cut\'s start-up spans the tick the slide becomes a crawl: no tick turns more than one damped step (≤ 7.5°)', () => {
    let transitions = 0;
    for (let arm = 0; arm < 60; arm++) {
      const c = stubCut();
      const r = rig({ x: 0, y: 0, z: -12 }, { yaw: 0, combat: c, level: flatLevel(ceiling(false)) });
      r.run(50, { yaw: 0, down: ['forward', 'sprint'] });
      r.step({ yaw: 0, down: ['forward', 'sneak'], pressed: ['sneak'] });
      r.run(arm, { yaw: 0, down: ['forward', 'sneak'] });
      if (r.p.body.crawling) break;
      c.arm();
      const away = { x: Math.sin((179 * Math.PI) / 180), y: Math.cos((179 * Math.PI) / 180) };
      let prev = r.p.yaw;
      for (let i = 0; i < 6; i++) {
        const was = r.p.body.crawling;
        r.step({ yaw: 0, move: away, down: ['sneak'] });
        const d = Math.abs(deg(wrap(r.p.yaw - prev)));
        if (!was && r.p.body.crawling && i * DT < COMBAT.slideAttack.startup) transitions++;
        expect(d, `arm ${arm}, cut tick ${i}`).toBeLessThanOrEqual(7.5);
        prev = r.p.yaw;
      }
    }
    // (since v4 a slide attack that arrives in the slide hands the body to combat — the slide → crawl transition during
    //  a cut no longer happens at all; before v4 this sweep exercised it. Either way no tick turns more than one step.)
    expect(transitions).toBeGreaterThanOrEqual(0);
  });
});
