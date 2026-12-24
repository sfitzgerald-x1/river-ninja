// @ts-nocheck
// PROOF ONLY, never to be merged (the lead's row 9): the refuges on purpose. Every place 0.75 m apart inside every battle's ground and every hunt's quiet place of the journey where a player would rest on a slope: is there a
// way to him with the slope's start that was not there without it?   [sr]
import { it } from 'vitest';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { newWayAsker, wayOnFoot } from '../shared/wayOnFoot';
import { gentlePlanner, GRID, isPartial } from './groundPath';
const f = (n) => n.toFixed(1);
it('refuges', () => {
  const lv = buildJourney(1), a = new PhysicsWorld(lv), b = new PhysicsWorld(lv), p = gentlePlanner(a, 0.35, 1.7, GRID.maxRise), was = gentlePlanner(b, 0.35, 1.7, GRID.maxRise); was.restsOnSlope = () => null;
  const g = (x, z, o) => a.groundHeight(x, z, o).y, rest = (x, z) => { const o = a.terrainHeight(x, z) + 1; return { x, y: Math.max(...[[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]].map(([i, j]) => g(x + i * 0.34, z + j * 0.34, o))) + 0.01, z }; };
  const ask = (q, from, to) => Array.isArray(wayOnFoot(newWayAsker(), { path: (x, y) => { const r = q.path(x, y, 1); return isPartial(r) ? 'unproven' : (r ?? 'none'); } }, from, to, 0, GRID.maxRise + 0.1));
  const list = []; const battles = [].concat(lv.battles ?? lv.battle ?? []); for (const q of battles) for (const [k, box] of (q.ground ?? []).entries()) list.push([`battle of group ${q.groupId}`, { x0: box.min.x, x1: box.max.x, z0: box.min.z, z1: box.max.z }, () => true]);
  const hunts = [].concat(lv.hunts ?? []); for (const [k, h] of hunts.entries()) for (const c of h.quiet ?? []) { const r = c.r ?? c.radius ?? 0; if (r) list.push([`hunt ${h.groupId ?? h.id ?? k}, quiet place`, { x0: c.x - r, x1: c.x + r, z0: c.z - r, z1: c.z + r }, (x, z) => Math.hypot(x - c.x, z - c.z) <= r]); else if (c.min) list.push([`hunt ${k}, quiet box`, { x0: c.min.x, x1: c.max.x, z0: c.min.z, z1: c.max.z }, () => true]); else console.log(`[sr] a quiet place of unknown shape: ${JSON.stringify(c).slice(0, 160)}`); }
  // (the campfire's ring is not in main's level yet: its circle by the sakura coder's measures, 12 m round (-53, -134), on today's ground)
  list.push(["the campfire's circle", { x0: -65, x1: -41, z0: -146, z1: -122 }, (x, z) => Math.hypot(x + 53, z + 134) <= 12]);
  console.log(`[sr] ${battles.length} battles (${battles.map((q) => `${q.groupId}: ${(q.ground ?? []).length} boxes`).join(', ')}), ${hunts.length} hunts (${hunts.map((h, k) => `${h.groupId ?? h.id ?? k}: ${(h.quiet ?? []).length} quiet`).join(', ')}); keys with ground or quiet in the level: ${Object.keys(lv).filter((k) => /battle|hunt|quiet/i.test(k)).join(', ')}`);
  const sum = new Map();
  for (const [name, r, inside] of list) { const S = sum.get(name) ?? { places: 0, slope: 0, asked: 0, had: 0, gained: [], lost: 0 }; sum.set(name, S);
    for (let x = r.x0 + 0.4; x < r.x1; x += 0.75) for (let z = r.z0 + 0.4; z < r.z1; z += 0.75) { if (!inside(x, z) || a.waterAt(x, z)) continue; S.places++; const q = rest(x, z); if (p.restsOnSlope(q) === null) continue; S.slope++;
      for (const [dx, dz] of [[14, 3], [-3, 14], [-14, -3], [3, -14]]) { const to = rest(x + dx, z + dz), A = ask(was, q, to), B = ask(p, q, to); S.asked++; if (A) S.had++; if (!A && B) S.gained.push(`(${f(x)}, ${f(z)})`); if (A && !B) S.lost++; } } }
  for (const [name, S] of sum) console.log(`[sr] ${name}: ${S.places} places, ${S.slope} where he rests on a slope, ${S.asked} ways asked, ${S.had} there without the rule, ${S.gained.length} gained${S.gained.length ? ` at ${[...new Set(S.gained)].slice(0, 12).join(' ')}` : ''}, ${S.lost} lost`);
}, 0);
