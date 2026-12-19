// ARENA 3 (the journey coder's loan): THE WARD AND THE GATEHOUSE helpers (written here; the world coder lifts them into
// arenaKit.ts for every boss arena)
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { longJump } from '../../mechanics/player/jumpkit';
import { driveRoute } from '../../poc/world/routeDriver';
import type { RoutePoint } from '../riverValley';
import { box3, type Box3 } from '../../core/math';
import { LevelBuilder } from '../builder';
import { TerrainComposer } from '../terrain';
import { buildAscentPreview } from '../relief';
import { ascentJourneyDraft } from '../relief.draft';
import { A3_PAD0, entranceGatehouse, wardsOf } from './arena3';
import { ARENAS, type ArenaInfo } from './arenaKit';
import { buildArenas } from './arenas';
import { ASCENT, type AscentLayout } from './layout';

const overlap = (a: Box3, b: Box3) => a.min.x < b.max.x - 1e-6 && b.min.x < a.max.x - 1e-6 && a.min.y < b.max.y - 1e-6 && b.min.y < a.max.y - 1e-6 && a.min.z < b.max.z - 1e-6 && b.min.z < a.max.z - 1e-6;
const inside = (bs: Box3[], x: number, y: number, z: number) => bs.some((b) => x >= b.min.x - 1e-6 && x <= b.max.x + 1e-6 && y >= b.min.y - 1e-6 && y <= b.max.y + 1e-6 && z >= b.min.z - 1e-6 && z <= b.max.z + 1e-6);
const flat = (y: number) => {
  const tc = new TerrainComposer(-10, -10, 1, 61, 61);
  tc.forEachIn({ x0: -10, z0: -10, x1: 50, z1: 50 }, (i) => {
    tc.heights[i] = y;
  });
  return new LevelBuilder('wards', tc.toData());
};

describe('wardsOf: the boss ward (Fort.wards)', () => {
  const bounds = box3(0, 9, 0, 32, 22, 32.4);
  const floor = 10;
  const gate = box3(9, floor, 0, 13, floor + 4, 0.6);
  const W = wardsOf(bounds, floor, [gate]);

  it('slabs 0.4 m thick just outside the bounds, from the floor − 3 to the floor + 14', () => {
    for (const s of W) {
      expect(Math.min(s.max.x - s.min.x, s.max.z - s.min.z)).toBeCloseTo(0.4, 6);
      expect(s.min.y).toBeCloseTo(floor - 3, 6);
      expect(s.max.y).toBeCloseTo(floor + 14, 6);
      // outside: no slab cuts into the bounds' footprint
      expect(overlap({ min: { ...s.min, y: 0 }, max: { ...s.max, y: 100 } }, { min: { ...bounds.min, y: 0 }, max: { ...bounds.max, y: 100 } })).toBe(false);
    }
  });

  it('butt-jointed: no two slabs overlap', () => {
    for (let i = 0; i < W.length; i++) for (let j = i + 1; j < W.length; j++) expect(overlap(W[i], W[j]), `${i} × ${j}`).toBe(false);
  });

  it('closes the whole ring (corners included) except over the gate, which the gatehouse closes', () => {
    const y = floor + 1;
    const ring: [number, number][] = [];
    for (let t = -0.2; t <= 32.2; t += 0.25) ring.push([t, -0.2], [t, 32.6]);
    for (let t = -0.2; t <= 32.6; t += 0.25) ring.push([-0.2, t], [32.2, t]);
    const open = ring.filter(([x, z]) => !inside(W, x, y, z));
    expect(open.every(([x, z]) => z < 0 && x >= gate.min.x - 1e-6 && x <= gate.max.x + 1e-6), JSON.stringify(open.slice(0, 5))).toBe(true);
    expect(open.length).toBeGreaterThan(0);
  });

  it('floorAt: a slab over a channel bed below the floor − 3 goes down to 0.5 m under the bed; the others keep floor − 3', () => {
    const bed = (x: number, z: number) => (x > 32 && z > 10 && z < 14 ? floor - 5 : floor);
    const C = wardsOf(bounds, floor, [gate], bed);
    const east = C.filter((s) => s.min.x >= 32 - 1e-6);
    expect(east.length).toBeGreaterThan(0);
    for (const s of east) expect(s.min.y).toBeCloseTo(floor - 5.5, 6);
    for (const s of C.filter((q) => q.min.x < 32 - 1e-6)) expect(s.min.y).toBeCloseTo(floor - 3, 6);
    for (let i = 0; i < C.length; i++) for (let j = i + 1; j < C.length; j++) expect(overlap(C[i], C[j])).toBe(false);
  });

  it('with no openings it is four slabs; an opening on another side splits only that side', () => {
    expect(wardsOf(bounds, floor)).toHaveLength(4);
    const east = box3(32, floor, 14, 32.6, floor + 4, 18);
    const E = wardsOf(bounds, floor, [east]);
    expect(E).toHaveLength(5);
    expect(inside(E, 32.2, floor + 1, 16)).toBe(false);
    expect(inside(E, 32.2, floor + 1, 13)).toBe(true);
  });
});

