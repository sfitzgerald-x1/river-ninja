// HOPS THE REAL PLAYER HAS MADE. The reach model (ascent/closure.ts) must accept every one of them: a model shorter than the
// player passes a level he can break out of. `airAcross` takes its limits from here where the measured tables fall short, and
// ascent/realHops.test.ts asks the model each hop. A NEW HOP IS A NEW ROW; a row leaves only when the player can no longer make it.
//
// Sources: FLAT = movement's reach-logs (edge to edge, best of 3,000 to 10,000 searched tries); LEVEL = the Movement Audit's hoplogs
// (`from` = where the run-up began, `to` = where he came to rest, or the target when `within` is 3.5).
// `spin: 'today'` = made with the air spin's lift, which #493 took away; 'any' = made without it.

/** The air spin lifted him until #493 (on main since ef7c06b4): a hop on the level made with that lift is no longer asked. */
export const SPIN_LIFTS: boolean = false;
/** The FLAT gaps made with it are all landings 2.5 to 4.5 m UP. Movement has measured those heights again under #493 (raised-landings-*.txt), so
 *  they set no limit any more; the rows stay as a record of the old spin. */
export const RAISED_REMEASURED: boolean = true;

/** BARE EARTH CLIMBED FROM ITS OWN FOOT: the highest bank he has topped (85°, flat foot, 0.5 m grid: 5.05 m, 336 of 10,000 with no ability; from 5.1 m up
 *  never, 10,000 to 20,000 tries a kit; abilities do not help; his feet reach 5.14 m: movement 7d81a266), and the model's limit, + 5 % as every
 *  long-searched row (the lead, 2026-12-22). A bump at the foot counts as height; the 2 m grid run is still owed. BUILD against 5.5 m, not this. */
export const EARTH_TOPPED = 5.05, EARTH_CLIMB = 5.3;
/** ... and across a gap: no landing on bare earth 4 m up or higher, with Phase or without (movement, 4,600 tries a row). It holds once the rows
 *  made with the old spin go: he did land higher with that. */
export const EARTH_FLIGHT_NEVER = 4;

export interface FlatHop { gap: number; rise: number; onto: 'solid' | 'terrain'; phase: boolean; spin: 'today' | 'any'; what: string; log: string; /** the best of a long search (36,000 tries or more) */ long?: boolean }
export interface LevelHop { seed: number; from: readonly number[]; to: readonly number[]; within: number; phase: boolean; spin: 'today' | 'any'; what: string; log: string; /** what closed it: he can no longer make it there, kept as a record, not asked */ gone?: string }

