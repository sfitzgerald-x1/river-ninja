// THE HUNTERS' FOREST (the user: "build it as drawn", 2026-12-21; the lead's fd85add8): the bamboo forest between the great
// stair's top and the village, rebuilt as PATHS THROUGH BENDING BAMBOO, hunted by dispersed white assassins who hear him.
// ONE post-stretch job of leg 4, in NEW coordinates, on the stretched ground and the terrain coder's valley (its two
// banks, the cliff at z 658, the climb): it REPLACES what the old forest loop built inside the forest's floor — never renumbering anything
// else of the journey (every record it removes keeps its id, unused; every record it adds takes a fresh id after the last).
//  - RETIRED (inside the floor's outline): the snow road's forest pieces, the palisade, the road torii, the stepping stones,
//    every solid rock (tag 'rock') centred in the hunt's bounds (`huntRock`: a player on one could rest where no hunter can
//    arrive; the small decor stones stay), every bamboo decor (World Art's renderer scatters the canes itself from the hunt's
//    record, 1.0 per m²), the road's lanterns, every thicket zone; F1–F5's 15 phantoms (their ids re-posted on the nearest
//    hunters, when there are hunters); the main river's leg-3 ford stones (he crosses on the bridges).
//  - BUILT from `FOREST_DESIGN`, every height read from the finished ground: the trails (`Level.paths`, `forest-trail-*`, the
//    lit way `main`), lanterns, the glade with checkpoint 16 moved there (id kept), the hunters (each facing the entry, a
//    `hunter-hide` thicket 3 m behind it), and the HUNT (`Level.hunts`): both banks below the cliff, short of the climb
//    (`climbEdge`), the trails, the clearings, the glade.
//  - THE POSTS' RULES (the lead's, for lone hunters): ≥ 4 m from a drop over 2 m, ≥ 10 m from the run gap's pit, ≥ 4 m from
//    water, ≥ 12 m from the stair's top, ≥ 15 m from the glade's edge and the Village shrine; a post that breaks one moves to
//    the nearest lawful point within 3 m, else it is OMITTED and recorded (`checks.huntOmitted`), never thrown.
import { MAX_WALK_SLOPE_DEG, type Decor, type EnemySpawn, type Level, type Solid, type Zone } from '../../core/contract';
import { box3, yawOf } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Heightfield } from '../../core/terrain';
import type { PostStretchJob } from '../ascent/journey';
import { dropWithin } from './forestLoop';
import { FOREST_DESIGN } from './forestHunt.design';
import { discsAlong, PATH_CLEAR_ON } from './pathClear';
import { smoothWay } from './smoothWay';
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
  post: { drop: 2, dropReach: 4, pit: 10, water: 4, stairTop: 12, gladeEdge: 15, shrine: 20, slope: 35, search: 3 },
  /** a hunter's hide: a thicket this far behind it, this wide */
  hide: { behind: 3, size: 5 },
  /** the thick bamboo on the gorge's east rim: a record of its own with no hunter in it (x, z) */
  rim: { id: 2, bounds: [[102, 696], [121, 696], [121, 748], [104, 748], [104, 714], [102, 711]] as readonly (readonly [number, number])[] },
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
  removed: { enemies: number[]; solids: number[]; decor: number; bamboo: number; buried: number; zones: number[]; paths: string[] };
  hunters: { id: number; group: number; kind: 'lone' | 'nest'; x: number; z: number; moved: number; hide: number }[];
  omitted: { x: number; z: number; why: string }[];
  /** the ids of omitted posts, retired on this seed only */
  retiredIds: number[];
  trails: string[];
}

const S0 = FOREST_DESIGN.nodes.find((n) => n.id === 'S0')!;
const GLADE = FOREST_DESIGN.nodes.find((n) => n.kind === 'glade')!;

