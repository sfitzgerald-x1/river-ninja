import { inPlayerView as IPV } from '../shared/perception';
import { APPEAR as APPEAR_T } from './appear';
import * as APPEARMOD from './appear';
// THE HUNT ON THE REAL FOREST (the journey's built level, seed 1: 48 hunters) — the Mechanics Lead's rows (f5ba31e2 (4)),
// the real player, 6 pips, 20 runs a row (the long rows fewer, stated). Walkers:
//   SPRINT     — S0 → X2 straight (117 m), sprinting; NEVER dodges.
//   SPRINTROLL — the same, rolls on every tell (the forest bench's timing).
//   SPRINTJUMP / CHAINROLL — the straight sprint; jumps (0.2 s before it is taut) / rolls (0.25 s before) every CHAIN and
//                answers no cut. (CHAINROLL's roll is diagonal and early: it clears the chain before it is taut.)
//   ROLLTHROUGH — the straight sprint; rolls STRAIGHT AHEAD 0.12 s before his feet reach a chain; answers no cut.
//   CANER      — THE VALLEY's OFF-TRAIL PLAYER: 3 minutes through the canes, held to P_PACE m/s on all ground (4.7 a runner in
//                thick growth, 2.6 a walk; 2.0 or less SNEAKS), by the player's own speed limit. He picks a new heading every
//                4–8 s, or after 1.5 s on a trail, among those that keep him off the trails and out of the glade; never fights.
//   CUTRUN     — S0 → X2 straight (117 m) through the canes at a RUN (no sprint); never fights.
//   FIGHTER    — WALKS the lit way to X1 (378 m, via the glade), rolls on 4 tells in 5, cuts at any hunter in reach.
//   PUNISHER   — the fighter's walk, rolls on 4 tells in 5, and PUNISHES: steps to a phantom whose cut has just resolved
//                and stands hittable, and cuts through its recovery; a throw (auto-aimed) when it is 2.6–12 m off.
//   THROWER    — stands OUTSIDE the bounds (P_AT=north: 5 m beyond the north edge at x 16; P_AT=step: the stair's top
//                step, 1 m beyond the south edge at x 22), faces the nearest living hunter and throws every 0.5 s, 20
//                throws, then waits 10 s: what a hunter hit from outside does.
//   PASSER     — the same walk and rolls, but does not stop to fight: cuts only a hunter standing IN HIS PATH (within
//                2.2 m and ± 50° of his heading), without turning to it.
//   LITWALK    — WALKS the lit way to X2 (333 m, via the glade); never dodges, never fights.
//   LITRUN     — the same at a RUN.
//   SNEAK      — crouch-walks the journey coder's least-noticed route (120 m), then assassinates 2406.
//   LOST       — wanders 3 minutes at a run (a held heading, re-picked every 4–8 s, turned back at the bounds), rolls on 4
//                tells in 5, cuts at any hunter in reach, and rests 20 s in the glade once (from 60 s).
//   STILL      — starts at the forest's middle (0, 620), walks toward the nearest hunter until it notices him, then stands
//                still until he dies (the time to the first telegraph and to death stated).
// WHAT HE PERCEIVES (P_SEE=a|b|h|c|r; the user wants white ninjas with no drawn marks): LITWALK, LITRUN, PUNISHER, LOST and CUTRUN then roll at
// EVERY strike they perceive (LITWALK and LITRUN never roll without it; PUNISHER's 4 in 5 becomes all):
//   a — every strike, as its wind-up starts; the roll 0.3 s before the cut (± 0.05), diagonally ahead (today's bots).
//   b — only a strike he SEES: on some step from its arrival to its cut a point of the hunter's body (feet, hip, chest, head)
//       or its arrival puff (1 m over the arrival point, while it winds up) is inside the chase camera's frame (60° high,
//       16:9) with a clear line from the camera: no terrain, no solid, no planted cane AS DRAWN (the kit's stems, thinned
//       along the camera's line to him as forestCanes' shader thins them; leaf sprays are not modelled). a's roll; first
//       seen after it is due → rolled on the next step.
//   h — b with a human's reaction: no roll sooner than 0.25 s (P_REACT) after he first sees it (b answers on the very next step).
//   r — he HEARS every strike and rolls at once, untrained: 0.25 s (± 0.05) after its wind-up starts, the way he is moving.
//   c — he HEARS every strike and has learned to wait: a's roll 0.25 s later, the way he is moving (standing: no direction, straight back).
// Whatever the model, each row prints the share of strikes he saw by b's rule (and when: before or after the leap's launch,
// 0.5 s in), and for every strike that HIT him whether he rolled too EARLY (his roll's cover, 0.03–0.30 s after it starts,
// was over), too LATE (its cover had not begun), had
// NO TIME (he meant to, the cut came first), was REFUSED one (pressed, no roll came), or NEVER
// rolled at it.
// Every row prints what the hunt opened beside what the bot heard (chains; cuts), and FAILS if they differ in any run (a
// runner that listened for the chain's old tell kind, 'fireLine', once heard none of its new 'chain' and reported zeros).
// Each: pips, deaths, hunters woken, where the first cut lands; every hit warned ≥ 0.8 s; at most one cut an attempt;
// hunters + keeper updating per step (asleep / in a hunt). A walk that neither arrives nor dies FAILS.
// Run: HUNT_FOREST=1 [P_N=20] [P_BOT=…] npx vitest run src/mechanics/phantom/huntforest.bench.test.ts
import { Heightfield as HeightfieldR } from '../../core/terrain';
import { caneBlocks as caneBlocksK, caneGrid, stemRadius, type CaneGrid } from './caneSight.testkit';
import { describe, expect, it } from 'vitest';
import type { Action, Level } from '../../core/contract';
import { BODY_SIZE, FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { ThirdPersonCamera } from '../../core/camera';
import { Rng, type Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { forestGraph } from '../../world/journey/forestGraph';
import { FOREST_HUNT_ON } from '../../world/journey/forestHunt';
import { LEG4_ROAD_LOOPED } from '../../world/relief.draft';
import { huntWorldReal, traceOf } from './huntkit';
import { inFrame, sees, seesPuff, type SightEye } from './seen.testkit';
import { MOVE as MOVE_T, PHANTOM as PHANTOM_T } from '../shared/tuning';
import * as HUNTMOD from './hunt';
import { insidePolygon } from './hunt';
import type { PhantomActor } from './phantom';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
// (P_MARKS) World Art's cane stand, if merged into this tree: loaded at run time only, never a static import from mechanics
if ((globalThis as B).process?.env?.P_MARKS || (globalThis as B).process?.env?.P_SEE) {
  const base = '../../render/world/';
  (globalThis as B).FOREST_FLOOR = await import(/* @vite-ignore */ base + 'forestFloor').catch(() => null);
  (globalThis as B).WALKING_PATHS = await import(/* @vite-ignore */ base + 'paths').catch(() => null);
}
const env = ((globalThis as B).process?.env ?? {}) as Record<string, string | undefined>;
if (env.P_EDGE) (APPEAR_T as B).edgeTolerance = Number(env.P_EDGE); // (the Lead's slope facts: variant b1)
const RUN = env.HUNT_FOREST === '1';
const N = Number(env.P_N ?? 20);
// the WAVE cell under test (HUNT_WAVES, absent on a head without waves)
const WAVES = (HUNTMOD as B).HUNT_WAVES as { wave: number; lull: number; lullTravel: number } | undefined;
if (WAVES) {
  if (env.P_WAVE) WAVES.wave = Number(env.P_WAVE);
  if (env.P_LULL) WAVES.lull = Number(env.P_LULL);
  if (env.P_LTRAVEL) WAVES.lullTravel = Number(env.P_LTRAVEL);
}
const BARS = env.P_BARS === '1';
type Bot = 'caner' | 'cutrun' | 'rollthrough' | 'chainroll' | 'sprintjump' | 'sprintrun' | 'lostp' | 'thrower' | 'sprint' | 'sprintroll' | 'fighter' | 'punisher' | 'passer' | 'litwalk' | 'litrun' | 'sneak' | 'lost' | 'still';
// HIS PIPS: the real player's default max is PLAYER.maxHp (5); the rows are at P_PIPS (default 6), set through the game's
// own `maxHealthUp`. P_KILLS0 applies THE GAME's HEART RULE (PLAYER.hearts: start 4, +1 at 10 / 25 / 60 unique kills,
// max 7; a pip earned mid-fight heals it): he arrives with P_KILLS0 kills (his pips from the rule), every hunter he kills
// counts once, and crossing a threshold raises his max and heals the pip.
const PIPS = Number(env.P_PIPS ?? 6);
const KILLS0 = env.P_KILLS0 === undefined ? null : Number(env.P_KILLS0);
const HEARTS = { start: 4, max: 7, kills: [10, 25, 60] };
const pipsFor = (k: number) => Math.min(HEARTS.max, HEARTS.start + HEARTS.kills.filter((a) => k >= a).length);
const SNEAK: [number, number, number][] = [[22.5,67.99,564.5],[22.5,67.96,566.5],[23.5,67.76,568.5],[25.5,67.55,570.5],[25.5,67.72,572.5],[26.5,67.8,574.5],[27.5,67.81,576.5],[27.5,67.82,578.5],[27.5,67.75,580.5],[27.5,67.64,582.5],[27.5,67.51,584.5],[27.5,67.38,586.5],[27.5,67.22,588.5],[27.5,67.06,590.5],[27.5,66.91,592.5],[27.5,66.75,594.5],[27.5,66.64,596.5],[27.5,66.64,598.5],[27.5,66.63,600.5],[27.5,66.59,602.5],[27.5,66.48,604.5],[27.5,66.34,606.5],[27.5,66.22,608.5],[27.5,66.1,610.5],[27.5,65.9,612.5],[27.5,65.61,614.5],[27.5,65.26,616.5],[27.5,64.9,618.5],[27.5,64.56,620.5],[27.5,64.27,622.5],[27.5,64.37,624.5],[27.5,64.31,626.5],[27.5,63.3,628.5],[27.5,63.07,630.5],[27.5,62.95,632.5],[27.5,62.95,636.5],[27.5,62.95,640.5],[27.5,62.95,644.5],[27.5,62.95,648.5],[27.5,62.95,652.5],[26.5,63.04,654.5],[26.5,63.04,658.5],[26.5,63.04,662.5],[26.5,63.04,666.5],[26.5,63.04,670.5],[26.5,63.04,674.5],[26.5,63.03,676.5],[26.5,62.99,678.5],[26.5,62.98,680.5],[26.5,62.99,682.5]]; // the journey coder's re-routed 0-wake sneak (2406 cleared)
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : NaN;
};

// P_LOOP=1: THE OLD FOREST LOOP (main's pursuit groups 260–302 on its road; the hunt switched off) — the comparison row
const LOOP = env.P_LOOP === '1';
if (LOOP) FOREST_HUNT_ON.on = false;
const LOOP_GROUPS = [260, 261, 262, 301, 302];
function loopRoad(): Vec3[] {
  const ids = LEG4_ROAD_LOOPED.map((q) => q.id);
  const a = ids.indexOf('snow-road'), b = ids.indexOf('snow-road-3');
  const pts: Vec3[] = [];
  for (const q of LEG4_ROAD_LOOPED.slice(a, b + 1)) for (const [x, y, z] of q.points) if (!pts.length || Math.hypot(pts[pts.length - 1].x - x, pts[pts.length - 1].z - z) > 0.5) pts.push({ x, y, z });
  return pts;
}
let LEVEL: Level | null = null;
const SEED = Number(env.P_SEED ?? 1);
/** (THE CAMERA GUARD) the game's chase camera sits `distance` (6.5 m) behind his shoulder point (feet + 1.5 m, 0.45 m
 *  aside), up to about 1 m more while its smoothed target lags a sprinter: any step with it more than 9 m from that point is a bench fault (the old scripted camera at the world origin
 *  stood hundreds of metres off), and fails the row */
const CAM_GUARD = 9.0;
const level = () => (LEVEL ??= buildJourney(SEED) as Level);
const nodeXZ = (L: Level, id: string) => {
  const n = forestGraph(L).nodes.find((q) => q.id === id)!;
  return { x: n.pos.x, z: n.pos.z };
};
// THE STAND under test (HUNT_STAND.after; absent on a head without it)
const STAND = (HUNTMOD as B).HUNT_STAND as { after: number } | undefined;
if (STAND && env.P_STAND) STAND.after = Number(env.P_STAND);
// THE SNARE under test (P_TRIP=1)
const SNARE = (HUNTMOD as B).HUNT_SNARE as { on: boolean; stun: number; litFor: number; damage: number; perWave: number } | undefined;
// (P_TRIP=1 on, 0 OFF — said outright: the forest ships with it on, so "no chain" must switch it off; absent = as shipped)
if (SNARE && env.P_TRIP) SNARE.on = env.P_TRIP === '1';
// THE TUMBLE under test (P_TUMBLE=1)
const TUMBLE = (HUNTMOD as B).HUNT_TUMBLE as { on: boolean; down: number; hold: number; extra: number; perWave: number } | undefined;
if (TUMBLE && env.P_TUMBLE === '1') TUMBLE.on = true;
if (TUMBLE && env.P_TEXTRA) TUMBLE.extra = Number(env.P_TEXTRA);
if (TUMBLE && env.P_TPER) TUMBLE.perWave = Number(env.P_TPER);
if (SNARE && env.P_SDMG) SNARE.damage = Number(env.P_SDMG);
if (SNARE && env.P_SPER) SNARE.perWave = Number(env.P_SPER);
if (SNARE && env.P_SREARM) (SNARE as B).rearm = Number(env.P_SREARM);
/** (THE CHAIN's sight) at each chain's stringing, a clear line to where he will cross it from his HEAD and from the game's camera */
const CHAINSIGHT = { n: 0, head: 0, cam: 0 };
/** a chain's ground tell: its own kind since #479 (it was a 'fireLine' before: a runner listening for that alone hears none) */
/** he is AT a junction within this of its centre (m): its clearing is 4.5 m in radius */
const JUNCTION_NEAR = 8;
/** m: the hunter's chest over its feet, as the arrival's own rule takes it (appear.ts `CHEST`) */
const CHEST_UP = (APPEARMOD as B).CHEST as number;
const isChain = (e: { kind: string }) => e.kind === 'chain' || e.kind === 'fireLine';
const TUMBLES = { n: 0, hitsInHold: 0 };
if (SNARE && env.P_STUN) SNARE.stun = Number(env.P_STUN);
if (SNARE && env.P_OFFFOR) (SNARE as B).offTrailFor = Number(env.P_OFFFOR);

/** The lit way's points from S0 to `exit` (X1 or X2): the graph's main edges chained, each trail oriented. */
function litWay(L: Level, exit: 'X1' | 'X2'): Vec3[] {
  const G = forestGraph(L);
  const node = (id: string) => G.nodes.find((n) => n.id === id)!.pos;
  const main = G.edges.filter((e) => e.main);
  const order = ['S0'];
  while (order[order.length - 1] !== 'X1') {
    const cur = order[order.length - 1];
    const e = main.find((q) => (q.from === cur && !order.includes(q.to)) || (q.to === cur && !order.includes(q.from)));
    if (!e) break;
    order.push(e.from === cur ? e.to : e.from);
  }
  if (exit === 'X2') order.splice(order.indexOf('X1'), 1, 'X2');
  const pts: Vec3[] = [];
  for (let i = 0; i + 1 < order.length; i++) {
    const a = order[i], b = order[i + 1];
    const e = G.edges.find((q) => (q.from === a && q.to === b) || (q.from === b && q.to === a));
    const p = e?.path ? (L.paths ?? []).find((q) => q.id === e.path)?.points ?? null : null;
    if (!p) {
      pts.push(node(a), node(b));
      continue;
    }
    const q = [...p];
    const na = node(a);
    if (Math.hypot(q[0].x - na.x, q[0].z - na.z) > Math.hypot(q[q.length - 1].x - na.x, q[q.length - 1].z - na.z)) q.reverse();
    pts.push(...q);
  }
  return pts;
}
const lenOf = (pts: Vec3[]) => pts.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - pts[i].x, p.z - pts[i].z), 0);

