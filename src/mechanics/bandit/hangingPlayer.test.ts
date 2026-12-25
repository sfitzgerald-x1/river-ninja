/**
 * A PLAYER WHO HANGS FROM AN EDGE. Measured in the garden: his feet 1.52 m over the lawn, seven bandits stood below him for 40 s and none opened a
 * warning, two on the deck above him stood there as long, and one on a climbing ledge jumped at the deck's edge and fell back for good. The rules
 * (bandit.ts reachesHung, underHang, stepsDown), and what has to stay as it was.
 *
 * He hangs by his own motor: he jumps at the wall from its foot, as in the probe. Should no try catch, he is held at the height wanted and what the
 * bandits read (view()) is set: the row then says SET instead of "his own motor".
 */
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { box3, distXZ, forwardFromYaw, type Vec3 } from '../../core/math';
import { NO_HIT } from '../shared/damage';
import { BANDIT_TEST, type BanditActor } from './bandit';
import { at, flatLevel, setupReal, solid, spawn } from './testkit';

type World = ReturnType<typeof setupReal>;
/** (`held`: he is held there and does not really hang) */
interface Stage { w: World; men: BanditActor[]; held: Vec3 | null; letGo: () => void }

/** (On a base without the switch this does nothing, so that the last two rows can be run there and compared.) */
const rules = (on: boolean): void => {
  if (BANDIT_TEST) BANDIT_TEST.hang = on;
};
const f2 = (n: number): string => (Number.isFinite(n) ? n.toFixed(2) : 'never');
const where = (p: Readonly<Vec3>): string => `(${p.x.toFixed(1)}, ${p.y.toFixed(2)}, ${p.z.toFixed(1)})`;
const say = (s: string): void => console.log(`[hang] ${s}`);
const yawTo = (p: Vec3, q: Vec3): number => Math.atan2(q.x - p.x, q.z - p.z);
const onAWay = (b: BanditActor): boolean => (b as unknown as { way: unknown }).way !== null;

const worlds: World[] = [];
const started = Date.now();
afterEach(() => rules(true));
afterAll(() => say(`${worlds.reduce((s, w) => s + w.sim.time, 0).toFixed(0)} s played in ${((Date.now() - started) / 1000).toFixed(1)} s`));

/** A world whose bandits are not in it yet: they come in when the player is where he should be. */
function stage(level: Level, men: { id: number; pos: Vec3 }[], player: Vec3): Stage {
  const w = setupReal(men.map((m) => spawn(m.id, m.pos, yawTo(m.pos, player))), player, level, 0, { autoRespawn: false, check: false });
  worlds.push(w);
  const all = w.bandits();
  w.sim.actors = w.sim.actors.filter((a) => !all.includes(a as BanditActor));
  for (let i = 0; i < 20; i++) w.step();
  return { w, men: all, held: null, letGo: () => undefined };
}
/** One step. The bandits are told of him once a second, as a battle's runner does it. */
function step(s: Stage, i: number, input = emptyInput()): void {
  const hold = (): void => {
    if (!s.held) return;
    Object.assign(s.w.player.pos, s.held);
    Object.assign(s.w.player.vel, at(0, 0, 0));
  };
  hold();
  if (i % 60 === 0) for (const b of s.men) b.notice(s.w.ctx(), { ...s.w.player.pos }, 'group');
  s.w.step(input);
  hold();
}
const enter = (s: Stage): number => {
  s.w.sim.actors.push(...s.men);
  return s.w.sim.time;
};
const warnings = (s: Stage) => s.w.events('enemyTelegraph');
const hangs = (s: Stage): boolean => s.held !== null || s.w.player.view().anim === 'ledgeHang';

/** He jumps from `foot` at the wall that lies toward `yaw`, and hangs with his feet at `feet`. Returns how. */
function hang(s: Stage, foot: Vec3, yaw: number, feet: number): string {
  const { w } = s, p = w.player, d = forwardFromYaw(yaw);
  let tries = 0;
  for (const back of [0, 0.3, 0.65])
    for (const y of [0.3, 1]) {
      tries++;
      if (p.view().anim === 'ledgeHang') w.step(scriptedInput(['sneak'], ['sneak'])); // (off the hold of the try before)
      Object.assign(p.pos, at(foot.x - d.x * back, foot.y + 0.001, foot.z - d.z * back));
      Object.assign(p.vel, at(0, 0, 0));
      for (let i = 0; i < 90 && (i < 12 || !p.view().grounded); i++) w.step();
      const go = (press: boolean) => ({ ...scriptedInput(['jump'], press ? ['jump'] : [], [], yaw), move: { x: 0, y } });
      w.step(go(true));
      for (let i = 0; i < 90 && p.view().anim !== 'ledgeHang' && !(i > 5 && p.view().grounded); i++) w.step(go(false));
      for (let i = 0; i < 30 && p.view().anim === 'ledgeHang'; i++) w.step();
      if (p.view().anim === 'ledgeHang' && Math.abs(p.pos.y - feet) < 0.05) {
        s.letGo = () => w.step(scriptedInput(['sneak'], ['sneak']));
        return `his own motor, try ${tries}`;
      }
    }
  const own = p.view.bind(p);
  s.held = at(foot.x, feet, foot.z);
  p.view = () => ({ ...own(), pos: { ...p.pos }, grounded: false, anim: 'ledgeHang', motorAnim: undefined });
  s.letGo = () => {
    s.held = null;
    p.view = own;
    w.step();
  };
  return `SET, not his own motor (${tries} tries)`;
}

