// separation.ts after the allocation change (contacts from a reused pool, a squared-distance pre-test before Math.hypot,
// the push into a scratch vector inside applySeparation): an ORACLE against the code it replaced, kept here verbatim
// as the reference (origin/main d016ca8e). The new results must equal the old bit for bit.
import { describe, expect, it } from 'vitest';
import type { Actor, BossId, EnemySpawn, NinjaClass, SimContext } from '../../core/contract';
import { Rng, type Vec3 } from '../../core/math';
import { createArcher } from '../archer';
import { createBandit, createBanditKing, createLieutenant } from '../bandit';
import { at, flatLevel, spawn } from '../bandit/testkit';
import { createBerserker } from '../berserker';
import { createShogun, createShogunMaster } from '../boss';
import { MasterEcho } from '../boss/master/echo';
import { createDragonEmpress } from '../empress';
import { createNinja } from '../enemies';
import { createHeavy } from '../heavy';
import { createPhantom } from '../phantom';
import { HuntKeeper } from '../phantom/huntController';
import { createPlayer } from '../player';
import { createHollowRonin } from '../ronin';
import { createSorcerer } from '../sorcerer';
import { createSorceress } from '../sorceress';
import { createWanderer } from '../wanderer';
import { createWraith, WispActor } from '../wisp';
import type { EnemyFactory } from './enemy';
import { isPlayerActor } from './player';
import { applySeparation, bodyWeightOf, passesThroughBodies, separationPush, WIDEST_BODY, type SeparationOptions } from './separation';
import { stubShuriken } from './testing/stubs';

// ---------------------------------------------------------------- the reference: the old contacts / separationPush
interface Contact {
  nx: number;
  nz: number;
  depth: number;
  yielding: number;
}
function oldContacts(ctx: SimContext, self: Actor, opts: SeparationOptions): Contact[] {
  const out: Contact[] = [];
  if (!self.alive() || passesThroughBodies(self)) return out;
  const sb = self.bounds();
  const sr = (sb.max.x - sb.min.x) / 2;
  const sw = bodyWeightOf(self);
  for (const o of ctx.actors) {
    if (o === self || !o.alive() || passesThroughBodies(o) || opts.ignore?.(o)) continue;
    const ob = o.bounds();
    if (ob.max.y <= sb.min.y || ob.min.y >= sb.max.y) continue;
    const or = (ob.max.x - ob.min.x) / 2;
    let dx = self.pos.x - o.pos.x;
    let dz = self.pos.z - o.pos.z;
    let d = Math.hypot(dx, dz);
    const depth = sr + or - d;
    if (depth <= 0) continue;
    if (d < 1e-4) {
      const a = ((self.id * 7919 + o.id * 104729) % 360) * (Math.PI / 180);
      dx = Math.sin(a);
      dz = Math.cos(a);
      d = 1;
    }
    const ow = bodyWeightOf(o);
    out.push({ nx: dx / d, nz: dz / d, depth, yielding: sw >= ow * 5 ? 0 : ow / (sw + ow) });
  }
  return out;
}
function oldPush(ctx: SimContext, self: Actor, opts: SeparationOptions = {}): Vec3 {
  const out = { x: 0, y: 0, z: 0 };
  const k = (opts.stiffness ?? 1) / Math.max(ctx.dt, 1e-4);
  for (const c of oldContacts(ctx, self, opts)) {
    out.x += c.nx * c.depth * c.yielding * k;
    out.z += c.nz * c.depth * c.yielding * k;
  }
  const max = opts.maxSpeed ?? 14;
  const l = Math.hypot(out.x, out.z);
  if (l > max) {
    out.x *= max / l;
    out.z *= max / l;
  }
  return out;
}

// ---------------------------------------------------------------- bodies and a world
interface Body extends Actor {
  r: number;
}
const body = (id: number, x: number, z: number, r: number, opts: { weight?: number; h?: number; y?: number } = {}): Body => {
  const pos = { x, y: opts.y ?? 0, z };
  const h = opts.h ?? 1.8;
  return {
    id,
    kind: 'ninja',
    faction: 'enemy',
    pos,
    r,
    ...(opts.weight !== undefined ? { bodyWeight: opts.weight } : {}),
    alive: () => true,
    bounds: () => ({ min: { x: pos.x - r, y: pos.y, z: pos.z - r }, max: { x: pos.x + r, y: pos.y + h, z: pos.z + r } }),
  } as unknown as Body;
};
const world = (actors: Actor[], moves: { id: number; vel: Vec3 }[] = []) =>
  ({
    actors,
    dt: 1 / 60,
    physics: { moveAndCollide: (b: { vel: Vec3 }) => moves.push({ id: -1, vel: { ...b.vel } }) },
  }) as unknown as SimContext;
