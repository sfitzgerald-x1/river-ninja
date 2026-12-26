// THE ARCHER's FIELD ENDS AT ITS OWN GROUP's GROUND (the lead's rule, written down after K2's archer killed the fighter on
// K3's terrace): from anywhere in its roaming disc (`ARCHER_AI.postRadius`, on its post's surface), no archer on the journey
// sees another group's ground within its range — another group's declared fight square, its ambush trigger disc, or (a group
// with neither) the ground round its posts. On the finished level (`buildJourney`), seed 1 by default, seeds 1–3 in the long
// form.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import type { Box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { terrainFromFn } from '../../core/terrain';
import { ARCHER_AI, herGrounds, holdsFire, onGround, OTHER_GROUND_EXEMPT, otherGrounds } from '../../mechanics/archer/archer';
import { arena } from '../../mechanics/archer/testkit';
import { ARCHER } from '../../mechanics/shared/tuning';
import { buildJourney, JOURNEY_PARTS } from '../ascent/journey';
import { longForm } from './mode';

const SEEDS = longForm() ? [1, 2, 3] : [1];
const POST_RADIUS = 2.5; // ARCHER_AI.postRadius: a posted lookout's roaming disc
const RANGE: number = ARCHER.maxRange;
/** THE PAIRS AND COUNTS BELOW ARE THE ONES MEASURED AT 30 m: on another group's ground a point counts from this near. Beyond it her own rule
 *  refuses her there, exempt or not. Since a36d7fe8 it refuses her within it too, but for the pairs of OTHER_GROUND_EXEMPT: what is SEEN is
 *  still counted and pinned, so that no new overlap comes in unseen, and the pairs of SILENT are proved to be refused. */
const NEAR: number = ARCHER_AI.otherGround.beyond;

/** NAMED EXCEPTIONS — EXEMPT BY NAME (the Mechanics Lead's ruling): the Bandit King's rampart archers 113 / 114 / 115 (group 2)
 *  over group 91's posts in his fort — alive and shooting in the King's measured 120 fights (58 wins): 11 arrows released, 4 of
 *  563 pips lost (0.7 %), 1 of 62 deaths with an arrow last, 0 arrow hits within 0.25 s of the King's or a henchman's (the
 *  fort-archer rule holds their draw while the player is within 8 m of the King on his level). Pinned per seed at today's seen
 *  points (summed over that group's ground) so none can get worse. */
// (ONE LIST says which pairs may SHOOT there: OTHER_GROUND_EXEMPT, archer.ts; each of them has its pin here, asserted below. The others here are
// only seen: her rule refuses them as it refuses any)
const EXEMPT: Record<string, Record<number, number>> = {
  '113→91': { 1: 116, 2: 116, 3: 116 }, // (re-measured with the reviewer's range fix: RANGE + POST_RADIUS from the post)
  '114→91': { 1: 57, 2: 57, 3: 57 },
  '115→91': { 1: 192, 2: 192, 3: 192 },
  // (seed 3 only: rampart archer 114 sees one point of group 13's posts — bandits 119 / 120 — exempt by name with the others)
  '114→13': { 1: 0, 2: 0, 3: 1 },
  // THE PALACE's ARCHERS — EXEMPT BY NAME (the Mechanics Lead's ruling 8491bd51), pinned per seed. The Arrow Walk's 3012 / 3013
  // are posted to shoot into the lane's own fight (its reds are group 503): 60 fights, no death at 7 hearts and half a heart
  // lost to them on average; and each sees 3 points of the drill yard's floor (group 502's circle) over the gatehouse.
  '3012→503': { 1: 139, 2: 139, 3: 139 },
  '3013→503': { 1: 89, 2: 89, 3: 89 },
  '3012→502': { 1: 3, 2: 3, 3: 3 },
  '3013→502': { 1: 3, 2: 3, 3: 3 },
  // 3014 on the garden's pagoda is SILENT today: he stands inside the white assassins' own box (507's `leash`), where the
  // no-draw rule holds his fire. Revisit these three when the windowed archer lands.
  '3014→506': { 1: 147, 2: 147, 3: 147 },
  '3014→507': { 1: 20, 2: 20, 3: 20 },
  '3014→502': { 1: 2, 2: 2, 3: 2 },
  // (and over the hall's waiting heavy, 3020: SILENT, below)
};
/** NAMED EXCEPTIONS of a third kind — SEEN, NEVER DRAWN AT: `ARCHER_AI.noDraw` rule (2) (#423: a non-fort archer does not
 *  draw at a target on another group's ambush ground — that group's trigger ± (radius + `ambushMargin`), 3 + `ambushMargin`
 *  vertically). The lead's ruling: K2's archer 2101 stays at its own post on the storehouse ridge and sees K3's ground; the
 *  level's rule is enforced by the archer's AI there. Pinned per seed at its seen points (RANGE + POST_RADIUS), AND every
 *  sampled point of that group's trigger disc and fight square must lie INSIDE its no-draw zone (asserted below). */
