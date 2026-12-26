// THE TUNNEL FROM THE DRILL YARD TO THE GARDEN on the finished level (`yardTunnel.ts`), seed 1: gate 2 in its mouth, what it replaced gone and solid, and the real player straight through it.
import { describe, expect, it } from 'vitest';
import { box3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { createPlayer } from '../../../mechanics/player';
import { driveRoute } from '../../../poc/world/routeDriver';
import { buildJourney } from '../../ascent/journey';
import { slideTopProblems } from '../../slideTop';
import { AUTUMN_WIDER_ON } from './autumnWider';
import { YARD_BLOCKS } from './drillYardBattle';
import { doorPlaces } from './gardenDoorsData';
import { fortGraph, palaceLift } from './graph';
import { hallIsFirst } from './hallIsFirst';
import { mainWay } from './palace';
import { tunnelStands, YARD_TUNNEL as Y } from './yardTunnel';

const T = { timeout: 600_000 };
const L = buildJourney(1), ph = new PhysicsWorld(L), up = palaceLift(L);
/** the highest floor at (x, z) that lies under `under` (a height as built) */
const floorAt = (x: number, z: number, under: number) => ph.groundHeight(x, z, under + up).y - up;
/** is there room for him, standing at (x, y, z)? */
const room = (x: number, y: number, z: number) => ph.isFree(box3(x - 0.35, y + up + 0.05, z - 0.35, x + 0.35, y + up + 1.75, z + 0.35));

describe("the tunnel from the drill yard to the garden", () => {
  it('stands, and gate 2 fills its mouth from wall to wall and from the floor to the lintel', () => {
    expect([tunnelStands(L), hallIsFirst(L)]).toEqual([true, false]);
    const g = L.barredGates!.find((q) => q.id === 2)!, [bar] = g.bar;
    expect(g.bar.length).toBe(1);
    expect(bar.min.x).toBeCloseTo(Y.x0, 6);
    expect(bar.max.x).toBeCloseTo(Y.x1, 6);
    expect(bar.min.y - up).toBeCloseTo(Y.floor, 2);
    expect(bar.max.y - up).toBeCloseTo(Y.head, 6);
    expect(bar.min.z).toBeGreaterThanOrEqual(Y.gateZ0 - 1e-6);
    expect(bar.max.z).toBeLessThanOrEqual(Y.gateZ1 + 1e-6);
    expect(g.court.max.z, 'the yard runs to the bar').toBeCloseTo(bar.min.z, 6);
  });

  it('gates 3, 5 and 13 are gone, the temple’s grille stays, and the graph leads from the yard straight into the garden', () => {
    const ids = L.barredGates!.map((g) => g.id), G = fortGraph(L);
    for (const id of [3, 5, 13]) expect(ids, `gate ${id}`).not.toContain(id);
    expect(ids).toContain(4);
    for (const id of ['K3', 'W3', 'HALL', 'W5']) expect(G.spaces.map((s) => s.id)).not.toContain(id);
    expect(G.links.filter((l) => l.barred?.gate === 'G-D').map((l) => [l.a, l.b])).toEqual([['KD', 'K5']]);
    expect(G.ways.main).toEqual(['K0', 'KD', 'K5', 'K8']);
  });

  it('the seven of the lane and the hall are gone, nobody stands within 4 m of gate 2’s bars, and shrines 22 and 23 remain', () => {
    const at = new Map(L.spawns.enemies.map((e) => [e.id, e.pos]));
    for (const id of [3009, 3010, 3011, 3012, 3013, 3020, 3021]) expect(at.has(id), `enemy ${id}`).toBe(false);
    for (const id of YARD_BLOCKS.A.men.ids) {
      const p = at.get(id)!;
      expect(p.y - up, `archer ${id}`).toBeCloseTo(68, 2);
      expect(room(p.x, p.y - up, p.z), `archer ${id} stands free`).toBe(true);
    }
    const bar = L.barredGates!.find((g) => g.id === 2)!.bar[0];
    for (const e of L.spawns.enemies) {
      const dx = Math.max(bar.min.x - e.pos.x, 0, e.pos.x - bar.max.x), dz = Math.max(bar.min.z - e.pos.z, 0, e.pos.z - bar.max.z);
      expect(Math.hypot(dx, dz), `enemy ${e.id} clear of gate 2`).toBeGreaterThanOrEqual(4);
    }
    for (const id of [22, 23]) expect(L.checkpoints.some((c) => c.id === id && c.shrine), `shrine ${id}`).toBe(true);
  });

  it('its floor climbs from 68 to 69.5 without a gap or a lip, from wall to wall, under a head of 4 m', () => {
    for (const x of [Y.x0 + 0.05, 30.05, 32, 33.95, Y.x1 - 0.05]) {
      let last = floorAt(x, Y.z0 - 0.5, 72);
      for (let z = Y.z0 - 0.45; z <= Y.z1 + 1; z += 0.05) {
        // (not on the lanterns' tops)
        const y = floorAt(x, z, last + 0.6);
        expect(Math.abs(y - last), `a step at (${x}, ${z.toFixed(2)})`).toBeLessThanOrEqual(0.3);
        last = y;
      }
      expect(last).toBeCloseTo(Y.terraceY, 2);
    }
    for (let z = Y.z0 + 0.1; z < Y.z1; z += 0.2) expect(ph.isFree(box3(31, Y.terraceY + up + 0.05, z - 0.05, 33, Y.head + up - 0.05, z + 0.05)), `free at z ${z.toFixed(1)}`).toBe(true);
    expect(L.decor.filter((d) => d.kind === 'stoneLantern' && d.pos.x > Y.x0 && d.pos.x < Y.x1 && d.pos.z > Y.z0 && d.pos.z < Y.z1).length).toBe(6);
  });

  it('the old lane and hall are shut off behind the tunnel and perimeter walls, while the room behind summer’s gate is still open', () => {
    const summer = doorPlaces().find((d) => d.group === 2)!;
    // Closed walls separate the tunnel (x 28.5..35.5) and drill yard (z 822..823.5) from the old lane & hall (which `rn/autumn-wider` opens into autumn)
    expect(room(-34, 68.5, 822.75), 'old west G-D walled shut').toBe(false);
    expect(room(Y.x0 - 0.5, 69, 827), 'tunnel west wall solid').toBe(false);
    expect(room(Y.x1 + 0.5, 69, 827), 'tunnel east wall solid').toBe(false);
    if (!AUTUMN_WIDER_ON.on) expect(room(-28.5, 69, 840), 'hall east wall solid').toBe(false);
    const I = summer.inside;
    expect(room((I.x0 + I.x1) / 2, 68.05, (I.z0 + I.z1) / 2), 'summer’s room').toBe(true);
  });

  it('no slide-off top is too wide or stood on, and the level keeps its budget', () => {
    expect(slideTopProblems(L)).toEqual([]);
    expect(L.solids.length).toBeLessThanOrEqual(8100);
  });

  it('every path of the level that crosses the yard goes through the tunnel, none to the old gatehouse', () => {
    const old = (L.paths ?? []).filter((p) => p.points.some((q) => q.x < -28 && q.z > 815 && q.z < 853));
    expect(old.map((p) => p.id)).toEqual([]);
    const main = L.paths!.find((p) => p.id === 'temple-forecourt')!;
    for (const [x, z] of [[32, Y.gateZ0], [32, Y.z1]]) expect(main.points.some((q) => Math.hypot(q.x - x, q.z - z) < 0.01), `(${x}, ${z})`).toBe(true);
    expect(mainWay(L)[mainWay(L).length - 1]).toEqual([32, Y.z1]);
  });

  it('the real player walks from the drill yard straight through it onto the garden’s terrace', T, () => {
    // (no gate controller here: gate 2 stands open)
    const sim = new Sim(structuredClone(L)), p = createPlayer({ spawn: { x: 32, y: floorAt(32, 814, 72) + up + 0.02, z: 814 }, yaw: 0 });
    sim.add(p);
    let aside = 0;
    const r = driveRoute(sim, p, [{ x: 32, z: 814 }, { x: 32, z: 840 }], { arrive: 0.5, onStep: () => { aside = Math.max(aside, Math.abs(p.pos.x - 32)); } });
    expect(r.failure).toBeNull();
    expect(p.pos.z).toBeGreaterThan(839);
    expect(p.pos.y - up).toBeCloseTo(Y.terraceY, 1);
    expect(aside, 'dead straight').toBeLessThan(0.2);
  });
});