interface Out {
  /** tells opened on him while the glade sheltered him (the reviewer's blocker 2 of cc05be4b: must be 0) */
  shelteredTells: number;
  /** (the chain rows) his pips by what took them, read off the hits themselves (a hit from a hunter holding its chain is
   *  the chain's); chains that went taut; taut chains he crossed; crossings whose hit was refused (his mercy frames) */
  chainPips: number;
  cutPips: number;
  chainLit: number;
  chainCrossed: number;
  chainRefused: number;
  /** (THE HEARING GUARD) chains the hunt strung (its controller's own count) against chains the bot's listener heard; marks
   *  of cuts opened (read off the hunters' own state, never off the bus) against cut warnings the bot's listener heard */
  chainsHeard: number;
  cutTellsOpened: number;
  cutTellsHeard: number;
  /** how far from him, and is he within JUNCTION_NEAR m of a junction's centre: NOTICE — the nearest hunter woken on a step
   *  the hunt counted a notice (not a mate's call); WAKE — every hunter woken, called ones too; OPEN — each cut's mark as it
   *  opens (where the hunter appears) */
  far: { what: 'notice' | 'wake' | 'open'; d: number; near: boolean }[];
  /** what each hunter he killed was doing on the step BEFORE the hit that killed it */
  killedAs: string[];
  /** the share of his steps spent off every trail, clearing and glade of the hunt */
  offTrail: { steps: number; off: number };
  /** (P_SEE) strikes he was dealt: seen by b's rule; first seen after his roll was due; chest in clear view ≥ 0.1 s; never in
   *  the frame; in the frame but never clear; and his pips by strikes seen / unseen */
  see: { strikes: number; seen: number; late: number; chest: number; outOfFrame: number; hidden: number; pipsSeen: number; pipsUnseen: number; looks: number; himOff: number; beforeLaunch: number; hitBy: Record<'early' | 'late' | 'noTime' | 'dice' | 'refused' | 'never' | 'covered', number>; chestIn: number; chestSolid: number; chestCane: number; chestStem: number; hitLeads: number[]; shows: number[][]; spots: { k: number; deg: number; m: number; f: number; on: number }[]; openShown: number; openCaned: number; openCanedUnseen: number; diced: number; tiers: Record<string, { n: number; caned: number; unseenAtLaunch: number; hits: number; never: number; noTime: number }>; offHits: { n: number; never: number; noTime: number }; fell: string[]; frame: { hit: 'never' | 'noTime' | ''; in0: boolean; inRead: boolean; ever: boolean; stays: boolean; better: boolean; free: number }[]; kept: { why: 'no perceived position' | 'no search left' | 'nothing in view round it'; off: number; real: boolean }[] };
  start: { x: number; z: number };
  /** (THE CAMERA GUARD) steps whose camera stood more than CAM_GUARD m from his shoulder point; the farthest (m) */
  camFar: number;
  camMax: number;
  snareCount: { eligible: number; strung: number; refused: Record<string, number> } | null;
  hitsWhileDown: number;
  snares: number;
  trips: number;
  cutsAfterTrip: number;
  tripViolations: number;
  pips: number;
  died: boolean;
  arrived: boolean;
  t: number;
  woken: number;
  firstCut: string;
  unwarned: number;
  multiCut: number;
  maxUpdating: number;
  asleepUpdating: number;
  tells: number;
  assassinated: boolean;
  trace: number;
  /** hunters killed by him */
  killed: number;
  /** the hunt's waves / longest lull (0 without waves) */
  waves: number;
  longestLull: number;
  /** STILL: from standing to the first telegraph, and to death (s) */
  stillTell: number;
  stillDeath: number;
  /** LITWALK: reached the glade alive; metres walked */
  glade: boolean;
  walked: number;
  /** a living hunt step with more than 8 actors updating: who */
  overCap: string;
  /** the most corpses updating on one step */
  maxCorpses: number;
  /** his pips at the start; hearts earned on the way (the heart rule) */
  startPips: number;
  hearts: number;
  /** seconds hittable after each cut resolved; kills inside such a window */
  windows: number[];
  windowKills: number;
  /** his pips by where they came from (the punishing bots): the hunter he was punishing, another striker of the same
   *  wave, a striker of a later wave, or while he was not punishing */
  pipFrom: { target: number; sameWave: number; nextWave: number; off: number };
}

/** (P_SPREAD=<m>) RUNS THAT ARE NOT COPIES: the start points round the entry S0, on a grid of that spacing (so every two are
 *  at least it apart), nearest S0 first — ground level with it, a clear line to it at chest height a body wide, and no step
 *  over 0.6 m on the way. Run k starts at the k-th, whatever the batch; he then walks to S0 and on by the row's way. */
let STARTS: { x: number; z: number }[] | null = null;
function startPoints(L: Level, ph: B, spacing: number): { x: number; z: number }[] {
  if (STARTS) return STARTS;
  const S0 = nodeXZ(L, 'S0'), y0 = ph.groundHeight(S0.x, S0.z, 120).y;
  const out: { x: number; z: number; d: number }[] = [];
  const R = 12;
  for (let i = -Math.ceil(R / spacing); i <= Math.ceil(R / spacing); i++)
    for (let j = -Math.ceil(R / spacing); j <= Math.ceil(R / spacing); j++) {
      const x = S0.x + i * spacing, z = S0.z + j * spacing, d = Math.hypot(x - S0.x, z - S0.z);
      if (d > R) continue;
      const y = ph.groundHeight(x, z, y0 + 2.5).y;
      if (!Number.isFinite(y) || Math.abs(y - y0) > 2.5) continue;
      let ok = true, last = y;
      const n = Math.max(1, Math.ceil(d / 0.5)), nx = d ? (S0.z - z) / d : 1, nz = d ? -(S0.x - x) / d : 0;
      for (let k = 1; k <= n && ok; k++) {
        const g = ph.groundHeight(x + ((S0.x - x) * k) / n, z + ((S0.z - z) * k) / n, last + 1).y;
        if (!Number.isFinite(g) || Math.abs(g - last) > 0.6) ok = false;
        last = g;
      }
      for (const o of [-0.5, 0, 0.5]) for (const h of [0.7, 1.5]) if (ok && !ph.lineOfSight({ x: x + nx * o, y: y + h, z: z + nz * o }, { x: S0.x + nx * o, y: y0 + h, z: S0.z + nz * o })) ok = false;
      if (ok) out.push({ x, z, d });
    }
  out.sort((a, b) => a.d - b.d || a.x - b.x || a.z - b.z);
  return (STARTS = out.map(({ x, z }) => ({ x, z })));
}

// ---- WHAT HE PERCEIVES (P_SEE)
const SEE = (env.P_SEE ?? '') as '' | 'a' | 'b' | 'h' | 'c' | 'r';
// ARRIVING IN VIEW under test (P_INVIEW=1 on, 0 off, said outright; absent = as shipped): the boss coder's WHITE_ARRIVAL
const ARRIVAL = (APPEARMOD as B).WHITE_ARRIVAL as { inView: boolean; marks: number; onScreen: number; fallbacks: number; strikes?: Map<number, { time: number; inView: boolean; tier: 0 | 1 | 2; led: boolean }> } | undefined;
if (env.P_INVIEW) {
  if (!ARRIVAL) throw new Error('P_INVIEW: this head has no WHITE_ARRIVAL');
  ARRIVAL.inView = env.P_INVIEW === '1';
}
const HEARS = SEE === 'c' || SEE === 'r';
/** (h, r) his reaction, s (P_REACT) */
const REACT = Number(env.P_REACT ?? 0.25);
/** (P_MISS) the share of strikes he does not answer at all, by the dice (0; the palace's fighter misses 0.2) */
const MISS = Number(env.P_MISS ?? 0);
/** (h, P_TIMED=1: "timed") he times his roll well: pressed 0.17 s before the cut (± 0.05: 0.58–0.68 s in), the middle of the time
 *  the roll covers it — not today's bot's 0.3 s before, whose early half is over when the cut lands */
const TIMED = env.P_TIMED === '1';
if (TIMED && SEE !== 'h') throw new Error('P_TIMED is for P_SEE=h');
const TAN_Y = Math.tan(Math.PI / 6); // (the canes' brush-stroke cull)
const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** (P_PART=<m>) the canes this near an arriving hunter's body part for the length of its strike (the Lead's drawing): not counted */
const PART = Number(env.P_PART ?? 0);
/** (P_THIN=0.75) a thinner planting in a STRIP along the ways he walks: of the canes within STRIP m of a trail's or a clearing's edge
 *  this share is kept, at random; every cane farther off stands */
const STRIP = 3;
const THIN = Number(env.P_THIN ?? 1);
let PLANTED = 0;
let DRAWN: CaneGrid | null = null;
function drawnCanes(L: Level): CaneGrid {
  if (DRAWN) return DRAWN;
  const FF = (globalThis as B).FOREST_FLOOR, WP = (globalThis as B).WALKING_PATHS;
  if (!FF?.plantFloor || !WP?.WalkingPaths) throw new Error("P_SEE: World Art's planted canes could not be loaded: what he sees cannot be judged");
  const h = FF.huntFloor(L);
  let roots: Float32Array = FF.plantFloor(L, h, new HeightfieldR(L.terrain), new WP.WalkingPaths(L.paths, L.solids, h)).roots;
  PLANTED = roots.length / 4;
  if (THIN < 1) {
    const rng = new Rng(0x7411), keep: number[] = [];
    const lines = (h.trails as string[]).map((id) => L.paths!.find((q) => q.id === id)?.points ?? []), half = h.trailHalf ?? 2.5;
    const strip = (x: number, z: number) =>
      (h.clearings ?? []).some((c: B) => Math.hypot(x - c.pos.x, z - c.pos.z) <= c.radius + STRIP) || lines.some((l) => l.some((q, i) => i > 0 && HUNTMOD.segDist(x, z, l[i - 1], q) <= half + STRIP));
    for (let i = 0; i < roots.length; i += 4) {
      const kept = rng.next() < THIN; // (one draw a cane, wherever it stands)
      if (kept || !strip(roots[i], roots[i + 2])) keep.push(roots[i], roots[i + 1], roots[i + 2], roots[i + 3]);
    }
    roots = new Float32Array(keep);
  }
  DRAWN = caneGrid(roots);
  if (!DRAWN.count) throw new Error('P_SEE: no cane planted');
  return DRAWN;
}
/** Is the line eye → q cut by a cane AS THE GAME DRAWS IT: the kit's stem, narrowed (to nothing) within 17 m of the camera
 *  where it stands on the camera's line to his chest (forestCanes' vertex shader: `opening`, `sight`, the brush-stroke cull;
 *  the scarf's own two openings are left out: a stem more, never one less). */
/** (P_WINDOW=slope,base,feather; the narrower cone the Lead asked for: 0.26,0.07,0.13; P_LEAN=1: its 08:35 UTC version, where
 *  the stems in the cone LEAN out to its edge and thin by up to 42 % instead of narrowing to nothing — the push is whole at the
 *  stem's knee, 0.32 of its height, and less below it, so a stem may still cross him low down) THE CANES AS WORLD ART'S 2026-12-22 VARIANT DRAWS THEM (its caneMotion.ts `hunterSight` + forestCanes.ts vertex shader): while a
 *  strike is open, canes on the camera's line to that hunter's BODY narrow to nothing: at a share u of the way, all within
 *  slope·u + base m of the line, feathered over `feather` m more; the camera within 17 m of him; opening over the first fifth of
 *  the tell (0.1 s), open through the leap; none while he has no body. Stems stand upright here (the drawing leans them). */
const CONE = env.P_WINDOW ? env.P_WINDOW.split(',').map(Number) : null;
if (CONE && (CONE.length !== 3 || CONE.some((n) => !(n > 0)))) throw new Error('P_WINDOW: slope,base,feather');
const WINDOW = !!CONE, LEAN = env.P_LEAN === '1';
/** (P_INK=1, its 09:36 UTC version) where that room stops the lean, the stem thins by up to 84 % instead */
const INK = env.P_INK === '1';
/** (P_READ=0.2) a STRICTER eye: he is seen only once he reads as a person, this long after his wind-up starts (Characters'
 *  threshold on rn/characters-snow-arrival 7f666af3: frame 12, presence 0.4), and by his body: the puff does not count */
const READ = Number(env.P_READ ?? 0);
if (LEAN && !CONE) throw new Error('P_LEAN needs P_WINDOW');
interface Ray { x: number; z: number; d: number; w: number }
function hunterRay(eye: Vec3, v: { pos: Vec3; presence?: number; anim: string; animProgress: number }): Ray | null {
  const x = v.pos.x - eye.x, z = v.pos.z - eye.z, d = Math.hypot(x, z);
  if (!WINDOW || (v.presence ?? 1) === 0 || d < 0.01 || d > 17) return null;
  return { x: x / d, z: z / d, d, w: v.anim === 'portal' || v.anim === 'windup' ? smooth(0, 0.2, v.animProgress) : 1 };
}
let RAYS: Ray[] = [];
/** (P_LEAN) the room the drawing keeps for the runner (caneMotion.ts: a capsule from his feet a step ahead, his body + 0.38 m, 0.58
 *  in a roll; his scarf's room is left out): a stem inside it stands aside, square to his travel; one near it is pushed out
 *  of the window only as far as it has room. Stems within 1.5 m of an open strike's hunter are bent 1.1 m clear of him: use
 *  P_PART=1.5 beside it. */
interface Runner { x: number; z: number; ax: number; az: number; r: number; nx: number; nz: number }
let RUNNER: Runner | null = null;
function roomOf(h: Runner, x: number, z: number): number {
  const l2 = h.ax * h.ax + h.az * h.az, ex = x - h.x, ez = z - h.z;
  const t = l2 > 0 ? Math.max(0, Math.min(1, (ex * h.ax + ez * h.az) / l2)) : 0;
  return Math.hypot(ex - h.ax * t, ez - h.az * t) - h.r;
}
function drawnCaneBlocks(g: CaneGrid, eye: Vec3, q: Vec3, chest: Vec3, body: Vec3 | null = null): boolean {
  const dx = q.x - eye.x, dz = q.z - eye.z, L2 = dx * dx + dz * dz || 1e-9, len = Math.sqrt(L2);
  const cx = chest.x - eye.x, cz = chest.z - eye.z, C2 = Math.max(0.001, cx * cx + cz * cz);
  const tried = new Set<number>();
  for (let s = 0; s <= len + 2; s++) {
    const f = Math.min(1, s / len), gx0 = Math.floor((eye.x + dx * f) / 2), gz0 = Math.floor((eye.z + dz * f) / 2);
    for (let gx = gx0 - 1; gx <= gx0 + 1; gx++)
      for (let gz = gz0 - 1; gz <= gz0 + 1; gz++)
        for (const i of g.cells.get(`${gx},${gz}`) ?? []) {
          if (tried.has(i)) continue;
          tried.add(i);
          let sx = g.roots[i], sz = g.roots[i + 2], room = 6;
          if (LEAN && RUNNER) {
            room = roomOf(RUNNER, sx, sz);
            const aside = (sx - RUNNER.x) * RUNNER.nx + (sz - RUNNER.z) * RUNNER.nz >= 0 ? 1 : -1;
            for (let k = 0; k < 40 && room < 0.236; k++) {
              const step = Math.max(0.04, 0.246 - room);
              sx += RUNNER.nx * aside * step;
              sz += RUNNER.nz * aside * step;
              room = roomOf(RUNNER, sx, sz);
            }
          }
          const rx = sx - eye.x, rz = sz - eye.z; // (as it stands before the window's push: what the thinning goes by)
          let ox = rx, oz = rz, slim = 1;
          if (LEAN && RAYS.length && Math.hypot(ox, oz) < 17) {
            let push = 0, ax = 0, az = 0;
            for (const h of RAYS) {
              const hu = (ox * h.x + oz * h.z) / h.d, sideOf = ox * h.z - oz * h.x;
              if (hu <= 0 || hu >= 1) continue;
              const half = CONE![0] * hu + CONE![1], gap = Math.abs(sideOf);
              const want = h.w * Math.max(0, half + CONE![2] - gap) * (1 - smooth(half, half + CONE![2], gap));
              if (want > push) (push = want), (ax = sideOf < 0 ? -h.z : h.z), (az = sideOf < 0 ? h.x : -h.x);
            }
            const width = Math.min(1.9, room - 0.12 - 1.1 * smooth(2.02, 3.12, room)); // (the drawing's cap: `bend.z`)
            const thinBy = 0.42 * smooth(0, 0.22, push);
            const reach = push;
            push = Math.min(push, Math.max(0, width - 0.116));
            if (thinBy > 0) {
              // (how far up the stem the line passes it: the push grows to the knee)
              const t0 = Math.max(0, Math.min(1, (ox * dx + oz * dz) / L2)), up = Math.max(0, eye.y + (q.y - eye.y) * t0 - g.roots[i + 1]);
              const tall = 6.6 + 5.8 * ((g.roots[i + 3] * 17.3) % 1), part = Math.min(1, (up + 1.3) / (0.32 * tall + 1.3));
              ox += ax * push * part;
              oz += az * push * part;
              slim = (1 - thinBy) * (INK ? 1 - 0.84 * smooth(0.01, 0.13, reach - push) : 1);
            }
          }
          const t = Math.max(0, Math.min(1, (ox * dx + oz * dz) / L2));
          if (t <= 1e-6 || t >= 1 - 1e-6) continue;
          const miss = Math.hypot(ox - dx * t, oz - dz * t);
          if (miss > 0.12) continue; // (no stem is wider)
          if (PART > 0 && body && Math.hypot(g.roots[i] - body.x, g.roots[i + 2] - body.z) <= PART) continue; // (it has parted round him)
          let rad = stemRadius(g.roots[i + 3], eye.y + (q.y - eye.y) * t - g.roots[i + 1]);
          if (rad === null) continue;
          const d = Math.hypot(rx, rz);
          if (d < 17) {
            const u = Math.max(0, Math.min(1, (rx * cx + rz * cz) / C2));
            let sight = smooth(0.39, 0.94, Math.hypot(rx - u * cx, rz - u * cz) + smooth(0.9, 1, u));
            if (!LEAN) for (const h of RAYS) {
              const hu = (ox * h.x + oz * h.z) / h.d;
              if (hu <= 0 || hu >= 1) continue;
              const half = CONE![0] * hu + CONE![1];
              sight = Math.min(sight, 1 - h.w * (1 - smooth(half, half + CONE![2], Math.abs(ox * h.z - oz * h.x))));
            }
            if (sight < 1 && ((0.054 + (0.115 - 0.054) * g.roots[i + 3]) * sight) / TAN_Y < 0.009 * Math.max(0.1, d)) continue;
            rad *= sight;
          }
          if (miss < rad * slim) return true;
        }
  }
  return false;
}
interface Strike { id: number; t0: number; rollAt: number; at: Vec3; framed: boolean; clear: boolean; seen: boolean; seenLate: boolean; chestRun: number; chestLong: boolean; pips: number; seenAt: number; plan: number; rolledAt: number; open?: 'shown' | 'caned' | 'off'; dice?: boolean; tier?: string; in0?: boolean; inRead?: boolean; ever?: boolean; stays?: boolean; better?: boolean; free?: number; off?: boolean; why?: string }

