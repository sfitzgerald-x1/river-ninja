// WHOEVER STANDS STILL is not checked anew: `moveAndCollide` remembers, for each `pos` object, the last question that left the body where it was, and its answer.
// It forgets when any part of the question differs, and when the solids change (`addSolid`, `setDynamicSolids`); a body that touches a wall is never remembered.
//
// The reference is the same physics with its memory cleared before every call, so this file needs no change when the physics does.
import { expect, it } from 'vitest';
import { CROUCH_HEIGHT, FIXED_DT, GRAVITY, type Level, type Solid } from './contract';
import { box3, type Vec3 } from './math';
import { PhysicsWorld, type Body, type Contacts } from './physics';
import { terrainFromFn } from './terrain';
import { makeTestLevel } from './testLevel';

const R = 0.35, H = 1.7;
const FALL = -GRAVITY * FIXED_DT; // vel.y of a body at rest: one step of gravity

// ---------------------------------------------------------------- a yard with one of everything
const S = (id: number, box: Solid['box'], more: Partial<Solid> = {}): Solid => ({ id, box, material: 'stone', ...more });
const block = S(1, box3(4, 0, 0, 6, 1, 2));
const stair = [0, 1, 2].map((i) => S(2 + i, box3(10 + i, 0, 0, 11 + i, 0.2 * (i + 1), 2)));
const cap = S(5, box3(14, 0, -8, 15, 1, -7), { slideTop: true });
const solids: Solid[] = [
  block, ...stair, cap,
  S(10, box3(28, 0, 0, 29, 3, 4)), S(11, box3(24, 0, 4, 29, 3, 5)), // two walls and their corner
  S(12, box3(18, 1.702, 0, 20, 2.5, 2)), // a ceiling 1 mm over his head
  S(13, box3(22, 1.052, -4, 24, 2, -2)), // the same, crouched
  // a shaft round (-10, -10): a floor 2 m wide in it leaves no way out sideways
  S(14, box3(-12.2, 0, -12.2, -11.2, 6, -7.8)), S(15, box3(-8.8, 0, -12.2, -7.8, 6, -7.8)),
  S(16, box3(-11.2, 0, -12.2, -8.8, 6, -11.2)), S(17, box3(-11.2, 0, -8.8, -8.8, 6, -7.8)),
];
const yard: Level = {
  ...makeTestLevel(),
  bounds: box3(-40, -30, -40, 40, 120, 40),
  solids,
  // flat at 0, but for a slope he can stand on and one too steep
  terrain: terrainFromFn(-50, -50, 2, 51, 51, (x, z) => {
    if (z < 10 || z > 30) return 0;
    if (x >= -16 && x <= -4) return 0.5 * (x + 16) + 0.1 * (z - 10);
    return x >= 4 && x <= 16 ? 1.7 * (x - 4) : 0;
  }),
};

// ---------------------------------------------------------------- the question, and the two worlds that are asked it
/** All that `moveAndCollide` is asked. */
interface Ask { x: number; y: number; z: number; vx: number; vy: number; vz: number; radius: number; height: number; dt: number; stepHeight: number; snapDown: number; wasGrounded: boolean }
const put = (pos: Vec3, { x, y, z }: Vec3): void => { pos.x = x; pos.y = y; pos.z = z; };
const bodyOf = (pos: Vec3, q: Ask): Body => ({ pos, vel: { x: q.vx, y: q.vy, z: q.vz }, radius: q.radius, height: q.height });
const move = (w: PhysicsWorld, body: Body, q: Ask): Contacts => w.moveAndCollide(body, q.dt, { wasGrounded: q.wasGrounded, stepHeight: q.stepHeight, snapDown: q.snapDown });

