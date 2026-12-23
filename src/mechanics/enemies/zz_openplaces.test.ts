// A MEASUREMENT, NEVER MERGED: every journey group with a red in it, the same fights without and with TACTICS.openPlaces (a place round the player needs a clear line from him).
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
import { NinjaActor, squadFor } from './index';
import { openTo, TACTICS } from './tactics';
type B = any; // eslint-disable-line
const N = 20, LIMIT = 60;
/** GRP=500,501 measures only those groups (to share a long run out). */
const ONLY = String((globalThis as B).process.env.GRP ?? '');
const DEAD = new Set(['dead', 'assassinated', 'finished']);
const isBlade = (e: B) => e.kind === 'ninja' && (e.class === undefined || e.class === 'blade');
const levels = [1, 2, 3].map((s) => buildJourney(s) as Level);
const d2 = (a: B, b: B) => Math.hypot(a.x - b.x, a.z - b.z);
/** A group's classes, as '3 blade + 1 heavy'. */
const classes = (L: Level, g: number) => {
  const n = new Map<string, number>();
  for (const e of L.spawns.enemies) if (e.groupId === g) { const c = e.kind === 'ninja' ? e.class ?? 'blade' : e.boss ?? 'shogun'; n.set(c, (n.get(c) ?? 0) + 1); }
  return [...n].sort(([a], [b]) => (a < b ? -1 : 1)).map(([c, k]) => `${k} ${c}`).join(' + ');
};
/** Run k is fought on seed 1, 2 or 3; on seed 1 where the group is not the same on the other. */
const levelOf = (g: number, k: number) => (classes(levels[k % 3], g) === classes(levels[0], g) ? levels[k % 3] : levels[0]);
const dense = (p: B[]) => { const o: B[] = []; for (let i = 1; i < p.length; i++) { const a = p[i - 1], b = p[i], n = Math.max(1, Math.ceil(d2(a, b))); for (let k = 0; k < n; k++) o.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n, z: a.z + ((b.z - a.z) * k) / n }); } o.push(p[p.length - 1]); return o; };
/** The earliest road point 10–16 m before the group, on its level, with the road on from there (zz_model.ts). */
function approach(L: Level, g: number): B[] {
  const ms = L.spawns.enemies.filter((e) => e.groupId === g), c = { x: 0, y: 0, z: 0 };
  for (const m of ms) { c.x += m.pos.x / ms.length; c.y += m.pos.y / ms.length; c.z += m.pos.z / ms.length; }
  const amb = ms.find((m) => m.ambush)?.ambush; if (amb) Object.assign(c, amb.at); // (an ambush is walked into, through its trigger)
  const paths = (L.paths ?? []) as B[], used = new Set<string>();
  let best: B = null;
  for (const p of paths) {
    const near = p.points.reduce((k: number, q: B, i: number) => (d2(q, c) < d2(p.points[k], c) ? i : k), 0);
    if (d2(p.points[near], c) > (amb ? amb.radius : 14)) continue;
    const pts = dense(p.points).slice(0, -1), ni = pts.reduce((k: number, q: B, i: number) => (d2(q, c) < d2(pts[k], c) ? i : k), 0);
    let si = ni; while (si > 0 && d2(pts[si], c) < 14) si--;
    if (!best || d2(pts[ni], c) < best.near) best = { near: d2(pts[ni], c), pts: pts.slice(si), id: p.id };
  }
  if (best) used.add(best.id);
  else { // no road by it: straight at it from in front of its first member (or through the trigger), and on past it to the road
    const m = ms[0], f = { x: Math.sin(m.yaw), z: Math.cos(m.yaw) }, pts: B[] = [];
    for (let k = 14; k >= -30; k--) pts.push({ x: c.x + f.x * k, y: c.y, z: c.z + f.z * k });
    best = { pts };
    const e = pts[pts.length - 1]; let q: B = null;
    for (const p of paths) { const o = dense(p.points); o.forEach((v: B, i: number) => { if (Math.abs(v.y - e.y) < 3 && (!q || d2(v, e) < q.d)) q = { d: d2(v, e), o, i, id: p.id }; }); }
    if (q && q.d < 14) { pts.push(...q.o.slice(q.i)); used.add(q.id); }
  }
  for (let more = 0; more < 5; more++) { // the road goes on: the path that begins where this one ends
    const e = best.pts[best.pts.length - 1], nx = paths.find((p) => !used.has(p.id) && d2(p.points[0], e) < 1.5 && Math.abs(p.points[0].y - e.y) < 2);
    if (!nx) break;
    best.pts.push(...dense(nx.points).slice(1)); used.add(nx.id);
  }
  return best.pts;
}
/** Has `q` no clear line from him? The rule's own question, whatever the switch says; it changes nothing in the run. */
const behindFrom = (phys: B, him: B, q: B): boolean => {
  const was = TACTICS.openPlaces;
  TACTICS.openPlaces = true;
  try { return !openTo(phys, him, q); } finally { TACTICS.openPlaces = was; }
};
function run(g: number, k: number, open: boolean) {
  TACTICS.openPlaces = open;
  const L = levelOf(g, k), sim = new Sim(L) as B, gc = new GateController(sim, { swing: true } as never), raw = sim.step.bind(sim);
  sim.step = (i: B, dt: number) => { const c = raw(i, dt); gc.step(); return c; };
  const player = components.createPlayer(sim, L) as B;
  components.spawnEnemies(sim, L);
  for (const a of [...sim.actors]) if (a !== player && a.groupId !== g) sim.actors.splice(sim.actors.indexOf(a), 1);
  const foes = sim.actors.filter((a: B) => a !== player) as B[], reds = new Set<number>(foes.filter((f) => f instanceof NinjaActor).map((f) => f.id));
  // WHAT THEY TAKE. The ring: every slot of the squad right after it was assigned (a member holding its footing has none). The flank: a
  // red asks `spotOnSurface` last, so the point that passes there is the one it takes, round the target `pincerMelee` was given.
  let behind = false, others = false; // (a red's place; another class's: whites stand on the same ring)
  const sq = squadFor(sim.physics, g) as B, ring = sq.ringSlot.bind(sq);
  sq.ringSlot = (id: number, time: number, phys: B) => {
    const r = ring(id, time, phys);
    if (phys && sq.center) for (const [m, q] of sq.slots) if (!(reds.has(m) ? behind : others) && !sq.isHolding(m) && behindFrom(phys, sq.center, q)) { if (reds.has(m)) behind = true; else others = true; }
    return r;
  };
  for (const f of foes) if (f instanceof NinjaActor) {
    const n = f as B, melee = n.pincerMelee.bind(n), spot = n.spotOnSurface.bind(n);
    let him: B = null;
    n.pincerMelee = (c: B, target: B, ...rest: B[]) => { him = target; melee(c, target, ...rest); };
    n.spotOnSurface = (c: B, q: B) => { const ok = spot(c, q); if (ok && !behind && behindFrom(c.physics, him, q)) behind = true; return ok; };
  }
  const way = approach(L, g), vr = new Rng(k * 7919 + 17), off = vr.range(-0.8, 0.8), react = Math.floor(vr.next() * 4);
  const s = way[0], y = sim.physics.groundHeight(s.x + off, s.z, s.y + 1.5).y;
  player.respawn({ x: s.x + off, y, z: s.z }, sim.context(emptyInput(), FIXED_DT));
  for (let q = 0; q < 10; q++) sim.step(emptyInput(), FIXED_DT);
  player.health.max = 5; player.health.hp = 5;
  const log: B[] = [], bot = decentBot(hintFor())(new Rng(k + 1)), queue: B[] = [];
  let lost = 0, cuts = 0, wi = 1, trace = 0, met = false;
  sim.events.onAny((type: string, p: B) => log.push({ type, p, time: sim.time }));
  sim.events.on('playerDamaged', (e: B) => void (lost += e.amount));
  sim.events.on('hit', (e: B) => { if (e.targetId === player.id && e.kind === 'enemySlash' && reds.has(e.attackerId)) cuts++; });
  const t0 = sim.time, mix = (v: number) => { trace = (Math.imul(trace, 31) + Math.round(v * 1e4)) | 0; };
  while (sim.time - t0 < LIMIT && player.alive() && foes.some((f) => f.alive())) {
    let i: B;
    const p = player.pos;
    if (!met && log.some((e: B) => e.type === 'ambush' || (e.type === 'awareness' && e.p.level === 'alert'))) met = true;
    if (!met) {
      while (wi < way.length - 1 && d2(p, way[wi]) < 1) wi++;
      const w = way[Math.min(wi, way.length - 1)]; i = d2(p, w) > 0.6 ? scriptedInput(['forward'], [], [], Math.atan2(w.x - p.x, w.z - p.z)) : emptyInput();
    } else {
      const h = player.hud(), up = foes.filter((f) => f.alive()).map((f) => f.view()).filter((v: B) => !DEAD.has(v.anim));
      const reach = up.filter((v: B) => v.pos.y - p.y <= 2.5);
      const sense: B = { t: sim.time, me: player.view(), hp: h.hp, ammo: h.shuriken, abilities: h.abilities ?? [], prompt: h.prompt, enemies: reach.length ? reach : up,
        projectiles: sim.projectiles.map((q: B) => q.view()).filter((v: B) => v.owner !== player.faction && !v.stuck), events: log,
        dist: (v: B) => d2(v.pos, p), chest: (v: B) => ({ x: v.pos.x, y: v.pos.y + 1, z: v.pos.z }),
        aim: (t: B, down = [], pressed = [], released = []) => { const f = chestOf(player), d = { x: t.x - f.x, y: t.y - f.y, z: t.z - f.z }, l = Math.hypot(d.x, d.y, d.z) || 1, u = { x: d.x / l, y: d.y / l, z: d.z / l }, inp: B = scriptedInput(down as never, pressed as never, released as never, yawOf(u)); inp.cameraPos = { x: f.x - u.x * 0.5, y: f.y - u.y * 0.5, z: f.z - u.z * 0.5 }; inp.aimDir = u; inp.cameraPitch = Math.asin(Math.max(-1, Math.min(1, u.y))); return inp; } };
      i = bot(sense) ?? emptyInput();
    }
    queue.push(i);
    sim.step(queue.length > react ? queue.shift() : emptyInput(), FIXED_DT);
    for (const a of sim.actors) { mix(a.id); mix(a.pos.x); mix(a.pos.y); mix(a.pos.z); mix(a.hp()); }
  }
  return { died: !player.alive(), lost, cuts, trace, steps: Math.round((sim.time - t0) / FIXED_DT), behind, others };
}
type Run = ReturnType<typeof run>;
const med = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
const sum = (r: Run[], f: (x: Run) => number) => r.reduce((a, x) => a + f(x), 0);
const differ = (a: Run, b: Run) => a.trace !== b.trace || a.steps !== b.steps;
const say = (name: string, old: Run[], now: Run[]) => console.log(`OPEN ${name}: changed ${old.filter((x, k) => differ(x, now[k])).length}/${old.length}, deaths ${sum(old, (x) => +x.died)} -> ${sum(now, (x) => +x.died)}, hearts median ${med(old.map((x) => x.lost))} -> ${med(now.map((x) => x.lost))}, total ${sum(old, (x) => x.lost)} -> ${sum(now, (x) => x.lost)}, reds' cuts landed ${sum(old, (x) => x.cuts)} -> ${sum(now, (x) => x.cuts)}, behind something ${sum(old, (x) => +x.behind)}/${old.length}`);
it('the same fights without and with the rule', { timeout: 14_400_000 }, () => {
  const was = TACTICS.openPlaces, groups = [...new Set(levels[0].spawns.enemies.filter(isBlade).map((e) => e.groupId))].filter((g) => !ONLY || ONLY.split(',').includes(String(g)));
  const allOld: Run[] = [], allNew: Run[] = [], unexplained: string[] = [];
  try {
    for (const g of groups) {
      const old = Array.from({ length: N }, (_, k) => run(g, k, false)), now = Array.from({ length: N }, (_, k) => run(g, k, true));
      say(`${g} ${classes(levels[0], g)}`, old, now);
      old.forEach((x, k) => { if (differ(x, now[k]) && !x.behind) unexplained.push(`${g} run ${k}${x.others ? ' (another class had a slot behind something)' : ''}`); });
      allOld.push(...old); allNew.push(...now);
    }
  } finally { TACTICS.openPlaces = was; }
  say('ALL', allOld, allNew);
  console.log(`OPEN UNEXPLAINED: ${unexplained.join(', ') || 'none'}`);
});
