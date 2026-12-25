// THE OLD MAP's PLAYER-FACING PROOFS, ON THE MAP THE PLAYER GETS (`buildJourney`). Three rows that ran on today's layout only
// (`buildAscent`), each with controls that break the built level and must be caught:
//  1. THE EMPRESS's PAVILION IS NO SHELF (old: `pavilion.test.ts`): with the seals shut, nothing reached past seal 1 stands on its roof, and the roof
//     keeps ≥ 2 m over the measured lip reach from every such place. (Once she has fallen seal 2 opens: that state is not judged here, nor was it before.)
//  2. THE ARENA GATES' LEAVES (old: `gateLeaves.test.ts`): two per gate, shut = `Fort.gate`, the sweep on the arena's side and clear of every solid.
//  3. THE SPAWN GATE's MARGIN (old: the last row of `opening.test.ts`): its tops ≥ 8.2 m over everything reachable near them, and none reached.
// The old rows stay until these have been seen to fail on a broken map. ONE BUILD PER SEED, shared by all rows and READ-ONLY: a control gets a level of
// its own through `{ ...level, solids }`. Not `structuredClone(level)`: the walked chain is kept by the level object, and a copy silently gets the old
// map's (`chainOfLevel`), so `beyondSeal` is always asked about the built level itself.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level, type Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { inp } from '../../mechanics/player/testkit';
import { LINE_TOP_MARGIN, lipContain } from '../airReach';
import { longForm } from './mode';
import { arenasOf, GATE_CLOSE_TIME, type FortWithLeaves } from '../ascent/arenas';
import { AIR_REACH_MAX, beyondSeal, reachClosure } from '../ascent/closure';
import { buildJourney } from '../ascent/journey';
import { gateLeafProblems } from '../ascent/validate';

const T = { timeout: 1_200_000 };
// (seed 1 is the seed the game ships; 2 and 3 in the long form, JOURNEY_LONG=1)
const SEEDS = longForm() ? [1, 2, 3] : [1];
const BUILT = new Map<number, Level>();
const journey = (seed: number): Level => {
  let l = BUILT.get(seed);
  if (!l) BUILT.set(seed, (l = buildJourney(seed)));
  return l;
};

// ------------------------------------------------------------------------------------------------ 1. the pavilion
const PAVILION_SLACK = 2;
const pavilionOf = (l: Level): Solid => l.solids.find((s) => s.tag === 'crimson-pavilion')!;
/** the level with the pavilion's roof at `top` */
function pavilionAt(l: Level, top: number): Level {
  const p = pavilionOf(l), b = p.box;
  return { ...l, solids: l.solids.map((s) => (s === p ? { ...s, box: box3(b.min.x, b.min.y, b.min.z, b.max.x, top, b.max.z) } : s)) };
}
/** what the closure past seal 1 (every seal shut) says of the pavilion. `built`: the level as built, whose chain gives the starts */
function pavilion(l: Level, built: Level) {
  const box = pavilionOf(l).box;
  const seals = l.forts.filter((f) => f.seal?.length);
  const first = seals[0].seal!;
  const starts = beyondSeal(first[first.length - 1], built).slice(2, 12);
  // (the level's OWN bounds, as `ascentOrder` takes them: the old layout's box ends short of the journey's)
  const B = l.bounds;
  const cl = reachClosure(l, { x0: B.min.x, z0: B.min.z, x1: B.max.x, z1: B.max.z }, starts, seals.flatMap((f) => f.seal!));
  const court = l.forts.find((f) => f.id === 2)!.courtyard;
  let onRoof = 0, inCourt = 0;
  let worst = { slack: Infinity, from: 'nowhere' };
  cl.nodes.forEach((n, i) => {
    if (!cl.reached[i]) return;
    if (n.solid?.tag === 'crimson-pavilion') { onRoof++; return; }
    if (n.x > court.min.x && n.x < court.max.x && n.z > court.min.z && n.z < court.max.z) inCourt++;
    if (n.x >= box.min.x && n.x <= box.max.x && n.z >= box.min.z && n.z <= box.max.z) return;
    const d = Math.hypot(Math.max(box.min.x - n.x, 0, n.x - box.max.x), Math.max(box.min.z - n.z, 0, n.z - box.max.z));
    const slack = box.max.y - (n.y + lipContain(d, n.z > cl.phaseZ) + LINE_TOP_MARGIN);
    if (slack < worst.slack) worst = { slack, from: `${n.solid?.tag ?? 'ground'} (${n.x.toFixed(1)}, ${n.y.toFixed(2)}, ${n.z.toFixed(1)}), ${d.toFixed(1)} m off` };
  });
  // (places to stand on the roof, reached or not: with none, "not reached" would say nothing)
  const roof = cl.nodes.filter((n) => n.solid?.tag === 'crimson-pavilion').length;
  return { roof, onRoof, inCourt, ...worst };
}

