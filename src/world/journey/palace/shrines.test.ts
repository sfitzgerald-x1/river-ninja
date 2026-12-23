// THE PALACE's FOUR SHRINES: the built ids kept and the array in route order; each pose a valid standing one on open, level ground;
// each armed by the REAL player walking the main way (the game's own tracker); none armed from ground before the gate that leads to
// it; and the enemy posts near them, as the level has them.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Checkpoint, type Level } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { box3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { SHRINE_RADIUS, ShrineTracker, previousShrinePos, resolveResumePose, resumePoint, resumeYaw, shrineInReach, shrinesOf, validReturnPose } from '../../../game/resume';
import { farPatches, shutGates } from '../../../game/shrineBarriers';
import { createPlayer } from '../../../mechanics/player';
import { driveRoute } from '../../../poc/world/routeDriver';
import { buildJourney } from '../../ascent/journey';
import { STRETCH_OF } from '../../stretch';
import { longForm } from '../mode';
import { fortGraph, palaceLift } from './graph';
import { hallIsFirst } from './hallIsFirst';
import { PALACE_BY } from './kit';
<<<<<<< HEAD
import { mainWay, PALACE_STAGES, WEST_WAY } from './palace';
=======
import { SAKURA_MAZE, SAKURA_MAZE_ON } from '../sakuraMaze';
import { MAIN_WAY, PALACE_STAGES, WEST_WAY } from './palace';
>>>>>>> origin/main
import { PALACE_SHRINES, placeShrines } from './shrines';
import { WEST } from './westWing';

const SEEDS = longForm() ? [1, 2, 3, 5, 7, 10, 13, 20, 22, 42, 100, 1000] : [1, 2, 3];
const T = { timeout: 3_600_000 };
const NEW = PALACE_SHRINES.map((s) => s.name);
/** the shrine before the palace's: the new valley's stables have taken the village's place, and its shrine their name (`stables.ts`) */
const village = (L: Level): string => L.checkpoints.find((c) => c.shrine && /^(Village|Stables) shrine$/.test(c.name ?? ''))!.name!;

/** the palace's garrison as the level has it: groups 500 and up, the re-posted landing blade among them */
const postsOf = (L: Level) => L.spawns.enemies.filter((e) => e.groupId >= 500 && e.groupId < 600);

/** the journey with the shrines, whether or not the palace's job places them yet */
const cache = new Map<number, Level>();
function journey(seed: number): Level {
  let L = cache.get(seed);
  if (!L) {
    L = buildJourney(seed);
    placeShrines(L);
    cache.set(seed, L);
  }
  return L;
}
const at = (L: Level, name: string): Checkpoint => L.checkpoints.find((c) => c.shrine && c.name === name)!;

/** the real player along `route`, the game's tracker stepped each fixed step; the shrines armed, in order, with where (`y0`: as the palace is built) */
function walk(L: Level, route: [number, number][], y0?: number): { failure: string | null; armed: { name: string; x: number; z: number }[] } {
  const sim = new Sim(L);
  const [x0, z0] = route[0];
  const p = createPlayer({ spawn: { x: x0, y: sim.physics.groundHeight(x0, z0, y0 === undefined ? sim.physics.terrainHeight(x0, z0) + 1 : y0 + palaceLift(L)).y, z: z0 }, yaw: 0 });
  sim.add(p);
  const tracker = new ShrineTracker(shrinesOf(L), sim.physics);
  const armed: { name: string; x: number; z: number }[] = [];
  const track = () => {
    const c = tracker.step({ pos: p.pos, alive: p.alive(), grounded: p.view().grounded }, false);
    if (c) armed.push({ name: c.name ?? '?', x: p.pos.x, z: p.pos.z });
  };
  for (let t = 0; t < 20; t++) { sim.step(emptyInput(), FIXED_DT); track(); }
  const r = driveRoute(sim, p, route.map(([x, z]) => ({ x, z })), { legTimeout: 25, arrive: 0.6, onStep: () => track() });
  return { failure: r.failure, armed };
}

/** every height a body can stand at over (x, z) */
function stands(ph: PhysicsWorld, L: Level, x: number, z: number): number[] {
  const ys = [ph.terrainHeight(x, z)];
  for (const s of L.solids) if (x >= s.box.min.x && x <= s.box.max.x && z >= s.box.min.z && z <= s.box.max.z) ys.push(s.box.max.y);
  return ys.filter((y) => validReturnPose(ph, { x, y, z })?.y.toFixed(2) === (y + 0.001).toFixed(2));
}

