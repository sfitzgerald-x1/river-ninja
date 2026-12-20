// THE SHOGUN's OWN GATE AROUND THE SLICE (the Lead's ruling on the admission finding, the Shogun's half): a damaging hit
// of his just before or during the rush (as an echo's cut or the chain's last cut would be) stamps his spacing
// (minHitSpacing: no two damaging hits on the player within 0.25 s, any source); main's rush delivery inside that window
// is REFUSED and costs nothing — so the slice must SPARE that body, never withhold it and cut after the window. The
// stamp is injected through his own delivery (`deal`, the real gate) at set ticks; total pips on the slice ≤ main's on
// every input (BASE: the slice's parent, main 5f128889; regenerate with an empty BASE and SLICE_DUMP=1).
import { describe, expect, it } from 'vitest';
import type { Action } from '../../../core/contract';
import { scriptedInput } from '../../../core/input';
import { BASE } from './slicegate.base';
import { at, engage, masterSpawn, setupReal } from './testkit';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const ACTS: { id: string; at: (i: number) => [Action[], Action[]] }[] = [
  { id: 'stand', at: () => [[], []] },
  { id: 'roll-back@30', at: (i) => (i === 30 ? [['back'], ['dodge']] : i > 30 ? [['back'], []] : [[], []]) },
  { id: 'roll-left@36', at: (i) => (i === 36 ? [['left'], ['dodge']] : i > 36 ? [['left'], []] : [[], []]) },
];

function fight(d: number, stampAt: number, act: (typeof ACTS)[number]) {
  const w = setupReal(at(0, 0, 6 - d), masterSpawn(at(0, 0, 6)));
  const m = w.master as B;
  const p = w.player as B;
  w.run(0.05);
  engage(w);
  const hp0 = p.hp();
  m.debugStartAttack('rush', w.ctx());
  for (let i = 0; i < 130; i++) {
    // a 1-pip hit of his through his own gate (as an echo's or the chain's landing), at tick `stampAt`
    if (i === stampAt) m.deal(w.ctx(), p, 1, 'enemySlash', 0);
    const [down, pressed] = act.at(i);
    w.step(scriptedInput(down, pressed, [], 0));
  }
  return hp0 - p.hp();
}

describe('the Shogun’s own gate around the slice', () => {
  it('a hit of his just before / during the rush (his 0.25 s spacing): slice pips ≤ main pips on every input', () => {
    const rows: { key: string; pips: number }[] = [];
    for (const d of [5, 8, 12]) for (let stampAt = 30; stampAt <= 50; stampAt += 2) for (const act of ACTS) rows.push({ key: `${d}|${stampAt}|${act.id}`, pips: fight(d, stampAt, act) });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    if ((globalThis as any).process?.env?.SLICE_DUMP) console.log('GATEROWS ' + JSON.stringify(rows));
    if (!Object.keys(BASE).length) return;
    let worse = 0;
    let fewer = 0;
    for (const r of rows) {
      const b = BASE[r.key];
      expect(b, r.key).toBeDefined();
      if (r.pips > b) worse++;
      if (r.pips < b) fewer++;
    }
    console.log(`[slicegate] ${rows.length} inputs: slice worse than main ${worse}, fewer ${fewer}`);
    expect(worse).toBe(0);
  }, 900_000);
});
