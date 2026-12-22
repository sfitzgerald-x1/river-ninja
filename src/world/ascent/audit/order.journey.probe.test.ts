// PROBE (arena audit; NOT a gate, skipped unless AUDIT_ORDER=1): `ascentOrder` (ascent/validate.ts) re-done on the JOURNEY with
// the journey's OWN path and bounds — main's runs on it with today's path (`beyondSeal` → `pathChain()` = ASCENT) and today's
// bounds (z ≤ 305). Same closure, same starts and hit rule; plus, per stage, what it actually looked at:
//   made       probe points on the journey's path, 2 … 40 m past the seal
//   standable  of those, the ones with a standing surface the hit rule would accept (reached or not). 0 = NOT CHECKED
//   control    with THIS seal open and the start just before it, how many of them are reached. 0 = NOT CHECKED (blind)
// AUDIT_ORDER=1 SEEDS=1 AUDIT_OUT=<dir> npx vitest run --maxWorkers=1 <this file>
import { appendFileSync, mkdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Level } from '../../../core/contract';
import type { Box3 } from '../../../core/math';
import { ascentJourneyDraft } from '../../relief.draft';
import { chainArc, pathChain, reachClosure, type Closure } from '../closure';
import { buildJourney } from '../journey';
import { ASCENT } from '../layout';

type P = { x: number; y: number; z: number };
const f1 = (v: number) => v.toFixed(1);
const show = (p: P) => `(${f1(p.x)}, ${f1(p.y)}, ${f1(p.z)})`;
const mid = (b: Box3) => ({ x: (b.min.x + b.max.x) / 2, z: (b.min.z + b.max.z) / 2 });
type Chain = ReturnType<typeof pathChain>;
/** the chain's points from arc a to arc b, every 2 m (as `beyondSeal`) */
function along(chain: Chain, a: number, b: number): P[] {
  const out: P[] = [];
  for (let s = a; s <= b + 1e-9; s += 2)
    for (let i = 1; i < chain.length; i++)
      if (chain[i].s >= s) {
        const p = chain[i - 1], q = chain[i];
        const t = (s - p.s) / Math.max(1e-6, q.s - p.s);
        if (s >= 0) out.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t, z: p.z + (q.z - p.z) * t });
        break;
      }
  return out;
}
const inProbe = (n: P, p: P) => n.x >= p.x - 1.5 && n.x <= p.x + 1.5 && n.z >= p.z - 1.5 && n.z <= p.z + 1.5 && n.y >= p.y - 2; // (main's hit rule)
function look(cl: Closure, ps: P[]) {
  let standable = 0;
  const hits: { p: P; i: number }[] = [];
  for (const p of ps) {
    const ns = cl.near(p.x, p.z, 2.2).filter((i) => inProbe(cl.nodes[i], p));
    if (ns.length) standable++;
    const r = ns.find((i) => cl.reached[i]);
    if (r !== undefined) hits.push({ p, i: r });
  }
  return { standable, hits };
}
const standsAt = (cl: Closure, ps: P[]) => ps.filter((p) => cl.near(p.x, p.z, 1).some((i) => Math.abs(cl.nodes[i].y - p.y) < 2)).length;

