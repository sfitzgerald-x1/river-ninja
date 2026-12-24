// THE BERSERKER AND THE FIGHT'S LULL (Battle.lull, shared/turn.ts `rests` / `called`): one who only waits out his own rest says so, and called he attacks
// with his whole warning. Real berserkers and player, who is put on his spot every step and stays whole.
// HIS OWN REST IS SHORT: `decideIn` is 0.26 to 0.69 s, so with a lull of 1.0 s he is up again before anybody calls him. The rows that need a call
// therefore stretch his rest (`stretch`, LONG s), and each of them has its control.
import { describe, expect, it, vi } from 'vitest';
import { FIXED_DT, type Battle, type EnemySpawn, type InputState, type Level, type Solid } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { arena, flatLevel, solid } from '../archer/testkit';
import { squadFor } from '../enemies';
import { Battles } from '../enemies/battle';
import { standsBy } from '../shared/battle';
import { yawToward } from '../shared/targeting';
import { BERSERKER as B, BERSERKER_AI as AI, BerserkerActor, type BerserkerAttack } from './index';

vi.setConfig({ testTimeout: 60_000 }); // (whole fights)

const PI = Math.PI;
const G = 78;
const GAP = 0.4;
const LULL = 1.0;
const LONG = 30;
const ONE = 7801;
const TWO = 7802;
type Rules = Partial<Omit<Battle, 'gap'>>;
const P = (x: number, z: number, y = 0): Vec3 => ({ x, y, z });
const sp = (id: number, x: number, z: number, extra: Partial<EnemySpawn> = {}): EnemySpawn => ({ id, kind: 'ninja', class: 'berserker', pos: P(x, z), yaw: PI, groupId: G, ...extra });

interface Priv {
  decideIn: number;
  history: BerserkerAttack[];
  climb: { path: Vec3[] | null } | null;
  cover: object | null;
  isWarden: boolean;
}
const priv = (b: BerserkerActor) => b as unknown as Priv;

function build(enemies: EnemySpawn[], rules: Rules, he: Vec3 = P(0, 0), base: Level = flatLevel()) {
  const level: Level = { ...base, battles: [{ groupId: G, gap: GAP, ...rules }] };
  level.spawns = { ...level.spawns, enemies };
  const w = arena(enemies, he, { level });
  const health = (w.player as unknown as { health: { hp: number; max: number } }).health;
  const battles = new Battles(level);
  const f = {
    w, he: { ...he }, back: 4,
    ber: w.enemies.filter((e): e is BerserkerActor => e instanceof BerserkerActor),
    turn: () => squadFor(w.sim.physics, G).turn!,
    tells: (id?: number) => w.events('enemyTelegraph', (p) => id === undefined || p.enemyId === id).map((e) => e.time),
    step(): void {
      health.hp = health.max;
      Object.assign(w.player.pos, f.he);
      const p = w.player.pos, yaw = yawToward(p, w.enemies[0].pos), i: InputState = scriptedInput([], [], [], yaw);
      i.cameraPos = P(p.x - Math.sin(yaw) * f.back, p.z - Math.cos(yaw) * f.back, p.y + 2.2);
      i.fovY = PI / 3;
      i.aspect = 16 / 9;
      w.sim.step(i, FIXED_DT);
      battles.step(w.sim.context(i, FIXED_DT));
    },
    run(secs: number, each: () => boolean | void = () => {}): boolean {
      for (let k = 0; k < Math.round(secs * 60); k++) {
        f.step();
        if (each() === true) return true;
      }
      return false;
    },
  };
  f.step(); // (everybody is placed)
  return f;
}
type Fight = ReturnType<typeof build>;

/** Every `rests` and `called` of the fight from here on; `each` is run as somebody says he rests. */
function listen(f: Fight, each: (id: number) => void = () => {}) {
  const t = f.turn(), out = { rests: [] as { id: number; now: number; since: number }[], asked: [] as number[], calls: [] as { id: number; now: number }[] };
  const rests = t.rests.bind(t), called = t.called.bind(t);
  t.rests = (id, now, since) => {
    out.rests.push({ id, now, since });
    each(id);
    rests(id, now, since);
  };
  t.called = (id, now) => {
    const yes = called(id, now);
    out.asked.push(id);
    if (yes) out.calls.push({ id, now });
    return yes;
  };
  return out;
}
const by = <T extends { id: number }>(list: T[], id: number) => list.filter((e) => e.id === id);

