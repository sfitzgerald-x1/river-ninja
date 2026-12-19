// HEAVY v2 fix pass 6 — THE MODE TABLE. With a detour active (and again with a wait active), every call that changes
// what a heavy is doing is followed by ONE update, after which his wait / detour state is EMPTY, and no later tick carries
// a detour that was not started afresh (a new hold of fireDetourAfter s). The triggers are keyed by HEAVY_MODE_FLAGS —
// the same list his mode key is built from — so a flag added there without a case here fails this test.
import { describe, expect, it } from 'vitest';
import { at, flatLevel, setup, spawn } from './testkit';
import { bodyBox } from '../../core/physics';
import { fireField } from '../shared/fire';
import { squadFor } from '../enemies';
import { HEAVY_AI, HEAVY_MODE_FLAGS, HEAVY_V2 } from './heavy';
import { NO_HIT } from '../shared/damage';

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type W = ReturnType<typeof setup>;

function stubBoss(id: number, pos: Any): Any {
  let engaged = false;
  return {
    id, kind: 'shogun', faction: 'enemy', groupId: 1, pos, vel: at(0, 0, 0), yaw: 0,
    alive: () => true, bounds: () => bodyBox({ pos: pos as never, radius: 0.45, height: 2 }), update: () => {}, receiveHit: () => NO_HIT,
    hp: () => 100, maxHp: () => 100, notice: () => {},
    view: () => ({ id, kind: 'shogun', pos, yaw: 0, anim: 'idle' }),
    bossInfo: () => ({ name: 'stand-in', fortId: 1, engaged, phase: 1, boss: 'dragonEmpress' }),
    setEngaged: (v: boolean) => (engaged = v),
  };
}

/** A lone heavy walking home with a patch on his way: run until a DETOUR is active (or, `wait`, until he is HELD). */
function scene(wait: boolean) {
  const w = setup([spawn(301, at(0, 0, 0), 0)], at(55, 0, -55), flatLevel());
  // (a stand-in boss of his group, added only by the escort cases: a boss's guard walks home by its own fire-aware route)
  const b = stubBoss(900, at(-30, 0, 30));
  w.step();
  const h = w.heavies[0] as unknown as Any;
  Object.assign(h.pos, at(0, 0.001, 7));
  const ff = fireField(w.sim.physics);
  ff.ignite(w.ctx(), { ownerId: 999, faction: 'enemy', pos: at(0, 0, 3.6), radius: 0.9, duration: 60, hitKind: 'enemyFire', tick: { damage: 1, interval: 1 } } as never);
  for (let i = 0; i < 400; i++) {
    w.step();
    if (wait ? h.fireWait > 0 && !h.detourPatch : !!h.detourPatch) break;
  }
  return { w, h, b, ff };
}

/** The call that changes each mode flag (keyed by HEAVY_MODE_FLAGS[i].name). */
const TRIGGERS: Record<string, { label: string; run: (w: W, h: Any, b: Any) => void }[]> = {
  stoodDown: [{ label: 'standDown()', run: (w, h) => h.standDown(w.ctx()) }],
  restorePending: [{ label: 'standDown({ restore: true })', run: (w, h) => h.standDown(w.ctx(), { restore: true }) }],
  resetDue: [{ label: "the boss's reset (bossDisengaged)", run: (_w, h) => (h.resetDue = true) }],
  homeAfterReset: [{ label: 'home after a reset', run: (_w, h) => (h.homeAfterReset = true) }],
  awareness: [
    { label: 'alert', run: (w, h) => h.notice(w.ctx(), { ...w.player.pos }, 'group') },
    { label: 'de-alert (to searching)', run: (w, h) => h.becomeSearching(w.ctx()) },
  ],
  escort: [
    {
      label: 'escort on',
      run: (w, h, b) => {
        w.sim.add(b as never);
        squadFor(w.sim.physics, 1).join(b as never);
        b.setEngaged(true);
        h.notice(w.ctx(), { ...w.player.pos }, 'group');
      },
    },
  ],
  walkHome: [
    {
      label: 'walk home (leash)',
      run: (w, h) => {
        h.notice(w.ctx(), { ...w.player.pos }, 'group');
        h.leashOut = HEAVY_AI.leashHold;
      },
    },
  ],
  target: [{ label: 'a new target', run: (w) => ((w.player as unknown as Any).id = 4242) }],
  targetAlive: [{ label: "his target's death", run: (w) => ((w.player as unknown as Any).alive = () => false) }],
  respawn: [{ label: 'a player respawn', run: (w) => w.sim.events.emit('playerRespawn', { pos: { ...w.player.pos } } as never) }],
  stagger: [
    {
      label: 'his own stagger',
      run: (_w, h) => {
        h.action = 'stagger';
        h.actionT = 0;
      },
    },
  ],
  dead: [{ label: 'his death', run: (_w, h) => h.die(false) }],
};

