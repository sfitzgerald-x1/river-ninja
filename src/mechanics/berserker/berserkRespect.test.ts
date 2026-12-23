// THE BERSERKER AND THE PLAYER'S BERSERK (shared/berserkRespect.ts): wary he gives ground, away he leaps off and keeps his distance.
// His class's word is put on the list for the length of each test alone (`listed`); the list itself is the shared rule's.
// THE COUNT (20 fights, the real player with decentBot's hands, against the lead's bars) is off unless BERSERK_BENCH is 1:
//   BERSERK_BENCH=1 npx vitest run src/mechanics/berserker/berserkRespect.test.ts      (BERSERK_SEED=1 BERSERK_N=20 BERSERK_ARENAS=duel,court)
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type EnemySpawn, type InputState, type Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { angleDiff, box3, distXZ, Rng, type Vec3 } from '../../core/math';
import { decentBot, hintFor } from '../combat/bench';
import { GameEye, senseFor } from '../combat/fighter';
import { squadFor } from '../enemies';
import { BERSERK_RESPECT, inBerserk, type Respect } from '../shared/berserkRespect';
import { makeHit } from '../shared/damage';
import { inPlayerView } from '../shared/perception';
import { yawToward } from '../shared/targeting';
import { ARENA_START, arenaLevel, arenaSpawns } from './arena';
import { BERSERKER as B, BERSERKER_AI as AI, type BerserkerActor } from './index';
import { alert, at, flat, setup, solid, spawn, zone, type World } from './testkit';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const HALF = B.hp / 2;
const R = B.radius;

/** `run` with his class on the list; the list as it was again whatever happens. */
function listed<T>(run: () => T): T {
  const words = BERSERK_RESPECT.classes as Set<string>;
  const had = words.has('berserker');
  words.add('berserker');
  try {
    return run();
  } finally {
    if (!had) words.delete('berserker');
  }
}
/** `run` with his class off the list; the list as it was again whatever happens. */
function unlisted<T>(run: () => T): T {
  const words = BERSERK_RESPECT.classes as Set<string>;
  const had = words.has('berserker');
  words.delete('berserker');
  try {
    return run();
  } finally {
    if (had) words.add('berserker');
  }
}
const respectOf = (b: BerserkerActor) => (b as unknown as { lastRespect: Respect }).lastRespect;

/** The stub player (whole again every step, on or off Berserk as `rage` says) and one alerted berserker. */
function meet(o: { him?: Vec3; he?: Vec3; level?: Level; rage?: boolean } = {}) {
  const he = o.he ?? at(0, 0, 0);
  const him = o.him ?? at(0, 0, 3);
  const w = setup([spawn(701, him, yawToward(him, he))], he, o.level ?? flat());
  const b = w.berserkers()[0];
  const p = w.player as unknown as { pos: Vec3; vel: Vec3; yaw: number; health: { hp: number; max: number }; view(): object };
  const f = { w, b, p, rage: o.rage ?? false, tells: () => w.events('enemyTelegraph').length, step, hold, chase, run, hurt };
  const plain = p.view.bind(p);
  p.view = () => ({ ...plain(), ...(f.rage ? { berserk: true } : {}) });
  p.yaw = yawToward(he, him);
  /** One step: he runs at him (8.5 m/s, stops at a sword's length: no shoving), or stands and watches him. */
  function step(running = false): void {
    p.health.hp = p.health.max;
    const yaw = yawToward(p.pos, b.pos);
    if (!running) p.yaw = yaw;
    const input: InputState = scriptedInput(running && distXZ(p.pos, b.pos) > 1.8 ? ['forward'] : [], [], [], yaw);
    w.step(input);
  }
  function run(secs: number, running: boolean, each: () => boolean | void = () => {}): boolean {
    for (let k = Math.round(secs / FIXED_DT); k > 0; k--) {
      step(running);
      if (each() === true) return true;
    }
    return false;
  }
  function hold(secs: number, each?: () => boolean | void): boolean {
    return run(secs, false, each);
  }
  function chase(secs: number, each?: () => boolean | void): boolean {
    return run(secs, true, each);
  }
  /** A light cut of `damage`, without a push. */
  function hurt(damage: number) {
    return b.receiveHit(makeHit(w.player, b, { kind: 'swipe', damage, knockback: 0 }), w.ctx());
  }
  step();
  alert(w, b);
  return f;
}
type Meeting = ReturnType<typeof meet>;
const facing = (f: Meeting) => Math.abs(angleDiff(f.b.yaw, yawToward(f.b.pos, f.p.pos)));
/** Berserk on, and more than half his health gone to it. */
function drive(f: Meeting): void {
  f.rage = true;
  f.step();
  expect(respectOf(f.b)).toBe('wary');
  expect(f.hurt(HALF + 1).damage).toBe(HALF + 1);
}

