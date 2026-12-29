// THE JOURNEY (thin preview, step S — the lead 10:27, the captain's `?level=journey`): the assembly on the journey layout
// (`ascentJourneyDraft()`: legs 2 and 3 rebuilt as forest → village → platforming), with MY authored content south of the
// pond crossing's end (leg 1 with the King's fort, the gate stairs, the alley, the pond and its crossing — the journey
// layout keeps them exactly) and the JOURNEY CODER's leg 2 and leg 3 structures applied after the planting
// (`applyLeg`). Arenas 2–4 are not built yet (their conversion is in flight): the Empress's court stands CLOSED — walled,
// its gate shut under a gatehouse — so the road ends visibly at a closed door; nothing spawns beyond it. The level is
// marked a PREVIEW (name and `preview: true`) so the shell can label the run and keep it out of best times.
import { addMoatFronts } from './moatFronts';
import { copeRoninRoof } from './roninRoof';
import type { Level } from '../../core/contract';
import { box3, type Box3 } from '../../core/math';
import { applyLeg, idsAbove } from '../journey/apply';
import { removeLesson } from '../journey/lesson';
import { fortressStructure, splitInnerGate2 } from './fortressKit';
import { journeyLeg2, raiseLeapFace } from '../journey/leg2';
import { journeyLeg3, WAYSTATION_SHRINE_GONE } from '../journey/leg3';
import { journeyLeg4 } from '../journey/leg4';
import { clearCrowns } from '../journey/sakuraBlend';
import { addWatchBeams, closeKingWall, finishSakuraMaze, SAKURA_MAZE_ON } from '../journey/sakuraMaze';
import type { JourneyCtx, LegStructures } from '../journey/types';
import { townRoad, villageExit } from '../journey/summerRoad';
import { SUMMER_TOWN_ON } from '../journey/summerTown';
import { FOREST_LOOP_ON, journeyOf, sealBoxes } from '../relief';
import { ascentJourneyDraft, LEG2_ROAD, LEG3_ROAD, LEG4_ROAD, LEG4_ROAD_LOOPED } from '../relief.draft';
import { ascentMainLine, buildAscent } from './build';
import { dzOf, STRETCH_OF, stretchJourney, type StretchRecord } from '../stretch';
import { moveArenas } from './arenaKit';
import { moveChain } from './closure';
/** a leg's post-stretch job: the stretched level, its structure records (moved with it; `ctx.terrain` the stretched ground) and
 *  the stretch's record (its cuts) — absent with the stretch off */
export type PostStretchJob = (level: Level, parts: { ctx: JourneyCtx; legs: LegStructures[] }, stretch: StretchRecord | undefined) => void;
import { chainArc } from '../shrines';
import { ASCENT } from './layout';
import { closeRoninLedge } from '../roninLedge';
import { openRiverTunnel } from '../riverTunnel';
import { addWaystationVillage } from '../journey/waystationVillage';
import { addLanternBodies } from '../journey/lanternBodies';
import { plantGatesBrush } from '../journey/gatesBrush';

export const JOURNEY_NAME = 'The Journey (preview)';
/** Where my authored content stops: the pond crossing's end (−30, −15.5), where the journey coder's leg 2 begins. */
export const JOURNEY_CUT = -15;
/** The journey's structures of the last build, per leg (for the journey validators). */
export const JOURNEY_PARTS = new WeakMap<Level, { ctx: JourneyCtx; legs: LegStructures[] }>();

/** The arenas the journey builds by default (HEAD 1: the Bandit King and the Empress live); the first arena not built
 *  stands CLOSED (walled, its gate shut), and nothing spawns beyond it. */
/** Her palace's two crowns on the journey: OFF for launch (the lead's ruling; they return with a collider that fits their
 *  roof). Off, `buildJourney` filters the `palace-crown` solids. */
export const PALACE_CROWNS = true; // (back with World Art's façade: the front crown seats fully on the lintel)
export const JOURNEY_ARENAS: readonly string[] = ['A1', 'A2', 'A3', 'A4'];
/** The Waystation shrine's number, never used again, and where a run saved there comes back: the Empress's exit (journey/bossExits.ts), on
 *  her court: whoever reached the shrine has beaten her, so her back gate stands open to him (`Level.retiredShrines`). */
