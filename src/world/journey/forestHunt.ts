// THE HUNTERS' FOREST (the user: "build it as drawn", 2026-12-21; the lead's fd85add8): the bamboo forest between the great
// stair's top and the village, rebuilt as PATHS THROUGH BENDING BAMBOO, hunted by dispersed white assassins who hear him.
// ONE post-stretch job of leg 4, in NEW coordinates, on the stretched ground and the terrain coder's forest ground (the spur,
// the east wall, the tarn): it REPLACES what the old forest loop built inside the forest's floor — never renumbering anything
// else of the journey (every record it removes keeps its id, unused; every record it adds takes a fresh id after the last).
//  - RETIRED (inside the floor's outline): the snow road's forest pieces, the palisade, the road torii, the stepping stones,
//    the rocks standing more than 2 m over their ground, every bamboo decor (World Art's renderer scatters the canes itself
//    from the hunt's record, 1.0 per m²), the road's lanterns, every thicket zone; F1–F5's 15 phantoms (their ids re-posted
//    as 15 of the hunters); the main river's leg-3 ford stones the spur now stands on (the terrain coder's list).
//  - BUILT: the trails (`Level.paths`, `forest-trail-*`, the lit way `main`), lanterns (lit at the way's true exits, dark at
//    the wrong turns), the glade on the bench with checkpoint 16 moved there (id kept), D6's slit (two rock boxes in the
//    spur's notch), the shrine stone at D7 and the fallen lantern at D8, ink caches at D1 and D7, the 48 hunters (45 lone on
//    the drawn hex + the nest of three at D8; each facing the entry, a `hunter-hide` thicket 3 m behind it), and the HUNT
//    (`Level.hunts`): the floor's outline, the trails, the clearings with their cane islands, the glade.
//  - THE POSTS' RULES (the lead's, for lone hunters): ≥ 4 m from a drop over 2 m, ≥ 10 m from the run gap's pit, ≥ 4 m from
//    water, ≥ 12 m from the stair's top, ≥ 15 m from the glade's edge and the Village shrine; a post that breaks one moves to
//    the nearest lawful point within 3 m, else it is OMITTED and recorded (`checks.huntOmitted`), never thrown.
import { MAX_WALK_SLOPE_DEG, type Decor, type EnemySpawn, type Level, type Pickup, type Solid, type Zone } from '../../core/contract';
import { box3, yawOf } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Heightfield } from '../../core/terrain';
import type { PostStretchJob } from '../ascent/journey';
import { FOREST_GROUND, FOREST_GROUND_OF, forestFloorOutline } from '../forestGround';
import { dropWithin } from './forestLoop';
import { FOREST_DESIGN } from './forestHunt.design';
import type { LegStructures } from './types';

export const FOREST_HUNT = {
  /** the hunt's id (`Level.hunts`, `ambush.hunt`) */
  id: 1,
  /** the forest's own new ids start here (the hunters not re-posting a forest phantom's id) */
  newIds: 2400,
  /** F1–F5's phantoms: their ids re-posted on the nearest new posts (the lead: nothing retired) */
  oldIds: [2200, 2201, 2202, 2203, 2204, 2205, 2206, 2207, 2208, 2310, 2311, 2312, 2313, 2314, 2315],
  /** the hunters' groups: one per lone hunter, one for the nest, from here */
  groups: 400,
  /** "on a trail": within this of a trail's centre line (the design's measures) */
  trailHalf: 2.5,
  trailWidth: 3.5,
  /** the posts' rules (the lead, for lone hunters) */
  post: { drop: 2, dropReach: 4, pit: 10, water: 4, stairTop: 12, gladeEdge: 15, shrine: 15, slope: 35, search: 3 },
  /** a hunter's reach up from the ground it arrives on (the phantom's HUNT_REACH_UP): a rock top above it is retired */
  reachUp: 2.0,
  /** a hunter's hide: a thicket this far behind it, this wide */
  hide: { behind: 3, size: 5 },
  /** the old road's forest pieces (retired: the trails replace them) */
  roadIds: /^snow-road/,
  by: "the hunters' forest",
} as const;

/** on by default: off, the forest loop as built stands (the stretch only) */
export const FOREST_HUNT_ON = { on: true };

/** what the forest built and removed, per seed (for the statement and the tests) */
export const FOREST_HUNT_OF = new WeakMap<Level, ForestHuntRecord>();
export interface ForestHuntRecord {
  /** the hunt's bounds (`Level.hunts[0].bounds`: past every standable / wadeable cell, ≥ 3 m into rock or deep water) */
  bounds: { x: number; z: number }[];
  /** the walker's floor's outline (2 m): where the posts, trails, glade and hides stand and what the forest retires */
  floor: { x: number; z: number }[];
  /** `buried`: bamboo OUTSIDE the bounds (within 45 m) whose base the post-stretch ground edit buried (the west foot's
   *  face, the ridge): counted in `decor` / `bamboo` too */
  /** `highRocks`: rocks inside the hunt's bounds retired because their top is out of the hunter's reach (the hunt's tops rule) */
  removed: { enemies: number[]; solids: number[]; decor: number; bamboo: number; buried: number; highRocks: number[]; zones: number[]; paths: string[] };
  hunters: { id: number; group: number; kind: 'lone' | 'nest'; x: number; z: number; moved: number; hide: number }[];
  omitted: { x: number; z: number; why: string }[];
  /** the ids of omitted posts, retired on this seed only */
  retiredIds: number[];
  trails: string[];
}

const S0 = FOREST_DESIGN.nodes.find((n) => n.id === 'S0')!;
const GLADE = FOREST_DESIGN.nodes.find((n) => n.kind === 'glade')!;

