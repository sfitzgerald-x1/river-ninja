// A CORNERED ARCHER SHOOTS, AND ONE WITH A GUARD BOX KEEPS TO IT.
// Cornered (no retreat of 1 m) with him beyond her jab she draws: the ordinary draw, its whole warning, then the arrow; inside the
// jab's reach she jabs, and who can retreat retreats (ArcherActor.corneredShoots: the switch for these tests). EnemySpawn.guardBox:
// no walk she chooses takes her centre out of it. Every row is printed (`[cornered]`) before anything of its test is asserted.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Action, type InputState, type Level } from '../../core/contract';
import { box3, distXZ, type Box3, type Vec3 } from '../../core/math';
import { yawToward } from '../shared/targeting';
import { ARCHER } from '../shared/tuning';
import type { ArcherActor } from './archer';
import { arena, archerSpawn, at, bladeSpawn, flatLevel, solid, type Arena, type PlayerKind } from './testkit';

const PI = Math.PI;
const T = { timeout: 900_000 };
const N = 20;
/** Her jab's start reach (and within 1.2 m of height). */
const JAB = ARCHER.jabRange + 0.2;
const H = 3; // the tower's and the platform's top
const D45 = Math.SQRT1_2;
type Place = 'tower' | 'corner';
const PLACES: Place[] = ['tower', 'corner'];

/** Cornered: she wants to get away and has no way (her role is already 'shoot' in the step she draws). */
const cornered = (a: ArcherActor): boolean => {
  const x = a as unknown as { fleeing: boolean; retreatTo: Vec3 | null };
  return x.fleeing && x.retreatTo === null;
};
const heal = (w: Arena): void => void (w.player as unknown as { health: { heal(n: number): void } }).health.heal(9);
/** Put a body somewhere, at rest. */
function put(b: { readonly pos: Vec3; readonly vel: Vec3 }, x: number, z: number): void {
  b.pos.x = x;
  b.pos.z = z;
  b.vel.x = b.vel.z = 0;
}
const draws = (w: Arena, id: number): number[] => w.events('enemyTelegraph', (p) => p.enemyId === id && p.kind === 'shoot').map((e) => e.time);
/** Every arrow's warning, s: its release less the last draw begun before it. */
const warnings = (w: Arena, id: number): number[] => {
  const d = draws(w, id);
  return w.releases(id).map((r) => r.time - Math.max(...d.filter((t) => t <= r.time)));
};

/** Where he stands, `d` m from her. */
const spotOf = (place: Place, d: number): Vec3 => (place === 'tower' ? at(0, H, d) : at(d * D45, 0, d * D45));
/** She stands at x 0, z 0: on a tower top of 1.2 × 1.2 m, him on a platform as high across the gap; or in the corner of two walls, him in
 *  front of it. */
function levelOf(place: Place, d: number): Level {
  if (place === 'tower') return flatLevel([solid(box3(-0.6, 0, -0.6, 0.6, H, 0.6)), solid(box3(-1.5, 0, d - 0.5, 1.5, H, d + 0.5))]);
  return flatLevel([solid(box3(-1.5, 0, -1.5, -0.5, 4, 12)), solid(box3(-1.5, 0, -1.5, 12, 4, -0.5))]);
}
function fixture(place: Place, d: number, o: { id?: number; on?: boolean; player?: PlayerKind; level?: Level; ally?: boolean } = {}) {
  const her = at(0, place === 'tower' ? H : 0, 0);
  const him = spotOf(place, d);
  const yaw = yawToward(her, him);
  const id = o.id ?? 10;
  // (the ally: another group's blade, halfway, his back to him; nobody calls him)
  const ally = o.ally ? [bladeSpawn(id + 5000, at(him.x / 2, her.y, him.z / 2), yaw + PI, { groupId: 2 })] : [];
  const w = arena([archerSpawn(id, her, yaw), ...ally], him, { level: o.level ?? levelOf(place, d), player: o.player ?? 'stub', playerYaw: yaw + PI });
  const a = w.archers[0];
  a.corneredShoots = o.on ?? true;
  w.run(0.05);
  a.notice(w.ctx(), { ...w.player.pos }, 'group');
  return { w, a, id };
}
/** `secs` of it; when she was first cornered (−1: never). */
function watch(f: ReturnType<typeof fixture>, secs: number, each?: () => void): number {
  let since = -1;
  f.w.run(secs, () => f.w.input(), () => {
    if (since < 0 && cornered(f.a)) since = f.w.sim.time;
    heal(f.w);
    each?.();
  });
  return since;
}
/** A draw begun within 1.5 s of being cornered (the clock may stand a step later than the event of the same step). */
const drewInTime = (since: number, begun: number[]): boolean => since >= 0 && begun.some((t) => t >= since - FIXED_DT - 1e-9 && t <= since + 1.5 + 1e-9);

