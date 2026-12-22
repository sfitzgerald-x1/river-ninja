// SOL #440, third read — THE TABLE: one predicate, `openingActive(t)`, read by EVERY damage source of hers. One row per
// source × opening kind: her opening is produced for real (a forced ring, line or fan; a meteor from a plinth), then each
// source is fired AT HIM inside it through its own delivery code — nothing of hers may hurt him — and again just after the
// opening ends (the control: the same injection does hurt, so the row is not vacuous). Rows whose source was not gated on
// 960a122c (the meteor's impact, the lane, the ring's band, the two-cut struck inside an opening) fail there.
// Plus: the shared fire field ticked BEFORE or AFTER her own update gives identical damage — an opening due this step holds
// a patch whose grace ends on it, and a respawn quenches her patches at the respawn itself.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Actor, Level, SimContext } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import type { Box3, Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { fireField } from '../shared/fire';
import { EMPRESS } from '../shared/tuning';
import type { Pattern } from './empress';
import { court, ninjaFactory } from './testkit';

let base: Level;
beforeAll(() => {
  base = buildJourney(1, { arenas: ['A2'] });
}, 120_000);
function level(): Level {
  const her = base.spawns.enemies.find((s) => s.kind === 'shogun' && s.boss === 'dragonEmpress')!;
  return { ...base, spawns: { ...base.spawns, enemies: base.spawns.enemies.filter((s) => s.id === her.id).map((s) => ({ ...s, pos: { ...s.pos } })) } };
}
const AT = { x: -20, z: 226 };
const PLINTH = { x: -28.75, z: 225.75 };
const DT = 1 / 60;

// her internals the table drives (each source's own delivery code)
type Her = {
  force: Pattern | null;
  windowUntil: number;
  windowFrom: number;
  pos: Vec3;
  yaw: number;
  prevPlayerPos: unknown;
  effects: unknown[];
  meteor: { box: Box3; hurt: Box3; a: Vec3; impactAt: number; tellId?: number } | null;
  burningTop: { box: Box3; until: number } | null;
  burnOn: Map<number, { next: number }>;
  cutsLeft: number;
  actT: number;
  meteorState(): unknown;
  setAct(a: string): void;
  cutStep(ctx: SimContext): void;
  updateEffects(ctx: SimContext): void;
  meteorImpact(ctx: SimContext): void;
  burnStep(ctx: SimContext): void;
  ignite(ctx: SimContext, pos: Vec3, radius: number, src?: string): number | null;
  makeRing(ctx: SimContext, P: Vec3, lightAt: number): { centre: Vec3; start: number; tellId?: number };
  ringRadius(e: unknown, t: number): number;
};

function rig(at = AT) {
  const L = level();
  const probe = court({ level: L, gates: 'swing' });
  const gy = probe.sim.physics.groundHeight(at.x, at.z, 60).y;
  const w = court({ level: L, gates: 'swing', playerAt: { x: at.x, y: gy, z: at.z }, playerYaw: 0 });
  const E = w.empress as unknown as Her;
  const hits: { t: number; kind: string }[] = [];
  w.sim.events.on('hit', (e) => {
    const x = e as { targetId: number; attackerId?: number; kind: string; damage: number };
    if (x.targetId === w.player.id && x.attackerId === w.empress.id && x.damage > 0) hits.push({ t: w.sim.time, kind: x.kind });
  });
  const heal = () => (w.player as unknown as { health: { heal(n: number): void } }).health.heal(9);
  const place = (p: { x: number; z: number }, y?: number) => {
    Object.assign(w.player.pos, { x: p.x, y: y ?? w.sim.physics.groundHeight(p.x, p.z, 60).y, z: p.z });
    w.player.vel.x = w.player.vel.y = w.player.vel.z = 0;
    E.prevPlayerPos = { ...w.player.pos }; // (a placement, not a respawn)
  };
  const step = () => {
    w.step(scriptedInput([], [], [], 0));
    heal();
  };
  w.run(0.05);
  w.engage();
  return { w, E, hits, place, step };
}
const topOf = (L: Level, p: { x: number; z: number }): Box3 => {
  let best: Box3 | null = null;
  for (const s of L.solids as { box?: Box3; min?: Vec3; max?: Vec3 }[]) {
    const b = (s.box ?? s) as Box3;
    if (!b.min || p.x < b.min.x || p.x > b.max.x || p.z < b.min.z || p.z > b.max.z) continue;
    if (!best || b.max.y > best.max.y) best = b;
  }
  return best!;
};

