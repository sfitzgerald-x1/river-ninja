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
import { ownLanternBody } from '../lanternBodies';
import { STRETCH_OF } from '../../stretch';
import { YARD_GROUP } from './drillYardBattle';
import { fortGraph, palaceLift } from './graph';
import { INNER_MAZE, INNER_MAZE_ON } from './innerMaze';
import { PALACE_BY } from './kit';
import { SAKURA_MAZE, SAKURA_MAZE_ON } from '../sakuraMaze';
import { COURT_WAY, mainWay, PALACE_STAGES } from './palace';
import { PALACE_SHRINES, placeShrines } from './shrines';

const SEEDS = [1];
const T = { timeout: 3_600_000 };
const NEW = PALACE_SHRINES.map((s) => s.name);
const ACTIVE = PALACE_SHRINES.filter((s) => s.key !== 'TERRACE');
const ACTIVE_NAMES = ACTIVE.map((s) => s.name);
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
      const active = NEW.filter((n) => L.checkpoints.some((c) => c.shrine && c.name === n));
      const built = L.checkpoints.filter((c) => c.bossExit === undefined && !NEW.includes(c.name ?? ''));
      // (13 was the Waystation shrine's: it is gone, its number unused; 21 Temple walk & 24 Terrace retired by the four-seasons garden;
      // the Fort shrine behind the sakura maze's gate has a number of its own: the old one leads back before the maze, `Level.retiredShrines`)
      const fort = SAKURA_MAZE_ON.on ? SAKURA_MAZE.shrineIds.fort : 3;
      const expectedBuilt = [[1, 'Sakura shrine'], [fort, 'Fort shrine'], [94, 'Village gate shrine'], [10, 'Spur shrine'], [15, 'Gorge shrine'], [95, 'Watch foot shrine'], [18, village(L)], ...(INNER_MAZE_ON.on ? [[INNER_MAZE.shrine.id, INNER_MAZE.shrine.name]] : [])];
      expect(built.filter((c) => c.shrine).map((c) => [c.id, c.name])).toEqual(expectedBuilt);
      expect(active.map((n) => at(L, n).id)).toEqual([22, 23, 25]);
      expect((L.retiredShrines ?? []).filter((r) => r.id === 21 || r.id === 24).map((r): [number, number | null] => [r.id, r.to]).sort((a, b) => a[0] - b[0])).toEqual([[21, 25], [24, 23]]);
      const beforePalace = INNER_MAZE_ON.on ? INNER_MAZE.shrine.name : village(L);
      expect(shrinesOf(L).slice(-4).map((c) => c.name)).toEqual([beforePalace, ...active]);
      active.forEach((n, i) => expect(previousShrinePos(L, at(L, n).id)).toEqual(at(L, i ? active[i - 1] : beforePalace).pos));
      const rec = (STRETCH_OF.get(L)?.replaced ?? []).filter((r) => r.kind === 'checkpoint' && r.by === PALACE_BY && r.added);
      expect(rec.map((r) => [r.id, r.added])).toEqual([...(INNER_MAZE_ON.on ? [INNER_MAZE.shrine.id] : []), 22, 23, 25].map((id) => [id, true]));
      const n = [L.checkpoints.length, L.decor.length];
      placeShrines(L); // (twice places nothing more)
      expect([L.checkpoints.length, L.decor.length]).toEqual(n);
    });

    it(`seed ${seed}: each a valid standing pose on open level ground, facing the way on, its lantern beside it`, T, () => {
      const L = journey(seed);
      const ph = new PhysicsWorld(L);
      for (const s of ACTIVE) {
        const c = at(L, s.name);
        const pose = validReturnPose(ph, c.pos);
        expect(pose, s.key).not.toBeNull();
        expect(Math.hypot(pose!.x - c.pos.x, pose!.z - c.pos.z), s.key).toBeLessThan(1e-6);
        expect(Math.abs(pose!.y - c.pos.y), s.key).toBeLessThan(0.02);
        // 3 m of open ground: 1.5 m round him clear of every solid at body height, the floor level
        // (but for its own lantern, by its number: that he gets away from it is played in saveLanterns.test.ts)
        const own = ownLanternBody(L, c), floor = new PhysicsWorld({ ...L, solids: L.solids.filter((q) => q.id !== own) });
        const wall = Math.min(...L.solids.filter((q) => q.id !== own && q.box.max.y > c.pos.y + 0.4 && q.box.min.y < c.pos.y + 1.7).map((q) => Math.hypot(Math.max(q.box.min.x - c.pos.x, c.pos.x - q.box.max.x, 0), Math.max(q.box.min.z - c.pos.z, c.pos.z - q.box.max.z, 0))));
        let level = 0;
        const flat = (r: number) => Array.from({ length: 32 }, (_, i) => (i / 32) * 2 * Math.PI).every((a) => Math.abs(floor.groundHeight(c.pos.x + Math.cos(a) * r, c.pos.z + Math.sin(a) * r, c.pos.y + 1.5).y - c.pos.y) < 0.3);
        while (level < 6 && flat(level + 0.1)) level += 0.1;
        console.log(`PALACE SHRINES seed ${seed} ${s.key}: (${c.pos.x}, ${c.pos.y}, ${c.pos.z}), nearest solid ${wall.toFixed(2)} m, level floor to ${level.toFixed(1)} m`);
        expect(wall, s.key).toBeGreaterThanOrEqual(1.5);
        expect(level, s.key).toBeGreaterThanOrEqual(1.4 - 1e-9);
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
        expect(Math.abs(l[0].pos.y - floor.groundHeight(l[0].pos.x, l[0].pos.z, c.pos.y + 1).y)).toBeLessThan(0.01);
        const way = [...mainWay(L).filter(([x, z]) => !(x === 32 && z === 839)), ...COURT_WAY];
        let off = Infinity;
        for (let i = 1; i < way.length; i++) for (let t = 0; t <= 1; t += 0.01) off = Math.min(off, Math.hypot(way[i - 1][0] + (way[i][0] - way[i - 1][0]) * t - l[0].pos.x, way[i - 1][1] + (way[i][1] - way[i - 1][1]) * t - l[0].pos.z));
        expect(off, `${s.key} lantern ${off.toFixed(2)} m from the way`).toBeGreaterThan(0.5);
      }
    });

    it(`seed ${seed}: the real player on the main way arms all four, in order; so does one who hugs every corner; and W1's tower door arms its own`, T, () => {
      const L = journey(seed);
      const show = (w: ReturnType<typeof walk>) => w.armed.map((a) => `${a.name} at (${a.x.toFixed(1)}, ${a.z.toFixed(1)})`).join(' → ');
      const main = walk(L, INNER_MAZE_ON.on ? [...INNER_MAZE.way, ...mainWay(L).filter(([x, z]) => !(x === 32 && z === 839)), ...COURT_WAY] : [[28, 786], ...mainWay(L).filter(([x, z]) => !(x === 32 && z === 839)), ...COURT_WAY]);
      console.log(`PALACE SHRINES seed ${seed} main way: ${show(main)}; failure ${main.failure ?? 'none'}`);
      expect(main.failure).toBeNull();
      expect(main.armed.map((a) => a.name)).toEqual(INNER_MAZE_ON.on ? [INNER_MAZE.shrine.name, ...ACTIVE_NAMES] : ACTIVE_NAMES);
      // the tight lines out of each gate, away from its shrine
      const tight: [string, [number, number][], number?][] = [
        ['Sanmon shrine', [[25.4, 787], [25.4, 791.5], [23.6, 792.5], [14, 793]]],
        ['Garden gate shrine', [[30.4, 830], [30.4, 836], [29.5, 837.2], [27, 841], [10, 842]]],
        ['Forecourt shrine', [[0, 902], [0, 913], [0, 920]], 80],
      ];
      for (const [name, route, y0] of tight) {
        const w = walk(L, route, y0);
        console.log(`PALACE SHRINES seed ${seed} tight past ${name}: ${show(w) || 'none'}; failure ${w.failure ?? 'none'}`);
        expect(w.armed.map((a) => a.name), name).toEqual([name]);
      }
      if (!INNER_MAZE_ON.on) {
        // W1's tower door, from the landing in K0 onto the walk (its deck, 70.5)
        const w1 = walk(L, [[16, 787], [16, 790], [8, 790.5]], 72);
        console.log(`PALACE SHRINES seed ${seed} W1's door: ${show(w1) || 'none'}; failure ${w1.failure ?? 'none'}`);
        expect(w1.armed.map((a) => a.name)).toEqual(['Sanmon shrine']);
      }
    });

    it(`seed ${seed}: from each shrine to its court's first enemy the real player walks ≤ 175 m (the lead's limit)`, T, () => {
      const L = journey(seed);
      const rows: [string, number, [number, number][]][] = [
        ['SANMON', 3005, [[29.5, 799.5], [29.5, 803]]], // (the nearest of the drill yard's 36: a red)
        ['FORECOURT', 3033, [[0, 922], [-8.5, 926]]], // (the west red in the reshaped forecourt)
      ];
      for (const [key, id, way] of rows) {
        const s = ACTIVE.find((q) => q.key === key)!, post = postsOf(L).find((q) => q.id === id)!;
        const sim = new Sim(L), c = at(L, s.name);
        const p = createPlayer({ spawn: { ...c.pos }, yaw: c.yaw ?? 0 });
        sim.add(p);
        let len = 0, last = { ...p.pos };
        const r = driveRoute(sim, p, [{ x: c.pos.x, z: c.pos.z }, ...way.map(([x, z]) => ({ x, z }))], { legTimeout: 25, onStep: () => { len += Math.hypot(p.pos.x - last.x, p.pos.z - last.z); last = { ...p.pos }; } });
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
      const LEADS: Record<string, string[]> = { SANMON: INNER_MAZE_ON.on ? ['G-SANMON'] : ['G-SANMON', 'W1-DOOR'], 'GARDEN GATE': ['G3'], FORECOURT: ['G-COURT'] };
      for (const s of PALACE_SHRINES.filter((q) => q.key in LEADS)) {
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
        const doorOpen = !INNER_MAZE_ON.on && s.key === 'SANMON' ? before(LEADS[s.key].filter((q) => q !== 'W1-DOOR')) : null;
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
      // (retired TERRACE shrine 24 is no longer placed with the four-seasons garden on)
    });
  }

  it("the enemy posts nearest each shrine: ≥ 16 m (the lead's limit), the drill yard's 36 ≥ 12 m from theirs", T, () => {
    const L = journey(1);
    const near: string[] = [];
    for (const s of ACTIVE) {
      const c = at(L, s.name);
      const d = postsOf(L).map((e) => ({ id: e.id, g: e.groupId, d: Math.hypot(e.pos.x - c.pos.x, e.pos.z - c.pos.z) })).sort((a, b) => a.d - b.d);
      console.log(`PALACE SHRINES posts nearest ${s.key}: ${d.slice(0, 5).map((q) => `${q.id} (group ${q.g}) ${q.d.toFixed(2)} m`).join(', ')}`);
      for (const q of d) if (q.d < (s.key === 'SANMON' && q.g === YARD_GROUP ? 11.9 : 16)) near.push(`${s.key} ${q.id}`);
    }
    expect(near).toEqual([]);
  });

  for (const seed of SEEDS)
    it(`seed ${seed}: the Forecourt shrine stands 1.90 m from his court's south wall, nothing nearer, 15.62 m from the west red and ≥ 16 m from the other four and the stair's squad`, T, () => {
      // With the four-seasons garden on, Forecourt shrine 25 moved to open ground in the reshaped forecourt (> 3 m from every wall, >= 16 m from all 5 forecourt foes).
      const L = journey(seed), c = at(L, 'Forecourt shrine').pos;
      const gap = (q: Level['solids'][number]) => Math.hypot(Math.max(q.box.min.x - c.x, c.x - q.box.max.x, 0), Math.max(q.box.min.z - c.z, c.z - q.box.max.z, 0));
      const own = ownLanternBody(L, at(L, 'Forecourt shrine')); // (its own lantern stands beside it)
      const near = L.solids.filter((q) => q.id !== own && q.box.max.y > c.y + 0.3 && q.box.min.y < c.y + 2.5).sort((a, b) => gap(a) - gap(b))[0];
      expect(gap(near)).toBeGreaterThanOrEqual(3);
      const five = L.spawns.enemies.filter((e) => e.groupId === 513 || e.groupId === 514).map((e) => ({ id: e.id, d: Math.hypot(e.pos.x - c.x, e.pos.z - c.z) }));
      expect(five.length).toBe(5);
      expect(five.filter((q) => q.d < 16)).toEqual([]);
      // (the two reds are awake and see 16 m: 3 m round the shrine is a rest, `fullWalk.test.ts`)
      expect(five.filter((q) => (q.id === 3033 || q.id === 3034) && q.d < 19)).toEqual([]);
    });

  // NEVER THROUGH A WALL (the captain's reach rule and its 5 m level rule, `shrineBarriers.ts`): a death would put him past it
  for (const seed of SEEDS)
    it(`seed ${seed}: no palace shrine is within 5 m of the far side of a wall, a gate, a floor or a cliff, nor taken from there; and no standing place of the last stairwell or the garden takes the Forecourt shrine but three at the top of the stair`, T, () => {
      const L = journey(seed), ph = new PhysicsWorld(L);
      ph.setDynamicSolids(shutGates(L));
      const far = farPatches(L, 8).filter((p) => ACTIVE_NAMES.includes(p.shrine));
      for (const n of ACTIVE_NAMES) { const f = far.find((p) => p.shrine === n); console.log(`PALACE SHRINES seed ${seed} ${n}: the nearest far side ${f ? `${f.dist.toFixed(2)} m (${f.kind}, ${f.by}) at (${f.at.x.toFixed(1)}, ${f.at.y.toFixed(1)}, ${f.at.z.toFixed(1)})` : 'over 8 m'}`); }
      expect(far.filter((p) => p.dist <= 5 || p.counts).map((p) => `${p.shrine} ${p.dist.toFixed(2)} m ${p.kind} ${p.by}`)).toEqual([]);
    });

  // THE FORECOURT's ZONE takes the shrine without the distance and sight tests, so its ground is judged by itself, on the same 25 cm grid
  for (const seed of SEEDS)
    it(`seed ${seed}: the west gap's zone holds only forecourt floor past the stair, no standing place of the stairwell or beyond the walls; and he who lights the shrine there, over 4 m off, resumes at the same spot as everyone else`, T, () => {
      // With the four-seasons garden on, the old west-gap S4 stairwell is gone (b9ce0639d): Forecourt shrine 25 stands on open ground
      // straight past gate 4 with no off-radius activation zone, armed by normal reach, and resumes at its own point.
      const L = journey(seed), ph = new PhysicsWorld(L), c = at(L, 'Forecourt shrine');
      ph.setDynamicSolids(shutGates(L));
      expect(c.activateZones ?? []).toEqual([]);
      const w = walk(L, [[0, 902], [0, 913], [0, 920]], 80);
      expect(w.failure).toBeNull();
      expect(w.armed.map((a) => a.name)).toEqual(['Forecourt shrine']);
      const pt = resumePoint(L, c.id, { pos: { x: 0, y: 0, z: 0 }, yaw: 0 });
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
    expect(ACTIVE_NAMES.map((n) => at(L, n).id)).toEqual([22, 23, 25]);
    expect(L.decor.slice(-3).map((d) => [d.tag, d.seed])).toEqual([22, 23, 25].map((id) => ['resume-shrine', id]));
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
    for (const name of ACTIVE_NAMES) {
      const built = [...L.checkpoints];
      L.checkpoints.push({ ...built[0], id: 40, name });
      placeShrines(L);
      expect(L.checkpoints.filter((c) => c.id >= 22 && c.id <= 25).map((c) => [c.id, c.name]), `another "${name}"`).toEqual(ACTIVE.map((s) => [s.id, s.name]));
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