// The empty maze already shipped. Even the fights built after its trails own their old spawn indices.
// Lay out the hunters with the maze, but append their spawns only once all those fights are in.
const pendingHunters = new WeakMap<Level, EnemySpawn[]>();
export const appendForestHunters: PostStretchJob = (level) => {
  const posts = pendingHunters.get(level);
  if (!posts) return;
  level.spawns.enemies.push(...posts);
  pendingHunters.delete(level);
};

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

  // (1) THE FLOOR: every place a body walks or wades to from the stair's top, on both banks and both levels (`huntReach`), and
  // its outline: where the posts, trails and hides stand and what the forest retires. The HUNT's bounds run `margin` past it
  // on every closed edge, into the rock or the deep water: `huntBoundsOf` — the lead's ruling
  const water0 = new PhysicsWorld({ terrain: level.terrain, solids: [], zones: [], rivers: [...level.rivers] } as unknown as Level);
  // THE HUNT ENDS AT THE CLIFF (the user: "no reason to keep the bamboo thick once clearing the gorge"): its bounds are the maze
  // below it (`huntReach`). What the old loop built is cleared on both levels all the same (`wide`), so nothing comes back above
  const wide = huntReach(level, true);
  const bounds = huntBoundsOf(wide, 0, true);
  const inside = (x: number, z: number) => inPolygon(bounds, x, z);
  const clearBounds = huntBoundsOf(wide, HUNT_REACH.margin, true);
  const reach = huntReach(level);
  const huntFloor = huntBoundsOf(reach, 0);
  const onFloor = (x: number, z: number) => inPolygon(huntFloor, x, z);
  const huntBounds = huntBoundsOf(reach);
  // The lookout overhangs the open cliff down to z 656.5: its walkable ledge belongs to the
  // upper valley, never to the hunt below. The reachable floor here ends before z 656.
  const edge = HUNT_REACH.z1;
  const cliff = huntBounds.findIndex((p, i) => p.z === edge && huntBounds[i + 1]?.z === edge && p.x <= 49.5 && huntBounds[i + 1].x >= 58);
  if (cliff >= 0) huntBounds.splice(cliff + 1, 0, { x: 49.5, z: edge }, { x: 49.5, z: 656 }, { x: 58, z: 656 }, { x: 58, z: edge });
  const cx = (b: { min: { x: number }; max: { x: number } }) => (b.min.x + b.max.x) / 2;
  const cz = (b: { min: { z: number }; max: { z: number } }) => (b.min.z + b.max.z) / 2;

  // (2) RETIRE what the old loop built on the floor
  const rec: ForestHuntRecord = { bounds: huntBounds, floor: huntFloor, removed: { enemies: [], solids: [], decor: 0, bamboo: 0, buried: 0, zones: [], paths: [] }, hunters: [], omitted: [], retiredIds: [], trails: [] };
  const oldIds = new Set<number>(F.oldIds);
  const old = level.spawns.enemies.filter((e) => oldIds.has(e.id));
  level.spawns.enemies = level.spawns.enemies.filter((e) => !oldIds.has(e.id));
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
  const retireSolid = (s: Solid) => {
    if (inside(cx(s.box), cz(s.box)) && ['forest-palisade', 'torii-post', 'stepping-stone'].includes(s.tag ?? '')) return true;
    // (a rock standing more than 2 m over the highest ground in the 1 m ring round it: a top the hunt has no answer to)
    if (inside(cx(s.box), cz(s.box)) && s.tag === 'rock' && s.box.max.y - ringTop(s.box) > 2) return true;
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
  const inHunt = (x: number, z: number) => inPolygon(clearBounds, x, z);
  // (and the stems beside the start, south of the bounds: from there both ways and both their lanterns are in view)
  const retireDecor = (d: Decor) =>
    (d.kind === 'bamboo' && Math.hypot(d.pos.x - S0.x, d.pos.z - S0.z) <= 11) ||
    (d.kind === 'bamboo' && inHunt(d.pos.x, d.pos.z)) ||
    // (and the old valley's stems on the walls round the hunt, z 530 to 658: from the lookout each stood alone far above the maze)
    (d.kind === 'bamboo' && (d.tag === 'slope' || d.tag === 'cane') && d.pos.y > 72 && d.pos.z > 530 && d.pos.z < 658) ||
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
  const decorId = next(level.decor);
  const zoneId = next(level.zones);
  const phys = new PhysicsWorld(level);
  const feetY = (x: number, z: number) => Math.round(phys.groundHeight(x, z, th(x, z) + 3).y * 1000) / 1000;
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  const addDecor = (d: Decor) => (level.decor.push(d), replaced('decor', d.id, 'added'));
  const addZone = (q: Zone) => (level.zones.push(q), replaced('zone', q.id, 'added'));

  // the trails — densified to 1 m where the ground under them is steeper than 40° (on a seed whose scattered ground does
  // so: seed 3's J6 → J7, the movement coder's row), each such point moved sideways (≤ 3 m) to the nearest gentler ground
  // (`limit`: the steepest ground it may cross, deg; `room`: m to each side as gentle — the side trails go round a bank the
  // lit way's rule would let them climb, and fall back to that rule where no such way is left)
  const walkable = (pts: readonly (readonly [number, number])[], limit = 40, room = 0): [number, number][] => {
    const soft = (x: number, z: number) => hf.slopeDeg(x, z) <= limit;
    const gentle = (x: number, z: number) => soft(x, z) && (!room || (soft(x + room, z) && soft(x - room, z) && soft(x, z + room) && soft(x, z - room)));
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
      else if (limit < 40) out.push(...walkable([[ax, az], [bx, bz]]).slice(1));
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

  // THE LINES (the user: "path could be a bit smoother here"): the lit way is ONE curve from the stair to the village, cut at
  // its nodes only afterwards, so no corner is left where two trails meet, and so is the second way from the start; a side trail runs from the way's own points. The
  // bridges stay straight. `at`: where each node's clearing lies on the curve
  const at = new Map<string, [number, number]>(FOREST_DESIGN.nodes.map((n) => [n.id, [n.x, n.z]]));
  const line = new Map<string, [number, number][]>();
  const r3p = (q: readonly [number, number]): [number, number] => [r3(q[0]), r3(q[1])];
  const drawn = (t: (typeof FOREST_DESIGN.trails)[number]) => (t.bridge ? t.pts : walkable(t.pts));
  for (const W of [FOREST_DESIGN.litWay, FOREST_DESIGN.secondWay] as readonly (readonly string[])[]) {
    const second = W === (FOREST_DESIGN.secondWay as readonly string[]);
    const decks = FOREST_DESIGN.trails.filter((t) => t.bridge && !t.gap).map((t) => t.pts);
    // (the planks and a step beyond them; past that the approach is free to bend)
    const onDeck = (x: number, z: number) =>
      decks.some(([[ax, az], [bx, bz]]) =>
        az === bz ? Math.abs(z - az) < 0.01 && x > Math.min(ax, bx) + 2 && x < Math.max(ax, bx) - 1 : Math.abs(x - ax) < 0.01 && z > Math.min(az, bz) + 1 && z < Math.max(az, bz) - 1);
    // (one part each side of the gorge: a curve's own ends never move, so each rim's stays on its rim)
    const parts: [number, number][][] = [[]];
    const legs = W.slice(1).map((b, i) => ({ a: W[i], b, t: FOREST_DESIGN.trails.find((q) => (q.a === W[i] && q.b === b) || (q.a === b && q.b === W[i]))! }));
    for (const { a, t } of legs) {
      const p = second && !t.bridge ? walkable(t.pts, 27, 1.5) : drawn(t);
      const q = t.a === a ? p : [...p].reverse();
      if (t.gap) parts.push([q[q.length - 1]]);
      else parts[parts.length - 1].push(...q.slice(parts[parts.length - 1].length ? 1 : 0));
    }
    // (the second way leaves the first at the start and ends on it, where its last node lies on the curve)
    if (second) (parts[0][0] = at.get(W[0])!), (parts[0][parts[0].length - 1] = at.get(W[W.length - 1])!);
    const curve = parts.flatMap((q) => smoothWay(q, { pin: onDeck })).map(r3p);
    let from = 0;
    for (const { b, t, a } of legs) {
      const n = FOREST_DESIGN.nodes.find((q) => q.id === b)!;
      let k = b === W[W.length - 1] ? curve.length - 1 : from + 1;
      if (b !== W[W.length - 1]) {
        // (the first pass by the node, not a later one: the way doubles back)
        const len = t.pts.reduce((s, q, i) => (i ? s + Math.hypot(q[0] - t.pts[i - 1][0], q[1] - t.pts[i - 1][1]) : 0), 0);
        for (let i = from + 1; i < Math.min(curve.length - 1, from + len + 8); i++) if (Math.hypot(curve[i][0] - n.x, curve[i][1] - n.z) < Math.hypot(curve[k][0] - n.x, curve[k][1] - n.z)) k = i;
      }
      const piece = t.gap ? [curve[from], curve[k]] : curve.slice(from, k + 1);
      line.set(`${t.a}-${t.b}`, t.a === a ? piece : piece.reverse());
      at.set(b, curve[k]);
      from = k;
    }
  }
  // (a side trail leaves from where its node lies on the way, the glade's too: ends that share a point are painted as one fork)
  for (const t of FOREST_DESIGN.trails) {
    if (line.has(`${t.a}-${t.b}`)) continue;
    const ends = [at.get(t.a)!, at.get(t.b)!] as const;
    line.set(`${t.a}-${t.b}`, smoothWay(walkable([ends[0], ...t.pts.slice(1, -1), ends[1]], 27, 1.5), { radius: 4.5 }).map(r3p));
  }

  const lit = new Set<string>();
  for (const t of FOREST_DESIGN.trails) if (t.lit) lit.add(`${t.a}-${t.b}`);
  for (const t of FOREST_DESIGN.trails) {
    const id = `forest-trail-${t.a}-${t.b}`;
    level.paths = [...(level.paths ?? []), { leg: 4, id, points: line.get(`${t.a}-${t.b}`)!.map(([x, z]) => ({ x, y: feetY(x, z), z })), width: F.trailWidth, surface: t.bridge ? 'boards' : 'earth', ...(t.lit ? { main: true } : {}) }];
    // (the gorge's crossing is no trail of the hunt's: nothing is painted, planted round or walked over the gap)
    if (!t.gap) rec.trails.push(id);
    replacedPath(id, 'added');
  }
  // the lanterns: beside the trail as it runs now — one the curve has come too near steps back from it
  const beside = (x: number, z: number): { x: number; z: number } => {
    const clear = F.trailWidth / 2 + 0.85;
    for (let k = 0; k < 20; k++) {
      let best = { d: Infinity, x: 0, z: 0 };
      for (const p of line.values()) for (const q of p) { const d = Math.hypot(q[0] - x, q[1] - z); if (d < best.d) best = { d, x: q[0], z: q[1] }; }
      if (best.d >= clear) break;
      const f = best.d > 1e-6 ? (clear + 0.02 - best.d) / best.d : 1;
      x = r3(x + (x - best.x) * f);
      z = r3(z + (z - best.z) * f);
    }
    // (and on ground a lantern stands on: from a seed's bank or its water, the nearest gentle, dry spot as clear of the trails)
    const stands = (px: number, pz: number) => hf.slopeDeg(px, pz) <= 28 && !water0.waterAt(px, pz);
    if (stands(x, z)) return { x, z };
    const off = (px: number, pz: number) => Math.min(...[...line.values()].map((p) => Math.min(...p.map((q) => Math.hypot(q[0] - px, q[1] - pz)))));
    for (let r = 0.5; r <= 6; r += 0.5)
      for (let a = 0; a < 24; a++) {
        const px = r3(x + r * Math.cos((a * Math.PI) / 12));
        const pz = r3(z + r * Math.sin((a * Math.PI) / 12));
        if (stands(px, pz) && off(px, pz) >= clear) return { x: px, z: pz };
      }
    return { x, z };
  };
  for (const l of FOREST_DESIGN.lanterns) {
    const id = decorId();
    if (l.gone) continue; // (its number stays used)
    const q = beside(l.x, l.z);
    addDecor({ leg: 4, id, kind: 'stoneLantern', pos: { x: q.x, y: feetY(q.x, q.z), z: q.z }, yaw: 0, scale: 1, seed: Math.round(Math.abs(l.x * 131 + l.z * 17)) % 100_000, tag: l.lit ? 'forest-lantern-lit' : 'forest-lantern-dark' });
  }
  // the glade's checkpoint (16, "the forest clearing": moved, id kept)
  const cp16 = level.checkpoints.find((c) => c.name === 'the forest clearing' && !c.shrine);
  if (cp16) {
    Object.assign(cp16.pos, { x: GLADE.x, y: feetY(GLADE.x, GLADE.z), z: GLADE.z });
    replaced('checkpoint', cp16.id);
  }
  // (4) THE HUNTERS
  const pitBoxes = level.solids.filter((s) => s.tag === 'runnable' && inside(cx(s.box), cz(s.box)));
  const pit = pitBoxes.length ? { x0: Math.min(...pitBoxes.map((s) => s.box.min.x)), x1: Math.max(...pitBoxes.map((s) => s.box.max.x)), z0: Math.min(...pitBoxes.map((s) => s.box.min.z)), z1: Math.max(...pitBoxes.map((s) => s.box.max.z)) } : null;
  const shrines = level.checkpoints.filter((c) => c.shrine);
  const P = F.post;
  const wetNear = (x: number, z: number) => {
    if (water0.waterAt(x, z)) return true;
    for (let a = 0; a < 16; a++) for (const r of [2, P.water]) if (water0.waterAt(x + r * Math.cos((a * Math.PI) / 8), z + r * Math.sin((a * Math.PI) / 8))) return true;
    return false;
  };
  const why = (x: number, z: number): string | null => {
    if (!onFloor(x, z)) return 'outside the floor';
    if (hf.slopeDeg(x, z) > P.slope) return 'steep';
    if (Math.hypot(x - S0.x, z - S0.z) < P.stairTop) return "the stair's top";
    if (Math.hypot(x - GLADE.x, z - GLADE.z) < GLADE.r + P.gladeEdge) return 'the glade';
    if (shrines.some((c) => Math.hypot(x - c.pos.x, z - c.pos.z) < P.shrine)) return 'a shrine';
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
    if (!onFloor(x, z)) return false;
    for (const n of [...FOREST_DESIGN.nodes, ...FOREST_DESIGN.opens]) if (Math.hypot(n.x - x, n.z - z) <= n.r) return false;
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
  // each watches the trail nearest him, the canes at his back: a player who leaves the trail can come up behind him
  const watch = (px: number, pz: number): { x: number; z: number } => {
    let best = { d: Infinity, x: S0.x, z: S0.z };
    for (const l of line.values()) for (const q of l) { const d = Math.hypot(q[0] - px, q[1] - pz); if (d < best.d) best = { d, x: q[0], z: q[1] }; }
    return best;
  };
  const hideSpot = (px: number, pz: number) => {
    const w = watch(px, pz);
    const back = Math.atan2(pz - w.z, px - w.x);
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
    const w = watch(p.x, p.z);
    const yaw = rf(yawOf({ x: w.x - p.x, y: 0, z: w.z - p.z }));
    const pos = { x: rf(p.x), y, z: rf(p.z) };
    hunterRecords.push({ leg: 4, id, kind: 'ninja', class: 'phantom', pos, yaw, groupId: gOf.get(p.group)!, ambush: { at: { ...pos }, radius: 4, hunt: F.id } });
    replaced('enemy', id, old.some((o) => o.id === id) ? undefined : 'added');
    rec.hunters.push({ id, group: gOf.get(p.group)!, kind: p.kind, x: pos.x, z: pos.z, moved: rf(p.moved), hide: 0 });
    // its hide: a thicket 3 … 5 m from it, where the most of its 5 × 5 m box is plantable floor (off every trail and every
    // clearing: World Art plants the canes there) — straight behind it (away from the trail it watches) when that ties
    const { x: hx, z: hz, s: hideShare } = hideSpot(p.x, p.z);
    let lo = Infinity;
    let hi = -Infinity;
    for (let x = hx - F.hide.size / 2; x <= hx + F.hide.size / 2 + 1e-9; x += 0.5) for (let z = hz - F.hide.size / 2; z <= hz + F.hide.size / 2 + 1e-9; z += 0.5) (lo = Math.min(lo, th(x, z)), (hi = Math.max(hi, th(x, z))));
    rec.hunters[rec.hunters.length - 1].hide = hideShare;
    addZone({ leg: 4, id: zoneId(), kind: 'thicket', box: box3(rf(hx - F.hide.size / 2), rf(lo - 0.05), rf(hz - F.hide.size / 2), rf(hx + F.hide.size / 2), rf(hi + 3), rf(hz + F.hide.size / 2)), tag: 'hunter-hide' });
  });
  pendingHunters.set(level, hunterRecords);
  for (const o of old) if (!placed.some((p) => idOfD.get(p.di) === o.id)) replaced('enemy', o.id, 'removed');

  // (5) THE HUNT — and NO SOLID ROCK IN IT (the lead's ruling: on many a player stood where no hunter can arrive). The scatter
  // runs before the stretch, on ground these bounds do not exist on yet, so the forest leaves its rocks out here, by the very
  // polygon it writes as `bounds`: true on every seed. AFTER the posts, which keep clear of solids: no hunter moves for it.
  const scattered = level.solids.filter((s) => huntRock(huntBounds, s) || huntRock(clearBounds, s));
  for (const s of scattered) {
    rec.removed.solids.push(s.id);
    replaced('solid', s.id, 'removed');
  }
  level.solids = level.solids.filter((s) => !scattered.includes(s));
  // THE BROOK's OLD BRIDGE still stands in the hunt's ground and is no trail of it: open from edge to edge, what the clearings leave of it
  const clearings = [...FOREST_DESIGN.nodes.filter((n) => n.kind !== 'glade').map((n) => ({ x: at.get(n.id)![0], z: at.get(n.id)![1], r: n.r })), ...FOREST_DESIGN.opens];
  const bridges = PATH_CLEAR_ON.on ? (level.paths ?? []).filter((p) => p.leg === 4 && p.id === 'brook-bridge') : [];
  const overBridge = bridges
    .flatMap((p) => discsAlong(p.points.map((q) => [q.x, q.z] as const), p.width))
    .map(([x, z, r]) => ({ x, z, r }))
    .filter((d) => !clearings.some((c) => Math.hypot(c.x - d.x, c.z - d.z) + d.r <= c.r));
  level.hunts = [
    ...(level.hunts ?? []).filter((h) => h.id !== F.id && h.id !== F.rim.id),
    {
      id: F.id,
      bounds: huntBounds,
      trails: rec.trails,
      trailHalf: F.trailHalf,
      // (the user: thick bamboo off the trails slows him — `shared/growth.ts` reads it: everything off the trails, clearings and glade)
      denseOffTrail: true,
      clearings: [...clearings, ...overBridge].map((n) => ({ pos: { x: n.x, y: feetY(n.x, n.z), z: n.z }, radius: n.r })),
      glades: [{ pos: { x: GLADE.x, y: feetY(GLADE.x, GLADE.z), z: GLADE.z }, radius: GLADE.r }],
    },
    // THE EAST RIM's THICK BAMBOO (the lead: nothing open there to run up on for a jump over the gorge). Growth only: it names
    // the canes' ground and the slow growth, and no hunter belongs to it. North of the crossing's approach, to the fortress
    {
      id: F.rim.id,
      bounds: F.rim.bounds.map(([x, z]) => ({ x, z })),
      trails: ['forest-trail-E2-B2E'],
      trailHalf: F.trailHalf,
      denseOffTrail: true,
    },
  ];
  (leg4.checks as LegStructures['checks'] & { huntOmitted?: { x: number; z: number; why: string }[] }).huntOmitted = rec.omitted;
  FOREST_HUNT_OF.set(level, rec);
};

/** THE HUNT's REACH (the lead's ruling on the closed edges): every 0.5 m cell a body can stand on (terrain within the walk
 *  slope + 1°, the motor's hysteresis and lip margin) or wade (water ≤ `wade` m: the river too), connected to the stair top's
 *  S0 without crossing the open edges (z0, z1, and beside the village `villageEdge`), steps ≤ `step` m */
export const HUNT_REACH = { cell: 0.5, z0: 562, z1: 658, slope: MAX_WALK_SLOPE_DEG + 1, step: 1.4, wade: 0.8, x0: -130, x1: 130, margin: 4.5 };
/** THE CLIMB's EDGE: the hunt's greatest x on a row: the climb's foot, its slope and the top belong to no hunt */
export const climbEdge = (z: number): number => (z <= 646 ? Infinity : 96);
/** (`wide`: the ground the old loop stood on, both levels: what the build clears) */
const WIDE_Z1 = 734;
/** THE VILLAGE's EDGE: the forest's least x on a row. South of z 684 the whole valley; beside the village only the second
 *  bridge's landing, then the east bank from the river's middle (the village's houses and shrine are no hunting ground) */
export const villageEdge = (z: number): number => (z <= 684 ? -Infinity : z <= 698 ? 58 : 76);
export function huntReach(level: Level, wide = false): { has: (x: number, z: number) => boolean; cells: { x: number; z: number }[] } {
  const H = { ...HUNT_REACH, z1: wide ? WIDE_Z1 : HUNT_REACH.z1 };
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
      ok[k] = (wide ? x >= villageEdge(z) : x <= climbEdge(z)) && hf.slopeDeg(x, z) <= H.slope && (!w || w.depth <= H.wade) ? 1 : 0;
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
    has: (x, z) => {
      const c = Math.round((x - H.x0) / H.cell);
      const r = Math.round((z - H.z0) / H.cell);
      return c >= 0 && r >= 0 && c < C && r < R && !!seen[r * C + c];
    },
  };
}
/** THE HUNT's BOUNDS from its reach: row by row (2 m) from the open south edge (z0) to the open north edge (z1), each
 *  row's span the reach's widened by `margin` (a disc round every reached cell) — so on every closed edge the polygon runs
 *  ≥ 3 m into the rock or the deep water; the open edges stay on their lines */
