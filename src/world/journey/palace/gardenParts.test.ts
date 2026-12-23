// THE TEMPLE GARDEN's BUILDING BLOCKS (`gardenParts.ts`), seed 1. Most rows build them alone, on level ground with the plan's two ponds, and measure the solids
// against the plan: they need nothing else of the court. The rows on foot run there and once more in the finished level, both switches on: those are WRITTEN FOR
// THE JOINED GARDEN, and stay red until `gardenParts` is called by the build and World Terrain's lake is in.
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type InputState, type Level, type Solid } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { box3, yawOf, type Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { terrainFromFn } from '../../../core/terrain';
import { makeTestLevel } from '../../../core/testLevel';
import { createPlayer } from '../../../mechanics/player';
import { buildJourney } from '../../ascent/journey';
import { BODY, DECOR_SIZE, ENVELOPE } from '../../metrics';
import { TEMPLE_COURT_GROUND_ON } from '../../palaceGround';
import { capExitProblems, slideTopProblems } from '../../slideTop';
import { trunkBaseRadius } from '../../trunks';
import { LEG4 } from '../leg4';
import { ARROW_WALK } from './arrowWalk';
import { PAGODA } from './courtPagoda';
import { GARDEN_DECOR_OF, GARDEN_PARTS, gardenBamboo, gardenParts, gardenPaths } from './gardenParts';
import { GARDEN_PLAN as P, type P2, type Rect } from './gardenPlan';
import { palaceLift } from './graph';
import { PalaceBuilder } from './kit';
import { MAINS, TEMPLE_COURT_ON, type Site } from './templeCourt';

const T = 3_600_000, EPS = 1e-6;
/** the tallest thing on the open ground that is no cover */
const KNEE = 0.45;
const EYE = 1.55;
/** how far into the garden a descent's ground stays empty (the plan gives its half width only) */
const DESCENT_DEEP = 8;

const f2 = (v: number) => v.toFixed(2);
const show = (s: Solid) => `#${s.id} ${s.tag} (${f2(s.box.min.x)}, ${f2(s.box.min.y)}, ${f2(s.box.min.z)}) … (${f2(s.box.max.x)}, ${f2(s.box.max.y)}, ${f2(s.box.max.z)})`;
const at3 = (p: Vec3) => `(${f2(p.x)}, ${f2(p.y)}, ${f2(p.z)})`;
const middle = (s: Solid): P2 => [(s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2];
const rectOf = (s: Solid): Rect => ({ x0: s.box.min.x, z0: s.box.min.z, x1: s.box.max.x, z1: s.box.max.z });
/** the shortest way between two rects seen from above; 0 where they touch or overlap */
const apart = (a: Rect, b: Rect) => Math.hypot(Math.max(b.x0 - a.x1, a.x0 - b.x1, 0), Math.max(b.z0 - a.z1, a.z0 - b.z1, 0));
const point = ([x, z]: P2): Rect => ({ x0: x, z0: z, x1: x, z1: z });
/** ... from a solid, by its real outline: a cylinder's is its circle */
const fromSolid = (s: Solid, r: Rect) => (s.shape === 'cylinder' ? Math.max(0, apart(point(middle(s)), r) - (s.box.max.x - s.box.min.x) / 2) : apart(rectOf(s), r));
const between = (a: Solid, b: Solid) => (b.shape === 'cylinder' ? Math.max(0, fromSolid(a, point(middle(b))) - (b.box.max.x - b.box.min.x) / 2) : fromSolid(a, rectOf(b)));
/** 1 on a pond's edge, 0 in its middle */
const inPond = (o: { x: number; z: number; rx: number; rz: number }, x: number, z: number) => Math.hypot((x - o.x) / o.rx, (z - o.z) / o.rz);

/** the pagoda's balcony at the plan's place: its size and its floor's height are the pagoda's own */
const BALCONY = ((): Rect & { y: number } => {
  const B = PAGODA.balcony, hx = (B.x1 - B.x0) / 2, hz = (B.z1 - B.z0) / 2, [x, z] = P.pagoda;
  return { x0: x - hx, z0: z - hz, x1: x + hx, z1: z + hz, y: P.floor + LEG4.pagoda.eaveTop };
})();
const GATES: Record<string, Rect> = {
  'gate 3': { x0: ARROW_WALK.g3.passage[0], z0: ARROW_WALK.g3.z0, x1: ARROW_WALK.g3.passage[1], z1: ARROW_WALK.g3.z1 },
  "the temple's gate": { x0: P.gate.x0, z0: P.gate.z, x1: P.gate.x1, z1: P.gate.z },
  "the berserker's gate": { x0: P.berserkerGate.x, z0: P.berserkerGate.z - P.berserkerGate.half, x1: P.berserkerGate.x, z1: P.berserkerGate.z + P.berserkerGate.half },
};
const DESCENTS = P.descents.map(({ name, at: [x, z], into }): Rect & { name: string } =>
  into === '-x' ? { name, x0: x - DESCENT_DEEP, z0: z - P.descentClear, x1: x, z1: z + P.descentClear } : { name, x0: x - P.descentClear, z0: z - DESCENT_DEEP, x1: x + P.descentClear, z1: z });

/** THE STAGE: level ground at the plan's floor, its two ponds, and what main hands over (the snow cherry with its column, one lantern) */
function stage(): Level {
  const { lake: O, shallow: Q } = P, M = MAINS, r = trunkBaseRadius(M.cherry.kind, M.cherry.scale, M.cherry.seed)!, c = M.cherry.pos;
  const ground = (x: number, z: number) => {
    const e = inPond(O, x, z);
    if (e < 1) return O.bed + (P.floor - O.bed) * Math.max(0, (e - O.deep) / (1 - O.deep));
    return inPond(Q, x, z) < 1 ? Q.bed : P.floor;
  };
  const water = (o: typeof O | typeof Q) => ({ points: [{ x: o.x - o.rx, y: o.z }, { x: o.x + o.rx, y: o.z }], widths: [2 * o.rz, 2 * o.rz], surfaceY: [o.surface, o.surface], flow: 0 });
  return {
    name: 'the garden alone',
    bounds: box3(-44, 40, 820, 74, 120, 910),
    terrain: terrainFromFn(-44, 820, 2, 60, 46, ground),
    solids: [{ id: 1, box: box3(c.x - r, c.y - 0.6, c.z - r, c.x + r, c.y + 1.8, c.z + r), material: 'wood', tag: 'trunk', shape: 'cylinder', leg: 4 }],
    zones: [],
    rivers: [water(O), water(Q)],
    decor: [{ ...M.cherry, id: 1, leg: 4 }, { ...M.lantern, id: 2, leg: 4 }],
    spawns: { player: { x: P.wayIn[0], y: P.floor, z: P.wayIn[1] }, playerYaw: 0, enemies: [] },
    forts: [],
    checkpoints: [],
    backdrop: makeTestLevel().backdrop,
  };
}
function built(): Level {
  const level = stage(), S: Site = { level, b: new PalaceBuilder(level), changed: [], removed: [], stairs: [], coped: new Set() };
  gardenParts(S);
  return level;
}

describe("the temple garden's building blocks, alone on level ground", () => {
  const L = built(), ph = new PhysicsWorld(L);
  const tagged = (tag: string) => L.solids.filter((s) => s.tag === tag);
  const ofBridge = (s: Solid) => s.tag === 'garden-bridge' || s.tag === 'garden-bridge-rail';
  /** how far a solid rises over the floor */
  const rise = (s: Solid) => s.box.max.y - P.floor;

  it('every place of the plan has its piece, and every drawn record stands in its own solid', () => {
    const near = (s: Solid, [x, z]: P2) => Math.hypot(middle(s)[0] - x, middle(s)[1] - z) < 0.6;
    for (const [tag, list, each] of [['garden-rock', P.rocks, 2], ['garden-stone', P.stones, 1], ['garden-lantern', P.lanterns, 1], ['trunk', [...P.cherries, ...P.pines], 1]] as const) {
      expect(tagged(tag).length, tag).toBe(each * list.length);
      for (const at of list) expect(tagged(tag).filter((s) => near(s, at)).length, `${tag} at (${at.join(', ')})`).toBe(each);
    }
    const drawn = (kind: string, [x, z]: P2) => L.decor.filter((d) => d.kind === kind && Math.hypot(d.pos.x - x, d.pos.z - z) < 0.001);
    for (const [kind, list] of [[MAINS.lantern.kind, P.lanterns], [MAINS.cherry.kind, P.cherries], ['pine', P.pines]] as const) {
      expect(L.decor.filter((d) => d.kind === kind).length, kind).toBe(list.length);
      for (const at of list) {
        const [d, ...more] = drawn(kind, at);
        expect([!!d, more.length], `${kind} at (${at.join(', ')})`).toEqual([true, 0]);
        expect(GARDEN_DECOR_OF.get(L)!.has(d.id), 'the build may not take it out').toBe(true);
        const s = L.solids.find((q) => (q.tag === 'trunk' || q.tag === 'garden-lantern') && Math.hypot(middle(q)[0] - at[0], middle(q)[1] - at[1]) < 0.001)!;
        const r = kind === MAINS.lantern.kind ? DECOR_SIZE.stoneLantern.w / 2 : trunkBaseRadius(d.kind, d.scale, d.seed)!;
        expect((s.box.max.x - s.box.min.x) / 2, `${kind}: its column is the size drawn`).toBeCloseTo(r, 2);
      }
    }
    // (main's own cherry and lantern moved, their ids kept; there is one snow cherry)
    expect(L.decor.filter((d) => d.tag === MAINS.cherry.tag).map((d) => [d.id, d.pos.x, d.pos.z])).toEqual([[1, ...P.cherries[0]]]);
    expect(L.decor.filter((d) => d.tag === MAINS.lantern.tag).map((d) => [d.id, d.pos.x, d.pos.z])).toEqual([[2, ...P.lanterns[0]]]);
    expect(middle(L.solids.find((s) => s.id === 1)!)[0]).toBeCloseTo(P.cherries[0][0], 3);
  });

  it('the bridge: no step at either end, no riser over 0.25 m, its crown in the middle, a rail on both sides', () => {
    const B = P.bridge, planks = tagged('garden-bridge').sort((a, b) => a.box.min.z - b.box.min.z), rails = tagged('garden-bridge-rail'), bad: string[] = [];
    expect([planks[0].box.min.z, planks[planks.length - 1].box.max.z]).toEqual([B.z0, B.z1]);
    const tops = planks.map((s) => s.box.max.y);
    for (const y of [tops[0], tops[tops.length - 1]]) expect(Math.abs(y - P.floor), 'an end lies flush').toBeLessThanOrEqual(0.03);
    expect(Math.max(...tops)).toBeCloseTo(P.floor + B.crown, 3);
    expect(tops.indexOf(Math.max(...tops))).toBe((tops.length - 1) / 2);
    planks.forEach((s, i) => {
      if ([s.box.min.x, s.box.max.x].join() !== [B.x0, B.x1].join()) bad.push(`its width: ${show(s)}`);
      if (s.slideTop) bad.push(`he cannot stand on ${show(s)}`);
      const next = planks[i + 1];
      if (next && Math.abs(next.box.min.z - s.box.max.z) > EPS) bad.push(`a gap after ${show(s)}`);
      if (next && Math.abs(next.box.max.y - s.box.max.y) > 0.25 + EPS) bad.push(`a riser of ${f2(next.box.max.y - s.box.max.y)} after ${show(s)}`);
      const own = rails.filter((r) => r.box.min.z === s.box.min.z && r.box.max.z === s.box.max.z);
      if (own.length !== 2 || own.some((r) => !r.slideTop || Math.abs(r.box.min.y - s.box.max.y) > EPS || Math.abs(r.box.max.y - s.box.max.y - 0.7) > 0.002)) bad.push(`the rails on ${show(s)}`);
    });
    expect(bad).toEqual([]);
  });

  it('clear water under the bridge: nothing of it stands in the lake', () => {
    const bad: string[] = [];
    let wet = 0;
    for (let x: number = P.bridge.x0; x <= P.bridge.x1; x += 0.5) for (let z: number = P.bridge.z0; z <= P.bridge.z1; z += 0.25) {
      if (!ph.waterAt(x, z)) continue;
      wet++;
      for (const s of ph.querySolids(box3(x - 0.01, P.lake.bed, z - 0.01, x + 0.01, P.lake.surface + 0.01, z + 0.01))) bad.push(`(${x}, ${z}): ${show(s)}`);
    }
    expect(wet).toBeGreaterThan(300);
    expect(bad).toEqual([]);
  });

  it('the stones at the water are low enough to step over, on every side', () => {
    const bad: string[] = [];
    for (const s of tagged('garden-stone')) {
      // (on a bank its upper side may lie in the ground, not the whole of it)
      const rises = [s.box.min.x, s.box.max.x].flatMap((x) => [s.box.min.z, s.box.max.z].map((z) => s.box.max.y - ph.terrainHeight(x, z))), most = Math.max(...rises);
      if (most > Math.min(KNEE, ENVELOPE.autoStep) + EPS || most < 0.2) bad.push(`${show(s)}: ${f2(most)} m`);
    }
    expect(bad).toEqual([]);
  });

  it('on the open ground nothing but the cover rocks is taller than his knee', () => {
    expect(L.solids.filter((s) => s.tag !== 'garden-rock' && rise(s) > KNEE + EPS && fromSolid(s, P.open) <= 0).map(show)).toEqual([]);
  });

  it('cover: from every place on the open ground a rock is at most 13 m away', () => {
    let far = 0, at = '';
    for (let x: number = P.open.x0; x <= P.open.x1; x += 0.5) for (let z: number = P.open.z0; z <= P.open.z1; z += 0.5) {
      const d = Math.min(...P.rocks.map((q) => Math.hypot(q[0] - x, q[1] - z)));
      if (d > far) (far = d), (at = `(${x}, ${z})`);
    }
    expect(far, at).toBeLessThanOrEqual(13);
  });

  it('a rock hides him whole when he stands behind it: from 16 sides, and from the balcony', () => {
    const r = BODY.player.radius, h = BODY.player.height, bad: string[] = [];
    const B = BALCONY, tower: P2[] = [[B.x0, B.z0], [B.x1, B.z0], [B.x0, B.z1], [B.x1, B.z1], [B.x1, P.pagoda[1]]];
    const near = tagged('garden-rock');
    for (const [x, z] of P.rocks) {
      const eyes: Vec3[] = [...tower.map(([ex, ez]) => ({ x: ex, y: B.y + EYE, z: ez })), ...Array.from({ length: 16 }, (_, k) => ({ x: x + 15 * Math.sin((k * Math.PI) / 8), y: P.floor + EYE, z: z + 15 * Math.cos((k * Math.PI) / 8) }))];
      const own = new Set(near.filter((s) => Math.hypot(middle(s)[0] - x, middle(s)[1] - z) < 0.6));
      for (const eye of eyes) {
        const l = Math.hypot(x - eye.x, z - eye.z), dx = (x - eye.x) / l, dz = (z - eye.z) / l;
        // (straight behind it, as near as his body fits)
        let d = 0;
        while (!ph.isFree(box3(x + dx * d - r, P.floor + 0.01, z + dz * d - r, x + dx * d + r, P.floor + h, z + dz * d + r))) d += 0.05;
        const px = x + dx * d, pz = z + dz * d;
        for (const ox of [-r, r]) for (const oz of [-r, r]) for (const y of [0.05, h / 2, h]) {
          const hit = ph.raycast(eye, { x: px + ox, y: P.floor + y, z: pz + oz }, (s) => !own.has(s));
          if (!hit?.solid) bad.push(`the rock at (${x}, ${z}), from ${at3(eye)}: ${y} m of him`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  describe('trees keep their distance from the walls', () => {
    /** from the middle of a trunk, the place the plan names */
    const tooNear = (walls: Rect[]) => [...P.cherries, ...P.pines].flatMap((q) => { const d = Math.min(...walls.map((w) => apart(point(q), w))); return d < P.treesFromWalls - EPS ? [`(${q.join(', ')}): ${f2(d)} m`] : []; });
    it("the garden's four walls", () => {
      const B = P.bounds;
      expect(tooNear([{ ...B, x1: B.x0 }, { ...B, x0: B.x1 }, { ...B, z1: B.z0 }, { ...B, z0: B.z1 }])).toEqual([]);
    });
    it("gate 3's gatehouse, which stands into the garden", () => {
      const { x0, z0, x1, z1 } = ARROW_WALK.g3;
      expect(tooNear([{ x0, z0, x1, z1 }])).toEqual([]);
    });
  });

  it("nothing stands in a descent's clear ground, not even bamboo", () => {
    const bad: string[] = [];
    for (const D of DESCENTS) {
      for (const s of L.solids) if (fromSolid(s, D) <= 0) bad.push(`${D.name}: ${show(s)}`);
      for (const c of gardenBamboo()) if (apart(point([c.x, c.z]), D) <= 0) bad.push(`${D.name}: a cane at (${c.x}, ${c.z})`);
    }
    expect(bad).toEqual([]);
  });

  it("nothing stands within 3 m of the pagoda's balcony", () => {
    expect(L.solids.filter((s) => fromSolid(s, BALCONY) < 3 - EPS).map((s) => `${show(s)}: ${f2(fromSolid(s, BALCONY))} m`)).toEqual([]);
  });

  it('nothing but the bridge stands on the main path', () => {
    const line = gardenPaths().find((p) => p.main)!, bad: string[] = [];
    for (const s of L.solids) {
      if (ofBridge(s)) continue;
      const d = Math.min(...line.points.map((q) => fromSolid(s, point(q))));
      if (d < line.width / 2) bad.push(`${show(s)}: ${f2(d)} m from its middle`);
    }
    expect(bad).toEqual([]);
  });

  it('nothing stands within 2 m of a gate', () => {
    expect(Object.entries(GATES).flatMap(([name, g]) => L.solids.filter((s) => fromSolid(s, g) < 2 - EPS).map((s) => `${name}: ${show(s)}, ${f2(fromSolid(s, g))} m`))).toEqual([]);
  });

  it('no gap of 0.5 to 1 m between two pieces he cannot step over', () => {
    const tall = L.solids.filter((s) => rise(s) > KNEE), bad: string[] = [];
    tall.forEach((a, i) => {
      for (const b of tall.slice(i + 1)) {
        if (ofBridge(a) && ofBridge(b)) continue; // (its planks lie one behind the other)
        const d = between(a, b);
        if (d >= 0.5 - EPS && d < 1 - EPS) bad.push(`${f2(d)} m: ${show(a)} — ${show(b)}`);
      }
    });
    expect(bad).toEqual([]);
  });

  it("the first look: no tree and no rock before the gate, the bridge's middle and the balcony's north-east corner", () => {
    const eye = { x: P.wayIn[0], y: 70.5, z: P.wayIn[1] }, B = P.bridge, seen = new Set(['trunk', 'garden-rock', 'garden-stone']), bad: string[] = [];
    const to: Record<string, Vec3[]> = {
      'the gate': [0.1, 2, 4].map((y) => ({ x: (P.gate.x0 + P.gate.x1) / 2, y: P.floor + y, z: P.gate.z })),
      "the bridge's middle": [{ x: (B.x0 + B.x1) / 2, y: P.floor + B.crown, z: (B.z0 + B.z1) / 2 }],
      "the balcony's corner": [{ x: BALCONY.x1, y: BALCONY.y, z: BALCONY.z1 }],
    };
    for (const [what, points] of Object.entries(to)) for (const q of points) {
      const hit = ph.raycast(eye, q, (s) => !seen.has(s.tag ?? ''));
      if (hit?.solid) bad.push(`${what}: ${show(hit.solid)}`);
    }
    expect(bad).toEqual([]);
  });

  it('whatever sheds him is narrow enough and has a way off from every point', () => {
    expect(slideTopProblems(L)).toEqual([]);
    expect(capExitProblems(L, ph)).toEqual([]);
  });

  it('dropped on a rock, a lantern or a rail, whichever way he steers, he comes down beside it', () => {
    const starts: Vec3[] = [];
    const over = (s: Solid, dx = 0, dz = 0) => starts.push({ x: middle(s)[0] + dx, y: s.box.max.y + 2, z: middle(s)[1] + dz });
    for (const s of tagged('garden-rock')) for (const [dx, dz] of [[0, 0], [0.4, 0.4], [-0.4, 0.4]]) over(s, dx, dz);
    for (const s of tagged('garden-lantern')) over(s);
    tagged('garden-bridge-rail').filter((_, i) => i % 8 === 0).forEach((s) => over(s));
    const bad: string[] = [];
    let touched = 0;
    for (const q of starts) for (let d = 0; d <= 8; d++) {
      const { sim, p } = world(L, q);
      let back = 0, on = false, down = false;
      sim.events.on('playerReturned', () => void back++);
      for (let k = 0; k < 300 && !down; k++) {
        const i = emptyInput();
        if (d < 8) { i.cameraYaw = (d * Math.PI) / 4; i.move = { x: 0, y: 1 }; i.down.forward = true; }
        sim.step(i, FIXED_DT);
        on ||= L.solids.some((s) => s.slideTop && Math.abs(p.pos.y - s.box.max.y) < 0.06 && fromSolid(s, point([p.pos.x, p.pos.z])) < BODY.player.radius);
        down = p.motor.mode === 'swim' || (p.motor.grounded && !L.solids.some((s) => s.slideTop && Math.abs(p.pos.y - s.box.max.y) < 0.06 && fromSolid(s, point([p.pos.x, p.pos.z])) <= 0));
      }
      if (on) touched++;
      if (!down || back) bad.push(`from ${at3(q)} toward ${d < 8 ? d * 45 : 'nothing'}: ${back ? 'put back' : 'still up'} at ${at3(p.pos)}`);
    }
    // (without the stick he comes down on every one of them)
    expect(touched, 'he did land on them').toBeGreaterThanOrEqual(starts.length);
    expect(bad).toEqual([]);
  }, T);

  it('moving works: another place in the list moves exactly that piece', () => {
    // (one rock and one cherry, 1.3 m and 0.9 m aside)
    const rocks = P.rocks as unknown as P2[], cherries = P.cherries as unknown as P2[], R = 4, C = 3, was = [rocks[R], cherries[C]] as const;
    const moved: [P2, P2] = [[was[0][0] + 1.3, was[0][1]], [was[1][0], was[1][1] + 0.9]];
    let M: Level;
    try {
      [rocks[R], cherries[C]] = moved;
      M = built();
    } finally { [rocks[R], cherries[C]] = was; }
    const byId = <X extends { id: number }>(list: X[]) => new Map(list.map((q) => [q.id, q]));
    const [a, b] = [byId(L.solids), byId(M.solids)], [p, q] = [byId(L.decor), byId(M.decor)];
    expect([[...b.keys()], [...q.keys()]]).toEqual([[...a.keys()], [...p.keys()]]);
    const other = [...a.values()].filter((s) => JSON.stringify(s) !== JSON.stringify(b.get(s.id))), drawn = [...p.values()].filter((d) => JSON.stringify(d) !== JSON.stringify(q.get(d.id)));
    expect(other.map((s) => s.tag).sort()).toEqual(['garden-rock', 'garden-rock', 'trunk']);
    for (const s of other) {
      const [x0, z0] = middle(s), [x1, z1] = middle(b.get(s.id)!), [dx, dz] = s.tag === 'trunk' ? [0, 0.9] : [1.3, 0];
      expect([x1 - x0, z1 - z0].map((v, k) => Math.abs(v - [dx, dz][k]) < 0.002), show(s)).toEqual([true, true]);
    }
    expect(drawn.map((d) => [d.kind, d.pos.x, d.pos.z])).toEqual([[MAINS.cherry.kind, ...was[1]]]);
    expect([q.get(drawn[0].id)!.pos.x, q.get(drawn[0].id)!.pos.z]).toEqual([...moved[1]]);
  });

  it('the bamboo: its clumps in the groves, scattered evenly, the same every time, and no solid', () => {
    const canes = gardenBamboo(), clumps = new Set(canes.map((c) => c.clump)), bad: string[] = [];
    expect(clumps.size).toBe(GARDEN_PARTS.bamboo.clumps);
    expect(gardenBamboo()).toEqual(canes);
    expect(L.solids.filter((s) => s.material === 'bamboo')).toEqual([]);
    const inside = (g: Rect, c: { x: number; z: number }) => apart(point([c.x, c.z]), g) <= 0;
    for (const c of canes) if (!P.bamboo.some((g) => inside(g, c))) bad.push(`a cane at (${c.x}, ${c.z}) in no grove`);
    // (one clump to every 8 m² on the average: a grove is off by less than one)
    const all = P.bamboo.reduce((n, g) => n + (g.x1 - g.x0) * (g.z1 - g.z0), 0);
    for (const g of P.bamboo) {
      const n = new Set(canes.filter((c) => inside(g, c)).map((c) => c.clump)).size, due = (clumps.size * (g.x1 - g.x0) * (g.z1 - g.z0)) / all;
      if (Math.abs(n - due) >= 1) bad.push(`the grove from (${g.x0}, ${g.z0}): ${n} clumps, not about ${f2(due)}`);
    }
    expect(bad).toEqual([]);
  });

  it("the paths: through every point of the plan, without a corner, and straight along the bridge's middle", () => {
    const lines = gardenPaths(), B = P.bridge, bad: string[] = [];
    expect(lines.map((l) => l.main)).toEqual([true, ...P.sidePaths.map(() => false)]);
    expect(lines[0].width).toBe(P.pathWide);
    lines.forEach((l, i) => {
      for (const q of i ? P.sidePaths[i - 1] : P.path) if (!l.points.some((o) => Math.hypot(o[0] - q[0], o[1] - q[1]) < 0.002)) bad.push(`line ${i} misses (${q.join(', ')})`);
      for (let k = 1; k < l.points.length; k++) {
        const [a, b, c] = [l.points[k - 1], l.points[k], l.points[k + 1]], step = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (step > 0.75) bad.push(`line ${i}: ${f2(step)} m to (${b.join(', ')})`);
        if (!c) continue;
        const turn = Math.abs(Math.atan2((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]), (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1])));
        if (turn > Math.PI / 6) bad.push(`line ${i}: a corner of ${((turn * 180) / Math.PI).toFixed(0)}° at (${b.join(', ')})`);
      }
    });
    for (const [x, z] of lines[0].points) if (z >= B.z0 && z <= B.z1 && Math.abs(x - (B.x0 + B.x1) / 2) > 0.002) bad.push(`off the bridge's middle at (${x}, ${z})`);
    expect(bad).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------- the real player
type Pace = 'sneak' | 'run' | 'sprint';
/** him alone in a level, his feet at `at` */
function world(level: Level, at: Vec3, yaw = 0) {
  const sim = new Sim({ ...level, spawns: { player: at, playerYaw: yaw, enemies: [] } }), p = createPlayer({ spawn: at, yaw });
  sim.add(p);
  return { sim, p };
}
/** the stick toward a point */
function toward(p: Vec3, x: number, z: number, pace: Pace): InputState {
  const i = emptyInput(), yaw = yawOf({ x: x - p.x, y: 0, z: z - p.z });
  i.move = { x: 0, y: 1 };
  i.down.forward = true;
  if (pace !== 'run') i.down[pace] = true;
  i.cameraYaw = yaw;
  i.aimDir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
  return i;
}

for (const where of ['alone', 'in the finished level'] as const) describe(`on his own feet, the garden ${where}`, () => {
  let L: Level, ph: PhysicsWorld, up: number;
  beforeAll(() => {
    if (where === 'alone') L = built();
    else {
      const shipped = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on];
      TEMPLE_COURT_ON.on = TEMPLE_COURT_GROUND_ON.on = true;
      try { L = buildJourney(1); } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on] = shipped; }
    }
    ph = new PhysicsWorld(L);
    up = palaceLift(L);
  }, T);
  const stands = () => expect(L.solids.some((s) => s.tag === 'garden-bridge'), 'the bridge is built').toBe(true);
  const wet = (p: Vec3) => { const w = ph.waterAt(p.x, p.z); return !!w && p.y < w.surfaceY; };

  for (const pace of ['sneak', 'run', 'sprint'] as Pace[]) it(`over the bridge at a ${pace}: 10 of 10 each way, no jump, no fall`, () => {
    stands();
    const B = P.bridge, before = 3, speed = { sneak: 2.2, run: 8.5, sprint: 12.5 }[pace], bad: string[] = [];
    // (ten lines beside each other, from rail to rail)
    const free = GARDEN_PARTS.bridge.rail.wide + BODY.player.radius + 0.05;
    for (const north of [true, false]) for (let n = 0; n < 10; n++) {
      const x = B.x0 + free + ((B.x1 - B.x0 - 2 * free) * n) / 9, [z0, z1] = north ? [B.z0 - before, B.z1 + before] : [B.z1 + before, B.z0 - before];
      const { sim, p } = world(L, { x, y: ph.groundHeight(x, z0, P.floor + up + 0.5).y, z: z0 }, north ? 0 : Math.PI);
      let jumps = 0, back = 0, least = Infinity, crown = -Infinity, k = 0;
      sim.events.on('jump', () => void jumps++);
      sim.events.on('playerReturned', () => void back++);
      // (half as long again as the way takes, and a second to get going: whoever is held up is too late)
      const time = Math.round(((Math.abs(z1 - z0) / speed) * 1.5 + 1) / FIXED_DT);
      for (; k < time && Math.abs(p.pos.z - z1) > 0.5; k++) {
        sim.step(toward(p.pos, x, z1, pace), FIXED_DT);
        least = Math.min(least, p.pos.y);
        crown = Math.max(crown, p.pos.y);
      }
      const why = [k >= time && 'too late', jumps && 'he jumped', back && 'put back', least < P.floor + up - 0.1 && `down to ${f2(least)}`, crown < P.floor + up + B.crown - 0.1 && `only up to ${f2(crown)}`].filter(Boolean);
      if (why.length) bad.push(`${north ? 'north' : 'south'} on x ${f2(x)}: ${why.join(', ')}, at ${at3(p.pos)}`);
    }
    expect(bad).toEqual([]);
  }, T);

  it('off the bridge into the water, over either rail (needs the lake)', () => {
    stands();
    const B = P.bridge, x = (B.x0 + B.x1) / 2, bad: string[] = [];
    for (const side of [-1, 1]) for (const dz of [-4, -2, 0, 2, 4]) {
      const z = (B.z0 + B.z1) / 2 + dz, { sim, p } = world(L, { x, y: ph.groundHeight(x, z, P.floor + up + B.crown + 0.5).y, z }, (side * Math.PI) / 2);
      const rail = x + side * ((B.x1 - B.x0) / 2 - GARDEN_PARTS.bridge.rail.wide);
      let off = false, done = false;
      for (let k = 0; k < 240 && !done; k++) {
        const over = Math.abs(p.pos.x - x) > (B.x1 - B.x0) / 2 + BODY.player.radius;
        const i = over ? emptyInput() : toward(p.pos, x + side * 20, z, 'run');
        if (!off && Math.abs(p.pos.x - rail) < 1.2) off = i.pressed.jump = true;
        i.down.jump = off && !over;
        sim.step(i, FIXED_DT);
        done = wet(p.pos);
      }
      if (!done) bad.push(`${side < 0 ? 'west' : 'east'} at z ${f2(z)}: ends at ${at3(p.pos)}`);
    }
    expect(bad).toEqual([]);
  }, T);

  it('out of the lake on every side, without a jump (needs the lake)', () => {
    stands();
    const O = P.lake, B = P.bridge, bad: string[] = [];
    let tried = 0;
    for (let n = 0; n < 24; n++) {
      const a = (n * Math.PI) / 12, x1 = O.x + 1.2 * O.rx * Math.sin(a), z1 = O.z + 1.2 * O.rz * Math.cos(a);
      // (from the water on that side of the bridge; right under and beside it the planks are the bank)
      const west = x1 < B.x0 - 1, east = x1 > B.x1 + 1;
      if (!west && !east) continue;
      tried++;
      const x = west ? O.x : (B.x1 + O.x + O.rx) / 2, { sim, p } = world(L, { x, y: O.surface + up - 0.45, z: O.z });
      if (!wet(p.pos)) { bad.push(`no water at (${x}, ${O.z})`); continue; }
      let out = false, jumps = 0;
      sim.events.on('jump', () => void jumps++);
      for (let k = 0; k < 900 && !out; k++) {
        sim.step(toward(p.pos, x1, z1, 'run'), FIXED_DT);
        out = p.motor.grounded && !wet(p.pos) && p.pos.y > P.floor + up - 0.1 && inPond(O, p.pos.x, p.pos.z) > 1;
      }
      if (!out || jumps) bad.push(`toward (${f2(x1)}, ${f2(z1)}): ${jumps ? 'he jumped' : 'held'} at ${at3(p.pos)}`);
    }
    expect(tried).toBeGreaterThanOrEqual(18);
    expect(bad).toEqual([]);
  }, T);
});
