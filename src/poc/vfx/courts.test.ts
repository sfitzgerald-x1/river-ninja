import * as T from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Actor, type BossId, type CharacterView, FIXED_DT, type Fort, type GameEvents, type GroundSampler, type Level, type SimContext, type Solid } from '../../core/contract';
import type { EventBus } from '../../core/events';
import { type Box3, box3, type Vec3 } from '../../core/math';
import { GateController } from '../../core/gates';
import type { PhysicsWorld } from '../../core/physics';
import { engage, setup } from '../../mechanics/boss/master/testkit';
import { court } from '../../mechanics/empress/testkit';
import { fireField } from '../../mechanics/shared/fire';
import { EMPRESS, SHOGUN_MASTER } from '../../mechanics/shared/tuning';
import { InkVfx } from '../../render/vfx/index';
import { buildJourney } from '../../world/ascent/journey';

// THE FINISH LINE for the fire (the captain, #587): what really stands in the two courts of the built level, every piece of it. The player on the
// ground, in a jump and on every top, beside and behind each piece; the bosses' own damage says who is hit; and wherever somebody is, a flame must
// burn within half a metre of him on that very step. (Pieces that stand in neither court are a known limit, not tested here.)
// (every run: each piece, coarsely; COURTS=fine: closer steps, minutes)
const FINE = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env?.COURTS === 'fine';
afterEach(() => vi.unstubAllGlobals());
let built: Level | undefined;
const level = (boss: BossId) => {
  built ??= buildJourney(1); const spawn = built.spawns.enemies.find(e => e.boss === boss)!, fort = built.forts.find(f => f.bossSpawnId === spawn.id)!;
  return { spawn, fort, level: { ...built, spawns: { ...built.spawns, enemies: [{ ...spawn, pos: { ...spawn.pos } }] } } as Level };
};
/** Every solid in or round his court that rises over `eye` m, where a sight line at that height can meet it. */
function pieces(l: Level, fort: Fort, eye: number): Solid[] {
  const c = fort.sealInside ?? fort.courtyard, y = c.min.y; return l.solids.filter(({ box: b }) => b.max.x > c.min.x - 1 && b.min.x < c.max.x + 1 && b.max.z > c.min.z - 1 && b.min.z < c.max.z + 1 && b.max.y > y + eye && b.min.y < y + 3);
}
/** Places along the outline of `b`, `off` m out from it, about `apart` m from each other. */
function round(b: Box3, off: number, apart: number): { x: number; z: number }[] {
  const x0 = b.min.x - off, x1 = b.max.x + off, z0 = b.min.z - off, z1 = b.max.z + off, all: { x: number; z: number }[] = [], side = (ax: number, az: number, bx: number, bz: number) => { const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / apart)); for (let i = 0; i < n; i++) all.push({ x: ax + (bx - ax) * i / n, z: az + (bz - az) * i / n }); };
  side(x0, z0, x1, z0); side(x1, z0, x1, z1); side(x1, z1, x0, z1); side(x0, z1, x0, z0); return all;
}
const inside = (f: Fort, p: { x: number; z: number }) => { const c = f.sealInside ?? f.courtyard; return p.x > c.min.x + 0.35 && p.x < c.max.x - 0.35 && p.z > c.min.z + 0.35 && p.z < c.max.z - 0.35; };
const body = (p: Vec3) => box3(p.x - 0.3, p.y + 0.02, p.z - 0.3, p.x + 0.3, p.y + 1.7, p.z + 0.3);

