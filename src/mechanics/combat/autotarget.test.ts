// AUTO TARGET (user: "can we make your attacks auto lock on the closest enemy? I find it hard to hit people after dodging
// because my view is the wrong direction, I want attacking to feel fluid"). Real Player and kit.
import { afterEach, describe, expect, it } from 'vitest';
import { BODY_SIZE, type Action, type Actor, type InputState, type Level, type SimContext } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, Rng, type Vec3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { createPlayer } from '../player';
import { at as point, roninSpawns, setupReal } from '../ronin/testkit';
import { deliverHit, makeHit } from '../shared/damage';
import { inFrame } from '../shared/perception';
import type { PlayerOptions } from '../shared/player';
import { chestOf } from '../shared/targeting';
import { TrainingDummy } from '../shared/testing/stubs';
import { COMBAT, STROKES } from '../shared/tuning';
import { AUTO, offYaw, pickAutoTarget, sees } from './autoTarget';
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
const half = (a: Actor) => { const b = a.bounds(); return (b.max.x - b.min.x) / 2; };
/** The plain rule: everyone is tested, then the choice is made. */
const eager = (ctx: SimContext, self: Actor, los: (a: Vec3, b: Vec3) => boolean, hidden: Set<Actor>, blade: number, lunge: number, pref: number, keep: Actor | null): Actor | null => {
  const ground = (a: Actor, flat: number, step: number) => {
    if (step <= 0 || flat < 1e-6) return true;
    const fx = (a.pos.x - self.pos.x) / flat, fz = (a.pos.z - self.pos.z) / flat, rise = (a.pos.y - self.pos.y) / flat;
    for (let d = Math.min(AUTO.probe, step); ; d = Math.min(step, d + AUTO.probe)) {
      const line = self.pos.y + rise * d;
      if (line - ctx.physics.groundHeight(self.pos.x + fx * d, self.pos.z + fz * d, Math.max(line, self.pos.y) + 0.5).y > AUTO.hole) return false;
      if (d >= step - 1e-6) return true;
    }
  };
  const ok = ctx.actors
    .filter((a) => a !== self && !hidden.has(a) && Math.abs(a.pos.y - self.pos.y) <= AUTO.height)
    .map((a) => { const flat = Math.hypot(a.pos.x - self.pos.x, a.pos.z - self.pos.z); return { a, flat, gap: flat - half(a) }; })
    .filter((n) => n.gap <= blade + lunge - AUTO.margin + 1e-9)
    .filter((n) => los(chestOf(self), chestOf(n.a)) && ground(n.a, n.flat, Math.min(lunge, Math.max(0, n.gap - half(self) - COMBAT.strikeDistance))))
    .sort((p, q) => p.gap - q.gap || p.a.id - q.a.id);
  if (keep && ok.some((n) => n.a === keep)) return keep;
  let best: Actor | null = null, bestOff = Infinity;
  for (const n of ok) {
    const off = offYaw(self.pos, n.a.pos, pref);
    if (n.gap <= ok[0].gap + AUTO.tie && off < bestOff - 1e-9) { bestOff = off; best = n.a; }
  }
  return best;
};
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
    // 80°, 3.4 m: side 3.35 m vs default 60°/16:9 half-width 5.22 m → in frame (no attackTurn)
    const beside = arena([[80, 3.4]]);
    press(beside);
    expect(hits(beside)).toContain(50);
    expect(turns(beside)).toHaveLength(0);
    // same 80°, 3.4 m with a 40° vertical FOV (half-width 3.29 m < 3.35 m): outside frame while < 90° → emits attackTurn
    const narrow = arena([[80, 3.4]]);
    const narrowLook = (i: InputState) => Object.assign(look(narrow, i), { fovY: (40 * Math.PI) / 180 });
    narrow.step(narrowLook(narrow.input([], ['attack'])));
    for (let k = 0; k < 20; k++) narrow.step(narrowLook(narrow.input()));
    expect(hits(narrow)).toContain(50);
    expect(turns(narrow)).toHaveLength(1);
  });
});

