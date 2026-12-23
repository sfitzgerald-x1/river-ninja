import * as T from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Actor, type BossId, type CharacterView, FIXED_DT, type Fort, type GameEvents, type GroundSampler, type Level, type SimContext, type Solid } from '../../core/contract';
import type { EventBus } from '../../core/events';
import { type Box3, box3, type Vec3 } from '../../core/math';
import type { PhysicsWorld } from '../../core/physics';
import { setup } from '../../mechanics/boss/master/testkit';
import { court } from '../../mechanics/empress/testkit';
import { EMPRESS } from '../../mechanics/shared/tuning';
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
interface Tally { fires: number; places: number; hits: number; worst: number; bad: string[]; raised: number }
const tally = (): Tally => ({ fires: 0, places: 0, hits: 0, worst: 0, bad: [], raised: 0 });
const say = (what: string, all: Solid[], t: Tally) => console.log(`${what}: ${all.length} pieces, ${t.fires} fires, ${t.places} places, ${t.hits} hit (${t.raised} off the floor), farthest flame ${t.worst.toFixed(2)} m, ${t.bad.length} without`);

describe('her closing ring in her own court', () => {
  /** `gates`: open; shut while the ring warns; or shut before it. */
  const run = (gates: 'open' | 'shutting' | 'shut') => {
    const { spawn, fort, level: l } = level('dragonEmpress'), w = court({ level: l, playerAt: { x: spawn.pos.x, y: spawn.pos.y, z: spawn.pos.z - 6 }, stub: true }), { sim } = w, y = fort.courtyard.min.y; w.step(); w.engage(); w.step();
    let t = sim.time; const floor = sim.physics.terrainHeight(spawn.pos.x, spawn.pos.z), all = pieces(l, fort, floor - y + 1), fx = effects(sim, l, () => t, spawn.pos), out = tally(), views = [w.player.view(), w.empress.view()] as CharacterView[];
    const doors: Solid[] = [fort.gate!, ...(fort.wards ?? [])].map((box, i) => ({ id: 970000 + i, box, material: 'stone' })), her = w.empress as unknown as { warnRing(c: SimContext, P: Vec3): void; release(c: SimContext, pat: 'ring', P: Vec3, r: unknown): void; updateEffects(c: SimContext): void; effects: { tellId?: number }[]; pendingRelease: { ring: unknown } | null };
    const round3 = [...all.map(s => s.box), ...(gates === 'open' ? [] : doors.map(d => d.box))], spots: Vec3[] = [];
    for (const b of round3) for (const off of FINE ? [0.35, 0.8, 1.6] : [0.35, 1.2]) for (const p of round(b, off, FINE ? 0.7 : 0.9)) if (inside(fort, p)) for (const h of FINE ? [0, 0.3, 0.59] : [0, 0.59]) spots.push({ x: p.x + 0.013, y: floor + h, z: p.z + 0.007 }); // (a little off the grid: exactly on one of her 96 measuring rays, a line without width, her reach is another than on both its sides)
    const centres = round3.flatMap(b => (FINE ? [1, 3, 5.5] : [1, 4]).flatMap(off => round(b, off, FINE ? 4 : 6))).filter(p => inside(fort, p));
    for (const c of centres) {
      sim.physics.setDynamicSolids(gates === 'shut' ? doors : []); const P = { x: c.x, y: floor, z: c.z }; if (!sim.physics.isFree(body(P))) continue;
      const hit: Vec3[] = [], actors = spots.filter(p => Math.hypot(p.x - c.x, p.z - c.z) < 9.2).map((p, i) => ({ id: 5000 + i, faction: 'player', pos: p, alive: () => true, bounds: () => box3(p.x - 0.3, p.y, p.z - 0.3, p.x + 0.3, p.y + 1.7, p.z + 0.3), receiveHit: () => { hit.push(p); return { applied: false, evaded: true, damage: 0, killed: false }; } })) as unknown as Actor[];
      const base = w.ctx(), ctx = () => Object.assign(Object.create(base) as SimContext, { time: t, actors }), draw = (dt: number) => fx.vfx.update(dt, views, t, []);
      her.warnRing(ctx(), P); const ring = her.pendingRelease!.ring; draw(FIXED_DT); t += 0.35; draw(0.35); if (gates !== 'open') sim.physics.setDynamicSolids(doors);
      const free = new Set(actors.filter(a => sim.physics.isFree(body(a.pos)))); actors.splice(0, actors.length, ...free); out.places += actors.length; out.fires++;
      t += 0.35; her.pendingRelease = null; her.release(ctx(), 'ring', P, ring); const lit = t, tellId = her.effects[0].tellId;
      while (t < lit + EMPRESS.ring.closeTime - 1.5 * FIXED_DT) {
        hit.length = 0; her.updateEffects(ctx()); draw(FIXED_DT);
        for (const p of hit) { const d = fx.nearest(p); out.hits++; if (p.y > floor) out.raised++; out.worst = Math.max(out.worst, d); if (!(d <= 0.5)) out.bad.push(`ring at ${c.x.toFixed(1)}, ${c.z.toFixed(1)}: he at ${p.x.toFixed(2)}, ${p.z.toFixed(2)}, ${(p.y - floor).toFixed(1)} up, ${(t - lit).toFixed(2)} s: nearest ${d.toFixed(2)}`); }
        t += FIXED_DT;
      }
      her.effects.length = 0; sim.events.emit('groundTellEnd', { ownerId: spawn.id, tellId: tellId! }); for (let i = 0; i < 3; i++) { t += 0.2; draw(0.2); } expect(fx.flames(), 'nothing left of it').toBe(0);
    }
    say(`her ring, gates ${gates}`, all, out); expect(all.length).toBeGreaterThan(3); expect(out.hits).toBeGreaterThan(2000); expect(out.raised).toBeGreaterThan(1000); expect(out.bad.slice(0, 8), `${out.bad.length} of ${out.hits}`).toEqual([]);
  };
  for (const gates of ['open', 'shutting', 'shut'] as const) it(`every hit has a flame within half a metre: gates ${gates}`, () => run(gates), 300_000);
});