/** The real effects on that court, on a clock of the test's own; `flames`: the foot of every flame drawn this frame. */
function effects(sim: { events: EventBus<GameEvents>; physics: PhysicsWorld }, l: Level, clock: () => number, at: Vec3) {
  const paper = new Proxy({ canvas: {}, globalAlpha: 1, createRadialGradient: () => ({ addColorStop() {} }) } as Record<string, unknown>, { get: (t, k) => Reflect.get(t, k) ?? (() => {}) });
  vi.stubGlobal('Path2D', class {}); vi.stubGlobal('document', { createElement: () => ({ getContext: () => paper }) });
  const vfx = new InkVfx(), camera = new T.PerspectiveCamera(60, 16 / 9, 0.1, 400); camera.position.set(at.x, at.y + 8, at.z - 14); camera.lookAt(at.x, at.y, at.z); camera.updateMatrixWorld(true); vfx.attach(sim.events, clock); vfx.init(new T.Scene(), camera); vfx.setLevel(l); vfx.setPhysics(sim.physics);
  vfx.setGroundSampler(((x: number, z: number, y = 0) => ({ y: sim.physics.groundHeight(x, z, y + 0.1).y, normal: { x: 0, y: 1, z: 0 } })) as unknown as GroundSampler);
  const { mesh } = (vfx as unknown as { lowFire: { mesh: T.Mesh<T.InstancedBufferGeometry> } }).lowFire;
  const nearest = (p: { x: number; z: number }) => { const foot = mesh.geometry.getAttribute('aFoot'); let d = Infinity; for (let i = 0; i < (mesh.visible ? mesh.geometry.instanceCount : 0); i++) d = Math.min(d, Math.hypot(foot.getX(i) - p.x, foot.getZ(i) - p.z)); return d; };
  return { vfx, nearest, flames: () => mesh.visible ? mesh.geometry.instanceCount : 0 };
}
/** What the game's own gate controller makes solid once his fight has begun: the gate's leaves, and the Empress's wards. */
function shutBy(boss: BossId): Solid[] {
  const { spawn, fort, level: l } = level(boss), at = { x: spawn.pos.x, y: spawn.pos.y, z: spawn.pos.z - 6 }, w = boss === 'shogun' ? setup(at, spawn, l) : court({ level: l, playerAt: at, stub: true }), physics = w.sim.physics, set = physics.setDynamicSolids.bind(physics); let solids: Solid[] = [];
  physics.setDynamicSolids = list => { solids = [...list]; set(list); }; const gates = new GateController(w.sim); solids = []; w.sim.events.emit('bossEngaged', { enemyId: spawn.id, fortId: fort.id, name: '', boss } as GameEvents['bossEngaged']); gates.step(); return solids.filter(q => q.group === fort.id && q.tag !== 'seal'); // (the way onward, shut from the start, lies outside the court)
}
/** Every place he can stand on a top in this court: the middle and the corners of each solid's upper side, where his body has room. */
function tops(l: Level, fort: Fort, physics: PhysicsWorld, floor: number): Vec3[] {
  const all: Vec3[] = []; for (const { box: b } of l.solids) for (const [u, v] of [[0.5, 0.5], [0, 0], [0, 1], [1, 0], [1, 1]]) { const p = { x: b.min.x + 0.1 + (b.max.x - b.min.x - 0.2) * u, y: b.max.y, z: b.min.z + 0.1 + (b.max.z - b.min.z - 0.2) * v }; if (p.y > floor + 0.05 && inside(fort, p) && physics.isFree(body({ ...p, y: p.y + 0.02 }))) all.push(p); } return all;
}
/** Ground a boss has set alight (`patches`, his fire field's own views) with people all over it: on the floor, in a jump, on what stands there. By the
 *  field's own damage whoever is burnt has a flame within half a metre, on that step, until it goes out by itself; the last ones step in 0.45 s before that. */
