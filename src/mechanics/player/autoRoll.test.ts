// THE AUTOMATIC LANDING ROLL (user, 24 Dec: a fall from a tall height without attacking → he rolls on landing).
// The rows state the REQUIREMENT (the captain's and the lead's), not what the motor happens to do: from 5 m, never after
// an attack in the air, never instead of a move he asked for, never off, into or out of anything, and TOUCHABLE: the
// only i-frames are those of a real Shift press, which may cut the roll from 0.15 s on.
import { describe, expect, it } from 'vitest';
import type { Actor, GameEvents, HitInfo, Level, Solid } from '../../core/contract';
import { BODY_SIZE, FIXED_DT } from '../../core/contract';
import { box3, forwardFromYaw } from '../../core/math';
import { createCombatKit } from '../combat/kit';
import type { HitResultEx } from '../shared/damage';
import { throwShuriken } from '../shared/enemy';
import { FREE, type MotorDirective, type PlayerCombatModule } from '../shared/player';
import { TrainingDummy } from '../shared/testing/stubs';
import { ARCHER, MOVE } from '../shared/tuning';
import { flatLevel } from './kickkit';
import { inp, rig, type InputSpec, type Rig } from './testkit';

const R = BODY_SIZE.player.radius;
const RUN: InputSpec = { down: ['forward'] };
/** The first tick of the roll at which it may be cut (0.15 s; the landing step itself is tick 0). */
const CANCEL = 9;

type Script = InputSpec | ((i: number) => InputSpec);
const at = (s: Script, i: number): InputSpec => (typeof s === 'function' ? s(i) : s);
const speed = (r: Rig): number => Math.hypot(r.p.vel.x, r.p.vel.z);
const rolling = (r: Rig): boolean => r.p.motor.mode === 'dodge';

/** The flat range, with solids and whatever else `more` lays on it. */
const flat = (solids: Solid[] = [], more?: (l: Level) => void, combat?: PlayerCombatModule): Rig =>
  rig({ x: 0, y: 0, z: 0 }, { level: (l) => { flatLevel(solids)(l); more?.(l); }, combat });

interface From { x?: number; z?: number; yaw?: number; /** m/s along `yaw` */ v?: number; /** the floor `h` is counted from */ top?: number }
/** Puts him `h` m above the floor with the ground gone from under him: his next step is the first of the fall. */
function lift(r: Rig, h: number, o: From = {}): void {
  const b = r.p.body;
  const yaw = o.yaw ?? 0;
  const f = forwardFromYaw(yaw);
  b.pos.x = o.x ?? 0;
  b.pos.y = (o.top ?? 0) + h;
  b.pos.z = o.z ?? 0;
  b.vel.x = f.x * (o.v ?? 0);
  b.vel.y = 0;
  b.vel.z = f.z * (o.v ?? 0);
  b.yaw = yaw;
}
/** Steps until the step that lands him, and returns that step's index (the first step is 0). */
function land(r: Rig, s: Script = {}): number {
  for (let i = 0; i < 300; i++) {
    r.step(at(s, i));
    if (i > 0 && r.p.motor.grounded) return i;
  }
  throw new Error(`never landed: ${JSON.stringify(r.p.pos)} (${r.p.motor.mode})`);
}
/** Where and on which step that fall ends on open ground, so that a row can press a key on the very step of the landing. */
function flight(h: number, o: From, s: Script = {}): { step: number; z: number } {
  const r = flat();
  lift(r, h, o);
  const step = land(r, s);
  return { step, z: r.p.pos.z };
}
/** On the step he lands from 6 m at a run: the automatic roll has just begun (tick 0). */
function landed(combat?: PlayerCombatModule): Rig {
  const r = flat([], undefined, combat);
  lift(r, 6, { v: MOVE.runSpeed });
  land(r, RUN);
  expect(r.p.motor.mode).toBe('dodge');
  expect(r.p.motor.modeTime).toBe(0);
  return r;
}
/** On to just before tick `n` of the roll: the next step is tick n. */
function before(r: Rig, n: number): void {
  r.run(n - 1, RUN);
  expect(r.p.motor.mode, `still rolling before tick ${n}`).toBe('dodge');
}
/** The combat seam, showing the animation of an action for as long as `on()` says so. */
function acting(anim: 'airSwipe' | 'dropAttack' | 'throw', on: () => boolean): PlayerCombatModule {
  return {
    update: (): MotorDirective => (on() ? { ...FREE, anim: { anim, time: 0, progress: 0 } } : { ...FREE }),
    interrupt: () => {},
    hud: () => ({ shuriken: 0, shurikenMax: 0, charge: 0, prompt: null, lockOn: null }),
  };
}
const ARROW: HitInfo = { attackerId: 77, kind: 'enemyArrow', damage: 1, knockback: { x: 0, y: 0, z: 0 }, pos: { x: 0, y: 0, z: 0 }, heavy: false };
const struck = (r: Rig): HitResultEx => r.p.receiveHit({ ...ARROW, pos: { ...r.p.pos } }, r.sim.context(inp({}), FIXED_DT));

