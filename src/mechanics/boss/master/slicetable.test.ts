// MATCHED-INPUT TABLE for the Shogun rush (the Lead's acceptance: THE SLICE NEVER HITS ANYONE MAIN WOULD NOT HAVE HIT). The same
// scripted real-player inputs as the full 1,700+-input table, on a subset; BASE (slicetable.base.ts) is the slice's parent
// (main 5f128889) on the same inputs: pips lost, perfectDodge ticks, deflect ticks. Regenerate it by running this file on
// the parent with an empty BASE and SLICE_DUMP=1.
// MATCHING IS PER ATTACK, FROM THE SAME STATE, WITH INPUTS TIMED FROM THAT ATTACK's TELL (the Lead's ruling): a player
// dodges what he sees. The planted cut moves everything after a rush later (stage 1: his next tell ≈ 7–8 ticks later;
// stage 2: the pair's second tell 10–11 ticks later), so an input script timed in ABSOLUTE ticks for main's timeline can
// miss a LATER attack whose own tell is all there; and a second attack starts from wherever the first one ended (he
// plants; he stops elsewhere), so no rule can make it identical. These tables are single attacks from one start: the
// proof that the slice never hits anyone main would not have hit.
import { expect, it } from 'vitest';
import type { Action } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { scriptedInput } from '../../../core/input';
import { box3 } from '../../../core/math';
import { at, engage, masterSpawn, setupReal, solid, templeHall } from './testkit';

import { BASE } from './slicetable.base';
import { RUN_LEDGER_STATS } from '../shared/runledger';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
type Step = { down: Action[]; pressed: Action[] };
type Inp = { id: string; at: (k: number) => Step };
const DIRS: [string, Action[]][] = [['f', ['forward']], ['b', ['back']], ['l', ['left']], ['r', ['right']], ['fl', ['forward', 'left']], ['fr', ['forward', 'right']], ['bl', ['back', 'left']], ['br', ['back', 'right']]];
const K = (t: number) => Math.round(t / FIXED_DT);
const none: Step = { down: [], pressed: [] };

function inputs(): Inp[] {
  const out: Inp[] = [{ id: 'stand', at: () => none }];
  for (const t of [0.1, 0.3, 0.5]) for (const [n, d] of DIRS) out.push({ id: `walk-${n}@${t}`, at: (k) => (k >= K(t) ? { down: d, pressed: [] } : none) });
  for (const t of [0.1, 0.3, 0.5]) for (const [n, d] of DIRS) out.push({ id: `run-${n}@${t}`, at: (k) => (k >= K(t) ? { down: [...d, 'sprint'], pressed: [] } : none) });
  for (const t of [0.1, 0.3, 0.45, 0.6, 0.7]) for (const [n, d] of DIRS) out.push({ id: `roll-${n}@${t}`, at: (k) => (k === K(t) ? { down: [...d, 'dodge'], pressed: ['dodge'] } : k > K(t) ? { down: d, pressed: [] } : none) });
  for (const t of [0.1, 0.3, 0.5])
    for (const [n, d] of [['up', []], ['b', ['back']], ['f', ['forward']]] as [string, Action[]][]) {
      out.push({ id: `jumpheld-${n}@${t}`, at: (k) => (k === K(t) ? { down: [...d, 'jump'], pressed: ['jump'] } : k > K(t) && k < K(t) + 24 ? { down: [...d, 'jump'], pressed: [] } : k >= K(t) + 24 ? { down: d, pressed: [] } : none) });
      out.push({ id: `jumptap-${n}@${t}`, at: (k) => (k === K(t) ? { down: [...d, 'jump'], pressed: ['jump'] } : k > K(t) ? { down: d, pressed: [] } : none) });
      // a DOUBLE jump (the only one that can clear his blade): a second press at the first jump's apex
      out.push({ id: `jumpdouble-${n}@${t}`, at: (k) => (k === K(t) || k === K(t) + 22 ? { down: [...d, 'jump'], pressed: ['jump'] } : k > K(t) && k < K(t) + 46 ? { down: [...d, 'jump'], pressed: [] } : k >= K(t) + 46 ? { down: d, pressed: [] } : none) });
    }
  out.push({ id: 'backstep', at: () => ({ down: ['back', 'sprint'], pressed: [] }) });
  for (const t of [0.2, 0.4, 0.6, 0.7])
    for (const [n, d] of [['still', []], ['f', ['forward']]] as [string, Action[]][]) out.push({ id: `phase-${n}@${t}`, at: (k) => (k === K(t) ? { down: [...d, 'ability3'], pressed: ['ability3'] } : k > K(t) ? { down: d, pressed: [] } : none) });
  return out;
}