function burnOn(o: { sim: { physics: PhysicsWorld }; ctx: (actors: Actor[]) => SimContext; fx: ReturnType<typeof effects>; views: CharacterView[]; floor: number; heights: number[]; now: () => number; wait: (dt: number) => void; out: Tally; where: string }) {
  const field = fireField(o.sim.physics), lit = field.views().filter(q => q.faction === 'enemy'), hit: Vec3[] = [], people: Actor[] = [], last: Actor[] = []; const out = () => { field.clear(o.ctx([])); for (let i = 0; i < 3; i++) { o.wait(0.2); o.fx.vfx.update(0.2, o.views, o.now(), [], []); } return lit.length; }; if (!lit.length) return out();
  for (const q of lit) for (const [f, n] of [[0, 1], [0.45, 6], [0.8, 8], [0.995, 12]]) for (let k = 0; k < n; k++) { const a = (k + 0.37) * 2 * Math.PI / n, x = q.pos.x + f * q.radius * Math.cos(a), z = q.pos.z + f * q.radius * Math.sin(a), top = o.sim.physics.groundHeight(x, z, o.floor + 3).y; for (const y of new Set([o.floor, top])) for (const h of o.heights) { const p = { x, y: y + h, z }; if (o.sim.physics.isFree(body(p))) for (const crowd of [people, last]) crowd.push({ id: someone++, faction: 'player', pos: p, alive: () => true, bounds: () => box3(x - 0.3, p.y, z - 0.3, x + 0.3, p.y + 1.7, z + 0.3), receiveHit: () => { hit.push(p); return { applied: false, evaded: true, damage: 0, killed: false }; } } as unknown as Actor); } }
  o.out.fires += lit.length; o.out.places += people.length;
  // (his ticks 0.35 s after one steps in, hers as it lights after 0.5 s; then one a second. His patches age by the step's own `dt`, hers by the
  // clock: both move together)
  const burns = lit[0].duration - lit[0].age, burning = () => field.views().filter(q => q.faction === 'enemy').length; let age = 0; expect(new Set(lit.map(q => q.duration - q.age)).size, 'all lit at once').toBe(1);
  for (let i = 0; burning() > 0; i++) {
    expect(age, 'it goes out by itself').toBeLessThan(burns + 0.1);
    const early = [FIXED_DT, 0.34, 0.02, 0.15, 0.02], coming = burns - 0.45 - age, dt = i < early.length ? early[i] : coming > 1e-6 ? Math.min(i % 2 ? 0.85 : 0.15, coming) : FIXED_DT;
    o.wait(dt); age += dt; hit.length = 0; field.update(Object.assign(o.ctx(age > burns - 0.46 ? [...people, ...last] : people), { dt })); o.fx.vfx.update(dt, o.views, o.now(), [], field.views()); if (age > burns - 0.2) o.out.late += hit.length;
    for (const p of hit) { const d = o.fx.nearest(p); o.out.hits++; if (p.y > o.floor + 0.01) o.out.raised++; o.out.worst = Math.max(o.out.worst, d); if (!(d <= 0.5)) o.out.bad.push(`${o.where}, he at ${p.x.toFixed(2)}, ${p.z.toFixed(2)}, ${(p.y - o.floor).toFixed(1)} up: nearest ${d.toFixed(2)}`); }
  }
  return out();
}
/** (each of them once: a tick's pause is his own) */
let someone = 7000;
interface Tally { /** hits in the last 0.2 s before a patch went out */ late: number; fires: number; places: number; hits: number; worst: number; bad: string[]; raised: number }
const tally = (): Tally => ({ late: 0, fires: 0, places: 0, hits: 0, worst: 0, bad: [], raised: 0 });
const say = (what: string, all: Solid[], t: Tally) => console.log(`${what}: ${all.length} pieces, ${t.fires} fires, ${t.places} places, ${t.hits} hit (${t.raised} off the floor), farthest flame ${t.worst.toFixed(2)} m, ${t.bad.length} without${t.late ? `; ${t.late} hit in its last 0.2 s` : ''}`);

