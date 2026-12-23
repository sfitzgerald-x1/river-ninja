// HE EVADES (SORCERER.warp). The user: "no hes easier because forcing him to warp keeps him from attacking. He should warp before getting hit
// and can only be hit while mid cast with a shuriken." One row for each part of that rule, then the duel's numbers, then the player's Berserk.
import { describe, expect, it, vi } from 'vitest';
import type { Action, HitKind, InputState } from '../../core/contract';
import { BODY_SIZE, FIXED_DT } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { fight, type BotMaker, type FightResult } from '../combat/bench';
import { createPlayer } from '../player';
import { BERSERK_RESPECT, inBerserk } from '../shared/berserkRespect';
import { deliverHit, makeHit } from '../shared/damage';
import { COMBAT } from '../shared/tuning';
import { sorcererBot } from './bots';
import { createSorcerer, SORCERER, WARP, type SorcererActor } from './index';
import { wholeOnScreen } from './spells';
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
    // (and his next cast has begun, with its full warning)
    expect(act(w)).toBe('charge');
    expect(w.events('enemyTelegraph').at(-1)!.p).toMatchObject({ kind: 'fire', duration: SORCERER.charge });
  });

  it('who strikes him unseen still lands his blow, and assassinates him', () => {
    const w = arena([spawn(301, at(0, 0, 10), 0)], at(0, 0, 0));
    expect(him(w).awareness()).toBe('unaware');
    expect(strike(w, 'shuriken')).toMatchObject({ applied: true, damage: 8 });
    expect(ports(w)).toHaveLength(0);
    const v = arena([spawn(301, at(0, 0, 10), 0)], at(0, 0, 0));
    expect(strike(v, 'assassination', 999)).toMatchObject({ applied: true, killed: true });
  });
});

