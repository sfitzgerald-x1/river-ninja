// THE OPENERS (lead's ruling on the fair 12 m approach bench): a sprint slash that HITS links into light two inside the
// timed window with half the push (DEPTH.sprintChain / sprintKnockback); a slide cut that connects links the same way
// (DEPTH.slideChain); the first sword hit on a knocked-down enemy deals × DEPTH.downedBonus, once per knockdown.
// On the real player + motor against REAL blades (main's enemies: knockdown + push receivers).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Action, EnemySpawn } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { throwShuriken } from '../shared/enemy';
import { terrainFromFn } from '../../core/terrain';
import { createNinja } from '../enemies';
import { createPlayer } from '../player';
import type { PlayerOptions } from '../shared/player';
import { COMBAT, KNOCKDOWN } from '../shared/tuning';
import { DEPTH } from './depth';
import { FINISHER, SLIDE_HIT, SPRINT_HIT } from './playerCombat';

// (A10: with the finisher ON, the button on a blade the slide cut knocked down — within reach — EXECUTES it out of the
// cut's recovery (REWARD.finisher.cancelsRecovery) instead of linking light two; these tests pin the opener link itself)
beforeAll(() => {
  FINISHER.on = false;
});
afterAll(() => {
  FINISHER.on = true;
});
import { makeArena, stepAt, useDepth } from './testing';

const real = (o: PlayerOptions) => createPlayer(o);
type Arena = ReturnType<typeof makeArena>;
const ALL_ON = { whiffCost: true, rhythm: true, riposte: true, footPlant: true, throwAuto: true };
const RUN: Action[] = ['forward', 'sprint'];
const O = { x: 0, z: 0 };
const flat = (l: Parameters<NonNullable<Parameters<typeof makeArena>[4]>>[0]) => {
  l.solids = [] as never;
  l.zones = [];
  l.rivers = [];
  l.terrain = terrainFromFn(-60, -60, 2, 61, 61, () => 0);
};
/** The player at the origin facing +Z, one real blade `dz` m ahead (facing him, unaware so it waits), HP topped up. */
const setup = (dz: number, hp = 40) => {
  const w = makeArena(real, { x: O.x, y: 0, z: O.z }, 0, [], flat);
  const n = createNinja({ id: 900, kind: 'ninja', pos: { x: O.x, y: 0, z: O.z + dz }, yaw: Math.PI, groupId: 9 } as EnemySpawn, w.sim.level, { shuriken: w.kit.shuriken });
  (n as unknown as { health: { hp: number; max: number } }).health.hp = hp;
  (n as unknown as { health: { hp: number; max: number } }).health.max = Math.max(hp, 40);
  w.sim.add(n);
  w.step(emptyInput(), 6);
  return { w, n };
};
const swipes = (w: Arena) => (w.events('swipe') as { ownerId: number; comboIndex: number; timed?: boolean; kind?: string; rhythm?: string }[]).filter((e) => e.ownerId === w.p.id);
const hitsOn = (w: Arena, id: number) => w.events('hit').filter((e) => e.targetId === id);

