// HE EVADES (SORCERER.warp). The user: "no hes easier because forcing him to warp keeps him from attacking. He should warp before getting hit
// and can only be hit while mid cast with a shuriken." One row for each part of that rule, then the duel's numbers, then the player's Berserk, and then his
// fireballs (nine), his storm (the rain of twenty-four) and the flames they leave (the Mechanics Lead's rows, §7e).
import { describe, expect, it, vi } from 'vitest';
import type { Action, HitKind, InputState, Level, ProjectileView, RainMarkView } from '../../core/contract';
import { BODY_SIZE, FIXED_DT } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { fight, type BotMaker, type FightResult } from '../combat/bench';
import { createPlayer } from '../player';
import { BERSERK_RESPECT, inBerserk } from '../shared/berserkRespect';
import { deliverHit, makeHit } from '../shared/damage';
import { COMBAT } from '../shared/tuning';
import { sorcererBot, strafe } from './bots';
import { lightPatch } from './fire';
import { createSorcerer, SORCERER, WARP, type SorcererActor } from './index';
import { CLOSE, wholeOnScreen } from './spells';
import { arena, at, flat, solid, spawn, type Arena } from './testkit';

vi.setConfig({ testTimeout: 600_000 });

const him = (w: Arena): SorcererActor => w.sorcerers[0];
const act = (w: Arena) => him(w).debug().act;
const spells = (s: SorcererActor) => s.stats.casts.fan + s.stats.casts.ring;
/** The player's eyes stay on him. */
const eyes = (w: Arena, down: Action[] = [], pressed: Action[] = []): InputState => scriptedInput(down, pressed, [], Math.atan2(him(w).pos.x - w.player.pos.x, him(w).pos.z - w.player.pos.z));
/** This moment, through the game's own camera (`w.ctx()` has none). */
const now = (w: Arena) => w.sim.context({ ...emptyInput(), cameraYaw: w.rig.yaw, cameraPitch: w.rig.pitch, cameraPos: { ...w.rig.position }, aimDir: w.rig.forward() }, FIXED_DT);
const strike = (w: Arena, kind: HitKind, damage = 8, heavy = false) => deliverHit(now(w), him(w), makeHit(w.player, him(w), { kind, damage, knockback: 3, heavy }));
const until = (w: Arena, f: () => boolean, most = 20) => expect(w.run(most, () => eyes(w), f)).toBe(true);
const wait = (w: Arena, s: number) => w.run(s, () => eyes(w));
const ports = (w: Arena) => w.events('teleport', (p) => p.actorId === him(w).id).map((e) => e.p as { phase: string; from: Vec3; to: Vec3 });

/** He is roused, 10 m off, before a player who can take a great deal. */
function duel(o: Parameters<typeof arena>[2] = {}): Arena {
  const w = arena([spawn(301, at(0, 0, 10))], at(0, 0, 0), { maxHp: 500, ...o });
  w.alertAll();
  return w;
}
/** Nothing but his fireballs and his storm, while `f` runs. */
function throwsOnly(f: () => void): void {
  const flags = [SORCERER.ringFor as { on: boolean }, SORCERER.cage as { on: boolean }];
  const was = flags.map((q) => q.on);
  for (const q of flags) q.on = false;
  try {
    f();
  } finally {
    flags.forEach((q, i) => (q.on = was[i]));
  }
}
/** … between two spells: the last one has left him, and its ring, if it was one, has closed. */
function resting(w: Arena): void {
  until(w, () => act(w) === 'cast');
  until(w, () => act(w) === 'none');
  wait(w, 0.4);
  expect(act(w)).toBe('none');
}
/** … `t` s into a charge. Returns when that charge began. */
function charging(w: Arena, t: number): number {
  until(w, () => act(w) === 'charge');
  const began = w.sim.time;
  until(w, () => him(w).debug().actT >= t);
  return began;
}
/** Is `to` a place he may come out at? */
function fair(w: Arena, from: Vec3, to: Vec3, least: number = WARP.fromPlayer): void {
  expect(distXZ(from, to)).toBeGreaterThanOrEqual(WARP.near - 1e-6);
  expect(distXZ(from, to)).toBeLessThanOrEqual(WARP.most + 1e-6);
  expect(distXZ(to, w.player.pos)).toBeGreaterThanOrEqual(least - 1e-6);
  expect(w.sim.physics.waterAt(to.x, to.z)?.depth ?? 0).toBeLessThanOrEqual(0.05);
  expect(w.sim.physics.querySolids(bodyBox({ pos: to, radius: BODY_SIZE.ninja.radius, height: BODY_SIZE.ninja.height }))).toHaveLength(0);
  expect(wholeOnScreen(now(w), to)).toBe(true);
}

describe('1. outside a cast he is gone before anything lands', () => {
  it.each([['swipe', false], ['shuriken', false], ['fire', false], ['heavy', true]] as const)('%s', (kind, heavy) => {
    const w = duel();
    resting(w);
    const from = { ...him(w).pos };
    const hp = him(w).hp();
    expect(strike(w, kind, 18, heavy)).toMatchObject({ applied: false, evaded: true, damage: 0 });
    expect(ports(w).map((p) => p.phase)).toEqual(['vanish']);
    fair(w, from, ports(w)[0].to);
    // (nor does anything while he is gone)
    wait(w, WARP.gone / 2);
    expect(strike(w, 'shuriken')).toMatchObject({ applied: false, evaded: true });
    wait(w, WARP.gone / 2 + 2 * FIXED_DT);
    expect(ports(w).map((p) => p.phase)).toEqual(['vanish', 'appear']);
    expect(distXZ(him(w).pos, ports(w)[0].to)).toBeLessThan(0.5);
    expect(him(w).hp()).toBe(hp);
    expect(him(w).debug().struck).toBeNull();
    // (and his next cast begins, with its full warning, as soon as SORCERER.fan.pace is over since his last ball)
    until(w, () => act(w) === 'charge', SORCERER.fan.pace);
    const last = w.events('throw', (p) => p.ownerId === him(w).id).at(-1)!.time;
    expect(w.sim.time - last).toBeGreaterThanOrEqual(SORCERER.fan.pace - 2 * FIXED_DT);
    expect(w.sim.time - last).toBeLessThanOrEqual(SORCERER.fan.pace + 4 * FIXED_DT);
    expect(w.events('enemyTelegraph').at(-1)!.p).toMatchObject({ kind: 'fire', duration: SORCERER.charge });
  });

  it('as often as he is struck at, right after a storm too, and he shows a cast only while he casts', () =>
    throwsOnly(() => {
      const w = duel();
      him(w).health.hp = SORCERER.hp / 2;
      const shows = () => {
        const v = him(w).view();
        for (const k of ['castPattern', 'castPhase', 'castT'] as const) expect(v[k] !== undefined).toBe(act(w) !== 'none');
      };
      w.run(20, () => (shows(), eyes(w)), () => him(w).stats.storms > 0 && act(w) === 'none');
      expect(him(w).stats.storms).toBe(1);
      const { warps } = him(w).stats;
      for (let n = 1; n <= 5; n++) {
        expect(strike(w, n % 2 ? 'swipe' : 'shuriken').evaded).toBe(true);
        expect(him(w).stats.warps).toBe(warps + n);
        // (not into his next cast, which begins as he arrives: a shuriken would land)
        w.run(1, () => eyes(w), () => !him(w).debug().warping);
        (him(w) as unknown as { breakOff(c: unknown): void }).breakOff(w.ctx());
        shows();
      }
    }));

  it('an unseen star still lands, but a rear blade makes him warp instead of being assassinated', () => {
    const w = arena([spawn(301, at(0, 0, 10), 0)], at(0, 0, 0));
    expect(him(w).awareness()).toBe('unaware');
    expect(strike(w, 'shuriken')).toMatchObject({ applied: true, damage: 8 });
    expect(ports(w)).toHaveLength(0);
    for (const kind of ['swipe', 'assassination'] as const) {
      const v = arena([spawn(301, at(0, 0, 2), 0)], at(0, 0, 0));
      const hp = him(v).health.hp;
      expect(strike(v, kind, 999)).toMatchObject({ applied: false, evaded: true, killed: false });
      expect(him(v).health.hp).toBe(hp);
      expect(him(v).awareness()).toBe('alert');
      expect(him(v).debug().warping).toBe(true);
    }
  });
});

