// WHERE THE BAMBOO ENDS AND THE CHERRIES BEGIN (sakuraBlend.ts): no cane stands in a crown, on the whole level, with the maze or without it; the wood thins from slice to slice while the cherries
// close up; the groups are groups; the ford's three bandits keep their canes; and outside the strip nothing has moved. Seeds 1-3 and 5; JOURNEY_LONG=1 or SEEDS=1,2,… for more.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Decor, Level, Solid } from '../../core/contract';
import { PhysicsWorld } from '../../core/physics';
import { validateLevel } from '..';
import { buildJourney, JOURNEY_PARTS } from '../ascent/journey';
import { SAKURA_GROUND_ON } from '../sakuraGround';
import { longForm } from './mode';
import { blendLines, CROWN, CROWNS_CLEARED, SAKURA_BLEND as B, SAKURA_BLEND_ON, spared, YOUNG_CANE } from './sakuraBlend';
import { SAKURA_HIDDEN_ON } from './sakuraHidden';
import { SAKURA_MAZE as S, SAKURA_MAZE_ON, sakuraTrail } from './sakuraMaze';

type P2 = readonly [number, number];
const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const SEEDS = env.SEEDS ? env.SEEDS.split(',').map(Number) : longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 2, 3, 5], T = 900_000;
const build = (seed: number, maze: boolean, blend: boolean): Level => {
  // (without the hidden path: its find's stone is built after the trees and takes another number)
  const was = [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on, SAKURA_BLEND_ON.on, SAKURA_HIDDEN_ON.on];
  [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on, SAKURA_BLEND_ON.on, SAKURA_HIDDEN_ON.on] = [maze, maze, blend, false];
  try { return buildJourney(seed); } finally { [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on, SAKURA_BLEND_ON.on, SAKURA_HIDDEN_ON.on] = was; }
};
const segD = (x: number, z: number, [a, b]: P2, [c, d]: P2) => {
  const dx = c - a, dz = d - b, t = Math.max(0, Math.min(1, ((x - a) * dx + (z - b) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - a - dx * t, z - b - dz * t);
};
const lineD = (l: readonly P2[], x: number, z: number) => l.reduce((m, p, i) => (i ? Math.min(m, segD(x, z, l[i - 1], p)) : m), Infinity);
/** m from the edge of the trail, its approach, its side paths and its clearings: the maze's own ruler */
const edge = (x: number, z: number) => Math.min(lineD(sakuraTrail(), x, z) - S.width / 2, lineD(S.approach, x, z) - S.width / 2, ...Object.values(S.sides).map((l) => lineD(l, x, z) - S.sideWidth / 2),
  ...Object.values(S.clearings).map(([a, b, r]) => Math.hypot(a - x, b - z) - r));
const inStrip = (x: number, z: number) => x > B.strip.x0 && x < B.strip.x1 && z > B.strip.z0 && z < B.strip.z1 && edge(x, z) < S.cherry.far;
const mid = (s: Pick<Solid, 'box'>): P2 => [(s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2];
const at = (x: number, z: number) => `(${x.toFixed(1)}, ${z.toFixed(1)})`;
const isCane = (d: Pick<Decor, 'kind'>) => d.kind === 'bamboo', isCherry = (d: Pick<Decor, 'kind'>) => d.kind === 'blossom';
const apart = (a: Pick<Decor, 'pos'>, b: Pick<Decor, 'pos'>) => Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);
/** m between two boxes, in plan, corner to corner */
const gap = ({ box: a }: Pick<Solid, 'box'>, { box: b }: Pick<Solid, 'box'>) => Math.hypot(Math.max(a.min.x - b.max.x, 0, b.min.x - a.max.x), Math.max(a.min.z - b.max.z, 0, b.min.z - a.max.z));
/** every cane nearer to a crown's edge than its figure */
const inCrowns = (decor: readonly Decor[]): string[] => {
  const trees = decor.filter(isCherry);
  const reaches = (t: Decor, d: Decor) => apart(t, d) < CROWN.radius * t.scale + (d.tag === YOUNG_CANE ? CROWN.young : CROWN.cane) - 1e-6;
  return decor.filter(isCane).filter((d) => !spared(d.pos.x, d.pos.z) && trees.some((t) => reaches(t, d))).map((d) => `${d.tag ?? 'bamboo'} ${d.id} ${at(d.pos.x, d.pos.z)}`);
};
/** the level's plants as they stood before `clearCrowns` */
const uncleared = (l: Level): Decor[] => [...l.decor, ...CROWNS_CLEARED.get(l)!];
const plain = ({ id: _, ...q }: Decor | Solid): string => JSON.stringify(q);
/** the maze's own record of what it built */
const ofMaze = (l: Level) => JOURNEY_PARTS.get(l)!.legs.flatMap((q) => q.late ?? []).map((a) => a.structures).find((s) => s.checks.fights.some((f) => f.key.startsWith('SM-')))!;
/** the ford's three, as sakuraMaze.ts places their canes */
const WAITING: P2[] = [[55.536, -228.86], [56.722, -224.632], [57.591, -221.688]], EACH = 26;

describe.each(SEEDS)('where the bamboo ends and the cherries begin, seed %i', (seed) => {
  let bare: Level, off: Level, on: Level, ph: PhysicsWorld, hides: ReturnType<typeof ofMaze>['decor'];
  const h = (x: number, z: number) => ph.terrainHeight(x, z);
  const slope = (x: number, z: number) => (Math.atan(Math.hypot(h(x + 1, z) - h(x - 1, z), h(x, z + 1) - h(x, z - 1)) / 2) * 180) / Math.PI;
  const theirs = (d: Decor) => hides.some((q) => q.seed === d.seed && Math.hypot(q.pos.x - d.pos.x, q.pos.z - d.pos.z) < 0.01);
  beforeAll(() => {
    [bare, off, on] = [build(seed, false, true), build(seed, true, false), build(seed, true, true)];
    ph = new PhysicsWorld(on);
    hides = ofMaze(on).decor.slice(0, WAITING.length * EACH); // (they are the first the maze plants)
    const count = (l: Level, is: (d: Decor) => boolean) => uncleared(l).filter((d) => is(d) && inStrip(d.pos.x, d.pos.z)).length;
    const elsewhere = (l: Level) => CROWNS_CLEARED.get(l)!.filter((d) => !inStrip(d.pos.x, d.pos.z));
    const hiding = (l: Level) => l.zones.filter((q) => q.kind === 'thicket').length;
    const main = elsewhere(on).filter((d) => d.leg === undefined || d.leg === 1).length;
    console.log(`BLEND seed ${seed}: in the strip canes ${count(off, isCane)} -> ${count(on, isCane)} (young ${count(on, (d) => d.tag === YOUNG_CANE)}), `
      + `cherries ${count(off, isCherry)} -> ${count(on, isCherry)}; clearCrowns drops elsewhere ${elsewhere(on).length} (leg 1 ${main}), with the maze off ${CROWNS_CLEARED.get(bare)!.length}; thickets to hide in ${hiding(off)} -> ${hiding(on)}`);
    const mid2 = (l: Level) => l.zones.filter((q) => q.kind === 'thicket').map((q) => `(${((q.box.min.x + q.box.max.x) / 2).toFixed(1)}, ${((q.box.min.z + q.box.max.z) / 2).toFixed(1)})`), kept = new Set(mid2(on));
    const beside = (l: Level) => l.zones.filter((q) => (q.kind === 'thicket' || q.kind === 'grass') && inStrip(...mid(q)) && edge(...mid(q)) < 4).map((q) => { const [x, z] = mid(q), b = q.box; return `${q.kind} ${at(x, z)}, ${(b.max.x - b.min.x).toFixed(1)} x ${(b.max.z - b.min.z).toFixed(1)} m, ${edge(x, z).toFixed(1)} m from the edge, ${l.decor.filter((d) => isCane(d) && d.pos.x > b.min.x && d.pos.x < b.max.x && d.pos.z > b.min.z && d.pos.z < b.max.z).length} canes in it`; });
    console.log(`BLEND seed ${seed}: hiding places within 4 m of the path, before: ${beside(off).join('; ')}\nBLEND seed ${seed}: and now: ${beside(on).join('; ')}`);
    console.log(`BLEND seed ${seed}: hiding places gone: ${mid2(off).filter((q) => !kept.has(q)).map((q) => { const [x, z] = q.slice(1, -1).split(', ').map(Number); return `${q} ${edge(x, z).toFixed(1)} m from the path's edge`; }).join('; ') || 'none'}`);
  }, T);

  it('from where the user looked, no cane of the transition stands before the crown of a cherry', () => {
    const [ex, ez] = B.look.from, lines = blendLines(seed), trees = on.decor.filter((d) => isCherry(d) && inStrip(d.pos.x, d.pos.z) && Math.hypot(d.pos.x - ex, d.pos.z - ez) < B.look.reach);
    const bad = on.decor.filter((d) => isCane(d) && !theirs(d) && inStrip(d.pos.x, d.pos.z) && d.pos.z >= lines(d.pos.x).closed).filter((d) => {
      const to = Math.atan2(d.pos.x - ex, d.pos.z - ez), far = Math.hypot(d.pos.x - ex, d.pos.z - ez);
      return trees.some((t) => {
        const m = Math.hypot(t.pos.x - ex, t.pos.z - ez), a = Math.abs(Math.atan2(Math.sin(to - Math.atan2(t.pos.x - ex, t.pos.z - ez)), Math.cos(to - Math.atan2(t.pos.x - ex, t.pos.z - ez))));
        return far < m && a < Math.asin(Math.min(1, (CROWN.radius * t.scale) / m));
      });
    });
    expect(trees.length, 'there are cherries to look at').toBeGreaterThan(0);
    expect(on.decor.filter((d) => isCane(d) && !theirs(d) && d.pos.z >= lines(d.pos.x).closed && Math.hypot(d.pos.x - ex, d.pos.z - ez) < B.look.clear).map((d) => at(d.pos.x, d.pos.z)), 'no cane right before his camera').toEqual([]);
    expect(bad.map((d) => at(d.pos.x, d.pos.z))).toEqual([]);
  }, T);

  it('no cane stands in a crown, on the whole level, with the maze on and off; without the two steps over a hundred did', () => {
    expect(inCrowns(on.decor)).toEqual([]);
    expect(inCrowns(bare.decor)).toEqual([]);
    expect(inCrowns(uncleared(off)).length).toBeGreaterThan(100);
    // (the blend itself leaves nothing in its strip for the last step to drop)
    expect(CROWNS_CLEARED.get(on)!.filter((d) => inStrip(d.pos.x, d.pos.z)).map((d) => at(d.pos.x, d.pos.z))).toEqual([]);
  }, T);

  it('outside the strip nothing has changed, and what other files name keeps its number', () => {
    const decor = (l: Level) => uncleared(l).filter((d) => !inStrip(d.pos.x, d.pos.z)).map(plain).sort();
    const solids = (l: Level) => l.solids.filter((s) => !inStrip(...mid(s))).map(plain).sort();
    expect(decor(on)).toEqual(decor(off));
    expect(solids(on)).toEqual(solids(off));
    expect(on.terrain.heights).toEqual(off.terrain.heights);
    expect(on.spawns).toEqual(off.spawns);
    for (const k of ['paths', 'growths', 'barredGates', 'pickups', 'checkpoints', 'rivers'] as const) expect(on[k], k).toEqual(off[k]);
    // (whatever stood before the maze was built, and the maze's walls and tower, which it builds before its trees, by their numbers)
    const numbered = (l: Level) => { const [from, to] = ofMaze(l).applied!.solids; return l.solids.filter((s) => s.id < from || (s.id < to && s.tag !== 'trunk')).filter((s) => !inStrip(...mid(s))); };
    expect(numbered(on)).toEqual(numbered(off));
    // (in the strip only trunks differ)
    const rest = (l: Level) => l.solids.filter((s) => inStrip(...mid(s)) && s.tag !== 'trunk');
    expect(rest(on)).toEqual(rest(off));
  }, T);

  it('the wood thins from slice to slice while the cherries close up, and no gap is left bare', () => {
    // (the bandits' canes are a hiding place of their own and not counted; per 100 m² of ground on which something could stand)
    const Z0 = -230, Z1 = -203, N = 5, slice = (z: number) => Math.floor(((z - Z0) / (Z1 - Z0)) * N);
    const area = Array<number>(N).fill(0), canes = Array<number>(N).fill(0), cherries = Array<number>(N).fill(0);
    const within = (x: number, z: number) => x > B.strip.x0 && x < B.strip.x1 && z > Z0 && z < Z1 && edge(x, z) < S.cherry.far;
    const stands = (x: number, z: number) => within(x, z) && edge(x, z) > 1 && slope(x, z) < B.slope && !ph.waterAt(x, z);
    for (let x = B.strip.x0 + 0.25; x < B.strip.x1; x += 0.5) for (let z = Z0 + 0.25; z < Z1; z += 0.5) if (stands(x, z)) area[slice(z)] += 0.25;
    for (const d of on.decor) {
      if (!within(d.pos.x, d.pos.z)) continue;
      if (isCane(d) && !theirs(d)) canes[slice(d.pos.z)]++;
      if (isCherry(d)) cherries[slice(d.pos.z)]++;
    }
    const per = (n: number[]) => n.map((v, i) => (100 * v) / area[i]), [c, t] = [per(canes), per(cherries)];
    const text = (v: number[]) => v.map((q) => q.toFixed(1)).join(', ');
    console.log(`BLEND seed ${seed}: per 100 m², south to north: canes ${text(c)}; cherries ${text(t)}`);
    // (a slice holds one to three cherries, so one tree more or less says nothing: they are read by halves. And where hardly a cane is left, an eighth of the closed wood, one group more says nothing either)
    for (let i = 1; i < N; i++) expect(c[i], `canes, slice ${i + 1}: ${text(c)}`).toBeLessThanOrEqual(Math.max(c[i - 1] * 1.1, c[0] / 8));
    expect(t[N - 2] + t[N - 1], `cherries, north against south: ${text(t)}`).toBeGreaterThan(2 * (t[0] + t[1]));
    expect(c[N - 1]).toBeLessThan(c[0] / 4);
    expect(t[N - 1]).toBeGreaterThan(t[0]);
    // (a gap: a round of 9 m with no tree, cane or shrub in it, round a place where one could stand)
    const fills = on.decor.filter((d) => isCane(d) || isCherry(d) || d.tag === 'shrub').filter((d) => d.pos.x > 26 && d.pos.x < 102 && d.pos.z > -238 && d.pos.z < -192);
    const gaps: string[] = [];
    const rocks = on.solids.filter(({ box: b }) => b.max.x > 26 && b.min.x < 102 && b.max.z > -238 && b.min.z < -192);
    const free = (x: number, z: number) => rocks.every(({ box: b }) => Math.hypot(Math.max(b.min.x - x, 0, x - b.max.x), Math.max(b.min.z - z, 0, z - b.max.z)) > 0.6);
    const dry = (x: number, z: number) => [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([a, b]) => !ph.waterAt(x + a, z + b));
    for (let x = B.strip.x0; x < B.strip.x1; x += 0.75) for (let z = -226; z < Z1; z += 0.75)
      if (stands(x, z) && edge(x, z) > 1.5 && free(x, z) && dry(x, z) && !fills.some((d) => Math.hypot(d.pos.x - x, d.pos.z - z) < 4.5)) gaps.push(at(x, z));
    expect(gaps).toEqual([]);
  }, T);

  it('beside the path past the ford’s three there is tall grass to crouch in, where the canes that hid him stood', () => {
    // (the Mechanics Lead 2a6af405: 'grass' hides him only while he sneaks)
    const { at: [hx, hz], within, half } = B.hide, near = on.zones.filter((q) => q.kind === 'grass' && Math.hypot((q.box.min.x + q.box.max.x) / 2 - hx, (q.box.min.z + q.box.max.z) / 2 - hz) <= within + 0.01);
    expect(near.length).toBe(1);
    const b = near[0].box, x = (b.min.x + b.max.x) / 2, z = (b.min.z + b.max.z) / 2;
    console.log(`BLEND seed ${seed}: tall grass at ${at(x, z)}, ${Math.hypot(x - hx, z - hz).toFixed(1)} m from the old place, its middle ${edge(x, z).toFixed(1)} m from the path's edge`);
    expect(edge(x, z)).toBeLessThan(3.5);
    expect(edge(x, z)).toBeGreaterThan(half);
    expect(on.solids.filter((s) => s.box.min.x < b.max.x && s.box.max.x > b.min.x && s.box.min.z < b.max.z && s.box.max.z > b.min.z && s.box.max.y > b.min.y + 0.4).map((s) => `${s.tag} ${s.id}`)).toEqual([]);
  });

  it('the groups are groups, the young canes stand apart and low', () => {
    const line = blendLines(seed), all = on.decor.filter(isCane), others = (d: Decor, m: number) => all.filter((q) => q !== d && apart(q, d) < m).length;
    const between = ({ pos: { x, z } }: Decor) => inStrip(x, z) && z > line(x).closed && z < line(x).young;
    const grouped = all.filter((d) => between(d) && d.tag === 'cane' && !theirs(d)), good = grouped.filter((d) => { const n = others(d, 1.5); return n >= 2 && n <= 5; });
    const young = all.filter((d) => d.tag === YOUNG_CANE);
    console.log(`BLEND seed ${seed}: ${grouped.length} canes in groups, ${good.length} of them with 2 to 5 others within 1.5 m; ${young.length} young canes`);
    expect(grouped.length).toBeGreaterThan(10);
    expect(good.length / grouped.length).toBeGreaterThanOrEqual(0.8);
    expect(young.length).toBeGreaterThan(0);
    for (const d of young) {
      expect(inStrip(d.pos.x, d.pos.z), at(d.pos.x, d.pos.z)).toBe(true);
      expect(d.scale).toBeGreaterThanOrEqual(0.32);
      expect(d.scale).toBeLessThanOrEqual(0.6);
      // (its twin at most, up to half a metre off)
      expect(others(d, 0.5), at(d.pos.x, d.pos.z)).toBeLessThanOrEqual(1);
      expect(others(d, 2.5) - others(d, 0.5), at(d.pos.x, d.pos.z)).toBe(0);
    }
  }, T);

  it('the ford’s three bandits keep their 26 canes each', () => {
    WAITING.forEach(([x, z], k) => {
      const planted = hides.slice(k * EACH, (k + 1) * EACH), left = planted.filter((q) => on.decor.some((d) => isCane(d) && d.seed === q.seed && apart(d, q) < 0.01));
      for (const q of planted) expect(q.kind === 'bamboo' && Math.hypot(q.pos.x - x, q.pos.z - z) < 2.15, `the maze’s record at ${at(q.pos.x, q.pos.z)}`).toBe(true);
      expect(left.length, at(x, z)).toBe(EACH);
    });
  }, T);

  it('the validator finds nothing new; the way stays clear; every tree has its trunk and every trunk its metre', () => {
    const shape = (q: string) => q.replace(/\d+/g, '#'), before = validateLevel(off), after = validateLevel(on), known = new Set(before.map(shape));
    // (it names at most four faults of a kind: where the blend cures one by the ford, an old one far off moves up into the list, on seed 5 two pairs of clumps at z 562. Out there nothing has changed, the row above)
    const faraway = (q: string) => { const spots = [...q.matchAll(/\((-?\d+\.\d+), (-?\d+\.\d+)\)/g)].map((m): P2 => [Number(m[1]), Number(m[2])]); return spots.length > 0 && spots.every(([x, z]) => !inStrip(x, z)); };
    const news = after.filter((q) => !known.has(shape(q)) && !faraway(q));
    if (news.length) console.log(`BLEND seed ${seed}: the validator found ${before.length} before and ${after.length} now; before:\n  ${before.join('\n  ')}\nnow:\n  ${after.join('\n  ')}`);
    expect(news).toEqual([]);
    const faults: string[] = [], trunks = on.solids.filter((s) => s.tag === 'trunk' && inStrip(...mid(s)));
    const cherries = on.decor.filter((d) => (d.tag === 'sakura-trail' || d.tag === 'sakura-wall') && inStrip(d.pos.x, d.pos.z));
    for (const d of cherries) {
      const own = trunks.filter((s) => Math.hypot(mid(s)[0] - d.pos.x, mid(s)[1] - d.pos.z) < 0.02);
      if (own.length !== 1) { faults.push(`the cherry at ${at(d.pos.x, d.pos.z)} has ${own.length} trunks`); continue; }
      const [s] = own, b = s.box, r = (b.max.x - b.min.x) / 2;
      if (s.climbable !== false || !s.slideTop || s.shape !== 'cylinder') faults.push(`trunk ${s.id} at ${at(d.pos.x, d.pos.z)} is not a cherry's`);
      if (edge(d.pos.x, d.pos.z) - r < 1 - 1e-3) faults.push(`trunk ${s.id} at ${at(d.pos.x, d.pos.z)}: ${(edge(d.pos.x, d.pos.z) - r).toFixed(2)} m from the path's edge`);
      for (const q of on.solids) if (q !== s && gap(q, s) < 1) faults.push(`trunk ${s.id} at ${at(d.pos.x, d.pos.z)}: under 1 m from ${q.tag} ${q.id}`);
      for (const q of cherries) if (q !== d && apart(q, d) < B.cherry.near - 0.01) faults.push(`cherries at ${at(d.pos.x, d.pos.z)} and ${at(q.pos.x, q.pos.z)}: under 5 m apart`);
    }
    for (const s of trunks) if (!on.decor.some((d) => isCherry(d) && Math.hypot(mid(s)[0] - d.pos.x, mid(s)[1] - d.pos.z) < 0.02)) faults.push(`trunk ${s.id} at ${at(...mid(s))} has no tree`);
    // (and what is only drawn, of what the blend has planted: off the path, dry, on gentle ground)
    const had = new Set(uncleared(off).map(plain));
    for (const d of on.decor) if (!had.has(plain(d)) && inStrip(d.pos.x, d.pos.z)) {
      const { x, z } = d.pos, e = edge(x, z), a = slope(x, z), wet = !!ph.waterAt(x, z);
      if (e < 1 || wet || a >= B.slope) faults.push(`${d.tag ?? d.kind} at ${at(x, z)}: ${e.toFixed(2)} m from the path, ${a.toFixed(0)}°${wet ? ', in the water' : ''}`);
    }
    expect(faults).toEqual([]);
  }, T);
});
