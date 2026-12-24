/**
 * A PLAYER ABOVE HIS REACH WITH A WAY UP ON FOOT (bandit.ts takeWayUp): an ordinary bandit used to walk straight to within 2.5 m
 * and wait below, on a watchtower with a stair as well, if he came from the wrong side. Now he takes the stair. Where there is
 * none he waits as before; a bank the planner's grid takes for a way and his legs do not is tried once; and nothing of it
 * exists for a player on his level, for a Bandit King's men or for the lieutenant.
 * One he has only been TOLD of up there counts as well (knownPlace).
 * THE WAY HOME (goHome): a camp man used to sit down for good wherever his straight walk home gave up: on the stair, on its edge.
 * Now he goes home by the planner's route, and sits down only at his post.
 */
import { describe, expect, it, vi } from 'vitest';
import type { Actor, EnemySpawn, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { squadFor } from '../enemies';
import { BANDIT_AI, type BanditActor } from './bandit';
import { KING_OF_SQUAD, type SquadKing } from './common';
import { GroundPlanner } from './groundPath';
import { at, flatLevel, setupReal, solid, spawn } from './testkit';

type Held = Actor & { vel: Vec3; health: { hp: number; max: number; invuln: number } };
type Peek = { planner: unknown; wayGround: unknown; way: object | null; wayRefused: object | null; wayAsk: { held: object | null }; homeGround: unknown; seated: boolean; seen: boolean; rng: unknown };
const peek = (b: BanditActor) => b as unknown as Peek;

/** The player held at a spot, alive. */
function holdAt(p: Held, q: Vec3): void {
  Object.assign(p.pos, q);
  Object.assign(p.vel, at(0, 0, 0));
  p.health.hp = p.health.max;
  p.health.invuln = 5;
}
const TOP = 3.5;
const HALF = 2;
/** The tower's block, its middle at z = `cz`; with its stair: 11 steps up its +x side (the 12th riser is the top), each 0.29 m high, 0.55 m deep, 2.4 m wide. */
const tower = (stair: boolean, cz = 0): Level => {
  const out = [solid(box3(-HALF, 0, cz - HALF, HALF, TOP, cz + HALF))];
  if (stair) for (let k = 1; k <= 11; k++) out.push(solid(box3(HALF + (11 - k) * 0.55, 0, cz - 1.2, HALF + (12 - k) * 0.55, (k * TOP) / 12, cz + 1.2)));
  return flatLevel(out);
};
/** One fight: bandits (their places) alerted on the player held at `q`. */
function stage(level: Level, from: Vec3[], q: Vec3, cls: 'bandit' | 'lieutenant' = 'bandit', extra: Partial<EnemySpawn> = {}) {
  const w = setupReal(from.map((p, i) => spawn(900 + i, p, Math.atan2(q.x - p.x, q.z - p.z), extra, cls)), q, level, 0, { autoRespawn: false });
  const p = w.player as unknown as Held;
  const bs = w.bandits();
  const step = (to: Vec3 = q) => {
    holdAt(p, to);
    w.step();
  };
  /** Their mates keep telling them where he is (a block's edge hides him from right below). */
  const tell = () => {
    for (const b of bs) b.relay(w.ctx(), { ...p.pos }, w.sim.time);
  };
  step();
  for (const b of bs) b.notice(w.ctx(), { ...p.pos }, 'group');
  return { w, p, bs, step, tell };
}
const swings = (s: ReturnType<typeof stage>) => s.w.events('enemyTelegraph').length;

describe('a tower with a stair', () => {
  // (two places of the stair on the planner's 1.5 m grid: one row of cells on it, and two rows near its edges)
  for (const cz of [0, 0.75])
    for (const men of [1, 2])
      it(`${men === 1 ? 'one bandit' : 'two together'}, from eight places round it (its middle at z = ${cz}): every one comes up, and a swing begins within 25 s`, { timeout: 120_000 }, () => {
        const rows: string[] = [];
        const bad: string[] = [];
        for (let k = 0; k < 8; k++) {
          const a = (k * Math.PI) / 4;
          const from = Array.from({ length: men }, (_, i) => at(Math.cos(a) * 9 - Math.sin(a) * 1.2 * i, 0, cz + Math.sin(a) * 9 + Math.cos(a) * 1.2 * i));
          const s = stage(tower(true, cz), from, at(0, TOP + 0.001, cz));
          const up = new Map<number, number>();
          let swing = Infinity;
          for (let i = 0; i < 25 * 60 && (up.size < men || swing === Infinity); i++) {
            s.step();
            const t = (i + 1) * FIXED_DT;
            for (const b of s.bs) if (!up.has(b.id) && b.view().grounded && TOP - b.pos.y <= BANDIT_AI.swingDy) up.set(b.id, t);
            if (swing === Infinity && swings(s)) swing = t;
          }
          const row = `${k * 45} deg: up ${up.size}/${men} at ${[...up.values()].map((t) => t.toFixed(1)).join(', ')} s, first swing ${swing.toFixed(1)} s${up.size < men ? `; left at ${s.bs.map((b) => `(${b.pos.x.toFixed(1)}, ${b.pos.y.toFixed(1)}, ${b.pos.z.toFixed(1)}) refused ${!!peek(b).wayRefused}`).join(' ')}` : ''}`;
          rows.push(row);
          if (up.size < men || swing === Infinity) bad.push(row);
        }
        console.log(`[stair] z ${cz}, ${men}:\n  ${rows.join('\n  ')}`);
        expect(bad).toEqual([]);
      });

  it.each([0.4, 0.8, 1.6])('the player runs up the lower steps and down again, %f s each way: no pacing after him, he gets his swings', { timeout: 60_000 }, (leg) => {
    const rows: string[] = [];
    const bad: string[] = [];
    for (const from of [at(-9, 0, 0), at(5, 0, 7), at(14, 0, 1)]) {
      const s = stage(tower(true), [from], at(9.5, 0.001, 0));
      let far = 0;
      for (let i = 0; i < 20 * 60; i++) {
        const k = Math.abs((((i * FIXED_DT) / leg + 1) % 2) - 1); // 1 at the foot, 0 on the sixth step
        const x = 5 + 4.5 * k;
        s.step(at(x, Math.max(0, Math.ceil((8.05 - x) / 0.55 - 1e-6)) * (TOP / 12) + 0.001, 0));
        if (i > 5 * 60 && distXZ(s.bs[0].pos, s.p.pos) > 6) far++;
      }
      const row = `from (${from.x}, ${from.z}): swings ${swings(s)}, further than 6 m after the first 5 s: ${(far / 60).toFixed(1)} s`;
      rows.push(row);
      if (swings(s) < 3 || far > 3 * 60) bad.push(row);
    }
    console.log(`[foot] ${leg} s each way:\n  ${rows.join('\n  ')}`);
    expect(bad).toEqual([]);
  });

  it('he comes down while the search is still on: the question is dropped with him', () => {
    const s = stage(tower(true), [at(-9, 0, 0)], at(-14, 0.001, 0)); // (as if he had just stood up there)
    const b = s.bs[0];
    for (let i = 0; i < 30; i++) s.step();
    peek(b).wayAsk.held = { from: at(0, TOP, 0), to: at(-9, 0, 0) };
    s.step();
    expect(b.awareness()).toBe('alert');
    expect(peek(b).wayAsk.held).toBeNull();
    expect(peek(b).way).toBeNull();
  });
});

/** Where each bandit is and faces, step by step; `off`: with the way on foot taken out, as he was before it. */
function track(level: () => Level, from: Vec3[], q: Vec3, secs: number, off: boolean) {
  const s = stage(level(), from, q);
  if (off) for (const b of s.bs) (b as unknown as { takeWayUp(): boolean }).takeWayUp = () => false;
  const out: string[] = [];
  let ways = 0;
  for (let i = 0; i < secs * 60; i++) {
    if (i % 30 === 0) s.tell();
    s.step();
    for (const b of s.bs) if (peek(b).way) ways++;
    out.push(s.bs.map((b) => `${b.pos.x} ${b.pos.y} ${b.pos.z} ${b.yaw} ${b.debug().action}`).join(' | '));
  }
  return { s, out, ways };
}
/** The first step at which two runs differ (-1: none). */
const differ = (a: string[], b: string[]) => a.findIndex((x, i) => x !== b[i]);

describe('no way up', () => {
  it('the same tower without its stair: he waits below, step for step as before, and no route keeps him running round it', { timeout: 60_000 }, () => {
    for (const from of [at(0, 0, 9), at(-6.4, 0, 6.4)]) {
      const now = track(() => tower(false), [from], at(0, TOP + 0.001, 0), 25, false);
      const before = track(() => tower(false), [from], at(0, TOP + 0.001, 0), 25, true);
      expect(peek(now.s.bs[0]).wayGround, 'he did ask').not.toBeNull();
      expect(now.ways).toBe(0);
      expect(differ(now.out, before.out)).toBe(-1);
      expect(now.s.bs[0].pos.y).toBeLessThan(0.1);
      expect(distXZ(now.s.bs[0].pos, now.s.p.pos)).toBeLessThan(6);
      expect(swings(now.s)).toBe(0);
    }
  });

  it('a steep bank the grid takes for a way: tried once, given up within seconds, not tried again in 40 s; the player moves on to where he can walk: he comes', { timeout: 60_000 }, () => {
    // a round hill 2 m high in two faces of 0.88 m, each 0.4 m wide in plan (about 65 degrees), a shelf of 1 m between them: the
    // planner's cells, 1.5 m apart, see rises of 0.88 m (it accepts 0.9). Far out, from 12 m, the ground climbs gently to 3 m
    const down = (r: number, from: number, to: number) => Math.min(1, Math.max(0, (to - r) / (to - from)));
    const h = (x: number, z: number) => {
      const r = Math.hypot(x, z);
      return 0.88 * down(r, 2, 2.4) + 0.88 * down(r, 3.4, 3.8) + 0.24 * down(r, 4.6, 7) + Math.min(3, Math.max(0, (r - 12) * 0.466));
    };
    const s = stage({ ...flatLevel(), terrain: terrainFromFn(-30, -30, 0.2, 301, 301, h) }, [at(0, 0, 9)], at(0, 2.001, 0));
    const b = s.bs[0];
    let ways = 0;
    let had = false;
    let gaveUp = Infinity;
    let high = 0;
    for (let i = 0; i < 45 * 60; i++) {
      if (i % 30 === 0) s.tell();
      s.step();
      const has = !!peek(b).way;
      if (has && !had) ways++;
      if (had && !has && gaveUp === Infinity) gaveUp = (i + 1) * FIXED_DT;
      had = has;
      high = Math.max(high, b.pos.y);
    }
    console.log(`[stair] bank: ways taken ${ways}, given up at ${gaveUp.toFixed(1)} s, highest feet ${high.toFixed(2)} m`);
    expect(ways, 'the grid does take it for a way (else this proves nothing), and he tries it once').toBe(1);
    expect(gaveUp).toBeLessThan(6);
    expect(high).toBeLessThan(0.6);
    expect(swings(s)).toBe(0);
    // straight out over the bandit's side of the hill, up to the high ground 20 m from its middle: above his reach there too
    const l = Math.hypot(b.pos.x, b.pos.z);
    const ux = b.pos.x / l;
    const uz = b.pos.z / l;
    const on = (r: number) => at(ux * r, s.w.sim.physics.groundHeight(ux * r, uz * r, 10).y + 0.001, uz * r);
    for (let i = 0; i <= 150; i++) {
      if (i % 30 === 0) s.tell();
      s.step(on((20 * i) / 150));
    }
    const before = swings(s);
    let came = Infinity;
    for (let i = 0; i < 20 * 60 && came === Infinity; i++) {
      if (i % 30 === 0) s.tell();
      s.step(on(20));
      if (swings(s) > before && b.pos.y > 2) came = (i + 1) * FIXED_DT;
    }
    console.log(`[stair] he moved on: a swing at him after ${came.toFixed(1)} s`);
    expect(came).toBeLessThan(20);
  });
});

describe('who and when', () => {
  it('a camp fight on level ground plays out step for step as before', { timeout: 60_000 }, () => {
    const from = [at(0, 0, 8), at(3, 0, 8), at(-7, 0, -2)];
    const now = track(() => flatLevel([solid(box3(1, 0, 3, 2.5, 1.1, 4))]), from, at(0, 0.001, 0), 20, false);
    const before = track(() => flatLevel([solid(box3(1, 0, 3, 2.5, 1.1, 4))]), from, at(0, 0.001, 0), 20, true);
    expect(differ(now.out, before.out)).toBe(-1);
    expect(swings(now.s)).toBeGreaterThan(2);
  });

  it('a player within his reach in height: no planner of any kind after a whole fight', { timeout: 60_000 }, () => {
    for (const y of [0, 0.9]) {
      const s = stage(flatLevel(y ? [solid(box3(-1.5, 0, -1.5, 1.5, y, 1.5))] : []), [at(0, 0, 8), at(3, 0, 8)], at(0, y + 0.001, 0));
      for (let i = 0; i < 20 * 60; i++) s.step();
      expect(swings(s), `${y} m`).toBeGreaterThan(2);
      for (const b of s.bs) expect([peek(b).planner, peek(b).wayGround, peek(b).way, peek(b).wayRefused, peek(b).wayAsk.held], `${y} m`).toEqual([null, null, null, null, null]);
    }
  });

  for (const pursuing of [false, true])
    it(`one of a Bandit King's squad never takes this path (the King ${pursuing ? 'pursues' : 'does not pursue'})`, () => {
      const s = stage(tower(true), [at(-9, 0, 0)], at(0, TOP + 0.001, 0));
      const king: SquadKing = { id: 1, alive: () => true, inOpening: () => false, pursuing: () => pursuing, cannotReach: () => false, campWaypoint: (_c, _from, to) => to };
      // (`stage` has run one step, unalerted: the squad is there, and nobody has asked for a way yet)
      KING_OF_SQUAD.set(squadFor(s.w.sim.physics, 1), king);
      for (let i = 0; i < 12 * 60; i++) {
        if (i % 30 === 0) s.tell();
        s.step();
        expect(peek(s.bs[0]).wayGround).toBeNull();
        expect(peek(s.bs[0]).way).toBeNull();
      }
    });

  it('the lieutenant does: up the stair to the player, his guard down', () => {
    const s = stage(tower(true), [at(-9, 0, 0)], at(0, TOP + 0.001, 0), 'lieutenant');
    let guard = 0;
    for (let i = 0; i < 12 * 60; i++) {
      if (i % 30 === 0) s.tell();
      s.step();
      if (s.bs[0].view().guard === 'deflect' && s.bs[0].pos.y < TOP - 1) guard++;
    }
    expect(s.bs[0].pos.y, 'his feet').toBeGreaterThan(TOP - 0.3);
    expect(guard, 'steps with his guard up below').toBe(0);
  });
});

/** Far out of everybody's senses, on the ground: 60 m from the tower. */
const AWAY = at(-40, 0.001, -45);

describe('told of a player on the tower whom he does not see', () => {
  // the tower's top screened on three sides, the stair's side open: from where he sits the player up there is hidden
  const screened = (): Level => {
    const l = tower(true);
    l.solids.push(solid(box3(-HALF, TOP, -HALF, -HALF + 0.1, TOP + 2.5, HALF)), solid(box3(-HALF, TOP, -HALF, HALF, TOP + 2.5, -HALF + 0.1)), solid(box3(-HALF, TOP, HALF - 0.1, HALF, TOP + 2.5, HALF)));
    return l;
  };
  /** A man sitting at (-9, 0, 0), told ONCE. (Standing up takes him 0.8 s, longer than the 0.6 s for which a told place counts as a sight of him.) */
  const told = (level: Level, q: Vec3) => {
    const w = setupReal([spawn(900, at(-9, 0, 0), Math.PI / 2, { rest: 'sit' })], q, level, 0, { autoRespawn: false });
    const p = w.player as unknown as Held;
    const step = () => {
      holdAt(p, q);
      w.step();
    };
    step();
    w.bandits()[0].relay(w.ctx(), { ...q }, w.sim.time);
    return { b: w.bandits()[0], step };
  };

  it('he goes round to the stair and comes up it', { timeout: 60_000 }, () => {
    const { b, step } = told(screened(), at(0, TOP + 0.001, 0));
    let blind: boolean | null = null; // had he still not seen him when he took the way?
    let up = Infinity;
    let sawBefore = false;
    for (let i = 0; i < 20 * 60 && up === Infinity; i++) {
      step();
      if (blind === null) {
        sawBefore ||= peek(b).seen;
        if (peek(b).way) blind = !sawBefore;
      }
      if (b.view().grounded && TOP - b.pos.y <= BANDIT_AI.swingDy) up = (i + 1) * FIXED_DT;
    }
    console.log(`[stair] told of him: up after ${up.toFixed(1)} s`);
    expect(blind, 'he took the way without having seen him').toBe(true);
    expect(up).toBeLessThan(20);
  });

  it('told of a place on his own level: nothing is asked, and he goes there step for step as before', () => {
    const run = (off: boolean) => {
      // (behind the tower from where he sits: he does not see him there either)
      // (behind the tower's corner: from where he sits he does not see him there either)
      const { b, step } = told(tower(true), at(4, 0.001, -2));
      if (off) (b as unknown as { takeWayUp(): boolean }).takeWayUp = () => false;
      const out: string[] = [];
      for (let i = 0; i < 12 * 60; i++) {
        step();
        out.push(`${b.pos.x} ${b.pos.y} ${b.pos.z} ${b.yaw} ${b.debug().action} ${b.awareness()}`);
      }
      return { b, out };
    };
    const now = run(false);
    expect(differ(now.out, run(true).out)).toBe(-1);
    expect(peek(now.b).wayGround).toBeNull();
    expect(now.b.pos.x, 'he did go').toBeGreaterThan(-6);
  });
});

describe('the way home', () => {
  for (const cz of [0, 0.75])
    it(`two camp men up the stair (the tower's middle at z = ${cz}), the player then 60 m away: both home and seated within 60 s, from eight places round it`, { timeout: 240_000 }, () => {
      const rows: string[] = [];
      const bad: string[] = [];
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        const posts = [0, 1].map((i) => at(Math.cos(a) * 9 - Math.sin(a) * 1.2 * i, 0, cz + Math.sin(a) * 9 + Math.cos(a) * 1.2 * i));
        const s = stage(tower(true, cz), posts, at(0, TOP + 0.001, cz), 'bandit', { rest: 'sit' });
        const high = (b: BanditActor) => b.view().grounded && TOP - b.pos.y <= BANDIT_AI.swingDy;
        for (let i = 0; i < 25 * 60 && !s.bs.every(high); i++) s.step();
        const up = s.bs.filter(high).length;
        const home = (b: BanditActor, i: number) => distXZ(b.pos, posts[i]) < 0.5 && b.pos.y < 0.1 && b.isSeated();
        let t = 0;
        let astray = false; // seated anywhere else, at any time
        for (; t < 60 * 60 && !s.bs.every(home); t++) {
          s.step(AWAY);
          astray ||= s.bs.some((b, i) => b.isSeated() && distXZ(b.pos, posts[i]) >= 0.5);
        }
        const ok = up === 2 && !astray && s.bs.every(home);
        const row = `${k * 45} deg: up ${up}/2, home ${s.bs.filter(home).length}/2 after ${(t * FIXED_DT).toFixed(1)} s${astray ? ', SEATED ELSEWHERE' : ''}${ok ? '' : `; left at ${s.bs.map((b) => `(${b.pos.x.toFixed(2)}, ${b.pos.y.toFixed(2)}, ${b.pos.z.toFixed(2)}) seated ${b.isSeated()}`).join(' ')}`}`;
        rows.push(row);
        if (!ok) bad.push(row);
      }
      console.log(`[stair] home, z ${cz}:\n  ${rows.join('\n  ')}`);
      expect(bad).toEqual([]);
    });

  /** A camp man of the post `post`, unaware, on his feet at `on`; the player far away. */
  const astray = (level: Level, post: Vec3, on: Vec3) => {
    const w = setupReal([spawn(900, post, 0, { rest: 'sit' })], AWAY, level, 0, { autoRespawn: false });
    w.step();
    const b = w.bandits()[0];
    Object.assign(b.pos, on);
    peek(b).seated = false;
    return { w, b };
  };

  // (3 cm: his look ahead starts 3 cm out and may just find the step again; at 6 cm it finds no way in any direction)
  for (const off of [0.03, 0.06])
    for (const side of [1, -1])
      it(`on the edge of the sixth step, his middle ${off * 100} cm outside it (z ${side > 0 ? '+' : '-'}), his post on the ground beyond: home, and no drop deeper than maxDrop`, () => {
        const post = at(5.3, 0, side * 9);
        // (just clear of the seventh step's front, which would lift him onto it)
        const { w, b } = astray(tower(true), post, at(5.305, TOP / 2 + 0.001, side * (1.2 + off)));
        w.step();
        expect(b.pos.y, 'the step holds him').toBeCloseTo(TOP / 2, 1);
        expect(b.isSeated()).toBe(false);
        let stood = b.pos.y;
        let drop = 0;
        let t = 0;
        for (; t < 30 * 60 && !b.isSeated(); t++) {
          w.step();
          if (!b.view().grounded) continue;
          drop = Math.max(drop, stood - b.pos.y);
          stood = b.pos.y;
        }
        console.log(`[stair] edge ${off} m, side ${side}: seated after ${(t * FIXED_DT).toFixed(1)} s at (${b.pos.x.toFixed(2)}, ${b.pos.y.toFixed(2)}, ${b.pos.z.toFixed(2)}), deepest drop ${drop.toFixed(2)} m`);
        expect(b.isSeated()).toBe(true);
        expect(distXZ(b.pos, post)).toBeLessThan(0.5);
        expect(b.pos.y).toBeLessThan(0.1);
        expect(drop).toBeLessThanOrEqual(BANDIT_AI.maxDrop + 0.05);
      });

  it('on a 3.5 m block without a stair: he never sits down up there, and asks his planner only now and then', { timeout: 60_000 }, () => {
    const { w, b } = astray(tower(false), at(0, 0, 9), at(0, TOP + 0.001, 0));
    const asked = vi.spyOn(GroundPlanner.prototype, 'path');
    try {
      let sat = false;
      for (let i = 0; i < 60 * 60; i++) {
        w.step();
        sat ||= b.isSeated();
      }
      console.log(`[stair] no way home: ${asked.mock.calls.length} questions in 60 s`);
      expect(sat).toBe(false);
      expect(b.pos.y).toBeGreaterThan(TOP - 0.1);
      expect(b.atRest(), 'a man who has yet to get home is not put to sleep').toBe(false);
      expect(asked.mock.calls.length, 'he does try again').toBeGreaterThan(1);
      expect(asked.mock.calls.length).toBeLessThanOrEqual(11);
    } finally {
      asked.mockRestore();
    }
  });

  it('the straight walk says it is moving and gets nowhere, no edge in play: after homeStall he goes by the route', () => {
    const { w, b } = astray(tower(true), at(8, 0, 6), at(3.5, 2.93, 0));
    const h = b as unknown as { moveTo(c: unknown, g: Vec3, v: number, near: number): string; home: { stage: string } | null };
    const real = h.moveTo.bind(b);
    // (his steering against something it takes for passable: walking, no headway. On his route it steers him as ever)
    h.moveTo = (c, g, v, near) => (h.home?.stage === 'straight' && b.pos.y > 0.5 ? 'moving' : real(c, g, v, near));
    let asked = -1;
    let t = 0;
    for (; t < 40 * 60 && !b.isSeated(); t++) {
      w.step();
      if (asked < 0 && h.home && h.home.stage !== 'straight') asked = t * FIXED_DT;
    }
    expect(asked).toBeGreaterThan(BANDIT_AI.homeStall - 0.5);
    expect(asked).toBeLessThan(BANDIT_AI.homeStall + 1);
    expect(b.isSeated(), 'home').toBe(true);
    expect(b.pos.y).toBeLessThan(0.1);
  });

  it('where the straight walk home works: no planner of any kind, and step for step the walk without this rule', { timeout: 60_000 }, () => {
    const post = at(0, 0, 8);
    for (const crate of [false, true]) {
      const run = (off: boolean) => {
        const s = stage(flatLevel(crate ? [solid(box3(1, 0, 3, 2.5, 1.1, 4))] : []), [post], at(0, 0.001, 0), 'bandit', { rest: 'sit' });
        const b = s.bs[0];
        // (idle() then walks him home, and sits him down, by its old lines)
        if (off) (b as unknown as { findsWays(): boolean }).findsWays = () => false;
        const out: string[] = [];
        for (let i = 0; i < 30 * 60; i++) {
          s.step(i < 5 * 60 ? at(0, 0.001, 0) : AWAY);
          out.push(`${b.pos.x} ${b.pos.y} ${b.pos.z} ${b.yaw} ${b.debug().action} ${b.isSeated()} ${JSON.stringify(peek(b).rng)}`);
        }
        return { b, out };
      };
      const now = run(false);
      expect(differ(now.out, run(true).out), `crate ${crate}`).toBe(-1);
      expect(now.out.some((o) => Number(o.split(' ')[2]) < 5), 'he had left his post').toBe(true);
      expect(now.b.isSeated()).toBe(true);
      expect(distXZ(now.b.pos, post)).toBeLessThan(0.5);
      expect([peek(now.b).planner, peek(now.b).wayGround, peek(now.b).homeGround]).toEqual([null, null, null]);
    }
  });
});
