import { describe, expect, it, vi } from 'vitest';
import type { DecorKind, Level } from '../core/contract';
import { box3 } from '../core/math';
import { Heightfield } from '../core/terrain';
import { deepWaterBoxes } from './water';
import { makeTestLevel } from '../core/testLevel';
import { LevelBuilder } from './builder';
import { fort } from './fort';
import { crate, house, lowWall } from './structures';
import { GROVE_DATA, tree } from './forest';
import { TREE, trunkHalfWidth } from './metrics';
import { rectXZ, TerrainComposer } from './terrain';
import { duplicateIds, validateLevel, vineProblems } from './validate';
import { buildRiverValley } from './riverValley';
import { PhysicsWorld } from '../core/physics';

// these suites build the valley and step real physics: a loaded machine must not trip vitest's 5 s default
vi.setConfig({ testTimeout: 60_000 });

/** A small valid level: flat ground, a stream with a deep pool, a fort with a shogun, a squad, a house. */
function mini(): Level {
  const tc = new TerrainComposer(-100, -100, 2, 101, 101);
  tc.fill(() => 0);
  const river = {
    points: [
      { x: -70, y: -100 },
      { x: -70, y: 0 },
      { x: -70, y: 100 },
    ],
    widths: [10, 10, 10],
    surfaceY: [-0.8, -0.8, -0.8],
    flow: 1,
  };
  tc.carveRiver(river, { depths: [0.6, 0.6, 0.6] });
  const b = new LevelBuilder('mini', tc.toData());
  b.river(river);
  fort(b, {
    id: 1,
    name: 'Mini Keep',
    centre: { x: 20, z: 40 },
    size: { x: 40, z: 40 },
    groundY: 0,
    wallHeight: 8,
    gate: { side: '-z' },
    wallWalks: ['+x'],
    gallery: '+z',
    towerVines: [{ corner: ['x0', 'z0'], side: '-z' }],
    boss: { id: 900, groupId: 9, yaw: Math.PI },
  });
  house(b, { cx: -30, cz: -40, w: 8, d: 6, veranda: '+x', flush: ['+z', '-z'], group: 500 });
  lowWall(b, rectXZ(-10, -60, 10, -59.2));
  crate(b, 30, -60);
  b.squad(1, [
    { x: -20, z: -10, yaw: 0, patrol: [[-20, -10], [0, -10]] },
    { x: -20, z: -14, yaw: 0, patrol: [[-20, -14], [0, -14], [0, -20], [-20, -20]] },
    { x: 5, z: -30, yaw: 0 },
  ]);
  b.grass(rectXZ(-10, -40, 0, -32));
  b.playerStart(0, -80, 0);
  b.checkpoint(0, -76);
  tree(b, 'pine', 40, -40, 1, 0); // 8.6 m: climbable trunk, 0.344 m half-width, top at 0.65 × h
  tree(b, 'pine', 50, -40, 0.3, 0); // 2.6 m sapling: no collider
  tree(b, 'bamboo', 60, -40, 1, 0);
  b.zone('killVolume', box3(-120, -60, -120, 120, -20, 120));
  return b.build(box3(-98, -30, -98, 98, 60, 98), { paper: '#f2eee4', ink: '#151515', wash: '#5d7b9b', accent: '#f08a4b', sunDir: { x: 0, y: 0.5, z: 0.86 }, fog: 0.01, seed: 1 });
}

const broken = (fn: (l: Level) => void): string[] => {
  const l = structuredClone(mini());
  fn(l);
  return validateLevel(l, { fine: true, hazardStretch: () => true });
};
const expectProblem = (fn: (l: Level) => void, re: RegExp) => {
  const p = broken(fn);
  expect(p.some((s) => re.test(s)), `expected ${re} in:\n${p.join('\n')}`).toBe(true);
};

/** Whole towers (a tower is partitioned into a core + face pieces around its vine strand): the union box of each. */
function towerBoxes(l: Level, group: number) {
  const pieces = l.solids.filter((s) => s.group === group && s.tag === 'tower');
  const cores = pieces.filter((s) => s.box.max.x - s.box.min.x > 4 && s.box.max.z - s.box.min.z > 4);
  return cores.map((c) => {
    const mine = pieces.filter((p) => p.box.min.x >= c.box.min.x - 0.2 && p.box.max.x <= c.box.max.x + 0.2 && p.box.min.z >= c.box.min.z - 0.2 && p.box.max.z <= c.box.max.z + 0.2);
    return { box: box3(Math.min(...mine.map((p) => p.box.min.x)), c.box.min.y, Math.min(...mine.map((p) => p.box.min.z)), Math.max(...mine.map((p) => p.box.max.x)), c.box.max.y, Math.max(...mine.map((p) => p.box.max.z))), group };
  });
}

