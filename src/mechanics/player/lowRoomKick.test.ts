// LOW ROOM IS NO WALL TO JUMP FROM (the captain, 2026-12-23): under a beam on a slope, where his head no longer fits, core stops him with a wall
// contact that has no solid (`PhysicsWorld.lowRoom`). Jump, double jump, wall kick and dash must gain him nothing from it.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Action, type Solid } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { flatLevel, kicksOf } from './kickkit';
import { rig, type Rig } from './testkit';

const NEAR = 4; // the beam's near edge; the ground rises toward +Z from z 0
const HELD = new Set(['wallSlide', 'wallRun', 'climb', 'ledgeHang', 'mantle']);
type Over = 'beam' | 'none' | 'wall';
type LowRoom = { lowRoom: (...a: unknown[]) => void };

/** `plain`: a beam that can neither be kicked nor grabbed itself (a slide-off cap), so that whatever holds or lifts him is the slope's. */
function slope(deg: number, over: Over, headroom: number, plain: boolean, depth = 0.6): { r: Rig; ground: (z: number) => number; stops: () => number } {
  const grade = Math.tan((deg * Math.PI) / 180), ground = (z: number): number => Math.max(0, Math.min(40, z * grade)), y = ground(NEAR);
  const solids: Solid[] = over === 'none' ? [] : [{ id: 1, box: over === 'wall' ? box3(-20, y - 5, NEAR, 20, y + 8, NEAR + 1) : box3(-20, y + headroom, NEAR, 20, y + headroom + 0.5, NEAR + depth), material: 'wood', ...(plain ? { slideTop: true } : {}) }];
  const r = rig({ x: 0, y: 0, z: -3 }, { settle: 3, level: (l) => { flatLevel(solids)(l); l.terrain = terrainFromFn(-60, -60, 0.5, 241, 241, (_x, z) => ground(z)); l.bounds = { min: { x: -60, y: -20, z: -60 }, max: { x: 60, y: 80, z: 60 } }; } });
  const ph = r.sim.physics as unknown as LowRoom, real = ph.lowRoom.bind(r.sim.physics);
  let n = 0;
  ph.lowRoom = (...a) => { n++; real(...a); };
  return { r, ground, stops: () => n };
}
/** A run at the beam from below, then every air move he has: the jump `at` m before it, the double jump and the dash some steps later, and Space
 *  again and again (a kick, wherever one is to be had). `gain`: how high his feet came over the last place he stood; `high`: how high in all. */
function attempt(s: ReturnType<typeof slope>, heading: number, at: number, dj: number, dash: number): { gain: number; high: number; kicks: number; held: string } {
  const { r, ground } = s, yaw = (heading * Math.PI) / 180, z0 = NEAR - 3;
  r.p.teleport({ x: -Math.tan(yaw) * 2, y: ground(z0) + 0.2, z: z0 }, r.sim.context(emptyInput(), FIXED_DT), yaw);
  r.run(4, { yaw });
  const before = kicksOf(r);
  let gain = 0, high = -Infinity, held = '', jumped = -1, stood = r.p.pos.y;
  for (let k = 0; k < 110; k++) {
    if (jumped < 0 && (r.p.pos.z > NEAR - at || k > 40)) jumped = k;
    const a = jumped < 0 ? -1 : k - jumped, pressed: Action[] = [];
    if (a === 0 || a === dj || (a > dj && (a - dj) % 7 === 0)) pressed.push('jump');
    if (a === dash) pressed.push('dodge');
    r.step({ yaw, down: ['forward', 'sprint', ...(a >= 0 && a < 60 ? (['jump'] as const) : [])], pressed });
    const { y } = r.p.pos;
    if (r.p.body.grounded) stood = y;
    gain = Math.max(gain, y - stood);
    high = Math.max(high, y);
    if (HELD.has(r.p.body.mode)) held ||= `${r.p.body.mode} at step ${k}`;
  }
  return { gain, high, kicks: kicksOf(r) - before, held };
}
const each = (f: (heading: number, at: number, dj: number, dash: number, say: string) => void): void => {
  for (const heading of [0, 30, -60]) for (const at of [0.36, 0.6, 1.2, 2]) for (const dj of [6, 16]) for (const dash of [-1, 10, 24]) f(heading, at, dj, dash, `heading ${heading}°, jump ${at} m before it, double jump after ${dj}, dash after ${dash}`);
};

