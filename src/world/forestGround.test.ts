// THE FOREST's GROUND (`forestGround.ts`; the user's "build it as drawn", the lead c17f0960), on the stretched journey, by
// default seed 1, the long form (`JOURNEY_LONG=1`) the 12 seeds — against the same stretched build with
// only this edit off:
//  - THE FOOTPRINT: no vertex changed outside x 36 … 128, z 532 … 688; raise only outside the tarn's bowl and D6's notch;
//    every record outside the changed cells identical (solids, decor, zones, spawns, checkpoints), the removed listed;
//  - THE SPUR: on every row (the stair top's ridge to 6 m short of the tip) its crest ≥ 8.2 m over the highest REACHED
//    standable ground within 10 m on the forest side; its faces' planes 71.6°, no vertex of them standable (> 50°; the least
//    readings reported: a knife's top and its toes on the 2 m grid read lower than its planes);
//  - NO FOOTING BEHIND IT (the lead's ruling): between its crest and the east wall's top, below the rim, no point — every
//    0.5 m — of dry ground under the walk limit or of water shallower than the swim depth (0.8 m) over it: the faces meet
//    the water sheer, the channel past the swim depth from the fall to the tip;
//  - NOTHING NEW WITHIN REACH: the flood from every path reaches no dry standable cell east of the spur's crest between the
//    stair top and its tip, and every raised vertex stands ≥ Phase's lip at its distance + 1.5 m over every reached
//    standable vertex within 35 m (the shared table's Phase rows);
//  - THE STAIR TOP's RIDGE: its crest ≥ 8.2 m over every reached point within 35 m (the lead's preference);
//  - THE TARN: ≤ 0.6 m deep everywhere, its banks walkable (≤ 50°, the walk limit) where they are not the brook's mouth; the brook ends in it; the reach below the old mouth and
//    its fall gone; no deep-water zone;
//  - THE OUTLINE (`forestFloorOutline`): a closed polygon from the stair's top step to the village's opening, every snow-road
//    point between them inside it; its edges listed with their lips.
import { describe, expect, it } from 'vitest';
import type { Level } from '../core/contract';
import { Heightfield } from '../core/terrain';
import { PhysicsWorld } from '../core/physics';
import { buildJourney } from './ascent/journey';
import { FOREST_HUNT_ON } from './journey/forestHunt';
import { longForm } from './journey/mode';
import { lipReachMirror, lipReachPhaseMirror } from './relief';
import { FOREST_GROUND, FOREST_GROUND_OF, FOREST_GROUND_ON, FOREST_NOTCH, FOREST_WEST_FOOT, forestFloorOutline, forestWalkerFloor, NEW_VALLEY, realStandable } from './forestGround';
import { FOREST_RUN_GAP_OF } from './forestRunGap';
import { NORTH_LIFT } from './northLift';
import { STRETCH_OF } from './stretch';

// (the long form: the 12 seeds)
const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1];
const T = 2_400_000;

// THE TWO MAPS. The spur, the ridge, the tarn and the hunt's three closed edges are the forest's ground WITHOUT the new valley
// (`newValley.ts`: the cliff, the climb, the gorge): those rows build with it switched off — which also holds the switch to giving
// that ground back whole. The rows true on any map (the old fall, the aprons) build the level as it ships; the new valley's own
// edges are `northLift.reach.test.ts`'s and `valleyGorge.test.ts`'s.
function oldValley<T>(build: () => T): T {
  const was = [NEW_VALLEY.on, NORTH_LIFT.on];
  NEW_VALLEY.on = NORTH_LIFT.on = false;
  try {
    return build();
  } finally {
    [NEW_VALLEY.on, NORTH_LIFT.on] = was;
  }
}

/** the level without the hunters' forest, and without the notch in the spur that only its two slit boxes close */
function withoutHunt<T>(build: () => T): T {
  const notches = [FOREST_NOTCH, FOREST_GROUND.notch] as { on: boolean }[];
  const were = [FOREST_HUNT_ON.on, ...notches.map((q) => q.on)];
  FOREST_HUNT_ON.on = false;
  for (const q of notches) q.on = false;
  try {
    return build();
  } finally {
    FOREST_HUNT_ON.on = were[0];
    notches.forEach((q, k) => (q.on = were[k + 1]));
  }
}

// (without the hunters' forest: its trails are laid for the new valley and climb where the old one has a wall; and
// without the notch in the spur, which stands open only with the hunt's two slit boxes in it)
function both(seed: number): { off: Level; on: Level } {
  const notches = [FOREST_NOTCH, FOREST_GROUND.notch] as { on: boolean }[];
  const were = notches.map((q) => q.on);
  FOREST_GROUND_ON.on = FOREST_HUNT_ON.on = false;
  for (const q of notches) q.on = false;
  let off: Level;
  try {
    off = buildJourney(seed);
  } finally {
    FOREST_GROUND_ON.on = true;
  }
  try {
    return { off, on: buildJourney(seed) };
  } finally {
    FOREST_HUNT_ON.on = true;
    notches.forEach((q, k) => (q.on = were[k]));
  }
}

function flood(lv: Level, blocked: (x: number, z: number) => boolean = () => false) {
  const t = lv.terrain;
  const cs = t.cellSize;
  const N = t.cols * t.rows;
  const hf = new Heightfield(t);
  const W = new PhysicsWorld(lv);
  const X = (k: number) => t.originX + (k % t.cols) * cs;
  const Z = (k: number) => t.originZ + Math.floor(k / t.cols) * cs;
  const tan = Math.tan((50 * Math.PI) / 180);
  const Y = new Float32Array(N);
  const ok = new Uint8Array(N);
  const wet = new Uint8Array(N);
  for (let k = 0; k < N; k++) {
    const w = W.waterAt(X(k), Z(k));
    wet[k] = w && w.depth > 0.05 ? 1 : 0;
    Y[k] = wet[k] ? w!.surfaceY : t.heights[k];
    ok[k] = wet[k] || hf.slopeDeg(X(k), Z(k)) <= 50 ? 1 : 0;
  }
  const reach = new Uint8Array(N);
  const q: number[] = [];
  for (const p of lv.paths ?? [])
    for (let i = 1; i < p.points.length; i++) {
      const a = p.points[i - 1];
      const b = p.points[i];
      const L = Math.hypot(b.x - a.x, b.z - a.z);
      for (let s = 0; s <= L; s += 1) {
        const u = L ? s / L : 0;
        const k = Math.round((a.z + (b.z - a.z) * u - t.originZ) / cs) * t.cols + Math.round((a.x + (b.x - a.x) * u - t.originX) / cs);
        if (k >= 0 && k < N && !reach[k] && Math.abs(Y[k] - (a.y + (b.y - a.y) * u)) <= 1) {
          reach[k] = 1;
          q.push(k);
        }
      }
    }
  for (let i = 0; i < q.length; i++) {
    const a = q[i];
    if (!ok[a]) continue;
    const c = a % t.cols;
    const r = Math.floor(a / t.cols);
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const nc = c + dc;
      const nr = r + dr;
      if (nc < 0 || nr < 0 || nc >= t.cols || nr >= t.rows) continue;
      const b = nr * t.cols + nc;
      if (reach[b]) continue;
      const d = Math.hypot(dc, dr) * cs;
      if (Y[b] > Y[a] && (!ok[b] || (Y[b] - Y[a]) / d > tan)) continue;
      if (blocked(X(b), Z(b))) continue;
      reach[b] = 1;
      q.push(b);
    }
  }
  return { X, Z, Y, ok, wet, reach, hf, W, N };
}