describe('2. a warp never costs him an attack', () => {
  // (while he threw one three this row asked for at least as many spells as at a runner. Nine balls take 1.6 s to leave him, and each blow of the sword in
  // that time holds them up while he is gone; and since `fan.pace` a warp brings the next cast no nearer than 2.5 s after his last ball. So: nothing of his is
  // broken or lost, and under a blow every 0.45 s, more than any player lands, he still casts at half the runner's pace at least)
  it('who strikes and throws every 0.45 s for 30 s breaks no spell and costs him no ball', () => {
    const count = (attacks: boolean): { spells: number; warps: number } => {
      const w = duel();
      const b = balls(w);
      // (he is not to fall: the shurikens that meet him mid-cast land)
      him(w).health.max = him(w).health.hp = 1e6;
      let next = 0;
      for (let i = Math.round(30 / FIXED_DT), t = 0; i > 0; i--, t += FIXED_DT) {
        if (attacks && t >= next) {
          next += 0.45;
          strike(w, 'swipe', 10);
          strike(w, 'shuriken');
        }
        w.step(eyes(w, ['left']));
      }
      expect(him(w).stats.broken).toBe(0);
      // (every throw but one that may still be leaving him has sent all its balls: six into a cage, else nine)
      const { fan } = him(w).stats.casts;
      expect(b.thrown.length).toBeGreaterThanOrEqual(9 * (fan - 1 - him(w).stats.cages) + 6 * him(w).stats.cages - 6);
      return { spells: spells(him(w)), warps: him(w).stats.warps };
    };
    const attacker = count(true);
    const runner = count(false);
    console.log(`[warp] 30 s: ${attacker.spells} spells at one who strikes and throws all the time (${attacker.warps} warps), ${runner.spells} at one who only runs`);
    expect(runner.warps).toBe(0);
    expect(runner.spells).toBeGreaterThanOrEqual(4);
    expect(2 * attacker.spells).toBeGreaterThanOrEqual(runner.spells);
  });
});

describe('3. mid-cast only a shuriken lands, and the spell goes on', () => {
  it('a shuriken: 8 damage, no warp, and the spell leaves him on time', () => {
    const w = duel();
    const began = charging(w, 0.6);
    const { actT } = him(w).debug();
    expect(strike(w, 'shuriken')).toMatchObject({ applied: true, damage: 8, killed: false });
    expect(him(w).hp()).toBe(SORCERER.hp - 8);
    expect(him(w).debug()).toMatchObject({ act: 'charge', actT, struck: null });
    until(w, () => act(w) === 'cast');
    expect(Math.abs(w.sim.time - began - SORCERER.charge)).toBeLessThanOrEqual(2 * FIXED_DT);
    expect(ports(w)).toHaveLength(0);
    expect(him(w).stats).toMatchObject({ broken: 0, calledOff: 0, warps: 0 });
  });

  it.each([['early in the warning', 0.2], ['late in it', SORCERER.charge - 0.1]] as const)('a sword blow %s: he is gone before it lands, and finishes the spell where he comes out', (_, t) => {
    const w = duel();
    charging(w, t);
    const from = { ...him(w).pos };
    expect(strike(w, 'swipe', 10)).toMatchObject({ applied: false, evaded: true, damage: 0 });
    const struck = w.sim.time;
    fair(w, from, ports(w)[0].to);
    until(w, () => act(w) !== 'charge');
    expect(act(w)).toBe('cast');
    expect(spells(him(w))).toBe(1);
    expect(him(w).hp()).toBe(SORCERER.hp);
    expect(him(w).stats).toMatchObject({ broken: 0, calledOff: 0, warps: 1 });
    expect(ports(w).map((p) => p.phase)).toEqual(['vanish', 'appear']);
    // (his new place is seen for half a second at least before the spell leaves it, and it is not put off any longer than that)
    const later = w.sim.time - struck;
    expect(later).toBeGreaterThanOrEqual(WARP.gone + WARP.afterCharge - 2 * FIXED_DT);
    expect(later).toBeLessThanOrEqual(Math.max(WARP.gone + WARP.afterCharge, SORCERER.charge - t) + 3 * FIXED_DT);
  });
});

describe('4. where he comes out', () => {
  it('20 warps beside deep water and a wall: dry ground, 4 m from the player, in the picture, never in the wall', () => {
    const river = { points: [{ x: 9, y: -80 }, { x: 9, y: 80 }], widths: [8, 8], surfaceY: [-0.2, -0.2], flow: 0 };
    const level = flat({ height: (x) => (x > 5 ? -3 : 0), solids: [solid(box3(-9, 0, 6, -8, 8, 14))], extra: { rivers: [river] as never } });
    const w = duel({ level });
    expect(w.sim.physics.waterAt(9, 10)?.depth ?? 0).toBeGreaterThan(1);
    wait(w, 1);
    for (let n = 1; n <= 20; n++) {
      const from = { ...him(w).pos };
      expect(strike(w, 'swipe', 10)).toMatchObject({ applied: false, evaded: true });
      expect(him(w).stats.warps).toBe(n);
      fair(w, from, ports(w).at(-1)!.to);
      wait(w, 0.8);
    }
    expect(ports(w).filter((p) => p.phase === 'appear')).toHaveLength(20);
  });
});

// ---------------------------------------------------------------- 5. the duel
type Hand = 'decent' | 'ordinary';
/** How each of them throws: s from seeing that he casts to the first throw, s from one throw to the next, ± degrees; and how he reads the spells:
 *  s later than the shared decent bot, and the share of their marks he does not see at all (on top of that bot's own 1 in 5). */
const HANDS: Record<Hand, { react: number; gap: [number, number]; aimDeg: number; late: number; blind: number }> = {
  decent: { react: 0.25, gap: [0.35, 0.55], aimDeg: 4, late: 0, blind: 0 },
  ordinary: { react: 0.4, gap: [0.55, 0.85], aimDeg: 7, late: 0.12, blind: 0.15 },
};
interface Tally { /** s he was mid-cast; of those, with an empty hand; the longest such wait */ cast: number; dry: number; longest: number; hits: number; /** fireballs that hit sooner than CLOSE.flight after their throw */ unwarned: number; /** s farther than 18 m from him */ far: number }
/** Mid-cast, as a player sees it. Between the threes into a cage he is still in the same cast. */
const midCast = (v: { telegraph?: unknown; castPhase?: string; castPattern?: string; presence?: number }) => (v.presence ?? 1) === 1 && (v.telegraph === 'fire' || v.castPhase === 'release' || v.castPattern === 'cage');