function level(env: string, pz: number) {
  const L = templeHall();
  if (env !== 'open') L.solids.push(solid(box3(-8, 0, pz - 1.6, 8, 3, pz - 0.6)));
  if (env === 'corner') L.solids.push(solid(box3(-1.6, 0, pz - 1.6, -0.6, 3, pz + 13)));
  return L;
}

it('Shogun rush: THE INVARIANT on a matched-input table (open and corner, three distances, every input kind): slice pips ≤ main pips, no main refusal lost, nothing lands on a run tick', () => {
  const rows: unknown[] = [];
  const ins = inputs();
  const landed0 = RUN_LEDGER_STATS.landedDuringRun;
  for (const env of ['open', 'corner'])
    for (const d of [3, 8, 12])
      for (const inp of ins) {
        const pz = 6 - d;
        const w = setupReal(at(0, 0, pz), masterSpawn(at(0, 0, 6)), level(env, pz));
        w.run(0.05);
        engage(w);
        const m = w.master as B;
        const p = w.player as B;
        const hp0 = p.hp();
        const t0 = w.sim.time;
        if (!m.debugStartAttack('rush', w.ctx())) {
          rows.push({ env, d, id: inp.id, started: false });
          continue;
        }
        let runLanded = 0;
        let seen = false;
        for (let k = 0; k < K(3.2); k++) {
          const s = inp.at(k);
          const before = p.hp();
          w.step(scriptedInput(s.down, s.pressed, [], 0));
          const st = m.debug().state;
          if (p.hp() < before && st === 'rush' && m.rushCutK === -1) runLanded++;
          if (st === 'rush') seen = true;
          if (seen && st !== 'rush' && st !== 'recover') break;
        }
        const hits = w.events('hit', (e: B) => e.attackerId === m.id && e.targetId === p.id && (e.damage as number) > 0).filter((e: B) => e.time >= t0);
        const perf = w.events('perfectDodge').filter((e: B) => e.time >= t0).map((e: B) => Math.round((e.time - t0) / FIXED_DT));
        const defl = w.events('deflect', (e: B) => e.attackerId === m.id).filter((e: B) => e.time >= t0).map((e: B) => Math.round((e.time - t0) / FIXED_DT));
        rows.push({ env, d, id: inp.id, pips: hp0 - p.hp(), hits: hits.map((e: B) => Math.round((e.time - t0) / FIXED_DT)), perf, defl, runLanded });
      }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  if ((globalThis as any).process?.env?.SLICE_DUMP) console.log('SLICEROWS ' + JSON.stringify(rows));
  if (!Object.keys(BASE).length) return; // (generating the baseline on the parent)
  let worse = 0;
  let fewer = 0;
  let lost = 0;
  let runLanded = 0;
  for (const r of rows as B[]) {
    const b = BASE[`${r.env}|${r.d}|${r.id}`];
    expect(b, `${r.env} ${r.d} ${r.id}`).toBeDefined();
    if (r.pips > b[0]) worse++;
    if (r.pips < b[0]) fewer++;
    lost += b[1].filter((t: number) => !r.perf.includes(t)).length + b[2].filter((t: number) => !r.defl.includes(t)).length;
    runLanded += r.runLanded;
  }
  console.log(`[slicetable Shogun rush] ${rows.length} inputs: slice worse than main ${worse}, fewer ${fewer}; main refusals lost ${lost}; hits during a run tick ${runLanded} (ledger ${RUN_LEDGER_STATS.landedDuringRun - landed0})`);
  expect(worse).toBe(0);
  expect(lost).toBe(0);
  expect(runLanded).toBe(0);
  expect(RUN_LEDGER_STATS.landedDuringRun - landed0).toBe(0);
}, 3_600_000);
