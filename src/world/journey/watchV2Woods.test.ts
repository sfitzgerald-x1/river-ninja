// THE WOODS ROUND THE WATCH (watchV2Woods.ts, `WATCH_V2_ON`, off by default) on the finished journey, seed 1: maples on both banks, pines at the falls,
// the camp and the tower's meadow open, the archers' lines free, trunks nobody stands on or climbs, ids of their own, and nothing of it with the switch off.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Decor, Level, Solid } from '../../core/contract';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../ascent/journey';
import { DECOR_SIZE, TREE } from '../metrics';
import { TRUNK_COLUMN_HEIGHT, trunkBaseRadius } from '../trunks';
import { WATCH_V2, watchV2Flights } from './watchV2';
import { WATCH_V2_ON } from './watchV2On';
import { WATCH_V2_WOODS as W, watchV2WoodsArea, watchV2WoodsTallest } from './watchV2Woods';

const LONG = 600_000;
type XZ = { x: number; z: number };

const build = (on: boolean): Level => {
  const was = WATCH_V2_ON.on;
  WATCH_V2_ON.on = on;
  try { return buildJourney(1); } finally { WATCH_V2_ON.on = was; }
};
const inRange = ({ id }: { id: number }) => id <= W.firstId && id >= W.lastId;
const tower = ({ id }: Solid) => id <= WATCH_V2.firstId && id >= WATCH_V2.lastId;
const middle = ({ box: { min, max } }: Solid): XZ => ({ x: (min.x + max.x) / 2, z: (min.z + max.z) / 2 });
const radius = ({ box: { min, max } }: Solid) => (max.x - min.x) / 2;
const apart = (a: XZ, b: XZ) => Math.hypot(a.x - b.x, a.z - b.z);
const at = (p: XZ) => `(${p.x.toFixed(1)}, ${p.z.toFixed(1)})`;
const toSegment = (p: XZ, a: XZ, b: XZ) => {
  const ex = b.x - a.x, ez = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.z - a.z) * ez) / (ex * ex + ez * ez || 1)));
  return apart(p, { x: a.x + ex * t, z: a.z + ez * t });
};

