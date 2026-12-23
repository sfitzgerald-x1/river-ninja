// THE BARBICAN's WEST WALL, NORTH PIECE, IS NO PLATFORM (`copings.ts`, `copeBarbicanWall`; the Mechanics Lead's find, 2026-12-23): its top, 70, runs up
// to the drill yard's south wall (80), the best take-off left before gate 1. Now its last 0.3 m sheds him, by the same cut as the low yard wall's.
//  - NOTHING LOOKS DIFFERENT, no id moves, the rules for slide-off tops hold, and the top is nowhere level with ground or deck beside it (he would shake there);
//  - NOBODY STANDS ON IT, let fall on it anywhere (the shared drop test); without the coping he does (the control);
//  - WHOEVER SLIDES OFF is before gate 1; THE LANDING before gate 11's door, 0.5 m over it, stays a place to stand, and from it he is not caught;
//  - NOBODY BESIDE IT IS HELD, and he gets round it on foot by the side gate, both ways.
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
import { capDrops, type Chain, chainStep, type RealPlayer, realPlayer } from '../../realTries.testkit';
import { capExitProblems, slideTopProblems } from '../../slideTop';
import { STRETCH_OF } from '../../stretch';
import { longForm } from '../mode';
import { BARBICAN_WALL as W, barbicanWall, COPING, COPINGS_OF } from './copings';
import { PALACE_BY } from './kit';
import { PALACE_STAGES } from './palace';

const SEEDS = longForm() ? [1, 2, 3] : [1];
const T = 3_600_000;
function built(seed: number, on: boolean): Level {
  PALACE_STAGES.barbicanWall = on;
  try { return buildJourney(seed); } finally { PALACE_STAGES.barbicanWall = true; }
}
/** every bar down as the slide-off solid it is, nobody in the level */
function shut(L: Level): Level {
  let id = Math.max(...L.solids.map((s) => s.id));
  const bars: Solid[] = (L.barredGates ?? []).flatMap((g) => g.bar.map((box) => ({ id: ++id, box, material: 'wood' as const, tag: 'gate-bar', slideTop: true })));
  return { ...L, solids: [...L.solids, ...bars], barredGates: [], checkpoints: [], spawns: { ...L.spawns, enemies: [] } };
}
/** the drill yard's south wall begins here: north of it he is past gate 1 */
const NORTH = 787.8;
/** the landing before gate 11's door (`walk-deck`, x 14.5 to 17, z 785.8 to 788.6): its top */
const DECK = W.top + 0.5;
const R = 0.35, WEST = -Math.PI / 2, EAST = Math.PI / 2;
/** holding on, no jump */
const ON_FOOT: Chain = [999, null, null, false, null];
const show = (p: { x: number; y: number; z: number }) => `(${p.x.toFixed(1)}, ${p.y.toFixed(2)}, ${p.z.toFixed(1)})`;
const below = (p: RealPlayer) => p.body.grounded && p.pos.y < W.top - 0.4;
const onLanding = (p: RealPlayer) => p.body.grounded && p.pos.x > W.x1 - R && p.pos.z > 785.4 && p.pos.y >= W.top + 0.4 && p.pos.y < DECK + 0.1;