/** One line for everything that can differ between two runs, on this step. */
const state = (w: Arena): string =>
  JSON.stringify([
    w.player.pos,
    w.enemies.map((e) => [e.pos, e.vel, e.yaw, e.hp(), e.awareness()]),
    w.archers.map((a) => {
      const g = a.debug();
      return [g.role, g.shot, g.shotT, g.cooldown, g.meter, g.goal, g.retreatTo, g.searches];
    }),
    w.log.length,
  ]);
const firstDifference = (a: string[], b: string[]): number => {
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return i;
  return -1;
};
/** The real player on open ground: 2.5 s at her, 2.5 s back to where he began, and so on. */
function dance(w: Arena, home: Vec3): (t: number) => InputState {
  return (t) => {
    const goal = Math.floor(t / 2.5) % 2 ? home : w.archers[0].pos;
    if (distXZ(w.player.pos, goal) < 0.5) return w.input();
    w.setCamera(yawToward(w.player.pos, goal));
    return w.input(['forward']);
  };
}
/** The real player keeps `r(t)` m from her, on the side `s` of her (unit): he runs there, and stands when he is there. */
function follow(w: Arena, s: { x: number; z: number }, r: (t: number) => number): (t: number) => InputState {
  return (t) => {
    const her = w.archers[0].pos;
    const goal = at(her.x + s.x * r(t), 0, her.z + s.z * r(t));
    if (distXZ(w.player.pos, goal) < 0.3) return w.input();
    w.setCamera(yawToward(w.player.pos, goal));
    return w.input(['forward']);
  };
}
/** m outside the box (0: inside). */
const outside = (b: Box3, p: Vec3): number => Math.hypot(Math.max(b.min.x - p.x, 0, p.x - b.max.x), Math.max(b.min.z - p.z, 0, p.z - b.max.z));