const same = (a: Vec3, b: Vec3) => Object.is(a.x, b.x) && Object.is(a.y, b.y) && Object.is(a.z, b.z);

describe('separation: the allocation change is exact (oracle: the replaced code)', () => {
  it('100,000 seeded layouts, incl. exactly touching, 1e-7 inside / outside the radii sum, and pushes at the cap ± 1e-7: bit for bit', () => {
    const rng = new Rng(20261221);
    let n = 0;
    let touching = 0;
    let nearIn = 0;
    let nearOut = 0;
    let capped = 0;
    let mism = 0;
    for (let t = 0; t < 100_000; t++) {
      const sr = 0.25 + rng.next() * 0.6;
      const self = body(1, rng.range(-5, 5), rng.range(-5, 5), sr, { weight: rng.next() < 0.2 ? 3 : undefined });
      const others: Body[] = [];
      const m = 1 + Math.floor(rng.next() * 4);
      for (let k = 0; k < m; k++) {
        const or = 0.25 + rng.next() * 0.6;
        const reach = sr + or;
        const mode = rng.next();
        const a = rng.next() * Math.PI * 2;
        let d: number;
        if (mode < 0.15) {
          d = reach; // exactly touching
          touching++;
        } else if (mode < 0.3) {
          d = reach - 1e-7;
          nearIn++;
        } else if (mode < 0.45) {
          d = reach + 1e-7;
          nearOut++;
        } else if (mode < 0.5) d = rng.next() * 1e-4; // stacked
        else d = rng.next() * reach * 2;
        // (exactly touching along an axis keeps the distance exact in floating point)
        const ax = mode < 0.15 && rng.next() < 0.5;
        const x = ax ? self.pos.x + d : self.pos.x + Math.sin(a) * d;
        const z = ax ? self.pos.z : self.pos.z + Math.cos(a) * d;
        others.push(body(2 + k, x, z, or, { weight: rng.next() < 0.1 ? 10 : rng.next() < 0.2 ? 3 : undefined, y: rng.next() < 0.1 ? 1.9 : 0 }));
      }
      const ctx = world([self, ...others]);
      const opts: SeparationOptions = {};
      if (rng.next() < 0.3) {
        // the cap at the push's own length ± 1e-7 (and exactly): both sides of the clamp
        const free = oldPush(ctx, self, { maxSpeed: Infinity });
        const l = Math.hypot(free.x, free.z);
        // (a cap is a speed: positive. With a NEGATIVE cap the old code flipped the push (l > max always) and the new one
        //  does not — no caller passes one: every applySeparation / separationPush in src/mechanics uses the default 14)
        if (l > 2e-7) {
          const s = rng.next();
          opts.maxSpeed = s < 1 / 3 ? l - 1e-7 : s < 2 / 3 ? l + 1e-7 : l;
          capped++;
        }
      }
      const a = oldPush(ctx, self, opts);
      const b = separationPush(ctx, self, opts);
      if (!same(a, b)) mism++;
      n++;
    }
    console.log(`[separation oracle] ${n} layouts: touching ${touching}, 1e-7 inside ${nearIn}, 1e-7 outside ${nearOut}, at the cap ${capped}; mismatches ${mism}`);
    expect(mism).toBe(0);
    expect(touching).toBeGreaterThan(1000);
    expect(capped).toBeGreaterThan(1000);
  });

  it('separationPush returns a distinct object on every call', () => {
    const a = body(1, 0, 0, 0.4);
    const b = body(2, 0.5, 0, 0.4);
    const ctx = world([a, b]);
    const p1 = separationPush(ctx, a);
    const p2 = separationPush(ctx, a);
    expect(p1).not.toBe(p2);
    expect(same(p1, p2)).toBe(true);
    p1.x = 99; // (a caller may keep and mutate its result)
    expect(separationPush(ctx, a).x).not.toBe(99);
  });

  it('two actors\u2019 applySeparation calls in one step do not see each other\u2019s contacts (the pool and the scratch push are per call)', () => {
    // A overlaps B; C overlaps only D, far away: each call's push equals the reference's for that actor alone
    const A = body(1, 0, 0, 0.4);
    const B = body(2, 0.5, 0.1, 0.4);
    const C = body(3, 20, 0, 0.4);
    const D = body(4, 20.3, -0.2, 0.4, { weight: 3 });
    const moves: { id: number; vel: Vec3 }[] = [];
    const ctx = world([A, B, C, D], moves);
    const want = [A, B, C, D].map((s) => oldPush(ctx, s));
    for (const s of [A, B, C, D]) applySeparation(ctx, s, { pos: { ...s.pos }, radius: 0.4, height: 1.8 }, true);
    expect(moves.length).toBe(4);
    for (let i = 0; i < 4; i++) expect(same(moves[i].vel, want[i]), `actor ${i + 1}`).toBe(true);
    // and the order does not matter
    moves.length = 0;
    for (const s of [D, C, B, A]) applySeparation(ctx, s, { pos: { ...s.pos }, radius: 0.4, height: 1.8 }, true);
    for (let i = 0; i < 4; i++) expect(same(moves[3 - i].vel, want[i]), `actor ${i + 1} (reversed)`).toBe(true);
  });
});