/** Run after every step: whoever has just come out of an opening rests LONG s, not his own 0.26 to 0.69. */
function stretch(f: Fight): () => void {
  const open = new Map<number, boolean>();
  return () => {
    for (const b of f.ber) {
      if (open.get(b.id) && b.debug().action === 'none') priv(b).decideIn = LONG;
      open.set(b.id, b.isOpen());
    }
  };
}
/** Run after every step: they never come to the end of their rest. */
const neverDone = (f: Fight) => () => {
  for (const b of f.ber) priv(b).decideIn = LONG;
};

/** `secs` of fighting. `quiet`: the longest time with no attack open while one of them stood within his combo's reach, past his recovery.
 *  `warnings`: how long each first warning lasted. `two`: steps with two attacks at once. */
function watch(f: Fight, secs: number, each: () => void = () => {}) {
  const out = { quiet: 0, two: 0, warnings: [] as { a: BerserkerAttack; s: number }[] };
  const open = new Map<number, { a: BerserkerAttack; n: number }>();
  let n = 0;
  f.run(secs, () => {
    each();
    const live = f.ber.filter((b) => b.attacking()).length;
    if (live > 1) out.two++;
    const ready = f.ber.some((b) => b.alive() && b.awareness() === 'alert' && b.debug().action === 'none' && distXZ(b.pos, f.w.player.pos) <= B.combo.start);
    n = live === 0 && ready ? n + 1 : 0;
    out.quiet = Math.max(out.quiet, n * FIXED_DT);
    for (const b of f.ber) {
      const { action, attack } = b.debug(), was = open.get(b.id);
      if (action === 'tell') open.set(b.id, { a: attack!, n: (was?.n ?? 0) + 1 });
      else if (was) {
        out.warnings.push({ a: was.a, s: was.n * FIXED_DT });
        open.delete(b.id);
      }
    }
  });
  return out;
}
const whole = (o: ReturnType<typeof watch>, why: string) => {
  expect(o.warnings.length, `${why}: they attack`).toBeGreaterThan(5);
  for (const { a, s } of o.warnings) {
    expect(s, `${why}: ${a}, whole`).toBeGreaterThanOrEqual(B[a].telegraph - 1e-6);
    expect(s, `${why}: ${a}, no longer`).toBeLessThanOrEqual(B[a].telegraph + FIXED_DT + 1e-6);
  }
};
const LIMIT = LULL + 2 * FIXED_DT + 1e-6;

describe('two of them in a battle with a lull of 1.0 s', () => {
  it('a player who stands and rolls: nobody quiet for longer than the lull and two steps, whole warnings, one at a time, 5 seeds', () => {
    for (let s = 0; s < 5; s++) {
      const f = build([sp(ONE + s * 10, -3, 8), sp(TWO + s * 10, 3, 8)], { lull: LULL });
      const heard = listen(f);
      f.w.alertAll();
      let k = 0;
      // (he stands 1.6 s, then rolls 3.5 m aside in 0.4 s, and the next time back)
      const roll = () => {
        const t = (k++ * FIXED_DT) % 4, at = (q: number) => Math.min(1, Math.max(0, q / 0.4));
        f.he.x = 3.5 * (at(t - 1.6) - at(t - 3.6));
      };
      const o = watch(f, 40, roll);
      console.log(`LULL two berserkers, seed ${s}: longest quiet ${o.quiet.toFixed(3)} s, ${o.warnings.length} warnings, ${heard.calls.length} calls, ${JSON.stringify(f.turn().stats)}`);
      expect(o.quiet, `seed ${s}`).toBeLessThanOrEqual(LIMIT);
      expect(o.two, `seed ${s}`).toBe(0);
      expect(f.turn().stats, `seed ${s}`).toMatchObject({ overran: 0, clashes: 0 });
      whole(o, `seed ${s}`);
    }
  });
  it('the same where each would rest 30 s: the calls keep it, and without `lull` nothing does', () => {
    for (let s = 0; s < 3; s++) {
      const fight = (rules: Rules) => {
        const f = build([sp(ONE + s * 10, -3, 8), sp(TWO + s * 10, 3, 8)], rules);
        const heard = listen(f);
        f.w.alertAll();
        return { f, heard, o: watch(f, 30, stretch(f)) };
      };
      const { f, heard, o } = fight({ lull: LULL }), without = fight({});
      console.log(`LULL two who rest ${LONG} s, seed ${s}: longest quiet ${o.quiet.toFixed(3)} s with it (${heard.calls.length} calls, ${o.warnings.length} warnings), ${without.o.quiet.toFixed(1)} s without`);
      expect(o.quiet, `seed ${s}`).toBeLessThanOrEqual(LIMIT);
      expect(heard.calls.length, `seed ${s}`).toBeGreaterThan(5);
      expect(o.two, `seed ${s}`).toBe(0);
      expect(f.turn().stats, `seed ${s}`).toMatchObject({ overran: 0, clashes: 0 });
      whole(o, `seed ${s}`);
      for (const b of f.ber) expect(by(heard.calls, b.id).length, `seed ${s}: each is called`).toBeGreaterThan(0);
      expect(without.o.quiet, 'the control').toBeGreaterThan(5);
    }
  });
  it('called where he would spring back, he attacks instead; his own rest over, he springs', () => {
    // (fails if the spring is held back for the step of the call alone: the first ask is always refused, and he springs in the next)
    const ready = (rules: Rules, rest: number) => {
      const f = build([sp(ONE, 0, 2)], rules), b = f.ber[0], heard = listen(f);
      priv(b).history = ['chop', 'combo'];
      priv(b).decideIn = rest;
      f.w.alertAll();
      expect(f.run(4, () => f.tells().length > 0 || b.stats.springs > 0), 'he does something').toBe(true);
      return { f, b, heard };
    };
    const { f, b, heard } = ready({ lull: 0.5 }, LONG);
    expect(b.stats.springs).toBe(0);
    expect(f.tells().length).toBe(1);
    expect(heard.calls.length).toBeGreaterThan(0);
    expect(f.tells()[0] - heard.calls[0].now, 'from the call to his warning').toBeLessThanOrEqual(2 * FIXED_DT + 1e-6);
    expect(ready({}, 0.5).b.stats.springs, 'the control').toBe(1);
  });
});

