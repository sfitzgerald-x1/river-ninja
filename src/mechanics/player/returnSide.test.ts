// THE SAME SIDE: a return to safe ground (water, a kill volume, the anchors a resume sets) never puts him on the far side of a
// wall, a shut gate, a boss seal or a gap. When the exact spot he should go back to is taken, the search round it used to
// accept any free ground within 3 m, whatever stood between.
import { describe, expect, it } from 'vitest';
import type { Level, Solid, Zone } from '../../core/contract';
import { box3, type Vec3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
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