describe('AUTO TARGET: the old cone keeps the new rules', () => {
  useDepth(ALL_ON);
  const OFF = 25; // (deg off the look: well inside the old cone, and plain to see in the swipe's direction)
  const swung = (w: Arena, k = 0) => { const d = w.events('swipe').at(k)!.dir; return deg(Math.atan2(d.x, d.z)); };
  const asLooked = (w: Arena) => {
    for (let k = 0; k < w.events('swipe').length; k++) expect(Math.abs(swung(w, k))).toBeLessThan(0.1);
    expect(w.events('swipe').length).toBeGreaterThan(0);
    expect(turns(w)).toHaveLength(0);
  };
  const atHim = (w: Arena) => expect(Math.abs(swung(w) - OFF)).toBeLessThan(0.5);
  /** `r` m from him, `a`° off the look (0° = +z), feet `up` m above his. */
  const rel = (w: Arena, a: number, r: number, up = 0): Vec3 => ({ x: w.p.pos.x + Math.sin((a * Math.PI) / 180) * r, y: w.p.pos.y + up, z: w.p.pos.z + Math.cos((a * Math.PI) / 180) * r });
  const stand = (w: Arena, at: Vec3, props: object = {}, kind: 'ninja' | 'shogun' = 'ninja') => {
    const d = new TrainingDummy(dummy(50, at, { hp: 999, awareness: 'alert', kind }));
    Object.assign(d, props);
    w.sim.add(d);
    return d;
  };
  const idle = (w: Arena, held: Action[] = [], n = 1) => { for (let k = 0; k < n; k++) w.step(look(w, w.input(held))); };
  const cues = (w: Arena): string[] => [...(w.kit.combat.hud().affordances ?? [])];
  /** The two ambushers: hidden, and the same one found. */
  const AMBUSH: [string, object, object][] = [
    ['phase', { ambushPhase: () => 'hidden' }, { ambushPhase: () => 'found' }],
    ['unaware', { ambush: { at: HOME, radius: 9 }, awareness: () => 'unaware' }, { ambush: { at: HOME, radius: 9 }, awareness: () => 'alert' }],
  ];

  /** One at OFF°, 3.3 m, on a block 2 m high — or on the player's own level. */
  const onBlock = (up: boolean) => {
    const c = { x: HOME.x + Math.sin((OFF * Math.PI) / 180) * 3.3, z: HOME.z + Math.cos((OFF * Math.PI) / 180) * 3.3 };
    const w = arena([], (l) => { if (up) l.solids.push({ id: 9010, box: box3(c.x - 0.6, 0, c.z - 0.6, c.x + 0.6, 2, c.z + 0.6), material: 'stone' }); });
    const d = stand(w, rel(w, OFF, 3.3, up ? 2 : 0));
    idle(w, [], 3);
    w.clear();
    return { w, d };
  };
  it('one ahead but 2 m higher: the click goes where the camera looks; on his own level: at him', () => {
    const high = onBlock(true).w;
    press(high);
    asLooked(high);
    const level = onBlock(false).w;
    press(level);
    atHim(level);
    AUTO.on = false; // (the old cone did take the high one: the row tests something)
    const old = onBlock(true).w;
    press(old);
    atHim(old);
  });

  it('one ahead across a gap the step would fall into: not turned to, by the swipe or the thrust; the floor closed: at him', () => {
    for (const gap of [true, false])
      for (const held of [[], ['forward']] as Action[][]) {
        const w = arena([], (l) => {
          l.solids.push({ id: 9011, box: box3(-23, 0, -3, -17, 5, 0.6), material: 'stone' });
          l.solids.push({ id: 9012, box: box3(-23, 0, gap ? 2.4 : 0.6, -17, 5, 6), material: 'stone' });
        });
        const y = w.sim.physics.groundHeight(-20, 0, 20).y;
        w.p.respawn({ x: -20, y, z: 0 }, w.sim.context(look(w, w.input()), 1 / 60));
        stand(w, rel(w, OFF, 3.4));
        w.settle(10);
        w.clear();
        press(w, 'attack', held);
        if (gap) asLooked(w);
        else atHim(w);
        if (gap && !held.length) expect(w.p.pos.y).toBeGreaterThan(y - 0.1); // (with the stick held he runs on, and off the edge)
      }
  });

  it('one off the screen because he stands too high: no `attackTurn`', () => {
    /** The camera 45° above, looking down at him. */
    const down = (w: Arena, pressed: Action[] = []) => {
      const i = look(w, w.input([], pressed)), c = chestOf(w.p), s = Math.SQRT1_2;
      i.aimDir = { x: 0, y: -s, z: s };
      i.cameraPos = { x: c.x, y: c.y + 4.5 * s, z: c.z - 4.5 * s };
      return i;
    };
    const { w, d } = onBlock(true);
    expect(inFrame(down(w), chestOf(d))).toBe(false);
    w.step(down(w, ['attack']));
    for (let k = 0; k < stepAt(0.6); k++) w.step(down(w));
    asLooked(w);
  });

  /** A perfect dodge forward (the blow comes from far ahead), then the counter. */
  const counter = (at?: Vec3, props: object = {}) => {
    const w = arena([]);
    const far = new TrainingDummy(dummy(51, AT(-20, 16), { hp: 999, awareness: 'alert' }));
    w.sim.add(far);
    if (at) stand(w, at, props);
    w.step(look(w, w.input(['forward'], ['dodge'])));
    idle(w, [], 3);
    deliverHit(w.sim.context(look(w, w.input()), 1 / 60), w.p, makeHit(far, w.p, { kind: 'enemySlash', damage: 1, knockback: 1 }));
    expect(w.events('perfectDodge')).toHaveLength(1);
    idle(w, [], 2);
    w.clear();
    press(w);
    expect((w.events('swipe')[0] as unknown as { rhythm?: string }).rhythm).toBe('riposte');
    return w;
  };
  it('the dodge counter does not give a hidden ambusher away; once found it goes at him', () => {
    const from = counter().events('swipe')[0].pos; // (where the counter starts: the same roll every time)
    const at = { x: from.x + Math.sin((OFF * Math.PI) / 180) * 3.4, y: 0, z: from.z + Math.cos((OFF * Math.PI) / 180) * 3.4 };
    for (const [, hidden, found] of AMBUSH) {
      asLooked(counter(at, hidden));
      const w = counter(at, found);
      atHim(w);
      expect(hits(w)).toContain(50);
      AUTO.on = false; // (the old pick did turn to him)
      atHim(counter(at, hidden));
      AUTO.on = true;
    }
  });

  for (const [name, hidden, found] of AMBUSH) {
    it(`a hidden ambusher (${name}): the heavy and its cue, and the attack cue, leave him alone; once found, not`, () => {
      for (const props of [hidden, found]) {
        const w = arena([]);
        stand(w, rel(w, OFF, 3.2), props, 'shogun'); // (armoured: the heavy's cue is for him)
        idle(w, [], 3);
        for (const c of ['heavy', 'attack']) expect(cues(w).includes(c), c).toBe(props === found);
        w.clear();
        press(w, 'heavy');
        if (props === hidden) asLooked(w);
        else atHim(w);
      }
    });
    it(`a hidden ambusher (${name}): the launcher and its cue`, () => {
      for (const props of [hidden, found]) {
        const w = arena([]);
        stand(w, rel(w, OFF, 3.4), { ...props, launchable: () => true });
        idle(w, [], 3);
        w.clear();
        press(w, 'attack', [], 0, 0.25);
        const shown = new Set<string>();
        w.step(look(w, w.input([], ['attack'])));
        for (let k = 0; k < stepAt(0.3); k++) { idle(w); for (const c of cues(w)) shown.add(c); }
        press(w, 'heavy');
        expect((w.events('swipe').at(-1) as unknown as { style?: string }).style).toBe('launcher');
        expect(shown.has('launcher')).toBe(props === found);
        if (props === hidden) asLooked(w);
        else expect(swung(w, -1)).toBeGreaterThan(15);
      }
    });
    it(`a hidden ambusher (${name}): the sprint attack and its cue`, () => {
      const RUN: Action[] = ['forward', 'sprint'];
      for (const props of [hidden, found]) {
        const w = arena([]);
        idle(w, RUN, stepAt(0.8));
        stand(w, { x: w.p.pos.x + 2.6, y: w.p.pos.y, z: w.p.pos.z + 1.6 }, props);
        w.clear();
        press(w, 'attack', RUN);
        expect((w.events('swipe')[0] as unknown as { kind?: string }).kind).toBe('sprint');
        if (props === hidden) asLooked(w);
        else expect(w.events('swipe')[0].dir.x).toBeGreaterThan(0.5);
        // (one behind the run takes the sprint attack's cue away, for the plain swipe would turn to him: not a hidden one)
        const v = arena([]);
        idle(v, RUN, stepAt(0.8));
        expect(cues(v)).toContain('sprintAttack');
        stand(v, rel(v, 180, 2.4), props);
        idle(v, RUN);
        expect(cues(v).includes('sprintAttack')).toBe(props === hidden);
      }
    });
    it(`a hidden ambusher (${name}): the thrust`, () => {
      for (const props of [hidden, found]) {
        const w = arena([]);
        stand(w, rel(w, OFF, 4.5), props);
        idle(w, [], 3);
        w.clear();
        press(w, 'attack', ['forward']);
        expect((w.events('swipe')[0] as unknown as { style?: string }).style).toBe('thrust');
        if (props === hidden) asLooked(w);
        else atHim(w);
      }
    });
  }

  /** Counts the sight lines asked of the arena's physics. */
  const counted = (w: Arena) => {
    const n = { calls: 0 }, ph = w.sim.physics, los = ph.lineOfSight.bind(ph);
    ph.lineOfSight = (a, b) => { n.calls++; return los(a, b); };
    return n;
  };
  it('cost: an idle step among 40 enemies asks no more sight lines than with AUTO off', () => {
    const crowd = (seed: number, a0: number, a1: number, r1: number) => {
      const rng = new Rng(seed);
      return Array.from({ length: 40 }, (): [number, number] => [rng.range(a0, a1), rng.range(1.5, r1)]);
    };
    // (all round him within 25 m; close; and close but all behind him, where the old cone asked nothing)
    for (const at of [crowd(1, 0, 360, 25), crowd(2, 0, 360, 25), crowd(3, 0, 360, 25), crowd(4, 0, 360, 6), crowd(5, 100, 260, 6)]) {
      const calls = [true, false].map((on) => {
        AUTO.on = on;
        const w = arena(at), n = counted(w);
        idle(w);
        return n.calls;
      });
      expect(calls[1]).toBeGreaterThan(0);
      expect(calls[0]).toBeLessThanOrEqual(calls[1]);
    }
  });
  it('what is remembered of a sight line holds for that instant and those two points only', () => {
    const w = arena([[0, 3]]), n = counted(w), d = w.ds[0];
    const ctx = w.sim.context(look(w, w.input()), 1 / 60), from = chestOf(w.p);
    const asks = (c: SimContext, f: Vec3) => { const k = n.calls; sees(c, f, d); return n.calls - k; };
    expect(asks(ctx, from)).toBe(1);
    expect(asks(ctx, { ...from })).toBe(0);
    expect(asks({ ...ctx, time: ctx.time + 1 / 60 }, from)).toBe(1);
    expect(asks(ctx, { ...from, x: from.x + 0.01 })).toBe(1);
    expect(asks(ctx, from)).toBe(1);
    d.pos.z += 0.01;
    expect(asks(ctx, from)).toBe(1);
    const other = arena([]), m = counted(other);
    sees({ ...ctx, physics: other.sim.physics }, from, d);
    expect(m.calls).toBe(1);
  });

  it('lazy equals eager: 300 random layouts, some behind a wall, some across a pit, some hidden', () => {
    // a floor 5 m up with a pit beside him, and three walls on it
    const w = arena([], (l) => {
      const boxes = [
        box3(-27, 0, -7, -19, 5, 7), box3(-17.8, 0, -7, -13, 5, 7), box3(-19, 0, 0, -17.8, 5, 7), box3(-19, 0, -7, -17.8, 5, -3),
        box3(-21.5, 5, 1.2, -20.3, 8, 1.5), box3(-23, 5, -1.5, -21.2, 8, -1.2), box3(-19.3, 5, 0.5, -19, 8, 3),
      ];
      boxes.forEach((box, k) => l.solids.push({ id: 9020 + k, box, material: 'stone' }));
    });
    w.p.respawn({ x: -20, y: w.sim.physics.groundHeight(-20, 0, 20).y, z: 0 }, w.sim.context(look(w, w.input()), 1 / 60));
    w.settle(10);
    const self: Actor = w.p, base = w.sim.context(look(w, w.input()), 1 / 60), ph = w.sim.physics;
    let asked = 0;
    const raw = ph.lineOfSight.bind(ph), los = (a: Vec3, b: Vec3) => { asked++; return raw(a, b); };
    const n = counted(w), rng = new Rng(77);
    let picked = 0;
    for (let k = 0; k < 300; k++) {
      const hidden = new Set<Actor>();
      const foes = Array.from({ length: rng.int(1, 12) }, (_, j) => {
        const a = rng.range(-Math.PI, Math.PI), r = rng.range(0.8, 6);
        const d = new TrainingDummy(dummy(1000 + j, { x: self.pos.x + Math.sin(a) * r, y: self.pos.y + (rng.chance(0.1) ? 2 : 0), z: self.pos.z + Math.cos(a) * r }));
        if (rng.chance(0.1)) { Object.assign(d, { ambushPhase: () => 'hidden' }); hidden.add(d); }
        return d;
      });
      const ctx: SimContext = { ...base, actors: [self, ...foes] };
      for (const lunge of [0, 1.2, 2.64]) {
        const pref = rng.range(-Math.PI, Math.PI), keep = rng.chance(0.3) ? rng.pick(foes) : null;
        // (a blade too thin for the ones 2 m up: a combo's target up there, whom a real blow may reach, has his row in 'slopes')
        const want = eager(ctx, self, los, hidden, 2.1, lunge, pref, keep), got = pickAutoTarget(ctx, self, { radius: 2.1, halfHeight: 0.9, lunge, skip: COMBAT.stepSkipGap }, pref, keep);
        expect(got?.id ?? null, `layout ${k}, lunge ${lunge}`).toBe(want?.id ?? null);
        if (want) picked++;
      }
    }
    expect(picked).toBeGreaterThan(300);
    expect(n.calls).toBeLessThan(asked);
  });
});

