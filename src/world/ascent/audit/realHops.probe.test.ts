// PROBE (arena audit; NOT a gate, skipped unless AUDIT_HOPS=1): THE REAL HOPS against the reach model (closure.ts).
//  (1) FLAT GAPS, edge to edge onto a solid deck or bare earth (movement's reach-logs): the model's own limit, `airAcross`.
//  (2) LEVEL HOPS (the Movement Audit's hoplogs): the model's single-edge test, `edgeSlack` + `arcClear`, from every place on the
//      ground he started from to every place where he came to rest. No relays: one jump, as he made it.
//  (3) SEED 1 and 100, seeded ON the Ronin's gatehouse roof with every seal shut: does the model get past his seal?
// AUDIT_HOPS=1 AUDIT_OUT=<dir> npx vitest run --maxWorkers=1 <this file>
import { describe, expect, it } from 'vitest';
import type { Level } from '../../../core/contract';
import { ascentJourneyDraft } from '../../relief.draft';
import { airAcross, CLOSURE_OPTS, edgeSlack, gapEdge, pathChain, chainArc, reachClosure, REACH } from '../closure';
import { buildJourney } from '../journey';
import { env, files, HERE } from './node';

type V = [number, number, number];
export interface FlatHop { what: string; gap: number; rise: number; onto: 'solid' | 'terrain'; phase: boolean; spin: 'today' | 'new' | 'none'; crossed: string; log: string }
export interface LevelHop { what: string; seed: number; from: V; to: V; near?: number; phase: boolean; spin: 'today' | 'new'; log: string }
const HOPS = () => JSON.parse(files.readFileSync(`${HERE}/realHops.json`, 'utf8')) as { flat: FlatHop[]; level: LevelHop[] };
const r2 = (v: number) => Math.round(v * 100) / 100;