describe('her closing ring in her own court', () => {
  /** `gates`: open; shut while the ring warns; or shut before it. */
  const run = (gates: 'open' | 'shutting' | 'shut') => {
    const doors = shutBy('dragonEmpress'), { spawn, fort, level: l } = level('dragonEmpress'), w = court({ level: l, playerAt: { x: spawn.pos.x, y: spawn.pos.y, z: spawn.pos.z - 6 }, stub: true }), { sim } = w, y = fort.courtyard.min.y; w.step(); w.engage(); w.step();
    let t = sim.time; const floor = sim.physics.terrainHeight(spawn.pos.x, spawn.pos.z), all = pieces(l, fort, floor - y + 1), fx = effects(sim, l, () => t, spawn.pos), out = tally(), views = [w.player.view(), w.empress.view()] as CharacterView[];
    const high = tops(l, fort, sim.physics, floor), ground = tally(); let onTop = 0, stood = 0; expect(doors).toHaveLength(1 + fort.wards!.length); const her = w.empress as unknown as { warnRing(c: SimContext, P: Vec3): void; release(c: SimContext, pat: 'ring', P: Vec3, r: unknown): void; updateEffects(c: SimContext): void; effects: { tellId?: number }[]; pendingRelease: { ring: unknown } | null };
    const round3 = [...all.map(s => s.box), ...(gates === 'open' ? [] : doors.map(d => d.box))], spots: Vec3[] = [];
    for (const b of round3) for (const off of FINE ? [0.35, 0.8, 1.6] : [0.35, 1.2]) for (const p of round(b, off, FINE ? 0.7 : 0.9)) if (inside(fort, p)) for (const h of FINE ? [0, 0.3, 0.59] : [0, 0.59]) spots.push({ x: p.x + 0.013, y: floor + h, z: p.z + 0.007 }); // (a little off the grid: exactly on one of her 96 measuring rays, a line without width, her reach is another than on both its sides)
    for (const p of high) for (const h of [0.02, 0.59]) spots.push({ ...p, y: p.y + h });
    const centres = round3.flatMap(b => (FINE ? [1, 3, 5.5] : [1, 4]).flatMap(off => round(b, off, FINE ? 4 : 6))).filter(p => inside(fort, p));
    for (const c of centres) {
      sim.physics.setDynamicSolids(gates === 'shut' ? doors : []); const P = { x: c.x, y: floor, z: c.z }; if (!sim.physics.isFree(body(P))) continue;
      const hit: Vec3[] = [], actors = spots.filter(p => Math.hypot(p.x - c.x, p.z - c.z) < 9.2).map((p, i) => ({ id: 5000 + i, faction: 'player', pos: p, alive: () => true, bounds: () => box3(p.x - 0.3, p.y, p.z - 0.3, p.x + 0.3, p.y + 1.7, p.z + 0.3), receiveHit: () => { hit.push(p); return { applied: false, evaded: true, damage: 0, killed: false }; } })) as unknown as Actor[];
      const base = w.ctx(), ctx = () => Object.assign(Object.create(base) as SimContext, { time: t, actors }), draw = (dt: number) => fx.vfx.update(dt, views, t, []);
      her.warnRing(ctx(), P); const ring = her.pendingRelease!.ring; draw(FIXED_DT); t += 0.35; draw(0.35); if (gates !== 'open') sim.physics.setDynamicSolids(doors);
      const free = new Set(actors.filter(a => sim.physics.isFree(body(a.pos)))); actors.splice(0, actors.length, ...free); out.places += actors.length; out.fires++; stood += actors.filter(a => a.pos.y > floor + 0.7).length;
      t += 0.35; her.pendingRelease = null; her.release(ctx(), 'ring', P, ring); const lit = t, tellId = her.effects[0].tellId; // (to its very last step: until she has dropped it herself)
      while (her.effects.length) {
        hit.length = 0; her.updateEffects(ctx()); draw(FIXED_DT);
        for (const p of hit) { const d = fx.nearest(p); out.hits++; if (p.y > floor) out.raised++; if (p.y > floor + 0.7) onTop++; out.worst = Math.max(out.worst, d); if (!(d <= 0.5)) out.bad.push(`ring at ${c.x.toFixed(1)}, ${c.z.toFixed(1)}: he at ${p.x.toFixed(2)}, ${p.z.toFixed(2)}, ${(p.y - floor).toFixed(1)} up, ${(t - lit).toFixed(2)} s: nearest ${d.toFixed(2)}`); }
        t += FIXED_DT;
      }
      expect(t).toBeGreaterThan(lit + EMPRESS.ring.closeTime - 0.001); void tellId; burnOn({ sim, ctx: a => Object.assign(Object.create(base) as SimContext, { time: t, actors: a }), fx, views, floor, heights: [0, 0.59], now: () => t, wait: dt => { t += dt; }, out: ground, where: `where a ring closed, ${c.x.toFixed(1)}, ${c.z.toFixed(1)}` }); expect(fx.flames(), 'nothing left of it').toBe(0);
    }
    say(`her ring, gates ${gates}`, all, out); say('  the ground it leaves burning', all, ground); console.log(`  on ${high.length} places on tops she reached ${stood} times: ${onTop} hit`); expect(high.length).toBeGreaterThan(20); expect(stood).toBeGreaterThan(20); expect(onTop, 'her low fire hurts nobody up there').toBe(0);
    expect(ground.hits).toBeGreaterThan(200); expect(ground.late).toBeGreaterThan(100); expect(ground.bad.slice(0, 8), `${ground.bad.length} of ${ground.hits}`).toEqual([]); expect(all.length).toBeGreaterThan(3); expect(out.hits).toBeGreaterThan(2000); expect(out.raised).toBeGreaterThan(1000); expect(out.bad.slice(0, 8), `${out.bad.length} of ${out.hits}`).toEqual([]);
  };
  for (const gates of ['open', 'shutting', 'shut'] as const) it(`every hit has a flame within half a metre: gates ${gates}`, () => run(gates), 300_000);
});

