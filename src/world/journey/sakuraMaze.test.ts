// The sakura maze before the Bandit King (sakuraMaze.ts): switched off it changes nothing; switched on, what it plants keeps to
// its own rules. How it stands in the valley, wall and keepers, is proved in sakuraMaze.built.test.ts.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../ascent/journey';
import { TEACHING_WAY, teachingHeavyProblems } from '../ascent/validate';
import { expectCaught, lateOwn, within, type LateOwn } from './latePieces.testkit';
import { SAKURA_GROUND_ON } from '../sakuraGround';
import { SAKURA_HIDDEN_ON } from './sakuraHidden';
import { KING_WALL, SAKURA_MAZE as S, SAKURA_MAZE_ON, SAKURA_STEPS_ON, sakuraTrail, WATCH_BEAMS } from './sakuraMaze';

const d2 = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const mid = (s: Level['solids'][number]) => [(s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2] as const;

describe('the sakura maze', () => {
  // (without the hidden path and its white: sakuraHidden.test.ts)
  const was = [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on, SAKURA_HIDDEN_ON.on];
  let off: Level, on: Level, own: LateOwn;
  beforeAll(() => {
    SAKURA_HIDDEN_ON.on = false;
    SAKURA_GROUND_ON.on = true; // (in both: what the maze itself adds is what differs)
    SAKURA_MAZE_ON.on = false; off = buildJourney(1);
    SAKURA_MAZE_ON.on = true; on = buildJourney(1);
    // (its own pieces by the ids it was given: the stretch, the palace, the village are built after it — latePieces.testkit.ts)
    own = lateOwn(on, (q) => !!q.checks.fights?.some((f) => f.key.startsWith('SM-')), 'sakura-maze');
  }, 600_000);
  afterAll(() => { [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on, SAKURA_HIDDEN_ON.on] = was; });

  it('takes no id from anything already built, moves nothing, and removes only what it says', () => {
    // (it does not only add: old trees and loose rocks give way, so what is left must be the build without it, less those)
    const back = (q: { id: number }) => (q.id >= own.solids[1] ? q.id - (own.solids[1] - own.solids[0]) : q.id);
    // (the gorge's rib, `valleyGorge.ts`: its front stone takes an unused id, and the maze frees some; so these stones are known by their place)
    const rib = (s: { tag?: string }) => s.tag === 'gorge-rib', ribs = (q: typeof on) => q.solids.filter(rib).map(({ id: _, ...s }) => s);
    expect(ribs(off).length).toBeGreaterThan(0);
    expect(ribs(on), 'the rib in the gorge').toEqual(ribs(off));
    expect(new Set(on.solids.map((s) => s.id)).size, 'an id used twice').toBe(on.solids.length);
    const now = new Map(on.solids.filter((s) => !within(s, own.solids) && !rib(s)).map((s) => [back(s), s]));
    const old = off.solids.filter((s) => !rib(s)), gone = old.filter((s) => !now.has(s.id)), had = new Set(old.map((s) => s.id));
    console.log(`SAKURA MAZE seed 1 removes: ${JSON.stringify(gone.reduce((m: Record<string, number>, s) => ({ ...m, [s.tag ?? s.material]: (m[s.tag ?? s.material] ?? 0) + 1 }), {}))}`);
    expect(gone.filter((s) => s.tag !== 'trunk' && s.tag !== 'rock' && s.tag !== 'outcrop')).toEqual([]); // (loose boulders on the trail or beside the wall go too)
    // (the King's wall's last piece, `closeKingWall`: after every other solid, so outside the maze's own numbers, with a fixed one below nought)
    expect(on.solids.filter((s) => s.id === KING_WALL.back.id).map((s) => s.tag)).toEqual(['king-wall']);
    // (and the watchtower's beams, `addWatchBeams`, in the same way)
    const beams = on.solids.filter((s) => s.tag === WATCH_BEAMS.tag).map((s) => s.id);
    expect(beams).toEqual(beams.map((_, i) => WATCH_BEAMS.firstId - i));
    expect(beams.length).toBeGreaterThan(0);
    expect([...now.keys()].filter((id) => !had.has(id)).sort((a, b) => b - a), 'a piece nobody planted').toEqual([KING_WALL.back.id, ...beams]);
    for (const s of old) if (now.has(s.id)) expect(now.get(s.id)!.box).toEqual(s.box);
    const foes = new Map(on.spawns.enemies.map((e) => [e.id, e]));
    for (const e of off.spawns.enemies) expect(foes.get(e.id)).toEqual(e);
  });

  it('the second flight to the watchtower’s roof moves no tree and no plant: with it stands the same wood, less what is too near to it', () => {
    // (one refused tree used to shift the dice for every tree after it, and the user likes the wood as it is)
    const steps = SAKURA_STEPS_ON.on, of = (flight: boolean) => { SAKURA_STEPS_ON.on = flight; try { return buildJourney(1); } finally { SAKURA_STEPS_ON.on = steps; } };
    const without = of(false), with_ = steps ? on : of(true), flight = with_.solids.filter((s) => s.tag === 'camp-watch-steps');
    expect(flight.length).toBeGreaterThan(5);
    const plants = (l: Level) => l.decor.map((d) => ({ d, key: JSON.stringify({ ...d, id: 0 }) })), kept = new Set(plants(with_).map((q) => q.key)), had = new Set(plants(without).map((q) => q.key));
    const gone = plants(without).filter((q) => !kept.has(q.key)).map((q) => q.d), come = plants(with_).filter((q) => !had.has(q.key)).map((q) => q.d);
    const off3 = (x: number, z: number) => Math.min(...flight.map(({ box: b }) => Math.hypot(Math.max(b.min.x - x, 0, x - b.max.x), Math.max(b.min.z - z, 0, z - b.max.z))));
    console.log(`SAKURA MAZE seed 1: beside the second flight ${gone.length} plants give way: ${gone.map((d) => `${d.tag ?? d.kind} (${d.pos.x.toFixed(1)}, ${d.pos.z.toFixed(1)})`).join(', ') || 'none'}`);
    expect(come.map((d) => `${d.tag ?? d.kind} (${d.pos.x.toFixed(1)}, ${d.pos.z.toFixed(1)})`), 'a plant that stands only with it').toEqual([]);
    expect(gone.filter((d) => off3(d.pos.x, d.pos.z) > 2.1).map((d) => `${d.tag ?? d.kind} (${d.pos.x.toFixed(1)}, ${d.pos.z.toFixed(1)})`), 'gone, and not beside it').toEqual([]);
  }, 600_000);

  it('stands as planted: one of its trunks deleted, moved or made lower is caught', () => expectCaught(on, own));

  it('adds ten enemies in four groups; the gate waits for the heavy, the lieutenant and the berserker', () => {
    const had = new Set(off.spawns.enemies.map((e) => e.id));
    const added = on.spawns.enemies.filter((e) => !had.has(e.id));
    expect(added.map((e) => [e.id, e.groupId]).sort((a, b) => a[0]! - b[0]!)).toEqual([[2500, 340], [2501, 340], [2502, 340], [2503, 341], [2504, 341], [2505, 341], [2506, 342], [2507, 343], [2508, 343], [2509, 343]]);
    const gate = on.barredGates!.find((g) => g.groups.includes(S.camps.berserker.group))!;
    expect([...gate.groups].sort()).toEqual([18, 340, 342]);
    expect((gate as { only?: number[] }).only).toEqual([112, 2500, 2506]);
  });

  it('the blue heavy is still the one who teaches, and comes first: the rule knows his yard, and still finds what is wrong with it', () => {
    const say = (change?: (l: Level, h: Level['spawns']['enemies'][number]) => void) => {
      const l = structuredClone({ ...on, solids: on.solids, spawns: on.spawns }) as Level, h = l.spawns.enemies.find((e) => e.id === S.heavy.id)!;
      change?.(l, h);
      return teachingHeavyProblems(l, new PhysicsWorld(l)).join('; ');
    };
    const { x, z } = on.spawns.enemies.find((e) => e.id === S.heavy.id)!.pos, trail = sakuraTrail();
    const near = trail.reduce((p, q) => (d2(q, [x, z]) < d2(p, [x, z]) ? q : p)), out = (m: number) => [near[0] + ((x - near[0]) * m) / d2(near, [x, z]), near[1] + ((z - near[1]) * m) / d2(near, [x, z])] as const;
    const l0 = structuredClone(on) as Level;
    teachingHeavyProblems(l0, new PhysicsWorld(l0));
    console.log(`SAKURA MAZE seed 1: the keepers along the way: ${TEACHING_WAY.get(l0)!.map(([id, s, d]) => `${id} at ${s.toFixed(0)} m, ${d.toFixed(1)} m off its line`).join('; ')}`);
    expect(say()).toBe('');
    // (World Construction's two, and the lead's strict one)
    expect(say((_, h) => { [h.pos.x, h.pos.z] = out(5.7); })).toMatch(/m off leg 1's road \(≤ 5\.00\)/);
    expect(say((l, h) => { l.solids.push({ id: 990_001, tag: 'trunk', material: 'wood', shape: 'cylinder', box: { min: { x: h.pos.x - 4.9, y: h.pos.y - 1, z: h.pos.z - 0.4 }, max: { x: h.pos.x - 4.1, y: h.pos.y + 1.8, z: h.pos.z + 0.4 } } }); })).toMatch(/trunk 990001 4\.10 m from him \(≥ 4\.6\)/);
    // (a thin one, half-way between two of the 32 directions the rule samples elsewhere)
    const a = Math.PI / 32, thin = (h: { x: number; z: number }) => [h.x + 4.5 * Math.sin(a), h.z + 4.5 * Math.cos(a)] as const;
    expect(say((l, h) => { const [tx, tz] = thin(h.pos); l.solids.push({ id: 990_002, tag: 'trunk', material: 'wood', shape: 'cylinder', box: { min: { x: tx - 0.15, y: h.pos.y - 1, z: tz - 0.15 }, max: { x: tx + 0.15, y: h.pos.y + 1.8, z: tz + 0.15 } } }); })).toMatch(/trunk 990002 4\.3\d m from him/);
    expect(say((l) => { const b = l.spawns.enemies.find((e) => e.id === S.camps.berserker.ids[0])!; [b.pos.x, b.pos.z] = [trail[2][0], trail[2][1]]; })).toMatch(/after keeper 2506 \(he comes first\)/);
  });

  it('keeps every trunk off the trail', () => {
    const trail = sakuraTrail();
    const trunks = on.solids.filter((s) => s.tag === 'trunk' && within(s, own.solids));
    const canes = on.decor.filter((d) => d.kind === 'bamboo').length - off.decor.filter((d) => d.kind === 'bamboo').length;
    console.log(`SAKURA MAZE seed 1: ${trunks.length} cherries, canes ${canes}, decor ${off.decor.length} -> ${on.decor.length}`);
    expect(trunks.length).toBeGreaterThan(150);
    for (const t of trunks) {
      expect(t.climbable).toBe(false);
      const near = Math.min(...trail.map((p) => d2(p, mid(t))));
      expect(near - (t.box.max.x - t.box.min.x) / 2, `trunk ${t.id} at ${mid(t)}`).toBeGreaterThan(S.width / 2 - 0.35);
    }
  });

  it('lays its growth off the trail and clear of every fight and shrine, the trail through it end to end', () => {
    const [g] = on.growths!;
    expect(on.growths).toHaveLength(1);
    for (const id of g.trails) expect(on.paths!.filter((p) => p.id === id && p.points.length >= 2), id).toHaveLength(1);
    const clear = (x: number, z: number) => g.clearings!.some((c) => Math.hypot(c.pos.x - x, c.pos.z - z) <= c.radius);
    const inside = (x: number, z: number) => { let c = false; for (let i = 0, j = g.bounds.length - 1; i < g.bounds.length; j = i++) { const p = g.bounds[i], q = g.bounds[j]; if (p.z > z !== q.z > z && x < ((q.x - p.x) * (z - p.z)) / (q.z - p.z) + p.x) c = !c; } return c; };
    // (every enemy whose post is in its outline stands on clear ground, and so do both shrines)
    for (const e of on.spawns.enemies) if (inside(e.pos.x, e.pos.z)) expect(clear(e.pos.x, e.pos.z), `enemy ${e.id}`).toBe(true);
    for (const c of on.checkpoints) if (c.shrine && inside(c.pos.x, c.pos.z)) expect(clear(c.pos.x, c.pos.z), c.name).toBe(true);
    expect(off.growths).toBeUndefined();
  });

  it('shows the keeper and his gate clear of the player’s own back from the last bend', () => {
    const trail = sakuraTrail(), [post] = S.camps.berserker.men;
    let judged = 0;
    for (let i = 3; i < trail.length - 3; i++) {
      const p = trail[i], away = d2(p, post.at);
      if (p[1] > -136 || away < 8 || away > 20) continue;
      const a = trail[i - 3], b = trail[i + 3], l = d2(a, b), u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
      const eye = [p[0] - u[0] * S.camera.back, p[1] - u[1] * S.camera.back], q = [post.at[0] - eye[0], post.at[1] - eye[1]];
      const off = Math.abs(Math.atan2(u[0] * q[1] - u[1] * q[0], u[0] * q[0] + u[1] * q[1])) * (180 / Math.PI);
      expect(off, `from ${p}`).toBeGreaterThan(10);
      judged++;
    }
    expect(judged, 'places judged').toBeGreaterThan(5);
  });
});
