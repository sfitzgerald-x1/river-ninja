// LOOK FIRST (measurement trial, ?lookfirst=…, off by default): an unlocked sword attack goes at a reachable enemy near the
// middle of the look before a closer one outside it. Off: AUTO TARGET exactly as it was. Real Player and kit.
import { afterEach, describe, expect, it } from 'vitest';
import type { Action, Actor, InputState, Level, SimContext } from '../../core/contract';
import { box3, Rng, type Vec3 } from '../../core/math';
import { createPlayer } from '../player';
import type { PlayerOptions } from '../shared/player';
import { chestOf } from '../shared/targeting';
import { TrainingDummy } from '../shared/testing/stubs';
import { COMBAT } from '../shared/tuning';
import { AUTO, applyLookFirstParam, offYaw, pickAutoTarget, type Blow } from './autoTarget';
import { AT, dummy, makeArena, stepAt, useDepth } from './testing';

const real = (o: PlayerOptions) => createPlayer(o);
type Arena = ReturnType<typeof makeArena>;
const ALL_ON = { whiffCost: true, rhythm: true, riposte: true, footPlant: true, throwAuto: true };
const HOME = AT(-20, 0);
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;
/** What the first light swipe can do. */
const LIGHT: Blow = { radius: COMBAT.swipes[0].radius, halfHeight: COMBAT.swipes[0].halfHeight, lunge: COMBAT.swipeLungeMax[0], skip: COMBAT.stepSkipGap };
const lookFirst = (angle: number | null) => {
  AUTO.lookFirst = angle !== null;
  AUTO.lookAngle = angle === null ? COMBAT.lookFirstAngle : rad(angle);
};
/** The game's camera: behind him, looking along `yaw`. */
const look = (w: Arena, i: InputState, yaw = 0): InputState => {
  w.setCamera(yaw);
  const c = chestOf(w.p);
  i.cameraYaw = yaw;
  i.aimDir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
  i.cameraPos = { x: c.x - Math.sin(yaw) * 4.5, y: c.y + 0.6, z: c.z - Math.cos(yaw) * 4.5 };
  return i;
};
/** `r` m from HOME at `a`° (0° = ahead of the camera). */
const around = (a: number, r: number): Vec3 => AT(HOME.x + Math.sin(rad(a)) * r, HOME.z + Math.cos(rad(a)) * r);
const foe = (id: number, at: Vec3) => dummy(id, at, { hp: 999, awareness: 'alert' });
/** An arena with enemies 50, 51, … at angle / distance round him. */
const arena = (at: [number, number][], level?: (l: Level) => void) => {
  const w = makeArena(real, HOME, 0, at.map(([a, r], k) => foe(50 + k, around(a, r))), level);
  w.settle();
  w.clear();
  return w;
};
const press = (w: Arena, button: 'attack' | 'heavy' = 'attack', held: Action[] = [], yaw = 0, wait = 0.6) => {
  w.step(look(w, w.input(held, [button]), yaw));
  for (let k = 0; k < stepAt(wait); k++) w.step(look(w, w.input(held), yaw));
};
const hits = (w: Arena) => w.events('hit').map((e) => (e as { targetId: number }).targetId);
const turns = (w: Arena) => w.log.filter((e) => (e[0] as string) === 'attackTurn').map((e) => (e[1] as { targetId: number }).targetId);
/** Where the first swing went (° off +z). */
const swung = (w: Arena) => { const d = w.events('swipe')[0].dir as Vec3; return deg(Math.atan2(d.x, d.z)); };
const context = (w: Arena): SimContext => w.sim.context(look(w, w.input()), 1 / 60);

afterEach(() => {
  AUTO.on = true;
  AUTO.lookFirst = false;
  AUTO.lookAngle = COMBAT.lookFirstAngle;
});

/** The captain's row: he dodges past an enemy, the camera still faces away, then one click. */
const past = (held: Action[], button: 'attack' | 'heavy') => {
  const w = arena([]);
  w.sim.add(new TrainingDummy(foe(50, AT(-20.9, 1.5))));
  w.step(look(w, w.input(['forward'], ['dodge'])));
  for (let k = 0; k < stepAt(0.46); k++) w.step(look(w, w.input(held)));
  expect(w.p.pos.z).toBeGreaterThan(3); // (past him, and he is behind the look)
  w.clear();
  press(w, button, held);
  return w;
};
const STICKS: Action[][] = [[], ['forward'], ['left'], ['back']];

