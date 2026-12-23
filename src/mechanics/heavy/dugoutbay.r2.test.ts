// THE BLUE KNIGHT's BAY, row 2: ONE-MINUTE STANDS. He stands still, looks at the knight and throws what he has as fast as the game lets him, from the
// find, from before the gap and from the spur's hump; the knight awake, and once more asleep at his post. The bar holds for a player he never reaches
// or never sees; the other stands are printed without one.
import { describe, expect, it } from 'vitest';
import { bay, clearLine, FIND_SPOT, LOSS_BAR, ON, say, show, spurTops, stand, standText, T, wayAt, WEAPONS, type XZ } from './dugoutbay.testkit';

/** the places, each with a clear line to the knight's post; the ones without are printed */
function places(): { name: string; at: XZ }[] {
  const { ground, floor } = bay();
  const out: { name: string; at: XZ }[] = [{ name: 'at the find', at: FIND_SPOT }];
  if (!clearLine(FIND_SPOT)) say('r2', 'at the find: NO clear line to his post (he stands there all the same)');
  for (const x of [-46, -44, -40, -36]) {
    const on = wayAt(x);
    if (ground.free(on.x, on.z) && clearLine(on)) {
      out.push({ name: `on the way at ${show(on)}`, at: on });
      continue;
    }
    // the nearest place on the same x that has one: the place a player would look for
    const other = Array.from({ length: 57 }, (_, i) => ({ x, z: 642 + i * 0.25 })).filter((q) => ground.free(q.x, q.z) && clearLine(q)).sort((a, b) => Math.abs(a.z - on.z) - Math.abs(b.z - on.z))[0];
    say('r2', `on the way at ${show(on)}: no clear line to his post; ${other ? `${show(other)}, beside the way, has one` : `none anywhere on x ${x}, z 642 … 656: no stand`}`);
    if (other) out.push({ name: `beside the way at ${show(other)}`, at: other });
  }
  const tops = spurTops(), top = tops.find(clearLine);
  say('r2', `the hump: ${tops.length} places, ${tops.filter(clearLine).length} with a clear line${top ? `; the highest of these ${show(top)}, ${(top.y - floor).toFixed(1)} m over the floor` : ': no stand'}`);
  if (top) out.push({ name: `on the hump at ${show(top)}`, at: top });
  return out;
}

describe.runIf(ON)('the blue knight’s bay, row 2: one-minute stands', () => {
  it('he loses at most 24 to a player he cannot reach or does not see', () => {
    const { level } = bay();
    const all = places();
    const over: string[] = [];
    let judged = 0, outside = 0;
    for (const { name, at } of all)
      for (const weapon of WEAPONS)
        for (const awake of [true, false]) {
          const r = stand(level, at, weapon, awake);
          const bar = !r.reached || r.s.saw === 0;
          const label = `${name}, ${weapon}, ${awake ? 'awake' : 'asleep'}`;
          if (bar) judged++;
          if (at !== FIND_SPOT) outside++;
          if (bar && r.s.lost > LOSS_BAR) over.push(`${label}: ${r.s.lost.toFixed(1)}`);
          say('r2', `${label}: ${standText(r)}${bar ? (r.s.lost > LOSS_BAR ? '; OVER THE BAR' : '; within the bar') : '; no bar (he reaches him and sees him)'}`);
        }
    say('r2', `${all.length} places, ${judged} stands under the bar, ${over.length} over it${over.length ? `: ${over.join(' | ')}` : ''}`);
    expect(outside, 'stands before the gap').toBeGreaterThan(0);
    expect(judged, 'stands the bar holds for').toBeGreaterThan(0);
    expect(over).toEqual([]);
  }, T);
});