/** Every field of `v` by its path; a solid counts as one value. */
function fields(v: unknown, path = '', out = new Map<string, unknown>()): Map<string, unknown> {
  if (v && typeof v === 'object' && !('box' in v)) for (const [k, x] of Object.entries(v)) fields(x, `${path}.${k}`, out);
  else out.set(path, v);
  return out;
}
const show = (v: unknown): string => (Object.is(v, -0) ? '-0' : v && typeof v === 'object' && 'id' in v ? `solid ${String(v.id)}` : String(v));
/** '' when `a` is `b` field by field, else what differs. */
function differs(a: unknown, b: unknown): string {
  const x = fields(a), y = fields(b);
  return [...new Set([...x.keys(), ...y.keys()])]
    .filter((k) => x.has(k) !== y.has(k) || !Object.is(x.get(k), y.get(k)))
    .map((k) => `${k} ${show(x.get(k))}, not ${show(y.get(k))}`)
    .join('; ');
}

class Twice {
  private readonly now = new PhysicsWorld({ ...yard, solids: solids.slice() });
  private readonly plain = new PhysicsWorld({ ...yard, solids: solids.slice() });
  private readonly nowAsked = counter(this.now);
  private readonly plainAsked = counter(this.plain);
  private list: Solid[] = [];

  announce(list: Solid[]): void { this.list = list; this.now.setDynamicSolids(list); }
  addSolid(s: Solid): void { this.now.addSolid(s); this.plain.addSolid(s); }
  /** `n` steps of the body at `pos`, each of them the same in both worlds: how many were answered from memory, and the last contacts. */
  steps(what: string, pos: Vec3, q: Ask, n: number): { memory: number; c: Contacts } {
    let memory = 0;
    let c!: Contacts;
    for (let k = 0; k < n; k++) {
      const a = bodyOf(pos, q), b = bodyOf({ ...pos }, q);
      const before = this.nowAsked();
      c = move(this.now, a, q);
      if (this.nowAsked() === before) memory++; // (a full check always looks for solids)
      this.plain.setDynamicSolids(this.list); // THE REFERENCE FORGETS
      const plainBefore = this.plainAsked();
      const ref = move(this.plain, b, q);
      expect(this.plainAsked(), `${what}: the reference remembers`).toBeGreaterThan(plainBefore);
      expect(differs({ c, body: a }, { c: ref, body: b }), `${what}, step ${k}`).toBe('');
    }
    return { memory, c };
  }
}
/** Counts the grid queries of `w`. */
function counter(w: PhysicsWorld): () => number {
  let n = 0;
  const real = w.queryInto.bind(w);
  w.queryInto = (b, out) => { n++; return real(b, out); };
  return () => n;
}

// ---------------------------------------------------------------- the places
/** `on`: what he stands on or slides off (null: the ground, or nothing); `walls`: how many he touches. */
interface Place extends Ask { name: string; on: Solid | null; walls: number }
const place = (name: string, x: number, y: number, z: number, more: Partial<Place> = {}): Place => {
  const p: Place = { name, x, y, z, vx: 0, vy: FALL, vz: 0, radius: R, height: H, dt: FIXED_DT, stepHeight: 0.4, snapDown: 0.3, wasGrounded: true, on: null, walls: 0, ...more };
  // (settled in a world of its own; only y is taken over: whoever is put outside the map is put there again every time)
  const w = new PhysicsWorld({ ...yard, solids: solids.slice() });
  const pos = { x, y, z };
  for (let k = 0; k < 5; k++) move(w, bodyOf(pos, p), p);
  return { ...p, y: pos.y };
};
const EDGE = 40 - R;
const PLACES: Place[] = [
  place('terrain', 0, 0.1, 0),
  place('slope', -10, 4.3, 20),
  place('too steep a slope', 10, 10.9, 20),
  place('box', 5, 1.1, 1, { on: block }),
  place('a wider body, other step and snap', 5, 1.1, 1, { on: block, radius: 0.6, stepHeight: 0.3, snapDown: 0.2 }),
  place('edge of a box', 6.2, 1.1, 1, { on: block }),
  place('corner of a box', 6.2, 1.1, 2.2, { on: block }),
  place('stair', 11.5, 0.5, 1, { on: stair[1] }),
  place('between two steps', 11.1, 0.5, 1, { on: stair[1] }),
  place('slide-off cap', 14.5, 1.001, -7.5, { on: cap }),
  place('a ceiling he just fits under', 19, 0.001, 1),
  place('a ceiling he just fits under, crouched', 23, 0.001, -3, { height: CROUCH_HEIGHT }),
  place('a hair off a wall', 28 - R - 0.06, 0.1, 1),
  place('touching a wall', 28 - R - 0.02, 0.1, 1, { walls: 1 }),
  place('touching two walls', 28 - R - 0.02, 0.1, 4 - R - 0.02, { walls: 2 }),
  place('hanging in the air', 0, 5, 0, { vy: 0 }),
  place('in the air, no time passes', 0, 5, 0, { dt: 0 }),
  place('in the corner of the map', EDGE, 0.1, EDGE),
  place('put outside the map, max', 42, 0.001, 42),
  place('put outside the map, min', -42, 0.001, -42),
];

