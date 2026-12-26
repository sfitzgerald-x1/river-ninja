// WALL-RUN DEFAULT RULE (user: "all fences like this should allow it, and in general most structures should be runnable"):
// 1. Motor opt-in (`Solid.runSide`): a `slideTop` solid stays non-runnable by default (so existing gate/boss reach proofs
//    never regress), and permits along-only wall-runs + wall-kicks on faces named by `runSide` (true or face labels).
// 2. Seed-1 structure audit: every tall (≥ 1.5 m), wide (≥ 1.2 m) upright face of a built structure beside unobstructed
//    walkable ground MUST be either runnable (plain, `runSide`, or `runLineId`) or explicitly listed in `WALL_RUN_EXCEPTIONS`
//    with a reason in words. Whoever builds a new non-runnable structure wall without either gets a red row.
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { FIXED_DT, MAX_WALK_SLOPE_DEG } from '../../core/contract';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { FALLS_HILL_ON } from '../../world/fallsHill';
import { RING_GROUND_ON } from '../../world/ringGround';
import { SUMMER_TOWN_ON } from '../../world/journey/summerTown';
import { MOVE } from '../shared/tuning';
import { flatLevel } from './kickkit';
import { hasRunSide } from './motor';
import { inp, rig } from './testkit';

const MIN_NY = Math.cos((MAX_WALK_SLOPE_DEG * Math.PI) / 180);

/** Is this `town-wall` face an inner face of the summer village perimeter (which MUST stay runnable via `runSide`)? */
function isSummerTownInnerFace(s: Solid, face: '+x' | '-x' | '+z' | '-z'): boolean {
  if (s.tag !== 'town-wall') return false;
  const b = s.box, cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
  const wx = b.max.x - b.min.x, wz = b.max.z - b.min.z;
  // Exclude bridge abutments, main sill, right-bank wall (west of river), and exit-south-jamb
  if (cx < -40 || (cz > 134 && cz < 141 && cx < -30)) return false;
  if (wz > wx) {
    // North-south perimeter runs (west river wall x ≈ -38..-27, exit-north x ≈ -22) have inner face +x
    return face === '+x' && cx < -20 && !(Math.abs(cx - -22) < 1.2 && cz < 148);
  }
  // East-west perimeter runs: south wall (z ≈ 84) & river jogs (z ≈ 94, 108, 126) have inner face +z; north/exit-south (z ≥ 146) have inner face -z
  if (cz >= 146) return face === '-z';
  return face === '+z';
}

/** Named non-runnable structure faces on seed 1, each with its reason in words (Movement Audit + Sol + Captain). */
const WALL_RUN_EXCEPTIONS: readonly { match: (s: Solid, face: '+x' | '-x' | '+z' | '-z') => boolean; reason: string }[] = [
  { match: (s) => s.tag === 'court-wall' && s.box.min.x >= -29.5 && s.box.max.x <= -20.5 && s.box.max.z >= 830 && s.box.min.z <= 908, reason: 'temple court west side / stairwell closer: keeps the 6.44 m pagoda margin under the shut inner wall' },
  { match: (s) => s.tag === 'temple-wall' && s.box.min.x >= -29.5 && s.box.max.x <= -20.5 && s.box.max.z >= 830 && s.box.min.z <= 908, reason: 'temple court west side: keeps the 6.44 m pagoda margin under the shut inner wall' },
  { match: (s) => (s.tag === 'temple-wall' || s.tag === 'forecourt-screen' || s.tag === 'forecourt-gate-pier') && s.box.max.z >= 905 && s.box.min.z <= 968, reason: 'forecourt 3.0 m perimeter walls, screens, gate piers, and hall corner fill (#4565): perimeter walls & east screen cleared 93.0 m (Sol); west screen & piers leave only 0.26 m under gate 8 with Phase (vs 3.87 m closed); #4565 sits 3.08 m under gate 8 from terrace' },
  { match: (s) => s.tag === 'gate' || s.tag === 'ward' || s.tag === 'seal' || s.tag === 'seal-post' || s.tag === 'seal-lintel' || s.tag === 'keepers-gate', reason: 'shut gate, boss seal, or boss ward: prevents bypassing a locked arena or gate' },
  { match: (s, face) => s.tag === 'town-wall' && !isSummerTownInnerFace(s, face), reason: 'summer village outer perimeter / abutments / main sill / right-bank: keeps the 3.98 m bridge-arch margin outside gate 23 (inner faces stay runnable via runSide)' },
  { match: (s) => s.tag === 'town-tower', reason: 'summer village perimeter towers: prevents climbing over the village wall beside gates 23 and 24' },
  { match: (s) => s.tag === 'town-grate', reason: 'summer village river grate: boundary seal across the river' },
  { match: (s) => s.tag === 'log-pile', reason: "the village's gates 23 and 24 stand near, not flown yet" },
  { match: (s) => s.tag === 'king-wall', reason: "sakura maze King's wall: prevents climbing over the wall past the Bandit King's seal and barred gate 21" },
  { match: (s) => s.tag === 'sakura-water-wall', reason: "sakura maze water gate piers (gate 21): prevents bypassing the water gate into the Bandit King's fort" },
  { match: (s) => s.tag === 'sakura-toll-wall', reason: "sakura maze toll gate piers: prevents bypassing the toll gate beside the King's wall" },
  { match: (s) => s.tag === 'mausoleum-body', reason: "Hollow Ronin cemetery mausoleum walls: Movement Audit on 1c2e230e with runSide reached 60.47 m alone (2.54 m under 63.01 m walkable rim) and 60.98 m beside wraith #2450 (2.02 m), failing the 3.60 m Fort 3 seal margin" },
  { match: (s) => s.tag === 'watch-cliff', reason: "Watch v2 waterfall backstop cliff (#-4440, x 68..98, z 538.3..539.8, top 95.5 m): seals the waterfall cleft so nobody can wall-run or climb over the waterfall lip past the Hollow Ronin's boss gate and seal (+z face faces north into Leg 4 behind his seal; Movement Audit 570e98f8: 0/5,000 cleft, 3.99 m margin)" },
  { match: (s) => s.tag === 'garden-water-gate', reason: "Garden of the Four Seasons SE stream grille (x 77.7, z 831..833.5): boundary water seal preventing bypass of gate 3 into the garden" },
  { match: (s) => s.tag === 'court-ice', reason: "Garden of the Four Seasons anti-wall-run ice layer on the audience hall's east wall (templeCourt.ts:westIce): intentionally sheds wall-runs to prevent climbing past the shut inner wall" },
  { match: (s) => s.tag === 'garden-edge', reason: "Garden of the Four Seasons winter low tiled battle-edge wall (gardenEdge.ts, 2.2 m high, slideTop): explicitly non-runnable (gardenEdge.test.ts: runs [])" },
  { match: (s) => s.tag === 'border-cascade', reason: "Garden of the Four Seasons east waterfall cascade rock (gardenBorder.ts, x 110.1, z 862): mossy waterfall face sealing the east outer wall behind summer's corner" },
];

