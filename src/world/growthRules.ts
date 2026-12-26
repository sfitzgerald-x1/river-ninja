// THE RULES FOR GROUND THAT SLOWS (the Mechanics Lead, 2026-12-22), for both ways of laying it: a `Growth` (contract: Level.growths) and
// 'thicket' zones flagged `dense`. They exist because two faults passed unseen: rows of 4 m boxes slow a quarter of what they should
// (depth counts to the nearest side of ONE box, so every seam is a way through), and a 3 m top is a hurdle he jumps.
//   growths — ids are unique; the outline is a simple polygon; every trail named resolves to exactly one path of ≥ 2 points; never the
//     same ground as a dense hunt;
//   both — none over a boss's arena, a shrine's rest ground or the spawn; no seam: wherever he stands farther than 2.5 m from every
//     trail, clearing and outer edge, the growth is at full effect;
//   boxes — the top is ≥ 8 m over the ground under it, everywhere he can stand.
// The share of the ground at full effect is REPORTED, never judged: every edge has its ramp, so a winding trail's wood reaches about a
// half and a compact block nine tenths. Under 40 % it is a ribbon, all ramp: a WARNING, for its coder to explain.
import type { Level, Zone } from '../core/contract';
import { MAX_WALK_SLOPE_DEG } from '../core/contract';
import { Heightfield } from '../core/terrain';

export const GROWTH_RULES = { full: 2.5, ribbon: 0.4, cap: 4, trailHalf: 2.5, top: 8, rest: 3, step: 1, seamSlack: 0.5 } as const;

type P = { x: number; z: number };
interface Ground { bounds: readonly P[]; trails: readonly string[]; trailHalf?: number; clearings?: readonly { pos: P; radius: number }[]; glades?: readonly { pos: P; radius: number }[] }

const segD = (x: number, z: number, a: P, b: P): number => {
  const ex = b.x - a.x, ez = b.z - a.z, l = ex * ex + ez * ez;
  const t = l > 0 ? Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.z) * ez) / l)) : 0;
  return Math.hypot(a.x + t * ex - x, a.z + t * ez - z);
};
export const insidePolygon = (B: readonly P[], x: number, z: number): boolean => {
  let c = false;
  for (let i = 0, j = B.length - 1; i < B.length; j = i++) if (B[i].z > z !== B[j].z > z && x < ((B[j].x - B[i].x) * (z - B[i].z)) / (B[j].z - B[i].z) + B[i].x) c = !c;
  return c;
};
/** how deep a point lies in a growth (or a dense hunt): the contract's geometry, for a body on the ground */
export function growthDepth(level: Level, g: Ground, x: number, z: number): number {
  if (!insidePolygon(g.bounds, x, z)) return 0;
  let d: number = GROWTH_RULES.cap;
  for (let i = 0, j = g.bounds.length - 1; i < g.bounds.length; j = i++) d = Math.min(d, segD(x, z, g.bounds[i], g.bounds[j]));
  for (const c of [...(g.clearings ?? []), ...(g.glades ?? [])]) d = Math.min(d, Math.hypot(x - c.pos.x, z - c.pos.z) - c.radius);
  for (const id of g.trails) {
    const p = level.paths?.find((q) => q.id === id)?.points ?? [];
    for (let k = 1; k < p.length; k++) d = Math.min(d, segD(x, z, p[k - 1], p[k]) - (g.trailHalf ?? GROWTH_RULES.trailHalf));
  }
  return Math.max(0, d);
}

const isDense = (z: Zone): boolean => z.kind === 'thicket' && z.dense === true;
const boxDepth = (z: Zone, x: number, y: number, q: number): number =>
  y >= z.box.max.y || y < z.box.min.y ? 0 : Math.max(0, Math.min(GROWTH_RULES.cap, x - z.box.min.x, z.box.max.x - x, q - z.box.min.z, z.box.max.z - q));

