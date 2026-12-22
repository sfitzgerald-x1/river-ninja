// PROBE (arena audit; NOT a gate, skipped unless AUDIT_CLIMB=1): HOW HIGH A SINGLE LIFT, with no wall, gets a player past each seal
// of the journey. The reach model (closure.ts) lets a flight end at most 4 m up on terrain, and 5.98 m up on a solid (6.61 within
// 4 m of its face); it has no combat. The movement coder measured a charged spin in the air at 6.24 m of feet (6.34 with a dash).
// Here, from everything the model reaches on the player's side (every seal shut), a flight may ALSO end on any standing surface
// ≤ H above its take-off and ≤ ACROSS away edge to edge, its arc clear (the model's own test); then the model runs on from there,
// again and again. H* = the smallest H of the sweep that gets past. Given for several distances (REACHES), the
// largest being the model's farthest reach onto a top 4 m up. (Starts are taken only where the model's own node stands within 0.6 m
// of them in height, on the model's own 1 m lattice: a start under a shut gate otherwise snaps to the roof over it.)
// AUDIT_CLIMB=1 SEEDS=1 npx vitest run --maxWorkers=1 <this file>
import { describe, expect, it } from 'vitest';
import type { Box3 } from '../../../core/math';
import { ascentJourneyDraft } from '../../relief.draft';
import { JOURNEY_STRETCH } from '../../stretch';
import { airAcross, chainArc, gapEdge, pathChain, reachClosure, type Closure } from '../closure';
import { buildJourney } from '../journey';
import { env, files } from './node';

type P = { x: number; y: number; z: number };
const f1 = (v: number) => v.toFixed(1);
const SWEEP = [5, 5.5, 6, 6.34, 6.7, 7.5, 8.5, 10];
const FAR = airAcross(14, 4, 'solid');
/** how far (m, edge to edge) a lift may carry: the answer is given for each */
const REACHES = [4, 8, 12, 16, FAR];
const planD = (b: Box3, x: number, z: number) => Math.hypot(Math.max(b.min.x - x, 0, x - b.max.x), Math.max(b.min.z - z, 0, z - b.max.z));