/** A wall whose top he hangs from with his feet at `feet`: his own height and a hand's breadth (0.1 m) below it. Open lawn before it. */
const WALL = 10, FOOT = at(0, 0, WALL - 0.7);
const wall = (feet: number): Level => flatLevel([solid(box3(-6, -1, WALL, 6, feet + 1.8, WALL + 10), 'stone')]);

describe('from the ground below him', () => {
  /** One bandit 5 m off: s to his first warning, and to the first blow that costs the player something. */
  function below(feet: number, on: boolean, secs: number) {
    rules(on);
    const s = stage(wall(feet), [{ id: 901, pos: at(1.5, 0, WALL - 6) }], FOOT), how = hang(s, FOOT, 0, feet), y = s.w.player.pos.y, t0 = enter(s);
    let warned = Infinity, struck = Infinity;
    for (let i = 0; i < secs * 60 && struck === Infinity; i++) {
      step(s, i);
      if (warned === Infinity && warnings(s).length) warned = warnings(s)[0].time - t0;
      const hit = s.w.events('playerDamaged')[0];
      if (hit) struck = hit.time - t0;
    }
    say(`feet ${feet} (${y.toFixed(3)}) m over his, rules ${on ? 'on' : 'off'}, ${how}: warning ${f2(warned)} s, blow ${f2(struck)} s; the bandit at ${where(s.men[0].pos)}, ${distXZ(s.men[0].pos, s.w.player.pos).toFixed(2)} m off`);
    return { warned, struck };
  }

  it.each([1.0, 1.3, 1.52, 1.6])('1. feet %f m over his: a warning within 4 s, a blow that lands within 6 s', (feet) => {
    const r = below(feet, true, 6);
    expect(r.warned).toBeLessThanOrEqual(4);
    expect(r.struck).toBeLessThanOrEqual(6);
  });

  // (1.0 m is not here: that is swingDy itself, and he swung at it before)
  it.each([1.3, 1.52, 1.6])('1, the rules off. feet %f m over his: no warning in 4 s', (feet) => {
    expect(below(feet, false, 4).warned).toBe(Infinity);
  });

  it('2. feet 1.9 m over his: 20 s without a warning', () => {
    const s = stage(wall(1.9), [{ id: 901, pos: at(1.5, 0, WALL - 6) }, { id: 902, pos: at(-2, 0, WALL - 7) }], FOOT), how = hang(s, FOOT, 0, 1.9);
    enter(s);
    let hung = 0, near = Infinity;
    for (let i = 0; i < 20 * 60; i++) {
      step(s, i);
      if (hangs(s)) hung++;
      for (const b of s.men) near = Math.min(near, distXZ(b.pos, s.w.player.pos));
    }
    say(`feet 1.9 (${s.w.player.pos.y.toFixed(3)}) m over his, ${how}: ${warnings(s).length} warnings in 20 s, hung ${(hung / 60).toFixed(1)} s, the nearest came to ${near.toFixed(2)} m`);
    expect(hung, 'he hung all the time').toBe(20 * 60);
    expect(warnings(s)).toHaveLength(0);
  });

  // (from 1.9 m: lower, the bandit would be in the middle of a swing at him, or getting his breath after one)
  it('5. he lets go: a warning within 0.5 s of his landing', () => {
    const s = stage(wall(1.9), [{ id: 901, pos: at(1.5, 0, WALL - 6) }], FOOT), how = hang(s, FOOT, 0, 1.9);
    enter(s);
    for (let i = 0; i < 4 * 60; i++) step(s, i);
    expect(warnings(s), 'none while he hung').toHaveLength(0);
    const from = s.w.sim.time, off = distXZ(s.men[0].pos, s.w.player.pos);
    s.letGo();
    let landed = Infinity;
    for (let i = 1; i <= 3 * 60 && (landed === Infinity || !warnings(s).length); i++) {
      if (landed === Infinity && s.w.player.view().grounded) landed = s.w.sim.time;
      step(s, i);
    }
    const warned = warnings(s)[0]?.time ?? Infinity;
    say(`he lets go (${how}), the bandit ${off.toFixed(2)} m off: down after ${f2(landed - from)} s, the warning ${f2(warned - landed)} s after that`);
    expect(landed).toBeLessThan(Infinity);
    expect(warned - landed).toBeLessThanOrEqual(0.5);
  });
});

