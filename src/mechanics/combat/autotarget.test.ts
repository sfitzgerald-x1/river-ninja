// AUTO TARGET (user: "can we make your attacks auto lock on the closest enemy? I find it hard to hit people after dodging
// because my view is the wrong direction, I want attacking to feel fluid"). Real Player and kit.
import { afterEach, describe, expect, it } from 'vitest';
import type { Action, InputState, Level } from '../../core/contract';
import { box3, type Vec3 } from '../../core/math';
import { createPlayer } from '../player';
import type { PlayerOptions } from '../shared/player';
import { chestOf } from '../shared/targeting';
import { TrainingDummy } from '../shared/testing/stubs';
import { AUTO, inPicture } from './autoTarget';
import { AT, dummy, makeArena, stepAt, useDepth } from './testing';

const real = (o: PlayerOptions) => createPlayer(o);
type Arena = ReturnType<typeof makeArena>;
const ALL_ON = { whiffCost: true, rhythm: true, riposte: true, footPlant: true, throwAuto: true };
const HOME = AT(-20, 0);
const deg = (r: number) => (r * 180) / Math.PI;
const wrap = (r: number) => Math.atan2(Math.sin(r), Math.cos(r));
/** The game's camera: behind him, looking along `yaw`. */
const look = (w: Arena, i: InputState, yaw = 0): InputState => {
  w.setCamera(yaw);
  const c = chestOf(w.p);
  i.cameraYaw = yaw;
  i.aimDir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
  i.cameraPos = { x: c.x - Math.sin(yaw) * 4.5, y: c.y + 0.6, z: c.z - Math.cos(yaw) * 4.5 };
  return i;
};
/** An arena with enemies at angle / distance round him (0° = ahead of the camera). */
const arena = (at: [number, number][], level?: (l: Level) => void) => {
  const w = makeArena(real, HOME, 0, at.map(([a, r], k) => dummy(50 + k, AT(-20 + Math.sin((a * Math.PI) / 180) * r, Math.cos((a * Math.PI) / 180) * r), { hp: 999, awareness: 'alert' })), level);
  w.settle();
  w.clear();
  return w;
};
const press = (w: Arena, button: 'attack' | 'heavy' = 'attack', held: Action[] = [], yaw = 0, wait = 0.6) => {
  w.step(look(w, w.input(held, [button]), yaw));
  for (let k = 0; k < stepAt(wait); k++) w.step(look(w, w.input(held), yaw));
};
const hits = (w: Arena) => w.events('hit').map((e) => (e as { targetId: number }).targetId);
const turns = (w: Arena) => w.log.filter((e) => (e[0] as string) === 'attackTurn').map((e) => e[1] as { targetId: number; pos: Vec3 });
afterEach(() => { AUTO.on = true; });

describe('AUTO TARGET: the captain\'s row — dodge past an enemy, the camera still faces away, ONE click, he is hit', () => {
  useDepth(ALL_ON);
  const past = (on: boolean, held: Action[], button: 'attack' | 'heavy') => {
    AUTO.on = on;
    const w = arena([]);
    w.sim.add(new TrainingDummy(dummy(50, AT(-20.9, 1.5), { hp: 999, awareness: 'alert' })));
    w.step(look(w, w.input(['forward'], ['dodge'])));
    for (let k = 0; k < stepAt(0.46); k++) w.step(look(w, w.input(held)));
    expect(w.p.pos.z).toBeGreaterThan(3); // (past him, and he is behind the look)
    w.clear();
    press(w, button, held);
    return w;
  };
  for (const button of ['attack', 'heavy'] as const)
    for (const held of [[], ['forward'], ['left'], ['back']] as Action[][])
      it(`${button}, stick ${held.join('') || 'neutral'}: hit; without it, a miss`, () => {
        const w = past(true, held, button);
        expect(hits(w)).toContain(50);
        expect(turns(w)[0]).toMatchObject({ targetId: 50 });
        if (!held.length || held[0] === 'forward') expect(hits(past(false, held, button))).toHaveLength(0);
      });
});