const NODRAW: Record<string, Record<number, number>> = {
  '2101→232': { 1: 217, 2: 217, 3: 217 },
};
/** SILENT, NOT PINNED (a36d7fe8): the pairs she may see as much of as she likes, because EVERY sampled point of that group's ground is one her own
 *  rule refuses (holdsFire, the function she asks herself, with her own ground and box taken into account; or her no-draw zone). Asserted, whether
 *  or not she sees any of it today. `gone`: she may be missing from the level; any other must be on it.
 *  - 2051 on the left path over its two sentries, the white and the blue knight; 2509 on the maze's watchtower over the hidden white;
 *  - 115 over the maze's berserker (she is exempt over the King's group 91, not here);
 *  - 124 / 125 over the shrine alley's bandits, once pending;
 *  - 3014 over the hall's waiting heavy, 3020 (his circle seen through the open drawbridge door; ruling 832630f8). NEVER A HEAVY UNDER AN ARCHER:
 *    whatever window 3014 is given later, he must have no shot at a player fighting 3020;
 *  - the village watchtower's 2209 over two hunt groups, once pending (gone from today's map). */
const SILENT: readonly { id: number; groups: readonly number[]; gone?: true }[] = [
  { id: 2051, groups: [213, 215, 216, 217] },
  { id: 2509, groups: [344] },
  { id: 115, groups: [342] },
  { id: 124, groups: [3] },
  { id: 125, groups: [3] },
  { id: 3014, groups: [521], gone: true }, // (with the garden of the four seasons: the old pagoda and its archer are no more)
  { id: 2209, groups: [442, 445], gone: true },
];
const isSilent = (k: string) => SILENT.some((s) => s.groups.some((g) => k === `${s.id}→${g}`));
type Piece = { name: string; y?: number; leash?: Box3; pts: { x: number; z: number }[] };

/** For every archer on the level: the points of each OTHER group's ground it sees — from anywhere in its roaming disc, within
 *  RANGE of the point it shoots from (so a point up to RANGE + POST_RADIUS from its post can count: the reviewer's fix).
 *  A group's ground: its declared fight squares; EVERY distinct ambush trigger disc it carries (identical triggers counted
 *  once); or, a group with neither, the ground round its posts. Returns `archer→group` → seen points. */