describe('entranceGatehouse', () => {
  it('posts either side and a lintel from the door to the top: the shut door has no standable top under `top`', () => {
    const b = flat(10);
    const gate = box3(9, 10, 0, 13, 14, 0.6);
    const [a, c, lintel] = entranceGatehouse(b, gate, 10, 22, 103);
    expect(a.box.max.x).toBeCloseTo(9, 6);
    expect(c.box.min.x).toBeCloseTo(13, 6);
    expect(lintel.box.min.y).toBeCloseTo(14, 6);
    for (const s of [a, c, lintel]) expect(s.box.max.y).toBeCloseTo(22, 6);
    // through the wall and the ward's plane: 0.4 m beyond the door on both faces
    for (const s of [a, c, lintel]) {
      expect(s.box.min.z).toBeCloseTo(-0.4, 6);
      expect(s.box.max.z).toBeCloseTo(1.0, 6);
    }
    // the lintel spans the door exactly (no gap a body fits through between the door's top and the lintel)
    expect(lintel.box.min.x).toBeCloseTo(9, 6);
    expect(lintel.box.max.x).toBeCloseTo(13, 6);
    // with the court known (inside +z): flush with the door's inner face, where the leaves hang — their sweep is clear
    const inner = entranceGatehouse(flat(10), gate, 10, 22, 103, box3(2, 9.5, 2, 30, 18, 30));
    for (const q of inner) {
      expect(q.box.min.z).toBeCloseTo(-0.4, 6);
      expect(q.box.max.z).toBeCloseTo(0.6, 6);
    }
    // with the wards: the gate's span is closed by the gatehouse, the posts meet the ward's split
    const W = wardsOf(box3(0, 9, 0, 32, 22, 32.4), 10, [gate]);
    const south = W.filter((s) => s.max.z <= 0 + 1e-6);
    expect(south.map((s) => [s.min.x, s.max.x])).toEqual([
      [0, 9],
      [13, 32],
    ]);
  });
});

// THE PIN (the lead): the Hollow Ronin's fight is the same relative to his pad on today's layout and on the journey's —
// every solid's footprint and top, every deck and kick pair, his spawn, the court, the gate, the bell, the mist and
// lanterns — so he needs no re-bench. (A foundation's BOTTOM follows the ground under it and is not compared.)
describe('arena 3: the pin — the same fight relative to the pad on today\'s layout and the journey\'s', () => {
  const T = { timeout: 300_000 };
  const r = (v: number) => Math.round(v * 1000) / 1000;
  const arena3On = (layout: AscentLayout) => {
    const pv = buildAscentPreview(layout, 1, { trees: false });
    const b = new LevelBuilder('pin', pv.level.terrain);
    const [fort] = buildArenas(b, {}, layout, ['A3']);
    const info = ARENAS.find((a) => a.stop === 'A3') as ArenaInfo;
    const stop = layout.stops.find((q) => q.id === 'A3')!;
    const o = { x: stop.pad!.x0, y: stop.y, z: stop.pad!.z0 };
    const rel = (bx: Box3, bottom = false) => [r(bx.min.x - o.x), bottom ? r(bx.min.y - o.y) : 0, r(bx.min.z - o.z), r(bx.max.x - o.x), r(bx.max.y - o.y), r(bx.max.z - o.z)];
    const pt = (p: { x: number; y?: number; z: number }) => [r(p.x - o.x), p.y === undefined ? 0 : r(p.y - o.y), r(p.z - o.z)];
    return {
      origin: o,
      solids: b.solids.map((q) => `${q.material}/${q.tag}/${q.group}/${q.shape ?? 'box'} ${rel(q.box).join(',')}`).sort(),
      decor: b.decor.map((d) => `${d.kind}/${d.tag} ${pt(d.pos).join(',')} ${r(d.yaw)} ${r(d.scale)}`).sort(),
      zones: b.zones.map((z) => `${z.kind}/${z.tag} ${rel(z.box, true).join(',')}`).sort(),
      enemies: b.enemies.map((e) => `${e.class}/${e.boss}/${e.groupId} ${pt(e.pos).join(',')} ${r(e.yaw)}`).sort(),
      fort: { court: rel(fort.courtyard, true), bounds: rel(fort.bounds, true), gate: fort.gate && rel(fort.gate, true), entrances: fort.entrances.map((q) => rel(q, true)), shrine: fort.shrine && pt(fort.shrine) },
      info: {
        floor: r(info.floorY - o.y),
        kick: info.kickPairs.map((k) => [r(k.lane.x0 - o.x), r(k.lane.z0 - o.z), r(k.lane.x1 - o.x), r(k.lane.z1 - o.z), k.axis]),
        perimeter: info.perimeter.map((q) => [r(q.x0 - o.x), r(q.z0 - o.z), r(q.x1 - o.x), r(q.z1 - o.z)]),
        decks: info.decks.length,
        entry: [r(info.entry[0] - o.x), r(info.entry[1] - o.z)],
        exit: info.exit && [r(info.exit[0] - o.x), r(info.exit[1] - o.z)],
        lanes: info.chargeLanes.length,
        clear: info.clearRadius,
      },
    };
  };

  it('today and the journey: identical relative to the pad (the journey\'s pad moved, the fight did not)', T, () => {
    const today = arena3On(ASCENT);
    const journey = arena3On(ascentJourneyDraft());
    expect(today.origin).toEqual({ x: A3_PAD0.x, y: 46, z: A3_PAD0.z });
    expect(journey.origin.z).not.toBe(today.origin.z);
    console.log(`ARENA3 pin: today pad (${today.origin.x}, ${today.origin.y}, ${today.origin.z}) → journey pad (${journey.origin.x}, ${journey.origin.y}, ${journey.origin.z}); ${today.solids.length} solids, ${today.decor.length} decor, ${today.enemies.length} spawns`);
    expect(journey.solids).toEqual(today.solids);
    expect(journey.decor).toEqual(today.decor);
    expect(journey.zones).toEqual(today.zones);
    expect(journey.enemies).toEqual(today.enemies);
    expect(journey.fort).toEqual(today.fort);
    expect(journey.info).toEqual(today.info);
  });
});