describe('off the list', () => {
  /** Twelve seconds of him at a player who stands, Berserk on from 2 s to 7 s or never; every step written down. */
  const fight = (rage: boolean): string[] => {
    const f = meet({ him: at(0, 0, 6) });
    const out: string[] = [];
    let t = 0;
    f.hold(12, () => {
      t += FIXED_DT;
      f.rage = rage && t > 2 && t < 7;
      out.push([f.b.pos.x, f.b.pos.y, f.b.pos.z, f.b.yaw, f.b.hp(), f.b.debug().action, f.b.debug().attack].join(' '));
    });
    expect(f.tells()).toBeGreaterThan(2);
    return out;
  };
  it('a fight with Berserk in it is step for step the fight without; on the list only Berserk changes anything', () => {
    const plain = unlisted(() => fight(false));
    expect(unlisted(() => fight(true))).toEqual(plain);
    expect(listed(() => fight(false))).toEqual(plain);
    expect(listed(() => fight(true))).not.toEqual(plain);
  });
});

describe('wary', () => {
  it('he backs off and circles at no more than 5 m/s, his face to the player, and opens nothing', () =>
    listed(() => {
      const f = meet({ rage: true });
      const bearing = yawToward(f.p.pos, f.b.pos);
      let moved = 0;
      let t = 0;
      f.hold(5, () => {
        t += FIXED_DT;
        const v = Math.hypot(f.b.vel.x, f.b.vel.z);
        expect(v).toBeLessThanOrEqual(BERSERK_RESPECT.giveGround + 1e-6);
        expect(facing(f)).toBeLessThan(0.2);
        expect(respectOf(f.b)).toBe('wary');
        if (t > 1) moved = Math.max(moved, v);
      });
      expect(moved).toBeGreaterThan(3);
      expect(distXZ(f.b.pos, f.p.pos)).toBeGreaterThan(5);
      expect(Math.abs(angleDiff(bearing, yawToward(f.p.pos, f.b.pos)))).toBeGreaterThan(0.3); // (round him, too)
      expect(f.tells()).toBe(0);
    }));

  it('a player who runs at him reaches him, and his blows land', () =>
    listed(() => {
      const f = meet({ him: at(0, 0, 6), rage: true });
      f.hold(1);
      expect(f.chase(3, () => distXZ(f.b.pos, f.p.pos) < 2)).toBe(true);
      const hp = f.b.hp();
      expect(f.hurt(10)).toMatchObject({ applied: true, damage: 10 });
      expect(f.b.hp()).toBe(hp - 10);
    }));

  it('a warning already open runs out into its blow; its combo gives no second one', () =>
    listed(() => {
      const f = meet({ him: at(0, 0, 1.6) });
      expect(f.b.debugStart(f.w.ctx(), 'combo')).toBe(true);
      f.hold(0.1);
      f.rage = true;
      const seen: string[] = [];
      f.hold(3, () => void (seen.at(-1) !== f.b.debug().action && seen.push(f.b.debug().action)));
      expect(seen.slice(0, 4)).toEqual(['tell', 'swing', 'recover', 'none']);
      expect(f.w.events('swipe', (p) => p.ownerId === f.b.id)).toHaveLength(1);
      expect(f.tells()).toBe(1);
    }));

  it('in a battle he gives the turn back and asks for none', () =>
    listed(() => {
      const f = meet({ him: at(0, 0, 1.6), level: { ...flat(), battles: [{ groupId: 71, gap: 0.4 }] } });
      const turn = squadFor(f.w.sim.physics, 71).turn!;
      expect(f.hold(8, () => turn.current() === f.b.id)).toBe(true);
      f.rage = true;
      expect(f.hold(4, () => f.b.debug().action === 'none')).toBe(true);
      const begun = turn.stats.turns;
      f.hold(2, () => {
        expect(turn.current()).toBe(null);
        expect(turn.waited(f.b.id, f.w.sim.time - FIXED_DT)).toBe(0);
      });
      expect(turn.stats).toEqual({ turns: begun, overran: 0, clashes: 0 });
    }));

  it('cornered he stands, faces the player and takes the blows', () =>
    listed(() => {
      // (a cell with room for him and for nobody else, open toward the player)
      const cell = [solid(-0.8, 0, 2, -0.5, 4, 4), solid(0.5, 0, 2, 0.8, 4, 4), solid(-0.8, 0, 3.6, 0.8, 4, 4)];
      const f = meet({ him: at(0, 0, 3.1), he: at(0, 0, 1), level: flat(cell), rage: true });
      const from = { ...f.b.pos };
      f.hold(2, () => {
        expect(distXZ(f.b.pos, from)).toBeLessThan(0.6);
        expect(facing(f)).toBeLessThan(0.2);
      });
      drive(f);
      f.hold(1.5);
      expect(respectOf(f.b)).toBe('away');
      expect(distXZ(f.b.pos, from)).toBeLessThan(0.6);
      expect(f.hurt(10).damage).toBe(10);
      expect(f.tells()).toBe(0);
    }));
});

