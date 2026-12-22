// THE RIVER's WIDTH reads its layout BY VALUE (Sol on #475: `riverWidthAt` cached `!!tightValley(layout)` in a WeakMap keyed
// by the layout's identity, so a layout edited in place between two builds kept its first answer — the first river sample
// south of z −250 5 m wide warm against 10 m cold, 14,548 terrain heights different).
//  (1) `hasTightValley` — the by-value test `riverWidthAt` now reads — equals `!!tightValley` on today's layout and on
//      edited clones (the spawn's pad gone, the first arena's pad gone, the road's points gone);
//  (2) Sol's repro: today's layout cloned, built, its spawn's pad deleted in place: the river's width reads the edit at once,
//      equal to a fresh clone's. (The whole level's warm = cold, height by height, is `buildPure.test`'s generic row: it also
//      needs the world coder's half — its own layout-derived memos reset per build, `rn/world-pure-pins`.)
import { describe, expect, it } from 'vitest';
import { ASCENT } from './ascent/layout';
import { buildAscent } from './ascent/build';
import { hasTightValley, riverWidthAt, tightValley } from './relief';

describe("the river's width reads its layout by value", () => {
  it('hasTightValley equals !!tightValley on today and on edited layouts', () => {
    const cases: [string, (l: typeof ASCENT) => void][] = [
      ['today', () => {}],
      ['no spawn pad', (l) => void delete l.stops.find((s) => s.kind === 'spawn')!.pad],
      ['no first arena pad', (l) => void delete l.stops.find((s) => s.boss && s.pad)!.pad],
      ['no road', (l) => void (l.paths = l.paths.filter((p) => p.id !== 'grove' && p.id !== 'toll-road'))],
    ];
    for (const [name, edit] of cases) {
      const l = structuredClone(ASCENT);
      edit(l);
      expect(hasTightValley(l), name).toBe(!!tightValley(l));
    }
  });

  it("Sol's repro: an edited layout's river width reads the edit", () => {
    const layout = structuredClone(ASCENT);
    buildAscent(1, { layout });
    const w0 = riverWidthAt(layout, -260);
    delete layout.stops.find((s) => s.kind === 'spawn')!.pad;
    const warm = riverWidthAt(layout, -260);
    const cold = riverWidthAt(structuredClone(layout), -260);
    console.log(`RIVER WIDTH at z −260: before the edit ${w0} m; after it ${warm} m warm, ${cold} m cold`);
    expect(warm, 'the edit is read at once').toBe(cold);
    expect(warm).not.toBe(w0);
  }, 600_000);
});