// THE RONIN's WARD AND GATEHOUSE (the user: you cannot leave a boss fight): on today's layout and the journey's — the
// ring closed (ward or gatehouse at every point round the bounds), nothing of the arena inside a slab, and the real
// motor, gate and ward solid, ends every try to leave INSIDE.
describe('arena 3: the ward and the gatehouse', () => {
  const T = { timeout: 600_000 };
  const built = (layout: AscentLayout, seed = 1) => {
    const pv = buildAscentPreview(layout, seed, { trees: false });
    const b = new LevelBuilder('a3', pv.level.terrain);
    const [fort] = buildArenas(b, {}, layout, ['A3']);
    return { pv, b, fort, stop: layout.stops.find((q) => q.id === 'A3')! };
  };
  const strictly = (a: Box3, c: Box3) => a.min.x < c.max.x - 1e-3 && c.min.x < a.max.x - 1e-3 && a.min.y < c.max.y - 1e-3 && c.min.y < a.max.y - 1e-3 && a.min.z < c.max.z - 1e-3 && c.min.z < a.max.z - 1e-3;

  for (const [name, layout] of [['today', ASCENT], ['the journey', ascentJourneyDraft()]] as [string, AscentLayout][])
    it(`${name}: the ring is closed and nothing of the arena stands in a slab`, T, () => {
      const { b, fort } = built(layout);
      const W = fort.wards ?? [];
      expect(W.length).toBeGreaterThanOrEqual(4);
      const house = b.solids.filter((q) => q.tag === 'gatehouse' || q.tag === 'gatehouse-lintel');
      expect(house).toHaveLength(3);
      const B = fort.bounds;
      const y = fort.courtyard.min.y + 0.5;
      const open: string[] = [];
      for (const h of [1, 3.5, 6, 9])
        for (const [x, z] of [
          ...Array.from({ length: 140 }, (_, i) => [B.min.x - 0.2 + ((B.max.x - B.min.x + 0.4) * i) / 139, B.min.z - 0.2]),
          ...Array.from({ length: 140 }, (_, i) => [B.min.x - 0.2 + ((B.max.x - B.min.x + 0.4) * i) / 139, B.max.z + 0.2]),
          ...Array.from({ length: 140 }, (_, i) => [B.min.x - 0.2, B.min.z - 0.2 + ((B.max.z - B.min.z + 0.4) * i) / 139]),
          ...Array.from({ length: 140 }, (_, i) => [B.max.x + 0.2, B.min.z - 0.2 + ((B.max.z - B.min.z + 0.4) * i) / 139]),
        ] as [number, number][]) {
          const at = (q: Box3) => x >= q.min.x - 1e-6 && x <= q.max.x + 1e-6 && y + h >= q.min.y && y + h <= q.max.y && z >= q.min.z - 1e-6 && z <= q.max.z + 1e-6;
          // (the door itself is the gate: shut while the ward stands)
          if (!W.some(at) && !house.some((q) => at(q.box)) && !(fort.gate && at({ min: { ...fort.gate.min, z: fort.gate.min.z - 0.5 }, max: { ...fort.gate.max, z: fort.gate.max.z } }))) open.push(`(${x.toFixed(1)}, +${h}, ${z.toFixed(1)})`);
        }
      expect(open.slice(0, 8), `${open.length} open points`).toEqual([]);
      // nothing of the arena inside a slab: no solid (but the gatehouse it is split round), no spawn, no bell, no decor
      for (const s of W) {
        expect(b.solids.filter((q) => q.tag !== 'gatehouse' && q.tag !== 'gatehouse-lintel' && strictly(q.box, s)).map((q) => `${q.tag} ${q.id}`)).toEqual([]);
        const inS = (p: { x: number; y: number; z: number }) => p.x > s.min.x && p.x < s.max.x && p.z > s.min.z && p.z < s.max.z;
        expect(b.enemies.filter((e) => inS(e.pos))).toEqual([]);
        expect(fort.shrine && inS(fort.shrine)).toBeFalsy();
        expect(b.decor.filter((d) => inS(d.pos)).map((d) => d.kind)).toEqual([]);
      }
      console.log(`ARENA3 ward (${name}): ${W.length} slabs, ${W.map((s) => `[${s.min.x.toFixed(1)}…${s.max.x.toFixed(1)} × ${s.min.z.toFixed(1)}…${s.max.z.toFixed(1)}, ${s.min.y.toFixed(1)}…${s.max.y.toFixed(1)}]`).join(' ')}; gatehouse top ${house[0].box.max.y.toFixed(1)}`);
    });

  // THE REAL MOTOR, gate and ward solid, on the journey's layout (seeds 1–3): from inside every side (and off the decks)
  // a long jump at the side, straight and slanted, standing and run-up, 30 tries a side — every one ends inside.
  for (const [seed, warded] of [[1, true], [2, true], [3, true], [1, false]] as [number, boolean][])
    it(warded ? `the journey seed ${seed}: 30 tries at each side and off the decks — all end inside (gate + ward solid)` : 'the rule bites: the same tries with NO ward get out', T, () => {
      const { pv, b, fort } = built(ascentJourneyDraft(), seed);
      const level = structuredClone(pv.level);
      let id = level.solids.reduce((m, q) => Math.max(m, q.id), 0) + 1;
      for (const q of b.solids) level.solids.push({ ...q, id: id++ });
      for (const w of [...(warded ? fort.wards ?? [] : []), fort.gate!]) level.solids.push({ id: id++, box: w, material: 'stone', tag: 'ward' });
      const B = fort.bounds;
      const inside = (p: { x: number; z: number }) => p.x > B.min.x && p.x < B.max.x && p.z > B.min.z && p.z < B.max.z;
      const floor = fort.courtyard.min.y + 0.5;
      const cx = (B.min.x + B.max.x) / 2;
      const cz = (B.min.z + B.max.z) / 2;
      const sides: { name: string; at: (t: number) => { x: number; z: number }; out: { x: number; z: number } }[] = [
        { name: 'south', at: (t) => ({ x: B.min.x + 3 + t * (B.max.x - B.min.x - 6), z: B.min.z + 3 }), out: { x: 0, z: -1 } },
        { name: 'north', at: (t) => ({ x: B.min.x + 3 + t * (B.max.x - B.min.x - 6), z: B.max.z - 3 }), out: { x: 0, z: 1 } },
        { name: 'west', at: (t) => ({ x: B.min.x + 3, z: B.min.z + 3 + t * (B.max.z - B.min.z - 6) }), out: { x: -1, z: 0 } },
        { name: 'east', at: (t) => ({ x: B.max.x - 3, z: B.min.z + 3 + t * (B.max.z - B.min.z - 6) }), out: { x: 1, z: 0 } },
      ];
      const tryJump = (from: { x: number; z: number }, dir: { x: number; z: number }, standing: boolean, s: number) => {
        const sim = new Sim(structuredClone(level));
        const g = sim.physics.groundHeight(from.x, from.z).y;
        const p = createPlayer({ spawn: { x: from.x, y: g, z: from.z }, yaw: Math.atan2(dir.x, dir.z) });
        sim.add(p);
        for (let k = 0; k < 20; k++) sim.step(emptyInput(), FIXED_DT);
        longJump(sim, p, { target: { x: from.x + dir.x * 16, z: from.z + dir.z * 16 }, standing, jitter: { ticks: 3, yaw: 0.1, seed: s } });
        for (let k = 0; k < 90; k++) sim.step(emptyInput(), FIXED_DT);
        return p.pos;
      };
      const out: string[] = [];
      let n = 0;
      for (const sd of sides)
        for (let i = 0; i < 30; i++) {
          const t = (i % 10) / 9;
          const slant = [-0.5, 0, 0.5][Math.floor(i / 10)];
          const dir = { x: sd.out.x + (sd.out.z !== 0 ? slant : 0), z: sd.out.z + (sd.out.x !== 0 ? slant : 0) };
          const L = Math.hypot(dir.x, dir.z);
          // run-up tries start 6 m further in (to the side's edge they sprint), standing ones at the edge
          const standing = i % 2 === 0;
          const a = sd.at(t);
          const from = standing ? a : { x: a.x - (sd.out.x * 6), z: a.z - (sd.out.z * 6) };
          const q = tryJump(from, { x: dir.x / L, z: dir.z / L }, standing, seed * 1000 + n);
          n++;
          if (!inside(q)) out.push(`${sd.name} #${i} → (${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`);
        }
      // off the decks (the kick pair's 4.2 m stubs and the 3 m central plinth), at the nearest side
      const decks = b.solids.filter((q) => q.box.max.y - floor > 2.5 && q.box.max.y - floor < 4.6 && inside({ x: (q.box.min.x + q.box.max.x) / 2, z: (q.box.min.z + q.box.max.z) / 2 }));
      for (const d of decks)
        for (let i = 0; i < 6; i++) {
          const c = { x: (d.box.min.x + d.box.max.x) / 2, z: (d.box.min.z + d.box.max.z) / 2 };
          const dir = [{ x: 1, z: 0 }, { x: -1, z: 0 }, { x: 0, z: 1 }, { x: 0, z: -1 }, { x: 0.7, z: 0.7 }, { x: -0.7, z: 0.7 }][i];
          const q = tryJump(c, dir, true, seed * 1000 + n++);
          if (!inside(q)) out.push(`deck ${d.id} #${i} → (${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`);
        }
      console.log(`ARENA3 ward proof (journey seed ${seed}${warded ? '' : ', NO WARD'}): ${n} tries (${sides.length} sides × 30 + ${decks.length} decks × 6), ${out.length} left the bounds${out.length ? ': ' + out.slice(0, 6).join('; ') : ''}; centre (${cx.toFixed(0)}, ${cz.toFixed(0)})`);
      if (warded) expect(out).toEqual([]);
      else expect(out.length).toBeGreaterThan(0);
    });

  it('the journey: a drive from the Gorge shrine down the terrace stairs, through the gate, into the court', T, () => {
    const { pv, b, fort } = built(ascentJourneyDraft());
    const level = structuredClone(pv.level);
    let id = level.solids.reduce((m, q) => Math.max(m, q.id), 0) + 1;
    for (const q of b.solids) level.solids.push({ ...q, id: id++ });
    const sim = new Sim(level);
    const start = { x: 15, z: 478 };
    const p = createPlayer({ spawn: { x: start.x, y: sim.physics.groundHeight(start.x, start.z).y, z: start.z }, yaw: Math.PI / 2 });
    sim.add(p);
    for (let k = 0; k < 20; k++) sim.step(emptyInput(), FIXED_DT);
    const gx = (fort.gate!.min.x + fort.gate!.max.x) / 2;
    const route: RoutePoint[] = [start, { x: 20, z: 476 }, { x: 30, z: 477 }, { x: 41, z: 482 }, { x: gx, z: fort.gate!.min.z - 2 }, { x: gx, z: fort.gate!.max.z + 3 }, { x: (fort.courtyard.min.x + fort.courtyard.max.x) / 2, z: (fort.courtyard.min.z + fort.courtyard.max.z) / 2 }];
    const r = driveRoute(sim, p, route, { legTimeout: 30 });
    console.log(`ARENA3 drive (journey): ${r.legs}/${route.length - 1} legs, failure ${r.failure}, at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(2)}, ${p.pos.z.toFixed(1)})`);
    expect(r.failure).toBeNull();
    expect(p.pos.x > fort.courtyard.min.x && p.pos.x < fort.courtyard.max.x && p.pos.z > fort.courtyard.min.z && p.pos.z < fort.courtyard.max.z).toBe(true);
  });
});
