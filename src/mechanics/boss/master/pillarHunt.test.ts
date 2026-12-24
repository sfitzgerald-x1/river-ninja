// THE PILLAR HUNT (the Lead's rule): a player in his sealed hall whom he has not seen for lostSightTime (1.5 s) is looked
// for. He walks round the pillar until he sees him, and he never starts a rush without a clear line. Phase (the blind
// master), the opening and a fight in plain sight stay as they were.
// "As before" is checked against `asBefore`: the same master with the two changed decisions put back.
import { describe, expect, it } from 'vitest';
import type { InputState, Level } from '../../../core/contract';
import { emptyInput, scriptedInput } from '../../../core/input';
import { distXZ, type Vec3 } from '../../../core/math';
import { buildJourney } from '../../../world/ascent/journey';
import { MASTER_AI, MH } from './master';
import { at, engage, MASTER_ID, masterSpawn, pastEngageBeat, setup, setupReal, templeHall, type World } from './testkit';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const priv = (w: World): B => w.master as B;
const CHEST = MH * 0.62;

/** A clear line between his chest and the player's: what a rush asks for. */
const clearLine = (w: World): boolean => {
  const a = w.master.pos;
  const b = w.player.pos;
  return w.sim.physics.lineOfSight({ x: a.x, y: a.y + CHEST, z: a.z }, { x: b.x, y: b.y + CHEST, z: b.z });
};
/** The player stands at `p` whatever hits him, and never dies of it. */
function hold(w: World, p: Vec3): void {
  w.player.pos.x = p.x;
  w.player.pos.z = p.z;
  topUp(w);
}
function topUp(w: World): void {
  const h = (w.player as B).health;
  h.hp = h.max;
}
/** Main's two decisions back in this master: no hunt, and the lost-sight rush blind at the last known point. */
function asBefore(w: World): void {
  const m = priv(w);
  const reaches = m.rushReaches.bind(m);
  m.huntsForSight = () => false;
  m.rushReaches = (c: unknown, goal: Vec3, blind: boolean) => reaches(c, goal, blind || goal === m.lastKnown);
}
const rushes = (w: World) => w.events('enemyTelegraph', (p) => p.enemyId === MASTER_ID && p.kind === 'rush');
/** One step of the fight as text. */
const frame = (w: World): string => {
  const m = priv(w);
  const p = w.player;
  return JSON.stringify([m.state, m.stateT, m.pos, m.vel, m.yaw, m.wantYaw, m.wish, m.lastKnown, m.notSeenT, m.cooldown, w.master.hp(), p.pos, p.hp()]);
};
/** FNV-1a of the frames: the whole run in one number. */
function hashOf(frames: string[]): string {
  let h = 2166136261 >>> 0;
  for (const s of frames) for (let k = 0; k < s.length; k++) h = Math.imul(h ^ s.charCodeAt(k), 16777619) >>> 0;
  return h.toString(16);
}

describe('the arena audit: the player behind the east pillars of the real hall', () => {
  const SPOT = at(12.5, 90.01, 958.5);
  const QUIET = 4; // s he may go without an attack or 0.5 m gained
  let journey: Level | null = null;
  const level = () => (journey ??= buildJourney(1));

  for (const start of ['doors', 'west', 'north', 'centre'] as const)
    it(`from the ${start}: never ${QUIET} s without coming closer or attacking, and he reaches him`, () => {
      const L = level();
      const built = L.spawns.enemies.find((e) => e.boss === 'shogun')!;
      const C = L.forts.find((f) => f.id === built.fortId)!.courtyard;
      const cx = (C.min.x + C.max.x) / 2;
      const cz = (C.min.z + C.max.z) / 2;
      const y = built.pos.y;
      const from = { doors: at(cx, y, C.min.z + 2), west: at(C.min.x + 3, y, cz), north: at(cx, y, C.max.z - 2), centre: at(cx, y, cz) }[start];
      const w = setup(SPOT, { ...built, pos: from }, L);
      expect(priv(w).inArena(SPOT)).toBe(true);
      w.step();
      w.master.notice(w.ctx(), { ...SPOT }, 'boss');
      const hiddenAtStart = !clearLine(w);
      pastEngageBeat(w);
      let far = distXZ(w.master.pos, SPOT); // the farthest he has been since he last came closer or attacked
      let quiet = 0;
      let worst = 0;
      let nearest = far;
      for (let i = 0; i < 20 * 60; i++) {
        hold(w, SPOT);
        w.step();
        const d = distXZ(w.master.pos, SPOT);
        nearest = Math.min(nearest, d);
        far = Math.max(far, d);
        quiet += 1 / 60;
        if (priv(w).attack !== null || far - d >= 0.5) {
          quiet = 0;
          far = d;
        }
        worst = Math.max(worst, quiet);
      }
      const attacks = w.events('enemyTelegraph', (p) => p.enemyId === built.id).length;
      console.log(`[pillar] ${start}: hidden at the start ${hiddenAtStart}, longest quiet ${worst.toFixed(2)} s, nearest ${nearest.toFixed(2)} m, tells ${attacks}`);
      expect(worst).toBeLessThanOrEqual(QUIET);
      expect(nearest).toBeLessThanOrEqual(MASTER_AI.chainRange);
      expect(attacks).toBeGreaterThan(0);
      expect(w.events('bossDisengaged')).toHaveLength(0);
    }, 300_000);
});