type Source = 'counter' | 'lane' | 'ring' | 'patch' | 'meteor impact' | 'meteor burn';
const SOURCES: Source[] = ['counter', 'lane', 'ring', 'patch', 'meteor impact', 'meteor burn'];
type Kind = 'ring' | 'line' | 'fan' | 'meteor';

/** Fire `src` at him NOW through its own delivery code; return his hits of hers over `steps` steps from now. */
function inject(r: ReturnType<typeof rig>, src: Source, deck: Box3, steps: number): number {
  const { w, E, hits, place, step } = r;
  const ctx = w.ctx();
  const n0 = hits.length;
  const t0 = w.sim.time;
  const f = { x: Math.sin(E.yaw), z: Math.cos(E.yaw) };
  const front = { x: E.pos.x + f.x * 1.8, z: E.pos.z + f.z * 1.8 };
  const onDeck = () => place({ x: (deck.min.x + deck.max.x) / 2, z: (deck.min.z + deck.max.z) / 2 }, deck.max.y);
  if (src === 'counter') {
    place(front);
    step(); // (his body where he stands before her cut looks for it)
    place(front);
    E.cutsLeft = 2;
    E.setAct('cutTell');
    E.actT = EMPRESS.twoCut.telegraph - DT / 2; // her own update strikes on the next step
  } else if (src === 'lane') {
    place(front);
    const p = w.player.pos;
    E.effects.push({ kind: 'line', a: { x: p.x - 3, y: p.y, z: p.z }, b: { x: p.x + 3, y: p.y, z: p.z }, start: t0 - 0.5, lightAt: t0, lit: false });
    E.updateEffects(w.ctx());
  } else if (src === 'ring') {
    place(front);
    const p = w.player.pos;
    const ring = E.makeRing(ctx, { x: p.x + 3, y: p.y, z: p.z }, t0);
    const rr = E.ringRadius(ring, t0 + DT);
    place({ x: ring.centre.x - rr, z: ring.centre.z });
    E.effects.push(ring);
    for (let i = 0; i < 3; i++) step();
  } else if (src === 'patch') {
    const away = { x: E.pos.x + f.x * 3.6, z: E.pos.z + f.z * 3.6 }; // (out of her cut's reach: only the patch can hurt him)
    place(away);
    E.ignite(ctx, { ...w.player.pos }, 1.5);
    while (w.sim.time < t0 + 0.6) {
      place(away);
      step();
    }
  } else if (src === 'meteor impact') {
    onDeck();
    const hurt = { min: { ...deck.min }, max: { ...deck.max } };
    E.meteor = { box: hurt, hurt, a: { x: (deck.min.x + deck.max.x) / 2, y: deck.max.y, z: (deck.min.z + deck.max.z) / 2 }, impactAt: t0 };
    E.meteorImpact(w.ctx());
  } else {
    onDeck();
    E.burningTop = { box: { min: { ...deck.min }, max: { ...deck.max } }, until: t0 + 3 };
    E.burnOn.set(w.player.id, { next: t0 });
    E.burnStep(w.ctx());
  }
  for (let i = 0; i < steps; i++) step();
  E.burningTop = null;
  E.burnOn.clear();
  return hits.length - n0;
}

