// THE BARBICAN's FOUR SIDE WALLS ARE NO PLATFORM (`copings.ts`, `copeBarbicanWalls`; the Mechanics Lead's rule, 2026-12-23): their top, 70, stood 9.7 m
// under the drill yard's south wall (its body ends at 79.7), 1 m too high to stand on (10.7 m is the rule). Now their last 0.3 m sheds him, by the same cut as
// the low yard wall's.
//  - NOTHING LOOKS DIFFERENT, no id moves, the rules for slide-off tops hold, and no top is level with ground or deck beside it (he would shake there);
//  - NOBODY STANDS ON THEM, let fall on them anywhere (the shared drop test); without the copings he does (the control);
//  - WHOEVER SLIDES OFF is before gate 1; FROM THE LANDING before gate 11's door, 1.1 m under the first one's top, he is not caught on it;
//  - NOBODY BESIDE THEM IS HELD, and he gets round them on foot by the side gates, both ways.
// How near he comes to the drill yard's walls from what is left to stand on is the Movement Audit's to measure. Seed 1; JOURNEY_LONG=1: seeds 1-3.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level, type Solid } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { box3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { driveRoute } from '../../../poc/world/routeDriver';
import { courtCourses } from '../../../render/world/courtCoping';
import { buildJourney } from '../../ascent/journey';
import { capDrops, capStops, type Chain, chainStep, type RealPlayer, realPlayer } from '../../realTries.testkit';
import { capExitProblems, slideTopProblems } from '../../slideTop';
import { STRETCH_OF } from '../../stretch';
import { longForm } from '../mode';
import { BARBICAN_WALLS, barbicanWalls, COPING, COPINGS_OF } from './copings';
import { DRILL_YARD } from './drillYard';
import { asBuilt } from './lift.testkit';
import { PALACE_BY } from './kit';
import { PALACE_STAGES } from './palace';

const SEEDS = longForm() ? [1, 2, 3] : [1];
const T = 3_600_000;
function built(seed: number, on: boolean): Level {
  Object.assign(PALACE_STAGES, { barbicanWall: on });
  try { return asBuilt(() => buildJourney(seed)); } finally { Object.assign(PALACE_STAGES, { barbicanWall: true }); }
}
/** every bar down as the slide-off solid it is, nobody in the level */
function shut(L: Level): Level {
  let id = Math.max(...L.solids.map((s) => s.id));
  const bars: Solid[] = (L.barredGates ?? []).flatMap((g) => g.bar.map((box) => ({ id: ++id, box, material: 'wood' as const, tag: 'gate-bar', slideTop: true })));
  return { ...L, solids: [...L.solids, ...bars], barredGates: [], checkpoints: [], spawns: { ...L.spawns, enemies: [] } };
}
/** the drill yard's south wall begins here: north of it he is past gate 1 */
const NORTH = 787.8;
/** the yard wall's inner face: beyond it the wall walk */
const INNER = 788.6;
const at3 = (q: { x: number; y: number; z: number }) => `(${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`;
/** the four walls' top, and that of the landing before gate 11's door (`walk-deck`, x 14.5 to 17, z 785.8 to 788.6) */
const TOP = BARBICAN_WALLS.top, DECK = DRILL_YARD.w1Door.landing;
const R = 0.35, WEST = -Math.PI / 2, EAST = Math.PI / 2;
/** holding on, no jump */
const ON_FOOT: Chain = [999, null, null, false, null];
const show = (p: { x: number; y: number; z: number }) => `(${p.x.toFixed(1)}, ${p.y.toFixed(2)}, ${p.z.toFixed(1)})`;
/** down: on his feet under the copings, the landing included */
const below = (p: RealPlayer) => p.body.grounded && p.pos.y < TOP - 0.4;