/** Counts what hurts the player, and the fireballs that hit him before he could have answered them. */
function watch(s: SorcererActor, T: Tally): void {
  const ctx = (s as unknown as { lastCtx: ReturnType<Arena['ctx']> }).lastCtx;
  const time = () => (s as unknown as { lastCtx: { time: number } }).lastCtx.time;
  const thrown = new Map<number, number>();
  ctx.events.on('throw', (e) => void (e.ownerId === s.id && thrown.set(e.projectileId, time())));
  ctx.events.on('projectileImpact', (e) => {
    const t = thrown.get(e.projectileId);
    if (t !== undefined && e.onEntity && !e.harmless && time() - t < CLOSE.flight - 1e-6) T.unwarned++;
  });
  ctx.events.on('playerDamaged', () => void T.hits++);
}
/** m from the middle of a light, or of flames, at which he is clear of them: the flames' own size and a little. */
const CLEAR = SORCERER.patch.radius + 0.25;
/** The balls of a rain that hang over him, or fall: they go nowhere over the ground. */
const lightsOf = (ps: readonly ProjectileView[]): Vec3[] => ps.filter((p) => p.kind === 'fireBolt' && !p.stuck && Math.hypot(p.vel.x, p.vel.z) < 1e-3 && p.vel.y <= 1e-3).map((p) => p.pos);
/** THE ONE PLAIN ANSWER TO THE RAIN: the nearest place to `me` that no light hangs over (nor `also`); null: he stands in one. */
function nearestGap(me: Vec3, lights: readonly Vec3[], also: readonly Vec3[] = []): Vec3 | null {
  const free = (q: Vec3) => [...lights, ...also].every((l) => distXZ(l, q) >= CLEAR);
  if (free(me)) return null;
  for (let d = 0.2; d < 6; d += 0.2)
    for (let k = 0; k < 32; k++) {
      const q = { x: me.x + Math.sin((k * Math.PI) / 16) * d, y: me.y, z: me.z + Math.cos((k * Math.PI) / 16) * d };
      if (free(q)) return q;
    }
  return null;
}

/** The duellist stays this near to the middle of the sorcerer's ground (his leash is 22 m: farther off he would not be cast at), and this near to him. */
const STAYS = { home: 12, him: 16 };

const duellist =
  (hand: Hand, T: Tally, s: () => SorcererActor): BotMaker =>
  (rng) => {
    const H = HANDS[hand];
    const feet = sorcererBot('decent', { first: 'never', roams: true })(rng); // (it moves and dodges, and never throws)
    let hooked = false;
    let since: number | null = null;
    let throwAt = 0;
    let dry = 0;
    let post: Vec3 | null = null;
    let caged = -Infinity; // (until when a cage stands or is warned: in it he keeps to the shared bot's steps)
    let rains: number | null = null; // (since when he has seen lights hang over him)
    const burning = new Map<number, Vec3>();
    return (q) => {
      if (!hooked) watch(s(), T);
      hooked = true;
      const events = q.events.filter((e) => !(H.blind > 0 && (e.type === 'groundTell' || (e.type === 'throw' && e.p.kind === 'fireBolt')) && rng.next() < H.blind)).map((e) => ({ ...e, time: e.time + H.late }));
      let i = feet({ ...q, events });
      const v = q.enemies.find((e) => e.ninjaClass === 'sorcerer');
      for (const e of q.events) {
        if (e.type === 'groundTell' && e.p.kind === 'fireCage') caged = e.time + (e.p.duration as number);
        else if ((e.type === 'groundTellEnd' || e.type === 'groundTellCancel') && caged > q.t) caged = -Infinity;
        else if (e.type === 'fireZone') burning.set(e.p.id as number, e.p.pos as Vec3);
        else if (e.type === 'fireZoneEnd') burning.delete(e.p.id as number);
      }
      if (v) {
        post ??= { ...v.pos };
        if (q.dist(v) > 18) T.far += FIXED_DT;
        const to = q.dist(v) > STAYS.him ? v.pos : distXZ(q.me.pos, post) > STAYS.home ? post : null;
        if (to && q.t > caged && !i.pressed.dodge) i = strafe(q, q.chest(v), Math.atan2(to.x - q.me.pos.x, to.z - q.me.pos.z));
        // (THE RAIN: his reaction after he sees the lights hang he goes to the nearest gap between them, and stays in it, throwing, until they are down)
        const lights = lightsOf(q.projectiles);
        rains = lights.length ? (rains ?? q.t) : null;
        if (rains !== null && q.t >= rains + H.react + H.late) {
          const gap = nearestGap(q.me.pos, lights, [...burning.values()]);
          i = gap ? strafe(q, q.chest(v), Math.atan2(gap.x - q.me.pos.x, gap.z - q.me.pos.z)) : q.aim(q.chest(v));
        }
      }
      if (!v || !midCast(v)) {
        since = null;
        dry = 0;
        return i;
      }
      since ??= q.t;
      T.cast += FIXED_DT;
      dry = q.ammo === 0 ? dry + FIXED_DT : 0;
      if (q.ammo === 0) T.dry += FIXED_DT;
      T.longest = Math.max(T.longest, dry);
      if (q.ammo === 0 || q.t < since + H.react || q.t < throwAt || q.dist(v) > 22 || i.pressed.dodge) return i;
      throwAt = q.t + H.gap[0] + (H.gap[1] - H.gap[0]) * rng.next();
      const off = ((rng.next() * 2 - 1) * H.aimDeg * Math.PI) / 180;
      const chest = q.chest(v);
      const [dx, dz] = [chest.x - q.me.pos.x, chest.z - q.me.pos.z];
      const keys = (Object.keys(i.down) as Action[]).filter((k) => i.down[k]);
      return q.aim({ x: q.me.pos.x + dx * Math.cos(off) + dz * Math.sin(off), y: chest.y, z: q.me.pos.z + dz * Math.cos(off) - dx * Math.sin(off) }, keys, ['throw']);
    };
  };

describe('5. the duel, measured: 20 fights each from seed 1, 5 hearts', () => {
  const FIGHTS = 20;
  const med = (a: number[]) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor((a.length - 1) / 2)] : NaN);
  it.each([['decent', 3], ['decent', 5], ['ordinary', 3], ['ordinary', 5]] as const)('%s, %i shurikens', (hand, carries) => {
    const C = COMBAT as { shurikenMax: number };
    const was = C.shurikenMax;
    const tallies: Tally[] = [];
    const cast: number[] = [];
    const rs: FightResult[] = [];
    C.shurikenMax = carries;
    try {
      for (let k = 0; k < FIGHTS; k++) {
        const T: Tally = { cast: 0, dry: 0, longest: 0, hits: 0, unwarned: 0, far: 0 };
        let s: SorcererActor | null = null;
        rs.push(
          fight({
            player: (q) => createPlayer({ ...q, maxHp: 5 }),
            enemy: (sp, l, d) => (s = createSorcerer(sp, l, d) as SorcererActor),
            bot: duellist(hand, T, () => s!),
            size: 1,
            ground: 'flat',
            radius: 14,
            vary: true,
            seed: 1 + k,
            maxTime: 90,
          }),
        );
        tallies.push(T);
        cast.push(spells(s!));
      }
    } finally {
      C.shurikenMax = was;
    }
    const wins = rs.filter((r) => r.won);
    const sum = (f: (t: Tally) => number) => tallies.reduce((n, t) => n + f(t), 0);
    console.log(
      `[warp] duel, ${hand}, ${carries} shurikens, he has ${SORCERER.hp}: won ${wins.length} of ${FIGHTS} (died ${rs.filter((r) => r.died).length}, out of time ${rs.filter((r) => !r.died && !r.won).length}), median clear ${med(wins.map((r) => r.clear)).toFixed(1)} s, ` +
        `hearts lost fight by fight ${rs.map((r) => r.pipsLost).join(' ')}, median hearts lost ${med(rs.map((r) => r.pipsLost))}, spells ${med(cast)}, throws ${med(rs.map((r) => r.throws))}, hits sooner than ${CLOSE.flight} s ${sum((t) => t.unwarned)} of ${sum((t) => t.hits)}, ${sum((t) => t.far).toFixed(1)} s in all beyond 18 m` +
        ` | empty hand while he is mid-cast: median ${med(tallies.map((t) => t.dry)).toFixed(1)} s a fight, ${((100 * sum((t) => t.dry)) / Math.max(sum((t) => t.cast), 1e-9)).toFixed(0)} % of his casting time, longest wait ${Math.max(...tallies.map((t) => t.longest)).toFixed(1)} s`,
    );
    expect(sum((t) => t.unwarned)).toBe(0);
    if (carries === 3) {
      // (the Mechanics Lead's bars)
      expect(wins.length).toBeGreaterThanOrEqual(hand === 'decent' ? 16 : 10);
      if (hand === 'decent') expect(med(rs.map((r) => r.pipsLost))).toBeLessThanOrEqual(3);
    }
    expect(rs.some((r) => r.throws > 0)).toBe(true);
  });
});