describe('her line in her own court', () => {
  it('every hit has a flame within half a metre: beside and behind each piece, on the floor and in a jump, gates open, shutting and shut; and where it goes on burning', () => {
    const doors = shutBy('dragonEmpress'), ground = tally(), { spawn, fort, level: l } = level('dragonEmpress'), w = court({ level: l, playerAt: { x: spawn.pos.x, y: spawn.pos.y, z: spawn.pos.z - 6 }, stub: true }), { sim } = w; w.step(); w.engage(); w.step();
    let t = sim.time; const floor = sim.physics.terrainHeight(spawn.pos.x, spawn.pos.z), all = pieces(l, fort, floor - fort.courtyard.min.y + 1), fx = effects(sim, l, () => t, spawn.pos), out = tally(), views = [w.player.view(), w.empress.view()] as CharacterView[];
    const her = w.empress as unknown as { pos: Vec3; release(c: SimContext, pat: 'line', P: Vec3): void; updateEffects(c: SimContext): void; effects: { a: Vec3; b: Vec3 }[] }; let casts = 0;
    for (const state of ['open', 'shutting', 'shut']) { const gates = state !== 'open', before = state === 'shut' ? doors : []; for (const b of [...all.map(s => s.box), ...(gates ? doors.map(d => d.box) : [])]) for (const off of FINE ? [0.6, 1.5, 3] : [0.6, 2]) for (const c of round(b, off, FINE ? 1.5 : 3)) {
      sim.physics.setDynamicSolids(before); const P = { x: c.x + 0.013, y: floor, z: c.z + 0.007 }; if (!inside(fort, c) || !sim.physics.isFree(body(P))) continue;
      for (let k = 0; k < (FINE ? 8 : 4); k++) {
        const turn = k * Math.PI / (FINE ? 8 : 4); sim.physics.setDynamicSolids(before); Object.assign(her.pos, { x: P.x + 6 * Math.sin(turn), y: floor, z: P.z + 6 * Math.cos(turn) }); const hit: Vec3[] = [], actors: Actor[] = [], base = w.ctx(), ctx = () => Object.assign(Object.create(base) as SimContext, { time: t, actors, player: null });
        her.release(ctx(), 'line', P); const line = her.effects[0]; if (!line) continue; const { a, b: e } = line, len = Math.hypot(e.x - a.x, e.z - a.z), dx = len > 0.01 ? (e.x - a.x) / len : 1, dz = len > 0.01 ? (e.z - a.z) / len : 0, H = EMPRESS.line.halfWidth + 0.3; fx.vfx.update(FIXED_DT, views, t, []); if (gates) sim.physics.setDynamicSolids(doors);
        for (let u = -H; u <= len + H; u += 0.45) for (const v of [-0.98, -0.6, 0, 0.6, 0.98]) for (const h of FINE ? [0, 0.3, 0.59] : [0, 0.59]) { const p = { x: a.x + dx * u - dz * v * H, y: floor + h, z: a.z + dz * u + dx * v * H }; if (inside(fort, p) && sim.physics.isFree(body(p))) actors.push({ id: 5000 + actors.length, faction: 'player', pos: p, alive: () => true, bounds: () => box3(p.x - 0.3, p.y, p.z - 0.3, p.x + 0.3, p.y + 1.7, p.z + 0.3), receiveHit: () => { hit.push(p); return { applied: false, evaded: true, damage: 0, killed: false }; } } as unknown as Actor); }
        out.fires++; out.places += actors.length; t += EMPRESS.line.telegraph; her.updateEffects(ctx()); fx.vfx.update(FIXED_DT, views, t, []);
        for (const p of hit) { const d = fx.nearest(p); out.hits++; if (p.y > floor) out.raised++; out.worst = Math.max(out.worst, d); if (!(d <= 0.5)) out.bad.push(`through ${P.x.toFixed(1)}, ${P.z.toFixed(1)} turn ${k}, gates ${state}: he at ${p.x.toFixed(2)}, ${p.z.toFixed(2)}, ${(p.y - floor).toFixed(1)} up: nearest ${d.toFixed(2)}`); }
        her.effects.length = 0; if (casts++ % (FINE ? 4 : 12) === 0) burnOn({ sim, ctx: q => Object.assign(Object.create(base) as SimContext, { time: t, actors: q, player: null }), fx, views, floor, heights: [0, 0.59], now: () => t, wait: dt => { t += dt; }, out: ground, where: `her line through ${P.x.toFixed(1)}, ${P.z.toFixed(1)} turn ${k}, gates ${state}` }); else { fireField(sim.physics).clear(ctx()); for (let i = 0; i < 3; i++) { t += 0.2; fx.vfx.update(0.2, views, t, [], []); } }
      }
    } }
    say('her line', all, out); say('  the ground it leaves burning', all, ground); expect(ground.hits).toBeGreaterThan(200); expect(ground.late).toBeGreaterThan(100); expect(ground.bad.slice(0, 8), `${ground.bad.length} of ${ground.hits}`).toEqual([]); expect(out.hits).toBeGreaterThan(2000); expect(out.raised).toBeGreaterThan(1000); expect(out.bad.slice(0, 8), `${out.bad.length} of ${out.hits}`).toEqual([]);
  }, 400_000);
});

