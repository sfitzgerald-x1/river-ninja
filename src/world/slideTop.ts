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
/** Leg 4's pagoda's roofs (its `pagoda` pieces of material 'roof'), lowest first: [0] is roof 1, the archer's ring (a floor); [1] …
 *  [4] are roofs 2–5 (the eaves at 77.9 / 83.0 / 88.1 / 93.3 on seed 1) and [5] the finial. */
export function pagodaRoofs(level: Level): Solid[] {
  return level.solids.filter((q) => q.tag === 'pagoda' && q.material === 'roof').sort((a, b) => a.box.max.y - b.box.max.y);
}
const pagodaRoof = (k: number, name: string) => ({
  name,
  why: "a pagoda's pitched roof above its archer's ring: drawn as a sloping eave, never flat footing (the user kept main's pagoda; the lead's ruling)",
  is: (s: Solid, level: Level) => pagodaRoofs(level).length === 6 && pagodaRoofs(level)[k] === s,
});

export const SLIDE_TOP_ALLOWLIST: { name: string; why: string; is: (s: Solid, level: Level) => boolean }[] = [
  pagodaRoof(1, "the pagoda's roof 2"),
  pagodaRoof(2, "the pagoda's roof 3"),
  pagodaRoof(3, "the pagoda's roof 4"),
  pagodaRoof(4, "the pagoda's roof 5"),
  pagodaRoof(5, "the pagoda's finial"),
  {
    name: "the forecourt bell's dome",
    why: 'a toppled bronze bell: a round dome 2.4 m across, never flat footing (the lead\'s sheet, last-watch draft 2)',
    // the palace's bell record, by its own tag, shape and spot (FORECOURT.bell, (−15, 919)) — not a generic tag
    is: (s) => s.tag === 'forecourt-bell-dome' && s.shape === 'cylinder' && Math.abs((s.box.min.x + s.box.max.x) / 2 + 15) < 1e-6 && Math.abs((s.box.min.z + s.box.max.z) / 2 - 919) < 1e-6,
  },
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

/** THE DRAWN RECORDS' CLAIMS (`Level.drawn`, #473): a 'roof' has no solid in its box and its lowest point stands above every
 *  reach from the standable tops and ground inside its footprint (+ the shared table's Phase lip rise 6.69 + the body 1.7); a
 *  'paving' lies within 2 cm of the ground over its whole footprint (sampled every 0.25 m). */
export const DRAWN_ROOF_RISE = 6.69 + BODY.player.height;
export function drawnProblems(level: Level, ground: (x: number, z: number) => number): string[] {
  const out: string[] = [];
  for (const d of level.drawn ?? []) {
    const B = d.box;
    if (d.kind === 'roof') {
      const inBox = level.solids.filter((s) => s.box.max.x > B.min.x + 1e-6 && s.box.min.x < B.max.x - 1e-6 && s.box.max.z > B.min.z + 1e-6 && s.box.min.z < B.max.z - 1e-6 && s.box.max.y > B.min.y + 1e-6 && s.box.min.y < B.max.y - 1e-6);
      for (const s of inBox) out.push(`drawn ${d.id} (${d.tag ?? 'roof'}): solid ${s.id}${s.tag ? ` (${s.tag})` : ''} inside the drawn roof's box`);
      let hi = -Infinity;
      for (const s of level.solids) if (s.slideTop !== true && s.tag !== 'trunk' && s.box.max.y <= B.min.y && s.box.max.x > B.min.x && s.box.min.x < B.max.x && s.box.max.z > B.min.z && s.box.min.z < B.max.z) hi = Math.max(hi, s.box.max.y);
      for (let x = B.min.x; x <= B.max.x + 1e-9; x += 0.5) for (let z = B.min.z; z <= B.max.z + 1e-9; z += 0.5) hi = Math.max(hi, ground(x, z));
      if (B.min.y < hi + DRAWN_ROOF_RISE - 1e-6) out.push(`drawn ${d.id} (${d.tag ?? 'roof'}): its lowest point ${B.min.y.toFixed(2)} is within reach (the highest top under it ${hi.toFixed(2)} + ${DRAWN_ROOF_RISE.toFixed(2)})`);
    } else {
      const mid = (B.min.y + B.max.y) / 2;
      let worst = 0;
      for (let x = B.min.x; x <= B.max.x + 1e-9; x += 0.25) for (let z = B.min.z; z <= B.max.z + 1e-9; z += 0.25) worst = Math.max(worst, Math.abs(ground(x, z) - mid));
      if (worst > 0.02 + 1e-9) out.push(`drawn ${d.id} (${d.tag ?? 'paving'}): ${worst.toFixed(3)} m off the ground it lies on (≤ 0.02)`);
    }
  }
  return out;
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
