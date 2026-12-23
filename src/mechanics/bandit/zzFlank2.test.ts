// @ts-nocheck
// PROOF ONLY, never to be merged: the Mechanics Lead's two figures about the watch at the foot of the King's stairs (119, 120), after zzFlank: from 20 different lures, how
// often do they get to (-14, -84) under the rock's east flank, and is one of them within reach of BOTH air strokes a player has in one airtime? Journey, seed 1.
// The airtime is laid out by the numbers in tuning.ts, not played by the real player: up to 1.9 m, a stroke that lands (his upward speed 6.5 m/s, half the gravity for 0.25 s, then
// all of it), and back at 1.9 m 0.6 s later for the second. He holds his place meanwhile (a player who steers after the man reaches him more easily). The strokes are really
// delivered (10 damage, push 4.5), so the first one shoves the man as in the game.
import { it } from 'vitest';
import { distXZ, Rng } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { deliverHit, makeHit } from '../shared/damage';
import { COMBAT } from '../shared/tuning';
import { at, setupReal } from './testkit';
const f1 = (n) => n.toFixed(1), W = (p) => `(${f1(p.x)}, ${f1(p.y)}, ${f1(p.z)})`, GOAL = [-14, -84];
const A = COMBAT.airSwipe;
const WAYS = [[[-14, -110], [-8, -106], [-7, -100], [-7, -92], [-10, -86], GOAL], [[-14, -110], [-12, -104], [-12, -98], [-12, -92], [-12, -87], GOAL]];
/** feet above the ground, s after leaving it */
const height = (t) => (t < 0.25 ? (1.9 * t) / 0.25 : ((u) => (u < 0.25 ? 1.9 + 6.5 * u - 8 * u * u : 3.025 + 2.5 * (u - 0.25) - 16 * (u - 0.25) ** 2))((t - 0.25) % 0.602));
it('20 lures, 3 airtimes each', () => {
  const base = buildJourney(1), men = base.spawns.enemies.filter((e) => e.id === 119 || e.id === 120), lv = { ...base, spawns: { ...base.spawns, enemies: [] } };
  let there = 0, both = 0, one = 0, jumps = 0, top = -99; const shoved = [];
  for (let n = 0; n < 20; n++) {
    const rng = new Rng(4001 + 97 * n), way = WAYS[n % 2].map(([x, z], i, a) => (i && i < a.length - 1 ? [x + rng.range(-0.8, 0.8), z + rng.range(-0.8, 0.8)] : [x, z])), lead = rng.range(3, 5), wait = rng.range(0, 2);
    const w = setupReal(men, at(-14, 6, -110), lv, 0, { check: false, autoRespawn: false }), ph = w.sim.physics;
    const hold = (p) => { Object.assign(w.player.pos, p); Object.assign(w.player.vel, at(0, 0, 0)); w.player.health.hp = w.player.health.max; w.player.health.invuln = 5; w.step(); };
    let k = 0, [x, z] = way[0], y = ph.groundHeight(x, z, 7).y; const near = new Map();
    for (let i = 0; i < wait * 60; i++) hold(at(x, y + 0.01, z));
    for (const b of w.bandits()) b.notice(w.ctx(), { ...w.player.pos }, 'group');
    const look = () => { for (const b of w.bandits()) if (b.grounded) { const d = Math.hypot(b.pos.x - GOAL[0], b.pos.z - GOAL[1]); if (!near.has(b.id) || d < near.get(b.id).d) near.set(b.id, { d, p: { ...b.pos } }); } };
    for (let i = 0; i < 60 * 60 && k < way.length; i++) {
      if (Math.min(...w.bandits().map((b) => distXZ(b.pos, { x, z }))) < lead) {
        const [gx, gz] = way[k], l = Math.hypot(gx - x, gz - z), v = Math.min(l, 6 / 60);
        if (l < 0.05) k++; else { x += ((gx - x) / l) * v; z += ((gz - z) / l) * v; y = ph.groundHeight(x, z, y + 3).y; }
      }
      hold(at(x, y + 0.01, z)); look();
    }
    const arrived = k >= way.length, said = [];
    if (arrived) for (let j = 0; j < 3; j++) {
      // (he stands there for 2 s and is fought; then he leaves the ground 0.6 m out from the rock, where a man can be under him)
      for (let i = 0; i < 120; i++) { hold(at(GOAL[0], y + 0.01, GOAL[1])); look(); }
      for (const b of w.bandits()) b.health.hp = b.health.max;
      const px = GOAL[0] + 0.4, gy = ph.groundHeight(px, GOAL[1], y + 1).y; jumps++;
      const reach = (b, feet) => b.alive() && Math.hypot(b.pos.x - px, b.pos.z - GOAL[1]) - 0.35 <= A.radius && Math.abs(b.pos.y + 0.85 - (feet + 0.9)) <= A.halfHeight + 0.85;
      let first = null, from = null, second = false;
      for (let i = 0; i <= Math.round((0.25 + 0.602) * 60); i++) {
        const feet = gy + height(i / 60); hold(at(px, feet, GOAL[1]));
        if (i === 15) { first = w.bandits().filter((b) => reach(b, feet)).sort((a, b) => distXZ(a.pos, w.player.pos) - distXZ(b.pos, w.player.pos))[0] ?? null; if (first) { from = { ...first.pos }; const r = deliverHit(w.ctx(), first, makeHit(w.player, first, { kind: 'swipe', damage: A.damage, knockback: A.knockback, poiseDamage: A.poise })); if (!r.applied) first = null; else top = Math.max(top, first.pos.y); } }
      }
      const feet = gy + 1.9, hits = w.bandits().filter((b) => reach(b, feet)); second = !!first && hits.length > 0;
      if (first) { one++; shoved.push(distXZ(first.pos, from)); }
      if (second) both++;
      said.push(first ? `1st on ${first.id} at ${W(from)}, shoved ${f1(distXZ(first.pos, from))} m; 2nd ${second ? `reaches ${hits.map((b) => b.id).join(' ')}` : 'reaches nobody'}` : 'nobody under him');
    }
    const got = [...near].filter(([, q]) => q.d <= 2.5); if (got.length) there++;
    console.log(`[flank2] ${n + 1}: ${arrived ? 'the player got there' : `he stopped at ${W({ x, y, z })}`}, nearest ${[...near].map(([i, q]) => `${i} ${f1(q.d)} m ${W(q.p)}`).join(', ')} | ${said.join(' | ')}`);
  }
  shoved.sort((a, b) => a - b);
  console.log(`[flank2] SUM: a man within 2.5 m of (-14, -84) in ${there} of 20 lures | ${jumps} airtimes: the first stroke lands in ${one}, both can in ${both} | the first shoves him ${f1(shoved[0] ?? 0)} to ${f1(shoved.at(-1) ?? 0)} m, median ${f1(shoved[shoved.length >> 1] ?? 0)} | highest feet struck ${f1(top)}`);
}, 0);
