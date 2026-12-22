// PROBE (arena audit, fact-finding; NOT a gate, skipped unless AUDIT_LIVE=1): the 12 'dead-end' cells of the Ronin's shrine,
// a real player standing in each for 30 s of the real fight. One JSON line per run in $AUDIT_OUT/live-s<seed>.ndjson.
// AUDIT_LIVE=1 SEEDS=1 PHASES=1,2,3 ESCORTS=alive,dead LOOKS=centre CELLS=0-11 npx vitest run --maxWorkers=1 <this file>
import { appendFileSync, mkdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { liveLevel, runCell, standIn, type Cfg, type Look } from './roninShrine.live.kit';

const list = (k: string, d: string) => (process.env[k] ?? d).split(',');
const OUT = process.env.AUDIT_OUT ?? '/tmp';
export const CELLS = [[33.5, 518.5], [33.5, 519.5], [34.5, 518.5], [34.5, 519.5], [35.5, 518.5], [35.5, 519.5], [56.5, 518.5], [57.5, 518.5], [57.5, 519.5], [58.5, 518.5], [58.5, 519.5], [59.5, 492.5]].map(([x, z]) => ({ x, z }));
const pick = (() => { const s = process.env.CELLS; if (!s) return CELLS.map((_, i) => i); const [a, b] = s.split('-').map(Number); return CELLS.map((_, i) => i).filter((i) => i >= a && i <= (b ?? a)); })();
const f1 = (v: number | null | undefined) => (v === null || v === undefined ? 'none' : v.toFixed(2));

describe.skipIf(!process.env.AUDIT_LIVE)("PROBE: standing in the Ronin's dead-end cells, live", () => {
  for (const seed of list('SEEDS', '1').map(Number))
    it(`seed ${seed}`, { timeout: 3_600_000 }, () => {
      mkdirSync(OUT, { recursive: true });
      const level = liveLevel(seed);
      if (process.env.STAND !== '0') for (const i of pick) { const s = standIn(level, CELLS[i], 52); console.log(`STAND s${seed} c${i} (${CELLS[i].x},${CELLS[i].z}): grounded ${s.grounded} drift ${s.drift.toFixed(3)} y ${s.y.toFixed(2)} on ${s.on}`); }
      const lines: string[] = [];
      for (const i of pick)
        for (const phase of list('PHASES', '1,2,3').map(Number))
          for (const escorts of list('ESCORTS', 'alive,dead'))
            for (const look of list('LOOKS', 'centre')) {
              const w0 = Date.now();
              const r = runCell(level, CELLS[i], { phase, escorts, look: look as Look } as Cfg);
              const ms = Date.now() - w0;
              appendFileSync(`${OUT}/live-s${seed}.ndjson`, JSON.stringify({ seed, i, phase, escorts, look, ms, ...r }) + '\n');
              if (!r.ok) { lines.push(`s${seed} c${i} P${phase} ${escorts} ${look}: NOT RUN — ${r.failedAt}`); continue; }
              lines.push(`s${seed} c${i} P${phase} ${escorts} ${look}: tell ${f1(r.firstTell?.t)} (${r.firstTell?.who}) hit ${f1(r.firstHit?.t)} (${r.firstHit?.who}) | ronin tell ${f1(r.firstRoninTell)} hit ${f1(r.firstRoninHit)} | n ${r.nTells}/${r.nHits} dmg ${r.dmg} dead@${f1(r.deadAt < 0 ? null : r.deadAt)} | gap all ${f1(r.gapAll)} ronin ${f1(r.gapRonin)} | in ${(r.inCell * 100).toFixed(0)}% sealed ${(r.sealed * 100).toFixed(0)}% | arr ${f1(r.arrivedAt)} jumps ${r.jumps} | ${ms} ms`);
              // where the player and the camera are, every run
              expect(r.camOrigin).toBe(0);
              expect(r.camActorBad).toBe(0);
              expect(r.camMax).toBeLessThan(13);
              expect(r.sealed).toBe(1);
              expect(r.warded).toBe(1);
              expect(r.disengaged).toBe(0);
            }
      console.log(lines.join('\n'));
    });
});