describe('Solid.runSide: opt-in wall-run permission on slideTop solids', () => {
  const wall = (runSide?: boolean | readonly ('+x' | '-x' | '+z' | '-z')[]): Solid =>
    ({ id: 9200, box: box3(-0.3, -0.5, -2, 0.3, 4, 18), material: 'wood', tag: 'fence', slideTop: true, ...(runSide !== undefined ? { runSide } : {}) }) as Solid;

  it('without runSide, a slideTop wall allows 0 wall runs', () => {
    const r = rig({ x: 2.5, y: 0, z: 0 }, { yaw: -0.45, level: flatLevel([wall()]) });
    let ran = 0;
    for (let k = 0; k < 100; k++) {
      r.step(inp({ yaw: -0.45, down: ['forward', 'sprint'], held: { sprint: k * FIXED_DT } }));
      if (r.p.body.mode === 'wallRun') ran++;
    }
    expect(ran).toBe(0);
  });

  it('with runSide: true, allows along-run and wall-kick, but never ledge-grabs, climbs, or stands on top', () => {
    const r = rig({ x: 2.5, y: 0, z: 0 }, { yaw: -0.45, level: flatLevel([wall(true)]) });
    let ran = 0, kicked = false, kickDeltaX = 0, badMode = 0;
    for (let k = 0; k < 120; k++) {
      const prevVx = r.p.vel.x;
      const jumpNow = ran === 20 && !kicked;
      r.step(inp({ yaw: -0.45, down: ['forward', 'sprint'], pressed: jumpNow ? ['jump'] : [], held: { sprint: k * FIXED_DT } }));
      const m = r.p.body.mode;
      if (m === 'wallRun') ran++;
      if (m === 'ledgeHang' || m === 'mantle' || m === 'climb') badMode++;
      if (jumpNow) { kicked = true; kickDeltaX = r.p.vel.x - prevVx; }
    }
    expect(ran).toBeGreaterThanOrEqual(20);
    expect(kickDeltaX, 'wall kick pushed outward along +X').toBeGreaterThan(4);
    expect(badMode).toBe(0);
  });

  it('with runSide: ["+x"] (one-sided), the +x face is runnable and the -x face is closed', () => {
    const rPlus = rig({ x: 2.5, y: 0, z: 0 }, { yaw: -0.45, level: flatLevel([wall(['+x'])]) });
    const rMinus = rig({ x: -2.5, y: 0, z: 0 }, { yaw: 0.45, level: flatLevel([wall(['+x'])]) });
    let ranPlus = 0, ranMinus = 0;
    for (let k = 0; k < 100; k++) {
      rPlus.step(inp({ yaw: -0.45, down: ['forward', 'sprint'], held: { sprint: k * FIXED_DT } }));
      rMinus.step(inp({ yaw: 0.45, down: ['forward', 'sprint'], held: { sprint: k * FIXED_DT } }));
      if (rPlus.p.body.mode === 'wallRun') ranPlus++;
      if (rMinus.p.body.mode === 'wallRun') ranMinus++;
    }
    expect(ranPlus, '+x face ran').toBeGreaterThanOrEqual(40);
    expect(ranMinus, '-x face stayed closed').toBe(0);
  });
});

