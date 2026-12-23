// @ts-nocheck
// PROOF ONLY, never merged: what changes when a planner stands a body where the physics does (GroundPlanner's `footing`), on the highest ground under its footprint?
//   [foot] KING    from his post, over the whole journey, every seal's leaves SHUT: each patch of cells he reaches only with it, or no longer, and whether he can come back
//   [foot] ask     the moat's places (both ways) with today's planner and with the new one
//   [foot] CENSUS  each body: places a body can stand (ground up to 50 degrees) that today's test refuses by the corners alone, the largest patches, and the nearest post
import { expect, it } from 'vitest';
import { BODY_SIZE, MAX_WALK_SLOPE_DEG } from '../../core/contract';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { BERSERKER } from '../berserker/tuning';
import { BANDIT_KING, ENEMY_WADE_DEPTH } from '../shared/tuning';
import { WANDERER } from '../wanderer/tuning';
import { BANDIT_AI } from './bandit';
import { GRID, GroundPlanner, isPartial } from './groundPath';
const say = (s) => console.log(`[foot] ${s}`), f = (n) => n.toFixed(1), C = GRID.cell, key = (i, j) => i * 100003 + j;
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];
const PLACES = { 'north W of the causeway': [-10, -115.7], 'north E': [6, -115.7], 'home stuck': [5.3, -115.8], 'round stuck': [17, -115.5], west: [-28, -128], 'NW corner': [-27, -115.5], 'pool edge': [13, -113.5], south: [0, -165], 'old pool': [14, -110], 'before his door': [-37, -104], 'at his door': [-38, -103] };
const moatSwitch = async () => { const files = import.meta.glob('../../world/banditMoat.ts'); const m = Object.values(files)[0]; return m ? ((await m()).BANDIT_MOAT_ON ?? null) : null; };
/** patches of neighbouring cells, the largest first */
function patches(cells) {
  const left = new Map(cells.map((c) => [key(c.i, c.j), c])), out = [];
  for (const c of cells) { if (!left.delete(key(c.i, c.j))) continue; const p = [c]; for (let n = 0; n < p.length; n++) for (const [a, b] of DIRS) { const k = key(p[n].i + a, p[n].j + b), q = left.get(k); if (q) { left.delete(k); p.push(q); } } out.push(p); }
  return out.sort((a, b) => b.length - a.length);
}
const box = (p) => { const r = (g) => [Math.min(...p.map(g)), Math.max(...p.map(g))], x = r((c) => c.x), y = r((c) => c.y), z = r((c) => c.z); return `x ${f(x[0])}..${f(x[1])}, z ${f(z[0])}..${f(z[1])}, height ${f(y[0])}..${f(y[1])}`; };
it('footing', async () => {
  const moat = await moatSwitch(); say(`moat in this version: ${moat ? 'yes' : 'no'}`);
  const starts = [];
  for (const on of moat ? [false, true] : [false]) {
    const was = moat?.on; if (moat) moat.on = on; let level; try { level = buildJourney(1); } finally { if (moat) moat.on = was; }
    const ph = new PhysicsWorld(level), T = level.terrain, tag = moat ? `moat ${on ? 'on' : 'off'}` : 'main', en = level.spawns.enemies, king = en.find((e) => e.boss === 'banditKing');
    ph.setDynamicSolids(level.forts.flatMap((g) => (g.seal ?? []).map((b, n) => ({ id: 900000 + g.id * 10 + n, box: b, material: 'stone', tag: 'seal', group: g.id }))));
    const I0 = Math.ceil(T.originX / C) + 1, I1 = Math.floor((T.originX + (T.cols - 1) * T.cellSize) / C) - 1, J0 = Math.ceil(T.originZ / C) + 1, J1 = Math.floor((T.originZ + (T.rows - 1) * T.cellSize) / C) - 1;
    const plan = (b, foot) => new GroundPlanner(ph, b.r, b.h, b.drop, b.wade, GRID.deckAbove, foot);
    // ---- the King: what he reaches from his post, and from where he comes back
    const K = { r: BANDIT_KING.radius, h: BANDIT_KING.height, drop: BANDIT_KING.walkMaxDrop, wade: ENEMY_WADE_DEPTH };
    const reach = (P, up) => {
      const memo = new Map(), at = (i, j) => { if (i < I0 || i > I1 || j < J0 || j > J1) return null; const k = key(i, j); let c = memo.get(k); if (!c) memo.set(k, (c = { i, j, ...P.cell(i, j) })); return c; };
      const step = (a, b, di, dj) => b.ok && P.step(a, b) && P.passable(a, b, null, 0, 0) && (!(di && dj) || (at(a.i + di, a.j)?.ok && at(a.i, a.j + dj)?.ok));
      const s = at(Math.round(king.pos.x / C), Math.round(king.pos.z / C)), seen = new Map([[key(s.i, s.j), s]]), q = [s];
      while (q.length) { const a = q.pop(); for (const [di, dj] of DIRS) { const c = at(a.i + di, a.j + dj); if (!c?.ok || seen.has(key(c.i, c.j))) continue; if (up ? step(c, a, -di, -dj) : step(a, c, di, dj)) { seen.set(key(c.i, c.j), c); q.push(c); } } }
      return seen;
    };
    const old = plan(K, false), neu = plan(K, true), oD = reach(old, false), oU = reach(old, true), nD = reach(neu, false), nU = reach(neu, true);
    say(`KING ${tag}: post (${king.pos.x}, ${king.pos.z}); reached today ${oD.size}, with it ${nD.size}; come back from: today ${oU.size}, with it ${nU.size}`);
    const seal = level.forts.find((g) => g.id === king.fortId)?.seal?.[0]; if (seal) say(`KING ${tag}: his seal x ${f(seal.min.x)}..${f(seal.max.x)}, z ${f(seal.min.z)}..${f(seal.max.z)}, SHUT here`);
    for (const [name, A, B] of [['NEW, he reaches it', nD, oD], ['LOST, he no longer reaches it', oD, nD], ['NEW, he comes back from it', nU, oU], ['LOST, he no longer comes back from it', oU, nU]]) {
      const p = patches([...A].filter(([k]) => !B.has(k)).map(([, c]) => c)); say(`KING ${tag} ${name}: ${p.reduce((n, q) => n + q.length, 0)} cells in ${p.length} patches`);
      for (const q of p.slice(0, 25)) say(`KING ${tag} ${name}: ${q.length} cells, ${box(q)}; can return from ${q.filter((c) => nU.has(key(c.i, c.j))).length}`);
    }
    { // ONLY ADDS: whatever stands today stands the same
      let same = 0, moved = 0, gone = 0, more = 0; const ex = [];
      for (let i = I0; i <= I1; i++) for (let j = J0; j <= J1; j++) { old.cell(i, j); neu.cell(i, j); /* (its first answer is unrounded, every later one is from the store) */ const a = old.cell(i, j), b = neu.cell(i, j); if (!a.ok) { if (b.ok) more++; continue; } if (!b.ok) gone++; else if (a.x === b.x && a.y === b.y && a.z === b.z) same++; else moved++; if ((!b.ok || a.y !== b.y) && ex.length < 5) ex.push(`(${f(a.x)}, ${f(a.y)}, ${f(a.z)}) > ${b.ok ? f(b.y) : 'none'}`); }
      say(`KING ${tag} ONLY ADDS: ${same} places the same, ${moved} moved, ${gone} gone, ${more} new ${ex.join(' ')}`); expect([moved, gone], 'today\'s places').toEqual([0, 0]);
      const behind = [...nD.values()].filter((c) => c.x > -60 && c.x < -10 && c.z > -100 && c.z < 0 && c.y > 11), today = [...oD.values()].filter((c) => c.x > -60 && c.x < -10 && c.z > -100 && c.z < 0 && c.y > 11);
      say(`KING ${tag} BEHIND HIS SEAL (x -60..-10, z -100..0, over 11 m): today ${today.length}, with it ${behind.length} ${behind.slice(0, 6).map((c) => `(${f(c.x)}, ${f(c.y)}, ${f(c.z)})`).join(' ')}; the farthest north he reaches: today z ${f(Math.max(...[...oD.values()].map((c) => c.z)))}, with it z ${f(Math.max(...[...nD.values()].map((c) => c.z)))}`);
    }
    for (const c of level.checkpoints.filter((q) => q.shrine)) { // no new place on a shrine's ground, nor within its quiet (24 m)
      const d = (q) => Math.hypot(q.x - c.pos.x, q.z - c.pos.z), all = [...nD.values()].filter((q) => d(q) < 60 && Math.abs(q.y - c.pos.y) < 12); if (!all.length) continue;
      const add = all.filter((q) => !oD.has(key(q.i, q.j))).sort((u, v) => d(u) - d(v)), was = all.filter((q) => oD.has(key(q.i, q.j))).sort((u, v) => d(u) - d(v));
      say(`KING ${tag} SHRINE ${c.name ?? c.id} at (${f(c.pos.x)}, ${f(c.pos.y)}, ${f(c.pos.z)}), radius ${c.radius ?? '-'}: he comes as near as ${was[0] ? f(d(was[0])) : '-'} m today; NEW places within 24 m ${add.filter((q) => d(q) < 24).length}, within 40 m ${add.filter((q) => d(q) < 40).length}, the nearest ${add[0] ? `${f(d(add[0]))} m off at (${f(add[0].x)}, ${f(add[0].y)}, ${f(add[0].z)})` : 'none'}`);
    }
    const trap = (D, U) => [...D.keys()].filter((k) => !U.has(k)).length; say(`KING ${tag}: places reached without a way back: today ${trap(oD, oU)}, with it ${trap(nD, nU)}`);
    for (const p of patches([...nD].filter(([k]) => !nU.has(k) && !(oD.has(k) && !oU.has(k))).map(([, c]) => c)).slice(0, 12)) say(`KING ${tag} TRAP only with it: ${p.length} cells, ${box(p)}`);
    // ---- the moat's places
    const top = { x: -2, y: ph.terrainHeight(-2, -112), z: -112 }, ans = (P, a, b) => { const r = P.path(a, b, 1.2); return r === null ? 'NONE' : isPartial(r) ? 'partial' : `${r.length}`; };
    const stand = (x, z) => { const h = K.r * 0.9; return Math.max(...[[0, 0], [-h, -h], [h, -h], [-h, h], [h, h]].map(([a, b]) => ph.terrainHeight(x + a, z + b))); };
    for (const [name, [x, z]] of Object.entries(PLACES)) { const him = { x, y: stand(x, z), z }, pl = { x, y: ph.terrainHeight(x, z), z }, w = ph.waterAt(x, z); say(`ask ${tag} ${name} (${x}, ${f(pl.y)}, ${z}), ${w ? (w.surfaceY - pl.y).toFixed(2) : 0} m under: to a player there ${ans(old, top, pl)} -> ${ans(neu, top, pl)} | back to the causeway ${ans(old, him, top)} -> ${ans(neu, him, top)} | home ${ans(old, him, king.pos)} -> ${ans(neu, him, king.pos)}`); }
    { // A WAY THAT BEGINS WHERE HE STANDS: his feet are up to a metre over the ground a place is measured by. Wherever the way home exists from the ground, it must from his feet
      const tell = (r) => r !== null && !isPartial(r); let two = 0, no = 0; const bad = [];
      for (const [k, c] of nD) { if (!c.foot) continue; const near = Math.hypot(c.x - king.pos.x, c.z - king.pos.z) < 60, goal = near ? king.pos : (() => { let q = c; for (let n = 0; n < 6; n++) { let best = null; for (const [di, dj] of DIRS) { const b = nD.get(key(q.i + di, q.j + dj)); if (b && neu.step(q, b) && neu.passable(q, b, null, 0, 0) && Math.hypot(b.x - c.x, b.z - c.z) > (best ? Math.hypot(best.x - c.x, best.z - c.z) : Math.hypot(q.x - c.x, q.z - c.z))) best = b; } if (!best) break; q = best; } return q; })();
        const g = tell(neu.path({ x: c.x, y: c.y, z: c.z }, goal, 1.2)), r = tell(neu.path({ x: c.x, y: stand(c.x, c.z), z: c.z }, goal, 1.2)); if (g && r) two++; else if (!g && !r) no++; else bad.push(`(${f(c.x)}, ${f(c.z)}) ground ${g} feet ${r}`); }
      say(`KING ${tag} START: new places he reaches ${two + no + bad.length}: a way from the ground and from his feet ${two}, from neither ${no}, ONLY FROM ONE ${bad.length} ${bad.slice(0, 15).join(' | ')}`); starts.push([tag, bad.length]);
    }
    // ---- the census
    if (on) continue;
    const isB = (e) => e.class === 'bandit', posts = (g) => en.filter(g);
    for (const [name, b, who] of [['red / bandit (0.40)', { r: BODY_SIZE.ninja.radius, h: BODY_SIZE.ninja.height }, (e) => isB(e) || (e.class ?? 'blade') === 'blade'], ['wanderer', { r: WANDERER.radius, h: WANDERER.height }, (e) => e.class === 'wanderer'], ['berserker', { r: BERSERKER.radius, h: BERSERKER.height }, (e) => e.class === 'berserker'], ['King (0.80)', K, (e) => e.boss === 'banditKing']]) {
      const B = { drop: BANDIT_AI.maxDrop, wade: ENEMY_WADE_DEPTH, ...b }, a = plan(B, false), c = plan(B, true), P = posts(who), gone = []; let ok = 0, off = 0;
      for (let i = I0; i <= I1; i++) for (let j = J0; j <= J1; j++) { const n = c.cell(i, j); if (!n.ok || ph.terrain.slopeDeg(n.x, n.z) > MAX_WALK_SLOPE_DEG) continue; ok++; if (!a.cell(i, j).ok) gone.push({ i, j, ...n }); else if (Math.abs(a.cell(i, j).y - n.y) > 0.4) off++; }
      const p = patches(gone), near = (q) => P.map((e) => ({ e, d: Math.min(...q.map((s) => Math.hypot(s.x - e.pos.x, s.z - e.pos.z))) })).sort((u, v) => u.d - v.d)[0];
      say(`CENSUS ${tag} ${name}: ${ok} places stand, ${gone.length} of them refused today by the corners alone, in ${p.length} patches; ${P.length} posts of his class`);
      for (const q of p.slice(0, 12)) { const n = near(q); say(`CENSUS ${tag} ${name}: ${q.length} places, ${box(q)}${n ? `; nearest post ${n.e.id} (group ${n.e.groupId}) ${f(n.d)} m off at (${f(n.e.pos.x)}, ${f(n.e.pos.y)}, ${f(n.e.pos.z)})` : ''}`); }
      const close = p.map((q) => [q, near(q)]).filter(([, n]) => n && n.d < 25).sort((u, v) => u[1].d - v[1].d); say(`CENSUS ${tag} ${name}: patches within 25 m of a post: ${close.length}; ${close.slice(0, 15).map(([q, n]) => `${q.length} at (${f(q[0].x)}, ${f(q[0].z)}), ${f(n.d)} m from ${n.e.id}`).join(' | ')}`);
    }
  }
  expect(starts.filter(([, n]) => n > 0), 'a way that exists from the ground but not from his feet').toEqual([]);
}, 3_600_000);
