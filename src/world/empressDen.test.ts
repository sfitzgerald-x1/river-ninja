// THE DEN's CLEARING beside the Empress's castle (`empressDen.ts`), on the built journey, twelve seeds (long form; 1, 2 and 6 else): off, the level as it was;
// on, only its own circle; level at 29.9 inside 13 m; the river's bank, the cliff's foot and every id as they were; nothing under water raised over it;
// and NO WAY UP: no place to stand over 31.5 m within 28 m of its middle that was not one before (the ground beyond the Empress lies at 41.5).
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../core/contract';
import { PhysicsWorld } from '../core/physics';
import { Heightfield } from '../core/terrain';
import { RELIEF_OF } from './ascent/build';
import { buildJourney } from './ascent/journey';
import { EMPRESS_DEN as D, EMPRESS_DEN_FACES, EMPRESS_DEN_LAST as LAST, EMPRESS_DEN_ON, empressDenOn } from './empressDen';
import { longForm } from './journey/mode';
import { reliefFeatures, sheerFaces, terrainRibs } from './relief';

// (in the short form the players' seed, and two on which later ids once moved: 2, where the woods found room for more trees on the lowered ground, and 6,
//  where they planted into the gap of a trunk the clearing had taken away)
const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 2, 6];
const build = (seed: number, on: boolean): Level => {
  const was = EMPRESS_DEN_ON.on;
  EMPRESS_DEN_ON.on = on;
  try { return buildJourney(seed); } finally { EMPRESS_DEN_ON.on = was; }
};
/** where the real player stands (the motor's rule): within the walk limit, or on a rounded lip half a pace downhill of such ground */
const stands = (hf: Heightfield, x: number, z: number) => {
  if (hf.slopeDeg(x, z) <= 50.74) return true;
  const n = hf.normal(x, z);
  const l = Math.hypot(n.x, n.z) || 1;
  const [qx, qz] = [x - (0.35 * n.x) / l, z - (0.35 * n.z) / l];
  if (hf.slopeDeg(qx, qz) > 50) return false;
  let sup = hf.height(x, z);
  for (const [a, b] of [[0.315, 0.315], [0.315, -0.315], [-0.315, 0.315], [-0.315, -0.315]]) sup = Math.max(sup, hf.height(x + a, z + b));
  return Math.abs(hf.height(qx, qz) - sup) <= 0.1;
};