function fieldPairs(L: Level, parts = JOURNEY_PARTS.get(L)): Map<string, number> & { grounds?: Map<number, Piece[]> } {
  const ph = new PhysicsWorld(L);
  const g = (x: number, z: number) => ph.groundHeight(x, z).y;
  const P = parts;
  const grounds = new Map<number, Piece[]>();
  const add = (gid: number, name: string, pts: { x: number; z: number }[], y?: number, leash?: Box3) => grounds.set(gid, [...(grounds.get(gid) ?? []), { name, pts, y, leash }]);
  const square = (cx: number, cz: number, h: number) => { const p: { x: number; z: number }[] = []; for (let dx = -h; dx <= h; dx += 1) for (let dz = -h; dz <= h; dz += 1) p.push({ x: cx + dx, z: cz + dz }); return p; };
  for (const s of P?.legs ?? []) for (const f of s.checks.fights) { const gid = s.applied?.groups[f.key]; if (gid !== undefined) add(gid, `leg ${s.leg} ${f.key}'s fight square`, square(f.x, f.z, 6)); }
  // (every DISTINCT trigger of a group — identical ones deduped, distinct ones never skipped: the reviewer's second fault)
  const seenTriggers = new Set<string>();
  for (const e of L.spawns.enemies) {
    if (!e.ambush) continue;
    const t = e.ambush;
    const key = `${e.groupId}|${t.at.x.toFixed(3)}|${t.at.z.toFixed(3)}|${t.radius.toFixed(3)}`;
    if (seenTriggers.has(key)) continue;
    seenTriggers.add(key);
    const pts: { x: number; z: number }[] = [];
    for (let a = 0; a < 16; a++) for (const r of [0, t.radius / 2, t.radius]) pts.push({ x: t.at.x + Math.cos((a * Math.PI) / 8) * r, z: t.at.z + Math.sin((a * Math.PI) / 8) * r });
    add(e.groupId, `group ${e.groupId}'s trigger at (${t.at.x.toFixed(1)}, ${t.at.z.toFixed(1)})`, pts, t.at.y, t.leash);
  }
  for (const e of L.spawns.enemies) if (!grounds.has(e.groupId) || (grounds.get(e.groupId) ?? []).every((q) => q.name.startsWith('posts'))) add(e.groupId, `posts of group ${e.groupId}`, square(e.pos.x, e.pos.z, 3), e.pos.y);
  const pairs: Map<string, number> & { grounds?: typeof grounds } = new Map<string, number>();
  pairs.grounds = grounds;
  for (const A of L.spawns.enemies.filter((e) => (e as { class?: string }).class === 'archer')) {
    const disc: { x: number; y: number; z: number }[] = [];
    for (let dx = -POST_RADIUS; dx <= POST_RADIUS; dx += 1.25) for (let dz = -POST_RADIUS; dz <= POST_RADIUS; dz += 1.25) {
      if (dx * dx + dz * dz > POST_RADIUS * POST_RADIUS) continue;
      const y = ph.groundHeight(A.pos.x + dx, A.pos.z + dz, A.pos.y + 0.5).y;
      if (Math.abs(y - A.pos.y) <= 0.2) disc.push({ x: A.pos.x + dx, y: y + 1.5, z: A.pos.z + dz });
    }
    const quiet = otherGrounds(L, A.groupId);
    for (const [gid, list] of grounds) {
      if (gid === A.groupId) continue;
      for (const G of list) {
        // (prefilter from the POST by RANGE + POST_RADIUS: the archer shoots from anywhere in its disc)
        const near = G.pts.filter((p) => Math.hypot(p.x - A.pos.x, p.z - A.pos.z) <= RANGE + POST_RADIUS);
        if (!near.length) continue;
        const reach = (p: { x: number; z: number }) => (onGround(quiet, { x: p.x, y: g(p.x, p.z), z: p.z }) ? NEAR : RANGE);
        const seen = near.filter((p) => disc.some((d) => Math.hypot(p.x - d.x, p.z - d.z) <= reach(p) && ph.lineOfSight(d, { x: p.x, y: g(p.x, p.z) + 1.2, z: p.z }))).length;
        if (seen) pairs.set(`${A.id}→${gid}`, (pairs.get(`${A.id}→${gid}`) ?? 0) + seen);
      }
    }
  }
  return pairs;
}