export const forestHuntAfterStretch: PostStretchJob = (level, parts, stretch) => {
  if (!FOREST_HUNT_ON.on || !stretch?.cuts.length) return;
  const F = FOREST_HUNT;
  const leg4 = (parts.legs as LegStructures[]).find((l) => l?.leg === 4);
  if (!leg4) return;
  const hf = new Heightfield(level.terrain);
  const th = (x: number, z: number) => hf.height(x, z);
  const replacedPath = (id: string, how?: 'removed' | 'added') => (stretch.replaced ??= []).push({ kind: 'path', id, by: F.by, ...(how === 'removed' ? { removed: true } : how === 'added' ? { added: true } : {}) });
  const replaced = (kind: 'enemy' | 'zone' | 'decor' | 'solid' | 'checkpoint', id: number, how?: 'removed' | 'added') =>
    (stretch.replaced ??= []).push({ kind, id, by: F.by, ...(how === 'removed' ? { removed: true } : how === 'added' ? { added: true } : {}) });

  // (1) THE FLOOR: a flood of walkable, dry ground from the stair's top (2 m cells), its outline the terrain coder's
  const water0 = new PhysicsWorld({ terrain: level.terrain, solids: [], zones: [], rivers: [...level.rivers] } as unknown as Level);
  // (the bounds: a walker's floor, the shallow water he wades counted in — the tarn, the brook: the movement coder's rows)
  const reached = floodFrom(hf, water0, S0.x, S0.z, { wade: 0.8 });
  // (`bounds` here is the walker's FLOOR — the posts, the trails, the glade, the hides and what is retired are placed on it;
  // the HUNT's bounds (`Level.hunts[0].bounds`) run past every place a body can stand or wade between the open north and
  // south edges, ≥ 3 m into the rock or the deep water: `huntBoundsOf` — the lead's ruling)
  const bounds = forestFloorOutline(level, reached).polygon.map((p) => ({ x: p.x, z: p.z }));
  const inside = (x: number, z: number) => inPolygon(bounds, x, z);
  const huntBounds = huntBoundsOf(huntReach(level));
  const cx = (b: { min: { x: number }; max: { x: number } }) => (b.min.x + b.max.x) / 2;
  const cz = (b: { min: { z: number }; max: { z: number } }) => (b.min.z + b.max.z) / 2;

  // (2) RETIRE what the old loop built on the floor
  const rec: ForestHuntRecord = { bounds: huntBounds, floor: bounds, removed: { enemies: [], solids: [], decor: 0, bamboo: 0, buried: 0, highRocks: [], zones: [], paths: [] }, hunters: [], omitted: [], retiredIds: [], trails: [] };
  const oldIds = new Set<number>(F.oldIds);
  const old = level.spawns.enemies.filter((e) => oldIds.has(e.id));
  // (the hunters take the forest phantoms' place in the enemy list: every other enemy keeps its index)
  const at0 = level.spawns.enemies.findIndex((e) => oldIds.has(e.id));
  level.spawns.enemies = level.spawns.enemies.filter((e) => !oldIds.has(e.id));
  const insertAt = at0 < 0 ? level.spawns.enemies.length : at0;
  const hunterRecords: EnemySpawn[] = [];
  // (F1–F5 leave the leg's record — its squads and their fight grounds — with the forest phantoms they were)
  const F15 = /^F[1-5]$/;
  for (const st of [leg4, ...(leg4.late ?? []).map((l) => l.structures)]) {
    st.squads = st.squads.filter((q) => !F15.test(q.key ?? ''));
    st.checks.fights = st.checks.fights.filter((f) => !F15.test(f.key));
  }
  const ringTop = (b: Solid['box']) => {
    let hi = -Infinity;
    for (let x = b.min.x - 1; x <= b.max.x + 1 + 1e-9; x += 0.5)
      for (let z = b.min.z - 1; z <= b.max.z + 1 + 1e-9; z += 0.5) if (x < b.min.x || x > b.max.x || z < b.min.z || z > b.max.z) hi = Math.max(hi, th(x, z));
    return hi;
  };
  // a box within the trails' tread (half its width + 0.25 m) of any trail's centre line
  const onTread = (b: Solid['box']) => {
    const r = F.trailWidth / 2 + 0.25;
    for (const t of FOREST_DESIGN.trails)
      for (let i = 0; i + 1 < t.pts.length; i++) {
        const [ax, az] = t.pts[i];
        const [bx, bz] = t.pts[i + 1];
        const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.5));
        for (let k = 0; k <= n; k++) {
          const x = ax + ((bx - ax) * k) / n;
          const z = az + ((bz - az) * k) / n;
          if (Math.hypot(Math.max(0, b.min.x - x, x - b.max.x), Math.max(0, b.min.z - z, z - b.max.z)) <= r) return true;
        }
      }
    return false;
  };
  const inHuntB = (x: number, z: number) => inPolygon(huntBounds, x, z);
  const footLow = (b: Solid['box']) =>
    Math.min(...[[cx(b), cz(b)], [b.min.x, b.min.z], [b.max.x, b.min.z], [b.min.x, b.max.z], [b.max.x, b.max.z]].map(([x, z]) => th(x, z)));
  const highRock = new Set<number>();
  const retireSolid = (s: Solid) => {
    if (inside(cx(s.box), cz(s.box)) && ['forest-palisade', 'torii-post', 'stepping-stone'].includes(s.tag ?? '')) return true;
    // (a rock standing more than 2 m over the highest ground in the 1 m ring round it: a top the hunt has no answer to)
    if (inside(cx(s.box), cz(s.box)) && s.tag === 'rock' && s.box.max.y - ringTop(s.box) > 2) return true;
    // (a rock inside the HUNT's bounds whose top the hunt cannot arrive for — the lead's ruling: the hunt's predicate is the
    // authority; its tops rule: the top more than the hunter's reach (2.0 m) over the LOWEST terrain at its footprint's centre
    // and corners — seed 10's #1446 / #1520 / #1441 / #1547, which the 1 m ring's highest ground had passed)
    if (s.tag === 'rock' && inHuntB(cx(s.box), cz(s.box)) && s.box.max.y - footLow(s.box) > F.reachUp) return (highRock.add(s.id), true);
    // (a rock a trail's tread runs over: the trails are walked, nothing stands on them)
    if (s.tag === 'rock' && inside(cx(s.box), cz(s.box)) && onTread(s.box)) return true;
    // (the main river's ford stones under the spur — the terrain coder's list; a ford north of the spur's tip stays)
    if ((s.tag === 'stepping-stone' || s.tag === 'stream-stone') && cx(s.box) > 54 && cx(s.box) < 86 && cz(s.box) > 540 && cz(s.box) < 680) return true;
    return false;
  };
  for (const s of level.solids.filter(retireSolid)) {
    rec.removed.solids.push(s.id);
    replaced('solid', s.id, 'removed');
  }
  rec.removed.highRocks = [...highRock];
  level.solids = level.solids.filter((s) => !retireSolid(s));
  // (and bamboo just OUTSIDE the bounds that the post-stretch ground edit buried — the west foot's face rises over the old
  // loop's shelf groves: a stem whose base lies more than 2 cm under the final ground within 45 m of the bounds)
  const nearBounds = (x: number, z: number) => {
    let d = Infinity;
    for (let i = 0; i < bounds.length; i++) {
      const a = bounds[i];
      const b = bounds[(i + 1) % bounds.length];
      const L2 = (b.x - a.x) ** 2 + (b.z - a.z) ** 2 || 1;
      const t = Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (z - a.z) * (b.z - a.z)) / L2));
      d = Math.min(d, Math.hypot(x - (a.x + (b.x - a.x) * t), z - (a.z + (b.z - a.z) * t)));
    }
    return d <= 45;
  };
  const buried = (d: Decor) => d.kind === 'bamboo' && !inside(d.pos.x, d.pos.z) && d.pos.y < th(d.pos.x, d.pos.z) - 0.02 && nearBounds(d.pos.x, d.pos.z);
  // (bamboo decor inside the HUNT's bounds goes — World Art's canes scatter there (the lead's canes ruling); the torii and the
  // road's lanterns by the walker's floor, as before)
  const inHunt = (x: number, z: number) => inPolygon(huntBounds, x, z);
  const retireDecor = (d: Decor) =>
    (d.kind === 'bamboo' && inHunt(d.pos.x, d.pos.z)) ||
    (inside(d.pos.x, d.pos.z) && (d.kind === 'torii' || (d.kind === 'stoneLantern' && d.tag === 'snow-road'))) ||
    buried(d);
  for (const d of level.decor.filter(retireDecor)) {
    rec.removed.decor++;
    if (d.kind === 'bamboo') rec.removed.bamboo++;
    if (buried(d)) rec.removed.buried++;
    replaced('decor', d.id, 'removed');
  }
  level.decor = level.decor.filter((d) => !retireDecor(d));
  const retireZone = (z: Zone) => z.kind === 'thicket' && inside(cx(z.box), cz(z.box));
  for (const z of level.zones.filter(retireZone)) {
    rec.removed.zones.push(z.id);
    replaced('zone', z.id, 'removed');
  }
  level.zones = level.zones.filter((z) => !retireZone(z));
  // (a road piece wholly on the floor goes; one that runs on beyond it — up the great stair from the Hollow Ronin's exit, or on
  // into the village — is trimmed below, never dropped: the stair's road is the way to the forest)
  const roadGone = (level.paths ?? []).filter((p) => p.leg === 4 && F.roadIds.test(p.id) && p.points.every((q) => inside(q.x, q.z)));
  rec.removed.paths = roadGone.map((p) => p.id);
  for (const p of roadGone) replacedPath(p.id, 'removed');
  level.paths = (level.paths ?? []).filter((p) => !roadGone.includes(p));
  // a leg-4 road that runs on through the floor (the village road from the old bridge): trimmed to its points beyond the
  // floor, from the exit nearest its first one (the trails are the forest's ways)
  const exits = FOREST_DESIGN.nodes.filter((n) => n.kind === 'exit');
  for (const p of level.paths ?? []) {
    if (p.leg !== 4 || p.id.startsWith('brook-bridge') || !p.points.some((q) => inside(q.x, q.z)) || p.points.every((q) => inside(q.x, q.z))) continue;
    const out = p.points.filter((q) => !inside(q.x, q.z));
    // (south of the floor: the stair's road, kept up to the forest's entry S0; north of it: from the exit nearest its first
    // point on into the village)
    const southPts = out.filter((q) => q.z < S0.z + 2);
    if (southPts.length) p.points = [...southPts, { x: S0.x, y: th(S0.x, S0.z), z: S0.z }];
    else {
      const x = exits.reduce((b, n) => (Math.hypot(n.x - out[0].x, n.z - out[0].z) < Math.hypot(b.x - out[0].x, b.z - out[0].z) ? n : b), exits[0]);
      p.points = [{ x: x.x, y: th(x.x, x.z), z: x.z }, ...out];
    }
    rec.removed.paths.push(`${p.id} (trimmed to the floor's edge)`);
    replacedPath(p.id);
  }

  // (3) BUILT: the forest's own records, each with a fresh id after the last of its kind
  const next = (xs: { id: number }[]) => {
    let n = Math.max(0, ...xs.map((q) => q.id)) + 1;
    return () => n++;
  };
  const solidId = next(level.solids);
  const decorId = next(level.decor);
  const zoneId = next(level.zones);
  const pickupId = next(level.pickups ?? []);
  const phys = new PhysicsWorld(level);
  const feetY = (x: number, z: number) => Math.round(phys.groundHeight(x, z, th(x, z) + 3).y * 1000) / 1000;
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  const addDecor = (d: Decor) => (level.decor.push(d), replaced('decor', d.id, 'added'));
  const addSolid = (q: Solid) => (level.solids.push(q), replaced('solid', q.id, 'added'));
  const addZone = (q: Zone) => (level.zones.push(q), replaced('zone', q.id, 'added'));

  // the trails — densified to 1 m where the ground under them is steeper than 40° (on a seed whose scattered ground does
  // so: seed 3's J6 → J7, the movement coder's row), each such point moved sideways (≤ 3 m) to the nearest gentler ground
  const walkable = (pts: readonly (readonly [number, number])[]): [number, number][] => {
    const gentle = (x: number, z: number) => hf.slopeDeg(x, z) <= 40;
    const steepOn = (ax: number, az: number, bx: number, bz: number) => {
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.25));
      for (let k = 0; k <= n; k++) if (!gentle(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n)) return true;
      return false;
    };
    // (an intermediate design point on steep ground is only the trail's shape: drop it, so the way round runs between gentle
    // points)
    pts = pts.filter((p, i) => i === 0 || i === pts.length - 1 || gentle(p[0], p[1]));
    const out: [number, number][] = [[pts[0][0], pts[0][1]]];
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, az] = pts[i];
      const [bx, bz] = pts[i + 1];
      if (!steepOn(ax, az, bx, bz)) {
        out.push([bx, bz]);
        continue;
      }
      // (the shortest way round over gentle ground: A* on 0.5 m cells within 12 m of the segment, then string-pulled to
      // as few points as stay on gentle ground; a seed whose ground leaves no way keeps the segment and the graph test
      // names it)
      const way = gentleWay(ax, az, bx, bz);
      if (way) for (const q of way) out.push([r3(q[0]), r3(q[1])]);
      else out.push([bx, bz]);
    }
    return out;

    function gentleWay(ax: number, az: number, bx: number, bz: number): [number, number][] | null {
      const S = 0.5;
      const PAD = 12;
      const x0 = Math.min(ax, bx) - PAD;
      const z0 = Math.min(az, bz) - PAD;
      const C = Math.ceil((Math.max(ax, bx) + PAD - x0) / S) + 1;
      const R = Math.ceil((Math.max(az, bz) + PAD - z0) / S) + 1;
      const L = Math.hypot(bx - ax, bz - az) || 1;
      const segD = (x: number, z: number) => {
        const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / (L * L)));
        return Math.hypot(x - (ax + (bx - ax) * t), z - (az + (bz - az) * t));
      };
      const cx = (c: number) => x0 + c * S;
      const cz = (r: number) => z0 + r * S;
      const ok = new Uint8Array(C * R);
      for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) ok[r * C + c] = segD(cx(c), cz(r)) <= PAD && gentle(cx(c), cz(r)) ? 1 : 0;
      const cell = (x: number, z: number) => Math.round((z - z0) / S) * C + Math.round((x - x0) / S);
      const s = cell(ax, az);
      const g = cell(bx, bz);
      ok[s] = 1;
      ok[g] = 1;
      const dist = new Float64Array(C * R).fill(Infinity);
      const prev = new Int32Array(C * R).fill(-1);
      const done = new Uint8Array(C * R);
      const h = (i: number) => Math.hypot(cx(i % C) - bx, cz(Math.floor(i / C)) - bz);
      const open: { i: number; f: number }[] = [{ i: s, f: h(s) }];
      dist[s] = 0;
      while (open.length) {
        let m = 0;
        for (let k = 1; k < open.length; k++) if (open[k].f < open[m].f) m = k;
        const { i } = open[m];
        open[m] = open[open.length - 1];
        open.pop();
        if (done[i]) continue;
        done[i] = 1;
        if (i === g) break;
        const c = i % C;
        const r = Math.floor(i / C);
        for (let dr = -1; dr <= 1; dr++)
          for (let dc = -1; dc <= 1; dc++) {
            if (!dr && !dc) continue;
            const nc = c + dc;
            const nr = r + dr;
            if (nc < 0 || nr < 0 || nc >= C || nr >= R) continue;
            const j = nr * C + nc;
            if (!ok[j] || done[j]) continue;
            if (dr && dc && !(ok[r * C + nc] && ok[nr * C + c])) continue;
            const nd = dist[i] + S * Math.hypot(dr, dc);
            if (nd < dist[j]) (dist[j] = nd, prev[j] = i, open.push({ i: j, f: nd + h(j) }));
          }
      }
      if (!done[g]) return null;
      const cells: [number, number][] = [];
      for (let i = g; i !== -1; i = prev[i]) cells.push([cx(i % C), cz(Math.floor(i / C))]);
      cells.reverse();
      cells[0] = [ax, az];
      cells[cells.length - 1] = [bx, bz];
      // string-pull: from each kept point, the farthest later cell reachable over gentle ground
      const kept: [number, number][] = [];
      let k = 0;
      while (k < cells.length - 1) {
        let j = cells.length - 1;
        while (j > k + 1 && steepOn(cells[k][0], cells[k][1], cells[j][0], cells[j][1])) j--;
        kept.push(cells[j]);
        k = j;
      }
      return kept;
    }
  };

  const lit = new Set<string>();
  for (const t of FOREST_DESIGN.trails) if (t.lit) lit.add(`${t.a}-${t.b}`);
  for (const t of FOREST_DESIGN.trails) {
    const id = `forest-trail-${t.a}-${t.b}`;
    const ends: string[] = [t.a, t.b];
    const bridge = ends.includes('BS') && ends.includes('BN');
    level.paths = [...(level.paths ?? []), { leg: 4, id, points: walkable(t.pts).map(([x, z]) => ({ x, y: feetY(x, z), z })), width: F.trailWidth, surface: bridge ? 'boards' : 'earth', ...(t.lit ? { main: true } : {}) }];
    rec.trails.push(id);
    replacedPath(id, 'added');
  }
  // the lanterns
  for (const l of FOREST_DESIGN.lanterns) addDecor({ leg: 4, id: decorId(), kind: 'stoneLantern', pos: { x: l.x, y: feetY(l.x, l.z), z: l.z }, yaw: 0, scale: 1, seed: Math.round(Math.abs(l.x * 131 + l.z * 17)) % 100_000, tag: l.lit ? 'forest-lantern-lit' : 'forest-lantern-dark' });
  // the glade's checkpoint (16, "the forest clearing": moved, id kept)
  const cp16 = level.checkpoints.find((c) => c.name === 'the forest clearing' && !c.shrine);
  if (cp16) {
    Object.assign(cp16.pos, { x: GLADE.x, y: feetY(GLADE.x, GLADE.z), z: GLADE.z });
    replaced('checkpoint', cp16.id);
  }
  // D6's slit: two rock boxes filling the spur's notch (z 672 … 676) but for 0.40 m at its middle; tops at the crest
  const D6 = { x0: 58, x1: 71, z0: 672, z1: 676, slit: 0.4 };
  let crest = 78.4;
  for (let x = D6.x0; x <= D6.x1; x += 1) for (const z of [D6.z0 - 1, D6.z1 + 1]) crest = Math.max(crest, th(x, z));
  let floor = Infinity;
  for (let x = D6.x0; x <= D6.x1; x += 0.5) for (let z = D6.z0; z <= D6.z1; z += 0.5) floor = Math.min(floor, th(x, z));
  const zm = (D6.z0 + D6.z1) / 2;
  const rock = (x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, tag: string): Solid => ({ leg: 4, id: solidId(), box: box3(x0, y0, z0, x1, y1, z1), material: 'rock', tag });
  addSolid(rock(D6.x0, D6.z0, D6.x1, zm - D6.slit / 2, floor - 1, r3(crest), 'spur-slit'));
  addSolid(rock(D6.x0, zm + D6.slit / 2, D6.x1, D6.z1, floor - 1, r3(crest), 'spur-slit'));
  // the shrine stone at D7, the fallen lantern at D8 (low tops: ≤ 0.8 m)
  const node = (id: string) => FOREST_DESIGN.nodes.find((n) => n.id === id)!;
  const D7 = node('D7');
  // (each past its trail's end, at the clearing's far side: the trail ends on open ground)
  const beyond = (id: string, d: number) => {
    const n = node(id);
    const t = FOREST_DESIGN.trails.find((q) => q.a === id || q.b === id)!;
    const pts = t.a === id ? [...t.pts].reverse() : t.pts;
    const [px, pz] = pts[pts.length - 2];
    const L = Math.hypot(n.x - px, n.z - pz) || 1;
    return { x: r3(n.x + ((n.x - px) / L) * d), z: r3(n.z + ((n.z - pz) / L) * d) };
  };
  const s7 = beyond('D7', 2.2);
  const s8 = beyond('D8', 2.2);
  const g7 = feetY(s7.x, s7.z);
  const g8 = feetY(s8.x, s8.z);
  addSolid(rock(s7.x - 0.5, s7.z - 0.5, s7.x + 0.5, s7.z + 0.5, g7 - 0.3, r3(g7 + 0.6), 'shrine-stone'));
  addSolid({ leg: 4, id: solidId(), box: box3(s8.x - 1.2, g8 - 0.2, s8.z - 0.4, s8.x + 1.2, r3(g8 + 0.8), s8.z + 0.4), material: 'stone', tag: 'fallen-lantern' });
  // the ink caches (D1, D7): one pip each
  for (const d of [node('D1'), D7]) (level.pickups ??= []).push({ leg: 4, id: pickupId(), pos: { x: d.x + 1.5, y: feetY(d.x + 1.5, d.z), z: d.z }, kind: 'pip' } as Pickup);

  // (4) THE HUNTERS
  const pitBoxes = level.solids.filter((s) => s.tag === 'runnable' && inside(cx(s.box), cz(s.box)));
  const pit = pitBoxes.length ? { x0: Math.min(...pitBoxes.map((s) => s.box.min.x)), x1: Math.max(...pitBoxes.map((s) => s.box.max.x)), z0: Math.min(...pitBoxes.map((s) => s.box.min.z)), z1: Math.max(...pitBoxes.map((s) => s.box.max.z)) } : null;
  const shrine = level.checkpoints.find((c) => c.shrine && /village/i.test(c.name ?? ''));
  const P = F.post;
  const wetNear = (x: number, z: number) => {
    if (water0.waterAt(x, z)) return true;
    for (let a = 0; a < 16; a++) for (const r of [2, P.water]) if (water0.waterAt(x + r * Math.cos((a * Math.PI) / 8), z + r * Math.sin((a * Math.PI) / 8))) return true;
    return false;
  };
  const why = (x: number, z: number): string | null => {
    if (!inside(x, z)) return 'outside the floor';
    if (hf.slopeDeg(x, z) > P.slope) return 'steep';
    if (Math.hypot(x - S0.x, z - S0.z) < P.stairTop) return "the stair's top";
    if (Math.hypot(x - GLADE.x, z - GLADE.z) < GLADE.r + P.gladeEdge) return 'the glade';
    if (shrine && Math.hypot(x - shrine.pos.x, z - shrine.pos.z) < P.shrine) return 'the Village shrine';
    if (pit && Math.hypot(Math.max(0, pit.x0 - x, x - pit.x1), Math.max(0, pit.z0 - z, z - pit.z1)) < P.pit) return "the run gap's pit";
    if (wetNear(x, z)) return 'water';
    if (dropWithin(hf, x, z, 0, P.dropReach, th(x, z)).drop > P.drop) return 'a drop';
    const y = th(x, z);
    if (level.solids.some((s) => x > s.box.min.x - 0.4 && x < s.box.max.x + 0.4 && z > s.box.min.z - 0.4 && z < s.box.max.z + 0.4 && s.box.max.y > y + 0.2 && s.box.min.y < y + 1.8)) return 'a solid';
    return null;
  };
  // plantable floor: inside the outline, off every trail (its `trailHalf`) and outside every clearing and the glade
  const halfT = F.trailHalf;
  const plantable = (x: number, z: number) => {
    if (!inside(x, z)) return false;
    for (const n of FOREST_DESIGN.nodes) if (Math.hypot(n.x - x, n.z - z) <= n.r) return false;
    for (const t of FOREST_DESIGN.trails)
      for (let i = 0; i + 1 < t.pts.length; i++) {
        const [ax, az] = t.pts[i];
        const [bx, bz] = t.pts[i + 1];
        const dx = bx - ax;
        const dz = bz - az;
        const u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
        if (Math.hypot(x - ax - u * dx, z - az - u * dz) <= halfT) return false;
      }
    return true;
  };
  const share = (cx0: number, cz0: number) => {
    let n = 0;
    let k = 0;
    for (let x = cx0 - F.hide.size / 2 + 0.25; x < cx0 + F.hide.size / 2; x += 0.5)
      for (let z = cz0 - F.hide.size / 2 + 0.25; z < cz0 + F.hide.size / 2; z += 0.5) (k++, plantable(x, z) && n++);
    return n / k;
  };
  const hideSpot = (px: number, pz: number) => {
    const back = Math.atan2(pz - S0.z, px - S0.x);
    let best = { x: px, z: pz, s: -1, off: Infinity };
    for (const r of [F.hide.behind, F.hide.behind + 1, F.hide.behind + 2])
      for (let a = 0; a < 16; a++) {
        const ang = back + (a * Math.PI) / 8;
        const x = px + r * Math.cos(ang);
        const z = pz + r * Math.sin(ang);
        const sh = Math.round(share(x, z) * 100) / 100;
        const off = Math.min(a, 16 - a) + (r - F.hide.behind) * 0.5;
        if (sh > best.s || (sh === best.s && off < best.off)) best = { x, z, s: sh, off };
      }
    return best;
  };
  const placed: { x: number; z: number; kind: 'lone' | 'nest'; group: number; moved: number; di: number }[] = [];
  for (const [di, p] of FOREST_DESIGN.posts.entries()) {
    let at: { x: number; z: number } | null = why(p.x, p.z) ? null : { x: p.x, z: p.z };
    if (!at) {
      let best: { x: number; z: number; d: number } | null = null;
      for (let dx = -P.search; dx <= P.search + 1e-9; dx += 0.5)
        for (let dz = -P.search; dz <= P.search + 1e-9; dz += 0.5) {
          const d = Math.hypot(dx, dz);
          if (d > P.search || (best && d >= best.d) || why(p.x + dx, p.z + dz)) continue;
          best = { x: p.x + dx, z: p.z + dz, d };
        }
      if (best) at = { x: best.x, z: best.z };
    }
    if (!at) {
      rec.omitted.push({ x: p.x, z: p.z, why: why(p.x, p.z) ?? '?' });
      continue;
    }
    placed.push({ ...at, kind: p.kind, group: p.group, moved: Math.hypot(at.x - p.x, at.z - p.z), di });
  }
  // ids and groups follow the DESIGN's posts, not the ones placed: the 15 forest phantoms' ids on the nearest design posts
  // (nearest pairs first), the rest from `newIds` in the design's order (z, then x); groups from `groups` in the design's
  // order. An omitted post's id and group are retired on that seed only: every other hunter keeps the same id and group
  // whatever a seed omits (a save's kills stay on the same hunters)
  const D = FOREST_DESIGN.posts;
  const pairs: { o: EnemySpawn; di: number; d: number }[] = [];
  D.forEach((p, di) => old.forEach((o) => pairs.push({ o, di, d: Math.hypot(o.pos.x - p.x, o.pos.z - p.z) })));
  pairs.sort((a, b) => a.d - b.d || a.o.id - b.o.id || a.di - b.di);
  const idOfD = new Map<number, number>();
  const usedOld = new Set<number>();
  for (const q of pairs) if (!idOfD.has(q.di) && !usedOld.has(q.o.id)) (idOfD.set(q.di, q.o.id), usedOld.add(q.o.id));
  let nid = F.newIds;
  D.map((p, di) => ({ p, di })).filter((q) => !idOfD.has(q.di)).sort((a, b) => a.p.z - b.p.z || a.p.x - b.p.x).forEach((q) => idOfD.set(q.di, nid++));
  const gOf = new Map<number, number>();
  let g = F.groups;
  for (const p of D) if (!gOf.has(p.group)) gOf.set(p.group, g++);
  const idOf = new Map<number, number>(placed.map((p, i) => [i, idOfD.get(p.di)!]));
  rec.retiredIds = D.map((_, di) => di).filter((di) => !placed.some((p) => p.di === di)).map((di) => idOfD.get(di)!);
  const rf = (v: number) => Math.round(v * 1000) / 1000;
  placed.forEach((p, i) => {
    const id = idOf.get(i)!;
    const y = feetY(p.x, p.z);
    const yaw = rf(yawOf({ x: S0.x - p.x, y: 0, z: S0.z - p.z }));
    const pos = { x: rf(p.x), y, z: rf(p.z) };
    hunterRecords.push({ leg: 4, id, kind: 'ninja', class: 'phantom', pos, yaw, groupId: gOf.get(p.group)!, ambush: { at: { ...pos }, radius: 4, hunt: F.id } });
    replaced('enemy', id, old.some((o) => o.id === id) ? undefined : 'added');
    rec.hunters.push({ id, group: gOf.get(p.group)!, kind: p.kind, x: pos.x, z: pos.z, moved: rf(p.moved), hide: 0 });
    // its hide: a thicket 3 … 5 m from it, where the most of its 5 × 5 m box is plantable floor (off every trail and every
    // clearing: World Art plants the canes there) — straight behind it (away from the entry) when that ties
    const { x: hx, z: hz, s: hideShare } = hideSpot(p.x, p.z);
    let lo = Infinity;
    let hi = -Infinity;
    for (let x = hx - F.hide.size / 2; x <= hx + F.hide.size / 2 + 1e-9; x += 0.5) for (let z = hz - F.hide.size / 2; z <= hz + F.hide.size / 2 + 1e-9; z += 0.5) (lo = Math.min(lo, th(x, z)), (hi = Math.max(hi, th(x, z))));
    rec.hunters[rec.hunters.length - 1].hide = hideShare;
    addZone({ leg: 4, id: zoneId(), kind: 'thicket', box: box3(rf(hx - F.hide.size / 2), rf(lo - 0.05), rf(hz - F.hide.size / 2), rf(hx + F.hide.size / 2), rf(hi + 3), rf(hz + F.hide.size / 2)), tag: 'hunter-hide' });
  });
  level.spawns.enemies.splice(insertAt, 0, ...hunterRecords);
  for (const o of old) if (!placed.some((p) => idOfD.get(p.di) === o.id)) replaced('enemy', o.id, 'removed');

  // (5) THE HUNT
  level.hunts = [
    ...(level.hunts ?? []).filter((h) => h.id !== F.id),
    {
      id: F.id,
      bounds: huntBounds,
      trails: rec.trails,
      trailHalf: F.trailHalf,
      clearings: FOREST_DESIGN.nodes.filter((n) => n.kind !== 'glade').map((n) => ({ pos: { x: n.x, y: feetY(n.x, n.z), z: n.z }, radius: n.r, ...('island' in n && n.island ? { island: n.island } : {}) })),
      glades: [{ pos: { x: GLADE.x, y: feetY(GLADE.x, GLADE.z), z: GLADE.z }, radius: GLADE.r }],
    },
  ];
  (leg4.checks as LegStructures['checks'] & { huntOmitted?: { x: number; z: number; why: string }[] }).huntOmitted = rec.omitted;
  FOREST_HUNT_OF.set(level, rec);
};