describe('the height that makes him roll', () => {
  for (const moving of [false, true]) {
    const s: InputSpec = moving ? RUN : {};
    const how = moving ? 'running' : 'standing';
    it(`a jump, ${how}: no roll`, () => {
      const r = flat();
      if (moving) r.run(30, RUN);
      let peak = 0;
      land(r, (i) => {
        peak = Math.max(peak, r.p.pos.y);
        return { down: [...(s.down ?? []), 'jump'], pressed: i === 0 ? ['jump'] : [] };
      });
      expect(peak).toBeGreaterThan(2);
      expect(peak).toBeLessThan(2.6);
      r.run(30, s);
      expect(r.events('dodge')).toHaveLength(0);
    });
    it(`a double jump at its highest, ${how}: no roll`, () => {
      const r = flat();
      if (moving) r.run(30, RUN);
      let peak = 0;
      let second = false;
      land(r, (i) => {
        peak = Math.max(peak, r.p.pos.y);
        const now = i > 5 && !second && r.p.vel.y <= 0;
        if (now) second = true;
        return { down: [...(s.down ?? []), 'jump'], pressed: i === 0 || now ? ['jump'] : [] };
      });
      expect(r.events('jump').map((e) => e.kind)).toEqual(['ground', 'double']);
      expect(peak).toBeGreaterThan(3.5);
      expect(peak).toBeLessThan(4.5);
      r.run(30, s);
      expect(r.events('dodge')).toHaveLength(0);
    });
  }
  for (const h of [4.5, 4.9]) {
    it(`${h} m, at a run: no roll`, () => {
      const r = flat();
      lift(r, h, { v: MOVE.runSpeed });
      land(r, RUN);
      expect(r.p.motor.mode).toBe('ground');
      r.run(30, RUN);
      expect(r.events('dodge')).toHaveLength(0);
    });
  }
  for (const h of [5.1, 5.5, 9]) {
    it(`${h} m, at a run: he rolls, once, touchable`, () => {
      const r = flat();
      lift(r, h, { v: MOVE.runSpeed });
      land(r, RUN);
      expect(r.p.motor.mode).toBe('dodge');
      expect(r.events('dodge')).toHaveLength(1);
      expect(r.events('dodge')[0]).toMatchObject({ id: r.p.id, air: false });
      for (let i = 0; i < 60; i++) {
        expect(r.p.motor.dodgeInvulnerable, `tick ${i}`).toBe(false);
        r.step(RUN);
      }
      expect(r.p.motor.mode).toBe('ground');
      expect(r.events('dodge')).toHaveLength(1);
    });
  }
  it('off the end of a 6 m platform, on foot: he rolls', () => {
    const r = rig({ x: 0, y: 6, z: -5 }, { level: flatLevel([{ id: 9101, box: box3(-4, 0, -10, 4, 6, 0), material: 'stone' }]) });
    expect(r.p.pos.y).toBeCloseTo(6, 1);
    expect(r.until(() => !r.p.motor.grounded, RUN, 120)).toBeGreaterThan(0);
    land(r, RUN);
    expect(r.p.pos.y).toBeLessThan(0.05);
    expect(r.p.motor.mode).toBe('dodge');
  });
  for (const [name, spec, v] of [['run', RUN, MOVE.runSpeed], ['sprint', { down: ['forward', 'sprint'] } as InputSpec, MOVE.sprintSpeed]] as const) {
    it(`he ${name}s on: no speed is lost in the roll or as it ends`, () => {
      const r = flat();
      lift(r, 6, { v });
      land(r, spec);
      expect(r.p.motor.mode).toBe('dodge');
      let slowest = Infinity;
      for (let i = 0; i < 40; i++) {
        r.step(spec);
        slowest = Math.min(slowest, speed(r));
      }
      expect(r.p.motor.mode).toBe('ground');
      expect(slowest).toBeGreaterThan(v - 0.3);
    });
  }
});