describe('cornered', () => {
  it('1. him beyond her jab: she draws within 1.5 s, with the whole warning (and without the rule never)', T, () => {
    const rows: { name: string; on: boolean; drew: number; begun: number; cornered: number; least: number }[] = [];
    for (const place of PLACES)
      for (const d of [1.9, 2.5, 4, 6])
        for (const on of [true, false]) {
          const row = { name: `${place} ${d} m`, on, drew: 0, begun: 0, cornered: 0, least: Infinity };
          for (let k = 0; k < N; k++) {
            const f = fixture(place, d, { id: 100 + k, on });
            const since = watch(f, 4);
            const begun = draws(f.w, f.id);
            if (since >= 0) row.cornered++;
            if (drewInTime(since, begun)) row.drew++;
            row.begun += begun.length;
            row.least = Math.min(row.least, ...warnings(f.w, f.id));
          }
          rows.push(row);
          console.log(`[cornered] 1. ${row.name}, rule ${on ? 'on' : 'off'}: cornered in ${row.cornered}/${N}, drew within 1.5 s in ${row.drew}/${N}; draws ${row.begun}; shortest warning ${row.least.toFixed(3)} s`);
        }
    for (const r of rows) {
      expect(r.cornered, `${r.name}: cornered`).toBe(N);
      if (r.on) {
        expect(r.drew, `${r.name}: drew in time`).toBeGreaterThanOrEqual(18);
        expect(r.least, `${r.name}: an arrow was loosed`).toBeLessThan(Infinity);
        expect(r.least, `${r.name}: the whole warning`).toBeGreaterThanOrEqual(ARCHER.drawTelegraph - 1e-6);
      } else expect(r.begun, `${r.name}: no draw without the rule`).toBe(0);
    }
  });

  it('2. him inside her jab: the jab first, and no draw begins while he is in its reach', T, () => {
    const rows: { place: Place; jabFirst: number; inside: number }[] = [];
    for (const place of PLACES) {
      const row = { place, jabFirst: 0, inside: 0 };
      for (let k = 0; k < N; k++) {
        const f = fixture(place, 1.2, { id: 200 + k });
        let was: number | null = null;
        watch(f, 4, () => {
          const now = f.a.drawStartedAt();
          const p = f.w.player.pos;
          if (now !== null && was === null && distXZ(p, f.a.pos) < JAB - 0.01 && Math.abs(p.y - f.a.pos.y) < 1.2) row.inside++;
          was = now;
        });
        if (f.w.events('enemyTelegraph', (p) => p.enemyId === f.id)[0]?.p.kind === 'slash') row.jabFirst++;
      }
      rows.push(row);
      console.log(`[cornered] 2. ${place} 1.2 m: the jab first in ${row.jabFirst}/${N}; draws begun with him in its reach ${row.inside}`);
    }
    for (const r of rows) {
      expect(r.jabFirst, r.place).toBe(N);
      expect(r.inside, r.place).toBe(0);
    }
  });

  it('3. her arrow from a corner can be dodged, at arm\'s length too: a roll 0.75 s after the draw began', T, () => {
    /** One fight in the corner of two walls: what he does `t0` s after her draw began, and what became of the arrow. */
    const answer = (id: number, d: number, t0: number, keys: Action[], press: Action): 'missed' | 'hit' | 'none' => {
      const { w, a } = fixture('corner', d, { id, player: 'real' });
      let drawAt: number | null = null;
      let done = false;
      let letGo = false;
      const impact = () => w.events('projectileImpact', (p) => p.projectileId === w.releases()[0]?.p.projectileId)[0];
      w.run(5, (t) => {
        drawAt ??= a.drawStartedAt();
        w.setCamera(yawToward(w.player.pos, a.pos));
        if (!done && drawAt !== null && t >= drawAt + t0 - 1e-9) {
          done = letGo = true;
          return w.input(keys, [press]);
        }
        const up: Action[] = letGo ? [press] : [];
        letGo = false;
        return w.input([], [], up);
      }, () => (w.releases().length > 0 && (impact() !== undefined || w.sim.time > w.releases()[0].time + ARCHER.arrowLife)) || (done && !w.releases().length && a.drawStartedAt() === null));
      if (!w.releases().length) return 'none';
      return impact()?.p.onEntity === true || w.arrowHits().length ? 'hit' : 'missed';
    };
    const DS = [1.9, 2.5, 4, 6];
    const rows: { d: number; missed: number; of: number }[] = [];
    for (const d of DS) {
      const side = Array.from({ length: N }, (_, k) => answer(300 + k, d, 0.75, [k % 2 ? 'left' : 'right'], 'dodge'));
      const back = Array.from({ length: N }, (_, k) => answer(340 + k, d, 0.75, ['back'], 'dodge'));
      const cut = Array.from({ length: N }, (_, k) => answer(380 + k, d, 0.3, ['forward'], 'attack'));
      const n = (l: string[], what: string) => l.filter((x) => x === what).length;
      rows.push({ d, missed: n(side, 'missed'), of: N });
      // (a roll straight away from 4 and 6 m is hit: that is today's roll, whose cure is a change of its own, not this rule's doing)
      const say = (l: string[]) => `missed ${n(l, 'missed')}, hit ${n(l, 'hit')}, no arrow ${n(l, 'none')}`;
      console.log(`[cornered] 3. at ${d} m: a roll sideways: ${say(side)} | a roll away: ${say(back)} | he cuts her 0.3 s into the draw: ${say(cut)}`);
    }
    for (const r of rows) expect(r.missed, `${r.d} m: of ${r.of} arrows at a roll sideways, missed`).toBeGreaterThanOrEqual(18);
  });

  it('4. what forbids a draw still does: a shrine, another group\'s ambush ground, an ally in the lane', T, () => {
    const d = 6;
    const him = spotOf('corner', d);
    const shrine = levelOf('corner', d);
    shrine.checkpoints = [{ id: 1, pos: { ...him }, shrine: true, name: 'shrine' } as Level['checkpoints'][number]];
    const ambush = levelOf('corner', d);
    ambush.spawns.enemies = [bladeSpawn(9001, at(60, 0, 60), 0, { groupId: 9, ambush: { at: { ...him }, radius: 3 } })];
    const rows: { name: string; since: number; begun: number; refused: number }[] = [];
    for (const [name, level, ally] of [['a shrine', shrine, false], ['an ambush ground', ambush, false], ['an ally in the lane', levelOf('corner', d), true]] as const) {
      const f = fixture('corner', d, { level, ally });
      const since = watch(f, 6, () => {
        if (!ally) return;
        put(f.w.blades[0], him.x / 2, him.z / 2); // (both stay where they are, so that he stays in the lane)
        put(f.w.player, him.x, him.z);
      });
      const row = { name, since, begun: draws(f.w, f.id).length, refused: f.a.zoneStats.refused };
      rows.push(row);
      console.log(`[cornered] 4. ${name}: cornered at ${since.toFixed(2)} s, draws ${row.begun}, refused by a zone on ${row.refused} steps`);
    }
    for (const r of rows) {
      expect(r.since, `${r.name}: cornered`).toBeGreaterThanOrEqual(0);
      expect(r.begun, r.name).toBe(0);
      if (r.name !== 'an ally in the lane') expect(r.refused, `${r.name}: it was the zone`).toBeGreaterThan(0);
    }
  });

  it('5. who can retreat, retreats: a wide top; and a fight on open ground is the same without the rule, step for step', T, () => {
    const top = fixture('tower', 3, { level: flatLevel([solid(box3(-8, 0, -8, 8, H, 8))]) });
    let retreats = 0;
    const since = watch(top, 1, () => {
      if (top.a.debug().role === 'retreat') retreats++;
    });
    const begun = draws(top.w, top.id).length;
    console.log(`[cornered] 5. a wide top, him at 3 m, 1 s: retreat steps ${retreats}, cornered at ${since.toFixed(2)}, draws ${begun}`);

    const fight = (on: boolean) => {
      const w = arena([archerSpawn(510, at(0, 0, 14), PI)], at(0, 0, 0), { level: flatLevel() });
      const a = w.archers[0];
      a.corneredShoots = on;
      w.run(0.1);
      w.alertAll();
      const steps: string[] = [];
      let beyond = 0;
      let away = 0;
      w.run(60, dance(w, at(0, 0, 0)), () => {
        steps.push(state(w));
        if (cornered(a) && distXZ(a.pos, w.player.pos) > JAB) beyond++;
        if (a.debug().role === 'retreat') away++;
        heal(w);
      });
      return { steps, beyond, away, draws: draws(w, 510).length };
    };
    const on = fight(true);
    const off = fight(false);
    const diff = firstDifference(on.steps, off.steps);
    console.log(`[cornered] 5. 60 s on open ground: cornered beyond her jab on ${on.beyond} steps, retreating on ${on.away}, draws ${on.draws}; first step that differs without the rule: ${diff}`);
    expect(retreats).toBeGreaterThan(10);
    expect(since, 'never cornered on the wide top').toBeLessThan(0);
    expect(begun, 'no draw while she gets away').toBe(0);
    expect(on.beyond, 'never cornered on open ground').toBe(0);
    expect(on.away, 'he did drive her').toBeGreaterThan(0);
    expect(on.draws, 'she did shoot').toBeGreaterThan(0);
    expect(diff).toBe(-1);
  });
});