describe("6. the player's Berserk (with 'sorcerer' on the list for these tests only)", () => {
  const listed = (f: () => void) => {
    const list = BERSERK_RESPECT.classes as Set<string>;
    const was = list.has('sorcerer');
    list.add('sorcerer'); // (before he is made: he reads it once)
    try {
      f();
    } finally {
      if (!was) list.delete('sorcerer');
    }
  };
  const berserk = (w: Arena) => {
    w.step(eyes(w, [], ['ability1']));
    until(w, () => inBerserk(w.player), 0.5);
    w.step(eyes(w)); // (he has seen it)
  };
  const ready = () => {
    const w = duel();
    w.kit.combat.grantAbility?.('berserk');
    return w;
  };

  it('one Berserk never kills him from full health, whenever it begins, with every shuriken the player has', () =>
    listed(() => {
      for (const t of [0, 0.4, 0.8, 1.1]) {
        const w = ready();
        charging(w, t);
        berserk(w);
        let n = 0;
        w.run(8, () => eyes(w, [], n++ % 4 === 0 ? ['throw'] : []), () => !inBerserk(w.player));
        expect(inBerserk(w.player)).toBe(false);
        expect(w.events('throw', (p) => p.ownerId === w.player.id).length).toBeGreaterThan(0);
        expect(him(w).alive()).toBe(true);
        expect(him(w).hp()).toBeGreaterThan(0);
      }
    }));

  it('more than half his health gone he warps 9 m clear of the player, and begins no charge until 0.5 s after it ends', () =>
    listed(() => {
      const w = ready();
      charging(w, 0.2);
      berserk(w);
      expect(act(w)).toBe('charge');
      const from = { ...him(w).pos };
      expect(strike(w, 'shuriken', 24)).toMatchObject({ applied: true });
      expect(SORCERER.hp - him(w).hp()).toBeGreaterThan(SORCERER.hp * BERSERK_RESPECT.share);
      // (Lead's rule: going away breaks the cast he is in and warps >= 9 m clear of the player)
      expect(act(w)).toBe('none');
      fair(w, from, ports(w).at(-1)!.to, BERSERK_RESPECT.keep);
      expect(inBerserk(w.player)).toBe(true);
      let ended = NaN;
      until(w, () => {
        if (Number.isNaN(ended) && !inBerserk(w.player)) ended = w.sim.time;
        return act(w) === 'charge';
      });
      expect(w.sim.time - ended).toBeGreaterThanOrEqual(0.5 - 2 * FIXED_DT); // (NaN, a charge while it ran, fails here)
      expect(w.sim.time - ended).toBeLessThan(2);
    }));

  it('it breaks the nine as they leave him: no more of them come, those in the air fly on', () =>
    listed(() => {
      const w = ready();
      const b = balls(w);
      until(w, () => b.thrown.length === 1);
      berserk(w);
      until(w, () => b.thrown.length >= 4);
      const n = b.thrown.length;
      expect(n).toBeLessThan(9);
      const flying = () => w.sim.projectiles.filter((p) => p.alive() && b.thrown.some((q) => q.id === p.id)).length;
      const up = flying();
      expect(up).toBeGreaterThan(0);
      expect(strike(w, 'shuriken', 24)).toMatchObject({ applied: true });
      expect(act(w)).toBe('none');
      expect(flying()).toBe(up);
      w.run(8, () => eyes(w), () => !inBerserk(w.player));
      expect(b.thrown).toHaveLength(n);
    }));
});

// ---------------------------------------------------------------- 7. his fireballs
interface Thrown {
  id: number;
  at: number;
  /** m over the ground from where it left him to the player */
  from: number;
  /** when it hurt somebody (null: it did not) */
  hit: number | null;
}
/** Every fireball of his from now on, and every heart the player loses. */
function balls(w: Arena): { thrown: Thrown[]; hurt: { at: number; n: number }[]; hits(): Thrown[] } {
  const thrown: Thrown[] = [];
  const hurt: { at: number; n: number }[] = [];
  w.sim.events.on('throw', (e) => {
    if (e.ownerId === him(w).id) thrown.push({ id: e.projectileId, at: w.sim.time, from: distXZ(e.pos, w.player.pos), hit: null });
  });
  w.sim.events.on('projectileImpact', (e) => {
    const b = thrown.find((q) => q.id === e.projectileId);
    if (b && e.onEntity && !e.harmless) b.hit = w.sim.time;
  });
  w.sim.events.on('playerDamaged', (e) => void hurt.push({ at: w.sim.time, n: e.amount }));
  return { thrown, hurt, hits: () => thrown.filter((b) => b.hit !== null) };
}
const hearts = (b: ReturnType<typeof balls>) => b.hurt.reduce((n, h) => n + h.n, 0);
/** One cast, its flames counted in: two hearts at most, and 0.8 s at least from one to the next. */
function mostTwo(b: ReturnType<typeof balls>): void {
  expect(hearts(b)).toBeLessThanOrEqual(2);
  for (let k = 1; k < b.hurt.length; k++) expect(b.hurt[k].at - b.hurt[k - 1].at).toBeGreaterThanOrEqual(0.8 - 1e-6);
}
/** The `i`-th of twenty duels, `d` m apart, at `hp` health. */
function nth(i: number, d: number, hp: number = SORCERER.hp): Arena {
  const w = arena([spawn(301 + i, at(0, 0, d))], at(0, 0, 0), { maxHp: 500 });
  him(w).health.hp = hp;
  w.alertAll();
  return w;
}
const TWENTY = Array.from({ length: 20 }, (_, i) => i);
const far = (i: number) => 9.5 + (i % 5) * 0.5;
const side = (i: number): Action => (i % 2 ? 'left' : 'right');
/** Until the first ball of his next throw has left him, the player doing `input`; then `s` s more. */
function volley(w: Arena, b: ReturnType<typeof balls>, s: number, input: () => InputState): void {
  expect(w.run(20, input, () => b.thrown.length > 0)).toBe(true);
  w.run(s, input);
}

/** s from the first ball of the nine until their last flames have hurt whom they can, and before a ball of his next cast can leave him. */
const NINE = 5;