function walk(bot: Bot, seed: number, activation = true, limitS = 0): Out {
  const L = level();
  const rng = new Rng((0xf0e57 + seed * 131) >>> 0);
  const hunt = LOOP ? null : L.hunts![0];
  const huntersOnly = new Set(L.spawns.enemies.filter((e) => (LOOP ? !(e.class === 'phantom' && e.ambush && LOOP_GROUPS.includes(e.groupId)) : !(e.ambush as B)?.hunt)).map((e) => e.id));
  const S0 = nodeXZ(L, 'S0');
  const X2 = nodeXZ(L, 'X2');
  const way: Vec3[] =
    bot === 'sprint' || bot === 'sprintroll' || bot === 'sprintjump' || bot === 'chainroll' || bot === 'rollthrough' || bot === 'cutrun' || bot === 'sprintrun' ? [{ x: X2.x, y: 0, z: X2.z }]
    : LOOP ? loopRoad()
    : bot === 'fighter' || bot === 'punisher' || bot === 'passer' ? litWay(L, 'X1')
    : bot === 'litwalk' || bot === 'litrun' ? litWay(L, 'X2')
    : bot === 'sneak' ? SNEAK.map(([x, y, z]) => ({ x, y, z }))
    : [];
  const dx = (seed - 10.5) * 0.12; // (a run's start offset depends on its own index only, never on the batch size: identical to the old N = 20 offsets)
  // THROWER: just outside the bounds (scanned from the polygon)
  let throwAt: { x: number; z: number } | null = null;
  if (bot === 'thrower' && hunt) {
    const north = env.P_AT !== 'step';
    const x = north ? 16 : 22;
    let edge = north ? 700 : 540;
    for (let z = north ? 700 : 540; north ? z > 540 : z < 700; z += north ? -0.25 : 0.25)
      if (insidePolygon(hunt.bounds, x, z)) {
        edge = z;
        break;
      }
    throwAt = { x: x + dx, z: north ? edge + 5 : edge - 1 };
  }
  const startXZ = throwAt ? throwAt : LOOP ? { x: way[0].x + dx, z: way[0].z } : bot === 'sneak' ? { x: SNEAK[0][0], z: SNEAK[0][2] } : bot === 'still' ? { x: 0 + dx, z: 620 } : { x: S0.x + dx, z: S0.z };
  const probe = huntWorldReal(L, { x: startXZ.x, y: 120, z: startXZ.z }, 0, { activation, skip: new Set(L.spawns.enemies.map((e) => e.id)) });
  if (env.P_SPREAD && !throwAt && !LOOP && bot !== 'sneak' && bot !== 'still') {
    const pts = startPoints(L, probe.sim.physics, Number(env.P_SPREAD));
    const last = Number(env.P_RUN0 ?? 0) + N;
    if (Math.max(seed, last) > pts.length) throw new Error(`only ${pts.length} start points ${env.P_SPREAD} m apart round the entry, for runs up to ${Math.max(seed, last)}`);
    Object.assign(startXZ, pts[seed - 1]);
  }
  const gy = probe.sim.physics.groundHeight(startXZ.x, startXZ.z, 120).y;
  const w = huntWorldReal(L, { x: startXZ.x, y: gy + 0.05, z: startXZ.z }, 0, { activation, skip: huntersOnly });
  const p = w.player as B;
  const hp0 = p.hp();
  const PACE = Number(env.P_PACE ?? 4.7);
  if (bot === 'caner' || (bot === 'litwalk' && env.P_PACE)) {
    // (held to PACE by the player's own limit, `maxSpeed` on what his combat asks of his body each step)
    const own = p.combat.update.bind(p.combat);
    p.combat.update = (...a: B[]) => {
      const d = own(...a);
      return { ...d, maxSpeed: Math.min(d.maxSpeed ?? Infinity, PACE) };
    };
  }
  const cam = new ThirdPersonCamera();
  cam.snap(p.pos, 0);
  // THE 60-MARK RE-COUNT (P_MARKLOG=<file>, with P_MARKS=n): every hunter's marked arrival, from its 'appear' (open) to its
  // cut (`swipe`) or its withdrawal (cancelled, or its `telegraph` gone without a cut), with, on EVERY step of it, the
  // game camera (ThirdPersonCamera: position, forward, pitch, yaw) and the hunter's `strikeAim` if published. Marks are
  // counted in the same order as P_MARKS's sight count (the first n 'appear' events of the batch).
  const ML = env.P_MARKLOG ? (((globalThis as B).MARKLOG ??= { marks: [] as B[], n: 0 }) as B) : null;
  const openMarks = new Map<number, B>();
  let stepNo = 0;
  if (ML) {
    const hid = new Set((w.hunters as B[]).map((h) => h.id));
    w.sim.events.on('teleport', (e: B) => {
      if (e.phase !== 'appear' || !hid.has(e.actorId) || ML.n >= Number(env.P_MARKS ?? 60)) return;
      ML.n++;
      const m = { id: `${env.P_BOT}#${seed}:${e.actorId}@${stepNo}`, kind: 'portal', bot: env.P_BOT, run: seed, hunter: e.actorId, openStep: stepNo, openTime: w.sim.time, to: { ...e.to }, closeStep: -1, closeReason: '', steps: [] as B[] };
      openMarks.set(e.actorId, m);
      ML.marks.push(m);
    });
    // a strike opened ON FOOT (no portal: its 'leap' enemyTelegraph alone opens the mark; `kind: 'on foot'`)
    w.sim.events.on('enemyTelegraph', (e: B) => {
      if (e.kind !== 'leap' || !hid.has(e.enemyId) || openMarks.has(e.enemyId) || ML.n >= Number(env.P_MARKS ?? 60)) return;
      ML.n++;
      const m = { id: `${env.P_BOT}#${seed}:${e.enemyId}@${stepNo}`, staged: false, kind: 'on foot', bot: env.P_BOT, run: seed, hunter: e.enemyId, openStep: stepNo, openTime: w.sim.time, to: { ...e.pos }, closeStep: -1, closeReason: '', steps: [] as B[] };
      openMarks.set(e.enemyId, m);
      ML.marks.push(m);
    });
    const close = (id: number, why: string) => {
      const m = openMarks.get(id);
      if (!m) return;
      m.closeStep = stepNo;
      m.closeReason = why;
      openMarks.delete(id);
    };
    w.sim.events.on('swipe', (e: B) => openMarks.has(e.ownerId) && (openMarks.get(e.ownerId)!.cutAt = { ...e.pos }, close(e.ownerId, 'cut')));
    w.sim.events.on('teleportCancelled', (e: B) => close(e.actorId, 'cancelled:' + e.reason));
  }
  w.sim.events.on('groundTell', (e: B) => {
    if (!isChain(e) || !e.a || !e.b) return;
    const P = p.pos, sp = Math.hypot(p.vel.x, p.vel.z) || 1, ux = p.vel.x / sp, uz = p.vel.z / sp;
    const ax = e.a.x, az = e.a.z, dx = e.b.x - ax, dz = e.b.z - az;
    const den = ux * dz - uz * dx;
    let X = { x: (ax + e.b.x) / 2, z: (az + e.b.z) / 2 };
    if (Math.abs(den) > 1e-9) {
      const t = ((ax - P.x) * dz - (az - P.z) * dx) / den;
      X = { x: P.x + ux * t, z: P.z + uz * t };
    }
    const gy = w.sim.physics.groundHeight(X.x, X.z, P.y + 3).y;
    const pt = { x: X.x, y: (Number.isFinite(gy) ? gy : P.y) + 0.05, z: X.z };
    CHAINSIGHT.n++;
    if (w.sim.physics.lineOfSight({ x: P.x, y: P.y + 1.55, z: P.z }, pt)) CHAINSIGHT.head++;
    if (w.sim.physics.lineOfSight({ ...cam.position }, pt)) CHAINSIGHT.cam++;
  });
  w.sim.events.on('hit', (e: B) => {
    if (e.targetId !== p.id || e.damage <= 0) return;
    const ta = (w.ctl() as B)?.tumbleAt ?? -Infinity;
    if (w.sim.time - ta > 1e-6 && w.sim.time - ta < (TUMBLE?.hold ?? 1.4) - 1e-6) TUMBLES.hitsInHold++;
  });
  const tellAt = new Map<number, number>();
  const cuts = new Map<number, number>();
  const rolls: number[] = [];
  const o: Out = { chainPips: 0, cutPips: 0, chainLit: 0, chainCrossed: 0, chainRefused: 0, chainsHeard: 0, cutTellsOpened: 0, cutTellsHeard: 0, far: [], killedAs: [], offTrail: { steps: 0, off: 0 }, see: { strikes: 0, seen: 0, late: 0, chest: 0, outOfFrame: 0, hidden: 0, pipsSeen: 0, pipsUnseen: 0, looks: 0, himOff: 0, beforeLaunch: 0, hitBy: { early: 0, late: 0, noTime: 0, dice: 0, refused: 0, never: 0, covered: 0 }, chestIn: 0, chestSolid: 0, chestCane: 0, chestStem: 0, hitLeads: [], shows: [[], [], []], spots: [], openShown: 0, openCaned: 0, openCanedUnseen: 0, diced: 0, tiers: {}, offHits: { n: 0, never: 0, noTime: 0 }, fell: [], frame: [], kept: [] }, start: { x: 0, z: 0 }, shelteredTells: 0, camFar: 0, camMax: 0, snareCount: null, hitsWhileDown: 0, snares: 0, trips: 0, cutsAfterTrip: 0, tripViolations: 0, pips: 0, died: false, arrived: false, t: 0, woken: 0, firstCut: '-', unwarned: 0, multiCut: 0, maxUpdating: 0, asleepUpdating: 0, tells: 0, assassinated: false, trace: 2166136261, killed: 0, waves: 0, longestLull: 0, stillTell: -1, stillDeath: -1, glade: false, walked: 0, overCap: '', maxCorpses: 0, startPips: 0, hearts: 0, windows: [], windowKills: 0, pipFrom: { target: 0, sameWave: 0, nextWave: 0, off: 0 } };
  const glade = hunt?.glades?.[0] ?? null;
  let restFrom = -1, rested = false;
  // (P_SEE) the strikes open on him, and what of each he has seen
  RAYS = [];
  RUNNER = null;
  const seeing = !!SEE && !LOOP && (bot === 'litwalk' || bot === 'litrun' || bot === 'punisher' || bot === 'lost' || bot === 'cutrun' || bot === 'caner');
  if (SEE && !seeing) throw new Error(`P_SEE is for litwalk, litrun, punisher, lost, cutrun and caner, not ${bot}`);
  const canes = seeing ? drawnCanes(L) : null;
  const strikes = new Map<number, Strike>();
  const closeStrike = (s: Strike) => {
    strikes.delete(s.id);
    if (s.in0 !== undefined) o.see.frame.push({ hit: s.pips && (s.why === 'never' || s.why === 'noTime') ? s.why : '', in0: s.in0, inRead: !!s.inRead, ever: !!s.ever, stays: !!s.stays, better: !!s.better, free: s.free ?? 0 });
    if (s.seen) o.see.seen++;
    else if (!s.framed) o.see.outOfFrame++;
    else o.see.hidden++;
    if (s.open === 'caned' && !(s.seen && s.seenAt - s.t0 < PHANTOM_T.appearTell)) o.see.openCanedUnseen++;
    const T = s.tier ? o.see.tiers[s.tier] : null;
    if (T && !(s.seen && s.seenAt - s.t0 < PHANTOM_T.appearTell)) T.unseenAtLaunch++;
    if (T && s.pips) {
      T.hits++;
      if (s.why === 'never') T.never++;
      if (s.why === 'noTime') T.noTime++;
    }
    if (s.pips && s.off) {
      o.see.offHits.n++;
      if (s.why === 'never') o.see.offHits.never++;
      if (s.why === 'noTime') o.see.offHits.noTime++;
    }
    if (s.seenLate) o.see.late++;
    if (s.chestLong) o.see.chest++;
    if (s.seen) o.see.pipsSeen += s.pips;
    else o.see.pipsUnseen += s.pips;
  };
  w.sim.events.on('dodge', (e: B) => {
    if (e.id === p.id) for (const s of strikes.values()) s.rolledAt = w.sim.time;
  });
  /** why a strike hit him, at its cut (time `t`) */
  const why = (s: Strike, t: number): keyof Out['see']['hitBy'] => {
    if (s.rolledAt >= 0) return t - s.rolledAt < MOVE_T.dodgeIFrameStart - 1e-6 ? 'late' : t - s.rolledAt > MOVE_T.dodgeIFrameEnd + 1e-6 ? 'early' : 'covered';
    if (s.dice) return 'dice';
    if (s.plan < 0) return 'never';
    return s.plan > t - FIXED_DT ? 'noTime' : 'refused';
  };
  // DOES HE STAY IN THE FRAME? (the Lead's question.) Asked as each strike opens and again when he can be read (P_READ, else 0.2 s in): is any point of
  // his body in the frame with no solid or ground before it (the canes left out)? And would the place still be so READ + REACT later (0.45 s: 0.2 s
  // to read him, 0.25 s to react), the runner and his camera carried on at his present velocity, his heading unchanged?
  const READ_AT = READ || 0.2, STAY = READ_AT + REACT;
  const shows = (eye: SightEye, feet: Vec3): boolean => sees({ enemy: { pos: feet, presence: 1 }, eye, clear: (q) => !w.sim.physics.raycast(eye.pos, q) });
  const later = (eye: SightEye): SightEye => ({ ...eye, pos: { x: eye.pos.x + p.vel.x * STAY, y: eye.pos.y, z: eye.pos.z + p.vel.z * STAY } });
  /** the places of the in-view ring round where he REALLY is that the arrival's rules allow now, and how many still show then */
  const places = (h: B, eye: SightEye): { free: number; stay: number } => {
    const A = APPEARMOD as B, ctx = w.sim.context(lastInput, FIXED_DT), yaw = A.playerView(p).yaw, count = { n: 0 }, accept = h.appearFilter(), then = later(eye);
    let free = 0, stay = 0;
    for (let i = 0; i < 2 * A.APPEAR.bearings; i++)
      for (const d of A.APPEAR.radii) {
        const a = yaw + (i * Math.PI) / A.APPEAR.bearings, x = p.pos.x + Math.sin(a) * d, z = p.pos.z + Math.cos(a) * d;
        const g = w.sim.physics.groundHeight(x, z, p.pos.y + 1.5).y;
        if (!Number.isFinite(g)) continue;
        const pos = A.restedAt(ctx, { x, y: g + 0.001, z });
        if (A.inCameraFrame(ctx, p, { x, y: pos.y + CHEST_UP, z }) === null || A.checkAppear(ctx, h, p, { ...p.pos }, pos, count, accept, { allowView: true }) !== null) continue;
        free++;
        if (shows(then, pos)) stay++;
      }
    return { free, stay };
  };
  /** (the switch on) WHY an arrival found no spot in view: the in-view search's own ring round him (its bearings and radii) walked
   *  again as the strike opened — none of it in the camera's frame; the ones in it hidden by a solid or the terrain (or his own
   *  body); or those left refused by the arrival's rules (`checkAppear`'s reasons, the commonest first) */
  let lastInput: B = null;
  const whyFell = (h: B): string => {
    const A = APPEARMOD as B, ctx = w.sim.context(lastInput, FIXED_DT), yaw = A.playerView(p).yaw, count = { n: 0 }, accept = h.appearFilter();
    const eye: SightEye = { pos: { ...cam.position }, forward: cam.forward(), yaw: cam.yaw, fov: cam.fov, aspect: 16 / 9 };
    let framed = 0, clearN = 0, ok = 0;
    const no: Record<string, number> = {};
    for (let i = 0; i < 2 * A.APPEAR.bearings; i++)
      for (const d of A.APPEAR.radii) {
        const a = yaw + (i * Math.PI) / A.APPEAR.bearings, x = p.pos.x + Math.sin(a) * d, z = p.pos.z + Math.cos(a) * d;
        const g = w.sim.physics.groundHeight(x, z, p.pos.y + 1.5).y;
        if (!Number.isFinite(g)) continue;
        const pos = A.restedAt(ctx, { x, y: g + 0.001, z }), chest = { x, y: pos.y + CHEST_UP, z };
        if (!inFrame(eye, chest)) continue;
        framed++;
        if (A.inCameraFrame(ctx, p, chest) === null) continue;
        clearN++;
        const why2 = A.checkAppear(ctx, h, p, { ...p.pos }, pos, count, accept, { allowView: true });
        if (why2 === null) ok++;
        else no[why2] = (no[why2] ?? 0) + 1;
      }
    if (!framed) return 'no spot of the ring in the frame';
    if (!clearN) return 'every spot in the frame hidden by a solid or the ground';
    if (ok) return 'a spot was free as it opened (taken too late, or by its filter)';
    return `refused: ${Object.entries(no).sort((a, b) => b[1] - a[1])[0][0]}`;
  };
  // (the switch on) WHY A STRIKE KEPT ITS FIRST CHOICE OUT OF VIEW (the boss coder's three ways): asked inside the hunter's own
  // `startTell`, with its own context and perceived position, just before it runs; `real`: a ring round where he REALLY is had one
  if (seeing && ARRIVAL?.inView)
    for (const h of w.hunters as B[]) {
      const own = h.startTell.bind(h), A = APPEARMOD as B;
      h.startTell = (ctx: B, target: Vec3 | null) => {
        const ask = !h.returnFort && !h.returnPlain && !h.huntLed;
        const found = ask && target ? !!A.searchInFrame(ctx, h, p, target, h.appearFilter())?.chosen : false;
        const real = ask && !found ? !!A.searchInFrame(ctx, h, p, { ...p.pos }, h.appearFilter())?.chosen : false;
        const off = target ? Math.hypot(target.x - p.pos.x, target.z - p.pos.z) : -1;
        own(ctx, target);
        const rec = ARRIVAL.strikes?.get(h.id);
        if (!ask || !rec || rec.time !== ctx.time || rec.inView) return;
        o.see.kept.push({ why: !target ? 'no perceived position' : found ? 'no search left' : 'nothing in view round it', off: +off.toFixed(2), real });
      };
    }
  /** after each step: each open strike, looked at from the game's camera; closed once its cut is made or it is called off */
  const look = () => {
    if (LEAN) {
      const sp = Math.hypot(p.vel.x, p.vel.z), on = sp > 0.25, ahead = on ? Math.min(0.078, 1.4 / sp) : 0;
      RUNNER = { x: p.pos.x, z: p.pos.z, ax: p.vel.x * ahead, az: p.vel.z * ahead, r: BODY_SIZE.player.radius + (p.view().anim === 'dodge' ? 0.58 : 0.38), nx: on ? p.vel.z / sp : (RUNNER?.nx ?? 1), nz: on ? -p.vel.x / sp : (RUNNER?.nz ?? 0) };
    }
    RAYS = WINDOW ? [...strikes.values()].map((s) => (w.hunters as B[]).find((q) => q.id === s.id)).filter((h) => h && !h.isDead() && (h.seq === 'tell' || h.seq === 'leap')).map((h) => hunterRay(cam.position, h.view())).filter((h): h is Ray => !!h).slice(0, 3) : [];
    for (const s of [...strikes.values()]) {
      const h = (w.hunters as B[]).find((q) => q.id === s.id);
      if (!h || h.isDead() || (h.seq !== 'tell' && h.seq !== 'leap')) {
        closeStrike(s);
        continue;
      }
      const v = h.view();
      const eye: SightEye = { pos: { ...cam.position }, forward: cam.forward(), yaw: cam.yaw, fov: cam.fov, aspect: 16 / 9 };
      const chest = { x: p.pos.x, y: p.pos.y + 1.2, z: p.pos.z };
      // (a clear line: no terrain, no solid, no cane as drawn; asked only of a point inside the frame)
      const clear = (q: Vec3): boolean => {
        s.framed = true;
        return !w.sim.physics.raycast(eye.pos, q) && !drawnCaneBlocks(canes!, eye.pos, q, chest, v.pos);
      };
      // (the frame's own check: the chase camera always holds HIM in it)
      o.see.looks++;
      if (!inFrame(eye, chest)) o.see.himOff++;
      // HOW MUCH OF HIM SHOWS 0.2, 0.4 and 0.6 s after he arrives: of 35 points over his outline (0.5 m wide, 0.1–1.7 m up, square to
      // the camera), those in the frame with nothing drawn or solid before them
      for (const [k, at] of [0.2, 0.4, 0.6].entries()) {
        if (Math.abs(w.sim.time - s.t0 - at) > FIXED_DT / 2) continue;
        const dx = v.pos.x - eye.pos.x, dz = v.pos.z - eye.pos.z, dl = Math.hypot(dx, dz) || 1;
        let n = 0, inF = 0;
        for (let a = -2; a <= 2; a++)
          for (let b = 0; b < 7; b++) {
            const pt = { x: v.pos.x + (dz / dl) * a * 0.125, y: v.pos.y + 0.1 + b * (1.6 / 6), z: v.pos.z - (dx / dl) * a * 0.125 };
            if (!inFrame(eye, pt)) continue;
            inF++;
            if (!w.sim.physics.raycast(eye.pos, pt) && !drawnCaneBlocks(canes!, eye.pos, pt, chest, v.pos)) n++;
          }
        if (inF) {
          o.see.shows[k].push(+(n / 35).toFixed(3));
          // (where he stands from the runner: the angle off the camera's heading, the distance)
          const hx = v.pos.x - p.pos.x, hz = v.pos.z - p.pos.z, turn = Math.atan2(hx, hz) - cam.yaw;
          o.see.spots.push({ k, deg: Math.round((Math.atan2(Math.sin(turn), Math.cos(turn)) * 180) / Math.PI), m: +Math.hypot(hx, hz).toFixed(1), f: +(n / 35).toFixed(3), on: +(inF / 35).toFixed(3) });
        }
      }
      if (ARRIVAL) {
        if (s.in0 === undefined) {
          s.in0 = shows(eye, s.at);
          s.stays = shows(later(eye), s.at);
          const n = (APPEARMOD as B).edgeToleranceFor((APPEARMOD as B).HUNT_EDGE_TOLERANCE, () => places(h, eye));
          s.free = n.free;
          s.better = n.stay > 0;
        }
        if (Math.abs(w.sim.time - s.t0 - READ_AT) < FIXED_DT / 2) s.inRead = shows(eye, v.pos);
        if (!s.ever && shows(eye, v.pos)) s.ever = true;
      }
      const presence = v.presence ?? 1, q = { x: v.pos.x, y: v.pos.y + 1.3, z: v.pos.z };
      // (as it OPENS: is its chest on screen by the game's own rule, which knows no canes; and is a drawn cane before it?)
      if (!s.open) {
        s.open = !inFrame(eye, q) || w.sim.physics.raycast(eye.pos, q) ? 'off' : drawnCaneBlocks(canes!, eye.pos, q, chest, v.pos) ? 'caned' : 'shown';
        {
          const gr = (w.ctl() as B)?.ground;
          s.off = !!gr && !gr.onTrail(p.pos.x, p.pos.z) && gr.glade(p.pos.x, p.pos.z) === null;
        }
        if (s.open === 'shown') o.see.openShown++;
        if (s.open === 'caned') o.see.openCaned++;
        // (the ground it opened on, by the game's own record of this very strike)
        const rec = ARRIVAL?.strikes?.get(s.id);
        if (ARRIVAL?.inView && rec && !rec.inView && Math.abs(rec.time - s.t0) <= 1.5 * FIXED_DT) o.see.fell.push(`${rec.led ? 'led, ' : ''}ground ${rec.tier}: ${rec.led ? 'a led mark' : (APPEARMOD as B).edgeToleranceFor((APPEARMOD as B).HUNT_EDGE_TOLERANCE, () => whyFell(h))}`);
        s.tier = !ARRIVAL?.strikes ? '-' : !rec || Math.abs(rec.time - s.t0) > 1.5 * FIXED_DT ? 'no record' : `${rec.led ? 'led, ' : ''}${rec.tier}`;
        const T = (o.see.tiers[s.tier] ??= { n: 0, caned: 0, unseenAtLaunch: 0, hits: 0, never: 0, noTime: 0 });
        T.n++;
        if (s.open === 'caned') T.caned++;
      }
      let chestSeen = false;
      if (presence > 0 && inFrame(eye, q)) {
        // (what hides a chest that is in the frame: a solid or terrain; else a cane as drawn; and by the kit's whole stems)
        chestSeen = clear(q);
        o.see.chestIn++;
        if (w.sim.physics.raycast(eye.pos, q)) o.see.chestSolid++;
        else if (!chestSeen) o.see.chestCane++;
        if (caneBlocksK(canes!, eye.pos, q)) o.see.chestStem++;
      }
      s.chestRun = chestSeen ? s.chestRun + 1 : 0;
      if (s.chestRun >= 6) s.chestLong = true;
      if (s.seen) continue;
      if (READ > 0 && w.sim.time - s.t0 < READ - 1e-6) continue;
      if (sees({ enemy: { pos: v.pos, presence }, eye, clear }) || (!READ && h.seq === 'tell' && seesPuff({ eye, clear }, s.at))) {
        s.seen = true;
        const now = w.sim.time;
        if (now > s.rollAt) s.seenLate = true;
        s.seenAt = now;
        if (now - s.t0 < PHANTOM_T.appearTell) o.see.beforeLaunch++;
        if (s.dice) continue;
        if (SEE === 'b') rolls.push((s.plan = Math.max(s.rollAt, now)));
        if (SEE === 'h') rolls.push((s.plan = Math.max(s.rollAt, now + REACT)));
      }
    }
  };
  const rollsOn = bot === 'sprintroll' ? 1 : bot === 'fighter' || bot === 'punisher' || bot === 'passer' || (bot === 'lost' || bot === 'lostp') ? 0.8 : 0;
  w.sim.events.on('enemyTelegraph', (e: B) => {
    o.tells++;
    if (e.kind === 'leap') o.cutTellsHeard++;
    const sc = w.ctl?.() as B;
    if (sc?.sheltered && p.alive() && sc.sheltered(p, w.sim.time)) o.shelteredTells++;
    if (stillFrom >= 0 && o.stillTell < 0) o.stillTell = w.sim.time - stillFrom;
    tellAt.set(e.enemyId, w.sim.time);
    cuts.set(e.enemyId, 0);
    if (seeing) {
      if (e.kind !== 'leap') return;
      // (the same draw in every model) when a's roll is due
      const due = w.sim.time + Math.max(0.25, e.duration - (TIMED ? 0.17 : 0.3) + rng.range(-0.05, 0.05));
      strikes.set(e.enemyId, { id: e.enemyId, t0: w.sim.time, rollAt: due, at: { ...e.pos }, framed: false, clear: false, seen: false, seenLate: false, chestRun: 0, chestLong: false, pips: 0, seenAt: -1, plan: -1, rolledAt: -1 });
      const st = strikes.get(e.enemyId)!;
      if (MISS > 0 && rng.next() < MISS) (st.dice = true), o.see.diced++; // (no draw at 0: those runs stay as they were)
      o.see.strikes++;
      if (SEE === 'a') st.plan = due;
      if (SEE === 'c') st.plan = due + 0.25;
      if (SEE === 'r') st.plan = due - 0.5 + REACT; // (the same draw)
      if (st.dice) st.plan = -1;
      if (st.plan >= 0) rolls.push(st.plan);
      return;
    }
    if (rollsOn && rng.next() < rollsOn) rolls.push(w.sim.time + Math.max(0.25 + rng.range(-0.04, 0.04), e.duration - 0.3 + rng.range(-0.05, 0.05)));
  });
  // (THE SNARE) each chain's answer (jump just before it is taut; drop to a run until it is slack), trips and the cuts after
  const chainAns: { at: number; what: 'jump' | 'slow'; until: number }[] = [];
  let lastChainTell = -99, lastChainLit = -99, lastTrip = -99, trips0 = 0;
  w.sim.events.on('groundTell', (e: B) => {
    if (!isChain(e) || !SNARE?.on) return;
    lastChainTell = w.sim.time;
    o.chainsHeard++;
    const taut = w.sim.time + e.dangerStart;
    if (bot === 'chainroll') rolls.push(taut - 0.25);
    if (bot === 'sprintjump') chainAns.push({ at: taut - 0.2, what: 'jump', until: taut });
    if (bot === 'sprintrun') chainAns.push({ at: w.sim.time, what: 'slow', until: taut + SNARE.litFor + 0.1 });
  });
  w.sim.events.on('groundTellLit', () => (lastChainLit = w.sim.time));
  const taut = new Map<string, { a: Vec3; b: Vec3; lit: boolean; crossed: boolean; refused: boolean; over: boolean }>();
  w.sim.events.on('groundTell', (e: B) => isChain(e) && e.a && e.b && taut.set(`${e.ownerId}/${e.tellId}`, { a: { ...e.a }, b: { ...e.b }, lit: false, crossed: false, refused: false, over: false }));
  w.sim.events.on('groundTellLit', (e: B) => {
    const c = taut.get(`${e.ownerId}/${e.tellId}`);
    if (c) (c.lit = true), o.chainLit++;
  });
  w.sim.events.on('groundTellEnd', (e: B) => {
    const c = taut.get(`${e.ownerId}/${e.tellId}`);
    if (c) c.over = true;
  });
  const rolledAt = new Set<string>();
  const junctions = LOOP ? [] : forestGraph(L).nodes.filter((q) => q.kind === 'junction').map((q) => q.pos);
  const nearJunction = () => junctions.some((q) => Math.hypot(q.x - p.pos.x, q.z - p.pos.z) <= JUNCTION_NEAR);
  let notices0 = 0;
  o.start = { ...startXZ };
  // (what a killed hunter was doing) every hunter's state as the last step left it: the step BEFORE the hit
  const lastState = new Map<number, string>();
  const stateOf = (h: B): string => {
    const t = w.sim.time;
    if (h.seq === 'tell') return 'in its tell';
    if (h.seq === 'leap') return 'in its leap';
    if (h.seq === 'recover' || h.huntStandingAt(t)) return 'standing after its own strike';
    if (h.huntRole() === 'asleep') return 'asleep';
    if (h.huntStalkingAt(t)) return `STALKING (${h.huntRole()}${h.huntShadow ? ', a shadow' : ''}, ${h.seq})`;
    return `other (${h.huntRole()}, ${h.seq}, phased ${!!h.phaseOut})`;
  };
  w.sim.events.on('hit', (e: B) => {
    if (e.killed && e.attackerId === p.id && lastState.has(e.targetId)) o.killedAs.push(lastState.get(e.targetId)!);
  });
  const takes = p.receiveHit.bind(p);
  p.receiveHit = (hit: B, c: B) => {
    const h = (w.hunters as B[]).find((q) => q.id === hit.attackerId), snare = h?.snare;
    const r = takes(hit, c);
    if (r?.applied) snare ? (o.chainPips += r.damage) : (o.cutPips += r.damage);
    const st = r?.applied && !snare ? strikes.get(hit.attackerId) : undefined;
    if (st) (st.pips += r.damage), (st.why = why(st, w.sim.time)), o.see.hitBy[st.why as 'never']++, st.seen && o.see.hitLeads.push(+(w.sim.time - st.seenAt).toFixed(4));
    else if (snare) {
      const k = taut.get(`${h.id}/${snare.tellId}`);
      if (k && !k.refused) (k.refused = true), o.chainRefused++;
    }
    return r;
  };
  /** did his feet's path this step cross the chain a → b (or end within its half depth of it)? */
  const crosses = (x0: number, z0: number, x1: number, z1: number, c: { a: Vec3; b: Vec3 }) => {
    const lx = c.b.x - c.a.x, lz = c.b.z - c.a.z, len = Math.hypot(lx, lz) || 1, ux = lx / len, uz = lz / len;
    const side = (x: number, z: number) => (x - c.a.x) * uz - (z - c.a.z) * ux, along = (x: number, z: number) => (x - c.a.x) * ux + (z - c.a.z) * uz;
    const s0 = side(x0, z0), s1 = side(x1, z1), on = (v: number) => v >= 0 && v <= len;
    if (Math.abs(s1) <= 0.3 && on(along(x1, z1))) return true;
    if (s0 * s1 > 0 || s0 === s1) return false;
    const f = s0 / (s0 - s1);
    return on(along(x0 + (x1 - x0) * f, z0 + (z1 - z0) * f));
  };
  w.sim.events.on('hit', (e: B) => {
    if (e.targetId === p.id && e.damage > 0 && w.sim.time - lastTrip <= 2 && w.sim.time - lastTrip > 0.05) {
      o.cutsAfterTrip++;
      if (w.sim.time - lastTrip < 1.4 - 0.02) o.hitsWhileDown++; // (down 1.0 s + 0.4 s rising: no cut may land)
    }
  });
  // (the Lead's e78e58ce facts) THE MARKS' SIGHT: at each hunter's mark opening — its body (chest) and the ground along
  // its cut's line (the mark → his committed point, every 0.5 m): in his ±60° cone with a clear line from his eyes?
  if (env.P_MARKS) {
    const M = ((globalThis as B).MARKS ??= { n: 0, ground: 0, chest: 0, either: 0, coneOnly: 0, blockers: {} as Record<string, number>, onTrail: 0, cane: { headGround: 0, camGround: 0, headChest: 0, camChest: 0, headAny: 0, camAny: 0, canesNear: 0 } });
    // THE CANES (World Art's stand, render-only: not solids): plantFloor's roots; each a tapering stem of base radius
    // mix(.054,.115,r) narrowing by 42 % to its top at 6.6 + 5.8·fract(17.3 r) m (forestCanes' vertex shader)
    // THE CANES: World Art's stand (render-only; loaded only for P_MARKS, from wherever the canes are merged in —
    // src/render/world/forestFloor.ts's plantFloor); none merged → the count runs without canes and says so
    const CN = ((globalThis as B).CANES ??= (() => {
      const FF = (globalThis as B).FOREST_FLOOR, WP = (globalThis as B).WALKING_PATHS;
      if (!FF || !WP) return null;
      const hunt = FF.huntFloor(L);
      return caneGrid(FF.plantFloor(L, hunt, new HeightfieldR(L.terrain), new WP.WalkingPaths(L.paths, L.solids, hunt)).roots);
    })());
    const caneBlocks = (a: B, b: B): boolean => !!CN && caneBlocksK(CN, a, b);
    w.sim.events.on('teleport', (e: B) => {
      if (e.phase !== 'appear' || !(w.hunters as B[]).some((h) => h.id === e.actorId) || M.n >= Number(env.P_MARKS)) return;
      const ph = w.sim.physics;
      const sp = Math.hypot(p.vel.x, p.vel.z), T = 0.8;
      const C = sp >= 8.5 ? { x: p.pos.x + p.vel.x * T, z: p.pos.z + p.vel.z * T } : { x: p.pos.x, z: p.pos.z };
      const m = e.to;
      const L = Math.hypot(C.x - m.x, C.z - m.z), steps = Math.max(1, Math.round(L / 0.5));
      const pts: B[] = [];
      for (let k = 0; k <= steps; k++) {
        const x = m.x + ((C.x - m.x) * k) / steps, z = m.z + ((C.z - m.z) * k) / steps;
        const y = ph.groundHeight(x, z, p.pos.y + 3).y;
        pts.push({ x, y: (Number.isFinite(y) ? y : p.pos.y) + 0.05, z });
      }
      const chest = { x: m.x, y: m.y + 1.0, z: m.z };
      const ctx2 = w.sim.context(undefined as never, 1 / 60);
      const g = pts.some((q) => IPV(ctx2, p, q, 60));
      const c = IPV(ctx2, p, chest, 60);
      M.n++;
      if (g) M.ground++;
      if (c) M.chest++;
      if (g || c) M.either++;
      const b = p.bounds();
      const eye = { x: (b.min.x + b.max.x) / 2, y: b.max.y - 0.15, z: (b.min.z + b.max.z) / 2 };
      {
        // the same lines, now also through the canes: from his HEAD and from the game's CAMERA (terrain + solids by raycast)
        const cam = (globalThis as B).CAMPOS ?? null;
        const f = { x: Math.sin(p.yaw ?? 0), z: Math.cos(p.yaw ?? 0) };
        const inCone = (o: B, q: B) => {
          const ddx = q.x - o.x, ddz = q.z - o.z, dd = Math.hypot(ddx, ddz) || 1;
          return (ddx * f.x + ddz * f.z) / dd >= Math.cos(Math.PI / 3);
        };
        const clear = (o: B, q: B) => inCone(o, q) && !ph.raycast(o, q) && !caneBlocks(o, q);
        const hg = pts.some((q) => clear(eye, q)), hc = clear(eye, chest);
        const cg = cam ? pts.some((q) => clear(cam, q)) : false, cc = cam ? clear(cam, chest) : false;
        if (hg) M.cane.headGround++;
        if (hc) M.cane.headChest++;
        if (hg || hc) M.cane.headAny++;
        if (cg) M.cane.camGround++;
        if (cc) M.cane.camChest++;
        if (cg || cc) M.cane.camAny++;
        let near = 0;
        if (CN) for (let gx = Math.floor(m.x / 2) - 3; gx <= Math.floor(m.x / 2) + 3; gx++) for (let gz = Math.floor(m.z / 2) - 3; gz <= Math.floor(m.z / 2) + 3; gz++) near += (CN.cells.get(`${gx},${gz}`) ?? []).filter((i: number) => Math.hypot(CN.roots[i] - m.x, CN.roots[i + 2] - m.z) < 5).length;
        M.cane.canesNear += near;
      }
      if (!g && !c) {
        // in his cone at all? and what blocks the line to the mark's chest
        const f = { x: Math.sin(p.yaw ?? 0), z: Math.cos(p.yaw ?? 0) };
        const dx = chest.x - eye.x, dz = chest.z - eye.z, d = Math.hypot(dx, dz) || 1;
        if ((dx * f.x + dz * f.z) / d >= Math.cos(Math.PI / 3)) M.coneOnly++;
        const hit = ph.raycast(eye, chest);
        const k = !hit ? 'nothing (out of the cone)' : hit.solid ? `solid ${hit.solid.material ?? '?'}${(hit.solid as B).tag ? '/' + (hit.solid as B).tag : ''} ${(hit.solid.box.max.x - hit.solid.box.min.x).toFixed(2)}×${(hit.solid.box.max.z - hit.solid.box.min.z).toFixed(2)}×${(hit.solid.box.max.y - hit.solid.box.min.y).toFixed(1)} m` : 'terrain';
        M.blockers[k] = (M.blockers[k] ?? 0) + 1;
      }
      if (hunt) {
        const G = (w.ctl() as B)?.ground;
        if (G?.onTrail(p.pos.x, p.pos.z)) M.onTrail++;
      }
    });
  }
  let done = 0;
  let travelled = 0;
  let punishTgt = -1, punishAt = -99, punishWave = -1;
  w.sim.events.on('hit', (e: B) => {
    if (e.targetId === p.id && e.damage > 0) {
      const t = w.sim.time;
      const k = t - punishAt > 3 ? 'off' : e.attackerId === punishTgt ? 'target' : ((w.ctl() as B)?.stats?.waves ?? 0) === punishWave ? 'sameWave' : 'nextWave';
      o.pipFrom[k] += e.damage;
      if (env.P_DBG && k === 'sameWave') {
        const tl = lastTellBy.get(e.attackerId);
        const st = (w.hunters as B[]).find((h) => h.id === punishTgt);
        console.log(`[dbg sameWave] hit at ${t.toFixed(2)} by #${e.attackerId}: its telegraph at ${tl ? tl.t.toFixed(2) : '-'} (held then ${tl?.held}, any standing then ${tl?.standing}) · bot picked #${punishTgt} at ${punishAt.toFixed(2)}; #${punishTgt} standing now ${st?.huntStandingAt(t)} cutAt ${st ? (st as B).huntCutAt.toFixed(2) : '-'} · my last swing ${lastSwing.toFixed(2)}`);
      }
    }
  });
  const lastTellBy = new Map<number, { t: number; held: boolean; standing: boolean }>();
  let lastSwing = -99;
  w.sim.events.on('swipe', (e: B) => { if (e.ownerId === p.id) lastSwing = w.sim.time; });
  w.sim.events.on('enemyTelegraph', (e: B) => {
    const c = w.ctl() as B;
    const hs = w.hunters as B[];
    lastTellBy.set(e.enemyId, { t: w.sim.time, held: !!c && hs.some((h) => c.punishHeld(h, w.sim.time)), standing: hs.some((h) => h.huntLiving() && h.huntStandingAt(w.sim.time)) });
  });
  w.sim.events.on('hit', (e: B) => {
    if (e.targetId !== p.id || !(e.damage > 0)) return;
    const t0 = tellAt.get(e.attackerId);
    if (t0 === undefined || w.sim.time - t0 < 0.8 - 1e-6) o.unwarned++;
    const c = (cuts.get(e.attackerId) ?? 0) + 1;
    cuts.set(e.attackerId, c);
    if (c > 1) o.multiCut++;
    if (o.firstCut === '-') o.firstCut = `(${p.pos.x.toFixed(0)}, ${p.pos.z.toFixed(0)}) at ${w.sim.time.toFixed(1)} s, ${travelled.toFixed(0)} m walked`;
  });
  const woken = new Set<number>();
  let throws = 0, throwsDoneAt = -1, hunterHits = 0, hunterDamage = 0;
  const throwLog: string[] = [];
  const huntLog: string[] = [];
  w.sim.events.on('hit', (e: B) => {
    if (e.attackerId === p.id && (w.hunters as PhantomActor[]).some((h) => h.id === e.targetId) && e.damage > 0) {
      hunterHits++;
      hunterDamage += e.damage;
    }
  });
  w.sim.events.on('hunt', (e: B) => huntLog.push(`${w.sim.time.toFixed(1)} ${e.state}${e.reason ? ' ' + e.reason : ''}`));
  // THE HITTABLE WINDOW after each cut: from its leap ending, while presence ≥ 1 and not untargetable (and alive)
  const prevSeq = new Map<number, string>();
  const openWin = new Map<number, number>();
  let onTrailT = 0, caneGround: InstanceType<typeof HUNTMOD.HuntGround> | null = null;
  let wp = 0, side = 1, lastAttack = -1, heading = rng.range(-0.5, 0.5), nextTurn = 4, stillFrom = -1;
  const victim = (w.hunters as PhantomActor[]).find((h) => h.id === -1) ?? null; // (the re-routed sneak ends behind no hunter: it arrives at its end)
  const LIMIT = Math.round((limitS || (bot === 'lost' || bot === 'lostp' || bot === 'caner' ? 180 : 1200)) / FIXED_DT);
  // his pips: P_PIPS, or the heart rule's for his prior kills
  let kills = KILLS0 ?? 0, deadSeen = 0, hpStart = -1;
  const startPips = KILLS0 === null ? PIPS : pipsFor(KILLS0);
  for (let n = 0; n < LIMIT && p.alive(); n++) {
    const t = w.sim.time;
    while (wp < way.length && Math.hypot(way[wp].x - p.pos.x, way[wp].z - p.pos.z) < 1.6) {
      if (wp > 0) done += Math.hypot(way[wp].x - way[wp - 1].x, way[wp].z - way[wp - 1].z);
      wp++;
    }
    const down: Action[] = [];
    const pressed: Action[] = [];
    let yaw = 0;
    let stand = false;
    let mag = 1;
    if ((bot === 'lost' || bot === 'lostp') && glade && !rested && t >= 60) {
      // the one rest: to the glade, 20 s inside it
      const inG = Math.hypot(p.pos.x - glade.pos.x, p.pos.z - glade.pos.z) < glade.radius - 1;
      if (inG && restFrom < 0) restFrom = t;
      if (restFrom >= 0 && t - restFrom >= 20) rested = true;
      if (restFrom >= 0) stand = true;
      else yaw = Math.atan2(glade.pos.x - p.pos.x, glade.pos.z - p.pos.z);
    } else if (bot === 'caner') {
      const gr = (caneGround ??= new HUNTMOD.HuntGround(L, hunt!));
      const open = (x: number, z: number) => gr.onTrail(x, z) || gr.glade(x, z) !== null;
      onTrailT = open(p.pos.x, p.pos.z) ? onTrailT + FIXED_DT : 0;
      const ahead = (h: number, m: number) => ({ x: p.pos.x + Math.sin(h) * m, z: p.pos.z + Math.cos(h) * m });
      const out = (h: number) => { const q = ahead(h, 5); return !insidePolygon(hunt!.bounds, q.x, q.z); };
      if (t >= nextTurn || onTrailT > 1.5 || out(heading)) {
        // the best of 12 headings: most of the next 12 m off the trails, inside the bounds (a tie: the first drawn)
        let best = -99;
        for (let k = 0; k < 12; k++) {
          const h = rng.range(-Math.PI, Math.PI);
          let q = 0;
          for (const m of [2, 4, 6, 8, 10, 12]) { const a = ahead(h, m); if (insidePolygon(hunt!.bounds, a.x, a.z) && !open(a.x, a.z)) q++; else if (!insidePolygon(hunt!.bounds, a.x, a.z)) q -= 3; }
          if (q > best) (best = q), (heading = h);
        }
        nextTurn = t + rng.range(4, 8);
        onTrailT = 0;
      }
      yaw = heading;
      if (PACE <= 2.1) down.push('sneak');
    } else if ((bot === 'lost' || bot === 'lostp')) {
      if (t >= nextTurn) {
        heading += rng.range(-1.6, 1.6);
        nextTurn = t + rng.range(4, 8);
      }
      const ax = p.pos.x + Math.sin(heading) * 6, az = p.pos.z + Math.cos(heading) * 6;
      if (hunt && !insidePolygon(hunt.bounds, ax, az)) heading += Math.PI * 0.75; // turned back at the bounds
      yaw = heading;
    } else if (bot === 'still') {
      if (stillFrom < 0 && w.ctl()?.active) stillFrom = t;
      if (stillFrom >= 0) stand = true;
      else {
        // a step at a time toward the nearest sleeping hunter, until one notices him
        let best: PhantomActor | null = null;
        for (const h of w.hunters as PhantomActor[]) if (h.alive() && (!best || Math.hypot(h.pos.x - p.pos.x, h.pos.z - p.pos.z) < Math.hypot(best.pos.x - p.pos.x, best.pos.z - p.pos.z))) best = h;
        if (best) yaw = Math.atan2(best.pos.x - p.pos.x, best.pos.z - p.pos.z);
        mag = 0.4;
      }
    } else if (wp < way.length) {
      yaw = Math.atan2(way[wp].x - p.pos.x, way[wp].z - p.pos.z);
    } else if (bot === 'sneak' && victim && !victim.isDead()) {
      yaw = Math.atan2(victim.pos.x - p.pos.x, victim.pos.z - p.pos.z);
      if (Math.hypot(victim.pos.x - p.pos.x, victim.pos.z - p.pos.z) < 1.4) stand = true;
      if (victim.canBeAssassinatedBy(p) && t - lastAttack > 0.4) {
        pressed.push('attack');
        lastAttack = t;
      }
    } else stand = true;
    // ROLLTHROUGH: his feet reach a strung chain's line within 0.12 s at his velocity → a roll straight ahead, once a chain
    let through = false, blind = false;
    if (bot === 'rollthrough')
      for (const [k, c] of taut)
        if (!rolledAt.has(k) && crosses(p.pos.x, p.pos.z, p.pos.x + p.vel.x * 0.12, p.pos.z + p.vel.z * 0.12, c)) (through = true), rolledAt.add(k);
    const ri = rolls.findIndex((r) => r <= t && r > t - 0.05);
    if (through) {
      down.push('forward');
      pressed.push('dodge');
    } else if (ri >= 0) {
      rolls.splice(ri, 1);
      side = -side;
      if (HEARS) blind = true;
      else down.push(side > 0 ? 'right' : 'left', 'forward');
      pressed.push('dodge');
    } else if (!stand) {
      down.push('forward');
      if (bot === 'sprint' || bot === 'sprintroll' || bot === 'sprintjump' || bot === 'chainroll' || bot === 'rollthrough') down.push('sprint');
      if (bot === 'sprintrun' && !chainAns.some((a) => a.what === 'slow' && t >= a.at && t <= a.until)) down.push('sprint');
      const ja = chainAns.findIndex((a) => a.what === 'jump' && a.at <= t && a.at > t - 0.05);
      if (ja >= 0) {
        pressed.push('jump');
        down.push('jump');
        chainAns.splice(ja, 1);
      }
      if (bot === 'sneak') down.push('sneak');
      if (bot === 'fighter' || bot === 'punisher' || bot === 'passer' || (bot === 'litwalk' && !env.P_PACE)) mag = 0.4; // (0.4 of the stick is 1.7 m/s on the lit way; P_PACE=3.5: the game's walk)
    } else if (bot === 'sneak') {
      down.push('sneak'); // (standing at the route's end: still crouched — a stop is not a walk)
    }
    if (bot === 'thrower') {
      stand = true;
      let tgt: PhantomActor | null = null, td = Infinity;
      for (const h of w.hunters as PhantomActor[]) {
        if (h.isDead()) continue;
        const d = Math.hypot(h.pos.x - p.pos.x, h.pos.z - p.pos.z);
        if (d < td) (tgt = h), (td = d);
      }
      if (tgt) yaw = Math.atan2(tgt.pos.x - p.pos.x, tgt.pos.z - p.pos.z);
      if (throws < 20 && t - lastAttack >= 0.5) {
        pressed.push('throw');
        lastAttack = t;
        throws++;
        throwLog.push(`${t.toFixed(1)}:#${tgt?.id}@${td.toFixed(1)}m/${tgt ? (tgt as B).huntRole() : '-'}`);
      }
      if (throws >= 20 && throwsDoneAt < 0) throwsDoneAt = t;
    }
    if (bot === 'punisher' || bot === 'lostp') {
      // the nearest phantom whose cut has resolved and which stands hittable now
      let tgt: PhantomActor | null = null, td = Infinity;
      for (const h of w.hunters as PhantomActor[]) {
        if (!openWin.has(h.id) || h.isDead()) continue;
        const d = Math.hypot(h.pos.x - p.pos.x, h.pos.z - p.pos.z);
        if (d < td) (tgt = h), (td = d);
      }
      if (tgt && td <= 12 && !pressed.includes('dodge')) {
        punishTgt = tgt.id;
        punishAt = t;
        if (punishWave < 0 || (w.ctl() as B)?.stats?.waves !== punishWave) punishWave = (w.ctl() as B)?.stats?.waves ?? 0;
        yaw = Math.atan2(tgt.pos.x - p.pos.x, tgt.pos.z - p.pos.z);
        if (td <= 2.4) {
          if (t - lastAttack > 0.3) {
            pressed.push('attack');
            lastAttack = t;
          }
        } else if (td <= 6) {
          if (!down.includes('forward')) down.push('forward');
          mag = 1; // (steps in at a run)
        } else if (t - lastAttack > 0.5) {
          pressed.push('throw');
          lastAttack = t;
        }
      }
    }
    if (bot === 'passer' && t - lastAttack > 0.35) {
      const near = (w.hunters as PhantomActor[]).find((h) => {
        if (!h.alive() || h.awareness() === 'unaware' || Math.hypot(h.pos.x - p.pos.x, h.pos.z - p.pos.z) > 2.2) return false;
        const a = Math.atan2(h.pos.x - p.pos.x, h.pos.z - p.pos.z) - yaw;
        return Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) <= (50 * Math.PI) / 180;
      });
      if (near) {
        pressed.push('attack'); // (no turn: he keeps his heading)
        lastAttack = t;
      }
    }
    if ((bot === 'fighter' || (bot === 'lost' || bot === 'lostp')) && t - lastAttack > 0.35) {
      const near = (w.hunters as PhantomActor[]).find((h) => h.alive() && h.awareness() !== 'unaware' && Math.hypot(h.pos.x - p.pos.x, h.pos.z - p.pos.z) < 2.6);
      if (near) {
        yaw = Math.atan2(near.pos.x - p.pos.x, near.pos.z - p.pos.z);
        pressed.push('attack');
        lastAttack = t;
      }
    }
    const inp = scriptedInput(down, pressed, [], yaw);
    // (the corrected bench, e78e58ce facts) the camera where the game's chase camera is — 3 m behind and 0.8 m above his
    // eyes along his yaw, looking along it — never the scripted input's world origin (which put every sight line under
    // the forest)
    {
      // (e5825d18 (a)) THE GAME's OWN CAMERA: a ThirdPersonCamera following him exactly as src/game/main.ts does (its
      // follow() each step, collision pull-in against the level's solids and terrain), its yaw the bot's steering yaw (the
      // bot steers with the camera, as a mouse would), its default pitch; the input carries its position and forward
      cam.yaw = yaw;
      cam.follow(p.pos, FIXED_DT, w.sim.physics);
      // (P_OLDCAM: the OLD bench — the scripted input's camera at the world origin — for the "lost" row's isolation)
      if (!env.P_OLDCAM) {
        inp.cameraPos = { ...cam.position };
        (globalThis as B).CAMPOS = { ...cam.position };
        inp.cameraPitch = cam.pitch;
        inp.aimDir = cam.forward();
      }
      const d = Math.hypot(cam.position.x - p.pos.x, cam.position.y - (p.pos.y + 1.5), cam.position.z - p.pos.z);
      if (d > o.camMax) o.camMax = d;
      if (d > CAM_GUARD) o.camFar++;
    }
    if (blind) {
      // (c) the way he is moving now, in the camera's frame; standing: no direction
      const sp = Math.hypot(p.vel.x, p.vel.z);
      inp.move = sp > 0.5 ? { x: (-Math.cos(yaw) * p.vel.x + Math.sin(yaw) * p.vel.z) / sp, y: (Math.sin(yaw) * p.vel.x + Math.cos(yaw) * p.vel.z) / sp } : { x: 0, y: 0 };
    }
    if (bot === 'still' && stillFrom >= 0) inp.move = { x: 0, y: 0 };
    if (mag !== 1 && !pressed.includes('dodge')) inp.move = { x: inp.move.x * mag, y: inp.move.y * mag };
    const before = new Map(w.updates);
    const px = p.pos.x, pz = p.pos.z;
    if (n === 2) {
      // the game's maxHealthUp: max to his pips, filled (gained: the heal fills the last one)
      w.sim.events.emit('maxHealthUp', { maxHp: startPips, kills, nextAt: null, gained: false } as never);
      (p as B).health.hp = startPips;
      hpStart = p.hp();
    }
    // (P_ONFOOT=n, STAGED: on-foot strikes do not occur naturally in the forest) up to n times a run, a hunter standing
    // 2.5–6 m from him, materialised, alert and idle, is made to strike FROM WHERE IT STANDS (its own tryGroundLeap, called
    // at the end of its own update in this step, as its combat would: its real tell, strikeAim and cut); logged `staged`
    if (env.P_ONFOOT && ((globalThis as B).ONFOOT_N ?? 0) < Number(env.P_ONFOOT)) {
      const cand = (w.hunters as B[]).find((h) => h.huntLiving() && h.huntRole() !== 'asleep' && h.seq === 'none' && !h.phaseOut && h.bodyPresent() && h.grounded && Math.hypot(h.pos.x - p.pos.x, h.pos.z - p.pos.z) >= 2.6 && Math.hypot(h.pos.x - p.pos.x, h.pos.z - p.pos.z) <= 5.9);
      if (cand && !cand.__staged) {
        const keepU = cand.update.bind(cand);
        cand.__staged = true;
        cand.update = (c: B) => {
          keepU(c);
          cand.update = keepU;
          cand.__staged = false;
          if (cand.seq !== 'none' || !p.alive()) return;
          cand.tryGroundLeap(c, { ...p.pos });
          if (cand.seq === 'tell') {
            (globalThis as B).ONFOOT_N = ((globalThis as B).ONFOOT_N ?? 0) + 1;
            const m = (globalThis as B).MARKLOG?.marks.find((x: B) => x.hunter === cand.id && x.kind === 'on foot' && x.closeStep < 0);
            if (m) m.staged = true;
          }
        };
      }
    }
    const cpx = p.pos.x, cpz = p.pos.z;
    lastInput = inp;
    if (!LOOP) for (const h of w.hunters as B[]) if (!h.isDead()) lastState.set(h.id, stateOf(h));
    const wasTelling = new Set((w.hunters as B[]).filter((h) => h.seq === 'tell').map((h) => h.id));
    w.step(inp);
    if (!LOOP) for (const h of w.hunters as B[]) if (h.seq === 'tell' && !wasTelling.has(h.id) && !h.returnPlain && !h.snare) o.cutTellsOpened++, o.far.push({ what: 'open', d: Math.hypot(h.pos.x - p.pos.x, h.pos.z - p.pos.z), near: nearJunction() });
    if (seeing) {
      look();
      const gr = (w.ctl() as B)?.ground;
      if (gr) (o.offTrail.steps++, !gr.onTrail(p.pos.x, p.pos.z) && gr.glade(p.pos.x, p.pos.z) === null && o.offTrail.off++);
    }
    for (const [k, c] of taut) {
      if (c.lit && !c.crossed && crosses(cpx, cpz, p.pos.x, p.pos.z, c)) (c.crossed = true), o.chainCrossed++;
      if (c.over) taut.delete(k);
    }
    stepNo++;
    if (ML) {
      for (const [id, m] of openMarks) {
        const h = (w.hunters as B[]).find((x) => x.id === id);
        const v = h?.view();
        m.steps.push({ step: stepNo, cam: { pos: { ...cam.position }, forward: cam.forward(), yaw: cam.yaw, pitch: cam.pitch }, strikeAim: v?.strikeAim ?? null, telegraph: v?.telegraph ?? null, player: { ...p.pos } });
        if (!v || !v.telegraph) {
          m.closeStep = stepNo;
          m.closeReason = 'withdrawn';
          openMarks.delete(id);
        }
      }
    }
    if (env.P_OFFDBG) {
      const c = w.ctl() as B;
      if (c) {
        const on = c.ground.onTrail(p.pos.x, p.pos.z);
        const sp = Math.hypot(p.vel.x, p.vel.z);
        (globalThis as B).OFFLOG ??= [];
        const L = (globalThis as B).OFFLOG as string[];
        const key = `${on ? 'T' : '.'}${sp > 8.75 ? 'S' : 's'}`;
        if (!L.length || L[L.length - 1].split(':')[0] !== key) L.push(`${key}:${w.sim.time.toFixed(2)}`);
      }
    }
    {
      const cs = (w.ctl() as B)?.stats;
      if (cs && cs.trips > trips0) {
        trips0 = cs.trips;
        lastTrip = w.sim.time;
        if (lastChainLit < lastChainTell || lastChainLit - lastChainTell < 0.8 - 1e-6) o.tripViolations++;
      }
    }
    if (KILLS0 !== null) {
      const dead = (w.hunters as PhantomActor[]).filter((h) => h.isDead()).length;
      for (; deadSeen < dead; deadSeen++) {
        const before2 = pipsFor(kills);
        kills++;
        if (pipsFor(kills) > before2 && p.alive()) {
          w.sim.events.emit('maxHealthUp', { maxHp: pipsFor(kills), kills, nextAt: null, gained: true } as never);
          o.hearts++;
        }
      }
    }
    travelled += Math.hypot(p.pos.x - px, p.pos.z - pz);
    // LIVING actors updating (the keeper + living hunters); corpses (which update as on main: no phantom ever leaves) apart
    let upd = w.keeper() ? 1 : 0;
    let corpses = 0;
    for (const [id, c] of w.updates) if (c !== (before.get(id) ?? 0)) {
      if ((w.hunters as PhantomActor[]).find((q) => q.id === id)?.isDead()) corpses++;
      else upd++;
    }
    o.maxCorpses = Math.max(o.maxCorpses, corpses);
    if (p.alive()) {
      if (w.ctl()?.active && upd > 8 && !o.overCap) {
        const who: string[] = [];
        for (const [id, c] of w.updates) if (c !== (before.get(id) ?? 0)) {
          const h = (w.hunters as PhantomActor[]).find((q) => q.id === id) as B;
          if (h?.isDead()) continue;
          const x = h as B;
          who.push(h ? `#${id} ${h.huntRole()}/${h.debug().seq}${h.huntRole() === 'shadow' && h.debug().seq === 'none' ? `[react ${x.react} hs ${x.huntShadow} woke ${(t - x.huntWakeT).toFixed(1)}s ago gr ${x.grounded} aw ${x.aware} hp ${x.health?.hp ?? '?'} at (${h.pos.x.toFixed(1)}, ${h.pos.y.toFixed(1)}, ${h.pos.z.toFixed(1)}) him ${Math.hypot(h.pos.x - p.pos.x, h.pos.z - p.pos.z).toFixed(1)} m]` : ''}` : `#${id}`);
        }
        o.overCap = `${upd} at ${t.toFixed(2)} s: ${who.join(', ')}`;
      }
      if (w.ctl()?.active) o.maxUpdating = Math.max(o.maxUpdating, upd);
      else if (n > 5) o.asleepUpdating = Math.max(o.asleepUpdating, upd);
    }
    for (const h of w.hunters as PhantomActor[]) {
      const sq = (h as B).debug().seq as string, was = prevSeq.get(h.id);
      prevSeq.set(h.id, sq);
      if (was === 'leap' && sq === 'recover' && !h.isDead()) openWin.set(h.id, t); // (a cut resolved: not a leap called off)
      const v = h.view() as B;
      if (openWin.has(h.id) && (h.isDead() || !(v.presence === undefined || v.presence >= 1) || v.untargetable)) {
        o.windows.push(t - openWin.get(h.id)!);
        if (env.P_WINLOG && t - openWin.get(h.id)! < 1.0) {
          const x = h as B;
          console.log(`[short window] #${h.id} ${(t - openWin.get(h.id)!).toFixed(2)} s at ${t.toFixed(2)}: dead ${h.isDead()} presence ${v.presence} untargetable ${v.untargetable} seq ${x.debug().seq} react ${x.react} role ${LOOP ? '-' : h.huntRole()} hc phase ${(w.ctl() as B)?.phase ?? '-'} hp ${x.health?.hp}`);
        }
        if (h.isDead()) o.windowKills++;
        openWin.delete(h.id);
      }
    }
    const noticesNow = (w.ctl() as B)?.stats?.notices ?? 0;
    const freshly = LOOP ? [] : (w.hunters as PhantomActor[]).filter((h) => h.huntRole() !== 'asleep' && !woken.has(h.id)).map((h) => Math.hypot(h.pos.x - p.pos.x, h.pos.z - p.pos.z));
    for (const d of freshly) o.far.push({ what: 'wake', d, near: nearJunction() });
    if (freshly.length && noticesNow > notices0) o.far.push({ what: 'notice', d: Math.min(...freshly), near: nearJunction() });
    notices0 = noticesNow;
    for (const h of w.hunters as PhantomActor[]) if ((LOOP ? h.awareness() !== 'unaware' : h.huntRole() !== 'asleep') && !woken.has(h.id)) {
      woken.add(h.id);
      if (bot === 'sneak' && env.P_WAKELOG) {
        const x = h as B, post = x.post ?? h.pos, fy = x.postYaw ?? h.yaw;
        const dx = p.pos.x - post.x, dz = p.pos.z - post.z, d = Math.hypot(dx, dz);
        const front = (dx * Math.sin(fy) + dz * Math.cos(fy)) / Math.max(1e-6, d);
        const st = (p as B).stealth?.() ?? {};
        console.log(`[wake] #${h.id} at ${t.toFixed(2)} s: him (${p.pos.x.toFixed(2)}, ${p.pos.y.toFixed(2)}, ${p.pos.z.toFixed(2)}) speed ${Math.hypot(p.vel.x, p.vel.z).toFixed(2)} sneaking ${st.sneaking} grounded ${(p as B).motor?.grounded} anim ${(p as B).view?.().anim} · post (${post.x.toFixed(1)}, ${post.z.toFixed(1)}) ${d.toFixed(2)} m, front cos ${front.toFixed(2)}, dy ${(p.pos.y - post.y).toFixed(2)} · role ${h.huntRole()} found ${x.found}`);
      }
    }
    if (glade && p.alive() && Math.hypot(p.pos.x - glade.pos.x, p.pos.z - glade.pos.z) < glade.radius) o.glade = true;
    if (n % 30 === 0) for (const ch of traceOf(w.hunters as PhantomActor[]) + `|${p.pos.x.toFixed(3)},${p.pos.z.toFixed(3)}`) o.trace = Math.imul(o.trace ^ ch.charCodeAt(0), 16777619) >>> 0;
    if (bot === 'thrower' && throwsDoneAt >= 0 && t - throwsDoneAt >= 10) {
      o.arrived = true;
      break;
    }
    if (bot === 'sneak' && victim?.isDead()) {
      o.assassinated = true;
      break;
    }
    if ((bot === 'sprint' || bot === 'sprintroll' || bot === 'sprintjump' || bot === 'chainroll' || bot === 'rollthrough' || bot === 'cutrun' || bot === 'sprintrun' || bot === 'fighter' || bot === 'punisher' || bot === 'passer' || bot === 'litwalk' || bot === 'litrun' || bot === 'sneak') && wp >= way.length) {
      o.arrived = true;
      break;
    }
  }
  if ((bot === 'lost' || bot === 'lostp' || bot === 'caner') && p.alive()) o.arrived = true; // (3 minutes survived)
  for (const st of [...strikes.values()]) closeStrike(st); // (one still open as he arrives or falls)
  o.t = w.sim.time;
  o.died = !p.alive();
  if (bot === 'still' && o.died && stillFrom >= 0) o.stillDeath = o.t - stillFrom;
  o.killed = (w.hunters as PhantomActor[]).filter((h) => h.isDead()).length; // (dead; a phased hunter is not alive() either)
  const st = (w.ctl() as B)?.stats;
  o.waves = st?.waves ?? 0;
  o.snares = st?.snares ?? 0;
  o.snareCount = (w.ctl() as B)?.snareCount ? JSON.parse(JSON.stringify((w.ctl() as B).snareCount)) : null;
  o.trips = st?.trips ?? 0;
  TUMBLES.n += st?.tumbles ?? 0;
  (o as B).tumbles = st?.tumbles ?? 0;
  o.longestLull = st?.longestLull ?? 0;
  o.walked = travelled;
  if (bot === 'thrower') console.log(`[thrower] at (${p.pos.x.toFixed(1)}, ${p.pos.z.toFixed(1)}) inside ${hunt ? insidePolygon(hunt.bounds, p.pos.x, p.pos.z) : '-'}: ${throws} throws, ${hunterHits} hit a hunter for ${hunterDamage} damage; hunters dead ${(w.hunters as PhantomActor[]).filter((h) => h.isDead()).length}; telegraphs at him ${o.tells}; his pips ${hpStart} → ${p.hp()} · hunt ${huntLog.join(', ') || 'none'} · throws ${throwLog.join(' ')}`);
  o.startPips = hpStart;
  o.pips = Math.max(0, hpStart + o.hearts - Math.max(0, p.hp())); // (pips LOST: start + hearts healed − end)
  void hp0;
  o.woken = woken.size;
  void lenOf;
  return o;
}

