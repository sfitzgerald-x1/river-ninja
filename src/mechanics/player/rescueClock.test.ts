// THE RESCUE CLOCK: a body HELD IN THE AIR is freed within 2.0 s of first being held, whatever it does meanwhile (it creeps,
// jitters) and whatever he presses, attacks included — one that touches ground for a tick now and then only where he cannot
// walk away in any direction; ordinary play never triggers it.
import { describe, expect, it } from 'vitest';
import type { Action, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, type Vec3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { createCombatKit } from '../combat';
import { FREE, type MotorDirective, type PlayerCombatModule } from '../shared/player';
import { UNSTUCK_OPEN_MAX } from './enclosure';
import { inp, rig, type InputSpec, type Rig } from './testkit';

const S = (id: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Solid =>
  ({ id, box: box3(x0, y0, z0, x1, y1, z1), material: 'stone' }) as Solid;
const lv = (solids: Solid[], extra: (l: Level) => void = () => {}) => (l: Level) => {
  l.terrain = terrainFromFn(-60, -60, 2, 61, 61, () => 0);
  l.rivers = [];
  l.zones = [];
  l.solids = solids;
  l.checkpoints = [];
  l.spawns.enemies = [];
  l.forts = [];
  l.decor = [];
  extra(l);
};
const STICK = [{ x: 0, y: 1 }, { x: 1, y: 0 }, { x: 0, y: -1 }, { x: -1, y: 0 }];
/** One press of `a` on every `every`-th step, the key down for `len` steps. */
const tap = (a: Action, k: number, every: number, len = 1): InputSpec => ({ down: k % every < len ? [a] : [], pressed: k % every === 0 ? [a] : [] });

/** Put the body at `at`, in the air, still (or falling at `vy`). */
function hold(r: Rig, at: Vec3, vy = 0): void {
  const m = r.p.body;
  Object.assign(m.pos, at);
  Object.assign(m.vel, { x: 0, y: vy, z: 0 });
  m.grounded = false;
  m.mode = 'air';
}

/** Where the pin holds him on step k: an offset (m) from the spot, his height over the floor, the speed he falls at. */
type Pin = (k: number) => { x?: number; y?: number; z?: number; vy?: number };
/**
 * He runs a few metres (his trail), stops, and is lifted off the floor and PINNED: put back before every step for 4 s, or until
 * he is returned; then 3 s without the pin. `seen` is each held step as the net samples it: how far from the spot, on the ground?
 */
function pinned(r: Rig, pin: Pin, input: (k: number) => InputSpec = () => ({}), start: () => void = () => {}) {
  r.run(60, { down: ['forward'] });
  r.run(20);
  const at = { x: r.p.pos.x, y: 1.5, z: r.p.pos.z }, y0 = pin(0).y ?? 1.5, hp0 = r.p.health.hp;
  expect(r.p.unstuckReturns, 'not returned before he is held').toBe(0);
  start();
  const seen: { off: number; g: boolean }[] = [];
  let back = -1;
  for (let k = 0; k < 240 && back < 0; k++) {
    const o = pin(k);
    hold(r, { x: at.x + (o.x ?? 0), y: o.y ?? at.y, z: at.z + (o.z ?? 0) }, o.vy);
    r.step(input(k));
    if (r.p.unstuckReturns > 0) back = (k + 1) * FIXED_DT;
    else seen.push({ off: Math.hypot(r.p.pos.x - at.x, r.p.pos.y - y0, r.p.pos.z - at.z), g: r.p.body.grounded });
  }
  r.run(180);
  return { back, seen, hp0, r };
}
/** Really held for the 2 s in question (off the ground but for `touches` ticks, within 0.5 m of one place), then returned once by `by`, unhurt. */
function expectFreed(q: ReturnType<typeof pinned>, by: number, touches = 0): void {
  expect(q.seen.length, 'held for (nearly) 2 s').toBeGreaterThanOrEqual(118);
  const w = q.seen.slice(0, 120);
  expect(w.filter((s) => s.g).length, 'ticks on the ground while held').toBe(touches);
  expect(Math.max(...w.map((s) => s.off)), 'within 0.5 m of one place').toBeLessThanOrEqual(0.5);
  expect(q.back, 'returned').toBeGreaterThan(0);
  expect(q.back, 'in time').toBeLessThanOrEqual(by + 1e-6);
  expect(q.r.p.unstuckReturns, 'once').toBe(1);
  expect(q.r.p.health.hp, 'no damage').toBe(q.hp0);
}

describe('held in the air: returned within 2.0 s of first being held', () => {
  // (0.15 m/s covers the first test's 0.3 m in exactly its 2 s, a tie; at 0.2 m/s its window restarts for ever)
  for (const v of [0.15, 0.2]) it(`1. pinned with a creep of ${v} m/s: by 2.1 s`, () => {
    expectFreed(pinned(rig({ x: 0, y: 0, z: 0 }, { level: lv([]) }), (k) => ({ x: v * k * FIXED_DT })), 2.1);
  });

  // The slide alone covers 0.22 m, less than the first test's 0.3 m. With 10 steps at full speed before it, it covers 0.32 m
  // and leaves that test's window only when he has all but stopped: that window's 2 s then begin again.
  for (const lead of [0, 10]) it(`2. pinned after a slow slide that dies out (0.6 m/s${lead ? ` for ${lead} steps, then` : ','} halving every 0.25 s), then jittering 1 cm a step: by 2.1 s after his speed fell under 0.1 m/s`, () => {
    const V = 0.6, HALF = 0.25, L = lead * FIXED_DT, slow = L + HALF * Math.log2(V / 0.1);
    const slid = (t: number) => V * Math.min(t, L) + ((V * HALF) / Math.LN2) * (1 - 2 ** (-Math.max(0, t - L) / HALF));
    const pin: Pin = (k) => ({ x: slid(k * FIXED_DT), z: k * FIXED_DT < slow ? 0 : k % 2 ? 0.005 : -0.005 });
    expectFreed(pinned(rig({ x: 0, y: 0, z: 0 }, { level: lv([]) }), pin), slow + 2.1);
  });

  // Rows 3 and 3b: held 0.2 m over the floor, with a real landing every 0.5 s (he falls onto the floor in that one step). When
  // the first one comes 0.5 s after he was first held, three fall into his first 2.0 s; in mid-rhythm (0.1 s, 0.25 s) four do.
  const RHYTHMS: [first: number, touches: number][] = [[0.1, 4], [0.25, 4], [0.5, 3]];
  /**
   * The pocket of unstuck.test.ts: one body wide (0.72 m), 14 m walls, its mouth to −z. He runs in to the back wall (his trail
   * is the way in), the mouth is shut behind him or left open, and he is pinned there. First, for one step, he is put 0.9 m up,
   * more than 0.5 m from the pin and from the floor: so his window opens with the pin, and the steps he stood there before it
   * do not count as touches.
   */
  function inPocket(shut: boolean, first: number) {
    const U = [S(1, -1.36, 0, -3, -0.36, 14, 1.5), S(2, 0.36, 0, -3, 1.36, 14, 1.5), S(3, -1.36, 0, 0.5, 1.36, 14, 1.5)];
    const r = rig({ x: 0, y: 0, z: -6 }, { level: lv(U) }), k0 = Math.round(first / FIXED_DT);
    r.run(90, { down: ['forward'] });
    let open = -1;
    const q = pinned(r, (k) => ({ y: 0.2, vy: k >= k0 && (k - k0) % 30 === 0 ? -20 : 0 }), () => ({}), () => {
      expect(r.p.pos.z, 'at the back of the pocket').toBeGreaterThan(-0.1);
      if (shut) r.sim.physics.setDynamicSolids([S(9, -0.36, 0, -1.2, 0.36, 14, -0.27)]); // (no tag: a gate or a ward would bar his way back)
      open = r.p.openHeadings(r.sim.context(inp(), FIXED_DT), { ...r.p.pos });
      hold(r, { x: r.p.pos.x, y: 0.9, z: r.p.pos.z });
      r.step();
    });
    return { q, open };
  }
  for (const [first, touches] of RHYTHMS) it(`3. pinned in a closed pocket with a one-tick ground touch every 0.5 s, the first after ${first} s, hands off: by 2.1 s, onto his trail outside`, () => {
    const { q, open } = inPocket(true, first);
    expect(open, 'no way out').toBe(0);
    expectFreed(q, 2.1, touches);
    expect(q.r.p.pos.z, 'outside the shut mouth').toBeLessThan(-1.2);
  });
  for (const [first, touches] of RHYTHMS) it(`3b. the same touches (the first after ${first} s) in the same pocket with its mouth OPEN: held 4 s, 0 returns`, () => {
    const { q, open } = inPocket(false, first);
    expect(open, 'a way out').toBeGreaterThan(0);
    expect(open, 'but few: by the other tests\' limit he is enclosed').toBeLessThan(UNSTUCK_OPEN_MAX);
    const w = q.seen.slice(0, 120);
    expect(w.filter((s) => s.g).length, 'ticks on the ground while held').toBe(touches);
    expect(Math.max(...w.map((s) => s.off)), 'within 0.5 m of one place').toBeLessThanOrEqual(0.5);
    expect(q.back, 'not returned while held').toBe(-1);
    expect(q.r.p.unstuckReturns).toBe(0);
  });

  it('4. pinned while he mashes attack, jump and dodge and turns the stick every step (the real combat kit): by 2.1 s', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { level: lv([]), combat: createCombatKit().combat });
    const KEYS: Action[] = ['attack', 'jump', 'dodge'];
    const q = pinned(r, () => ({}), (k) => ({ move: STICK[k % 4], down: [KEYS[k % 3]], pressed: [KEYS[k % 3]] }), () => { r.log.length = 0; });
    expect(r.events('swipe').length, 'he did attack').toBeGreaterThan(0);
    expectFreed(q, 2.1);
  });

  it('5. pinned under a directive like the dive attack\'s (no steering, no gravity, 26 m/s down): by 2.1 s', () => {
    const DIVE: MotorDirective = { ...FREE, moveScale: 0, gravityScale: 0, allowJump: false, allowDodge: false, allowTurn: false, allowParkour: false, setVelXZ: { x: 0, z: 0 }, setVelY: -26 };
    let diving = false;
    const interrupts: string[] = [];
    const combat: PlayerCombatModule = {
      update: () => (diving ? DIVE : FREE),
      interrupt: (why) => { interrupts.push(why); diving = false; },
      hud: () => ({ shuriken: 0, shurikenMax: 0, charge: 0, prompt: null, lockOn: null }),
    };
    const q = pinned(rig({ x: 0, y: 0, z: 0 }, { level: lv([]), combat }), () => ({}), () => ({}), () => { diving = true; interrupts.length = 0; });
    expect(interrupts, 'the dive held him until the return ended it').toEqual(['hazard']);
    expectFreed(q, 2.1);
  });

  it('6. the real drop attack beside an 83° terrain face: from the moment he stops he moves again or is returned within 2.1 s', () => {
    // A plateau 32.56 m up (x < 0), its face falling 8.14 m per metre to the floor at x = 4. Why he stalls: his footprint's rim
    // rests on the face; the dive's own drive (straight down) replaces the steep slide's way out, and the ground under his
    // centre is some 2.6 m below his feet, out of reach of the 1.5 m ray that ends a stalled dive.
    const G = 8.14, TOP = 4 * G;
    const cliff = (l: Level) => { l.terrain = terrainFromFn(-10, -10, 0.25, 121, 121, (x) => (x <= 0 ? TOP : x >= 4 ? 0 : TOP - G * x)); };
    const r = rig({ x: -2, y: TOP, z: -5 }, { level: lv([], cliff), combat: createCombatKit().combat });
    expect(r.sim.physics.terrain.slopeDeg(0.9, 0), 'the face').toBeGreaterThan(82);
    r.run(60, { down: ['forward'] }); // (along the plateau: his trail)
    r.run(20);
    const z = r.p.pos.z, hp0 = r.p.health.hp;
    // out past the edge in two hops of under 3 m (a longer one is a teleport to the net and clears his trail)
    hold(r, { x: -0.5, y: TOP + 0.9, z });
    r.step();
    hold(r, { x: 0.9, y: 31, z });
    r.log.length = 0;
    r.step(tap('attack', 0, 1));
    expect(r.log.some((e) => (e[0] as string) === 'dropStart'), 'he dives').toBe(true);
    let still = 0, longest = 0;
    const last = { ...r.p.pos };
    for (let k = 0; k < 300 && r.p.unstuckReturns === 0; k++) {
      r.step();
      still = !r.p.body.grounded && Math.hypot(r.p.pos.x - last.x, r.p.pos.y - last.y, r.p.pos.z - last.z) < 0.01 ? still + 1 : 0;
      longest = Math.max(longest, still);
      Object.assign(last, r.p.pos);
    }
    // (if this one fails he never stalled: the row then proves nothing about the clock and needs another face, not another number)
    expect(longest * FIXED_DT, 'the dive did stall on the face').toBeGreaterThan(1.0);
    expect(longest * FIXED_DT, 'and did not hang there').toBeLessThanOrEqual(2.1 + 1e-6);
    r.run(180);
    expect(r.p.unstuckReturns, 'returned at most once').toBeLessThanOrEqual(1);
    expect(r.p.health.hp, 'no damage').toBe(hp0);
  });

  it('7. touches in the OPEN for 1.5 s, then wedged at the same spot: by 2.1 s after the last touch, not 2 s after the probe let him be', () => {
    const q = pinned(rig({ x: 0, y: 0, z: 0 }, { level: lv([]) }), (k) => ({ y: 0.2, vy: k > 0 && k <= 90 && k % 30 === 0 ? -20 : 0 }));
    expect(q.seen.filter((s) => s.g).length, 'three touches').toBe(3);
    expect(q.seen.slice(91).some((s) => s.g), 'none after 1.5 s').toBe(false);
    expect(q.back, 'returned').toBeGreaterThan(1.5);
    expect(q.back, 'in time').toBeLessThanOrEqual(1.5 + 2.1 + 1e-6);
    expect(q.r.p.unstuckReturns, 'once').toBe(1);
    expect(q.r.p.health.hp, 'unhurt').toBe(q.hp0);
  });
});