describe("the palace's shrines", () => {
  for (const seed of SEEDS) {
    it(`seed ${seed}: ids and order — every built id kept, the four 22 to 25, in route order before the Temple walk shrine`, T, () => {
      const L = journey(seed);
      // (the exits, `Checkpoint.bossExit`, have fixed ids of their own: journey/bossExits.ts)
      const built = L.checkpoints.filter((c) => c.bossExit === undefined && !NEW.includes(c.name ?? ''));
      // (13 was the Waystation shrine's: it is gone, its number unused; the Fort shrine behind the sakura maze's gate has a number of its own: the old one
      // leads back before the maze, `Level.retiredShrines`)
      const fort = SAKURA_MAZE_ON.on ? SAKURA_MAZE.shrineIds.fort : 3;
      expect(built.map((c) => c.id)).toEqual(built.map((_, i) => (i === 2 ? fort : i + 1 < 13 ? i + 1 : i + 2)));
      expect(built.filter((c) => c.shrine).map((c) => [c.id, c.name])).toEqual([[1, 'Sakura shrine'], [fort, 'Fort shrine'], [8, 'Hamlet shrine'], [10, 'Spur shrine'], [15, 'Gorge shrine'], [18, village(L)], [21, 'Temple walk shrine']]);
      expect(NEW.map((n) => at(L, n).id)).toEqual([22, 23, 24, 25]);
      expect(shrinesOf(L).slice(-6).map((c) => c.name)).toEqual([village(L), ...NEW, 'Temple walk shrine']);
      NEW.forEach((n, i) => expect(previousShrinePos(L, at(L, n).id)).toEqual(at(L, i ? NEW[i - 1] : village(L)).pos));
      const rec = (STRETCH_OF.get(L)?.replaced ?? []).filter((r) => r.kind === 'checkpoint' && r.by === PALACE_BY);
      expect(rec.map((r) => [r.id, r.added])).toEqual([22, 23, 24, 25].map((id) => [id, true]));
      const n = [L.checkpoints.length, L.decor.length];
      placeShrines(L); // (twice places nothing more)
      expect([L.checkpoints.length, L.decor.length]).toEqual(n);
    });

    it(`seed ${seed}: each a valid standing pose on open level ground, facing the way on, its lantern beside it`, T, () => {
      const L = journey(seed);
      const ph = new PhysicsWorld(L);
      for (const s of PALACE_SHRINES) {
        const c = at(L, s.name);
        const pose = validReturnPose(ph, c.pos);
        expect(pose, s.key).not.toBeNull();
        expect(Math.hypot(pose!.x - c.pos.x, pose!.z - c.pos.z), s.key).toBeLessThan(1e-6);
        expect(Math.abs(pose!.y - c.pos.y), s.key).toBeLessThan(0.02);
        // 3 m of open ground: 1.5 m round him clear of every solid at body height, the floor level
        const wall = Math.min(...L.solids.filter((q) => q.box.max.y > c.pos.y + 0.4 && q.box.min.y < c.pos.y + 1.7).map((q) => Math.hypot(Math.max(q.box.min.x - c.pos.x, c.pos.x - q.box.max.x, 0), Math.max(q.box.min.z - c.pos.z, c.pos.z - q.box.max.z, 0))));
        let level = 0;
        const flat = (r: number) => Array.from({ length: 32 }, (_, i) => (i / 32) * 2 * Math.PI).every((a) => Math.abs(ph.groundHeight(c.pos.x + Math.cos(a) * r, c.pos.z + Math.sin(a) * r, c.pos.y + 1.5).y - c.pos.y) < 0.3);
        while (level < 6 && flat(level + 0.1)) level += 0.1;
        console.log(`PALACE SHRINES seed ${seed} ${s.key}: (${c.pos.x}, ${c.pos.y}, ${c.pos.z}), nearest solid ${wall.toFixed(2)} m, level floor to ${level.toFixed(1)} m`);
        expect(wall, s.key).toBeGreaterThanOrEqual(1.5);
        expect(level, s.key).toBeGreaterThanOrEqual(1.5 - 1e-9);
        // facing the way on: 4 m ahead is open floor
        const yaw = resumeYaw(L, c);
        for (let d = 0.5; d <= 4; d += 0.5) {
          const x = c.pos.x + Math.sin(yaw) * d, z = c.pos.z + Math.cos(yaw) * d;
          const y = ph.groundHeight(x, z, c.pos.y + 1).y;
          expect(Math.abs(y - c.pos.y), `${s.key} ${d} m ahead`).toBeLessThan(0.45);
          expect(ph.isFree(box3(x - 0.35, y + 0.45, z - 0.35, x + 0.35, y + 1.7, z + 0.35)), `${s.key} ${d} m ahead`).toBe(true);
        }
        // the lantern: on the ground, 1 … 1.5 m off, never ahead of him nor on the walked line
        const l = L.decor.filter((q) => q.tag === 'resume-shrine' && Math.hypot(q.pos.x - c.pos.x, q.pos.z - c.pos.z) < 3);
        expect(l.length, s.key).toBe(1);
        const dx = l[0].pos.x - c.pos.x, dz = l[0].pos.z - c.pos.z;
        expect(Math.hypot(dx, dz)).toBeGreaterThan(1);
        expect(Math.hypot(dx, dz)).toBeLessThan(1.5);
        expect(dx * Math.sin(yaw) + dz * Math.cos(yaw), `${s.key} lantern ahead`).toBeLessThan(0.5);
        expect(Math.abs(l[0].pos.y - ph.groundHeight(l[0].pos.x, l[0].pos.z, c.pos.y + 1).y)).toBeLessThan(0.01);
        const way = [...mainWay(L), ...WEST_WAY];
        let off = Infinity;
        for (let i = 1; i < way.length; i++) for (let t = 0; t <= 1; t += 0.01) off = Math.min(off, Math.hypot(way[i - 1][0] + (way[i][0] - way[i - 1][0]) * t - l[0].pos.x, way[i - 1][1] + (way[i][1] - way[i - 1][1]) * t - l[0].pos.z));
        expect(off, `${s.key} lantern ${off.toFixed(2)} m from the way`).toBeGreaterThan(1);
      }
    });

    it(`seed ${seed}: the real player on the main way arms all four, in order; so does one who hugs every corner; and W1's tower door arms its own`, T, () => {
      const L = journey(seed);
      const show = (w: ReturnType<typeof walk>) => w.armed.map((a) => `${a.name} at (${a.x.toFixed(1)}, ${a.z.toFixed(1)})`).join(' → ');
      const main = walk(L, [[28, 786], ...mainWay(L), ...WEST_WAY]);
      console.log(`PALACE SHRINES seed ${seed} main way: ${show(main)}; failure ${main.failure ?? 'none'}`);
      expect(main.failure).toBeNull();
      expect(main.armed.map((a) => a.name)).toEqual(NEW);
      // the tight lines out of each gate, away from its shrine
      const tight: [string, [number, number][], number?][] = [
        ['Sanmon shrine', [[25.4, 787], [25.4, 791.5], [23.6, 792.5], [14, 793]]],
        ['Garden gate shrine', [[30.4, 830], [30.4, 836], [29.5, 837.2], [27, 841], [10, 842]]],
        ['Terrace shrine', [[-36.6, 863], [-36.6, 876], [-38, 876.5], [-50, 878]]],
        ['Forecourt shrine', [[-25, 911.6], [-22, 911.6], [-20.9, 912.5], [-20, 916]], 80], // (from S4's top landing)
      ];
      for (const [name, route, y0] of tight) {
        const w = walk(L, route, y0);
        console.log(`PALACE SHRINES seed ${seed} tight past ${name}: ${show(w) || 'none'}; failure ${w.failure ?? 'none'}`);
        expect(w.armed.map((a) => a.name), name).toEqual([name]);
      }
      // W1's tower door, from the landing in K0 onto the walk (its deck, 70.5)
      const w1 = walk(L, [[16, 787], [16, 790], [8, 790.5]], 72);
      console.log(`PALACE SHRINES seed ${seed} W1's door: ${show(w1) || 'none'}; failure ${w1.failure ?? 'none'}`);
      expect(w1.armed.map((a) => a.name)).toEqual(['Sanmon shrine']);
    });

    it(`seed ${seed}: from each shrine to its court's first enemy the real player walks ≤ 175 m (the lead's limit)`, T, () => {
      const L = journey(seed);
      const rows: [string, number, [number, number][]][] = [
        ['SANMON', 3005, [[26, 799.5], [14, 801.5]]], // (the drill squad on the dais)
        ['GARDEN GATE', 3015, [[14, 874], [5, 874], [1, 874], [-7, 872]]], // (the island's blade)
        ['TERRACE', 3024, [[-32, 879.5], [-34.5, 878.5], [-50, 879.5]]], // (the west alley's blade)
        ['FORECOURT', 3033, [[-8, 911], [-6.5, 915]]], // (the west red at the ruined gate)
      ];
      for (const [key, id, way] of rows) {
        const s = PALACE_SHRINES.find((q) => q.key === key)!, post = postsOf(L).find((q) => q.id === id)!;
        const sim = new Sim(L), c = at(L, s.name);
        const p = createPlayer({ spawn: { ...c.pos }, yaw: c.yaw ?? 0 });
        sim.add(p);
        let len = 0, last = { ...p.pos };
        const r = driveRoute(sim, p, [{ x: s.x, z: s.z }, ...way.map(([x, z]) => ({ x, z }))], { legTimeout: 25, onStep: () => { len += Math.hypot(p.pos.x - last.x, p.pos.z - last.z); last = { ...p.pos }; } });
        const rest = Math.hypot(p.pos.x - post.pos.x, p.pos.z - post.pos.z);
        console.log(`PALACE SHRINES seed ${seed} ${key} → post ${id} (group ${post.groupId}): walked ${len.toFixed(1)} m + ${rest.toFixed(1)} m left = ${(len + rest).toFixed(1)} m; failure ${r.failure ?? 'none'}`);
        expect(r.failure, key).toBeNull();
        expect(rest, `${key}: the walk ends by the post`).toBeLessThan(9);
        expect(len + rest, key).toBeLessThanOrEqual(175);
      }
    });

    it(`seed ${seed}: no shrine arms from ground before the gate that leads to it`, T, () => {
      const L = journey(seed);
      const ph = new PhysicsWorld(L);
      ph.setDynamicSolids(shutGates(L));
      const G = fortGraph(L);
      // the spaces open to him along the gated ways with that gate still shut, by the graph's own links (the two parkour climbs pass
      // the later gates by design: the terrace face to the TERRACE, the slot gorge to his court)
      // (with the hall before the lane the drawbridge leads to the stair, and so to the TERRACE)
      const LEADS: Record<string, string[]> = { SANMON: ['G-SANMON', 'W1-DOOR', 'POSTERN'], 'GARDEN GATE': ['G3'], TERRACE: [hallIsFirst(L) ? 'G5' : 'G-H'], FORECOURT: ['G6'] };
      for (const s of PALACE_SHRINES) {
        /** where he can be with these gates shut */
        const before = (gates: string[]) => {
          const shut = new Set(gates), open = new Set(['K0']);
          for (let grew = true; grew; ) {
            grew = false;
            for (const l of G.links) if (l.kind !== 'climb' && !(l.barred && shut.has(l.barred.gate)) && open.has(l.a) !== open.has(l.b)) { open.add(l.a); open.add(l.b); grew = true; }
          }
          return open;
        };
        const open = before(LEADS[s.key]);
        // (THE CONTROL: W1's door left open, the bowl of steps behind it leads him to the shrine: the plan must know that way, and find it armed from there)
        const doorOpen = s.key === 'SANMON' ? before(LEADS[s.key].filter((q) => q !== 'W1-DOOR')) : null;
        let byDoor = 0;
        const c = at(L, s.name), R = SHRINE_RADIUS;
        const boxes = [box3(c.pos.x - R, 0, c.pos.z - R, c.pos.x + R, 0, c.pos.z + R), ...(c.activateZones ?? [])];
        const bad: string[] = [];
        let cells = 0;
        for (const b of boxes)
          for (let x = b.min.x; x <= b.max.x + 1e-6; x += 0.25)
            for (let z = b.min.z; z <= b.max.z + 1e-6; z += 0.25)
              for (const y of stands(ph, L, x, z)) {
                const near = shrineInReach({ x, y, z }, c, ph);
                if (!near && !(c.activateZones ?? []).some((q) => x >= q.min.x && x <= q.max.x && y >= q.min.y && y <= q.max.y && z >= q.min.z && z <= q.max.z)) continue;
                cells++;
                for (const q of G.spaces) {
                  if (!(open.has(q.id) || doorOpen?.has(q.id)) || !(q.parts ?? [q.box]).some((p) => x >= p.min.x && x <= p.max.x && y >= p.min.y && y <= p.max.y && z >= p.min.z && z <= p.max.z)) continue;
                  if (doorOpen?.has(q.id)) byDoor++;
                  if (open.has(q.id)) bad.push(`${q.id} (${x}, ${y.toFixed(1)}, ${z})`);
                }
              }
        console.log(`PALACE SHRINES seed ${seed} ${s.key}: ${cells} standing cells arm it; before its gate he can be in ${[...open].join(' ')}; armed from there: ${bad.length}`);
        expect(cells, s.key).toBeGreaterThan(50);
        expect(bad.slice(0, 8), s.key).toEqual([]);
        if (doorOpen) {
          console.log(`PALACE SHRINES seed ${seed} control: with W1's door open he can be in ${[...doorOpen].join(' ')}; cells that arm it from there ${byDoor}`);
          expect([open.has('W1'), doorOpen.has('W1')], "W1 through its door only").toEqual([false, true]);
          expect(byDoor, "armed through W1's open door").toBeGreaterThan(100);
        }
      }
      // … nor the TERRACE from the garden, at the foot of the terrace face: he runs up to it and along it without a jump
      const foot = walk(L, [[-21, 888], [-23.5, 888], [-23.5, 891], [-23.5, 883]]);
      console.log(`PALACE SHRINES seed ${seed} the terrace face's foot: armed ${foot.armed.map((a) => `${a.name} at (${a.x.toFixed(2)}, ${a.z.toFixed(2)})`).join(', ') || 'none'}; ${foot.failure ?? 'walked'}`);
      expect(foot.failure).toBeNull();
      expect(foot.armed).toEqual([]);
    });
  }

  it("the enemy posts nearest each shrine: ≥ 16 m (the lead's limit) but the forecourt's west red, by id", T, () => {
    const L = journey(1);
    const near: string[] = [];
    for (const s of PALACE_SHRINES) {
      const d = postsOf(L).map((e) => ({ id: e.id, g: e.groupId, d: Math.hypot(e.pos.x - s.x, e.pos.z - s.z) })).sort((a, b) => a.d - b.d);
      console.log(`PALACE SHRINES posts nearest ${s.key}: ${d.slice(0, 5).map((q) => `${q.id} (group ${q.g}) ${q.d.toFixed(2)} m`).join(', ')}`);
      for (const q of d) if (q.d < 16) near.push(`${s.key} ${q.id}`);
    }
    // (accepted by the lead: `garrison.test.ts` proves he has no line to a player anywhere on the shrine's open ground)
    expect(near).toEqual(['FORECOURT 3033']);
  });

  // THE FORECOURT SHRINE's PROOF (the lead's ruling: the level's 3 m of open ground is 1.5 m for this one shrine, by name, in
  // `shrineResumeProblems`; it stands in the corner south of the west gap, between the stairwell's floor, the garden's and the west red). What the 3 m is FOR is held by:
  //  - A REST: he stands there and nobody comes — `shrineRest.test.ts`, 60 s, 20 of 20 each way; and `courtcorners.test.ts`, "A RELOAD at each of the four shrines, every red dead: no cue
  //    and no hit in 89 s of standing still" and "A RELOAD with the reds alive: the whites stay down as before";
  //  - HIDDEN from all five, every line shifted up to 0.5 m either way — `forecourt.test.ts`, "seed N";
  //  - A DEATH in his court brings him back to it and the gate is still winnable — `gateDeath.test.ts`, the forecourt's two rows;
  //  - A VALID POSE, open floor ahead of him, and the real player lighting it — the rows above.
  // (still to come, with the boss coder's rule: no white arrives within 3 m of it)
  for (const seed of SEEDS)
    it(`seed ${seed}: the Forecourt shrine stands 1.90 m from his court's south wall, nothing nearer, 15.62 m from the west red and ≥ 16 m from the other four and the stair's squad`, T, () => {
      const L = journey(seed), c = at(L, 'Forecourt shrine').pos;
      const gap = (q: Level['solids'][number]) => Math.hypot(Math.max(q.box.min.x - c.x, c.x - q.box.max.x, 0), Math.max(q.box.min.z - c.z, c.z - q.box.max.z, 0));
      const near = L.solids.filter((q) => q.box.max.y > c.y + 0.3 && q.box.min.y < c.y + 2.5).sort((a, b) => gap(a) - gap(b))[0];
      expect(near.tag).toBe('temple-wall');
      expect(near.box.max.z, "the south wall's inner face").toBeCloseTo(906.6, 3);
      expect(gap(near)).toBeCloseTo(1.9, 2);
      const five = L.spawns.enemies.filter((e) => e.groupId === 513 || e.groupId === 514).map((e) => ({ id: e.id, d: Math.hypot(e.pos.x - c.x, e.pos.z - c.z) }));
      console.log(`PALACE SHRINES seed ${seed} FORECOURT: ${gap(near).toFixed(3)} m from the south wall; the five at ${five.map((q) => `${q.id} ${q.d.toFixed(2)}`).join(', ')} m`);
      expect(five.length).toBe(5);
      // (3033 by id, the lead's yes: he cannot see the shrine's ground, and he is not moved, his fights being measured where he stands)
      expect(five.filter((q) => q.d < 16).map((q) => q.id)).toEqual([3033]);
      expect(five.find((q) => q.id === 3033)!.d).toBeCloseTo(15.62, 2);
      const stair = L.spawns.enemies.filter((e) => e.groupId === 512 || e.groupId === 522).map((e) => Math.hypot(e.pos.x - c.x, e.pos.z - c.z));
      expect(stair.length).toBe(3);
      expect(Math.min(...stair), "the stair's squad").toBeCloseTo(17.49, 2);
    });

  // NEVER THROUGH A WALL (the captain's reach rule and its 5 m level rule, `shrineBarriers.ts`): a death would put him past it
  for (const seed of SEEDS)
    it(`seed ${seed}: no palace shrine is within 5 m of the far side of a wall, a gate, a floor or a cliff, nor taken from there; and no standing place of the last stairwell or the garden takes the Forecourt shrine but three at the top of the stair`, T, () => {
      const L = journey(seed), ph = new PhysicsWorld(L);
      ph.setDynamicSolids(shutGates(L));
      const far = farPatches(L, 8).filter((p) => NEW.includes(p.shrine));
      for (const n of NEW) { const f = far.find((p) => p.shrine === n); console.log(`PALACE SHRINES seed ${seed} ${n}: the nearest far side ${f ? `${f.dist.toFixed(2)} m (${f.kind}, ${f.by}) at (${f.at.x.toFixed(1)}, ${f.at.y.toFixed(1)}, ${f.at.z.toFixed(1)})` : 'over 8 m'}`); }
      expect(far.filter((p) => p.dist <= 5 || p.counts).map((p) => `${p.shrine} ${p.dist.toFixed(2)} m ${p.kind} ${p.by}`)).toEqual([]);
      // THE FORECOURT SHRINE's far sides, every one within 13 m: the stairwell's floor behind his west wall and the garden's under his south
      const fc = farPatches(L, 13).filter((p) => p.shrine === 'Forecourt shrine');
      console.log(`PALACE SHRINES seed ${seed} the Forecourt shrine's far sides: ${fc.map((p) => `${p.dist.toFixed(3)} m, ${p.dy.toFixed(1)} m, ${p.area.toFixed(0)} m2 at (${p.at.x.toFixed(1)}, ${p.at.y.toFixed(1)}, ${p.at.z.toFixed(1)}) by ${p.by}`).join('; ')}`);
      expect(fc.filter((p) => p.counts)).toEqual([]);
      const nearest = (ok: (p: { x: number; y: number; z: number }) => boolean) => Math.min(...fc.filter((p) => ok(p.at)).map((p) => p.dist));
      expect(nearest((p) => p.x < -22 && Math.abs(p.y - WEST.terrace - palaceLift(L)) < 0.5), "the stairwell's floor").toBeCloseTo(5.052, 2);
      expect(nearest((p) => p.z < 906 && p.y < 70 + palaceLift(L)), "the garden's floor").toBeCloseTo(5.05, 2);
      // every standing place in S4's stairwell, its floor, flights and landings (more than he can reach)
      const c = at(L, 'Forecourt shrine'), S = WEST.s4, old = { pos: { x: -20, y: c.pos.y, z: 909.75 } };
      let cells = 0, byDistance = 0;
      const took: string[] = [];
      for (let x = S.x0 + S.wall; x <= S.x1; x += 0.25) for (let z = S.z0 + 0.6; z <= S.z1 - 0.6; z += 0.25) for (const y of stands(ph, L, x, z)) {
        cells++;
        const p = { x, y, z }, zone = (c.activateZones ?? []).some((b) => x >= b.min.x && x <= b.max.x && y >= b.min.y && y <= b.max.y && z >= b.min.z && z <= b.max.z);
        if (zone || shrineInReach(p, c, ph) || Math.hypot(x - c.pos.x, z - c.pos.z) <= SHRINE_RADIUS) took.push(`(${x}, ${y.toFixed(1)}, ${z})`);
        if (y < c.pos.y - 1 && Math.hypot(x - old.pos.x, z - old.pos.z) <= SHRINE_RADIUS) byDistance++;
      }
      // … and in the garden, for 8 m along the foot of his south wall
      let garden = 0;
      for (let x = c.pos.x - 8; x <= c.pos.x + 8; x += 0.25) for (let z = 896; z <= 906; z += 0.25) for (const y of stands(ph, L, x, z)) {
        garden++;
        if (shrineInReach({ x, y, z }, c, ph) || Math.hypot(x - c.pos.x, z - c.pos.z) <= SHRINE_RADIUS) took.push(`garden (${x}, ${y.toFixed(1)}, ${z})`);
      }
      expect(garden).toBeGreaterThan(500);
      console.log(`PALACE SHRINES seed ${seed} the last stairwell: ${cells} standing places, and ${garden} in the garden: ${took.length} take the Forecourt shrine; its old spot (-20, 909.75) by distance alone: ${byDistance}`);
      expect(cells).toBeGreaterThan(1000);
      // THE THREE (the lead's yes, by coordinate): the last 10 cm of the stair's TOP landing, in the west gap's open mouth. Each is level
      // with the shrine, in a clear line, with no wall, gate or drop between: a death from there puts him 4 m on, across a floor he
      // could have walked. He is past G6 by then: with it shut `reach.test.ts` finds no way into the stairwell (K7) but the slot gorge,
      // which comes into it from his court. (They are this 25 cm grid's share of one small area: the arena audit's 5 cm grid finds 300
      // places in it, all at 78.1, x -22.25 … -21.55, z 909.40 … 910.95: the landing's end and the gap itself. The one-jump climb onto
      // the landing past the flights is closed by the stair's partition; nothing here rests on that.)
      const y78 = 78.1 + palaceLift(L);
      expect(took).toEqual([909.35, 909.6, 909.85].map((z) => `(-22.1, ${y78.toFixed(1)}, ${z})`));
      for (const z of [909.35, 909.6, 909.85]) {
        const p = { x: -22.1, y: y78, z };
        expect(shrineInReach(p, c, ph), `(${p.x}, ${z}) in a clear line`).toBe(true);
        for (let t = 0; t <= 1; t += 0.05) {
          const x = p.x + (c.pos.x - p.x) * t, zz = z + (c.pos.z - z) * t;
          expect(Math.abs(ph.groundHeight(x, zz, 79 + palaceLift(L)).y - c.pos.y), `level ground at (${x.toFixed(2)}, ${zz.toFixed(2)})`).toBeLessThan(0.15);
        }
      }
      expect(byDistance, 'the old spot was taken from the bottom').toBeGreaterThan(0);
    });

  // THE FORECOURT's ZONE takes the shrine without the distance and sight tests, so its ground is judged by itself, on the same 25 cm grid
  for (const seed of SEEDS)
    it(`seed ${seed}: the west gap's zone holds only forecourt floor past the stair, no standing place of the stairwell or beyond the walls; and he who lights the shrine there, over 4 m off, resumes at the same spot as everyone else`, T, () => {
      const L = journey(seed), ph = new PhysicsWorld(L), c = at(L, 'Forecourt shrine'), S = WEST.s4;
      ph.setDynamicSolids(shutGates(L));
      expect(c.activateZones?.length).toBe(1);
      const b = c.activateZones![0], C = fortGraph(L).spaces.find((q) => q.id === 'K8')!;
      const inside = (p: { x: number; y: number; z: number }) => p.x >= b.min.x && p.x <= b.max.x && p.y >= b.min.y && p.y <= b.max.y && p.z >= b.min.z && p.z <= b.max.z;
      const bad: string[] = [];
      let floor = 0, others = 0;
      // every standing place for 3 m round the zone, at every height, on its grid and on its very edges
      const xs = [b.min.x, b.max.x], zs = [b.min.z, b.max.z];
      for (let x = S.x0; x <= b.max.x + 3; x += 0.25) xs.push(x);
      for (let z = b.min.z - 3; z <= b.max.z + 3; z += 0.25) zs.push(z);
      for (const x of xs) for (const z of zs) for (const y of stands(ph, L, x, z)) {
        const stair = x <= S.x1 && z >= S.z0 && z <= S.z1, court = (C.parts ?? [C.box]).some((q) => x >= q.min.x && x <= q.max.x && z >= q.min.z && z <= q.max.z);
        if (!inside({ x, y, z })) { others++; continue; }
        if (stair || !court || Math.abs(y - c.pos.y) > 0.2) bad.push(`(${x}, ${y.toFixed(2)}, ${z})`);
        else floor++;
      }
      console.log(`PALACE SHRINES seed ${seed} the west gap's zone x ${b.min.x}…${b.max.x}, z ${b.min.z}…${b.max.z}: ${floor} standing places on the forecourt's floor, ${bad.length} elsewhere (${others} round it outside)`);
      expect(floor).toBeGreaterThan(20);
      expect(bad).toEqual([]);
      const w = walk(L, [[-25, 911.6], [-22, 911.6], [-20.9, 912.5], [-20.9, 918]], 80);
      expect(w.failure).toBeNull();
      expect(w.armed.map((a) => a.name)).toEqual(['Forecourt shrine']);
      const lit = w.armed[0], pt = resumePoint(L, c.id, { pos: { x: 0, y: 0, z: 0 }, yaw: 0 });
      console.log(`PALACE SHRINES seed ${seed} lit from the zone at (${lit.x.toFixed(2)}, ${lit.z.toFixed(2)}), ${Math.hypot(lit.x - c.pos.x, lit.z - c.pos.z).toFixed(2)} m off`);
      expect(Math.hypot(lit.x - c.pos.x, lit.z - c.pos.z)).toBeGreaterThan(SHRINE_RADIUS);
      const pose = resolveResumePose(ph, pt, null, L.spawns.player, previousShrinePos(L, c.id));
      expect([pose.source, pose.pos.x, pose.pos.z]).toEqual(['point', c.pos.x, c.pos.z]);
    });

  it('their numbers are fixed: a checkpoint with a higher one moves none of them, and one that has a palace number is an error with both names', T, () => {
    const was = PALACE_STAGES.shrines;
    PALACE_STAGES.shrines = false;
    let L: Level;
    try { L = buildJourney(1); } finally { PALACE_STAGES.shrines = was; }
    const built = [...L.checkpoints], other: Checkpoint = { ...built[0], id: 40, name: 'Another shrine' };
    L.checkpoints.splice(0, L.checkpoints.length, ...built, other);
    placeShrines(L);
    expect(NEW.map((n) => at(L, n).id)).toEqual([22, 23, 24, 25]);
    expect(L.decor.slice(-4).map((d) => [d.tag, d.seed])).toEqual([22, 23, 24, 25].map((id) => ['resume-shrine', id]));
    L.checkpoints.splice(0, L.checkpoints.length, ...built, { ...other, id: 23 });
    const n = L.decor.length;
    expect(() => placeShrines(L)).toThrow(/checkpoint 23: the palace's Garden gate shrine .* Another shrine already has it/);
    expect([L.checkpoints.length, L.decor.length], 'nothing half placed').toEqual([built.length + 1, n]);
  });

  it('another shrine with the name of one of them keeps none of the four away', T, () => {
    const was = PALACE_STAGES.shrines;
    PALACE_STAGES.shrines = false;
    let L: Level;
    try { L = buildJourney(1); } finally { PALACE_STAGES.shrines = was; }
    for (const name of NEW) {
      const built = [...L.checkpoints];
      L.checkpoints.push({ ...built[0], id: 40, name });
      placeShrines(L);
      expect(L.checkpoints.filter((c) => c.id >= 22 && c.id <= 25).map((c) => [c.id, c.name]), `another "${name}"`).toEqual(NEW.map((n, i) => [22 + i, n]));
      const n = L.checkpoints.length;
      placeShrines(L); // (all four stand: nothing more)
      expect(L.checkpoints.length).toBe(n);
      L.checkpoints.splice(0, n, ...built);
    }
  });

  it('nothing is placed where the palace is not built', T, () => {
    const was = PALACE_STAGES.drillYard;
    PALACE_STAGES.drillYard = false;
    try {
      const L = buildJourney(1);
      const n = [L.checkpoints.length, L.decor.length];
      placeShrines(L);
      expect([L.checkpoints.length, L.decor.length]).toEqual(n);
      expect(L.checkpoints.filter((c) => NEW.includes(c.name ?? ''))).toEqual([]);
    } finally {
      PALACE_STAGES.drillYard = was;
    }
  });
});