describe('where he rolls to', () => {
  it('steered: the way the keys point, not the way he was falling', () => {
    const o: From = { v: 10 };
    const { step } = flight(6, o);
    const r = flat();
    lift(r, 6, o);
    land(r, (i) => (i === step ? { down: ['forward'], yaw: 1.2 } : {}));
    const [e] = r.events('dodge');
    expect(e).toBeDefined();
    expect(e.dir.x).toBeCloseTo(forwardFromYaw(1.2).x, 2);
    expect(e.dir.z).toBeCloseTo(forwardFromYaw(1.2).z, 2);
  });
  it('moving with the keys let go: the way he travels', () => {
    const r = flat();
    lift(r, 6, { yaw: 2, v: 10 });
    r.p.body.yaw = 0; // (looking elsewhere as he leaves the edge)
    land(r);
    const [e] = r.events('dodge');
    expect(e).toBeDefined();
    expect(e.dir.x).toBeCloseTo(forwardFromYaw(2).x, 2);
    expect(e.dir.z).toBeCloseTo(forwardFromYaw(2).z, 2);
  });
  it('straight down: a short roll forward, about 1.58 m', () => {
    const r = flat();
    lift(r, 6, { yaw: 0.7 });
    land(r);
    const [e] = r.events('dodge');
    expect(e, 'a standing landing on open ground rolls').toBeDefined();
    const f = forwardFromYaw(0.7);
    expect(e.dir.x).toBeCloseTo(f.x, 2);
    expect(e.dir.z).toBeCloseTo(f.z, 2);
    r.run(60);
    expect(speed(r)).toBeLessThan(0.01);
    const went = r.p.pos.x * f.x + r.p.pos.z * f.z;
    expect(went).toBeGreaterThan(1.3);
    expect(went).toBeLessThan(1.85);
  });
});