describe('AUTO TARGET: the closest enemy, all round him', () => {
  useDepth(ALL_ON);
  it('one at 3.4 m in each of 12 directions: the light and the heavy hit him', () => {
    for (let a = 0; a < 360; a += 30)
      for (const b of ['attack', 'heavy'] as const) {
        const w = arena([[a, 3.4]]);
        press(w, b);
        expect(hits(w), `${b} at ${a}°`).toContain(50);
      }
  });
  it('the closest wins over the one he looks at; two equally close: the stick, else the look', () => {
    const near = arena([[0, 3.3], [180, 2]]);
    press(near);
    expect(hits(near)[0]).toBe(51);
    const look0 = arena([[60, 2.4], [200, 2.3]]);
    press(look0);
    expect(hits(look0)[0]).toBe(50);
    const stick = arena([[60, 2.4], [200, 2.3]]);
    press(stick, 'attack', ['back']);
    expect(hits(stick)[0]).toBe(51);
  });
  it('a running combo stays on its target though another comes nearer', () => {
    const w = arena([[150, 2.4]]);
    press(w, 'attack', [], 0, 0.18);
    w.sim.add(new TrainingDummy(dummy(60, AT(-20, w.p.pos.z + 1.7), { hp: 999, awareness: 'alert' })));
    w.clear();
    press(w);
    expect(hits(w)[0]).toBe(50);
  });
  it('stick held sideways: the wide arc stays one when it covers the closest; else the plain swipe turns to him', () => {
    const style = (w: Arena) => (w.events('swipe')[0] as unknown as { style?: string }).style;
    const covered = arena([[80, 1.6]]);
    press(covered, 'attack', ['left']);
    expect(style(covered)).toBe('wide');
    expect(hits(covered)).toContain(50);
    const behind = arena([[180, 2]]);
    press(behind, 'attack', ['left']);
    expect(style(behind)).toBeUndefined();
    expect(hits(behind)).toContain(50);
  });
  it('nobody in reach: the attack goes where the camera looks, as before', () => {
    const w = arena([[180, 6]]);
    press(w, 'attack', [], 0.7);
    expect(Math.abs(wrap(Math.atan2(w.events('swipe')[0].dir.x, w.events('swipe')[0].dir.z) - 0.7))).toBeLessThan(1e-6);
    expect(turns(w)).toHaveLength(0);
  });
  it('the manual lock wins over a closer one', () => {
    const w = arena([[0, 3.2]]);
    w.step(look(w, w.input([], ['lock'])));
    expect(w.kit.combat.lock.target?.id).toBe(50);
    w.sim.add(new TrainingDummy(dummy(60, AT(-20, -1.8), { hp: 999, awareness: 'alert' })));
    w.clear();
    press(w);
    expect(w.events('swipe')[0].dir.z).toBeGreaterThan(0.99);
    expect(turns(w)).toHaveLength(0);
  });
  it('sprinting past one beside the run: the sprint attack goes at him', () => {
    const w = arena([]);
    for (let k = 0; k < stepAt(0.8); k++) w.step(look(w, w.input(['forward', 'sprint'])));
    w.sim.add(new TrainingDummy(dummy(50, { x: w.p.pos.x + 2.6, y: w.p.pos.y, z: w.p.pos.z + 1.6 }, { hp: 999, awareness: 'alert' })));
    w.clear();
    press(w, 'attack', ['forward', 'sprint']);
    expect((w.events('swipe')[0] as unknown as { kind?: string }).kind).toBe('sprint');
    expect(hits(w)).toContain(50);
  });
});