describe('LOOK FIRST off (the default): AUTO TARGET as it was', () => {
  useDepth(ALL_ON);
  it('is off by default', () => {
    expect(AUTO.lookFirst).toBe(false);
    expect(AUTO.lookAngle).toBe(COMBAT.lookFirstAngle);
  });
  it('the closest beats one straight ahead who is more than AUTO.tie farther', () => {
    const w = arena([[0, 3.3], [180, 2]]);
    press(w);
    expect(hits(w)[0]).toBe(51);
  });
  it('the captain\'s row: hit', () => {
    for (const button of ['attack', 'heavy'] as const)
      for (const held of STICKS) expect(hits(past(held, button)), `${button} ${held}`).toContain(50);
  });
  it('300 random layouts: the plain rule, whatever the look is, and not one sight line more for it', () => {
    const w = arena([]), self: Actor = w.p, base = context(w), ph = w.sim.physics, rng = new Rng(41);
    const half = (a: Actor) => { const b = a.bounds(); return (b.max.x - b.min.x) / 2; };
    const sight = ph.lineOfSight.bind(ph);
    let calls = 0, picked = 0, time = base.time;
    ph.lineOfSight = (a, b) => { calls++; return sight(a, b); };
    const footing = (a: Actor, flat: number, step: number) => {
      if (step <= 0) return true;
      const fx = (a.pos.x - self.pos.x) / flat, fz = (a.pos.z - self.pos.z) / flat, rise = (a.pos.y - self.pos.y) / flat;
      for (let d = Math.min(AUTO.probe, step); ; d = Math.min(step, d + AUTO.probe)) {
        const line = self.pos.y + rise * d;
        if (line - ph.groundHeight(self.pos.x + fx * d, self.pos.z + fz * d, Math.max(line, self.pos.y) + 0.5).y > AUTO.hole) return false;
        if (d >= step - 1e-6) return true;
      }
    };
    /** Everyone is tested, then the choice is made. */
    const plain = (foes: Actor[], pref: number, keep: Actor | null): Actor | null => {
      const ok = foes
        .map((a) => { const flat = Math.hypot(a.pos.x - self.pos.x, a.pos.z - self.pos.z); return { a, flat, gap: flat - half(a) }; })
        .filter((n) => n.gap <= LIGHT.radius + LIGHT.lunge - AUTO.margin + 1e-9)
        .filter((n) => sight(chestOf(self), chestOf(n.a)) && footing(n.a, n.flat, Math.min(LIGHT.lunge, Math.max(0, n.gap - half(self) - COMBAT.strikeDistance))))
        .sort((p, q) => p.gap - q.gap || p.a.id - q.a.id);
      if (keep && ok.some((n) => n.a === keep)) return keep;
      let best: Actor | null = null, bestOff = Infinity;
      for (const n of ok) {
        const off = offYaw(self.pos, n.a.pos, pref);
        if (n.gap <= ok[0].gap + AUTO.tie && off < bestOff - 1e-9) { bestOff = off; best = n.a; }
      }
      return best;
    };
    for (let k = 0; k < 300; k++) {
      const foes = Array.from({ length: rng.int(1, 10) }, (_, j) => {
        const at = around(rng.range(-180, 180), rng.range(0.8, 5));
        return new TrainingDummy(dummy(1000 + j, { ...at, y: self.pos.y }));
      });
      const pref = rng.range(-Math.PI, Math.PI), keep = rng.chance(0.3) ? rng.pick(foes) : null;
      // (each pick at an instant of its own: nothing is remembered from the one before)
      const ask = (lookYaw?: number) => {
        calls = 0;
        const got = pickAutoTarget({ ...base, time: ++time, actors: [self, ...foes] }, self, LIGHT, pref, keep, lookYaw);
        return { id: got?.id ?? null, calls };
      };
      const got = ask(rng.range(-Math.PI, Math.PI));
      expect(got.id, `layout ${k}`).toBe(plain(foes, pref, keep)?.id ?? null);
      expect(ask(), `layout ${k}`).toEqual(got);
      if (got.id !== null) picked++;
    }
    expect(picked).toBeGreaterThan(150);
  });
});