describe('what comes before it', () => {
  for (const anim of ['airSwipe', 'dropAttack', 'throw'] as const) {
    it(`${anim} during the fall, over before he lands: no roll`, () => {
      let i = -1;
      const r = flat([], undefined, acting(anim, () => i >= 5 && i <= 10));
      lift(r, 8, { v: MOVE.runSpeed });
      const step = land(r, (n) => ((i = n), RUN));
      expect(step).toBeGreaterThan(12);
      expect(r.p.motor.mode).toBe('ground');
      i = -1;
      r.run(30, RUN);
      expect(r.events('dodge')).toHaveLength(0);
    });
  }
  it('an attack still running as he lands: no roll', () => {
    let on = true;
    const r = flat([], undefined, acting('dropAttack', () => on));
    lift(r, 8, { v: MOVE.runSpeed });
    land(r, RUN);
    on = false;
    r.run(30, RUN);
    expect(r.events('dodge')).toHaveLength(0);
  });
  it('the real sword, pressed in the air: no roll', () => {
    const r = flat([], undefined, createCombatKit().combat);
    lift(r, 8);
    const seen = new Set<string>();
    land(r, (i) => {
      seen.add(r.p.view().anim);
      return i === 6 ? { down: ['attack'], pressed: ['attack'] } : {};
    });
    expect(['airSwipe', 'dropAttack'].some((a) => seen.has(a)), [...seen].join(' ')).toBe(true);
    r.run(60);
    expect(r.events('dodge')).toHaveLength(0);
  });
  it('the attack belongs to one fall: the next one rolls again', () => {
    let on = true;
    const r = flat([], undefined, acting('airSwipe', () => on));
    lift(r, 6, { v: MOVE.runSpeed });
    land(r, RUN);
    on = false;
    r.run(10, RUN);
    expect(r.events('dodge')).toHaveLength(0);
    lift(r, 6, { v: MOVE.runSpeed });
    land(r, RUN);
    expect(r.events('dodge')).toHaveLength(1);
  });
  it('Shift on the landing step with the air dash spent: the real dodge, with its i-frames', () => {
    const dash = (i: number): InputSpec => (i === 2 ? { down: ['forward', 'dodge'], pressed: ['dodge'] } : RUN);
    const { step } = flight(12, {}, dash);
    const r = flat();
    lift(r, 12);
    land(r, (i) => (i === step ? { down: ['forward', 'dodge'], pressed: ['dodge'] } : dash(i)));
    expect(r.events('dodge').map((e) => e.air)).toEqual([true, false]);
    expect(r.p.motor.mode).toBe('dodge');
    r.run(3, RUN);
    expect(r.p.motor.dodgeInvulnerable).toBe(true);
    expect(struck(r)).toMatchObject({ applied: false, evaded: true, evadedBy: 'roll' });
  });
  it('Shift on the landing step with the air dash left: protected all the same, and no automatic roll', () => {
    const o: From = { v: MOVE.runSpeed };
    const { step } = flight(6, o, RUN);
    const r = flat();
    lift(r, 6, o);
    for (let i = 0; i < step; i++) r.step(RUN);
    expect(r.p.motor.grounded).toBe(false);
    r.step({ down: ['forward', 'dodge'], pressed: ['dodge'] });
    r.run(3, RUN);
    expect(r.p.motor.dodgeInvulnerable).toBe(true);
    expect(struck(r)).toMatchObject({ applied: false, evaded: true });
    r.run(60, RUN);
    expect(r.events('dodge')).toHaveLength(1);
  });
  it('Space pressed just before he lands (the double jump spent): he jumps', () => {
    const twice = (i: number): InputSpec => (i === 10 ? { down: ['forward', 'jump'], pressed: ['jump'] } : RUN);
    const o: From = { v: MOVE.runSpeed };
    const { step } = flight(8, o, twice);
    const r = flat();
    lift(r, 8, o);
    land(r, (i) => (i === step - 2 ? { down: ['forward', 'jump'], pressed: ['jump'] } : twice(i)));
    r.run(2, RUN);
    expect(r.events('jump').map((e) => e.kind)).toEqual(['double', 'ground']);
    expect(r.p.motor.mode).toBe('air');
    expect(r.events('dodge')).toHaveLength(0);
  });
  it('C pressed just before he lands: he slides', () => {
    const o: From = { v: MOVE.runSpeed };
    const { step } = flight(6, o, RUN);
    const r = flat();
    lift(r, 6, o);
    land(r, (i) => (i < step - 2 ? RUN : { down: ['forward', 'sneak'], pressed: i === step - 2 ? ['sneak'] : [] }));
    expect(r.p.motor.mode).toBe('slide');
    expect(r.events('dodge')).toHaveLength(0);
  });
});

describe("the lead's row 1: he is never locked into a blow he was warned of (cut from 0.15 s)", () => {
  const SHIFT: InputSpec = { down: ['forward', 'dodge'], pressed: ['dodge'] };
  /** His i-frames over the 28 steps from the press on. */
  const frames = (r: Rig): boolean[] => {
    const out: boolean[] = [];
    for (let i = 0; i < 28; i++) {
      r.step(i === 0 ? SHIFT : RUN);
      out.push(r.p.motor.dodgeInvulnerable);
    }
    return out;
  };
  it('Shift before 0.15 s does not cut the roll, and gives no protection', () => {
    const r = landed();
    before(r, CANCEL - 1);
    r.step(SHIFT);
    expect(r.events('dodge')).toHaveLength(1);
    expect(r.p.motor.dodgeInvulnerable).toBe(false);
  });
  for (const n of [CANCEL, 14, 19]) {
    it(`Shift at ${(n / 60).toFixed(2)} s: a whole dodge, its i-frames those of one from a run`, () => {
      const plain = flat();
      plain.run(30, RUN);
      const want = frames(plain);
      expect(want.filter(Boolean).length).toBeGreaterThan(14); // (0.03 … 0.3 s)
      const r = landed();
      before(r, n);
      expect(frames(r)).toEqual(want);
      expect(r.events('dodge')).toHaveLength(2);
    });
    it(`Shift at ${(n / 60).toFixed(2)} s: a blow warned of before he landed passes, early or late in the dodge`, () => {
      for (const after of [2, 9, 16]) {
        const r = landed();
        before(r, n);
        r.step(SHIFT);
        r.run(after, RUN);
        expect(struck(r), `${after} steps after the press`).toMatchObject({ applied: false, evaded: true, evadedBy: 'roll' });
        expect(r.p.hp()).toBe(r.p.maxHp());
      }
    });
  }
  it('Space at 0.15 s: he jumps', () => {
    const r = landed();
    before(r, CANCEL);
    r.step({ down: ['forward', 'jump'], pressed: ['jump'] });
    expect(r.p.motor.mode).toBe('air');
    expect(r.events('jump').map((e) => e.kind)).toEqual(['ground']);
  });
  it('Space a little earlier is kept, and he jumps at 0.15 s', () => {
    const r = landed();
    before(r, 4);
    r.step({ down: ['forward', 'jump'], pressed: ['jump'] });
    while (r.p.motor.modeTime < (CANCEL - 1) / 60 - 1e-6) {
      expect(rolling(r)).toBe(true);
      r.step({ down: ['forward', 'jump'] });
    }
    expect(r.events('jump')).toHaveLength(0);
    r.step({ down: ['forward', 'jump'] });
    expect(r.events('jump')).toHaveLength(1);
  });
  for (const key of ['attack', 'throw'] as const) {
    it(`${key} at 0.15 s ends the roll; a step earlier it does not`, () => {
      const early = landed();
      before(early, CANCEL - 1);
      early.step({ down: ['forward', key], pressed: [key] });
      expect(early.p.motor.mode).toBe('dodge');
      const r = landed();
      before(r, CANCEL);
      r.step({ down: ['forward', key], pressed: [key] });
      expect(r.p.motor.mode).toBe('ground');
    });
  }
  it('the real sword at 0.15 s: the stroke comes', () => {
    const r = landed(createCombatKit().combat);
    before(r, CANCEL);
    r.step({ down: ['forward', 'attack'], pressed: ['attack'] });
    expect(r.p.motor.mode).toBe('ground');
    r.run(30, RUN);
    expect(r.events('swipe').length).toBeGreaterThan(0);
  });
});