export function orderStages(level: Level) {
  const layout = ascentJourneyDraft();
  const chain = pathChain(layout);
  const today = pathChain(ASCENT);
  const B = layout.bounds;
  const forts = level.forts.filter((f) => f.seal?.length);
  const seals = forts.flatMap((f) => f.seal!);
  const last = (k: number) => forts[k].seal![forts[k].seal!.length - 1];
  const road = (level.paths ?? []).flatMap((q) => q.points.slice(1).map((b, i) => [q.points[i], b] as const));
  const toRoad = (p: P) => Math.min(...road.map(([a, b]) => { const dx = b.x - a.x, dz = b.z - a.z, L = dx * dx + dz * dz; const t = L ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / L)) : 0; return Math.hypot(a.x + dx * t - p.x, a.z + dz * t - p.z); }));
  const arc = forts.map((_, k) => chainArc(chain, mid(last(k)).x, mid(last(k)).z));
  return { layout, B, forts, run: function* () {
    for (let k = 0; k < forts.length; k++) {
      const t0 = performance.now();
      const S = last(k), c = mid(S), s0 = arc[k].s;
      const probes = along(chain, s0 + 2, s0 + 40);
      const starts: P[] = k === 0 ? [level.spawns.player] : along(chain, arc[k - 1].s + 6, arc[k - 1].s + 24);
      const cl = reachClosure(level, B, starts, seals);
      const L = look(cl, probes);
      // the whole stretch up to the next seal (or the path's end): a way past that rejoins the road further on
      const far = look(cl, along(chain, s0 + 2, k + 1 < forts.length ? arc[k + 1].s - 4 : chain[chain.length - 1].s));
      const farMade = along(chain, s0 + 2, k + 1 < forts.length ? arc[k + 1].s - 4 : chain[chain.length - 1].s).length;
      const secs = (performance.now() - t0) / 1000;
      // POSITIVE CONTROL: this seal open, from the road 6 … 30 m before it: the same probes must be reached
      const dom = { x0: c.x - 60, z0: c.z - 60, x1: c.x + 60, z1: c.z + 60 };
      const before = along(chain, Math.max(0, s0 - 30), s0 - 6);
      const ctl = look(reachClosure(level, dom, before, seals.filter((b) => !forts[k].seal!.includes(b))), probes);
      const today0 = chainArc(today, c.x, c.z);
      // what main's own call looks at here: its points past this seal (today's path) and how many lie in today's bounds near the seal
      const mains = along(today, today0.s + 2, today0.s + 40);
      // a second set, not from the layout: the road the level DRAWS (Level.paths, every 2 m) past this seal and before the next
      const s1 = k + 1 < forts.length ? arc[k + 1].s - 4 : Infinity;
      const drawn: P[] = [];
      for (const [u, v] of road) {
        const n = Math.max(1, Math.ceil(Math.hypot(v.x - u.x, v.z - u.z) / 2));
        for (let i = 0; i <= n; i++) {
          const q = { x: u.x + ((v.x - u.x) * i) / n, y: u.y + ((v.y - u.y) * i) / n, z: u.z + ((v.z - u.z) * i) / n };
          const at = chainArc(chain, q.x, q.z).s;
          if (at > s0 + 4 && at < s1 && !forts.some((g) => q.x > g.bounds.min.x && q.x < g.bounds.max.x && q.z > g.bounds.min.z && q.z < g.bounds.max.z)) drawn.push(q);
        }
      }
      const D = look(cl, drawn);
      const offRoad = probes.map((q) => ({ q, d: toRoad(q) })).filter((e) => e.d > 3);
      const row: Record<string, unknown> = {
        stage: k + 1, fort: forts[k].name, from: k === 0 ? 'the spawn' : `past seal ${k}`, seal: [S.min, S.max].map(show).join(' … '), sealToPath: +arc[k].d.toFixed(2),
        made: probes.length, inBounds: probes.filter((p) => p.x > B.x0 && p.x < B.x1 && p.z > B.z0 && p.z < B.z1).length, standable: L.standable, probeToDrawnRoad: +Math.max(...probes.map(toRoad)).toFixed(2),
        startsMade: starts.length, startsStanding: standsAt(cl, starts), surfaces: cl.reached.reduce((a, v) => a + v, 0), nodes: cl.nodes.length,
        reached: L.hits.length, farMade, farStandable: far.standable, farReached: far.hits.length,
        control: ctl.hits.length, first: probes[0] && show(probes[0]), lastProbe: probes.length ? show(probes[probes.length - 1]) : null, seconds: +secs.toFixed(1),
        drawnMade: drawn.length, drawnStandable: D.standable, drawnReached: D.hits.length,
        offRoad: offRoad.length ? `${offRoad.length} probes > 3 m off the drawn road, ${show(offRoad[0].q)} … ${show(offRoad[offRoad.length - 1].q)}, on layout path(s) ${[...new Set(offRoad.map((e) => layout.paths.map((pp) => ({ id: pp.id, d: Math.min(...pp.points.slice(1).map((v, i) => { const u = pp.points[i], dx = v[0] - u[0], dz = v[2] - u[2], LL = dx * dx + dz * dz, t = LL ? Math.max(0, Math.min(1, ((e.q.x - u[0]) * dx + (e.q.z - u[2]) * dz) / LL)) : 0; return Math.hypot(u[0] + dx * t - e.q.x, u[2] + dz * t - e.q.z); })) })).sort((m, n) => m.d - n.d)[0].id))].join(',')}` : 'none',
        mainStandable: look(cl, mains).standable,
        mainMade: mains.length, mainPointsNearSeal: mains.filter((p) => Math.hypot(p.x - c.x, p.z - c.z) < 45).length, mainSealInItsBounds: c.z < ASCENT.bounds.z1,
      };
      row.verdict = !L.standable || !ctl.hits.length || !row.startsStanding ? 'NOT CHECKED' : L.hits.length || far.hits.length || D.hits.length ? 'REACHED' : 'not reached';
      const hit = L.hits[0] ?? far.hits[0] ?? D.hits[0];
      if (hit) {
        row.at = show(hit.p);
        row.chain = cl.chain(hit.i);
        // is it a way past WITHOUT the fight? (a) round the court: his court's box blocked; (b) out of the court with gate and wards up
        const f = forts[k] as (typeof forts)[number] & { wards?: Box3[] };
        const block: Box3 = { min: { x: f.bounds.min.x, y: f.bounds.min.y - 5, z: f.bounds.min.z }, max: { x: f.bounds.max.x, y: f.bounds.max.y + 60, z: f.bounds.max.z } };
        const a = reachClosure(level, B, starts, [...seals, block]);
        const la = look(a, along(chain, s0 + 2, k + 1 < forts.length ? arc[k + 1].s - 4 : chain[chain.length - 1].s));
        row.aroundCourt = la.hits.length;
        if (la.hits.length) row.aroundChain = a.chain(la.hits[0].i);
        const C = f.courtyard;
        const ins: P[] = [];
        for (let x = C.min.x + 1; x < C.max.x; x += 3) for (let z = C.min.z + 1; z < C.max.z; z += 3) ins.push({ x, z, y: C.min.y + 0.5 });
        const b = reachClosure(level, B, ins, [...seals, ...(f.gate ? [f.gate] : []), ...(f.wards ?? [])]);
        const lb = look(b, along(chain, s0 + 2, k + 1 < forts.length ? arc[k + 1].s - 4 : chain[chain.length - 1].s));
        row.outOfFight = lb.hits.length;
        row.fightHasBarrier = !!f.gate || !!f.wards?.length;
        if (lb.hits.length) row.outChain = b.chain(lb.hits[0].i);
      }
      yield row;
    }
  } };
}

describe.skipIf(!process.env.AUDIT_ORDER)('PROBE: the whole-map order on the journey, by its own path and bounds', () => {
  for (const seed of (process.env.SEEDS ?? '1').split(',').map(Number))
    it(`seed ${seed}`, { timeout: 3_600_000 }, () => {
      const OUT = process.env.AUDIT_OUT ?? '/tmp';
      mkdirSync(OUT, { recursive: true });
      const O = orderStages(buildJourney(seed));
      console.log(`ORDER s${seed}: bounds x ${O.B.x0}…${O.B.x1}, z ${O.B.z0}…${O.B.z1} (main uses z ${ASCENT.bounds.z0}…${ASCENT.bounds.z1}); sealed forts ${O.forts.map((f) => f.id).join(',')}`);
      let n = 0;
      for (const row of O.run()) {
        n++;
        appendFileSync(`${OUT}/order.ndjson`, JSON.stringify({ seed, ...row }) + '\n');
        console.log(`ORDER s${seed} ${JSON.stringify(row)}`);
      }
      expect(n).toBe(O.forts.length);
    });
});