describe('7. nine fireballs', () => {
  it('a. who runs across him at 8.5 m/s loses one heart at most to a nine, 15 of 20 at least', () =>
    throwsOnly(() => {
      const lost: number[] = [];
      for (const i of TWENTY) {
        const w = nth(i, far(i));
        const b = balls(w);
        volley(w, b, NINE, () => eyes(w, [side(i)]));
        expect(b.thrown).toHaveLength(9);
        expect(him(w).stats.storms).toBe(0);
        lost.push(hearts(b));
      }
      console.log(`[fireballs] hearts a runner loses to a nine: ${lost.join(' ')}`);
      expect(lost.filter((n) => n <= 1).length).toBeGreaterThanOrEqual(15);
    }));

  it('b. from full health on: 1.7 s of warning, three threes 0.35 s apart. Who stands still is hit, 20 of 20, for two hearts at most and 0.8 s apart; nothing is marked on the ground', () =>
    throwsOnly(() => {
      for (const i of TWENTY) {
        const w = nth(i, far(i));
        const b = balls(w);
        until(w, () => act(w) === 'charge');
        const began = w.sim.time;
        expect(him(w).view()).toMatchObject({ castPattern: 'bolts', castPhase: 'charge' });
        expect(w.events('enemyTelegraph').at(-1)!.p.duration).toBeCloseTo(1.7, 6);
        volley(w, b, NINE, () => eyes(w));
        expect(b.thrown).toHaveLength(9);
        expect(Math.abs(b.thrown[0].at - began - 1.7)).toBeLessThanOrEqual(3 * FIXED_DT);
        for (let k = 1; k < 9; k++) expect(b.thrown[k].at - b.thrown[k - 1].at).toBeCloseTo(k % 3 ? SORCERER.fan.apart : SORCERER.fan.every, 5);
        expect(b.hits().length).toBeGreaterThan(0);
        for (let k = 0; k < 9; k += 3) expect(b.thrown.slice(k, k + 3).filter((q) => q.hit !== null).length).toBeLessThanOrEqual(1);
        mostTwo(b);
        expect(w.events('groundTell', (p) => p.ownerId === him(w).id)).toHaveLength(0);
      }
    }));

  it('b. from his last ball to his next charge 1.5 s at least, and from charge to charge no less than while he threw three (4.5 s)', () =>
    throwsOnly(() => {
      const w = nth(0, 10);
      const b = balls(w);
      const began: number[] = [];
      let was = act(w);
      w.run(30, () => eyes(w), () => {
        if (act(w) === 'charge' && was !== 'charge') {
          if (b.thrown.length) expect(w.sim.time - b.thrown.at(-1)!.at).toBeGreaterThanOrEqual(1.5 - 2 * FIXED_DT);
          began.push(w.sim.time);
        }
        was = act(w);
        return false;
      });
      expect(began.length).toBeGreaterThan(3);
      for (let k = 1; k < began.length; k++) expect(began[k] - began[k - 1]).toBeGreaterThanOrEqual(4.5 - 2 * FIXED_DT);
    }));

  it('into his ring of fire that holds the player: six, in two threes, and no rain at half his health either', () => {
    for (const hp of [SORCERER.hp, SORCERER.hp / 2]) {
      const w = nth(0, 10, hp);
      const b = balls(w);
      expect(w.run(90, () => eyes(w, ['right']), () => him(w).stats.cages > 0)).toBe(true);
      const before = b.thrown.length;
      const { storms } = him(w).stats;
      w.run(SORCERER.cage.stands - 0.1, () => eyes(w, ['right']));
      expect(b.thrown.length - before).toBe(6);
      expect(him(w).stats.storms).toBe(storms);
      const six = b.thrown.slice(before);
      for (let k = 1; k < 6; k++) expect(six[k].at - six[k - 1].at).toBeGreaterThanOrEqual((k % 3 ? SORCERER.fan.apart : SORCERER.fan.every) - 1e-6);
    }
  });

  it('they turn by 25 degrees a second at most, not at all in the last 3 m, and never rise', () =>
    throwsOnly(() => {
      const w = nth(0, 11);
      const b = balls(w);
      const was = new Map<number, { yaw: number; near: boolean; y: number }>();
      let turned = 0;
      volley(w, b, 2.6, () => {
        for (const p of w.sim.projectiles.map((q) => q.view())) {
          if (!b.thrown.some((q) => q.id === p.id)) continue;
          expect(-p.vel.y).toBeGreaterThanOrEqual(SORCERER.fan.sink.least - 1e-6);
          expect(-p.vel.y).toBeLessThanOrEqual(SORCERER.fan.sink.most + 1e-6);
          expect(Math.hypot(p.vel.x, p.vel.z)).toBeCloseTo(SORCERER.fan.speed, 5);
          const yaw = Math.atan2(p.vel.x, p.vel.z);
          const q = was.get(p.id);
          if (q) {
            const by = Math.abs(Math.atan2(Math.sin(yaw - q.yaw), Math.cos(yaw - q.yaw)));
            expect(by).toBeLessThanOrEqual(q.near ? 1e-9 : SORCERER.fan.turn * FIXED_DT + 1e-9);
            expect(p.vel.y).toBeCloseTo(q.y, 9);
            turned += by;
          }
          was.set(p.id, { yaw, near: q?.near === true || distXZ(p.pos, w.player.pos) <= SORCERER.fan.straight - 0.3, y: p.vel.y }); // (0.3: the player moves before they turn)
        }
        return eyes(w, ['left']);
      });
      expect(turned).toBeGreaterThan(0.1);
    }));

  it('c. a roll begun in the last 0.3 s before a ball arrives is never hit by its three, 0 of 20', () =>
    throwsOnly(() => {
      let hit = 0;
      for (const i of TWENTY) {
        const w = nth(i, far(i));
        const b = balls(w);
        const lead = 0.08 + (0.22 * i) / 19; // (s before the first ball touches him; a roll protects from 0.03 s after its press: PLAYER.dodgeIFrameStart)
        let rolled = false;
        volley(w, b, 2.6, () => {
          const first = w.sim.projectiles.map((q) => q.view()).find((q) => q.id === b.thrown[0]?.id);
          if (rolled || !first || distXZ(first.pos, w.player.pos) > SORCERER.fan.speed * lead + SORCERER.fan.radius + BODY_SIZE.player.radius) return eyes(w);
          rolled = true;
          return eyes(w, [side(i)], ['dodge']);
        });
        expect(rolled).toBe(true);
        if (b.thrown.slice(0, 3).some((q) => q.hit !== null)) hit++;
      }
      expect(hit).toBe(0);
    }));

  it('d. none hits sooner than 0.6 s after its throw, nor is thrown from nearer than 8.5 m (SORCERER.fan.near), however near the player starts and if he runs in', () =>
    throwsOnly(() => {
      for (const i of TWENTY) {
        const w = nth(i, 3 + (i % 6));
        const b = balls(w);
        // (one in two stands; the other keeps running at him)
        w.run(12, () => eyes(w, i % 2 ? ['forward'] : []));
        expect(b.thrown.length).toBeGreaterThan(0);
        for (const q of b.thrown) {
          expect(q.from).toBeGreaterThanOrEqual(8.5);
          if (q.hit !== null) expect(q.hit - q.at).toBeGreaterThanOrEqual(CLOSE.flight - 1e-6);
        }
      }
    }));
});