describe('every archer on the journey: its field ends at its own group\'s ground', () => {
  for (const seed of SEEDS) {
    // (each builds the real journey for its seed — a backstop timeout for a loaded CI shard)
    it(`seed ${seed}: no archer sees another group's fight square, trigger disc or posts within ${RANGE} m, from anywhere in its disc`, { timeout: 120_000 }, () => {
      const L = buildJourney(seed);
      const pairs = fieldPairs(L);
      const out: string[] = [];
      for (const k of OTHER_GROUND_EXEMPT) if (EXEMPT[k]?.[seed] === undefined) out.push(`${k}: she may shoot there and has no pin here`);
      for (const [k, n] of pairs) {
        if (isSilent(k)) {
          if (OTHER_GROUND_EXEMPT.has(k)) out.push(`${k}: exempt and silent at once`);
          continue; // (no pin: proved below)
        }
        const cap = (EXEMPT[k] ?? NODRAW[k])?.[seed];
        if (cap === undefined) out.push(`archer ${k.replace('→', ' sees group ')}'s ground: ${n} points within ${RANGE} m`);
        else if (n > cap) out.push(`archer ${k.replace('→', ' sees group ')}'s ground: ${n} points, over its pin ${cap}`);
      }
      // the NO-DRAW kind: every point of the other group's trigger disc and fight square inside that group's no-draw zone
      const N = ARCHER_AI.noDraw;
      const ph = new PhysicsWorld(L);
      for (const k of Object.keys(NODRAW)) {
        const gid = Number(k.split('→')[1]);
        const trigs = L.spawns.enemies.filter((e) => e.groupId === gid && e.ambush).map((e) => e.ambush!);
        expect(trigs.length, `group ${gid} carries a trigger`).toBeGreaterThan(0);
        let total = 0;
        for (const G of pairs.grounds!.get(gid) ?? []) {
          if (G.name.startsWith('posts')) continue;
          for (const p of G.pts) {
            total++;
            const y = ph.groundHeight(p.x, p.z).y;
            if (!trigs.some((t) => Math.hypot(p.x - t.at.x, p.z - t.at.z) <= t.radius + N.ambushMargin && Math.abs(y - t.at.y) <= 3 + N.ambushMargin))
              out.push(`${k}: ${G.name} point (${p.x.toFixed(1)}, ${y.toFixed(1)}, ${p.z.toFixed(1)}) lies OUTSIDE the no-draw zone`);
          }
        }
        console.log(`ARCHER FIELDS seed ${seed} no-draw ${k}: ${total} points of group ${gid}'s trigger disc and fight square checked against its zone`);
      }
      // the SILENT pairs: every point of the other group's ground refused by her own rule
      for (const s of SILENT) {
        const her = L.spawns.enemies.find((e) => e.id === s.id);
        if (!her) {
          if (!s.gone) out.push(`archer ${s.id} is not on the level: nothing is shown`);
          continue;
        }
        const w = arena([structuredClone(her)], { ...her.pos }, { level: L, player: 'stub' });
        const ctx = w.ctx();
        const G = herGrounds(L, her);
        for (const gid of s.groups) {
          const pieces = pairs.grounds!.get(gid) ?? [];
          if (!pieces.length) {
            if (!s.gone) out.push(`${s.id}→${gid}: that group has no ground: nothing is shown`);
            continue;
          }
          let held = 0, zone = 0, off = 0;
          for (const piece of pieces) {
            for (const p of piece.pts) {
              // (a court's trigger reaches through its walls: its fight is held to its leash, and only there is it that group's ground)
              const l = piece.leash;
              if (l && (p.x < l.min.x || p.x > l.max.x || p.z < l.min.z || p.z > l.max.z)) {
                off++;
                continue;
              }
              // (the floor that group stands on, not a roof over it)
              const q = { x: p.x, y: ph.groundHeight(p.x, p.z, piece.y === undefined ? Infinity : piece.y + 2).y, z: p.z };
              if (holdsFire(G, q)) held++;
              else if (w.archers[0].inNoDrawZone(ctx, q)) zone++;
              else out.push(`${s.id}→${gid}: ${piece.name} point (${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)}) is one she may draw at`);
            }
          }
          console.log(`ARCHER FIELDS seed ${seed} silent ${s.id}→${gid}: ${held} points held by the ground rule, ${zone} more by a no-draw zone, ${off} outside that group's leash; she sees ${pairs.get(`${s.id}→${gid}`) ?? 0}`);
          if (!(held + zone)) out.push(`${s.id}→${gid}: not one point checked`);
        }
      }
      console.log(`ARCHER FIELDS seed ${seed} pairs: ${[...pairs].map(([k, n]) => `${k} ${n}`).join(', ') || 'none'}`);
      console.log(`ARCHER FIELDS seed ${seed}: ${L.spawns.enemies.filter((e) => (e as { class?: string }).class === 'archer').length} archers; ${out.length} sightings of another group's ground${out.length ? '\n  ' + out.join('\n  ') : ''}`);
      expect(out).toEqual([]);
    });
  }
});

