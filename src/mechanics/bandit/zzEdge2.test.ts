// @ts-nocheck
// PROBE ONLY, never to be merged: where the King stands and waits (on the causeway north of his fort; at the bridge's east end), which rule refuses him the step his way asks for?  [eg]
import { it } from 'vitest';
import { buildJourney } from '../../world/ascent/journey';
import { KING_FORT_BRIDGE, WOOD_BRIDGES } from '../../world/journey/woodBridge';
import { BANDIT_KING } from '../shared/tuning';
import { supportedAt } from './common';
import { KING_H, KING_R } from './king';
import { setupReal } from './kingkit';
const f = (n) => n.toFixed(2);
it('edges', () => { for (const bridge of [false, true]) {
  if (bridge) WOOD_BRIDGES.push(KING_FORT_BRIDGE); const lv = buildJourney(1); if (bridge) WOOD_BRIDGES.pop();
  const spawn = lv.spawns.enemies.find((e) => e.boss === 'banditKing'), w = setupReal([{ ...spawn }], { ...spawn.pos, x: spawn.pos.x + 3 }, lv, 0, { henchmen: false, check: false }), king = w.king(), ph = w.sim.physics, ctx = w.ctx(), MD = BANDIT_KING.walkMaxDrop;
  const places = bridge ? [[29.7, 5.9, -142.3, 30, -144], [29.6, 5.9, -142.3, 30, -145.5], [29.7, 5.8, -142, 30, -144], [28.8, 5.8, -142.3, 28.5, -144]] : [[-6.75, 7.6, -116.4, -8.3, -117], [-6.75, 7.6, -116.4, -8.3, -114.8], [-6.18, 7.6, -116.4, -7.5, -117], [-6.18, 7.6, -116.4, -7.5, -115.5], [-6.78, 7.6, -116.43, -6, -115.5], [-6.75, 7.6, -116.4, -17.4, -122.6], [29.7, 5.9, -142.3, 30, -144]];
  // can the player throw at him there? every place 1 m apart south of the fort (z -156 to -168, x -30 to 20) that holds a player, a line from his hand (1.3 m) to the King's body at three heights
  if (!bridge) for (const [kx, kz] of [[-6.75, -116.4], [-6.18, -116.4]]) {
    const see = []; let all = 0; for (let X = -30; X <= 20; X++) for (let Z = -168; Z <= -156; Z++) { const g = ph.groundHeight(X, Z, 9).y; if (ph.terrainSlopeDeg?.(X, Z) > 50) continue; all++; if ([1.1, 1.7, 2.3].some((h) => ph.lineOfSight({ x: X, y: g + 1.3, z: Z }, { x: kx, y: 7.6 + h, z: kz }))) see.push(`(${X},${Z})`); }
    const own = [-163, -164, -165].map((Z) => { const g = ph.groundHeight(-8, Z, 9).y; return `z ${Z} ${[1.1, 1.7, 2.3].map((h) => (ph.lineOfSight({ x: -8, y: g + 1.3, z: Z }, { x: kx, y: 7.6 + h, z: kz }) ? 'free' : 'shut')).join('/')}`; });
    const near = []; for (let r = 6; r <= 30; r += 6) { let n = 0; for (let a = 0; a < 24; a++) { const X = kx + r * Math.sin((a * Math.PI) / 12), Z = kz + r * Math.cos((a * Math.PI) / 12), g = ph.groundHeight(X, Z, 12).y; if (ph.lineOfSight({ x: X, y: g + 1.3, z: Z }, { x: kx, y: 9.3, z: kz })) n++; } near.push(`${r} m ${n}/24`); }
    console.log(`[eg] SHOT at the King on (${kx}, ${kz}): from the south ${see.length} of ${all} places see him: ${see.slice(0, 30).join(' ') || 'NONE'} | the bench's places: ${own.join(', ')} | round him: ${near.join(', ')}`);
  }
  for (const [x, y, z, tx, tz] of places) {
    Object.assign(king.pos, { x, y, z }); const l = Math.hypot(tx - x, tz - z), d = { x: (tx - x) / l, y: 0, z: (tz - z) / l }, t = ph.terrainHeight(x, z), top = (X, Z, from) => Math.max(...[[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]].map(([i, j]) => ph.groundHeight(X + i * KING_R * 0.98, Z + j * KING_R * 0.98, from).y));
    let from = { x, y, z }; const out = [];
    for (const s of [0.1, 0.2, 0.4, 0.6, 0.8, 1.0, 1.2, 1.5]) { const X = x + d.x * s, Z = z + d.z * s, feet = supportedAt(ph, king.pos, X, Z, KING_R, KING_H, MD), step = supportedAt(ph, from, X, Z, KING_R, KING_H, MD), h = top(X, Z, from.y + 0.45); out.push(`${s}: from his feet ${feet ? 'ok' : 'NO'}, step by step ${step ? 'ok' : 'NO'}, body rests at ${f(h)} (terrain under the middle ${f(ph.terrainHeight(X, Z))})${king.stepTooDeep(ctx, X, Z) ? ' WATER' : ''}`); from = { x: X, y: h, z: Z }; }
    console.log(`[eg] ${bridge ? 'bridge' : 'main'} (${x}, ${y}, ${z}) toward (${tx}, ${tz}), ${f(l)} m: openPathOk ${king.openPathOk(ctx, d)} | terrain under his middle ${f(t)}, solid under it ${f(ph.groundHeight(x, z, y + 0.45).y)} | ${out.join(' | ')}`);
    const side = [0, 45, 90, 135, 180, 225, 270, 315].map((a) => [a, king.openPathOk(ctx, { x: Math.sin((a * Math.PI) / 180), y: 0, z: Math.cos((a * Math.PI) / 180) })]).filter((q) => q[1]).map((q) => q[0]); console.log(`[eg]    open directions (0 = +z, 90 = +x): ${side.join(' ') || 'NONE'}`);
    if (x === 29.7 && y === 5.9) console.log(`[eg]    solids near: ${lv.solids.filter((q) => q.box.max.x > x - 2.2 && q.box.min.x < x + 2 && q.box.max.z > z - 3 && q.box.min.z < z + 1.5 && q.box.max.y > y - 1.2).map((q) => `${q.id} ${q.tag ?? q.material} x ${f(q.box.min.x)}..${f(q.box.max.x)} top ${f(q.box.max.y)} z ${f(q.box.min.z)}..${f(q.box.max.z)}`).join('; ').slice(0, 900)}`);
  }
} }, 0);