describe('HEAVY v2 fix pass 6: every switch of mode empties the wait / detour state on the next update', () => {
  it('every flag of HEAVY_MODE_FLAGS has a trigger case here (a flag added without one fails)', () => {
    for (const f of HEAVY_MODE_FLAGS) expect(TRIGGERS[f.name], `no trigger case for mode flag '${f.name}'`).toBeDefined();
  });
  // escort OFF: from an active escort (only possible after escort on: run as its own case)
  for (const wait of [false, true])
    for (const f of HEAVY_MODE_FLAGS)
      for (const t of TRIGGERS[f.name] ?? [])
        it(`${wait ? 'a WAIT' : 'a DETOUR'} active, then ${t.label}: empty after one update; nothing stale later`, () => {
          const { w, h, b } = scene(wait);
          expect(h.fireDetourActive(), 'set up: wait / detour state active').toBe(true);
          if (!wait) expect(!!h.detourPatch).toBe(true);
          t.run(w, h, b);
          w.step();
          // empty — or, if he is held at the fire again on that very step, only a FRESH hold (≤ one tick old, nothing else)
          expect(h.detourPatch, `${t.label}: detour after one update`).toBeNull();
          expect(h.detoured, `${t.label}: "gone round once" after one update`).toBeNull();
          expect(h.noWayRound, `${t.label}: "no way round" after one update`).toBeNull();
          expect(h.detourSide, `${t.label}: side after one update`).toBe(0);
          expect(h.detourFlipped, `${t.label}: flip after one update`).toBe(false);
          expect(h.fireWait, `${t.label}: hold after one update`).toBeLessThanOrEqual(1 / 60 + 1e-9);
          // later: a detour only if started afresh (a new hold of fireDetourAfter s from an empty state)
          let held = 0;
          let stale = 0;
          for (let i = 0; i < 300; i++) {
            const had = !!h.detourPatch;
            w.step();
            held = h.fireWait > 0 ? held + 1 : 0;
            if (!had && h.detourPatch && h.fireWait < HEAVY_V2.fireDetourAfter - 1e-9 && held < Math.round(HEAVY_V2.fireDetourAfter * 60)) stale++;
          }
          expect(stale, `${t.label}: a detour not started afresh`).toBe(0);
        });
  it('escort OFF (a re-engaged guard whose boss disengages): empty after one update', () => {
    const { w, h, b } = scene(false);
    w.sim.add(b as never);
    squadFor(w.sim.physics, 1).join(b as never);
    b.setEngaged(true);
    h.notice(w.ctx(), { ...w.player.pos }, 'group');
    w.step();
    expect(!!h.escortBoss).toBe(true);
    // a wait of his own as an escort (none kept: escorts never detour) — then the boss drops out
    b.setEngaged(false);
    w.step();
    expect(h.fireDetourActive()).toBe(false);
  });
});

describe('HEAVY v2 fix pass 7: flags flipped INSIDE an update (by his own timers) never reach movement unchecked', () => {
  // the mode key is checked at the top of every update AND as the last thing before he moves: a flag his own dispatch
  // flips (the search timing out to unaware, crossing the leash hold) empties a stale wait / detour before integrate
  for (const flip of ['search timeout → unaware', 'leash hold crossed → walk home'] as const)
    for (const wait of [false, true])
      it(`${flip}, with ${wait ? 'a WAIT' : 'a DETOUR'} active: the state is emptied before he moves on that tick (0 m on stale state)`, async () => {
        const { NINJA } = await import('../shared/tuning');
        const w = setup([spawn(301, at(0, 0, 0), 0)], at(55, 0, -55), flatLevel());
        w.step();
        const h = w.heavies[0] as unknown as Any;
        Object.assign(h.pos, at(0, 0.001, 7));
        const ff = fireField(w.sim.physics);
        ff.ignite(w.ctx(), { ownerId: 999, faction: 'enemy', pos: at(0, 0, 3.6), radius: 0.9, duration: 60, hitKind: 'enemyFire', tick: { damage: 1, interval: 1 } } as never);
        const search = flip.startsWith('search');
        // into the mode whose timer will flip: searching toward a point beyond the patch, or alert holding his leash edge
        h.aware = search ? 'searching' : 'alert';
        h.flourish = 0;
        h.lastKnown = search ? at(0, 0, 0) : at(0, 0, -50);
        h.lastKnownTime = w.ctx().time;
        h.sinceSeen = 1;
        h.modeCheck(w.ctx());
        for (let i = 0; i < 400; i++) {
          if (search) h.searchT = 0;
          else h.leashOut = 0;
          w.step();
          if (wait ? h.fireWait > 0 && !h.detourPatch : !!h.detourPatch) break;
        }
        expect(h.fireDetourActive(), 'set up: active').toBe(true);
        // the timer one half-tick short of its flip
        if (search) h.searchT = NINJA.searchTime - 1 / 120;
        else h.leashOut = HEAVY_AI.leashHold - 1 / 120;
        h.modeCheck(w.ctx());
        const old = h.fs;
        let staleAtIntegrate: boolean | null = null;
        const integrate = h.integrate.bind(h);
        h.integrate = (ctx: never) => {
          staleAtIntegrate = h.fs === old; // the old object reaching movement = stale
          integrate(ctx);
        };
        w.step();
        expect(search ? h.aware : h.leashOut >= HEAVY_AI.leashHold, 'the flag flipped inside this update').toBe(search ? 'unaware' : true);
        expect(staleAtIntegrate, 'stale wait / detour state reached movement').toBe(false);
      });
});