describe('THE OPENERS (real blades)', () => {
  useDepth(ALL_ON);

  it('the sprint slash pushes a real blade back (≥ 0.7 m) and, when it HITS, light two pressed in the window is TIMED combo step 2', () => {
    expect(DEPTH.sprintChain).toBe(true);
    expect(DEPTH.sprintKnockback).toBe(4.5);
    const { w, n } = setup(9, 999);
    w.step(w.input(RUN), stepAt(0.6));
    w.clear();
    w.step(w.input(RUN, ['attack']));
    let z0 = NaN;
    let k = 0;
    while (k++ < 40 && !hitsOn(w, n.id).length) w.step(w.input(RUN, [], ['attack']));
    const h = hitsOn(w, n.id)[0];
    expect(h).toMatchObject({ kind: SPRINT_HIT });
    z0 = n.pos.z;
    // the push: how far the blade travels from the hit until it comes to rest
    let zMax = z0;
    for (let i = 0; i < 40; i++) {
      w.step(w.input([]));
      zMax = Math.max(zMax, n.pos.z);
      if (w.events('swipeWindow').length && i < 30) break;
    }
    // the window opened: press light two in it
    expect(w.events('swipeWindow').length).toBe(1);
    w.step(w.input([], ['attack']));
    const sw = swipes(w).at(-1)!;
    expect(sw.comboIndex).toBe(1);
    expect(sw.timed).toBe(true);
    for (let i = 0; i < 40; i++) {
      w.step(w.input([]));
      zMax = Math.max(zMax, n.pos.z);
    }
    const push = zMax - z0;
    console.log(`[openers] sprint slash push on a real blade at knockback ${DEPTH.sprintKnockback}: ${push.toFixed(2)} m`);
    expect(push).toBeGreaterThanOrEqual(0.7);
  });

  it('a sprint slash that WHIFFS does not link: the next press is swipe 1, no swipeWindow', () => {
    const { w } = setup(40);
    w.step(w.input(RUN), stepAt(0.6));
    w.clear();
    w.step(w.input(RUN, ['attack']));
    const S = COMBAT.sprintAttack;
    w.step(w.input([]), stepAt(S.startup + S.active + S.recovery + 0.2));
    expect(w.events('swipeWindow').length).toBe(0);
    w.step(w.input([], ['attack']));
    expect(swipes(w).at(-1)!.comboIndex).toBe(0);
  });

  it('the slide cut knocks a real blade down and links: light two is combo step 2, and its first hit on the DOWNED blade is × 1.25 (once per knockdown)', () => {
    expect(DEPTH.slideChain).toBe(true);
    expect(DEPTH.downedBonus).toBe(1.25);
    const { w, n } = setup(15, 999);
    w.step(w.input(RUN), stepAt(1.0));
    w.step(w.input([...RUN, 'sneak'], ['sneak']));
    let k = 0;
    while ((w.m.mode !== 'slide' || w.m.modeTime < COMBAT.slideAttack.minSlideTime + 0.02) && k++ < 60) w.step(w.input(['forward', 'sneak']));
    w.clear();
    w.step(w.input(['forward', 'sneak'], ['attack']));
    k = 0;
    while (k++ < 40 && !hitsOn(w, n.id).length) w.step(w.input(['sneak']));
    expect(hitsOn(w, n.id)[0]).toMatchObject({ kind: SLIDE_HIT });
    // the blade goes down
    k = 0;
    while (k++ < 20 && n.view().anim !== 'knockdown') w.step(w.input([]));
    expect(n.view().anim).toBe('knockdown');
    // light two, pressed as its window opens (or at once if it already has)
    k = 0;
    while (k++ < 40 && !w.events('swipeWindow').length && w.kit.combat.phase() !== 'idle') w.step(w.input([]));
    w.step(w.input([], ['attack']));
    expect(swipes(w).at(-1)!.comboIndex).toBe(1);
    const before = hitsOn(w, n.id).length;
    k = 0;
    while (k++ < 40 && hitsOn(w, n.id).length === before) w.step(w.input([]));
    const h2 = hitsOn(w, n.id)[before];
    expect(n.view().anim === 'knockdown' || h2).toBeTruthy();
    const base = COMBAT.swipes[1].damage * (swipes(w).at(-1)!.timed ? DEPTH.timedDamageMul : 1);
    expect(h2.damage).toBeCloseTo(base * DEPTH.downedBonus, 5);
    // a second hit in the SAME knockdown: no bonus
    if (n.view().anim === 'knockdown') {
      w.step(w.input([], ['attack']));
      const b2 = hitsOn(w, n.id).length;
      k = 0;
      while (k++ < 40 && hitsOn(w, n.id).length === b2) w.step(w.input([]));
      const h3 = hitsOn(w, n.id)[b2];
      if (h3) {
        const sw3 = swipes(w).at(-1)!;
        const idx = sw3.comboIndex;
        const plain = COMBAT.swipes[idx].damage * (sw3.timed ? DEPTH.timedDamageMul : 1) * (sw3.rhythm === 'mash' ? (DEPTH as { mashDamageMul?: number }).mashDamageMul ?? 1 : 1);
        expect(h3.damage).toBeCloseTo(plain, 5);
      }
    }
    void KNOCKDOWN;
  });

  it('switches OFF (DEPTH_OFF values): no link after a hit, the full shared push', () => {
    Object.assign(DEPTH, { sprintChain: false, sprintKnockback: NaN, slideChain: false, downedBonus: 1 });
    const { w, n } = setup(9, 999);
    w.step(w.input(RUN), stepAt(0.6));
    w.clear();
    w.step(w.input(RUN, ['attack']));
    w.step(w.input([]), stepAt(1.0));
    expect(hitsOn(w, n.id)[0]).toMatchObject({ kind: SPRINT_HIT });
    expect(w.events('swipeWindow').length).toBe(0);
  });
});