describe('seed-1 structure wall-run audit: every tall, wide structure face is runnable or a named exception', () => {
  for (const withSummerTown of [false, true]) {
    it(`seed 1 (summer village ${withSummerTown ? 'ON' : 'OFF'}): 0 unlisted non-runnable structure faces`, () => {
      RING_GROUND_ON.on = withSummerTown;
      FALLS_HILL_ON.on = withSummerTown;
      SUMMER_TOWN_ON.on = withSummerTown;
      let L: Level;
      try { L = buildJourney(1); } finally { RING_GROUND_ON.on = false; FALLS_HILL_ON.on = false; SUMMER_TOWN_ON.on = false; }
      const ph = new PhysicsWorld({ ...L, spawns: { ...L.spawns, enemies: [] } });
      const unlisted: string[] = [];
      let runnable = 0, exempted = 0;
      for (const s of L.solids) {
        if (s.shape === 'cylinder' || s.tag === 'trunk' || s.material === 'rock') continue;
        const b = s.box;
        if (b.max.y - b.min.y < MOVE.wallMinHeight) continue;
        const faces: ['+x' | '-x' | '+z' | '-z', number, number, number, number, number][] = [
          ['+x', 1, 0, b.max.x, b.min.z, b.max.z],
          ['-x', -1, 0, b.min.x, b.min.z, b.max.z],
          ['+z', 0, 1, b.max.z, b.min.x, b.max.x],
          ['-z', 0, -1, b.min.z, b.min.x, b.max.x],
        ];
        for (const [fname, nx, nz, plane, lo, hi] of faces) {
          const w = hi - lo;
          if (w < MOVE.wallRunMinWidth) continue;
          const steps = Math.max(1, Math.ceil(w / 0.6));
          let freeStanding = 0, sx = 0, sy = 0, sz = 0, bestH = 0;
          for (let i = 0; i < steps; i++) {
            const u = lo + ((i + 0.5) / steps) * w;
            const px = nx !== 0 ? plane + nx * 0.45 : u;
            const pz = nz !== 0 ? plane + nz * 0.45 : u;
            const g = ph.groundHeight(px, pz, b.max.y + 0.5);
            if (!Number.isFinite(g.y)) continue;
            const h = b.max.y - g.y;
            if (h < MOVE.wallMinHeight || g.y < b.min.y - 0.5) continue;
            if (!g.solid && ph.terrain.normal(px, pz).y < MIN_NY) continue;
            const footBox = box3(px - 0.3, g.y + 0.05, pz - 0.3, px + 0.3, g.y + 1.7, pz + 0.3);
            if (ph.inZone(footBox, 'deepWater') || ph.inZone(footBox, 'killVolume')) continue;
            if (ph.querySolids(footBox).some((q) => q.id !== s.id)) continue;
            freeStanding++;
            if (h > bestH) { bestH = h; sx = px; sy = g.y; sz = pz; }
          }
          if (freeStanding === 0) continue;
          const n = { x: nx, y: 0, z: nz };
          const slide = s.slideTop === true;
          const canRun = s.tag !== 'ward' && (!slide || hasRunSide(s, n) || Boolean(s.runLineId));
          if (canRun) { runnable++; continue; }
          const ex = WALL_RUN_EXCEPTIONS.find((e) => e.match(s, fname));
          if (ex) { exempted++; continue; }
          unlisted.push(`#${s.id} tag=${s.tag ?? '(none)'} mat=${s.material} face=${fname} w=${w.toFixed(2)} h=${bestH.toFixed(1)} at (${sx.toFixed(1)}, ${sy.toFixed(1)}, ${sz.toFixed(1)})`);
        }
      }
      console.log(`WALL-RUN AUDIT (summer=${withSummerTown}): ${runnable} runnable, ${exempted} named exceptions, ${unlisted.length} unlisted`);
      expect(
        unlisted,
        'Unlisted non-runnable structure face(s) on seed 1. Either allow wall-running on the Solid (runSide: true or specific face labels, or Level.runLines for a curving fence) OR add it to WALL_RUN_EXCEPTIONS in src/mechanics/player/wallRunAudit.test.ts with the reason it must stay closed (past a boss, shut gate, or out of the map).'
      ).toEqual([]);
    }, 120_000);
  }
});