describe("the forest's ground (post-stretch)", () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, () => {
      const { off, on } = oldValley(() => both(seed));
      const rec = FOREST_GROUND_OF.get(on)!;
      expect(rec, 'the record').toBeTruthy();
      const t = on.terrain;
      const cs = t.cellSize;
      const C = t.cols;
      const bad: string[] = [];
      const note = (s: string) => bad.length < 40 && bad.push(s);
      const Xk = (k: number) => t.originX + (k % C) * cs;
      const Zk = (k: number) => t.originZ + Math.floor(k / C) * cs;
      const F = FOREST_GROUND;
      const inBowl = (x: number, z: number) => Math.hypot(x - F.tarn.x, z - F.tarn.z) <= F.tarn.r + F.tarn.blend + 1e-6;
      const inNotch = (z: number) => z >= F.notch.z0 - 1e-6 && z <= F.notch.z1 + 1e-6;
      // (the channel's bed, deepened under the water between the faces)
      const inChannel = (x: number, z: number) => z >= F.channel.z0 - 1e-6 && z <= F.spur.z1 + 1e-6 && x >= 66 && x <= 90 && on.terrain.heights[Math.round((z - t.originZ) / cs) * C + Math.round((x - t.originX) / cs)] <= F.surface - F.channel.deep + 1e-6;
      // (and the plunge pool's bed, under the lower reach below the fall)
      const fallFoot = on.falls?.find((f) => Math.abs(f.lip.z - F.channel.z0) < 2 && f.lip.x > 66 && f.lip.x < 92)?.foot.y ?? -Infinity;
      const inPool = (x: number, z: number) => z >= F.pool.z0 - 1e-6 && z < F.channel.z0 - 1e-6 && x >= 66 && x <= 92 && on.terrain.heights[Math.round((z - t.originZ) / cs) * C + Math.round((x - t.originX) / cs)] <= fallFoot - F.pool.deep + 1e-6;
      // (1) the footprint
      let changed = 0;
      let lowered = 0;
      for (let k = 0; k < t.heights.length; k++) {
        const d = t.heights[k] - off.terrain.heights[k];
        if (Math.abs(d) <= 1e-9) continue;
        changed++;
        const x = Xk(k);
        const z = Zk(k);
        // (the footprint: the spur, the wall, the ridge, the tarn — and the west foot, from the floor's west edge out 40 m)
        if (x < -130 || x > 128 || z < (x >= F.spurSouth.x0 && x <= 92 ? F.spurSouth.z0 : 532) || z > 688 || (x < 36 && z < 560)) note(`changed outside the footprint at (${x}, ${z})`);
        if (d < 0 && !inBowl(x, z) && !inNotch(z) && !inChannel(x, z) && !inPool(x, z)) {
          lowered++;
          note(`lowered at (${x}, ${z}) by ${(-d).toFixed(2)}`);
        }
      }
      // (records outside the changed cells: identical; the removed listed)
      const sr = STRETCH_OF.get(on)!;
      // (records a post-stretch job lists — this edit's clearing, and the journey coder's jobs' re-placed, removed and added
      // records, in either build — are their job's to check)
      const gone = new Set([...(sr.replaced ?? []), ...(STRETCH_OF.get(off)?.replaced ?? [])].map((q) => `${q.kind}:${q.id}`));
      const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
      const onS = new Map(on.solids.map((q) => [q.id, q]));
      for (const s of off.solids) if (!gone.has(`solid:${s.id}`) && !same(s, onS.get(s.id))) note(`solid #${s.id} ${s.tag}`);
      const onD = new Map(on.decor.map((q) => [q.id, q]));
      for (const d of off.decor) if (!gone.has(`decor:${d.id}`) && !same(d, onD.get(d.id))) note(`decor #${d.id}`);
      const onZ = new Map(on.zones.map((q) => [q.id, q]));
      for (const z of off.zones) if (!gone.has(`zone:${z.id}`) && !same(z, onZ.get(z.id))) note(`zone #${z.id} ${z.kind}`);
      // (the spawns, but those a post-stretch job lists — the hunters' forest re-posts its hunters on the floor this edit shapes)
      const listed = new Set([...(sr.replaced ?? []), ...(STRETCH_OF.get(off)?.replaced ?? [])].filter((q) => q.kind === 'enemy').map((q) => q.id));
      const sp = (l: Level) => JSON.stringify({ ...l.spawns, enemies: l.spawns.enemies.filter((e) => !listed.has(e.id)) });
      if (sp(off) !== sp(on)) note('spawns differ');
      if (!same(off.checkpoints, on.checkpoints)) note('checkpoints differ');
      // (a structure on a changed cell — the river's stepping-stone fords, now between two faces: the journey coder's — must be
      // gone from the finished level, listed by the job that removed it)
      for (const st of rec.structuresOnEdited) {
        // (the Ronin's ridge is a later edit's and stands on this ground on purpose; the fords are taken away by the hunters' forest, which is off here)
        if (/ (ledge-cap|stepping-stone)$/.test(st)) continue;
        const id = Number(st.slice(1).split(' ')[0]);
        if (on.solids.some((q) => q.id === id) && !gone.has(`solid:${id}`)) note(`a structure on changed cells still stands: ${st}`);
      }
      if (rec.spawnsOnEdited.length) note(`spawns on changed cells: ${rec.spawnsOnEdited.join(', ')}`);
      // (2) the spur, row by row
      // D6's NOTCH (the journey coder's window): open only with its two `spur-slit` boxes standing in it — a slit narrower than
      // a body (≤ 0.45 m: the lead's rule) across the spur's whole width, their tops at the crest's height. With them the
      // notch's rows are rock to the flood (a body cannot pass the slit), and the crest's checks skip those rows: the boxes are
      // the crest there
      const notchOpen = on.solids.some((q) => q.tag === 'spur-slit');
      const slit = on.solids.filter((q) => q.tag === 'spur-slit');
      let slitGap = Infinity;
      if (notchOpen) {
        if (slit.length !== 2) note(`the notch is open with ${slit.length} slit boxes (2 needed)`);
        else {
          const [a1, b1] = slit[0].box.min.z < slit[1].box.min.z ? [slit[0], slit[1]] : [slit[1], slit[0]];
          slitGap = b1.box.min.z - a1.box.max.z;
          if (slitGap > 0.45) note(`the notch's slit ${slitGap.toFixed(2)} m wide: a body passes (≤ 0.45)`);
          for (const q of slit) {
            if (q.box.min.x > 58 + 1e-6 || q.box.max.x < 71 - 1e-6) note(`slit box #${q.id} does not span the spur (x ${q.box.min.x}…${q.box.max.x})`);
            if (q.box.max.y < 78.4 - 1e-6) note(`slit box #${q.id}'s top ${q.box.max.y.toFixed(2)} under 78.4`);
          }
          if (a1.box.min.z > F.notch.z0 + 1e-6 || b1.box.max.z < F.notch.z1 - 1e-6) note('the slit boxes do not fill the notch');
        }
      }
      const inNotchCut = (x: number, z: number) => notchOpen && inNotch(z) && x >= 56 && x <= 76;
      const f = flood(on, inNotchCut);
      const { Y, ok, wet, reach, hf } = f;
      const idx = (x: number, z: number) => Math.round((z - t.originZ) / cs) * C + Math.round((x - t.originX) / cs);
      // (the pass's own new rock: vertices it raised more than 1.5 m — its faces and its crest — not ground a body stands on)
      const G = F.groove;
      const fill = (x: number, z: number) => inBowl(x, z) || (x >= G.x0 && x <= G.x1 && z >= G.z0 && z <= G.z1);
      const rock = (k: number) => t.heights[k] > off.terrain.heights[k] + 1.5 && !fill(Xk(k), Zk(k));
      let leastLip = Infinity;
      let llAt = '';
      let steepest = 90;
      let sAt = '';
      let crestSide = 90;
      let csAt = '';
      let banks = 0;
      // (the spur's rows from the stair top's ridge to 6 m short of its tip — the tip's own face, rising south 3 m per m from
      // the floor, is checked by the reach rule below)
      const tipZ = F.spur.z1 - 6;
      for (const cr of rec.crest) {
        if (cr.z < 548 || cr.z > tipZ || (notchOpen && inNotch(cr.z))) continue;
        // the highest standable ground within 10 m on the forest side (dry, off the spur's own faces)
        let hmax = -Infinity;
        for (let x = cr.x - 12; x < cr.x - 1; x += 2)
          for (let z = cr.z - 10; z <= cr.z + 10; z += 2) {
            const k = idx(x, z);
            if (Math.hypot(x - cr.x, z - cr.z) > 10 || wet[k] || !reach[k] || hf.slopeDeg(x, z) > 50) continue;
            hmax = Math.max(hmax, t.heights[k]);
          }
        const lip = cr.y - hmax;
        if (lip < leastLip) [leastLip, llAt] = [lip, `(${cr.x}, ${cr.y.toFixed(1)}, ${cr.z}) over ${hmax.toFixed(1)}`];
        // the faces: the knife's planes rise 3 m per m (71.6°); every vertex of the new rock on this row (raised > 1.5 m) reads
        // > 50° (not standable) — the least reading off the crest line and the toes, and on them, reported
        for (let x = cr.x - 16; x <= cr.x + 16; x += cs) {
          const k = idx(x, cr.z);
          if (!rock(k) || x === cr.x) continue;
          const deg = hf.slopeDeg(x, cr.z);
          // (and a face's toe — raised under 3 m over the floor it rises from — where the difference straddles the floor)
          if (Math.abs(x - cr.x) <= cs || t.heights[k] < off.terrain.heights[k] + 3) {
            if (deg < crestSide) [crestSide, csAt] = [deg, `(${x}, ${t.heights[k].toFixed(1)}, ${cr.z})`];
            continue;
          }
          if (deg < steepest) [steepest, sAt] = [deg, `(${x}, ${t.heights[k].toFixed(1)}, ${cr.z})`];
        }
        // no footing behind it (the lead's ruling): between the crest and the east wall's top, below the rim, no point where a
        // body stands — dry ground under the walk limit, or water shallower than the swim depth (0.8 m) over such ground —
        // sampled every 0.5 m across the row
        for (let x = cr.x + 1; x <= 120; x += 0.5) {
          const w = f.W.waterAt(x, cr.z);
          const g = hf.height(x, cr.z);
          if (g >= 80 || hf.slopeDeg(x, cr.z) > 50) continue;
          if (w && w.depth >= 0.8) continue;
          banks++;
          if (banks <= 6) note(`footing behind the spur at (${x}, ${g.toFixed(2)}, ${cr.z})${w ? ` under ${w.depth.toFixed(2)} m of water` : ''}`);
        }
      }
      if (leastLip < 8.2) note(`the spur's crest only ${leastLip.toFixed(2)} m over the forest side at ${llAt}`);
      // (the planes are 3 m per m, 71.6°, by construction; on the 2 m grid a vertex where two planes meet — the spur's foot on
      // the stair top's ridge — reads less: none may read ≤ 50°, i.e. be standable)
      if (steepest <= 50) note(`a face vertex standable (${steepest.toFixed(1)}°) at ${sAt}`);
      if (crestSide <= 50) note(`a vertex beside the crest standable (${crestSide.toFixed(1)}°) at ${csAt}`);
      // THE WATERLINE (the movement coder on b47efeb1: the water run, on the surface, stepped a body up a 54–67° toe just above
      // it): along both faces, every dry point within 1.2 m above the surface reads ≥ 68° — no slope there for it to climb
      // (under the surface a body swims)
      let waterline = 90;
      let wlAt = '';
      for (const cr of rec.crest) {
        if (cr.z < 540 || cr.z > F.spur.z1 - 2) continue;
        // (to 2 m short of the tip: the tip's own row turns the corner into the open village bank)
        for (let dz = 0; dz < 2 && cr.z + dz <= F.spur.z1 - 2; dz += 0.5)
          for (let x = cr.x + 1; x <= 120; x += 0.5) {
            const z = cr.z + dz;
            const g = hf.height(x, z);
            if (g < F.surface || g > F.surface + 1.2) continue;
            const deg = hf.slopeDeg(x, z);
            if (deg < waterline) [waterline, wlAt] = [deg, `(${x}, ${g.toFixed(2)}, ${z})`];
          }
      }
      if (waterline < 68) note(`the waterline at ${waterline.toFixed(1)}° at ${wlAt}`);
      if (banks) note(`${banks} points of footing behind the spur or at the east wall's foot`);
      // (3) nothing new within reach
      let reachedEast = 0;
      for (const cr of rec.crest) {
        if (cr.z < 548 || cr.z >= F.spur.z1 || (notchOpen && inNotch(cr.z))) continue;
        for (let x = cr.x; x <= 130; x += cs) {
          const k = idx(x, cr.z);
          if (reach[k] && ok[k] && !wet[k]) {
            reachedEast++;
            note(`reached east of the crest at (${x}, ${t.heights[k].toFixed(2)}, ${cr.z})`);
          }
        }
      }
      if (reachedEast) note(`${reachedEast} reached dry cells east of the spur's crest`);
      const reached: number[] = [];
      for (let k = 0; k < f.N; k++) if (reach[k] && ok[k] && Zk(k) >= 520 && Zk(k) <= 700 && Xk(k) >= 0) reached.push(k);
      let worst = Infinity;
      let wAt = '';
      // (the old run gap's channel, filled to the floor beside it, is floor: raised to be walked on — `forestRunGap.test.ts`)
      const filledFloor = new Set(FOREST_RUN_GAP_OF.get(on)?.filled ?? []);
      for (const k of rec.edited) {
        if (filledFloor.has(k)) continue;
        if (!rock(k) || hf.slopeDeg(Xk(k), Zk(k)) > 50) continue;
        // (a vertex inside a solid — D6's slit boxes stand in the notch's edge rock — is no top)
        if (on.solids.some((q) => q.box.max.y > t.heights[k] + 1 && q.box.min.y < t.heights[k] + 1.8 && Xk(k) > q.box.min.x - 0.35 && Xk(k) < q.box.max.x + 0.35 && Zk(k) > q.box.min.z - 0.35 && Zk(k) < q.box.max.z + 0.35)) continue;
        if (reach[k] && ok[k]) {
          note(`a raised vertex reached at (${Xk(k)}, ${t.heights[k].toFixed(1)}, ${Zk(k)})`);
          continue;
        }
        for (const j of reached) {
          const d = Math.hypot(Xk(j) - Xk(k), Zk(j) - Zk(k));
          if (d > 35) continue;
          const s = t.heights[k] - Y[j] - lipReachPhaseMirror(d) - 1.5;
          if (s < worst) [worst, wAt] = [s, `(${Xk(k)}, ${t.heights[k].toFixed(1)}, ${Zk(k)}) over (${Xk(j)}, ${Y[j].toFixed(1)}, ${Zk(j)}) at ${d.toFixed(1)} m`];
        }
      }
      // (a raised vertex that is part of a face's foot — within 1.5 m of the ground it rose from — is not a top)
      // THE STAIR TOP's RIDGE over the ground that could reach it (the lead's preference: its crest ≥ 8.2 m over every reached
      // standable point within 35 m): per column x, the ridge's crest against the highest reached point within 35 m of it
      let ridgeLeast = Infinity;
      let rlAt = '';
      for (let x = F.ridge.x0; x <= 72; x += cs) {
        let cy = -Infinity;
        let cz = 0;
        for (let z = F.ridge.z0; z <= F.ridge.z1; z += cs) {
          const k = idx(x, z);
          if (rock(k) && t.heights[k] > cy) [cy, cz] = [t.heights[k], z];
        }
        if (cy === -Infinity) continue;
        let hy = -Infinity;
        let hAt = '';
        for (const j of reached) {
          const d = Math.hypot(Xk(j) - x, Zk(j) - cz);
          if (d <= 35 && Y[j] > hy) [hy, hAt] = [Y[j], `(${Xk(j)}, ${Y[j].toFixed(1)}, ${Zk(j)}) at ${d.toFixed(1)} m`];
        }
        if (cy - hy < ridgeLeast) [ridgeLeast, rlAt] = [cy - hy, `the crest (${x}, ${cy.toFixed(1)}, ${cz}) over ${hAt}`];
      }
      // (4) the tarn
      const Tn = F.tarn;
      let deepest = 0;
      // (the tarn's own water: within 5.5 m of its centre — the brook's channel coming in at its west edge is the brook's)
      for (let x = Tn.x - Tn.r; x <= Tn.x + Tn.r; x += 0.5)
        for (let z = Tn.z - Tn.r; z <= Tn.z + Tn.r; z += 0.5) {
          if (Math.hypot(x - Tn.x, z - Tn.z) > 5.5) continue;
          const w = f.W.waterAt(x, z);
          if (w) deepest = Math.max(deepest, w.depth);
        }
      if (deepest > 0.6) note(`the tarn ${deepest.toFixed(2)} m deep`);
      let banksDry = 0;
      for (let a = 0; a < 360; a += 15) {
        const x = Tn.x + (Tn.r + 1) * Math.cos((a * Math.PI) / 180);
        const z = Tn.z + (Tn.r + 1) * Math.sin((a * Math.PI) / 180);
        // (a bearing where the brook comes in is water: fine; a dry bank must be walkable)
        if (f.W.waterAt(x, z) || hf.slopeDeg(x, z) <= 50) banksDry++;
        else note(`the tarn's bank at ${a}° not walkable (${hf.slopeDeg(x, z).toFixed(1)}°)`);
      }
      if (on.rivers.some((rv) => rv.points.every((p) => p.x > 58 && p.x < 76 && Math.abs(p.y - 621) < 0.6))) note('the reach below the old mouth is still there');
      if ((on.falls ?? []).some((q) => Math.abs(q.lip.x - 58) < 0.6 && Math.abs(q.lip.z - 621) < 0.6)) note("the brook's mouth fall is still there");
      if (on.zones.some((q) => q.kind === 'deepWater' && q.box.max.x > Tn.x - Tn.r && q.box.min.x < Tn.x + Tn.r && q.box.max.z > Tn.z - Tn.r && q.box.min.z < Tn.z + Tn.r)) note('a deep-water zone on the tarn');
      // (5) the outline
      const out = forestFloorOutline(on, (x, z) => {
        const k = idx(x, z);
        return !!reach[k] && !!ok[k] && !wet[k];
      });
      const inside = (x: number, z: number) => {
        let c = false;
        const P = out.polygon;
        for (let i = 0, j = P.length - 1; i < P.length; j = i++) if (P[i].z > z !== P[j].z > z && x < ((P[j].x - P[i].x) * (z - P[i].z)) / (P[j].z - P[i].z) + P[i].x) c = !c;
        return c;
      };
      let roadOut = 0;
      for (const p of on.paths ?? []) if (/^snow-road|brook-bridge|village-road/.test(p.id)) for (const pt of p.points) if (pt.z > 563 && pt.z < 683 && !inside(pt.x, pt.z)) roadOut++;
      if (roadOut) note(`${roadOut} road points outside the outline`);
      const lips = out.edges.filter((e) => e.lip !== undefined);
      const rockLip = Math.min(...lips.filter((e) => e.kind === 'rock').map((e) => e.lip!));
      const drops = lips.filter((e) => e.kind === 'drop').length;
      const spurLip = Math.min(...lips.filter((e) => e.kind === 'spur').map((e) => e.lip!));
      console.log(
        `FOREST GROUND seed ${seed}: ${changed} vertices changed (${lowered} lowered outside the bowl / notch); removed ${rec.removed.solids.length} natural solids, ${rec.removed.decor} decor, ${rec.removed.zones.length} thickets; ` +
          `the spur's crest ${Math.min(...rec.crest.map((c) => c.y)).toFixed(1)} … ${Math.max(...rec.crest.map((c) => c.y)).toFixed(1)}, least over the forest side ${leastLip.toFixed(2)} m at ${llAt}; faces ≥ ${steepest.toFixed(1)}° (at ${sAt}), beside the crest and at the toes ≥ ${crestSide.toFixed(1)}° (at ${csAt}); ` +
          `banks behind ${banks}; the waterline ≥ ${waterline.toFixed(1)}° (at ${wlAt}); reached east of the crest ${reachedEast}; least slack of the raised ground ${worst.toFixed(2)} m at ${wAt}; the stair top's ridge ≥ ${ridgeLeast.toFixed(2)} m over the reached ground within 35 m (${rlAt}); the tarn ${deepest.toFixed(2)} m deep, banks walk out on ${banksDry}/24; ` +
          `the outline ${out.polygon.length} points, edges: rock (least lip ${rockLip.toFixed(1)}), spur (least lip ${spurLip.toFixed(1)}), ${drops} drops, entry, village; road points outside ${roadOut}; ${notchOpen ? `the notch's slit ${slitGap.toFixed(2)} m; ` : ''}faults ${bad.length}${bad.length ? ': ' + bad.join('; ') : ''}`,
      );
      if (seed === 1) console.log(`FOREST OUTLINE seed 1: ${JSON.stringify(out.edges.map((e) => ({ k: e.kind, a: [e.from.x, e.from.z], b: [e.to.x, e.to.z], lip: e.lip })))}`);
      expect(worst, `raised ground within reach at ${wAt}`).toBeGreaterThanOrEqual(0);
      expect(ridgeLeast, `the stair top's ridge over the reached ground: ${rlAt}`).toBeGreaterThanOrEqual(8.2);
      expect(bad).toEqual([]);
    }, T);
});