describe('AUTO TARGET: never', () => {
  useDepth(ALL_ON);
  const ahead = (w: Arena) => expect(w.events('swipe')[0].dir.z).toBeGreaterThan(0.999);
  const wall = (id: number, b: ReturnType<typeof box3>) => (l: Level) => void l.solids.push({ id, box: b, material: 'stone' });
  it('through a wall', () => {
    const w = arena([[180, 2.4]], wall(9001, box3(-22, 0, -1.4, -18, 4, -1.1)));
    press(w);
    ahead(w);
    expect(hits(w)).toHaveLength(0);
  });
  it('onto one standing far above', () => {
    const w = arena([], wall(9002, box3(-21, 0, -3, -19, 2, -1.6)));
    w.sim.add(new TrainingDummy(dummy(50, { x: -20, y: w.p.pos.y + 2, z: -2.2 }, { hp: 999, awareness: 'alert' })));
    press(w);
    ahead(w);
  });
  it('across a gap his step would fall into; the same two on one floor: he goes', () => {
    for (const gap of [true, false]) {
      const w = arena([], (l) => {
        l.solids.push({ id: 9003, box: box3(-22, 0, -0.6, -18, 5, 3), material: 'stone' });
        l.solids.push({ id: 9004, box: box3(-22, 0, -6, -18, 5, gap ? -2.4 : -0.6), material: 'stone' });
      });
      const y = w.sim.physics.groundHeight(-20, 0, 20).y;
      w.p.respawn({ x: -20, y, z: 0 }, w.sim.context(look(w, w.input()), 1 / 60));
      w.sim.add(new TrainingDummy(dummy(50, { x: -20, y, z: -3.4 }, { hp: 999, awareness: 'alert' })));
      w.settle(10);
      w.clear();
      press(w);
      if (gap) ahead(w);
      else expect(hits(w)).toContain(50);
      expect(w.p.pos.y).toBeGreaterThan(y - 0.1);
    }
  });
  it('onto one still hidden in ambush, which would give him away; once found, yes', () => {
    for (const phase of ['hidden', 'found']) {
      const w = arena([[180, 2.2]]);
      Object.assign(w.ds[0], { ambushPhase: () => phase });
      press(w);
      if (phase === 'hidden') ahead(w);
      else expect(hits(w)).toContain(50);
    }
    const white = arena([[180, 2.6]]);
    Object.assign(white.ds[0], { ambush: { at: HOME, radius: 9 }, awareness: () => 'unaware' });
    press(white);
    ahead(white);
  });
});

describe('AUTO TARGET: how it looks', () => {
  useDepth(ALL_ON);
  it('the half turn is seen: spread over the start-up, done before the blade is live, and the step goes straight at him', () => {
    for (const b of ['attack', 'heavy'] as const) {
      const w = arena([[180, 3.2]]);
      const yaws = [w.p.yaw], at: Vec3[] = [];
      w.step(look(w, w.input([], [b])));
      yaws.push(w.p.yaw);
      for (let k = 0; k < stepAt(0.5) && !hits(w).length; k++) { w.step(look(w, w.input())); yaws.push(w.p.yaw); at.push({ ...w.p.pos }); }
      const d = yaws.slice(1).map((y, k) => Math.abs(deg(wrap(y - yaws[k]))));
      expect(Math.max(...d), `${b}: ${d.map((x) => x.toFixed(0)).join(' ')}`).toBeLessThan(125);
      expect(d.filter((x) => x > 1).length, b).toBeGreaterThan(1);
      expect(Math.abs(wrap(w.p.yaw - Math.PI))).toBeLessThan(0.02);
      expect(Math.max(...at.map((p) => Math.abs(p.x - HOME.x)))).toBeLessThan(0.02);
    }
  });
  it('`attackTurn`, for the camera: one behind the look or outside the picture; not one in view, and never with a lock', () => {
    const seen = arena([[0, 3]]);
    press(seen);
    expect(hits(seen)).toContain(50);
    expect(turns(seen)).toHaveLength(0);
    // (behind him, 3 m: between him and the camera, which stands 4.5 m back — in the picture, and still not to be seen)
    const behind = arena([[180, 3]]);
    press(behind);
    expect(hits(behind)).toContain(50);
    expect(turns(behind)).toHaveLength(1);
    const beside = arena([[80, 3.4]]);
    press(beside);
    expect(hits(beside)).toContain(50);
    expect(turns(beside)).toHaveLength(inPicture(look(beside, beside.input()), { x: HOME.x + 3.4 * Math.sin((80 * Math.PI) / 180), y: 1, z: 3.4 * Math.cos((80 * Math.PI) / 180) }) ? 0 : 1);
  });
});