describe("the lead's row 2: small places, straight down from 6 m, 20 of 20", () => {
  const TOP = 4;
  const GOLDEN = (Math.sqrt(5) - 1) / 2;
  for (const [name, hx, hz, dx, dz] of [
    ['a ledge 0.8 m deep', 3, 0.4, 2.2, 0.25],
    ['a roof of 3 x 3 m', 1.5, 1.5, 1.1, 1.1],
  ] as const) {
    it(`${name}: he is still on it`, () => {
      const r = flat([{ id: 9201, box: box3(-hx, 0, -hz, hx, TOP, hz), material: 'roof' }]);
      const off: string[] = [];
      for (let k = 0; k < 20; k++) {
        const x = (((k * GOLDEN) % 1) * 2 - 1) * dx;
        const z = ((k / 19) * 2 - 1) * dz;
        const yaw = (k * Math.PI) / 10 + 0.05 * k; // (all round, along the ledge too)
        lift(r, 6, { x, z, yaw, top: TOP });
        land(r);
        let low = r.p.pos.y;
        for (let i = 0; i < 60; i++) {
          r.step();
          low = Math.min(low, r.p.pos.y);
        }
        const p = r.p.pos;
        const on = r.p.motor.grounded && low > TOP - 0.05 && Math.abs(p.x) <= hx && Math.abs(p.z) <= hz;
        if (!on) off.push(`#${k} from ${x.toFixed(2)}, ${z.toFixed(2)} yaw ${yaw.toFixed(2)} to ${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)}`);
      }
      expect(off).toEqual([]);
    });
  }
});