describe('the rescue clock never fires in ordinary play', () => {
  /** Steps `n` times; counts the steps spent in each mode. */
  const modes = (r: Rig, n: number, input: (k: number) => InputSpec): Record<string, number> => {
    const c: Record<string, number> = {};
    for (let k = 0; k < n; k++) { r.step(input(k)); c[r.p.motor.mode] = (c[r.p.motor.mode] ?? 0) + 1; }
    return c;
  };

  it('a fall of 40 m', () => {
    const r = rig({ x: 0, y: 40, z: 0 }, { level: lv([]), settle: 0 });
    expect(modes(r, 240, () => ({})).air, 'he fell').toBeGreaterThan(60);
    expect(r.p.body.grounded).toBe(true);
    expect(r.p.unstuckReturns).toBe(0);
  });
  it('a fall of 25 m, mashing air attacks all the way', () => {
    const r = rig({ x: 0, y: 25, z: 0 }, { level: lv([]), settle: 0, combat: createCombatKit().combat });
    const c = modes(r, 240, (k) => tap('attack', k, 4));
    expect(c.air, 'he fell').toBeGreaterThan(30);
    expect(r.log.some((e) => ['swipe', 'dropStart'].includes(e[0])), 'he attacked').toBe(true);
    expect(r.p.body.grounded).toBe(true);
    expect(r.p.unstuckReturns).toBe(0);
  });
  // (this motor's sneak PRESS lets go of a wall; held from before the wall, as here, it leaves the slide alone)
  for (const sneak of [false, true]) it(`a wall slide down a tall face for 6 s${sneak ? ', sneak held' : ''}`, () => {
    const r = rig({ x: 0, y: 60, z: 0.6 }, { level: lv([S(1, -10, 0, 1, 10, 80, 2)]), settle: 0 });
    const c = modes(r, 360, () => ({ down: sneak ? ['forward', 'sneak'] : ['forward'] }));
    expect(c.wallSlide ?? 0, 'he slid').toBeGreaterThan(180);
    expect(r.p.unstuckReturns).toBe(0);
  });
  it('a wall run along a long wall', () => {
    const r = rig({ x: 38, y: 0, z: 58 }); // (the test range's long wall, x 32 … 34, z 70 … 100: parkour.test.ts runs it the same way)
    let jumped = false;
    const c = modes(r, 240, () => {
      const jump = !jumped && r.p.pos.z > 66 && r.p.motor.grounded;
      if (jump) jumped = true;
      return { down: ['forward', 'sprint'], yaw: -0.3, pressed: jump ? ['jump'] : [] };
    });
    expect(c.wallRun ?? 0, 'he ran on the wall').toBeGreaterThan(30);
    expect(r.p.unstuckReturns).toBe(0);
  });
  it('swimming in place 10 s', () => {
    const river = (l: Level) => {
      l.terrain = terrainFromFn(-60, -60, 1, 121, 121, (_x, z) => (z > 5 ? -3 : 0));
      l.rivers = [{ points: [{ x: -60, y: 20 }, { x: 60, y: 20 }], widths: [30, 30], surfaceY: [0, 0], flow: 0 }];
    };
    const r = rig({ x: 0, y: -1, z: 20 }, { level: lv([], river) });
    r.run(40);
    expect(modes(r, 600, () => ({})).swim).toBe(600);
    expect(r.p.unstuckReturns).toBe(0);
  });
  it('a ledge hang held 10 s', () => {
    const r = rig({ x: 0, y: 0, z: 9.3 }, { level: lv([S(1, -3, 0, 10, 3, 3, 11)]) });
    r.step({ move: { x: 0, y: 0.3 }, down: ['jump'], pressed: ['jump'] });
    r.until(() => r.p.motor.mode === 'ledgeHang', { move: { x: 0, y: 0.3 }, down: ['jump'] }, 60);
    expect(modes(r, 600, () => ({})).ledgeHang).toBe(600);
    expect(r.p.unstuckReturns).toBe(0);
  });
  it('hopping on the spot 12 s (a jump a second, the key held)', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { level: lv([]) });
    modes(r, 720, (k) => tap('jump', k, 60, 15));
    expect(r.events('jump').length, 'he hopped').toBeGreaterThanOrEqual(12);
    expect(r.p.unstuckReturns).toBe(0);
  });
  it('hopping on the spot 12 s with short taps, every rhythm from 0.2 s to 0.6 s', { timeout: 60_000 }, () => {
    // The hard case for the clock: a tapped hop rises under 1 m, so from its middle all of it lies within 0.5 m; and a second
    // tap just above the floor is a double jump, so he may touch down for one tick in some 0.6 to 0.8 s.
    const returned: string[] = [];
    for (const len of [1, 3]) for (let every = 12; every <= 36; every++) {
      const r = rig({ x: 0, y: 0, z: 0 }, { level: lv([]) });
      modes(r, 720, (k) => tap('jump', k, every, len));
      expect(r.events('jump').length, 'he hopped').toBeGreaterThan(10);
      if (r.p.unstuckReturns > 0) returned.push(`a ${len}-step tap every ${every} steps: ${r.p.unstuckReturns}`);
    }
    expect(returned).toEqual([]);
  });
  for (const wet of [false, true]) it(`hopping with short taps for 6 s on top of a post 0.8 m wide, ${wet ? '1 m over deep water' : '6 m high'}, every rhythm from 0.2 s to 0.6 s`, { timeout: 60_000 }, () => {
    // Every way off it is a deep fall or ends in the water: the other tests' probe calls that closed, but nothing holds him here.
    const top = wet ? 1 : 6, z = wet ? 20 : 0;
    const water = (l: Level) => {
      l.terrain = terrainFromFn(-60, -60, 1, 121, 121, () => -3);
      l.rivers = [{ points: [{ x: -60, y: 20 }, { x: 60, y: 20 }], widths: [30, 30], surfaceY: [0, 0], flow: 0 }];
    };
    const returned: string[] = [];
    let alike = 0;
    for (const len of [1, 3]) for (let every = 12; every <= 36; every++) {
      const r = rig({ x: 0, y: top, z }, { level: lv([S(1, -0.4, -3, z - 0.4, 0.4, top, z + 0.4)], wet ? water : undefined) });
      if (every === 12) {
        const c = r.sim.context(inp(), FIXED_DT), at = { ...r.p.pos };
        expect(r.p.openHeadings(c, at), 'closed all round for the other tests').toBe(0);
        expect(r.p.openHeadings(c, at, true), 'and open all round for this one').toBe(8);
      }
      let touches = 0, high = 0;
      for (let k = 0; k < 360; k++) {
        r.step(tap('jump', k, every, len));
        if (k < 120 || k >= 240) continue;
        if (r.p.body.grounded) touches++;
        high = Math.max(high, r.p.pos.y - top);
      }
      if (touches >= 1 && touches <= 12 && high <= 0.9) alike++;
      if (r.p.unstuckReturns > 0) returned.push(`a ${len}-step tap every ${every} steps: ${r.p.unstuckReturns}`);
      else expect(r.p.pos.y, 'still up there').toBeGreaterThan(top - 0.01);
    }
    expect(alike, 'some rhythms do look like a jitter in a crack').toBeGreaterThan(0);
    expect(returned).toEqual([]);
  });
  it('hopping with short taps for 6 s in an alley 1.2 m wide and 12 m long, open at both ends, every rhythm from 0.2 s to 0.6 s', { timeout: 60_000 }, () => {
    const alley = [S(1, -1.6, 0, -6, -0.6, 14, 6), S(2, 0.6, 0, -6, 1.6, 14, 6)];
    const returned: string[] = [];
    let alike = 0;
    for (const len of [1, 3]) for (let every = 12; every <= 36; every++) {
      const r = rig({ x: 0, y: 0, z: 0 }, { level: lv(alley) });
      let touches = 0, top = 0;
      for (let k = 0; k < 360; k++) {
        r.step(tap('jump', k, every, len));
        if (k < 120 || k >= 240) continue;
        if (r.p.body.grounded) touches++;
        top = Math.max(top, r.p.pos.y);
      }
      expect(r.events('jump').length, 'he hopped').toBeGreaterThan(5);
      if (touches >= 1 && touches <= 12 && top <= 0.9) alike++;
      if (r.p.unstuckReturns > 0) returned.push(`a ${len}-step tap every ${every} steps: ${r.p.unstuckReturns}`);
    }
    // (hops this low with this few touches in 2 s are what the clock could take for a jitter: only the open ends spare him)
    expect(alike, 'some rhythms do look like a jitter in a crack').toBeGreaterThan(0);
    expect(returned).toEqual([]);
  });
  it('standing still 10 s while attacking without a pause', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { level: lv([]), combat: createCombatKit().combat });
    modes(r, 600, (k) => tap('attack', k, 12));
    expect(r.events('swipe').length, 'he attacked').toBeGreaterThan(10);
    expect(r.p.unstuckReturns).toBe(0);
  });
  it('standing still 10 s', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { level: lv([]) });
    expect(modes(r, 600, () => ({})).ground).toBe(600);
    expect(r.p.unstuckReturns).toBe(0);
  });
  it('a roll and an air dash in open air, again and again for 8 s', () => {
    const r = rig({ x: 0, y: 0, z: -40 }, { level: lv([]) });
    // (every 2 s: a roll; at 1 s a jump; 0.2 s into it the dash; back and forth, so that he stays on the level)
    const c = modes(r, 480, (k) => {
      const t = k % 120;
      return { yaw: Math.floor(k / 120) % 2 ? Math.PI : 0, down: t >= 60 && t < 72 ? ['forward', 'jump'] : ['forward'], pressed: t === 0 || t === 72 ? ['dodge'] : t === 60 ? ['jump'] : [] };
    });
    expect(c.dodge ?? 0, 'he rolled').toBeGreaterThan(0);
    expect(c.airDash ?? 0, 'he dashed').toBeGreaterThan(0);
    expect(r.p.unstuckReturns).toBe(0);
  });
});