describe('his recovery is his own', () => {
  const rows: [string, BerserkerAttack, number, boolean][] = [
    ['combo', 'combo', B.combo.recover, false],
    ['chop', 'chop', B.chop.recover, false],
    ['rush', 'rush', B.rush.recover, false],
    ['wall stun', 'rush', B.rush.wallStun, true],
  ];
  it.each(rows)('%s: with the lull long over he neither rests nor warns before the end of it', (name, a, len, wall) => {
    const f = build([sp(ONE, 0, a === 'combo' ? 2 : 7)], { lull: 0.3 }, P(0, 0), flatLevel(wall ? [solid(box3(-4, 0, -3, 4, 5, -2))] : [])), b = f.ber[0];
    if (wall) f.back = 1.5; // (the camera on his side of the wall: no rush begins unseen)
    const heard = listen(f);
    expect(f.run(1, () => b.debugStart(f.w.ctx(), a)), 'it begins').toBe(true);
    expect(b.debug().attack).toBe(a);
    expect(f.run(4, () => b.isOpen()), 'it ends').toBe(true);
    expect(b.debug().action).toBe(wall ? 'stun' : 'recover');
    const told = f.tells().length;
    let steps = 1;
    expect(f.run(3, () => {
      if (!b.isOpen()) return true;
      steps++;
    })).toBe(true);
    const over = f.w.sim.time;
    console.log(`LULL recovery over: ${name} ${(steps * FIXED_DT).toFixed(3)} s (${len} s)`);
    expect(Math.abs(steps * FIXED_DT - len)).toBeLessThanOrEqual(FIXED_DT + 1e-6);
    expect(steps * FIXED_DT).toBeGreaterThanOrEqual(len - 1e-6);
    expect(heard.rests, 'he has not said that he rests').toEqual([]);
    expect(heard.asked).toEqual([]);
    expect(f.tells().length, 'nor warned').toBe(told);
    // then he rests, and is called
    priv(b).decideIn = LONG;
    expect(f.run(4, () => f.tells().length > told), 'he warns again').toBe(true);
    expect(heard.rests[0].now).toBeGreaterThanOrEqual(over - 1e-6);
    expect(heard.rests[0].since, 'counted from there').toBeGreaterThanOrEqual(over - 1e-6);
    expect(heard.calls.length).toBeGreaterThan(0);
  });
});

