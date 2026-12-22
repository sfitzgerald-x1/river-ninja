import { it } from 'vitest';
import type { Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { Sim } from '../../core/sim';
import { GateController } from '../../core/gates';
import { emptyInput, scriptedInput } from '../../core/input';
import { Rng, yawOf } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { components } from '../../game/registry';
import { decentBot, hintFor } from '../combat/bench';
import { chestOf } from '../shared/targeting';
type B = any; // eslint-disable-line
const FF = ((globalThis as B).FF ??= { off: false, fires: 0 });
const N = Number((globalThis as B).process.env.N ?? 20), ONLY = String((globalThis as B).process.env.GRP ?? '500,501,503,506,508,510,511,512,513,516,518,519,520');
const DEAD = new Set(['dead', 'assassinated', 'finished']);
const isBlade = (e: B) => e.kind === 'ninja' && (e.class === undefined || e.class === 'blade');
const levels = [1, 2, 3].map((s) => buildJourney(s) as Level);
const d2 = (a: B, b: B) => Math.hypot(a.x - b.x, a.z - b.z);
/** The earliest road point 10–16 m before the group, on its level, with the road on from there. */
function approach(L: Level, g: number) {
  const ms = L.spawns.enemies.filter((e) => e.groupId === g), c = { x: 0, y: 0, z: 0 };
  for (const m of ms) { c.x += m.pos.x / ms.length; c.y += m.pos.y / ms.length; c.z += m.pos.z / ms.length; }
  const amb = ms.find((m) => m.ambush)?.ambush; if (amb) Object.assign(c, amb.at); // (an ambush is walked into, through its trigger)
  let best: B = null;
  for (const p of L.paths ?? []) {
    const near = p.points.reduce((k, q, i) => (d2(q, c) < d2(p.points[k], c) ? i : k), 0);
    if (d2(p.points[near], c) > (amb ? amb.radius : 14)) continue;
    const pts: B[] = [];
    for (let i = 1; i < p.points.length; i++) { const a = p.points[i - 1], b = p.points[i], n = Math.max(1, Math.ceil(d2(a, b))); for (let k = 0; k < n; k++) pts.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n, z: a.z + ((b.z - a.z) * k) / n }); }
    const ni = pts.reduce((k, q, i) => (d2(q, c) < d2(pts[k], c) ? i : k), 0);
    let si = ni; while (si > 0 && d2(pts[si], c) < 14) si--;
    if (!best || d2(pts[ni], c) < best.near) best = { near: d2(pts[ni], c), pts: pts.slice(si), id: p.id };
  }
  if (!best) { // no road by it: straight at it from in front of its first member (or through the trigger), and on past it
    const m = ms[0], f = { x: Math.sin(m.yaw), z: Math.cos(m.yaw) }, pts: B[] = [];
    for (let k = 14; k >= -30; k--) pts.push({ x: c.x + f.x * k, y: c.y, z: c.z + f.z * k });
    best = { near: 0, pts, id: 'straight' };
  }
  // THE ROAD GOES ON, both ways: the path that begins where this one ends, and the one that ends where it begins
  const dense = (p: B[]) => { const o: B[] = []; for (let i = 1; i < p.length; i++) { const a = p[i - 1], b = p[i], n = Math.max(1, Math.ceil(d2(a, b))); for (let k = 0; k < n; k++) o.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n, z: a.z + ((b.z - a.z) * k) / n }); } o.push(p[p.length - 1]); return o; };
  const used = new Set<string>([best.id]), paths = (L.paths ?? []) as B[];
  if (best.id === 'straight') { const e = best.pts[best.pts.length - 1]; let q: B = null; for (const p of paths) { const o = dense(p.points); o.forEach((v: B, i: number) => { if (Math.abs(v.y - e.y) < 3 && (!q || d2(v, e) < q.d)) q = { d: d2(v, e), o, i, id: p.id }; }); } if (q && q.d < 14) { best.pts.push(...q.o.slice(q.i)); used.add(q.id); best.id += '+' + q.id; } }
  for (let more = 0; more < 5; more++) { const e = best.pts[best.pts.length - 1], nx = paths.find((p) => !used.has(p.id) && d2(p.points[0], e) < 1.5 && Math.abs(p.points[0].y - e.y) < 2); if (!nx) break; best.pts.push(...dense(nx.points).slice(1)); used.add(nx.id); best.id += '+' + nx.id; }
  const own = paths.find((p) => p.id === best.id.split('+')[0]), lead: B[] = [];
  if (own) { const o = dense(own.points), s0 = best.pts[0], at0 = o.reduce((k: number, v: B, i: number) => (d2(v, s0) < d2(o[k], s0) ? i : k), 0); lead.unshift(...o.slice(0, at0)); let first = own.points[0]; for (let more = 0; more < 5; more++) { const pv = paths.find((p) => !used.has(p.id) && d2(p.points[p.points.length - 1], first) < 1.5 && Math.abs(p.points[p.points.length - 1].y - first.y) < 2); if (!pv) break; used.add(pv.id); lead.unshift(...dense(pv.points).slice(0, -1)); first = pv.points[0]; } }
  best.lead = lead;
  return best;
}
function run(g: number, kind: 'fights' | 'walks on' | 'turns back', k: number) {
  const L = levels[k % 3], sim = new Sim(L) as B, gc = new GateController(sim, { swing: true } as never), raw = sim.step.bind(sim);
  sim.step = (i: B, dt: number) => { const c = raw(i, dt); gc.step(); return c; };
  const player = components.createPlayer(sim, L) as B;
  components.spawnEnemies(sim, L);
  for (const a of [...sim.actors]) if (a !== player && a.groupId !== g) sim.actors.splice(sim.actors.indexOf(a), 1);
  const foes = sim.actors.filter((a: B) => a !== player) as B[], way = approach(L, g), vr = new Rng(k * 7919 + 17), off = vr.range(-0.8, 0.8), react = Math.floor(vr.next() * 4);
  const s = way.pts[0], y = sim.physics.groundHeight(s.x + off, s.z, s.y + 1.5).y;
  player.respawn({ x: s.x + off, y, z: s.z }, sim.context(emptyInput(), FIXED_DT));
  for (let q = 0; q < 10; q++) sim.step(emptyInput(), FIXED_DT);
  player.health.max = 5; player.health.hp = 5;
  const log: B[] = [], bot = decentBot(hintFor())(new Rng(k + 1)), queue: B[] = [];
  let lost = 0, thrown = 0, cuts = 0, wi = 1; FF.fires = 0;
  sim.events.onAny((type: string, p: B) => log.push({ type, p, time: sim.time }));
  sim.events.on('playerDamaged', (e: B) => void (lost += e.amount));
  sim.events.on('hit', (e: B) => { if (e.targetId === player.id) { if (/huriken|hrow|rrow/.test(e.kind)) thrown++; else cuts++; } });
  const t0 = sim.time, view = (a: B) => a.view(), LIMIT = kind === 'fights' ? 90 : 30; let trace = 0, met = false, metAt = 0, bi = -1;
  const all = [...way.lead, ...way.pts] as B[]; let ai = -1, still = 0, stuck = 0;
  const back = (q: B) => { if (ai < 0) ai = way.lead.length + Math.min(wi, way.pts.length - 1); while (ai > 0 && d2(q, all[ai]) < 1) ai--; return all[ai]; };
  while (sim.time - t0 < LIMIT && player.alive() && foes.some((f) => f.alive())) {
    let i: B;
    const p = player.pos;
    if (!met && log.some((e: B) => e.type === 'ambush' || (e.type === 'awareness' && e.p.level === 'alert'))) { met = true; metAt = sim.time; }
    if (kind === 'turns back' && met && sim.time - metAt > 0.5) {
      const w = back(p); i = scriptedInput(['forward'], [], [], Math.atan2(w.x - p.x, w.z - p.z));
    } else if (kind !== 'fights' || !met) {
      while (wi < way.pts.length - 1 && d2(p, way.pts[wi]) < 1) wi++;
      const w = way.pts[wi]; i = d2(p, w) > 0.6 ? scriptedInput(['forward'], [], [], Math.atan2(w.x - p.x, w.z - p.z)) : emptyInput();
    } else {
      const h = player.hud(), up = foes.filter((f) => f.alive()).map(view).filter((v: B) => !DEAD.has(v.anim));
      const reach = up.filter((v: B) => v.pos.y - p.y <= 2.5);
      const sense: B = { t: sim.time, me: player.view(), hp: h.hp, ammo: h.shuriken, abilities: h.abilities ?? [], prompt: h.prompt, enemies: reach.length ? reach : up,
        projectiles: sim.projectiles.map((q: B) => q.view()).filter((v: B) => v.owner !== player.faction && !v.stuck), events: log,
        dist: (v: B) => d2(v.pos, p), chest: (v: B) => ({ x: v.pos.x, y: v.pos.y + 1, z: v.pos.z }),
        aim: (t: B, down = [], pressed = [], released = []) => { const f = chestOf(player), d = { x: t.x - f.x, y: t.y - f.y, z: t.z - f.z }, l = Math.hypot(d.x, d.y, d.z) || 1, u = { x: d.x / l, y: d.y / l, z: d.z / l }, inp: B = scriptedInput(down as never, pressed as never, released as never, yawOf(u)); inp.cameraPos = { x: f.x - u.x * 0.5, y: f.y - u.y * 0.5, z: f.z - u.z * 0.5 }; inp.aimDir = u; inp.cameraPitch = Math.asin(Math.max(-1, Math.min(1, u.y))); return inp; } };
      i = bot(sense) ?? emptyInput();
    }
    queue.push(i);
    sim.step(queue.length > react ? queue.shift() : emptyInput(), FIXED_DT);
    still = Math.hypot(player.vel?.x ?? player.body?.vel?.x ?? 0, player.vel?.z ?? player.body?.vel?.z ?? 0) < 0.5 ? still + 1 : 0; if (still > 60) stuck = 1;
    for (const f of foes) trace = (Math.imul(trace, 31) + Math.round(f.pos.x * 1e4) + Math.round(f.pos.y * 1e4) * 7 + Math.round(f.pos.z * 1e4) * 13) | 0;
  }
  return { stuck, went: d2(player.pos, s), died: !player.alive(), lost, thrown, cuts, t: sim.time - t0, left: foes.filter((f) => f.alive()).length, fires: FF.fires, met: log.some((e: B) => e.type === 'ambush' || (e.type === 'awareness' && e.p.level === 'alert')), trace, moved: d2(player.pos, s) };
}
const med = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
it('rows', { timeout: 14_400_000 }, () => {
  const groups = [...new Set(levels[0].spawns.enemies.filter(isBlade).map((e) => e.groupId))].filter((g) => !ONLY || ONLY.split(',').includes(String(g)));
  console.log(`BLADES ${groups.map((g) => `${g}:${levels[0].spawns.enemies.filter((e) => e.groupId === g && isBlade(e)).map((e) => e.id).join('+')}`).join(' ')}`);
  for (const g of groups) for (const kind of ['fights'] as const) {
    if (kind === 'walks on') { const w = approach(levels[0], g); console.log(`WAY ${g}: ${w.id}, ${w.pts.length} m on, ${w.lead.length} m back`); }
    const say = (n: string, r: B[]) => console.log(`ROW ${g} ${kind} ${n}: stood still over a second in ${r.filter((x) => x.stuck).length} runs, ${med(r.map((x) => x.went)).toFixed(0)} m away at the end; deaths ${r.filter((x) => x.died).length}/${r.length}, hearts lost median ${med(r.map((x) => x.lost))} total ${r.reduce((a, x) => a + x.lost, 0)}, thrown hits ${r.reduce((a, x) => a + x.thrown, 0)}, cuts ${r.reduce((a, x) => a + x.cuts, 0)}, median ${med(r.map((x) => x.t)).toFixed(1)} s, foes left ${r.reduce((a, x) => a + x.left, 0)}, met ${r.filter((x) => x.met).length}, rule fired in ${r.filter((x) => x.fires).length} runs (${r.reduce((a, x) => a + x.fires, 0)})`);
    FF.off = false; const on = Array.from({ length: N }, (_, k) => run(g, kind, k)); say('AFTER', on);
    if (!on.some((x) => x.fires)) continue;
    FF.off = true; const offr = Array.from({ length: N }, (_, k) => run(g, kind, k)); say('BEFORE', offr); FF.off = false;
    console.log(`SAME ${g} ${kind}: ${on.filter((x, k) => x.trace === offr[k].trace).length} of ${N} runs identical; runs where it never fired and yet differ: ${on.filter((x, k) => !x.fires && x.trace !== offr[k].trace).length}`);
  }
});
