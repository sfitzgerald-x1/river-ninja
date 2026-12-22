// PROBE (arena audit; NOT a gate, skipped unless AUDIT_LINES=1): what `lineProblems` (ascent/lines.ts) visits and reports — its
// routes, moves and seal tests — on the journey (its own layout passed in) and on today's layout.
// AUDIT_LINES=1 SEEDS=1,2,3 npx vitest run --maxWorkers=1 <this file>
import { describe, expect, it } from 'vitest';
import type { Level } from '../../../core/contract';
import { PhysicsWorld } from '../../../core/physics';
import { ascentJourneyDraft } from '../../relief.draft';
import { buildAscent } from '../build';
import { buildJourney } from '../journey';
import { ASCENT, type AscentLayout } from '../layout';
import { lineProblems, linesOf } from '../lines';
import { env } from './node';

function report(name: string, level: Level, layout: AscentLayout) {
  const routes = level.routes ?? [];
  const seals = level.forts.flatMap((f) => (f.seal ?? []).map((b) => ({ f: f.id, b })));
  const moves = routes.reduce((n, r) => n + r.moves.length, 0);
  let near = Infinity, where = '';
  for (const r of routes) {
    let a = r.start;
    for (const m of r.moves) {
      for (let i = 0; i <= 20; i++) {
        const x = a.x + ((m.at.x - a.x) * i) / 20, z = a.z + ((m.at.z - a.z) * i) / 20;
        for (const { f, b } of seals) { const d = Math.hypot(Math.max(b.min.x - x, 0, x - b.max.x), Math.max(b.min.z - z, 0, z - b.max.z)); if (d < near) (near = d), (where = `line ${r.id} (${m.move}) to fort ${f}'s seal`); }
      }
      a = m.at;
    }
  }
  console.log(`LINES ${name}: routes ${routes.length}, moves ${moves}, seals ${seals.length} (forts ${seals.map((q) => q.f).join(',')}), move × seal tests ${moves * seals.length}, pickups ${(level.pickups ?? []).length}, builder's line info ${linesOf(level).length}; nearest move to a seal ${Number.isFinite(near) ? `${near.toFixed(1)} m: ${where}` : 'none'}`);
  for (const r of routes) console.log(`LINES ${name}   line ${r.id} ${r.kind} leg ${(r as { leg?: number }).leg ?? '-'} mandatory ${!!r.mandatory} moves ${r.moves.map((m) => m.move).join('+')} (${r.start.x.toFixed(1)}, ${r.start.y.toFixed(1)}, ${r.start.z.toFixed(1)}) → (${r.end.x.toFixed(1)}, ${r.end.y.toFixed(1)}, ${r.end.z.toFixed(1)})`);
  const p = lineProblems(level, new PhysicsWorld(level), layout);
  console.log(`LINES ${name}   problems ${p.length}${p.length ? `:\n${p.map((q) => `LINES ${name}     ${q}`).join('\n')}` : ''}`);
}
describe.skipIf(!env.AUDIT_LINES)('PROBE: the line rules, what they visit', () => {
  for (const seed of (env.SEEDS ?? '1').split(',').map(Number))
    it(`seed ${seed}`, { timeout: 3_600_000 }, () => {
      report(`journey s${seed}`, buildJourney(seed), ascentJourneyDraft());
      report(`today s${seed}`, buildAscent(seed), ASCENT);
      expect(true).toBe(true);
    });
});
