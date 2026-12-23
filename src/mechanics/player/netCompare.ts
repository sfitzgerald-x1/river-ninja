// @ts-nocheck
// MEASURING ONLY, NEVER MERGED: the third net (971dd173) against main (5a7c38ac), both players in one run: playerMain.ts is main's file, unchanged.
// Every return round every water and pit, and round every top he cannot stand on: the same tries from a clean state. What differs is printed (CMP).
import { report, reset } from '../../perf/stoneWatch';
import { expect } from 'vitest';
import type { Action, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { Sim } from '../../core/sim';
import { validReturnPose } from '../../game/resume';
import { shutGates } from '../../game/shrineBarriers';
import { buildJourney } from '../../world/ascent/journey';
import { createCombatKit } from '../combat';
import { isUnstandableTop } from '../shared/kinematics';
import { Player } from './player';
import { Player as PlayerMain } from './playerMain';
import { inp } from './testkit';
import { fortGraph } from '../../world/journey/palace/graph';
import { PhysicsWorld } from '../../core/physics';
import { chainArc, chainOfLevel } from '../../world/ascent/closure';
/** The palace owner's list (fullWalk.testkit.ts): every space past the palace's gate 1; and the footprint of every barred gate's court. */
const PAST = ['KD', 'W1', 'W2', 'K3', 'W3', 'W4', 'K5', 'HALL', 'W5', 'S3', 'TERRACE', 'K6', 'NW', 'K7', 'K8', 'K9', 'BOSS'];
export function locked(seed: number) {
  const L = buildJourney(seed), rooms = fortGraph(L).spaces.filter((s) => PAST.includes(s.id)).flatMap((s) => (s.parts ?? [s.box]).map((b) => ({ id: `past gate 1: ${s.id}`, b, hi: 0.5 })));
  const courts = (L.barredGates ?? []).map((g) => ({ id: `court of barred gate ${g.id}`, b: g.court, hi: 30 }));
  const at = (p: V, l) => l.filter(({ b, hi }) => p.x > b.min.x + 0.1 && p.x < b.max.x - 0.1 && p.z > b.min.z + 0.1 && p.z < b.max.z - 0.1 && p.y > b.min.y - 0.6 && p.y < b.max.y + hi).map((q) => q.id);
  return { rooms: rooms.length, courts: courts.length, inside: (p: V) => at(p, [...rooms, ...courts]) };
}
type V = { x: number; y: number; z: number };
const f = (v: V) => [v.x, v.y, v.z].map((n) => n.toFixed(3)).join(' ');
const VERSIONS = { main: (o) => new PlayerMain(o), third: (o) => new Player(o) };
/** For a small try from end to end: only these tops. */
export const LIMIT: { only: ((s: Solid, i: number) => boolean) | null } = { only: null };
function net(seed, make): string[] {
  const lines = [], say = (s) => { lines.push(...s.split('\n').filter(Boolean)); };
  console.warn = () => {};
  {
    const L: Level = structuredClone(buildJourney(seed)); L.spawns.enemies = [];
    const flagged = (s: Solid) => (s as { slideTop?: boolean }).slideTop === true, haz = L.zones.filter((z) => z.kind === 'killVolume' || z.kind === 'deepWater');
    const nearHaz = (s: Solid) => haz.some((z) => z.box.min.x < s.box.max.x + 6 && z.box.max.x > s.box.min.x - 6 && z.box.min.z < s.box.max.z + 6 && z.box.max.z > s.box.min.z - 6 && z.box.min.y < s.box.max.y);
    const tops = L.solids.filter((s) => flagged(s) || (isUnstandableTop(s) && nearHaz(s))).filter((s, i) => !LIMIT.only || LIMIT.only(s, i));
    const sim = new Sim(L), p = make({ spawn: { ...L.spawns.player }, yaw: 0 }); sim.add(p);
    for (let k = 0; k < 20; k++) sim.step(inp({}), FIXED_DT);
    const q = p as unknown as { unstuckReturn(c: unknown, why: string, s: number): boolean; stood?: V | null; stuckWin: { on: boolean }; trail: unknown[] };
    let why = ''; const orig = q.unstuckReturn.bind(p); q.unstuckReturn = (c, w, s) => { const r = orig(c, w, s); if (r) why = w; return r; };
    const m = p.body as unknown as { pos: V; vel: V; yaw: number; grounded: boolean; airJumpAvailable: boolean; airDashAvailable: boolean; setMode(q: string): void };
    let drops = 0, all = 0;
    for (const s of tops as Solid[]) {
      const b = s.box, w = b.max.x - b.min.x, d = b.max.z - b.min.z, out: string[] = []; let h = 2166136261, n = 0;
      const nx = Math.min(5, Math.max(2, Math.round(w / 0.5))), nz = Math.min(5, Math.max(2, Math.round(d / 0.5)));
      for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) for (const how of ['still', 'fast', 'held'] as const) {
        const yaw = how === 'held' ? ((i * 7 + j * 3) % 8) * (Math.PI / 4) : 0, down: Action[] = how === 'held' ? ['forward'] : [];
        p.respawn({ ...L.spawns.player }, sim.context(inp({}), FIXED_DT)); sim.step(inp({}), FIXED_DT); q.stood = null; q.stuckWin.on = false; q.trail.length = 0;
        Object.assign(m.pos, { x: b.min.x + (w * i) / nx, y: b.max.y + 0.3, z: b.min.z + (d * j) / nz }); Object.assign(m.vel, { x: how === 'fast' ? 9 : 0, y: 0, z: 0 }); m.yaw = yaw; m.grounded = false; m.airJumpAvailable = false; m.airDashAvailable = false; m.setMode('air'); n++;
        let u = p.unstuckReturns, z0 = p.hazardReturns;
        for (let k = 0; k < 240; k++) {
          const from = { ...m.pos }; sim.step(inp({ yaw, down }), FIXED_DT);
          if (p.unstuckReturns > u) { u = p.unstuckReturns; out.push(`RET seed ${seed} #${s.id} ${i},${j} ${how} | net | ${k} | ${why} | ${f(from)} | ${f(m.pos)}`); }
          if (p.hazardReturns > z0) { z0 = p.hazardReturns; out.push(`RET seed ${seed} #${s.id} ${i},${j} ${how} | hazard | ${k} | - | ${f(from)} | ${f(m.pos)}`); }
          for (const c of [m.pos.x, m.pos.y, m.pos.z]) { h ^= Math.round(c * 1e5); h = Math.imul(h, 16777619) >>> 0; }
        }
      }
      drops += n; all += out.length;
      say(`${out.length ? out.join('\n') + '\n' : ''}TOP seed ${seed} #${s.id} ${s.tag ?? '-'} at (${((b.min.x + b.max.x) / 2).toFixed(1)}, ${b.max.y.toFixed(2)}, ${((b.min.z + b.max.z) / 2).toFixed(1)}): ${n} drops, ${out.length} returns; hash ${h}\n`);
    }
    say(`SUM seed ${seed}: ${tops.length} tops, ${drops} drops, ${all} returns\n`);
  }
  return lines;
}
function water(seed, make): string[] {
  const lines = [], say = (s) => { lines.push(...s.split('\n').filter(Boolean)); };
  {
    let s = 77 + seed; const rnd = () => ((s = (s * 48271) % 2147483647) / 2147483647);
    const L: Level = structuredClone(buildJourney(seed)); L.spawns.enemies = [];
    const kit = createCombatKit(); for (const a of ['berserk', 'fire', 'phase']) kit.combat.ab.grant(a as never);
    const sim = new Sim(L), p = make({ spawn: { ...L.spawns.player }, yaw: 0, combat: kit.combat }); sim.add(p); sim.step(inp({}), FIXED_DT);
    let gates: Solid[] = []; try { gates = shutGates(L); } catch { gates = []; }
    const haz = L.zones.filter((z) => z.kind === 'deepWater' || z.kind === 'killVolume'), out: string[] = []; let tries = 0, none = 0;
    const per = Math.max(6, Math.ceil(5000 / Math.max(1, haz.length)));
    for (const [zi, z] of haz.entries()) for (let i = 0; i < per; i++) {
      const b = z.box, w = b.max.x - b.min.x, d = b.max.z - b.min.z, u = rnd() * 2 * (w + d), off = 0.5 + rnd() * 5;
      const e = u < w ? { x: b.min.x + u, z: b.min.z - off } : u < 2 * w ? { x: b.min.x + u - w, z: b.max.z + off } : u < 2 * w + d ? { x: b.min.x - off, z: b.min.z + u - 2 * w } : { x: b.max.x + off, z: b.min.z + u - 2 * w - d };
      const c = { x: Math.min(b.max.x, Math.max(b.min.x, e.x)), z: Math.min(b.max.z, Math.max(b.min.z, e.z)) }, aim = Math.atan2(c.x - e.x, c.z - e.z) + (rnd() - 0.5), jump = rnd() < 0.6 ? 2 + Math.floor(rnd() * 40) : -1, second = rnd() < 0.5 ? 12 + Math.floor(rnd() * 25) : -1, step = rnd() < 0.3 ? Math.floor(rnd() * 70) : -1, sprint = rnd() < 0.7, close = rnd() < 0.5;
      const from = validReturnPose(sim.physics as never, { x: e.x, y: Math.min(b.max.y + 30, 400), z: e.z }) ?? validReturnPose(sim.physics as never, { x: e.x, y: b.max.y + 1, z: e.z }); if (!from) continue;
      sim.physics.setDynamicSolids(close ? gates : []);
      p.respawn(from, sim.context(inp({}), FIXED_DT)); (p.body as unknown as { yaw: number }).yaw = aim; for (let k = 0; k < 4; k++) sim.step(inp({ yaw: aim }), FIXED_DT);
      const n0 = p.hazardReturns; let got = false, at = { x: 0, y: 0, z: 0 }; tries++;
      for (let k = 0; k < 260 && !got; k++) { const pr: Action[] = []; if (k === jump || k === jump + second) pr.push('jump'); if (k === step) pr.push('ability3'); at = { ...p.pos }; sim.step(inp({ yaw: aim, down: ['forward', ...(sprint ? ['sprint'] as Action[] : []), ...(jump >= 0 && p.vel.y > 0 ? ['jump'] as Action[] : [])], pressed: pr }), FIXED_DT); if (p.hazardReturns > n0) got = true; if (!p.alive()) break; }
      if (!got) { none++; continue; }
      const f = (v: { x: number; y: number; z: number }) => [v.x, v.y, v.z].map((n) => n.toFixed(2)).join(' ');
      out.push(`seed ${seed} ${z.kind} ${zi} try ${i} from ${f(from)} fell ${f(at)} | ${f(p.pos)}`);
    }
    say(out.join('\n') + `\nseed ${seed}: ${tries} tries at ${haz.length} waters and pits, ${out.length} returns, ${none} without one\n`);
  }
  return lines;
}
/** THE LEAD'S THREE QUESTIONS, of every landing of both versions. `start`: where he was put before the try (a death would put him there, and it is
 *  ground he walked from). The seals are open in these tries: a landing past one, from before it, is named. */