const RISERS = 15, TOP = 3.6, BOARDS = 0.35, TREAD = 0.433;

/** Spring's walk where he hung in the garden, moved by whole cells of the bandits' map (45, 80, 870): the boards, and the pier at whose inner face he
 *  hangs under them. The one stair is at the walk's end, 15.5 m from him. */
const walk = (): Level =>
  flatLevel([
    solid(box3(1, TOP - BOARDS, -3, 5, TOP, 18)),
    solid(box3(1, -0.6, 1.9, 1.8, TOP - BOARDS, 3.3)),
    ...Array.from({ length: RISERS }, (_, k) => solid(box3(1, -1, 18 + TREAD * k, 5, (TOP / RISERS) * (RISERS - k), 18 + TREAD * (k + 1)))),
  ]);

describe('from the deck above him', () => {
  function above(on: boolean, secs: number) {
    rules(on);
    const foot = at(2.19, 0, 2.5), s = stage(walk(), [{ id: 3120, pos: at(3.5, TOP, 0.5) }, { id: 3121, pos: at(3.5, TOP, 4.8) }], foot);
    const how = hang(s, foot, -Math.PI / 2, 1.52), t0 = enter(s), under = new Map<number, number>();
    let warned = Infinity;
    for (let i = 0; i < secs * 60 && warned === Infinity; i++) {
      const n = warnings(s).length;
      step(s, i);
      for (const b of s.men) if (onAWay(b) && !under.has(b.id)) under.set(b.id, s.w.sim.time - t0);
      for (const e of warnings(s).slice(n)) {
        const b = s.men.find((m) => m.id === e.p.enemyId);
        if (b && b.pos.y < 0.5 && distXZ(b.pos, s.w.player.pos) <= 2.5) warned = e.time - t0;
      }
    }
    const go = Math.max(...s.men.map((b) => under.get(b.id) ?? Infinity));
    say(`two on the deck above him, rules ${on ? 'on' : 'off'}, ${how}, feet at ${s.w.player.pos.y.toFixed(2)}: both under way after ${f2(go)} s, a warning beside him after ${f2(warned)} s; they are at ${s.men.map((b) => where(b.pos)).join(' ')}`);
    return { go, warned };
  }

  it('3. both under way within 4 s, a warning beside him within 15 s', () => {
    const r = above(true, 15);
    expect(r.go).toBeLessThanOrEqual(4);
    expect(r.warned).toBeLessThanOrEqual(15);
  });
  it('3, the rules off: neither', () => {
    const r = above(false, 15);
    expect(r.go).toBeGreaterThan(4);
    expect(r.warned).toBe(Infinity);
  });
});

/** The climbing ledge where 3095 stood, moved by whole cells (60, 80, 885): 0.9 m under the edge of the boards, before a pier. The way to the stair (here at
 *  the walk's west end) leads slantwise over the ledge's own end, and there his jump is stopped each time. */
const LEDGE = 2.7;
const ledge = (): Level =>
  flatLevel([
    solid(box3(-6, TOP - BOARDS, 0, 14, TOP, 4)),
    { ...solid(box3(6.5, TOP, 0, 9.5, TOP + 0.7, 0.2)), slideTop: true },
    solid(box3(5.05, -0.6, 0, 6.45, TOP - BOARDS, 0.8)),
    solid(box3(5.15, LEDGE - 0.3, -0.8, 6.35, LEDGE, 0)),
    ...Array.from({ length: RISERS }, (_, k) => solid(box3(-6 - TREAD * (k + 1), -1, 0, -6 - TREAD * k, (TOP / RISERS) * (RISERS - k), 4))),
  ]);