// THE THREE EDGES (the lead 3575d74d): standable ground beyond the hunt's bounds — the WEST foot, the EAST channel and wall
// (from the fall to the village bank), the stair top's RIDGE — by the REAL player's standing rule (`realStandable`; water
// under 0.8 m over standable ground is footing), more than 1.5 m beyond the bounds and lower than the highest floor within
// 35 m + 8.2 m (the lip rule's reach): 0. And the west foot moves nothing of the floor: with it off, the walker's floor (the
// bounds) and every height inside it are identical.
export function beyondBounds(level: Level): { west: string[]; east: string[]; ridge: string[]; bounds: { x: number; z: number }[]; floorPoly: { x: number; z: number }[] } {
  const hf = new Heightfield(level.terrain);
  const W = new PhysicsWorld(level);
  // (judged against the HUNT's own bounds, `Level.hunts[0].bounds` — since the journey coder's 2339afac they run 3 m into the
  // rock on every closed edge, the lead's closed-edge ruling: no footing may lie beyond them; without a hunt, the walker's
  // floor's outline. The open north edge's step round the spur's tip (north of z 678, east of the crest) is beyond the east
  // scan's end, z 676: the village bank, open. The west foot's own check — nothing it changes inside — reads the walker's
  // floor, `floorPoly`: the bounds now take in the face it raises)
  const floor = forestWalkerFloor(level);
  const floorPoly = forestFloorOutline(level, floor).polygon;
  const hunts = (level as Level & { hunts?: { bounds: { x: number; z: number }[] }[] }).hunts;
  const bounds = hunts?.[0]?.bounds?.length ? hunts[0].bounds : floorPoly;
  const inside = (x: number, z: number) => {
    let c = false;
    for (let i = 0, j = bounds.length - 1; i < bounds.length; j = i++) if (bounds[i].z > z !== bounds[j].z > z && x < ((bounds[j].x - bounds[i].x) * (z - bounds[i].z)) / (bounds[j].z - bounds[i].z) + bounds[i].x) c = !c;
    return c;
  };
  const segD = (x: number, z: number) => {
    let m = Infinity;
    for (let i = 0, j = bounds.length - 1; i < bounds.length; j = i++) {
      const a = bounds[j];
      const b = bounds[i];
      const L2 = (b.x - a.x) ** 2 + (b.z - a.z) ** 2 || 1;
      const u = Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (z - a.z) * (b.z - a.z)) / L2));
      m = Math.min(m, Math.hypot(x - a.x - u * (b.x - a.x), z - a.z - u * (b.z - a.z)));
    }
    return m;
  };
  const floorV: { x: number; z: number; y: number }[] = [];
  for (let z = 520; z <= 738; z += 2) for (let x = -130; x <= 88; x += 2) if (floor(x, z) && inside(x, z)) floorV.push({ x, z, y: hf.height(x, z) });
  const topNear = (x: number, z: number) => {
    let m = -Infinity;
    let near = { d: Infinity, y: -Infinity };
    for (const f of floorV) {
      const d = Math.hypot(f.x - x, f.z - z);
      if (d <= 35) m = Math.max(m, f.y);
      if (d < near.d) near = { d, y: f.y };
    }
    // (no floor within 35 m — the channel's south end: judged against the nearest floor's height all the same)
    return m === -Infinity ? near.y : m;
  };
  // (a solid standing over the ground — D6's slit boxes in the notch, a wall — is no footing there; nor a gap between two
  // narrower than a body: each box widened by the body's radius)
  const near = level.solids.filter((q) => q.box.max.x > -140 && q.box.min.x < 132 && q.box.max.z > 530 && q.box.min.z < 692);
  const covered = (x: number, z: number) => {
    const g = hf.height(x, z);
    return near.some((q) => q.box.max.y > g + 1 && q.box.min.y < g + 1.8 && x > q.box.min.x - 0.35 && x < q.box.max.x + 0.35 && z > q.box.min.z - 0.35 && z < q.box.max.z + 0.35);
  };
  const foot = (x: number, z: number): { y: number } | null => {
    if (covered(x, z)) return null;
    const w = W.waterAt(x, z);
    if (w && w.depth >= 0.8) return null;
    if (!realStandable(hf, x, z)) return null;
    return { y: w ? w.surfaceY : hf.height(x, z) };
  };
  const rec = FOREST_GROUND_OF.get(level);
  const edited = new Set(rec?.edited ?? []);
  const onRidge = (x: number, z: number) => {
    const t = level.terrain;
    const c = Math.floor((x - t.originX) / t.cellSize);
    const r = Math.floor((z - t.originZ) / t.cellSize);
    return [0, 1, t.cols, t.cols + 1].every((o) => edited.has(r * t.cols + c + o));
  };
  const scan = (x0: number, x1: number, z0: number, z1: number, limit = 6, only?: (x: number, z: number) => boolean) => {
    const out: string[] = [];
    let n = 0;
    for (let z = z0; z <= z1 + 1e-9; z += 0.5)
      for (let x = x0; x <= x1 + 1e-9; x += 0.5) {
        if (inside(x, z) || segD(x, z) <= 1.5 || (only && !only(x, z))) continue;
        const f = foot(x, z);
        if (!f) continue;
        const top = topNear(x, z);
        if (top === -Infinity || f.y >= top + 8.2) continue;
        n++;
        if (out.length < limit) out.push(`(${x}, ${f.y.toFixed(2)}, ${z}) under ${(top + 8.2).toFixed(1)}`);
      }
    if (n > out.length) out.push(`… ${n} in all`);
    return out;
  };
  // (west: from the floor's west edge out 40 m, the stair top's row to the village's; east: the floor's east edge to the
  // east wall's top, the fall to the village bank; the ridge: its own cells, the stair top's east side)
  const xw = Math.min(...bounds.map((b) => b.x));
  const xe = Math.max(...bounds.filter((b) => b.z < 676).map((b) => b.x));
  return {
    // (the west from the stair top's corner to the village's: its south-west corner and its north end are the south and
    // north edges' — the stair's retreat and the village's opening)
    west: scan(xw - 40, Math.max(...bounds.filter((b) => b.x < 0).map((b) => b.x)), 564, 682),
    // (south of the bounds' south edge the east is the channel's side of the spur only: west of the crest there is the stair
    // top's floor — the south edge's retreat)
    east: scan(xe, 128, 538, 676, 6, (x, z) => z >= 562 || x > (rec?.crest.reduce((b, c) => (Math.abs(c.z - z) < Math.abs(b.z - z) ? c : b), rec.crest[0])?.x ?? 64)),
    ridge: scan(44, 76, 534, 548, 6, onRidge),
    bounds,
    floorPoly,
  };
}