for (const seed of SEEDS)
  describe(`the barbican's west wall before gate 1, seed ${seed}`, () => {
    const L = built(seed, true), bare = built(seed, false), old = barbicanWall(bare)!;
    const wall = L.solids.find((s) => s.id === old.id)!, cap = L.solids[L.solids.length - 1];

    it('nothing looks different: the wall and its coping are its old outline, drawn as one; the coping is the last solid, no other piece changes; the rules hold; nothing beside it is level with it', () => {
      expect(COPINGS_OF.get(L)!.get(cap.id)).toBe(old.id);
      expect([cap.tag, cap.material, cap.slideTop, wall.slideTop]).toEqual([COPING.tag, old.material, true, undefined]);
      expect({ ...wall, box: old.box }).toEqual(old);
      expect(wall.box).toEqual(box3(old.box.min.x, old.box.min.y, old.box.min.z, old.box.max.x, W.top - COPING.high, old.box.max.z));
      expect(cap.box).toEqual(box3(old.box.min.x, W.top - COPING.high, old.box.min.z, old.box.max.x, W.top, old.box.max.z));
      expect(L.solids.slice(0, -1).filter((s) => s.id !== old.id)).toEqual(bare.solids.filter((s) => s.id !== old.id));
      expect(courtCourses(L.solids)).toEqual(courtCourses(bare.solids));
      const rec = (STRETCH_OF.get(L)?.replaced ?? []).filter((r) => r.kind === 'solid' && r.by === PALACE_BY);
      expect([rec.some((r) => r.id === cap.id && r.added), rec.some((r) => r.id === old.id)]).toEqual([true, true]);
      expect(slideTopProblems(L)).toEqual([]);
      const ph = new PhysicsWorld(shut(L));
      expect(capExitProblems(L, ph).filter((q) => q.includes(`${cap.id}`))).toEqual([]);
      // (asked from 1 m over the top, or the landing, 0.5 m higher than it, would not be found; north of z 787.6 is the other wall)
      const ground = { n: 0, gap: Infinity, at: '' }, landing = { n: 0, gap: Infinity, at: '' };
      for (let z = W.z0 + 0.2; z < 787.6 + 1e-6; z += 0.2) for (const x of [W.x0 - 0.2, W.x0 - 0.4, W.x1 + 0.2, W.x1 + 0.4]) {
        const g = ph.groundHeight(x, z, W.top + 1), d = Math.abs(W.top - g.y), q = g.solid?.tag === 'walk-deck' ? landing : ground;
        q.n++;
        if (d < q.gap) { q.gap = d; q.at = show({ x, y: g.y, z }); }
      }
      console.log(`BARBICAN WALL seed ${seed}: nearest to its top in height: the ground ${ground.gap.toFixed(2)} m off, at ${ground.at} (${ground.n} places); the landing ${landing.gap.toFixed(2)} m off, at ${landing.at} (${landing.n} places)`);
      expect(ground.n).toBeGreaterThan(200);
      expect(landing.n).toBeGreaterThan(10);
      expect(Math.min(ground.gap, landing.gap)).toBeGreaterThan(0.45);
    }, T);

    it('let go on it anywhere, still and moving, with every air move he has: no foothold, no rest, unhurt (`capDrops`); without the coping he stands there', () => {
      // (on the landing beside it, at 70.5, he may stand; and on the landing's stair, from x 17 on, whose upper steps are as high as the coping:
      //  so only what is within 1 m of the wall is meant)
      const held = (q: { x: number; y: number }) => q.y > W.top - 0.4 && q.y < W.top + 0.3 && q.x > W.x0 - 1 && q.x < W.x1 + 1;
      const run = (l: Level) => {
        const sim = new Sim(shut(l)), from = { x: 5, y: 0, z: 775 };
        from.y = sim.physics.groundHeight(from.x, from.z, W.top).y;
        return capDrops(sim, realPlayer(sim).p, [cap.box], 17, held, { grid: 1, back: { from, ok: (q) => q.z < NORTH } });
      };
      const r = run(L), c = run(bare);
      console.log(`BARBICAN WALL seed ${seed}: ${r.drops} drops, ${r.touched} touch it, ${r.unplaced} without a clear start, ${r.footholds.length} footholds, ${r.rescued} put back; faults ${r.faults.length}: ${r.faults.slice(0, 3).join(' | ')}; without the coping ${c.footholds.length} footholds in ${c.drops}`);
      expect(r.drops).toBeGreaterThan(100);
      // (some arrivals over its north end meet the landing first)
      expect(r.touched / r.drops).toBeGreaterThanOrEqual(0.85);
      expect(r.footholds).toEqual([]);
      expect(r.faults).toEqual([]);
      expect(c.footholds.length).toBeGreaterThan(100);
    }, T);

    it('whoever slides off comes down before gate 1, on either side or on the landing', () => {
      const sim = new Sim(shut(L)), { p } = realPlayer(sim), bad: string[] = [];
      let west = 0, east = 0, landing = 0;
      for (let z = W.z0 + 0.6; z < 787.2 + 1e-6; z += 0.5) for (const x of [W.x0 + 0.1, W.x0 + 0.4, W.x1 - 0.4, W.x1 - 0.1]) {
        p.respawn({ x, y: W.top + 1.2, z }, sim.context(emptyInput(), FIXED_DT));
        for (let k = 0; k < 600 && !below(p) && !onLanding(p); k++) sim.step(emptyInput(), FIXED_DT);
        if (!(below(p) || onLanding(p)) || p.pos.z > NORTH) bad.push(`from (${x}, ${z.toFixed(1)}): ${show(p.pos)}`);
        else if (onLanding(p)) landing++;
        else if (p.pos.x < (W.x0 + W.x1) / 2) west++;
        else east++;
      }
      console.log(`BARBICAN WALL seed ${seed}: ${west} come down west of it, ${east} east of it, ${landing} on the landing`);
      expect(bad).toEqual([]);
      expect(Math.min(west, east)).toBeGreaterThan(20);
    }, T);

    it('from the landing he is not caught: west over its edge, on foot and jumping, he is on the ground or back on the landing within 3 s', () => {
      const sim = new Sim(shut(L)), { p } = realPlayer(sim), bad: string[] = [], line: string[] = [];
      let freed = 0, longest = 0, longestAt = '';
      sim.events.on('playerReturned', (e) => { if (e.reason === 'unstuck') freed++; });
      // [what, the tick he lets go of the stick, the chain]: on foot he holds on, or lets go (so he also stops on the very edge); jumping he holds on
      const tries: [what: string, letGo: number, way: Chain][] = [
        ['on foot', Infinity, ON_FOOT],
        ...Array.from({ length: 24 }, (_, n): [string, number, Chain] => [`on foot for ${n + 6} ticks`, n + 6, ON_FOOT]),
        ...Array.from({ length: 24 }, (_, n): [string, number, Chain] => [`jump after ${n} ticks`, Infinity, [n, null, null, false, null]]),
      ];
      for (const z of [786.2, 786.8, 787.3]) {
        let over = 0;
        for (const [what, letGo, way] of tries) {
          p.respawn({ x: 15.5, y: DECK + 0.02, z }, sim.context(emptyInput(), FIXED_DT));
          for (let k = 0; k < 20; k++) sim.step(emptyInput(), FIXED_DT);
          const name = `z ${z}, ${what}`, freed0 = freed;
          if (!onLanding(p)) { bad.push(`${name}: he does not stand on the landing: ${show(p.pos)}`); continue; }
          // `left`: the tick his middle passes the edge; `down`: ticks from there until he is down, or stands on the landing for good (20 ticks on end:
          // his feet are still on it when his middle passes its edge)
          let left = -1, down = -1, stay = 0, beyond = false;
          for (let k = 0; k < 300 && down < 0; k++) {
            if (k < letGo) chainStep(sim, p, WEST, k, way);
            else sim.step(emptyInput(), FIXED_DT);
            if (p.pos.z > NORTH) beyond = true;
            if (left < 0 && p.pos.x < W.x1) left = k;
            if (left < 0) continue;
            stay = onLanding(p) ? stay + 1 : 0;
            if (below(p)) down = k - left;
            else if (stay >= 20) down = k - left - 19;
          }
          if (beyond) bad.push(`${name}: past the yard's wall, ${show(p.pos)}`);
          if (freed > freed0) bad.push(`${name}: the game had to free him, ${show(p.pos)}`);
          if (left < 0) continue; // (he let go too soon: he never came over the edge)
          over++;
          if (down < 0 || down * FIXED_DT > 3) bad.push(`${name}: not down within 3 s, ${show(p.pos)}, ${p.body.mode}`);
          else if (down > longest) { longest = down; longestAt = name; }
        }
        line.push(`z ${z}: ${over} of ${tries.length} tries over the edge`);
        if (over < 20) bad.push(`z ${z}: only ${over} tries came over the edge: the row tests too little`);
      }
      console.log(`BARBICAN WALL seed ${seed}: from the landing ${line.join(', ')}; the longest until he is down ${(longest * FIXED_DT).toFixed(2)} s (${longestAt}); faults ${bad.length}: ${bad.slice(0, 4).join(' | ')}`);
      expect(bad).toEqual([]);
    }, T);

    it('nobody set down beside it is held: he comes to the ground and walks away along it', () => {
      const sim = new Sim(shut(L)), { p } = realPlayer(sim), ph = sim.physics, bad: string[] = [];
      let tried = 0, skipped = 0, freed = 0, least = Infinity;
      sim.events.on('playerReturned', (e) => { if (e.reason === 'unstuck') freed++; });
      for (let z = 772; z < 787.4; z++) for (const x of [W.x0 - 0.5, W.x0 - 1.2, W.x1 + 0.5, W.x1 + 1.2]) {
        // (the ground under his whole footprint, under the landing too: there he does not fit)
        const y = Math.max(...[[0, 0], [R, R], [R, -R], [-R, R], [-R, -R]].map(([a, b]) => ph.groundHeight(x + a, z + b, W.top - 0.5).y));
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
      console.log(`BARBICAN WALL seed ${seed}: set down beside it at ${tried} places (${skipped} skipped: he does not fit), ${bad.length} held; the shortest way in 1 s ${least.toFixed(2)} m`);
      expect(tried).toBeGreaterThan(40);
      expect(bad).toEqual([]);
    }, T);

    it('he gets round it on foot by the side gate, both ways, 20 of 20', () => {
      const sim = new Sim(shut(L)), { p } = realPlayer(sim), bad: string[] = [];
      const there = [{ x: 9, z: 780 }, { x: 11, z: 770 }, { x: 17, z: 770 }, { x: 19, z: 776 }];
      let runs = 0, longest = 0;
      for (const [name, way] of [['eastward', there], ['westward', [...there].reverse()]] as const) for (let n = 0; n < 10; n++) {
        // (ten starts round the first point, 0.15 to 0.6 m off it)
        const off = 0.15 * (1 + (n % 4)), a = (n * 2 * Math.PI) / 10, from = { x: way[0].x + off * Math.sin(a), z: way[0].z + off * Math.cos(a) };
        p.respawn({ ...from, y: sim.physics.groundHeight(from.x, from.z, W.top).y + 0.02 }, sim.context(emptyInput(), FIXED_DT));
        for (let k = 0; k < 20; k++) sim.step(emptyInput(), FIXED_DT);
        const r = driveRoute(sim, p, [from, ...way.slice(1)], { legTimeout: 10 });
        runs++;
        longest = Math.max(longest, r.steps);
        if (r.failure !== null) bad.push(`${name} from (${from.x.toFixed(2)}, ${from.z.toFixed(2)}): ${r.failure}`);
      }
      console.log(`BARBICAN WALL seed ${seed}: round it on foot ${runs - bad.length} of ${runs}, the longest ${(longest * FIXED_DT).toFixed(1)} s${bad.length ? `; not: ${bad.slice(0, 4).join(' | ')}` : ''}`);
      expect(runs).toBe(20);
      expect(bad).toEqual([]);
    }, T);

    it('for information: a plain running jump straight across from 2.5 m beside it; nobody who jumps there ends past gate 1', () => {
      const sim = new Sim(shut(L)), { p } = realPlayer(sim), beyond: string[] = [];
      let tries = 0;
      for (const [name, x, yaw] of [['eastward', W.x0 - 2.5, EAST], ['westward', W.x1 + 2.5, WEST]] as const) {
        const line: string[] = [];
        let across = 0, n = 0;
        for (let z = 773; z <= 785; z += 2) {
          const at = { x, y: sim.physics.groundHeight(x, z, W.top + 0.5).y, z }, way = yaw === EAST ? 1 : -1;
          let over = 0;
          for (const run of [8, 14, 20, 26]) {
            p.respawn({ ...at, y: at.y + 0.02 }, sim.context(emptyInput(), FIXED_DT));
            for (let k = 0; k < 20; k++) sim.step(emptyInput(), FIXED_DT);
            for (let k = 0; k < 150 && (way > 0 ? p.pos.x < W.x1 + 0.5 : p.pos.x > W.x0 - 0.5); k++) chainStep(sim, p, yaw, k, [run, null, null, false, null]);
            for (let k = 0; k < 240 && !p.body.grounded; k++) sim.step(emptyInput(), FIXED_DT);
            n++;
            if (p.body.grounded && (way > 0 ? p.pos.x > W.x1 : p.pos.x < W.x0)) over++;
            if (p.pos.z > NORTH) beyond.push(`${name} from ${show(at)}, run-up of ${run} ticks: ${show(p.pos)}`);
          }
          across += over;
          line.push(`${show(at)} ${over}/4`);
        }
        tries += n;
        console.log(`BARBICAN WALL seed ${seed}: ${name} with a plain running jump ${across} of ${n} across: ${line.join(', ')}`);
      }
      expect(tries).toBe(56);
      expect(beyond).toEqual([]);
    }, T);
  });
