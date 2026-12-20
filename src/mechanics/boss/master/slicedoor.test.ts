// THE SLICE AT HIS OWN DOOR (the Mechanics Lead's ruling on the sword form's gate failure): while his hall's close is
// pending (engaged, gate open) his body never goes deeper into the gate / a ward box (grown by MR + 0.3 m): a rush AT a
// player standing on the door line stops at the box's inner edge like a wall, and plants and cuts from there — the cut
// lands or not exactly as its reach says. Pinned: his body never overlaps the gate box; and the per-attack invariant —
// on every input, pips lost ≤ fc3e08f's (the slice before the guard) for the same input.
import { describe, expect, it } from 'vitest';
import type { Action } from '../../../core/contract';
import { scriptedInput } from '../../../core/input';
import { BASE } from './slicedoor.base';
import { at, engage, HALL, masterSpawn, setupReal } from './testkit';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const ACTS: { id: string; at: (i: number) => [Action[], Action[]] }[] = [
  { id: 'stand', at: () => [[], []] },
  ...[20, 30, 36, 42].flatMap((t) => (['back', 'left', 'right', 'forward'] as const).map((d) => ({ id: `roll-${d}@${t}`, at: (i: number): [Action[], Action[]] => (i === t ? [[d], ['dodge']] : i > t && i < t + 20 ? [[d], []] : [[], []]) }))),
  { id: 'walk-in@0', at: () => [['forward'], []] },
];
const GATE = { x0: HALL.door.x0, x1: HALL.door.x1, z0: HALL.z0 - 0.8, z1: HALL.z0 };

function fight(d: number, px: number, act: (typeof ACTS)[number]) {
  const w = setupReal(at(px, 0, HALL.z0 - 0.2), masterSpawn(at(px * 0.5, 0, HALL.z0 + d)));
  const m = w.master as B;
  const p = w.player as B;
  w.run(0.05);
  engage(w);
  const hp0 = p.hp();
  m.debugStartAttack('rush', w.ctx());
  let inGate = 0;
  for (let i = 0; i < 110; i++) {
    const [down, pressed] = act.at(i);
    w.step(scriptedInput(down, pressed, [], 0));
    const b = m.bounds();
    if (b.min.x < GATE.x1 && b.max.x > GATE.x0 && b.min.z < GATE.z1 && b.max.z > GATE.z0) inGate++;
  }
  return { pips: hp0 - p.hp(), inGate };
}

describe('the slice at his own door', () => {
  it('a rush AT a player on his door line: his body never enters the gate box; pips ≤ fc3e08f’s on every input', () => {
    const rows: { key: string; pips: number; inGate: number }[] = [];
    for (const d of [5, 8, 11]) for (const px of [0, 3]) for (const act of ACTS) rows.push({ key: `${d}|${px}|${act.id}`, ...fight(d, px, act) });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    if ((globalThis as any).process?.env?.SLICE_DUMP) console.log('DOORROWS ' + JSON.stringify(rows.map((r) => ({ key: r.key, pips: r.pips }))));
    const intoGate = rows.filter((r) => r.inGate > 0);
    console.log(`[slicedoor] ${rows.length} inputs: his body in the gate box on ${intoGate.length} (${intoGate.slice(0, 4).map((r) => r.key).join(', ')})`);
    if (!Object.keys(BASE).length) return;
    expect(intoGate.length).toBe(0);
    let worse = 0;
    let fewer = 0;
    for (const r of rows) {
      const b = BASE[r.key];
      expect(b, r.key).toBeDefined();
      if (r.pips > b) worse++;
      else if (r.pips < b) fewer++;
    }
    console.log(`[slicedoor] slice worse than fc3e08f ${worse}, fewer ${fewer}`);
    expect(worse).toBe(0);
  });
});