describe('low room under a beam on a slope is no wall to jump from', () => {
  /** What his own two jumps give him on level ground from a stand, at the best moment for the second (about 2.2 + 1.6 m). */
  const level = (): number => {
    let best = 0;
    for (let dj = 14; dj <= 34; dj += 2) {
      const { r } = slope(0, 'none', 0, true);
      r.run(20);
      const y = r.p.pos.y;
      for (let k = 0; k < 90; k++) {
        r.step({ down: ['jump'], pressed: k === 0 || k === dj ? ['jump'] : [] });
        best = Math.max(best, r.p.pos.y - y);
      }
    }
    return best;
  };
  for (const deg of [10, 20, 30, 40, 48])
    it(`${deg}°: he never kicks, runs or hangs on it, and gets no height from it`, () => {
      const bare = slope(deg, 'none', 0, true), bad: string[] = [];
      let most = level();
      expect(most, 'two jumps on level ground').toBeGreaterThan(3.5);
      // (past the beam he may jump on up the slope, and it goes on rising under him: what the same keys give him with no beam at all)
      let open = -Infinity; // (how high the same keys take him with no beam at all)
      each((heading, at, dj, dash) => { const got = attempt(bare, heading, at, dj, dash); most = Math.max(most, got.gain); open = Math.max(open, got.high); });
      let stops = 0;
      for (const headroom of [1.71, 1.85, 2.05]) {
        const low = slope(deg, 'beam', headroom, true), before = slope(deg, 'beam', headroom, true);
        (before.r.sim.physics as unknown as LowRoom).lowRoom = () => undefined; // (before the cure: the ground lifted him into the beam)
        let high = -Infinity, was = -Infinity;
        each((heading, at, dj, dash, say) => {
          const got = attempt(low, heading, at, dj, dash);
          high = Math.max(high, got.high);
          was = Math.max(was, attempt(before, heading, at, dj, dash).high);
          if (got.kicks || got.held || got.gain > most + 0.05) bad.push(`headroom ${headroom}, ${say}: ${got.kicks} kicks, ${got.held || 'never held'}, ${got.gain.toFixed(2)} m over his last step, ${most.toFixed(2)} at most on the bare slope`);
        });
        console.log(`HIGH ${deg}° headroom ${headroom}: ${high.toFixed(2)} m at best, ${was.toFixed(2)} without the step back, ${open.toFixed(2)} with no beam at all`);
        if (high > Math.max(was, open) + 0.05) bad.push(`headroom ${headroom}: ${high.toFixed(2)} m high at best, ${was.toFixed(2)} before the cure, ${open.toFixed(2)} with no beam`);
        stops += low.stops();
      }
      expect(stops, 'the low room did stop him').toBeGreaterThan(20);
      expect(bad).toEqual([]);
    }, 60_000);

  // (40°: steep enough that the slope stops him before his chest meets the beam; the motor took that for a slope too steep to climb, and
  //  remembered it whatever his height)
  for (const [name, keys, pressed] of [['crouches', ['forward', 'sneak'], 'sneak'], ['rolls', ['forward'], 'dodge']] as [string, Action[], Action][])
    it(`where a crouched body fits he goes under without letting go of W: the low room stops him, then he ${name}`, () => {
      const depth = 0.1, s = slope(40, 'beam', 1.72, true, depth), { r } = s;
      r.run(120, { down: ['forward'] });
      const z = r.p.pos.z;
      expect(s.stops(), 'the low room stopped him, not the face of the beam').toBeGreaterThan(0);
      r.run(60, { down: ['forward'] });
      expect(Math.abs(r.p.pos.z - z), 'he rests there').toBeLessThan(0.05);
      expect(z).toBeLessThan(NEAR);
      r.step({ down: keys, pressed: [pressed] });
      r.run(150, { down: keys });
      expect(r.p.pos.z, 'past the beam').toBeGreaterThan(NEAR + depth + 0.35);
    });

  it('CONTROL: at a wall in the same place the same keys do kick', () => {
    const wall = slope(20, 'wall', 0, false);
    let kicks = 0;
    each((heading, at, dj, dash) => { kicks += attempt(wall, heading, at, dj, dash).kicks; });
    expect(kicks).toBeGreaterThan(10);
  }, 60_000);
});
