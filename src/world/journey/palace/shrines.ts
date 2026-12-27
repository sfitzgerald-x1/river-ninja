// THE PALACE's RESUME SHRINES (fortress v2 (5)): four along the main way, in STRETCHED coordinates, placed after every other piece
// of the palace. Each is an ordinary shrine (`Checkpoint.shrine`: 4 m round it, or its `activateZones`) with its stone lantern.
//  - IDS: fixed for good, 22 to 25 (a save stores shrine ids): whatever else is built, before or after, they never move.
//  - ORDER: `previousShrinePos` reads the ARRAY's order, so they stand between the Village shrine and the Temple walk shrine, which
//    stays last (it serves the gorge way, straight into his court).
//  - ZONES lie across the way where it leaves a gate, wholly on the FAR side of that gate's bar: whoever comes through arms the
//    shrine however tightly he turns, and nobody arms it with the gate shut.
import type { Checkpoint, Level } from '../../../core/contract';
import { box3, yawOf, type Box3 } from '../../../core/math';
import { STRETCH_OF } from '../../stretchRecord';
import { ARROW_WALK } from './arrowWalk';
import { DRILL_YARD } from './drillYard';
import { YARD_DOORSTEP } from './drillYardBattle';
import { FORECOURT } from './forecourt';
import { GARDEN_PLAN } from './gardenPlan';
import { fortGraph } from './graph';
import { INNER_MAZE, INNER_MAZE_ON } from './innerMaze';
import { LADDER, PALACE_BY, PalaceBuilder } from './kit';
import { COURT_HEAD_SHRINE, ENTRANCE_SHRINE, courtStands } from './templeCourt';
import { WEST } from './westWing';

export interface PalaceShrine {
  /** its checkpoint's number, fixed: saved runs keep it (`game/mapRosters/shrines.json`) */
  id: number;
  key: 'SANMON' | 'GARDEN GATE' | 'TERRACE' | 'FORECOURT';
  name: string;
  x: number;
  z: number;
  /** a point of the way on: he faces it on resume */
  toward: [number, number];
  /** the lantern, this far from him, on the side away from the way */
  lantern: [number, number];
  zones: Box3[];
  /** its own quiet (`Checkpoint.quiet`) in place of every enemy's circle round it */
  quiet?: Box3[];
}

const fl = LADDER.floor, deck = LADDER.deck, terrace = WEST.terrace;
const D = DRILL_YARD, G3 = ARROW_WALK.g3, S3 = WEST.s3;
/** a zone on a floor: from half a metre under it to head height */
const over = (x0: number, z0: number, x1: number, z1: number, floor: number): Box3 => box3(x0, floor - 0.5, z0, x1, floor + 2.4, z1);

/** the TERRACE shrine's spot: 3 m of level floor all round (the sheet's (−28, 886) had 2 m to the terrace face's edge, x −26). The
 *  main way passes 11 m off, so the zone over the hall stair's exit lights it */
const TERRACE_AT = { x: -29, z: 888 };