/** Bring on a real opening of `kind`; return it. */
function openingOf(kind: Kind) {
  const r = rig(kind === 'meteor' ? PLINTH : AT);
  const { w, E, step } = r;
  if (kind !== 'meteor') E.force = kind;
  // (he takes nothing on the way to the opening: no hurt i-frames carried into it to mask the rows)
  const P = w.player as unknown as { receiveHit: Actor['receiveHit'] };
  const real = P.receiveHit.bind(P);
  P.receiveHit = (() => ({ applied: false })) as unknown as Actor['receiveHit'];
  for (let i = 0; i < 25 * 60 && !(E.windowUntil > w.sim.time + 1.0); i++) step();
  P.receiveHit = real;
  E.force = null;
  expect(E.windowUntil > w.sim.time + 1.0, `her ${kind} opening came`).toBe(true);
  return r;
}

describe('SOL #440 third read — THE TABLE: no source of hers hurts him inside any opening (and each does just after it)', () => {
  for (const kind of ['ring', 'line', 'fan', 'meteor'] as Kind[])
    for (const src of SOURCES)
      it(`${kind} opening × ${src}`, { timeout: 300_000 }, () => {
        const r = openingOf(kind);
        const { w, E } = r;
        const deck = topOf(w.sim.level, PLINTH);
        const until = E.windowUntil;
        const inside = inject(r, src, deck, 2);
        const stillInside = w.sim.time < until - 1e-9;
        // the control: the SAME state (a fresh, identical run), the opening taken away just before the same injection
        const c = openingOf(kind);
        c.E.windowFrom = c.E.windowUntil = -Infinity;
        (c.E as unknown as { windowOpen: boolean }).windowOpen = false;
        const n0 = c.hits.length;
        inject(c, src, topOf(c.w.sim.level, PLINTH), 2);
        const control = c.hits.slice(n0).filter((h) => h.kind === (src === 'counter' ? 'enemySlash' : 'enemyFire')).length;
        console.log(`[opening-table] ${kind} × ${src}: inside ${inside} (still inside: ${stillInside}); the same state without the opening ${control}`);
        expect(control, `the control: ${src} hurts him in the same state without the opening`).toBeGreaterThan(0);
        expect(stillInside, 'the injection stayed inside the opening').toBe(true);
        expect(inside, `${src} hurt him inside her ${kind} opening`).toBe(0);
      });
  // THE CONTROL per source: the same injection, in a court with no opening, hurts him (each row above is not vacuous)
  for (const src of SOURCES)
    it(`control — ${src} hurts him with no opening`, { timeout: 300_000 }, () => {
      const r = rig(src.startsWith('meteor') ? PLINTH : AT);
      for (let i = 0; i < 30; i++) r.step();
      expect(r.E.windowUntil < r.w.sim.time, 'no opening').toBe(true);
      const kindOf = src === 'counter' ? 'enemySlash' : 'enemyFire';
      const n0 = r.hits.length;
      inject(r, src, topOf(r.w.sim.level, PLINTH), 2);
      const got = r.hits.slice(n0).filter((h) => h.kind === kindOf).length;
      console.log(`[opening-table] control — ${src}: ${got}`);
      expect(got, `${src} hurts him with no opening`).toBeGreaterThan(0);
    });
});