// ---------------------------------------------------------------- one part of the question at a time: by a hair, then by a lot
type Change = [name: string, make: (q: Ask) => void];
const by = (key: Exclude<keyof Ask, 'wasGrounded'>, ...amounts: number[]): Change[] => amounts.map((d): Change => [`${key} ${d > 0 ? '+' : ''}${d}`, (q) => { q[key] += d; }]);
const CHANGES: Change[] = [
  ...by('x', 1e-9, 0.15), ...by('y', 1e-9, 0.15), ...by('z', 1e-9, 0.15),
  ...by('vx', 1e-9, -3), ...by('vy', 1e-9, -3), ...by('vz', 1e-9, -3),
  ...by('radius', 1e-9, 0.2), ...by('height', 1e-9, -0.5, 2),
  ...by('dt', 1e-12, 1 / 30, -1 / 30), // (the last one runs backwards: he rises to the ceiling)
  ...by('stepHeight', 1e-9, -0.4), ...by('snapDown', 1e-9, 2),
  ['wasGrounded', (q) => { q.wasGrounded = !q.wasGrounded; }],
  // (-0 is another question than 0; elsewhere he is simply put on the other side of the yard)
  ['x mirrored', (q) => { q.x = -q.x; }],
  ['z mirrored', (q) => { q.z = -q.z; }],
  ['vy -0', (q) => { q.vy = -0; }],
];

it('every place, and there every part of the question changed in turn', () => {
  const w = new Twice();
  const pos: Vec3 = { x: 0, y: 0, z: 0 }; // one for all places: its record is filled anew at each
  for (const p of PLACES) {
    put(pos, p);
    const { c } = w.steps(p.name, pos, p, 1);
    expect(c.groundSolid ?? c.capStop ?? null, `${p.name}: stands on`).toBe(p.on);
    expect(c.walls.length, `${p.name}: walls`).toBe(p.walls);
    for (const [change, make] of CHANGES) {
      const name = `${p.name}, ${change}`;
      put(pos, p);
      w.steps(`${name}, before`, pos, p, 1);
      put(pos, p);
      expect(w.steps(`${name}, before`, pos, p, 1).memory, `${name}, before: remembered`).toBe(p.walls ? 0 : 1);
      const q: Ask = { ...p };
      make(q);
      put(pos, q);
      expect(w.steps(name, pos, q, 1).memory, `${name}: not checked anew`).toBe(0);
      w.steps(`${name}, later`, pos, q, 2);
    }
  }
});