export const PALACE_SHRINES: readonly PalaceShrine[] = [
  {
    id: 22, key: 'SANMON', name: 'Sanmon shrine', x: 30, z: 797, toward: [10, 799.5], lantern: [1, -0.6],
    zones: [
      over(D.sanmon.x0, D.sanmon.z1 + 0.2, D.sanmon.x1, 795, fl), // the sanmon's mouth, between W1's two decks
      ...(INNER_MAZE_ON.on ? [] : [over(12, D.w1.z0 + 0.2, 20, D.w1.z1, deck)]), // W1 behind its tower door (gone when indoor maze replaces K0)
    ],
    // ITS QUIET: the way in through the sanmon, as far out as the enemies' circle reached (15 m), and the doorstep up to the edge of the yard's battle. That circle ran
    // 13 m into the battle's ground, and there no archer ever drew (the Enemies coder, 2026-12-26). High enough for his jumps
    quiet: [box3(D.sanmon.x0, fl - 6, INNER_MAZE_ON.on ? INNER_MAZE.fightTo : 782, D.sanmon.x1, fl + 5, D.sanmon.z1), box3(YARD_DOORSTEP.x0, fl - 1, D.sanmon.z1, YARD_DOORSTEP.x1, fl + 5, YARD_DOORSTEP.z1)],
  },
  {
    id: 23, key: 'GARDEN GATE', name: 'Garden gate shrine', x: 30, z: 845, toward: [14, 874], lantern: [1.1, 0.5],
    zones: [over(G3.x0, G3.z1 + 0.2, G3.x1, 840, fl)], // G3's mouth
  },
  {
    id: 24, key: 'TERRACE', name: 'Terrace shrine', ...TERRACE_AT, toward: [-32, 878.5], lantern: [-0.8, 0.9],
    zones: [
      over(S3.pass[0] - 0.5, S3.z1 + 0.2, S3.pass[1] + 0.5, 879, terrace), // the hall stair's exit (the main way turns west here, 11 m short of the shrine)
      over(WEST.g5.x1, 879, -27, 893, terrace), // the strip along the terrace face's landing (z 880 … 892)
    ],
  },
  { id: 25, key: 'FORECOURT', name: 'Forecourt shrine', x: FORECOURT.shrine.x, z: FORECOURT.shrine.z, toward: [-8, 911], lantern: [-0.9, -0.6],
    zones: [over(-21.2, WEST.gap.z0, -20, WEST.gap.z1, FORECOURT.floor)], // the west gap's mouth: who turns straight north along the wall passes over 4 m off
  },
];

/** The shrines of this level. WITH THE TEMPLE's GARDEN BUILT there are three: number 23 stands on the terrace he comes in over, and number 24 (the Terrace) is not placed and never given to another. The Forecourt shrine stands in
 *  his way at the head of the great stair, before the broken torii (`COURT_HEAD_SHRINE`): the way is no wider there than its reach, so nobody walks
 *  past it, and it needs no zone (the lead's ruling: one kind of shrine). */