describe('SOL #440 third read — the shared fire field ticked before or after her: identical damage', () => {
  /** Another owner ticking the shared field FIRST in the actor loop (as the Shogun's Master does): an actor ahead of her. */
  const early = (w: ReturnType<typeof rig>['w']) => {
    const f = fireField(w.sim.physics);
    const first = w.sim.actors[0] as unknown as { update(c: SimContext): void };
    const u = first.update.bind(first);
    first.update = (c: SimContext) => {
      f.update(c);
      u(c);
    };
  };
  it("a patch whose grace ends on her opening's first tick: no pip, the field ticked before her or after her", { timeout: 300_000 }, () => {
    const res: string[] = [];
    for (const order of ['after', 'before'] as const) {
      const r = rig();
      const { w, E, hits, place, step } = r;
      if (order === 'before') early(w);
      E.force = 'ring';
      // run to the ring's resolution, then light a patch under him whose 0.5 s grace ends as the opening opens
      let lit = false;
      for (let i = 0; i < 25 * 60 && !(E.windowUntil > w.sim.time); i++) {
        const R = (E as unknown as { resolve: { at: number } | null }).resolve;
        if (!lit && R && w.sim.time >= R.at - 0.5 - DT / 2) {
          const f = { x: Math.sin(E.yaw), z: Math.cos(E.yaw) };
          place({ x: E.pos.x + f.x * 4, z: E.pos.z + f.z * 4 });
          E.ignite(w.ctx(), { ...w.player.pos }, 1.5);
          lit = true;
        }
        step();
      }
      E.force = null;
      const from = E.windowFrom, until = E.windowUntil;
      const spot = { x: w.player.pos.x, z: w.player.pos.z };
      while (w.sim.time < until + 1.2) {
        place(spot);
        step();
      }
      const inside = hits.filter((h) => h.t >= from - 1e-9 && h.t < until - 1e-9).length;
      const afterIt = hits.filter((h) => h.t >= until - 1e-9 && h.kind === 'enemyFire').length;
      expect(afterIt, 'the control: the same patch burns him once the opening is over').toBeGreaterThan(0);
      res.push(`${order}: opening ${from.toFixed(3)} s, hits ${hits.map((h) => `${h.kind}@${h.t.toFixed(3)}`).join(',')}`);
      console.log(`[opening-table] patch grace on the opening's first tick — ${res.at(-1)}`);
      expect(lit, 'the patch was lit').toBe(true);
      expect(inside, `field ticked ${order} her: no pip inside the opening`).toBe(0);
    }
  });
  it('a direct respawn while he stands in her patch, on every step around its next tick: no pip after it, identical in both tick orders', { timeout: 600_000 }, () => {
    const rows: string[] = [];
    for (let k = 80; k <= 100; k += 2)
      for (const order of ['after', 'before'] as const) {
        const r = rig();
        const { w, E, hits, place } = r;
        if (order === 'before') early(w);
        for (let i = 0; i < 60; i++) r.step();
        const spot = { x: AT.x + 2, z: AT.z + 2 };
        place(spot);
        E.ignite(w.ctx(), { ...w.player.pos }, 2.0);
        for (let i = 0; i < k; i++) {
          place(spot);
          r.step();
        }
        expect(hits.filter((h) => h.kind === 'enemyFire').length, 'the control: her patch burned him before the respawn').toBeGreaterThan(0);
        // the respawn: he stays where he stood (a shrine on top of her old patch — the harshest case)
        const n0 = hits.length;
        w.sim.events.emit('playerRespawn', { pos: { ...w.player.pos } } as never);
        for (let i = 0; i < 90; i++) {
          place(spot);
          w.step(scriptedInput([], [], [], 0));
        }
        const after = hits.slice(n0).length;
        if (after) rows.push(`${order} k=${k}: ${hits.slice(n0).map((h) => `${h.kind}@${h.t.toFixed(3)}`).join(',')}`);
        expect(after, `field ticked ${order} her, respawn ${k} steps after ignition: no pip from her old patch`).toBe(0);
      }
    console.log(`[opening-table] respawn in her patch, 11 timings × 2 orders: ${rows.join(' | ') || 'no pip after any respawn'}`);
  });
});
export type { Actor };