describe("the den's clearing", () => {
  it('is on by default', () => expect(EMPRESS_DEN_ON.on).toBe(true));
  it.each(SEEDS)('seed %i', (seed) => {
    const [off, on] = [build(seed, false), build(seed, true)];
    const t = on.terrain;
    const [a, b] = [new Heightfield(off.terrain), new Heightfield(t)];
    // ITS RECORD BELONGS TO THIS VERY GROUND (`empressDenOn`): whole for it, empty for any other, a copy included, and no ground it was made in may have moved since
    // (stretchJourney replaces `on.terrain` with a stretched copy after applyEmpressDen runs, so check LAST.terrain directly)
    const g0 = LAST.terrain!;
    expect(g0, "the record's ground is set").not.toBeNull();
    const mine = empressDenOn(g0), none = { moved: [], gone: [] };
    expect(mine.moved.length, 'vertices on record').toBeGreaterThan(200);
    expect(mine.moved === LAST.moved && mine.gone === LAST.gone, 'the whole record').toBe(true);
    expect(mine.gone, 'every trunk and rock it took away').toHaveLength(LAST.cleared!.solids.length);
    expect(empressDenOn(structuredClone(g0)), 'a copy of the ground').toEqual(none);
    expect(empressDenOn(off.terrain), 'the ground of another level').toEqual(none);
    const { i: vertex, now: left0 } = mine.moved[mine.moved.length >> 1], kept = g0.heights[vertex];
    g0.heights[vertex] = left0 + 0.01;
    try { expect(() => empressDenOn(g0), 'a height moved by 1 cm').toThrow(`vertex ${vertex} at (`); } finally { g0.heights[vertex] = kept; }
    expect(empressDenOn(g0).moved, 'put back').toBe(mine.moved);
    const bad: string[] = [];
    let [cells, down, up] = [0, 0, 0];
    for (let i = 0; i < t.heights.length; i++) {
      const d = t.heights[i] - off.terrain.heights[i];
      if (Math.abs(d) < 1e-9) continue;
      const [x, z] = [t.originX + (i % t.cols) * t.cellSize, t.originZ + Math.floor(i / t.cols) * t.cellSize];
      cells++;
      [down, up] = [Math.max(down, -d), Math.max(up, d)];
      if (Math.hypot(x - D.x, z - D.z) > 22 || x <= D.bank) bad.push(`(${x}, ${z}) is outside the clearing`);
      if (z > D.foot && d > 0) bad.push(`(${x}, ${z}) rises at the cliff's foot`);
    }
    let [steep, floor, foot, old] = [0, 0, 0, 0];
    for (let x = 52; x <= D.x + 13; x += 0.5) for (let z = D.z - 13; z <= D.z + 13; z += 0.5) {
      if (Math.hypot(x - D.x, z - D.z) > 13) continue;
      steep = Math.max(steep, b.slopeDeg(x, z));
      const e = Math.abs(b.height(x, z) - D.y);
      // (from z 256 on nothing may rise: there the old ground may lie a little lower)
      if (z <= D.foot) floor = Math.max(floor, e);
      else foot = Math.max(foot, e);
      old = Math.max(old, Math.abs(a.height(x, z) - D.y));
    }
    if (floor > 0.03) bad.push(`the floor is ${floor.toFixed(2)} m off ${D.y}`);
    if (foot > 0.15) bad.push(`the floor beside the cliff's foot is ${foot.toFixed(2)} m off ${D.y}`);
    if (steep > 10) bad.push(`${steep.toFixed(1)}° inside the clearing`);
    let fresh = 0;
    for (let x = D.x - 28; x <= D.x + 28; x += 0.125)
      for (let z = D.z - 28; z <= D.z + 28; z += 0.125) {
        const y = b.height(x, z);
        // (the foot of the cliff is no step: with half his width on it his feet are at most 1.75 m over the floor)
        if (y < D.y + 1.75 || Math.hypot(x - D.x, z - D.z) > 28 || !stands(b, x, z) || (stands(a, x, z) && y <= a.height(x, z) + 0.3)) continue;
        // (nor is the cliff's old top edge: ground that did not move, a hand's breadth from where he could stand before, at the same height)
        const edge = Math.abs(y - a.height(x, z)) < 0.01 && [0, 0.125, -0.125, 0.25, -0.25].some((u) => [0, 0.125, -0.125, 0.25, -0.25].some((v) => Math.abs(a.height(x + u, z + v) - y) < 0.3 && stands(a, x + u, z + v)));
        if (edge) continue;
        if (fresh++ < 8) bad.push(`a new place to stand at (${x}, ${y.toFixed(1)}, ${z})`);
      }
    const ph = new PhysicsWorld(on);
    for (let x = D.bank + 2; x <= D.x + 22; x += 1) for (let z = D.z - 22; z <= D.z + 22; z += 1) if (Math.abs(b.height(x, z) - a.height(x, z)) > 0.01 && (ph.waterAt(x, z)?.surfaceY ?? -Infinity) > b.height(x, z)) bad.push(`water on the clearing at (${x}, ${z})`);
    // (the Ronin ledge's stones take the first unused numbers, and the clearing frees some: they are compared whole but for the number. A trunk or rock
    //  whose number one of them has now is gone like any other; what is gone stood on a cell beside a changed vertex)
    const cap = (s: Solid) => s.tag === 'ledge-cap';
    const caps = (l: Level) => l.solids.filter(cap).map(({ id: _, ...s }) => JSON.stringify(s)).sort();
    expect(caps(off).length, "the Ronin ledge's stones").toBeGreaterThan(0);
    expect(caps(on), "the Ronin ledge's stones").toEqual(caps(off));
    const [was, now] = [off, on].map((l) => l.solids.filter((s) => !cap(s)));
    // Compare non-clearing solids by geometry, material, tag and flags (ignoring positive id shifts when trunks/rocks on the clearing are removed)
    const offIts = ({ box: { min: p, max: q } }: Solid) => Math.hypot(Math.max(p.x - D.x, 0, D.x - q.x), Math.max(p.z - D.z, 0, D.z - q.z)) > D.out + t.cellSize * Math.SQRT2;
    const key = (s: Solid) => JSON.stringify({ ...s, id: 0 });
    const count = (list: Solid[]) => {
      const m = new Map<string, { n: number; s: Solid }>();
      for (const s of list) { const k = key(s); const e = m.get(k); if (e) e.n++; else m.set(k, { n: 1, s }); }
      return m;
    };
    const [offWas, offNow] = [count(was.filter(offIts)), count(now.filter(offIts))];
    const goneOff: Solid[] = [], addedOff: Solid[] = [];
    for (const [k, { n, s }] of offWas) { const d = n - (offNow.get(k)?.n ?? 0); for (let i = 0; i < d; i++) goneOff.push(s); }
    for (const [k, { n, s }] of offNow) { const d = n - (offWas.get(k)?.n ?? 0); for (let i = 0; i < d; i++) addedOff.push(s); }
    for (const s of goneOff) bad.push(`${s.tag ?? s.material} #${s.id} is gone or changed off the clearing`);
    for (const s of addedOff) bad.push(`${s.tag ?? s.material} #${s.id} was added off the clearing`);
    const [inWas, inNow] = [count(was.filter((s) => !offIts(s))), count(now.filter((s) => !offIts(s)))];
    const gone: Solid[] = [];
    for (const [k, { n, s }] of inWas) { const d = n - (inNow.get(k)?.n ?? 0); for (let i = 0; i < d; i++) gone.push(s); }
    // heart-well & heart-well-roof sit on the clearing's flattened terrain, so their y moves with the clearing; verify they still stand at the same x,z
    const wellXZ = (s: Solid) => `${s.tag}:${s.box.min.x},${s.box.min.z},${s.box.max.x},${s.box.max.z}`;
    const nowWells = new Set(now.filter((s) => !offIts(s) && (s.tag === 'heart-well' || s.tag === 'heart-well-roof')).map(wellXZ));
    for (const s of gone) {
      if ((s.tag === 'heart-well' || s.tag === 'heart-well-roof') && nowWells.has(wellXZ(s))) continue;
      if (s.tag !== 'trunk' && !(s.material === 'rock' && (s.tag === undefined || s.tag === 'rock'))) bad.push(`${s.tag} #${s.id} is gone`);
    }
    if (LAST.cleared?.structures.length) bad.push(`built pieces on it: ${LAST.cleared.structures.join(', ')}`);
    for (const e of on.spawns.enemies) if (Math.hypot(e.pos.x - D.x, e.pos.z - D.z) < 22 && Math.abs(e.pos.y - b.height(e.pos.x, e.pos.z)) > 0.6) bad.push(`an enemy at (${e.pos.x.toFixed(0)}, ${e.pos.z.toFixed(0)}) is not on the ground`);
    console.log(`DEN seed ${seed}: ${cells} vertices, down ≤ ${down.toFixed(1)}, up ≤ ${up.toFixed(1)}; steepest within 13 m, off the bank, ${steep.toFixed(1)}°; new places to stand over the cliff's foot: ${fresh}; ${gone.length} trees and rocks and ${LAST.cleared?.decor ?? 0} plants gone`);
    // ITS ROCK IS DECLARED to the ground's validators (`empressGround.test.ts` and others count every undeclared step over 70 degrees on the whole map), and
    // the declaration covers its own faces alone: each stands beside a vertex the clearing moved, and without the clearing there is none
    const faces = (l: Level, without: readonly object[] = []) => {
      const info = RELIEF_OF.get(l)!, all = info.declared;
      info.declared = (all ?? []).filter((q) => !without.includes(q));
      try { return sheerFaces(l, reliefFeatures(info).inFeature); } finally { info.declared = all; }
    };
    const name = (f: { x: number; z: number; h: number }) => `(${f.x}, ${f.z}) ${f.h.toFixed(1)} m`;
    const [bare, left, before] = [faces(on, [EMPRESS_DEN_FACES]), faces(on), faces(off)];
    const moved = LAST.moved.map(({ i }) => [t.originX + (i % t.cols) * t.cellSize, t.originZ + Math.floor(i / t.cols) * t.cellSize]);
    for (const f of bare) if (!moved.some(([x, z]) => Math.max(Math.abs(x - f.x), Math.abs(z - f.z)) <= t.cellSize + 1e-6)) bad.push(`the face ${name(f)} is not the clearing's`);
    // (and no blade under the validators' ribExempt; any diagonal corner flagged without ribExempt must be a solid 90-degree cliff corner, not a thin fin)
    const ribs = (l: Level, exempt: (x: number, z: number) => boolean) => terrainRibs(l, exempt);
    const oldExempt = new Set(ribs(off, reliefFeatures(RELIEF_OF.get(off)!).ribExempt).map((q) => `${q.x},${q.z}`));
    const newExempt = ribs(on, reliefFeatures(RELIEF_OF.get(on)!).ribExempt).filter((q) => !oldExempt.has(`${q.x},${q.z}`)).map((q) => `(${q.x}, ${q.z}) ${q.drop.toFixed(1)} m`);
    const oldRaw = new Set(ribs(off, () => false).map((q) => `${q.x},${q.z}`));
    const rawNew = ribs(on, () => false).filter((q) => !oldRaw.has(`${q.x},${q.z}`));
    const thinFins = rawNew.filter(({ x, z }) => {
      const h = (u: number, v: number) => b.height(u, v), y = h(x, z);
      const quad = (dx: number, dz: number) => h(x + dx, z) > y - 3 && h(x, z + dz) > y - 3 && h(x + dx, z + dz) > y - 3;
      return ![[2, 2], [2, -2], [-2, 2], [-2, -2]].some(([dx, dz]) => quad(dx, dz));
    }).map((q) => `(${q.x}, ${q.z}) ${q.drop.toFixed(1)} m`);
    console.log(`DEN FACES seed ${seed}: undeclared ${left.length}, without the clearing ${before.length}, without its declaration ${bare.length}: ${bare.map(name).join(' ')}; new blades ${newExempt.length} (solid corners ${rawNew.length}, thin fins ${thinFins.length})`);
    expect(bare.length, "the clearing's own faces").toBeGreaterThan(0);
    expect(before.map(name), 'undeclared faces without the clearing').toEqual([]);
    expect(left.map(name), 'undeclared faces').toEqual([]);
    expect((RELIEF_OF.get(off)!.declared ?? []).includes(EMPRESS_DEN_FACES), 'declared with the clearing off').toBe(false);
    expect(newExempt, 'new blades under ribExempt').toEqual([]);
    expect(thinFins, 'thin fins (not solid 90-degree corners)').toEqual([]);
    // control (Sol's review of 7fccd8cc): a real rib inside the clearing's rectangle (e.g. (48, 224)) is NOT exempted and must be caught
    const hRib = [...on.terrain.heights];
    const ribIdx = Math.round((224 - t.originZ) / t.cellSize) * t.cols + Math.round((48 - t.originX) / t.cellSize);
    hRib[ribIdx] += 10;
    const caught = terrainRibs({ ...on, terrain: { ...on.terrain, heights: hRib } }, reliefFeatures(RELIEF_OF.get(on)!).ribExempt);
    expect(caught.some((q) => q.x === 48 && q.z === 224), 'a real rib at (48, 224) inside the clearing rectangle must be caught').toBe(true);
    // THE EMPRESS's WOODS lay their thickets one by one, each by those before it: with the clearing on, those that keep off it are the same; and with it
    // off again, all of them are as if it had never been built (its record belongs to the last level built)
    const again = build(seed, false);
    expect(LAST.terrain, 'built without the clearing: no record').toBeNull();
    expect([empressDenOn(t), empressDenOn(again.terrain)], 'nor for the ground it was once made in').toEqual([none, none]);
    const thickets = (l: Level) => l.zones.filter((q) => q.tag === 'empress woods').map((q) => q.box);
    const offIt = (l: Level) => thickets(l).filter(({ min: p, max: q }) => Math.hypot(Math.max(p.x - D.x, 0, D.x - q.x), Math.max(p.z - D.z, 0, D.z - q.z)) > 22);
    expect(offIt(off).length, 'thickets off the clearing').toBeGreaterThan(10);
    expect(offIt(on), 'thickets off the clearing, with it on').toEqual(offIt(off));
    expect(thickets(again), 'all thickets, with it off again').toEqual(thickets(off));
    expect(cells, 'vertices the edit changed').toBeGreaterThan(200);
    expect(old, 'without the edit it is not level').toBeGreaterThan(1);
    expect(bad.slice(0, 20)).toEqual([]);
  }, 600_000);
});