describe('away', () => {
  it('at half his health he is wary still; past it he leaps to 9 m or more, and keeps that until the Berserk ends', () =>
    listed(() => {
      const f = meet({ rage: true });
      f.step();
      expect(f.hurt(HALF).damage).toBe(HALF);
      f.hold(0.5, () => expect(respectOf(f.b)).toBe('wary'));
      expect(f.w.events('jump', (p) => p.id === f.b.id)).toHaveLength(0);
      f.hurt(1);
      expect(f.hold(0.5, () => f.b.debug().action === 'hop')).toBe(true);
      expect(respectOf(f.b)).toBe('away');
      expect(f.w.events('jump', (p) => p.id === f.b.id)).toHaveLength(1);
      expect(f.hold(1, () => f.b.debug().action === 'none')).toBe(true);
      f.hold(3, () => {
        expect(distXZ(f.b.pos, f.p.pos)).toBeGreaterThanOrEqual(BERSERK_RESPECT.keep - 1e-6);
        expect(facing(f)).toBeLessThan(0.2);
      });
      expect((f.b as unknown as { rushOwed: number | null }).rushOwed).toBe(null);
      expect(f.tells()).toBe(0);
    }));

  it('a player who comes after him is leapt away from again', () =>
    listed(() => {
      const f = meet();
      drive(f);
      // (put beside him, as a dash would)
      f.hold(3.4);
      Object.assign(f.p.pos, at(f.b.pos.x, 0, f.b.pos.z - 3));
      expect(f.hold(0.3, () => f.b.debug().action === 'hop')).toBe(true);
      expect(f.w.events('jump', (p) => p.id === f.b.id)).toHaveLength(2);
    }));

  it("with his back to his court's edge he leaps out of the corner, and stays inside", () =>
    listed(() => {
      for (const z of [-5, -0.5, 5]) {
        const f = meet({ him: at(-7.4, 0, z), he: at(-5.6, 0, z), level: arenaLevel('court', []) });
        drive(f);
        expect(f.hold(0.5, () => f.b.debug().action === 'hop'), `from z ${z}`).toBe(true);
        expect(f.hold(1, () => f.b.debug().action === 'land')).toBe(true);
        expect(distXZ(f.b.pos, f.p.pos)).toBeGreaterThanOrEqual(AI.respect.leapCorner - 1e-6);
        expect(Math.abs(f.b.pos.z)).toBeLessThanOrEqual(6 - R + 1e-3);
      }
    }));
});

