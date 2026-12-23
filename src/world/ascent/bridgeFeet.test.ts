// The first bridge from below (bridgeFeet.ts): Sol's 490 approaches from the stream on both sides, crouched, standing and sliding: the game never puts him back, and he can still get
// through under the middle. (Standing he does not fit under it at all, and the open middle is water, which ends a slide: Sol's 849 slides on seeds 1 to 3 never got under it.) The control: the level without the feet.
import { describe, expect, it } from 'vitest';
import { CROUCH_HEIGHT, FIXED_DT, type Level } from '../../core/contract';
import { Sim } from '../../core/sim';
import { inp } from '../../mechanics/player/testkit';
import { realPlayer } from '../realTries.testkit';
import { BRIDGE_FEET } from './bridgeFeet';
import { buildJourney } from './journey';

const l = buildJourney(1), isFoot = (s: { tag?: string }) => s.tag === BRIDGE_FEET.tag, bare: Level = { ...l, solids: l.solids.filter((s) => !isFoot(s)) };
const D = l.solids.find((s) => s.tag === 'bridge' && s.group === BRIDGE_FEET.group)!.box;
type Way = 'crouched' | 'standing' | 'sliding';
function run(map: Level, way: Way, only?: [number, number, number]) {
  const sim = new Sim(map), { p } = realPlayer(sim), c = { tries: 0, back: 0, under: 0, through: 0 };
  const starts = only ? [only] : [-1, 1].flatMap((side) => Array.from({ length: 49 }, (_, i) => D.min.z + 1 + i * 0.25).flatMap((z) => [-0.5, -0.25, 0, 0.25, 0.5].map((t) => [side < 0 ? 54.37 : 62.47, z, (-side * Math.PI) / 2 + t] as [number, number, number])));
  for (const [x0, z, yaw] of starts) {
    // (a slide needs a run-up: 2.5 m further out, and it starts 1.4 m before the rail)
    const x = x0 + (way !== 'sliding' ? 0 : x0 < D.min.x ? -2.5 : 2.5);
    const y = sim.physics.groundHeight(x, z, D.max.y + 3).y + 0.007, side = x < D.min.x ? -1 : 1, n = p.unstuckReturns + p.hazardReturns;
    if (y + CROUCH_HEIGHT > D.min.y + 0.25) continue;
    p.respawn({ x, y, z }, sim.context(inp({ yaw }), FIXED_DT));
    for (let k = 0; k < 14; k++) sim.step(inp({ yaw, down: way === 'crouched' ? ['sneak'] : [] }), FIXED_DT);
    if (!p.body.grounded || Math.hypot(p.pos.x - x, p.pos.z - z) > 0.07) continue;
    c.tries++;
    let under = false, slid = -1;
    // (10 s: through the middle he wades, 1.3 m a second, and the way is 7 m)
    for (let k = 0; k < 600 && p.unstuckReturns + p.hazardReturns === n; k++) {
      if (way === 'sliding' && slid < 0 && (side < 0 ? p.pos.x > D.min.x - 1.7 : p.pos.x < D.max.x + 1.7)) slid = k;
      const slide = slid >= 0;
      sim.step(inp({ yaw, down: ['forward', ...(way === 'crouched' || slide ? ['sneak' as const] : []), ...(way === 'sliding' ? ['sprint' as const] : [])], pressed: k === slid ? ['sneak'] : [], held: way === 'sliding' ? { sprint: k * FIXED_DT } : {} }), FIXED_DT);
      const q = p.pos;
      if (q.y < D.min.y && q.x > D.min.x && q.x < D.max.x && q.z > D.min.z && q.z < D.max.z) under = true;
      if (under && q.y < D.min.y && (side < 0 ? q.x > D.max.x + 0.65 : q.x < D.min.x - 0.65)) { c.through++; break; }
    }
    if (under) c.under++;
    if (p.unstuckReturns + p.hazardReturns !== n) c.back++;
  }
  return c;
}
describe('under the first bridge', () => {
  it('only the feet are new, and every other solid keeps its number', () => {
    const feet = l.solids.filter(isFoot);
    expect(feet.length).toBeGreaterThan(4);
    expect(feet.every((s) => s.id < 0 && s.box.max.y === D.min.y)).toBe(true);
    expect(new Set(l.solids.map((s) => s.id)).size).toBe(l.solids.length);
  });
  it.each(['crouched', 'standing', 'sliding'] as const)('%s from the stream: never put back', (way) => {
    const [now, was] = [run(l, way), run(bare, way)];
    console.log(`BRIDGE FEET ${way}: now ${JSON.stringify(now)}, without the feet ${JSON.stringify(was)}`);
    expect(now.tries).toBeGreaterThan(200);
    expect(now.back).toBe(0);
    if (way === 'crouched') { expect(was.back).toBeGreaterThan(0); expect(now.through).toBeGreaterThan(0); }
  }, 300_000);
  // (on their old courses, 29 degrees to the side, they may end at the stone beside the opening: accepted by the captain, who wants the passage open and nobody put back)
  it("from Sol's two starts: never put back, and straight across he comes through", () => {
    const ways = ([[54.37, -363.56, 2.0707963], [62.47, -363.81, -1.0707963]] as [number, number, number][]).map(([x, z, yaw]) =>
      ({ from: [x, z], slanted: run(l, 'crouched', [x, z, yaw]), straight: run(l, 'crouched', [x, z, (Math.sign(yaw) * Math.PI) / 2]) }));
    for (const w of ways) console.log(`BRIDGE FEET Sol's start ${JSON.stringify(w)}`);
    for (const w of ways) {
      expect(w.slanted).toMatchObject({ tries: 1, back: 0 });
      expect(w.straight).toMatchObject({ tries: 1, back: 0, through: 1 });
    }
  }, 300_000);
});