export function shrinesOf(level: Level): readonly PalaceShrine[] {
  if (!courtStands(level)) return PALACE_SHRINES;
  const E = ENTRANCE_SHRINE, T = GARDEN_PLAN.terrace;
  // THE ENTRANCE's ZONES: the way up from the steps' foot on, as wide as gate 3's passage, for everybody comes that way whichever side he hugs, and the whole terrace,
  // for whoever jumps the first. (By its reach alone the shrine misses who keeps to the terrace's west side.) The first runs on over the terrace, because the rule for a
  // shrine's way starts walking at a zone's MIDDLE (`shrineResumeProblems`): on the steps or before them it finds no way up, on the terrace it stands at the shrine's height
  // (it begins behind gate 3's bar: before it, in the lane, a fight may still be on)
  const wayUp = box3(G3.passage[0], T.top - 0.5, T.passage.z0 + 1.5, G3.passage[1], T.top + 2.4, T.floor.z1);
  // ITS QUIET IS THE LANDING HE COMES IN OVER AND THE PASSAGE BEHIND IT, not the steps down into the garden: round a fight's ground runs a strip 4 m wide in which he is still
  // pressed, and that may not reach into a shrine's quiet (the Mechanics Lead). A circle round it would be a safe place in the battle. High enough for his jumps (the Mechanics
  // Lead: 5 m over the landing, 1 m under it)
  const quiet = [{ ...T.passage, z0: T.passage.z0 + 1.5 }, T.quiet].map((q) => box3(q.x0, GARDEN_PLAN.floor - 1, q.z0, q.x1, T.top + 5, q.z1));
  const terraceFloor = over(T.floor.x0, T.floor.z0, T.floor.x1, T.floor.z1, T.top);
  return PALACE_SHRINES.filter((s) => s.key !== 'TERRACE').map((s): PalaceShrine => {
    if (s.key === 'GARDEN GATE') return { ...s, x: E.x, z: E.z, toward: E.toward, lantern: [1.1, -0.5], zones: [wayUp, terraceFloor], quiet };
    if (s.key === 'FORECOURT') return { ...s, x: COURT_HEAD_SHRINE.x, z: COURT_HEAD_SHRINE.z, toward: [0, 930], lantern: [-1.3, -0.4], zones: [] };
    return s;
  });
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** Place the palace's four shrines (nothing where the palace is not built, or where all four already stand: number, name and place). */
export function placeShrines(level: Level): void {
  if (!fortGraph(level).spaces.length) return;
  const stands = (s: PalaceShrine) => level.checkpoints.some((c) => c.shrine && c.id === s.id && c.name === s.name && Math.hypot(c.pos.x - s.x, c.pos.z - s.z) < 0.01);
  const shrines = shrinesOf(level);
  if (shrines.every(stands)) return;
  const b = new PalaceBuilder(level);
  const ground = (x: number, z: number, floor: number) => r3(b.ph.groundHeight(x, z, floor + 1.5).y);
  const floorOf: Record<PalaceShrine['key'], number> = { SANMON: fl, 'GARDEN GATE': courtStands(level) ? ENTRANCE_SHRINE.y : fl, TERRACE: terrace, FORECOURT: FORECOURT.floor };
  for (const s of shrines) {
    const other = level.checkpoints.find((c) => c.id === s.id);
    if (other) throw new Error(`checkpoint ${s.id}: the palace's ${s.name} needs this number, but ${other.name ?? 'an unnamed checkpoint'} already has it`);
  }
  const made: Checkpoint[] = shrines.map((s) => {
    const y = floorOf[s.key];
    const yaw = r3(yawOf({ x: s.toward[0] - s.x, y: 0, z: s.toward[1] - s.z }));
    const lx = r3(s.x + s.lantern[0]), lz = r3(s.z + s.lantern[1]);
    b.addDecor({ kind: 'stoneLantern', tag: 'resume-shrine', pos: { x: lx, y: ground(lx, lz, y), z: lz }, yaw, scale: 1, seed: s.id });
    return { id: s.id, leg: 4, shrine: true, name: s.name, yaw, pos: { x: s.x, y: ground(s.x, s.z, y), z: s.z }, ...(s.zones.length ? { activateZones: structuredClone(s.zones) } : {}), ...(s.quiet ? { quiet: structuredClone(s.quiet) } : {}) }; // (a copy: what is done to a finished level, the valley's lift, must not reach the constants)
  });
  // (before the Temple walk shrine, the last on the level; were it ever gone, at the end)
  const temple = level.checkpoints.findIndex((c) => c.shrine && c.name === 'Temple walk shrine');
  level.checkpoints.splice(temple < 0 ? level.checkpoints.length : temple, 0, ...made);
  // (with the temple's court the Terrace shrine is gone: a run saved there starts at the covered way's, before the court; its number is never given again)
  // (so is the Temple walk's: the mountain lies there. Whoever saved at it had come past the garden, and wakes at the Shogun's entrance; the Captain, 24 Dec)
  if (courtStands(level)) {
    const walk = level.checkpoints.find((c) => c.shrine && c.name === 'Temple walk shrine');
    level.retiredShrines = [...(level.retiredShrines ?? []), { id: 24, to: ENTRANCE_SHRINE.id }, ...(walk ? [{ id: walk.id, to: COURT_HEAD_SHRINE.id }] : [])];
    if (walk) level.checkpoints.splice(level.checkpoints.indexOf(walk), 1);
  }
  const rec = STRETCH_OF.get(level);
  if (rec) for (const c of made) (rec.replaced ??= []).push({ kind: 'checkpoint', id: c.id, by: PALACE_BY, added: true });
}