describe('his ground, wary and away, with the player after him', () => {
  const rows: { name: string; level: () => Level; him?: Vec3; he?: Vec3; ok: (f: Meeting) => boolean }[] = [
    {
      name: 'his court',
      level: () => arenaLevel('court', []),
      him: at(-5, 0, -0.5),
      he: at(-1, 0, -0.5),
      ok: ({ b }) => b.pos.x >= -8 + R - 1e-3 && b.pos.x <= 6.5 - R + 1e-3 && Math.abs(b.pos.z) <= 6 - R + 1e-3,
    },
    {
      name: "his battle's ground",
      level: () => ({ ...flat(), battles: [{ groupId: 71, gap: 0.4, ground: [box3(-8, -5, -8, 8, 10, 8)] }] }),
      ok: ({ b }) => Math.abs(b.pos.x) <= 8 + 1e-3 && Math.abs(b.pos.z) <= 8 + 1e-3,
    },
    {
      name: "a fort's gate",
      level: () => ({ ...flat(), forts: [{ id: 1, name: 'g', bounds: box3(-50, 0, 6, 50, 5, 50), courtyard: box3(-50, 0, 8, 50, 5, 50), entrances: [], bossSpawnId: -1, gate: box3(-59, 0, 6, 59, 5, 7) } as never] }),
      ok: ({ b }) => b.pos.z + R <= 6 + 1e-3,
    },
    { name: 'a drop', level: () => flat([], [], (_x, z) => (z > 6 ? -8 : 0)), ok: ({ b }) => b.pos.y > -0.5 },
    { name: 'deep water', level: () => flat([], [zone('deepWater', -59, -2, 6, 59, 0.5, 40)]), ok: ({ b }) => b.pos.z <= 6 + 1e-3 },
    {
      name: 'a river deeper than he wades',
      level: () => ({ ...flat([], [], (_x, z) => (z > 6 && z < 10 ? -3 : 0)), rivers: [{ points: [{ x: -60, y: 8 }, { x: 60, y: 8 }], widths: [6, 6], surfaceY: [-0.1, -0.1], flow: 0 }] }),
      ok: ({ b }) => b.pos.z <= 7 + 1e-3 && b.pos.y > -1.2, // (nor a leap across it: the far bank is dry)
    },
    { name: 'thick growth', level: () => flat([], [zone('thicket', -59, -1, 6, 59, 5, 40)]), ok: ({ b }) => b.pos.z + R <= 6 + 1e-3 },
    {
      name: "24 m from another group's post",
      level: () => {
        const l = flat();
        l.spawns.enemies = [{ id: 900, kind: 'ninja', pos: at(0, 0, 31), yaw: 0, groupId: 5 } satisfies EnemySpawn];
        return l;
      },
      ok: ({ b }) => distXZ(b.pos, at(0, 0, 31)) >= AI.respect.posts - 1e-3,
    },
  ];
  for (const row of rows)
    it(row.name, () =>
      listed(() => {
        for (const away of [false, true]) {
          const f = meet({ him: row.him, he: row.he, level: row.level() });
          if (away) drive(f);
          f.rage = true;
          const good = () => expect(row.ok(f), `${away ? 'away' : 'wary'}: at ${f.b.pos.x.toFixed(2)}, ${f.b.pos.y.toFixed(2)}, ${f.b.pos.z.toFixed(2)} (${f.b.debug().action})`).toBe(true);
          f.hold(1.5, good);
          f.chase(4, good);
          expect(f.b.alive()).toBe(true);
          expect(f.tells()).toBe(0);
          expect(f.hurt(5).damage).toBe(5);
        }
      }));

  it("nearer to another group's post than that already, he goes no nearer", () =>
    listed(() => {
      const level = flat();
      level.spawns.enemies = [{ id: 900, kind: 'ninja', pos: at(0, 0, 15), yaw: 0, groupId: 5 }];
      const f = meet({ level, rage: true });
      f.hold(0.5);
      let last = distXZ(f.b.pos, at(0, 0, 15));
      f.chase(4, () => {
        const d = distXZ(f.b.pos, at(0, 0, 15));
        expect(d).toBeGreaterThanOrEqual(last - 0.35); // (his way to a stop from 5 m/s)
        last = Math.max(last, d);
      });
    }));
});

