// THE ARCHER's FIELD ENDS AT ITS OWN GROUP's GROUND (the lead's rule, written down after K2's archer killed the fighter on
// K3's terrace): from anywhere in its roaming disc (`ARCHER_AI.postRadius`, on its post's surface), no archer on the journey
// sees another group's ground within its range — another group's declared fight square, its ambush trigger disc, or (a group
// with neither) the ground round its posts. On the finished level (`buildJourney`), seed 1 by default, seeds 1–3 in the long
// form.
import { describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../../core/physics';
import { ARCHER } from '../../mechanics/shared/tuning';
import { buildJourney, JOURNEY_PARTS } from '../ascent/journey';
import { longForm } from './mode';

const SEEDS = longForm() ? [1, 2, 3] : [1];
const POST_RADIUS = 2.5; // ARCHER_AI.postRadius: a posted lookout's roaming disc
const RANGE: number = ARCHER.maxRange;

/** NAMED EXCEPTIONS — EXEMPT BY NAME (the Mechanics Lead's ruling): the Bandit King's rampart archers 113 / 114 / 115 (group 2)
 *  over group 91's posts in his fort — alive and shooting in the King's measured 120 fights (58 wins): 11 arrows released, 4 of
 *  563 pips lost (0.7 %), 1 of 62 deaths with an arrow last, 0 arrow hits within 0.25 s of the King's or a henchman's (the
 *  fort-archer rule holds their draw while the player is within 8 m of the King on his level). Pinned per seed at today's seen
 *  points (summed over that group's ground) so none can get worse. */
const EXEMPT: Record<string, Record<number, number>> = {
  '113→91': { 1: 91, 2: 91, 3: 91 },
  '114→91': { 1: 57, 2: 57, 3: 57 },
  '115→91': { 1: 192, 2: 192, 3: 192 },
  // (seed 3 only: rampart archer 114 sees one point of group 13's posts — bandits 119 / 120 — exempt by name with the others)
  '114→13': { 1: 0, 2: 0, 3: 1 },
};
/** NAMED PENDING EXCEPTIONS — PENDING THE MECHANICS LEAD's RULING (exempt by name or regrouped; not this branch's to fix), each
 *  pinned per seed at today's seen points: group 4's terrace archers 124 / 125 over group 3's bandits 121–123 (awaiting the
 *  enemies coder's row on groups 3 + 4 as one encounter). */
const PENDING: Record<string, Record<number, number>> = {
  '124→3': { 1: 91, 2: 91, 3: 91 },
  '125→3': { 1: 84, 2: 84, 3: 84 },
};

describe('every archer on the journey: its field ends at its own group\'s ground', () => {
  for (const seed of SEEDS) {
    it(`seed ${seed}: no archer sees another group's fight square, trigger disc or posts within ${RANGE} m, from anywhere in its disc`, () => {
      const L = buildJourney(seed);
      const ph = new PhysicsWorld(L);
      const g = (x: number, z: number) => ph.groundHeight(x, z).y;
      const P = JOURNEY_PARTS.get(L);
      // each group's ground, sampled every metre
      const grounds = new Map<number, { name: string; pts: { x: number; z: number }[] }[]>();
      const add = (gid: number, name: string, pts: { x: number; z: number }[]) => grounds.set(gid, [...(grounds.get(gid) ?? []), { name, pts }]);
      const square = (cx: number, cz: number, h: number) => { const p: { x: number; z: number }[] = []; for (let dx = -h; dx <= h; dx += 1) for (let dz = -h; dz <= h; dz += 1) p.push({ x: cx + dx, z: cz + dz }); return p; };
      for (const s of P?.legs ?? []) for (const f of s.checks.fights) { const gid = s.applied?.groups[f.key]; if (gid !== undefined) add(gid, `leg ${s.leg} ${f.key}'s fight square`, square(f.x, f.z, 6)); }
      for (const e of L.spawns.enemies) if (e.ambush && !(grounds.get(e.groupId) ?? []).some((q) => q.name.endsWith('trigger'))) { const t = e.ambush; const pts: { x: number; z: number }[] = []; for (let a = 0; a < 16; a++) for (const r of [0, t.radius / 2, t.radius]) pts.push({ x: t.at.x + Math.cos((a * Math.PI) / 8) * r, z: t.at.z + Math.sin((a * Math.PI) / 8) * r }); add(e.groupId, `group ${e.groupId}'s trigger`, pts); }
      for (const e of L.spawns.enemies) if (!grounds.has(e.groupId) || (grounds.get(e.groupId) ?? []).every((q) => q.name.startsWith('posts'))) add(e.groupId, `posts of group ${e.groupId}`, square(e.pos.x, e.pos.z, 3));
      const out: string[] = [];
      const pairs = new Map<string, number>(); // `archer→group`: points of that group's ground the archer sees
      for (const A of L.spawns.enemies.filter((e) => (e as { class?: string }).class === 'archer')) {
        const disc: { x: number; y: number; z: number }[] = [];
        for (let dx = -POST_RADIUS; dx <= POST_RADIUS; dx += 1.25) for (let dz = -POST_RADIUS; dz <= POST_RADIUS; dz += 1.25) {
          if (dx * dx + dz * dz > POST_RADIUS * POST_RADIUS) continue;
          const y = ph.groundHeight(A.pos.x + dx, A.pos.z + dz, A.pos.y + 0.5).y;
          if (Math.abs(y - A.pos.y) <= 0.2) disc.push({ x: A.pos.x + dx, y: y + 1.5, z: A.pos.z + dz });
        }
        for (const [gid, list] of grounds) {
          if (gid === A.groupId) continue;
          for (const G of list) {
            const near = G.pts.filter((p) => Math.hypot(p.x - A.pos.x, p.z - A.pos.z) <= RANGE);
            if (!near.length) continue;
            const seen = near.filter((p) => disc.some((d) => Math.hypot(p.x - d.x, p.z - d.z) <= RANGE && ph.lineOfSight(d, { x: p.x, y: g(p.x, p.z) + 1.2, z: p.z }))).length;
            if (seen) pairs.set(`${A.id}→${gid}`, (pairs.get(`${A.id}→${gid}`) ?? 0) + seen);
          }
        }
      }
      for (const [k, n] of pairs) {
        const cap = (EXEMPT[k] ?? PENDING[k])?.[seed];
        if (cap === undefined) out.push(`archer ${k.replace('→', ' sees group ')}'s ground: ${n} points within ${RANGE} m`);
        else if (n > cap) out.push(`archer ${k.replace('→', ' sees group ')}'s ground: ${n} points, over its pin ${cap}`);
      }
      console.log(`ARCHER FIELDS seed ${seed} pairs: ${[...pairs].map(([k, n]) => `${k} ${n}`).join(', ') || 'none'}`);
      console.log(`ARCHER FIELDS seed ${seed}: ${L.spawns.enemies.filter((e) => (e as { class?: string }).class === 'archer').length} archers; ${out.length} sightings of another group's ground${out.length ? '\n  ' + out.join('\n  ') : ''}`);
      expect(out).toEqual([]);
    });
  }
});