describe("the lead's row 3: beside a burning ring", () => {
  const RADIUS = 3;
  const OWNER = 501;
  const ring = (r: Rig, z: number): void => {
    const tell: GameEvents['groundTell'] = { ownerId: OWNER, kind: 'fireRing', a: { x: 0, y: 0, z }, radius: RADIUS, halfWidth: 0.8, duration: 3, tellId: 1 };
    r.sim.events.emit('groundTell', tell);
  };
  const away = (r: Rig, z: number): number => Math.hypot(r.p.pos.x, r.p.pos.z - z);
  const o: From = { v: 10 };
  it('straight down, facing it: he stays out', () => {
    for (const gap of [0.6, 1, 1.5]) {
      const r = flat();
      const z = RADIUS + gap;
      ring(r, z);
      lift(r, 6);
      land(r);
      for (let i = 0; i < 60; i++) {
        r.step();
        expect(away(r, z), `gap ${gap}, step ${i}`).toBeGreaterThan(RADIUS + R);
      }
    }
  });
  it('travelling toward it: the roll is shortened or left out, and he comes to rest outside', () => {
    const { z: spot } = flight(6, o);
    for (const gap of [0.8, 1.2, 2, 3]) {
      const r = flat();
      const z = spot + RADIUS + gap;
      ring(r, z);
      lift(r, 6, o);
      land(r);
      for (let i = 0; i < 60; i++) {
        r.step();
        expect(away(r, z), `gap ${gap}, step ${i}`).toBeGreaterThan(RADIUS + R);
      }
      if (gap === 0.8) expect(r.events('dodge')).toHaveLength(0);
      if (gap === 3) expect(r.events('dodge')).toHaveLength(1);
    }
  });
  it('steering toward it: the roll itself never carries him in', () => {
    const from: From = { v: MOVE.runSpeed };
    const { z: spot } = flight(6, from, RUN);
    for (const gap of [0.8, 1.2, 2, 3]) {
      const r = flat();
      const z = spot + RADIUS + gap;
      ring(r, z);
      lift(r, 6, from);
      land(r, RUN);
      while (rolling(r)) {
        expect(away(r, z), `gap ${gap}`).toBeGreaterThan(RADIUS + R);
        r.step(RUN);
      }
    }
  });
  it('a ring called off or burnt out no longer stops him', () => {
    const { z: spot } = flight(6, o);
    for (const end of ['groundTellCancel', 'groundTellEnd'] as const) {
      const r = flat();
      const z = spot + RADIUS + 0.8;
      ring(r, z);
      r.sim.events.emit(end, { ownerId: OWNER, tellId: 1 });
      lift(r, 6, o);
      land(r);
      expect(r.events('dodge'), end).toHaveLength(1);
      r.run(60);
      expect(away(r, z), `${end}: that roll does cross the edge`).toBeLessThan(RADIUS);
    }
  });
  it('a ring behind him does not stop him', () => {
    const { z: spot } = flight(6, o);
    const r = flat();
    ring(r, spot - RADIUS - 0.8);
    lift(r, 6, o);
    land(r);
    expect(r.events('dodge')).toHaveLength(1);
  });
});

describe("the lead's row 4: the roll is touchable", () => {
  it('an arrow on any tick of it counts as on a running man', () => {
    const man = flat();
    man.run(30, RUN);
    const want = struck(man);
    expect(want).toEqual({ applied: true, damage: 1, killed: false });
    for (const n of [0, 1, 3, 6, 9, 12, 16, 19]) {
      const r = landed();
      r.run(n, RUN);
      expect(rolling(r), `tick ${n}`).toBe(true);
      expect(r.p.motor.dodgeInvulnerable, `tick ${n}`).toBe(false);
      expect(struck(r), `tick ${n}`).toEqual(want);
      expect(r.p.hp()).toBe(r.p.maxHp() - 1);
      expect(r.p.motor.mode).toBe('hurt');
      expect(r.events('perfectDodge')).toHaveLength(0);
    }
  });
  it('an arrow in flight, shot at him as he lands, takes a heart', () => {
    const r = landed();
    const p = r.p.pos;
    throwShuriken(r.sim.context(inp({}), FIXED_DT), createCombatKit().shuriken, {
      kind: 'arrow',
      radius: ARCHER.arrowRadius,
      ownerId: 900,
      faction: 'enemy',
      pos: { x: p.x, y: 0.6, z: p.z + 6 },
      vel: { x: 0, y: 0, z: -ARCHER.arrowSpeed },
      damage: ARCHER.arrowDamage,
      hitKind: 'enemyArrow',
      gravity: 0,
      life: ARCHER.arrowLife,
    });
    let hitWhile = '';
    for (let i = 0; i < 20 && !hitWhile; i++) {
      const mode = r.p.motor.mode;
      r.step(RUN);
      if (r.p.hp() < r.p.maxHp()) hitWhile = mode;
    }
    expect(hitWhile).toBe('dodge');
    expect(r.p.hp()).toBe(r.p.maxHp() - 1);
  });
});

