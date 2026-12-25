// THE HEART'S WELLS BY NAME (World Construction, for letting `slideTop.ts` know them by size and not by place): on the finished journey stand
// exactly the wells of the clearings that are switched on, one body and one roof each, every one in its own clearing. A new clearing adds its
// line here; until then its well turns this red. (That no piece gives him a foothold is each clearing's own test, by `capDrops`, on the spot:
// what stands round a well decides whether there is a clear way off it.)
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { buildJourney } from '../ascent/journey';
import { CAMPFIRE, CAMPFIRE_ON } from './campfire';
import { DEN, DEN_ON } from './den';
import { EMPRESS_WOODS } from './empressWoods';
import { HEART_WELL } from './heartWell';
import { MOURNERS } from './mourners';
import { GRAVEYARD } from './mournersOn';
import { WATCH_V2 } from './watchV2';
import { WATCH_V2_ON } from './watchV2On';

/** every clearing with a well: its switch, where its well stands, and the clearing (middle, radius) */
const CLEARINGS: { name: string; on: { on: boolean }; well: readonly [number, number]; middle: readonly [number, number]; r: number }[] = [
  { name: "the den beside the Dragon Empress's castle", on: DEN_ON, well: DEN.well.at, middle: EMPRESS_WOODS.glade.at, r: EMPRESS_WOODS.glade.r },
  { name: "the Mourners' graveyard in the bamboo valley", on: GRAVEYARD, well: [MOURNERS.well.x, MOURNERS.well.z], middle: [MOURNERS.oval.x, MOURNERS.oval.z], r: MOURNERS.oval.rx },
  { name: "the campfire's clearing behind the Bandit King's fort", on: CAMPFIRE_ON, well: CAMPFIRE.well.at, middle: CAMPFIRE.ring.at, r: CAMPFIRE.ring.r },
  { name: "the Watch's top gallery below the waterfall", on: WATCH_V2_ON, well: [WATCH_V2.x, WATCH_V2.z], middle: [WATCH_V2.x, WATCH_V2.z], r: WATCH_V2.gallery.r },
];

const T = 900_000;
const wells = (L: Level) => L.solids.filter((s) => s.tag?.startsWith(HEART_WELL.tag)).map((s) => ({ tag: s.tag!, x: (s.box.min.x + s.box.max.x) / 2, z: (s.box.min.z + s.box.max.z) / 2, y0: s.box.min.y, y1: s.box.max.y }));
const marks = (L: Level) => L.decor.filter((d) => d.tag === HEART_WELL.tag);
const built = (seed: number, on: boolean): Level => {
  const was = CLEARINGS.map((c) => c.on.on);
  CLEARINGS.forEach((c) => (c.on.on = on));
  try { return buildJourney(seed); } finally { CLEARINGS.forEach((c, i) => (c.on.on = was[i])); }
};

describe('the hearts’ wells on the finished journey are exactly those of the clearings', () => {
  it.each([1, 2, 3])('seed %i, every clearing on: one body, one roof on it and one mark each, in its own clearing', (seed) => {
    const L = built(seed, true);
    const got = wells(L), left = new Set(got);
    for (const c of CLEARINGS) {
      expect(Math.hypot(c.well[0] - c.middle[0], c.well[1] - c.middle[1]) + HEART_WELL.roof.r, `${c.name}: its well inside it`).toBeLessThan(c.r);
      const mine = got.filter((w) => Math.hypot(w.x - c.well[0], w.z - c.well[1]) < 0.01);
      expect(mine.map((w) => w.tag).sort(), c.name).toEqual([HEART_WELL.tag, HEART_WELL.roofTag]);
      const [body, roof] = [HEART_WELL.tag, HEART_WELL.roofTag].map((t) => mine.find((w) => w.tag === t)!);
      expect(roof.y0, `${c.name}: no gap under the roof`).toBeCloseTo(body.y1, 3);
      expect(marks(L).filter((d) => Math.hypot(d.pos.x - c.well[0], d.pos.z - c.well[1]) < 0.01).length, `${c.name}: its mark`).toBe(1);
      mine.forEach((w) => left.delete(w));
    }
    expect([...left].map((w) => `${w.tag} at (${w.x.toFixed(1)}, ${w.z.toFixed(1)})`), 'a well of no clearing: name it above').toEqual([]);
    expect(marks(L).length).toBe(CLEARINGS.length);
  }, T);

  it('as the game builds it, a clearing that is off has no well', () => {
    const L = buildJourney(1);
    const on = CLEARINGS.filter((c) => c.on.on);
    expect([wells(L).length, marks(L).length]).toEqual([2 * on.length, on.length]);
  }, T);
});