describe('who is never called', () => {
  it('one with `hpMul`, whatever it is, and a boss', () => {
    expect([sp(ONE, 0, 0), sp(ONE, 0, 0, { hpMul: 1 }), sp(ONE, 0, 0, { hpMul: 2 }), sp(ONE, 0, 0, { boss: 'banditKing' })].map((e) => priv(new BerserkerActor(e)).isWarden)).toEqual([false, true, true, true]);
    for (const hpMul of [1, 2]) {
      const f = build([sp(ONE, -3, 6, { hpMul }), sp(TWO, 3, 6)], { lull: LULL }), heard = listen(f);
      f.w.alertAll();
      f.run(8, neverDone(f));
      expect(distXZ(f.ber[0].pos, f.w.player.pos), 'he is in reach').toBeLessThanOrEqual(B.combo.start);
      expect(by(heard.rests, ONE)).toEqual([]);
      expect(heard.asked).not.toContain(ONE);
      expect(by(heard.calls, TWO).length, 'the ordinary one beside him is').toBeGreaterThan(0);
    }
  });
  it('one who hides from a player he cannot reach', () => {
    const f = build([sp(ONE, 0, 6)], { lull: LULL }, P(0, 0, 6), flatLevel([solid(box3(-1, 0, -1, 1, 6, 1))])), b = f.ber[0], heard = listen(f);
    f.w.alertAll();
    const rest = neverDone(f);
    let hid = false;
    f.run(8, () => {
      rest();
      hid ||= priv(b).cover !== null;
    });
    expect(hid, 'he hid').toBe(true);
    expect(heard.rests).toEqual([]);
    expect(heard.asked).toEqual([]);
  });
  it('one on a stair; up on the deck beside the player he is again', () => {
    const top = 3.6, tread = 0.42, n = 15, wood = 'wood' as const;
    const steps: Solid[] = Array.from({ length: n }, (_, k) => solid(box3(6 + tread * k, -1, -1.5, 6 + tread * (k + 1), top - (top / n) * k, 1.5), wood));
    const f = build([sp(ONE, 0, 8)], { lull: LULL }, P(0, 0, top), flatLevel([solid(box3(-4, top - 0.4, -2, 6, top, 2), wood), ...steps])), b = f.ber[0];
    const under: number[] = [];
    const heard = listen(f, () => {
      if (priv(b).climb?.path) under.push(f.w.sim.time);
    });
    f.w.alertAll();
    const rest = neverDone(f);
    let climbed = false;
    const there = f.run(30, () => {
      rest();
      climbed ||= !!priv(b).climb?.path;
      return climbed && b.pos.y > top - 0.1 && heard.rests.length > 0;
    });
    expect(climbed, 'he took the stair').toBe(true);
    expect(there, 'and rests up there').toBe(true);
    expect(under, 'but not on his way').toEqual([]);
  });
  it("one who gives ground to the player's Berserk, nor in the moment after it", () => {
    const f = build([sp(ONE, 0, 3)], { lull: LULL }), heard = listen(f), rest = neverDone(f);
    let rage = true;
    const player = f.w.player as unknown as { view(): object }, plain = player.view.bind(player);
    player.view = () => ({ ...plain(), ...(rage ? { berserk: true } : {}) });
    f.w.alertAll();
    f.run(3, rest);
    expect(f.ber[0].awareness()).toBe('alert');
    expect(heard.rests).toEqual([]);
    expect(heard.asked).toEqual([]);
    rage = false;
    const ended = f.w.sim.time;
    expect(f.run(5, () => {
      rest();
      return heard.rests.length > 0;
    }), 'later he does').toBe(true);
    expect(heard.rests[0].now).toBeGreaterThanOrEqual(ended + AI.respect.cool - 1e-6);
  });
  it('one who stands by', () => {
    const f = build([sp(ONE, 0, 9), sp(TWO, 0, 0)], { lull: LULL, standBy: [{ id: TWO, fallen: 1 }], ground: [box3(-20, 0, -20, 20, 0, 20)] }, P(0, 2)), heard = listen(f), rest = neverDone(f);
    f.w.alertAll();
    f.run(8, () => {
      rest();
      expect(standsBy(f.w.sim.physics, f.ber[1])).toBe(true);
    });
    expect(distXZ(f.ber[1].pos, f.w.player.pos), 'the player is in his reach').toBeLessThanOrEqual(B.combo.start);
    expect(by(heard.rests, TWO)).toEqual([]);
    expect(heard.asked).not.toContain(TWO);
    expect(by(heard.calls, ONE).length, 'the other one is called').toBeGreaterThan(0);
  });
});

describe('without `lull`', () => {
  it('he never says that he rests, never asks whether he is called, and saying so changes no step of a fight in which nobody is', () => {
    const fight = (rules: Rules) => {
      const f = build([sp(ONE, -3, 8), sp(TWO, 3, 8)], rules), heard = listen(f), path: number[] = [];
      f.w.alertAll();
      f.run(30, () => {
        for (const b of f.ber) path.push(b.pos.x, b.pos.y, b.pos.z, b.yaw, priv(b).decideIn);
      });
      return { heard, path, log: JSON.stringify(f.w.log), tells: f.tells().length };
    };
    // (a lull nobody lives to see: he says that he rests all through the fight, and is never called)
    const without = fight({}), never = fight({ lull: 1e6 });
    expect(without.heard).toEqual({ rests: [], asked: [], calls: [] });
    expect(without.tells).toBeGreaterThan(5);
    expect(never.heard.rests.length).toBeGreaterThan(0);
    expect(never.heard.calls).toEqual([]);
    expect(never.path).toEqual(without.path);
    expect(never.log).toBe(without.log);
  });
});