describe('the Shogun\'s line in his own temple', () => {
  const run = (door: 'open' | 'shutting' | 'shut') => {
    const doors = shutBy('shogun'), ground = tally(), { spawn, fort, level: l } = level('shogun'), w = setup({ x: spawn.pos.x, y: spawn.pos.y, z: spawn.pos.z - 6 }, spawn, l), { sim } = w; w.run(0.05); engage(w); w.step(); let t = sim.time, casts = 0;
    const floor = sim.physics.terrainHeight(spawn.pos.x, spawn.pos.z), all = [...pieces(l, fort, floor - fort.courtyard.min.y + 0.5), ...(door === 'open' ? [] : doors)], fx = effects(sim, l, () => t, spawn.pos), out = tally(), L = EMPRESS.line, low = all.filter(s => s.box.max.y < floor + 3); let onTop = 0;
    const him = w.master as unknown as { pos: Vec3; yaw: number; floorY: number; castLine: { a: Vec3; b: Vec3 }; lineTellPending: number; startLine(c: SimContext): void; lightLine(c: SimContext, ln: unknown): void; ignite(c: SimContext, at: Vec3, r?: number): void; deal: unknown }; const alight = him.ignite.bind(him); let dealt = false; him.deal = () => { dealt = true; return 'applied'; }; him.floorY = floor;
    const mute = { emit() {} }, draw = (dt: number) => fx.vfx.update(dt, [w.player.view(), w.master.view()] as CharacterView[], t, []);
    { const across = () => sim.physics.raycast({ x: 0, y: floor + 0.5, z: fort.gate!.min.z - 1.5 }, { x: 0, y: floor + 0.5, z: fort.gate!.max.z + 1.5 }); expect(doors.length).toBeGreaterThan(0); sim.physics.setDynamicSolids([]); expect(across(), 'the doorway, open').toBeNull(); sim.physics.setDynamicSolids(doors); expect(across(), 'shut').not.toBeNull(); }
    for (const s of all) { const small = low.includes(s); for (const off of FINE ? (small ? [0.6, 1.3, 2.5] : [0.7, 2.5]) : small ? [0.6, 1.6] : [1.5]) for (const c of round(s.box, off, FINE ? (small ? 0.8 : 3.5) : small ? 1.3 : 6)) {
      if (!inside(fort, c) || !sim.physics.isFree(body({ x: c.x, y: floor, z: c.z }))) continue; const turns = small && FINE ? 16 : 8;
      for (let k = 0; k < turns; k++) {
        sim.physics.setDynamicSolids(door === 'shut' ? doors : []); him.ignite = () => {}; Object.assign(him.pos, { x: c.x, y: floor, z: c.z }); him.yaw = k * Math.PI * 2 / turns; const base = w.ctx(), ctx = (events: unknown) => Object.assign(Object.create(base) as SimContext, { time: t, events }); him.startLine(ctx(sim.events)); const line = him.castLine, dx = line.b.x - line.a.x, dz = line.b.z - line.a.z, len = Math.hypot(dx, dz), pending = him.lineTellPending; if (len < 0.3) { sim.events.emit('groundTellCancel', { ownerId: spawn.id, tellId: pending }); continue; }
        draw(FIXED_DT); t += L.telegraph; if (door === 'shutting') sim.physics.setDynamicSolids(doors); const hits: { p: Vec3; up: number }[] = [];
        for (let u = 0.05; u < len; u += FINE ? 0.4 : 0.55) for (const v of [-0.98, -0.6, 0, 0.6, 0.98]) {
          const x = line.a.x + dx * u / len - dz / len * v * L.halfWidth, z = line.a.z + dz * u / len + dx / len * v * L.halfWidth, near = all.some(q => x > q.box.min.x - 1.5 && x < q.box.max.x + 1.5 && z > q.box.min.z - 1.5 && z < q.box.max.z + 1.5); if (!near) continue;
          const top = sim.physics.groundHeight(x, z, floor + 3).y; for (const h of [0, 0.6, 1.2, 1.79]) { const p = { x, y: top + h, z }; if (!sim.physics.isFree(body(p))) continue; out.places++; Object.assign(w.player.pos, p); dealt = false; him.lineTellPending = 0; him.lightLine(ctx(mute), line); if (dealt) { hits.push({ p, up: top + h - floor }); if (top > floor + 0.5) onTop++; } }
        }
        him.lineTellPending = pending; out.fires++; Object.assign(w.player.pos, { x: line.a.x, y: floor, z: line.a.z }); const burns = casts++ % (FINE ? 6 : 20) === 0; if (burns) him.ignite = alight; him.lightLine(ctx(sim.events), line); draw(FIXED_DT);
        for (const { p, up } of hits) { const d = fx.nearest(p); out.hits++; if (up > 0.01) out.raised++; out.worst = Math.max(out.worst, d); if (!(d <= 0.5)) out.bad.push(`${s.tag} at ${s.box.min.x.toFixed(1)}, ${s.box.min.z.toFixed(1)}; from ${c.x.toFixed(2)}, ${c.z.toFixed(2)} turn ${k}/${turns}: he at ${p.x.toFixed(2)}, ${p.z.toFixed(2)}, ${up.toFixed(1)} up: nearest ${d.toFixed(2)}`); }
        if (burns) burnOn({ sim, ctx: q => Object.assign(Object.create(base) as SimContext, { time: t, actors: q }), fx, views: [w.player.view(), w.master.view()] as CharacterView[], floor, heights: [0, 0.6, 1.2, 1.79], now: () => t, wait: dt => { t += dt; }, out: ground, where: `his line from ${c.x.toFixed(2)}, ${c.z.toFixed(2)} turn ${k}/${turns}` });
        else for (let i = 0; i < 3; i++) { t += 0.2; draw(0.2); }
      } } }
    say(`his line, door ${door}`, all, out); say('  the ground it leaves burning', all, ground); expect(ground.hits).toBeGreaterThan(200); expect(ground.late).toBeGreaterThan(100); expect(ground.bad.slice(0, 8), `${ground.bad.length} of ${ground.hits}`).toEqual([]); console.log(`  of them on a top: ${onTop}; low pieces: ${low.length}`); expect(low.length).toBeGreaterThan(0); expect(onTop).toBeGreaterThan(50); expect(out.hits).toBeGreaterThan(2000); expect(out.bad.slice(0, 8), `${out.bad.length} of ${out.hits}`).toEqual([]);
  };
  for (const door of ['open', 'shutting', 'shut'] as const) it(`every hit has a flame within half a metre: behind and beside each pillar, wall and brazier, on top of it, and in a jump; door ${door}`, () => run(door), 400_000);
});

