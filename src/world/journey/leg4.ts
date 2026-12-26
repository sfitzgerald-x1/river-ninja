// THE JOURNEY, LEG 4 — the Shogun's mountain (PLAN-leg4.md, approved with the lead's rulings 2026-12-19): the snow road and
// its torii, the bamboo clearing (L1: two phantoms and an archer in a hunter's blind), the brook's plank bridge and stones,
// the mountain village on three terraces (4 houses, the well, the entry torii, the village shrine; the WATCHTOWER archer
// reached by the roof line), the climb (treads, the landing's kerb; L2: a heavy, a phantom and a blade — the last fight),
// the forecourt (the sanmon on the temple's south gate), the garden (lanterns, the pagoda landmark), the gorge stair, THE
// SLOT GORGE (x 50: two faces 4.0 m apart over a 46 m dry pit; Phase in the kit), the far deck and the resume shrine on its
// walk. Frame: +Y up, −X is EAST. Everything from the terrain coder's `LEG4_JOURNEY` (relief.ts) and `LEG4_ROAD`.
import type { Level } from '../../core/contract';
import { journeySakuraMaze, SAKURA_MAZE, SAKURA_MAZE_ON } from './sakuraMaze';
import { box3, yawOf, type Box3, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { TEMPLE_GATE, toriiScale } from '../ascent/kit';
import { LEG4_JOURNEY, KIT_PHASE, FOREST_LOOP_ON, FORTRESS_GROUND_ON, PALACE_GROUND_ON } from '../relief';
import { TRUNK_COLUMN_HEIGHT, trunkBaseRadius } from '../trunks';
import { LEG4_ROAD } from '../relief.draft';
import { Parts, fallenSpan } from './kit';
import { chainArc, chainAt, chainOf } from '../shrines';
import { crossingDeck, feet, fightGround, shrine, torii } from './leg2';
import { AUTUMN_PATCHES_ON, journeyAutumnPatches } from './autumnPatches';
import { CEMETERY, journeyCemetery } from './cemetery';
import { DEN_ON, journeyDen } from './den';
import { CAMPFIRE_FIGHT_ON, campfireFightAfterStretch } from './campfireFight';
import { DEN_FIGHT_ON, denFightAfterStretch } from './denFight';
import { FAR_BANK, FAR_BANK_ON, journeyFarBank } from './farBank';
import { GATES_FORK_ON, journeyGatesFork } from './gatesFork';
import { GATE_TOPS_ON, gateTopsFindAfterStretch, journeyGateTops } from './gateTops';
import { GATES_WOOD_ON, journeyGatesWood } from './leg3';
import { CAMP_WOODS_ON, journeyCampWoods } from './campWoods';
import { EMPRESS_WOODS_ON, journeyEmpressWoods } from './empressWoods';
import { journeyStreamDeck, STREAM_DECK_ON } from './streamDeck';
import { CAMPFIRE_ON, journeyCampfire } from './campfire';
import { journeyLeg1Ambush, LEG1_AMBUSH } from './leg1Ambush';
import { FOREST_FORCE_OMIT, FOREST_LOOP, journeyForestLoop, LOOP_LINE, relocateF3 } from './forestLoop';
import { FORTRESS, journeyFortress } from './fortress';
import { journeySummerSide, SUMMER_SIDE_ON } from './summerSide';
import { journeySummerTown, SUMMER_TOWN_ON } from './summerTown';
import { journeySummerWood, SUMMER_WOOD_ON } from './summerWood';
import type { JourneyCtx, LegStructures } from './types';
import type { PostStretchJob } from '../ascent/journey';
import { AUTUMN_PATH_MAPLES_ON, autumnPathMaplesAfterStretch } from './autumnPathMaples';
import { bossExitsAfterStretch } from './bossExits';
import { appendForestHunters, forestHuntAfterStretch } from './forestHunt';
import { MOURNERS, mournersAfterStretch } from './mourners';
import { addPostStretch } from './postStretch';
import { newValleyAfterStretch } from '../newValley';
import { yardGroveAfterStretch } from './yardGrove';
import { palaceAfterStretch } from './palace/palace';
import { pondCrossingAfterStretch } from './pondCrossing';
import { woodBridgesAfterStretch } from './woodBridge';
import { mausoleumAfterStretch } from './mausoleum';
import { winterFindAfterStretch } from './winterFind';
import { bridgePostsAfterStretch } from './bridgePosts';
import { watchV2AfterStretch } from './watchV2';
import { watchV2FightAfterStretch } from './watchV2Fight';
import { WATCH_V2_ON } from './watchV2On';
import { watchV2WoodsAfterStretch } from './watchV2Woods';
import { RONIN_WAY_WOODS_ON, roninWayWoodsAfterStretch } from './roninWayWoods';
import { TORII_SOLID_ON, toriiSolidAfterStretch } from './toriiSolid';
import { Heightfield } from '../../core/terrain';

type XZ = [number, number];
/** the snow road through the assassin forest: every `LEG4_ROAD` path whose id starts with 'snow-road', in the layout's
 *  order (the terrain coder splits it where its width changes: `snow-road`, `snow-road-narrows-1`, `snow-road-2` …) */
export const SNOW_ROAD_IDS = LEG4_ROAD.filter((p) => p.id.startsWith('snow-road')).map((p) => p.id);
/** THE WHITE ASSASSINS' PURSUIT LINE (contract #406, `ambush.pursuePath`; the lead's ruling: no new path): the forest
 *  road's drawn pieces in walking order, joined end to end — the snow road's start through the loop to the brook bridge. */
export const FOREST_PURSUIT_PATH = ['snow-road', 'snow-road-narrows-1', 'snow-road-2', 'snow-road-narrows-2', 'snow-road-3'];
export const LEG4_ROAD_IDS = [...SNOW_ROAD_IDS, 'brook-bridge', 'village-road', 'climb-flight-1', 'climb-landing', 'climb-flight-2', 'temple-forecourt', 'gorge-stair', 'gorge-entry', 'gorge-far'];
const J = LEG4_JOURNEY;
const GJ = J.gorge;

export const LEG4 = {
  /** the climb's checkpoint with the fortress shell (W0's floor east of flight 2's top; its zone over flight 2's top) */
  climbCheckpoint: { at: [33.5, 713] as [number, number], zone: [22, 711, 30, 716] as [number, number, number, number], toward: [28, 718] as [number, number] },
  groupBase: 260,
  /** THE ASSASSIN FOREST (the user; the lead's plan): ambushes of phantoms on the snow road — sizes in road order; the first
   *  trigger ≥ `firstAt` m of road; member spans ≥ `spacing` m apart; hides `along` m past the trigger, `lateral` m off the
   *  road's line (tried in order), ≥ radius + 6 m from the trigger; every hide and trigger ≥ `shrineClear` from the Village
   *  shrine. The narrows (2.5 m, where the canes come to the road's edge) are the road's own `snow-road-narrows*` pieces */
  forest: { sizes: [3, 3, 3, 2], firstAt: 2, spacing: 25.5, along: [1.2, 1.8, 2.4], lateral: [10.5, 13.5, 16.5, 12, 15], radius: 4, shrineClear: 30.5, fightGrade: 0.167, cane: { along: 1.6, across: 1.5, depth: 7.5 } },
  /** L2 — the climb's landing (the last fight before the gorge) */
  L2: { ground: [24, 700] as XZ, heavy: [24, 703] as XZ, phantom: [20.5, 697.5] as XZ, blade: [27.5, 697.5] as XZ },
  /** THE WATCHTOWER (the lead's ruling: a normal tower moved out of every ground's Phase reach — the terrain coder's spot
   *  `LEG4_JOURNEY.village.tower`, x 51…55.5, z 651…655.5, top 71): World Art's 4.5 m bell-tower straight on the lower
   *  terrace (62), a 7.2 m body + five 0.38 m courses (top 71.1: my 1 m sampling found the brook's floor at (48, 626) within
   *  0.76 m of the 0.8 margin at top 71.0); the archer on the top course. Body 7.7 m (top 71.6): on the FINISHED level
   *  the assembly's terrain passes raise the brook's bank by up to 1.5 m on seed 1 ((46, 628)), which left 0.38 m of the
   *  0.8 margin at 71.1; the roof line still reaches him (the lodging's ridge ≈ 68.2 + Phase's lip 6.70 = 74.9) */
  tower: { h: 7.7 },
  shrines: {
    village: { name: 'Village shrine', x: -6, z: 644, toward: [0, 642] as XZ },
    temple: { name: 'Temple walk shrine', x: (LEG4_JOURNEY.gorge.shrine.x0 + LEG4_JOURNEY.gorge.shrine.x1) / 2, z: (LEG4_JOURNEY.gorge.shrine.z0 + LEG4_JOURNEY.gorge.shrine.z1) / 2, toward: [26, 820] as XZ },
  },
  /** THE FROZEN LAKE (the user, in the garden: "a frozen lake here near the pagoda with a snow covered sakura on an island in
   *  the middle"; the lead: walkable ice — GROUND, no water). The outline, in m from the garden's corner (x0, z0): irregular,
   *  ≈ 34 × 49.5 m, about half the garden's open snow (the lead, from World Art's frames: ice must show all round the island from the forecourt), between the garden's lantern row and the pagoda; the terrain coder cuts the basin `iceDrop` under the
   *  garden with a shore the motor walks and paints its vertices `paint = 5` (World Art: lake ice); the ISLAND (r, rising
   *  `rise` over the ice) carries ONE snow-covered sakura — the leg's one declared species exception (tag 'snow-sakura') */
  lake: {
    outline: [[2, 18], [6, 14.5], [14.5, 14], [16.5, 8], [22, 4.5], [29, 4], [34, 7], [36, 13], [34.5, 20], [31, 24.5], [26, 27.5], [26, 33], [31.5, 37], [34, 43], [31, 49], [23, 53], [14, 53.5], [7, 51], [2.5, 45], [2, 34]] as XZ[],
    iceDrop: 0.3,
    /** THE ISLAND (the palace's loop, the lead's ruling 2026-12-21: the garden's main way crosses the lake over it; a blade
     *  squad holds its top): a flat SQUARE top `top` [dx0, dz0, dx1, dz1] (10 × 10 m) at `rise` over the ice, every side
     *  down to the ice over `side` m (two 2 m cells, ≈ 18°); the terrain coder cuts it */
    island: { top: [10, 24, 20, 34] as [number, number, number, number], rise: 1.3, side: 4 },
    /** main's island, built where `PALACE_GROUND_ON` is off: its tree at its centre */
    round: { dx: 19, dz: 29, r: 3.5, top: 1.5, gentle: -Math.PI / 2 },
    /** the island's one tree, at its NORTH edge (its top clear for the squad) */
    sakura: { dx: 15, dz: 33.3, scale: 1.35, seed: 11, tag: 'snow-sakura' },
    /** THE TWO CROSSINGS (the world coder's `lake-bridge` causeways and the palace's `palace-island-loop`): the only places
     *  a path may come within 3 m of the lake or run on its ice, and the only bridges on it — each a corridor of
     *  rectangles [dx0, dz0, dx1, dz1]: the east from the shore's notch to the island; the west from the island to the
     *  west shore and on south along the 4 m bank strip between the lake and the palace's moat to the hall's bridge */
    crossings: [
      { name: 'east bridge', rects: [[20, 28, 27, 32]] as [number, number, number, number][] },
      { name: 'west bridge', rects: [[-2, 28, 10, 32], [-2, 10, 2, 32]] as [number, number, number, number][] },
    ],
  },
  /** the pagoda (the valley's landmark): ≥ 50 m from the court, the annex and the far deck (the lead), with a collider */
  // (the captain's review: its collision is the VISIBLE building — World Art's five storeys at scale 1.6, axis-aligned
  // (yaw 0): storey i's walls 11.84 − 1.488 i × 9.709 − 1.22 i m from its base (5.12 i) to + 4.272; its eave skirt
  // 16.52 − 1.488 i × 13.6 − 1.22 i m, + 4.272 … + 4.765 (a ledge: Phase reaches the first eave from the ground, so every
  // eave is solid — the pagoda is climbable, its top ≈ ground + 27 m, ≥ 50 m from the court, the annex and the far deck,
  // beyond the furthest Phase jump, 37.91 m); a cap over the top storey. Moved to (−17, 748.5) so its eaves keep ≥ 2 m off the
  // lake's shore)
  pagoda: { x: LEG4_JOURNEY.garden.x0 + 5, z: LEG4_JOURNEY.garden.z0 + 4.5, storeys: 5, tier: 5.12, wall: [11.84, 9.709], eave: [16.52, 13.6], shrink: [1.488, 1.22], wallTop: 4.272, eaveTop: 4.765, cap: 2 },
  /** the gorge's kick cues, alternating from the ENTRY face (the west face: it runs from the entry deck's start) */
  // (the lead's ruling: at every kick of the THREE-kick line from the short start — 2 m before the lip — so the cue says "keep
  // kicking": west 779, east 793, west 807; measured by gorgeStarts.test)
  cues: [{ face: 'west', z: 779 }, { face: 'east', z: 793 }, { face: 'west', z: 807 }] as { face: 'east' | 'west'; z: number }[],
} as const;

export function journeyLeg4(ctx: JourneyCtx): LegStructures {
  const P = new Parts(ctx.terrain, 4, LEG4.groupBase);
  const phys = new PhysicsWorld({ terrain: ctx.terrain, solids: [], zones: [], rivers: [...ctx.ground.rivers] } as unknown as Level);
  const th = (x: number, z: number) => P.hf.height(x, z);
  // (leg 4's own road — `village-road` and `brook-bridge` are leg 2's path ids too: never look them up by id in the layout)
  const pts = (id: string): Vec3[] => (LEG4_ROAD.find((p) => p.id === id)?.points ?? []).map(([x, y, z]) => ({ x, y, z }));
  /** the snow road as one line: its paths joined, duplicate joints dropped */
  const snowRoad = (): Vec3[] => {
    const out: Vec3[] = [];
    for (const id of SNOW_ROAD_IDS) for (const v of pts(id)) if (!out.length || Math.hypot(out[out.length - 1].x - v.x, out[out.length - 1].z - v.z) > 0.05) out.push(v);
    return out;
  };
  const road: Vec3[] = [];
  for (const id of LEG4_ROAD_IDS) for (const v of pts(id)) if (!road.length || Math.hypot(road[road.length - 1].x - v.x, road[road.length - 1].z - v.z) > 0.05) road.push(v);
  P.out.checks.road = road;
  P.out.checks.roadWidth = 4;
  P.out.checks.phase = true;
  const box = (r: { x0: number; x1: number; z0: number; z1: number }, y: number): Box3 => box3(r.x0, y - 1, r.z0, r.x1, y, r.z1);
  P.out.checks.protected = [
    { name: "the Shogun's court", box: box(J.a4.pad, J.Y) },
    ...J.a4.annex.map((a) => ({ name: 'the annex', box: box(a, J.Y) })),
    { name: 'the far deck', box: box(GJ.far, GJ.far.y) },
    { name: "the far deck's walk", box: box(GJ.farExt, GJ.farExt.y) },
  ];
  P.out.checks.enemyKeepOut = [
    { name: "the Shogun's court walls", box: box(J.a4.pad, J.Y), d: 40 },
    { name: 'the far deck', box: box(GJ.far, GJ.far.y), d: 40 },
    { name: 'the gorge stair', box: box(GJ.stair, GJ.stair.y1), d: 30 },
    { name: "the gorge's entry deck", box: box(GJ.entry, GJ.entry.y), d: 30 },
    { name: 'the way-back ramp', box: box({ x0: GJ.ramp.x0, x1: GJ.ramp.x1, z0: GJ.ramp.zFoot, z1: GJ.ramp.zTop }, GJ.ramp.yFoot), d: 30 },
  ];
  /** treads along a straight flight a → b (axis z), each centred on the line, `w` wide (+ 0.3 m each side) */
  const flight = (name: string, a: Vec3, b: Vec3, w: number) => {
    const steps = Math.max(1, Math.ceil(Math.abs(b.y - a.y) / 0.18));
    for (let i = 0; i < steps; i++) {
      const t0 = i / steps;
      const t1 = (i + 1) / steps;
      const z0 = a.z + (b.z - a.z) * t0;
      const z1 = a.z + (b.z - a.z) * t1;
      const xc = a.x + (b.x - a.x) * (t0 + t1) * 0.5;
      const top = Math.round((a.y + (b.y - a.y) * t1) * 1000) / 1000;
      const hw = w / 2 + 0.3;
      const g = P.range(xc - hw, Math.min(z0, z1), xc + hw, Math.max(z0, z1));
      P.solid(box3(xc - hw, Math.min(g.min, top) - 0.6, Math.min(z0, z1), xc + hw, top, Math.max(z0, z1)), 'stone', { tag: 'temple-step', key: `${name}-${i}` });
    }
    P.out.paths.push({ id: name, points: [a, b], width: w, surface: 'stairs', main: true });
  };

  // ---------------------------------------------------------------------------------- the snow road and the clearing
  {
    const sr = snowRoad();
    // a snow torii on the road past the great stair (> 40 m from A3's seal: its posts' tops are within Phase reach of the
    // line inside that), lanterns every ≈ 25 m on alternating verges
    // (placed by measurement, not by a road point: the first spot along the road where both posts stand ≥ KIT_PHASE.lipMax
    // + 3 m from the line — a road that wanders cannot bring it back inside; rn/terrain d56e786 bent the snow road)
    const gi = ctx.info.grid;
    const containAt = (x: number, z: number) => ctx.info.containD[Math.max(0, Math.min(gi.rows - 1, Math.round((z - gi.originZ) / gi.cellSize))) * gi.cols + Math.max(0, Math.min(gi.cols - 1, Math.round((x - gi.originX) / gi.cellSize)))];
    let spot: { x: number; z: number; yaw: number } | null = null;
    for (let i = 1; i < sr.length && !spot; i++) {
      const a = sr[i - 1];
      const b = sr[i];
      const L = Math.hypot(b.x - a.x, b.z - a.z);
      const yaw = yawOf({ x: b.x - a.x, y: 0, z: b.z - a.z });
      for (let t = 0; t <= L && !spot; t += 1) {
        const x = a.x + ((b.x - a.x) * t) / L;
        const z = a.z + ((b.z - a.z) * t) / L;
        const ox = Math.cos(yaw) * 3;
        const oz = -Math.sin(yaw) * 3;
        if (Math.min(containAt(x + ox, z + oz), containAt(x - ox, z - oz), containAt(x, z)) >= KIT_PHASE.lipMax + 3) spot = { x, z, yaw };
      }
    }
    if (spot) torii(P, spot.x, spot.z, spot.yaw, toriiScale(4.4));
    let acc = 0;
    let side = 1;
    for (let k = 1; k < sr.length; k++) {
      const p = sr[k - 1];
      const q = sr[k];
      const L = Math.hypot(q.x - p.x, q.z - p.z);
      const yw = yawOf({ x: q.x - p.x, y: 0, z: q.z - p.z });
      for (let s = 25 - acc; s < L; s += 25) {
        const x = p.x + ((q.x - p.x) * s) / L + Math.cos(yw) * side * 3.4;
        const z = p.z + ((q.z - p.z) * s) / L - Math.sin(yw) * side * 3.4;
        P.decor('stoneLantern', x, z, { yaw: yw, tag: 'snow-road' });
        side = -side;
      }
      acc = (acc + L) % 25;
    }
  }
  // THE ASSASSIN FOREST (the user, 2026-12-19: "a snowy bamboo forrest before you reach the Shogun, full of enemy assassins
  // that are hiding and ready to attack"; the lead's plan, commit 1 on today's road): the snow road from the great stair's
  // top to the brook made a forest — canes wall to wall on both verges (narrowing to the road's edge in two stretches),
  // thicket zones over every grove (they hide the player too), the clearing kept — and THREE AMBUSHES of phantoms (3 + 3 +
  // 2), each its own group hidden deep in the bamboo beside the road (`EnemySpawn.ambush`: the boss coder's phantom ambush),
  // sprung from a road trigger, their member spans ≥ 25 m of road apart, every hide and trigger ≥ 32 m from the Village
  // shrine. They replace L1 (the blind and its archer).
  {
    const sr = snowRoad();
    const ch = chainOf(road);
    const snowEnd = chainArc(ch, sr[sr.length - 1].x, sr[sr.length - 1].z).s;
    const SH = LEG4.shrines.village;
    const CL = J.clearing;
    // the second clearing (the terrain coder's `forest-clearing-2`, on the lengthened road) is kept clear like the first
    const CL2 = (J as { clearing2?: { x0: number; z0: number; x1: number; z1: number } }).clearing2;
    // the narrows: the arcs of the road's own `snow-road-narrows*` pieces (2.5 m: half 1.25)
    const narrows = SNOW_ROAD_IDS.filter((id) => id.includes('narrows')).map((id) => { const q = pts(id); return [chainArc(ch, q[0].x, q[0].z).s, chainArc(ch, q[q.length - 1].x, q[q.length - 1].z).s] as [number, number]; });
    const F = LEG4.forest;
    const lat = (yaw: number) => ({ x: Math.cos(yaw), z: -Math.sin(yaw) });
    const flat = (x: number, z: number, tol: number) => Math.max(...[[0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]].map(([dx, dz]) => Math.abs(th(x + dx, z + dz) - th(x, z)))) <= tol;
    const dry = (x: number, z: number) => !phys.waterAt(x, z);
    const fights: { x: number; z: number }[] = [];
    let s: number = F.firstAt;
    let hidesEnd = -Infinity;
    for (const [k, size] of F.sizes.entries()) {
      // the trigger: the first arc ≥ s whose hides all fit (walkable, dry, ≥ shrineClear from the shrine, ≥ r + 6 from the trigger,
      // ahead of it on the road) and whose span starts ≥ spacing past the last
      let placed: { at: Vec3; hides: { x: number; z: number; yaw: number }[]; fight: { x: number; z: number } } | null = null;
      for (let t = Math.max(s, hidesEnd + F.spacing - F.along[0]); t <= snowEnd - 2 && !placed; t += 0.5) {
        const a = chainAt(ch, t);
        if (Math.hypot(a.x - SH.x, a.z - SH.z) < F.shrineClear || !dry(a.x, a.z)) continue;
        const hides: { x: number; z: number; yaw: number }[] = [];
        for (let m = 0; m < size; m++) {
          const q = chainAt(ch, t + F.along[m]);
          const L = lat(q.yaw);
          let got: { x: number; z: number; yaw: number } | null = null;
          for (const side of m % 2 ? [-1, 1] : [1, -1])
            for (const off of F.lateral) {
              if (got) break;
              const x = q.x + L.x * side * off;
              const z = q.z + L.z * side * off;
              const d = Math.hypot(x - a.x, z - a.z) - F.radius;
              const ahead = chainArc(ch, x, z).s > t + 0.5;
              if (d >= 6.2 && ahead && flat(x, z, 0.35) && dry(x, z) && Math.hypot(x - SH.x, z - SH.z) >= F.shrineClear && hides.every((h) => Math.hypot(h.x - x, h.z - z) >= 2.5))
                got = { x, z, yaw: yawOf({ x: a.x - x, y: 0, z: a.z - z }) };
            }
          if (!got) break;
          hides.push(got);
        }
        if (hides.length !== size) continue;
        // and a fight: the levellest 12 × 12 m square on the road between the trigger and the hides, ≤ 9.5° (sampled every
        // 0.5 m, 1 m inside its edges, as the validator does) — or the next arc
        let fight: { x: number; z: number; grade: number } | null = null;
        for (let u = -2; u <= 8; u += 1) {
          const c = chainAt(ch, t + u);
          let g = 0;
          for (let x = c.x - 5; x <= c.x + 5 && g <= F.fightGrade; x += 0.5) for (let z = c.z - 5; z <= c.z + 5; z += 0.5) g = Math.max(g, Math.hypot(th(x + 0.5, z) - th(x, z), th(x, z + 0.5) - th(x, z)) / 0.5); // (the gradient's magnitude, as the validator's slope)
          if (g <= F.fightGrade && (!fight || g < fight.grade)) fight = { x: c.x, z: c.z, grade: g };
        }
        if (!fight) continue;
        placed = { at: { x: a.x, y: th(a.x, a.z), z: a.z }, hides, fight };
        hidesEnd = Math.max(...hides.map((h) => chainArc(ch, h.x, h.z).s));
        s = t;
      }
      if (!placed) break;
      const key = `F${k + 1}`;
      fightGround(P, key, [placed.fight.x, placed.fight.z], true);
      fights.push(placed.fight);
      P.out.squads.push({ key, members: placed.hides.map((h) => ({ kind: 'ninja' as const, class: 'phantom' as const, pos: feet(th, h.x, h.z), yaw: h.yaw, ambush: { at: placed!.at, radius: F.radius } })) });
      // each hide in its own grove: a thicket 5 × 5 m over it and canes round it (what hides it is drawn)
      for (const h of placed.hides) {
        const g = P.range(h.x - 2.5, h.z - 2.5, h.x + 2.5, h.z + 2.5);
        P.out.zones.push({ kind: 'thicket', box: box3(h.x - 2.5, g.min - 0.05, h.z - 2.5, h.x + 2.5, g.max + 3, h.z + 2.5), tag: 'assassin-thicket' });
        for (const [dx, dz] of [[-1.6, -1.2], [1.5, -1.5], [-1.3, 1.6], [1.4, 1.2], [0, -2.1], [-2.1, 0.2], [2.1, -0.1], [0.2, 2.1]]) P.decor('bamboo', h.x + dx, h.z + dz, { tag: 'cane forest' });
      }
    }
    // THE FOREST: canes on both verges from the road's edge + 0.8 m (+ 0.25 m in the two narrow stretches) out to 12 m,
    // ≈ 1.3 m apart, off the clearing, the fight grounds and the water; a thicket zone over every 4 × 4 m cell they fill,
    // merged along the road's verges
    const cells = new Map<string, { i: number; j: number; n: number }>();
    const inFight = (x: number, z: number) => fights.some((f) => Math.abs(x - f.x) < 6.5 && Math.abs(z - f.z) < 6.5);
    const inClearing = (x: number, z: number) => [CL, CL2].some((c) => !!c && x > c.x0 - 0.5 && x < c.x1 + 0.5 && z > c.z0 - 0.5 && z < c.z1 + 0.5);
    let n = 0;
    // (the canes ≈ 1.6 m along × 1.5 m across, out to 7.5 m from the road's edge: the terrain coder's own bamboo walls the
    // road beyond; the leg's decor stays inside its budget on the ≈ 135 m road)
    for (let t = 1; t <= snowEnd; t += F.cane.along) {
      const q = chainAt(ch, t);
      const L = lat(q.yaw);
      const narrow = narrows.some(([a, b]) => t >= Math.min(a, b) && t <= Math.max(a, b));
      const half = narrow ? 1.25 : 2;
      for (const side of [1, -1])
        for (let off = half + (narrow ? 0.25 : 0.8); off <= half + F.cane.depth; off += F.cane.across) {
          const jx = ((Math.sin(t * 12.9898 + off * 78.233) * 43758.5453) % 1) * 0.5;
          const jz = ((Math.sin(t * 39.3468 + off * 11.135) * 24634.6345) % 1) * 0.5;
          const x = q.x + L.x * side * off + jx;
          const z = q.z + L.z * side * off + jz;
          if (chainArc(ch, x, z).d < half + 0.2 || inClearing(x, z) || inFight(x, z) || !dry(x, z) || !flat(x, z, 0.9)) continue;
          if (Math.hypot(x - SH.x, z - SH.z) < 8) continue;
          P.decor('bamboo', x, z, { tag: 'cane forest' });
          n++;
          const ci = Math.floor(x / 4);
          const cj = Math.floor(z / 4);
          const c = cells.get(`${ci},${cj}`) ?? { i: ci, j: cj, n: 0 };
          c.n++;
          cells.set(`${ci},${cj}`, c);
        }
    }
    // thicket cells: ≥ 3 canes, clear of the road (centre ≥ the road's edge + 2.5) and the fight grounds; merged along x
    const ok = [...cells.values()].filter((c) => c.n >= 3 && ((a) => a.d >= (narrows.some(([p, q]) => a.s >= Math.min(p, q) && a.s <= Math.max(p, q)) ? 1.25 : 2) + 2.5)(chainArc(ch, c.i * 4 + 2, c.j * 4 + 2)) && !inFight(c.i * 4 + 2, c.j * 4 + 2) && !inClearing(c.i * 4 + 2, c.j * 4 + 2));
    const rows = new Map<number, number[]>();
    for (const c of ok) rows.set(c.j, [...(rows.get(c.j) ?? []), c.i]);
    for (const [j, is] of rows) {
      is.sort((a, b) => a - b);
      for (let k = 0; k < is.length; ) {
        let e = k;
        while (e + 1 < is.length && is[e + 1] === is[e] + 1) e++;
        const x0 = is[k] * 4;
        const x1 = (is[e] + 1) * 4;
        const g = P.range(x0, j * 4, x1, j * 4 + 4);
        P.out.zones.push({ kind: 'thicket', box: box3(x0, g.min - 0.05, j * 4, x1, g.max + 3, j * 4 + 4), tag: 'cane forest' });
        k = e + 1;
      }
    }
    P.out.checks.forest = { canes: n, ambushes: fights.length };
  }
  // THE FOREST LOOP (forestLoop.ts; the user's decision, the lead's ruling (A)): the snow road with the loop in place of
  // `snow-road-3`; F3's hides re-placed on it (a named move, ids kept); the loop's own structure (F4, F5, the palisade, its
  // canes and thickets, the corridor's clears) is carried on `late` below. Leg 4's own lists above are built as on main.
  const loopRoad: Vec3[] = [];
  for (const id of LEG4_ROAD_IDS)
    for (const v of id === 'snow-road-3' ? LOOP_LINE.map(([x, y, z]) => ({ x, y, z })) : pts(id)) if (!loopRoad.length || Math.hypot(loopRoad[loopRoad.length - 1].x - v.x, loopRoad[loopRoad.length - 1].z - v.z) > 0.05) loopRoad.push(v);
  const oldStretch = pts('snow-road-3').slice(1);
  // (the loop's ground and its structure are ONE feature: with the terrain coder's loop grading switched off — `FOREST_LOOP_ON`,
  // which `lateEdits.test` flips — leg 4 builds as on main: no loop road, F3 where it hid, no loop structure)
  const loopOn = FOREST_LOOP_ON.on;
  const f3 = P.out.squads.find((sq) => sq.key === 'F3');
  const f3Move = loopOn && f3 && !FOREST_FORCE_OMIT.keys.has('F3') ? relocateF3(ctx, f3, loopRoad, LEG4.forest) : null;
  if (f3Move) P.out.checks.f3Moved = f3Move;
  else if (loopOn && f3) {
    // (F3's hides have no place beside the loop on this seed under the rules: F3 is OMITTED here and recorded — never placed in
    // breach of a rule, never thrown; the journey's enemy count is then this seed's)
    // (its group number and id slots RESERVED at its place — every later enemy keeps its id; its fight record goes with it and
    // the forest's ambush count drops by one; the clears its square made stay: the ground there reads as before)
    const at = P.out.squads.indexOf(f3);
    P.out.squads.splice(at, 1);
    (P.out.omittedSquads ??= []).push({ at, size: f3.members.length, key: 'F3' });
    P.out.checks.fights = P.out.checks.fights.filter((f) => f.key !== 'F3');
    if (P.out.checks.forest) P.out.checks.forest = { ...P.out.checks.forest, ambushes: P.out.checks.forest.ambushes - 1 };
    (P.out.checks.forestOmitted ??= []).push({ key: 'F3', why: "no place for its hides beside the loop under the rules" });
  }

  // --------------------------------------------------------------------------------------------------- the brook
  crossingDeck(P, phys, 'brook-bridge', pts('brook-bridge'), 3);
  {
    // stepping stones 4 m downstream (the brook runs east, +x), dry at both ends
    const deck = P.out.checks.bridges.find((b) => b.name === 'brook-bridge');
    const x = deck ? deck.box.max.x + 4 : 6;
    const z0 = deck ? deck.box.min.z : 618;
    const z1 = deck ? deck.box.max.z : 630;
    const spots: { z: number; wet: boolean }[] = [];
    for (let z = z0 - 3; z <= z1 + 3; z += 1.4) spots.push({ z, wet: !!phys.waterAt(x, z) });
    const first = spots.findIndex((q) => q.wet);
    const last = spots.map((q) => q.wet).lastIndexOf(true);
    const boxes = [];
    if (first >= 0) {
      const surf = Math.max(...spots.filter((q) => q.wet).map((q) => phys.waterAt(x, q.z)!.surfaceY));
      for (let k = Math.max(0, first - 1); k <= Math.min(spots.length - 1, last + 1); k++) {
        const z = spots[k].z;
        const g = P.range(x - 0.6, z - 0.6, x + 0.6, z + 0.6);
        boxes.push(P.solid(box3(x - 0.6, g.min - 0.4, z - 0.6, x + 0.6, Math.max(surf + 0.25, g.max + 0.15), z + 0.6), 'rock', { tag: 'stepping-stone', shape: 'cylinder', key: `brook-stone-${k}` }).box);
      }
    }
    P.out.checks.stones.push({ name: 'the brook stones', boxes });
  }

  // ------------------------------------------------------------------------------------------------- the village
  {
    const V = J.village;
    torii(P, V.torii[0], V.torii[2] - 1.5, 0, toriiScale(4.4));
    const [wx, , wz] = V.well;
    P.solid(box3(wx - 0.85, V.west.y - 0.3, wz - 0.85, wx + 0.85, V.west.y + 2.55, wz + 0.85), 'stone', { tag: 'well', key: 'well' });
    // the middle terrace (63): a farmhouse and a storehouse off its 12 × 12 ground (x 17…29, z 653…665) and the road
    // (the farmhouse west of the terrain's view corridor: the middle terrace's eye (23, 64.7, 662) to the court's south edge)
    P.house('farmhouse', 'farm-thatch', 16, 672, 6, 6, 3.4, '+x');
    P.house('village storehouse', 'storehouse', 16, 646, 6, 6, 3.4, '+z');
    // the lower terrace (62): the teahouse and the lodging — the WATCHTOWER's way up (its roof line) — and the tower
    P.house('teahouse', 'teahouse', 42, 669, 10, 7, 3.7, '-x');
    P.house('lodging', 'lodging', 45, 655, 8, 6, 4.3, '-x');
    const TW = V.tower;
    P.house('watchtower', 'bell-tower', (TW.x0 + TW.x1) / 2, (TW.z0 + TW.z1) / 2, TW.x1 - TW.x0, TW.z1 - TW.z0, LEG4.tower.h, '-x');
    P.out.checks.roofLines.push({ name: "the village's roof line", houses: ['teahouse', 'lodging', 'watchtower'], archerOn: 'watchtower' });
    // the snow reeds along the upper terrace's bank (the stealth line past the middle terrace) and in the house lanes
    for (const r of [{ x0: 9.5, z0: 652, x1: 11, z1: 668 }, { x0: 35.5, z0: 660, x1: 37, z1: 676 }]) {
      const g = P.range(r.x0, r.z0, r.x1, r.z1);
      P.out.zones.push({ kind: 'grass', box: box3(r.x0, g.min - 0.05, r.z0, r.x1, g.max + 1.2, r.z1), tag: 'snow-reeds' });
      for (let z = r.z0 + 0.8; z < r.z1; z += 1.6) P.decor('reeds', (r.x0 + r.x1) / 2, z, { scale: 1.3, tag: 'snow' });
    }
    for (const [x, z] of [[3, 650], [24, 668], [40, 662]] as XZ[]) P.decor('stoneLantern', x, z, { tag: 'village-lamp' }); // (standing at grade: the hanging lantern model has no post or bracket — the captain's review)
    // the watchtower archer: alone, on the tower's top, facing north-west over the village road and the climb
    const top = P.ridge(P.out.checks.buildings.find((b) => b.name === 'watchtower')!);
    P.out.squads.push({ key: 'tower', members: [{ kind: 'ninja', class: 'archer', pos: { x: top.x, y: top.y, z: top.z }, yaw: yawOf({ x: 26 - top.x, y: 0, z: 685 - top.z }), watch: [feet(th, 26, 675), feet(th, 24, 694)] }] });
    shrine(P, th, { ...LEG4.shrines.village, zones: [box3(-2.2, V.west.y - 1, 638.5, 2.2, V.west.y + 3, 643.5)] });
  }

  // ---------------------------------------------------------------------------------------------------- the climb
  {
    const f1 = pts('climb-flight-1');
    const f2 = pts('climb-flight-2');
    if (f1.length === 2) flight('climb-flight-1', f1[0], f1[1], 3.6);
    if (f2.length === 2) flight('climb-flight-2', f2[0], f2[1], 3.6);
    // the landing's kerb (0.6 m stone) on every edge whose ground beyond falls ≥ 1.5 m, bar where the flights meet it
    const L = J.landing;
    const edges: { x0: number; x1: number; z0: number; z1: number; out: [number, number] }[] = [
      { x0: L.x0, x1: L.x0 + 0.3, z0: L.z0, z1: L.z1, out: [-2, 0] },
      { x0: L.x1 - 0.3, x1: L.x1, z0: L.z0, z1: L.z1, out: [2, 0] },
      { x0: L.x0, x1: L.x1, z0: L.z0, z1: L.z0 + 0.3, out: [0, -2] },
      { x0: L.x0, x1: L.x1, z0: L.z1 - 0.3, z1: L.z1, out: [0, 2] },
    ];
    let k = 0;
    for (const e of edges) {
      const along = e.x1 - e.x0 > e.z1 - e.z0 ? 'x' : 'z';
      const a0 = along === 'x' ? e.x0 : e.z0;
      const a1 = along === 'x' ? e.x1 : e.z1;
      let run: number | null = null;
      for (let a = a0; a <= a1 + 1e-6; a += 0.5) {
        const px = along === 'x' ? a : (e.x0 + e.x1) / 2;
        const pz = along === 'x' ? (e.z0 + e.z1) / 2 : a;
        const drop = L.y - th(px + e.out[0], pz + e.out[1]) >= 1.5;
        const flightHere = Math.abs(px - 24) < 2.6 && (pz < L.z0 + 0.5 || pz > L.z1 - 0.5);
        const want = drop && !flightHere && a < a1 - 1e-6;
        if (want && run === null) run = a;
        if ((!want || a >= a1 - 1e-6) && run !== null) {
          const b1 = want ? a1 : a;
          if (b1 - run >= 1) {
            const bx = along === 'x' ? box3(run, 0, e.z0, b1, 0, e.z1) : box3(e.x0, 0, run, e.x1, 0, b1);
            const g = P.range(bx.min.x, bx.min.z, bx.max.x, bx.max.z);
            P.solid(box3(bx.min.x, g.min - 0.13, bx.min.z, bx.max.x, L.y + 0.6, bx.max.z), 'stone', { tag: 'kerb', key: `landing-kerb-${k++}` });
          }
          run = null;
        }
      }
    }
    // L2 — the last fight: a heavy (v2), a phantom and a blade on the landing, seen from the first flight's foot
    const K = LEG4.L2;
    fightGround(P, 'L2', K.ground);
    P.out.squads.push({
      key: 'L2',
      members: [
        { kind: 'ninja', class: 'heavy', pos: feet(th, K.heavy[0], K.heavy[1]), yaw: Math.PI },
        { kind: 'ninja', class: 'phantom', pos: feet(th, K.phantom[0], K.phantom[1]), yaw: Math.PI },
        { kind: 'ninja', class: 'blade', pos: feet(th, K.blade[0], K.blade[1]), yaw: Math.PI, patrol: [feet(th, K.blade[0], K.blade[1]), feet(th, 20.5, 703)] },
      ],
    });
  }

  // ------------------------------------------------------------------------------------- the forecourt and the garden
  {
    // the SANMON on the temple's south gate (z 718), where the climb arrives: World Art's pagoda tagged 'temple-gate' and
    // its four round posts (the world coder's `templeGate`, as leg parts)
    const fc = pts('temple-forecourt');
    const gx = fc.length ? fc[0].x : (J.forecourt.pad.x0 + J.forecourt.pad.x1) / 2;
    const gz = J.forecourt.pad.z0 + 1.2;
    P.decor('pagoda', gx, gz, { yaw: 0, scale: 1, tag: 'temple-gate' });
    for (const s of [-1, 1])
      for (const f of [-1, 1]) {
        const px = gx + s * TEMPLE_GATE.postX;
        const pz = gz + f * TEMPLE_GATE.postZ;
        const r = TEMPLE_GATE.postD / 2;
        const g = P.range(px - r, pz - r, px + r, pz + r);
        P.solid(box3(px - r, g.min - 0.6, pz - r, px + r, g.max + TEMPLE_GATE.postH, pz + r), 'wood', { tag: 'temple-gate-post', shape: 'cylinder' });
      }
    // the garden (68, 10 m under the court): stone lanterns along its walk, the PAGODA landmark with its collider
    const Gd = J.garden;
    for (const [fx, fz] of [[0.25, 0.1], [0.767, 0.233], [0.55, 0.43], [0.7, 0.6], [0.82, 0.1], [0.3, 0.958]] as XZ[]) P.decor('stoneLantern', Gd.x0 + (Gd.x1 - Gd.x0) * fx, Gd.z0 + (Gd.z1 - Gd.z0) * fz, { tag: 'garden' });
    const Pg = LEG4.pagoda;
    const g = P.range(Pg.x - Pg.wall[0] / 2, Pg.z - Pg.wall[1] / 2, Pg.x + Pg.wall[0] / 2, Pg.z + Pg.wall[1] / 2);
    const gy = th(Pg.x, Pg.z);
    P.decor('pagoda', Pg.x, Pg.z, { y: gy, yaw: 0, scale: 1.6, tag: 'landmark' });
    for (let i = 0; i < Pg.storeys; i++) {
      const base = gy + Pg.tier * i;
      const wx = (Pg.wall[0] - Pg.shrink[0] * i) / 2;
      const wz = (Pg.wall[1] - Pg.shrink[1] * i) / 2;
      const ex = (Pg.eave[0] - Pg.shrink[0] * i) / 2;
      const ez = (Pg.eave[1] - Pg.shrink[1] * i) / 2;
      // the storey's walls (from the eave below's top, so no gap under them), then its eave ledge
      P.solid(box3(Pg.x - wx, i === 0 ? g.min - 0.6 : base - (Pg.tier - Pg.eaveTop), Pg.z - wz, Pg.x + wx, base + Pg.wallTop, Pg.z + wz), 'wood', { tag: 'pagoda', key: `pagoda-storey-${i}` });
      P.solid(box3(Pg.x - ex, base + Pg.wallTop, Pg.z - ez, Pg.x + ex, base + Pg.eaveTop, Pg.z + ez), 'roof', { tag: 'pagoda', key: `pagoda-eave-${i}` });
      if (i === Pg.storeys - 1) P.solid(box3(Pg.x - wx * 0.6, base + Pg.eaveTop, Pg.z - wz * 0.6, Pg.x + wx * 0.6, base + Pg.eaveTop + Pg.cap, Pg.z + wz * 0.6), 'roof', { tag: 'pagoda', key: 'pagoda-cap' });
    }
    // THE FROZEN LAKE: its outline and island for the terrain coder's basin and ice paint; the ground's undergrowth and trees
    // cleared off the ice (scanlines, 1 m); the island's sakura — decor + its trunk column, as the finished level's every tree
    const L = LEG4.lake;
    const outline = L.outline.map(([dx, dz]) => [Gd.x0 + dx, Gd.z0 + dz] as XZ);
    const zs = outline.map((q) => q[1]);
    for (let z = Math.floor(Math.min(...zs)); z < Math.max(...zs); z += 1) {
      const xs: number[] = [];
      for (let i = 0; i < outline.length; i++) {
        const [ax, az] = outline[i];
        const [bx, bz] = outline[(i + 1) % outline.length];
        for (const zz of [z, z + 1]) if ((az <= zz) !== (bz <= zz)) xs.push(ax + ((zz - az) / (bz - az)) * (bx - ax));
      }
      if (xs.length >= 2) P.clear(Math.min(...xs) - 0.5, z, Math.max(...xs) + 0.5, z + 1, { trees: true, undergrowth: true, zones: false });
    }
    const iceY = Gd.y - L.iceDrop;
    const [t0x, t0z, t1x, t1z] = L.island.top;
    const square = PALACE_GROUND_ON.on;
    const isle = square ? { x: Gd.x0 + (t0x + t1x) / 2, z: Gd.z0 + (t0z + t1z) / 2 } : { x: Gd.x0 + L.round.dx, z: Gd.z0 + L.round.dz };
    const rect = ([a, b, c, d]: [number, number, number, number], grow = 0) => box3(Gd.x0 + a - grow, iceY - 2, Gd.z0 + b - grow, Gd.x0 + c + grow, iceY + 6, Gd.z0 + d + grow);
    const sk = L.sakura;
    const sx = square ? Gd.x0 + sk.dx : isle.x;
    const sz = square ? Gd.z0 + sk.dz : isle.z;
    const rT = trunkBaseRadius('blossom', sk.scale, sk.seed) as number;
    const ty = th(sx, sz);
    P.decor('blossom', sx, sz, { y: ty, scale: sk.scale, seed: sk.seed, yaw: 0.6, tag: sk.tag });
    P.solid(box3(sx - rT, ty - 0.6, sz - rT, sx + rT, ty + TRUNK_COLUMN_HEIGHT, sz + rT), 'wood', { tag: 'trunk', shape: 'cylinder' });
    P.out.checks.lake = {
      outline,
      // (the square island's centre, and its half-size as r / top for the readers of the round island's record)
      ...(square
        ? {
            island: { x: isle.x, z: isle.z, r: (t1x - t0x) / 2, top: (t1x - t0x) / 2 },
            islandTop: rect(L.island.top),
            islandFoot: rect(L.island.top, L.island.side),
            crossings: L.crossings.map((c) => ({ name: c.name, boxes: c.rects.map((q) => rect(q)) })),
          }
        : { island: { x: isle.x, z: isle.z, r: L.round.r, top: L.round.top, gentle: L.round.gentle } }),
      groundY: Gd.y,
      iceY,
      rise: [1.2, 1.5],
      keepOut: [
        { name: 'the gorge stair', box: box3(GJ.stair.x0, 0, GJ.stair.z0, GJ.stair.x1, 200, GJ.stair.z1), d: 30 },
        { name: "the gorge's entry deck", box: box3(GJ.faces.west.x0, 0, GJ.entry.z0, GJ.faces.east.x1, 200, GJ.entry.z1), d: 30 },
      ],
    };
    P.out.checks.species = { kind: 'bamboo', exceptions: [sk.tag, ...(MOURNERS.on ? [MOURNERS.tree.tag] : [])] };
  }

  // ------------------------------------------------------------------------------------------ the gorge stair and THE GORGE
  {
    const st = pts('gorge-stair');
    if (st.length === 2) flight('gorge-stair', st[0], st[1], GJ.stair.x1 - GJ.stair.x0 - 0.6);
    const F = GJ.faces;
    const bottom = GJ.pit.y - 0.5;
    const west = P.solid(box3(F.west.x0, bottom, F.west.z0, F.west.x1, GJ.top, F.west.z1), 'rock', { tag: 'run-rock', key: 'gorge-west' }).box;
    const east = P.solid(box3(F.east.x0, bottom, F.east.z0, F.east.x1, GJ.top, F.east.z1), 'rock', { tag: 'run-rock', key: 'gorge-east' }).box;
    const runX = { west: west.max.x, east: east.min.x };
    const out = { west: 1, east: -1 };
    for (const c of LEG4.cues) P.decor('routeMarker', runX[c.face] + out[c.face] * 0.05, c.z, { y: GJ.entry.y + 0.6, yaw: out[c.face] > 0 ? Math.PI / 2 : -Math.PI / 2, tag: 'banner' });
    P.out.checks.gorge = {
      east,
      west,
      entryFace: 'west',
      entry: { z0: GJ.entry.z0, z1: GJ.entry.z1, y: GJ.entry.y },
      far: { z0: GJ.far.z0, z1: GJ.far.z1, y: GJ.far.y },
      pit: { z0: GJ.pit.z0, z1: GJ.pit.z1, floor: GJ.pit.y },
      sizes: { pit: { min: 32, max: 52 }, width: { min: 2.6, max: 4.0 }, reachTop: J.Y, lift: 6.7 },
    };
    // THE FALLEN BRIDGE at both lips (as leg 3): stubs and posts between the run lines — 1.4 m off the entry face's (the
    // west: the first and the last run), 0.6 m off the other's; the far posts snapped stumps (the court is < 30 m)
    const sides = [
      // (the entry posts snapped short too: a post's top is a standing place, and at 1.15 m (top 79.15) the faces' tops (86.5)
      // were 7.35 m up from it at 0.1–2 m — inside the Phase lip (6.70 + 0.8 at ≤ 10 m): a grab onto a face top, then a walk
      // to the far deck (the terrain coder's catch). At 0.6 m the faces' tops stand 7.9 m over it)
      { x0: runX.west + 1.4, x1: runX.east - 0.1, lip: GJ.entry.z1, y: GJ.entry.y, dir: 1, key: 'entry', post: 0.6 },
      { x0: runX.west + 1.4, x1: runX.east - 0.6, lip: GJ.far.z0, y: GJ.far.y, dir: -1, key: 'far', post: 0.55 },
    ];
    for (const b of sides) {
      const top = b.y + 0.03;
      // (the stub: the bridge's broken end, 1.2 m over each lip; the far one lies back onto the level deck as before)
      const [z0, z1] = b.dir > 0 ? [b.lip, b.lip + 1.2] : [b.lip - 1.2, b.lip + 2.4];
      P.solid(box3(b.x0, top - 0.47, z0, b.x1, top, z1), 'wood', { tag: 'broken-bridge', key: `gorge-stub-${b.key}` });
      const zp = b.dir > 0 ? b.lip - 0.55 : b.lip + 2.4;
      for (const x of [b.x0, b.x1 - 0.3]) P.solid(box3(x, b.y - 0.4, zp, x + 0.3, b.y + b.post, zp + 0.3), 'wood', { tag: 'broken-bridge-post', key: `gorge-post-${b.key}` });
    }
    // THE FIRST SPAN (the lead's ruling: the entry deck flat to its lip; the far lip has a stub, so it gets the same): the
    // entry deck's last 2 m and the far deck's first 2.4 m (to the snapped posts), between the runnable sides
    P.out.checks.spans = [
      fallenSpan(P, { x0: runX.west, x1: runX.east, z0: GJ.entry.z0, z1: GJ.entry.z1, y: GJ.entry.y, floor: GJ.pit.y, key: 'entry', lift: 0.01, abut: { z0: GJ.entry.z1 - 2, z1: GJ.entry.z1 } }),
      // (NO FAR SPAN — the lead's ruling from the movement coder's trace: the far strips' 0.47 m front face at the lip caught
      // arrivals a few cm low in a wall slide — Phase-step chain from mid-deck 26 / 30 with them, 30 / 30 without)
    ];
    P.out.routes.push({
      kind: 'entry',
      mandatory: true,
      start: { x: GJ.x, y: GJ.entry.y, z: GJ.entry.z0 + 1 },
      end: { x: GJ.x, y: GJ.far.y, z: GJ.far.z0 + 2.5 },
      moves: [
        { move: 'wallRun', at: { x: runX.west + 0.4, y: GJ.entry.y + 0.8, z: 779 }, solidKey: 'gorge-west' },
        { move: 'wallKick', at: { x: runX.east - 0.4, y: GJ.entry.y + 0.8, z: 793 }, solidKey: 'gorge-east' },
        { move: 'wallKick', at: { x: runX.west + 0.4, y: GJ.entry.y + 0.8, z: 807 }, solidKey: 'gorge-west' },
      ],
      par: 6,
    });
  }
  // the resume shrine on the far deck's walk (off the road: its activate zone is the far deck's landing)
  shrine(P, th, { ...LEG4.shrines.temple, zones: [box3(GJ.x - 3, GJ.far.y - 1, GJ.far.z0, GJ.faces.east.x1, GJ.far.y + 3, GJ.far.z1)] });
  // the court: A4's pad, its doorway (the shrine's 25 m), the Shogun's post
  const a4 = ctx.layout.stops.find((s) => s.id === 'A4' && s.pad);
  if (a4?.pad) P.out.checks.court = { box: box3(a4.pad.x0, a4.y - 1, a4.pad.z0, a4.pad.x1, a4.y + 12, a4.pad.z1), gate: { x: J.doorway[0], z: J.doorway[2] }, posts: [{ x: a4.centre[0], y: a4.y, z: a4.centre[1], reach: 30 }] };

  // no tree against anything we built
  for (const q of P.out.solids) P.clear(q.box.min.x - 2, q.box.min.z - 2, q.box.max.x + 2, q.box.max.z + 2, { trees: true, undergrowth: false, zones: false });
  for (const [x, z, name] of [[5, 590, 'the forest clearing'], [0.5, 633, 'the brook'], [26, 684, 'the climb'], [50, 742, 'the gorge stair']] as [number, number, string][]) {
    // THE CLIMB's checkpoint MOVES WITH THE FORTRESS SHELL (the lead's ruling, a named move, id kept): from G0's inner mouth
    // (26, 684) — 2 m from its posts — to W0's floor east of flight 2's top, ≥ 3 m clear, ≥ 10 m from every post; armed by a
    // zone over flight 2's top (on the walker's line); facing up the road through the sanmon
    if (name === 'the climb' && FORTRESS_GROUND_ON.on) {
      const F = LEG4.climbCheckpoint;
      const pos = feet(th, F.at[0], F.at[1]);
      const zy = feet(th, (F.zone[0] + F.zone[2]) / 2, (F.zone[1] + F.zone[3]) / 2).y;
      P.out.checkpoints.push({ pos, name, yaw: Math.round(yawOf({ x: F.toward[0] - F.at[0], y: 0, z: F.toward[1] - F.at[1] }) * 1000) / 1000, activateZones: [box3(F.zone[0], zy - 2, F.zone[1], F.zone[2], zy + 4, F.zone[3])] });
      continue;
    }
    P.out.checkpoints.push({ pos: feet(th, x, z), name });
  }
  // (THE STRETCH: "the brook" stands by its bridge, 1 m past the first cut — put back beside it after the stretch)
  addPostStretch(P.out, brookCheckpointAfterStretch);
  for (const [id, name, x, z, yaw] of [
    ['leg4-forest', 'Leg 4: the assassin forest', 18, 568, -0.56],
    ['leg4-village', 'Leg 4: the village', 0, 636, 0],
    ['leg4-climb', 'Leg 4: the climb', 26, 677, -0.14],
    ['leg4-forecourt', 'Leg 4: the forecourt', 29, 721, 0.67],
    ['leg4-gorge', 'Leg 4: the gorge stair', 50, 742, 0],
  ] as [string, string, number, number, number][])
    P.out.sections.push({ id, name, pos: feet(th, x, z), yaw, skip: 3 });
  // LEG 1's two ambushers before the Bandit King, applied after this leg with explicit ids (see leg1Ambush.ts)
  P.out.also = [{ structures: journeyLeg1Ambush(ctx), ninja: LEG1_AMBUSH.ninja, group: LEG1_AMBUSH.group }];
  // THE HOLLOW RONIN's CEMETERY (leg 3's field), applied at the very end of the build so no solid id moves (cemetery.ts)
  P.out.late = [...(P.out.late ?? []), { structures: journeyCemetery(ctx), ninja: CEMETERY.ninja, group: CEMETERY.group }];
  // THE FOREST LOOP's own structure, after everything the build adds (no id on main moves); the validator and the walks
  // follow the loop from here on
  if (loopOn) {
    P.out.late = [...(P.out.late ?? []), { structures: journeyForestLoop(ctx, P.out, loopRoad, oldStretch, { shrine: LEG4.shrines.village, along: LEG4.forest.along, lateral: LEG4.forest.lateral, spacing: LEG4.forest.spacing, shrineClear: LEG4.forest.shrineClear, fightGrade: LEG4.forest.fightGrade, cane: LEG4.forest.cane }), ninja: FOREST_LOOP.ninja, group: FOREST_LOOP.group }];
    P.out.checks.road = loopRoad;
  }
  // THE SHOGUN's FORTRESS SHELL (step 2a: the curtain, G0, the water gate, W0's and the yards' walls), after the loop: one
  // contiguous block of appended solids (fortress.ts)
  // (one feature with its ground: built only with the fortress ground's late edit — `FORTRESS_GROUND_ON`, as the loop with its)
  if (FORTRESS_GROUND_ON.on) P.out.late = [...(P.out.late ?? []), { structures: journeyFortress(ctx), ninja: FORTRESS.ninja, group: FORTRESS.group }];
  // THE GATES' WOOD (leg 3's: the user's "more trees and foliage" round the thousand gates), after everything built before it: no id moves (leg3.ts)
  // (laid out also when it is switched off: the Empress's woods and the far bank keep clear of its trunks either way)
  const gatesWood = journeyGatesWood(ctx);
  if (GATES_WOOD_ON.on) P.out.late = [...(P.out.late ?? []), { structures: gatesWood, ninja: 0, group: 0 }];
  // THE WOODS BEHIND THE BANDIT CAMP (leg 1's; campWoods.ts): planting only, after the gates' wood, so nothing already built renumbers
  // (or, in their place, the wood round the hidden clearing: campfire.ts)
  if (CAMPFIRE_ON.on) P.out.late = [...(P.out.late ?? []), { structures: journeyCampfire(ctx), ninja: 0, group: 0 }];
  else if (CAMP_WOODS_ON.on) P.out.late = [...(P.out.late ?? []), { structures: journeyCampWoods(ctx), ninja: 0, group: 0 }];
  // THE WOODS ROUND THE DRAGON EMPRESS's CASTLE (leg 2's; empressWoods.ts): planting only, after both
  // (laid out also when it is switched off, as the gates' wood: the den keeps clear of its trunks either way)
  const empressWoods = journeyEmpressWoods(ctx, gatesWood.solids);
  if (EMPRESS_WOODS_ON.on) P.out.late = [...(P.out.late ?? []), { structures: empressWoods, ninja: 0, group: 0 }];
  // THE STREAM DECK's other slices (leg 3's oriented deck: the user's "keep with the path"), after the wood: no id moves
  if (STREAM_DECK_ON.on) P.out.late = [...(P.out.late ?? []), { structures: journeyStreamDeck(ctx), ninja: 0, group: 0 }];
  // THE FAR BANK (leg 3's: every way round the gates' road is thick growth), last of what is on by default: no id moves (farBank.ts)
  // (its trees keep off the wood's whether the wood is switched on or not: neither planting depends on the other's switch)
  if (FAR_BANK_ON.on) P.out.late = [...(P.out.late ?? []), { structures: journeyFarBank(ctx, [...(P.out.late ?? []).map((a) => a.structures), gatesWood]), ninja: FAR_BANK.ninja, group: FAR_BANK.group }];
  // THE FORK IN THE THOUSAND GATES (leg 3's; gatesFork.ts): it leads into the far bank's trail, so it follows it
  if (GATES_FORK_ON.on && FAR_BANK_ON.on) P.out.late = [...(P.out.late ?? []), { structures: journeyGatesFork(ctx), ninja: 0, group: 0 }];
  // THE RUN ON THE GATE TOPS between the red bridge and the waystation (gateTops.ts)
  if (GATE_TOPS_ON.on) P.out.late = [...(P.out.late ?? []), { structures: journeyGateTops(ctx), ninja: 0, group: 0 }];
  // THE DEN's PLACE in the Empress's woods (den.ts: the great maple and the well in the glade), after even that: no id built before it moves. It keeps off every trunk
  // laid out before it, the far bank's too
  if (DEN_ON.on) P.out.late = [...(P.out.late ?? []), { structures: journeyDen(ctx, [gatesWood, empressWoods, ...(P.out.late ?? []).map((a) => a.structures)].flatMap((q) => q.solids)), ninja: 0, group: 0 }];
  // THE SAKURA MAZE (leg 1's: the user's "sakura tree maze that then switches back to the bandit arena"), after the den: what
  // stands before it keeps its number; what the build adds after the legs gets another one, with the same shape (601 solids on ground 1; no save names
  // a solid). Its last step is `finishSakuraMaze` (sakuraMaze.ts)
  if (SAKURA_MAZE_ON.on) P.out.late = [...(P.out.late ?? []), { structures: journeySakuraMaze(ctx), ninja: SAKURA_MAZE.camps.lieutenant.ids[0], group: SAKURA_MAZE.camps.lieutenant.group }];
  // THE TWO AUTUMN PATCHES (hairpin slope & gates meadow) + footbridge lantern (autumnPatches.ts), after the sakura maze so nothing built before it renumbers
  if (AUTUMN_PATCHES_ON.on) P.out.late = [...(P.out.late ?? []), { structures: journeyAutumnPatches(ctx, [gatesWood, empressWoods, ...(P.out.late ?? []).map((a) => a.structures)]), ninja: 0, group: 0 }];
  // THE WALLED VILLAGE (leg 2's: the user's town wall, grate and gates), off by default; last of all, after the den and the sakura maze too: no id moves (summerTown.ts)
  if (SUMMER_TOWN_ON.on) {
    const town = journeySummerTown(ctx);
    P.out.late = [...(P.out.late ?? []), { structures: town, ninja: 0, group: 205 }];
    // THE MAZE outside its walls (summerWood.ts)
    if (SUMMER_WOOD_ON.on) P.out.late.push({ structures: journeySummerWood(ctx, town), ninja: 0, group: 210 });
    // THE VILLAGE's SIDE WOOD (summerSide.ts): planting only, always last here, clear of everything built from the village on (it has no squad: its group number is never used)
    if (SUMMER_SIDE_ON.on) P.out.late.push({ structures: journeySummerSide(ctx, P.out.late.slice(P.out.late.findIndex((a) => a.structures === town)).map((a) => a.structures)), ninja: 0, group: 219 });
  }
  // every forest ambush (F1–F3 here; F4 / F5 in the loop's structure) pursues along it
  for (const sq of [...P.out.squads, ...(P.out.late ?? []).flatMap((a) => a.structures.squads)])
    if (/^F[1-5]$/.test(sq.key)) for (const m of sq.members) if (m.ambush) Object.assign(m.ambush, { pursue: true, pursuePath: [...FOREST_PURSUIT_PATH] });
  // THE PALACE FORTRESS (the world coder's; palace/palace.ts): first of the valley's: built at the old heights, it rises with THE LIFT in `newValley.ts`
  addPostStretch(P.out, palaceAfterStretch);
  // (the hidden shuriken on the last of the gate tops)
  if (GATE_TOPS_ON.on) addPostStretch(P.out, gateTopsFindAfterStretch);
  // THE HUNTERS' FOREST (the user's "build it as drawn"; the lead's fd85add8): replaces the old loop on the forest's floor, after
  // the stretch, in new coordinates — after leg 4's earlier post-stretch jobs (F5's and the brook's run first)
  // (THE NEW VALLEY first — bridges, the higher ground, the climb: its order is `newValley.ts`, the terrain coder's)
  addPostStretch(P.out, newValleyAfterStretch);
  addPostStretch(P.out, forestHuntAfterStretch);
  addPostStretch(P.out, mournersAfterStretch);
  // THE GROVE west of the stables' yard, only drawn (yardGrove.ts): after the hunt, which clears bamboo, and after every job that numbers
  // decor: no id of theirs moves
  addPostStretch(P.out, yardGroveAfterStretch);
  // THE POND'S STONE BRIDGE (pondCrossing.ts), after the palace and the valley; its pieces bring ids of their own, so no other id moves
  addPostStretch(P.out, pondCrossingAfterStretch);
  // THE STYLISH WOODEN BRIDGES (woodBridge.ts): own negative ids, so no existing solid id moves
  addPostStretch(P.out, woodBridgesAfterStretch);
  // THE OLD STONE MAUSOLEUM in the Hollow Ronin's cemetery cove (mausoleum.ts): solids only, negative ids so no existing id moves
  addPostStretch(P.out, mausoleumAfterStretch);
  // THE FOURTH HIDDEN SHURIKEN (704): the old overlook and the hidden cave off D5, after the hunt's floor.
  addPostStretch(P.out, winterFindAfterStretch);
  // THE LANTERN POSTS of the valley's two plank bridges (bridgePosts.ts), after the valley that builds the decks: solids only, beside their deck
  // in the list and with ids of their own, so no other id moves
  addPostStretch(P.out, bridgePostsAfterStretch);
  // THE MINI-BOSSES' EXITS (bossExits.ts), LAST OF ALL JOBS: their checkpoints' ids are fixed (91 … 93), and the palace's shrines take the
  // next free ones (saves name them): any job that does so must run before this one
  addPostStretch(P.out, bossExitsAfterStretch);
  // THE FIGHT IN THE DEN (denFight.ts: its three, two reds on its trail, the battle's entry), after even that: explicit ids on the final ground
  if (DEN_ON.on && DEN_FIGHT_ON.on) addPostStretch(P.out, denFightAfterStretch);
  // THE CAMPFIRE's FIGHT (off by default, and only with its place): ids of its own, so nobody else's move
  if (CAMPFIRE_ON.on && CAMPFIRE_FIGHT_ON.on) addPostStretch(P.out, campfireFightAfterStretch);
  // ONLY AUTUMN TREES ALONG THE GATES' PATHS (leg 3's; autumnPathMaples.ts): pines turned to maples where they stand, after all that plants or clears.
  // It takes no id
  if (AUTUMN_PATH_MAPLES_ON.on) addPostStretch(P.out, autumnPathMaplesAfterStretch);
  // THE WATCH on the meadow below the falls (leg 3's; watchV2.ts), off by default: after all that plants, so its ground stays clear; ids of its own,
  // so no other id moves
  if (WATCH_V2_ON.on) addPostStretch(P.out, watchV2AfterStretch);
  // ITS WOODS on both banks (watchV2Woods.ts), after the tower, round what stands; the same switch
  if (WATCH_V2_ON.on) addPostStretch(P.out, watchV2WoodsAfterStretch);
  // ITS FIGHT (watchV2Fight.ts: the camp, the eighteen, the well on the gallery, the battle's entry), after both: explicit ids on what stands; the same switch
  if (WATCH_V2_ON.on) addPostStretch(P.out, watchV2FightAfterStretch);
  // THE PLATEAU WOOD ABOVE THE SWITCHBACKS AND THE TREE LINE TO THE BROKEN BRIDGE (leg 3, roninWayWoods.ts): negative ids of its own
  if (RONIN_WAY_WOODS_ON.on) addPostStretch(P.out, roninWayWoodsAfterStretch);
  // SOLID POSTS & BEAMS FOR ANY TORII THAT LOST ITS COLLIDERS (toriiSolid.ts): pond stair's 3 torii + full-height ronin torii
  if (TORII_SOLID_ON.on) addPostStretch(P.out, toriiSolidAfterStretch);
  addPostStretch(P.out, appendForestHunters); // after every other spawn, including the Watch
  return P.out;
}

/** THE STRETCH's POST PHASE: checkpoint "the brook" names the brook's plank bridge (z 617 … 631) and stands 2 m past its
 *  north end, at z 633 — 1 m past the stretch's first cut, so the stretch carries it 44 m north of the bridge it names. It is
 *  put back where it stood, beside the bridge: on the strip's first metres, whose ground is the cut row's (the terrain
 *  coder's). Only when the stretch carried it; the id, name and x kept; its height re-grounded. */
export const brookCheckpointAfterStretch: PostStretchJob = (level, _parts, stretch) => {
  if (!stretch?.cuts.length) return;
  const c0 = stretch.cuts[0];
  const cp = level.checkpoints.find((c) => c.name === 'the brook' && !c.shrine);
  if (!cp || cp.pos.z < c0.z + c0.dz - 1e-6) return;
  const hf = new Heightfield(level.terrain);
  Object.assign(cp.pos, feet((x, z) => hf.height(x, z), cp.pos.x, cp.pos.z - c0.dz));
  (stretch.replaced ??= []).push({ kind: 'checkpoint', id: cp.id, by: 'the brook (leg 4)' });
};