describe('when the Berserk ends', () => {
  it('no warning opens for half a second; then he fights on with the health he has left', () =>
    listed(() => {
      for (const damage of [30, HALF + 20]) {
        const f = meet({ rage: true });
        f.step();
        f.hurt(damage);
        f.hold(3);
        expect(f.tells()).toBe(0);
        f.rage = false;
        const ended = f.w.sim.time; // (the step that first sees it over)
        expect(f.hold(12, () => f.tells() > 0)).toBe(true);
        const tell = f.w.events('enemyTelegraph')[0];
        expect(tell.time - ended).toBeGreaterThanOrEqual(AI.respect.cool - 1e-6);
        const kind = f.b.debug().attack!;
        expect(tell.p.duration).toBe(B[kind].telegraph);
        expect(f.b.hp()).toBe(B.hp - damage);
      }
    }));

  it('one within reach waits it out', () =>
    listed(() => {
      const f = meet({ rage: true });
      f.hold(0.5);
      f.rage = false;
      const ended = f.w.sim.time;
      f.step();
      Object.assign(f.p.pos, at(f.b.pos.x, 0, f.b.pos.z - 1.5));
      expect(f.b.debugStart(f.w.ctx(), 'combo')).toBe(false);
      expect(f.hold(4, () => f.tells() > 0)).toBe(true);
      expect(f.w.events('enemyTelegraph')[0].time - ended).toBeGreaterThanOrEqual(AI.respect.cool - 1e-6);
    }));
});

// ---------------------------------------------------------------- THE COUNT
type Arena = 'duel' | 'court';
interface Rage { from: number; to: number; full: boolean; cost: number; killed: boolean }

