// THE CHAIN IS ON IN THE FOREST AS SHIPPED (HUNT_SNARE.on; the Mechanics Lead's ruling: 1 pip in the forest, off everywhere
// else). Nothing here sets a tunable or reads a link option: the journey's own level, the real player sprinting straight
// through the canes from the stair's top (S0) to the north-east exit (X2), the game's own camera behind him.
import { afterEach, describe, expect, it } from 'vitest';
import { ThirdPersonCamera } from '../../core/camera';
import { FIXED_DT, type Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { makeTestLevel } from '../../core/testLevel';
import { buildAscent, buildJourney } from '../../world';
import { FOREST_DESIGN } from '../../world/journey/forestHunt.design';
import { HUNT_SNARE } from './hunt';
import { huntWorldReal } from './huntkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const SHIPPED = { ...HUNT_SNARE };
afterEach(() => void Object.assign(HUNT_SNARE, SHIPPED));
const node = (id: string) => FOREST_DESIGN.nodes.find((n) => n.id === id)!;

function sprintThrough(L: Level) {
  const S0 = node('S0'), X2 = node('X2');
  const others = new Set(L.spawns.enemies.filter((e) => e.ambush?.hunt === undefined).map((e) => e.id));
  const all = new Set(L.spawns.enemies.map((e) => e.id));
  const y = huntWorldReal(L, { x: S0.x, y: 120, z: S0.z }, 0, { skip: all }).sim.physics.groundHeight(S0.x, S0.z, 120).y;
  const w = huntWorldReal(L, { x: S0.x, y: y + 0.05, z: S0.z }, 0, { activation: true, skip: others }) as B;
  const p = w.player;
  const o = { hunters: w.hunters.length, chains: 0, chainHits: [] as number[], arrived: false, t: 0 };
  const chainers = new Set<number>();
  w.sim.events.on('groundTell', (e: B) => {
    if (e.kind !== 'chain') return;
    o.chains++;
    chainers.add(e.ownerId);
  });
  let lit = -Infinity;
  w.sim.events.on('groundTellLit', (e: B) => chainers.has(e.ownerId) && (lit = w.sim.time));
  w.sim.events.on('hit', (e: B) => e.targetId === p.id && chainers.has(e.attackerId) && w.sim.time - lit < 0.3 && o.chainHits.push(e.damage));
  const cam = new ThirdPersonCamera();
  while (w.sim.time < 40 && p.alive() && !o.arrived) {
    const yaw = Math.atan2(X2.x - p.pos.x, X2.z - p.pos.z);
    const inp = scriptedInput(['forward', 'sprint'], [], [], yaw);
    cam.yaw = yaw;
    cam.follow(p.pos, FIXED_DT, w.sim.physics);
    inp.cameraPos = { ...cam.position };
    inp.cameraPitch = cam.pitch;
    inp.aimDir = cam.forward();
    w.step(inp);
    o.arrived = Math.hypot(X2.x - p.pos.x, X2.z - p.pos.z) < 5;
  }
  o.t = w.sim.time;
  return o;
}

describe('the chain as shipped', () => {
  it('the forest strings chains across a sprinter with no option set, at 1 pip; switched off (HUNT_SNARE.on false) it strings none', () => {
    const L = buildJourney(1) as Level;
    const on = sprintThrough(L);
    HUNT_SNARE.on = false;
    const off = sprintThrough(L);
    console.log(`[forest chain] hunters ${on.hunters} · as shipped: ${on.chains} chains, hits ${JSON.stringify(on.chainHits)}, arrived ${on.arrived} at ${on.t.toFixed(1)} s · off: ${off.chains} chains, arrived ${off.arrived} at ${off.t.toFixed(1)} s`);
    expect(on.hunters).toBeGreaterThan(0);
    expect(on.chains).toBeGreaterThan(0);
    expect(on.chainHits.length).toBeGreaterThan(0);
    for (const d of on.chainHits) expect(d).toBe(1);
    expect(off.chains).toBe(0);
  }, 300_000);

  it('no other level the game loads has a hunt, so none can string one', () => {
    expect((buildJourney(1) as Level).hunts?.length).toBe(1);
    expect((buildAscent(1) as Level).hunts ?? []).toEqual([]);
    expect(makeTestLevel().hunts ?? []).toEqual([]);
  }, 300_000);
});