/** THE FALL at the channel's south end (the lead's 038b3eca: the river was a way round the forest — the upper reach's water
 *  hung over the fall's face and he swam up it): (a) no water of the upper reach over a bed lower than 2.6 m under it within
 *  8 m of the lip (no column to swim up; the lip row's own 2.5 m); (b) the plunge pool: no footing (water under 0.8 m) in the
 *  lower reach within 6 m of the fall's foot, away from its shore (every point 1.5 m round it in the reach's water); (c) every
 *  point south of the lip where a body stands, swims or water-runs, within 35 m of where the upper reach's water begins,
 *  stands under that water's lowest bed by the shared table's lip reach with Phase at that distance + 1.5 m (8.2 m close to
 *  it) — or higher than it plus 2 m (the ridge's and the east wall's tops: their own tests) */
export function fallCheck(level: Level): { issues: string[]; lipBed: number; highest: string; pool: number; above: string[] } {
  const hf = new Heightfield(level.terrain);
  const W = new PhysicsWorld(level);
  const F = FOREST_GROUND;
  const fall = level.falls?.find((f) => Math.abs(f.lip.z - F.channel.z0) < 2 && f.lip.x > 66 && f.lip.x < 92);
  if (!fall) return { issues: ["no fall at the channel's south end"], lipBed: NaN, highest: '', pool: NaN, above: [] };
  const issues: string[] = [];
  const upper = (w: { surfaceY: number } | null) => !!w && Math.abs(w.surfaceY - fall.lip.y) <= 0.6;
  const lower = (w: { surfaceY: number } | null) => !!w && Math.abs(w.surfaceY - fall.foot.y) <= 0.6;
  // (a) the upper reach's water near the lip: its lowest bed, and no deep column
  let lipBed = Infinity;
  const up: { x: number; z: number }[] = [];
  for (let z = fall.lip.z - 6; z <= fall.lip.z + 8; z += 0.25)
    for (let x = 66; x <= 94; x += 0.25) {
      const w = W.waterAt(x, z);
      if (!upper(w)) continue;
      const bed = hf.height(x, z);
      up.push({ x, z });
      lipBed = Math.min(lipBed, bed);
      if (w!.surfaceY - bed > 2.6 && z <= fall.lip.z + 2) issues.push(`the upper reach's water ${(w!.surfaceY - bed).toFixed(1)} m deep over the fall at (${x}, ${z})`);
    }
  // (b) the plunge pool
  let pool = Infinity;
  for (let z = fall.foot.z - 8; z <= fall.lip.z; z += 0.25)
    for (let x = 66; x <= 94; x += 0.25) {
      const w = W.waterAt(x, z);
      if (!lower(w) || Math.hypot(x - fall.foot.x, z - fall.foot.z) > 6) continue;
      if (![[1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]].every(([dx, dz]) => lower(W.waterAt(x + dx, z + dz)))) continue;
      pool = Math.min(pool, w!.depth);
      if (w!.depth < 0.8 && !issues.some((s) => s.startsWith('footing in the plunge pool'))) issues.push(`footing in the plunge pool at (${x}, ${hf.height(x, z).toFixed(2)}, ${z}): ${w!.depth.toFixed(2)} m of water`);
    }
  // (c) the lip rule
  let highest = '';
  let hy = -Infinity;
  // (points ABOVE the lip with an open line within 35 m: not the lip rule's — a drop, not a climb — listed for the movement
  // coder's real player)
  const above: string[] = [];
  let nAbove = 0;
  for (let z = fall.lip.z - 40; z <= fall.lip.z; z += 0.5)
    for (let x = 50; x <= 110; x += 0.5) {
      const w = W.waterAt(x, z);
      let y: number;
      if (w && !upper(w)) y = w.surfaceY;
      else if (!w && realStandable(hf, x, z)) y = hf.height(x, z);
      else continue;
      // (the nearest upper water he could land in on an open line: a line crossing rock higher than a jump from it rises —
      // the table's reach at that distance + 1.5 m over its start, and 1.5 m over the lip — is no line: the spur's south
      // end, the east wall's flank)
      let d = Infinity;
      for (const u of up) {
        const du = Math.hypot(u.x - x, u.z - z);
        if (du >= d || du > 35) continue;
        let open = true;
        for (let s = 0.5; s < du - 2; s += 0.5) {
          const g = hf.height(x + ((u.x - x) * s) / du, z + ((u.z - z) * s) / du);
          if (g > Math.max(y + lipReachPhaseMirror(du) + 1.5, lipBed + 1.5)) {
            open = false;
            break;
          }
        }
        if (open) d = du;
      }
      if (d > 35) continue;
      if (y >= lipBed) {
        if (above.length < 4) above.push(`(${x}, ${y.toFixed(2)}, ${z}) at ${d.toFixed(1)} m`);
        nAbove++;
        continue;
      }
      const need = lipReachPhaseMirror(d) + 1.5;
      if (y + need > hy) [hy, highest] = [y + need, `(${x}, ${y.toFixed(2)}, ${z}) at ${d.toFixed(1)} m: the lip's bed ${(lipBed - y).toFixed(2)} m over it, ${need.toFixed(2)} needed`];
      if (y > lipBed - need && issues.filter((s) => s.startsWith('within reach')).length < 6) issues.push(`within reach of the lip (bed ${lipBed.toFixed(2)}): (${x}, ${y.toFixed(2)}, ${z}) at ${d.toFixed(1)} m`);
    }
  if (nAbove > above.length) above.push(`… ${nAbove} in all`);
  return { issues, lipBed, highest, pool, above };
}

