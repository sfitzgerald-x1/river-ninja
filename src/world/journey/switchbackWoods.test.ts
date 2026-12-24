// THE WOODS ON THE STEPPED CLIFF ABOVE THE WAYSTATION's TOP SWITCHBACK (switchbackWoods.ts), on the built journey, seed 1: it only adds, and its switch takes all of
// it back; trees on the strip and on both ledges; the road, the ambush, the lesson's place and the ravine clear; and no new foothold under gate 9.
// The numbers are written out here, not read from the module.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Decor, Level, Solid } from '../../core/contract';
import { Heightfield } from '../../core/terrain';
import { buildJourney } from '../ascent/journey';
import { inShort, levelDiff } from '../featureOnly.testkit';
import { STRETCH_OF } from '../stretch';
import { SWITCHBACK_CLIFF_ON } from '../switchbackCliff';
import { SWITCHBACK_WOODS_OF, SWITCHBACK_WOODS_ON, type SwitchbackWoodsRecord } from './switchbackWoods';

const T = 600_000;
const build = (on: boolean, cliff = true): Level => {
  const was = [SWITCHBACK_WOODS_ON.on, SWITCHBACK_CLIFF_ON.on];
  [SWITCHBACK_WOODS_ON.on, SWITCHBACK_CLIFF_ON.on] = [on, cliff];
  try { return buildJourney(1); } finally { [SWITCHBACK_WOODS_ON.on, SWITCHBACK_CLIFF_ON.on] = was; }
};
type Rect = { x0: number; x1: number; z0: number; z1: number };
type XZ = readonly [number, number];
const inside = (r: Rect, [x, z]: XZ) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
const toRect = (r: Rect, [x, z]: XZ) => Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1));
const footprint = ({ box: { min, max } }: Solid): Rect => ({ x0: min.x, x1: max.x, z0: min.z, z1: max.z });
const mid = (s: Solid): XZ => [(s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2];
const place = (d: Decor): XZ => [d.pos.x, d.pos.z];
const toLine = (l: readonly XZ[], [x, z]: XZ) =>
  Math.min(...l.slice(1).map((b, i) => {
    const [a, ex, ez] = [l[i], b[0] - l[i][0], b[1] - l[i][1]];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez || 1)));
    return Math.hypot(a[0] + ex * t - x, a[1] + ez * t - z);
  }));

const STRIP: Rect = { x0: 34, x1: 66, z0: 432, z1: 438 };
const LEDGES: Rect[] = [{ x0: 36, x1: 48, z0: 440, z1: 444 }, { x0: 54, x1: 66, z0: 440, z1: 444 }];
const CLIFF: Rect = { x0: 32, x1: 70, z0: 432, z1: 454 };
const HIDES: XZ[] = [[40, 430.5], [48, 430.5]];
const LESSON: Rect = { x0: 24, x1: 32, z0: 432, z1: 436 };
const RAVINE_X = 18;