describe('a rush needs a clear line', () => {
  // the pillar at (6, 2.5) stands between them; STALE is a point beside it that he can see and run to
  const HIS = at(6, 0, 8);
  const HIDDEN = at(6, 0, 0.9);
  const STALE = at(8.5, 0, 1);
  const behindPillar = () => {
    const w = setup(HIDDEN, masterSpawn(HIS));
    w.step();
    expect(clearLine(w)).toBe(false);
    return w;
  };
  /** 10 s with both of them held where they stand, the pillar always between them. Returns the rushes begun. */
  const held = (before: boolean): number => {
    const w = behindPillar();
    const m = priv(w);
    if (before) asBefore(w);
    w.master.notice(w.ctx(), { ...STALE }, 'boss');
    expect(m.rushReaches(w.ctx(), STALE, false)).toBe(true); // (the old last-seen point is open to him: the bait)
    let unseen = 0;
    for (let i = 0; i < 600 && rushes(w).length === 0; i++) {
      hold(w, HIDDEN);
      w.master.pos.x = HIS.x;
      w.master.pos.z = HIS.z;
      expect(clearLine(w)).toBe(false);
      w.step();
      unseen = Math.max(unseen, m.notSeenT);
    }
    expect(unseen).toBeGreaterThan(MASTER_AI.lostSightTime);
    expect(m.unreachable).toBe(false); // (he could have: nothing else held him back)
    return rushes(w).length;
  };

  it('held behind the pillar for 10 s: no rush begins, not even at the open point where he last knew him (before, one did)', () => {
    expect(held(false)).toBe(0);
    expect(held(true)).toBeGreaterThan(0);
  }, 120_000);

  it('free to move: he goes round the pillar, sees him again and fights; every rush of his begins with a clear line', () => {
    const w = behindPillar();
    const m = priv(w);
    const blindRushes: number[] = [];
    w.sim.events.on('enemyTelegraph', (e) => {
      if (e.enemyId === MASTER_ID && e.kind === 'rush' && !clearLine(w)) blindRushes.push(w.sim.time);
    });
    w.master.notice(w.ctx(), { ...STALE }, 'boss');
    pastEngageBeat(w);
    let sawAt = -1;
    const t0 = w.sim.time;
    for (let i = 0; i < 600; i++) {
      hold(w, HIDDEN);
      w.step();
      if (sawAt < 0 && m.seen) sawAt = w.sim.time - t0;
    }
    expect(sawAt).toBeGreaterThanOrEqual(0);
    expect(sawAt).toBeLessThan(4);
    expect(w.events('enemyTelegraph', (p) => p.enemyId === MASTER_ID).length).toBeGreaterThan(0);
    expect(blindRushes).toEqual([]);
  }, 120_000);
});

