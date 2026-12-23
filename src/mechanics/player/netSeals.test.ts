// @ts-nocheck
// MEASURING ONLY, NEVER MERGED.
// The Lead, 04:54: for every anchor the net can use (shrines, plain checkpoints, boss exits, the start), seeds 1 to 3, with every seal shut: is there a place within its 6 m of rings, valid for the net's own `placedSafe`, that lies across a shut seal from the anchor? (Before the net asks for sight; that would only take places away.)
import { it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { Sim } from '../../core/sim';
import { shutGates } from '../../game/shrineBarriers';
import { buildJourney } from '../../world/ascent/journey';
import { createPlayer } from './index';
import { inp } from './testkit';
const say = (s) => console.log(s), f = (v) => `(${v.x.toFixed(2)}, ${v.y.toFixed(2)}, ${v.z.toFixed(2)})`;
const crosses = (a, b, c) => { let t0 = 0, t1 = 1; for (const k of ['x', 'z']) { const d = b[k] - a[k]; if (Math.abs(d) < 1e-12) { if (a[k] <= c.min[k] || a[k] >= c.max[k]) return false; continue; } let u = (c.min[k] - a[k]) / d, v = (c.max[k] - a[k]) / d; if (u > v) [u, v] = [v, u]; t0 = Math.max(t0, u); t1 = Math.min(t1, v); if (t0 > t1) return false; } return Math.min(a.y, b.y) < c.max.y && Math.max(a.y, b.y) + 1.7 > c.min.y; };
it('seals', () => {
  console.warn = () => {};
  for (const seed of [1, 2, 3]) {
    const L = structuredClone(buildJourney(seed)); L.spawns.enemies = []; const sim = new Sim(L), ph = sim.physics, p = createPlayer({ spawn: { ...L.spawns.player }, yaw: 0 }); sim.add(p); sim.step(inp({}), FIXED_DT);
    const all = shutGates(L), byTag = {}; for (const s of [...all, ...L.solids]) if (['gate', 'ward', 'seal'].includes(s.tag)) byTag[s.tag] = (byTag[s.tag] ?? 0) + 1; ph.setDynamicSolids(all);
    const seals = [...all, ...L.solids].filter((s) => s.tag === 'seal'); say(`SEALS seed ${seed}: shut solids by tag ${JSON.stringify(byTag)}`); for (const s of seals) say(`SEALS   seal of fort ${s.group}: x ${s.box.min.x.toFixed(1)}..${s.box.max.x.toFixed(1)}, y ${s.box.min.y.toFixed(1)}..${s.box.max.y.toFixed(1)}, z ${s.box.min.z.toFixed(1)}..${s.box.max.z.toFixed(1)}`);
    const anchors = [{ name: 'start', kind: 'start', pos: { ...L.spawns.player } }, ...L.checkpoints.map((c) => ({ name: c.name, kind: c.shrine ? 'shrine' : c.bossExit !== undefined ? 'boss exit' : 'plain checkpoint', pos: { ...c.pos } }))]; let hits = 0, tried = 0, nearest = [Infinity, ''];
    for (const a of anchors) { const by = ph.groundHeight(a.pos.x, a.pos.z, a.pos.y + 1.5).y; let mine = 0, ex = '';
      for (const s of seals) { const d = Math.hypot(Math.max(s.box.min.x - a.pos.x, 0, a.pos.x - s.box.max.x), Math.max(s.box.min.z - a.pos.z, 0, a.pos.z - s.box.max.z)); if (d < nearest[0]) nearest = [d, `${a.kind} ${a.name} ${f(a.pos)}, seal of fort ${s.group}`]; }
      for (let r = 0.5; r <= 6 + 1e-9; r += 0.5) { const n = Math.max(8, Math.round((2 * Math.PI * r) / 0.5)); for (let i = 0; i < n; i++) { const g = (i / n) * Math.PI * 2, x = a.pos.x + Math.cos(g) * r, z = a.pos.z + Math.sin(g) * r; const q = p.body.placedSafe({ x, y: ph.groundHeight(x, z, by + 1.5).y, z }, ph); tried++; if (!q) continue; const s = seals.find((o) => crosses(a.pos, q, o.box)); if (s) { mine++; ex ||= `${f(q)} across the seal of fort ${s.group}`; } } }
      if (mine) { hits++; say(`SEALS   ACROSS: ${a.kind} ${a.name} ${f(a.pos)}: ${mine} places, first ${ex}`); } }
    say(`SEALS seed ${seed}: ${anchors.length} anchors, ${tried} places tried, ${hits} anchors with a place across a shut seal; nearest seal to any anchor ${nearest[0].toFixed(1)} m: ${nearest[1]}`);
  }
}, 900_000);
