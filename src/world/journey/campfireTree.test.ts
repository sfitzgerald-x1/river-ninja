// THE GIANT CHERRY's TOP in the campfire's clearing (wider than a slide-off top may be, so named in `SLIDE_TOP_ALLOWLIST`; World Construction's
// conditions): the real player, dropped all over it, comes off it by himself from every point; and whoever gets from the well's roof onto it gets
// nowhere from there, toward the shelf above all, which leads past the Bandit King.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { buildJourney } from '../ascent/journey';
import { CAMPFIRE_GROUND_ON } from '../campfireGround';
import { capDrops, capStops, realPlayer } from '../realTries.testkit';
import { capExitProblems, SLIDE_TOP_ALLOWLIST, slideTopProblems } from '../slideTop';
import { CAMPFIRE as C, CAMPFIRE_ON } from './campfire';
import { CAMP_WOODS } from './campWoods';

const build = (seed: number): Level => {
  const was = [CAMPFIRE_ON.on, CAMPFIRE_GROUND_ON.on];
  CAMPFIRE_ON.on = CAMPFIRE_GROUND_ON.on = true;
  try { return buildJourney(seed); } finally { [CAMPFIRE_ON.on, CAMPFIRE_GROUND_ON.on] = was; }
};
const [cx, cz] = C.ring.at, [wx, wz] = C.well.at, entry = SLIDE_TOP_ALLOWLIST.find((q) => q.name.includes('giant cherry'))!;
/** this clearing's well: the valley has others, and which one comes first depends on what else is switched on */
const wellOf = (level: Level) => level.solids.find((s) => s.tag === 'heart-well-roof' && Math.hypot((s.box.min.x + s.box.max.x) / 2 - wx, (s.box.min.z + s.box.max.z) / 2 - wz) < 0.5)!;