describe('LOOK FIRST on: the one he looks at, though another is closer', () => {
  useDepth(ALL_ON);
  for (const angle of [15, 20])
    for (const heavyAt of [60, 180])
      it(`${angle}°, the heavy 2 m away at ${heavyAt}°: the red 3.3 m straight ahead is hit; at 18° off only with 20°`, () => {
        lookFirst(angle);
        const ahead = arena([[0, 3.3], [heavyAt, 2]]);
        press(ahead);
        expect(Math.abs(swung(ahead))).toBeLessThan(0.5);
        expect(hits(ahead)).toContain(50);
        const beside = arena([[18, 3.3], [heavyAt, 2]]);
        press(beside);
        const red = angle === 20;
        expect(Math.abs(Math.sin(rad(swung(beside) - (red ? 18 : heavyAt)) / 2))).toBeLessThan(0.005);
        expect(hits(beside)).toContain(red ? 50 : 51);
        if (!red) expect(hits(beside)).not.toContain(50);
      });
  it('the stick held sideways changes nothing: the look decides, not the stick', () => {
    for (const angle of [15, 20]) {
      lookFirst(angle);
      const far = arena([[0, 3.3], [90, 2]]);
      expect(pickAutoTarget(context(far), far.p, LIGHT, rad(90), null, 0)?.id).toBe(50);
      expect(pickAutoTarget(context(far), far.p, LIGHT, rad(90), null)?.id).toBe(51); // (no look given: the stick's way)
      // (played: the wide arc steps aside, not forward, so the red stands where its blade reaches)
      const w = arena([[0, 2.3], [180, 1.6]]);
      press(w, 'attack', ['left']);
      expect(Math.abs(swung(w))).toBeLessThan(0.5);
      expect(hits(w)).toContain(50);
      expect(hits(w)).not.toContain(51);
    }
  });
});

describe('LOOK FIRST on: after a dodge, the view facing away', () => {
  useDepth(ALL_ON);
  for (const button of ['attack', 'heavy'] as const)
    for (const held of STICKS)
      it(`${button}, stick ${held.join('') || 'neutral'}: the same enemy behind the camera as with it off`, () => {
        const before = past(held, button);
        for (const angle of [15, 20]) {
          lookFirst(angle);
          const w = past(held, button);
          expect(hits(w)).toContain(50);
          expect(hits(w)).toEqual(hits(before));
          expect(turns(w)[0]).toBe(50);
          expect(turns(w)).toEqual(turns(before));
          expect(swung(w)).toBe(swung(before));
        }
      });
});

describe('LOOK FIRST on: two near the middle', () => {
  useDepth(ALL_ON);
  /** Whom the running combo is at. */
  const target = (w: Arena) => (w.kit.combat as unknown as { comboTarget: Actor | null }).comboTarget?.id;
  it('the one nearer the centre, and the combo stays on him', () => {
    for (const angle of [15, 20]) {
      lookFirst(angle);
      const w = arena([[3, 3.3], [-12, 2.2]]);
      press(w, 'attack', [], 0, 0.18);
      expect(Math.abs(swung(w) - 3)).toBeLessThan(0.5);
      expect(target(w)).toBe(50);
      for (let k = 0; k < 2; k++) {
        press(w, 'attack', [], 0, 0.25);
        expect(target(w)).toBe(50);
      }
      expect(w.events('swipe').length).toBeGreaterThan(1);
    }
  });
  it('the running combo\'s target outranks the look; a fresh swing picks the same one every time, in any order of the actors', () => {
    lookFirst(15);
    const w = arena([[5, 3.2], [-5.5, 2.4], [180, 1.8]]), ctx = context(w);
    expect(pickAutoTarget(ctx, w.p, LIGHT, 0, w.ds[2], 0)?.id).toBe(52);
    expect(pickAutoTarget(ctx, w.p, LIGHT, 0, w.ds[1], 0)?.id).toBe(51);
    for (let k = 0; k < 6; k++) {
      const actors = k % 2 ? [...ctx.actors].reverse() : ctx.actors;
      expect(pickAutoTarget({ ...ctx, time: ctx.time + k, actors }, w.p, LIGHT, 0, null, 0)?.id).toBe(50);
    }
  });
  it('one right behind the other in the view: the nearer', () => {
    for (const a of [0, 7, -11]) {
      lookFirst(15);
      const w = arena([[a, 3.3], [a, 1.9]]);
      expect(pickAutoTarget(context(w), w.p, LIGHT, 0, null, 0)?.id, `${a}°`).toBe(51);
      press(w);
      expect(hits(w)[0], `${a}°`).toBe(51);
    }
  });
});

