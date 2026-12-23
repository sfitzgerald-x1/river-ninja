// WHERE HIS THROWN FIRE WILL BURN IS SHOWN AS IT LEAVES HIM (groundTell 'fireDisc'). The user: a small flame means it will burn
// right there, no flame means it is safe. One `it` for each rule, with its figures printed. REAL player and REAL combat kit.
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { Action, InputState, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { box3, dist3, distXZ, lerp } from '../../core/math';
import { makeHit } from '../shared/damage';
import { chestOf } from '../shared/targeting';
import { CLOSE, SORCERER, type Fire } from './spells';
import { arena, at, flat, solid, spawn, type Arena, type Logged } from './testkit';

// (this file is about the bolts: they are cast at one who stands as well. The ring he gets in a duel has ring.test.ts)
const inDuel = SORCERER.ringFor as { on: boolean };
beforeAll(() => void (inDuel.on = false));
afterAll(() => void (inDuel.on = true));

vi.setConfig({ testTimeout: 600_000 });
const HIM = 301;
const SOON = 0.05; // s: as near as a landing keeps to its announced time
const SAME = 1e-6;

// ---------------------------------------------------------------- the fights
type Way = 'stands' | 'runs across' | 'runs at him';
const WAYS: readonly Way[] = ['stands', 'runs across', 'runs at him'];
type Height = (x: number, z: number) => number;
interface Fight {
  w: Arena;
  /** the discs announced and not settled yet, by their tell ids */
  open: Set<number>;
  /** for each disc: its middle, and the place where he then came to rest */
  hangs: { a: Vec3; at: Vec3 }[];
  /** to be asked after every step */
  watch(): void;
}
const facing = (w: Arena, down: Action[] = [], pressed: Action[] = [], released: Action[] = []): InputState => {
  const s = w.sorcerers[0].pos;
  const p = w.player.pos;
  return scriptedInput(down, pressed, released, Math.atan2(s.x - p.x, s.z - p.z));
};
/** His bolts that are still flying. */
const flying = (w: Arena) => w.sim.projectiles.map((p) => p.view()).filter((v) => v.kind === 'fireBolt' && !v.stuck);
const play = (w: Arena, way: Way): InputState => {
  if (way === 'stands') return facing(w);
  if (way === 'runs across') return facing(w, [w.sim.time % 8 < 4 ? 'left' : 'right']);
  // (he comes at him from the middle of the charge until the bolts are down, and goes back out before the next)
  const d = w.sorcerers[0].debug();
  if ((d.act === 'charge' && d.actT > 0.4) || flying(w).length) return facing(w, ['forward']);
  return facing(w, distXZ(w.player.pos, w.sorcerers[0].pos) < 10 ? ['back'] : []);
};
/** He at the middle of the level, roused; the player 11 m from him on the bearing `a`. */
function meet(a: number, o: { level?: Level; ground?: Height; maxHp?: number } = {}): Fight {
  const [x, z] = [Math.sin(a) * 11, Math.cos(a) * 11];
  const y = o.ground ? o.ground(x, z) + 1 : 0; // (over uneven ground he is let down on to it)
  const level = o.level ?? flat(o.ground ? { height: o.ground } : {});
  const w = arena([spawn(HIM, at(0, 0, 0), a)], at(x, y, z), { level, yaw: a + Math.PI, maxHp: o.maxHp ?? 500 });
  const f: Fight = { w, open: new Set(), hangs: [], watch: () => undefined };
  let fresh: Vec3[] = [];
  w.sim.events.on('groundTell', (e) => {
    if (e.ownerId !== HIM || e.kind !== 'fireDisc') return;
    f.open.add(e.tellId!);
    fresh.push({ ...e.a });
  });
  for (const type of ['groundTellEnd', 'groundTellCancel'] as const)
    w.sim.events.on(type, (e) => {
      if (e.ownerId === HIM) f.open.delete(e.tellId);
    });
  f.watch = () => {
    const s = w.sorcerers[0];
    if (!fresh.length || !s.inOpening() || Math.hypot(s.vel.x, s.vel.z) > 1e-9) return;
    for (const p of fresh) f.hangs.push({ a: p, at: { ...s.pos } });
    fresh = [];
  };
  w.step();
  w.alertAll();
  return f;
}
/** Fights of 40 s from one bearing after another, until he has thrown `fans` fans; each goes on until nothing announced is open. */
function fights(way: Way, fans: number, o: { level?: () => Level; ground?: Height } = {}): Fight[] {
  const out: Fight[] = [];
  let n = 0;
  for (let k = 0; n < fans && k < 20; k++) {
    const f = meet((k * 2 * Math.PI) / 7, { level: o.level?.(), ground: o.ground });
    f.w.run(40, () => play(f.w, way), () => (f.watch(), false));
    f.w.run(6, () => play(f.w, way), () => (f.watch(), f.open.size === 0));
    n += f.w.sorcerers[0].stats.casts.fan;
    out.push(f);
  }
  expect(n).toBeGreaterThanOrEqual(fans);
  return out;
}
const played = new Map<Way, Fight[]>();
/** The thirty fans on flat ground, fought once and looked at by several tests. */
const thirty = (way: Way): Fight[] => {
  if (!played.has(way)) played.set(way, fights(way, 30));
  return played.get(way)!;
};

// ---------------------------------------------------------------- what the log says
const SETTLES = new Set<string>(['groundTellLit', 'groundTellEnd', 'groundTellCancel']);
const discs = (w: Arena): Logged[] => w.events('groundTell', (p) => p.ownerId === HIM && p.kind === 'fireDisc');
const centre = (tell: Logged): Vec3 => tell.p.a as Vec3;
const due = (tell: Logged): number => tell.time + (tell.p.dangerStart as number);
/** Everything that was said of `tell` after it was announced, in order. */
const fate = (w: Arena, tell: Logged): Logged[] => w.log.filter((e) => SETTLES.has(e.type) && e.p.ownerId === HIM && e.p.tellId === tell.p.tellId);
/** The discs that were not settled exactly once; and how many were lit and called off. */
const settled = (w: Arena) => {
  const faults: string[] = [];
  let [lit, off] = [0, 0];
  for (const t of discs(w)) {
    const how = fate(w, t).map((e) => e.type).join(' ');
    if (how === 'groundTellLit groundTellEnd') lit++;
    else if (how === 'groundTellCancel') off++;
    else faults.push(`tell ${t.p.tellId}: ${how || 'never settled'}`);
  }
  return { faults, lit, off };
};
/** His bolts by their ids, each with the disc it announced (its tell follows its `throw` at once), or null. */
const bolts = (w: Arena): Map<number, Logged | null> => {
  const out = new Map<number, Logged | null>();
  w.log.forEach((e, i) => {
    if (e.type !== 'throw' || e.p.ownerId !== HIM) return;
    const next = w.log[i + 1];
    out.set(e.p.projectileId as number, next?.type === 'groundTell' && next.p.kind === 'fireDisc' ? next : null);
  });
  return out;
};
/** Where his bolts came down on something that is not a body, each with its disc. */
const landings = (w: Arena): { pos: Vec3; tell: Logged | null }[] => {
  const his = bolts(w);
  return w.events('projectileImpact', (p) => p.onEntity === false && his.has(p.projectileId as number))
    .map((e) => ({ pos: e.p.pos as Vec3, tell: his.get(e.p.projectileId as number) ?? null }));
};
const hitBy = (w: Arena, damage: number) =>
  w.sorcerers[0].receiveHit(makeHit(w.player, w.sorcerers[0], { kind: 'shuriken', damage, knockback: 2.5 }), w.ctx());
/** A fan has just left him, and at least one of its bolts has announced its place. */
const thrown = (o: Parameters<typeof meet>[1] = {}): Fight => {
  const f = meet(0, o);
  expect(f.w.run(30, () => facing(f.w), () => f.open.size > 0)).toBe(true);
  return f;
};

// ---------------------------------------------------------------- the rules
it('every patch of his that is not the middle of a ring was announced at that very place, and is lit in order and in time', () => {
  for (const way of WAYS) {
    const faults: string[] = [];
    let [zones, rings, fans, early, late] = [0, 0, 0, 0, 0];
    for (const { w } of thirty(way)) {
      fans += w.sorcerers[0].stats.casts.fan;
      const tells = new Map(w.events('groundTell', (p) => p.ownerId === HIM).map((t) => [t.p.tellId as number, t]));
      const his = w.log.filter((e) => (SETTLES.has(e.type) || e.type === 'fireZone') && e.p.ownerId === HIM);
      his.forEach((z, k) => {
        if (z.type !== 'fireZone') return;
        const [before, after] = [his[k - 1], his[k + 1]];
        const tell = before && tells.get(before.p.tellId as number);
        const there = !!tell && before.time === z.time && dist3(centre(tell), z.p.pos as Vec3) <= SAME;
        if (there && before.type === 'groundTellEnd' && tell.p.kind === 'fireRing') {
          rings++;
          return;
        }
        zones++;
        const inOrder = before?.type === 'groundTellLit' && after?.type === 'groundTellEnd' && after.time === z.time && after.p.tellId === before.p.tellId;
        const sameSize = !!tell && tell.p.kind === 'fireDisc' && Math.abs((tell.p.radius as number) - (z.p.radius as number)) <= SAME;
        if (!there || !inOrder || !sameSize) {
          faults.push(`${way}: a patch at ${z.time.toFixed(2)} s, before it ${before?.type}, after it ${after?.type}`);
          return;
        }
        const off = z.time - due(tell);
        [early, late] = [Math.min(early, off), Math.max(late, off)];
      });
    }
    console.log(`[disc] a player who ${way}: ${fans} fans, ${zones} patches of thrown fire (and ${rings} of rings), lit from`
      + ` ${(-early).toFixed(3)} s before to ${late.toFixed(3)} s after the announced time, ${faults.length} not as announced`);
    expect(faults).toEqual([]);
    // (over one who runs at him he comes to hang so near that the middle bolt may not burn there, CLOSE.clean: two of three do)
    if (way === 'runs at him') expect(zones).toBeLessThanOrEqual(2 * fans);
    expect(zones).toBeGreaterThan(50);
    expect(early).toBeGreaterThanOrEqual(-SOON);
    expect(late).toBeLessThanOrEqual(SOON);
  }
});

// (in those thirty fans of each kind; when he is retired; when the player dies; when his bolts are taken away; when he is killed)
it('every disc is settled exactly once, however it ends', () => {
  const look = (name: string, w: Arena) => {
    const r = settled(w);
    console.log(`[disc] ${name}: ${discs(w).length} discs, ${r.lit} lit, ${r.off} called off, ${r.faults.length} not settled once`);
    expect(r.faults).toEqual([]);
    return r;
  };
  for (const way of WAYS) thirty(way).forEach(({ w }, k) => look(`a player who ${way}, fight ${k + 1}`, w));

  const retired = thrown();
  retired.w.sorcerers[0].retire(retired.w.ctx());
  expect(retired.open.size).toBe(0); // (at once, not some time later)
  retired.w.run(3);
  expect(look('he is retired', retired.w).lit).toBe(0);

  const cut = thrown();
  (cut.w.sorcerers[0] as unknown as { fire: Fire }).fire.cutBolts(cut.w.ctx());
  expect(cut.open.size).toBe(0);
  cut.w.run(2, () => facing(cut.w));
  expect(look('his bolts are taken away', cut.w).lit).toBe(0);

  // (one heart: the bolt that meets him kills him while the other two are in the air)
  const dead = meet(0, { maxHp: 1 });
  let open = 0;
  let before = 0;
  expect(dead.w.run(60, () => ((before = dead.open.size), facing(dead.w)), () => {
    if (!dead.w.events('playerDied').length) return false;
    open = before;
    return true;
  })).toBe(true);
  expect(open).toBeGreaterThan(0);
  expect(dead.open.size).toBe(0);
  const died = dead.w.events('playerDied')[0].time;
  dead.w.run(3);
  expect(look('the player dies', dead.w).off).toBeGreaterThan(0);
  expect(dead.w.events('fireZone', (p) => p.ownerId === HIM).filter((e) => e.time > died)).toHaveLength(0);

  // (his own death does not take his bolts away: what they announced burns)
  const killed = thrown();
  hitBy(killed.w, 99);
  expect(killed.w.sorcerers[0].isDead()).toBe(true);
  expect(killed.open.size).toBeGreaterThan(0);
  killed.w.run(3, () => facing(killed.w));
  expect(look('he is killed with bolts in the air', killed.w).lit).toBeGreaterThan(0);
});

it('a bolt that hits the player lights the place it announced when it was due there; one that is cut calls it off', () => {
  let [hits, least, most] = [0, Infinity, -Infinity];
  for (const { w } of thirty('stands')) {
    const his = bolts(w);
    for (const hit of w.events('projectileImpact', (p) => p.onEntity === true && his.has(p.projectileId as number))) {
      const tell = his.get(hit.p.projectileId as number);
      if (!tell) continue;
      hits++;
      const f = fate(w, tell);
      expect(f.map((e) => e.type)).toEqual(['groundTellLit', 'groundTellEnd']);
      expect(f[0].time).toBeGreaterThanOrEqual(hit.time);
      const off = f[0].time - due(tell);
      [least, most] = [Math.min(least, off), Math.max(most, off)];
      expect(w.events('fireZone', (p) => dist3(p.pos as Vec3, centre(tell)) <= SAME).some((e) => e.time === f[0].time)).toBe(true);
    }
  }
  console.log(`[disc] ${hits} bolts that hit a player who stands: their places lit ${least.toFixed(3)} to ${most.toFixed(3)} s from when they were due`);
  expect(hits).toBeGreaterThanOrEqual(10);
  expect(Math.max(Math.abs(least), Math.abs(most))).toBeLessThanOrEqual(SOON);

  // the sword: one stroke at each bolt that comes near, pressed at another distance in each fight
  let cuts = 0;
  for (const reach of [2.4, 2.8, 3.2, 3.6]) {
    const { w } = meet(0);
    const swungAt = new Set<number>();
    let release = false;
    const swing = (): InputState => {
      if (release) {
        release = false;
        return facing(w, [], [], ['attack']);
      }
      const near = flying(w).find((v) => !swungAt.has(v.id) && dist3(v.pos, chestOf(w.player)) <= reach);
      if (!near) return facing(w);
      swungAt.add(near.id);
      release = true;
      return facing(w, [], ['attack']);
    };
    w.run(40, swing);
    w.run(3, () => facing(w));
    const his = bolts(w);
    for (const cut of w.events('deflect', (p) => p.attackerId === w.player.id && his.has(p.targetId as number))) {
      const tell = his.get(cut.p.targetId as number);
      if (!tell) continue;
      cuts++;
      const f = fate(w, tell);
      expect(f.map((e) => e.type)).toEqual(['groundTellCancel']);
      expect(f[0].time - cut.time).toBeGreaterThanOrEqual(0);
      expect(f[0].time - cut.time).toBeLessThanOrEqual(FIXED_DT + SAME);
      expect(w.events('fireZone', (p) => dist3(p.pos as Vec3, centre(tell)) <= SAME)).toHaveLength(0);
    }
  }
  console.log(`[disc] ${cuts} announced bolts cut with the sword: each called off within a step, none of their places burnt`);
  expect(cuts).toBeGreaterThan(0);
});

it('a bolt that something moved into its way stops short of its place lights nothing', () => {
  const { w } = thrown();
  const [id, tell] = [...bolts(w)].find(([, t]) => t !== null)!;
  const from = flying(w).find((v) => v.id === id)!.pos;
  const a = centre(tell!);
  const p = { x: lerp(from.x, a.x, 0.8), z: lerp(from.z, a.z, 0.8) };
  w.sim.physics.addSolid(solid(box3(p.x - 0.4, 0, p.z - 0.4, p.x + 0.4, 4, p.z + 0.4)));
  w.run(2.5, () => facing(w));
  const hit = w.events('projectileImpact', (e) => e.projectileId === id)[0];
  console.log(`[disc] a post put in a bolt's way: it stops ${distXZ(hit.p.pos as Vec3, a).toFixed(2)} m short of its place,`
    + ` ${fate(w, tell!).map((e) => e.type).join(' ')}`);
  expect(distXZ(hit.p.pos as Vec3, a)).toBeGreaterThan(SORCERER.patch.astray);
  expect(fate(w, tell!).map((e) => e.type)).toEqual(['groundTellCancel']);
  expect(w.events('fireZone', (e) => distXZ(e.pos as Vec3, p as Vec3) < 1.5)).toHaveLength(0);
});

it('something put in the way right at the place, after the throw: it burns when it was announced, never a step sooner', () => {
  let [early, lit] = [0, 0];
  for (const back of [0.12, 0.16, 0.2, 0.24, 0.28, 0.32]) {
    const { w } = thrown();
    // (a bolt that goes past the player, not the one that meets him; a thin post in its own path, `back` m short of its place)
    const [id, tell] = [...bolts(w)].filter(([, t]) => t !== null).sort(([, a], [, b]) => distXZ(centre(b!), w.player.pos) - distXZ(centre(a!), w.player.pos))[0];
    const a = centre(tell!);
    const v = flying(w).find((q) => q.id === id)!.vel;
    const l = Math.hypot(v.x, v.z);
    const p = { x: a.x - (v.x / l) * back, z: a.z - (v.z / l) * back };
    w.sim.physics.addSolid(solid(box3(p.x - 0.04, 0, p.z - 0.04, p.x + 0.04, 1, p.z + 0.04)));
    w.run(2.5, () => facing(w));
    const hit = w.events('projectileImpact', (e) => e.projectileId === id)[0];
    const f = fate(w, tell!);
    const before = due(tell!) - hit.time;
    console.log(`[disc] a post ${back} m short of the place: the bolt stops ${dist3(hit.p.pos as Vec3, a).toFixed(2)} m from it, ${before.toFixed(3)} s before its time; `
      + f.map((e) => `${e.type} ${(e.time - due(tell!)).toFixed(3)} s`).join(', '));
    expect(hit.p.onEntity).toBe(false); // (the post, not the player)
    if (before > SAME) early++;
    for (const e of f) if (e.type === 'groundTellLit') {
      if (before > SAME) lit++;
      expect(e.time).toBeGreaterThanOrEqual(due(tell!) - SAME);
      expect(e.time).toBeLessThanOrEqual(due(tell!) + FIXED_DT + SAME);
    }
    expect(settled(w).faults).toEqual([]);
  }
  expect(early).toBeGreaterThan(0); // (some of them did come down before their time …)
  expect(lit).toBeGreaterThan(0); // (… and their places burned all the same)
});

// ---- every place is marked, whatever is there (the user: no flame means it is safe). Where nothing may burn the mark says so (burns: false)
const burns = (t: Logged) => t.p.burns !== false;
/** What is wrong with the marks of a fight: a bolt without one, one shown too briefly, one that says "nothing burns" and is followed by a patch. */
const unfair = (w: Arena): string[] => {
  const out: string[] = [];
  const zones = w.events('fireZone', (p) => p.ownerId === HIM);
  for (const [id, t] of bolts(w)) {
    if (!t) out.push(`bolt ${id}: no mark`);
    else {
      if ((t.p.dangerStart as number) < 0.5) out.push(`bolt ${id}: marked for ${(t.p.dangerStart as number).toFixed(2)} s`);
      if ((t.p.radius as number) !== (burns(t) ? SORCERER.patch.radius : SORCERER.patch.wide)) out.push(`bolt ${id}: its mark is ${t.p.radius} m wide`);
      const lit = fate(w, t).find((e) => e.type === 'groundTellLit');
      if (!burns(t) && lit && zones.some((z) => z.time === lit.time && dist3(z.p.pos as Vec3, centre(t)) < 0.1)) out.push(`bolt ${id}: it burns after all`);
    }
  }
  return [...out, ...settled(w).faults];
};
/** Water 80 m wide and `deep` m deep (from 0.8 m on he swims, and a swimmer has no roll); a floor of planks everywhere; steps of stone 0.25 m high, 2 m wide, 2 m apart. */
const WATER = (deep: number) => (): Level => flat({ height: (_x, z) => (Math.abs(z) < 40 ? -deep - 0.2 : 0), extra: { rivers: [{ points: [{ x: -80, y: 0 }, { x: 80, y: 0 }], widths: [80, 80], surfaceY: [-0.2, -0.2], flow: 0 }] as never } });
const FLOOR = (): Level => flat({ height: () => -0.25, solids: [solid(box3(-60, -0.25, -60, 60, 0, 60), { material: 'wood' })] });
const STEPS = (): Level => flat({ solids: Array.from({ length: 15 }, (_, k) => (k - 7) * 4).map((z) => solid(box3(-40, 0, z - 1, 40, 0.25, z + 1))) });
type Answer = 'stands' | 'steps aside' | 'rolls aside' | 'rolls back';
/** `fans` fans at a player who stands and answers each 0.33 s after it has left. under: he is put over him, 0 to 2.7 m off, as his warning
 *  ends. holds: how long he holds the way of his roll (s). */
function faces(level: () => Level, answer: Answer, fans: number, o: { him?: Vec3; me?: Vec3; under?: boolean; holds?: number } = {}) {
  const r = { fans: 0, hits: 0, bolts: 0, dead: 0, faults: [] as string[] };
  for (let k = 0; r.fans < fans && k < 20; k++) {
    const w = arena([spawn(HIM, o.him ?? at(0, 0, 0), Math.PI)], o.me ?? at(((k % 5) - 2) * 2, 0, -11), { level: level(), yaw: 0, maxHp: 500 });
    w.step();
    w.alertAll();
    const s = w.sorcerers[0];
    let [known, left, side, rolled] = [0, -9, 'left' as Action, true];
    let ring = -9;
    let put = -1;
    w.sim.events.on('groundTell', (e) => void (e.ownerId === HIM && e.kind === 'fireRing' && (ring = w.sim.time + (e.duration ?? 0) + 0.2)));
    w.sim.events.on('hit', (e) => void (e.attackerId === HIM && e.targetId === w.player.id && w.sim.time > ring && r.hits++));
    w.run(60, () => {
      const q = s.debug();
      if (o.under && put !== known && q.act === 'charge' && q.spell === 'fan' && q.actT > SORCERER.charge - 0.12) {
        put = known;
        const [a, d] = [known * 1.7 + k, ((known + k) % 4) * 0.9];
        Object.assign(s.pos, { x: w.player.pos.x + Math.sin(a) * d, z: w.player.pos.z + Math.cos(a) * d });
      }
      if (s.stats.casts.fan > known) (known = s.stats.casts.fan), (left = w.sim.time), (rolled = false), (side = side === 'left' ? 'right' : 'left');
      const t = w.sim.time - left;
      if (answer !== 'stands' && t >= 0.33 && t < 2) {
        if (answer === 'steps aside') return facing(w, t < 0.33 + 0.4 ? [side] : []);
        const way: Action = answer === 'rolls back' ? 'back' : side;
        if (rolled) return facing(w, t < 0.33 + (o.holds ?? 0.12) ? [way] : []);
        rolled = true;
        return facing(w, [way], ['dodge']);
      }
      return facing(w);
    }, () => ((s.health.hp = s.health.max), false));
    w.run(4, () => facing(w), () => discs(w).every((t) => fate(w, t).length > 0));
    r.fans += s.stats.casts.fan;
    r.bolts += bolts(w).size;
    r.dead += [...bolts(w).values()].filter((t) => t && !burns(t)).length;
    r.faults.push(...unfair(w));
  }
  return r;
}
for (const [name, level, o, answers] of [
  ['in water 0.6 m deep', WATER(0.6), { him: at(0, 0, 42), me: at(0, -0.8, 28) }, ['stands', 'steps aside', 'rolls aside', 'rolls back']],
  ['swimming, in water 1 m deep', WATER(1), { him: at(0, 0, 42), me: at(0, -0.2, 28), holds: 0.4 }, ['stands', 'steps aside', 'rolls aside', 'rolls back']],
  ['on a floor of planks', FLOOR, {}, ['stands', 'steps aside', 'rolls aside', 'rolls back']],
  ['on steps of stone', STEPS, {}, ['stands', 'steps aside', 'rolls aside', 'rolls back']],
  ['right under him', () => flat(), { under: true, holds: 0.47 }, ['stands', 'steps aside', 'rolls aside', 'rolls back']],
] as [string, () => Level, Parameters<typeof faces>[3], Answer[]][])
  it(`${name}: every bolt is marked where it comes down, nothing burns where the mark says so, and a clean dodge is never hit`, () => {
    for (const answer of answers) {
      const r = faces(level, answer, 20, o);
      console.log(`[floor] ${name}, ${answer}: ${r.fans} fans, ${r.bolts} bolts, ${r.dead} marks where nothing burns, ${r.hits} hits, ${r.faults.length} faults`);
      expect(r.faults).toEqual([]);
      expect(r.fans).toBeGreaterThanOrEqual(20);
      expect(r.dead).toBeGreaterThan(0);
      if (answer === 'stands') expect(r.hits).toBeGreaterThan(0.6 * r.fans);
      else expect(r.hits).toBe(0);
    }
  });

// ---- the slant (the lead's bar): a bolt touches who stands under its last metres, so its mark reaches back along them (b, halfWidth)
/** m outside its own mark, disc and streak, that he stood when that bolt hit him; Infinity: it had none. */
const outside = (t: Logged | null, p: Vec3): number => {
  if (!t) return Infinity;
  const [q, b] = [centre(t), t.p.b as Vec3 | undefined];
  const disc = distXZ(q, p) - (t.p.radius as number);
  if (!b) return disc;
  // (the streak has square ends: before its beginning there are no flames)
  const l = distXZ(q, b);
  const [ux, uz] = [(q.x - b.x) / l, (q.z - b.z) / l];
  const along = (p.x - b.x) * ux + (p.z - b.z) * uz;
  const [ahead, aside] = [Math.max(-along, along - l), Math.abs((p.x - b.x) * uz - (p.z - b.z) * ux) - (t.p.halfWidth as number)];
  return Math.min(disc, ahead <= 0 && aside <= 0 ? Math.max(ahead, aside) : Math.hypot(Math.max(0, ahead), Math.max(0, aside)));
};
/** A wall 6 m high, 5 m behind him (nearer, it pushes his camera in, and he who is not whole in the picture casts no fan); and a terrace whose edge is 2 m behind him, 4 m over the ground below, a wall 5 m beyond it. */
const BEFORE_A_WALL = (): Level => flat({ solids: [solid(box3(-40, 0, -18, 40, 6, -16))] });
const ON_A_TERRACE = (): Level => flat({ height: (_x, z) => (z < -13 ? -4 : 0), solids: [solid(box3(-40, -4, -20, 40, 8, -18))] });
it('no bolt that can touch who stands goes without a mark, and each that hits him hits him inside its disc or its streak: on open ground, before a wall, on a terrace', () => {
  for (const [name, level] of [['open ground', () => flat()], ['a wall behind him', BEFORE_A_WALL], ['a terrace, a wall beyond it', ON_A_TERRACE]] as [string, () => Level][])
    for (const way of ['stands', 'goes round him', 'runs straight away'] as const) {
      let [fans, thrown, bare, hits, disc, streak, longest] = [0, 0, 0, 0, 0, 0, 0];
      for (let k = 0; fans < 20 && k < 40; k++) {
        const w = arena([spawn(HIM, at(0, 0, 0), Math.PI)], at((k % 5) - 2, 0, -11), { level: level(), yaw: 0, maxHp: 500 });
        w.step();
        w.alertAll();
        const s = w.sorcerers[0];
        w.sim.events.on('projectileImpact', (e) => {
          const his = bolts(w);
          if (!e.onEntity || e.harmless || !his.has(e.projectileId)) return;
          const t = his.get(e.projectileId) ?? null;
          hits++;
          if (t && distXZ(centre(t), w.player.pos) - (t.p.radius as number) > 0.6) disc++;
          if (outside(t, w.player.pos) > 0.251) streak++; // (0.25: SORCERER.patch.touch less .wide)
        });
        const n = () => s.stats.casts.fan;
        // (away from the moment his warning is half over until the bolts are down; one fan a fight, or he would be over the edge)
        w.run(20, () => {
          const d = s.debug();
          const off = (d.act === 'charge' && d.actT > 0.6) || n() > 0;
          const [x, z] = [w.player.pos.x - s.pos.x, w.player.pos.z - s.pos.z];
          if (way === 'runs straight away' && off) return scriptedInput(['forward'], [], [], Math.atan2(x, z));
          return facing(w, way === 'goes round him' && off ? ['left'] : []);
        }, () => n() > 0 && discs(w).length > 0 && discs(w).every((t) => fate(w, t).length > 0) && flying(w).length === 0);
        fans += n();
        const all = [...bolts(w).values()];
        thrown += all.length;
        bare += all.filter((t) => t === null).length;
        for (const t of all) if (t?.p.b) longest = Math.max(longest, distXZ(centre(t), t.p.b as Vec3));
      }
      console.log(`[slant] ${name}, ${way}: ${fans} fans, ${thrown} bolts, ${bare} without a mark; ${hits} hits, ${disc} of them outside the disc, ${streak} outside disc and streak; the longest streak ${longest.toFixed(1)} m`);
      expect(fans).toBeGreaterThanOrEqual(20);
      // (past the terrace's edge a bolt may end high on the wall and touch nobody who stands: it has no mark, and `streak` counts it if it hits)
      if (!name.startsWith('a terrace')) expect(bare).toBe(0);
      expect(streak).toBe(0);
      // (a runner is behind the wall's foot or over the edge before a bolt is there; everywhere else the row must have seen hits)
      if (way !== 'runs straight away' || name === 'open ground') expect(hits).toBeGreaterThan(0.6 * fans);
      if (way === 'runs straight away' && name === 'open ground') expect(disc).toBeGreaterThan(0.6 * hits); // (what the disc alone does not say)
    }
});

it('no burning ground near the place where he then hangs, or beside a shrine: his bolts are marked there too, and nothing burns', () => {
  let nearest = Infinity;
  let under = 0;
  for (const way of WAYS)
    for (const { w, hangs } of thirty(way)) {
      expect(unfair(w)).toEqual([]);
      expect(hangs).toHaveLength(discs(w).length);
      const dead = new Set(discs(w).filter((t) => !burns(t)).map((t) => JSON.stringify(centre(t))));
      for (const h of hangs) if (dead.has(JSON.stringify(h.a))) under++; else nearest = Math.min(nearest, distXZ(h.a, h.at));
    }
  console.log(`[disc] the nearest place that burns to the place where he then hangs: ${nearest.toFixed(2)} m; ${under} marks where nothing burns`);
  expect(nearest).toBeGreaterThanOrEqual(CLOSE.clean - SAME);
  expect(under).toBeGreaterThan(0);

  // (beside a shrine he casts only at a player who struck him: one spell for each hit)
  // (where one of the outer bolts comes down: seen in a fight without the shrine)
  const bare = meet(0).w;
  bare.run(30, () => facing(bare), () => landings(bare).length >= 3);
  const shrine = { ...landings(bare).map((l) => l.pos).sort((a, b) => distXZ(b, bare.player.pos) - distXZ(a, bare.player.pos))[0], y: 0 };
  const { w } = meet(0, { level: flat({ extra: { checkpoints: [{ pos: shrine, yaw: 0, shrine: true } as never] } }) });
  for (let k = 0; k < 8; k++) {
    w.run(4, () => facing(w));
    hitBy(w, 1);
    w.run(6, () => facing(w));
  }
  const beside = discs(w).filter((t) => distXZ(centre(t), shrine) < SORCERER.shrineClear);
  const close = Math.min(...discs(w).filter(burns).map((t) => distXZ(centre(t), shrine)));
  console.log(`[floor] beside a shrine: ${discs(w).length} marks, ${beside.length} of them nearer than ${SORCERER.shrineClear} m; the nearest that burns ${close.toFixed(2)} m from it`);
  expect(unfair(w)).toEqual([]);
  expect(beside.length).toBeGreaterThan(0);
  expect(beside.some(burns)).toBe(false);
  expect(close).toBeGreaterThanOrEqual(SORCERER.shrineClear);
});

it('the announced place is where the bolt really comes down: over flat ground, a slope of 1 in 4 and steps of 0.7 m', () => {
  const GROUNDS: [string, Height][] = [
    ['flat ground', () => 0],
    ['a slope of 1 in 4', (_, z) => z / 4],
    ['steps of 0.7 m', (_, z) => (Math.floor(z / 3) % 2 === 0 ? 0 : 0.7)],
  ];
  for (const [name, ground] of GROUNDS) {
    let [n, most] = [0, 0];
    for (const way of ['stands', 'runs across'] as const)
      for (const { w } of fights(way, 10, { ground }))
        for (const l of landings(w)) {
          if (!l.tell) continue;
          n++;
          most = Math.max(most, dist3(l.pos, centre(l.tell)));
        }
    console.log(`[disc] over ${name}: ${n} announced bolts came down, at most ${most.toFixed(3)} m from the announced place`);
    expect(n).toBeGreaterThanOrEqual(10);
    expect(most).toBeLessThanOrEqual(0.15);
  }
});