describe('where their bolts come down', () => {
  it('hers: whoever burns there has a flame within half a metre, beside every piece, gates open and shut', () => {
    const doors = shutBy('dragonEmpress'), { spawn, fort, level: l } = level('dragonEmpress'), w = court({ level: l, playerAt: { x: spawn.pos.x, y: spawn.pos.y, z: spawn.pos.z - 6 }, stub: true }), { sim } = w; w.step(); w.engage(); w.step(); let t = sim.time;
    const floor = sim.physics.terrainHeight(spawn.pos.x, spawn.pos.z), all = pieces(l, fort, floor - fort.courtyard.min.y + 1), fx = effects(sim, l, () => t, spawn.pos), out = tally(), views = [w.player.view(), w.empress.view()] as CharacterView[], base = w.ctx(), her = w.empress as unknown as { boltLanded(c: SimContext, at: Vec3): void }, ctx = (actors: Actor[]) => Object.assign(Object.create(base) as SimContext, { time: t, actors, player: null });
    for (const solid of [[], doors]) { sim.physics.setDynamicSolids(solid); for (const b of [...all.map(q => q.box), ...solid.map(q => q.box)]) for (const off of [0.15, 0.7, 1.4]) for (const p of round(b, off, FINE ? 1.2 : 3)) { if (!inside(fort, p)) continue; her.boltLanded(ctx([]), { x: p.x + 0.013, y: floor + 0.1, z: p.z + 0.007 }); burnOn({ sim, ctx, fx, views, floor, heights: [0, 0.3, 0.59], now: () => t, wait: dt => { t += dt; }, out, where: `her bolt at ${p.x.toFixed(2)}, ${p.z.toFixed(2)}` }); } }
    say('her bolts', all, out); expect(out.fires).toBeGreaterThan(50); expect(out.hits).toBeGreaterThan(1000); expect(out.late).toBeGreaterThan(500); expect(out.bad.slice(0, 8), `${out.bad.length} of ${out.hits}`).toEqual([]);
  }, 300_000);
  for (const [name, radius] of [['his three bolts', SHOGUN_MASTER.fire.patchRadius], ['his fan', EMPRESS.fan.patchRadius]] as const) it(`${name} (${radius} m): the same, beside and on every pillar, wall and brazier, door open and shut`, () => {
    const doors = shutBy('shogun'), { spawn, fort, level: l } = level('shogun'), w = setup({ x: spawn.pos.x, y: spawn.pos.y, z: spawn.pos.z - 6 }, spawn, l), { sim } = w; w.run(0.05); engage(w); w.step(); let t = sim.time, onTop = 0;
    const floor = sim.physics.terrainHeight(spawn.pos.x, spawn.pos.z), all = pieces(l, fort, floor - fort.courtyard.min.y + 0.5), fx = effects(sim, l, () => t, spawn.pos), out = tally(), views = [w.player.view(), w.master.view()] as CharacterView[], base = w.ctx(), him = w.master as unknown as { ignite(c: SimContext, at: Vec3, r: number): void }, ctx = (actors: Actor[]) => Object.assign(Object.create(base) as SimContext, { time: t, actors });
    for (const solid of [[], doors]) { sim.physics.setDynamicSolids(solid); for (const { box: b } of [...all, ...solid]) { const small = b.max.y < floor + 3; for (const off of small ? [-0.35, 0.15, 0.5, 0.9] : [0.15, 0.7, 1.4]) for (const p of round(b, off, small ? 0.7 : FINE ? 1.2 : 3)) { if (!inside(fort, p)) continue; const y = sim.physics.groundHeight(p.x, p.z, floor + 2).y; him.ignite(ctx([]), { x: p.x + 0.013, y: y + 0.1, z: p.z + 0.007 }, radius); const n = burnOn({ sim, ctx, fx, views, floor, heights: [0, 0.6, 1.2, 1.79], now: () => t, wait: dt => { t += dt; }, out, where: `${name} at ${p.x.toFixed(2)}, ${p.z.toFixed(2)}, ${(y - floor).toFixed(1)} up` }); if (y > floor + 0.5) onTop += n; } } }
    say(name, all, out); console.log(`  of them on a brazier: ${onTop}`); expect(out.fires).toBeGreaterThan(50); expect(onTop).toBeGreaterThan(0); expect(out.hits).toBeGreaterThan(1000); expect(out.late).toBeGreaterThan(500); expect(out.bad.slice(0, 8), `${out.bad.length} of ${out.hits}`).toEqual([]);
  }, 300_000);
});