describe.skipIf(!env.AUDIT_CLIMB)('PROBE: the lift that gets past each seal', () => {
  for (const seed of (env.SEEDS ?? '1').split(',').map(Number))
    it(`seed ${seed}`, { timeout: 3_600_000 }, () => {
      const out = env.AUDIT_OUT ?? '/tmp';
      JOURNEY_STRETCH.on = false; // (the journey as main has it)
      const level = buildJourney(seed);
      JOURNEY_STRETCH.on = true;
      const layout = ascentJourneyDraft();
      const chain = pathChain(layout);
      const forts = level.forts.filter((f) => f.seal?.length);
      const seals = forts.flatMap((f) => f.seal!);
      const last = (k: number) => forts[k].seal![forts[k].seal!.length - 1];
      const arc = forts.map((_, k) => chainArc(chain, (last(k).min.x + last(k).max.x) / 2, (last(k).min.z + last(k).max.z) / 2).s);
      const along = (a: number, b: number): P[] => {
        const r: P[] = [];
        for (let s = a; s <= b; s += 2) for (let i = 1; i < chain.length; i++) if (chain[i].s >= s) { const p = chain[i - 1], q = chain[i], t = (s - p.s) / Math.max(1e-6, q.s - p.s); r.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t, z: p.z + (q.z - p.z) * t }); break; }
        return r;
      };
      const only = env.SEAL ? Number(env.SEAL) : 0;
      console.log(`CLIMB s${seed}: distances ${REACHES.map(f1).join(', ')} m`);
      for (let k = 0; k < forts.length; k++) {
        if (only && only !== k + 1) continue;
        const S = last(k), F = forts[k];
        const past = along(arc[k] + 2, arc[k] + 60);
        const starts: P[] = k === 0 ? [level.spawns.player] : along(arc[k - 1] + 6, arc[k - 1] + 24);
        const whole = reachClosure(level, layout.bounds, starts, seals);
        const g = F.gate ?? F.bounds;
        const dom = { x0: Math.floor(Math.min(S.min.x, g.min.x)) - 70, z0: Math.floor(Math.min(S.min.z, g.min.z)) - 60, x1: Math.ceil(Math.max(S.max.x, g.max.x)) + 70, z1: Math.ceil(S.max.z) + 90 };
        const inDom = (n: P) => n.x > dom.x0 && n.x < dom.x1 && n.z > dom.z0 && n.z < dom.z1;
        const base = whole.nodes.filter((n, i) => whole.reached[i] && inDom(n));
        // (1) the seal's own pieces and the roofs over the gate: each top over the highest ground reached within ACROSS of it
        const over = (b: Box3) => [4, 12, FAR].map((D) => { let y = -Infinity, at: P | null = null; for (const n of base) if (planD(b, n.x, n.z) <= D && n.y < b.max.y - 1 && n.y > y) (y = n.y), (at = n); return at ? `≤ ${f1(D)} m off: ${f1(b.max.y - y)} m over (${f1(at.x)}, ${f1(at.y)}, ${f1(at.z)})` : `≤ ${f1(D)} m off: none`; }).join('; ');
        const nearSeal = level.solids.filter((s) => planD(s.box, (S.min.x + S.max.x) / 2, (S.min.z + S.max.z) / 2) < 12 && s.box.max.y > S.min.y + 3 && s.tag !== 'trunk');
        for (const s of nearSeal) console.log(`CLIMB s${seed} seal ${k + 1} piece ${s.id} ${s.tag} top ${f1(s.box.max.y)}: ${over(s.box)}`);
        console.log(`CLIMB s${seed} seal ${k + 1} door top ${f1(S.max.y)}: ${over(S)}`);
        if (F.gate) {
          const G = F.gate;
          const roofs = level.solids.filter((s) => planD(s.box, (G.min.x + G.max.x) / 2, (G.min.z + G.max.z) / 2) < 6 && s.box.max.y >= G.max.y - 0.1);
          const front = base.filter((n) => n.z < G.min.z && planD(G, n.x, n.z) <= 12);
          const hi = front.reduce((a, n) => Math.max(a, n.y), -Infinity), lo = front.reduce((a, n) => Math.min(a, n.y), Infinity);
          console.log(`CLIMB s${seed} fort ${F.id} gate foot ${f1(G.min.y)}, door top ${f1(G.max.y)}; ground in front (≤ 12 m) ${f1(lo)}…${f1(hi)}; roofs over it: ${roofs.map((s) => `${s.id} ${s.tag} top ${f1(s.box.max.y)} = ${f1(s.box.max.y - G.min.y)} over the gate's foot, ${over(s.box)}`).join(' | ')}`);
        }
        // (2) the sweep, in three cases: as main's order check (gates open, no barrier); round the court (his court's box blocked);
        // from inside his fight (gate and barrier up)
        const wards = (F as { wards?: Box3[] }).wards ?? [];
        const block: Box3 = { min: { x: F.bounds.min.x, y: F.bounds.min.y - 5, z: F.bounds.min.z }, max: { x: F.bounds.max.x, y: F.bounds.max.y + 60, z: F.bounds.max.z } };
        const C = F.courtyard;
        const inside: P[] = [];
        for (let x = C.min.x + 1; x < C.max.x; x += 3) for (let z = C.min.z + 1; z < C.max.z; z += 3) inside.push({ x, z, y: C.min.y + 0.5 });
        const inB = (n: P, b: Box3) => n.x > b.min.x - 0.5 && n.x < b.max.x + 0.5 && n.z > b.min.z - 0.5 && n.z < b.max.z + 0.5;
        const cases: [string, P[], Box3[]][] = [['open', base, seals]];
        if (F.gate) cases.push(['round the court', base.filter((n) => !inB(n, block)), [...seals, block]], ['inside the fight', inside, [...seals, F.gate, ...wards]]);
        const seeds = (cl: Closure, ps: P[]) => ps.filter((p) => cl.near(p.x, p.z, 0.75).some((i) => Math.abs(cl.nodes[i].x - p.x) <= 0.5 && Math.abs(cl.nodes[i].z - p.z) <= 0.5 && Math.abs(cl.nodes[i].y - p.y) < 0.6));
        for (const [name, from0, extra] of cases) {
          const blank = reachClosure(level, dom, [], extra);
          const from = seeds(blank, from0);
          const count = blank.nodes.length;
          for (const D of REACHES) {
            let cl: Closure = reachClosure(level, dom, from, extra);
            const surf0 = cl.reached.reduce((a, v) => a + v, 0);
            const hop = new Map<number, string>();
            const tried = new Float64Array(count);
            let res = `> ${SWEEP[SWEEP.length - 1]}`, how = '';
            const places: string[] = [];
            const pastHit = () => past.map((p) => cl.near(p.x, p.z, 2.2).find((i) => cl.reached[i] && Math.abs(cl.nodes[i].x - p.x) <= 1.5 && Math.abs(cl.nodes[i].z - p.z) <= 1.5 && cl.nodes[i].y >= p.y - 2)).find((i) => i !== undefined);
            if (pastHit() !== undefined) (res = 'no lift needed'), (how = cl.chain(pastHit()!).slice(-8).join(' → '));
            else
              sweep: for (const H of SWEEP) {
                for (let it = 0; it < 12; it++) {
                  if (cl.nodes.length !== count) throw new Error('nodes differ between closures');
                  const live = cl.reached.slice();
                  const add: number[] = [];
                  for (let j = 0; j < count; j++) {
                    if (live[j]) continue;
                    const v = cl.nodes[j];
                    if (v.solid && Math.min(v.solid.box.max.x - v.solid.box.min.x, v.solid.box.max.z - v.solid.box.min.z) < 0.3) continue;
                    // (what the model already allows needs no lift: 4 m up onto terrain, 5.98 onto a solid)
                    const lo = v.solid ? 5.98 : 4;
                    if (lo >= H) continue;
                    let best = -1, bg = Infinity;
                    for (const i of cl.near(v.x, v.z, D + 1.6)) {
                      if (!live[i]) continue;
                      const u = cl.nodes[i], dy = v.y - u.y;
                      if (dy <= Math.max(lo, tried[i]) || dy > H + 1e-6) continue;
                      const ge = gapEdge(u, v);
                      if (ge > D || ge >= bg || !cl.arcClear(i, j)) continue;
                      best = i;
                      bg = ge;
                    }
                    if (best < 0) continue;
                    add.push(j);
                    const u = cl.nodes[best];
                    hop.set(j, `LIFT ${(v.y - u.y).toFixed(2)} m up, ${bg.toFixed(1)} m across, from (${f1(u.x)}, ${f1(u.y)}, ${f1(u.z)})${u.solid ? ` ${u.solid.tag}` : ''} to (${f1(v.x)}, ${f1(v.y)}, ${f1(v.z)})${v.solid ? ` ${v.solid.tag} ${v.solid.id}` : ' ground'}`);
                    if (H <= 6.7 && places.length < 12) places.push(hop.get(j)!);
                  }
                  for (let i = 0; i < count; i++) if (live[i]) tried[i] = H;
                  if (!add.length) break;
                  const st = [...cl.nodes.filter((_, i) => live[i]), ...add.map((i) => cl.nodes[i])];
                  cl = reachClosure(level, dom, st, extra);
                  const hit = pastHit();
                  if (hit !== undefined) {
                    res = `${H}`;
                    let r = hit;
                    while (cl.parent[r] >= 0) r = cl.parent[r];
                    how = `${hop.get(r) ?? '(start)'} ⇒ ${cl.chain(hit).slice(0, 5).join(' → ')}`;
                    break sweep;
                  }
                }
              }
            const row = { seed, seal: k + 1, case: name, across: +D.toFixed(1), lift: res, how, places, starts: `${from.length} of ${from0.length}`, surf0 };
            files.appendFileSync(`${out}/climb.ndjson`, JSON.stringify(row) + '\n');
            console.log(`CLIMB s${seed} seal ${k + 1} ${name}, ≤ ${f1(D)} m across: lift ${res}${how ? ` | ${how}` : ''} | starts ${row.starts}, ${surf0} surfaces${D === FAR && places.length ? ` | places a lift ≤ 6.7 m adds: ${places.join(' ; ')}` : ''}`);
          }
        }
      }
      expect(forts.length).toBe(3);
    });
});
