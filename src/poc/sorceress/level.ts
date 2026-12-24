// THE GROUND THE SORCERESS IS TRIED ON (her page, and her test of coming down): the court's measures, plain boxes on flat ground.
// The plan has not been shown to the user and may change: every measure is in COURT, and nowhere else. Data only: no three, no mechanics.
import type { EnemySpawn, Level, Solid } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { box3, boxAt, yawOf } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';

/** Metres. x / z from the middle of her duel's ground; +Z north. A rectangle: its middle, its size along x, its size along z. */
export const COURT = {
  ground: 60, // the flat ground, both ways …
  apron: 10, // … and what lies round it, so that nobody stands at the world's edge
  duel: { x: 0, z: 0, sx: 16, sz: 13 },
  marks: { every: 2, size: 0.45, high: 0.25 }, // the low stones round it
  pagoda: { x: -20, z: -9.5, sx: 18.8, sz: 16, high: 4.8 }, // the closed ground floor: her first piece of cover; its top is the balcony
  core: { x: -20, z: -9.5, sx: 11.8, sz: 9, high: 4.6 }, // stands on it: the balcony is 3.5 m wide round it
  stair: { x: -9.35, z: -10.3, sx: 2.5, sz: 6.4, steps: 16 }, // along the pagoda's east side, up to the south
  lantern: { x: 5, z: 0.5, size: 1, high: 3 }, // her second piece of cover
  perch: { x: -11.2, z: -2.5, over: 0.6 }, // her place on the balcony, its front corner, and how high over its floor she hangs: 11.5 m from the middle
  calls: 4, // how high over the balcony a player's feet still count as on it (a jump)
  start: { duel: { x: 0, z: -13 }, court: { x: 12, z: 11 } },
} as const;

type Rect = { x: number; z: number; sx: number; sz: number };
const over = (r: Rect, y0: number, y1: number) => box3(r.x - r.sx / 2, y0, r.z - r.sz / 2, r.x + r.sx / 2, y1, r.z + r.sz / 2);

export const DUEL = over(COURT.duel, -5, 30);
export const PERCH: Vec3 = { x: COURT.perch.x, y: COURT.pagoda.high + COURT.perch.over, z: COURT.perch.z };
/** The stair, and the balcony with the air over it. */
export const CALLS = [over(COURT.stair, 0, COURT.pagoda.high + COURT.calls), over(COURT.pagoda, COURT.pagoda.high - 0.2, COURT.pagoda.high + COURT.calls)];

export function buildCourt(): Level {
  const solids: Solid[] = [];
  let id = 9000;
  const add = (box: Solid['box'], material: Solid['material'], tag: string) => solids.push({ id: id++, box, material, tag });
  const { duel, marks: m, pagoda, core, stair, lantern } = COURT;
  add(over(pagoda, 0, pagoda.high), 'plaster', 'house');
  add(over(core, pagoda.high, pagoda.high + core.high), 'plaster', 'house');
  // (each step a box from the ground up: the lowest at the north end)
  for (let i = 0; i < stair.steps; i++) {
    const deep = stair.sz / stair.steps;
    const z = stair.z + stair.sz / 2 - deep * (i + 0.5);
    add(boxAt(stair.x, 0, z, stair.sx, (pagoda.high * (i + 1)) / stair.steps, deep), 'wood', 'stairs');
  }
  add(boxAt(lantern.x, 0, lantern.z, lantern.size, lantern.high, lantern.size), 'stone', 'lantern');
  const mark = (x: number, z: number) => add(boxAt(x, 0, z, m.size, m.high, m.size), 'stone', 'rock');
  for (let x = -duel.sx / 2; x <= duel.sx / 2 + 1e-6; x += m.every) for (const s of [-1, 1]) mark(duel.x + x, duel.z + (s * duel.sz) / 2);
  const rows = Math.floor(duel.sz / m.every);
  for (let i = 1; i < rows; i++) for (const s of [-1, 1]) mark(duel.x + (s * duel.sx) / 2, duel.z - duel.sz / 2 + (i * duel.sz) / rows);
  const half = COURT.ground / 2 + COURT.apron;
  return {
    name: "the Sorceress's test ground",
    bounds: box3(-half, -30, -half, half, 60, half),
    terrain: terrainFromFn(-half, -half, 1, 2 * half + 1, 2 * half + 1, () => 0),
    solids,
    zones: [],
    rivers: [],
    decor: [],
    spawns: { player: { ...COURT.start.duel, y: 0 }, playerYaw: 0, enemies: [] },
    forts: [],
    checkpoints: [],
    backdrop: { paper: '#f2eee4', ink: '#151515', wash: '#5d7b9b', accent: '#f08a4b', sunDir: { x: 0.4, y: 1, z: -0.3 }, fog: 0.004, seed: 1 },
  };
}

const toward = (a: { x: number; z: number }, b: { x: number; z: number }) => yawOf({ x: b.x - a.x, y: 0, z: b.z - a.z });
/** Her spawn: on her ground, or on the balcony with her ground below. */
export function herSpawn(high: boolean, id = 601): EnemySpawn {
  const middle = { x: COURT.duel.x, y: 0, z: COURT.duel.z };
  return {
    id,
    kind: 'ninja',
    class: 'sorceress',
    groupId: 20,
    ground: [DUEL],
    ...(high ? { pos: { ...PERCH }, fightAt: middle, comesDownFor: CALLS, yaw: toward(PERCH, COURT.start.court) } : { pos: { ...middle, z: 3 }, yaw: Math.PI }),
  };
}
export interface CourtScene {
  name: string;
  start: Vec3;
  yaw: number;
  spawn: EnemySpawn;
}
export const COURT_SCENES: CourtScene[] = [
  { name: '1: the duel, she is on her ground', start: { ...COURT.start.duel, y: 0 }, yaw: 0, spawn: herSpawn(false) },
  { name: '2: she starts on the balcony', start: { ...COURT.start.court, y: 0 }, yaw: toward(COURT.start.court, PERCH), spawn: herSpawn(true) },
];