/** THE HIGH GROUND BESIDE THE BRINK (the lead's ruling on the movement coder's rows on 0013b431: a body PLACED on the ridge's
 *  foot, the east flank or leg 3's hillside drops or Phases over the fall's brink into the channel — closed only while that
 *  ground is unreached): the three named regions, and a flood over leg 3's side of the stair top (z 378 … 566) with the
 *  shared table's lip reach (base and Phase kits) from every leg-3 path point and the stair top — terrain vertices a body
 *  stands on (or swims at), and every solid's top — must reach no cell of them; each region's least slack (how far its
 *  lowest-reached hop falls short of the table) is reported against the rules' usual 1.5 m. A hop is open unless rock along
 *  its line stands higher than a jump from it rises (the table's reach + 1.5 over its start, and 1.5 over its landing). */
export const FOREST_HIGH_GROUND = [
  // (listed, not asserted: reachable with Phase from the stair's top flight across open low ground — it must lead nowhere)
  // (their ground 60 … 70 m: the knife over the plateau's north end is not the plateau)
  { name: "leg 3's terrace", x0: 34, x1: 78, z0: 434, z1: 470, y: 60, y1: 70, assert: false },
  { name: "leg 3's hillside plateau", x0: 62, x1: 78, z0: 470, z1: 531, y: 60, y1: 70, assert: false },
  { name: "the ridge's foot", x0: 64, x1: 80, z0: 531, z1: 552, y: 62, y1: Infinity, assert: true },
  { name: 'the east flank', x0: 84, x1: 130, z0: 529, z1: 541, y: 56, y1: Infinity, assert: true },
  // (and what they would open: the channel's water above the fall)
  { name: 'the channel above the fall', x0: 74, x1: 90, z0: 538, z1: 566, y: 61, y1: Infinity, assert: true },
] as const;
export function highGroundReached(level: Level, phase: boolean, fromHigh = false): { reached: string[]; listed: string[]; nodes: number; seeds: number; slack: string[] } {
  const hf = new Heightfield(level.terrain);
  const W = new PhysicsWorld(level);
  const X0 = -10;
  const X1 = 132;
  const Z0 = 378;
  const Z1 = 566;
  const nodes: { x: number; z: number; y: number }[] = [];
  for (let z = Z0; z <= Z1; z += 2)
    for (let x = X0; x <= X1; x += 2) {
      const w = W.waterAt(x, z);
      if (w) nodes.push({ x, z, y: w.surfaceY });
      else if (realStandable(hf, x, z)) nodes.push({ x, z, y: hf.height(x, z) });
    }
  for (const q of level.solids) {
    // (a slide-off top is no place to stand: the ridge outside the Ronin's fort, `roninLedge.ts`, is capped with them from end to end; the real player got
    // no foothold on it in 16,000 drops, `roninLedge.test.ts`)
    if (q.slideTop) continue;
    const b = q.box;
    if (b.max.x < X0 || b.min.x > X1 || b.max.z < Z0 || b.min.z > Z1 || b.max.y > 200 || b.max.x - b.min.x < 0.5 || b.max.z - b.min.z < 0.5) continue;
    for (const [x, z] of [[(b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2], [b.min.x + 0.25, b.min.z + 0.25], [b.max.x - 0.25, b.min.z + 0.25], [b.min.x + 0.25, b.max.z - 0.25], [b.max.x - 0.25, b.max.z - 0.25]]) nodes.push({ x, z, y: b.max.y });
  }
  const reachD = phase ? 35 : 25;
  const lip = phase ? lipReachPhaseMirror : lipReachMirror;
  // (buckets of 8 m)
  const B = new Map<string, number[]>();
  const key = (x: number, z: number) => `${Math.floor(x / 8)},${Math.floor(z / 8)}`;
  nodes.forEach((n, i) => {
    const k = key(n.x, n.z);
    (B.get(k) ?? B.set(k, []).get(k)!).push(i);
  });
  const seen = new Uint8Array(nodes.length);
  const from = new Int32Array(nodes.length).fill(-1);
  const queue: number[] = [];
  let seeds = 0;
  const seedAt = (x: number, z: number) => {
    let best = -1;
    let bd = 2.5;
    for (let i = 0; i < nodes.length; i++) {
      const d = Math.hypot(nodes[i].x - x, nodes[i].z - z);
      if (d < bd && Math.abs(nodes[i].y - hf.height(x, z)) < 1.5) [best, bd] = [i, d];
    }
    if (best >= 0 && !seen[best]) {
      seen[best] = 1;
      queue.push(best);
      seeds++;
    }
  };
  for (const p of level.paths ?? [])
    for (let k = 1; k < p.points.length; k++) {
      const a = p.points[k - 1];
      const b = p.points[k];
      const L = Math.hypot(b.x - a.x, b.z - a.z);
      for (let s = 0; s <= L; s += 2) {
        const x = a.x + ((b.x - a.x) * s) / L;
        const z = a.z + ((b.z - a.z) * s) / L;
        if (z >= Z0 && z <= Z1 && x >= X0 && x <= X1) seedAt(x, z);
      }
    }
  seedAt(22, 563);
  // (fromHigh: every node of the listed regions seeded too — as if reached — so the flood proves they lead nowhere)
  if (fromHigh)
    nodes.forEach((n, i) => {
      if (seen[i] || !FOREST_HIGH_GROUND.some((R) => !R.assert && n.x >= R.x0 && n.x <= R.x1 && n.z >= R.z0 && n.z <= R.z1 && n.y >= R.y && n.y <= R.y1)) return;
      seen[i] = 1;
      queue.push(i);
      seeds++;
    });
  const open = (a: { x: number; z: number; y: number }, b: { x: number; z: number; y: number }, d: number, rise: number) => {
    const top = Math.max(a.y + rise + 1.5, b.y + 1.5);
    for (let s = 0.5; s < d - 1.5; s += 1) if (hf.height(a.x + ((b.x - a.x) * s) / d, a.z + ((b.z - a.z) * s) / d) > top) return false;
    return true;
  };
  while (queue.length) {
    const i = queue.pop()!;
    const a = nodes[i];
    const r = Math.ceil(reachD / 8);
    const bx = Math.floor(a.x / 8);
    const bz = Math.floor(a.z / 8);
    for (let ox = -r; ox <= r; ox++)
      for (let oz = -r; oz <= r; oz++)
        for (const j of B.get(`${bx + ox},${bz + oz}`) ?? []) {
          if (seen[j]) continue;
          const b = nodes[j];
          const d = Math.hypot(b.x - a.x, b.z - a.z);
          if (d > reachD) continue;
          const rise = lip(d);
          if (b.y - a.y > rise) continue;
          if (!open(a, b, d, rise)) continue;
          seen[j] = 1;
          from[j] = i;
          queue.push(j);
        }
  }
  const reached: string[] = [];
  const listed: string[] = [];
  for (const R of FOREST_HIGH_GROUND) {
    const hit = nodes.map((n, i) => i).filter((i) => seen[i] && nodes[i].x >= R.x0 && nodes[i].x <= R.x1 && nodes[i].z >= R.z0 && nodes[i].z <= R.z1 && nodes[i].y >= R.y && nodes[i].y <= R.y1);
    if (!hit.length) continue;
    // (the hop chain into the region, from its seed)
    const chain: string[] = [];
    for (let k = hit[0], n = 0; k >= 0 && n < 12; k = from[k], n++) chain.unshift(`(${nodes[k].x.toFixed(1)}, ${nodes[k].y.toFixed(1)}, ${nodes[k].z.toFixed(1)})`);
    (R.assert ? reached : listed).push(`${R.name}: ${hit.length} reached, by ${chain.join(' → ')}`);
  }
  // (each region's least slack: over its nodes, the least (its height − a reached node's − the table's reach) on an open line)
  const slack: string[] = [];
  for (const R of FOREST_HIGH_GROUND) {
    let least = Infinity;
    let at = '';
    nodes.forEach((b, j) => {
      if (seen[j] || b.x < R.x0 || b.x > R.x1 || b.z < R.z0 || b.z > R.z1 || b.y < R.y || b.y > R.y1) return;
      const bx = Math.floor(b.x / 8);
      const bz = Math.floor(b.z / 8);
      const r = Math.ceil(reachD / 8);
      for (let ox = -r; ox <= r; ox++)
        for (let oz = -r; oz <= r; oz++)
          for (const i of B.get(`${bx + ox},${bz + oz}`) ?? []) {
            if (!seen[i]) continue;
            const a = nodes[i];
            const d = Math.hypot(b.x - a.x, b.z - a.z);
            if (d > reachD) continue;
            const rise = lip(d);
            const sl = b.y - a.y - rise;
            if (sl >= least || !open(a, b, d, rise)) continue;
            least = sl;
            at = `(${b.x.toFixed(1)}, ${b.y.toFixed(1)}, ${b.z.toFixed(1)}) from (${a.x.toFixed(1)}, ${a.y.toFixed(1)}, ${a.z.toFixed(1)}) at ${d.toFixed(1)} m`;
          }
    });
    slack.push(`${R.name} +${least.toFixed(2)} m at ${at}`);
  }
  return { reached, listed, nodes: nodes.length, seeds, slack };
}

describe('the high ground beside the brink: unreached', () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, () => {
      const L = oldValley(() => buildJourney(seed));
      for (const phase of [false, true])
        for (const fromHigh of [false, true]) {
          const r = highGroundReached(L, phase, fromHigh);
          const tag = `${phase ? 'Phase' : 'base'}${fromHigh ? ', from the hillside and terrace too' : ''}`;
          console.log(`HIGH GROUND seed ${seed} ${tag}: ${r.seeds} seeds, ${r.nodes} nodes; asserted: ${r.reached.length ? r.reached.join('; ') : 'none reached'}; listed: ${r.listed.length ? r.listed.join('; ') : 'none reached'}; least slack: ${r.slack.join('; ')}`);
          expect(r.reached, tag).toEqual([]);
        }
    }, T);
});