describe('her line in her own court', () => {
  it('every hit has a flame within half a metre: beside and behind each piece, on the floor and in a jump, gates open and shutting', () => {
    const { spawn, fort, level: l } = level('dragonEmpress'), w = court({ level: l, playerAt: { x: spawn.pos.x, y: spawn.pos.y, z: spawn.pos.z - 6 }, stub: true }), { sim } = w; w.step(); w.engage(); w.step();
    let t = sim.time; const floor = sim.physics.terrainHeight(spawn.pos.x, spawn.pos.z), all = pieces(l, fort, floor - fort.courtyard.min.y + 1), fx = effects(sim, l, () => t, spawn.pos), out = tally(), views = [w.player.view(), w.empress.view()] as CharacterView[];
    const doors: Solid[] = [fort.gate!, ...(fort.wards ?? [])].map((box, i) => ({ id: 970000 + i, box, material: 'stone' })), her = w.empress as unknown as { pos: Vec3; release(c: SimContext, pat: 'line', P: Vec3): void; updateEffects(c: SimContext): void; effects: { a: Vec3; b: Vec3 }[]; ignite: unknown }; her.ignite = () => null; // (the ground it leaves burning is not this line)
    for (const gates of [false, true]) for (const b of [...all.map(s => s.box), ...(gates ? doors.map(d => d.box) : [])]) for (const off of FINE ? [0.6, 1.5, 3] : [0.6, 2]) for (const c of round(b, off, FINE ? 1.5 : 3)) {
      sim.physics.setDynamicSolids([]); const P = { x: c.x + 0.013, y: floor, z: c.z + 0.007 }; if (!inside(fort, c) || !sim.physics.isFree(body(P))) continue;
      for (let k = 0; k < (FINE ? 8 : 4); k++) {
        const turn = k * Math.PI / (FINE ? 8 : 4); sim.physics.setDynamicSolids([]); Object.assign(her.pos, { x: P.x + 6 * Math.sin(turn), y: floor, z: P.z + 6 * Math.cos(turn) }); const hit: Vec3[] = [], actors: Actor[] = [], base = w.ctx(), ctx = () => Object.assign(Object.create(base) as SimContext, { time: t, actors, player: null });
        her.release(ctx(), 'line', P); const line = her.effects[0]; if (!line) continue; const { a, b: e } = line, len = Math.hypot(e.x - a.x, e.z - a.z), dx = len > 0.01 ? (e.x - a.x) / len : 1, dz = len > 0.01 ? (e.z - a.z) / len : 0, H = EMPRESS.line.halfWidth + 0.3; fx.vfx.update(FIXED_DT, views, t, []); if (gates) sim.physics.setDynamicSolids(doors);
        for (let u = -H; u <= len + H; u += 0.45) for (const v of [-0.98, -0.6, 0, 0.6, 0.98]) for (const h of FINE ? [0, 0.3, 0.59] : [0, 0.59]) { const p = { x: a.x + dx * u - dz * v * H, y: floor + h, z: a.z + dz * u + dx * v * H }; if (inside(fort, p) && sim.physics.isFree(body(p))) actors.push({ id: 5000 + actors.length, faction: 'player', pos: p, alive: () => true, bounds: () => box3(p.x - 0.3, p.y, p.z - 0.3, p.x + 0.3, p.y + 1.7, p.z + 0.3), receiveHit: () => { hit.push(p); return { applied: false, evaded: true, damage: 0, killed: false }; } } as unknown as Actor); }
        out.fires++; out.places += actors.length; t += EMPRESS.line.telegraph; her.updateEffects(ctx()); fx.vfx.update(FIXED_DT, views, t, []);
        for (const p of hit) { const d = fx.nearest(p); out.hits++; if (p.y > floor) out.raised++; out.worst = Math.max(out.worst, d); if (!(d <= 0.5)) out.bad.push(`through ${P.x.toFixed(1)}, ${P.z.toFixed(1)} turn ${k}${gates ? ', gates shutting' : ''}: he at ${p.x.toFixed(2)}, ${p.z.toFixed(2)}, ${(p.y - floor).toFixed(1)} up: nearest ${d.toFixed(2)}`); }
        her.effects.length = 0; for (let i = 0; i < 3; i++) { t += 0.2; fx.vfx.update(0.2, views, t, []); }
      }
    }
    say('her line', all, out); expect(out.hits).toBeGreaterThan(2000); expect(out.raised).toBeGreaterThan(1000); expect(out.bad.slice(0, 8), `${out.bad.length} of ${out.hits}`).toEqual([]);
  }, 300_000);
});

