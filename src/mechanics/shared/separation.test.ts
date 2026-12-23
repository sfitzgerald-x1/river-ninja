// separation.ts after the allocation change (contacts from a reused pool, a squared-distance pre-test before Math.hypot,
// the push into a scratch vector inside applySeparation): an ORACLE against the code it replaced, kept here verbatim
// as the reference (origin/main d016ca8e). The new results must equal the old bit for bit.
import { describe, expect, it } from 'vitest';
import type { Actor, SimContext } from '../../core/contract';
import { Rng, type Vec3 } from '../../core/math';
import { applySeparation, bodyWeightOf, passesThroughBodies, separationPush, type SeparationOptions } from './separation';
import { isPlayerActor } from './player';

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