describe('AUTO TARGET: a vanished enemy is never chosen (the real Hollow Ronin)', () => {
  useDepth(ALL_ON);
  type Button = 'attack' | 'heavy';
  const rad = (d: number) => (d * Math.PI) / 180;
  /** Him in his graveyard. His own will is switched off, and what the rules read is set before every step (`hold`). */
  const meet = () => {
    const w = setupReal(roninSpawns(0, point(0, 0, -12)), point(0, 0.01, 2));
    w.run(0.3);
    Object.assign(w.ronin as object, { update: () => {} });
    const p = w.player, eye = { setCamera: () => 0, p } as unknown as Arena;
    const from = (a: number, r: number): Vec3 => ({ x: p.pos.x + Math.sin(rad(a)) * r, y: p.pos.y, z: p.pos.z + Math.cos(rad(a)) * r });
    /** 1.70 m from the player at `a`° (0° = the look). Half faded he is in his vanish: visible, his collision already off. */
    const hold = (a: number, presence: number) => void Object.assign(w.ronin as object, { pos: from(a, 1.7), vel: { x: 0, y: 0, z: 0 }, presence, state: presence < 1 ? 'stepVanish' : 'idle' });
    const step = (held: Action[] = [], pressed: Action[] = []) => void w.step(look(eye, scriptedInput(held, pressed)));
    /** The press, up to its swing: where it went (° off the look), and the turns told to the camera. */
    const swing = (button: Button, a: number, presence: number) => {
      w.log.length = 0;
      const mine = () => w.events('swipe', (e) => e.ownerId === p.id);
      for (let k = 0; k < stepAt(0.7) && !mine().length; k++) {
        hold(a, presence);
        step([], k ? [] : [button]);
      }
      expect(mine()).toHaveLength(1);
      const s = mine()[0].p as unknown as { dir: Vec3; rhythm?: string };
      return { to: deg(Math.atan2(s.dir.x, s.dir.z)), rhythm: s.rhythm, turns: w.events('attackTurn').length };
    };
    return { w, from, hold, step, swing };
  };
  const off = (to: number, a: number) => Math.abs(deg(wrap(rad(to - a))));

  for (const kind of ['light', 'heavy', 'counter'] as const)
    for (const a of [180, 30])
      it(`${kind}, he is at ${a}° off the look: at him while at least half visible, else where the camera looks`, () => {
        for (const presence of [1, 0.5, 0.49, 0.3, 0]) {
          const m = meet(), what = `presence ${presence}`;
          if (kind === 'counter') {
            // a perfect dodge forward, then the click
            m.hold(a, presence);
            m.step(['forward'], ['dodge']);
            for (let k = 0; k < 3; k++) { m.hold(a, presence); m.step(); }
            deliverHit(m.w.ctx(), m.w.player, makeHit(m.w.ronin as unknown as Actor, m.w.player, { kind: 'enemySlash', damage: 1, knockback: 1 }));
            expect(m.w.events('perfectDodge')).toHaveLength(1);
            for (let k = 0; k < 2; k++) { m.hold(a, presence); m.step(); }
          }
          const s = m.swing(kind === 'heavy' ? 'heavy' : 'attack', a, presence);
          if (kind === 'counter') expect(s.rhythm, what).toBe('riposte');
          expect(off(s.to, presence >= 0.5 ? a : 0), what).toBeLessThan(0.5);
          if (presence < 0.5) expect(s.turns, what).toBe(0);
          else if (a === 180) expect(s.turns, what).toBe(1);
        }
      });

  it('he vanishes in the middle of the combo: light two goes where the camera looks, or at a visible one in reach', () => {
    for (const [presence, second] of [[1, false], [0, false], [1, true], [0, true]] as [number, boolean][]) {
      const m = meet(), what = `presence ${presence}, ${second ? 'a second enemy' : 'alone'}`;
      let other: TrainingDummy | null = null;
      if (second) m.w.sim.add((other = new TrainingDummy(dummy(50, m.from(90, 2.8), { hp: 999, awareness: 'alert' }))));
      expect(off(m.swing('attack', 180, 1).to, 180), what).toBeLessThan(0.5);
      for (let k = 0; k < stepAt(0.2); k++) { m.hold(180, presence); m.step(); }
      const p = m.w.player.pos, to = other ? deg(Math.atan2(other.pos.x - p.x, other.pos.z - p.z)) : 0;
      const s = m.swing('attack', 180, presence);
      expect(off(s.to, presence ? 180 : to), what).toBeLessThan(0.5);
      if (!presence && !second) expect(s.turns, what).toBe(0);
    }
  });
});

