// @ts-nocheck
// PROOF ONLY, never to be merged: how far the two men of the watch at the foot of the King's stairs (119, 120) follow a player along the EAST FLANK of the rock
// north of the King's road (x -16 to -6, z -104 to -80), above all to (-14, -84), and how high they stand there: a player could bounce off them. Journey, seed 1, world
// coordinates.
import { it } from 'vitest';
import { distXZ } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { at, setupReal } from './testkit';
const f1 = (n) => n.toFixed(1), W = (p) => `(${f1(p.x)}, ${f1(p.y)}, ${f1(p.z)})`;
let base = null;
const scene = (start) => {
  base ??= buildJourney(1);
  const men = base.spawns.enemies.filter((e) => e.id === 119 || e.id === 120), lv = { ...base, spawns: { ...base.spawns, enemies: [] } };
  const w = setupReal(men, start, lv, 0, { check: false, autoRespawn: false });
  const hold = (p) => { Object.assign(w.player.pos, p); Object.assign(w.player.vel, at(0, 0, 0)); w.player.health.hp = w.player.health.max; w.player.health.invuln = 5; w.step(); };
  return { w, hold, men };
};
/** the highest place each man has STOOD at, the nearest to `q` he has stood */
const watch = (q) => {
  const top = new Map(), near = new Map();
  return { top, near, look: (w, to = q) => { for (const b of w.bandits()) { if (!b.grounded) continue; const p = { ...b.pos }, d = distXZ(p, to); if (!top.has(b.id) || p.y > top.get(b.id).y) top.set(b.id, p); if (!near.has(b.id) || d < near.get(b.id).d) near.set(b.id, { d, p }); } } };
};
const said = (m) => [...m.top].map(([i, p]) => `${i} nearest ${f1(m.near.get(i).d)} m at ${W(m.near.get(i).p)}, highest ${W(p)}`).join(' | ');
it('a player who stands there', () => {
  const G = [];
  for (let z = -104; z <= -80; z += 4) for (const x of [-16, -14, -12, -10, -8, -6]) G.push([x, z]);
  for (const [x, z] of G) {
    const s = scene(at(-16, 6, -112)), y = s.w.sim.physics.groundHeight(x, z, 40).y, q = at(x, y + 0.01, z), m = watch(q);
    s.hold(q); for (const b of s.w.bandits()) b.notice(s.w.ctx(), { ...q }, 'group');
    for (let i = 0; i < 25 * 60; i++) { s.hold(q); m.look(s.w); }
    console.log(`[flank] stands ${W(q)}: ${said(m)} | swings ${s.w.events('enemyTelegraph').length}`);
  }
}, 0);
it('a slow lure: the player keeps 4 m ahead of the nearer man, along the flank to (-14, -84)', () => {
  for (const [name, way] of [['from the road, east of the rock', [[-14, -110], [-8, -106], [-7, -100], [-7, -92], [-10, -86], [-14, -84]]], ['close along the rock', [[-14, -110], [-12, -104], [-12, -98], [-12, -92], [-12, -87], [-14, -84]]]]) {
    const s = scene(at(-14, 6, -110)), ph = s.w.sim.physics; let k = 0, x = -14, z = -110, y = ph.groundHeight(-14, -110, 7).y; const goal = at(-14, 9, -84), m = watch(goal);
    s.hold(at(x, y + 0.01, z)); for (const b of s.w.bandits()) b.notice(s.w.ctx(), { ...s.w.player.pos }, 'group');
    const steep = []; let end = 0;
    for (let i = 0; i < 90 * 60; i++) {
      const near = Math.min(...s.w.bandits().map((b) => distXZ(b.pos, { x, z })));
      if (near < 4 && k < way.length) {
        const [gx, gz] = way[k], l = Math.hypot(gx - x, gz - z), v = Math.min(l, 6 / 60);
        if (l < 0.05) k++; else { x += ((gx - x) / l) * v; z += ((gz - z) / l) * v; const n = ph.groundHeight(x, z, y + 3).y; if (Math.abs(n - y) > 0.35) steep.push(`${f1(n - y)} m at (${f1(x)}, ${f1(z)})`); y = n; }
      }
      if (k >= way.length && !end) end = i / 60;
      s.hold(at(x, y + 0.01, z)); m.look(s.w);
    }
    console.log(`[flank] lure ${name}: the player ${end ? `at the end after ${f1(end)} s` : `stops at ${W({ x, y, z })}, nobody came within 4 m any more`} | ${said(m)} | steps of over 0.35 m in the player's way: ${steep.slice(0, 6).join(', ') || 'none'}`);
  }
}, 0);
it('the ground there', () => {
  const { w } = scene(at(-16, 6, -112));
  for (let z = -104; z <= -80; z += 2) console.log(`[flank] ground z ${z}, x -18 to -4: ${[-18, -16, -14, -12, -10, -8, -6, -4].map((x) => f1(w.sim.physics.groundHeight(x, z, 40).y)).join(' ')}`);
}, 0);