for (const seed of SEEDS)
  describe(`the barbican's four side walls before gate 1, seed ${seed}`, () => {
    const L = built(seed, true), bare = built(seed, false), olds = barbicanWalls(bare);
    /** each old wall with what became of it: the wall and its coping (`COPINGS_OF`) */
    const walls = olds.map((old) => {
      const id = [...COPINGS_OF.get(L)!].find(([, wallId]) => wallId === old.id)![0], { min, max } = old.box;
      return { name: `x ${min.x}, z ${min.z} to ${max.z}`, old, wall: L.solids.find((s) => s.id === old.id)!, cap: L.solids.find((s) => s.id === id)!, x0: min.x, x1: max.x, z0: min.z, z1: max.z };
    });
    /** the two that run up to the yard's wall; the first of them has the landing beside it */
    const northern = walls.filter((w) => w.z1 > NORTH), first = northern.find((w) => w.x1 < DRILL_YARD.w1Door.x0)!;

    it('nothing looks different: each wall and its coping are its old outline, drawn as one; the four copings sit together, no earlier id moves and no other piece changes; the rules hold; nothing beside them is level with them', () => {
      expect([walls.length, northern.length]).toEqual([4, 2]);
      const at = L.solids.indexOf(walls[0].cap);
      expect(L.solids.slice(at, at + 4).map((s) => s.id)).toEqual(walls.map((w) => w.cap.id));
      const rec = (STRETCH_OF.get(L)?.replaced ?? []).filter((r) => r.kind === 'solid' && r.by === PALACE_BY);
      /** where a wall ends now: the northern two inside the yard's wall, 4 cm short of its inner face, or their copings lie beside the treads behind it */
      const end = (s: Solid) => (s.box.max.z > NORTH ? BARBICAN_WALLS.end : s.box.max.z);
      expect(northern.map((w) => [w.z1, end(w.old)]), 'inside the yard\'s wall, z 787.8 to 788.6').toEqual([[788.6, 788.56], [788.6, 788.56]]);
      for (const { name, old, wall, cap } of walls) {
        expect([cap.tag, cap.material, cap.slideTop, wall.slideTop], name).toEqual([COPING.tag, old.material, true, undefined]);
        expect({ ...wall, box: old.box }, name).toEqual(old);
        expect(wall.box, name).toEqual(box3(old.box.min.x, old.box.min.y, old.box.min.z, old.box.max.x, TOP - COPING.high, end(old)));
        expect(cap.box, name).toEqual(box3(old.box.min.x, TOP - COPING.high, old.box.min.z, old.box.max.x, TOP, end(old)));
        expect([rec.some((r) => r.id === cap.id && r.added), rec.some((r) => r.id === old.id)], name).toEqual([true, true]);
      }
      // (everything built before the four copings keeps its id and box; stages built after them — e.g. moveHall — keep every piece, shifted by +4 ids)
      const cut = new Set(olds.map((s) => s.id)), noId = (s: Solid) => ({ ...s, id: 0 });
      expect(L.solids.slice(0, at).filter((s) => !cut.has(s.id))).toEqual(bare.solids.slice(0, at).filter((s) => !cut.has(s.id)));
      expect(L.solids.slice(at + 4).map(noId)).toEqual(bare.solids.slice(at).map(noId));
      const drawn = (s: Solid) => (cut.has(s.id) ? { ...s, box: box3(s.box.min.x, s.box.min.y, s.box.min.z, s.box.max.x, s.box.max.y, end(s)) } : s);
      expect(courtCourses(L.solids).map(noId)).toEqual(courtCourses(bare.solids).map(drawn).map(noId));
      expect(slideTopProblems(L)).toEqual([]);
      const ph = new PhysicsWorld(shut(L));
      expect(capExitProblems(L, ph).filter((q) => walls.some((w) => q.includes(`${w.cap.id}`)))).toEqual([]);
      // (asked from 1 m over the top, or anything a little higher than it would not be found; north of z 787.6 is the other wall)
      for (const w of walls) {
        const ground = { n: 0, gap: Infinity, at: '' }, landing = { n: 0, gap: Infinity, at: '' };
        for (let z = w.z0 + 0.2; z < Math.min(w.z1, 787.6) + 1e-6; z += 0.2) for (const x of [w.x0 - 0.2, w.x0 - 0.4, w.x1 + 0.2, w.x1 + 0.4]) {
          const g = ph.groundHeight(x, z, TOP + 1), d = Math.abs(TOP - g.y), q = g.solid?.tag === 'walk-deck' ? landing : ground;
          q.n++;
          if (d < q.gap) { q.gap = d; q.at = show({ x, y: g.y, z }); }
        }
        console.log(`BARBICAN WALL seed ${seed}, ${w.name}: nearest to its top in height: the ground ${ground.gap.toFixed(2)} m off, at ${ground.at} (${ground.n} places); the landing ${landing.n ? `${landing.gap.toFixed(2)} m off, at ${landing.at} (${landing.n} places)` : 'is not beside it'}`);
        expect(ground.n, w.name).toBeGreaterThan(200);
        if (w === first) expect(landing.n, w.name).toBeGreaterThan(10);
        else expect(landing.n, w.name).toBe(0);
        expect(Math.min(ground.gap, landing.gap), w.name).toBeGreaterThan(0.45);
        if (w === first) expect(landing.gap, 'from the landing up to the coping beside it').toBeCloseTo(1.1, 2);
      }
    }, T);

    it('let go on them anywhere, still and moving, with every air move he has: no foothold, no rest, unhurt (`capDrops`); without the copings he stands there', () => {
      /** `inner`: the starts beyond the yard's wall, over its wall walk, where nobody is while the gates are shut; `rests`: those of them that ended standing there */
      const run = (l: Level, tops: ReturnType<typeof box3>[]) => {
        const sim = new Sim(shut(l)), p = realPlayer(sim).p, from = { x: 20, y: 0, z: 775 }, inner = new Set<string>(), rests = new Map<string, string>();
        from.y = sim.physics.groundHeight(from.x, from.z, TOP).y;
        const at = (q: { x: number; y: number; z: number }) => `(${q.x.toFixed(2)}, ${q.y.toFixed(2)}, ${q.z.toFixed(2)})`, step = sim.step.bind(sim);
        let start = '', was = { ...p.pos };
        sim.step = (input, dt) => {
          // (set down since the last step: a new start. Those 12 m up are `capDrops`' own way of taking his jump off the ground from him)
          if (Math.hypot(p.pos.x - was.x, p.pos.y - was.y, p.pos.z - was.z) > 0.05) {
            start = p.pos.z > INNER && p.pos.y < TOP + 8 ? at(p.pos) : '';
            if (start) inner.add(start);
          }
          const c = step(input, dt);
          was = { ...p.pos };
          if (start && p.body.grounded && p.pos.z > INNER) rests.set(start, at(p.pos));
          return c;
        };
        return { ...capDrops(sim, p, tops, 17, (q) => q.y > TOP - 0.4, { grid: 1, back: { from, ok: (q) => q.z < NORTH } }), inner, rests };
      };
      // (the northern two run on under the yard's wall, 80 high: only what lies before it can be dropped on)
      const caps = walls.map((w) => w.cap.box), before = caps.map((b) => box3(b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, Math.min(b.max.z, NORTH)));
      // WHY: dropped on over their whole length he also starts over the wall walk, on the inner side, and comes to stand on it: no start a player has
      const whole = run(L, caps.filter((b) => b.max.z > NORTH).map((b) => box3(b.min.x, b.min.y, NORTH, b.max.x, b.max.y, b.max.z)));
      console.log(`BARBICAN WALL seed ${seed}: over the 0.8 m under the yard's wall ${whole.drops} drops, ${whole.inner.size} starts on the inner side, ${whole.rests.size} of them end standing: ${[...whole.rests].map(([a, b]) => `${a} -> ${b}`).join(' | ')}; footholds ${whole.footholds.map((f) => at3(f.at)).join(' ')}`);
      expect(whole.footholds.filter((f) => f.at.z < INNER).map((f) => at3(f.at)), 'before the yard\'s wall').toEqual([]);
      const r = run(L, before), c = run(bare, before);
      expect([...r.inner], 'no start on the inner side').toEqual([]);
      console.log(`BARBICAN WALL seed ${seed}: ${r.drops} drops, ${r.touched} touch it, ${r.unplaced} without a clear start, ${r.footholds.length} footholds, ${r.rescued} put back; faults ${r.faults.length}: ${r.faults.slice(0, 3).join(' | ')}; without the copings ${c.footholds.length} footholds in ${c.drops}`);
      for (const q of r.pieces) expect(q.drops, `x ${q.box.min.x}, z ${q.box.min.z}`).toBeGreaterThan(100);
      // (some arrivals over an end meet the higher wall there first)
      expect(r.touched / r.drops).toBeGreaterThanOrEqual(0.85);
      expect(r.footholds).toEqual([]);
      expect(r.faults).toEqual([]);
      for (const q of c.pieces) {
        const n = c.footholds.filter((f) => f.at.x > q.box.min.x - R && f.at.x < q.box.max.x + R && f.at.z > q.box.min.z - R && f.at.z < q.box.max.z + R).length;
        expect(n, `without its coping: x ${q.box.min.x}, z ${q.box.min.z}`).toBeGreaterThan(50);
      }
    }, T);

    it('whoever slides off comes down before gate 1, on either side of each wall', () => {
      const sim = new Sim(shut(L)), { p } = realPlayer(sim), bad: string[] = [], sides: { name: string; west: number; east: number }[] = [];
      for (const w of walls) {
        let west = 0, east = 0;
        for (let z = w.z0 + 0.6; z < Math.min(w.z1 - 0.6, 787.2) + 1e-6; z += 0.5) for (const x of [w.x0 + 0.1, w.x0 + 0.4, w.x1 - 0.4, w.x1 - 0.1]) {
          p.respawn({ x, y: TOP + 1.2, z }, sim.context(emptyInput(), FIXED_DT));
          for (let k = 0; k < 600 && !below(p); k++) sim.step(emptyInput(), FIXED_DT);
          if (!below(p) || p.pos.z > NORTH) bad.push(`from (${x}, ${z.toFixed(1)}): ${show(p.pos)}`);
          else if (p.pos.x < (w.x0 + w.x1) / 2) west++;
          else east++;
        }
        sides.push({ name: w.name, west, east });
      }
      console.log(`BARBICAN WALL seed ${seed}: they come down ${sides.map((q) => `${q.name}: ${q.west} west of it, ${q.east} east of it`).join('; ')}`);
      expect(bad).toEqual([]);
      expect(sides.length).toBe(4);
      for (const q of sides) expect(Math.min(q.west, q.east), q.name).toBeGreaterThanOrEqual(10);
    }, T);

    it('from the landing he is not caught: west against the wall, 1.1 m higher, on foot he does not get onto it, and jumping onto it he is on his feet under the coping within 3 s', () => {
      const sim = new Sim(shut(L)), { p } = realPlayer(sim), bad: string[] = [], line: string[] = [];
      const stops = capStops(sim, p), W = first;
      let freed = 0, longest = 0, longestAt = '', touching = 0, tried = 0;
      sim.events.on('playerReturned', (e) => { if (e.reason === 'unstuck') freed++; });
      // [what, the tick he lets go of the stick, the chain]: on foot he holds on, or lets go; jumping he holds on (that mostly carries him right over the
      // coping), or lets go after the take-off, from the wall's foot and from 0.65 m before it: so he comes down on it. (1.1 m up take him 7 ticks with the key held:
      // whoever lets go much sooner falls back onto the landing)
      const tries: [what: string, letGo: number, way: Chain][] = [
        ['on foot', Infinity, ON_FOOT],
        ...Array.from({ length: 24 }, (_, n): [string, number, Chain] => [`on foot for ${n + 6} ticks`, n + 6, ON_FOOT]),
        ...Array.from({ length: 24 }, (_, n): [string, number, Chain] => [`jump after ${n} ticks`, Infinity, [n, null, null, false, null]]),
        ...Array.from({ length: 24 }, (_, n): [string, number, Chain] => [`jump from the wall's foot, let go after ${n + 2} ticks`, 20 + n + 2, [20, null, null, false, null]]),
        ...Array.from({ length: 16 }, (_, n): [string, number, Chain] => [`jump at once, let go after ${2 * n + 2} ticks`, 2 * n + 2, [0, null, null, false, null]]),
      ];
      for (const z of [786.2, 786.8, 787.3]) {
        let higher = 0, onto = 0, across = 0;
        for (const [what, letGo, way] of tries) {
          p.respawn({ x: 15.5, y: DECK + 0.02, z }, sim.context(emptyInput(), FIXED_DT));
          for (let k = 0; k < 20; k++) sim.step(emptyInput(), FIXED_DT);
          const name = `z ${z}, ${what}`, freed0 = freed;
          if (!below(p) || Math.abs(p.pos.y - DECK) > 0.1) { bad.push(`${name}: he does not stand on the landing: ${show(p.pos)}`); continue; }
          tried++;
          stops();
          // `up`: the tick from which his feet have been higher than the landing + 0.2; -1 while he is down. He is watched for 5 s, or until he is
          // down west of the wall; whoever is up just then until he is down
          let up = -1, rose = false, touched = false, beyond = false, late = false;
          for (let k = 0; k < 500 && (k < 300 || up >= 0) && !late; k++) {
            if (k < letGo) chainStep(sim, p, WEST, k, way);
            else sim.step(emptyInput(), FIXED_DT);
            if (stops().includes(W.cap.box)) touched = true;
            if (p.pos.z > NORTH) beyond = true;
            if (up < 0 && p.pos.y > DECK + 0.2) { up = k; rose = true; }
            if (up >= 0 && (k - up) * FIXED_DT > 3) late = true;
            if (!below(p)) continue;
            if (up >= 0 && k - up > longest) { longest = k - up; longestAt = name; }
            up = -1;
            if (p.pos.x < W.x0) break;
          }
          // (caught in the middle of a step at the end: he lets go and settles)
          for (let k = 0; k < 60 && !late && !below(p); k++) sim.step(emptyInput(), FIXED_DT);
          if (rose) higher++;
          if (touched) onto++;
          // (a step takes him 0.4 m up at most)
          if (way === ON_FOOT && (rose || touched)) bad.push(`${name}: on foot he gets up the wall, ${show(p.pos)}`);
          if (p.pos.x < W.x0) across++;
          if (beyond) bad.push(`${name}: past the yard's wall, ${show(p.pos)}`);
          if (freed > freed0) bad.push(`${name}: the game had to free him, ${show(p.pos)}`);
          if (late) bad.push(`${name}: not down within 3 s, ${show(p.pos)}, ${p.body.mode}`);
          else if (!below(p)) bad.push(`${name}: not on his feet under the coping at the end, ${show(p.pos)}, ${p.body.mode}`);
        }
        touching += onto;
        line.push(`z ${z}: of ${tries.length} tries ${higher} higher than the landing, ${onto} touch the coping, ${across} end west of the wall`);
      }
      console.log(`BARBICAN WALL seed ${seed}: from the landing ${line.join('; ')}; the longest until he is down ${(longest * FIXED_DT).toFixed(2)} s (${longestAt}); faults ${bad.length}: ${bad.slice(0, 4).join(' | ')}`);
      expect(bad).toEqual([]);
      expect(tried).toBe(3 * tries.length);
      expect(touching).toBeGreaterThanOrEqual(20);
    }, T);

    it('nobody set down beside any of the four is held: he comes to the ground and walks away along the wall', () => {
      const sim = new Sim(shut(L)), { p } = realPlayer(sim), ph = sim.physics, bad: string[] = [];
      let freed = 0;
      sim.events.on('playerReturned', (e) => { if (e.reason === 'unstuck') freed++; });
      for (const w of walls) {
        const bad0 = bad.length;
        let tried = 0, skipped = 0, least = Infinity;
        for (let z = w.z0 + 0.5; z < Math.min(w.z1, 787.4); z++) for (const x of [w.x0 - 0.5, w.x0 - 1.2, w.x1 + 0.5, w.x1 + 1.2]) {
          // (the highest thing under his whole footprint, the landing too)
          const y = Math.max(...[[0, 0], [R, R], [R, -R], [-R, R], [-R, -R]].map(([a, b]) => ph.groundHeight(x + a, z + b, TOP - 0.5).y));
          if (!ph.isFree(box3(x - R, y + 0.02, z - R, x + R, y + 1.5 + 1.7, z + R))) { skipped++; continue; }
          tried++;
          const freed0 = freed, north = z < 775;
          p.respawn({ x, y: y + 1.5, z }, sim.context(emptyInput(), FIXED_DT));
          for (let k = 0; k < 180 && !p.body.grounded; k++) sim.step(emptyInput(), FIXED_DT);
          if (!p.body.grounded) { bad.push(`from (${x}, ${z}): not on the ground after 3 s, ${show(p.pos)}`); continue; }
          const z0 = p.pos.z, at = show(p.pos);
          for (let k = 0; k < 60; k++) chainStep(sim, p, north ? 0 : Math.PI, k, ON_FOOT);
          const got = north ? p.pos.z - z0 : z0 - p.pos.z;
          least = Math.min(least, got);
          if (got < 1.5 || freed > freed0) bad.push(`from ${at}: ${got.toFixed(2)} m ${north ? 'north' : 'south'} in 1 s${freed > freed0 ? ', the game had to free him' : ''}, ${show(p.pos)}`);
        }
        console.log(`BARBICAN WALL seed ${seed}, ${w.name}: set down beside it at ${tried} places (${skipped} skipped: he does not fit), ${bad.length - bad0} held; the shortest way in 1 s ${least.toFixed(2)} m`);
        expect(tried, w.name).toBeGreaterThan(40);
      }
      expect(bad).toEqual([]);
    }, T);

    it('he gets round the two northern ones on foot by the side gates, both ways, 20 of 20 each', () => {
      const sim = new Sim(shut(L)), { p } = realPlayer(sim);
      const ways: [which: string, there: { x: number; z: number }[]][] = [
        ['the western one', [{ x: 9, z: 780 }, { x: 11, z: 770 }, { x: 17, z: 770 }, { x: 19, z: 776 }]],
        ['the eastern one', [{ x: 33, z: 780 }, { x: 35.5, z: 770 }, { x: 40.5, z: 770 }, { x: 43, z: 776 }]],
      ];
      for (const [which, there] of ways) {
        const bad: string[] = [];
        let runs = 0, longest = 0;
        for (const [name, way] of [['eastward', there], ['westward', [...there].reverse()]] as const) for (let n = 0; n < 10; n++) {
          // (ten starts round the first point, 0.15 to 0.6 m off it)
          const off = 0.15 * (1 + (n % 4)), a = (n * 2 * Math.PI) / 10, from = { x: way[0].x + off * Math.sin(a), z: way[0].z + off * Math.cos(a) };
          p.respawn({ ...from, y: sim.physics.groundHeight(from.x, from.z, TOP).y + 0.02 }, sim.context(emptyInput(), FIXED_DT));
          for (let k = 0; k < 20; k++) sim.step(emptyInput(), FIXED_DT);
          const r = driveRoute(sim, p, [from, ...way.slice(1)], { legTimeout: 10 });
          runs++;
          longest = Math.max(longest, r.steps);
          if (r.failure !== null) bad.push(`${name} from (${from.x.toFixed(2)}, ${from.z.toFixed(2)}): ${r.failure}`);
        }
        console.log(`BARBICAN WALL seed ${seed}: round ${which} on foot ${runs - bad.length} of ${runs}, the longest ${(longest * FIXED_DT).toFixed(1)} s${bad.length ? `; not: ${bad.slice(0, 4).join(' | ')}` : ''}`);
        expect(runs, which).toBe(20);
        expect(bad, which).toEqual([]);
      }
    }, T);

    it('for information: a plain running jump straight across the two northern ones from 2.5 m beside them; nobody who jumps there ends past gate 1', () => {
      const sim = new Sim(shut(L)), { p } = realPlayer(sim), beyond: string[] = [];
      let tries = 0;
      for (const w of northern) for (const [name, x, yaw] of [['eastward', w.x0 - 2.5, EAST], ['westward', w.x1 + 2.5, WEST]] as const) {
        const line: string[] = [];
        let across = 0, n = 0;
        for (let z = 773; z <= 785; z += 2) {
          const at = { x, y: sim.physics.groundHeight(x, z, TOP + 0.5).y, z }, way = yaw === EAST ? 1 : -1;
          let over = 0;
          for (const run of [8, 14, 20, 26]) {
            p.respawn({ ...at, y: at.y + 0.02 }, sim.context(emptyInput(), FIXED_DT));
            for (let k = 0; k < 20; k++) sim.step(emptyInput(), FIXED_DT);
            for (let k = 0; k < 150 && (way > 0 ? p.pos.x < w.x1 + 0.5 : p.pos.x > w.x0 - 0.5); k++) chainStep(sim, p, yaw, k, [run, null, null, false, null]);
            for (let k = 0; k < 240 && !p.body.grounded; k++) sim.step(emptyInput(), FIXED_DT);
            n++;
            if (p.body.grounded && (way > 0 ? p.pos.x > w.x1 : p.pos.x < w.x0)) over++;
            if (p.pos.z > NORTH) beyond.push(`${w.name}, ${name} from ${show(at)}, run-up of ${run} ticks: ${show(p.pos)}`);
          }
          across += over;
          line.push(`${show(at)} ${over}/4`);
        }
        tries += n;
        console.log(`BARBICAN WALL seed ${seed}, ${w.name}: ${name} with a plain running jump ${across} of ${n} across: ${line.join(', ')}`);
      }
      expect(tries).toBe(112);
      expect(beyond).toEqual([]);
    }, T);
  });