/** One light of a rain, as the player sees it: where it hangs, and when it stopped and fell. */
interface Lamp {
  at: Vec3;
  hung: number;
  fell: number;
}
/** The rain that leaves him next: every light of it, and where the player stood when they stopped climbing. `see` after every step. */
function rainOf(w: Arena, b: ReturnType<typeof balls>) {
  const lamps = new Map<number, Lamp>();
  let was: Vec3 = { ...w.player.pos };
  let stood: Vec3 | null = null;
  const see = (): boolean => {
    for (const p of w.sim.projectiles.map((q) => q.view())) {
      if (p.stuck || !b.thrown.some((q) => q.id === p.id)) continue;
      const lamp = lamps.get(p.id);
      const still = Math.hypot(p.vel.x, p.vel.y, p.vel.z) < 1e-9;
      if (still && !lamp) {
        lamps.set(p.id, { at: { ...p.pos }, hung: w.sim.time, fell: NaN });
        stood ??= was; // (they stopped at the end of the step before)
      } else if (lamp && !still && Number.isNaN(lamp.fell)) {
        lamp.fell = w.sim.time;
        expect(p.vel).toEqual({ x: 0, y: -SORCERER.storm.fall, z: 0 });
      }
      if (lamp) expect(distXZ(p.pos, lamp.at)).toBeLessThan(1e-6);
    }
    was = { ...w.player.pos };
    return false;
  };
  return { lamps, see, stood: () => stood };
}
/** s from the first ball of a rain that leaves him until the last is down, and before a ball of his next cast can leave him. */
const RAINS = 4.6;
/** Through his next rain, the player doing `input`. */
function rainOn(w: Arena, input: (r: ReturnType<typeof rainOf>) => InputState) {
  const b = balls(w);
  const r = rainOf(w, b);
  expect(w.run(10, () => input(r), () => (r.see(), b.thrown.length > 0))).toBe(true);
  expect(him(w).stats.storms).toBe(1);
  w.run(RAINS, () => input(r), r.see);
  return { b, r, lamps: [...r.lamps.values()] };
}
/** His fight is a heart battle, with `n` red ninjas at his side. */
function company(n: number, hp: number): Arena {
  const level: Level = flat({ extra: { battles: [{ groupId: 1, gap: 0.4 }] } });
  const reds = Array.from({ length: n }, (_, k) => spawn(401 + k, at(k * 3 - 6, 0, 14), Math.PI, {}, 'blade'));
  const w = arena([spawn(301, at(0, 0, 10)), ...reds], at(0, 0, 0), { maxHp: 5000, level });
  him(w).health.hp = hp;
  w.alertAll();
  return w;
}

describe('8. the storm, at half his health: a rain out of the sky', () => {
  const HALF = SORCERER.hp / 2;
  it('e. 2.2 s of warning, twenty-four climb in 1.2 s and hang 14 m up for 0.8 s, all at once; then they fall straight down, eight at a time, 0.4 s apart', () =>
    throwsOnly(() => {
      for (const i of TWENTY) {
        const w = nth(i, far(i), HALF);
        const input = () => eyes(w, i % 2 ? [side(i >> 1)] : []);
        expect(w.run(10, input, () => act(w) === 'charge')).toBe(true);
        const began = w.sim.time;
        expect(him(w).view()).toMatchObject({ castPattern: 'fan', castPhase: 'charge' });
        expect(w.events('enemyTelegraph').at(-1)!.p.duration).toBeCloseTo(2.2, 6);
        const { b, r, lamps } = rainOn(w, input);
        const [first, last] = [b.thrown[0].at, b.thrown.at(-1)!.at];
        expect(b.thrown).toHaveLength(SORCERER.storm.balls);
        expect(Math.abs(first - began - 2.2)).toBeLessThanOrEqual(3 * FIXED_DT);
        expect(last - first).toBeLessThanOrEqual(SORCERER.storm.climb);
        expect(lamps).toHaveLength(SORCERER.storm.balls);
        for (const q of lamps) {
          expect(q.at.y).toBeCloseTo(14, 5);
          expect(Math.abs(q.hung - first - 1.2)).toBeLessThanOrEqual(3 * FIXED_DT);
        }
        // (three eights, near ones and far ones in each)
        const fell = lamps.map((q) => q.fell).sort((x, y) => x - y);
        const waveSizes = [0, 1, 2].map((w) => Math.floor((fell.length + 2 - w) / 3));
        for (let k = 0, wIdx = 0, acc = waveSizes[0]; k < fell.length; k++) { while (k >= acc) acc += waveSizes[++wIdx]; expect(Math.abs(fell[k] - lamps[0].hung - 0.8 - 0.4 * wIdx)).toBeLessThanOrEqual(2 * FIXED_DT); }
        const stood = r.stood()!;
        for (const k of [0, 1, 2]) {
          const eight = lamps.filter((q) => Math.abs(q.fell - lamps[0].hung - 0.8 - 0.4 * k) <= 2 * FIXED_DT).map((q) => distXZ(q.at, stood));
          expect(Math.min(...eight)).toBeLessThanOrEqual(SORCERER.storm.near.within);
          expect(Math.max(...eight)).toBeGreaterThan(SORCERER.storm.near.within);
        }
        // (none is down, on the ground or on him, sooner than 1.5 s after it stopped)
        for (const e of w.events('projectileImpact', (p) => r.lamps.has(p.projectileId as number))) expect(e.time - r.lamps.get(e.p.projectileId as number)!.hung).toBeGreaterThanOrEqual(1.5 - 2 * FIXED_DT);
        // THE MAP: one over him, seven more within 6 m, all within 20 m, and a lane between any two
        const off = lamps.map((q) => distXZ(q.at, stood)).sort((x, y) => x - y);
        expect(off[0]).toBeLessThan(0.02);
        expect(off.filter((d) => d <= SORCERER.storm.near.within + 1e-6)).toHaveLength(1 + SORCERER.storm.near.many);
        expect(off.at(-1)!).toBeLessThanOrEqual(20 + 1e-6);
        for (const [k, q] of lamps.entries()) for (const o of lamps.slice(k + 1)) expect(distXZ(q.at, o.at)).toBeGreaterThanOrEqual(SORCERER.storm.apart - 1e-4);
        mostTwo(b);
        // (the lights are the mark: there is no other)
        expect(w.events('groundTell', (p) => p.ownerId === him(w).id)).toHaveLength(0);
      }
    }));

  it('b. who walks out from under the nearest light to the nearest gap is not hit, 18 of 20 at least; who stands still is, 20 of 20', () =>
    throwsOnly(() => {
      let [clear, hit] = [0, 0];
      for (const i of TWENTY) {
        const walks = nth(i, far(i), HALF);
        const { b } = rainOn(walks, () => {
          const gap = nearestGap(walks.player.pos, lightsOf(walks.sim.projectiles.map((q) => q.view())));
          return gap ? scriptedInput(['forward'], [], [], Math.atan2(gap.x - walks.player.pos.x, gap.z - walks.player.pos.z)) : eyes(walks);
        });
        if (hearts(b) === 0) clear++;
        const stands = nth(i, far(i), HALF);
        const s = rainOn(stands, () => eyes(stands));
        if (hearts(s.b) > 0) hit++;
        mostTwo(s.b);
      }
      console.log(`[rain] into the nearest gap: not hit in ${clear} of 20; standing still: hit in ${hit} of 20`);
      expect(clear).toBeGreaterThanOrEqual(18);
      expect(hit).toBe(20);
    }));

  it('e. a roof lets nothing through: the lights over it go out on it', () =>
    throwsOnly(() => {
      const roof = box3(3, 6, -9, 12, 6.4, 5);
      const over = (p: Vec3) => p.x > roof.min.x && p.x < roof.max.x && p.z > roof.min.z && p.z < roof.max.z;
      let lights = 0;
      for (const i of [0, 1, 2, 3, 4]) {
        const w = arena([spawn(301 + i, at(0, 0, 10))], at(0, 0, 0), { maxHp: 500, level: flat({ solids: [solid(roof)] }) });
        him(w).health.hp = HALF;
        w.alertAll();
        const { r, lamps } = rainOn(w, () => {
          for (const p of w.sim.projectiles.map((q) => q.view())) if (p.kind === 'fireBolt' && !p.stuck && p.vel.y < 0 && over(p.pos)) expect(p.pos.y).toBeGreaterThan(roof.max.y - 1e-3);
          return eyes(w);
        });
        lights += lamps.filter((q) => over(q.at)).length;
        for (const e of w.events('projectileImpact', (p) => r.lamps.has(p.projectileId as number) && over(p.pos as Vec3))) expect((e.p.pos as Vec3).y).toBeCloseTo(roof.max.y, 3);
        expect(w.events('fireZone', (p) => over(p.pos as Vec3))).toHaveLength(0);
      }
      expect(lights).toBeGreaterThan(5);
    }));

  it('e. at a player under a roof he throws the nine instead, also when he has run in under it since the warning began', () =>
    throwsOnly(() => {
      const level = () => flat({ solids: [solid(box3(-4, 6, -4, 4, 6.4, 3))] });
      const w = arena([spawn(301, at(0, 0, 10))], at(0, 0, 0), { maxHp: 500, level: level() });
      him(w).health.hp = HALF;
      w.alertAll();
      const b = balls(w);
      volley(w, b, 3, () => eyes(w));
      expect(b.thrown).toHaveLength(9);
      expect(him(w).stats.storms).toBe(0);

      const v = arena([spawn(301, at(0, 0, 10))], at(-5.5, 0, 0), { maxHp: 500, level: level() });
      him(v).health.hp = HALF;
      v.alertAll();
      const c = balls(v);
      until(v, () => act(v) === 'charge');
      expect(him(v).debug().spell).toBe('fan');
      Object.assign(v.player.pos, { x: 0, z: 0 });
      volley(v, c, 3, () => eyes(v));
      expect(c.thrown).toHaveLength(9);
      expect(him(v).stats.storms).toBe(0);
    }));

  it('broken as it climbs: nothing more leaves him, and what is up already still hangs and falls', () =>
    throwsOnly(() => {
      const w = nth(0, 10, HALF);
      const b = balls(w);
      const r = rainOf(w, b);
      expect(w.run(10, () => eyes(w), () => (r.see(), b.thrown.length >= 10))).toBe(true);
      const n = b.thrown.length;
      expect(n).toBeLessThan(24);
      (him(w) as unknown as { breakOff(c: unknown): void }).breakOff(w.ctx());
      w.run(4.3, () => eyes(w), r.see);
      expect(b.thrown.slice(0, n).every((q) => r.lamps.has(q.id))).toBe(true);
      expect(r.lamps.size).toBe(n);
      expect(w.events('projectileImpact', (p) => r.lamps.has(p.projectileId as number))).toHaveLength(n);
    }));

  it('his first cast after he has crossed half', () =>
    throwsOnly(() => {
      const w = nth(0, 10);
      until(w, () => act(w) === 'cast');
      him(w).health.hp = HALF;
      until(w, () => act(w) === 'none');
      until(w, () => act(w) === 'charge');
      expect(him(w).debug().spell).toBe('fan');
    }));

  it('in a battle only where three of it live at most', () => {
    const many = company(3, HALF);
    many.run(30, () => eyes(many));
    expect(him(many).stats.casts.fan).toBeGreaterThan(0);
    expect(him(many).stats.storms).toBe(0);
    const few = company(2, HALF);
    few.run(60, () => eyes(few), () => him(few).stats.storms > 0);
    expect(him(few).stats.storms).toBe(1);
  });

  it('e. never above half his health', () =>
    throwsOnly(() => {
      const w = nth(0, 10, HALF + 1);
      w.run(20, () => eyes(w));
      expect(him(w).stats.casts.fan).toBeGreaterThan(2);
      expect(him(w).stats.storms).toBe(0);
    }));

  it('e. his first cast, then every third at most, and never while a cage stands', () => {
    let [storms, cages] = [0, 0];
    for (const i of [0, 1, 2]) {
      const w = nth(i, 10, HALF);
      const casts: string[] = [];
      let caged = false;
      w.sim.events.on('groundTell', (e) => void (e.kind === 'fireCage' && (caged = true)));
      const over = (e: { tellId: number }) => {
        const c = w.events('groundTell', (p) => p.kind === 'fireCage').at(-1);
        if (c?.p.tellId === e.tellId) caged = false;
      };
      w.sim.events.on('groundTellEnd', over);
      w.sim.events.on('groundTellCancel', over);
      let was = act(w);
      w.run(60, () => eyes(w, [side(i)]), () => {
        const q = him(w).debug();
        if (q.act === 'charge' && was !== 'charge') casts.push(q.spell!);
        else if (q.act === 'charge') casts[casts.length - 1] = q.spell!; // (a cage that could not stand has become fireballs)
        if (q.spell === 'fan') expect(caged).toBe(false);
        was = q.act;
        return false;
      });
      expect(casts[0]).toBe('fan');
      for (let k = 1; k < casts.length; k++) if (casts[k] === 'fan') expect(casts.slice(Math.max(0, k - 2), k)).not.toContain('fan');
      storms += casts.filter((q) => q === 'fan').length;
      cages += him(w).stats.cages;
    }
    expect(storms).toBeGreaterThan(3);
    expect(cages).toBeGreaterThan(0);
  });
});