describe('on a ledge his way up does not lead off', () => {
  function stuck(on: boolean) {
    rules(on);
    const him = at(-11.5, 0, -10.5), s = stage(ledge(), [{ id: 3095, pos: at(5.8, LEDGE, -0.6) }], him), b = s.men[0];
    s.w.player.receiveHit = () => ({ ...NO_HIT });
    const t0 = enter(s), falls: number[] = [];
    let up = false, off = Infinity, beside = Infinity, top = 0;
    for (let i = 0; i < 20 * 60 && beside === Infinity; i++) {
      step(s, i);
      const t = s.w.sim.time - t0;
      top = Math.max(top, b.pos.y);
      if (!b.view().grounded) up ||= b.pos.y > LEDGE + 0.3;
      else {
        if (up && Math.abs(b.pos.y - LEDGE) < 0.1) falls.push(t);
        up = false;
        if (off === Infinity && b.pos.y < 0.3) off = t;
      }
      if (distXZ(b.pos, s.w.player.pos) <= 2.5 && Math.abs(b.pos.y - s.w.player.pos.y) < 1) beside = t;
      // (the rules off: 4 s after his second jump the bar is missed)
      if (!on && falls.length >= 2 && t > falls[1] + 4) break;
    }
    say(`on the ledge, rules ${on ? 'on' : 'off'}: jumps back on it at ${falls.slice(0, 4).map(f2).join(', ') || 'none'} s (highest ${top.toFixed(2)} m), off it ${f2(off)} s, beside him ${f2(beside)} s; at ${where(b.pos)}`);
    return { second: falls[1] ?? Infinity, off, beside };
  }

  it('4. off it within 4 s of his second failed jump, beside the player within 20 s', () => {
    const r = stuck(true);
    expect(r.second, 'he jumped twice, and fell back').toBeLessThan(Infinity);
    expect(r.off - r.second).toBeLessThanOrEqual(4);
    expect(r.beside).toBeLessThanOrEqual(20);
  });
  it('4, the rules off: he stays there', () => {
    const r = stuck(false);
    expect(r.second, 'he jumped twice, and fell back').toBeLessThan(Infinity);
    expect(r.off).toBe(Infinity);
  });
});

describe('6. what stays: step for step the same with the rules on and off', () => {
  const SECS = 20;
  /** Each step's place and action of three bandits, in full precision. */
  function record(level: Level, him: Vec3, jumps: boolean, on: boolean) {
    rules(on);
    const s = stage(level, [901, 902, 903].map((id, k) => ({ id, pos: at(-2 + 2 * k, 0, 7) })), him);
    s.w.player.receiveHit = () => ({ ...NO_HIT });
    if (!jumps) s.held = { ...him };
    enter(s);
    const out: { id: number; x: number; y: number; z: number; action: string }[][] = [];
    for (let i = 0; i < SECS * 60; i++) {
      step(s, i, jumps ? scriptedInput(['jump'], s.w.player.view().grounded ? ['jump'] : []) : emptyInput());
      out.push(s.men.map((b) => ({ id: b.id, x: b.pos.x, y: b.pos.y, z: b.pos.z, action: b.debug().action })));
    }
    return { out, told: warnings(s).length };
  }
  /** (FNV-1a over the record in full precision: two of the same are the same to the last digit) */
  const digest = (s: string): string => {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
    return (h >>> 0).toString(16).padStart(8, '0');
  };

  for (const [name, solids, him, jumps] of [
    ['stands on a block 1.3 m high', [solid(box3(-1.5, -1, -1.5, 1.5, 1.3, 1.5))], at(0, 1.301, 0), false],
    ['jumps on the spot', [], at(0, 0, 0), true],
  ] as const)
    it(`the player ${name}`, () => {
      const on = record(flatLevel([...solids]), him, jumps, true), off = record(flatLevel([...solids]), him, jumps, false);
      // (to compare with another base: `[hang6]` lines, one a second and bandit, each step as x,y,z,action)
      for (let sec = 0; sec < SECS; sec++)
        for (let k = 0; k < 3; k++)
          console.log(`[hang6] ${name}, s ${sec + 1}, ${on.out[0][k].id}: ${on.out.slice(sec * 60, sec * 60 + 60).map((r) => `${r[k].x.toFixed(3)},${r[k].y.toFixed(3)},${r[k].z.toFixed(3)},${r[k].action}`).join(' ')}`);
      const a = on.out.map((r) => JSON.stringify(r)), b = off.out.map((r) => JSON.stringify(r)), first = a.findIndex((r, i) => r !== b[i]);
      console.log(`[hang6] ${name}: ${a.length} steps, digest ${digest(a.join())} (rules off ${digest(b.join())}), warnings ${on.told} and ${off.told}`);
      expect(first, first < 0 ? '' : `the first step that differs: ${a[first]} / ${b[first]}`).toBe(-1);
      expect(on.told).toBe(off.told);
    });
});