describe('the archer-field guard itself (the reviewer\'s two faults; the original K2 → K3 overlap)', () => {
  // a SMALL flat fixture built from scratch (no journey build, no clone — CI's 30 s budget on a loaded shard): flat ground at 0,
  // 120 m across (the checks look RANGE + POST_RADIUS ≈ 32.5 m from a post), no solid, zone, river or decor — only its enemies
  const flat = (enemies: Level['spawns']['enemies']): Level =>
    ({
      name: 'archer-field fixture',
      bounds: { min: { x: -60, y: -10, z: -60 }, max: { x: 60, y: 40, z: 160 } },
      terrain: terrainFromFn(-60, -60, 2, 61, 61, () => 0),
      solids: [],
      zones: [],
      rivers: [],
      decor: [],
      checkpoints: [],
      forts: [],
      spawns: { player: { x: 0, y: 0, z: 0 }, enemies },
    }) as unknown as Level;
  const spawn = (id: number, groupId: number, cls: string, x: number, z: number, at?: { x: number; z: number }) =>
    ({ id, groupId, kind: 'ninja', class: cls, pos: { x, y: 0, z }, yaw: 0, ...(at ? { ambush: { at: { x: at.x, y: 0, z: at.z }, radius: 4 } } : {}) }) as unknown as Level['spawns']['enemies'][number];
  const archer = (id: number, groupId: number, x: number, z: number) => spawn(id, groupId, 'archer', x, z);
  const blade = (id: number, groupId: number, x: number, z: number, at?: { x: number; z: number }) => spawn(id, groupId, 'blade', x, z, at);

  it('a point reachable only from the edge of the roaming disc is counted (every point of that ground is > NEAR, the distance that counts on it, from the post)', () => {
    // group 2's posts square spans x NEAR+1 … NEAR+7: none within NEAR of the post, its near edge within NEAR + POST_RADIUS
    const L = flat([archer(1, 1, 0, 0), blade(2, 2, NEAR + 4, 0)]);
    const pairs = fieldPairs(L);
    console.log(`ARCHER FIELDS fixture (disc edge): ${[...pairs].map(([k, n]) => `${k} ${n}`).join(', ') || 'none'}`);
    expect(pairs.get('1→2') ?? 0).toBeGreaterThan(0);
  });

  it('a group with two DISTINCT trigger discs has both checked (the first far out of range, the second in it)', () => {
    const L = flat([archer(1, 1, 0, 0), blade(3, 3, 0, 150, { x: 0, z: 120 }), blade(4, 3, 0, 151, { x: 20, z: 0 })]);
    const pairs = fieldPairs(L);
    console.log(`ARCHER FIELDS fixture (two triggers): ${[...pairs].map(([k, n]) => `${k} ${n}`).join(', ') || 'none'}`);
    expect(pairs.get('1→3') ?? 0).toBeGreaterThan(0);
  });

  // (this one builds the real seed-1 journey — a backstop timeout for a loaded CI shard; the global timeout untouched)
  it('the original overlap is caught: an archer put back on the storehouse ridge (K2) sees K3\'s ground', { timeout: 120_000 }, () => {
    const L0 = buildJourney(1);
    const L: Level = structuredClone(L0);
    const k2 = L.spawns.enemies.find((e) => e.id === 2102)!.groupId;
    const k3 = L.spawns.enemies.find((e) => e.id === 2105)!.groupId;
    L.spawns.enemies.push({ ...structuredClone(L.spawns.enemies.find((e) => e.id === 2102)!), id: 9101, class: 'archer', pos: { x: 38, y: 50, z: 390.5 }, ambush: undefined } as Level['spawns']['enemies'][number]);
    // (the clone keeps the original's structure records — its fight squares — through the original's parts)
    const n = fieldPairs(L, JOURNEY_PARTS.get(L0)).get(`9101→${k3}`) ?? 0;
    console.log(`ARCHER FIELDS mutation (2101 back on the ridge, group ${k2}): sees group ${k3}'s ground ${n} points`);
    expect(n).toBeGreaterThan(150); // (the reviewer: 213 samples — K3's fight square and its trigger)
  });
});