/** THE HUNT's REACH (the lead's ruling on the closed edges): every 0.5 m cell a body can stand on (terrain within the walk
 *  slope + 1°, the motor's hysteresis and lip margin) or wade (water ≤ 0.8 m), connected to the stair top's S0 without
 *  crossing the open edges (z 562 … 684, and the step round the spur's tip: `huntStep`), steps ≤ 1.4 m. The hunt's measures run on it (the walker's floor, the strip
 *  along the walls' feet counted) */
export const HUNT_REACH = { cell: 0.5, z0: 562, z1: 684, slope: MAX_WALK_SLOPE_DEG + 1, step: 1.4, wade: 0.8, x0: -130, x1: 130, margin: 4.5 };
/** THE OPEN NORTH EDGE's STEP ROUND THE SPUR's TIP (the lead's ruling (a)): north of the tip (z > `z`) and east of the spur's
 *  crest there (x > `x`) the ground opens straight onto the village bank — a player there has left the forest, as anywhere
 *  on the north edge. Null without the forest's ground (no spur record) */
export function huntStep(level: Level): { x: number; z: number } | null {
  const crest = FOREST_GROUND_OF.get(level)?.crest;
  if (!crest?.length) return null;
  const z = FOREST_GROUND.spur.z1;
  const at = crest.reduce((b, c) => (Math.abs(c.z - z) < Math.abs(b.z - z) ? c : b), crest[0]);
  return { x: at.x, z };
}
export function huntReach(level: Level): { has: (x: number, z: number) => boolean; cells: { x: number; z: number }[]; step: { x: number; z: number } | null } {
  const H = HUNT_REACH;
  const step = huntStep(level);
  const beyondStep = (x: number, z: number) => !!step && z > step.z && x > step.x;
  const hf = new Heightfield(level.terrain);
  const water = new PhysicsWorld({ terrain: level.terrain, solids: [], zones: [], rivers: [...level.rivers] } as unknown as Level);
  const C = Math.round((H.x1 - H.x0) / H.cell) + 1;
  const R = Math.round((H.z1 - H.z0) / H.cell) + 1;
  const X = (c: number) => H.x0 + c * H.cell;
  const Z = (r: number) => H.z0 + r * H.cell;
  const ok = new Int8Array(C * R).fill(-1);
  const okAt = (c: number, r: number) => {
    const k = r * C + c;
    if (ok[k] < 0) {
      const x = X(c);
      const z = Z(r);
      const w = water.waterAt(x, z);
      ok[k] = !beyondStep(x, z) && hf.slopeDeg(x, z) <= H.slope && (!w || w.depth <= H.wade) ? 1 : 0;
    }
    return ok[k] === 1;
  };
  const seen = new Uint8Array(C * R);
  const sc = Math.round((S0.x - H.x0) / H.cell);
  const sr = Math.round((Math.max(S0.z, H.z0) - H.z0) / H.cell);
  const q: number[] = [sr * C + sc];
  seen[sr * C + sc] = 1;
  while (q.length) {
    const k = q.pop()!;
    const c = k % C;
    const r = (k - c) / C;
    const h = hf.height(X(c), Z(r));
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nc = c + dc;
      const nr = r + dr;
      if (nc < 0 || nr < 0 || nc >= C || nr >= R) continue;
      const nk = nr * C + nc;
      if (seen[nk] || !okAt(nc, nr) || Math.abs(hf.height(X(nc), Z(nr)) - h) > H.step) continue;
      seen[nk] = 1;
      q.push(nk);
    }
  }
  const cells: { x: number; z: number }[] = [];
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (seen[r * C + c]) cells.push({ x: X(c), z: Z(r) });
  return {
    cells,
    step,
    has: (x, z) => {
      const c = Math.round((x - H.x0) / H.cell);
      const r = Math.round((z - H.z0) / H.cell);
      return c >= 0 && r >= 0 && c < C && r < R && !!seen[r * C + c];
    },
  };
}
/** THE HUNT's BOUNDS from its reach: row by row (2 m) from the open south edge (z 562) to the open north edge (684), each
 *  row's span the reach's widened by `margin` (a disc round every reached cell) — so on every closed edge the polygon runs
 *  ≥ 3 m into the rock or the deep water; the open edges stay on their lines */