describe.runIf(RUN)('THE HUNT on the real forest (journey seed 1, 48 hunters, the real player, 6 pips)', () => {
  it('the routes', () => {
    const L = level();
    console.log(`[forest] hunters ${L.spawns.enemies.filter((e) => (e.ambush as B)?.hunt).length}; lit way to X1 ${lenOf(litWay(L, 'X1')).toFixed(0)} m, to X2 ${lenOf(litWay(L, 'X2')).toFixed(0)} m; sneak ${lenOf(SNEAK.map(([x, y, z]) => ({ x, y, z }))).toFixed(0)} m`);
  });
  it('activation on = off (the straight sprint, seed 1, and the walking fighter for 40 s)', () => {
    for (const [bot, lim] of [['sprint', 0], ['fighter', 40]] as const) {
      const on = walk(bot, 1, true, lim);
      const off = walk(bot, 1, false, lim);
      console.log(`[forest on/off] ${bot}: on #${on.trace.toString(16)} off #${off.trace.toString(16)}`);
      expect(on.trace).toBe(off.trace);
    }
  }, 3_600_000);
  for (const bot of (env.P_BOT ? env.P_BOT.split(',') : ['sprint', 'sprintroll', 'fighter', 'punisher', 'passer', 'litwalk', 'litrun', 'sneak', 'lost', 'still']) as Bot[])
    it(`${bot.toUpperCase()}`, () => {
      const runs = bot === 'sneak' ? Math.min(N, 5) : N;
      const outs: Out[] = [];
      const RUN0 = Number(env.P_RUN0 ?? 0); // (a second seed set: runs RUN0+1 … RUN0+runs)
      if (ARRIVAL) {
        ARRIVAL.marks = ARRIVAL.onScreen = ARRIVAL.fallbacks = 0;
        ARRIVAL.strikes?.clear();
      }
      for (let s = RUN0 + 1; s <= RUN0 + runs; s++) {
        const o = walk(bot, s);
        outs.push(o);
        // (P_PROGRESS=<file>) each run as it ends: a row stopped half way keeps the runs it finished
        if (env.P_PROGRESS) (globalThis as B).process.getBuiltinModule('fs').appendFileSync(env.P_PROGRESS, JSON.stringify({ bot, seed: SEED, run: s, start: o.start, died: o.died, pips: o.pips, chainPips: o.chainPips, cutPips: o.cutPips, killed: o.killed, killedAs: o.killedAs, t: o.t, strung: o.snares, crossedTaut: o.chainCrossed, trips: o.trips, refused: o.chainRefused, tells: o.tells, ...(SEE ? { model: SEE, see: o.see } : {}) }) + '\n');
      }
      const pips = outs.map((o) => o.pips);
      console.log(`[forest side] ${bot} · chain ${SNARE?.on ? 'on' : 'off'} · tumble ${TUMBLE?.on ? 'on' : 'off'} | chains strung ${outs.reduce((a, o) => a + o.snares, 0)} (trips ${outs.reduce((a, o) => a + o.trips, 0)}, per run ${(outs.reduce((a, o) => a + o.trips, 0) / outs.length).toFixed(2)}) · tumbles ${TUMBLES.n} (per run ${(TUMBLES.n / outs.length).toFixed(2)}) · chain crossing point seen from his head ${CHAINSIGHT.head}/${CHAINSIGHT.n}, from the camera ${CHAINSIGHT.cam}/${CHAINSIGHT.n} · hits inside a tumble's 1.4 s ${TUMBLES.hitsInHold} · cuts landing < 1.4 s after a trip ${outs.reduce((a, o) => a + o.hitsWhileDown, 0)} · unwarned ${outs.reduce((a, o) => a + o.unwarned, 0)}`);
      {
        const sum = (f: (o: Out) => number) => outs.reduce((a, q) => a + f(q), 0);
        console.log(`[forest chain] ${bot} · seed ${SEED} · chain ${SNARE?.on ? `on, ${SNARE.damage} pip(s), re-arm ${(SNARE as B).rearm} s` : 'off'} · ${runs} runs | alive ${outs.filter((q) => !q.died).length} | pips lost median ${median(pips)}, ${Math.min(...pips)}–${Math.max(...pips)} | to chains median ${median(outs.map((q) => q.chainPips))}, ${Math.min(...outs.map((q) => q.chainPips))}–${Math.max(...outs.map((q) => q.chainPips))} (${sum((q) => q.chainPips)} in all) | to cuts median ${median(outs.map((q) => q.cutPips))}, ${Math.min(...outs.map((q) => q.cutPips))}–${Math.max(...outs.map((q) => q.cutPips))} (${sum((q) => q.cutPips)} in all) | chains strung ${sum((q) => q.snares)}, taut ${sum((q) => q.chainLit)}, crossed taut ${sum((q) => q.chainCrossed)}, trips ${sum((q) => q.trips)}, hits refused ${sum((q) => q.chainRefused)} | crossing time median ${median(outs.map((q) => q.t)).toFixed(1)} s, ${Math.min(...outs.map((q) => q.t)).toFixed(1)}–${Math.max(...outs.map((q) => q.t)).toFixed(1)}`);
        // every pip accounted for by a hit that took it (a killing blow may count more than he had left)
        for (const q of outs) expect(q.died ? q.pips <= q.chainPips + q.cutPips : q.pips === q.chainPips + q.cutPips, `pips ${q.pips} = chains ${q.chainPips} + cuts ${q.cutPips}`).toBe(true);
        const far = (what: string, near: boolean) => {
          const d = outs.flatMap((q) => q.far.filter((f) => f.what === what && f.near === near).map((f) => f.d));
          return d.length ? `${d.length}, median ${median(d).toFixed(1)} m (${Math.min(...d).toFixed(1)}–${Math.max(...d).toFixed(1)})` : 'none';
        };
        if (!LOOP) console.log(`[forest far] ${bot} · seed ${SEED}, how far from him, AT a junction (≤ ${JUNCTION_NEAR} m of its centre) / elsewhere: noticed ${far('notice', true)} / ${far('notice', false)} · woken, called ones too ${far('wake', true)} / ${far('wake', false)} · cuts opened ${far('open', true)} / ${far('open', false)}`);
        if (env.P_SPREAD) {
          let gap = Infinity;
          for (let i = 0; i < outs.length; i++) for (let j = 0; j < i; j++) gap = Math.min(gap, Math.hypot(outs[i].start.x - outs[j].start.x, outs[i].start.z - outs[j].start.z));
          console.log(`[forest starts] ${bot} · seed ${SEED}: ${runs} starts, the nearest two ${gap.toFixed(2)} m apart · x ${Math.min(...outs.map((q) => q.start.x)).toFixed(1)}…${Math.max(...outs.map((q) => q.start.x)).toFixed(1)}, z ${Math.min(...outs.map((q) => q.start.z)).toFixed(1)}…${Math.max(...outs.map((q) => q.start.z)).toFixed(1)} · different fights ${new Set(outs.map((q) => q.trace)).size} of ${runs}`);
          expect(gap).toBeGreaterThanOrEqual(Number(env.P_SPREAD) - 1e-6);
        }
        if (SEE) {
          const leadOf = (d: number[]) => d.length ? `median ${median(d).toFixed(2)} s; under 0.25 s ${d.filter((x) => x < 0.25 - 1e-6).length}, 0.25–0.5 s ${d.filter((x) => x >= 0.25 - 1e-6 && x <= 0.5 + 1e-6).length}, over 0.5 s ${d.filter((x) => x > 0.5 + 1e-6).length}` : 'none';
          const pc2 = (k: number, of: number) => `${k} (${((100 * k) / Math.max(1, of)).toFixed(0)}%)`;
          const n = sum((q) => q.see.strikes), pc = (k: number) => `${k} (${((100 * k) / Math.max(1, n)).toFixed(0)}%)`;
          console.log(`[forest see] ${bot} · seed ${SEED} · model ${SEE.toUpperCase()}${SEE === 'h' || SEE === 'r' ? ` (${REACT} s${TIMED ? ', timed' : ''}${MISS ? `, misses ${MISS}` : ''})` : ''} · ${runs} runs | alive ${outs.filter((q) => !q.died).length} | pips median ${median(pips)}, worst ${Math.max(...pips)} | strikes ${n}: seen ${pc(sum((q) => q.see.seen))}, first seen before the launch ${sum((q) => q.see.beforeLaunch)}, after it ${sum((q) => q.see.seen - q.see.beforeLaunch)}; never in the frame ${pc(sum((q) => q.see.outOfFrame))}; in the frame but hidden ${pc(sum((q) => q.see.hidden))}; chest in clear view ≥ 0.1 s ${pc(sum((q) => q.see.chest))} | strikes that HIT him ${sum((q) => Object.values(q.see.hitBy).reduce((a, k) => a + k, 0))}: ${SEE === 'b' || SEE === 'h' ? 'never seen' : 'never rolled'} ${sum((q) => q.see.hitBy.never)}${MISS ? `, missed by the dice ${sum((q) => q.see.hitBy.dice)} (of ${sum((q) => q.see.diced)} diced)` : ''}, no time to roll (the cut came first) ${sum((q) => q.see.hitBy.noTime)}, rolled and still hit ${sum((q) => q.see.hitBy.early + q.see.hitBy.late)} (too early ${sum((q) => q.see.hitBy.early)}, too late ${sum((q) => q.see.hitBy.late)}), roll refused ${sum((q) => q.see.hitBy.refused)}${sum((q) => q.see.hitBy.covered) ? `, COVERED ${sum((q) => q.see.hitBy.covered)}` : ''} · first sight of those that hit, before the cut: ${leadOf(outs.flatMap((q) => q.see.hitLeads))} · pips by seen strikes ${sum((q) => q.see.pipsSeen)}, by unseen ${sum((q) => q.see.pipsUnseen)} | chest in the frame on ${sum((q) => q.see.chestIn)} steps: behind a solid ${sum((q) => q.see.chestSolid)}, a cane as drawn ${sum((q) => q.see.chestCane)} (whole stems ${sum((q) => q.see.chestStem)}) | ${DRAWN?.count} canes; he himself out of the frame on ${sum((q) => q.see.himOff)} of ${sum((q) => q.see.looks)} looks`);
          console.log(`[forest view] ${bot} · seed ${SEED} · model ${SEE.toUpperCase()} · arriving in view ${ARRIVAL ? (ARRIVAL.inView ? 'ON' : 'off') : '(no such switch)'} | as each of ${n} strikes opened, its chest on screen by the game's rule ${pc(sum((q) => q.see.openShown + q.see.openCaned))}; of those behind a drawn cane ${sum((q) => q.see.openCaned)}, still unseen at the launch ${sum((q) => q.see.openCanedUnseen)}${ARRIVAL ? ` | the game's own count: ${ARRIVAL.marks} opened by portal, ${ARRIVAL.onScreen} on screen, ${ARRIVAL.fallbacks} fell back` : ''}`);
          {
            const all: Out['see']['tiers'] = {};
            for (const q of outs) for (const [k, t] of Object.entries(q.see.tiers)) {
              const a = (all[k] ??= { n: 0, caned: 0, unseenAtLaunch: 0, hits: 0, never: 0, noTime: 0 });
              (a.n += t.n), (a.caned += t.caned), (a.unseenAtLaunch += t.unseenAtLaunch), (a.hits += t.hits), (a.never += t.never), (a.noTime += t.noTime);
            }
            console.log(`[forest ground] ${bot} · seed ${SEED} · off every trail on ${pc2(sum((q) => q.offTrail.off), sum((q) => q.offTrail.steps))} of his steps · by the ground each strike opened on (0 trail or clearing, 1 within 2.5 m of one, 2 elsewhere): ${Object.entries(all).sort().map(([k, t]) => `${k}: ${t.n} strikes, a cane before the chest ${pc2(t.caned, t.n)}, unseen at the launch ${pc2(t.unseenAtLaunch, t.n)}, hit him ${t.hits} (never seen ${t.never}, no time ${t.noTime})`).join(' · ')}`);
            const oh = { n: sum((q) => q.see.offHits.n), never: sum((q) => q.see.offHits.never), noTime: sum((q) => q.see.offHits.noTime) };
            console.log(`[forest OFF TRAIL] ${bot} · seed ${SEED} · pace ${bot === 'caner' ? env.P_PACE ?? 4.7 : env.P_PACE ?? 'its own'} m/s · canes ${CONE ? `${LEAN ? `leaning${INK ? ' (thinner where they cannot)' : ''} out of` : 'narrowed in'} World Art's window (${CONE.join(', ')})` : PART > 0 ? `parting ${PART} m round it` : 'standing'}, ${DRAWN?.count} of the ${PLANTED} planted | strikes opened on him off the trail that HIT him ${oh.n}: never seen ${oh.never}, seen too late to roll ${oh.noTime} = ${pc2(oh.never + oh.noTime, oh.n)} (the valley's bar: at most 10%) | his speed, median of the runs ${median(outs.map((q) => q.walked / q.t)).toFixed(2)} m/s`);
            const n2 = sum((q) => q.see.strikes), un = sum((q) => q.see.hitBy.never + q.see.hitBy.noTime);
            console.log(`[forest BARS] ${bot} · seed ${SEED}${READ ? ` · seen only from ${READ} s after he arrives, by his body` : ''} | (1) of the strikes that hit him off the trail, unfair (never seen, or no time to roll) ${pc2(oh.never + oh.noTime, oh.n)}: at most 10%, ${MISS ? (oh.n ? (oh.never + oh.noTime <= oh.n * 0.1 ? 'MET' : 'NOT met') : 'no hit to judge') : 'judged on the player who misses 1 in 5'} | (2) unfair hits of all strikes dealt ${un} of ${n2} (${((100 * un) / Math.max(1, n2)).toFixed(1)}%): at most 1%, ${un <= n2 * 0.01 ? 'MET' : 'NOT met'}`);
            const fell: Record<string, number> = {};
            for (const q of outs) for (const k of q.see.fell) fell[k] = (fell[k] ?? 0) + 1;
            if (ARRIVAL?.inView) {
              const K = outs.flatMap((q) => q.see.kept), of = (why3: string) => K.filter((k) => k.why === why3), em = of('nothing in view round it');
              console.log(`[forest kept] ${bot} · seed ${SEED}: ${K.length} strikes kept a first choice out of view: no perceived position ${of('no perceived position').length}, no search left ${of('no search left').length}, nothing in view round the perceived position ${em.length}${em.length ? ` (that position off by median ${median(em.map((k) => k.off)).toFixed(2)} m, most ${Math.max(...em.map((k) => k.off)).toFixed(2)}; round his real one a spot was free ${em.filter((k) => k.real).length})` : ''}`);
            }
            {
              const F = outs.flatMap((q) => q.see.frame), say = (d: typeof F) => `${d.length}: in view as it arrived, gone by ${READ || 0.2} s ${d.filter((x) => x.in0 && !x.inRead).length} · in view at both ${d.filter((x) => x.in0 && x.inRead).length} · not in view as it arrived, in it by ${READ || 0.2} s ${d.filter((x) => !x.in0 && x.inRead).length} · in view only later ${d.filter((x) => !x.in0 && !x.inRead && x.ever).length} · never ${d.filter((x) => !x.in0 && !x.inRead && !x.ever).length}; its place would NOT still show ${((READ || 0.2) + REACT).toFixed(2)} s on ${d.filter((x) => !x.stays).length}, and one that would was free for ${d.filter((x) => !x.stays && x.better).length} of them`;
              console.log(`[forest stays] ${bot} · seed ${SEED} | no time to roll ${say(F.filter((x) => x.hit === 'noTime'))}`);
              console.log(`[forest stays] ${bot} · seed ${SEED} | never seen ${say(F.filter((x) => x.hit === 'never'))}`);
              console.log(`[forest stays] ${bot} · seed ${SEED} | ALL strikes ${say(F)}`);
              console.log(`[forest rate] ${bot} · seed ${SEED}: ${(n2 / (sum((q) => q.t) / 60)).toFixed(1)} strikes a minute`);
            }
            if (ARRIVAL?.inView) console.log(`[forest fell back] ${bot} · seed ${SEED}: ${sum((q) => q.see.fell.length)} of ${n2} arrivals not in view | ${Object.entries(fell).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(' · ') || '-'}`);
            console.log(`[forest outline] ${bot} · seed ${SEED} · how much of an arriving hunter in the frame shows: ${[0.2, 0.4, 0.6].map((at, k) => { const d = outs.flatMap((q) => q.see.shows[k]); return `${at} s: ${d.length} hunters, median ${(100 * median(d)).toFixed(0)}%, under half ${pc2(d.filter((x) => x < 0.5).length, d.length)}, nothing ${pc2(d.filter((x) => x === 0).length, d.length)}`; }).join(' · ')}`);
            {
              const bands: [number, number][] = [[0, 40], [40, 140], [140, 181]], at4 = outs.flatMap((q) => q.see.spots).filter((x) => x.k === 1);
              console.log(`[forest outline by angle] ${bot} · seed ${SEED} · 0.4 s after he arrives, off the camera's heading: ${bands.map(([a, b]) => { const d = at4.filter((x) => Math.abs(x.deg) >= a && Math.abs(x.deg) < b); return `${a}–${b}°: ${d.length}, median ${d.length ? (100 * median(d.map((x) => x.f))).toFixed(0) : '-'}%, under half ${pc2(d.filter((x) => x.f < 0.5).length, d.length)}, of them cut by the screen's edge (half or more of him in the frame would show, were it not for canes or solids: ${d.filter((x) => x.f < 0.5 && x.on >= 0.5).length}) ${d.filter((x) => x.f < 0.5 && x.on < 0.5).length}`; }).join(' · ')}`);
            }
            if (bot === 'caner') expect(sum((q) => q.offTrail.off) / Math.max(1, sum((q) => q.offTrail.steps)), 'off the trails for half his steps').toBeGreaterThan(0.5);
          }
          expect(sum((q) => q.see.hitBy.covered), 'no hit lands inside his roll\'s cover').toBe(0);
          // (a bot that turns on the spot, LOST at the bounds, may leave its own frame for a step: 3 of 28,113 looks measured)
          expect(sum((q) => q.see.himOff), 'the camera frame holds him (all but 1 look in 1,000)').toBeLessThanOrEqual(sum((q) => q.see.looks) / 1000);
          expect(sum((q) => q.see.seen + q.see.outOfFrame + q.see.hidden), 'every strike is judged').toBe(n);
          for (const q of outs) expect(q.see.pipsSeen + q.see.pipsUnseen, 'every pip is of a strike he was dealt').toBe(q.cutPips);
        }
        const as: Record<string, number> = {};
        for (const q of outs) for (const k of q.killedAs) as[k] = (as[k] ?? 0) + 1;
        console.log(`[forest kills] ${bot} · seed ${SEED}: ${sum((q) => q.killed)} hunters dead, median ${median(outs.map((q) => q.killed))} a run (${Math.min(...outs.map((q) => q.killed))}–${Math.max(...outs.map((q) => q.killed))}) · on the step before the hit that killed each: ${JSON.stringify(as)}`);
        expect(sum((q) => q.killedAs.length), 'every dead hunter was seen killed by his hit').toBe(sum((q) => q.killed));
        expect(Object.keys(as).filter((k) => k.startsWith('STALKING')), 'no stalking hunter killed').toEqual([]);
        // THE HEARING GUARD: a bot deaf to a warning measures nothing — its row FAILS, it never reports a zero
        console.log(`[forest hearing] ${bot}: chains strung by the hunt ${sum((q) => q.snares)}, heard by the bot ${sum((q) => q.chainsHeard)} · cuts' marks opened by the hunters ${sum((q) => q.cutTellsOpened)}, warnings heard by the bot ${sum((q) => q.cutTellsHeard)}`);
        if (!LOOP) for (const q of outs) expect([q.chainsHeard, q.cutTellsHeard], 'the bot heard every chain strung and every cut opened').toEqual([q.snares, q.cutTellsOpened]);
        for (const q of outs) expect(q.trips, 'every applied chain hit is one trip').toBe(SNARE?.on ? q.chainPips / SNARE.damage : 0);
      }
      console.log(`[forest camera] ${bot}: farthest ${Math.max(...outs.map((o) => o.camMax)).toFixed(2)} m from his shoulder; steps beyond ${CAM_GUARD} m: ${outs.reduce((a, o) => a + o.camFar, 0)}`);
      if (!env.P_OLDCAM) expect(outs.reduce((a, o) => a + o.camFar, 0)).toBe(0); // (THE CAMERA GUARD)
      console.log(
        `[forest row] ${bot}: ${runs} runs · arrived ${outs.filter((o) => o.arrived).length} · deaths ${outs.filter((o) => o.died).length} · pips median ${median(pips)} worst ${Math.max(...pips)} [${pips.join(' ')}] · t ${outs.map((o) => o.t.toFixed(0)).join(' ')} · woken median ${median(outs.map((o) => o.woken))} [${outs.map((o) => o.woken).join(' ')}] · tells ${outs.map((o) => o.tells).join(' ')} · unwarned ${outs.reduce((a, o) => a + o.unwarned, 0)} · multi-cut ${outs.reduce((a, o) => a + o.multiCut, 0)} · updating in a hunt ≤ ${Math.max(...outs.map((o) => o.maxUpdating))}, asleep ≤ ${Math.max(...outs.map((o) => o.asleepUpdating))} · assassinated ${outs.filter((o) => o.assassinated).length}`,
      );
      {
        const alive = outs.filter((o) => !o.died).length;
        const tm = median(outs.map((o) => o.t));
        const wins = outs.flatMap((o) => o.windows);
        const tels = outs.reduce((a, o) => a + o.tells, 0), kl = outs.reduce((a, o) => a + o.killed, 0);
        console.log(`[forest WINDOW] ${LOOP ? 'OLD LOOP (main pursuit)' : 'HUNT'} ${bot}: after ${wins.length} cuts, hittable median ${median(wins).toFixed(2)} s (min ${wins.length ? Math.min(...wins).toFixed(2) : '-'}, max ${wins.length ? Math.max(...wins).toFixed(2) : '-'}) · kills inside a window ${outs.reduce((a, o) => a + o.windowKills, 0)} · kills per 20 telegraphs ${tels ? ((kl / tels) * 20).toFixed(1) : '-'} (${kl} kills / ${tels} telegraphs)`);
        console.log(`[forest TABLE] ${LOOP ? 'OLD LOOP ' : ''}${bot}${KILLS0 !== null ? ` (hearts, arrives with ${KILLS0} kills: ${outs[0].startPips} pips)` : ` (${outs[0].startPips} pips)`} | alive ${alive} / died ${runs - alive} | pips lost median ${median(pips)} worst ${Math.max(...pips)} | telegraphs/min ${(outs.reduce((a, o) => a + o.tells, 0) / (outs.reduce((a, o) => a + o.t, 0) / 60)).toFixed(1)} | woken median ${median(outs.map((o) => o.woken))} | killed median ${median(outs.map((o) => o.killed))} | time median ${tm.toFixed(0)} s [${Math.min(...outs.map((o) => o.t)).toFixed(0)}–${Math.max(...outs.map((o) => o.t)).toFixed(0)}]${KILLS0 !== null ? ` | hearts earned median ${median(outs.map((o) => o.hearts))}` : ''}${bot === 'sprint' || bot === 'sprintroll' ? ` | ≥1 telegraph before leaving ${outs.filter((o) => o.tells > 0).length}/${runs}` : ''}${bot === 'litwalk' ? ` | glade alive ${outs.filter((o) => o.glade).length}/${runs}, walked median ${median(outs.map((o) => o.walked)).toFixed(0)} m` : ''}${bot === 'still' ? ` | first telegraph median ${median(outs.map((o) => o.stillTell)).toFixed(1)} s (max ${Math.max(...outs.map((o) => o.stillTell)).toFixed(1)}), death median ${median(outs.map((o) => o.stillDeath)).toFixed(0)} s` : ''}`);
      }
      const mins = outs.reduce((a, o) => a + o.t, 0) / 60;
      console.log(`[forest more] ${bot}: telegraphs/min ${(outs.reduce((a, o) => a + o.tells, 0) / mins).toFixed(1)} · per wave ${(outs.reduce((a, o) => a + o.tells, 0) / Math.max(1, outs.reduce((a, o) => a + o.waves, 0))).toFixed(1)} · ≥1 telegraph ${outs.filter((o) => o.tells > 0).length}/${runs} · killed median ${median(outs.map((o) => o.killed))} · longest lull ${Math.max(...outs.map((o) => o.longestLull)).toFixed(1)} s · glade alive ${outs.filter((o) => o.glade).length}/${runs} · walked m [${outs.map((o) => o.walked.toFixed(0)).join(' ')}]${bot === 'still' ? ` · still: first tell s [${outs.map((o) => o.stillTell.toFixed(1)).join(' ')}] death s [${outs.map((o) => o.stillDeath.toFixed(0)).join(' ')}]` : ''}`);
      const oc = outs.filter((o) => o.overCap);
      if (oc.length) console.log(`[forest overcap] ${bot}: ${oc.length} runs · ${oc.map((o) => o.overCap).slice(0, 3).join(' || ')}`);
      console.log(`[forest caps] ${bot}: living updating in a hunt ≤ ${Math.max(...outs.map((o) => o.maxUpdating))}, asleep ≤ ${Math.max(...outs.map((o) => o.asleepUpdating))}, corpses updating ≤ ${Math.max(...outs.map((o) => o.maxCorpses))}`);
      if (bot === 'punisher' || bot === 'lostp') {
        const sum = (k: 'target' | 'sameWave' | 'nextWave' | 'off') => outs.reduce((a, o) => a + o.pipFrom[k], 0);
        console.log(`[forest pips from] ${bot}: the hunter he was punishing ${sum('target')} · another striker of the same wave ${sum('sameWave')} · a later wave ${sum('nextWave')} · while not punishing ${sum('off')}`);
      }
      console.log(`[forest snare] ${bot}${SNARE?.on ? ` (trip on, stun ${SNARE.stun} s)` : ' (trip off)'}: snares ${outs.reduce((a, o) => a + o.snares, 0)} strung / ${outs.reduce((a, o) => a + o.trips, 0)} tripped · cuts landed ≤ 2 s after a trip ${outs.reduce((a, o) => a + o.cutsAfterTrip, 0)} · violations ${outs.reduce((a, o) => a + o.tripViolations + o.unwarned, 0)} · runs with a snare ${outs.filter((o) => o.snares > 0).length}/${runs}`);
      {
        const agg = { eligible: 0, strung: 0, refused: {} as Record<string, number> };
        for (const o of outs) if (o.snareCount) {
          agg.eligible += o.snareCount.eligible;
          agg.strung += o.snareCount.strung;
          for (const [k, v] of Object.entries(o.snareCount.refused)) agg.refused[k] = (agg.refused[k] ?? 0) + v;
        }
        if (SNARE?.on) console.log(`[forest snare why] ${bot}: eligible attempts ${agg.eligible} · strung ${agg.strung} · refused ${JSON.stringify(agg.refused)} · cuts landing < 1.4 s after a trip ${outs.reduce((a, o) => a + o.hitsWhileDown, 0)}`);
      }
      if (env.P_OFFDBG) console.log(`[offdbg] ${((globalThis as B).OFFLOG ?? []).slice(0, 60).join(' ')}`);
      if (env.P_MARKS) console.log(`[marks] ${bot}: ${JSON.stringify((globalThis as B).MARKS)}`);
      if (env.P_MARKLOG) {
        const fs = (globalThis as B).process.getBuiltinModule('fs');
        fs.writeFileSync(env.P_MARKLOG, JSON.stringify((globalThis as B).MARKLOG, null, 1));
        console.log(`[marklog] ${bot}: ${(globalThis as B).MARKLOG.marks.length} marks → ${env.P_MARKLOG}`);
      }
      console.log(`[forest runs] ${bot}: sheltered tells [${outs.map((o) => o.shelteredTells).join(' ')}] · pips [${pips.join(' ')}] · telegraphs [${outs.map((o) => o.tells).join(' ')}] · t [${outs.map((o) => o.t.toFixed(0)).join(' ')}]`);
      console.log(`[forest first cut] ${bot}: ${outs.map((o, i) => `${i + 1}: ${o.firstCut}`).join(' | ')}`);
      if (STAND) console.log(`[forest stand] ${STAND.after} s`);
      if (WAVES) console.log(`[forest cell] wave ${WAVES.wave} · lull ${WAVES.lull} s · lullTravel ${WAVES.lullTravel} m`);
      if (BARS) {
        // the Mechanics Lead's bars (fa15f931), 6 pips
        const alive = outs.filter((o) => !o.died).length, med = median(pips);
        const bar: Record<Bot, [string, boolean]> = {
          sprint: [`alive ${alive}/${runs} = all, ≥1 telegraph ${outs.filter((o) => o.tells > 0).length}/${runs} = all, median ${med} ≤ 3`, alive === runs && outs.every((o) => o.tells > 0) && med <= 3],
          sprintroll: [`median ${med} ≤ 1`, med <= 1],
          sprintjump: [`(no bar) alive ${alive}, median ${med}`, true],
          caner: [`(no bar) alive ${alive}, median ${med}`, true],
          cutrun: [`(no bar) alive ${alive}, median ${med}`, true],
          rollthrough: [`(no bar) alive ${alive}, median ${med}`, true],
          chainroll: [`(no bar) alive ${alive}, median ${med}`, true],
          sprintrun: [`(no bar) alive ${alive}, median ${med}`, true],
          fighter: [`alive ${alive} ≥ 18 of 20, median ${med} ≤ 2`, alive >= Math.ceil((runs * 18) / 20) && med <= 2],
          passer: [`(no bar) alive ${alive}, median ${med}`, true],
          punisher: [`(no bar) alive ${alive}, median ${med}`, true],
          lostp: [`(no bar) alive ${alive}`, true],
          thrower: [`(no bar)`, true],
          litrun: [`alive ${alive} ≥ 16 of 20, median ${med} ≤ 4`, alive >= Math.ceil((runs * 16) / 20) && med <= 4],
          litwalk: [`glade alive ${outs.filter((o) => o.glade).length} ≥ 16 of 20`, outs.filter((o) => o.glade).length >= Math.ceil((runs * 16) / 20)],
          lost: [`alive ${alive} ≥ 14 of 20`, alive >= Math.ceil((runs * 14) / 20)],
          still: [`first telegraph ≤ 6 s in all (${outs.filter((o) => o.stillTell >= 0 && o.stillTell <= 6).length}/${runs}), dies standing (${outs.filter((o) => o.died).length}/${runs})`, outs.every((o) => o.stillTell >= 0 && o.stillTell <= 6) && outs.every((o) => o.died)],
          sneak: [`wakes 0 in all (${outs.filter((o) => o.woken === 0).length}/${runs})`, outs.every((o) => o.woken === 0)],
        };
        console.log(`[forest bar] ${bot}: ${bar[bot][1] ? 'MET' : 'FAILED'} — ${bar[bot][0]}`);
        expect(bar[bot][1], `${bot}: ${bar[bot][0]}`).toBe(true);
      }
      for (const o of outs) expect(o.arrived || o.died || o.assassinated).toBe(true);
      for (const o of outs) expect([o.unwarned, o.multiCut]).toEqual([0, 0]);
    }, 3_600_000);
});