describe('the guard box', () => {
  const BOX = box3(-1, 0, 29.5, 16, 3, 50);
  const POST = at(7.5, 0, 40);

  it('6. the lure, without a blow: he keeps 2 to 6 m from her for 60 s, from ten sides: she never leaves it, and she fights', T, () => {
    const rows: { k: number; out: number; gap: number; least: number }[] = [];
    for (let k = 0; k < 10; k++) {
      const yaw = ((k + 0.3) / 10) * 2 * PI;
      const s = { x: Math.sin(yaw), z: Math.cos(yaw) };
      const r = (t: number) => 4 + 2 * Math.sin(t * 0.7 + k);
      const id = 600 + k;
      const w = arena([archerSpawn(id, { ...POST }, yaw, { guardBox: BOX })], at(POST.x + s.x * 5, 0, POST.z + s.z * 5), { level: flatLevel() });
      const a = w.archers[0];
      w.run(0.1);
      w.alertAll();
      const eyes = a as unknown as { seen: boolean };
      let out = 0;
      let seen = 0;
      let gap = 0; // s with him in HER sight since her last draw or jab…
      let longest = 0;
      let clock = 0; // …and by the clock, seen or not (she turns her back when she runs)
      let longestClock = 0;
      let near = Infinity;
      let far = 0;
      let moves = 0;
      w.run(60, follow(w, s, r), () => {
        out = Math.max(out, outside(BOX, a.pos));
        const n = w.events('enemyTelegraph', (p) => p.enemyId === id).length;
        if (n > moves) gap = clock = 0;
        moves = n;
        clock += FIXED_DT;
        if (eyes.seen) {
          seen += FIXED_DT;
          gap += FIXED_DT;
        }
        longest = Math.max(longest, gap);
        longestClock = Math.max(longestClock, clock);
        const d = distXZ(a.pos, w.player.pos);
        near = Math.min(near, d);
        far = Math.max(far, d);
        heal(w);
      });
      rows.push({ k, out, gap: longestClock, least: Math.min(...warnings(w, id)) });
      console.log(`[cornered] 6. side ${Math.round((yaw * 180) / PI)}°: at most ${out.toFixed(4)} m outside; draws and jabs ${moves}; he in her sight ${seen.toFixed(1)} s; longest gap ${longest.toFixed(1)} s in her sight, ${longestClock.toFixed(1)} s by the clock; he was ${near.toFixed(1)} to ${far.toFixed(1)} m from her`);
    }
    for (const q of rows) {
      expect(q.out, `side ${q.k}: inside the box`).toBeLessThanOrEqual(1e-3);
      expect.soft(q.gap, `side ${q.k}: by the clock, chased without a blow, she fights`).toBeLessThanOrEqual(5);
      expect.soft(q.least, `side ${q.k}: the whole warning`).toBeGreaterThanOrEqual(ARCHER.drawTelegraph - 1e-6);
    }
  });

  it('6b. (printed, for the lead) the same chase with NO box: how long she goes without beginning an attack', T, () => {
    for (let k = 0; k < 10; k++) {
      const yaw = ((k + 0.3) / 10) * 2 * PI;
      const s = { x: Math.sin(yaw), z: Math.cos(yaw) };
      const id = 650 + k;
      const w = arena([archerSpawn(id, at(-s.x * -30, 0, -s.z * -30), yaw)], at(s.x * 35, 0, s.z * 35), { level: flatLevel() });
      const a = w.archers[0];
      w.run(0.1);
      w.alertAll();
      let clock = 0;
      let longest = 0;
      let moves = 0;
      let within = 0;
      let steps = 0;
      w.run(60, follow(w, s, (t) => 4 + 2 * Math.sin(t * 0.7 + k)), () => {
        const n = w.events('enemyTelegraph', (p) => p.enemyId === id).length;
        clock = n > moves ? 0 : clock + FIXED_DT;
        moves = n;
        longest = Math.max(longest, clock);
        steps++;
        if (distXZ(a.pos, w.player.pos) < ARCHER.retreatWithin) within++;
        heal(w);
      });
      console.log(`[cornered] 6b. no box, side ${Math.round((yaw * 180) / PI)}°: ${moves} draws and jabs in 60 s, longest without one ${longest.toFixed(1)} s by the clock; he within 7 m of her for ${Math.round((100 * within) / steps)} % of the time; she ends at (${a.pos.x.toFixed(0)}, ${a.pos.z.toFixed(0)}) of a level of 80 m each way`);
    }
  });

  it('7. driven into a corner of the box, him at 3 m: she draws', T, () => {
    const small = box3(-4, 0, -4, 4, 3, 4);
    let drew = 0;
    let out = 0;
    const never: number[] = [];
    for (let k = 0; k < N; k++) {
      const s = { x: k & 1 ? D45 : -D45, z: k & 2 ? D45 : -D45 }; // (his side of her: she runs into the corner opposite)
      const id = 700 + k;
      const w = arena([archerSpawn(id, at(0, 0, 0), yawToward(at(0, 0, 0), at(s.x, 0, s.z)), { guardBox: small })], at(s.x * 3, 0, s.z * 3), { level: flatLevel() });
      const a = w.archers[0];
      w.run(0.1);
      w.alertAll();
      let since = -1;
      w.run(6, follow(w, s, () => 3), () => {
        if (since < 0 && cornered(a)) since = w.sim.time;
        out = Math.max(out, outside(small, a.pos));
        heal(w);
      });
      if (since < 0) never.push(id);
      if (drewInTime(since, draws(w, id))) drew++;
    }
    console.log(`[cornered] 7. a corner of the box: drew within 1.5 s of being cornered in ${drew}/${N}; never cornered: ${never.join(', ') || 'none'}; at most ${out.toFixed(4)} m outside`);
    expect(drew).toBeGreaterThanOrEqual(18);
    expect(out).toBeLessThanOrEqual(1e-3);
  });

  it('7b. in the corner while he strikes her (the captain): she goes on attacking, struck by a shuriken every 2.6 s from 3 m, or by a cut every 1.6 s', T, () => {
    const small = box3(-4, 0, -4, 4, 3, 4);
    const rows: { name: string; attacks: number; longest: number; struck: number }[] = [];
    for (const [name, d, every, press] of [['shurikens from 3 m', 3, 2.6, 'throw'], ['cuts', 1.3, 1.6, 'attack']] as const)
      for (let k = 0; k < 6; k++) {
        const s = { x: k & 1 ? D45 : -D45, z: k & 2 ? D45 : -D45 };
        const id = 750 + k;
        // (she begins in the corner opposite to him)
        const w = arena([archerSpawn(id, at(-s.x * 5.4, 0, -s.z * 5.4), yawToward(at(0, 0, 0), at(s.x, 0, s.z)), { guardBox: small })], at(s.x * (d - 5.4), 0, s.z * (d - 5.4)), { level: flatLevel() });
        const a = w.archers[0];
        const keep = follow(w, s, () => d);
        w.run(0.1);
        w.alertAll();
        let next = 1;
        let up = false;
        let gap = 0;
        let longest = 0;
        let seen = 0;
        w.run(30, (t) => {
          const i = keep(t);
          if (up) {
            up = false;
            return w.input([], [], [press]);
          }
          if (t < next) return i;
          next = t + every;
          up = true;
          w.setCamera(yawToward(w.player.pos, a.pos));
          return w.input([], [press]);
        }, () => {
          heal(w);
          (a as unknown as { health: { heal(n: number): void } }).health.heal(99);
          const n = w.events('enemyTelegraph', (p) => p.enemyId === id).length;
          gap = n > seen ? 0 : gap + FIXED_DT;
          seen = n;
          longest = Math.max(longest, gap);
        });
        rows.push({ name: `${name}, corner ${k}`, attacks: seen, longest, struck: w.events('hit', (p) => p.targetId === id && (p.damage as number) > 0).length });
      }
    for (const r of rows) console.log(`[cornered] 7b. ${r.name}: struck ${r.struck} times in 30 s; she begins ${r.attacks} draws and jabs; longest without one ${r.longest.toFixed(1)} s`);
    for (const r of rows) {
      expect.soft(r.struck, `${r.name}: he does strike her`).toBeGreaterThan(5);
      expect.soft(r.longest, `${r.name}: she never just stands there`).toBeLessThanOrEqual(6);
    }
  });

  it('8. pushed 3 m out of it, alert, then him gone: she comes back in, never farther out, and stands at her post again', T, () => {
    const rows: { name: string; most: number; inAt: number; postAt: number }[] = [];
    const sides = [['west', at(BOX.min.x, 0, POST.z), -1, 0], ['east', at(BOX.max.x, 0, POST.z), 1, 0], ['south', at(POST.x, 0, BOX.min.z), 0, -1], ['north', at(POST.x, 0, BOX.max.z), 0, 1]] as const;
    for (const [side, edge, nx, nz] of sides)
      for (const [where, beyond] of [['toward the box', -5], ['farther out', 5]] as const) {
        const start = at(edge.x + nx * 3, 0, edge.z + nz * 3);
        const him = at(start.x + nx * beyond, 0, start.z + nz * beyond);
        const w = arena([archerSpawn(800, { ...POST }, 0, { guardBox: BOX })], him, { level: flatLevel(), player: 'stub' });
        const a = w.archers[0];
        w.run(0.1);
        put(a, start.x, start.z);
        a.yaw = yawToward(start, him);
        w.alertAll();
        const t0 = w.sim.time;
        const row = { name: `${side}, him ${where}`, most: 0, inAt: -1, postAt: -1 };
        const look = () => {
          const o = outside(BOX, a.pos);
          row.most = Math.max(row.most, o);
          if (row.inAt < 0 && o === 0) row.inAt = w.sim.time - t0;
          heal(w);
        };
        w.run(4, () => w.input(), look);
        put(w.player, -75, -75);
        w.run(60, () => w.input(), () => {
          look();
          if (a.awareness() === 'unaware' && a.debug().role === 'guard' && distXZ(a.pos, POST) <= 0.3) row.postAt = w.sim.time - t0;
          return row.postAt >= 0;
        });
        rows.push(row);
        console.log(`[cornered] 8. ${row.name}: at most ${row.most.toFixed(3)} m out; inside after ${row.inAt.toFixed(1)} s, at her post after ${row.postAt.toFixed(1)} s (he left after 4 s)`);
      }
    for (const r of rows) {
      expect(r.most, `${r.name}: never farther out`).toBeLessThanOrEqual(3 + 1e-3);
      expect(r.inAt, `${r.name}: back inside`).toBeGreaterThanOrEqual(0);
      expect(r.postAt, `${r.name}: at her post`).toBeGreaterThanOrEqual(0);
    }
  });

  it('9. no box, and a box as large as the level: the same fight, step for step', T, () => {
    const fight = (guardBox?: Box3) => {
      const extra = guardBox ? { guardBox } : {};
      const w = arena([archerSpawn(910, at(-3, 0, 14), PI, extra), archerSpawn(911, at(5, 0, 18), PI, extra), bladeSpawn(912, at(0, 0, 12), PI)], at(0, 0, 0), { level: flatLevel() });
      w.run(0.1);
      w.alertAll();
      const steps: string[] = [];
      w.run(60, dance(w, at(0, 0, 0)), () => {
        steps.push(state(w));
        heal(w);
      });
      return { steps, draws: draws(w, 910).length + draws(w, 911).length };
    };
    const none = fight();
    const all = fight(box3(-80, -30, -80, 80, 60, 80));
    const diff = firstDifference(none.steps, all.steps);
    console.log(`[cornered] 9. 60 s, two archers and a blade: draws ${none.draws} and ${all.draws}; first step that differs: ${diff}`);
    expect(none.draws).toBeGreaterThan(0);
    expect(diff).toBe(-1);
  });
});
