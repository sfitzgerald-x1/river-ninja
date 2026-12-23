// THE FIRST BRIDGE'S SIDES. Its rails stand outside the deck. With open air under them the player got in there from the stream bed: he walked on along the
// deck, the bank rose under him and pushed his head up into the rail, and after half a second inside it the game put him back (traced 2026-12-23, seven of
// seven starts on seed 1). Now the rails reach down to the deck's underside. Rows: no rail in the level hangs out past its deck over open air; and the real
// player from those seven places, forward held as then. The control raises the two rails again: there all seven must be put back.
import { describe, expect, it } from 'vitest';
import { BODY_SIZE, FIXED_DT, type Level, type Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { inp } from '../../mechanics/player/testkit';
import { realPlayer } from '../realTries.testkit';
import { buildJourney } from './journey';

const FIRST = 1320;
/** x, y, z he is put at, and the heading he holds, degrees */
const STARTS: readonly (readonly [number, number, number, number])[] = [
  [54.43, 2.53014, -357.86, 135], [54.43, 2.53014, -357.86, 157.5], [54.43, 4.52014, -357.86, 135], [54.43, 4.52014, -357.86, 157.5],
  [61.33, 2.7, -370.36, 337.5], [61.33, 2.66, -370.18, 292.5], [61.33, 2.66, -370.18, 315],
];
const raised = (l: Level, by: (s: Solid) => number): Level => ({ ...l, solids: l.solids.map((s) => (s.group === FIRST && s.tag === 'beam' ? { ...s, box: box3(s.box.min.x, by(s), s.box.min.z, s.box.max.x, s.box.max.y, s.box.max.z) } : s)) });
/** rails that hang out past their own deck, sideways, with nothing under the part that does */
function hanging(l: Level): string[] {
  const out: string[] = [];
  for (const d of l.solids.filter((s) => s.tag === 'bridge' && s.group !== undefined))
    for (const r of l.solids) {
      if (r.tag !== 'beam' || r.group !== d.group) continue;
      const [a, b] = [r.box, d.box];
      const along = b.max.z - b.min.z > b.max.x - b.min.x ? 'x' : 'z', on = along === 'x' ? 'z' : 'x';
      if (a.max[on] < b.min[on] + 0.05 || a.min[on] > b.max[on] - 0.05 || Math.abs(a.min.y - b.max.y) > 0.4) continue;
      if ((a.min[along] < b.min[along] - 0.02 || a.max[along] > b.max[along] + 0.02) && a.min.y > b.min.y + 0.01) out.push(`rail ${r.id} of bridge ${d.group}: from y ${a.min.y.toFixed(2)}, the deck's underside is at ${b.min.y.toFixed(2)}`);
    }
  return out;
}
/** how often he is put back from the seven places, and how deep his body was in a solid at most, m */
function walk(l: Level): { back: number; deep: number; beside: number } {
  const sim = new Sim(l), { p } = realPlayer(sim), res = { back: 0, deep: 0, beside: 0 };
  const deck = l.solids.find((s) => s.tag === 'bridge' && s.group === FIRST)!.box;
  const home = { x: (deck.min.x + deck.max.x) / 2, y: deck.max.y + 0.02, z: (deck.min.z + deck.max.z) / 2 };
  for (const [x, y, z, deg] of STARTS) {
    p.respawn(home, sim.context(inp(), FIXED_DT));
    for (let k = 0; k < 5; k++) sim.step(inp(), FIXED_DT);
    Object.assign(p.pos, { x, y, z });
    Object.assign(p.vel, { x: 0, y: 0, z: 0 });
    const n = p.unstuckReturns + p.hazardReturns;
    let beside = false;
    for (let k = 0; k < 400 && p.unstuckReturns + p.hazardReturns === n && Math.abs(p.pos.x - home.x) < 6; k++) {
      sim.step(inp({ yaw: (deg * Math.PI) / 180, down: ['forward'] }), FIXED_DT);
      const R = BODY_SIZE.player.radius - 0.02, m = p.pos, head = p.body.bounds().max.y;
      if (m.y < deck.min.y && Math.abs(m.x - home.x) < (deck.max.x - deck.min.x) / 2 + 0.8) beside = true;
      for (const s of l.solids) {
        if (s.group !== FIRST || (s.tag !== 'beam' && s.tag !== 'bridge') || m.x + R <= s.box.min.x || m.x - R >= s.box.max.x || m.z + R <= s.box.min.z || m.z - R >= s.box.max.z) continue;
        if (m.y < s.box.min.y) res.deep = Math.max(res.deep, head - s.box.min.y);
      }
    }
    if (p.unstuckReturns + p.hazardReturns !== n) res.back++;
    if (beside) res.beside++;
  }
  return res;
}

describe("the first bridge's rails", () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: no rail hangs over open air, and he is not put back from beside the deck`, { timeout: 300_000 }, () => {
      const l = buildJourney(seed), deck = l.solids.find((s) => s.tag === 'bridge' && s.group === FIRST)!;
      expect(l.solids.filter((s) => s.tag === 'beam' && s.group === FIRST).length).toBe(2);
      expect(hanging(l)).toEqual([]);
      const now = walk(l), before = raised(l, () => deck.box.max.y), was = walk(before);
      console.log(`FIRST RAILS seed ${seed}: now ${JSON.stringify(now)}, with the rails from the deck's top up ${JSON.stringify(was)}`);
      expect(now.back).toBe(0);
      expect(now.deep).toBeLessThan(0.03);
      // (the starts lead beside the deck, and the old rails catch him there)
      expect(now.beside).toBe(STARTS.length);
      expect(hanging(before).length).toBe(2);
      if (seed === 1) expect(was.back).toBe(STARTS.length);
      else expect(was.back).toBeGreaterThan(0);
    });
});
