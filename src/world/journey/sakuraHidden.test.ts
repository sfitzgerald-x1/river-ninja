// THE HIDDEN PATH TO THE FIRST SHURIKEN (sakuraHidden.ts), built with the maze on: planted after everything, it moves nothing else; the path can be walked and the clearing is free; no gap by it holds a
// body; the white is seen whole as he steps in, and his border keeps him off the maze's own path; and from the path, the camp and the tower neither he nor the find can be seen: by the drawn crowns and
// shrubs, reckoned as simple bodies (the pictures are the proof, this row keeps the wood closed when something is planted again). Seeds 1-3; JOURNEY_LONG=1 or SEEDS=1,2,… for more.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { PhysicsWorld } from '../../core/physics';
import { Finds, findProblems } from '../../game/finds';
import { validateLevel } from '..';
import { buildJourney } from '../ascent/journey';
import { growthDepth, growthReport } from '../growthRules';
import { SAKURA_GROUND_ON } from '../sakuraGround';
import { longForm } from './mode';
import { hiddenWay, SAKURA_HIDDEN as H, SAKURA_HIDDEN_ON } from './sakuraHidden';
import { KING_WALL, SAKURA_MAZE as S, SAKURA_MAZE_ON, sakuraTrail } from './sakuraMaze';

type P2 = readonly [number, number];
const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
/** NOT PROVEN, AND KNOWN TO FAIL, on these grounds (all twelve were run on 23 December). Every player gets ground 1, and the others only by `?seed=`, so the captain lets them wait
 *  until after the maze is on main (1fad39a8). A ground leaves its list when its row holds there */