describe('the journey: the Empress pavilion is no shelf', () => {
  for (const seed of SEEDS)
    it(`seed ${seed}: from past seal 1, the seals shut, her court is reached and the pavilion's roof is not; it stands ≥ 2 m beyond the lip reach from every reached surface`, T, () => {
      const l = journey(seed), w = pavilion(l, l);
      console.log(`JOURNEY pavilion, seed ${seed}: slack ${w.slack.toFixed(2)} m, tightest from ${w.from}; roof ${w.onRoof} of ${w.roof} places reached; her court ${w.inCourt}`);
      expect(l.solids.filter((s) => s.tag === 'crimson-pavilion')).toHaveLength(1);
      expect(w.inCourt, 'her court is reached: the search comes to the pavilion').toBeGreaterThan(100);
      expect(w.roof, 'the roof has places to stand').toBeGreaterThan(0);
      expect(w.onRoof).toBe(0);
      expect(w.slack).toBeGreaterThanOrEqual(PAVILION_SLACK);
    });

  it('the rule bites (seed 1): lowered to a 3 m shelf its roof IS reached; at the old 12.6 m the 2 m are gone', T, () => {
    const l = journey(1);
    const floor = arenasOf(l).find((a) => a.stop === 'A2')!.floorY;
    const shelf = pavilion(pavilionAt(l, floor + 3), l);
    const old = pavilion(pavilionAt(l, floor + 12.6), l);
    console.log(`JOURNEY pavilion, controls: 3 m shelf ${shelf.onRoof} places reached, slack ${shelf.slack.toFixed(2)}; 12.6 m slack ${old.slack.toFixed(2)} from ${old.from}`);
    expect(shelf.onRoof).toBeGreaterThan(0);
    expect(shelf.slack).toBeLessThan(PAVILION_SLACK);
    expect(old.slack).toBeLessThan(PAVILION_SLACK);
  });
});

// ------------------------------------------------------------------------------------------------ 2. the gates' leaves
const leafProblems = (l: Level): string => gateLeafProblems(l, new PhysicsWorld(l)).join(' || ');
/** the level with one fort's record edited (a copy of the forts; everything else is the built level's) */
function withFort(l: Level, id: number, edit: (f: FortWithLeaves) => void): Level {
  const forts = structuredClone(l.forts) as FortWithLeaves[];
  edit(forts.find((f) => f.id === id)!);
  return { ...l, forts };
}