describe('the woods above the waystation switchback, seed 1', () => {
  let off: Level, on: Level, own: SwitchbackWoodsRecord, trunks: Solid[], plants: Decor[];
  const some = (ids: readonly number[]) => { const s = new Set(ids); return plants.filter((d) => s.has(d.id)); };
  beforeAll(() => {
    [off, on] = [build(false), build(true)];
    own = SWITCHBACK_WOODS_OF.get(on)!;
    const [s, d] = [new Set(own.trunks), new Set([...own.strip, ...own.ledges, ...own.rock, ...own.verges])];
    trunks = on.solids.filter((q) => s.has(q.id));
    plants = on.decor.filter((q) => d.has(q.id));
    console.log(`SWITCHBACK WOODS: ${trunks.length} trunks (ids ${own.trunks[0]} … ${own.trunks.at(-1)}), decor: strip ${own.strip.length}, ledges ${own.ledges.length}, rock ${own.rock.length}, verges ${own.verges.length}; left out: ${own.skipped.join('; ') || 'none'}`);
  }, T);

  it('is on by default', () => expect(SWITCHBACK_WOODS_ON.on).toBe(true));

  it('only adds, with ids of its own; switched off, nothing of it is left', () => {
    const [s, d] = [new Set(trunks), new Set(plants)];
    expect(inShort(levelDiff(off, { ...on, solids: on.solids.filter((q) => !s.has(q)), decor: on.decor.filter((q) => !d.has(q)) }))).toEqual([]);
    expect(trunks.map((q) => q.id)).toEqual(trunks.map((_, i) => -2600 - i));
    expect(new Set(on.solids.map((q) => q.id)).size, 'a solid id used twice').toBe(on.solids.length);
    expect(new Set(on.decor.map((q) => q.id)).size, 'a decor id used twice').toBe(on.decor.length);
    expect(on.solids.at(-1), 'the last solid').toEqual(off.solids.at(-1));
    expect(SWITCHBACK_WOODS_OF.has(off)).toBe(false);
    expect((STRETCH_OF.get(off)?.replaced ?? []).filter((q) => /switchback woods/.test(q.by))).toEqual([]);
    expect(inShort(levelDiff(off, build(false))), 'off again after on').toEqual([]);
  }, T);

  it('trees on the strip, each on its one trunk, and leaning maples on both ledges, drawn only', () => {
    const [strip, ledges] = [some(own.strip), some(own.ledges)];
    expect(strip.length).toBeGreaterThanOrEqual(8);
    expect(trunks).toHaveLength(strip.length);
    for (const d of strip) {
      expect([d.kind, d.tag, inside(STRIP, place(d))], `(${place(d)})`).toEqual(['maple', 'gates-wood', true]);
      expect(Math.abs(d.pos.y - 51), `the strip's level at (${place(d)})`).toBeLessThanOrEqual(0.25);
      expect(trunks.filter((s) => Math.hypot(mid(s)[0] - d.pos.x, mid(s)[1] - d.pos.z) < 0.002), `the trunk at (${place(d)})`).toHaveLength(1);
    }
    expect(ledges.length).toBeLessThanOrEqual(4);
    for (const r of LEDGES) expect(ledges.filter((d) => inside(r, place(d))).length, `on the ledge from x ${r.x0}`).toBeGreaterThanOrEqual(2);
    for (const d of ledges) {
      expect([d.kind, d.tag]).toEqual(['maple', 'gates-wood']);
      expect(d.pos.y).toBeGreaterThanOrEqual(60);
      expect(d.pos.y).toBeLessThanOrEqual(65.5);
      expect(-Math.sin(d.yaw), 'its bend goes south, out over the face').toBeLessThan(-0.9);
      expect(on.solids.filter((s) => s.tag === 'trunk' && toRect(footprint(s), place(d)) < 0.5), 'a column in it').toEqual([]);
    }
  });

  it('greenery at the foot, on the face and on the verges, all on the ground', () => {
    const hf = new Heightfield(on.terrain);
    for (const d of plants) expect(Math.abs(d.pos.y - hf.height(...place(d))), `${d.kind} at (${place(d)})`).toBeLessThan(0.01);
    const rock = some(own.rock);
    expect(rock.filter((d) => d.pos.z >= 434 && d.pos.z <= 438).length, 'at the foot').toBeGreaterThanOrEqual(20);
    expect(rock.filter((d) => d.pos.y > 52 && d.pos.y < 60).length, 'on the face').toBeGreaterThanOrEqual(8);
    const verges = some(own.verges).map(place);
    expect(verges.filter(([, z]) => z >= 398 && z <= 406).length, 'by the first switchback').toBeGreaterThanOrEqual(12);
    expect(verges.filter(([, z]) => z >= 408 && z <= 420).length, 'by the second switchback').toBeGreaterThanOrEqual(12);
    expect(verges.filter(([, z]) => !((z >= 398 && z <= 406) || (z >= 408 && z <= 420)))).toEqual([]);
    expect(verges.filter(([x, z]) => x > 29 && x < 43 && z > 407 && z < 421), "on the landing's fight ground").toEqual([]);
  });

  it("clear of the switchbacks, the ambush, the lesson's place and the ravine", () => {
    const blades = on.spawns.enemies.filter((e) => e.id === 2105 || e.id === 2106).map((e): XZ => [e.pos.x, e.pos.z]);
    expect([...blades].sort((a, b) => a[0] - b[0])).toEqual(HIDES);
    const roads = on.paths!.filter((p) => /^(switchback-[123]|hairpin-[12]|ravine)$/.test(p.id));
    expect(new Set(roads.map((p) => p.id)).size).toBe(6);
    const toRoad = (q: XZ) => Math.min(...roads.map((p) => toLine(p.points.map((v): XZ => [v.x, v.z]), q) - p.width / 2));
    for (const s of trunks) {
      const r = (s.box.max.x - s.box.min.x) / 2;
      const at = `the trunk at (${mid(s)})`;
      for (const b of blades) expect(Math.hypot(mid(s)[0] - b[0], mid(s)[1] - b[1]) - r, `${at}, to a blade`).toBeGreaterThanOrEqual(4);
      expect(toRoad(mid(s)) - r, `${at}, to the road`).toBeGreaterThanOrEqual(3.4);
      expect(toRect(LESSON, mid(s)) - r, `${at}, to the lesson's place`).toBeGreaterThanOrEqual(2);
      for (const o of on.solids) if (o !== s && o.box.max.y > 51.3 && o.box.min.y < 53) expect(toRect(footprint(o), mid(s)) - r, `${at}, to solid ${o.id}`).toBeGreaterThanOrEqual(1.4);
    }
    for (const d of plants) {
      const at = `${d.kind} ${d.tag} at (${place(d)})`;
      expect(d.pos.x, at).toBeGreaterThan(RAVINE_X + 2);
      expect(inside(LESSON, place(d)), at).toBe(false);
      expect(toRoad(place(d)), at).toBeGreaterThan(0.6);
      for (const b of blades) expect(Math.hypot(d.pos.x - b[0], d.pos.z - b[1]), at).toBeGreaterThanOrEqual(4);
    }
  });

  it('no new foothold past gate 9: the only solids are trunks nobody climbs or stands on, off the face and far under the ledges', () => {
    const here = (l: Level) => l.solids.filter((s) => { const f = footprint(s); return f.x1 > CLIFF.x0 && f.x0 < CLIFF.x1 && f.z1 > CLIFF.z0 && f.z0 < CLIFF.z1; });
    const mine = new Set(trunks);
    expect(here(on).filter((s) => !mine.has(s))).toEqual(here(off));
    expect(on.terrain).toEqual(off.terrain);
    const hf = new Heightfield(on.terrain);
    let lowest = Infinity;
    for (const r of LEDGES) for (let x = r.x0; x <= r.x1; x += 2) for (let z = 442; z <= r.z1; z += 2) lowest = Math.min(lowest, hf.height(x, z));
    for (const s of trunks) {
      expect([s.tag, s.shape, s.climbable, s.slideTop, s.leg], `solid ${s.id}`).toEqual(['trunk', 'cylinder', false, true, 3]);
      expect(s.box.max.z, `solid ${s.id}, off the foot of the face`).toBeLessThanOrEqual(437.4);
      expect(lowest - s.box.max.y, `the ledges over solid ${s.id}`).toBeGreaterThanOrEqual(7);
    }
  });

  it('without the stepped cliff only the verges are planted', () => {
    const rec = SWITCHBACK_WOODS_OF.get(build(true, false))!;
    expect([rec.trunks.length, rec.strip.length, rec.ledges.length, rec.rock.length]).toEqual([0, 0, 0, 0]);
    expect(rec.verges).toHaveLength(own.verges.length);
  }, T);
});