/** What is seen of one ball of a rain and of its mark, step by step. */
interface Marked {
  /** its mark as first published, and the last seconds left */
  mark: RainMarkView | null;
  left: number;
  steps: number;
  /** where it came down, or went out */
  end: Vec3 | null;
}
/** Through his next rain, over a player who stands and cannot be hurt by it: every ball with its mark. What must hold on every step is asked here. */
function marksOf(level: Level, i = 0, playerAt: Vec3 = at(0, 0, 0)) {
  const w = arena([spawn(301 + i, at(playerAt.x, playerAt.y, playerAt.z + 10))], playerAt, { maxHp: 500, level });
  him(w).health.hp = SORCERER.hp / 2;
  w.alertAll();
  const b = balls(w);
  const seen = new Map<number, Marked>();
  let array: readonly RainMarkView[] | null = null;
  w.sim.events.on('projectileImpact', (e) => {
    const q = seen.get(e.projectileId);
    if (q && !e.onEntity) q.end = { ...e.pos };
  });
  const see = (): boolean => {
    const marks = him(w).view().rainMarks;
    if (marks) {
      expect(marks.length).toBeGreaterThan(0);
      array ??= marks;
      expect(marks).toBe(array); // (one array, used again)
    }
    const up = w.sim.projectiles.filter((p) => p.alive()).map((p) => p.view()).filter((p) => !p.stuck && b.thrown.some((q) => q.id === p.id));
    // (none while they climb: the step in which they arrive still belongs to the climb)
    const down = up.filter((p) => Math.hypot(p.vel.x, p.vel.z) < 1e-9 && p.vel.y <= 0);
    if (!down.length) expect(marks).toBeUndefined();
    let marked = 0;
    for (const p of down) {
      const q = seen.get(p.id) ?? { mark: null, left: Infinity, steps: 0, end: null };
      const m = marks?.find((o) => distXZ(o, p.pos) < 1e-6);
      if (!seen.has(p.id)) q.mark = m ? { ...m } : null;
      seen.set(p.id, q);
      expect(m !== undefined).toBe(q.mark !== null); // (from its first step in the sky to its last, or never)
      q.steps++;
      if (!m) continue;
      marked++;
      expect(m).toMatchObject({ x: q.mark!.x, y: q.mark!.y, z: q.mark!.z, radius: SORCERER.patch.radius, of: q.mark!.of });
      expect(m.left).toBeLessThan(q.left);
      expect(m.left).toBeGreaterThanOrEqual(0);
      expect(m.left).toBeLessThanOrEqual(m.of);
      q.left = m.left;
    }
    // (and no mark without its ball: it is gone in the step in which the ball is)
    expect(marks?.length ?? 0).toBe(marked);
    return false;
  };
  expect(w.run(20, () => eyes(w), () => (see(), him(w).stats.storms > 0))).toBe(true);
  w.run(RAINS, () => eyes(w), see);
  expect(him(w).view().rainMarks).toBeUndefined();
  return { w, all: [...seen.values()] };
}
/** Its mark lay where it came down, and its seconds ran from `of` to 0. */
function exact(q: Marked): void {
  expect(q.mark).not.toBeNull();
  expect(q.end).not.toBeNull();
  expect(distXZ(q.mark!, q.end!)).toBeLessThan(0.05);
  expect(Math.abs(q.mark!.y - q.end!.y)).toBeLessThan(0.05);
  expect(q.mark!.of - q.mark!.left).toBeLessThanOrEqual(FIXED_DT + 1e-6);
  expect(q.left).toBeLessThanOrEqual(FIXED_DT + 1e-6);
  expect(Math.abs(q.steps * FIXED_DT - q.mark!.of)).toBeLessThanOrEqual(2 * FIXED_DT);
}