export function huntBoundsOf(reach: { cells: { x: number; z: number }[]; step?: { x: number; z: number } | null }): { x: number; z: number }[] {
  const H = HUNT_REACH;
  const rows = Math.round((H.z1 - H.z0) / 2) + 1;
  const lo = new Array<number>(rows).fill(Infinity);
  const hi = new Array<number>(rows).fill(-Infinity);
  for (const p of reach.cells)
    for (let i = Math.max(0, Math.ceil((p.z - H.margin - H.z0) / 2)); i < rows && H.z0 + i * 2 <= p.z + H.margin; i++) {
      const dz = H.z0 + i * 2 - p.z;
      const half = Math.sqrt(Math.max(0, H.margin * H.margin - dz * dz));
      lo[i] = Math.min(lo[i], p.x - half);
      hi[i] = Math.max(hi[i], p.x + half);
    }
  const W: { x: number; z: number }[] = [];
  const E: { x: number; z: number }[] = [];
  for (let i = 0; i < rows; i++) {
    if (lo[i] === Infinity) continue;
    const z = H.z0 + i * 2;
    // (north of the spur's tip the east side is the open edge's step, on the crest's x)
    const east = reach.step && z > reach.step.z ? Math.min(Math.ceil(hi[i] * 2) / 2, reach.step.x) : Math.ceil(hi[i] * 2) / 2;
    W.push({ x: Math.floor(lo[i] * 2) / 2, z });
    E.push({ x: east, z });
  }
  const thin = (pts: { x: number; z: number }[]) => pts.filter((p, i) => i === 0 || i === pts.length - 1 || !(pts[i - 1].x === p.x && pts[i + 1].x === p.x));
  return [...thin(W), ...thin(E).reverse()];
}