export const FLAT_HOPS: readonly FlatHop[] = [
  { gap: 26, rise: 0, onto: 'solid', phase: false, spin: 'any', what: 'L4 3 x 3 m pier from rest', log: 'gorge-level-and-lower.txt:13' },
  { gap: 27, rise: -1, onto: 'solid', phase: false, spin: 'any', what: 'L4 3 x 3 m pier from rest, landing 1 m lower', log: 'gorge-level-and-lower.txt:13' },
  { gap: 37, rise: 0, onto: 'solid', phase: true, spin: 'any', what: 'L4 3 x 3 m pier from rest', log: 'gorge-level-and-lower.txt:14' },
  { gap: 27.5, rise: 0, onto: 'solid', phase: false, spin: 'any', what: 'L1 open trail at a sprint', log: 'gorge-level-and-lower.txt:17' },
  { gap: 29, rise: -1, onto: 'solid', phase: false, spin: 'any', what: 'L1 open trail at a sprint, landing 1 m lower', log: 'gorge-level-and-lower.txt:17' },
  { gap: 38, rise: 0, onto: 'solid', phase: true, spin: 'any', what: 'L1 open trail at a sprint', log: 'gorge-level-and-lower.txt:18' },
  { gap: 27, rise: 0, onto: 'solid', phase: false, spin: 'any', what: 'L2 8 m stub after a 90 degree turn', log: 'gorge-level-and-lower.txt:21' },
  { gap: 28, rise: -1, onto: 'solid', phase: false, spin: 'any', what: 'L2 8 m stub after a 90 degree turn, landing 1 m lower', log: 'gorge-level-and-lower.txt:21' },
  { gap: 38.5, rise: 0, onto: 'solid', phase: true, spin: 'any', what: 'L2 8 m stub after a 90 degree turn', log: 'gorge-level-and-lower.txt:22' },
  { gap: 25, rise: 0, onto: 'solid', phase: false, spin: 'any', what: 'L3 4 m stub after a 90 degree turn', log: 'gorge-level-and-lower.txt:25' },
  { gap: 26, rise: -1, onto: 'solid', phase: false, spin: 'any', what: 'L3 4 m stub after a 90 degree turn, landing 1 m lower', log: 'gorge-level-and-lower.txt:25' },
  { gap: 37, rise: 0, onto: 'solid', phase: true, spin: 'any', what: 'L3 4 m stub after a 90 degree turn', log: 'gorge-level-and-lower.txt:26' },
  { gap: 33.5, rise: -7, onto: 'solid', phase: false, spin: 'any', what: 'L5 open trail, landing 7 m LOWER', log: 'gorge-level-and-lower.txt:29' },
  { gap: 42, rise: -7, onto: 'solid', phase: true, spin: 'any', what: 'L5 open trail, landing 7 m LOWER', log: 'gorge-level-and-lower.txt:30' },
  { gap: 30.5, rise: -3, onto: 'solid', phase: false, spin: 'any', what: 'L5 open trail, landing 3 m LOWER', log: 'gorge-level-and-lower.txt:31' },
  { gap: 41, rise: -3, onto: 'solid', phase: true, spin: 'any', what: 'L5 open trail, landing 3 m LOWER', log: 'gorge-level-and-lower.txt:32' },
  { gap: 37, rise: -12, onto: 'solid', phase: false, spin: 'any', what: 'L5 open trail, landing 12 m LOWER', log: 'gorge-level-and-lower.txt:33' },
  { gap: 45, rise: -12, onto: 'solid', phase: true, spin: 'any', what: 'L5 open trail, landing 12 m LOWER', log: 'gorge-level-and-lower.txt:34' },
  { gap: 27, rise: 0, onto: 'solid', phase: false, spin: 'any', what: 'F8 8 m deck out of the bamboo', log: 'gorge-level-and-lower.txt:35' },
  { gap: 28, rise: -1, onto: 'solid', phase: false, spin: 'any', what: 'F8 8 m deck out of the bamboo, landing 1 m lower', log: 'gorge-level-and-lower.txt:35' },
  { gap: 38.5, rise: 0, onto: 'solid', phase: true, spin: 'any', what: 'F8 8 m deck out of the bamboo', log: 'gorge-level-and-lower.txt:36' },
  { gap: 28, rise: 0, onto: 'solid', phase: false, spin: 'any', what: 'F4 4 m deck out of the bamboo', log: 'gorge-level-and-lower.txt:40' },
  { gap: 29, rise: -1, onto: 'solid', phase: false, spin: 'any', what: 'F4 4 m deck out of the bamboo, landing 1 m lower', log: 'gorge-level-and-lower.txt:40' },
  { gap: 27.5, rise: 0, onto: 'solid', phase: false, spin: 'any', what: 'F6 6 m deck out of the bamboo', log: 'gorge-level-and-lower.txt:44' },
  { gap: 28.5, rise: -1, onto: 'solid', phase: false, spin: 'any', what: 'F6 6 m deck out of the bamboo, landing 1 m lower', log: 'gorge-level-and-lower.txt:44' },
  { gap: 29.5, rise: 0, onto: 'solid', phase: false, spin: 'any', what: 'F12 12 m deck out of the bamboo', log: 'gorge-level-and-lower.txt:48' },
  { gap: 30, rise: -1, onto: 'solid', phase: false, spin: 'any', what: 'F12 12 m deck out of the bamboo, landing 1 m lower', log: 'gorge-level-and-lower.txt:48' },
  { gap: 21, rise: 3, onto: 'terrain', phase: false, spin: 'today', what: 'pier, standing, lip +3 m', log: 'raised-lip-todays-spin.txt:1' },
  { gap: 25, rise: 3, onto: 'solid', phase: false, spin: 'today', what: 'pier, standing, lip +3 m', log: 'raised-lip-todays-spin.txt:2' },
  { gap: 21, rise: 3.5, onto: 'terrain', phase: false, spin: 'today', what: 'pier, standing, lip +3.5 m', log: 'raised-lip-todays-spin.txt:3' },
  { gap: 26, rise: 3.5, onto: 'solid', phase: false, spin: 'today', what: 'pier, standing, lip +3.5 m', log: 'raised-lip-todays-spin.txt:4' },
  { gap: 25, rise: 2.5, onto: 'terrain', phase: false, spin: 'today', what: 'pier, standing, lip +2.5 m', log: 'raised-lip-todays-spin.txt:5' },
  { gap: 24, rise: 2.5, onto: 'solid', phase: false, spin: 'today', what: 'pier, standing, lip +2.5 m', log: 'raised-lip-todays-spin.txt:6' },
  { gap: 19, rise: 4, onto: 'terrain', phase: false, spin: 'today', what: 'pier, standing, lip +4 m', log: 'raised-lip-todays-spin.txt:7' },
  { gap: 25, rise: 4, onto: 'solid', phase: false, spin: 'today', what: 'pier, standing, lip +4 m', log: 'raised-lip-todays-spin.txt:8' },
  { gap: 17, rise: 4.5, onto: 'terrain', phase: false, spin: 'today', what: 'pier, standing, lip +4.5 m', log: 'raised-lip-todays-spin.txt:9' },
  { gap: 23, rise: 4.5, onto: 'solid', phase: false, spin: 'today', what: 'pier, standing, lip +4.5 m', log: 'raised-lip-todays-spin.txt:10' },
  { gap: 21, rise: 3, onto: 'terrain', phase: false, spin: 'today', what: 'stub, sprinting, lip +3 m', log: 'raised-lip-todays-spin.txt:11' },
  { gap: 27, rise: 3, onto: 'solid', phase: false, spin: 'today', what: 'stub, sprinting, lip +3 m', log: 'raised-lip-todays-spin.txt:12' },
  { gap: 22, rise: 3.5, onto: 'terrain', phase: false, spin: 'today', what: 'stub, sprinting, lip +3.5 m', log: 'raised-lip-todays-spin.txt:13' },
  { gap: 25, rise: 3.5, onto: 'solid', phase: false, spin: 'today', what: 'stub, sprinting, lip +3.5 m', log: 'raised-lip-todays-spin.txt:14' },
  { gap: 25, rise: 2.5, onto: 'terrain', phase: false, spin: 'today', what: 'stub, sprinting, lip +2.5 m', log: 'raised-lip-todays-spin.txt:15' },
  { gap: 27, rise: 2.5, onto: 'solid', phase: false, spin: 'today', what: 'stub, sprinting, lip +2.5 m', log: 'raised-lip-todays-spin.txt:16' },
  { gap: 21, rise: 4, onto: 'terrain', phase: false, spin: 'today', what: 'stub, sprinting, lip +4 m', log: 'raised-lip-todays-spin.txt:17' },
  { gap: 24, rise: 4, onto: 'solid', phase: false, spin: 'today', what: 'stub, sprinting, lip +4 m', log: 'raised-lip-todays-spin.txt:18' },
  { gap: 17, rise: 4.5, onto: 'terrain', phase: false, spin: 'today', what: 'stub, sprinting, lip +4.5 m', log: 'raised-lip-todays-spin.txt:19' },
  { gap: 25, rise: 4.5, onto: 'solid', phase: false, spin: 'today', what: 'stub, sprinting, lip +4.5 m', log: 'raised-lip-todays-spin.txt:20' },
  { gap: 20, rise: 3, onto: 'terrain', phase: false, spin: 'any', what: 'rock lip +3 m', log: 'raised-lip-3m-new-spin.txt:1' },
  { gap: 17.3, rise: 3, onto: 'terrain', phase: false, spin: 'any', what: 'rock lip +3 m, two jumps and dash, no sword', log: 'raised-lip-ordinary.txt' },
  { gap: 18.3, rise: 2.5, onto: 'terrain', phase: false, spin: 'any', what: 'rock lip +2.5 m, two jumps and dash, no sword', log: 'raised-lip-ordinary.txt' },
  { gap: 22.6, rise: 3, onto: 'terrain', phase: true, spin: 'any', what: 'rock lip +3 m, two jumps, dash and one Phase step', log: 'raised-lip-ordinary.txt' },
  { gap: 21, rise: 2.5, onto: 'terrain', phase: false, spin: 'any', what: 'from a full sprint onto bare earth 2.5 m up (11 landings)', log: 'movement 9fff2215, main e47c7953' },
  { gap: 17.5, rise: 3.5, onto: 'terrain', phase: false, spin: 'any', what: 'from a full sprint onto bare earth 3.5 m up (8)', log: 'movement 9fff2215, main e47c7953' },
  { gap: 26, rise: 2.5, onto: 'solid', phase: false, spin: 'any', what: 'from a full sprint onto a built edge 2.5 m up (1)', log: 'movement 9fff2215, main e47c7953' },
  { gap: 23, rise: 3.5, onto: 'solid', phase: false, spin: 'any', what: 'from a full sprint onto a built edge 3.5 m up (42)', log: 'movement 9fff2215, main e47c7953' },
  { gap: 31.5, rise: 2.5, onto: 'terrain', phase: true, spin: 'any', what: 'from a full sprint onto bare earth 2.5 m up (so far)', log: 'movement 9fff2215, main e47c7953' },
  { gap: 28.5, rise: 3, onto: 'terrain', phase: true, spin: 'any', what: 'from a full sprint onto bare earth 3 m up (so far)', log: 'movement 9fff2215, main e47c7953' },
  { gap: 25.5, rise: 3.5, onto: 'terrain', phase: true, spin: 'any', what: 'from a full sprint onto bare earth 3.5 m up (so far)', log: 'movement 9fff2215, main e47c7953' },
  { gap: 33.5, rise: 2.5, onto: 'solid', phase: true, spin: 'any', what: 'from a full sprint onto a built edge 2.5 m up (so far)', log: 'movement 9fff2215, main e47c7953' },
  { gap: 33, rise: 3, onto: 'solid', phase: true, spin: 'any', what: 'from a full sprint onto a built edge 3 m up (so far)', log: 'movement 9fff2215, main e47c7953' },
  { gap: 34.5, rise: 3.5, onto: 'solid', phase: true, spin: 'any', what: 'from a full sprint onto a built edge 3.5 m up (at least)', log: 'movement ecf0cc33, main e47c7953' },
  { gap: 22.5, rise: 4, onto: 'solid', phase: false, spin: 'any', what: 'from a full sprint onto a built edge 4 m up (1 landing in 9,700 tries)', log: 'movement ecf0cc33, main e47c7953' },
  { gap: 33, rise: 4, onto: 'solid', phase: true, spin: 'any', what: 'from a full sprint onto a built edge 4 m up (1 in 7,900)', log: 'movement ecf0cc33, main e47c7953' },
  { gap: 19, rise: 4.5, onto: 'solid', phase: false, spin: 'any', what: 'from a full sprint onto a built edge 4.5 m up (3 in 7,900)', log: 'movement ecf0cc33, main e47c7953' },
  { gap: 29, rise: 0, onto: 'solid', phase: false, spin: 'any', what: 'from a full sprint, level', log: 'level-and-lower-main-e47c7953.txt' },
  { gap: 39, rise: 0, onto: 'solid', phase: true, spin: 'any', what: 'from a full sprint, level', log: 'level-and-lower-main-e47c7953.txt' },
  { gap: 29.5, rise: -3, onto: 'solid', phase: false, spin: 'any', what: 'from a full sprint, 3 m lower', log: 'level-and-lower-main-e47c7953.txt' },
  { gap: 40.5, rise: -3, onto: 'solid', phase: true, spin: 'any', what: 'from a full sprint, 3 m lower', log: 'level-and-lower-main-e47c7953.txt' },
  { gap: 32.5, rise: -7, onto: 'solid', phase: false, spin: 'any', what: 'from a full sprint, 7 m lower', log: 'level-and-lower-main-e47c7953.txt' },
  { gap: 44, rise: -7, onto: 'solid', phase: true, spin: 'any', what: 'from a full sprint, 7 m lower', log: 'level-and-lower-main-e47c7953.txt' },
  { gap: 36, rise: -12, onto: 'solid', phase: false, spin: 'any', what: 'from a full sprint, 12 m lower', log: 'level-and-lower-main-e47c7953.txt' },
  { gap: 49.5, rise: -12, onto: 'solid', phase: true, spin: 'any', what: 'from a full sprint, 12 m lower', log: 'level-and-lower-main-e47c7953.txt' },
  { gap: 39.5, rise: -20, onto: 'solid', phase: false, spin: 'any', what: 'from a full sprint, 20 m lower', log: 'level-and-lower-main-e47c7953.txt' },
  { gap: 48.5, rise: -20, onto: 'solid', phase: true, spin: 'any', what: 'from a full sprint, 20 m lower (under-searched)', log: 'level-and-lower-main-e47c7953.txt' },
  { gap: 30, rise: 4.5, onto: 'solid', phase: true, spin: 'any', what: 'from a full sprint, a built edge 4.5 m up', log: 'raised-landings-main-e47c7953.txt' },
  { gap: 22.5, rise: 2, onto: 'terrain', phase: false, spin: 'any', what: 'from a full sprint onto bare earth 2 m up (three searches, 61,500 tries)', log: 'raised-landings-long-main-e47c7953.txt', long: true },
  { gap: 17.5, rise: 5, onto: 'solid', phase: false, spin: 'any', what: 'from a full sprint onto a built edge 5 m up (10,200 tries)', log: 'movement 39f68bd5, main e47c7953' },
  { gap: 23.5, rise: 1, onto: 'terrain', phase: false, spin: 'any', what: 'from a full sprint onto bare earth 1 m up (8,200 tries)', log: 'movement c8924e77, main e47c7953' },
  { gap: 16.5, rise: 5.5, onto: 'solid', phase: false, spin: 'any', what: 'from a full sprint onto a built edge 5.5 m up', log: 'movement c8924e77, main e47c7953' },
  { gap: 33, rise: 1, onto: 'terrain', phase: true, spin: 'any', what: 'from a full sprint onto bare earth 1 m up', log: 'raised-landings-2-main-e47c7953.txt' },
  { gap: 31, rise: 2, onto: 'terrain', phase: true, spin: 'any', what: 'from a full sprint onto bare earth 2 m up', log: 'raised-landings-2-main-e47c7953.txt' },
  { gap: 29, rise: 5, onto: 'solid', phase: true, spin: 'any', what: 'from a full sprint onto a built edge 5 m up', log: 'raised-landings-2-main-e47c7953.txt' },
  { gap: 28, rise: 5.5, onto: 'solid', phase: true, spin: 'any', what: 'from a full sprint onto a built edge 5.5 m up', log: 'raised-landings-2-main-e47c7953.txt' },
  { gap: 25.5, rise: 1, onto: 'terrain', phase: false, spin: 'any', what: 'from a full sprint onto bare earth 1 m up (36,700 tries, one landing)', log: 'raised-landings-long-main-e47c7953.txt', long: true },
  { gap: 21.5, rise: 2.25, onto: 'terrain', phase: false, spin: 'any', what: 'from a full sprint onto bare earth 2.25 m up (18,200 tries)', log: 'raised-landings-long-main-e47c7953.txt' },
  { gap: 23, rise: 1.5, onto: 'terrain', phase: false, spin: 'any', what: 'from a full sprint onto bare earth 1.5 m up (two searches, 40,400 tries)', log: 'movement 26b134f5, main e47c7953', long: true },
  { gap: 22.5, rise: 1.75, onto: 'terrain', phase: false, spin: 'any', what: 'from a full sprint onto bare earth 1.75 m up (two searches, 40,400 tries)', log: 'movement 26b134f5, main e47c7953', long: true },
  { gap: 38, rise: -2, onto: 'terrain', phase: true, spin: 'any', what: 'from a full sprint onto bare earth 2 m lower', log: 'roof-and-low-earth-main-e47c7953.txt' },
  { gap: 36.5, rise: -1, onto: 'terrain', phase: true, spin: 'any', what: 'from a full sprint onto bare earth 1 m lower', log: 'roof-and-low-earth-main-e47c7953.txt' },
  { gap: 34.5, rise: -0.5, onto: 'terrain', phase: true, spin: 'any', what: 'from a full sprint onto bare earth 0.5 m lower', log: 'roof-and-low-earth-main-e47c7953.txt' },
  { gap: 32, rise: 1.5, onto: 'terrain', phase: true, spin: 'any', what: 'from a full sprint onto bare earth 1.5 m up', log: 'roof-and-low-earth-main-e47c7953.txt' },
  { gap: 32, rise: 1.75, onto: 'terrain', phase: true, spin: 'any', what: 'from a full sprint onto bare earth 1.75 m up', log: 'roof-and-low-earth-main-e47c7953.txt' },
  { gap: 31.5, rise: 2, onto: 'terrain', phase: true, spin: 'any', what: 'from a full sprint onto bare earth 2 m up (second search)', log: 'roof-and-low-earth-main-e47c7953.txt' },
  { gap: 40.5, rise: -2, onto: 'solid', phase: true, spin: 'any', what: 'from a full sprint onto a built edge 2 m lower', log: 'roof-and-low-earth-main-e47c7953.txt' },
  { gap: 39, rise: -1, onto: 'solid', phase: true, spin: 'any', what: 'from a full sprint onto a built edge 1 m lower', log: 'roof-and-low-earth-main-e47c7953.txt' },
  { gap: 39, rise: -0.5, onto: 'solid', phase: true, spin: 'any', what: 'from a full sprint onto a built edge 0.5 m lower', log: 'roof-and-low-earth-main-e47c7953.txt' },
  { gap: 20, rise: 3, onto: 'terrain', phase: false, spin: 'any', what: 'from a full sprint onto bare earth 3 m up (two long searches)', log: 'no-ability-2m-banks-long-main-e47c7953.txt', long: true },
  { gap: 21.5, rise: 2.5, onto: 'terrain', phase: false, spin: 'any', what: 'from a full sprint onto bare earth 2.5 m up (two long searches)', log: 'no-ability-2m-banks-long-main-e47c7953.txt', long: true },
  { gap: 21.5, rise: 4.5, onto: 'solid', phase: false, spin: 'any', what: 'from a full sprint onto a built edge 4.5 m up (two long searches)', log: 'no-ability-2m-banks-long-main-e47c7953.txt', long: true },
  { gap: 20.5, rise: 5, onto: 'solid', phase: false, spin: 'any', what: 'from a full sprint onto a built edge 5 m up (two long searches)', log: 'no-ability-2m-banks-long-main-e47c7953.txt', long: true },
  { gap: 18.5, rise: 5.5, onto: 'solid', phase: false, spin: 'any', what: 'from a full sprint onto a built edge 5.5 m up (two long searches)', log: 'no-ability-2m-banks-long-main-e47c7953.txt', long: true },
  { gap: 25.5, rise: 0, onto: 'terrain', phase: false, spin: 'any', what: 'from a full sprint onto bare earth at level (two searches, 38,000 tries)', log: 'earth-at-level-main-e47c7953.txt', long: true },
  { gap: 34.5, rise: 0, onto: 'terrain', phase: true, spin: 'any', what: 'from a full sprint onto bare earth at level', log: 'earth-at-level-main-e47c7953.txt' },
  { gap: 26.5, rise: 2.5, onto: 'solid', phase: false, spin: 'any', what: 'from a full sprint onto a built edge 2.5 m up', log: 'earth-at-level-main-e47c7953.txt' },
  { gap: 15, rise: 6, onto: 'solid', phase: false, spin: 'any', what: 'from a full sprint onto a built edge 6 m up', log: 'earth-at-level-main-e47c7953.txt' },
  { gap: 7, rise: 6.5, onto: 'solid', phase: false, spin: 'any', what: 'from a full sprint onto a built edge 6.5 m up (19,800 tries)', log: 'earth-at-level-main-e47c7953.txt' },
];

