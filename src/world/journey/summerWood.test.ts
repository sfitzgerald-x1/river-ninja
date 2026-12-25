// THE SUMMER WOOD (summerWood.ts): a body passes between any two trunks and stands on none; the growth keeps off the road, the
// clearings and the shrines; and the quickest way on the map from the red gate's landing to the bridge is the road.
import { afterEach, describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { denseDepth } from '../../mechanics/shared/growth';
import { buildJourney } from '../ascent/journey';
import { quickMap, quickWay, wayText } from './quickWay.testkit';
import { SUMMER_KEEPERS } from './summerFights';
import { keepersOn } from './summerFights';
import { TOWN_ROAD } from './summerRoad';
import { LEFT_PATH, SUMMER_KEEPERS_DENSE, SUMMER_WOOD, SUMMER_WOOD_DENSE, summerSwitches } from './summerWood';

const undo: (() => void)[] = [];
afterEach(() => { while (undo.length) undo.pop()!(); });

const OUT = TOWN_ROAD.slice(0, TOWN_ROAD.findIndex(([x, z]) => x > -58 && z > 130));
const far = (x: number, z: number) => Math.min(...OUT.map(([a, b]) => Math.hypot(a - x, b - z)));
/** THE REAL PLAYER holds forward and sprint along `pts`, nobody about: seconds, or why he did not arrive. (As farBank.test.ts.) */
function sprint(L: Level, pts: readonly (readonly [number, number])[]): { t: number; failed: string | null } {
  const sim = new Sim(L);
  const [x, z] = pts[0];
  const p = createPlayer({ spawn: { x, y: sim.physics.groundHeight(x, z).y, z }, yaw: Math.atan2(pts[1][0] - x, pts[1][1] - z), autoRespawn: false });
  sim.add(p);
  let [failed, i, leg, n] = [null as string | null, 1, 0, 0];
  const at = () => `at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)}), before point ${i} of ${pts.length - 1}`;
  sim.events.on('playerDied', () => { failed ??= `died ${at()}`; });
  sim.events.on('playerReturned', (e) => { failed ??= `put back (${e.reason}) ${at()}`; });
  for (; i < pts.length && !failed; n++) {
    if (n >= 60 * 120) { failed = `not there after 120 s ${at()}`; break; }
    const [dx, dz] = [pts[i][0] - p.pos.x, pts[i][1] - p.pos.z];
    if (Math.hypot(dx, dz) < 1.8) { i++; leg = 0; continue; }
    if (++leg > 60 * 12) { failed = `stuck 12 s ${at()}`; break; }
    const inp = emptyInput();
    inp.cameraYaw = Math.atan2(dx, dz);
    inp.move = { x: 0, y: 1 };
    inp.down.forward = inp.down.sprint = true;
    inp.held.sprint = n * FIXED_DT;
    if (leg % 90 === 60) inp.pressed.jump = inp.down.jump = true;
    if (leg % 180 > 120) inp.move = { x: leg % 360 > 180 ? 0.8 : -0.8, y: 0.6 };
    sim.step(inp, FIXED_DT);
  }
  return { t: n * FIXED_DT, failed };
}

for (const seed of [1, 8])
  it(`off: exactly as without it, seed ${seed}: the wood, the four's and the keepers' own switches alone do nothing, and a build with it leaves nothing behind`, () => {
    const [four, keep] = [SUMMER_WOOD.quiet as { on: boolean }, SUMMER_KEEPERS as { on: boolean }];
    const were = [four.on, keep.on];
    undo.push(() => { [four.on, keep.on] = were; });
    const built = (on: boolean, own: boolean): Level => {
      undo.push(summerSwitches(on));
      four.on = keep.on = own;
      return buildJourney(seed);
    };
    const l = built(false, false);
    const off = JSON.stringify(l);
    expect(JSON.stringify(built(false, true)) === off, 'their own switches, the wood off').toBe(true);
    expect(JSON.stringify(built(true, true)) === off, 'with it on it is another level: else nothing is proven').toBe(false);
    expect(JSON.stringify(built(false, false)) === off, 'off again').toBe(true);
    // (the ids of this wood: its camps, the left path's four, the keepers and their cache)
    expect(l.spawns.enemies.filter((e) => (e.id >= 2040 && e.id <= 2057) || e.alarm).map((e) => e.id)).toEqual([]);
    expect((l.finds ?? []).filter((f) => f.id === SUMMER_WOOD.findId)).toEqual([]);
    expect(l.zones.filter((z) => z.tag === 'summer-wood')).toEqual([]);
    expect((l.pickups ?? []).filter((p) => p.id === SUMMER_KEEPERS.cacheAt.id)).toEqual([]);
  }, 600_000);

for (const seed of [1, 8])
  describe(`the summer wood, seed ${seed}`, () => {
    it('trees, growth and the way through', () => {
      undo.push(summerSwitches(true));
      const l = buildJourney(seed);
      const sim = new Sim(l);
      const trunks = l.solids.filter((s) => s.tag === 'trunk' && s.slideTop && s.box.max.z > SUMMER_WOOD.z0 && s.box.min.z < SUMMER_WOOD.z1 && s.box.min.x < 60 && s.box.max.x > -75)
        .map((s) => ({ x: (s.box.min.x + s.box.max.x) / 2, z: (s.box.min.z + s.box.max.z) / 2, r: (s.box.max.x - s.box.min.x) / 2 }));
      const tight = trunks.filter((a, i) => trunks.some((b, j) => j > i && Math.hypot(a.x - b.x, a.z - b.z) - a.r - b.r < 1.55));
      const depth = (x: number, z: number) => denseDepth(sim, { x, y: sim.physics.groundHeight(x, z).y, z });
      const onRoad = [...OUT, ...LEFT_PATH].filter(([x, z]) => depth(x, z) > 0);
      const zones = l.zones.filter((z) => z.tag === 'summer-wood');
      const low = zones.filter((z) => { for (let x = z.box.min.x; x <= z.box.max.x; x++) for (let q = z.box.min.z; q <= z.box.max.z; q++) if (z.box.max.y - sim.physics.terrainHeight(x, q) < 7.99) return true; return false; });
      const shrines = l.checkpoints.filter((c) => c.shrine && c.pos.z > -20 && c.pos.z < 140 && depth(c.pos.x, c.pos.z) > 0);
      const map = quickMap(sim, { x0: -95, z0: -20, x1: 62, z1: 145 });
      const from = OUT.find(([, z]) => z > -9)!;
      const to = OUT[OUT.length - 1];
      const road = quickWay(map, from, to, { blocked: (x, z) => far(x, z) > 3 });
      const any = quickWay(map, from, to);
      console.log(`SUMMER WOOD seed ${seed}: ${trunks.length} trunks, ${tight.length} pairs too close; ${zones.length} boxes; road ${road?.secs.toFixed(1)} s, quickest anywhere ${any?.secs.toFixed(1)} s: ${wayText(any)}`);
      // the true times, from the red gate to the bridge's foot: the trail; the quickest line that leaves it for the wood; and up the river
      const ends = (x: number, z: number, m: number) => Math.hypot(x - from[0], z - from[1]) < m || Math.hypot(x - to[0], z - to[1]) < m;
      const wet = (x: number, z: number) => !!sim.physics.waterAt(x, z);
      const left = (x: number, z: number) => Math.min(...LEFT_PATH.map(([a, b]) => Math.hypot(a - x, b - z)));
      const end = LEFT_PATH[LEFT_PATH.length - 1];
      const join = OUT.reduce((b, [x, z], k) => (Math.hypot(x - end[0], z - end[1]) < Math.hypot(OUT[b][0] - end[0], OUT[b][1] - end[1]) ? k : b), 0);
      const lines = {
        trail: OUT.filter(([, z], k) => OUT.indexOf(from) <= k && z > -9.5),
        wood: quickWay(map, from, to, { blocked: (x, z) => !ends(x, z, 6) && (far(x, z) < 2.6 && Math.abs(x - from[0] - ((to[0] - from[0]) * (z - from[1])) / (to[1] - from[1])) > 6 || wet(x, z)) })?.path ?? null,
        // (the left path: off the road at the red gate, over the bridge and the stones, back to the road at its end)
        left: [...LEFT_PATH, ...OUT.filter(([x, z], k) => k > join && (x || z))],
        'the far bank, off its path': quickWay(map, from, to, { blocked: (x, z) => !ends(x, z, 6) && (left(x, z) < 2.6 || (far(x, z) < 2.6 && z < 90 && z > -4)) && !(wet(x, z) && z < 90) })?.path ?? null,
        river: quickWay(map, from, to, { blocked: (x, z) => !ends(x, z, 6) && !wet(x, z) && z > 20 && z < 72 })?.path ?? null, // (up the river, then by the stones or as he likes)
        "the search's own": any?.path ?? null,
      };
      const bare = structuredClone(l);
      bare.spawns.enemies = [];
      const run = Object.fromEntries(Object.entries(lines).map(([k, v]) => [k, v ? sprint(bare, v.filter((_, i) => i % 3 === 0 || i === v.length - 1)) : { t: NaN, failed: 'no way on foot' }]));
      console.log(`SUMMER WOOD real player, seed ${seed}: ${Object.entries(run).map(([k, v]) => `${k} ${v.failed ? `not there: ${v.failed}` : `${v.t.toFixed(1)} s`}`).join('; ')}`);
      const stones = l.solids.filter((q) => q.tag === 'stepping-stone' && q.box.min.x < -24 && q.box.min.x > -46 && q.box.min.z > 68 && q.box.max.z < 102);
      const treads = l.solids.filter((q) => q.tag === 'fork-bridge-deck').sort((p, q) => p.box.min.x - q.box.min.x);
      const steps = treads.slice(1).map((q, k) => Math.abs(q.box.max.y - treads[k].box.max.y));
      const gaps = stones.slice(1).map((q, k) => Math.hypot(q.box.min.x - stones[k].box.min.x, q.box.min.z - stones[k].box.min.z));
      const banks = [treads[0], treads[treads.length - 1]].flatMap((q, k) => [1.5, 3, 4.5].map((z) => q.box.max.y - sim.physics.terrainHeight(k ? q.box.max.x + 0.1 : q.box.min.x - 0.1, z)));
      console.log(`SUMMER WOOD crossings, seed ${seed}: ${stones.length} stones, widest spacing ${Math.max(...gaps).toFixed(2)} m, tops ${Math.min(...stones.map((q) => q.box.max.y)).toFixed(2)}..${Math.max(...stones.map((q) => q.box.max.y)).toFixed(2)}; footbridge ${treads.length} treads, highest step ${Math.max(...steps).toFixed(3)} m, at the ends ${banks.map((v) => v.toFixed(2)).join(' ')}, top ${Math.max(...treads.map((q) => q.box.max.y)).toFixed(2)}; far bank ${trunks.filter((q) => q.x > -30 && q.z < 82 && q.x > -4 - q.z * 0.33).length} trunks`);
      expect(Math.max(...gaps)).toBeLessThan(2.1); // (centre to centre: at most 0.6 m of water, he runs across without a jump)
      expect(Math.max(...stones.map((q) => q.box.max.y))).toBeLessThan(24.5);
      // THE FOOTBRIDGE: no step at either end, none on it, and the path runs straight on past both ends
      expect(treads.length).toBe(29);
      const inSight = l.solids.filter((q) => q.tag === 'trunk' || q.tag === 'tree').map((q) => [(q.box.min.x + q.box.max.x) / 2, (q.box.min.z + q.box.max.z) / 2]).filter(([x, z]) => x < -14 && x > -29 && z > -9 && z < 3 && Math.abs((Math.atan2(x + 29.3, z + 9) * 180) / Math.PI - 57) < 14);
      expect(inSight, 'trunks between the split and the footbridge').toEqual([]);
      expect(Math.max(...banks.map(Math.abs))).toBeLessThan(0.12);
      expect(Math.max(...steps)).toBeLessThan(0.12);
      expect(LEFT_PATH.filter(([x, z]) => x > -18 && x < 0.3 && z > 0 && z < 8).every(([, z]) => z === 3)).toBe(true);
      // (a box that reached into a camp or `quiet.first.open` is cut round it, so it can be several; `quiet.archer.strip` adds its own boxes)
      const open = SUMMER_WOOD.camp.slow;
      const atFire = (x0: number, z0: number, x1: number, z1: number) => SUMMER_WOOD.camps.some(({ fire: [x, z] }) => x0 < x + open && x1 > x - open && z0 < z + open && z1 > z - open);
      const qOpen = SUMMER_WOOD.quiet.first.open;
      const atQuiet = (x0: number, z0: number, x1: number, z1: number) => SUMMER_WOOD.quiet.on && x0 < qOpen[2] && x1 > qOpen[0] && z0 < qOpen[3] && z1 > qOpen[1];
      const planned = [...(keepersOn() ? SUMMER_KEEPERS_DENSE : SUMMER_WOOD_DENSE), ...(SUMMER_WOOD.meadow.on ? SUMMER_WOOD.meadow.dense : []), ...(SUMMER_WOOD.quiet.on ? SUMMER_WOOD.quiet.archer.strip : [])];
      const cut = planned.filter(([x0, z0, x1, z1]) => atFire(x0, z0, x1, z1) || atQuiet(x0, z0, x1, z1));
      const pieces = zones.filter(({ box: q }) => cut.some(([x0, z0, x1, z1]) => q.min.x > x0 - 0.6 && q.max.x < x1 + 0.6 && q.min.z > z0 - 0.6 && q.max.z < z1 + 0.6));
      console.log(`SUMMER WOOD seed ${seed}, slow growth: ${planned.length} boxes planned, ${cut.length} of them cut round a fire/quiet opening into ${pieces.length}`);
      expect(zones.length - pieces.length).toBe(planned.length - cut.length + SUMMER_WOOD.reeds.beds.length);
      expect(zones.filter(({ box: q }) => atFire(q.min.x + 1e-3, q.min.z + 1e-3, q.max.x - 1e-3, q.max.z - 1e-3)).length, 'slow growth at a fire').toBe(0);
      expect(trunks.length).toBeGreaterThan(120);
      expect(tight).toEqual([]);
      // the meadow by the falls is SUMMER wood, up to the pool: a cherry here and there; the terrace east of the pond is the mix (the user's two pictures)
      const kinds = ([x0, z0, x1, z1]: readonly number[]) => {
        const inside = l.decor.filter((d) => d.pos.x > x0 && d.pos.x < x1 && d.pos.z > z0 && d.pos.z < z1);
        return { green: inside.filter((d) => d.tag === 'summer summer-wood').length, pink: inside.filter((d) => d.tag === 'sakura-trail').length };
      };
      const [px0, pz0, , pz1] = SUMMER_WOOD.pool.box;
      const [pool, falls, terrace] = [kinds(SUMMER_WOOD.pool.box), kinds([px0, pz0, -60, pz1]), kinds(SUMMER_WOOD.terrace.box)];
      console.log(`SUMMER WOOD seed ${seed}, green and cherry: the meadow ${pool.green} + ${pool.pink}, of these west of x -60, by the falls, ${falls.green} + ${falls.pink}; the terrace ${terrace.green} + ${terrace.pink}`);
      expect(pool.pink / (pool.green + pool.pink)).toBeLessThan(0.3);
      expect(falls.green).toBeGreaterThan(falls.pink);
      expect(Math.min(terrace.green, terrace.pink)).toBeGreaterThan(2);
      expect(onRoad).toEqual([]);
      expect(low.map((z) => z.id)).toEqual([]);
      console.log(`SUMMER WOOD checkpoints, seed ${seed}: ` + l.checkpoints.filter((c) => c.pos.z > -140 && c.pos.z < 330).map((c) => `${c.shrine ? 'SHRINE' : 'checkpoint'} ${c.id} '${c.name}' (${c.pos.x.toFixed(1)}, ${c.pos.z.toFixed(1)})`).join('; '));
      expect(shrines.map((c) => c.name)).toEqual([]);
      // NO TREE ON A PATH, nor in the mouth of one (the user, 2026-12-23), whoever planted it: every trunk and every drawn tree against all the maze's paths
      const paths = l.paths!.filter((p) => ['town-road', 'left-path', 'left-find', 'falls-trail'].includes(p.id));
      expect(paths.length).toBe(4);
      const line = paths.flatMap((p) => p.points.slice(1).flatMap((b, i) => {
        const a = p.points[i];
        const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.2);
        return Array.from({ length: n + 1 }, (_, k) => ({ id: p.id, half: p.width / 2, x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n }));
      }));
      // (where the way to the falls comes out on the bank: 2.5 m on, toward the water)
      const [e0, e1] = paths.find((p) => p.id === 'falls-trail')!.points.slice(-2);
      const el = Math.hypot(e1.x - e0.x, e1.z - e0.z);
      for (let k = 0; k <= 12; k++) line.push({ id: 'the mouth of falls-trail', half: 1.2, x: e1.x + ((e1.x - e0.x) / el) * k * 0.2, z: e1.z + ((e1.z - e0.z) / el) * k * 0.2 });
      const wayOff = (x: number, z: number) => line.reduce((m, q) => { const d = Math.hypot(q.x - x, q.z - z) - q.half; return d < m.d ? { d, id: q.id } : m; }, { d: Infinity, id: '' });
      const stand = l.solids.filter((s) => s.tag === 'trunk').map((s) => { const [x, z, r] = [(s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2, (s.box.max.x - s.box.min.x) / 2]; const o = wayOff(x, z); return { x, z, d: o.d - r, id: o.id }; })
        .sort((a, b) => a.d - b.d);
      const word = (q: { x: number; z: number; d: number; id: string }) => `(${q.x.toFixed(1)}, ${q.z.toFixed(1)}) ${q.d.toFixed(2)} m from ${q.id}`;
      const drawn = l.decor.filter((d) => ['blossom', 'maple', 'pine'].includes(d.kind)).map((d) => ({ x: d.pos.x, z: d.pos.z, ...wayOff(d.pos.x, d.pos.z) })).filter((q) => q.d < 0.3);
      console.log(`SUMMER WOOD seed ${seed}, trunks nearest to a path's edge: ${stand.slice(0, 5).map(word).join('; ')}`);
      expect(stand.filter((q) => q.d < 0.2).map(word), 'trunks on a path').toEqual([]);
      expect(drawn.map(word), 'drawn trees on a path').toEqual([]);
      // (and none stands there without its trunk, or a trunk without its tree)
      expect(l.decor.some((d) => d.kind === 'blossom' && Math.hypot(d.pos.x + 65, d.pos.z + 19.6) < 1), "the cherry of the user's picture").toBe(false);

      // EVERY FIRE IS A CAMP (the user, 2026-12-23), in the maze and in the village, whoever lit it: no trunk within 3 m, no slow growth, level, and either drawn as a
      // camp or beside a house; and somebody of it sits or stands by it
      const roofs = l.solids.filter((s) => /roof|barn|farm|house|hut|mill/.test(s.tag ?? ''));
      const fires = l.decor.filter((d) => d.kind === 'campfire' && d.tag !== 'brazier' && d.pos.x > -90 && d.pos.x < 80 && d.pos.z > -75 && d.pos.z < 157);
      const wrong: string[] = [];
      const says = fires.map(({ pos: f, tag }) => {
        const off = (b: { min: { x: number; z: number }; max: { x: number; z: number } }) => Math.hypot(Math.max(b.min.x - f.x, f.x - b.max.x, 0), Math.max(b.min.z - f.z, f.z - b.max.z, 0));
        const trunk = Math.min(...l.solids.filter((s) => s.tag === 'trunk').map((s) => off(s.box)));
        const growth = Math.min(...l.zones.filter((z) => z.kind === 'thicket' && z.dense).map((z) => off(z.box)));
        const house = Math.min(...roofs.map((s) => off(s.box)));
        const men = l.spawns.enemies.map((e) => Math.hypot(e.pos.x - f.x, e.pos.z - f.z)).filter((d) => d < 12).sort((a, b) => a - b);
        const hs = Array.from({ length: 16 }, (_, k) => sim.physics.terrainHeight(f.x + Math.sin((k * Math.PI) / 8) * 2.3, f.z + Math.cos((k * Math.PI) / 8) * 2.3));
        const slant = Math.max(...hs) - Math.min(...hs);
        const at = `(${f.x.toFixed(1)}, ${f.z.toFixed(1)})`;
        if (trunk < 3) wrong.push(`${at}: a trunk ${trunk.toFixed(1)} m off`);
        if (growth < 3) wrong.push(`${at}: slow growth ${growth.toFixed(1)} m off`);
        if (!/^camp-/.test(tag ?? '') && house > 12) wrong.push(`${at}: neither a camp nor a house`);
        return `${at} ${tag ?? 'untagged'}: trunk ${trunk.toFixed(1)}, growth ${growth.toFixed(1)}, house ${house.toFixed(1)}, men ${men.map((d) => d.toFixed(1)).join(' ') || 'none'}, slant ${slant.toFixed(2)}`;
      });
      console.log(`SUMMER WOOD seed ${seed}, the fires: ${says.join('; ')}`);
      expect(fires.length).toBeGreaterThanOrEqual(5);
      expect(wrong, 'fires that are no camp').toEqual([]);
      // (and where the three reds sleep, nothing grows under their cloth, before it or at the rack: the captain, 2026-12-23; the trees stay)
      const under = l.decor.filter((d) => d.kind === 'grass' && d.pos.x > -69.8 && d.pos.x < -64 && d.pos.z > 122.3 && d.pos.z < 127.5);
      expect(under.map((d) => `${d.tag ?? 'grass'} (${d.pos.x.toFixed(1)}, ${d.pos.z.toFixed(1)})`), "bushes at the reds' shelter").toEqual([]);

      // the camps: nobody within 16 m of a shrine, on open level ground, off the slow growth, and no camp in another's sight
      const foes = l.spawns.enemies.filter((e) => e.id >= 2040 && e.id <= 2049);
      const bad: string[] = [];
      for (const e of foes) {
        const p = e.pos;
        for (const c of l.checkpoints) if (c.shrine && Math.hypot(c.pos.x - p.x, c.pos.z - p.z) < 16) bad.push(`${e.id} is ${Math.hypot(c.pos.x - p.x, c.pos.z - p.z).toFixed(1)} m from the shrine ${c.name}`);
        if (Math.abs(sim.physics.groundHeight(p.x, p.z, p.y + 0.3).y - p.y) > 0.05) bad.push(`${e.id} does not stand on the ground`);
        if (depth(p.x, p.z) > 0) bad.push(`${e.id} stands in the growth`);
        for (const o of foes) if (o.groupId !== e.groupId && sim.physics.lineOfSight({ ...p, y: p.y + 1.6 }, { ...o.pos, y: o.pos.y + 1.1 }) && Math.hypot(o.pos.x - p.x, o.pos.z - p.z) < 26) bad.push(`${e.id} sees ${o.id} of another camp`);
      }
      console.log(`SUMMER WOOD camps, seed ${seed}: ${foes.map((e) => `${e.id} g${e.groupId}`).join(', ')}`);
      const wantGroups = keepersOn() ? [210, 210, 210, 211, 211, 212, 212, 212] : [210, 210, 210, 211, 211, 211, 212, 212, 212];
      expect(foes.length).toBe(wantGroups.length);
      expect(foes.map((e) => e.groupId)).toEqual(wantGroups);
      expect(bad).toEqual([]);
      expect(run.trail.failed, 'the trail').toBeNull();
      expect(run.left.failed, 'the left path').toBeNull();
      expect(run.left.t / run.trail.t, `left ${run.left.t.toFixed(1)} s against right ${run.trail.t.toFixed(1)} s`).toBeLessThan(1.15);
      expect(run.trail.t / run.left.t).toBeLessThan(1.15);
      for (const k of ['wood', 'the far bank, off its path', 'river', "the search's own"]) if (!run[k].failed) expect(run[k].t, `${k} against the trail's ${run.trail.t.toFixed(1)} s`).toBeGreaterThan(run.trail.t);
      expect(road, 'the road itself is open').not.toBeNull();
      // (the search counts water as firm ground and turns on the spot: a line it finds quicker counts as a short cut only if the real player,
      //  sprinting that very line, is no slower on it than on the trail)
      const own = run["the search's own"] as { t: number; failed?: string | null };
      if (any!.secs <= road!.secs - 0.5) {
        console.log(`SUMMER WOOD seed ${seed}: the search's line is ${(road!.secs - any!.secs).toFixed(2)} s quicker on paper; the real player needs ${own.t.toFixed(1)} s on it, ${(run.trail as { t: number }).t.toFixed(1)} s on the trail`);
        expect(own.failed ?? null, 'the real player came through on it: else nothing is proven').toBeNull();
        expect(own.t, 'the real player on that line').toBeGreaterThan((run.trail as { t: number }).t + 0.5);
      }
    }, 600_000);
  });