it('a gate closes on him, opens, closes again and is taken away; a post is built where he stands', () => {
  for (const p of PLACES) {
    const w = new Twice();
    const shut = box3(p.x + p.radius - 0.1, p.y - 1, p.z - 1, p.x + p.radius + 0.5, p.y + 3, p.z + 1);
    const away = box3(p.x, p.y + 60, p.z, p.x + 1, p.y + 61, p.z + 1);
    const gate = S(901, shut), post = S(902, shut);
    const list = [gate]; // (the same array every time)
    const events: [name: string, happen: () => void, on: Solid | null][] = [
      ['at rest', () => undefined, null],
      ['shut', () => w.announce(list), gate],
      ['open', () => { gate.box = away; w.announce(list); }, null],
      ['shut again', () => { gate.box = shut; w.announce(list); }, gate],
      ['taken away', () => { list.length = 0; w.announce(list); }, null],
      ['a post', () => w.addSolid(post), post],
    ];
    const pos: Vec3 = { x: 0, y: 0, z: 0 };
    for (const [event, happen, hit] of events) {
      const name = `${p.name}, ${event}`;
      happen();
      put(pos, p);
      const { memory, c } = w.steps(name, pos, p, 1);
      expect(memory, `${name}: not checked anew`).toBe(0);
      expect(c.walls.map((x) => x.solid).filter((s) => s === gate || s === post), `${name}: pushed out by`).toEqual(hit ? [hit] : []);
      put(pos, p);
      expect(w.steps(`${name}, later`, pos, p, 1).memory, `${name}, later: remembered`).toBe(hit || p.walls ? 0 : 1);
    }
  }
});

it('a floor that goes down, goes up and disappears under him', () => {
  for (const [name, x, z, top] of [['a low floor', 14, -20, 0.2], ['a high floor', 20, -20, 2], ['a floor in a shaft', -10, -10, 2]] as const) {
    const w = new Twice();
    const floor = S(903, box3(x - 1, top - 0.3, z - 1, x + 1, top, z + 1));
    const list = [floor];
    const q = place(name, 0, 0, 0); // (all but his position, which is `pos`)
    const pos: Vec3 = { x, y: top + 0.001, z };
    const shift = (dy: number): void => { floor.box.min.y += dy; floor.box.max.y += dy; w.announce(list); };
    const rests = (what: string, memory: number): void => {
      const r = w.steps(`${name}, ${what}`, pos, q, 5);
      expect(r.memory, `${name}, ${what}: remembered`).toBe(memory);
      expect(r.c.groundSolid, `${name}, ${what}`).toBe(floor);
    };
    w.announce(list);
    rests('at rest', 4);
    const { y } = pos;
    shift(-0.05);
    rests('down', 3); // (the first step takes him down, the second is checked where he stands now)
    expect(pos.y, `${name}, down`).toBeCloseTo(y - 0.05, 9);
    const was = { ...pos };
    shift(0.05);
    w.steps(`${name}, up`, pos, q, 5); // (a floor does not lift him: it puts him out at its side, or he sinks into it)
    expect(differs(pos, was), `${name}: up changed nothing`).not.toBe('');
    put(pos, { x, y: floor.box.max.y + 0.001, z });
    rests('on it again', 4);
    list.length = 0;
    w.announce(list);
    expect(w.steps(`${name}, gone`, pos, q, 5).c.groundSolid, `${name}, gone`).toBe(null);
    expect(pos.y, `${name}, gone`).toBeLessThan(y);
  }
});

it('the memory is used: in ten rounds over all bodies each is checked once, one at a wall every time; what the caller changes in his contacts does not come back', () => {
  const w = new Twice();
  const bodies = PLACES.map((p) => ({ p, pos: { x: 0, y: 0, z: 0 }, memory: 0 }));
  for (let round = 0; round < 10; round++)
    for (const b of bodies) {
      put(b.pos, b.p);
      const { memory, c } = w.steps(`${b.p.name}, round ${round}`, b.pos, b.p, 1);
      b.memory += memory;
      // (the first round spoils the answer that was remembered, the others one handed out from memory)
      c.walls.push({ normal: { x: 9, y: 9, z: 9 }, solid: block });
      for (const v of [c.impact, c.groundNormal]) if (!Object.isFrozen(v)) put(v, { x: 9, y: 9, z: 9 });
      Object.assign(c, { grounded: !c.grounded, groundSolid: stair[0], ceiling: block, capStop: stair[0] });
    }
  expect(bodies.map((b) => `${b.p.name}: ${b.memory}`)).toEqual(PLACES.map((p) => `${p.name}: ${p.walls ? 0 : 9}`));
});