export const LEVEL_HOPS: readonly LevelHop[] = [
  { seed: 1, from: [44.0, 64.0, 488.6], to: [68.7, 65.8, 495.8], within: 1.5, phase: false, spin: 'today', what: 'gatehouse roof → ledge', log: 'k_gate_seed1.txt leg 1' },
  { seed: 1, from: [74.7, 65.6, 509.3], to: [74, 61.5, 549], within: 3.5, phase: false, spin: 'today', what: 'ledge → past his seal (search A)', log: 'k_gate_seed1.txt leg 3' },
  { seed: 1, from: [69.0, 65.8, 527.0], to: [74, 61.5, 549], within: 3.5, phase: false, spin: 'today', what: 'ledge → past his seal (search B)', log: 'k_gate_seed1.txt hop 3' },
  { seed: 100, from: [44.5, 64.0, 489.1], to: [67.3, 65.6, 495.3], within: 1.5, phase: false, spin: 'today', what: 'gatehouse roof → ledge', log: 'k_gate_main.txt leg 1' },
  { seed: 100, from: [70.0, 65.9, 530.5], to: [70.5, 62.7, 552.5], within: 3.5, phase: false, spin: 'today', what: 'ledge → past his seal', log: 'k_gate_main.txt hop 3' },
  { seed: 100, from: [66.5, 65.5, 531.5], to: [70.5, 62.7, 552.5], within: 3.5, phase: false, spin: 'any', what: 'ledge → past his seal', log: 'k_gate_new.txt hop 3', gone: '#503: no place to stand is left on that ledge' },
  { seed: 100, from: [-3.3, 75.5, 421.0], to: [16.1, 63.0, 451.9], within: 1.5, phase: false, spin: 'any', what: 'rock 1478 → run-rock 1780', log: 'k_round100.txt leg 3' },
  { seed: 100, from: [16.1, 63.0, 451.9], to: [10.4, 63.0, 470.1], within: 1.5, phase: false, spin: 'any', what: 'run-rock 1780 → the bank', log: 'k_round100.txt leg 4' },
  { seed: 100, from: [10.4, 63.0, 470.1], to: [30.8, 65.2, 469.1], within: 1.5, phase: false, spin: 'any', what: 'the bank → the east bank', log: 'k_round100.txt leg 5' },
  { seed: 100, from: [30.8, 65.2, 469.1], to: [44.0, 64.0, 489.1], within: 3.5, phase: false, spin: 'any', what: 'the east bank → gatehouse roof', log: 'k_round100.txt leg 6' },
  { seed: 1, from: [-24.0, 13.8, -127.0], to: [-23.18, 17.92, -102.57], within: 1.5, phase: true, spin: 'today', what: 'the King\'s parapet → the shelf past his seal', log: 'k_king1.txt' },
  { seed: 1, from: [-46.4, 14.0, -89.1], to: [-40.7, 19.4, -83.8], within: 1.5, phase: false, spin: 'any', what: 'high ground west of the King\'s fort → the wall top by it (4.6 m across, 5.2 m up, by the edge)', log: 'Movement Audit 296e0bd8, try 168' },
  { seed: 1, from: [-33.6, 14.8, -78.5], to: [-35.8, 19.4, -79.2], within: 1.5, phase: false, spin: 'any', what: 'up onto shrine wall 161 from its far side', log: 'Movement Audit 296e0bd8, try 168' },
];