export function huntBoundsOf(reach: { cells: { x: number; z: number }[] }, margin = HUNT_REACH.margin, wide = false): { x: number; z: number }[] {
  const H = { ...HUNT_REACH, z1: wide ? WIDE_Z1 : HUNT_REACH.z1 };
  const rows = Math.round((H.z1 - H.z0) / 2) + 1;
  const lo = new Array<number>(rows).fill(Infinity);
  const hi = new Array<number>(rows).fill(-Infinity);
  for (const p of reach.cells)
    for (let i = Math.max(0, Math.ceil((p.z - margin - H.z0) / 2)); i < rows && H.z0 + i * 2 <= p.z + margin; i++) {
      const dz = H.z0 + i * 2 - p.z;
      const half = Math.sqrt(Math.max(0, margin * margin - dz * dz));
      lo[i] = Math.min(lo[i], p.x - half);
      hi[i] = Math.max(hi[i], p.x + half);
    }
  const W: { x: number; z: number }[] = [];
  const E: { x: number; z: number }[] = [];
  for (let i = 0; i < rows; i++) {
    if (lo[i] === Infinity) continue;
    const z = H.z0 + i * 2;
    // (beside the village the west side is the open edge, on its own line)
    W.push({ x: Math.max(wide ? villageEdge(z) : -Infinity, Math.floor(lo[i] * 2) / 2), z });
    E.push({ x: Math.min(wide ? Infinity : climbEdge(z), Math.ceil(hi[i] * 2) / 2), z });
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

/** a solid rock on the hunters' ground: tag 'rock', its box's centre (x, z) inside the hunt's bounds */
export const huntRock = (bounds: { x: number; z: number }[], s: Solid): boolean =>
  s.tag === 'rock' && inPolygon(bounds, (s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2);

export function inPolygon(P: { x: number; z: number }[], x: number, z: number): boolean {
  let c = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) if (P[i].z > z !== P[j].z > z && x < ((P[j].x - P[i].x) * (z - P[i].z)) / (P[j].z - P[i].z) + P[i].x) c = !c;
  return c;
}