// ---------------------------------------------------------------- the distance asked first, against the plain walk
// `contacts` now skips a body beyond `sr + WIDEST_BODY` before it asks it anything. `oldContacts` / `oldPush` above are
// the walk without that check: every actor is asked, however far away. Nothing may differ, to the last bit.

/** applySeparation as it is, on the plain walk's contacts and push. */
function plainApply(ctx: SimContext, self: Actor, b: { pos: Vec3; vel: Vec3; radius: number; height: number }, grounded: boolean, opts: SeparationOptions): boolean {
  const cs = oldContacts(ctx, self, opts);
  if (cs.length === 0) return false;
  for (const c of cs) {
    if (c.yielding === 0) continue;
    const into = -(b.vel.x * c.nx + b.vel.z * c.nz);
    if (into > 0) {
      b.vel.x += c.nx * into;
      b.vel.z += c.nz * into;
    }
  }
  const push = oldPush(ctx, self, opts);
  if (push.x !== 0 || push.z !== 0) ctx.physics.moveAndCollide({ pos: b.pos, vel: push, radius: b.radius, height: b.height }, ctx.dt, { wasGrounded: grounded });
  return true;
}
/** A world whose physics only carries the body along, so that the push shows in its place. */
const openWorld = (actors: Actor[]) =>
  ({
    actors,
    dt: 1 / 60,
    physics: {
      moveAndCollide: (b: { pos: Vec3; vel: Vec3 }, dt: number) => {
        b.pos.x += b.vel.x * dt;
        b.pos.y += b.vel.y * dt;
        b.pos.z += b.vel.z * dt;
      },
    },
  }) as unknown as SimContext;

/** Ask both walks the same question; every number must be the same one (toBe is Object.is: NaN equals NaN, 0 is not -0). */
function bothWalks(actors: Actor[], self: Body, label: string, opts: SeparationOptions = {}, vel: Vec3 = { x: 3, y: -1, z: -2 }) {
  const ctx = openWorld(actors);
  const want = oldPush(ctx, self, opts);
  const push = separationPush(ctx, self, opts);
  const plain = { pos: { ...self.pos }, vel: { ...vel }, radius: self.r, height: 1.8 };
  const now = { pos: { ...self.pos }, vel: { ...vel }, radius: self.r, height: 1.8 };
  const touched = plainApply(ctx, self, plain, true, opts);
  const contact = applySeparation(ctx, self, now, true, opts);
  expect(contact, `${label}: contact`).toBe(touched);
  for (const k of ['x', 'y', 'z'] as const) {
    expect(push[k], `${label}: push ${k}`).toBe(want[k]);
    expect(now.vel[k], `${label}: vel ${k}`).toBe(plain.vel[k]);
    expect(now.pos[k], `${label}: pos ${k}`).toBe(plain.pos[k]);
  }
  return { contact, push, vel: now.vel };
}