const binds = (h: FlatHop): boolean => h.spin === 'any' || !RAISED_REMEASURED;
export const flatHops = (): FlatHop[] => FLAT_HOPS.filter(binds);
export const levelHops = (): LevelHop[] => LEVEL_HOPS.filter((h) => !h.gone && (SPIN_LIFTS || h.spin === 'any'));

/** A row searched only ONCE may be this much too short (movement: + 1 m of earth grew by 2 m in its long search). */
export const ONCE_MARGIN = 2;
/** A row as the model reads it (the lead): from a LONG search (36,000 tries or more) as measured; a raised row searched once + ONCE_MARGIN, but never
 *  over the nearest long-searched row below it, and never under what he did. With Phase as measured: its own margin is larger (closure.ts). */
function allowed(h: FlatHop): number {
  if (h.long || h.phase || h.rise <= 0) return h.gap;
  let under = -Infinity, cap = Infinity;
  for (const q of FLAT_HOPS) if (q.long && binds(q) && q.onto === h.onto && !q.phase && q.rise <= h.rise && q.rise > under) { under = q.rise; cap = q.gap; }
  return Math.max(h.gap, Math.min(h.gap + ONCE_MARGIN, cap));
}
/** One kind of flight by its OWN rows (this landing, with Phase or without): at a measured height the longest of that row and every higher one,
 *  between two rows the LOWER landing's (the longer), over the last row that row's. null under its first row. */