describe('what does not change', () => {
  it('PHASE: a phased player still draws the one blind rush, then the blind hunt, step for step as before', () => {
    const arm = (before: boolean) => {
      const w = setup(at(4, 0, -2));
      const m = priv(w);
      if (before) asBefore(w);
      const reaches = m.rushReaches.bind(m);
      const asked: boolean[] = [];
      m.rushReaches = (c: unknown, goal: Vec3, blind: boolean) => {
        if (m.lost) asked.push(blind);
        return reaches(c, goal, blind);
      };
      w.step();
      engage(w);
      pastEngageBeat(w);
      (w.player as B).stealth = () => ({ sneaking: false, hidden: true, untargetable: true, phased: true, noiseRadius: 0 });
      const n0 = rushes(w).length;
      const frames: string[] = [];
      for (let i = 0; i < 300; i++) {
        topUp(w);
        w.step();
        expect(m.lost).toBe(true);
        frames.push(frame(w));
      }
      return { frames, asked, rushes: rushes(w).length - n0 };
    };
    const now = arm(false);
    expect(now.rushes).toBe(1);
    expect(now.asked.length).toBeGreaterThan(0);
    expect(now.asked.every((blind) => blind)).toBe(true);
    expect(hashOf(now.frames)).toBe(hashOf(arm(true).frames));
  }, 120_000);

  it('THE OPENING: hidden in his hall or sneaking outside it, long out of sight, the player does not wake him', () => {
    const outside = at(0, 0, -18);
    const cases: [string, Vec3, (i: number) => InputState][] = [
      ['behind the pillar', at(6, 0, 0.9), () => emptyInput()],
      ['sneaking outside the doors', outside, (i) => scriptedInput(['sneak', 'forward'], [], [], i % 240 < 120 ? Math.PI / 2 : -Math.PI / 2)],
    ];
    for (const [name, where, input] of cases) {
      const w = setup(where, masterSpawn(at(6, 0, 8)));
      w.step();
      const from = { ...w.master.pos };
      for (let i = 0; i < 600; i++) w.step(input(i));
      // (from the doors he may see the player outside: that never engaged him either)
      if (where !== outside) expect(priv(w).notSeenT, name).toBeGreaterThan(MASTER_AI.lostSightTime);
      expect(w.master.bossInfo().engaged, name).toBe(false);
      expect(w.master.debug().state, name).toBe('dormant');
      expect(distXZ(w.master.pos, from), name).toBeLessThan(1e-6);
      expect(w.events('bossEngaged'), name).toHaveLength(0);
    }
  }, 120_000);

  it('AN OPEN FIGHT: 15 s in plain sight, the hunt never runs and every step is the same as before (one hash)', () => {
    const arm = (before: boolean) => {
      const open = templeHall();
      open.solids = open.solids.filter((s) => s.tag !== 'pillar'); // nothing to hide behind
      const w = setupReal(at(0, 0, -3), masterSpawn(), open);
      const m = priv(w);
      let asked = 0;
      let hunted = 0;
      if (before) asBefore(w);
      else {
        const hunts = m.huntsForSight.bind(m);
        m.huntsForSight = (tp: Vec3) => {
          const r: boolean = hunts(tp);
          asked++;
          if (r) hunted++;
          return r;
        };
      }
      w.step();
      engage(w);
      const frames: string[] = [];
      for (let i = 0; i < 900; i++) {
        topUp(w);
        // the player runs a 5 m ring round the hall's middle and swings now and then
        const p = w.player.pos;
        const a = Math.atan2(p.x, p.z) + 0.6;
        const yaw = Math.atan2(Math.sin(a) * 5 - p.x, Math.cos(a) * 5 - p.z);
        w.step(scriptedInput(['forward'], i % 45 === 0 ? ['attack'] : [], [], yaw));
        frames.push(frame(w));
      }
      return { hash: hashOf(frames), asked, hunted, tells: w.events('enemyTelegraph', (p) => p.enemyId === MASTER_ID).length };
    };
    const now = arm(false);
    const was = arm(true);
    console.log(`[pillar] open fight: ${now.tells} tells, hash ${now.hash}`);
    expect(now.asked).toBeGreaterThan(0);
    expect(now.hunted).toBe(0);
    expect(now.tells).toBeGreaterThan(0);
    expect(now.hash).toBe(was.hash);
  }, 120_000);
});
