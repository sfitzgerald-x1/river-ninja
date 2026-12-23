// THE NET NEVER COSTS MORE THAN DYING (the captain and the Mechanics Lead, 2026-12-23). A man fetched out of a hang whose trail is empty was sent back to
// the start of the journey, up to 1.1 km, with a shrine reached: the net did not know the shrine, only the game shell does. The shell
// hands it over now (PlayerActor.deathPoint), and nothing the net picks lies farther from where he is stuck than that point.
import { describe, expect, it } from 'vitest';
import type { Fort, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { terrainFromFn } from '../../core/terrain';
import { buildJourney } from '../../world/ascent/journey';
import { createPlayer } from './index';
import { inp, rig } from './testkit';

const level = structuredClone(buildJourney(1)) as Level;
level.spawns.enemies = [];
const START = { ...level.spawns.player };
const dist = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const SHRINES = level.checkpoints.filter((c) => c.shrine || c.bossExit !== undefined).map((c) => ({ ...c.pos }));
const nearest = (h: Vec3): Vec3 => SHRINES.slice().sort((a, b) => dist(a, h) - dist(b, h))[0];
/** Behind a cliff's edge he hangs in the air here with no key held (seed 1); into the last one he falls in play. */
const HANGS: [string, Vec3][] = [
  ['the hollow at (130.3, 94.2, 715.8)', { x: 130.31, y: 94.27, z: 715.81 }],
  ['the corner at (-64.2, 35.1, 253.7)', { x: -64.2, y: 35.12, z: 253.74 }],
  ['the hollow at (-44.5, 87.0, 436.1)', { x: -44.54, y: 87.07, z: 436.1 }],
];
interface Net {
  trail: Vec3[];
  unstuckPose(ctx: unknown): Vec3 | null;
  body: { pos: Vec3; vel: Vec3; shore: Vec3; grounded: boolean; setMode(m: string): void };
}

/** He hangs at `h` with an empty trail, his old shore and checkpoint at the start of the journey. */
function hang(h: Vec3, death: 'no shell' | (() => Vec3 | null)) {
  const sim = new Sim(level), p = createPlayer({ spawn: { ...START }, yaw: 0 }), net = p as unknown as Net;
  sim.add(p);
  sim.step(inp({}), FIXED_DT);
  p.deathPoint = death === 'no shell' ? null : death;
  Object.assign(net.body.pos, h);
  Object.assign(net.body.vel, { x: 0, y: 0, z: 0 });
  net.body.grounded = false;
  net.body.setMode('air');
  net.trail.length = 0;
  net.body.shore = { ...START };
  p.respawnPoint = { ...START };
  return { p, net, pose: () => net.unstuckPose(sim.context(inp({}), FIXED_DT)), wait: () => {
    const n0 = p.unstuckReturns;
    for (let k = 0; k < 300 && p.unstuckReturns === n0; k++) sim.step(inp({}), FIXED_DT);
    return p.unstuckReturns > n0 ? { ...p.pos } : null;
  } };
}

describe('the net never puts him farther back than a death would', () => {
  it.each(HANGS)('%s, a shrine reached, no trail: he hangs, is fetched, and lands no farther off than the shrine', (_, h) => {
    const s = nearest(h), back = hang(h, () => s).wait();
    expect(back, 'fetched').not.toBeNull();
    expect(dist(back!, h), `back at ${back!.x.toFixed(1)}, ${back!.y.toFixed(1)}, ${back!.z.toFixed(1)}`).toBeLessThanOrEqual(dist(s, h) + 7); // (rings of 6 m round it)
    expect(dist(back!, START), 'not at the start of the journey').toBeGreaterThan(100);
  });
  it('before the first shrine (the shell answers null) the start is the limit, not “no limit”: an old shore farther off is refused', () => {
    const h = HANGS[2][1], r = hang(h, () => null);
    // (a place he could be put on, in plain sight for the net: only the distance speaks against it)
    r.net.body.shore = { x: 1e4, y: h.y, z: 0 };
    const placed: Vec3[] = [], body = r.net.body as unknown as { placedSafe(v: Vec3, ph: unknown): Vec3 | null }, real = body.placedSafe.bind(body);
    body.placedSafe = (v, ph) => (placed.push({ ...v }), real(v, ph));
    const back = r.pose();
    expect(placed.some((v) => v.x > 9e3), 'the far shore is not even tried').toBe(false);
    expect(back).not.toBeNull();
    expect(dist(back!, START)).toBeLessThan(7);
  });
  it('the point is asked anew each time, never copied', () => {
    let asked = 0;
    const h = HANGS[2][1], r = hang(h, () => (asked++, nearest(h)));
    r.pose();
    r.pose();
    expect(asked).toBe(2);
  });
  // (Sol's figures: a flat court x 0 … 24, z ±15; its gate shut at x 0; a wall across it at x 6 … 7 hides its centre; he is stuck at x 1)
  for (const [name, death] of [['just outside the gate', { x: -1, y: 0.001, z: 0 }], ['far outside', { x: -300, y: 0.001, z: 0 }]] as [string, Vec3][])
    it(`SEALED IN a court, the shrine ${name}: his old shore in the court is still his way out, never the shrine`, () => {
      const solid = (id: number, x0: number, z0: number, x1: number, z1: number, tag?: string, group?: number): Solid => ({ id, box: box3(x0, -1, z0, x1, 4, z1), material: 'stone', tag, group }) as Solid;
      const court = box3(0, -1, -15, 24, 10, 15), r = rig({ x: 4.5, y: 0, z: 0 }, { level: (l: Level) => {
        l.terrain = terrainFromFn(-60, -60, 2, 61, 61, () => 0);
        l.bounds = box3(-60, -20, -60, 60, 40, 60);
        l.rivers = [];
        l.zones = [];
        l.checkpoints = [];
        l.decor = [];
        l.spawns.enemies = [];
        l.solids = [solid(1, 6, -15, 7, 15)];
        l.forts = [{ id: 1, courtyard: court, bounds: court }] as unknown as Fort[];
      } });
      r.sim.physics.setDynamicSolids([solid(9000, -0.2, -14, 0, 14, 'gate', 1)]);
      const net = r.p as unknown as Net, shore = { x: 4.5, y: 0.001, z: 0 };
      net.trail.length = 0;
      Object.assign(net.body.pos, { x: 1, y: 0.001, z: 0 });
      net.body.shore = { ...shore };
      r.p.respawnPoint = { ...shore };
      r.p.deathPoint = () => death;
      const back = net.unstuckPose(r.sim.context(inp({}), FIXED_DT));
      expect(back, 'he is not left there').not.toBeNull();
      expect(dist(back!, shore)).toBeLessThan(0.1);
    });
  it('nobody set it (no game shell): the search as it was, the level’s start included', () => {
    const back = hang(HANGS[2][1], 'no shell').pose();
    expect(back).not.toBeNull();
    expect(dist(back!, START)).toBeLessThan(7);
  });
  it('its pose is tested like any other place: no room there now, and he is not put there', () => {
    const h = HANGS[2][1], r = hang(h, () => nearest(h));
    (r.net.body as unknown as { placedSafe: () => null }).placedSafe = () => null;
    expect(r.pose()).toBeNull();
  });
});