describe.skipIf(!env.AUDIT_HOPS)('PROBE: the real hops', () => {
  it('flat gaps', () => {
    const rows = HOPS().flat.map((h) => {
      const over = h.rise > REACH.airRise;
      const limit = over ? (h.onto === 'terrain' ? 0 : h.rise <= REACH.grab ? airAcross(14, REACH.airRise, 'solid', h.phase) : h.rise <= (h.phase ? REACH.upPhase : REACH.up) ? REACH.wallAcross : 0) : airAcross(14, h.rise, h.onto, h.phase);
      return { ...h, limit: r2(limit), short: r2(h.gap - limit), accepted: h.gap <= limit + 1e-9 };
    });
    files.writeFileSync(`${env.AUDIT_OUT}/hops-flat.json`, JSON.stringify(rows));
    expect(rows.length).toBeGreaterThan(0);
  });

  it('level hops', { timeout: 1_800_000 }, () => {
    const cache = new Map<number, Level>(), out: unknown[] = [];
    for (const h of HOPS().level) {
      const L = cache.get(h.seed) ?? cache.set(h.seed, buildJourney(h.seed)).get(h.seed)!;
      CLOSURE_OPTS.phase = h.phase ? 'always' : 'never';
      const pad = 14, dom = { x0: Math.floor(Math.min(h.from[0], h.to[0]) - pad), x1: Math.ceil(Math.max(h.from[0], h.to[0]) + pad), z0: Math.floor(Math.min(h.from[2], h.to[2]) - pad), z1: Math.ceil(Math.max(h.from[2], h.to[2]) + pad) };
      const cl = reachClosure(L, dom, []);
      // (a start on a narrow top's very edge lies in a cell without a node: the nearest node at his height stands for it)
      const by = cl.near(h.from[0], h.from[2], 2.5).filter((i) => Math.abs(cl.nodes[i].y - h.from[1]) <= 1).sort((p, q) => Math.hypot(cl.nodes[p].x - h.from[0], cl.nodes[p].z - h.from[2]) - Math.hypot(cl.nodes[q].x - h.from[0], cl.nodes[q].z - h.from[2]))[0];
      const S = by === undefined ? [] : [...new Set([by, ...cl.walkFrom([cl.nodes[by]])])];
      const T = cl.near(h.to[0], h.to[2], h.near ?? 1.5).filter((i) => Math.abs(cl.nodes[i].y - h.to[1]) <= (h.near ? 2.5 : 1));
      let best: { h: number; rise: number; clear: boolean; s: number; t: number } | null = null, blocked = 0, ok = 0;
      const score = (e: { h: number; rise: number }) => Math.max(e.h, e.rise);
      for (const s of S) for (const t of T) {
        const e = edgeSlack(cl, s, t);
        if (e.h <= 0 && e.rise <= 0 && !cl.arcClear(s, t)) { blocked++; continue; }
        if (e.h <= 0 && e.rise <= 0) ok++;
        if (!best || score(e) < score(best)) best = { ...e, clear: true, s, t };
      }
      const n = (i: number) => { const q = cl.nodes[i]; return [r2(q.x), r2(q.y), r2(q.z), q.solid ? `${q.solid.tag} ${q.solid.id}` : 'terrain']; };
      const sameGround = T.some((t) => S.includes(t));
      out.push({ ...h, sources: S.length, targets: T.length, sameGround, accepted: ok > 0, pairsAccepted: ok, blocked, best: best && { across: r2(gapEdge(cl.nodes[best.s], cl.nodes[best.t])), rise: r2(cl.nodes[best.t].y - cl.nodes[best.s].y), shortBy: r2(best.h), tooHighBy: r2(best.rise), from: n(best.s), to: n(best.t) } });
    }
    CLOSURE_OPTS.phase = 'auto';
    files.writeFileSync(`${env.AUDIT_OUT}/hops-level.json`, JSON.stringify(out));
  });

  for (const seed of [1, 100])
    it(`seed ${seed}: seeded on the Ronin's gatehouse roof`, { timeout: 1_800_000 }, () => {
      const L = buildJourney(seed), f3 = L.forts.find((f) => f.id === 3)!, seals = L.forts.flatMap((f) => f.seal ?? []);
      const chain = pathChain(ascentJourneyDraft()), S = f3.seal![f3.seal!.length - 1], s0 = chainArc(chain, (S.min.x + S.max.x) / 2, (S.min.z + S.max.z) / 2).s;
      const dom = { x0: -60, x1: 130, z0: 430, z1: 660 };
      const roof = L.solids.filter((s) => /gatehouse/.test(s.tag ?? '') && Math.abs(s.box.max.y - 64) < 0.2 && s.box.min.z > 480 && s.box.max.z < 495);
      const starts = roof.flatMap((s) => Array.from({ length: 9 }, (_, i) => ({ x: s.box.min.x + ((i + 0.5) / 9) * (s.box.max.x - s.box.min.x), y: s.box.max.y, z: (s.box.min.z + s.box.max.z) / 2 })));
      const row: Record<string, unknown> = { seed, roof: roof.map((s) => [s.tag, s.id, s.box]), starts: starts.length };
      for (const [name, phase] of [['without Phase', 'never'], ['as the check runs it', 'auto']] as const) {
        CLOSURE_OPTS.phase = phase;
        const cl = reachClosure(L, dom, starts, seals);
        const past: number[] = [];
        for (let i = 0; i < cl.nodes.length; i++) {
          const n = cl.nodes[i];
          if (!cl.reached[i] || n.z < S.max.z + 1) continue;
          const c = chainArc(chain, n.x, n.z);
          if (c.s > s0 + 2 && c.d < 3) past.push(i);
        }
        const at = (x: number, y: number, z: number, r: number) => cl.near(x, z, r).filter((i) => Math.abs(cl.nodes[i].y - y) < 2.5);
        const hit = (ids: number[]) => ({ places: ids.length, reached: ids.filter((i) => cl.reached[i]).length });
        const ledge = at(70, 65.9, 498, 3.5), beyond = at(74, 61.5, 549, 3.5);
        const first = ledge.find((i) => cl.reached[i]), b = beyond.find((i) => cl.reached[i]);
        row[name] = { surfaces: cl.reached.reduce((a, v) => a + v, 0), phaseZ: r2(cl.phaseZ), ledge: hit(ledge), beyondSeal: hit(beyond), roadPastSeal: past.length, ledgeChain: first === undefined ? null : cl.chain(first), beyondChain: b === undefined ? null : cl.chain(b), roadChain: past.length ? cl.chain(past[0]) : null };
      }
      CLOSURE_OPTS.phase = 'auto';
      files.writeFileSync(`${env.AUDIT_OUT}/hops-roof-s${seed}.json`, JSON.stringify(row));
    });

  // HOW NEAR does the model come to the gatehouse's roof, from everything it reaches past the Empress's seal (the order check's own
  // stage 3: her seal behind him, his shut)? The best single edges onto the roof that it refuses, and by what.
  for (const seed of (env.SEEDS ?? '1,2,3,100').split(',').map(Number))
    it(`seed ${seed}: onto the roof`, { timeout: 1_800_000 }, () => {
      const L = buildJourney(seed), layout = ascentJourneyDraft(), chain = pathChain(layout), forts = L.forts.filter((f) => f.seal?.length), seals = forts.flatMap((f) => f.seal!);
      const arc = forts.map((f) => { const b = f.seal![f.seal!.length - 1]; return chainArc(chain, (b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2).s; });
      const starts: { x: number; y: number; z: number }[] = [];
      for (let q = arc[1] + 6; q <= arc[1] + 24; q += 2) for (let i = 1; i < chain.length; i++) if (chain[i].s >= q) { const a = chain[i - 1], b = chain[i], t = (q - a.s) / Math.max(1e-6, b.s - a.s); starts.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t }); break; }
      const cl = reachClosure(L, layout.bounds, starts, seals);
      const roof = cl.nodes.map((_, i) => i).filter((i) => { const n = cl.nodes[i]; return /gatehouse/.test(n.solid?.tag ?? '') && Math.abs(n.y - 64) < 0.2 && n.z > 480 && n.z < 495; });
      const n = (i: number) => { const q = cl.nodes[i]; return [r2(q.x), r2(q.y), r2(q.z), q.solid ? `${q.solid.tag} ${q.solid.id}` : 'terrain']; };
      const edges: { short: number; across: number; rise: number; clear: boolean; s: number; t: number }[] = [];
      cl.nodes.forEach((q, s) => { if (cl.reached[s] && Math.abs(q.x - 41) < 55 && Math.abs(q.z - 489) < 50) for (const t of roof) { const e = edgeSlack(cl, s, t); if (e.rise <= 0 && e.h < 12) edges.push({ short: e.h, across: gapEdge(q, cl.nodes[t]), rise: cl.nodes[t].y - q.y, clear: false, s, t }); } });
      edges.sort((a, b) => a.short - b.short);
      const open: typeof edges = [], shut: typeof edges = [];
      for (const e of edges) { if (open.length >= 6) break; if (cl.arcClear(e.s, e.t)) open.push({ ...e, clear: true }); else if (shut.length < 4 && e.short <= 0) shut.push(e); }
      const say = (e: (typeof edges)[number]) => ({ shortBy: r2(e.short), across: r2(e.across), rise: r2(e.rise), from: n(e.s), to: n(e.t) });
      const got = roof.find((i) => cl.reached[i]);
      files.writeFileSync(`${env.AUDIT_OUT}/hops-onto-s${seed}.json`, JSON.stringify({ seed, starts: starts.length, reached: cl.reached.reduce((a, v) => a + v, 0), roof: roof.length, roofReached: roof.filter((i) => cl.reached[i]).length, chain: got === undefined ? null : cl.chain(got).slice(-6), nearest: open.map(say), inReachButBlocked: shut.map(say) }));
    });
});