describe('separation: asking the distance first changes nothing (against the plain walk)', () => {
  it('2,000 seeded arrangements of 2 to 12 bodies, each body asking in turn', () => {
    const rng = new Rng(20261223);
    let contacts = 0;
    let beyond = 0; // pairs the distance check skips
    let wide = 0; // pairs that touch although their centres are more than WIDEST_BODY apart
    let passedOver = 0;
    for (let t = 0; t < 2000; t++) {
      const cx = rng.range(-300, 300);
      const cz = rng.range(-300, 300);
      const ignored = new Set<number>();
      const bodies: Body[] = [];
      const n = rng.int(2, 12);
      for (let id = 1; id <= n; id++) {
        const reach = rng.chance(0.8) ? 5 : 200; // most of them close together, some far away
        const b = body(id, cx + rng.range(-reach, reach), cz + rng.range(-reach, reach), rng.range(0.2, 3.9), {
          weight: rng.pick([undefined, 0.5, 1, 3, 10]),
          h: rng.range(0.6, 3),
          y: rng.range(-2, 1),
        });
        const dead = rng.chance(0.1);
        const noBodyContact = rng.chance(0.1);
        if (rng.chance(0.1)) ignored.add(id);
        if (dead || noBodyContact || ignored.has(id)) passedOver++;
        bodies.push({ ...b, alive: () => !dead, noBodyContact } as Body);
      }
      const opts: SeparationOptions = { ignore: (o) => ignored.has(o.id) };
      const vel = { x: rng.range(-9, 9), y: rng.range(-9, 9), z: rng.range(-9, 9) };
      for (const self of bodies) {
        if (bothWalks(bodies, self, `arrangement ${t}, body ${self.id}`, opts, vel).contact) contacts++;
        for (const o of bodies) {
          if (o === self) continue;
          const d = Math.hypot(self.pos.x - o.pos.x, self.pos.z - o.pos.z);
          if (d > self.r + WIDEST_BODY) beyond++;
          else if (d > WIDEST_BODY && d < self.r + o.r) wide++;
        }
      }
    }
    // the seed really made every sort of pair (else the row above proves little)
    expect(contacts).toBeGreaterThan(2000);
    expect(beyond).toBeGreaterThan(2000);
    expect(wide).toBeGreaterThan(500);
    expect(passedOver).toBeGreaterThan(500);
  });

  it('exactly at the edge (distance = the sum of the half widths), and 1e-9 to either side', () => {
    // (widths and sums that floating point holds exactly, so that the edge is the edge)
    for (const [r, or] of [[0.5, 0.75], [3.875, 0.5], [0.5, 3.875]])
      for (const off of [-1e-9, 0, 1e-9])
        for (const [ux, uz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const d = r + or + off;
          const self = body(1, 0, 0, r);
          const o = body(2, ux * d, uz * d, or);
          const label = `${r} and ${or}, ${off} from the edge, toward ${ux},${uz}`;
          expect(bothWalks([self, o], self, label).contact, label).toBe(off < 0);
        }
  });

  it('exactly at `far`, and 1e-9 to either side: the same answer, and `ignore` is asked up to it and not beyond', () => {
    for (const [r, or] of [[0.35, 3.9], [3.9, 0.35], [3.9, 3.9]])
      for (const off of [-1e-9, 0, 1e-9])
        for (const side of [1, -1]) {
          const self = body(1, 0, 0, r);
          const o = body(2, side * (r + WIDEST_BODY + off), 0, or);
          const label = `${r} and ${or}, ${off} from far, side ${side}`;
          expect(bothWalks([self, o], self, label).contact, label).toBe(false);
          const asked: number[] = [];
          separationPush(openWorld([self, o]), self, { ignore: (a) => asked.push(a.id) < 0 });
          expect(asked, label).toEqual(off > 0 ? [] : [2]);
        }
  });

  it('`ignore` is not called for a body beyond `far`, and is called for one inside it', () => {
    const self = body(1, -40, -40, 0.4);
    const touching = body(2, -40.5, -40, 0.4);
    const near = body(3, -40, -37, 0.4); // inside far, not touching
    const away = body(4, 160, -40, 0.4);
    const asked: number[] = [];
    const ignore = (o: Actor) => {
      asked.push(o.id);
      return o.id === 2;
    };
    const push = separationPush(openWorld([self, touching, near, away]), self, { ignore });
    expect(asked).toEqual([2, 3]);
    expect(push).toEqual({ x: 0, y: 0, z: 0 }); // (and its answer counts: the touching body was ignored)
  });

  it('three overlapping at once, in every order (the order of the pushes shows in the velocity)', () => {
    const self = body(1, 0, 0, 0.4);
    const [a, b, c] = [body(2, 0.5, 0, 0.4), body(3, 0.3, 0.4, 0.4, { weight: 3 }), body(4, -0.2, 0.5, 0.4)];
    const ends = [[a, b, c], [a, c, b], [b, a, c], [b, c, a], [c, a, b], [c, b, a]].map((order) => {
      const label = `order ${order.map((o) => o.id).join(', ')}`;
      const got = bothWalks([self, ...order], self, label, {}, { x: 5, y: 0, z: 4 });
      expect(got.contact, label).toBe(true);
      return got.vel;
    });
    // forwards and backwards end apart, so a walk in another order would be seen
    expect(Math.hypot(ends[0].x - ends[5].x, ends[0].z - ends[5].z)).toBeGreaterThan(0.1);
  });

  it('stacked exactly on each other: the direction comes from the two ids, for several pairs and both ways round', () => {
    for (const [i, j] of [[1, 2], [1, 360], [7, 19], [101, 102], [900, 9801]])
      for (const [p, q] of [[i, j], [j, i]]) {
        const self = body(p, -12.3, 45.6, 0.4);
        const o = body(q, -12.3, 45.6, 0.4);
        for (const actors of [[self, o], [o, self]]) {
          const { push } = bothWalks(actors, self, `ids ${p} on ${q}`);
          expect(Math.hypot(push.x, push.z), `ids ${p} on ${q}`).toBeCloseTo(14, 9); // pushed apart, at the cap
        }
      }
  });

  it('a body at a NaN place: the same answer as the plain walk, whoever asks', () => {
    // (NaN is never "farther than": such a body gets past the distance check and is walked as before)
    for (const [x, z] of [[NaN, 0], [0, NaN], [NaN, NaN], [500, NaN]]) {
      const lost = body(1, x, z, 0.4);
      const sound = body(2, 0, 0, 0.4);
      const next = body(3, 0.5, 0, 0.4);
      const label = `at ${x}, ${z}`;
      for (const self of [lost, sound, next]) {
        const { push } = bothWalks([lost, sound, next], self, `${label}, body ${self.id}`);
        expect(push.x, `${label}, body ${self.id}`).toBeNaN();
      }
    }
  });
});

// ---------------------------------------------------------------- no class is wider than the distance check allows
// There is no list in the mechanics that a new class joins by itself: the game's own (NINJA_FACTORIES) is in src/game,
// which mechanics never import. So three things together: the two Records do not compile when the contract gains an id
// without a body here, `RUNTIME` names the bodies without an id, and the last row reads the mechanics' sources and
// turns red for any class with a bounds() of its own that nobody built here.
const LEVEL = flatLevel();
const made = (factory: EnemyFactory, extra: Partial<EnemySpawn> = {}) => (): Actor => factory(spawn(50, at(0, 0, 0), 0, extra), LEVEL, { shuriken: stubShuriken });
const boss = (factory: EnemyFactory, id?: BossId) => made(factory, { kind: 'shogun', class: undefined, boss: id });

const NINJAS: Record<NinjaClass, () => Actor> = {
  blade: made(createNinja, { class: 'blade' }),
  archer: made(createArcher, { class: 'archer' }),
  phantom: made(createPhantom, { class: 'phantom' }),
  heavy: made(createHeavy, { class: 'heavy' }),
  bandit: made(createBandit, { class: 'bandit' }),
  berserker: made(createBerserker, { class: 'berserker' }),
  wanderer: made(createWanderer, { class: 'wanderer' }),
  lieutenant: made(createLieutenant, { class: 'lieutenant' }),
  sorcerer: made(createSorcerer, { class: 'sorcerer' }),
  sorceress: made(createSorceress, { class: 'sorceress' }),
  // (raised in the Hollow Ronin's fight, never by a factory; its host and coven are not asked for its box)
  wisp: () => new WispActor(50, { battleGroup: 1 } as never, at(0, 0, 0), {} as never, null, at(0, 0, 1)),
};
const BOSSES: Record<BossId, () => Actor> = {
  banditKing: boss(createBanditKing, 'banditKing'),
  dragonEmpress: boss(createDragonEmpress, 'dragonEmpress'),
  hollowRonin: boss(createHollowRonin, 'hollowRonin'),
  shogun: boss(createShogunMaster, 'shogun'),
};
const RUNTIME: Record<string, () => Actor> = {
  player: () => createPlayer({ spawn: at(0, 0, 0) }),
  'the old shogun (a spawn without a boss id)': boss(createShogun),
  "the shogun master's echo": () => new MasterEcho(50, {} as never, at(0, 0, 0), at(0, 0, 1), 0, 1),
  "the mausoleum's wraith": made(createWraith, { class: 'wisp', ground: [{ min: { x: -16, y: 0, z: 522 }, max: { x: -2, y: 0, z: 538 } }] }),
};
const EVERY_BODY = Object.entries<() => Actor>({ ...NINJAS, ...BOSSES, ...RUNTIME });
/** Actors that only run something and have no body at all: the row below makes them prove it. */
const BODILESS: Record<string, () => Actor> = {
  "the hunt's keeper": () => new HuntKeeper(50, {} as never, at(0, 0, 0)),
};

describe('separation: WIDEST_BODY holds every class', () => {
  it.each(EVERY_BODY)('%s: half its body box is narrower than WIDEST_BODY, in x and in z', (name, make) => {
    // (as built: poses change a body's height today, never its width; one that grows in a fight needs its widest here)
    const b = make().bounds();
    for (const k of ['x', 'z'] as const) {
      const half = (b.max[k] - b.min[k]) / 2;
      expect(half, `${name} has a real body in ${k}`).toBeGreaterThan(0);
      expect(half, `${name} is ${half} m from middle to side in ${k}: raise WIDEST_BODY in shared/separation.ts`).toBeLessThan(WIDEST_BODY);
    }
  });

  it.each(Object.entries(BODILESS))('%s: no body, so nothing to measure (never alive, and passed through both ways)', (name, make) => {
    const a = make();
    expect(a.alive(), name).toBe(false);
    expect(passesThroughBodies(a), name).toBe(true);
  });

  it('every class in the mechanics with a bounds() of its own is measured above', () => {
    const sources = import.meta.glob<string>(['../**/*.ts', '!../**/*.test.ts', '!../**/*kit.ts', '!../**/fixtures/**', '!../shared/testing/**'], { query: '?raw', import: 'default', eager: true });
    const measured = new Set([...EVERY_BODY, ...Object.entries(BODILESS)].map(([, make]) => make().constructor.name));
    const found: string[] = [];
    for (const [file, src] of Object.entries(sources))
      for (const m of src.matchAll(/^ +(?:readonly )?bounds(?:\(\) *[:{]| *= *\(\))/gm)) {
        const cls = [...src.slice(0, m.index).matchAll(/^(?:export )?(?:abstract )?class (\w+)/gm)].at(-1)?.[1] ?? '(no class)';
        found.push(cls);
        expect(measured.has(cls), `${cls} in ${file} has a body nobody measured: add it to NINJAS, BOSSES or RUNTIME here; if it is too wide, raise WIDEST_BODY in shared/separation.ts`).toBe(true);
      }
    // (the search itself works: it finds the player, a ninja and a boss)
    expect(found).toEqual(expect.arrayContaining(['Player', 'NinjaActor', 'BanditKing']));
  });
});

describe('noPlayerContact (a hunt member he cannot hit)', () => {
  const body = (id: number, kind: 'player' | 'ninja', x: number, extra: object = {}) =>
    ({
      id, kind, faction: kind === 'player' ? 'player' : 'enemy', pos: { x, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 },
      bounds(this: { pos: Vec3 }) {
        return { min: { x: this.pos.x - 0.35, y: 0, z: -0.35 }, max: { x: this.pos.x + 0.35, y: 1.7, z: 0.35 } };
      },
      alive: () => true,
      ...(kind === 'player' ? { motor: { dodgeInvulnerable: false }, stealth: () => ({ untargetable: false }) } : {}),
      ...extra,
    }) as unknown as Actor;
  const push = (self: Actor, other: Actor) => separationPush({ actors: [self, other], dt: 1 / 60 } as unknown as SimContext, self);

  it('a flagged actor and the player overlapping: no contact either way (unflagged: both are pushed)', () => {
    const p = body(1, 'player', 0);
    expect(isPlayerActor(p)).toBe(true);
    const plain = body(2, 'ninja', 0.3), flagged = body(2, 'ninja', 0.3, { noPlayerContact: true });
    expect(push(p, plain).x).toBeLessThan(0);
    expect(push(plain, p).x).toBeGreaterThan(0);
    expect(push(p, flagged)).toEqual({ x: 0, y: 0, z: 0 });
    expect(push(flagged, p)).toEqual({ x: 0, y: 0, z: 0 });
  });

  it('the same flagged actor and another enemy overlapping: contact exactly as without the flag, both ways', () => {
    const o = body(3, 'ninja', 0);
    const plain = body(2, 'ninja', 0.3), flagged = body(2, 'ninja', 0.3, { noPlayerContact: true });
    expect(push(o, plain).x).toBeLessThan(0);
    expect(push(o, flagged)).toEqual(push(o, plain));
    expect(push(flagged, o)).toEqual(push(plain, o));
  });
});