describe('what he never rolls into, over or out of', () => {
  const o: From = { v: 10 };
  /** Everything begins at the plane z = `face`, straight ahead of where he lands. */
  const ahead: [string, number, (face: number) => Rig][] = [
    ['the edge of a drop', 3, (face) => flat([{ id: 9301, box: box3(-6, 0, -6, 6, 3, face), material: 'stone' }])],
    ['a wall', 0, (face) => flat([{ id: 9302, box: box3(-6, 0, face, 6, 3, face + 1), material: 'stone' }])],
    ['a deepWater zone', 0, (face) => flat([], (l) => l.zones.push({ id: 9303, kind: 'deepWater', box: box3(-6, -1, face, 6, 3, face + 6) }))],
    ['a kill volume', 0, (face) => flat([], (l) => l.zones.push({ id: 9304, kind: 'killVolume', box: box3(-6, -1, face, 6, 3, face + 6) }))],
    ['a river a metre deep', 0, (face) => flat([], (l) => l.rivers.push({ points: [{ x: -40, y: face + 3 }, { x: 40, y: face + 3 }], widths: [6, 6], surfaceY: [1, 1], flow: 0 }))],
    ["the border of a battle's ground", 0, (face) => flat([], (l) => (l.battles = [{ groupId: 1, gap: 0.4, ground: [box3(-10, -1, -10, 10, 5, face)] }]))],
  ];
  for (const [name, top, make] of ahead) {
    it(`${name}: the roll is shortened or left out`, () => {
      const { z: spot } = flight(6, o);
      for (const gap of [0.9, 1.4, 1.9, 2.6]) {
        const face = spot + gap;
        const r = make(face);
        lift(r, 6, { ...o, top });
        land(r);
        expect(r.p.pos.z).toBeCloseTo(spot, 3);
        for (let i = 0; i < 60; i++) {
          // (his whole body on this side of it while he rolls; his feet for as long as nobody steers him on)
          if (rolling(r)) expect(r.p.pos.z + R, `gap ${gap}, step ${i}`).toBeLessThan(face + 0.02);
          expect(r.p.pos.z, `gap ${gap}, step ${i}`).toBeLessThan(face);
          r.step();
        }
        expect(r.p.motor.grounded).toBe(true);
        expect(r.p.pos.y).toBeCloseTo(top, 1);
        expect(r.p.hazardReturns).toBe(0);
        expect(r.p.hp()).toBe(r.p.maxHp());
        if (gap === 0.9) expect(r.events('dodge'), 'no room: he lands standing').toHaveLength(0);
        if (gap === 2.6) expect(r.events('dodge'), 'room for a roll').toHaveLength(1);
      }
    });
  }
  it('steering at the edge of a drop: the roll itself stays on top', () => {
    const from: From = { v: MOVE.runSpeed };
    const { z: spot } = flight(6, from, RUN);
    for (const gap of [0.9, 1.4, 1.9, 2.6]) {
      const r = flat([{ id: 9305, box: box3(-6, 0, -6, 6, 3, spot + gap), material: 'stone' }]);
      lift(r, 6, { ...from, top: 3 });
      land(r, RUN);
      expect(r.p.pos.y).toBeCloseTo(3, 1);
      while (rolling(r)) {
        expect(r.p.motor.grounded, `gap ${gap}`).toBe(true);
        expect(r.p.pos.z, `gap ${gap}`).toBeLessThan(spot + gap);
        r.step(RUN);
      }
    }
  });
  it('a living enemy: he stops short of it; a dead one is nothing', () => {
    const { z: spot } = flight(6, o);
    for (const [gap, alive] of [[1.2, true], [2.4, true], [1.2, false]] as const) {
      const r = flat();
      const foe = new TrainingDummy({ id: 9401, pos: { x: 0, y: 0.001, z: spot + gap }, hp: 5 });
      r.sim.add(foe as unknown as Actor);
      r.run(2);
      if (!alive) foe.receiveHit({ ...ARROW, attackerId: r.p.id, kind: 'swipe', damage: 99 }, r.sim.context(inp({}), FIXED_DT));
      expect(foe.alive()).toBe(alive);
      lift(r, 6, o);
      land(r);
      if (!alive || gap > 2) expect(r.events('dodge'), `gap ${gap}, alive ${alive}`).toHaveLength(1);
      else expect(r.events('dodge')).toHaveLength(0);
      while (alive && rolling(r)) {
        expect(Math.hypot(r.p.pos.x - foe.pos.x, r.p.pos.z - foe.pos.z), `gap ${gap}`).toBeGreaterThan(2 * R);
        r.step();
      }
    }
  });
});
