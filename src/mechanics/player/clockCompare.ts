// @ts-nocheck
// MEASURING ONLY, NEVER MERGED: the rescue clock against main (0ff652f1), both players in one run: playerMain.ts and enclosureMain.ts are main's files, unchanged but for the import.
// Every return round every water and pit, and round every top he cannot stand on: the same tries from a clean state. What differs is printed (CMP).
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
type V = { x: number; y: number; z: number };
const f = (v: V) => [v.x, v.y, v.z].map((n) => n.toFixed(3)).join(' ');
const VERSIONS = { main: (o) => new PlayerMain(o), clock: (o) => new Player(o) };
function net(seed, make): string[] {
  const lines = [], say = (s) => { lines.push(...s.split('\n').filter(Boolean)); };
  console.warn = () => {};
  {
    const L: Level = structuredClone(buildJourney(seed)); L.spawns.enemies = [];
    const flagged = (s: Solid) => (s as { slideTop?: boolean }).slideTop === true, haz = L.zones.filter((z) => z.kind === 'killVolume' || z.kind === 'deepWater');
    const nearHaz = (s: Solid) => haz.some((z) => z.box.min.x < s.box.max.x + 6 && z.box.max.x > s.box.min.x - 6 && z.box.min.z < s.box.max.z + 6 && z.box.max.z > s.box.min.z - 6 && z.box.min.y < s.box.max.y);
    const tops = L.solids.filter((s) => flagged(s) || (isUnstandableTop(s) && nearHaz(s)));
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
export function compareNet(seed: number): void {
  const a = net(seed, VERSIONS.main), b = net(seed, VERSIONS.clock), say = (s) => console.log(`CMP seed ${seed} ${s}`);
  const sum = (l) => l.find((x) => x.startsWith('SUM')), rets = (l) => { const m = new Map(); for (const x of l) if (x.startsWith('RET ')) { const [k, ...v] = x.slice(4).split(' | '); m.set(k, [...(m.get(k) ?? []), v.join(' | ')]); } return m; };
  const tops = (l) => new Map(l.filter((x) => x.startsWith('TOP ')).map((x) => [x.split(' at (')[0], x.split('hash ')[1]])), ta = tops(a), tb = tops(b), ra = rets(a), rb = rets(b);
  const parted = [...ta].filter(([k, h]) => tb.get(k) !== h).map(([k]) => k), keys = [...new Set([...ra.keys(), ...rb.keys()])], dif = keys.filter((k) => JSON.stringify(ra.get(k)) !== JSON.stringify(rb.get(k)));
  say(`NET main: ${sum(a)}`); say(`NET clock: ${sum(b)}`); say(`NET tops ${ta.size}, with another path ${parted.length}; tries with a return: main ${ra.size}, clock ${rb.size}, different ${dif.length} (only main ${dif.filter((k) => !rb.has(k)).length}, only clock ${dif.filter((k) => !ra.has(k)).length})`);
  for (const k of dif.slice(0, 150)) say(`NET DIFFERENT ${k} || main ${(ra.get(k) ?? ['none']).join(' ; ')} || clock ${(rb.get(k) ?? ['none']).join(' ; ')}`);
  for (const k of parted.slice(0, 60)) say(`NET PATH ${k}`);
  expect(ta.size, 'tops').toBeGreaterThan(100); expect(tb.size).toBe(ta.size); expect(ra.size, 'main does return him somewhere').toBeGreaterThan(0);
}
export function compareWater(seed: number): void {
  const a = water(seed, VERSIONS.main), b = water(seed, VERSIONS.clock), say = (s) => console.log(`CMP seed ${seed} ${s}`);
  const by = (l) => new Map(l.filter((x) => x.includes(' try ')).map((x) => [x.split(' from ')[0], x])), ma = by(a), mb = by(b), dif = [...new Set([...ma.keys(), ...mb.keys()])].filter((k) => ma.get(k) !== mb.get(k));
  say(`WATER main: ${a.at(-1)}`); say(`WATER clock: ${b.at(-1)}`); say(`WATER returns main ${ma.size}, clock ${mb.size}, different ${dif.length}`);
  for (const k of dif.slice(0, 100)) say(`WATER DIFFERENT || main ${ma.get(k) ?? 'none'} || clock ${mb.get(k) ?? 'none'}`);
  expect(ma.size, 'returns on main').toBeGreaterThan(50);
}