describe('validateLevel', () => {
  it('a ronin (class wanderer) beside a resume shrine in clear line, or posted outside his own ground, is reported; a lawful one and a level without one are not', () => {
    // (the shrine at (0, -76), open ground north of it)
    const ronin = (l: Level, z: number, ground?: Level['spawns']['enemies'][number]['ground']) => {
      l.checkpoints[0].shrine = true;
      l.spawns.enemies.push({ ...l.spawns.enemies[0], id: 50, kind: 'ninja', class: 'wanderer', pos: { x: 0, y: 0, z }, patrol: undefined, ground });
    };
    const says = (fn: (l: Level) => void) => broken(fn).filter((q) => q.includes('ronin'));
    expect(says((l) => ronin(l, -66))).toEqual([expect.stringMatching(/ronin 50: post \(0\.0, -66\.0\) is 10\.0 m from shrine/)]);
    expect(says((l) => ronin(l, -30))).toEqual([]); // (46 m)
    expect(says((l) => ronin(l, -30, [box3(10, -1, -40, 20, 4, -20)]))).toEqual([expect.stringMatching(/ronin 50: post \(0\.0, -30\.0\) lies outside his own ground/)]);
    expect(says((l) => { l.checkpoints[0].shrine = true; })).toEqual([]);
  });

  it('thickets: every thicket zone is dense bamboo; every dense grove has one', () => {
    expectProblem((l) => l.zones.push({ id: 9980, kind: 'thicket', box: box3(-90, -1, 60, -80, 4, 70) }), /thicket 9980: 0 bamboo canes/);
    expectProblem((l) => {
      for (let i = 0; i < 25; i++) l.decor.push({ id: 9900 + i, kind: 'bamboo', pos: { x: -90 + (i % 5) * 1.5, y: 0, z: 70 + Math.floor(i / 5) * 1.5 }, yaw: 0, scale: 1, seed: 1 });
    }, /bamboo grove at .* thicket zones cover 0 of its 25 canes/);
  });

  it('bamboo (valley): soft canes, the density rules (clump gaps, ≤ 0.7 / m², 1.6 m footpaths, a clearing), corridors, ground-following zones off lanes, pebble-sized decor rocks', () => {
    const lv = buildRiverValley(1);
    /** A mutated copy keeps the original's grove data (paths, clearings) for the validator. */
    const copy = (): Level => {
      const l = structuredClone(lv);
      GROVE_DATA.set(l, GROVE_DATA.get(lv)!);
      return l;
    };
    const has = (l: Level, re: RegExp) => validateLevel(l).some((m) => re.test(m));
    expect(validateLevel(lv)).toEqual([]);
    const canes = () => lv.decor.filter((d) => d.kind === 'bamboo');
    expect(lv.solids.some((s) => s.material === 'bamboo')).toBe(false);
    // a bamboo collider is refused (bamboo is soft)
    {
      const l = copy();
      const c = canes()[0];
      l.solids.push({ id: 99001, box: box3(c.pos.x - 0.08, c.pos.y - 0.6, c.pos.z - 0.08, c.pos.x + 0.08, c.pos.y + 5, c.pos.z + 0.08), material: 'bamboo', tag: 'trunk', shape: 'cylinder' });
      expect(has(l, /solid 99001: material bamboo — bamboo is decor only/)).toBe(true);
    }
    // a cane of one clump moved 0.6 m from another clump's cane
    {
      const l = copy();
      const cs = l.decor.filter((d) => d.kind === 'bamboo');
      const a = cs[0];
      const b = cs.find((d) => Math.hypot(d.pos.x - a.pos.x, d.pos.z - a.pos.z) > 1.5)!;
      b.pos.x = a.pos.x + 0.6;
      b.pos.z = a.pos.z;
      expect(has(l, /bamboo canes \d+ and \d+ of two clumps: 0\.\d+ m apart \(≥ 0\.9\)|centres .* m apart \(≥ 1\.4\)/)).toBe(true);
    }
    // twelve canes crowded into one 4 × 4 m square
    {
      const l = copy();
      const a = canes()[0];
      let id = 99200;
      for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) l.decor.push({ id: id++, kind: 'bamboo', pos: { x: Math.floor(a.pos.x) + 30.2 + i * 1.2, y: 0, z: Math.floor(a.pos.z) + 0.2 + j * 1.2 }, yaw: 0, scale: 1, seed: 1, tag: 'cane' });
      expect(has(l, /bamboo: 12 canes in the 4 × 4 m square/)).toBe(true);
    }
    // … and twelve OFF the 1 m lattice (a square at a fractional corner: no lattice square holds more than 11 of them)
    {
      const l = copy();
      const a = canes()[0];
      let id = 99250;
      const ox = Math.floor(a.pos.x) + 30.5;
      const oz = Math.floor(a.pos.z) + 0.5;
      for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) l.decor.push({ id: id++, kind: 'bamboo', pos: { x: ox + i * 1.95, y: 0, z: oz + j * 1.3 }, yaw: 0, scale: 1, seed: 1, tag: 'cane' });
      expect(has(l, /bamboo: 12 canes in the 4 × 4 m square at \(\d+\.500, /)).toBe(true);
    }
    // four canes 0.4 m apart in a line: one clump of four (clumps are 1–3 canes)
    {
      const l = copy();
      const a = canes()[0];
      let id = 99280;
      for (let i = 0; i < 4; i++) l.decor.push({ id: id++, kind: 'bamboo', pos: { x: a.pos.x + 60 + i * 0.4, y: 0, z: a.pos.z }, yaw: 0, scale: 1, seed: 1, tag: 'cane' });
      expect(has(l, new RegExp(`bamboo clump of 4 canes at \\(${(a.pos.x + 60.6).toFixed(2)}, ${a.pos.z.toFixed(2)}\\)`))).toBe(true);
    }
    // a cane on a grove's footpath, and canes filling every clearing
    {
      const l = copy();
      const g = GROVE_DATA.get(lv)![0];
      const [px, pz] = g.paths[0][Math.floor(g.paths[0].length / 2)];
      l.decor.push({ id: 99300, kind: 'bamboo', pos: { x: px + 0.3, y: 0, z: pz }, yaw: 0, scale: 1, seed: 1, tag: 'cane' });
      expect(has(l, /path 0: cane 99300 0\.\d+ m from its line \(a 1\.6 m cane-free corridor\)/)).toBe(true);
    }
    {
      const l = copy();
      const g = GROVE_DATA.get(lv)![0];
      g.clearings.forEach((c, i) => l.decor.push({ id: 99400 + i, kind: 'bamboo', pos: { x: c.x, y: 0, z: c.z }, yaw: 0, scale: 1, seed: 1, tag: 'cane' }));
      expect(has(l, /no clearing ≥ 4 m across without canes/)).toBe(true);
    }
    // a fence of canes across the whole bench grove: no corridor along its long axis
    {
      const l = copy();
      let id = 99100;
      for (let x = 120; x <= 154; x += 0.9) l.decor.push({ id: id++, kind: 'bamboo', pos: { x, y: 0, z: 36 }, yaw: 0, scale: 1, seed: 1, tag: 'cane' });
      expect(validateLevel(l, { skipGaps: true }).some((m) => /bamboo grove at .*no 1\.6 m corridor through it along z/.test(m))).toBe(true);
    }
    // a thicket zone stretched 3 m higher (no longer following the ground), and one over a patrol leg
    {
      const l = structuredClone(lv);
      const z = l.zones.find((zz) => zz.kind === 'thicket')!;
      z.box.max.y += 3;
      expect(has(l, new RegExp(`thicket ${z.id}: top .* above the lowest ground under it`))).toBe(true);
    }
    {
      const l = structuredClone(lv);
      const z = l.zones.find((zz) => zz.kind === 'thicket')!;
      const e = l.spawns.enemies.find((en) => en.patrol && en.patrol.length > 1)!;
      z.box.min.x = e.patrol![0].x - 1;
      z.box.max.x = e.patrol![0].x + 1;
      z.box.min.z = e.patrol![0].z - 1;
      z.box.max.z = e.patrol![0].z + 1;
      expect(has(l, new RegExp(`thicket ${z.id}: within 1 m of the patrol of ${e.id}`))).toBe(true);
    }
    // a 1.65 m decor rock with no collider
    {
      const l = structuredClone(lv);
      const r = l.decor.find((d) => d.kind === 'rock')!;
      r.scale = 1.5;
      expect(has(l, new RegExp(`decor rock ${r.id} .* 1\\.65 m tall with no collider`))).toBe(true);
    }
    expect(canes().length).toBeGreaterThan(0);
  }, 120000);

  it('natural climbing: trunks are round, fort climb paths are stone or vine', () => {
    expectProblem((l) => delete l.solids.find((s) => s.tag === 'trunk')!.shape, /a tree trunk is round/);
    expectProblem((l) => (l.solids.find((s) => s.tag === 'tower')!.climbable = true), /a fort's climbable faces are stone or vine/);
    expectProblem((l) => (l.solids.find((s) => s.tag === 'vine')!.climbable = false), /vine strips are climbable/);
  });

  it('vines: one flush strand of a sheer face — proud strips, short strands, climbable hosts and a second strand are rejected', () => {
    const lv = buildRiverValley(1);
    const vp = (l: Level) => vineProblems(l, new PhysicsWorld(l));
    expect(vp(lv)).toEqual([]);
    const tower = lv.solids.find((s) => s.material === 'vine' && s.group === 1)!;
    const thinX = tower.box.max.x - tower.box.min.x < tower.box.max.z - tower.box.min.z;
    const clone = () => structuredClone(lv);
    // the old 2 m strip, 0.15 m proud of the face beside the strand
    {
      const l = clone();
      const b = l.solids.find((s) => s.id === tower.id)!.box;
      const strip = thinX ? box3(b.min.x - 0.15, b.min.y, b.max.z + 0.6, b.min.x, b.max.y, b.max.z + 2.6) : box3(b.max.x + 0.6, b.min.y, b.min.z - 0.15, b.max.x + 2.6, b.max.y, b.min.z);
      const front = thinX ? (b.min.x + b.max.x) / 2 : (b.min.z + b.max.z) / 2;
      void front;
      l.solids.push({ id: 99001, box: strip, material: 'vine', climbable: true, tag: 'vine' });
      const p = vp(l).filter((m) => m.startsWith('vine 99001'));
      expect(p.some((m) => /2\.00 m wide/.test(m)), p.join(' | ')).toBe(true);
    }
    // a strand ending 3 m below the top of its tower
    {
      const l = clone();
      l.solids.find((s) => s.id === tower.id)!.box.max.y -= 3;
      expect(vp(l).some((m) => m.startsWith(`vine ${tower.id}: ends 3.00 m below the top`))).toBe(true);
    }
    // a strand on (or beside) a climbable face
    {
      const l = clone();
      for (const s of l.solids) if (s.group === 1 && s.tag === 'tower') s.climbable = true;
      expect(vp(l).some((m) => m.startsWith(`vine ${tower.id}:`) && /climbable face/.test(m))).toBe(true);
    }
    // a second strand on the same face
    {
      const l = clone();
      const b = tower.box;
      const shift = thinX ? { x: 0, z: 1.5 } : { x: 1.5, z: 0 };
      l.solids.push({ id: 99002, box: box3(b.min.x + shift.x, b.min.y, b.min.z + shift.z, b.max.x + shift.x, b.max.y, b.max.z + shift.z), material: 'vine', climbable: true, tag: 'vine' });
      expect(vp(l).some((m) => m.includes(`${tower.id} and 99002: two vines on one face`))).toBe(true);
    }
  }, 60000);

  it('rooftops: house roofs reachable, edges clean, no trap gaps between houses; fort upper circuits reachable', () => {
    const houseRoof = (l: Level) => l.solids.find((s) => s.tag === 'roof' && l.solids.some((h) => h.tag === 'house' && h.group === s.group))!;
    // clutter at an open roof edge (a post reaching 0.1 m above the roof, just outside its −x edge)
    expectProblem((l) => {
      const r = houseRoof(l).box;
      l.solids.push({ id: 9990, box: box3(r.min.x - 0.4, -0.6, r.min.z + 1, r.min.x - 0.1, r.max.y + 0.1, r.min.z + 1.3), material: 'wood', tag: 'pillar' });
    }, /roof \d+: edge fouled by solid 9990/);
    // a 0.6 m gap between two houses traps a body
    expectProblem((l) => {
      const h = l.solids.find((s) => s.tag === 'house')!.box;
      l.solids.push({ id: 9991, box: box3(h.max.x + 0.6, h.min.y, h.min.z, h.max.x + 5, h.max.y, h.max.z), material: 'plaster', tag: 'house', group: 9991 });
    }, /traps a body/);
    // a roof 6.5 m up with no crate or neighbour: out of reach
    expectProblem((l) => {
      const r = houseRoof(l);
      const h = l.solids.find((s) => s.tag === 'house' && s.group === r.group)!;
      h.box.max.y += 3;
      r.box.min.y += 3;
      r.box.max.y += 3;
    }, /roof \d+: not reachable from the ground/);
    // eaves on the towers (0.6 m overhang over the climb): the tower tops drop out of the fort circuit
    expectProblem((l) => {
      for (const t of towerBoxes(l, 1)) {
        const roof = l.solids.find((s) => s.tag === 'roof' && s.group === t.group && Math.abs(s.box.min.y - t.box.max.y) < 0.01 && s.box.min.x >= t.box.min.x && s.box.max.x <= t.box.max.x)!;
        roof.box = box3(t.box.min.x - 0.6, t.box.max.y, t.box.min.z - 0.6, t.box.max.x + 0.6, t.box.max.y + 0.6, t.box.max.z + 0.6);
      }
    }, /fort 1: \d+ upper part\(s\) not reachable from the ground/);
  });

  it('forts: every ground-level gate opening has a Fort.gate box that plugs it exactly', () => {
    expectProblem((l) => delete l.forts[0].gate, /gate opening but no Fort\.gate/);
    expectProblem((l) => (l.forts[0].gate!.max.y -= 1), /gap next to the gate/);
    expectProblem((l) => (l.forts[0].gate!.max.y += 0.5), /gate overlaps solid .* \(gate\)/);
    expectProblem((l) => {
      const g = l.forts[0].gate!;
      const d = l.forts[0].courtyard.min.z - g.max.z + 0.3;
      g.min.z += d;
      g.max.z += d;
    }, /gate box intrudes into the courtyard|gap next to the gate/);
    // G1: a second ground-level opening is rejected (single-door contract)
    expectProblem((l) => {
      const e = l.forts[0].entrances[0];
      l.forts[0].entrances.push({ min: { ...e.min, x: e.min.x + 10 }, max: { ...e.max, x: e.min.x + 13 } });
    }, /2 ground-level openings/);
    // G2: the door's faces must be the opening's
    expectProblem((l) => (l.forts[0].gate!.min.y -= 1), /gate threshold/);
    expectProblem((l) => {
      const g = l.forts[0].gate!;
      g.min.z += 0.4;
      g.max.z -= 0.4; // 1.5 → 0.7 m thick
    }, /inner\/outer face/);
  });

  it('trees: collision = the visible trunk (one centred, sized, grounded trunk per tree; saplings exempt)', () => {
    const l = mini();
    const trunks = l.solids.filter((s) => s.tag === 'trunk');
    expect(trunks.length).toBe(1); // the pine; the sapling has none, bamboo is soft (decor only)
    const pine = trunks.find((s) => s.material === 'wood')!;
    expect(pine.climbable).toBe(true);
    expect((pine.box.max.x - pine.box.min.x) / 2).toBeCloseTo(trunkHalfWidth('pine', 1), 3);
    expect(pine.box.max.y).toBeCloseTo(TREE.perchRatio * 8.6, 2);
    expect(l.decor.some((d) => d.kind === 'bamboo')).toBe(true);
    expectProblem((l) => (l.solids = l.solids.filter((s) => s !== l.solids.find((t) => t.tag === 'trunk'))), /0 trunk solids centred on it/);
    expectProblem((l) => {
      const t = l.solids.find((s) => s.tag === 'trunk')!;
      t.box.min.x += 0.05;
      t.box.max.x += 0.05;
    }, /0 trunk solids centred on it/);
    expectProblem((l) => {
      const t = l.solids.find((s) => s.tag === 'trunk')!;
      t.box.min.x -= 0.1;
      t.box.max.x += 0.1;
    }, /half-width/);
    expectProblem((l) => (l.decor = l.decor.filter((d) => d.kind !== 'pine')), /belongs to 0 tree decor/);
    expectProblem((l) => (l.solids.find((s) => s.tag === 'trunk')!.box.min.y = 0.2), /sunk/);
    expectProblem((l) => l.solids.push({ id: 9999, box: box3(41, 0, -40.2, 41.6, 3, -39.8), material: 'rock', tag: 'rock' }), /within 1.2 m of solid 9999/);
    expectProblem((l) => (l.checkpoints[0].pos = { x: 40, y: 0.02, z: -41.1 }), /within 1 m of checkpoint/);
    expectProblem((l) => (l.solids.find((s) => s.tag === 'trunk')!.material = 'rock'), /material rock, a pine trunk is wood/);
    expectProblem((l) => (l.solids.find((s) => s.tag === 'trunk')!.box.max.y += 2), /top .* needs terrain \+/);
    expectProblem((l) => l.solids.push({ id: 9998, box: box3(59.9, -0.6, -40.1, 60.1, 5, -39.9), material: 'bamboo', tag: 'trunk', shape: 'cylinder' }), /solid 9998: material bamboo — bamboo is decor only/);
    expectProblem((l) => delete l.solids.find((s) => s.tag === 'trunk' && s.material === 'wood')!.climbable, /climbable false, .* pine must be true/);
  });


  it('accepts a well-formed level', () => {
    expect(validateLevel(mini())).toEqual([]);
    expect(validateLevel(mini(), { fine: true, hazardStretch: () => true })).toEqual([]);
  });

  it('deep water is a hazard only where the level says so (swimmable elsewhere)', () => {
    const l = structuredClone(mini());
    const t = l.terrain;
    for (let r = 0; r < t.rows; r++) for (let c = 13; c <= 17; c++) t.heights[r * t.cols + c] = -3;
    expect(validateLevel(l, { fine: true }).some((p) => /touches no deepWater/.test(p))).toBe(false);
    expect(validateLevel(l, { fine: true, hazardStretch: () => true }).some((p) => /touches no deepWater/.test(p))).toBe(true);
  });

  it('terrain: heights length, bounds inside, killVolume', () => {
    expectProblem((l) => l.terrain.heights.pop(), /heights\.length/);
    expectProblem((l) => (l.bounds.max.x = 500), /bounds: .* inside the terrain/);
    expectProblem((l) => (l.zones = l.zones.filter((z) => z.kind !== 'killVolume')), /no killVolume/);
    expectProblem((l) => (l.zones.find((z) => z.kind === 'killVolume')!.box.max.y = 5), /killVolume spans/);
  });

  it('ids: unique per kind, enemy ids in 2…9999', () => {
    expectProblem((l) => (l.solids[1].id = l.solids[0].id), /solid: duplicate id/);
    expectProblem((l) => (l.decor.push({ ...l.decor[0] })), /decor: duplicate id/);
    // (two barred gates of one number, whichever is placed first; two numbers are no fault)
    const box = box3(0, 0, 0, 1, 1, 1), gate = (id: number, group: number) => ({ id, bar: [box], court: box, groups: [group] });
    for (const pair of [[gate(21, 901), gate(21, 902)], [gate(21, 902), gate(21, 901)]]) expectProblem((l) => (l.barredGates = pair), /barred gate: duplicate id 21/);
    expect(duplicateIds({ ...mini(), barredGates: [gate(21, 901), gate(22, 902)] })).toEqual([]);
    expectProblem((l) => (l.spawns.enemies[0].id = 1), /id must be an integer in 2…9999/);
    expectProblem((l) => (l.spawns.enemies[0].id = 12000), /id must be an integer in 2…9999/);
  });

  it('squads are 3–5 ninjas', () => {
    expectProblem((l) => (l.spawns.enemies = l.spawns.enemies.filter((e) => e.kind === 'shogun' || e.id !== l.spawns.enemies.find((n) => n.kind === 'ninja')!.id)), /ninja group 1: 2 ninjas/);
  });

  it('forts: boss, courtyard size / flatness / zone / shogun inside, entrances open', () => {
    expectProblem((l) => (l.forts[0].bossSpawnId = 4242), /names no enemy spawn/);
    expectProblem((l) => (l.spawns.enemies.find((e) => e.kind === 'shogun')!.fortId = 7), /must be a shogun with fortId 1/);
    expectProblem((l) => (l.forts[0].courtyard.max.x = l.forts[0].courtyard.min.x + 20), /smaller than 30 × 30/);
    expectProblem((l) => (l.zones = l.zones.filter((z) => z.kind !== 'fortInterior')), /not covered in 3D by a fortInterior zone/);
    expectProblem((l) => {
      const c = l.forts[0].courtyard;
      const t = l.terrain;
      const col = Math.round((c.min.x + 6 - t.originX) / t.cellSize);
      const row = Math.round((c.min.z + 6 - t.originZ) / t.cellSize);
      t.heights[row * t.cols + col] = 1.5;
    }, /courtyard is not flat/);
    expectProblem((l) => {
      const s = l.spawns.enemies.find((e) => e.kind === 'shogun')!;
      s.pos.x = l.forts[0].courtyard.min.x - 30;
    }, /stands outside the courtyard/);
    expectProblem((l) => l.solids.push({ id: 9999, box: structuredClone(l.forts[0].entrances[0]), material: 'wood', tag: 'crate' }), /entrance 0 is blocked/);
  });

  it('spawns, checkpoints and patrol points rest on the ground with headroom', () => {
    expectProblem((l) => (l.spawns.player.y += 2), /player start .* not resting on the ground/);
    expectProblem((l) => (l.checkpoints[0].pos.y -= 1), /checkpoint 1 .* below the terrain/);
    expectProblem((l) => {
      const p = l.spawns.player;
      l.solids.push({ id: 9998, box: box3(p.x - 1, p.y + 1, p.z - 1, p.x + 1, p.y + 1.4, p.z + 1), material: 'rock' });
    }, /player start .* no 1\.9 m clearance/);
    expectProblem((l) => (l.spawns.enemies.find((e) => e.patrol)!.patrol![1].y += 3), /patrol\[1\] .* not resting/);
  });

  it('patrol legs are walkable straight lines', () => {
    expectProblem((l) => {
      l.solids.push({ id: 9997, box: box3(-11, -0.6, -11, -9, 3, -9), material: 'stone', tag: 'wall' });
    }, /patrol leg 0 .* blocked by solid 9997/);
    expectProblem((l) => {
      const t = l.terrain;
      for (let c = 0; c < t.cols; c++) t.heights[Math.round((-10 + 100) / 2) * t.cols + c] = 2;
    }, /patrol leg 0 .* (climbs|grade)/);
    // a smooth 38° ramp: every 0.5 m step stays under the 0.4 m auto step, but the grade is over the 35° walk limit
    expectProblem((l) => {
      const t = l.terrain;
      for (const z of [-12, -10, -8])
        for (let c = 0; c < t.cols; c++) {
          const x = -100 + c * 2;
          t.heights[Math.round((z + 100) / 2) * t.cols + c] = Math.min(Math.max(0, x + 16), 6) * Math.tan((38 * Math.PI) / 180);
        }
    }, /patrol leg 0 .* \d+° grade/);
  });

  it('route markers hang anywhere inside the bounds: a flag line 5 m up passes; one outside the level bounds fails', () => {
    const lv = buildRiverValley(1);
    const p = lv.spawns.player;
    const mk = (id: number, x: number, y: number, z: number) => ({ id, kind: 'routeMarker' as DecorKind, pos: { x, y, z }, yaw: 0, scale: 4, seed: 1, tag: 'flags' });
    const ok = structuredClone(lv);
    ok.decor.push(mk(99401, p.x + 4, p.y + 5, p.z));
    expect(validateLevel(ok).filter((m) => /decor 99401/.test(m))).toEqual([]);
    const high = structuredClone(lv);
    high.decor.push(mk(99402, p.x + 4, lv.bounds.max.y + 10, p.z));
    expect(validateLevel(high).some((m) => /decor 99402 \(routeMarker\).*height outside level\.bounds/.test(m))).toBe(true);
    const off = structuredClone(lv);
    off.decor.push(mk(99403, lv.bounds.max.x + 10, p.y + 5, p.z));
    expect(validateLevel(off).some((m) => /decor 99403 \(routeMarker\): outside level\.bounds/.test(m))).toBe(true);
  }, 120000);

  it('slivers: a 0.1 m strip with an open top beside a wall is reported; a flush vine is not', () => {
    const lv = buildRiverValley(1);
    const p = lv.spawns.player;
    const l = structuredClone(lv);
    l.solids.push({ id: 99301, box: box3(p.x + 6, p.y - 0.5, p.z, p.x + 6.1, p.y + 1, p.z + 3), material: 'wood', tag: 'fence' });
    expect(validateLevel(l).some((m) => /solid 99301 \(fence\): a 0\.100 m sliver/.test(m))).toBe(true);
    const v = structuredClone(lv);
    v.solids.push({ id: 99302, box: box3(p.x + 6, p.y - 0.5, p.z, p.x + 6.1, p.y + 1, p.z + 3), material: 'vine', tag: 'vine', climbable: true });
    expect(validateLevel(v).some((m) => /solid 99302.*sliver/.test(m))).toBe(false);
  }, 120000);

  it('seals and gates: no body starts inside a Fort.seal (valley: a seal over the player start, one over an enemy) or a foreign Fort.gate', () => {
    const lv = buildRiverValley(1);
    const sealOver = (l: Level, p: { x: number; y: number; z: number }) => {
      const f = l.forts[0];
      f.seal = [box3(p.x - 1, p.y - 0.5, p.z - 1, p.x + 1, p.y + 3, p.z + 1)];
    };
    {
      const l = structuredClone(lv);
      sealOver(l, l.spawns.player);
      expect(validateLevel(l).some((m) => /player start: inside fort 1's seal 0/.test(m))).toBe(true);
    }
    {
      const l = structuredClone(lv);
      const e = l.spawns.enemies.find((q) => q.kind === 'ninja')!;
      sealOver(l, e.pos);
      expect(validateLevel(l).some((m) => new RegExp(`ninja ${e.id}: inside fort 1's seal 0`).test(m))).toBe(true);
    }
    {
      // a gate closing on the player start is reported; on the fort's own shogun it is not
      const l = structuredClone(lv);
      const p = l.spawns.player;
      l.forts[0].gate = box3(p.x - 1, p.y, p.z - 1, p.x + 1, p.y + 3, p.z + 1);
      expect(validateLevel(l).some((m) => /player start: inside fort 1's gate/.test(m))).toBe(true);
      const boss = l.spawns.enemies.find((q) => q.id === l.forts[0].bossSpawnId)!;
      l.forts[0].gate = box3(boss.pos.x - 1, boss.pos.y, boss.pos.z - 1, boss.pos.x + 1, boss.pos.y + 3, boss.pos.z + 1);
      expect(validateLevel(l).some((m) => /inside fort 1's gate/.test(m))).toBe(false);
    }
  }, 120000);

  it('S5: spawns need the centre ground ± 0.05, 1.9 m clearance (isFree) and ≤ 0.8 m of water', () => {
    expectProblem((l) => (l.spawns.player.y += 0.06), /player start .* not resting on the ground under its centre/);
    expectProblem((l) => {
      const p = l.spawns.player;
      l.solids.push({ id: 9996, box: box3(p.x - 2, p.y + 1.71, p.z - 2, p.x + 2, p.y + 2.2, p.z + 2), material: 'wood', tag: 'beam' });
    }, /player start .* no 1\.9 m clearance/);
    expectProblem((l) => {
      // feet below the footprint's terrain: isFree fails even though the centre is on the ground
      const t = l.terrain;
      const p = l.spawns.player;
      const col = Math.round((p.x + 0.3 - t.originX) / t.cellSize);
      const row = Math.round((p.z + 0.3 - t.originZ) / t.cellSize);
      t.heights[row * t.cols + col] += 0.4;
    }, /player start .* (no 1\.9 m clearance|not resting)/);
    expectProblem((l) => {
      const hf = new Heightfield(l.terrain);
      const bed = hf.height(-70, -80);
      l.spawns.player = { x: -70, y: bed + 0.02, z: -80 };
      l.rivers[0].surfaceY = l.rivers[0].surfaceY.map(() => bed + 1);
    }, /player start .* stands in 0\.98 m of water/);
  });

  it('S6: forts — reverse shogun link, 3D interior cover, closed climbable enclosure', () => {
    expectProblem((l) => (l.solids = l.solids.filter((s) => s.tag !== 'fort-wall')), /enclosure broken/);
    expectProblem((l) => (l.solids.find((s) => s.tag === 'fort-wall')!.climbable = false), /enclosure broken .* not climbable/);
    expectProblem((l) => (l.forts = []), /shogun 900: fortId 1 names no fort/);
    expectProblem((l) => {
      const z = l.zones.find((zz) => zz.kind === 'fortInterior')!;
      z.box.min.y += 100;
      z.box.max.y += 100;
    }, /not covered in 3D by a fortInterior zone/);
  });

  it('N1 / N2: standing crates are sunk; boats float on a river', () => {
    expectProblem((l) => {
      const c = l.solids.find((s) => s.tag === 'crate')!;
      c.box.min.y = -0.3;
    }, /crate.*must be sunk/);
    expectProblem((l) => l.decor.push({ id: 777, kind: 'boat', pos: { x: 40, y: 0, z: -40 }, yaw: 0, scale: 1, seed: 1 }), /boat.*must float on a river/);
  });

  it('B2: deep-water zones — real bodies both ways', () => {
    // a deep pool in the mini stream (z −20 … 20): zones from deepWaterBoxes pass; none / one broad slab fail
    const make = (zones: 'none' | 'auto' | 'slab') => {
      const l = structuredClone(mini());
      const t = l.terrain;
      for (let r = 0; r < t.rows; r++)
        for (let c = 0; c < t.cols; c++) {
          const x = t.originX + c * t.cellSize;
          const z = t.originZ + r * t.cellSize;
          if (Math.abs(z) < 20 && Math.abs(x + 70) < 4) t.heights[r * t.cols + c] = Math.min(t.heights[r * t.cols + c], -3);
        }
      l.zones = l.zones.filter((zz) => zz.kind !== 'deepWater');
      if (zones === 'auto') deepWaterBoxes(l.rivers[0], new Heightfield(t), l.bounds).forEach((b, i) => l.zones.push({ id: 5000 + i, kind: 'deepWater', box: b }));
      if (zones === 'slab') l.zones.push({ id: 6000, kind: 'deepWater', box: box3(-76, -6, -40, -64, -0.85, 40) });
      return validateLevel(l, { fine: true, hazardStretch: () => true });
    };
    expect(make('auto')).toEqual([]);
    expect(make('none').some((p) => /standing .* deep .* touches no deepWater zone/.test(p))).toBe(true);
    expect(make('slab').some((p) => /wading .* touches deepWater zone 6000/.test(p))).toBe(true);
  });

  it('rivers: same-length arrays, bed below the surface, deep parts covered', () => {
    expectProblem((l) => l.rivers[0].widths.pop(), /lengths differ/);
    expectProblem((l) => (l.rivers[0].surfaceY = [-5, -5, -5]), /not below the surface/);
    expectProblem((l) => {
      const t = l.terrain;
      for (let r = 0; r < t.rows; r++) for (let c = 13; c <= 17; c++) t.heights[r * t.cols + c] = -3;
    }, /standing .* deep .* touches no deepWater zone/);
  });

  it('grounded solids are sunk ≥ 0.5 m; no wedge gaps between solids', () => {
    expectProblem((l) => (l.solids.find((s) => s.tag === 'fort-wall')!.box.min.y = 0), /fort-wall.*must be sunk/);
    expectProblem((l) => {
      l.solids.push({ id: 9990, box: box3(60, -0.6, -60, 61, 4, -50), material: 'stone', tag: 'wall' });
      l.solids.push({ id: 9991, box: box3(61.5, -0.6, -60, 62.5, 4, -50), material: 'stone', tag: 'wall' });
    }, /0\.50 m x gap/);
  });

  it('decor rests on the ground', () => {
    expectProblem((l) => (l.decor[0].pos.y = 6), /decor .* not on the ground/);
  });

  it('runs on the core test level (findings are reported, not asserted)', () => {
    const findings = validateLevel(makeTestLevel());
    expect(Array.isArray(findings)).toBe(true);
  });
});

describe('return poses (the valley)', () => {
  it('the spawn and every checkpoint are valid return poses; a checkpoint in a kill volume is caught', () => {
    const v = buildRiverValley(1);
    const poses = (l: Level) => validateLevel(l).filter((p) => /return pose|hazard zone/.test(p) && /player start|checkpoint|section/.test(p));
    expect(poses(v)).toEqual([]);
    const m = structuredClone(v);
    const cp = m.checkpoints[2].pos;
    m.zones.push({ id: 99402, kind: 'killVolume', box: box3(cp.x + 0.5, cp.y - 1, cp.z - 1, cp.x + 1.5, cp.y + 2, cp.z + 1) });
    expect(poses(m).join('\n')).toMatch(/checkpoint .*not a return pose — a hazard zone within 0\.5 m/);
  }, 120_000);
});