// ---------------------------------------------------------------------------------------------------- openers 2
// The link exists ONLY inside its timed window (a read press); an early press forfeits it; a press after the window
// starts light ONE; only an APPLIED ENEMY HIT opens the window (a cut projectile does not).
describe('OPENERS 2: the link is gated by its timed window, and only an enemy hit earns it', () => {
  useDepth(ALL_ON);
  type C = { window: { opens: number; closes: number } | null; rclock: number; action: { whiffed?: boolean } | null };
  /** Run the opener into a real blade; `second` = the tick (after the opener's press) of a second click, or -1;
   *  `stop` = a host applying hit-stop (timeScale events), as src/game/main.ts does. */
  const run = (move: 'sprint' | 'slide', second: number | number[], stop: boolean, after = 60) => {
    const { w, n } = setup(move === 'sprint' ? 9 : 15, 999);
    let slowT = 0;
    let slowScale = 1;
    w.sim.events.on('timeScale', (e) => {
      slowScale = e.scale;
      slowT = e.duration;
    });
    const step = (i: ReturnType<Arena['input']>) => {
      let dt = 1 / 60;
      if (stop && slowT > 0) {
        slowT -= 1 / 60;
        dt *= slowScale;
      }
      w.step(i, 1, dt);
    };
    if (move === 'sprint') for (let k = 0; k < stepAt(0.6); k++) step(w.input(RUN));
    else {
      for (let k = 0; k < stepAt(1.0); k++) step(w.input(RUN));
      step(w.input([...RUN, 'sneak'], ['sneak']));
      let k = 0;
      while ((w.m.mode !== 'slide' || w.m.modeTime < COMBAT.slideAttack.minSlideTime + 0.02) && k++ < 60) step(w.input(['forward', 'sneak']));
    }
    w.clear();
    const hold: Action[] = move === 'sprint' ? RUN : ['forward', 'sneak'];
    const c = w.kit.combat as unknown as C;
    const inWin: number[] = [];
    let hitTick = -1;
    for (let f = 0; f <= after; f++) {
      const press = f === 0 || (Array.isArray(second) ? second.includes(f) : f === second);
      step(w.input(f === 0 ? hold : [], press ? ['attack'] : [], []));
      if (hitTick < 0 && hitsOn(w, n.id).length) hitTick = f;
      if (c.window && c.rclock >= c.window.opens - 1e-9 && c.rclock <= c.window.closes + 1e-9) inWin.push(f);
    }
    return { w, n, inWin, hitTick, sw: swipes(w) };
  };
  for (const stop of [false, true]) {
    for (const move of ['sprint', 'slide'] as const) {
      it(`${move}${stop ? ' (hit-stop host)' : ''}: presses on the first and last window tick link (timed light two); one tick early forfeits; a mash during the hit forfeits; after the window: no link, light ONE once recovered`, () => {
        const probe = run(move, -1, stop);
        expect(probe.hitTick).toBeGreaterThanOrEqual(0);
        expect(probe.inWin.length).toBeGreaterThanOrEqual(6);
        const first = probe.inWin[0];
        const last = probe.inWin.at(-1)!;
        console.log(`[openers 2] ${move}${stop ? ' hit-stop' : ''}: hit on tick ${probe.hitTick}, window ticks ${first}–${last}`);
        for (const k of [first, last]) {
          const r = run(move, k, stop);
          const l2 = r.sw.find((s) => s.comboIndex === 1);
          expect(l2, `press on ${k}`).toBeDefined();
          expect(l2!.timed, `press on ${k}`).toBe(true);
        }
        for (const k of [first - 1, probe.hitTick, Math.max(1, probe.hitTick - 1)]) {
          const r = run(move, k, stop);
          expect(r.sw.length, `early press on ${k}: consumed — no swipe from it`).toBe(1);
        }
        const late = run(move, last + 1, stop, 120);
        expect(late.sw.some((s) => s.comboIndex === 1)).toBe(false);
        // once recovered, a fresh press is light ONE
        late.w.step(late.w.input([]), 30);
        late.w.step(late.w.input([], ['attack']));
        expect(swipes(late.w).at(-1)!.comboIndex).toBe(0);
      });
    }
  }

  // openers 3: a forfeited opener consumes every click up to the end of its window (nothing replays as light one) and
  // never shows the window's cue
  for (const stop of [false, true]) {
    it(`openers 3 — sprint${stop ? ' (hit-stop host)' : ''}: an early click forfeits; a click on the last beat is CONSUMED — no light one replays after the recovery`, () => {
      const probe = run('sprint', -1, stop);
      const last = probe.inWin.at(-1)!;
      const r = run('sprint', [probe.hitTick - 1, last], stop, 90);
      expect(r.sw.length).toBe(1);
    });
  }
  for (const move of ['sprint', 'slide'] as const) {
    it(`openers 3 — ${move}: no swipeWindow cue after a forfeit (a click during the hit, or one tick before the window)`, () => {
      const probe = run(move, -1, false);
      expect(probe.w.events('swipeWindow')).toHaveLength(1);
      for (const k of [Math.max(1, probe.hitTick - 1), probe.inWin[0] - 1]) {
        const r = run(move, k, false);
        expect(r.w.events('swipeWindow'), `${move} click on ${k}`).toHaveLength(0);
      }
    });
  }

  // openers 4: no false HUD `attack` cue on a forfeited beat; ordinary late-recovery buffering when no window was earned
  for (const move of ['sprint', 'slide'] as const) {
    it(`openers 4 — ${move}: after an early click the HUD never shows \`attack\` during the forfeited beat (a clean opener does)`, () => {
      const probe = run(move, -1, false);
      const cue = (r: ReturnType<typeof run>) => (r.w.kit.combat.hud() as { affordances?: string[] }).affordances ?? [];
      void cue;
      // re-run step by step, reading the cue on each window tick
      for (const forfeit of [false, true]) {
        const r = run(move, forfeit ? Math.max(1, probe.hitTick - 1) : -1, false, probe.inWin[0] - 1);
        const seen: boolean[] = [];
        for (let f = probe.inWin[0]; f <= probe.inWin.at(-1)!; f++) {
          r.w.step(r.w.input([]));
          seen.push(((r.w.kit.combat.hud() as { affordances?: string[] }).affordances ?? []).includes('attack'));
        }
        if (forfeit) expect(seen.some((x) => x), `${move} forfeited`).toBe(false);
        else expect(seen.some((x) => x), `${move} clean`).toBe(true);
      }
    });
  }
  it('openers 4 — after an early tap and a WHIFF, a click one tick before the sprint attack ends starts light one as it ends (late buffering unchanged)', () => {
    const w = makeArena(real, { x: O.x, y: 0, z: O.z }, 0, [], flat);
    w.step(emptyInput(), 6);
    w.step(w.input(RUN), stepAt(0.6));
    w.clear();
    w.step(w.input(RUN, ['attack']));
    let f = 1;
    for (; f < 5; f++) w.step(w.input([]));
    w.step(w.input([], ['attack'])); // the early tap (forfeits nothing to link: it whiffs)
    // to one tick before it ends
    let k = 0;
    while (k++ < 120 && w.kit.combat.phase() === 'swipe') {
      const a = (w.kit.combat as unknown as { action: { t: number; spec: { startup: number; active: number; recovery: number } } | null }).action;
      if (a && a.t + 2 * FIXED_DT >= a.spec.startup + a.spec.active + a.spec.recovery - 1e-9) break;
      w.step(w.input([]));
    }
    const n0 = swipes(w).length;
    w.step(w.input([], ['attack']));
    w.step(w.input([]), 3);
    expect(swipes(w).length).toBe(n0 + 1);
    expect(swipes(w).at(-1)!.comboIndex).toBe(0);
  });

  it('openers 4 follow-up — with the link switched OFF the opener\'s `attack` cue is main\'s (shown from its chain point)', () => {
    Object.assign(DEPTH, { sprintChain: false, sprintKnockback: NaN, slideChain: false, downedBonus: 1 });
    const r = run('sprint', -1, false, 0);
    let seen = false;
    for (let f = 0; f < 40 && r.w.kit.combat.phase() === 'swipe'; f++) {
      r.w.step(r.w.input([]));
      if (((r.w.kit.combat.hud() as { affordances?: string[] }).affordances ?? []).includes('attack')) seen = true;
    }
    expect(seen).toBe(true);
  });

  it('a projectile CUT earns no link: no swipeWindow, the next press is light one, and no whiff cost (sprint and slide into a head-on arrow, no enemies)', () => {
    for (const move of ['sprint', 'slide'] as const) {
      const w = makeArena(real, { x: O.x, y: 0, z: O.z }, 0, [], flat);
      w.step(emptyInput(), 6);
      if (move === 'sprint') w.step(w.input(RUN), stepAt(0.6));
      else {
        w.step(w.input(RUN), stepAt(1.0));
        w.step(w.input([...RUN, 'sneak'], ['sneak']));
        let k = 0;
        while ((w.m.mode !== 'slide' || w.m.modeTime < COMBAT.slideAttack.minSlideTime + 0.02) && k++ < 60) w.step(w.input(['forward', 'sneak']));
      }
      const p = w.p.pos;
      const y = move === 'sprint' ? p.y + 1.1 : p.y + 0.4;
      throwShuriken(w.sim.context(emptyInput(), FIXED_DT), w.kit.shuriken, { ownerId: 901, faction: 'enemy', pos: { x: p.x, y, z: p.z + (move === 'sprint' ? 7.5 : 6) }, vel: { x: 0, y: 0, z: -34 }, damage: 1, hitKind: 'enemyArrow', gravity: 0, kind: 'arrow', radius: 0.12, life: 1.6 });
      w.clear();
      w.step(w.input(move === 'sprint' ? RUN : ['forward', 'sneak'], ['attack']));
      let whiffed: boolean | undefined;
      for (let f = 1; f < 20; f++) {
        w.step(w.input([]));
        const a = (w.kit.combat as unknown as C).action;
        if (a && a.whiffed !== undefined) whiffed = a.whiffed;
      }
      expect(w.events('deflect').length, `${move}: the arrow was cut`).toBeGreaterThanOrEqual(1);
      expect(whiffed, `${move}: no whiff cost`).toBe(false);
      expect(w.events('swipeWindow').length, `${move}: no window`).toBe(0);
      w.step(w.input([], ['attack']));
      w.step(w.input([]), 60);
      expect(swipes(w).at(-1)!.comboIndex, `${move}: the next press is light one`).toBe(0);
      expect(swipes(w).some((s) => s.comboIndex === 1), move).toBe(false);
    }
  });
});