/** a flood of walkable, dry 2 m cells from (x, z): a step to a neighbour within the walk slope and ≤ 1.2 m of rise */
/** `o`: the flood's reach — `slope` (deg) a cell may stand at, `step` (m) of rise between cells, `wade` (m) of water a cell may
 *  stand in (0: none). The defaults are a walker's; the hunt's BOUNDS take the real player's (the movement coder's rows: he
 *  stands 6–17 m beyond a walker's flood on the mountain's foot, and wades the tarn) */
export function floodFrom(hf: Heightfield, water: PhysicsWorld, x0: number, z0: number, o: { slope?: number; step?: number; wade?: number } = {}): (x: number, z: number) => boolean {
  const SLOPE = o.slope ?? MAX_WALK_SLOPE_DEG;
  const STEP = o.step ?? 1.2;
  const WADE = o.wade ?? 0;
  const X0 = -130;
  const Z0 = 520;
  const C = 110;
  const R = 110;
  const cell = (x: number, z: number) => [Math.round((x - X0) / 2), Math.round((z - Z0) / 2)] as const;
  const ok = (c: number, r: number) => {
    const x = X0 + c * 2;
    const z = Z0 + r * 2;
    if (!(c >= 0 && r >= 0 && c < C && r < R) || hf.slopeDeg(x, z) > SLOPE) return false;
    const w = water.waterAt(x, z);
    return !w || w.depth <= WADE;
  };
  const seen = new Uint8Array(C * R);
  const [sc, sr] = cell(x0, z0);
  const q: number[] = [sc + sr * C];
  seen[sc + sr * C] = 1;
  while (q.length) {
    const k = q.pop()!;
    const c = k % C;
    const r = (k - c) / C;
    const h = hf.height(X0 + c * 2, Z0 + r * 2);
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nc = c + dc;
      const nr = r + dr;
      const nk = nc + nr * C;
      if (nc < 0 || nr < 0 || nc >= C || nr >= R || seen[nk] || !ok(nc, nr)) continue;
      if (Math.abs(hf.height(X0 + nc * 2, Z0 + nr * 2) - h) > STEP) continue;
      seen[nk] = 1;
      q.push(nk);
    }
  }
  return (x: number, z: number) => {
    const [c, r] = cell(x, z);
    return c >= 0 && r >= 0 && c < C && r < R && !!seen[c + r * C];
  };
}

export function inPolygon(P: { x: number; z: number }[], x: number, z: number): boolean {
  let c = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) if (P[i].z > z !== P[j].z > z && x < ((P[j].x - P[i].x) * (z - P[i].z)) / (P[j].z - P[i].z) + P[i].x) c = !c;
  return c;
}