// THE OPENING IS HERS ALONE (the lead's ruling, #440 @ efb57bf0): a GUARD's fully telegraphed hit during her opening lands
// (guards are separate enemies, not gated on openingActive); nothing of HERS lands inside it.
describe('the opening is hers alone: a guard may hit during it (full tell), she may not', () => {
  it("her meteor's opening: a guard's SWEEP, started in it with its own full 0.7 s tell, lands inside it; nothing of hers does", { timeout: 300_000 }, () => {
    // her court with her alone (her guards would fight him on the way to her cast); one of her own guards (its spawn from
    // the level: her group) is added once her opening is open
    // (the meteor's opening: her cast ones keep her second melee token through them — her fire's tail, 1.5 s — so no guard
    // can START a strike inside those; one begun before still lands, under the same rule)
    const { w, E } = openingOf('meteor');
    type G = { id: number; pos: Vec3; yaw: number; startAttack(ctx: SimContext, id: string, p: Actor): boolean };
    const gs = base.spawns.enemies.find((s) => s.kind !== 'shogun' && s.class === 'heavy' && s.groupId === base.spawns.enemies.find((q) => q.kind === 'shogun' && q.boss === 'dragonEmpress')!.groupId)!;
    expect(gs, 'a guard spawn of her group').toBeTruthy();
    const tells: { id: number; t: number; d: number }[] = [];
    w.sim.events.on('enemyTelegraph', (e) => void tells.push({ id: e.enemyId, t: w.sim.time, d: e.duration }));
    const hits: { t: number; by: number }[] = [];
    w.sim.events.on('hit', (e) => {
      const x = e as { targetId: number; attackerId?: number; damage: number };
      if (x.targetId === w.player.id && x.damage > 0 && x.attackerId !== undefined) hits.push({ t: w.sim.time, by: x.attackerId });
    });
    const heal = () => (w.player as unknown as { health: { heal(n: number): void } }).health.heal(9);
    const P = w.player as unknown as { receiveHit: Actor['receiveHit'] };
    const real = P.receiveHit.bind(P);
    const from = E.windowFrom, until = E.windowUntil;
    expect(until - w.sim.time, 'inside her opening, with room for the sweep').toBeGreaterThan(1.0);
    // her guard, beside her (2.5 m to her right), facing the player's side; it joins her squad on its first update
    const r = { x: Math.cos(E.yaw), z: -Math.sin(E.yaw) };
    const g = ninjaFactory({ ...gs, pos: { x: E.pos.x + r.x * 2.5, y: E.pos.y, z: E.pos.z + r.z * 2.5 }, yaw: E.yaw }, w.sim.level, { shuriken: w.kit.shuriken }) as unknown as G & Actor;
    w.sim.add(g);
    w.step(scriptedInput([], [], [], 0));
    const at2 = () => {
      const f = { x: Math.sin(g.yaw), z: Math.cos(g.yaw) };
      const q = { x: g.pos.x + f.x * 2.0, z: g.pos.z + f.z * 2.0 };
      Object.assign(w.player.pos, { x: q.x, y: w.sim.physics.groundHeight(q.x, q.z, 60).y, z: q.z });
      (E as unknown as { prevPlayerPos: unknown }).prevPlayerPos = { ...w.player.pos };
    };
    P.receiveHit = real;
    at2();
    let started = -1;
    const n0 = hits.length;
    while (w.sim.time < until - 1e-9) {
      at2();
      if (started < 0 && g.startAttack(w.ctx(), 'sweep', w.player)) started = w.sim.time;
      w.step(scriptedInput([], [], [], 0));
      heal();
    }
    const inside = hits.slice(n0).filter((h) => h.t >= from - 1e-9 && h.t < until - 1e-9);
    const guardHit = inside.find((h) => h.by === g.id);
    console.log(`[opening-table] her opening ${from.toFixed(3)}–${until.toFixed(3)} s: guard ${g.id}'s sweep started ${started.toFixed(3)} s, hit at ${guardHit ? guardHit.t.toFixed(3) : '—'} s; hits of hers inside ${inside.filter((h) => h.by === w.empress.id).length}`);
    expect(started, "the guard's sweep started inside her opening").toBeGreaterThanOrEqual(from - 1e-9);
    expect(guardHit, "the guard's hit lands inside her opening").toBeTruthy();
    const tell = [...tells].reverse().find((t) => t.id === g.id && t.t <= guardHit!.t + 1e-9)!;
    expect(guardHit!.t - tell.t, 'after its own full tell').toBeGreaterThanOrEqual(tell.d - 1e-6);
    expect(inside.filter((h) => h.by === w.empress.id), 'nothing of hers inside her opening').toEqual([]);
  });
});
