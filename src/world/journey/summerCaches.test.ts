// The walled village's ink cache (LegStructures.pickups), beside the lane between the squad and the berserker: the real player walks to
// it from the road and takes it.
import { afterEach, describe, expect, it } from 'vitest';
import type { Actor, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { Pickups } from '../../game/pickups';
import { components } from '../../game/registry';
import { buildJourney } from '../ascent/journey';
import { applyLeg } from './apply';
import { TOWN_FIGHTS } from './summerFights';
import { TOWN_ROAD } from './summerRoad';
import { summerSwitches } from './summerWood';

const undo: (() => void)[] = [];
afterEach(() => { while (undo.length) undo.pop()!(); });
const set = (on: boolean) => void undo.push(summerSwitches(on, false)); // (the wood has no cache: off, as before)
const ids = (l: Level) => (l.pickups ?? []).map((p) => p.id);
const VILLAGE = TOWN_FIGHTS.cache;

/** The real player runs along `pts`; which caches he touches on the way (he is always hurt enough to take one). */
function run(level: Level, pts: readonly (readonly number[])[]): { there: boolean; taken: number[] } {
  const l = structuredClone(level);
  const ph = new PhysicsWorld(l);
  l.spawns.player = { x: pts[0][0], y: ph.groundHeight(pts[0][0], pts[0][1], 40).y, z: pts[0][1] };
  l.spawns.enemies = [];
  const sim = new Sim(l);
  const player = components.createPlayer(sim, l) as unknown as Actor;
  const caches = Pickups.of(l);
  const taken: number[] = [];
  sim.events.on('pickup', (e) => taken.push(e.id));
  let i = 1;
  for (let n = 0; i < pts.length && n < 60 * 60; n++) {
    const [dx, dz] = [pts[i][0] - player.pos.x, pts[i][1] - player.pos.z];
    if (Math.hypot(dx, dz) < 0.8) { i++; continue; }
    const inp = emptyInput();
    inp.cameraYaw = Math.atan2(dx, dz);
    inp.move = { x: 0, y: 1 };
    inp.down.forward = true;
    sim.step(inp, FIXED_DT);
    caches.step({ pos: player.pos, alive: () => true, heal: () => 1 } as never, sim.events);
  }
  return { there: i >= pts.length, taken };
}

describe("the walled village's ink cache", () => {
  for (const seed of [1, 2, 3]) it(`seed ${seed}: on the level under its own id, on open level ground, and reached on foot from the road`, () => {
    set(true);
    const l = buildJourney(seed);
    const ph = new PhysicsWorld(l);
    expect(ids(l).filter((id) => id >= 2000)).toEqual([VILLAGE.id]);
    expect(new Set(ids(l)).size).toBe(ids(l).length);
    const bad: string[] = [];
    for (const p of l.pickups!.filter((q) => q.id === VILLAGE.id)) {
      if (Math.abs(ph.groundHeight(p.pos.x, p.pos.z, p.pos.y + 0.3).y - p.pos.y) > 0.05) bad.push(`${p.id} does not lie on the ground`);
      if (!ph.isFree(box3(p.pos.x - 0.35, p.pos.y + 0.42, p.pos.z - 0.35, p.pos.x + 0.35, p.pos.y + 1.75, p.pos.z + 0.35))) bad.push(`${p.id} lies in something`);
      if (ph.waterAt(p.pos.x, p.pos.z)) bad.push(`${p.id} lies in water`);
      // nothing beside it to stand on, no slot
      for (const s of ph.querySolids(box3(p.pos.x - 2, p.pos.y - 1, p.pos.z - 2, p.pos.x + 2, p.pos.y + 3, p.pos.z + 2))) bad.push(`${p.id}: solid ${s.id} ${s.tag ?? s.material} within 2 m`);
    }
    expect(bad).toEqual([]);
    const near = TOWN_ROAD.reduce((a, b) => (Math.hypot(b[0] - VILLAGE.at[0], b[1] - VILLAGE.at[1]) < Math.hypot(a[0] - VILLAGE.at[0], a[1] - VILLAGE.at[1]) ? b : a));
    expect(run(l, [near, VILLAGE.at])).toEqual({ there: true, taken: [VILLAGE.id] });
    // (off the road: who just runs through the village does not pick it up by chance)
    expect(Math.hypot(near[0] - VILLAGE.at[0], near[1] - VILLAGE.at[1])).toBeGreaterThan(1.5);
  }, 240_000);

  it('off: no cache of ours, and an id used twice is an error', () => {
    set(false);
    const l = buildJourney(1);
    expect(ids(l).filter((id) => id >= 2000)).toEqual([]);
    l.pickups = [...(l.pickups ?? []), { id: VILLAGE.id, kind: 'pip', pos: { x: 0, y: 0, z: 0 } }];
    const empty = { leg: 2, clear: [], solids: [], zones: [], decor: [], squads: [], checkpoints: [], paths: [], sections: [], routes: [], pickups: [{ id: VILLAGE.id, pos: { x: 1, y: 0, z: 1 } }] };
    const top = 9_000_000;
    expect(() => applyLeg(l, empty as never, { solid: top, zone: top, decor: top, ninja: top, group: top, checkpoint: top } as never)).toThrow(/2002: the id is taken/);
  }, 120_000);
});