export function judge(seed: number) {
  const K = locked(seed), L = buildJourney(seed), ph = new PhysicsWorld(L), chain = chainOfLevel(L), arc = (p: V) => chainArc(chain, p.x, p.z).s;
  const seals = L.forts.filter((f) => f.seal?.length && f.bossSpawnId !== undefined).map((f) => ({ id: f.id, s: arc({ x: (f.seal[0].min.x + f.seal[0].max.x) / 2, y: 0, z: (f.seal[0].min.z + f.seal[0].max.z) / 2 }), box: f.seal[0] }));
  const far = (p: V, q: V) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
  return { K, L, seals, ask(q: { from: V; to: V; start: V }) {
    const was = K.inside(q.from), shut = K.inside(q.to).filter((i) => !was.includes(i));
    const s0 = arc(q.from), s1 = arc(q.to);
    for (const e of seals) if (s0 < e.s && s1 > e.s) shut.push(`past the seal of fort ${e.id}`);
    const d = far(q.from, q.to), death = far(q.from, q.start), cost = d > 20 && d > death + 0.1 ? [`${d.toFixed(1)} m, a death ${death.toFixed(1)} m`] : [];
    const stand: string[] = [], g = ph.groundHeight(q.to.x, q.to.z, q.to.y + 0.15);
    // (solids only: on a slope the ground under a corner of the box is higher than his feet)
    const inn = ph.querySolids({ min: { x: q.to.x - 0.33, y: q.to.y + 0.02, z: q.to.z - 0.33 }, max: { x: q.to.x + 0.33, y: q.to.y + 1.68, z: q.to.z + 0.33 } });
    if (inn.length) stand.push(`in a solid (${inn.map((o) => `#${o.id} ${o.tag ?? '-'}`).join(', ')})`);
    if (!(q.to.y - g.y < 0.2)) stand.push(`${(q.to.y - g.y).toFixed(2)} m over the ground`);
    if (g.solid && isUnstandableTop(g.solid)) stand.push('on a top nobody stands on');
    const walked = Math.hypot(q.to.x - q.start.x, q.to.z - q.start.z) < 8 && q.to.y < q.start.y + 1;
    if (q.to.y > q.from.y + 1 && !walked) stand.push(`${(q.to.y - q.from.y).toFixed(2)} m higher`);
    return { shut, cost, stand };
  } };
}
function keys(J: ReturnType<typeof judge>, a: string[], b: string[], pick: (l: string) => { from: V; to: V; start: V } | null, say: (s: string) => void): void {
  const deck = J.K.inside({ x: 61.1, y: 70.5, z: 789 });
  say(`KEYS ${J.K.rooms} rooms past gate 1, ${J.K.courts} courts, ${J.seals.length} seals; control, the wall walk behind gate 1: ${deck.join(', ') || 'NOT FOUND'}`);
  const bad = { shut: { main: [], net: [] }, cost: { main: [], net: [] }, stand: { main: [], net: [] } } as Record<string, Record<string, string[]>>, n = { main: 0, net: 0 };
  for (const [name, l] of [['main', a], ['net', b]] as const) for (const x of l) {
    const q = pick(x); if (!q) continue;
    n[name]++;
    const r = J.ask(q);
    for (const k of ['shut', 'cost', 'stand'] as const) if (r[k].length) bad[k][name].push(`${x} -> ${r[k].join(', ')}`);
  }
  for (const [k, what] of [['shut', '1 behind something shut'], ['cost', '2 farther than a death and over 20 m'], ['stand', '3 not standing free, or over 1 m higher on ground he did not walk']]) {
    say(`KEYS question ${what}: main ${bad[k].main.length} of ${n.main}, net ${bad[k].net.length} of ${n.net}`);
    const main = new Set(bad[k].main);
    for (const x of bad[k].net.filter((y) => !main.has(y)).slice(0, 60)) say(`KEYS ${k} ONLY NET ${x}`);
    for (const x of bad[k].main.slice(0, 25)) say(`KEYS ${k} main ${x}`);
  }
  expect(deck.length, 'the control: the wall walk is known as locked').toBeGreaterThan(0);
  expect(J.seals.length, 'seals').toBeGreaterThan(2);
}
/** The three questions of the drops' returns (RET lines). */
export function askNet(seed: number, a: string[], b: string[], say: (s: string) => void): void {
  const vec = (q: string) => { const [x, y, z] = q.trim().split(' ').map(Number); return { x, y, z }; };
  const J = judge(seed);
  keys(J, a, b, (l) => { if (!l.startsWith('RET ')) return null; const f5 = l.split(' | '); return { from: vec(f5[4]), to: vec(f5[5]), start: J.L.spawns.player }; }, (q) => say(`NET ${q}`));
}
export function compareNet(seed: number): void {
  const a = net(seed, VERSIONS.main);
  reset();
  const b = net(seed, VERSIONS.third);
  report(`drops onto tops, seed ${seed}`);
  const say = (s) => console.log(`CMP seed ${seed} ${s}`);
  const sum = (l) => l.find((x) => x.startsWith('SUM')), rets = (l) => { const m = new Map(); for (const x of l) if (x.startsWith('RET ')) { const [k, ...v] = x.slice(4).split(' | '); m.set(k, [...(m.get(k) ?? []), v.join(' | ')]); } return m; };
  const tops = (l) => new Map(l.filter((x) => x.startsWith('TOP ')).map((x) => [x.split(' at (')[0], x.split('hash ')[1]])), ta = tops(a), tb = tops(b), ra = rets(a), rb = rets(b);
  const parted = [...ta].filter(([k, h]) => tb.get(k) !== h).map(([k]) => k), names = [...new Set([...ra.keys(), ...rb.keys()])], dif = names.filter((k) => JSON.stringify(ra.get(k)) !== JSON.stringify(rb.get(k)));
  say(`NET main: ${sum(a)}`); say(`NET third net: ${sum(b)}`); say(`NET tops ${ta.size}, with another path ${parted.length}; tries with a return: main ${ra.size}, third net ${rb.size}, different ${dif.length} (only main ${dif.filter((k) => !rb.has(k)).length}, only clock ${dif.filter((k) => !ra.has(k)).length})`);
  for (const k of dif.slice(0, 150)) say(`NET DIFFERENT ${k} || main ${(ra.get(k) ?? ['none']).join(' ; ')} || third net ${(rb.get(k) ?? ['none']).join(' ; ')}`);
  for (const k of parted.slice(0, 60)) say(`NET PATH ${k}`);
  for (const [who, m] of [['main', ra], ['third net', rb]] as const) { // (every landing place, so that nothing has to be played again to ask something else)
    const at = new Map<string, number>();
    for (const v of m.values()) for (const x of v) { const q = x.split(' | ').at(-1)!; at.set(q, (at.get(q) ?? 0) + 1); }
    say(`NET LANDINGS ${who}: ${[...at].sort((u, v) => v[1] - u[1]).map(([q, c]) => `${q} x${c}`).join(' ; ')}`);
  }
  askNet(seed, a, b, say);
  if (!LIMIT.only) expect(ta.size, 'tops').toBeGreaterThan(100); expect(tb.size).toBe(ta.size); expect(ra.size, 'main does return him somewhere').toBeGreaterThan(0);
}
export function compareWater(seed: number): void {
  const a = water(seed, VERSIONS.main);
  reset();
  const b = water(seed, VERSIONS.third);
  report(`water and pits, seed ${seed}`);
  const say = (s) => console.log(`CMP seed ${seed} ${s}`);
  const by = (l) => new Map(l.filter((x) => x.includes(' try ')).map((x) => [x.split(' from ')[0], x])), ma = by(a), mb = by(b), dif = [...new Set([...ma.keys(), ...mb.keys()])].filter((k) => ma.get(k) !== mb.get(k));
  say(`WATER main: ${a.at(-1)}`); say(`WATER third net: ${b.at(-1)}`); say(`WATER returns main ${ma.size}, third net ${mb.size}, different ${dif.length}`);
  const vec = (q: string) => { const [x, y, z] = q.trim().split(' ').map(Number); return { x, y, z }; };
  keys(judge(seed), a, b, (l) => { if (!l.includes(' fell ')) return null; const [p0, p1] = l.split(' fell '), [from, to] = p1.split(' | '); return { from: vec(from), to: vec(to), start: vec(p0.split(' from ')[1]) }; }, (q) => say(`WATER ${q}`));
  for (const k of dif.slice(0, 100)) say(`WATER DIFFERENT || main ${ma.get(k) ?? 'none'} || third net ${mb.get(k) ?? 'none'}`);
  expect(ma.size, 'returns on main').toBeGreaterThan(50);
}
/** MAIN BY ITSELF (the captain and the Lead, 11:02): every return from water and pits by main's player: does it land behind something shut? */
export function mainWater(seed: number): void {
  const l = water(seed, VERSIONS.main), J = judge(seed), say = (s: string) => console.log(`MAINWATER seed ${seed} ${s}`);
  const vec = (q: string) => { const [x, y, z] = q.trim().split(' ').map(Number); return { x, y, z }; };
  const n: Record<string, number> = { all: 0, shut: 0, cost: 0, stand: 0 }, by: Record<string, number> = {};
  for (const x of l) {
    if (!x.includes(' fell ')) continue;
    const [p0, p1] = x.split(' fell '), [from, to] = p1.split(' | '), start = vec(p0.split(' from ')[1]), r = J.ask({ from: vec(from), to: vec(to), start });
    n.all++;
    const zone = p0.split(' try ')[0].replace(`seed ${seed} `, '');
    by[zone] = (by[zone] ?? 0) + 1;
    // (behind something shut that he was not behind where he BEGAN either: he stood there with the gates as they are)
    const had = new Set(J.K.inside(start));
    for (const k of ['shut', 'cost', 'stand'] as const) if (r[k].length) { n[k]++; say(`${k}: ${x} -> ${r[k].join(', ')}${k === 'shut' ? ` | not there at the start either: ${r[k].filter((i) => !had.has(i)).join(', ') || 'he began there'}` : ''}`); }
  }
  say(`${l.at(-1)} | ${n.all} landings asked: ${n.shut} behind something shut, ${n.cost} farther than a death and over 20 m, ${n.stand} not standing free or over 1 m higher | by water: ${JSON.stringify(by)}`);
  expect(J.K.inside({ x: 61.1, y: 70.5, z: 789 }).length, 'control: the wall walk behind gate 1 is known').toBeGreaterThan(0);
  expect(n.all).toBeGreaterThan(50);
}
