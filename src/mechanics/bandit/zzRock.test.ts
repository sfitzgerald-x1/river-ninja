// @ts-nocheck
// PROOF ONLY, never to be merged: the rock north of the Bandit King's road, cut (KING_ROCK_ON) against as it was, on the JOURNEY (the ordinary
// bench builds a level without the cut; here fortBench.ts builds the JOURNEY fort). His 120 average + 40 skilled fights, step by step; and his two men on the road.
import { expect, it } from 'vitest';
import { distXZ } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { KING_ROCK } from '../../world/kingRock';
import { fight } from './bots';
import { fortBenchLevel } from './fortBench';
import { at, setupReal } from './testkit';
// (no types in this file)
/** THE RIDGE beside the pillar: `false` = as on main since #615 (crest 20.6 / 20.2 / 19.8, the pillar's corner 23.3), `true` = as rn/terrain-king-ridge has it. The cut itself is on both times. */
const NEW = { crest: KING_ROCK.crest.map((c) => [...c]), trim: KING_ROCK.trim.map((c) => [...c]) } as { crest: [number, number, number][]; trim: [number, number, number][] };
const OLD = { crest: [[-30, -96, 20.6], [-28, -96, 20.2], [-26, -96, 19.8], [-28, -94, 18.6]], trim: [] } as typeof NEW;
const ridge = (on: boolean): void => { const r = on ? NEW : OLD; KING_ROCK.crest.splice(0, 99, ...r.crest); KING_ROCK.trim.splice(0, 99, ...r.trim); };
const side = (on, f) => { ridge(on); try { return f(); } finally { ridge(true); } };
const mix = (h, v) => Math.imul(h ^ (Math.round(v * 1e6) | 0), 16777619) >>> 0;
const hashOf = (as) => { let h = 2166136261; for (const a of as) for (const v of [a.id, a.pos.x, a.pos.y, a.pos.z, a.yaw, a.hp?.() ?? 0]) h = mix(h, v); return h; };
const POINTS = ['(-30, -98)', '(-30, -96)', '(-28, -96)', '(-26, -96)'];
let sound = false; // (no fight is played on two grounds that do not differ as they should)
it('CONTROL: the two grounds differ at the four points of the ridge and nowhere else, in the bench of his fights and on the journey', () => {
  const differ = (build, dz) => { const [a, b] = [false, true].map((on) => side(on, build)), t = a.terrain, out = []; t.heights.forEach((h, i) => { if (h !== b.terrain.heights[i]) out.push([`(${t.originX + (i % t.cols) * t.cellSize}, ${t.originZ + Math.floor(i / t.cols) * t.cellSize - dz})`, h, b.terrain.heights[i]]); }); return { out, a, b }; };
  const bench = differ(() => fortBenchLevel(), 140), world = differ(() => buildJourney(1), 0);
  for (const [n, d] of [['bench', bench], ['journey', world]]) console.log(`[rock] CONTROL ${n}: ${d.out.length} points differ: ${d.out.map(([q, x, y]) => `${q} ${x.toFixed(2)} -> ${y.toFixed(2)}`).join(', ')} | solids ${d.a.solids.length} / ${d.b.solids.length} | decor ${d.a.decor?.length} / ${d.b.decor?.length}`);
  for (const d of [bench, world]) expect(d.out.map(([q]) => q).sort()).toEqual([...POINTS].sort());
  sound = true;
}, 0);
it('fights', () => {
  if (!sound) throw new Error('the control is red: nothing is played');
  let same = 0; const diff = [];
  for (const [kind, n] of [['decent', 120], ['skilled', 40]]) for (let s = 1; s <= n; s++) {
    const [a, b] = [false, true].map((on) => side(on, () => {
      const hs = []; let left = 0, r = null, err = '';
      try { r = fight(kind, s, { camp: 'fort', maxTime: 180, onStep: (w) => { hs.push(hashOf(w.sim.actors)); left = w.player.health.hp; } }); } catch (e) { err = String(e.message).slice(0, 100); }
      return { hs, line: r ? `${r.won ? 'W' : r.died ? 'D' : 'T'} t ${r.t.toFixed(1)} lost ${r.pipsLost} left ${left} stuns ${r.wallStuns}` : `ERROR ${err}` };
    }));
    const k = a.hs.findIndex((h, i) => h !== b.hs[i]), first = k >= 0 ? k : a.hs.length === b.hs.length ? -1 : a.hs.length;
    if (first < 0 && a.line === b.line) same++; else diff.push(`${kind}/${s}`);
    console.log(`[rock] ${kind}/${s} ${a.line} (${a.hs.length} steps)${first < 0 ? ' | identical' : ` | DIFFERS from step ${first} (${(first / 60).toFixed(2)} s): with the new ridge ${b.line} (${b.hs.length} steps)`}`);
  }
  console.log(`[rock] FIGHTS identical ${same} of 160; differing: ${diff.join(' ') || 'none'}`);
}, 0);
it('his two men on the road', () => {
  if (!sound) throw new Error('the control is red: nothing is played');
  const run = (on) => side(on, () => {
    const lv = buildJourney(1); const men = lv.spawns.enemies.filter((e) => e.id === 119 || e.id === 120); lv.spawns.enemies = [];
    const out = [`men ${men.map((m) => `${m.id} (${m.pos.x}, ${m.pos.y.toFixed(2)}, ${m.pos.z})`).join(' ')}`];
    { // unaware: two minutes of standing and patrolling, the player far off
      const w = setupReal(men, at(35, 6, -145), lv, 0, { check: false, autoRespawn: false }); let h = 0;
      for (let i = 0; i < 120 * 60; i++) { w.step(); h = mix(h, hashOf(w.sim.actors.filter((a) => a !== w.player))); }
      out.push(`patrol 120 s ${h.toString(16)} ${w.bandits().map((b) => `${b.id} (${b.pos.x.toFixed(2)}, ${b.pos.z.toFixed(2)}) ${b.awareness()}`).join(' ')}`);
    }
    for (const [name, x, z] of [['road', -16, -110], ['foot of the cut', -20, -107], ['on the cut ground', -20, -102], ['its back corner', -14, -99.5], ['west corner', -27, -100]]) {
      const w = setupReal(men, at(-16, 6, -112), lv, 0, { check: false, autoRespawn: false }), y = w.sim.physics.groundHeight(x, z, 40).y, q = at(x, y + 0.01, z);
      const hold = (p) => { Object.assign(w.player.pos, p); Object.assign(w.player.vel, at(0, 0, 0)); w.player.health.hp = w.player.health.max; w.player.health.invuln = 5; w.step(); };
      hold(q); for (const b of w.bandits()) b.notice(w.ctx(), { ...q }, 'group');
      const near = new Map(); for (let i = 0; i < 20 * 60; i++) { hold(q); for (const b of w.bandits()) if (!near.has(b.id) && distXZ(b.pos, q) < 2.8 && Math.abs(b.pos.y - q.y) < 1) near.set(b.id, (i / 60).toFixed(1)); }
      const swings = w.events('enemyTelegraph').length, far = at(35, 6, -145), home = new Map();
      for (let i = 0; i < 90 * 60; i++) { hold(far); for (const b of w.bandits()) { const m = men.find((e) => e.id === b.id); const posts = [m.pos, ...(m.patrol ?? [])]; if (!home.has(b.id) && b.awareness() === 'unaware' && posts.some((p) => distXZ(b.pos, p) < 1)) home.set(b.id, (i / 60).toFixed(1)); } }
      out.push(`${name} (${x}, ${y.toFixed(1)}, ${z}): beside him ${[...near].map(([i, t]) => `${i} at ${t} s`).join(', ') || 'nobody'}, swings ${swings} | home again ${[...home].map(([i, t]) => `${i} after ${t} s`).join(', ') || 'nobody'}`);
    }
    return out;
  });
  const a = run(false), b = run(true); a.forEach((l, i) => { console.log(`[road] ridge as on main: ${l}`); console.log(`[road] new ridge:       ${b[i]}`); });
}, 0);