describe('the Shogun\'s line in his own temple', () => {
  it('every hit has a flame within half a metre: behind and beside each pillar, wall and brazier, on top of it, and in a jump', () => {
    const { spawn, fort, level: l } = level('shogun'), w = setup({ x: spawn.pos.x, y: spawn.pos.y, z: spawn.pos.z - 6 }, spawn, l), { sim } = w; w.run(0.05); let t = sim.time;
    const floor = sim.physics.terrainHeight(spawn.pos.x, spawn.pos.z), all = pieces(l, fort, floor - fort.courtyard.min.y + 0.5), fx = effects(sim, l, () => t, spawn.pos), out = tally(), L = EMPRESS.line, low = all.filter(s => s.box.max.y < floor + 3); let onTop = 0;
    const him = w.master as unknown as { pos: Vec3; yaw: number; floorY: number; castLine: { a: Vec3; b: Vec3 }; lineTellPending: number; startLine(c: SimContext): void; lightLine(c: SimContext, ln: unknown): void; ignite: unknown; deal: unknown }; him.ignite = () => null; let dealt = false; him.deal = () => { dealt = true; return 'applied'; }; him.floorY = floor;
    const mute = { emit() {} }, draw = (dt: number) => fx.vfx.update(dt, [w.player.view(), w.master.view()] as CharacterView[], t, []);
    for (const s of all) { const small = low.includes(s); for (const off of FINE ? (small ? [0.6, 1.3, 2.5] : [0.7, 2.5]) : small ? [0.6, 1.6] : [1.5]) for (const c of round(s.box, off, FINE ? (small ? 0.8 : 3.5) : small ? 1.3 : 6)) {
      if (!inside(fort, c) || !sim.physics.isFree(body({ x: c.x, y: floor, z: c.z }))) continue; const turns = small && FINE ? 16 : 8;
      for (let k = 0; k < turns; k++) {
        Object.assign(him.pos, { x: c.x, y: floor, z: c.z }); him.yaw = k * Math.PI * 2 / turns; const base = w.ctx(), ctx = (events: unknown) => Object.assign(Object.create(base) as SimContext, { time: t, events }); him.startLine(ctx(sim.events)); const line = him.castLine, dx = line.b.x - line.a.x, dz = line.b.z - line.a.z, len = Math.hypot(dx, dz), pending = him.lineTellPending; if (len < 0.3) { sim.events.emit('groundTellCancel', { ownerId: spawn.id, tellId: pending }); continue; }
        draw(FIXED_DT); t += L.telegraph; const hits: { p: Vec3; up: number }[] = [];
        for (let u = 0.05; u < len; u += FINE ? 0.4 : 0.55) for (const v of [-0.98, -0.6, 0, 0.6, 0.98]) {
          const x = line.a.x + dx * u / len - dz / len * v * L.halfWidth, z = line.a.z + dz * u / len + dx / len * v * L.halfWidth, near = all.some(q => x > q.box.min.x - 1.5 && x < q.box.max.x + 1.5 && z > q.box.min.z - 1.5 && z < q.box.max.z + 1.5); if (!near) continue;
          const top = sim.physics.groundHeight(x, z, floor + 3).y; for (const h of [0, 0.6, 1.2, 1.79]) { const p = { x, y: top + h, z }; if (!sim.physics.isFree(body(p))) continue; out.places++; Object.assign(w.player.pos, p); dealt = false; him.lineTellPending = 0; him.lightLine(ctx(mute), line); if (dealt) { hits.push({ p, up: top + h - floor }); if (top > floor + 0.5) onTop++; } }
        }
        him.lineTellPending = pending; out.fires++; Object.assign(w.player.pos, { x: line.a.x, y: floor, z: line.a.z }); him.lightLine(ctx(sim.events), line); draw(FIXED_DT);
        for (const { p, up } of hits) { const d = fx.nearest(p); out.hits++; if (up > 0.01) out.raised++; out.worst = Math.max(out.worst, d); if (!(d <= 0.5)) out.bad.push(`${s.tag} at ${s.box.min.x.toFixed(1)}, ${s.box.min.z.toFixed(1)}; from ${c.x.toFixed(2)}, ${c.z.toFixed(2)} turn ${k}/${turns}: he at ${p.x.toFixed(2)}, ${p.z.toFixed(2)}, ${up.toFixed(1)} up: nearest ${d.toFixed(2)}`); }
        for (let i = 0; i < 3; i++) { t += 0.2; draw(0.2); }
      } } }
    say('his line', all, out); console.log(`  of them on a top: ${onTop}; low pieces: ${low.length}`); expect(low.length).toBeGreaterThan(0); expect(onTop).toBeGreaterThan(50); expect(out.hits).toBeGreaterThan(2000); expect(out.bad.slice(0, 8), `${out.bad.length} of ${out.hits}`).toEqual([]);
  }, 300_000);
});