/** One fight: the real player and combat kit under the game's camera, decentBot's hands; Berserk as he first comes within 3 m and whenever it is ready again. */
function benchFight(arena: Arena, seed: number, berserk: boolean, maxTime = 120) {
  const rng = new Rng(0xbe2 + seed * 977);
  const jitter = (p: Vec3): Vec3 => ({ x: p.x + rng.range(-1, 1), y: p.y, z: p.z + rng.range(-1, 1) });
  const w: World = setup(arenaSpawns(arena).map((s) => ({ ...s, id: s.id + (seed % 90) * 100, pos: jitter(s.pos) })), jitter(ARENA_START[arena]), arenaLevel(arena, []), { real: true, hearts: 4, powers: berserk ? ['berserk'] : [] });
  const b = w.berserkers()[0];
  const eye = new GameEye(w.sim.physics, w.player, yawToward(w.player.pos, b.pos));
  const bot = decentBot(hintFor())(new Rng(seed));
  const court = arena === 'court' ? arenaLevel('court', []).barredGates![0].court : null;
  const queue: InputState[] = [];
  const rages: Rage[] = [];
  let seenLog = 0;
  let unseen = 0;
  let worstUnseen = 0;
  let offGround = 0;
  while (w.sim.time < maxTime && w.player.alive() && b.alive()) {
    const s = senseFor(w.sim, w.player, [b], w.log.slice(seenLog));
    seenLog = w.log.length;
    let input = bot(s);
    const power = s.abilities?.find((a) => a.id === 'berserk');
    if (berserk && power?.unlocked && power.cooldown <= 1e-6 && !power.active && s.dist(b) < 3) input = scriptedInput([], ['ability1'], [], yawToward(w.player.pos, b.pos));
    queue.push(input);
    const now = w.sim.time;
    const hp = b.hp();
    const was = rages.at(-1);
    w.step(eye.see(queue.length > seed % 4 ? queue.shift()! : null)); // (checkBody: never in a solid or a hazard)
    const on = inBerserk(w.player);
    const running = was && was.to === Infinity;
    // (the step in which it begins or ends belongs to it: his blows land in the player's own update)
    if (on && !running) rages.push({ from: now, to: Infinity, full: hp >= B.hp - 1e-9, cost: hp - b.hp(), killed: !b.alive() });
    else if (running) {
      was.cost += hp - b.hp();
      was.killed ||= !b.alive();
      if (!on) was.to = now;
    }
    if (on && b.alive()) {
      const shown = inPlayerView(w.ctx(), w.player, at(b.pos.x, b.pos.y + 1.25, b.pos.z), 42);
      unseen = shown ? 0 : unseen + FIXED_DT;
      worstUnseen = Math.max(worstUnseen, unseen);
      if (b.pos.y < -0.1 || (court && (b.pos.x < court.min.x || b.pos.x > court.max.x || b.pos.z < court.min.z || b.pos.z > court.max.z))) offGround++;
    } else unseen = 0;
  }
  const opened = w.events('enemyTelegraph').filter((e) => rages.some((r) => e.time >= r.from - 1e-9 && e.time < r.to + AI.respect.cool - 1e-6)).length;
  return { won: w.player.alive() && !b.alive(), died: !w.player.alive(), t: w.sim.time, rages, opened, worstUnseen, offGround };
}
const median = (v: number[]): number => {
  const s = [...v].sort((x, y) => x - y);
  return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : NaN;
};
function cohort(name: string, arena: Arena, berserk: boolean) {
  const n = Number(env.BERSERK_N ?? 20);
  const seed0 = Number(env.BERSERK_SEED ?? 1);
  const rs = Array.from({ length: n }, (_, k) => benchFight(arena, (seed0 - 1) * n + k + 1, berserk));
  const all = rs.flatMap((r) => r.rages);
  const full = all.filter((r) => r.full);
  const out = {
    n,
    wins: rs.filter((r) => r.won).length,
    raged: rs.filter((r) => r.rages.length > 0).length,
    fromFull: full.length,
    killedFromFull: full.filter((r) => r.killed).length,
    /** (of the Berserks begun at full health: a later one may find less health left than it could take) */
    cost: median(full.map((r) => r.cost)),
    opened: rs.reduce((a, r) => a + r.opened, 0),
    unseen: Math.max(...rs.map((r) => r.worstUnseen)),
    offGround: rs.reduce((a, r) => a + r.offGround, 0),
  };
  console.log(
    `[berserk] ${arena} ${name.padEnd(15)} wins ${out.wins}/${n}, died ${rs.filter((r) => r.died).length}, ${median(rs.map((r) => r.t)).toFixed(1)} s` +
      (berserk ? ` | Berserks ${all.length} (${out.fromFull} from full health): killed by one ${out.killedFromFull}, cost median ${out.cost.toFixed(0)} = ${((100 * out.cost) / B.hp).toFixed(0)}% [${full.map((r) => r.cost.toFixed(0)).join(' ')}], of all ${median(all.map((r) => r.cost)).toFixed(0)} | warnings opened in it or ${AI.respect.cool} s after ${out.opened} | longest out of view ${out.unseen.toFixed(2)} s | steps off his ground ${out.offGround}` : ''),
  );
  return out;
}

describe('the count', () => {
  for (const arena of (env.BERSERK_ARENAS ?? 'duel,court').split(',') as Arena[])
    it.runIf(env.BERSERK_BENCH === '1')(`20 fights in the ${arena}, before and after, against the lead's six bars`, () => {
      cohort('without Berserk', arena, false);
      const before = unlisted(() => cohort('before', arena, true));
      const after = listed(() => cohort('after', arena, true));
      expect.soft(after.raged, 'every fight has its Berserk').toBe(after.n);
      expect.soft(after.killedFromFull, 'killed from full health by one Berserk').toBe(0);
      expect.soft(after.cost, 'median cost of a Berserk').toBeGreaterThanOrEqual(0.3 * B.hp);
      expect.soft(after.cost, 'median cost of a Berserk').toBeLessThanOrEqual(0.65 * B.hp);
      expect.soft(after.cost, 'median cost no higher than before').toBeLessThanOrEqual(before.cost);
      expect.soft(after.wins, 'wins').toBeGreaterThanOrEqual(Math.ceil(0.8 * after.n));
      expect.soft(after.offGround, 'steps off his ground').toBe(0);
      expect.soft(after.unseen, 's out of view').toBeLessThanOrEqual(BERSERK_RESPECT.unseen);
      expect.soft(after.opened, 'warnings opened').toBe(0);
    }, 1_800_000);
});
