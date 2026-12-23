// HELD AT A CLIFF'S TOP EDGE, seed 1 (found by the journey coder, 2026-12-22): where the ground rises toward an edge the motor reads it as too
// steep to stand on, he slides against the rise and hangs there, off his feet, at no speed or creeping a few cm a second. The net used to
// ask whether he had been off the ground for its WHOLE window, and the window opened with his last step on it: at A nobody came in 20 s.
// Whatever holds him, the rescue clock has him back within 2 s. The starts are the journey coder's, 25 tries each, 4 to 8 mm apart.
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../../core/contract';
import { Sim } from '../../core/sim';
import { buildJourney } from '../../world/ascent/journey';
import { realPlayer } from '../../world/realTries.testkit';
import { inp } from './testkit';

const CASES = [
  { name: 'A, a slow step off the edge', at: { x: 80.35567718929173, y: 42.5828096495061, z: 264.5275259770639 }, yaw: -2.303834612632515, sprint: false, jump: false },
  { name: 'A2, a sprint over it', at: { x: 85.5510454933141, y: 41.759717976610766, z: 265.5549177493543 }, yaw: -1.832595714594047, sprint: true, jump: false },
  { name: 'B, a sprint and a jump at it', at: { x: 64.40084832927207, y: 41.425754616334714, z: 278.5056704122338 }, yaw: -3.0630528372500483, sprint: true, jump: true },
];

describe('the cliff edge north-east of the Empress’s castle, seed 1: he never hangs for more than 2 s', () => {
  let level: Level;
  beforeAll(() => { const l = buildJourney(1); level = { ...l, spawns: { ...l.spawns, enemies: [] } }; }, 600_000);
  for (const c of CASES)
    it(c.name, () => {
      const bad: string[] = [];
      let hung = 0, fetched = 0, longest = 0;
      for (let t = 0; t < 25; t++) {
        const sim = new Sim(level), ground = sim.physics.terrain, { p } = realPlayer(sim, { x: 57, y: 40, z: 248 });
        const from = { x: c.at.x + (t ? ((t % 5) - 2) * 0.004 : 0), y: c.at.y, z: c.at.z + (t ? (Math.floor(t / 5) - 2) * 0.004 : 0) };
        p.respawn(from, sim.context(inp(), FIXED_DT));
        const nets = p.unstuckReturns, hp = p.hp();
        let left = false, jumped = -1, still = 0, most = 0, high = p.pos.y, done = false, at = { ...p.pos };
        for (let k = 0; k < 1200 && !done; k++) {
          const g = p.body.grounded && !left, edge = ground.height(p.pos.x + 0.7 * Math.sin(c.yaw), p.pos.z + 0.7 * Math.cos(c.yaw)) < p.pos.y - 0.8;
          const jump = c.jump && jumped < 0 && g && edge;
          if (jump) jumped = k;
          const a = jumped < 0 ? -1 : k - jumped, hold = a >= 0 && a < 20, run = g && c.sprint;
          at = { ...p.pos };
          sim.step(inp({ yaw: c.yaw, down: [...(run ? (['forward', 'sprint'] as const) : []), ...(hold ? (['jump'] as const) : [])], pressed: jump ? ['jump'] : [],
            held: { ...(run ? { sprint: (k + 1) * FIXED_DT } : {}), ...(hold ? { jump: a * FIXED_DT } : {}) }, ...(g && !c.sprint ? { move: { x: 0, y: 0.45 } } : {}) }), FIXED_DT);
          if (p.unstuckReturns > nets) break;
          if (p.body.grounded && !left) high = p.pos.y;
          if (p.pos.y < high - 0.6) left = true;
          still = !p.body.grounded && Math.hypot(p.vel.x, p.vel.y, p.vel.z) < 0.25 ? still + 1 : 0;
          most = Math.max(most, still);
          done = left && p.body.grounded;
        }
        if (most >= 30) hung++;
        longest = Math.max(longest, most);
        const back = p.unstuckReturns > nets;
        if (back) fetched++;
        const say = `try ${t}: hung ${(most / 60).toFixed(2)} s at (${at.x.toFixed(2)}, ${at.y.toFixed(2)}, ${at.z.toFixed(2)})`;
        if (!back && !done) bad.push(`${say}, neither back nor on his feet after 20 s`);
        if (most > Math.round(2 / FIXED_DT) + 1) bad.push(`${say}: longer than the 2.0 s of the rescue clock (and the step it acts in)`);
        if (back && (Math.hypot(p.pos.x - at.x, p.pos.z - at.z) > 4 || p.pos.y < high - 1.5)) bad.push(`${say}: put back at (${p.pos.x.toFixed(2)}, ${p.pos.y.toFixed(2)}, ${p.pos.z.toFixed(2)}), not on the ground he came from`);
        if (p.hp() !== hp) bad.push(`${say}: hurt`);
      }
      console.log(`CLIFF ${c.name}: ${hung} of 25 hung over 0.5 s, ${fetched} put back, longest ${(longest / 60).toFixed(2)} s`);
      expect(bad).toEqual([]);
      // (once the motor reads such an edge right nobody hangs there any more: then this row wants another place)
      expect(hung, 'he does hang there').toBeGreaterThan(20);
    }, 300_000);

  it('the search finds no place at all: he goes back to where he last stood', () => {
    const c = CASES[0], sim = new Sim(level), { p } = realPlayer(sim, { x: 57, y: 40, z: 248 });
    p.respawn({ ...c.at }, sim.context(inp(), FIXED_DT));
    (p.body as unknown as { placedSafe: () => null }).placedSafe = () => null;
    let stood = { ...p.pos };
    const nets = p.unstuckReturns;
    let k = 0;
    for (; k < 400 && p.unstuckReturns === nets; k++) {
      if (p.body.grounded) stood = { ...p.pos };
      sim.step(inp({ yaw: c.yaw, ...(p.body.grounded ? { move: { x: 0, y: 0.45 } } : {}) }), FIXED_DT);
    }
    expect(p.unstuckReturns, 'the net came').toBe(nets + 1);
    expect(k, 'ticks until it did').toBeLessThan(200);
    expect(Math.hypot(p.pos.x - stood.x, p.pos.y - stood.y, p.pos.z - stood.z), 'to where he last stood').toBeLessThan(0.15);
  }, 120_000);
});