describe('the fall: no way up from the lower reach', () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, () => {
      const r = fallCheck(buildJourney(seed));
      console.log(`THE FALL seed ${seed}: the upper reach's water begins over a bed at ${r.lipBed.toFixed(2)}; the plunge pool ≥ ${r.pool.toFixed(2)} m deep; the least slack below: ${r.highest}; standable above the lip on an open line within 35 m: ${r.above.length ? r.above.join('; ') : 'none'}`);
      expect(r.issues).toEqual([]);
    }, T);
});

/** THE APRONS (the lead's e348aa44: the hunt's arrival test found standable bands 1.4–5.4 m over the floor where no hunter
 *  can arrive — its appear point must be within −2 … +6 m of his feet, near level): inside the hunt's bounds (the walker's
 *  floor's outline without a hunt), no terrain point a body stands on (≤ 52°, the motor's 50.74 with the river side's margin;
 *  not in water ≥ 0.8 m deep) and steeper than 31° stands more than 2.0 m over the nearest point ≤ 31° and lower than it
 *  within 8 m (the movement coder's measure: "above the nearest flatter, lower floor within 8 m"), sampled every 1 m —
 *  unless a point ≤ 31° within 8 m stands within −2 … +6 m of it (a hunter's appear window: the run gap's rims, level with
 *  the floor beyond them over the gap's channel), or it is out of reach (8.2 m or more over the highest walker's floor
 *  within 35 m: the faces' tops the bounds take in, 3 m into the rock). */