describe('8b. the marks of the rain on the ground (CharacterView.rainMarks)', () => {
  it('none while the balls climb; from the first step they hang each has its mark, where it lands, until it lands', () =>
    throwsOnly(() => {
      for (const i of [0, 1, 2]) {
        const { all } = marksOf(flat(), i);
        expect(all).toHaveLength(SORCERER.storm.balls);
        const landed = all.filter((q) => q.end);
        expect(landed.length).toBeGreaterThanOrEqual(SORCERER.storm.balls - 2); // (the one over him hits him)
        for (const q of landed) exact(q);
        for (const q of all) expect(q.mark!.y).toBeCloseTo(0, 5);
      }
    }));

  it('on a slope, a bridge and stone steps it lies on the very surface the ball meets', () =>
    throwsOnly(() => {
      const slope = (x: number) => Math.max(0, x - 3) * 0.2;
      const rise = marksOf(flat({ height: slope })).all.filter((q) => q.end);
      for (const q of rise) exact(q);
      expect(rise.filter((q) => q.mark!.y > 0.5).length).toBeGreaterThan(2);
      for (const q of rise) expect(q.mark!.y).toBeCloseTo(slope(q.mark!.x), 1);

      // (a deck 3 m over the ground: a player has room to stand under it, and it is ground all the same)
      const deck = box3(4, 2.7, -20, 12, 3, 20);
      const bridge = marksOf(flat({ solids: [solid(deck, { tag: 'bridge' })] })).all.filter((q) => q.end);
      for (const q of bridge) exact(q);
      const on = bridge.filter((q) => q.end!.x > deck.min.x && q.end!.x < deck.max.x);
      expect(on.length).toBeGreaterThan(2);
      for (const q of on) expect(q.mark!.y).toBeCloseTo(3, 5);

      const tread = (k: number) => box3(4 + 2 * k, 0, -20, 6 + 2 * k, 0.3 * (k + 1), 20);
      const steps = marksOf(flat({ solids: [0, 1, 2, 3].map((k) => solid(tread(k), { tag: 'temple-step' })) })).all.filter((q) => q.end);
      for (const q of steps) exact(q);
      expect(steps.filter((q) => q.mark!.y > 0.25).length).toBeGreaterThan(2);
    }));

  it.each([
    ['a roof', () => solid(box3(4, 6, -20, 14, 6.4, 20))],
    ['a low roof with a tag', () => solid(box3(4, 1.5, -20, 14, 2, 20), { tag: 'roof' })],
    ['a tree', () => solid(box3(4, 0, -5, 14, 9, 5), { tag: 'trunk', shape: 'cylinder' })],
  ] as const)('%s stops the ball: no mark on it or under it, and no flames', (_, make) =>
    throwsOnly(() => {
      const s = make();
      const over = (p: Vec3) =>
        s.shape === 'cylinder' ? Math.hypot(p.x - 9, p.z) < 5 : p.x > s.box.min.x && p.x < s.box.max.x && p.z > s.box.min.z && p.z < s.box.max.z;
      let stopped = 0;
      for (const i of [0, 1, 2]) {
        const { w, all } = marksOf(flat({ solids: [s] }), i);
        for (const q of all) {
          if (!q.end) continue;
          if (!over(q.end)) exact(q);
          else {
            stopped++;
            expect(q.mark).toBeNull();
            expect(q.end.y).toBeCloseTo(s.box.max.y, 3);
          }
        }
        expect(w.events('fireZone', (p) => over(p.pos as Vec3))).toHaveLength(0);
      }
      expect(stopped).toBeGreaterThan(0);
    }));
});

describe('9. the flames they leave', () => {
  it('f. in a fight: never more than 24 at once, no two within 1.5 m', () =>
    throwsOnly(() => {
      let lit = 0;
      for (const i of [0, 1, 2, 3]) {
        const w = nth(i, 10, SORCERER.hp / 2);
        const live = new Map<number, Vec3>();
        w.sim.events.on('fireZoneEnd', (e) => void live.delete(e.id));
        w.sim.events.on('fireZone', (e) => {
          expect(e).toMatchObject({ radius: 1.2, duration: 3 });
          for (const p of live.values()) expect(distXZ(p, e.pos)).toBeGreaterThanOrEqual(1.5);
          live.set(e.id, { ...e.pos });
          expect(live.size).toBeLessThanOrEqual(24);
          lit++;
        });
        w.run(40, () => eyes(w, [side(i)]));
      }
      expect(lit).toBeGreaterThan(20);
    }));

  it('f. in a battle of more than four: never more than 6 of his', () => {
    const w = company(4, SORCERER.hp);
    const live = new Set<number>();
    let most = 0;
    w.sim.events.on('fireZoneEnd', (e) => void live.delete(e.id));
    w.sim.events.on('fireZone', (e) => {
      if (e.ownerId !== him(w).id) return;
      live.add(e.id);
      most = Math.max(most, live.size);
    });
    w.run(40, () => eyes(w, ['left']));
    expect(most).toBeGreaterThan(0);
    expect(most).toBeLessThanOrEqual(6);
  });

  it('f. his seventh there puts his own oldest out, and none of another', () => {
    const w = arena([spawn(301, at(0, 0, 40))], at(0, 0, -40));
    const light = (id: number, n: number, most?: number) => lightPatch(w.ctx(), at((n % 4) * 6 - 9, 0, Math.floor(n / 4) * 6 - 9), { id, admit: () => true, storm: null, ...(most ? { most } : {}) });
    const other = light(302, 0);
    const his = [1, 2, 3, 4, 5, 6, 7].map((n) => light(301, n, 6));
    expect([other, ...his]).not.toContain(null);
    expect(w.events('fireZoneEnd').map((e) => e.p.id)).toEqual([his[0]]);
  });

  it('f. the twenty-fifth puts the oldest out; one too near to another is not lit', () => {
    const w = arena([spawn(301, at(0, 0, 40))], at(0, 0, -40));
    const light = (x: number, z: number) => lightPatch(w.ctx(), at(x, 0, z), { id: 301, admit: () => true, storm: null });
    const ids: number[] = [];
    for (let n = 0; n < 28; n++) {
      const id = light((n % 7) * 6 - 18, Math.floor(n / 7) * 6 - 9);
      expect(id).not.toBeNull();
      ids.push(id!);
      expect(w.events('fireZoneEnd')).toHaveLength(Math.max(0, n - 23));
    }
    expect(w.events('fireZoneEnd').map((e) => e.p.id)).toEqual(ids.slice(0, 4));
    expect(light(18 + 1.4, 9)).toBeNull();
    expect(w.events('fireZoneEnd')).toHaveLength(4);
  });
});
