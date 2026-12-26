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
//      ring and its finial; the bell's dome) — never by tag or material, and never a flat deck, walk or perch. The hearts'
//      wells alone go by tag and exact size: `journey/heartWell.test.ts` holds each to its clearing.
import type { Level, Solid } from '../core/contract';
import type { Vec3 } from '../core/math';
import { box3 } from '../core/math';
import type { PhysicsWorld } from '../core/physics';
import { isGateCap, isStripBehindTower, isTowerCap } from './fortressCap';
import { HEART_WELL } from './journey/heartWell';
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
  // (six, or five with the temple's court built: there the lowest is a balcony's floor. Counted from the top, so each entry stays the same roof)
  is: (s: Solid, level: Level) => { const R = pagodaRoofs(level); return (R.length === 6 || R.length === 5) && R[R.length - 6 + k] === s; },
});

/** one of a heart's well's two pieces: its tag, round, and exactly its radius and height (within 2 mm) */
const wellPiece = (tag: string, r: number, h: number) => ({ tag: t, shape, box: { min: a, max: b } }: Solid): boolean =>
  t === tag && shape === 'cylinder' && [b.x - a.x - 2 * r, b.z - a.z - 2 * r, b.y - a.y - h].every((d) => Math.abs(d) <= 0.002);

/** `returns`: a top so wide, or with only a return zone beside it, that the game itself takes him off part of it: put back unhurt on his last
 *  safe ground (the lead, a08bcac0). It needs no clear way off from every point (`capExitProblems`). */