const OPEN = {
  /** from the inside of the camp's fence at (40, -86) one sees the white and the find with no wood between; on ground 10 only his knees, from the maze's path, through 1.0 m; on ground 3, since the
   *  trunks keep 4 m from the wall, one line of 1,137 from the maze's path, his camera at (40.3, -105.3), has a hair under the metre */
  screen: [3, 4, 6, 7, 8, 9, 10, 12],
  /** two pairs of trunks 0.61 and 0.75 m apart, where a body could wedge: the first to be cured */
  wedge: [6],
} as const;
const holds = (row: keyof typeof OPEN, seed: number) => !(OPEN[row] as readonly number[]).includes(seed);
const SEEDS = env.SEEDS ? env.SEEDS.split(',').map(Number) : longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 2, 3], T = 600_000;
const build = (seed: number, hidden: boolean): Level => {
  const was = [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on, SAKURA_HIDDEN_ON.on];
  [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on, SAKURA_HIDDEN_ON.on] = [true, true, hidden];
  try { return buildJourney(seed); } finally { [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on, SAKURA_HIDDEN_ON.on] = was; }
};
const segD = (x: number, z: number, [a, b]: P2, [c, d]: P2) => { const dx = c - a, dz = d - b, t = Math.max(0, Math.min(1, ((x - a) * dx + (z - b) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(x - a - dx * t, z - b - dz * t); };
const lineD = (l: readonly P2[], x: number, z: number) => l.reduce((m, p, i) => (i ? Math.min(m, segD(x, z, l[i - 1], p)) : m), Infinity);
const at = (x: number, z: number) => `(${x.toFixed(1)}, ${z.toFixed(1)})`;

describe.each(SEEDS)('the hidden path to the first shuriken, seed %i', (seed) => {
  let off: Level, level: Level, ph: PhysicsWorld, white: Level['spawns']['enemies'][number], find: NonNullable<Level['finds']>[number];
  // Collect every named case, but build only the seeds with a selected case.
  beforeAll(() => {
    off = build(seed, false);
    level = build(seed, true);
    ph = new PhysicsWorld(level);
    white = level.spawns.enemies.find((e) => e.id === H.white.id)!;
    find = level.finds!.find((f) => f.id === H.find.id)!;
  }, T);
  const way = hiddenWay(), [cx, cz, cr] = H.clearing, h = (x: number, z: number) => ph.terrainHeight(x, z);
  const mid = (s: Level['solids'][number]): P2 => [(s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2];

  it.runIf(holds('wedge', seed))('moves nothing else: every other piece of the level is as it was, but for its number', () => {
    const W = H.wood, inside = (x: number, z: number) => x > W.x0 - 3 && x < W.x1 + 3 && z > W.z0 - 3 && z < W.z1 + 3;
    const solids = (l: Level) => l.solids.filter((s) => !inside(...mid(s))).map(({ id: _, ...s }) => JSON.stringify(s)).sort(), decor = (l: Level) => l.decor.filter((d) => !inside(d.pos.x, d.pos.z)).map(({ id: _, ...d }) => JSON.stringify(d)).sort();
    expect(solids(level)).toEqual(solids(off));
    expect(decor(level)).toEqual(decor(off));
    expect(level.terrain.heights).toEqual(off.terrain.heights);
    expect(level.spawns.enemies.filter((e) => e.id !== H.white.id)).toEqual(off.spawns.enemies);
    const known = new Set(validateLevel(off).map((q) => q.replace(/\d+/g, '#')));
    expect(validateLevel(level).filter((q) => !known.has(q.replace(/\d+/g, '#')))).toEqual([]);
  }, T);

  it('no plant that would hide a man stands on ground the level calls open, in the whole maze: there the white opens his strikes', () => {
    // (the Mechanics Lead 103724ee; the growth as `Level.growths` defines it: inside its bounds, off its trails and clearings)
    const growth = level.growths!.find((g) => g.trails.includes('sakura-maze'))!, lines = growth.trails.map((id) => level.paths!.find((p) => p.id === id)!.points.map((p): P2 => [p.x, p.z]));
    const open = (x: number, z: number) => lines.some((l) => lineD(l, x, z) <= growth.trailHalf!) || growth.clearings!.some((c) => Math.hypot(c.pos.x - x, c.pos.z - z) <= c.radius);
    const tall = level.decor.filter((d) => d.kind === 'grass' && d.tag === 'shrub' && d.scale >= 1.45 && d.pos.x > 26 && d.pos.x < 116 && d.pos.z > -203 && d.pos.z < -60);
    const bad = tall.filter((d) => open(d.pos.x, d.pos.z)).map((d) => `${d.tag} x ${d.scale.toFixed(1)} at ${at(d.pos.x, d.pos.z)}`);
    console.log(`HIDDEN seed ${seed}: ${tall.length} tall plants in the maze, ${bad.length} of them on open ground`);
    expect(tall.length).toBeGreaterThan(200);
    expect(bad).toEqual([]);
  });

  it('no trunk stands beside the King’s wall: 4 m from its middle at the least, like the maze’s own', () => {
    const beside = level.solids.filter((s) => s.tag === 'trunk' && mid(s)[0] > 24 && mid(s)[1] > -205 && mid(s)[1] < -62).filter((s) => KING_WALL.runs.some(({ run: [a, b, c, d] }) => segD(...mid(s), [a, b], [c, d]) < 4));
    expect(beside.map((s) => `${s.id} at ${at(...mid(s))}`)).toEqual([]);
  });

  it('the path can be walked, the clearing is free, and no gap beside them holds a body', () => {
    const faults: string[] = [], stands = level.solids.filter((s) => s.tag !== 'find-stone' && s.box.max.y > h(...mid(s)) + 0.3);
    way.forEach(([x, z], i) => {
      if (i) { const [a, b] = way[i - 1], grade = (Math.atan(Math.abs(h(x, z) - h(a, b)) / Math.hypot(x - a, z - b)) * 180) / Math.PI; if (grade > 25) faults.push(`the path at ${at(x, z)}: ${grade.toFixed(0)}°`); }
      for (const s of stands) if (Math.hypot(Math.max(s.box.min.x - x, 0, x - s.box.max.x), Math.max(s.box.min.z - z, 0, z - s.box.max.z)) < 1.1) faults.push(`${s.tag} ${s.id} by the path at ${at(x, z)}`);
    });
    for (const s of stands) { const m = Math.hypot(Math.max(s.box.min.x - cx, 0, cx - s.box.max.x), Math.max(s.box.min.z - cz, 0, cz - s.box.max.z)); if (m < cr) faults.push(`${s.tag} ${s.id} in the clearing, ${m.toFixed(1)} m from its middle`); }
    const trunks = level.solids.filter((s) => s.tag === 'trunk' && lineD(way, ...mid(s)) < 14), near = stands.filter((s) => Math.hypot(mid(s)[0] - cx, mid(s)[1] - cz) < 40);
    let gap = Infinity, by = '';
    for (const t of trunks) for (const s of near) {
      if (s === t) continue;
      const [x, z] = mid(t), r = (t.box.max.x - t.box.min.x) / 2, [a, b] = mid(s);
      const m = s.shape === 'cylinder' ? Math.hypot(a - x, b - z) - r - (s.box.max.x - s.box.min.x) / 2 : Math.hypot(Math.max(s.box.min.x - x, 0, x - s.box.max.x), Math.max(s.box.min.z - z, 0, z - s.box.max.z)) - r;
      if (m < gap) (gap = m), (by = `trunk ${t.id} at ${at(x, z)} and ${s.tag} ${s.id} at ${at(a, b)}`);
      // (a gap another piece stands in is none: the stones between the trunks by the fence)
      const [ex, ez] = s.shape === 'cylinder' ? [a, b] : [Math.max(s.box.min.x, Math.min(x, s.box.max.x)), Math.max(s.box.min.z, Math.min(z, s.box.max.z))], far = Math.hypot(ex - x, ez - z) || 1, px = x + ((ex - x) / far) * (r + m / 2), pz = z + ((ez - z) / far) * (r + m / 2);
      const shut = near.some((o) => o !== s && o !== t && (o.shape === 'cylinder' ? Math.hypot(mid(o)[0] - px, mid(o)[1] - pz) < (o.box.max.x - o.box.min.x) / 2 : px > o.box.min.x && px < o.box.max.x && pz > o.box.min.z && pz < o.box.max.z));
      if (m > 0 && m < 0.8 && !shut) faults.push(`a gap of ${m.toFixed(2)} m: trunk ${t.id} at ${at(x, z)} and ${s.tag} ${s.id}`);
    }
    console.log(`HIDDEN seed ${seed}: ${trunks.length} trunks round it, the narrowest gap ${gap.toFixed(2)} m, ${by}`);
    expect([...new Set(faults)]).toEqual([]);
    const slow = [...way, ...[0, 2, 4, 6].flatMap((r) => Array.from({ length: 12 }, (_, k): P2 => [cx + Math.cos(k / 2) * r, cz + Math.sin(k / 2) * r]))].filter(([x, z]) => level.growths!.some((g) => growthDepth(level, g, x, z) > 0));
    expect(slow.map(([x, z]) => at(x, z))).toEqual([]);
    expect(growthReport(level).problems.filter((p) => p.startsWith('growth'))).toEqual([]);
  }, T);

  it('the white is seen whole as he steps in; his border holds his way, his post and his circle, and none of the maze’s path', () => {
    const eyes = way.filter(([, z]) => z < -69).map(([x, z]) => ({ x, y: h(x, z) + 1.6, z }));
    expect(eyes.length).toBeGreaterThan(0);
    for (const e of eyes) for (const up of [0.15, 1, 1.65]) expect(ph.lineOfSight(e, { ...white.pos, y: white.pos.y + up }), `${up} m up, from ${at(e.x, e.z)}`).toBe(true);
    const area = white.ambush!.pursueArea!, holds = (x: number, z: number) => area.some((b) => x >= b.min.x && x <= b.max.x && z >= b.min.z && z <= b.max.z);
    // (his way: the runner's from just before the camp's opening to the path's mouth, which is not drawn, and the path)
    const named = ['sakura-hidden-out', 'sakura-hidden'].map((id) => level.paths!.filter((p) => p.id === id)), line = named.flatMap((q) => q[0].points), out: string[] = [];
    expect(named.map((q) => q.length)).toEqual([1, 1]);
    expect([named[0][0].width, named[1][0].width]).toEqual([0, H.width]);
    expect(white.ambush).toMatchObject({ pursue: true, pursuePath: ['sakura-hidden-out', 'sakura-hidden'] });
    for (let i = 1; i < line.length; i++) for (let k = 0; k <= 10; k++) { const x = line[i - 1].x + ((line[i].x - line[i - 1].x) * k) / 10, z = line[i - 1].z + ((line[i].z - line[i - 1].z) * k) / 10; if (!holds(x, z)) out.push(at(x, z)); }
    expect(out, 'his way').toEqual([]);
    expect(holds(white.pos.x, white.pos.z) && holds(white.ambush!.at.x, white.ambush!.at.z)).toBe(true);
    for (let i = 1; i < area.length; i++) expect(Math.min(area[i - 1].max.x, area[i].max.x) - Math.max(area[i - 1].min.x, area[i].min.x), `boxes ${i} and ${i + 1} overlap`).toBeGreaterThanOrEqual(1);
    const trail = sakuraTrail(), least = area.flatMap((b) => { const q: number[] = []; for (let x = b.min.x; x <= b.max.x; x += 0.25) for (let z = b.min.z; z <= b.max.z; z += 0.25) q.push(lineD(trail, x, z)); return q; }).reduce((a, b) => Math.min(a, b));
    console.log(`HIDDEN seed ${seed}: his area comes to ${(least - S.width / 2).toFixed(1)} m from the edge of the maze's path`);
    expect(least - S.width / 2).toBeGreaterThan(1);
  }, T);

  it('the shuriken lies on its stone and can be taken from every side of it, once', () => {
    expect(findProblems(level)).toEqual([]);
    const events: string[] = [];
    let from = 0;
    for (let k = 0; k < 16; k++) {
      const a = (k * Math.PI) / 8, x = find.pos.x + Math.cos(a) * 0.75, z = find.pos.z + Math.sin(a) * 0.75, y = h(x, z), finds = new Finds(level.finds!, 3, 1), pos = { x, y, z };
      const he = { pos, alive: () => true, bounds: () => ({ min: { x: x - 0.35, y, z: z - 0.35 }, max: { x: x + 0.35, y: y + 1.7, z: z + 0.35 } }) };
      if (finds.step(he as never, ph, { emit: (name: string) => void events.push(name) } as never)) from++;
      expect(finds.step(he as never, ph, { emit: () => undefined } as never)).toBe(false);
    }
    expect(from).toBe(16);
    expect(events.filter((e) => e === 'findTaken')).toHaveLength(16);
  }, T);

  it.runIf(holds('screen', seed))('from the maze’s path, the camp and the tower neither the white nor the find can be seen', () => {
    // (drawn: a wall cherry's blossom from 1.4 m over its foot, a trail cherry's from 3.7 m, to 7 m, 2.6 m round, times its scale, and sprays at the foot of both, 1.2 m to either side along the row, to
    //  0.9 m up: sakura.ts; a shrub 0.55 m high and 0.26 m round, times its scale, and none at all within 1.8 x its scale of a worn path's edge: grove.ts)
    const trail = sakuraTrail(), drawn = (d: Level['decor'][number]) => Math.min(lineD(trail, d.pos.x, d.pos.z) - S.width / 2, lineD(way, d.pos.x, d.pos.z) - H.width / 2) > 1.8 * d.scale;
    const bodies = level.decor.filter((d) => Math.hypot(d.pos.x - cx, d.pos.z - cz) < 34 && (d.kind === 'blossom' || (d.tag === 'shrub' && drawn(d)))).flatMap((d) => (d.kind === 'blossom'
      ? [...[-1.2, 1.2].map((m) => ({ x: d.pos.x + m * d.scale * Math.cos(d.yaw ?? 0), z: d.pos.z - m * d.scale * Math.sin(d.yaw ?? 0), r: d.scale, y0: d.pos.y, y1: d.pos.y + 0.9 * d.scale })), { x: d.pos.x, z: d.pos.z, r: 2.6 * d.scale, y0: d.pos.y + (d.tag === 'sakura-trail' ? 3.7 : 1.4), y1: d.pos.y + 7 * d.scale }] : [{ x: d.pos.x, z: d.pos.z, r: 0.26 * d.scale, y0: d.pos.y, y1: d.pos.y + 0.55 * d.scale }]));
    const roof = level.solids.filter((s) => s.tag === 'camp-watch-roof').map((s) => s.box), t = S.watch.tower, up = roof[0].max.y, seen: string[] = [], low: string[] = [], thin = new Map<string, number>();
    const from: [string, number, number, number][] = [];
    // (the camp is the valley's floor: on seeds 5 and 11 its northern edge is already the rock, and the shelf on top of it, y 21, is no place of the camp's)
    for (let x = 48.5; x < 64; x += 1.5) for (let z = -76; z < -63; z += 1.5) if (h(x, z) < H.wood.foot && !level.solids.some((s) => s.tag?.startsWith('camp-watch') && x > s.box.min.x && x < s.box.max.x && z > s.box.min.z && z < s.box.max.z)) from.push(['the camp', x, h(x, z) + 1.6, z], ['the camp, his camera', x, h(x, z) + 2.6, z]);
    // (and along the inside of the camp's fence, 0.8 m from it, as near as 2.5 m to the clearing)
    let along = 0;
    for (const s of level.solids) {
      const [x, z] = mid(s);
      if (s.tag !== 'camp-watch-palisade' || z > -77 || x > 53) continue;
      const [a, b] = trail.reduce((p, q) => (Math.hypot(q[0] - x, q[1] - z) < Math.hypot(p[0] - x, p[1] - z) ? q : p)), l = Math.hypot(x - a, z - b), px = x + ((x - a) / l) * 0.8, pz = z + ((z - b) / l) * 0.8;
      if (Math.hypot(px - cx, pz - cz) > cr + 2.5) { along++; from.push(['the fence’s inside', px, h(px, pz) + 1.6, pz], ['the fence’s inside, his camera', px, h(px, pz) + 2.6, pz]); }
    }
    expect(along).toBeGreaterThan(5);
    for (let x = t.x0 + 0.4; x < t.x1; x += 1.1) for (let z = t.z0 + 0.4; z < t.z1; z += 1.1) from.push(['the tower’s floor', x, up - S.watch.roof.top + 1.6, z], ['the tower’s roof', x, up + 1.6, z], ['the tower’s roof, his camera', x, up + 2.8, z]);
    for (const [x, z] of sakuraTrail()) if (z > -112 && Math.hypot(x - cx, z - cz) < 34) from.push(['the maze’s path', x, h(x, z) + 1.6, z], ['the maze’s path, his camera', x, h(x, z) + 2.8, z]);
    // (THIS ROW TAKES A CROWN FOR SOLID, and it is not: seen from above there are gaps between the blossoms, and on 23 December the white stood in plain view over the fence while this row was green.
    //  What decides is the count of drawn pixels, sakuraHiddenSight.mjs; this one only keeps the wood from being thinned by accident. From his own eyes, on foot, the lines to the two low places run
    //  under the crowns and over the shrubs through the path's mouth)
    for (const [name, x, y, z] of from) for (const [what, to, foot] of [['the white’s knees', { ...white.pos, y: white.pos.y + 0.4 }, true], ['the white', { ...white.pos, y: white.pos.y + 1.6 }, false], ['the find', { ...find.pos, y: find.pos.y + 0.2 }, true]] as const) {
      if (!ph.lineOfSight({ x, y, z }, to)) continue;
      const d = Math.hypot(to.x - x, to.y - y, to.z - z), n = Math.ceil(d / 0.1);
      let wood = 0;
      for (let k = 0; k < n; k++) { const s = (k + 0.5) / n, px = x + (to.x - x) * s, py = y + (to.y - y) * s, pz = z + (to.z - z) * s; if (bodies.some((b) => py > b.y0 && py < b.y1 && Math.hypot(px - b.x, pz - b.z) < b.r)) wood += d / n; }
      thin.set(name, Math.min(thin.get(name) ?? Infinity, wood));
      if (wood < 1) (foot && (name === 'the camp' || name === 'the fence’s inside') ? low : seen).push(`${what} from ${name} ${at(x, z)}: ${wood.toFixed(1)} m of wood between`);
    }
    console.log(`HIDDEN seed ${seed}: the thinnest wood ${[...thin].map(([k, v]) => `${k} ${v.toFixed(1)} m`).join(', ')}; under 1 m ${seen.length} of ${from.length * 3} lines${seen.length ? `: ${seen.slice(0, 5).join(' | ')}` : ''}; low ones from his eyes ${low.length}${low.length ? `: ${low.slice(0, 4).join(' | ')}` : ''}`);
    expect(from.length).toBeGreaterThan(100);
    expect(seen).toEqual([]);
    expect(low.length, low.join(' | ')).toBeLessThanOrEqual(14);
  }, T);
});