export function apronsAbove(level: Level): { cells: string[]; n: number } {
  const hf = new Heightfield(level.terrain);
  const W = new PhysicsWorld(level);
  const hunts = (level as Level & { hunts?: { bounds: { x: number; z: number }[] }[] }).hunts;
  const B = hunts?.[0]?.bounds?.length ? hunts[0].bounds : forestFloorOutline(level, forestWalkerFloor(level)).polygon;
  const inside = (x: number, z: number) => {
    let c = false;
    for (let i = 0, j = B.length - 1; i < B.length; j = i++) if (B[i].z > z !== B[j].z > z && x < ((B[j].x - B[i].x) * (z - B[i].z)) / (B[j].z - B[i].z) + B[i].x) c = !c;
    return c;
  };
  const xs = B.map((b) => b.x);
  const zs = B.map((b) => b.z);
  const floor = forestWalkerFloor(level);
  const floorV: { x: number; z: number; y: number }[] = [];
  for (let z = 520; z <= 738; z += 2) for (let x = -130; x <= 88; x += 2) if (floor(x, z)) floorV.push({ x, z, y: hf.height(x, z) });
  const topNear = (x: number, z: number) => {
    let m = -Infinity;
    for (const f of floorV) if (Math.abs(f.z - z) <= 35 && Math.hypot(f.x - x, f.z - z) <= 35) m = Math.max(m, f.y);
    return m;
  };
  const cells: string[] = [];
  let n = 0;
  for (let z = Math.ceil(Math.min(...zs)); z <= Math.max(...zs); z += 1)
    for (let x = Math.ceil(Math.min(...xs)); x <= Math.max(...xs); x += 1) {
      if (!inside(x, z)) continue;
      const s = hf.slopeDeg(x, z);
      if (s > 52 || s <= 31) continue;
      const w = W.waterAt(x, z);
      if (w && w.depth >= 0.8) continue;
      const y = hf.height(x, z);
      let dh = Infinity;
      let dBest = Infinity;
      let window = false;
      for (let dz = -8; dz <= 8; dz += 0.5)
        for (let dx = -8; dx <= 8; dx += 0.5) {
          const d2 = dx * dx + dz * dz;
          if (d2 > 64) continue;
          if (hf.slopeDeg(x + dx, z + dz) > 31) continue;
          const g = hf.height(x + dx, z + dz);
          if (g >= y - 2 && g <= y + 6) window = true;
          if (g >= y || d2 >= dBest) continue;
          [dBest, dh] = [d2, y - g];
        }
      if (dh <= 2.0 || dh === Infinity || window) continue;
      if (y >= topNear(x, z) + 8.2) continue;
      n++;
      if (cells.length < 8) cells.push(`(${x}, ${y.toFixed(2)}, ${z}) at ${s.toFixed(0)}°, ${dh.toFixed(2)} m over the floor ${Math.sqrt(dBest).toFixed(1)} m away`);
    }
  return { cells, n };
}