describe('2. a warp never costs him an attack', () => {
  it('who strikes and throws every 0.45 s for 30 s gets at least as many spells as one who only runs round him', () => {
    const count = (attacks: boolean): { spells: number; warps: number } => {
      const w = duel();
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
      return { spells: spells(him(w)), warps: him(w).stats.warps };
    };
    const attacker = count(true);
    const runner = count(false);
    console.log(`[warp] 30 s: ${attacker.spells} spells at one who strikes and throws all the time (${attacker.warps} warps), ${runner.spells} at one who only runs`);
    expect(runner.warps).toBe(0);
    expect(runner.spells).toBeGreaterThanOrEqual(4);
    expect(attacker.spells).toBeGreaterThanOrEqual(runner.spells);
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

  it.each([['early in the warning', 0.2], ['late in it', 1.1]] as const)('a sword blow %s: he is gone before it lands, and finishes the spell where he comes out', (_, t) => {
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
interface Tally { /** s he was mid-cast; of those, with an empty hand; the longest such wait */ cast: number; dry: number; longest: number; hits: number; unwarned: number }
/** Mid-cast, as a player sees it. NOT castPhase 'charge': his staff fills from one spell to the next, and he publishes that all the time (contract.ts);
 *  the warning is `telegraph`. Between the fans into a cage he is still in the same cast. */
const midCast = (v: { telegraph?: unknown; castPhase?: string; castPattern?: string; presence?: number }) => (v.presence ?? 1) === 1 && (v.telegraph === 'fire' || v.castPhase === 'release' || v.castPattern === 'cage');

/** Counts what hurts the player, and whether the spell that did it was warned: at least 1 s from the first sign of it to its leaving him. */
function watch(s: SorcererActor, T: Tally): void {
  const ctx = (s as unknown as { lastCtx: ReturnType<Arena['ctx']> }).lastCtx;
  const time = () => (s as unknown as { lastCtx: { time: number } }).lastCtx.time;
  let sign: number | null = null;
  let warned: boolean | null = null; // (of the last spell that left him)
  let left = -Infinity;
  const big = new Set<number>(); // (the marks of his rings and cages)
  const leaves = () => {
    if (time() - left < 0.02) return; // (three bolts, one fan)
    warned = sign !== null && time() - sign >= 1;
    left = time();
    sign = null;
  };
  ctx.events.on('enemyTelegraph', (e) => {
    if (e.enemyId === s.id && e.duration > 0) sign ??= time();
    else if (e.enemyId === s.id) sign = null;
  });
  ctx.events.on('groundTell', (e) => void (e.ownerId === s.id && e.kind === 'fireRing' && big.add(e.tellId!)));
  ctx.events.on('groundTellLit', (e) => void (e.ownerId === s.id && big.has(e.tellId) && leaves()));
  ctx.events.on('throw', (e) => void (e.ownerId === s.id && leaves()));
  ctx.events.on('playerDamaged', () => {
    T.hits++;
    if (warned !== true) T.unwarned++;
  });
}

const duellist =
  (hand: Hand, T: Tally, s: () => SorcererActor): BotMaker =>
  (rng) => {
    const H = HANDS[hand];
    const feet = sorcererBot('decent', { first: 'never', roams: true })(rng); // (it moves and dodges, and never throws)
    let hooked = false;
    let since: number | null = null;
    let throwAt = 0;
    let dry = 0;
    return (q) => {
      if (!hooked) watch(s(), T);
      hooked = true;
      const events = q.events.filter((e) => !(H.blind > 0 && (e.type === 'groundTell' || (e.type === 'throw' && e.p.kind === 'fireBolt')) && rng.next() < H.blind)).map((e) => ({ ...e, time: e.time + H.late }));
      const i = feet({ ...q, events });
      const v = q.enemies.find((e) => e.ninjaClass === 'sorcerer');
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
        const T: Tally = { cast: 0, dry: 0, longest: 0, hits: 0, unwarned: 0 };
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
      `[warp] duel, ${hand}, ${carries} shurikens, he has ${SORCERER.hp}: won ${wins.length} of ${FIGHTS} (died ${rs.filter((r) => r.died).length}), median clear ${med(wins.map((r) => r.clear)).toFixed(1)} s, ` +
        `median hearts lost ${med(rs.map((r) => r.pipsLost))}, spells ${med(cast)}, throws ${med(rs.map((r) => r.throws))}, hits without warning ${sum((t) => t.unwarned)} of ${sum((t) => t.hits)}` +
        ` | empty hand while he is mid-cast: median ${med(tallies.map((t) => t.dry)).toFixed(1)} s a fight, ${((100 * sum((t) => t.dry)) / Math.max(sum((t) => t.cast), 1e-9)).toFixed(0)} % of his casting time, longest wait ${Math.max(...tallies.map((t) => t.longest)).toFixed(1)} s`,
    );
    expect(sum((t) => t.unwarned)).toBe(0);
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
      for (let k = 0; k < 3; k++) expect(strike(w, 'shuriken')).toMatchObject({ applied: true });
      expect(SORCERER.hp - him(w).hp()).toBeGreaterThan(SORCERER.hp * BERSERK_RESPECT.share);
      // (the charge that ran already is finished)
      until(w, () => act(w) === 'cast', 2);
      until(w, () => act(w) === 'none', 2);
      expect(inBerserk(w.player)).toBe(true);
      const from = { ...him(w).pos };
      expect(strike(w, 'swipe', 10)).toMatchObject({ applied: false, evaded: true });
      fair(w, from, ports(w).at(-1)!.to, BERSERK_RESPECT.keep);
      let ended = NaN;
      until(w, () => {
        if (Number.isNaN(ended) && !inBerserk(w.player)) ended = w.sim.time;
        return act(w) === 'charge';
      });
      expect(w.sim.time - ended).toBeGreaterThanOrEqual(0.5 - 2 * FIXED_DT); // (NaN, a charge while it ran, fails here)
      expect(w.sim.time - ended).toBeLessThan(2);
    }));
});