describe('AUTO TARGET: slopes', () => {
  useDepth(ALL_ON);
  const rad = (d: number) => (d * Math.PI) / 180;
  type Attack = 'light' | 'heavy' | 'launcher' | 'sprint' | 'thrust' | 'counter';
  const RUN: Action[] = ['forward', 'sprint'];
  /** The arena's ground: the height at (x, z) m from where he starts, 16 m each way. */
  const ground = (h: (x: number, z: number) => number, cell = 1) => (l: Level) => {
    const n = Math.round(32 / cell) + 1;
    l.terrain = terrainFromFn(HOME.x - 16, HOME.z - 16, cell, n, n, (x, z) => h(x - HOME.x, z - HOME.z));
  };
  /** A plane through his feet, rising by `grade` m per m toward `a`° (0° = +z). */
  const plane = (grade: number, a = 0) => ground((x, z) => grade * (x * Math.sin(rad(a)) + z * Math.cos(rad(a))));
  /** An enemy `r` m from him toward `a`°, feet exactly `up` m above his (on a plane both rest equally far above it). */
  const stand = (w: Arena, a: number, r: number, up: number) => {
    const d = new TrainingDummy(dummy(50, { x: w.p.pos.x + Math.sin(rad(a)) * r, y: w.p.pos.y + up, z: w.p.pos.z + Math.cos(rad(a)) * r }, { hp: 999, awareness: 'alert' }));
    Object.assign(d, { placed: true }); // (not lifted and dropped on his first step, as a spawned dummy is on a slope)
    w.sim.add(d);
    return d;
  };
  /** Brings him to where the next press is that attack; he looks along `yaw`. */
  const ready = (w: Arena, kind: Attack, yaw: number) => {
    if (kind === 'launcher') {
      press(w, 'attack', [], yaw, 0.25); // (two lights at nobody)
      press(w, 'attack', [], yaw, 0.3);
    } else if (kind === 'sprint') for (let k = 0; k < stepAt(0.8); k++) w.step(look(w, w.input(RUN), yaw));
    else if (kind === 'counter') {
      // a perfect dodge of a blow from far ahead, and the roll run out
      const far = new TrainingDummy(dummy(51, { x: w.p.pos.x + Math.sin(yaw) * 14, y: w.p.pos.y, z: w.p.pos.z + Math.cos(yaw) * 14 }, { hp: 999, awareness: 'alert' }));
      w.sim.add(far);
      w.step(look(w, w.input(['forward'], ['dodge']), yaw));
      for (let k = 0; k < 3; k++) w.step(look(w, w.input(), yaw));
      deliverHit(w.sim.context(look(w, w.input(), yaw), 1 / 60), w.p, makeHit(far, w.p, { kind: 'enemySlash', damage: 1, knockback: 1 }));
      for (let k = 0; k < 27; k++) w.step(look(w, w.input(), yaw));
      w.sim.actors.splice(w.sim.actors.indexOf(far), 1);
    }
  };
  /** The press: did the swing turn to him, did it hit him, how far above were his feet? */
  const swing = (w: Arena, kind: Attack, d: TrainingDummy, yaw: number) => {
    const up = d.pos.y - w.p.pos.y, to = Math.atan2(d.pos.x - w.p.pos.x, d.pos.z - w.p.pos.z);
    w.clear();
    press(w, kind === 'heavy' || kind === 'launcher' ? 'heavy' : 'attack', kind === 'sprint' ? RUN : kind === 'thrust' ? ['forward'] : [], yaw, 0.45);
    const s = w.events('swipe')[0] as unknown as { dir: Vec3; style?: string; kind?: string; rhythm?: string } | undefined;
    // (no swipe at all: off a steep slope the press can become a drop attack, which keeps its own aim)
    return { up, turned: !!s && Math.abs(wrap(Math.atan2(s.dir.x, s.dir.z) - to)) < 0.01, hit: hits(w).includes(d.id), name: s?.style ?? s?.kind ?? s?.rhythm };
  };

  it('a hollow with 28° sides is no gap for the thrust: at him; a real pit is', () => {
    // down from his feet, then up to the enemy's ground, 0.6 m higher, 4.7 m on
    const g = Math.tan(rad(28)), far = 4.7, low = (far * g - 0.6) / 2;
    const w = arena([], ground((x, z) => {
      const s = x * Math.sin(rad(25)) + z * Math.cos(rad(25));
      return s <= 0 ? 0 : s >= far ? 0.6 : Math.max(-g * s, 0.6 - g * (far - s));
    }, 0.25));
    expect(low).toBeGreaterThan(0.9);
    const d = stand(w, 25, 4.9, 0.6);
    let deep = 0; // (under the step, as the old rule measured it: the row tests something)
    for (let s = AUTO.probe; s <= STROKES.thrust.lungeMax + 1e-6; s += AUTO.probe)
      deep = Math.max(deep, w.p.pos.y + (0.6 * s) / 4.9 - w.sim.physics.groundHeight(w.p.pos.x + Math.sin(rad(25)) * s, w.p.pos.z + Math.cos(rad(25)) * s, w.p.pos.y + 0.5).y);
    expect(deep).toBeGreaterThan(AUTO.hole);
    expect(swing(w, 'thrust', d, 0)).toMatchObject({ name: 'thrust', turned: true, hit: true });

    const p = arena([], (l) => {
      l.solids.push({ id: 9030, box: box3(-23, 0, -3, -17, 5, 0.6), material: 'stone' });
      l.solids.push({ id: 9031, box: box3(-23, 0, 3.2, -17, 5.6, 8), material: 'stone' });
    });
    p.p.respawn({ x: -20, y: p.sim.physics.groundHeight(-20, 0, 20).y, z: 0 }, p.sim.context(look(p, p.input()), 1 / 60));
    p.settle(10);
    expect(swing(p, 'thrust', stand(p, 25, 4.9, 0.6), 0)).toMatchObject({ name: 'thrust', turned: false });
  });

  it('uphill: feet 1.61 m and 1.99 m higher, in reach: turned to and hit; 2.05 m: not turned to', () => {
    for (const kind of ['light', 'heavy', 'launcher'] as const)
      for (const r of [2.6, 3.2])
        for (const up of [1.61, 1.99, 2.05])
          for (const yaw of [2, 0.4]) { // (beside and behind the look; inside the old cone)
            const w = arena([], plane(up / r));
            ready(w, kind, yaw);
            const s = swing(w, kind, stand(w, 0, r, up), yaw), what = `${kind}, ${r} m away, ${up} m up, look ${yaw}`;
            expect(s.turned, what).toBe(up < AUTO.heightNear);
            if (s.turned) expect(s.hit, what).toBe(true);
          }
  });

  it('downhill: as deep as the blow reaches, and no deeper', () => {
    const r = 2.2, need = r - BODY_SIZE.player.radius - BODY_SIZE.ninja.radius - COMBAT.strikeDistance;
    /** How far below his feet at the press an enemy `r` m down an even slope is still cut: his head at the blade's lower
     *  edge, from where the step ends (it takes him down the same slope; the swipes and strokes plant when so close). */
    const depth = (halfHeight: number, lunge: number, skip: number) => {
      const step = need <= skip ? 0 : Math.min(lunge, need);
      return ((BODY_SIZE.ninja.height - (BODY_SIZE.player.height * 0.6 - halfHeight)) * r) / (r - step);
    };
    const S = COMBAT.stepSkipGap;
    const deepest: [Attack, number][] = [
      ['light', depth(COMBAT.swipes[0].halfHeight, COMBAT.swipeLungeMax[0], S)],
      ['heavy', depth(STROKES.heavy.halfHeight, STROKES.heavy.lungeMax, S)],
      ['launcher', depth(STROKES.launcher.halfHeight, STROKES.launcher.lungeMax, S)],
      ['sprint', depth(COMBAT.sprintAttack.halfHeight, COMBAT.sprintAttack.travel, 0)],
    ];
    for (const [kind, reach] of deepest) {
      const limit = Math.min(reach, AUTO.heightNear); // (the launcher reaches deeper than anyone is turned to)
      for (const down of [limit - 0.01, limit + 0.01]) {
        expect(down).toBeGreaterThan(AUTO.height);
        const w = arena([], plane(-down / r)), yaw = Math.PI / 2; // (he looks, and runs, along the slope)
        ready(w, kind, yaw);
        const s = swing(w, kind, stand(w, 0, r, -down), yaw), what = `${kind}, ${down.toFixed(3)} m down`;
        if (kind !== 'light') expect(s.name, what).toBe(kind);
        expect(s.turned, what).toBe(down < limit);
        if (s.turned) expect(s.hit, what).toBe(true);
      }
    }
  });

  it('THE PRINCIPLE: every swing that turns to one more than 1.6 m above or below him hits him', () => {
    const missed: string[] = [], swings: Partial<Record<Attack, number>> = {};
    let total = 0, counters = 0;
    for (let slope = 10; slope <= 45; slope += 5)
      for (let r = 1; r <= 5; r += 0.25)
        for (const sign of [1, -1]) {
          const up = sign * Math.tan(rad(slope)) * r;
          if (Math.abs(up) <= AUTO.height || Math.abs(up) > AUTO.heightNear + 0.05) continue; // (nothing to count there)
          for (let a = 10; a < 360; a += 60) // (never exactly along the look, which is 0°: a turn is told from none)
            for (const kind of ['light', 'heavy', 'launcher', 'sprint', 'thrust', 'counter'] as const) {
              const w = arena([], plane(sign * Math.tan(rad(slope)), a));
              ready(w, kind, 0);
              const d = stand(w, a, r, up), s = swing(w, kind, d, 0);
              expect(d.alive()).toBe(true);
              if (!s.turned || Math.abs(s.up) <= AUTO.height) continue;
              total++;
              swings[kind] = (swings[kind] ?? 0) + 1;
              if (s.name === 'riposte') counters++;
              if (!s.hit) missed.push(`${kind} (${s.name}), slope ${slope}°, ${r} m away at ${a}°, ${s.up.toFixed(2)} m up`);
            }
        }
    console.log(`[slopes] ${total} swings turned to one more than ${AUTO.height} m above or below: ${JSON.stringify(swings)}, ${missed.length} missed`);
    expect(missed).toEqual([]);
    expect(total).toBeGreaterThanOrEqual(20);
    expect(counters).toBeGreaterThan(0);
  }, 120_000);

  /** A wall across the way toward `a`° (0, 90, 180, 270), its near face `near` m from him, `h` m above the lower ground at its two faces. */
  const across = (w: Arena, a: number, near: number, thick: number, h: number) => {
    const fx = Math.round(Math.sin(rad(a))), fz = Math.round(Math.cos(rad(a))), p = w.p.pos, ph = w.sim.physics;
    const x0 = p.x + fx * near, x1 = p.x + fx * (near + thick), z0 = p.z + fz * near, z1 = p.z + fz * (near + thick);
    const top = Math.min(ph.terrainHeight(x0, z0), ph.terrainHeight(x1, z1)) + h, sx = fx ? 0 : 2, sz = fz ? 0 : 2;
    ph.addSolid({ id: 9040, box: box3(Math.min(x0, x1) - sx, top - 4, Math.min(z0, z1) - sz, Math.max(x0, x1) + sx, top, Math.max(z0, z1) + sz), material: 'stone' });
  };
  const inView = (w: Arena, d: TrainingDummy) => w.sim.physics.lineOfSight(chestOf(w.p), chestOf(d));

  it('a low wall or a kerb between them: not turned to; open slope: turned to and hit', () => {
    // [distance, feet above his, the wall: near face, thickness, height]
    const rows: [string, number, number, [number, number, number] | null, boolean][] = [
      ['uphill, open', 3.1, 1.75, null, true],
      ['uphill, wall', 3.1, 1.75, [0.9, 0.3, 1.15], false],
      ['uphill, kerb', 3.1, 1.75, [0.45, 0.3, 0.35], false], // (he would climb it, and brake at its far edge)
      ['downhill, open', 2.6, -1.7, null, true],
      ['downhill, wall', 2.6, -1.7, [0.6, 0.2, 1.15], false],
    ];
    for (const [name, r, up, wall, goes] of rows)
      for (const kind of ['light', 'heavy', 'launcher'] as const)
        for (const yaw of [2, 0.4]) { // (beside and behind the look; inside the old cone)
          const w = arena([], plane(up / r)), what = `${name}, ${kind}, look ${yaw}`;
          ready(w, kind, yaw);
          if (wall) across(w, 0, ...wall);
          const d = stand(w, 0, r, up);
          expect(inView(w, d), what).toBe(true); // (it is not the sight line that refuses him)
          const s = swing(w, kind, d, yaw);
          expect(s.turned, what).toBe(goes);
          if (goes) expect(s.hit, what).toBe(true);
        }
  });

  it('a wall beyond the end of the step, below the sight line: not turned to either (the rule is simple: nothing solid between them)', () => {
    for (const kind of ['light', 'heavy', 'launcher'] as const)
      for (const yaw of [2, 0.4]) {
        const w = arena([], plane(1.75 / 3.1));
        ready(w, kind, yaw);
        across(w, 0, 1.9, 0.3, 1.15);
        const d = stand(w, 0, 3.1, 1.75);
        expect(inView(w, d)).toBe(true);
        expect(swing(w, kind, d, yaw).turned, `${kind}, look ${yaw}`).toBe(false);
      }
  });

  it('within 1.6 m a low wall changes nothing: he is turned to as before', () => {
    for (const yaw of [2, 0.4]) {
      const w = arena([], plane(1.4 / 3.1));
      across(w, 0, 0.9, 0.3, 1.0);
      const d = stand(w, 0, 3.1, 1.4);
      expect(inView(w, d)).toBe(true);
      expect(swing(w, 'light', d, yaw).turned).toBe(true);
    }
  });

  it('the wide arc: a wall in the way of its SIDESTEP, not between the two, refuses him as well', () => {
    for (const wall of [false, true]) {
      const w = arena([], plane(1.7 / 2)), blow = { radius: STROKES.wideArc.radius, halfHeight: STROKES.wideArc.halfHeight, lunge: STROKES.wideArc.sidestep, skip: 0, along: { x: 1, y: 0, z: 0 } };
      if (wall) across(w, 90, 0.7, 0.2, 1.15);
      const d = stand(w, 0, 2, 1.7);
      expect(inView(w, d)).toBe(true);
      expect(pickAutoTarget(w.sim.context(look(w, w.input()), 1 / 60), w.p, blow, 0, null)?.id ?? null).toBe(wall ? null : 50);
    }
  });

  it('THE PRINCIPLE, with a low wall somewhere between them: who is turned to is hit', () => {
    const rng = new Rng(79), kinds = ['light', 'heavy', 'launcher', 'sprint', 'thrust', 'counter'] as const;
    const missed: string[] = [], swings: Partial<Record<Attack, number>> = {};
    let total = 0, refused = 0;
    for (let k = 0; k < 480; k++) {
      const kind = kinds[k % kinds.length], height = rng.range(AUTO.height + 0.02, AUTO.heightNear - 0.01), up = rng.chance(0.5) ? height : -height;
      const r = rng.range(height, kind === 'thrust' || kind === 'counter' ? 4.6 : 3.6), a = rng.pick([0, 90, 180, 270]);
      const yaw = rad(a) + (kind === 'thrust' || rng.chance(0.5) ? 0.4 : 2); // (never along the way to him: a turn is told from none)
      const h = rng.range(0.5, 1.3), thick = rng.range(0.2, 0.6), near = rng.range(0.4, r - 0.4 - thick);
      const go = (wall: boolean) => {
        const w = arena([], plane(up / r, a));
        ready(w, kind, yaw);
        if (wall) across(w, a, near, thick, h);
        const d = stand(w, a, r, up), seen = inView(w, d);
        return { ...swing(w, kind, d, yaw), seen };
      };
      const s = go(true);
      if (s.turned) {
        total++;
        swings[kind] = (swings[kind] ?? 0) + 1;
        if (!s.hit) missed.push(`#${k} ${kind} (${s.name}), ${r.toFixed(2)} m away at ${a}°, ${s.up.toFixed(2)} m up, wall ${h.toFixed(2)} m high from ${near.toFixed(2)} to ${(near + thick).toFixed(2)} m`);
      } else if (s.seen && go(false).turned) refused++; // (the sight line is free: it is the wall in the way that refuses him)
    }
    console.log(`[slopes, low wall] ${total} swings turned to him: ${JSON.stringify(swings)}, ${missed.length} missed; ${refused} refused for the wall alone`);
    expect(missed).toEqual([]);
    expect(refused).toBeGreaterThanOrEqual(20); // (who is still turned to stands so close that the attack plants)
  }, 120_000);

  it('1.8 m up on a block: not turned to; the running combo\'s target who gets up there: the next light goes at him and hits', () => {
    const block = (l: Level) => void l.solids.push({ id: 9032, box: box3(-21, 0, 1.6, -19, 1.8, 3.4), material: 'stone' });
    for (const yaw of [2, 0.4]) {
      const w = arena([], block);
      expect(swing(w, 'light', stand(w, 0, 2.2, 1.8), yaw).turned).toBe(false);
    }
    const w = arena([], block), d = stand(w, 180, 2.2, 0);
    press(w, 'attack', [], 2, 0.2);
    expect(hits(w)).toContain(50);
    d.pos = { x: w.p.pos.x, y: w.p.pos.y + 1.8, z: w.p.pos.z + 2.2 };
    d.vel = { x: 0, y: 0, z: 0 };
    expect(swing(w, 'light', d, 2)).toMatchObject({ turned: true, hit: true });
  });

  it('within 1.6 m nothing changed: 300 random layouts, flat and sloped, equal the plain reference', () => {
    const rng = new Rng(78);
    let picked = 0;
    for (const [slope, a] of [[0, 0], [15, 130], [20, 0], [28, 300], [35, 60], [45, 200]]) {
      const grade = Math.tan(rad(slope)), w = arena([], plane(grade, a)), self: Actor = w.p;
      const base = w.sim.context(look(w, w.input()), 1 / 60), los = (p: Vec3, q: Vec3) => w.sim.physics.lineOfSight(p, q);
      for (let k = 0; k < 50; k++) {
        const foes = Array.from({ length: rng.int(1, 12) }, (_, j) => {
          let to = 0, r = 0, up = 0;
          do {
            to = rng.range(-Math.PI, Math.PI);
            r = rng.range(0.8, 6);
            up = grade * r * Math.cos(to - rad(a));
          } while (Math.abs(up) > AUTO.height - 1e-6);
          return new TrainingDummy(dummy(1000 + j, { x: self.pos.x + Math.sin(to) * r, y: self.pos.y + up, z: self.pos.z + Math.cos(to) * r }));
        });
        const ctx: SimContext = { ...base, actors: [self, ...foes] };
        for (const lunge of [0, 1.2, 2.64]) {
          const pref = rng.range(-Math.PI, Math.PI), keep = rng.chance(0.3) ? rng.pick(foes) : null;
          // (a blade with no height at all: within 1.6 m it is not asked what the blow reaches)
          const want = eager(ctx, self, los, new Set(), 2.1, lunge, pref, keep), got = pickAutoTarget(ctx, self, { radius: 2.1, halfHeight: 0, lunge, skip: COMBAT.stepSkipGap }, pref, keep);
          expect(got?.id ?? null, `slope ${slope}°, layout ${k}, lunge ${lunge}`).toBe(want?.id ?? null);
          if (want) picked++;
        }
      }
    }
    expect(picked).toBeGreaterThan(300);
  });
});