describe('the giant cherry in the campfire’s clearing', () => {
  it.each([1, 2, 3])('seed %i: exactly one piece is the entry’s, and no other wide top but the well’s stand-in is reported', (seed) => {
    const level = build(seed), named = level.solids.filter((s) => entry.is(s, level));
    expect(named.map((s) => s.tag)).toEqual(['trunk']);
    const t = named[0].box, round = level.solids.filter((s) => s !== named[0] && s.box.max.y > t.max.y - 2 && s.box.min.y < t.max.y + 2 && Math.hypot(Math.max(s.box.min.x - cx, 0, cx - s.box.max.x), Math.max(s.box.min.z - cz, 0, cz - s.box.max.z)) < C.great.r + 1);
    expect(round.map((s) => `${s.id} ${s.tag ?? s.material}`), 'nothing solid within 1 m of it at its top’s height').toEqual([]);
    // (the shared well, `heartWell.ts`, brings an entry of its own when it takes the stand-in's place)
    const well = wellOf(level);
    expect(slideTopProblems(level).filter((q) => !q.includes(`solid ${well.id} `))).toEqual([]);
    // (a way off it from every point: World Construction)
    expect(capExitProblems(level, new PhysicsWorld(level)).filter((q) => q.includes(`solid ${named[0].id}`))).toEqual([]);
  }, 400_000);

  const level = build(1), trunk = level.solids.find((s) => entry.is(s, level))!.box, well = wellOf(level).box;

  it('nobody rests on it, gets a move back from it or has to be put back, wherever he comes down', () => {
    const sim = new Sim(level), on = (q: { x: number; y: number; z: number }) => Math.hypot(q.x - cx, q.z - cz) < C.great.r + 0.5 && Math.abs(q.y - trunk.max.y) < 0.3;
    // (its box's corners are off the round top)
    const r = capDrops(sim, realPlayer(sim).p, [trunk], 13, on, { grid: 0.3, skip: (q) => Math.hypot(q.x - cx, q.z - cz) > C.great.r });
    console.log(`TREE drops: ${r.drops} (${r.touched} touched, ${r.unplaced} without a clear start), ${r.moves} with a move, ${r.doubles} double jumps, put back ${r.rescued}, highest ${r.highest.toFixed(2)}, footholds ${r.footholds.length}, faults ${r.faults.length}`);
    expect(r.touched).toBeGreaterThan(100);
    expect(r.doubles).toBeGreaterThan(20);
    expect(r.rescued).toBe(0);
    expect([...r.faults, ...r.footholds.map((f) => JSON.stringify(f))].slice(0, 12)).toEqual([]);
  }, 1_800_000);

  it('from the well’s roof onto it, and on from there: never on his feet above the ring but on the wood’s own slope, and well under the shelf', () => {
    const to = Math.atan2(cx - wx, cz - wz), stood: string[] = [];
    let [tries, jumped, met, reached, again, high] = [0, 0, 0, 0, 0, -Infinity];
    for (const off of [-0.8, -0.4, 0, 0.4, 0.8]) for (const wait of [0, 2, 4, 8, 12]) for (const dash of [0, 10, 20, 30]) for (const turn of [-1.6, -0.8, 0, 0.8, 1.6]) {
      tries++;
      const sim = new Sim(level), { p } = realPlayer(sim, { x: wx + Math.sin(to) * 0.5 + Math.cos(to) * off, y: well.max.y + 1.2, z: wz + Math.cos(to) * 0.5 - Math.sin(to) * off }), stops = capStops(sim, p);
      // (north, to the shelf, is +z; he turns from there by `turn` once he has touched the trunk)
      let [well0, tree0, rose, near] = [-1, -1, -Infinity, Infinity];
      for (let k = 0; k < 240; k++) {
        const hit = stops();
        if (well0 < 0 && hit.some((b) => b === well)) well0 = k;
        if (well0 >= 0 && tree0 < 0 && hit.some((b) => b === trunk)) tree0 = k;
        const a = well0 < 0 ? -1 : k - well0 - wait, b = tree0 < 0 ? -1 : k - tree0, i = emptyInput(), jump = a === 0 || b === 2, dodge = (dash > 0 && a === dash) || b === 14;
        Object.assign(i, { move: { x: 0, y: 1 }, cameraYaw: b >= 0 ? turn : to });
        i.down = { ...i.down, forward: true, sprint: true, jump: (a >= 0 && a < 18) || (b >= 2 && b < 20) };
        i.pressed = { ...i.pressed, jump, dodge };
        sim.step(i, FIXED_DT);
        if (well0 >= 0) { rose = Math.max(rose, p.pos.y); high = Math.max(high, p.pos.y); near = Math.min(near, Math.hypot(p.pos.x - cx, p.pos.z - cz)); }
        if (p.body.grounded && p.pos.y > C.ring.y + 1 && p.pos.y > sim.physics.terrainHeight(p.pos.x, p.pos.z) + 0.6) stood.push(`(${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)})`);
        if (p.body.grounded && p.pos.y > CAMP_WOODS.shelf.y) stood.push(`ON THE SHELF (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)})`);
      }
      if (rose > well.max.y + 1) jumped++;
      if (near < C.great.r + 0.6) met++;
      if (tree0 >= 0) { reached++; if (rose > trunk.max.y + 1) again++; }
    }
    console.log(`TREE from the well: ${tries} tries, ${jumped} really double jumped off its roof, ${met} came against the trunk, ${reached} touched the trunk's top, ${again} rose over it, highest feet ${high.toFixed(2)}; stood: ${[...new Set(stood)].slice(0, 8).join(' ') || 'nowhere'}`);
    expect(jumped, 'he really jumps').toBeGreaterThan(50);
    // (its top is out of his reach from there: he comes against its side and drops off it)
    expect(met, 'he really comes against the trunk').toBeGreaterThan(50);
    expect([...new Set(stood)]).toEqual([]);
  }, 1_800_000);
});
