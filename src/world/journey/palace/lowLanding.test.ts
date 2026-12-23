// THE LANDING BEFORE GATE 11's DOOR LIES 1.6 m UNDER THE WALL WALK (`drillYard.ts`, `DRILL_YARD.w1Door.landing`; the Mechanics Lead, 2026-12-23).
// THE RULE: every footing of his before a wall that closes something shut lies 10.7 m or more under its top: 7.2 m for his best flight, two bounces off a
// launched enemy in it, and 3.5 to spare. The drill yard's south wall ends at 79.7 under its copings, so nothing he can stand on before it is higher than
// 69.0. The last 1.6 m up to the walk W1 are climbed BEHIND the bar, on five treads that go round the door on three sides, a bowl in its deck.
//  - THE RULE holds on paper, over every solid and all the ground before the wall, but for five places let off by name (`ROCKS`, `EARTH`); with both changes
//    off it does not, nor with the landing at 69.5, where it lay for a while (the controls);
//  - THE BAR reaches the new sill; ON FOOT he gets in and out by the open door, along the walk past the bowl, 20 of 20, and along the wall through it;
//  - NOBODY IS HELD in the doorway, on the treads or anywhere in the bowl; an enemy finds the same ways on foot (`courtFloor`).
// Seed 1; JOURNEY_LONG=1: seeds 1-3.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level, MAX_WALK_SLOPE_DEG, type Solid } from '../../../core/contract';
import { courtFloor } from '../../../core/barredGates';
import { emptyInput } from '../../../core/input';
import { box3, type Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { isUnstandableTop } from '../../../mechanics/shared/kinematics';
import { driveRoute } from '../../../poc/world/routeDriver';
import { buildJourney } from '../../ascent/journey';
import { type Chain, chainStep, realPlayer } from '../../realTries.testkit';
import { longForm } from '../mode';
import { DRILL_YARD } from './drillYard';
import { asBuilt } from './lift.testkit';
import { LADDER } from './kit';
import { PALACE_STAGES } from './palace';

const SEEDS = longForm() ? [1, 2, 3] : [1];
const T = 3_600_000;
/** as the game ships: read before any `built` switches a stage */
const SHIPPED = [PALACE_STAGES.lowLanding, PALACE_STAGES.barbicanWall];
/** `on` false: the landing at the deck's height and the barbican's walls without their copings, as before */
function built(seed: number, on: boolean): Level {
  Object.assign(PALACE_STAGES, { lowLanding: on, barbicanWall: on });
  try { return asBuilt(() => buildJourney(seed)); } finally { Object.assign(PALACE_STAGES, { lowLanding: true, barbicanWall: true }); }
}
/** every bar down as the slide-off solid it is, nobody in the level */
function shut(L: Level): Level {
  let id = Math.max(...L.solids.map((s) => s.id));
  const bars: Solid[] = (L.barredGates ?? []).flatMap((g) => g.bar.map((box) => ({ id: ++id, box, material: 'wood' as const, tag: 'gate-bar', slideTop: true })));
  return { ...L, solids: [...L.solids, ...bars], barredGates: [], checkpoints: [], spawns: { ...L.spawns, enemies: [] } };
}
/** every gate open: no bars at all, nobody in the level */
const open = (L: Level): Level => ({ ...L, barredGates: [], checkpoints: [], spawns: { ...L.spawns, enemies: [] } });

/** the rule: nothing to stand on between these two heights before the wall (79 and over are the walls themselves) */
const MOST = 69.0, WALLS = 79;
/** before the wall: from 60 m south of it up to its face, as wide as the yard and a flight's length more in the east, where the ground is open */
const BEFORE = { x0: -40, x1: 100, z0: 727.8, z1: 787.8 };
/** and outside its east wall, which is as low up to z 812 (he gets there over the low wall with every gate shut): a flight's length on past that */
const BESIDE = { x0: 62.5, x1: 100, z0: 787.8, z1: 826 };
const OUTSIDE = [BEFORE, BESIDE];
/** LET OFF BY NAME, seed 1: these places are higher than the rule allows. Each has its own box and its own highest value, so nothing new slips in beside
 *  them or on top of them */
interface Named { x0: number; x1: number; z0: number; z1: number; most: number }
/** one rock each */
const ROCKS: Named[] = [
  // (13 m from the wall: measured, he stays 4.5 m under its top from there, a launched enemy beside him or not. It may stay)
  { x0: -1.8, x1: 2.2, z0: 770.7, z1: 774.7, most: 69.1 },
  { x0: 84, x1: 86.2, z0: 770.9, z1: 773.1, most: 69.1 },
  { x0: 93.3, x1: 94.7, z0: 781.3, z1: 782.7, most: 69.66 },
];
const EARTH: Named[] = [
  // (the patch in the water yard and the bank on both sides of the low wall, on outside the east wall: World Terrain is lowering them to 68.9. Until then two
  //  bounces off a launched enemy leave 2.8 m under the east wall's top, measured, not 3.5. When that is on main these three names go)
  { x0: 60, x1: 61, z0: 776, z1: 784, most: 69.22 },
  { x0: 63, x1: 70, z0: 774, z1: 787, most: 69.73 },
  { x0: 64, x1: 71, z0: 788, z1: 825, most: 69.73 },
  // (beyond the brook, 20 m from the east wall)
  { x0: 83, x1: 92, z0: 774, z1: 787, most: 69.73 },
  { x0: 83, x1: 91, z0: 788, z1: 825, most: 69.7 },
];
/** the names are typed to a decimetre and a centimetre: a rock's box may differ by the rounding */
const NEAR = 0.05, HIGH = 0.005;
/** the scan reads the earth as the highest point under his whole footprint, so the high earth reaches this far out of its box */
const FOOT = 0.5;
const rockNamed = ({ material, box: b }: Solid, q: Named) => material === 'rock' && b.min.x >= q.x0 - NEAR && b.max.x <= q.x1 + NEAR && b.min.z >= q.z0 - NEAR && b.max.z <= q.z1 + NEAR && b.max.y <= q.most + HIGH;
const earthNamed = (p: Vec3, q: Named) => p.x >= q.x0 - FOOT && p.x <= q.x1 + FOOT && p.z >= q.z0 - FOOT && p.z <= q.z1 + FOOT && p.y <= q.most + HIGH;
const DOOR = DRILL_YARD.w1Door, DECK = LADDER.deck, R = 0.35;
/** the bowl behind the door, seen from above, from the wall's inner face to the edge of its highest tread */
const BOWL = { x0: 13.5, x1: 18.5, z0: 788.6, z1: 790.1 };
/** holding on, no jump */
const ON_FOOT: Chain = [999, null, null, false, null];
const show = (p: { x: number; y: number; z: number }) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;
const breaks = (y: number) => y > MOST + 1e-6 && y < WALLS;

/** the solids that reach into that ground: all of them, whatever their tag. A top is no footing only if it sheds everybody (`isUnstandableTop`: trunks
 *  and wards too) or a slide-off coping covers the whole of it */
function before(L: Level): { looked: number; tops: Solid[] } {
  const E = 1e-6, all = L.solids.filter((s) => OUTSIDE.some((B) => s.box.max.z > B.z0 && s.box.min.z < B.z1 && s.box.max.x > B.x0 && s.box.min.x < B.x1)), caps = L.solids.filter((s) => s.slideTop);
  const covered = ({ box: b }: Solid) => caps.some(({ box: c }) => Math.abs(c.min.y - b.max.y) < E && c.min.x <= b.min.x + E && c.max.x >= b.max.x - E && c.min.z <= b.min.z + E && c.max.z >= b.max.z - E);
  return { looked: all.length, tops: all.filter((s) => !isUnstandableTop(s) && !covered(s)) };
}

type Way = [name: string, points: { x: number; z: number }[]];
/** ten starts for each way, round its first point; walked by the real player, who has to end on the floor of its last. `lost`: a place he must not come to */
function walk(l: Level, ways: Way[], lost: (p: Vec3) => boolean = () => false): { runs: number; jumps: number; longest: number; bad: string[] } {
  const sim = new Sim(l), { p } = realPlayer(sim), ph = sim.physics, out = { runs: 0, jumps: 0, longest: 0, bad: [] as string[] };
  // (asked from under the door's lintel: the landing, the treads and the deck, and the court's ground)
  const floor = (x: number, z: number) => ph.groundHeight(x, z, DOOR.head - 0.5).y;
  sim.events.on('jump', (e) => { if (e.id === p.id) out.jumps++; });
  for (const [name, way] of ways) for (let n = 0; n < 10; n++) {
    // (0.15 to 0.6 m off the first point)
    const off = 0.15 * (1 + (n % 4)), a = (n * 2 * Math.PI) / 10, from = { x: way[0].x + off * Math.sin(a), z: way[0].z + off * Math.cos(a) }, end = way[way.length - 1];
    p.respawn({ ...from, y: floor(from.x, from.z) + 0.02 }, sim.context(emptyInput(), FIXED_DT));
    for (let k = 0; k < 20; k++) sim.step(emptyInput(), FIXED_DT);
    const r = driveRoute(sim, p, [from, ...way.slice(1)], { legTimeout: 10, arrive: 0.6, onStep: (_, q) => (lost(q.pos) ? `he is at ${show(q.pos)}` : null) });
    out.runs++;
    out.longest = Math.max(out.longest, r.steps);
    const why = r.failure ?? (Math.abs(p.pos.y - floor(end.x, end.z)) > 0.6 ? `he ends on another floor, ${show(p.pos)}` : null);
    if (why !== null) out.bad.push(`${name} from (${from.x.toFixed(2)}, ${from.z.toFixed(2)}): ${why}`);
  }
  return out;
}
const told = (r: ReturnType<typeof walk>) => `${r.runs - r.bad.length} of ${r.runs}, the longest ${(r.longest * FIXED_DT).toFixed(1)} s, ${r.jumps} jumps${r.bad.length ? `; not: ${r.bad.slice(0, 4).join(' | ')}` : ''}`;

for (const seed of SEEDS)
  describe(`the low landing before gate 11, seed ${seed}`, () => {
    const L = built(seed, true), bar = (L.barredGates ?? []).find((g) => g.id === 11)!.bar[0];

    it('the rule, on paper: before the drill yard\'s south wall and outside its east wall nothing to stand on is higher than 69.0 (or it is a wall of 79 and more, or let off by name); with both changes off there is', () => {
      expect(SHIPPED, 'both changes are on as the game ships').toEqual([true, true]);
      // (the names are seed 1's: on another seed the rocks and the earth lie differently, nothing is let off, and what of them is too high is printed, not
      // judged; everything that is built is judged on every seed)
      const named = seed === 1, rocks = named ? ROCKS : [], earth = named ? EARTH : [];
      const { looked, tops } = before(L), letOff = (s: Solid) => breaks(s.box.max.y) && rocks.some((q) => rockNamed(s, q));
      /** what breaks the rule in a level and is not let off */
      const over = (l: Level) => before(l).tops.filter((s) => breaks(s.box.max.y) && !letOff(s));
      const high = over(L), off = tops.filter(letOff);
      const say = (s: Solid) => `${s.tag ?? s.material} #${s.id} ${s.box.max.y.toFixed(2)} at x ${s.box.min.x.toFixed(1)} to ${s.box.max.x.toFixed(1)}, z ${s.box.min.z.toFixed(1)} to ${s.box.max.z.toFixed(1)}`;
      const five = tops.filter((s) => s.box.max.y < WALLS && !letOff(s)).sort((a, b) => b.box.max.y - a.box.max.y).slice(0, 5);
      // (the ground: where he can stand on it; the rock at the west rim, too steep for that, climbs past every height)
      const ph = new PhysicsWorld(L), ground: string[] = [];
      const places = earth.map(() => 0);
      let stands = 0, steep = 0, full = 0, soft = 0, top = { x: 0, y: -Infinity, z: 0 };
      for (const B of OUTSIDE) for (let x = Math.ceil(B.x0); x <= B.x1; x++) for (let z = Math.ceil(B.z0); z < B.z1; z++) {
        // (his feet rest on the highest ground under his whole footprint: on a slope that is not the ground at its middle)
        const at = { x, y: Math.max(...[[0, 0], [R, R], [R, -R], [-R, R], [-R, -R]].map(([a, b]) => ph.terrainHeight(x + a, z + b))), z };
        if (ph.terrain.slopeDeg(x, z) > MAX_WALK_SLOPE_DEG) { if (breaks(at.y)) steep++; continue; }
        // (nor under or inside a solid: counted, for these places are told apart from the ones he stands at)
        if (!ph.isFree(box3(x - R, at.y + 0.02, z - R, x + R, at.y + 1.72, z + R))) { full++; continue; }
        stands++;
        const name = breaks(at.y) ? earth.findIndex((q) => earthNamed(at, q)) : -1;
        if (name >= 0) { soft++; places[name]++; continue; }
        if (at.y < WALLS && at.y > top.y) top = at;
        if (breaks(at.y)) ground.push(show(at));
      }
      const highest = five.length && five[0].box.max.y > top.y ? say(five[0]) : `ground ${show(top)}`;
      console.log(`LOW LANDING seed ${seed}: ${looked} solids before the wall (${tops.length} with a top to stand on), the highest under ${WALLS} not let off: ${five.map(say).join(', ')}; ground at ${stands} places, the highest not let off ${show(top)}; ${steep} over the limit are too steep to stand on, ${full} places hold no body`);
      console.log(`LOW LANDING seed ${seed}: the highest standing place not let off: ${highest}; let off by name: ${off.length} rocks (${off.map(say).join(', ') || 'none'}) and ${soft} places on the earth${named ? '' : `; NOT JUDGED on this seed: ${high.filter((s) => s.material === 'rock').map(say).join(', ') || 'no rock'}, and ${ground.length} places on the earth: ${ground.slice(0, 12).join(' ')}`}`);
      expect(looked).toBeGreaterThan(80);
      expect(tops.length).toBeGreaterThan(50);
      expect(high.filter((s) => named || s.material !== 'rock').map(say)).toEqual([]);
      // (each name is one rock's: a second one in its place is not let off with it, and a name whose rock is gone goes too)
      expect(rocks.map((q) => off.filter((s) => rockNamed(s, q)).length), 'rocks to each name').toEqual(rocks.map(() => 1));
      expect(stands).toBeGreaterThan(3000);
      if (named) expect(ground.slice(0, 40), `${ground.length} places on the earth`).toEqual([]);
      // (a name whose earth has been lowered goes)
      expect(places.map((n) => n > 0), `places to each name of the earth: ${places.join(', ')}`).toEqual(places.map(() => true));
      const landing = tops.filter((s) => s.tag === 'walk-deck' && s.box.max.x === DOOR.x1);
      expect(landing.map((s) => s.box.max.y)).toEqual([68.9]);
      // THE CONTROL: the landing, the last step of its stair and the four walls as they were
      const was = over(built(seed, false));
      console.log(`LOW LANDING seed ${seed}: with both changes off ${was.length} break the rule: ${was.slice(0, 8).map(say).join(', ')}`);
      expect(was.filter((s) => s.tag === 'walk-deck').map((s) => s.box.max.y)).toEqual([DECK]);
      expect(was.filter((s) => s.tag === 'barbican-wall').map((s) => s.box.max.y)).toEqual([70, 70, 70, 70]);
      // (and the landing as it lay for a while, at 69.5: a slab of that height on it)
      const id = Math.max(...L.solids.map((s) => s.id)) + 1, slab: Solid = { id, box: box3(14.5, DOOR.landing, 785.8, DOOR.x1, 69.5, 788.6), material: 'stone', tag: 'walk-deck' };
      expect(over({ ...L, solids: [...L.solids, slab] }).filter((s) => s.tag === 'walk-deck').map((s) => [s.id, s.box.max.y]), 'the landing at 69.5').toEqual([[id, 69.5]]);
      // (and a block outside the east wall)
      const block: Solid = { id, box: box3(64, 67, 800, 66, 70, 802), material: 'stone', tag: 'block' };
      expect(over({ ...L, solids: [...L.solids, block] }).filter((s) => s.tag === 'block').map((s) => s.id), 'a block outside the east wall').toEqual([id]);
    }, T);

    it('the bar reaches the new sill, 68.9 to 73.5, jamb to jamb; before it nothing to stand on is higher than the landing', () => {
      for (const [is, want] of [[bar.min.y, 68.9], [bar.max.y, 73.5], [bar.min.x, 15], [bar.max.x, 17]]) expect(Math.abs(is - want), `${is}, not ${want}`).toBeLessThanOrEqual(0.01);
      const ph = new PhysicsWorld(shut(L));
      let n = 0, top = { x: 0, y: -Infinity, z: 0 };
      // (from under the lintel: the walls and the bar are higher than that; 0.05 m off the barbican's wall in the west)
      for (let x = 14.55; x <= 22 + 1e-6; x += 0.1) for (let z = 785.8; z < bar.min.z; z += 0.1) {
        const y = ph.groundHeight(x, z, bar.max.y - 0.05).y;
        n++;
        if (y > top.y) top = { x, y, z };
      }
      console.log(`LOW LANDING seed ${seed}: the bar ${show(bar.min)} to ${show(bar.max)}; before it the highest of ${n} places ${show(top)}`);
      expect(n).toBeGreaterThan(1000);
      expect(Math.abs(top.y - 68.9)).toBeLessThanOrEqual(0.01);
    }, T);

    it('gate open: in from the court, up the stair, through the door and onto the walk, and out again, 20 of 20, without a jump', () => {
      const way = [{ x: 19.5, z: 774 }, { x: 24, z: 786.8 }, { x: 15.9, z: 786.8 }, { x: 16, z: 790.8 }, { x: 8, z: 790.5 }];
      // (`driveRoute` never presses jump on a leg without a move of its own: these runs are the ones with jumping forbidden, and the count shows it)
      const r = walk(open(L), [['in', way], ['out', [...way].reverse()]]);
      console.log(`LOW LANDING seed ${seed}: in and out on foot ${told(r)}`);
      expect(r.runs).toBe(20);
      expect(r.bad).toEqual([]);
      expect(r.jumps).toBe(0);
    }, T);

    it('along the wall walk past the bowl, both ways, 20 of 20, gate shut and gate open, and he stays up on the deck', () => {
      const way = [{ x: 8, z: 790.7 }, { x: 22, z: 790.7 }];
      for (const [state, l] of [['shut', shut(L)], ['open', open(L)]] as const) {
        const r = walk(l, [['eastward', way], ['westward', [...way].reverse()]], (p) => p.y < DECK - 0.1);
        console.log(`LOW LANDING seed ${seed}: past the bowl, gate ${state}: ${told(r)}`);
        expect(r.runs, state).toBe(20);
        expect(r.bad, state).toEqual([]);
        expect(r.jumps, state).toBe(0);
      }
    }, T);

    it('along the wall with his shoulder to it he goes down into the bowl and up again, both ways, gate shut and open, without a jump; pressed against the wall he stops at the shut door\'s jamb where he did with the old landing, and walks on once he turns off it', () => {
      const old = built(seed, false), line: string[] = [], bad: string[] = [];
      let tries = 0, straight = 0;
      /** who did not get across in 5 s, and where he stood then; who did not get on after turning off the wall; `legs`: each straight walk along the wall */
      const cross = (l: Level, leans: number[]) => {
        const sim = new Sim(l), { p } = realPlayer(sim), stopped = new Map<string, string>(), held: string[] = [];
        const legs: { name: string; low: number; end: number; jumps: number; across: boolean }[] = [];
        let freed = 0, n = 0, jumps = 0, low = Infinity;
        sim.events.on('playerReturned', (e) => { if (e.reason === 'unstuck') freed++; });
        sim.events.on('jump', (e) => { if (e.id === p.id) jumps++; });
        // (from the wall's face, his radius and 1 cm, out past the middle of the bowl)
        for (const dir of [1, -1]) for (const z of [788.96, 789, 789.05, 789.15, 789.4]) for (const lean of leans) {
          const name = `${dir > 0 ? 'east' : 'west'} at z ${z}, leaning ${lean}`, there = () => (dir > 0 ? p.pos.x > 19.5 : p.pos.x < 12.5);
          const go = (yaw: number, ticks: number) => { for (let k = 0; k < ticks && !there(); k++) { chainStep(sim, p, yaw, k, ON_FOOT); low = Math.min(low, p.pos.y); } };
          p.respawn({ x: dir > 0 ? 11 : 21, y: DECK + 0.02, z }, sim.context(emptyInput(), FIXED_DT));
          for (let k = 0; k < 20; k++) sim.step(emptyInput(), FIXED_DT);
          n++;
          low = Infinity;
          jumps = 0;
          go(dir * (Math.PI / 2 + lean), 300);
          if (lean === 0) legs.push({ name, low, end: p.pos.y, jumps, across: there() });
          if (there()) continue;
          stopped.set(name, show(p.pos));
          go(dir * (Math.PI / 4), 30);
          go(dir * (Math.PI / 2), 150);
          if (!there()) held.push(`${name}: stopped at ${stopped.get(name)}, and 3 s after he turned off the wall still at ${show(p.pos)}`);
        }
        return { n, stopped, held, freed, legs };
      };
      for (const [state, gates, leans] of [['shut', shut, [0, 0.15]], ['open', open, [0]]] as const) {
        const now = cross(gates(L), [...leans]), was = cross(gates(old), [...leans]);
        tries += now.n;
        for (const [name, at] of now.stopped) if (!was.stopped.has(name)) bad.push(`gate ${state}, ${name}: stopped at ${at}, with the old landing he was not`);
        for (const q of now.held) bad.push(`gate ${state}, ${q}`);
        // (STRAIGHT ALONG THE WALL nothing stops him: two risers down at least, however far from the wall he goes, his footprint rests on the higher tread; and up again)
        for (const q of now.legs) {
          straight++;
          if (!q.across || q.jumps || q.low > DECK - 0.4 || Math.abs(q.end - DECK) > 0.1) bad.push(`gate ${state}, ${q.name}: ${q.across ? 'across' : 'not across'}, ${q.jumps} jumps, down to ${q.low.toFixed(2)}, at the end ${q.end.toFixed(2)}`);
        }
        if (now.freed) bad.push(`gate ${state}: the game had to free him ${now.freed} times`);
        line.push(`gate ${state}: straight ${now.legs.filter((q) => q.across).length} of ${now.legs.length} across, down to ${Math.min(...now.legs.map((q) => q.low)).toFixed(2)}; ${now.stopped.size} stopped (${[...new Set(now.stopped.values())].join(' ')}), with the old landing ${was.stopped.size} (${[...new Set(was.stopped.values())].join(' ')}), ${now.held.length} held`);
      }
      console.log(`LOW LANDING seed ${seed}: along the wall through the bowl ${tries} tries; ${line.join('; ')}; faults ${bad.length}: ${bad.slice(0, 4).join(' | ')}`);
      expect([tries, straight]).toEqual([30, 20]);
      expect(bad).toEqual([]);
    }, T);

    it('nobody is held in the doorway, on the treads or anywhere in the bowl, its sides included: set down there he stands within 2 s and walks out; the shut bar is never passed', () => {
      // (the landing and the doorway, 5 by 11 places; the bowl from edge to edge and 0.2 m past it, up to the merlon, 19 by 9)
      const grid: { x: number; z: number }[] = [], SIDE = 0.2;
      for (let i = 0; i < 5; i++) for (let k = 0; k < 11; k++) grid.push({ x: 15.4 + 0.3 * i, z: 786.2 + 0.25 * k });
      for (let x = BOWL.x0 - SIDE; x <= BOWL.x1 + SIDE + 1e-6; x += 0.3) for (let z = BOWL.z0 + 0.4; z <= BOWL.z1 + 0.9 + 1e-6; z += 0.25) grid.push({ x, z });
      for (const [state, l] of [['shut', shut(L)], ['open', open(L)]] as const) {
        const sim = new Sim(l), { p } = realPlayer(sim), ph = sim.physics, bad: string[] = [];
        let places = 0, skipped = 0, walls = 0, freed = 0, least = Infinity;
        sim.events.on('playerReturned', (e) => { if (e.reason === 'unstuck') freed++; });
        for (const { x, z } of grid) {
          // (0.6 m over the highest thing under his whole footprint)
          const y = Math.max(...[[0, 0], [R, R], [R, -R], [-R, R], [-R, -R]].map(([a, b]) => ph.groundHeight(x + a, z + b, DOOR.head - 0.5).y)) + 0.6;
          if (!ph.isFree(box3(x - R, y, z - R, x + R, y + 1.7, z + R))) { skipped++; continue; }
          places++;
          const name = `gate ${state}, from ${show({ x, y, z })}`, freed0 = freed, south = z < bar.min.z;
          let crossed = false;
          const look = () => { if (state === 'shut' && (south ? p.pos.z > bar.min.z : p.pos.z < bar.max.z)) crossed = true; };
          p.respawn({ x, y, z }, sim.context(emptyInput(), FIXED_DT));
          for (let k = 0; k < 120 && !p.body.grounded; k++) { sim.step(emptyInput(), FIXED_DT); look(); }
          if (!p.body.grounded) { bad.push(`${name}: not on his feet after 2 s, ${show(p.pos)}`); continue; }
          // (the open side: before the shut bar east, down the stair, a little to the south so that the jamb does not stop him; else north, onto the walk)
          const at = { ...p.pos }, yaw = state === 'shut' && south ? Math.PI * 0.6 : 0;
          for (let k = 0; k < 60; k++) { chainStep(sim, p, yaw, k, ON_FOOT); look(); }
          const got = Math.hypot(p.pos.x - at.x, p.pos.z - at.z), battlements = p.pos.z > 791;
          if (got >= 0.5) least = Math.min(least, got);
          else if (battlements) walls++;
          else bad.push(`${name}: ${got.toFixed(2)} m in 1 s, ${show(p.pos)}, ${p.body.mode}`);
          if (freed > freed0) bad.push(`${name}: the game had to free him, ${show(p.pos)}`);
          if (crossed) bad.push(`${name}: past the shut bar, ${show(p.pos)}`);
        }
        console.log(`LOW LANDING seed ${seed}: gate ${state}: set down at ${places} places (${skipped} skipped: he does not fit), ${walls} stand at the battlements, the shortest way of the others in 1 s ${least.toFixed(2)} m; faults ${bad.length}: ${bad.slice(0, 4).join(' | ')}`);
        // (with the bar down he fits nowhere in it: five rows of the doorway's eleven, 25 of the 226 places; with the gate open he fits everywhere)
        expect(places + skipped, state).toBe(226);
        expect(places, state).toBeGreaterThanOrEqual(state === 'open' ? 226 : 195);
        expect(bad, state).toEqual([]);
      }
    }, T);

    it('an enemy finds the ways on foot too (`courtFloor`, no step higher than a stair\'s): along the walk past the bowl, and with the gate open down to the landing', () => {
      const west = { x: 8, y: DECK, z: 790.5 }, east = { x: 22, y: DECK, z: 790.5 }, landing = { x: 15.9, y: DOOR.landing, z: 786.8 };
      const joined = (l: Level) => {
        // (the landing, the door, the bowl and this stretch of the walk; the box begins 0.1 m under the landing, so the court's floor and the yard's are not in it and no
        // way round them counts)
        const ways = courtFloor(new PhysicsWorld(l), box3(5, DOOR.landing - 0.1, 785, 24.1, 76, 792), DECK, LADDER.riser + 0.01), from = ways(west);
        return { areas: from.size, east: [...ways(east)].some((k) => from.has(k)), landing: [...ways(landing)].some((k) => from.has(k)) };
      };
      const s = joined(shut(L)), o = joined(open(L));
      console.log(`LOW LANDING seed ${seed}: on foot from the walk's west: gate shut ${JSON.stringify(s)}, gate open ${JSON.stringify(o)}`);
      expect([o.areas > 0, o.east, o.landing]).toEqual([true, true, true]);
      // (and the shut bar is the only thing between them)
      expect([s.areas > 0, s.east, s.landing]).toEqual([true, true, false]);
    }, T);
  });
