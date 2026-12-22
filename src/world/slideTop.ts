// THE SLIDE-OFF FLAG's LEVEL RULES (`Solid.slideTop`, contract #470): what `validateLevel` checks for it.
//  (1) NO AUTHORED ANCHOR ON A CAP: the player start, every checkpoint (shrine resume points and plain hazard-return anchors),
//      every debug start, every enemy's spawn post (an ambush's `pos` is its cover anchor, its hide) and patrol point, and every
//      fort's shrine-bell spot. "On a cap": any part of the body's footprint square (the player's radius; each spawn's own
//      body radius) overlaps a flagged solid's top rectangle (a cylinder's top disc) by area, with the feet resting on that top or
//      up to 5 cm above it — decided from the geometry, not sample points. One report per offending anchor, naming it and the
//      solid. A footprint clear of the cap (by any margin) or feet under it (beneath an eave) pass.
//  (2) THE FENCE: a flagged cap's shorter plan dimension (a box's shorter full X/Z extent; a cylinder's diameter) is at most
//      1.5 m — a pier, a thin wall's or screen's top, a post, an eave strip. A wider flagged cap is allowed only by an explicit
//      entry in SLIDE_TOP_ALLOWLIST, keyed by AUTHORED PIECE IDENTITY (a non-flat roof or dome detail: the pagoda's roofs above its
//      ring and its finial; the bell's dome) — never by tag or material, and never a flat deck, walk or perch.
import type { Level, Solid } from '../core/contract';
import type { Vec3 } from '../core/math';
import { BODY } from './metrics';

/** The fence's widest flagged cap (shorter plan dimension, m). */
export const SLIDE_TOP_MAX_WIDTH = 1.5;
/** Feet up to this far over a flagged top count as standing on it (m). */
export const SLIDE_TOP_REST = 0.05;

/** Wider flagged caps allowed by AUTHORED PIECE IDENTITY. Empty until the palace's pieces exist (the pagoda's roofs 2–5 and its
 *  finial; the forecourt bell's dome): each entry names the piece, why it is not a place to stand, and how the level's own
 *  records identify that exact piece. */
export const SLIDE_TOP_ALLOWLIST: { name: string; why: string; is: (s: Solid, level: Level) => boolean }[] = [
  ...([['stable-barn', 'hay barn'], ['stable-long', 'long stable'], ['stable-shed', "smith's shed"]] as const).map(([tag, what]) => ({
    name: `the stables' ${what}: its roof's courses (journey/stables.ts)`,
    why: 'a stepped roof with no flat of its own: a course shows a tread of under 1 m at the sides and 0.28 m at the ends, its ridge is under 1.2 m wide',
    is: (s: Solid, level: Level) => s.tag === 'village-roof' && s.group !== undefined && level.solids.some((q) => q.tag === tag && q.group === s.group && q.leg === s.leg),
  })),
];

const planWidth = (s: Solid): number => Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z);

/** The flagged solid whose top a body standing at `p` (footprint half-width `r`) rests on, or null. */
export function capUnder(level: Level, p: Vec3, r: number): Solid | null {
  for (const s of level.solids) {
    if (s.slideTop !== true) continue;
    const top = s.box.max.y;
    if (p.y < top - 1e-6 || p.y > top + SLIDE_TOP_REST + 1e-9) continue;
    const fx0 = p.x - r, fx1 = p.x + r, fz0 = p.z - r, fz1 = p.z + r;
    if (s.shape === 'cylinder') {
      const cx = (s.box.min.x + s.box.max.x) / 2, cz = (s.box.min.z + s.box.max.z) / 2, rad = planWidth(s) / 2;
      const nx = Math.max(fx0, Math.min(cx, fx1)), nz = Math.max(fz0, Math.min(cz, fz1));
      if (Math.hypot(nx - cx, nz - cz) < rad - 1e-9) return s;
      continue;
    }
    const ox = Math.min(fx1, s.box.max.x) - Math.max(fx0, s.box.min.x);
    const oz = Math.min(fz1, s.box.max.z) - Math.max(fz0, s.box.min.z);
    if (ox > 1e-9 && oz > 1e-9) return s;
  }
  return null;
}

export function slideTopProblems(level: Level): string[] {
  const out: string[] = [];
  if (!level.solids.some((s) => s.slideTop === true)) return out;
  // (2) the fence
  for (const s of level.solids) {
    if (s.slideTop !== true) continue;
    const w = planWidth(s);
    if (w <= SLIDE_TOP_MAX_WIDTH + 1e-9) continue;
    const allowed = SLIDE_TOP_ALLOWLIST.find((a) => a.is(s, level));
    if (!allowed) out.push(`solid ${s.id}${s.tag ? ` (${s.tag})` : ''}: a slide-off cap ${w.toFixed(2)} m across (≤ ${SLIDE_TOP_MAX_WIDTH}, or an allowlisted roof / dome piece)`);
  }
  // (1) no authored anchor on a cap
  const check = (what: string, p: Vec3, r: number) => {
    const s = capUnder(level, p, r);
    if (s) out.push(`${what}: stands on slide-off cap solid ${s.id}${s.tag ? ` (${s.tag})` : ''} (never a spawn, respawn, resume or standing post)`);
  };
  check('player start', level.spawns.player, BODY.player.radius);
  for (const c of level.checkpoints) check(`checkpoint ${c.id}${c.shrine ? ' (shrine)' : ''}`, c.pos, BODY.player.radius);
  for (const sc of level.sections ?? []) check(`section '${sc.id}'`, sc.pos, BODY.player.radius);
  for (const e of level.spawns.enemies) {
    const r = e.kind === 'shogun' ? BODY.shogun.radius : BODY.ninja.radius;
    check(`${e.kind} ${e.id}${e.ambush ? ' (ambush hide)' : ''} post`, e.pos, r);
    e.patrol?.forEach((q, i) => check(`${e.kind} ${e.id} patrol[${i}]`, q, r));
  }
  for (const f of level.forts) if (f.shrine) check(`fort ${f.id} shrine bell`, f.shrine, BODY.player.radius);
  return out;
}