function ownReach(rise: number, onto: 'solid' | 'terrain', phase: boolean): number | null {
  let at = -Infinity, best = 0;
  for (const h of FLAT_HOPS) if (binds(h) && h.onto === onto && h.phase === phase && h.rise <= rise + 1e-9 && h.rise > at) at = h.rise;
  for (const h of FLAT_HOPS) if (binds(h) && h.onto === onto && h.phase === phase && h.rise >= at - 1e-9) best = Math.max(best, allowed(h));
  return at === -Infinity && onto === 'terrain' ? null : best;
}

/** The longest gap (m, edge to edge) the model lets him cross onto a landing `rise` m up, before the margin; 0 if none. AN UPPER BOUND (the lead):
 *  where his kind of flight is not measured, the nearest LOWER landing's distance holds (he may fall short of it, never pass it), and a row
 *  of ANOTHER kind never shortens it. Bare earth under its first row: the built edge's; at EARTH_FLIGHT_NEVER and over: none. What he lands on
 *  without a hold (bare earth) he lands on with one, and what he does without Phase he does with it. */
export function realReach(rise: number, onto: 'solid' | 'terrain', phase: boolean): number {
  if (onto === 'terrain' && rise >= EARTH_FLIGHT_NEVER) return 0;
  const of = (o: 'solid' | 'terrain', p: boolean): number => ownReach(rise, o, p) ?? ownReach(rise, 'solid', p) ?? 0;
  let best = of(onto, phase);
  // (what he lands on without a hold he lands on with one: only as high as he does land on bare earth, not its last row carried on upwards)
  const earth = onto === 'solid' && rise < EARTH_FLIGHT_NEVER;
  if (earth) best = Math.max(best, of('terrain', phase));
  if (phase) best = Math.max(best, of(onto, false), earth ? of('terrain', false) : 0);
  return best;
}
/** The highest bare earth (m over the take-off) the model lets him get onto at all: from its own foot, up to EARTH_CLIMB. */
export const realEarthRise = (): number => EARTH_CLIMB;