describe('LOOK FIRST on: the rules stay', () => {
  useDepth(ALL_ON);
  const vanish = (d: TrainingDummy) => {
    const view = d.view.bind(d);
    d.view = () => ({ ...view(), presence: 0 });
  };
  const wall = (l: Level) => void l.solids.push({ id: 9001, box: box3(-22, 0, 1.1, -18, 4, 1.4), material: 'stone' });
  const REFUSED: [string, number, ((d: TrainingDummy) => void) | null, ((l: Level) => void)?][] = [
    ['out of reach', 5, null],
    ['behind a wall', 2.4, null, wall],
    ['a phantom hidden in ambush', 2.2, (d) => void Object.assign(d, { ambushPhase: () => 'hidden' })],
    ['an unaware white lying in wait', 2.4, (d) => void Object.assign(d, { ambush: { at: HOME, radius: 9 }, awareness: () => 'unaware' })],
    ['vanished', 2.2, vanish],
    ['untargetable', 2.2, (d) => void Object.assign(d, { untargetableNow: () => true })],
  ];
  for (const [name, r, change, level] of REFUSED)
    it(`${name}, in the middle of the look: left alone; the closest reachable one as before`, () => {
      for (const angle of [15, 20]) {
        lookFirst(angle);
        const w = arena([[8, r], [180, 2.8]], level);
        change?.(w.ds[0]);
        press(w);
        expect(Math.abs(Math.abs(swung(w)) - 180)).toBeLessThan(0.5);
        expect(hits(w)).toContain(51);
        expect(hits(w)).not.toContain(50);
        expect(turns(w)).toEqual([51]);
        // (nobody else there: the swing goes along the look, not at him)
        const alone = arena([[8, r]], level);
        change?.(alone.ds[0]);
        press(alone);
        expect(Math.abs(swung(alone))).toBeLessThan(0.1);
        expect(turns(alone)).toHaveLength(0);
      }
    });
  it('the manual lock wins over one straight ahead in the look', () => {
    lookFirst(20);
    const w = arena([[0, 3.2]]);
    w.step(look(w, w.input([], ['lock'])));
    expect(w.kit.combat.lock.target?.id).toBe(50);
    w.sim.add(new TrainingDummy(foe(60, around(100, 2))));
    w.clear();
    press(w, 'attack', [], rad(100));
    expect(Math.abs(swung(w))).toBeLessThan(0.5);
    expect(hits(w)).toContain(50);
    expect(turns(w)).toHaveLength(0);
  });
});

describe('LOOK FIRST: ?lookfirst=…', () => {
  it('off: absent, empty, 0, false, off and anything it does not know — also after it was on', () => {
    for (const raw of [null, '', '0', 'false', 'off', 'bad', '-5', '91', 'Infinity', 'NaN']) {
      lookFirst(20);
      applyLookFirstParam(raw);
      expect(AUTO.lookFirst, `${raw}`).toBe(false);
      expect(AUTO.lookAngle, `${raw}`).toBe(COMBAT.lookFirstAngle);
    }
  });
  it('1, true, on: the tuned angle; a number: that many degrees', () => {
    for (const [raw, angle] of [['1', COMBAT.lookFirstAngle], ['true', COMBAT.lookFirstAngle], ['on', COMBAT.lookFirstAngle], ['15', rad(15)], ['20', rad(20)], ['90', rad(90)]] as [string, number][]) {
      lookFirst(null);
      applyLookFirstParam(raw);
      expect(AUTO.lookFirst, raw).toBe(true);
      expect(AUTO.lookAngle, raw).toBeCloseTo(angle, 12);
    }
  });
});