const WAYSTATION_RETIRED = { id: 13, to: 92 } as const;

/**
 * THE JOURNEY: `arenas` lists the arenas built in their journey frames besides A1 (default none: the thin preview). An
 * arena not built that the road reaches stands CLOSED (the Empress's court, while she is not built); nothing spawns past
 * the first arena not built.
 */
/** Her CENTRED gate's x on the journey (the Empress front): `A2-floor` — her court's floor path, drawn from LEG2_ROAD —
 *  starts at it (a late override: the layout's own point, which the early passes read, is kept). */
const A2_GATE_X = (lv: Level): number | undefined => { const g = lv.forts.find((f) => f.id === 2)?.gate; return g ? (g.min.x + g.max.x) / 2 : undefined; };

export function buildJourney(seed = 1, o: { arenas?: readonly string[] } = {}): Level {
  const arenas = [...new Set(['A1', ...(o.arenas ?? JOURNEY_ARENAS)])];
  const layout = ascentJourneyDraft();
  // (the Empress's entrance gate on today's layout, as her module places it: x −32 … −28 on the pad's south edge)

  let parts: { ctx: JourneyCtx; legs: LegStructures[] } | null = null;
  const level = buildAscent(seed, {
    layout,
    name: JOURNEY_NAME,
    cut: JOURNEY_CUT,
    arenas,
    // (the first arena not built stands closed: its entrance gate on TODAY's layout, moved by its frame)
    // (EVERY arena not built live stands as a SEAL-ONLY FORT — its own walls and hall in its frame, door, exit and ward ring
    // sealed, nothing of it spawned: the first is the captain's chapter end; the skeleton's whole mountain stands to look at)
    sealed: ['A2', 'A3', 'A4'].filter((id) => !arenas.includes(id)),
    extend: (lv, { info }) => {
      // THE PADDIES (as the terrain coder's preview lays them: the hamlet's stealth way in): rice rows as 'grass' zones
      // tagged 'paddy', one 'reeds' decor tagged 'paddy' on each terrace's water
      const JF = journeyOf(layout);
      let zid = lv.zones.reduce((m, z) => Math.max(m, z.id), 0) + 1;
      let did = lv.decor.reduce((m, d) => Math.max(m, d.id), 0) + 1;
      for (const p of JF?.paddies ?? []) {
        for (let z0 = p.rect.z0 + 0.5; z0 + 1.6 <= p.rect.z1 - 0.4; z0 += 2.6) lv.zones.push({ id: zid++, kind: 'grass', box: box3(p.rect.x0 + 0.3, p.surfaceY - 0.4, z0, p.rect.x1 - 0.3, p.surfaceY + 1.0, z0 + 1.6), tag: 'paddy' });
        lv.decor.push({ id: did, kind: 'reeds', pos: { x: (p.rect.x0 + p.rect.x1) / 2, y: p.surfaceY, z: (p.rect.z0 + p.rect.z1) / 2 }, yaw: 0, scale: 1, seed: did * 7919, tag: 'paddy' });
        did++;
      }
      const ctx: JourneyCtx = {
        layout,
        terrain: lv.terrain,
        info: { containD: info.containD, grid: info.grid },
        seals: sealBoxes(layout, info).map((s) => s.box),
        ground: { solids: lv.solids, rivers: lv.rivers, falls: (lv as Level & { falls?: [] }).falls ?? [], decor: lv.decor, zones: lv.zones },
        seed,
      };
      const leg2 = journeyLeg2(ctx);
      applyLeg(lv, leg2, idsAbove(lv));
      const leg3 = journeyLeg3({ ...ctx, ground: { ...ctx.ground, solids: lv.solids, decor: lv.decor, zones: lv.zones } });
      applyLeg(lv, leg3, idsAbove(lv, 230, 2100));
      // LEG 4 (the journey coder's `journeyLeg4`: the snow road and the assassin forest, the village, the climb, the
      // forecourt and sanmon, the garden's frozen lake and pagoda, the temple gorge, the far deck and the Temple walk shrine)
      const leg4 = journeyLeg4({ ...ctx, ground: { ...ctx.ground, solids: lv.solids, decor: lv.decor, zones: lv.zones } });
      applyLeg(lv, leg4, idsAbove(lv, 260, 2200));
      lv.paths = [
        ...(lv.paths ?? []),
        ...LEG2_ROAD.filter((p) => (!p.stairs || p.id !== 'spur') && !lv.paths?.some((q) => q.id === p.id && q.surface === 'earth')).map((p) => ({ id: p.id, leg: 2 as const, width: p.width, surface: 'earth' as const, main: true, points: p.points.map(([x, y, z], k) => ({ x: p.id === 'A2-floor' && k === 0 ? A2_GATE_X(lv) ?? x : x, y, z })) })),
        // (a route path a leg already draws ITSELF AS EARTH is not drawn twice — the journey coder's gate-path pick: leg 3
        // draws its own 'thousand-gates' earth bed, centred on the back gate; the layout's route and its grade are unchanged.
        // Same id AND surface: leg 3's 'stream-bridge' is the bridge's boards, and the route's earth approaches stay)
        ...LEG3_ROAD.filter((p) => !p.stairs && !lv.paths?.some((q) => q.id === p.id && q.surface === 'earth')).map((p) => ({ id: p.id, leg: 3 as const, width: p.width, surface: 'earth' as const, main: true, points: p.points.map(([x, y, z]) => ({ x, y, z })) })),
        ...LEG4_ROAD.filter((p) => !p.stairs).map((p) => ({ id: p.id, leg: 4 as const, width: p.width, surface: 'earth' as const, main: true, points: p.points.map(([x, y, z]) => ({ x, y, z })) })),
      ];
      // NOTHING SPAWNS BEYOND the closed court (the lead's condition ii): leg 3's squads wait for the Empress's arena
      const firstOff = ['A2', 'A3', 'A4'].find((id) => !arenas.includes(id));
      const beyond = firstOff ? layout.stops.find((s) => s.id === firstOff)!.pad!.z0 : Infinity;
      // (a BUILT arena's own fight — its boss, guards and posts inside its fort's box — always spawns)
      const inBuilt = (e: { pos: { x: number; z: number } }) => lv.forts.some((f) => arenas.includes(`A${f.id}`) && e.pos.x >= f.bounds.min.x - 1 && e.pos.x <= f.bounds.max.x + 1 && e.pos.z >= f.bounds.min.z - 1 && e.pos.z <= f.bounds.max.z + 1);
      lv.spawns.enemies = lv.spawns.enemies.filter((e) => e.pos.z < beyond || inBuilt(e));
      // THE FOREST LOOP (the user's choice; the captain's approval; the terrain coder's late-graded loop): leg 4's main road
      // is DRAWN and walked on the looped line (`LEG4_ROAD_LOOPED`: `snow-road-3` replaced by the loop) — the layout keeps
      // LEG4_ROAD for every early pass, so nothing else moves; only those paths' points
      // (only with the loop on: its grading, its structure and this swap are ONE feature — FOREST_LOOP_ON; off, the road stays
      // main's `snow-road-3`: Sol's review of #416)
      if (FOREST_LOOP_ON.on)
        for (const q of LEG4_ROAD_LOOPED) {
          const p = lv.paths.find((r) => r.id === q.id && r.leg === 4 && r.surface === 'earth');
          if (p) p.points = q.points.map(([x, y, z]) => ({ x, y, z }));
        }
      parts = { ctx, legs: [leg2, leg3, leg4] };
    },
  });
  // THE CHECKPOINTS IN ROUTE ORDER (ids 1 … n, a retired shrine's left out, so every later one keeps the number saves know): mine (south of the cut) by their arc along my main line, then the
  // journey's in the order its legs added them (the Sakura and Fort shrines are placed last by the finished-level pass)
  const main = ascentMainLine(ASCENT);
  // (the journey's by their arc along its legs' walked lines, leg 2's then leg 3's)
  const P = parts as { ctx: JourneyCtx; legs: LegStructures[] } | null;
  const jroad = (P?.legs ?? []).flatMap((s) => s.checks.road);
  const jarc = (x: number, z: number) => {
    let best = Infinity;
    let at = 0;
    let s = 0;
    for (let i = 1; i < jroad.length; i++) {
      const a = jroad[i - 1];
      const b = jroad[i];
      const L = Math.hypot(b.x - a.x, b.z - a.z);
      const t = L > 1e-9 ? Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (z - a.z) * (b.z - a.z)) / (L * L))) : 0;
      const d = Math.hypot(a.x + (b.x - a.x) * t - x, a.z + (b.z - a.z) * t - z);
      if (d < best) (best = d), (at = s + L * t);
      s += L;
    }
    return at;
  };
  const key = (c: Level['checkpoints'][number], i: number) => (c.pos.z < JOURNEY_CUT ? chainArc(main, c.pos.x, c.pos.z).s : 1e6 + (jroad.length > 1 ? jarc(c.pos.x, c.pos.z) : i));
  level.checkpoints = level.checkpoints
    .map((c, i) => ({ c, k: key(c, i) }))
    .sort((a, b) => a.k - b.k)
    .map(({ c }, i) => ({ ...c, id: WAYSTATION_SHRINE_GONE.on && i + 1 >= WAYSTATION_RETIRED.id ? i + 2 : i + 1 }));
  if (WAYSTATION_SHRINE_GONE.on) level.retiredShrines = [...(level.retiredShrines ?? []), { ...WAYSTATION_RETIRED }];
  // HER PALACE's TWO CROWNS DROPPED FOR LAUNCH (the lead's ruling: a box cannot carry the pitched roof drawn under its top —
  // a body stood 1.7 m over the roof — and the rear one was reached from behind; they come back with a collider that fits
  // their roof): the `palace-crown` solids are filtered out; the towers, terrace, strip wall and rear wing stay
  if (!PALACE_CROWNS) level.solids = level.solids.filter((q) => q.tag !== 'palace-crown');
  (level as Level & { preview?: boolean }).preview = true;
  if (parts) JOURNEY_PARTS.set(level, parts);
  // A CATCH BEHIND THE SPAWN's GATE LINE (the lead, with the terrain coder's spawn valley): the low floor behind the gate
  // and its palisade, x 46 … 86, z −460 … −436.5, from under the floor (the river's bed −0.2) to y 20. Nothing reachable
  // gets behind the gate line (the movement coder: 0 / 60 from every start), but a body that ever did would walk to the
  // level's south edge alive; this returns him to the spawn's ground. The spawn side cannot touch it: every spawn-side
  // solid ends at z ≥ −435.5 (the gatehouse roof's back edge; the palisade −434.3, the grate −434.2), 1 m in front of it,
  // and stands to 21.5 … 22.1, above its top. Appended last: no zone id on main moves.
  level.zones.push({ id: Math.max(0, ...level.zones.map((z) => z.id)) + 1, kind: 'killVolume', box: box3(46, -3, -460, 86, 20, -436.5), tag: 'behind the spawn gate' });
  // INNER GATE 2 (the Shogun's fortress, Variant B: the world coder's piece): once the fortress structure rides leg 4's `late`,
  // his court's west wall gets its 3 m gap in place (its id kept; its south piece joins the fortress's solids)
  if (P) splitInnerGate2(level, fortressStructure(P.legs.find((s) => s.leg === 4)));
  // THE GORGE's RUN-ROCKS, their OUTER sides widened 1.5 m (the lead's crease ruling; the journey coder's say-so): the outer
  // faces stood proud of the 75–80° gorge walls they are built into — a V along their whole length that held a dropped body
  // in the air and a player mashing jump (main too). 1.5 m out the ground is the flat cliff top (63–65, at or over the rocks'
  // 63); at the south ends, where they stand in the gorge, flat floor (46 / 51 … 54) a body walks off. Done HERE, after the
  // legs are applied (leg 3 builds them on the terrain's `slotFaces()` boxes exactly, so they still replace its stand-ins),
  // IN PLACE — the same solids, their ids kept, nothing appended; the runnable inner faces, the tops and the ends unchanged.
  {
    const g = (P?.legs.find((s) => s.leg === 3)?.checks as { gorge?: { west: Box3; east: Box3 } } | undefined)?.gorge;
    if (g) { g.west.min.x -= GORGE_OUTER; g.east.max.x += GORGE_OUTER; }
  }
  // THE HOLLOW RONIN's GATEHOUSE ROOF: a slide-off coping, so nobody stands on it (`roninRoof.ts`). Before the legs' late pieces,
  // which stay the last solids of all; its stones take ids nobody uses, so no id moves
  copeRoninRoof(level);
  // (the ledge outside the Hollow Ronin's fort, closed: the terrain coder's; its stones take unused ids, before the late pieces)
  closeRoninLedge(level);
  // A LEG's LATE STRUCTURES (`LegStructures.late`, the journey coder's cemetery): applied LAST — after every solid, zone,
  // decor and spawn this assembly adds (its late solids, the spawn catch above) — so nothing on main renumbers
  if (P) for (const s of P.legs) for (const a of s.late ?? []) { const ids = idsAbove(level); applyLeg(level, a.structures, { ...ids, ninja: Math.max(a.ninja, ids.ninja), group: a.group }); }
  // THE WALLED VILLAGE's road, and what it takes away (summerRoad.ts; off by default: nothing runs)
  if (SUMMER_TOWN_ON.on) townRoad(level, P?.legs.find((s) => s.leg === 2));
  if (P) removeLesson(level, P.legs); // (leg 3's lesson taken off after them, its dip filled: no other record moves, its ids stay unused. South of every cut)
  // (the sakura maze's last step: the old road, the Fort shrine and the toll bridge's gate, before the stretch: it is built with everything else)
  if (SAKURA_MAZE_ON.on) finishSakuraMaze(level);
  // THE STRETCH (the user's + 100 m; the terrain coder's `stretch.ts`): the finished level, moved north of three cuts
  stretchJourney(level, P ?? undefined);
  // (the arenas' side records and the walked chain moved with it, by their own block: Sol on #481)
  const moved = STRETCH_OF.get(level);
  if (moved) {
    moveArenas(level, (z) => dzOf(moved.cuts, z));
    moveChain(level, (z) => dzOf(moved.cuts, z));
  }
  // THE POST-STRETCH PHASE (the lead's ruling 1a): whatever lives IN a strip or straddles a cut is placed here, in the NEW
  // coordinates, on the stretched ground — each leg's `postStretch` jobs, in leg order (the journey coder's and the world
  // coder's to fill; `jz` maps their old numbers). LAST.
  if (P) for (const s of P.legs) for (const job of (s as LegStructures & { postStretch?: PostStretchJob[] }).postStretch ?? []) job(level, P, STRETCH_OF.get(level));
  clearCrowns(level); // (no cane inside a cherry's crown: after the post-stretch jobs, which plant too)
  // THE RUN FACE AT THE LEAP past the summer village, 1.5 m taller (`journey/leg2.ts`): one box's top, after everything that plants or clears
  raiseLeapFace(level, P?.legs.find((s) => s.leg === 2));
  // (the King's wall's last piece, at the river: after every other solid, before what only the moat adds)
  if (SAKURA_MAZE_ON.on) closeKingWall(level);
  // (and the ledges up the outside of its watchtower, with numbers of their own below nought too)
  if (SAKURA_MAZE_ON.on) addWatchBeams(level);
  // THE CULVERT's TWO STONE FRONTS at the road over the Bandit King's moat, only where the moat is dug (`moatFronts.ts`). After everything else that takes free
  // ids, so with the moat no other piece gets another number
  addMoatFronts(level);
  // THE WAYSTATION VILLAGE (`journey/waystationVillage.ts`): after every id is given and every wood planted, so no solid that stays changes its number or its box
  addWaystationVillage(level, P?.legs ?? []);
  // THE SUMMER VILLAGE's WAY OUT, barred until the village is cleared: one record more in `barredGates`, nothing else
  if (SUMMER_TOWN_ON.on) villageExit(level);
  // THE BROOK OF THE SUMMER WOOD COMES OUT OF THE VALLEY SIDE (`riverTunnel.ts`): after everything that plants or numbers; only the lanterns' bodies come later
  openRiverTunnel(level);
  // A BODY FOR EVERY STONE LANTERN (`journey/lanternBodies.ts`): after everything that places, moves or takes one away
  addLanternBodies(level);
  // THE BRUSH BY THE THOUSAND GATES (`journey/gatesBrush.ts`): low plants on the far bank's slow ground wherever it lay bare; last, for it keeps off all that stands
  plantGatesBrush(level);
  return level;
}

/** how far each gorge run-rock's outer side is widened (m): to the flat cliff top (the crease fix above) */
export const GORGE_OUTER = 1.5;
