// THE FIRST BRIDGE'S SIDES. Its rails stand outside the deck. With open air under them the player got in there from the stream bed: he walked on along the
// deck, the bank rose under him and pushed his head up into the rail, and after half a second inside it the game put him back (traced 2026-12-23, seven of
// seven starts on seed 1). Now the rails reach down to the deck's underside. Rows: no rail in the level hangs out past its deck over open air; and the real
// player from those seven places, forward held as then. The control raises the two rails again. Until #677 all
// seven were put back there; since then rising ground no longer pushes a head into something low (`lowRoom` in src/core/physics.ts): he stops before
// his head is in the wood. So with the old rails too he gets beside the deck seven times, is in nothing, and is not put back.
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
/** rails with a part of their footprint over no piece of their own bridge's deck (an arched one is built of many), and nothing under that part: they start higher
 *  than the underside of the deck beside it */
function hanging(l: Level): string[] {
  const out: string[] = [];
  const off = (d: Solid, x: number, z: number) => Math.hypot(Math.max(d.box.min.x - x, 0, x - d.box.max.x), Math.max(d.box.min.z - z, 0, z - d.box.max.z));
  for (const r of l.solids) {
    if (r.tag !== 'beam' || r.group === undefined) continue;
    const decks = l.solids.filter((d) => d.tag === 'bridge' && d.group === r.group);
    if (!decks.length) continue;
    const { min, max } = r.box, mx = (min.x + max.x) / 2, mz = (min.z + max.z) / 2;
    for (const [x, z] of [[mx, mz], [min.x + 0.02, mz], [max.x - 0.02, mz], [mx, min.z + 0.02], [mx, max.z - 0.02]]) {
      const d = decks.reduce((a, b) => (off(b, x, z) < off(a, x, z) ? b : a));
      if (off(d, x, z) < 1e-6 || min.y <= d.box.min.y + 0.01) continue;
      out.push(`rail ${r.id} of bridge ${r.group}: from y ${min.y.toFixed(2)}, the underside of the deck beside it is at ${d.box.min.y.toFixed(2)}`);
      break;
    }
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
      // (the starts lead beside the deck, under the old rails too; there he is stopped before his head is in the wood: #677)
      expect(now.beside).toBe(STARTS.length);
      expect(hanging(before).length).toBe(2);
      expect(was.beside).toBe(STARTS.length);
      expect(was.deep).toBeLessThan(0.03);
      expect(was.back).toBe(0);
    });
});
