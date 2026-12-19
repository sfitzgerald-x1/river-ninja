// THE JOURNEY (thin preview, step S — the lead 10:27, the captain's `?level=journey`): the assembly on the journey layout
// (`ascentJourneyDraft()`: legs 2 and 3 rebuilt as forest → village → platforming), with MY authored content south of the
// pond crossing's end (leg 1 with the King's fort, the gate stairs, the alley, the pond and its crossing — the journey
// layout keeps them exactly) and the JOURNEY CODER's leg 2 and leg 3 structures applied after the planting
// (`applyLeg`). Arenas 2–4 are not built yet (their conversion is in flight): the Empress's court stands CLOSED — walled,
// its gate shut under a gatehouse — so the road ends visibly at a closed door; nothing spawns beyond it. The level is
// marked a PREVIEW (name and `preview: true`) so the shell can label the run and keep it out of best times.
import type { Level } from '../../core/contract';
import { box3 } from '../../core/math';
import { applyLeg, idsAbove } from '../journey/apply';
import { journeyLeg2 } from '../journey/leg2';
import { journeyLeg3 } from '../journey/leg3';
import type { JourneyCtx, LegStructures } from '../journey/types';
import { journeyOf, sealBoxes } from '../relief';
import { ascentJourneyDraft, LEG2_ROAD, LEG3_ROAD } from '../relief.draft';
import { DOOR_H } from './arenaKit';
import { ascentMainLine, buildAscent } from './build';
import { chainArc } from '../shrines';
import { ASCENT } from './layout';

export const JOURNEY_NAME = 'The Journey (preview)';
/** Where my authored content stops: the pond crossing's end (−30, −15.5), where the journey coder's leg 2 begins. */
export const JOURNEY_CUT = -15;
/** The journey's structures of the last build, per leg (for the journey validators). */
export const JOURNEY_PARTS = new WeakMap<Level, { ctx: JourneyCtx; legs: LegStructures[] }>();

/** The arenas the journey builds by default (HEAD 1: the Bandit King and the Empress live); the first arena not built
 *  stands CLOSED (walled, its gate shut), and nothing spawns beyond it. */
export const JOURNEY_ARENAS: readonly string[] = ['A1', 'A2'];

/**
 * THE JOURNEY: `arenas` lists the arenas built in their journey frames besides A1 (default none: the thin preview). An
 * arena not built that the road reaches stands CLOSED (the Empress's court, while she is not built); nothing spawns past
 * the first arena not built.
 */
export function buildJourney(seed = 1, o: { arenas?: readonly string[] } = {}): Level {
  const arenas = [...new Set(['A1', ...(o.arenas ?? JOURNEY_ARENAS)])];
  const layout = ascentJourneyDraft();
  const a2 = ASCENT.stops.find((s) => s.id === 'A2')!;
  // (the Empress's entrance gate on today's layout, as her module places it: x −32 … −28 on the pad's south edge)
  const gate2 = box3(-32, a2.y, a2.pad!.z0, -28, a2.y + DOOR_H, a2.pad!.z0 + 0.5);
  // (the entrance gates on today's layout, as the arena modules place them: A2's above; the Ronin's and the Shogun's)
  const a3 = ASCENT.stops.find((s) => s.id === 'A3')!;
  const a4 = ASCENT.stops.find((s) => s.id === 'A4')!;
  const CLOSED_GATES: Record<string, ReturnType<typeof box3>> = {
    A2: gate2,
    A3: box3(39, a3.y, a3.pad!.z0, 43, a3.y + DOOR_H, a3.pad!.z0 + 0.6),
    A4: box3(-5, a4.y, a4.pad!.z0 + 29, 5, a4.y + 6, a4.pad!.z0 + 30),
  };
  let parts: { ctx: JourneyCtx; legs: LegStructures[] } | null = null;
  const level = buildAscent(seed, {
    layout,
    name: JOURNEY_NAME,
    cut: JOURNEY_CUT,
    arenas,
    // (the first arena not built stands closed: its entrance gate on TODAY's layout, moved by its frame)
    closed: (() => {
      const first = ['A2', 'A3', 'A4'].find((id) => !arenas.includes(id));
      return first ? { [first]: CLOSED_GATES[first] } : {};
    })(),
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
      lv.paths = [
        ...(lv.paths ?? []),
        ...LEG2_ROAD.filter((p) => !p.stairs || p.id !== 'spur').map((p) => ({ id: p.id, leg: 2 as const, width: p.width, surface: 'earth' as const, main: true, points: p.points.map(([x, y, z]) => ({ x, y, z })) })),
        ...LEG3_ROAD.filter((p) => !p.stairs).map((p) => ({ id: p.id, leg: 3 as const, width: p.width, surface: 'earth' as const, main: true, points: p.points.map(([x, y, z]) => ({ x, y, z })) })),
      ];
      // NOTHING SPAWNS BEYOND the closed court (the lead's condition ii): leg 3's squads wait for the Empress's arena
      const firstOff = ['A2', 'A3', 'A4'].find((id) => !arenas.includes(id));
      const beyond = firstOff ? layout.stops.find((s) => s.id === firstOff)!.pad!.z0 : Infinity;
      // (a BUILT arena's own fight — its boss, guards and posts inside its fort's box — always spawns)
      const inBuilt = (e: { pos: { x: number; z: number } }) => lv.forts.some((f) => arenas.includes(`A${f.id}`) && e.pos.x >= f.bounds.min.x - 1 && e.pos.x <= f.bounds.max.x + 1 && e.pos.z >= f.bounds.min.z - 1 && e.pos.z <= f.bounds.max.z + 1);
      lv.spawns.enemies = lv.spawns.enemies.filter((e) => e.pos.z < beyond || inBuilt(e));
      parts = { ctx, legs: [leg2, leg3] };
    },
  });
  // THE CHECKPOINTS IN ROUTE ORDER (ids 1 … n): mine (south of the cut) by their arc along my main line, then the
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
    .map(({ c }, i) => ({ ...c, id: i + 1 }));
  (level as Level & { preview?: boolean }).preview = true;
  if (parts) JOURNEY_PARTS.set(level, parts);
  return level;
}