export const SLIDE_TOP_ALLOWLIST: { name: string; why: string; is: (s: Solid, level: Level) => boolean; returns?: true }[] = [
  pagodaRoof(1, "the pagoda's roof 2"),
  pagodaRoof(2, "the pagoda's roof 3"),
  pagodaRoof(3, "the pagoda's roof 4"),
  pagodaRoof(4, "the pagoda's roof 5"),
  pagodaRoof(5, "the pagoda's finial"),
  {
    name: "the Shogun's hall's roof",
    why: 'the pitched roof of the last hall, drawn as a sloping roof: a perch over the forecourt nobody may rest on (the lead, a08bcac0)',
    is: (s) => s.tag === 'temple-hall' && s.material === 'roof' && s.box.min.x === -19 && s.box.max.x === 19 && s.box.min.z === 935 && s.box.max.z === 961,
    returns: true,
  },
  {
    name: "the corner fill beside the Shogun's hall",
    why: 'the solid block that closes the strip west of the hall: 3 m wide, level with the hall wall, the same perch (the lead, a08bcac0)',
    is: (s) => s.tag === 'temple-wall' && s.box.min.x === -22 && s.box.max.x === -19 && s.box.min.z === 934.4 && s.box.max.z === 966,
    returns: true,
  },
  {
    name: "gate 1's lintel",
    why: "the last 0.3 m of the lintel over the palace's first gate, 2.8 m deep from wall end to wall end: 8.5 m over anything he can stand on before it, no place to stand (the lead, f45be53b)",
    // (by its place, not its height: with the new valley the whole fortress stands 12 m higher)
    is: (s) => s.tag === 'court-coping' && s.box.min.z === 787.8 && s.box.max.z === 790.6 && s.box.min.x > 24 && s.box.max.x < 32,
  },
  {
    name: "the outer wall's towers",
    why: 'the 3.5 × 2.5 m of each tower that stands before the wall, level with it; from its middle the nearest way off is up to 2.25 m away, the game looks 2 m (the lead, 93e6c37e: until rn/movement-wide-tops is in)',
    is: (s) => isTowerCap(s),
    returns: true,
  },
  {
    name: "the outer wall's front strips, where a tower stands before them",
    why: 'the same places: the tower before him, the other strip behind him (the lead, 93e6c37e: until rn/movement-wide-tops is in)',
    is: (s, level) => isStripBehindTower(s, level),
    returns: true,
  },
  {
    name: "the outer wall's main gatehouse",
    why: 'its posts and lintel, 3.4 m deep, in two strips of 1.7 m level with the wall (the lead, 86ee67ca)',
    is: (s) => isGateCap(s),
  },
  {
    name: "the forecourt bell's dome",
    why: 'a toppled bronze bell: a round dome 2.4 m across, never flat footing (the lead\'s sheet, last-watch draft 2)',
    // the palace's bell record, by its own tag, shape and spot (FORECOURT.bell, (−15, 919)) — not a generic tag
    is: (s) => s.tag === 'forecourt-bell-dome' && s.shape === 'cylinder' && Math.abs((s.box.min.x + s.box.max.x) / 2 + 15) < 1e-6 && Math.abs((s.box.min.z + s.box.max.z) / 2 - 919) < 1e-6,
  },
  // THE SAKURA MAZE'S TWO GATES (`SAKURA_MAZE.toll`, `.water`), one entry each. `pieces`: x0, z0, x1, z1, y0, y1, within 1 mm. TESTED: one
  // `king-wall` solid has its foot on this very top, runs over the piece's whole length (`along`: it is built longer than the piece, not to its
  // full height) and leaves at most 0.75 m of the top free on either side. Without it the piece is a wide flat top like any other
  ...[
    {
      name: "the sakura maze's toll gate", tag: 'sakura-toll-wall', along: 'z' as const,
      pieces: [[30.5, -149.5, 33.5, -146.8, 3, 12.4], [30.5, -143.2, 33.5, -140.5, 3, 12.4], [30.5, -146.8, 33.5, -143.2, 10.5, 12.4]],
      why: "its two jambs and the piece over its arch, 3 m thick: the King's wall, 1.5 m thick, stands along the middle, so nobody has more than 0.75 m to an edge (World Construction, 2ba1468a)",
    },
    {
      name: "the sakura maze's water gate", tag: 'sakura-water-wall', along: 'x' as const,
      pieces: [[26.75, -171, 32.25, -168, 6.4, 8.25]],
      why: "the piece over its arch, 3 m thick: the King's wall, 1.5 m thick, stands along the middle, so nobody has more than 0.75 m to an edge (World Construction, 2ba1468a)",
    },
  ].map(({ name, why, tag, along, pieces }) => ({
    name,
    why,
    is: (s: Solid, level: Level) => {
      const { min, max } = s.box, across = along === 'x' ? 'z' : 'x', mm = 1e-3;
      if (s.tag !== tag || !pieces.some((p) => [min.x, min.z, max.x, max.z, min.y, max.y].every((v, i) => Math.abs(v - p[i]) <= mm))) return false;
      return level.solids.some(({ tag: t, box: w }) => t === 'king-wall' && Math.abs(w.min.y - max.y) <= mm && w.min[along] <= min[along] + mm && w.max[along] >= max[along] - mm && w.min[across] - min[across] <= 0.75 + mm && max[across] - w.max[across] <= 0.75 + mm);
    },
  })),
  {
    name: "the temple garden's spring door cherries (1.60 m) and summer tower tree (1.80 m)",
    why: 'round hero tree trunks in the Garden of the Four Seasons; from any point on their round top it is <= 0.90 m to the edge (proven by gardenParts.test.ts)',
    is: (s) => s.shape === 'cylinder' && s.slideTop === true && ((s.tag === 'spring-door-tree' && Math.abs(s.box.max.x - s.box.min.x - 1.6) < 0.02) || (s.tag === 'summer-tower-tree' && Math.abs(s.box.max.x - s.box.min.x - 1.8) < 0.02)),
  },
  {
    name: "the giant cherry's trunk in the campfire's clearing",
    why: 'the user wants a very large tree at every heart battle; solid to y 12 (the shelf behind: World Terrain); from its middle he is clear of the top after 1.6 to 1.8 m, inside the 2 m the game looks (World Construction, dc8df53e)',
    is: (s) => s.tag === 'trunk' && s.shape === 'cylinder' && [s.box.min.x + 54.35, s.box.max.x + 51.65, s.box.min.z + 135.35, s.box.max.z + 132.65, s.box.max.y - 12].every((d) => Math.abs(d) < 1e-3),
  },
  {
    name: "the round boulder by the bandit lieutenant's camp, seed 1",
    why: "main's own stone, 1.71 m across; the sakura maze makes its top shed him, so that nobody throws at the camp from up there; a round top that size still sheds him from everywhere (World Construction, b9f21c1d). Bound to this one stone: another in such a place is reported, and looked at first",
    is: (s) => {
      const { min, max } = s.box, near = (v: number, at: number, by: number) => Math.abs(v - at) <= by;
      return s.tag === 'rock' && s.shape === 'cylinder' && s.slideTop === true && s.climbable === false
        && near((min.x + max.x) / 2, 58.622, 0.05) && near((min.z + max.z) / 2, -156.21, 0.05) && near(max.x - min.x, 1.706, 0.01) && near(max.z - min.z, 1.707, 0.01);
    },
  },
  {
    name: "the walled village's three houses by the stone bridge: their tiled roofs",
    why: 'a sloping roof in five steps: from any place he can come down on a course it is at most 0.83 m to its own edge (summerHouses.test.ts)',
    is: (s) => s.tag === 'village-roof' && s.leg === 2 && s.group !== undefined && s.group >= 592 && s.group <= 594,
  },
  ...([['stable-barn', 'hay barn'], ['stable-long', 'long stable'], ['stable-shed', "smith's shed"]] as const).map(([tag, what]) => ({
    name: `the stables' ${what}: its roof's courses (journey/stables.ts)`,
    why: 'a stepped roof with no flat of its own: a course shows a tread of under 1 m at the sides and 0.28 m at the ends, its ridge is under 1.2 m wide',
    is: (s: Solid, level: Level) => s.tag === 'village-roof' && s.group !== undefined && level.solids.some((q) => q.tag === tag && q.group === s.group && q.leg === s.leg),
  })),
  { name: "a heart's well: its body", why: 'closed from the ground to its roof: there is no floor in it or on it', is: wellPiece(HEART_WELL.tag, HEART_WELL.body.r, HEART_WELL.body.top + HEART_WELL.body.under) },
  { name: "a heart's well: its roof", why: 'a pitched roof, drawn inside a round solid', is: wellPiece(HEART_WELL.roofTag, HEART_WELL.roof.r, HEART_WELL.roof.y1 - HEART_WELL.roof.y0) },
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

/** ZONES THAT GIVE HIM BACK, by tag: closed ground outside the palace's walls where a `deepWater` zone puts the PLAYER back, unhurt, on the
 *  last safe ground he stood on (the pocket beside the Shogun's hall, `copings.ts`; the strip behind the west walls, `hillsideReturn.ts`).
 *  A fall into one is a way off (`capExitProblems`); a fall into any other deep water, or into a kill volume, is not.
 *  FOR THE PLAYER ONLY: an enemy's own slide-off search avoids every `deepWater` zone, so a cap an enemy can get onto needs a dry side. */
export const RETURN_ZONE_TAGS: readonly string[] = ['closed pocket', 'closed hillside'];

/** EVERY AUTHORED CAP HAS A WAY OFF (the lead, after the captain's reviewer stranded an enemy on a boxed cap): from every point of a
 *  flagged top where a body stands (its footprint free over it), a body's footprint slides off it by a CLEAR sideways path — one of
 *  eight directions, the body (the player's footprint + 0.1 m a side, 1.7 m tall, just over the top) free of every solid all the way
 *  until its footprint has cleared the cap — and lands on a standable top that is no cap (terrain or a plain solid, outside a kill
 *  or deep-water zone, or inside one of RETURN_ZONE_TAGS, which gives him back), or on a LOWER cap that itself has a way off. One report per cap, naming the first point with no way off. */
export function capExitProblems(level: Level, phys: PhysicsWorld): string[] {
  const out: string[] = [];
  const caps = level.solids.filter((s) => s.slideTop === true).sort((a, b) => a.box.max.y - b.box.max.y);
  if (!caps.length) return out;
  const r = BODY.player.radius + 0.1, h = BODY.player.height;
  const ok = new Map<Solid, boolean>();
  const hazard = (x: number, y: number, z: number) => level.zones.some((zn) => (zn.kind === 'killVolume' || (zn.kind === 'deepWater' && !RETURN_ZONE_TAGS.includes(zn.tag ?? ''))) && x >= zn.box.min.x && x <= zn.box.max.x && z >= zn.box.min.z && z <= zn.box.max.z && y >= zn.box.min.y - 0.5 && y <= zn.box.max.y);
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [Math.SQRT1_2, Math.SQRT1_2], [Math.SQRT1_2, -Math.SQRT1_2], [-Math.SQRT1_2, Math.SQRT1_2], [-Math.SQRT1_2, -Math.SQRT1_2]];
  for (const c of caps) {
    const B = c.box, top = B.max.y;
    const free = (x: number, z: number) => phys.isFree(box3(x - r, top + 0.02, z - r, x + r, top + 0.02 + h, z + r));
    const nx = Math.max(1, Math.ceil((B.max.x - B.min.x) / 0.25)), nz = Math.max(1, Math.ceil((B.max.z - B.min.z) / 0.25));
    let bad: string | null = null, points = 0;
    for (let i = 0; i <= nx && !bad; i++)
      for (let j = 0; j <= nz && !bad; j++) {
        const x = B.min.x + ((B.max.x - B.min.x) * i) / nx, z = B.min.z + ((B.max.z - B.min.z) * j) / nz;
        if (!free(x, z)) continue; // (no body stands here: covered by what rests on the cap)
        points++;
        let off = false;
        for (const [dx, dz] of dirs) {
          // the distance until the footprint (half-width r − 0.1) has cleared the cap's top
          const need = (dx > 0 ? (B.max.x - x) / dx : dx < 0 ? (B.min.x - x) / dx : Infinity);
          const needZ = (dz > 0 ? (B.max.z - z) / dz : dz < 0 ? (B.min.z - z) / dz : Infinity);
          const D = Math.min(need, needZ) + (BODY.player.radius + 0.02) / Math.max(Math.abs(dx), Math.abs(dz));
          let clear = true;
          for (let t = 0.1; t <= D + 1e-9 && clear; t += 0.1) clear = free(x + dx * t, z + dz * t);
          if (!clear || !free(x + dx * D, z + dz * D)) continue;
          const lx = x + dx * D, lz = z + dz * D;
          const g = phys.groundHeight(lx, lz, top);
          if (hazard(lx, g.y, lz)) continue;
          const under = level.solids.find((q) => q !== c && q.slideTop === true && Math.abs(q.box.max.y - g.y) < 0.01 && lx + BODY.player.radius > q.box.min.x && lx - BODY.player.radius < q.box.max.x && lz + BODY.player.radius > q.box.min.z && lz - BODY.player.radius < q.box.max.z);
          if (under && !(under.box.max.y < top - 1e-6 && ok.get(under))) continue;
          off = true;
          break;
        }
        if (!off) bad = `(${x.toFixed(2)}, ${z.toFixed(2)})`;
      }
    ok.set(c, !bad);
    if (bad && !SLIDE_TOP_ALLOWLIST.some((a) => a.returns && a.is(c, level))) out.push(`solid ${c.id}${c.tag ? ` (${c.tag})` : ''}: a body on its slide-off top at ${bad} has no clear way off (${points} points tried)`);
  }
  return out;
}