describe('the woods round the watch (seed 1)', () => {
  let off: Level, on: Level, trunks: Solid[], trees: Decor[], under: Decor[], ph: PhysicsWorld;
  const of = (name: string) => trees.filter((d) => watchV2WoodsArea(d.pos.x, d.pos.z)?.name === name);
  beforeAll(() => {
    off = build(false);
    on = build(true);
    ph = new PhysicsWorld(on);
    trunks = on.solids.filter(inRange);
    trees = on.decor.filter(inRange);
    const before = new Set(off.decor.map((d) => d.id));
    under = on.decor.filter((d) => !before.has(d.id) && !inRange(d));
  }, LONG);

  it('is switched off by default, and then nothing of it exists', () => {
    expect(WATCH_V2_ON.on).toBe(false);
    expect(off.solids.filter(inRange)).toEqual([]);
    expect(off.decor.filter(inRange)).toEqual([]);
    expect(under.length).toBeGreaterThan(0);
  });

  it('has ids of its own from -4500 to -4899, each tree the same one as its trunk', () => {
    const kinds = (l: Decor[]) => l.reduce<Record<string, number>>((m, d) => ({ ...m, [`${d.kind}/${d.tag}`]: (m[`${d.kind}/${d.tag}`] ?? 0) + 1 }), {});
    console.log(`THE WATCH WOODS: ${trunks.length} trunks, ids ${W.firstId} to ${Math.min(...trunks.map((s) => s.id))}; ${W.areas.map((a) => `${a.name} ${of(a.name).length} of at most ${a.most} ${JSON.stringify(kinds(of(a.name)))}`).join('; ')}; undergrowth ${under.length} ${JSON.stringify(kinds(under))}, ids ${Math.min(...under.map((d) => d.id))} to ${Math.max(...under.map((d) => d.id))}`);
    expect([W.firstId, W.lastId]).toEqual([-4500, -4899]);
    expect(W.areas.reduce((n, a) => n + a.most, 0)).toBeLessThanOrEqual(W.firstId - W.lastId + 1);
    expect(trunks.map((s) => s.id).sort((a, b) => b - a)).toEqual(trunks.map((_, i) => W.firstId - i));
    expect(trees.map((d) => d.id).sort((a, b) => b - a)).toEqual(trunks.map((_, i) => W.firstId - i));
    for (const list of [on.solids, on.decor]) expect(new Set(list.map((q) => q.id)).size).toBe(list.length);
    const highest = Math.max(...off.decor.map((d) => d.id));
    expect(under.filter((d) => d.id <= highest)).toEqual([]);
  });

  it('nobody climbs or stands on a trunk, and each is the round column of its tree', () => {
    const tree = new Map(trees.map((d) => [d.id, d]));
    for (const s of trunks) {
      const d = tree.get(s.id) as Decor;
      expect([s.tag, s.material, s.shape, s.climbable, s.slideTop], `trunk ${s.id}`).toEqual(['trunk', 'wood', 'cylinder', false, true]);
      expect(d.tag).toBe('gates-wood');
      expect(apart(middle(s), d.pos)).toBeLessThan(2e-3);
      expect(radius(s)).toBeCloseTo(trunkBaseRadius(d.kind, d.scale, d.seed) as number, 3);
      expect(s.box.max.y).toBeCloseTo(ph.terrainHeight(d.pos.x, d.pos.z) + TRUNK_COLUMN_HEIGHT, 2);
    }
  });

  it('stands dense on both banks in red and gold, with pines at the falls', () => {
    const maples = (name: string) => of(name).filter((d) => d.kind === 'maple');
    expect(maples('east').length).toBe(of('east').length);
    expect(maples('west').length).toBe(of('west').length);
    expect(maples('east').length).toBeGreaterThanOrEqual(150);
    expect(maples('west').length).toBeGreaterThanOrEqual(18);
    const pines = trees.filter((d) => d.kind === 'pine');
    expect(pines.length).toBeGreaterThanOrEqual(12);
    expect(pines.filter((d) => d.pos.z < 505 || d.pos.z > 528)).toEqual([]);
    // from one trunk to the next (any trunk, old ones too)
    const every = on.solids.filter((s) => s.tag === 'trunk').map(middle);
    const next = maples('east').map((d) => Math.min(...every.filter((q) => apart(q, d.pos) > 0.05).map((q) => apart(q, d.pos)))).sort((a, b) => a - b);
    expect(next[Math.floor(next.length / 2)], 'the middle one').toBeLessThanOrEqual(2.6);
    expect(next[0], 'the closest').toBeGreaterThanOrEqual(W.tree.space - 1e-6);
  });

  it('keeps the camp and the 10 m round the foot of the tower clear of every trunk, old ones too', () => {
    expect(W.meadow).toEqual({ x: 108, z: 514, r: WATCH_V2.drums[0].r + 10 });
    for (const c of [W.camp, W.meadow]) {
      expect(on.solids.filter((s) => s.tag === 'trunk' && apart(middle(s), c) < c.r - 0.02).map((s) => `trunk ${s.id} ${at(middle(s))}`)).toEqual([]);
      expect(under.filter((d) => apart(d.pos, c) < c.r).map((d) => `${d.kind} ${at(d.pos)}`)).toEqual([]);
    }
  });

  it("leaves the archers' lines from all six lookouts to the steps and the meadow free of trunks", () => {
    const all = on.solids.filter((s) => s.tag === 'trunk' && apart(middle(s), WATCH_V2) < 40).map((s) => ({ ...middle(s), r: radius(s) }));
    const marks: XZ[] = [...watchV2Flights().flatMap((f) => f.steps), ...Array.from({ length: 72 }, (_, i) => ({ x: WATCH_V2.x + 18.5 * Math.cos((i * Math.PI) / 36), z: WATCH_V2.z + 18.5 * Math.sin((i * Math.PI) / 36) }))];
    WATCH_V2.landings.forEach(({ r1 }, i) => {
      const [ox, oz] = [[0, 1], [-1, 0], [0, -1], [1, 0]][(i + 1) % 4], u = r1 + 1;
      const bay = { x: WATCH_V2.x + ox * u, z: WATCH_V2.z + oz * u };
      expect(marks.flatMap((m) => all.filter((t) => toSegment(t, bay, m) < t.r).map((t) => `lookout ${i + 1} to ${at(m)}: ${at(t)}`))).toEqual([]);
    });
  });

  it('no planted crown stands before the gallery, seen from the river', () => {
    const over = trees.filter((d) => d.pos.y + DECOR_SIZE[d.kind].h * d.scale > watchV2WoodsTallest(d.pos.x, d.pos.z, W.view.crown * d.scale) + 0.01);
    expect(over.map((d) => `${d.kind} ${at(d.pos)}`)).toEqual([]);
  });

  it('stands on dry ground, clear of all that is built and of every post', () => {
    for (const s of trunks) {
      const m = middle(s), { min, max } = s.box;
      expect(ph.waterAt(m.x, m.z), `trunk ${s.id} ${at(m)}`).toBeNull();
      const g = TREE.minGap - 0.01;
      const close = on.solids.filter((o) => o !== s && o.box.min.x < max.x + g && o.box.max.x > min.x - g && o.box.min.z < max.z + g && o.box.max.z > min.z - g);
      expect(close.map((o) => `${o.tag} ${o.id}`), `trunk ${s.id} ${at(m)}`).toEqual([]);
      for (const q of [...on.spawns.enemies, ...on.checkpoints]) expect(apart(q.pos, m), `trunk ${s.id}: post ${q.id}`).toBeGreaterThan(TREE.laneClear + radius(s));
    }
  });

  it('has ferns, red shrubs, bushes and mossy stones between the trunks on both banks', () => {
    for (const name of ['east', 'west']) {
      const have = under.filter((d) => watchV2WoodsArea(d.pos.x, d.pos.z)?.name === name).map((d) => `${d.kind}/${d.tag}`);
      for (const what of ['grass/fern', 'maple/shrub', 'grass/bush', 'rock/moss']) expect(have, `${name} bank`).toContain(what);
    }
    expect(under.filter((d) => ph.waterAt(d.pos.x, d.pos.z)).map((d) => at(d.pos))).toEqual([]);
  });

  it('changes nothing else: only trees and plants on the open ground go', () => {
    const open = (p: XZ) => [W.camp, W.meadow].some((c) => apart(p, c) < c.r + 0.02) || (Math.abs(p.x - WATCH_V2.x) <= 15.5 && Math.abs(p.z - WATCH_V2.z) <= 15.5);
    const [solids, plants] = [new Set(on.solids.map((s) => s.id)), new Set(on.decor.map((d) => d.id))];
    expect(off.solids.filter((s) => !solids.has(s.id) && !(s.tag === 'trunk' && open(middle(s)))).map((s) => `${s.tag} ${s.id}`)).toEqual([]);
    expect(off.decor.filter((d) => !plants.has(d.id) && !open(d.pos)).map((d) => `${d.kind} ${d.id}`)).toEqual([]);
    expect(on.solids.filter((s) => !inRange(s) && !tower(s))).toEqual(off.solids.filter((s) => solids.has(s.id)));
    const mine = new Set([...trees, ...under]);
    expect(on.decor.filter((d) => !mine.has(d))).toEqual(off.decor.filter((d) => plants.has(d.id)));
    expect(on.solids[on.solids.length - 1].id).toBe(off.solids[off.solids.length - 1].id);
  });
});
