// THE SAME SIDE: a return to safe ground (water, a kill volume, the anchors a resume sets) never puts him on the far side of a
// wall, a shut gate, a boss seal or a gap. When the exact spot he should go back to is taken, the search round it used to
// accept any free ground within 3 m, whatever stood between.
import { describe, expect, it } from 'vitest';
import type { Level, Solid, Zone } from '../../core/contract';
import { box3, type Box3, type Vec3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { Sim } from '../../core/sim';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { shutGates } from '../../game/shrineBarriers';
import { buildJourney } from '../../world/ascent/journey';
import { resolveResumePose, resumePoint, shrinesOf, previousShrinePos } from '../../game/resume';
import { createPlayer } from './index';
import { TrainingDummy } from '../shared/testing/stubs';
import { flatLevel } from './kickkit';
import { inp, rig } from './testkit';

const SHRINE = { x: -20, y: 0, z: 0 }; // where he started: his checkpoint and the level's spawn
const SPOT = { x: 3.2, y: 0, z: 0 }; // his last safe ground: a bank 2 m wide between the pool (x < 2) and the barrier (x 4)
const block = (id: number, x0: number, z0: number, x1: number, z1: number, tag?: string): Solid => ({ id, box: box3(x0, -1, z0, x1, 6, z1), material: 'stone', ...(tag ? { tag } : {}) }) as Solid;
const water = (x0: number, x1: number, top = 0.3): Zone => ({ id: 991, kind: 'deepWater', box: box3(x0, -12, -30, x1, top, 30) }) as Zone;
/** The bank's two ends walled off `half` m to either side, so the only free ground near the spot is past the barrier. */
const ends = (half: number): Solid[] => [block(9001, 2, half, 4, half + 0.5), block(9002, 2, -half - 0.5, 4, -half)];

function back(solids: Solid[], o: { dynamic?: Solid[]; taken?: boolean; crowd?: number; terrain?: (x: number, z: number) => number; zones?: Zone[]; spot?: Vec3; at?: Vec3 } = {}): Vec3 {
  const lvl = (l: Level) => {
    flatLevel(solids)(l);
    if (o.terrain) l.terrain = terrainFromFn(-40, -40, 0.25, 321, 321, o.terrain);
    l.zones = o.zones ?? [water(-2, 2)];
    l.spawns.player = { ...SHRINE };
    l.bounds = { min: { x: -40, y: -20, z: -40 }, max: { x: 40, y: 40, z: 40 } };
  };
  const spot = o.spot ?? SPOT;
  const r = rig({ ...SHRINE }, { yaw: 0, level: lvl });
  r.p.body.reset({ ...spot }, r.sim.physics, 0);
  for (let i = 0; i < 20; i++) r.step({}); // (he stands there: his last safe ground)
  expect(Math.hypot(r.p.pos.x - spot.x, r.p.pos.z - spot.z), 'he stood on the spot').toBeLessThan(0.05);
  if (o.dynamic) r.sim.physics.setDynamicSolids(o.dynamic);
  const n0 = r.p.hazardReturns;
  Object.assign(r.p.body.pos, o.at ?? { x: 0, y: 0.05, z: 0 });
  Object.assign(r.p.body.vel, { x: 0, y: 0, z: 0 });
  if (o.taken !== false) r.sim.add(new TrainingDummy({ id: 77, pos: { ...spot } }));
  // (a crowd stands on the bank `crowd` m to either side: no room for him there, and nothing he could not walk past)
  for (let i = 1, z = 0.6; o.crowd && z <= o.crowd; i++, z += 0.6) for (const q of [z, -z]) r.sim.add(new TrainingDummy({ id: 100 + 2 * i + (q > 0 ? 1 : 0), pos: { x: spot.x, y: spot.y, z: spot.z + q } }));
  for (let i = 0; i < 30 && r.p.hazardReturns === n0; i++) r.step({});
  expect(r.p.hazardReturns, 'the water returned him').toBe(n0 + 1);
  return { ...r.p.pos };
}
const atShrine = (p: Vec3) => Math.hypot(p.x - SHRINE.x, p.z - SHRINE.z) < 1;

describe('a return never crosses a barrier', () => {
  for (const thick of [0.3, 1, 2.3])
    it(`a wall ${thick} m thick beside the taken spot: back to his checkpoint, not behind the wall`, () => {
      const p = back([...ends(0.9), block(9000, 4, -30, 4 + thick, 30)]);
      expect(atShrine(p), `returned to ${p.x.toFixed(2)}, ${p.z.toFixed(2)}`).toBe(true);
    });
  for (const tag of ['gate', 'ward'])
    it(`a shut ${tag === 'gate' ? 'barred gate' : 'boss seal'} beside the taken spot: not past it`, () => {
      const p = back(ends(0.9), { dynamic: [block(9000, 4, -30, 4.4, 30, tag)] });
      expect(atShrine(p), `returned to ${p.x.toFixed(2)}, ${p.z.toFixed(2)}`).toBe(true);
    });
  it('a wall as terrain, and a gap 2 m wide with water in it: not past either', () => {
    expect(atShrine(back(ends(0.9), { terrain: (x) => (x >= 4 && x <= 4.75 ? 6 : 0) }))).toBe(true);
    // (the spot's own bank ends at x 4; the far bank begins at x 6, level with it, 10 m of drop between)
    const p = back(ends(0.9), { terrain: (x) => (x > 4 && x < 6 ? -10 : 0), zones: [water(-2, 2), { id: 992, kind: 'deepWater', box: box3(4.25, -12, -30, 5.75, -9, 30) } as Zone] });
    expect(atShrine(p), `returned to ${p.x.toFixed(2)}, ${p.z.toFixed(2)}`).toBe(true);
  });
  it("on a gatehouse's top right beside the water (the audit, at the palace's gate 2): never down into the lane behind it", () => {
    // (the top is 6 m up and he stands 5 cm from the water's zone, so the spot itself is refused; the lane begins at z 0.5, 6 m lower. On main he
    //  came back in the lane, past the shut gate)
    const p = back([block(9000, 2, -3, 4, 0.5)], { spot: { x: 3.2, y: 6, z: 0 }, taken: false, zones: [{ id: 991, kind: 'deepWater', box: box3(-2, -12, -30, 2.8, 6.5, 30) } as Zone] });
    expect(p.y > 5 || atShrine(p), `returned to ${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)}`).toBe(true);
  });
  it('on level ground, his last place refused by the water beside it (the audit): never behind the wall at his back', () => {
    // (nobody stands on the spot and nothing is staged but the ground: a strip 0.85 m wide between the pool's zone (x < 2.75) and a wall
    //  1 m thick (x 3.6 to 4.6). The spot is 0.45 m from the zone, so it is refused; on main the search takes the free ground past the wall)
    const p = back([block(9000, 3.6, -20, 4.6, 20)], { taken: false, zones: [water(-2.4, 2.75, 1)] });
    expect(p.x, `returned to ${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)}`).toBeLessThan(3.6);
  });
  it('with room on his own side he goes there: beside the body on the spot, and further along when the first 3 m are taken', () => {
    const near = back([block(9000, 4, -30, 4.3, 30)]);
    expect(near.x).toBeGreaterThan(2);
    expect(near.x).toBeLessThan(4);
    expect(Math.hypot(near.x - SPOT.x, near.z - SPOT.z)).toBeLessThanOrEqual(1.5);
    // (3.6 m of the bank to either side is taken by other bodies: free ground on his side only past them)
    const far = back([block(9000, 4, -30, 4.3, 30)], { crowd: 3.6 });
    expect(far.x, `returned to ${far.x.toFixed(2)}, ${far.z.toFixed(2)}`).toBeLessThan(4);
    expect(far.x).toBeGreaterThan(2);
    expect(Math.abs(far.z), 'past the crowd').toBeGreaterThan(3);
  });
  it('he last stood at the very edge of a bridge, his middle past it: back onto the bridge beside that spot, not to the place before it', () => {
    // (the deck begins at x 3, 14 m over the gorge; he stood at x 2.7, on the rim of his footprint alone)
    const deck = (gap = 0): Solid[] => [{ id: 9010, box: box3(3 + gap, -1, -8, 12, 0, 8), material: 'wood', tag: 'bridge-span' } as Solid];
    const gorge = (x: number) => (x > 2 && x < 13 ? -14 : 0), spot = { x: 2.7, y: 0, z: 0 };
    for (const taken of [true, false]) {
      const p = back(deck(), { spot, terrain: gorge, taken });
      expect(Math.abs(p.y), `returned to ${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)}`).toBeLessThan(0.1);
      expect(p.x, 'on the deck').toBeGreaterThan(2.6);
      expect(Math.hypot(p.x - spot.x, p.z - spot.z), 'beside the spot').toBeLessThan(2);
    }
    // (and a wall along that edge still bars it: what the rim reaches over is no gap, but a wall is a wall)
    const barred = back([...deck(), block(9011, 3.05, -8, 3.35, 8)], { spot, terrain: gorge });
    expect(barred.x, 'not past the wall').toBeLessThan(3.05);
  });
  it('the spot itself, when it is free, is where he goes, wall or no wall', () => {
    for (const solids of [[], [block(9000, 4, -30, 4.3, 30)], [...ends(0.9), block(9000, 4, -30, 5, 30)]]) {
      const p = back(solids, { taken: false });
      expect(Math.hypot(p.x - SPOT.x, p.z - SPOT.z)).toBeLessThan(0.05);
    }
  });
  const CP = { x: -30, y: 0, z: 12 }; // the caller's checkpoint: the game's last shrine
  for (const [given, name] of [[true, 'goes to the checkpoint the caller gave with the placement'], [false, 'with NO checkpoint given, to the level spawn (the start of the journey: not the intended path, a caller that knows a shrine passes it)']] as const)
    for (const kind of ['deepWater', 'killVolume'] as const)
      it(`put where nothing valid lies near, over ${kind === 'deepWater' ? 'water' : 'a kill volume'}: ${name}; never back behind the wall he stood behind before`, () => {
        // west of a wall at x 9 he stood on safe ground; then he is put past it, over a pit 24 m wide
        const r = rig({ x: 4, y: 0, z: 0 }, { yaw: 0, level: (l: Level) => {
          flatLevel([block(9000, 9, -40, 9.5, 40)])(l);
          l.terrain = terrainFromFn(-40, -40, 0.25, 321, 321, (x) => (x > 10 && x < 34 ? -12 : 0));
          l.zones = [{ id: 991, kind, box: box3(10, -12, -30, 34, -2, 30) } as Zone];
          l.spawns.player = { ...SHRINE };
          l.bounds = { min: { x: -40, y: -20, z: -40 }, max: { x: 40, y: 40, z: 40 } };
        } });
        for (let i = 0; i < 20; i++) r.step({});
        const old = { ...r.p.pos };
        const m = r.p.body as unknown as { shore: Vec3; lastSafe: Vec3; checkpoint: Vec3 };
        expect(Math.hypot(m.lastSafe.x - old.x, m.lastSafe.z - old.z)).toBeLessThan(0.5);
        r.p.respawn({ x: 22, y: 1, z: 0 }, r.sim.context(inp({}), 1 / 60), given ? CP : undefined);
        for (const a of [m.shore, m.lastSafe, m.checkpoint, r.p.respawnPoint]) expect(Math.hypot(a.x - old.x, a.z - old.z), 'no anchor where he was before').toBeGreaterThan(5);
        const n0 = r.p.hazardReturns;
        for (let i = 0; i < 240 && r.p.hazardReturns === n0; i++) r.step({});
        expect(r.p.hazardReturns).toBe(n0 + 1);
        const to = given ? CP : SHRINE;
        expect(Math.hypot(r.p.pos.x - to.x, r.p.pos.z - to.z), `returned to ${r.p.pos.x.toFixed(2)}, ${r.p.pos.z.toFixed(2)}`).toBeLessThan(1);
      });
  it('and there it cannot loop: two returns to one spot within 3 s, then the checkpoint; once he has stood on safe ground, as ever', () => {
    // put on rock too steep to stand on, its foot (the only valid ground on his side) more than 3 m down it; water behind him
    const steep = (x: number) => (x > 0 ? Math.min(x, 12) * 1.5 : 0);
    const r = rig({ x: -30, y: 0, z: 0 }, { yaw: 0, level: (l: Level) => {
      flatLevel([])(l);
      l.terrain = terrainFromFn(-40, -40, 0.25, 321, 321, (x) => steep(x));
      l.zones = [water(-16, -10, 0.3)];
      l.spawns.player = { ...SHRINE };
      l.bounds = { min: { x: -40, y: -20, z: -40 }, max: { x: 40, y: 40, z: 40 } };
    } });
    r.p.respawn({ x: 4.2, y: steep(4.2), z: 0 }, r.sim.context(inp({}), 1 / 60), CP);
    expect((r.p.body as unknown as { anchorsUnproven: boolean }).anchorsUnproven, 'nothing valid within 3 m').toBe(true);
    const dunk = () => {
      Object.assign(r.p.body.pos, { x: -13, y: 0.05, z: 0 });
      Object.assign(r.p.body.vel, { x: 0, y: 0, z: 0 });
      const n0 = r.p.hazardReturns;
      for (let i = 0; i < 10 && r.p.hazardReturns === n0; i++) r.step({});
      expect(r.p.hazardReturns).toBe(n0 + 1);
      return { ...r.p.pos };
    };
    const a = dunk(), b = dunk(), c = dunk();
    expect(a.x, `first ${a.x.toFixed(2)}, ${a.z.toFixed(2)}`).toBeGreaterThan(-3);
    expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeLessThan(0.5);
    expect(Math.hypot(c.x - CP.x, c.z - CP.z), `third ${c.x.toFixed(2)}, ${c.z.toFixed(2)}`).toBeLessThan(1);
    for (let i = 0; i < 20; i++) r.step({}); // (he stands there now)
    for (let k = 0; k < 3; k++) { const d = dunk(); expect(Math.hypot(d.x - CP.x, d.z - CP.z)).toBeLessThan(1); }
  });
  it('a base his body no longer fits (half in a wall): the ground on its own side, never the wall\'s far side', () => {
    const p = back([], { taken: false, dynamic: [block(9000, 3.4, -30, 3.9, 30)] }); // (a gate shut over the edge of his spot)
    expect(p.x, `returned to ${p.x.toFixed(2)}, ${p.z.toFixed(2)}`).toBeLessThan(3.4);
  });
});

describe('put on a slide-off top (a respawn): the spot beside it is one his body fits, on his own side', () => {
  const cap = (x0: number, z0: number, x1: number, z1: number): Solid => ({ id: 9100, box: box3(x0, -1, z0, x1, 3, z1), material: 'stone', slideTop: true }) as Solid;
  const put = (solids: Solid[], dynamic: Solid[] = []) => {
    const r = rig({ x: -25, y: 0, z: 0 }, { yaw: 0, level: (l: Level) => { flatLevel(solids)(l); l.spawns.player = { x: -25, y: 0, z: 0 }; l.bounds = { min: { x: -40, y: -20, z: -40 }, max: { x: 40, y: 40, z: 40 } }; } });
    if (dynamic.length) r.sim.physics.setDynamicSolids(dynamic);
    r.p.respawn({ x: 0, y: 3, z: 0 }, r.sim.context(inp({}), 1 / 60));
    return r;
  };
  const free = (r: ReturnType<typeof put>) => { const q = r.p.pos; return r.sim.physics.isFree({ min: { x: q.x - 0.34, y: q.y + 0.03, z: q.z - 0.34 }, max: { x: q.x + 0.34, y: q.y + 1.75, z: q.z + 0.34 } }); };
  it('beside a taller stone: never inside it, on the first tick or 2.5 s later', () => {
    const r = put([cap(-0.6, -0.75, 0.6, 0.75), block(9101, 0.6, -3, 4, 3)]);
    expect(free(r), `put at ${r.p.pos.x.toFixed(2)}, ${r.p.pos.y.toFixed(2)}, ${r.p.pos.z.toFixed(2)}`).toBe(true);
    for (let i = 0; i < 150; i++) r.step({});
    expect(free(r)).toBe(true);
    expect(r.p.body.grounded).toBe(true);
    expect(r.p.pos.y).toBeLessThan(0.05);
  });
  it('beside a shut gate, the free ground nearest to him past it: he stays on his side', () => {
    const r = put([cap(-2.4, -2.6, 0.6, 2.6)], [block(9102, 0.95, -30, 1.35, 30, 'gate')]);
    expect(r.p.pos.x, `put at ${r.p.pos.x.toFixed(2)}, ${r.p.pos.y.toFixed(2)}, ${r.p.pos.z.toFixed(2)}`).toBeLessThan(0.95);
    expect(free(r)).toBe(true);
    for (let i = 0; i < 150; i++) r.step({});
    expect(r.p.pos.x).toBeLessThan(0.95);
    expect(free(r)).toBe(true);
  });
  it('walled in all round, nothing free within 3 m: left on the top, inside nothing, and sent back to safe ground', () => {
    const r = put([cap(-0.6, -0.75, 0.6, 0.75), block(9103, 0.6, -5, 5, 5), block(9104, -5, -5, -0.6, 5), block(9105, -0.6, 0.75, 0.6, 5), block(9106, -0.6, -5, 0.6, -0.75)]);
    expect(Math.hypot(r.p.pos.x, r.p.pos.z)).toBeLessThan(0.05);
    expect(free(r)).toBe(true);
    for (let i = 0; i < 150; i++) r.step({});
    expect(free(r)).toBe(true);
    expect(r.p.pos.y, `ends at ${r.p.pos.x.toFixed(2)}, ${r.p.pos.y.toFixed(2)}, ${r.p.pos.z.toFixed(2)}`).toBeLessThan(0.05);
    expect(r.p.body.grounded).toBe(true);
  });
});

describe('a door that has shut over his last safe ground: he goes back on HIS side of it', () => {
  // the bar stands at x 4 … 4 + thick; water 2 m wide lies 2 m from it on either side; he fell into the one on his own side
  for (const thick of [0.5, 1])
    for (const his of [-1, 1] as const)
      it(`a bar ${thick} m thick, he on the ${his < 0 ? 'west' : 'east'}: every 5 cm across it`, () => {
        const mid = 4 + thick / 2, bad: string[] = [];
        for (let x = 4 - 0.4; x <= 4 + thick + 0.4 + 1e-9; x += 0.05) {
          const r = rig({ ...SHRINE }, { yaw: 0, level: (l: Level) => {
            flatLevel([])(l);
            l.zones = [water(0, 2), { ...water(6 + thick, 8 + thick), id: 992 } as Zone];
            l.spawns.player = { ...SHRINE };
            l.bounds = { min: { x: -40, y: -20, z: -40 }, max: { x: 40, y: 40, z: 40 } };
          } });
          const m = r.p.body as unknown as { shore: Vec3; lastSafe: Vec3 };
          m.shore = { x, y: 0.001, z: 0 };
          m.lastSafe = { x, y: 0.001, z: 0 };
          r.sim.physics.setDynamicSolids([block(9000, 4, -30, 4 + thick, 30, 'gate')]);
          Object.assign(r.p.body.pos, { x: his < 0 ? 1 : 7 + thick, y: 0.05, z: 0 });
          Object.assign(r.p.body.vel, { x: 0, y: 0, z: 0 });
          const n0 = r.p.hazardReturns;
          for (let i = 0; i < 30 && r.p.hazardReturns === n0; i++) r.step({});
          // (his own bank: between the water and the bar on his side)
          const q = r.p.pos, ok = r.p.hazardReturns === n0 + 1 && (his < 0 ? q.x > 2 && q.x < 4 : q.x > 4 + thick && q.x < 6 + thick);
          if (!ok) bad.push(`base ${(x - mid).toFixed(2)} from the bar's middle: ${q.x.toFixed(2)}, ${q.z.toFixed(2)}`);
        }
        expect(bad).toEqual([]);
      });
  it("in each boss arena, doors shut, his last safe ground anywhere in the doorway: every return's search puts him inside", () => {
    const L = structuredClone(buildJourney(1)) as Level;
    L.spawns.enemies = [];
    const sim = new Sim(L), p = createPlayer({ spawn: { ...L.spawns.player }, yaw: 0 });
    sim.add(p);
    sim.step(emptyInput(), FIXED_DT);
    const ph = sim.physics, m = p.body as unknown as { pos: Vec3; shore: Vec3; lastSafe: Vec3 }, out: string[] = [];
    const find = (p as unknown as { findReturn(c: unknown): Vec3 | null }).findReturn.bind(p); // (the one search behind a hazard's, the stuck net's and a slide-off top's return)
    let arenas = 0, n = 0;
    for (const f of L.forts) {
      if (!f.gate) continue;
      arenas++;
      const g = f.gate, c = f.sealInside ?? f.courtyard, k = g.max.x - g.min.x <= g.max.z - g.min.z ? 'x' : 'z', o = k === 'x' ? 'z' : 'x';
      const at = { x: (c.min.x + c.max.x) / 2, y: 0, z: (c.min.z + c.max.z) / 2 };
      at.y = ph.groundHeight(at.x, at.z, c.max.y).y;
      ph.setDynamicSolids([g, ...(f.wards ?? [])].map((box, i) => ({ id: 980_000 + i, box, material: 'wood', tag: i ? 'ward' : 'gate' }) as Solid));
      const mid = (g.min[k] + g.max[k]) / 2, inside = Math.sign(at[k] - mid);
      for (let d = g.min[k] - 0.4; d <= g.max[k] + 0.4 + 1e-9; d += 0.05)
        for (const w of [0.2, 0.5, 0.8]) {
          const q = { x: 0, y: 0, z: 0 };
          q[k] = d;
          q[o] = g.min[o] + (g.max[o] - g.min[o]) * w;
          q.y = ph.groundHeight(q.x, q.z, g.min.y + 0.6).y + 0.001;
          Object.assign(m.pos, at);
          m.shore = { ...q };
          m.lastSafe = { ...q };
          const back = find(sim.context(emptyInput(), FIXED_DT));
          n++;
          if (!back || Math.sign(back[k] - mid) !== inside || Math.abs(back[k] - mid) > 8) out.push(`${f.name}: from ${d.toFixed(2)} to ${back ? `${back.x.toFixed(1)}, ${back.z.toFixed(1)}` : 'nowhere'}`);
        }
      ph.setDynamicSolids([]);
    }
    console.log(`DOORWAYS ${arenas} arenas, ${n} spots, ${out.length} not inside`);
    expect(arenas).toBeGreaterThanOrEqual(3);
    expect(out).toEqual([]);
  }, 120_000);
  it('the fallback to the start of the journey is never needed: every resume pose of the level gives valid anchors (seeds 1 to 3)', () => {
    const bad: string[] = [];
    let n = 0;
    for (const seed of [1, 2, 3]) {
      const L = structuredClone(buildJourney(seed)) as Level;
      L.spawns.enemies = [];
      const sim = new Sim(L), p = createPlayer({ spawn: { ...L.spawns.player }, yaw: 0 });
      sim.add(p);
      sim.step(emptyInput(), FIXED_DT);
      const run = { pos: { ...L.spawns.player }, yaw: L.spawns.playerYaw };
      for (const id of [null, ...shrinesOf(L).map((c) => c.id)]) {
        const pt = resumePoint(L, id, run), pose = resolveResumePose(sim.physics, pt, null, run.pos, previousShrinePos(L, pt.shrineId));
        p.respawn(pose.pos, sim.context(emptyInput(), FIXED_DT));
        n++;
        const cp = p.respawnPoint, m = p.body as unknown as { anchorsUnproven: boolean };
        if (m.anchorsUnproven || Math.hypot(cp.x - pose.pos.x, cp.z - pose.pos.z) > 3) bad.push(`seed ${seed}, shrine ${id}: ${pose.source}`);
      }
    }
    console.log(`RESUMES ${n}, ${bad.length} without valid ground near`);
    expect(n).toBeGreaterThan(20);
    expect(bad).toEqual([]);
  }, 120_000);
});

describe('on the real journey, nothing staged but where he stands', () => {
  // (six places on level ground where main's search ends across a solid, found by the Movement Audit; whoever calls it: a water, a pit, a mantle
  //  that breaks off. Somebody stands on the very spot, so the search round it has to choose. The solid counts where it is higher than a step)
  const PLACES: readonly [string, Vec3, Box3][] = [
    ["at the palace, a shut gate's bar beside him", { x: -29, y: 68, z: 856 }, box3(-28.5, 68, 854, -28, 73, 858)],
    ["at the Bandit King's fort, its shut seal", { x: -39.5, y: 10.6, z: -102 }, box3(-41.2, 10.7, -101.3, -34.8, 18, -100.7)],
    ['at that fort, its wall 1.2 m thick', { x: 17, y: 5.9, z: -137.5 }, box3(15, 5.1, -138, 16.2, 9.5, -136)],
    ['outside the gate behind the start', { x: 59.5, y: 9.4, z: -435.5 }, box3(57.2, 5.5, -434.6, 66.8, 16.5, -433.4)],
    ['beside a trunk 1 m high', { x: -45.5, y: 87.7, z: 435.5 }, box3(-45.4, 86.1, 436, -44.9, 88.7, 436.5)],
    ['beside a trunk level with his feet (he steps over it)', { x: -95, y: 74.3, z: 205.5 }, box3(-95.4, 71.5, 205.1, -94.7, 74.3, 205.9)],
  ];
  for (const [name, at, b] of PLACES)
    it(`${name}: the search ends on his side of it`, { timeout: 120_000 }, () => {
      const level = structuredClone(buildJourney(1)) as Level;
      level.spawns.enemies = [];
      const sim = new Sim(level), p = createPlayer({ spawn: { ...level.spawns.player }, yaw: 0 }), ph = sim.physics, shut = shutGates(level);
      sim.add(p);
      ph.setDynamicSolids(shut);
      const same = (u: Box3) => (['min', 'max'] as const).every((e) => (['x', 'y', 'z'] as const).every((k) => Math.abs(u[e][k] - b[e][k]) < 0.11));
      expect([...level.solids, ...shut].some((q) => same(q.box)), 'the solid stands where the audit read it').toBe(true);
      const g = ph.groundHeight(at.x, at.z, at.y + 1);
      expect(Math.abs(g.y - at.y), `the ground there is at ${g.y.toFixed(2)}`).toBeLessThan(0.3);
      const spot = { x: at.x, y: g.y + 0.002, z: at.z };
      sim.add(new TrainingDummy({ id: 77, pos: { ...spot } }));
      for (let k = 0; k < 3; k++) sim.step(emptyInput(), FIXED_DT);
      const m = p.body as unknown as { pos: Vec3; shore: Vec3; lastSafe: Vec3; safeReturn(w: unknown): Vec3 | null };
      for (const v of [m.pos, m.shore, m.lastSafe]) Object.assign(v, spot);
      const q = m.safeReturn(ph)!;
      expect(q, 'somewhere to go').not.toBeNull();
      const far = Math.hypot(q.x - spot.x, q.z - spot.z);
      expect(far, 'not onto the body on the spot').toBeGreaterThan(0.3);
      // does the straight way there, in plan, pass through it?
      let across = false;
      for (let k = 0; k <= 200 && !across; k++) { const x = spot.x + ((q.x - spot.x) * k) / 200, z = spot.z + ((q.z - spot.z) * k) / 200; across = x > b.min.x && x < b.max.x && z > b.min.z && z < b.max.z; }
      const high = b.max.y > spot.y + 0.5, older = far > 6.5;
      console.log(`PLACE ${name}: from (${spot.x.toFixed(1)}, ${spot.y.toFixed(1)}, ${spot.z.toFixed(1)}) to (${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)}), ${far.toFixed(1)} m: ${older ? 'an older place' : across ? (high ? 'ACROSS IT' : 'over it, no higher than a step') : 'on his side'}`);
      expect(!older && across && high, `back at (${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)}), across it`).toBe(false);
    });
  it('from every dry place right beside water or a pit on seed 1, all gates shut: never across a wall, nor down behind one', { timeout: 600_000 }, () => {
    const level = structuredClone(buildJourney(1)) as Level;
    level.spawns.enemies = [];
    const sim = new Sim(level), p = createPlayer({ spawn: { ...level.spawns.player }, yaw: 0 }), ph = sim.physics;
    sim.add(p);
    for (let k = 0; k < 20; k++) sim.step(emptyInput(), FIXED_DT);
    ph.setDynamicSolids(shutGates(level));
    const m = p.body as unknown as { pos: Vec3; vel: Vec3; grounded: boolean; shore: Vec3; lastSafe: Vec3; reset(q: Vec3, w: unknown, yaw?: number, settled?: boolean): void };
    const zones = level.zones.filter((z) => z.kind === 'deepWater' || z.kind === 'killVolume'), bad: string[] = [], by: Record<string, number> = {};
    let stood = 0, returned = 0, own = 0, near = 0, wall = 0;
    const sees = (a: Vec3, b: Vec3): boolean => [0.5, 1.2].every((h) => ph.lineOfSight({ x: a.x, y: Math.max(a.y, b.y) + h, z: a.z }, { x: b.x, y: Math.max(a.y, b.y) + h, z: b.z }));
    for (const z of zones) {
      const b = z.box, w = b.max.x - b.min.x, d = b.max.z - b.min.z, off = 0.45;
      for (let u = 0; u < 2 * (w + d); u += 0.5) {
        const e = u < w ? { x: b.min.x + u, z: b.min.z - off, ix: 0, iz: 1 } : u < 2 * w ? { x: b.min.x + u - w, z: b.max.z + off, ix: 0, iz: -1 } : u < 2 * w + d ? { x: b.min.x - off, z: b.min.z + u - 2 * w, ix: 1, iz: 0 } : { x: b.max.x + off, z: b.min.z + u - 2 * w - d, ix: -1, iz: 0 };
        for (const up of [1, 30]) {
          const g = ph.groundHeight(e.x, e.z, b.max.y + up);
          if (!Number.isFinite(g.y) || g.y < b.min.y || g.y > b.max.y + 12 || (up === 30 && g.y < b.max.y + 1)) continue;
          m.reset({ x: e.x, y: g.y + 0.002, z: e.z }, ph, 0, true);
          for (let k = 0; k < 6; k++) sim.step(emptyInput(), FIXED_DT);
          if (!m.grounded || Math.hypot(m.pos.x - e.x, m.pos.z - e.z) > 0.1) continue;
          const at = { ...m.pos };
          stood++;
          Object.assign(m.shore, at);
          Object.assign(m.lastSafe, at);
          // is there a wall within 3 m of him?
          if ([0, 1, 2, 3, 4, 5, 6, 7].some((i) => !sees(at, { x: at.x + 3 * Math.sin((i * Math.PI) / 4), y: at.y, z: at.z + 3 * Math.cos((i * Math.PI) / 4) }))) wall++;
          const n0 = p.hazardReturns;
          Object.assign(m.pos, { x: at.x + e.ix * 1.2, y: Math.min(b.max.y - 0.3, at.y), z: at.z + e.iz * 1.2 });
          Object.assign(m.vel, { x: 0, y: 0, z: 0 });
          for (let k = 0; k < 240 && p.hazardReturns === n0 && p.alive(); k++) sim.step(emptyInput(), FIXED_DT);
          if (p.hazardReturns === n0) { if (!p.alive()) p.respawn({ ...level.spawns.player }, sim.context(emptyInput(), FIXED_DT)); continue; }
          returned++;
          const q = { ...m.pos }, far = Math.hypot(q.x - at.x, q.z - at.z);
          if (far < 0.05) { own++; continue; }
          if (far > 6.5) continue; // (back to an older place)
          near++;
          const why = !sees(at, q) ? 'across a wall' : q.y < at.y - 1.05 ? `${(at.y - q.y).toFixed(1)} m down` : '';
          if (!why) continue;
          by[`${z.kind} ${zones.indexOf(z)}`] = (by[`${z.kind} ${zones.indexOf(z)}`] ?? 0) + 1;
          bad.push(`${z.kind} ${zones.indexOf(z)}: stood at (${at.x.toFixed(1)}, ${at.y.toFixed(1)}, ${at.z.toFixed(1)}), back at (${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)}), ${why}`);
        }
      }
    }
    console.log(`BANKS seed 1: ${zones.length} waters and pits, ${stood} dry places beside them (${wall} with a wall within 3 m), ${returned} returns: ${own} to the very spot, ${near} beside it, ${returned - own - near} to an older place; ${bad.length} across a wall or down behind one ${JSON.stringify(by)}${bad.length ? `: ${bad.slice(0, 25).join(' | ')}` : ''}`);
    expect(stood).toBeGreaterThan(100);
    expect(wall, 'with a wall near').toBeGreaterThan(0);
    expect(bad).toEqual([]);
  });
});