describe("the journey: the arena gates' leaves", () => {
  for (const seed of SEEDS)
    it(`seed ${seed}: two leaves per gate, shut = Fort.gate, the sweep on the arena side and clear`, T, () => {
      const l = journey(seed);
      const gated = (l.forts as FortWithLeaves[]).filter((f) => f.gate);
      expect(gated.map((f) => f.id)).toEqual([2, 3, 4]); // (fort 1, the King's, has no door)
      for (const f of gated) {
        expect(f.gateLeaves).toHaveLength(2);
        expect(f.gateCloseTime).toBe(GATE_CLOSE_TIME);
      }
      expect(leafProblems(l)).toBe('');
    });

  it('the rule bites (seed 1), at each of the three gates: a leaf swinging out of the arena, a crate in a sweep, a gate box wider than its leaves, no closing time', T, () => {
    const l = journey(1);
    for (const id of [2, 3, 4]) {
      const out = withFort(l, id, (f) => { f.gateLeaves![0].openYaw += Math.PI; });
      expect(leafProblems(out)).toContain(`fort ${id}'s gate, leaf 0: its sweep leaves the arena's side`);
      // (a crate half way along leaf 0, half way through its swing)
      const h = (l.forts as FortWithLeaves[]).find((f) => f.id === id)!.gateLeaves![0];
      const turn = ((h.openYaw - h.shutYaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      const yaw = h.shutYaw + turn / 2;
      const x = h.hinge.x + (Math.sin(yaw) * h.width) / 2, z = h.hinge.z + (Math.cos(yaw) * h.width) / 2;
      const crate: Solid = { id: 99701, box: box3(x - 0.4, h.hinge.y, z - 0.4, x + 0.4, h.hinge.y + 1.2, z + 0.4), material: 'wood', tag: 'crate' };
      expect(leafProblems({ ...l, solids: [...l.solids, crate] })).toMatch(new RegExp(`fort ${id}'s gate, leaf 0: its sweep strikes .*solid 99701 \\(crate\\)`));
      const wide = withFort(l, id, (f) => {
        const g = f.gate!;
        if (g.max.x - g.min.x < g.max.z - g.min.z) g.min.z -= 1;
        else g.min.x -= 1;
      });
      expect(leafProblems(wide)).toContain(`fort ${id}'s gate: the shut leaves span`);
      expect(leafProblems(withFort(l, id, (f) => { delete f.gateCloseTime; }))).toContain(`fort ${id}'s gate: no closing time`);
    }
  });
});

// ------------------------------------------------------------------------------------------------ 3. the spawn gate
const GATE_MARGIN = 8.2;
/** a piece of the spawn gate (its site's number, by the gate line) */
const ofGate = (s: Solid | null): boolean => !!s && s.group === 1300 && s.box.min.z < -430;
/** the level with the whole spawn gate and its palisades sunk by `dy` */
const sunkGate = (l: Level, dy: number): Level => ({
  ...l,
  solids: l.solids.map((s) => (ofGate(s) ? { ...s, box: box3(s.box.min.x, s.box.min.y - dy, s.box.min.z, s.box.max.x, s.box.max.y - dy, s.box.max.z) } : s)),
});
/** the gate's open tops against everything the closure reaches from the spawn within the longest air reach + 2 m of them */
function spawnGate(l: Level) {
  const sp = l.spawns.player;
  const cl = reachClosure(l, { x0: 20, z0: -460, x1: 110, z1: -380 }, [{ x: sp.x, z: sp.z, y: sp.y }]);
  const reached = cl.nodes.filter((_, i) => cl.reached[i]);
  // (posts, roofs, palisades: the doors, the grate and the gatehouse's body lie under the roofs)
  const tops = l.solids.filter((s) => ofGate(s) && s.box.min.z < -433 && s.box.max.z > -435 && !['gate-door', 'grate', 'gatehouse'].includes(s.tag ?? ''));
  const R = AIR_REACH_MAX + 2;
  const near = reached.filter((n) => n.z > -433 && !ofGate(n.solid) && tops.some((s) => Math.hypot(Math.max(s.box.min.x - n.x, 0, n.x - s.box.max.x), Math.max(s.box.min.z - n.z, 0, n.z - s.box.max.z)) <= R));
  const topY = Math.min(...tops.map((s) => s.box.max.y));
  const hi = near.reduce((m, n) => Math.max(m, n.y), -Infinity);
  const onGate = reached.filter((n) => ofGate(n.solid)).map((n) => `${n.solid!.tag} (${n.x.toFixed(1)}, ${n.y.toFixed(1)}, ${n.z.toFixed(1)})`);
  return { reached, tops: tops.length, near: near.length, topY, hi, margin: topY - hi, onGate };
}

describe("the journey: the spawn gate's margin", () => {
  for (const seed of SEEDS)
    it(`seed ${seed}: none of the gate's tops is reached from the spawn, and they keep the 8.2 m margin; the real player stands no higher by the gate than the closure says`, T, () => {
      const l = journey(seed), g = spawnGate(l);
      console.log(`JOURNEY spawn gate, seed ${seed}: ${g.tops} tops from ${g.topY.toFixed(2)}, the highest of ${g.near} places near them ${g.hi.toFixed(2)}: margin ${g.margin.toFixed(2)} m; tops reached ${g.onGate.length}`);
      expect(g.tops).toBeGreaterThan(0);
      expect(g.near, 'places reached near the gate').toBeGreaterThan(100);
      expect(g.onGate).toEqual([]);
      expect(g.margin).toBeGreaterThanOrEqual(GATE_MARGIN);
      // the calibration: set down at the ten highest reached ground places by the gate and at the review's stand point, the motor settles no higher than the closure's
      const REVIEW: Record<number, [number, number]> = { 1: [42.6, -414.5], 2: [44.6, -419.9], 3: [46.8, -423.6] };
      const toe = g.reached.filter((n) => !n.solid && n.z > -433 && n.z < -400).sort((p, q) => q.y - p.y).slice(0, 10);
      const probes: [number, number][] = [REVIEW[seed], ...toe.map((n): [number, number] => [n.x, n.z])];
      const alone = structuredClone(l); // (the simulation's own copy: its chain is not asked for)
      alone.spawns.enemies = [];
      let measured = 0;
      for (const [x, z] of probes) {
        const by = g.reached.filter((n) => Math.hypot(n.x - x, n.z - z) < 1.5);
        if (!by.length) continue;
        const sim = new Sim(alone);
        const p = createPlayer({ spawn: { x, y: sim.physics.terrainHeight(x, z) + 1.2, z }, yaw: 0 });
        sim.add(p);
        for (let i = 0; i < 90; i++) sim.step(inp({}), FIXED_DT);
        if (!p.motor.grounded || Math.hypot(p.pos.x - x, p.pos.z - z) >= 0.6) continue; // (he slides off: no stand)
        measured++;
        expect(Math.max(...by.map((n) => n.y)), `the closure's height at (${x.toFixed(1)}, ${z.toFixed(1)})`).toBeGreaterThanOrEqual(p.pos.y - 0.15);
      }
      console.log(`JOURNEY spawn gate, seed ${seed}: the closure's height checked against the real player's at ${measured} of ${probes.length} places`);
      expect(measured).toBeGreaterThanOrEqual(3);
    });

  it('the rule bites (seed 1): sunk to 3 m over the road the gate IS climbed; sunk just past the margin it is short of 8.2 m', T, () => {
    const l = journey(1), built = spawnGate(l);
    const road = new PhysicsWorld(l).terrainHeight(62, -430);
    const low = spawnGate(sunkGate(l, built.topY - (road + 3)));
    const short = spawnGate(sunkGate(l, built.margin - GATE_MARGIN + 0.25));
    console.log(`JOURNEY spawn gate, controls: 3 m gate ${low.onGate.length} top places reached, margin ${low.margin.toFixed(2)}; sunk past the margin ${short.margin.toFixed(2)}`);
    expect(low.onGate.length).toBeGreaterThan(0);
    expect(low.margin).toBeLessThan(GATE_MARGIN);
    expect(short.margin).toBeLessThan(GATE_MARGIN);
  });
});
