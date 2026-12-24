// @ts-nocheck
// PROOF ONLY, never to be merged: every bandit group of the journey (the King's own is on his bench) fought where it stands, once a seed. The same file on main's planner and on the new one: every HASH has to be equal.
// Half the fights begin with the player on the highest ground round the group, half anywhere round it; `asked`: how often one of the group put a question to a planner, `ways`: answers that were a way.   [men]
import { it } from 'vitest';
import { Rng } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { decentBot, hintFor, spamBot } from '../combat/bench';
import { beforeBlow, fighterBot, GameEye, senseFor, viewOf } from '../combat/fighter';
import { GroundPlanner } from './groundPath';
import { setupReal } from './testkit';
const SEEDS = 6, SECS = 60, count = { asked: 0, ways: 0 };
const path = GroundPlanner.prototype.path;
GroundPlanner.prototype.path = function (...a) { const r = path.apply(this, a); count.asked++; if (Array.isArray(r)) count.ways++; return r; };
const hasher = () => { let h = 2166136261 >>> 0; return { add(v) { h ^= Math.round(v * 1e6) | 0; h = Math.imul(h, 16777619) >>> 0; }, all(as) { for (const a of as) { this.add(a.id); this.add(a.pos.x); this.add(a.pos.y); this.add(a.pos.z); this.add(a.yaw); this.add(a.hp?.() ?? 0); } }, get: () => h.toString(16) }; };
it('his men and the camps', () => {
  const lv = buildJourney(1), all = lv.spawns.enemies.map((e) => structuredClone(e)), king = all.find((e) => e.boss === 'banditKing');
  console.log(`[men] the King's own group ${king.groupId}: ${all.filter((e) => e.groupId === king.groupId).map((e) => `${e.id} ${e.boss ?? e.class ?? 'blade'}`).join(', ')}`);
  const groups = new Map(); for (const e of all) { if (!groups.has(e.groupId)) groups.set(e.groupId, []); groups.get(e.groupId).push(e); }
  const sum = { fights: 0, asked: 0, ways: 0, W: 0, D: 0, T: 0, lost: 0, touched: 0, errors: 0 };
  for (const [g, list] of groups) {
    if (g === king.groupId || !list.some((e) => e.class === 'bandit' || e.class === 'lieutenant')) continue;
    if (list.some((e) => e.boss || !['blade', 'bandit', 'archer', 'lieutenant', undefined].includes(e.class))) { console.log(`[men] LEFT OUT group ${g}: ${list.map((e) => `${e.id} ${e.boss ?? e.class}`).join(', ')}`); continue; }
    const cx = list.reduce((s, e) => s + e.pos.x, 0) / list.length, cz = list.reduce((s, e) => s + e.pos.z, 0) / list.length, cy = Math.max(...list.map((e) => e.pos.y)), out = [];
    for (let s = 1; s <= SEEDS; s++) {
      count.asked = count.ways = 0;
      try {
        const w = setupReal(list.map((e) => structuredClone(e)), { ...list[0].pos }, lv, 0, { activation: true, autoRespawn: false }), ph = w.sim.physics, rng = new Rng(7000 + s * 31), turn = rng.range(0, Math.PI * 2);
        const round = Array.from({ length: 16 }, (_, k) => { const a = turn + (k * Math.PI) / 8, r = 8 + (k % 2) * 4, x = cx + Math.sin(a) * r, z = cz + Math.cos(a) * r; return { x, y: ph.groundHeight(x, z, cy + 6).y + 0.02, z }; }).filter((q) => Math.abs(q.y - cy) < 6 && !ph.waterAt(q.x, q.z) && ph.isFree({ min: { x: q.x - 0.35, y: q.y + 0.5, z: q.z - 0.35 }, max: { x: q.x + 0.35, y: q.y + 1.7, z: q.z + 0.35 } }));
        if (!round.length) { console.log(`[men] group ${g} seed ${s}: no place for the player round it`); continue; }
        const from = s % 2 ? round.reduce((a, b) => (b.y > a.y ? b : a)) : round[0]; Object.assign(w.player.pos, from);
        const foes = w.sim.actors.filter((a) => a !== w.player), eye = new GameEye(ph, w.player, 0), h = hasher(), hp0 = w.player.health.hp;
        const his = fighterBot({ eye, seed: s, physics: ph, view: viewOf(foes), notice: beforeBlow(), swords: decentBot(hintFor()) }), mash = spamBot(new Rng(s)); let seen = 0, near = 0; w.step(); for (const b of foes) b.notice?.(w.ctx(), { ...w.player.pos }, 'group');
        while (w.sim.time < SECS && w.player.alive() && foes.some((a) => a.alive())) { const sense = senseFor(w.sim, w.player, foes, w.log.slice(seen)); seen = w.log.length; w.step(eye.see(s % 3 === 0 ? mash(sense) : his.decide(sense))); h.all(w.sim.actors); if (foes.some((a) => a.alive() && Math.hypot(a.pos.x - w.player.pos.x, a.pos.z - w.player.pos.z) < 3)) near++; }
        const end = !w.player.alive() ? 'D' : foes.some((a) => a.alive()) ? 'T' : 'W', lost = hp0 - Math.max(0, w.player.health.hp);
        console.log(`[men] HASH ${g}/${s} ${h.get()} | ${end} ${w.sim.time.toFixed(1)} s, lost ${lost}, asked ${count.asked}, ways ${count.ways}, ${(near / 60).toFixed(1)} s within 3 m`);
        sum.fights++; if (near > 30) sum.close = (sum.close ?? 0) + 1; sum[end]++; sum.lost += lost; sum.asked += count.asked; sum.ways += count.ways; if (count.asked) sum.touched++;
      } catch (e) { sum.errors++; console.log(`[men] HASH ${g}/${s} ERROR ${String(e?.message ?? e).slice(0, 160)}`); }
    }
    console.log(`[men] group ${g} at (${cx.toFixed(0)}, ${cy.toFixed(1)}, ${cz.toFixed(0)}): ${list.map((e) => e.class ?? 'blade').join(', ')}`);
  }
  console.log(`[men] SUM ${JSON.stringify(sum)}`);
}, 0);