/** boxes that touch or overlap are one wood */
function woods(zones: readonly Zone[]): Zone[][] {
  const left = new Set(zones), out: Zone[][] = [];
  for (const first of zones) {
    if (!left.delete(first)) continue;
    const wood = [first];
    for (let i = 0; i < wood.length; i++)
      for (const z of [...left]) if (z.box.min.x <= wood[i].box.max.x && z.box.max.x >= wood[i].box.min.x && z.box.min.z <= wood[i].box.max.z && z.box.max.z >= wood[i].box.min.z) left.delete(z), wood.push(z);
    out.push(wood);
  }
  return out;
}

const crosses = (a: P, b: P, c: P, d: P): boolean => {
  const o = (p: P, q: P, r: P) => Math.sign((q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x));
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
};

export interface GrowthShare { what: string; /** m² he can stand on in it */ area: number; /** the part of it at full effect */ full: number; /** the part of the slow-down he gets on average */ mean: number }

/** Every breach of the rules, and what share of each growth's ground is at full effect. */
export function growthReport(level: Level): { problems: string[]; warnings: string[]; shares: GrowthShare[] } {
  const R = GROWTH_RULES, problems: string[] = [], shares: GrowthShare[] = [];
  const growths = level.growths ?? [], hunts = (level.hunts ?? []).filter((h) => h.denseOffTrail === true), dense = level.zones.filter(isDense);
  if (!growths.length && !dense.length) return { problems, warnings: [], shares };
  const hf = new Heightfield(level.terrain);
  const stands = (x: number, z: number) => hf.slopeDeg(x, z) <= MAX_WALK_SLOPE_DEG;
  const f1 = (v: number) => v.toFixed(1);
  // ground that must stay clear: a point grid over each boss's arena, and discs round the shrines and the spawn
  const clear: { what: string; at: P[] }[] = [];
  const disc = (c: P): P[] => { const out: P[] = []; for (let x = -R.rest; x <= R.rest; x++) for (let z = -R.rest; z <= R.rest; z++) if (Math.hypot(x, z) <= R.rest) out.push({ x: c.x + x, z: c.z + z }); return out; };
  for (const f of level.forts) {
    if (!level.spawns.enemies.some((e) => e.id === f.bossSpawnId)) continue;
    const at: P[] = [];
    for (let x = f.courtyard.min.x + 0.5; x < f.courtyard.max.x; x++) for (let z = f.courtyard.min.z + 0.5; z < f.courtyard.max.z; z++) at.push({ x, z });
    clear.push({ what: `the arena of fort ${f.id}`, at });
  }
  for (const c of level.checkpoints) if (c.shrine) clear.push({ what: `the rest ground of shrine '${c.name ?? c.id}'`, at: disc(c.pos) });
  clear.push({ what: 'the spawn', at: disc(level.spawns.player) });
  const keepsClear = (what: string, depth: (x: number, z: number) => number) => {
    for (const c of clear) { const p = c.at.find((q) => depth(q.x, q.z) > 0); if (p) problems.push(`${what}: grows over ${c.what} at (${f1(p.x)}, ${f1(p.z)})`); }
  };

  // --- growths
  const ids = new Set<number>();
  for (const g of growths) {
    const what = `growth ${g.id}`;
    if (ids.has(g.id)) problems.push(`growth: duplicate id ${g.id}`);
    ids.add(g.id);
    const B = g.bounds;
    if (B.length < 3) { problems.push(`${what}: its outline has ${B.length} corners (≥ 3)`); continue; }
    for (let i = 0; i < B.length; i++) for (let j = i + 1; j < B.length; j++) if (crosses(B[i], B[(i + 1) % B.length], B[j], B[(j + 1) % B.length])) problems.push(`${what}: its outline crosses itself (sides ${i} and ${j})`);
    for (const id of g.trails) {
      const p = (level.paths ?? []).filter((q) => q.id === id);
      if (p.length !== 1) problems.push(`${what}: trail '${id}' names ${p.length} paths (exactly one)`);
      else if (p[0].points.length < 2) problems.push(`${what}: trail '${id}' has ${p[0].points.length} point(s) (≥ 2)`);
    }
    keepsClear(what, (x, z) => growthDepth(level, g, x, z));
    let area = 0, full = 0, mean = 0;
    const shared = new Map<number, P>();
    const [x0, x1, z0, z1] = [Math.min(...B.map((p) => p.x)), Math.max(...B.map((p) => p.x)), Math.min(...B.map((p) => p.z)), Math.max(...B.map((p) => p.z))];
    for (let x = x0 + R.step / 2; x < x1; x += R.step)
      for (let z = z0 + R.step / 2; z < z1; z += R.step) {
        const d = growthDepth(level, g, x, z);
        if (!(d > 0) || !stands(x, z)) continue;
        area += R.step * R.step;
        mean += Math.min(1, d / R.full) * R.step * R.step;
        if (d >= R.full) full += R.step * R.step;
        for (const h of hunts) if (!shared.has(h.id) && growthDepth(level, h, x, z) > 0) shared.set(h.id, { x, z });
      }
    for (const [id, p] of shared) problems.push(`${what}: the same ground as dense hunt ${id} at (${f1(p.x)}, ${f1(p.z)}): one or the other`);
    if (!area) problems.push(`${what}: no ground he can stand on in it`);
    else shares.push({ what, area, full: full / area, mean: mean / area });
  }

  // --- dense thickets laid as boxes
  for (const wood of woods(dense)) {
    const what = `dense thicket '${wood[0].tag ?? wood[0].id}' (${wood.length} boxes)`;
    const depth = (x: number, z: number) => { const y = hf.height(x, z) + 0.02; let d = 0; for (const b of wood) d = Math.max(d, boxDepth(b, x, y, z)); return d; };
    const within = (x: number, z: number) => wood.some((b) => x >= b.box.min.x && x <= b.box.max.x && z >= b.box.min.z && z <= b.box.max.z);
    for (const b of wood) {
      let low: { x: number; z: number; over: number } | null = null;
      for (let x = b.box.min.x + 0.25; x < b.box.max.x; x += 0.5) for (let z = b.box.min.z + 0.25; z < b.box.max.z; z += 0.5) { const over = b.box.max.y - hf.height(x, z); if (over < R.top && (!low || over < low.over) && stands(x, z)) low = { x, z, over }; }
      if (low) problems.push(`zone ${b.id}: its top is ${f1(low.over)} m over the ground at (${f1(low.x)}, ${f1(low.z)}) (≥ ${R.top}: he jumps 3.8)`);
    }
    keepsClear(what, depth);
    // (inside: the wood reaches 2.5 m and a sampling step on every way)
    const ring = Array.from({ length: 16 }, (_, k) => [Math.cos((k * Math.PI) / 8), Math.sin((k * Math.PI) / 8)] as const);
    let area = 0, full = 0, mean = 0, seams = 0;
    let first: { x: number; z: number; d: number } | null = null;
    const [x0, x1, z0, z1] = [Math.min(...wood.map((b) => b.box.min.x)), Math.max(...wood.map((b) => b.box.max.x)), Math.min(...wood.map((b) => b.box.min.z)), Math.max(...wood.map((b) => b.box.max.z))];
    for (let x = x0 + R.step / 2; x < x1; x += R.step)
      for (let z = z0 + R.step / 2; z < z1; z += R.step) {
        if (!within(x, z) || !stands(x, z)) continue;
        const d = depth(x, z);
        area++;
        mean += Math.min(1, d / R.full);
        if (d >= R.full) full++;
        // (a round corner costs a square box a little depth: `seamSlack`)
        else if (d < R.full - R.seamSlack && [1.25, 2.5, 3.5].every((r) => ring.every(([a, b]) => within(x + a * r, z + b * r)))) { seams++; if (!first || d < first.d) first = { x, z, d }; }
      }
    if (first) problems.push(`${what}: a seam: ${f1(first.d)} m deep at (${f1(first.x)}, ${f1(first.z)}), over 2.5 m from its edge (${seams} m² in all): lay fewer, larger, overlapping boxes`);
    if (area) shares.push({ what, area, full: full / area, mean: mean / area });
  }
  const warnings = shares.filter((s) => s.full < R.ribbon).map((s) => `${s.what}: only ${Math.round(s.full * 100)} % of its ground is at full effect (under ${R.ribbon * 100} %: all edge)`);
  return { problems, warnings, shares };
}

export const growthProblems = (level: Level): string[] => growthReport(level).problems;