describe("the aprons: every standable point within a hunter's arrival", () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, () => {
      const r = apronsAbove(buildJourney(seed));
      console.log(`APRONS seed ${seed}: ${r.n} points${r.n ? `: ${r.cells.join('; ')}` : ''}`);
      expect(r.cells).toEqual([]);
    }, T);
});

describe('the three edges: no footing beyond the hunt', () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, () => {
      // (without the hunters' forest: the hunt ends at the new valley's cliff now, z 658, and there is no cliff in the old valley. Its edges
      // are then judged by the walker's floor's own outline, `beyondBounds`; the notch is shut with it, as in `both`)
      const old = () => oldValley(() => withoutHunt(() => buildJourney(seed)));
      FOREST_WEST_FOOT.on = false;
      let off: Level;
      try {
        off = old();
      } finally {
        FOREST_WEST_FOOT.on = true;
      }
      const on = old();
      const r = beyondBounds(on);
      // (the FLAT floor — the walker's floor's vertices ≤ 31°, with the west foot off — and everything on it: identical with it
      // on; the walker's floor's apron west of it (38–51°, the lead's e348aa44) is the face's now, so the walker's floor
      // itself does move there: counted, not asserted)
      const fOff = forestWalkerFloor(off);
      const fOn = forestWalkerFloor(on);
      const hOff = new Heightfield(off.terrain);
      const t = on.terrain;
      let floorDiff = 0;
      let flatLost = 0;
      let insideDiff = 0;
      let raised = 0;
      const inB = (x: number, z: number) => {
        let c = false;
        const P = r.floorPoly;
        for (let i = 0, j = P.length - 1; i < P.length; j = i++) if (P[i].z > z !== P[j].z > z && x < ((P[j].x - P[i].x) * (z - P[i].z)) / (P[j].z - P[i].z) + P[i].x) c = !c;
        return c;
      };
      for (let z = 520; z <= 738; z += 2)
        for (let x = -130; x <= 88; x += 2) {
          if (fOff(x, z) !== fOn(x, z)) floorDiff++;
          // (the forest's floor: to its north edge, z 684 — north of it the village's ground, open, reached from the village)
          if (z <= 684 && fOff(x, z) && !fOn(x, z) && hOff.slopeDeg(x, z) <= 31) flatLost++;
        }
      // (the hunt's records are placed after this edit, on its ground — the journey coder's post-stretch jobs: a hunter whose
      // post stood on the apron moves to the flat floor beside it. Listed, not asserted: the journey coder's own tests judge
      // them; the trails' design points are fixed)
      const huntOn: string[] = [];
      const offE = new Map(off.spawns.enemies.map((e) => [e.id, e]));
      for (const e of on.spawns.enemies) {
        const o = offE.get(e.id);
        const d = o ? Math.hypot(o.pos.x - e.pos.x, o.pos.z - e.pos.z) : Infinity;
        if (d > 0.01) huntOn.push(`enemy ${e.id} ${d === Infinity ? 'new' : `${d.toFixed(1)} m`}`);
      }
      for (let k = 0; k < t.heights.length; k++) {
        const d = t.heights[k] - off.terrain.heights[k];
        if (Math.abs(d) < 1e-9) continue;
        const x = t.originX + (k % t.cols) * t.cellSize;
        const z = t.originZ + Math.floor(k / t.cols) * t.cellSize;
        if (d < 0) insideDiff += 1000;
        if (inB(x, z)) insideDiff++;
        else raised++;
      }
      console.log(`THREE EDGES seed ${seed}: west ${r.west.length ? r.west.join('; ') : '0'}; east ${r.east.length ? r.east.join('; ') : '0'}; ridge ${r.ridge.length ? r.ridge.join('; ') : '0'}; the west foot raised ${raised} vertices outside the walker's floor, ${insideDiff} inside it (or lowered); the walker's floor ${floorDiff} vertices different (its apron), ${flatLost} of its flat floor lost; enemies moved: ${huntOn.length ? huntOn.join(', ') : 'none'}`);
      expect(insideDiff, "the west foot changed ground inside the walker's floor").toBe(0);
      expect(flatLost, "the walker's flat floor (≤ 31°) moved").toBe(0);
      expect([...r.west, ...r.east, ...r.ridge]).toEqual([]);
    }, T);
});
