// The sakura tree maze BUILT, on the valley's own ground. What must hold on every seed: the way is walkable and clear, the fights have their
// floor and their distance, the wall closes the valley and keeps the Mechanics Lead's height, and the trail is the quick way to every keeper.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { memberIds } from '../../core/barredGates';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { buildJourney } from '../ascent/journey';
import { CAVE_GROUND_ON } from '../caveGround';
import { growthDepth, growthReport } from '../growthRules';
import { longForm } from './mode';
import { quickMap, quickWay, wayText } from './quickWay.testkit';
import { SAKURA_GROUND_ON } from '../sakuraGround';
import { KING_WALL as W, SAKURA_MAZE as S, SAKURA_MAZE_ON, sakuraTrail, wallD, watchLine } from './sakuraMaze';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 5];
const T = 300_000;

for (const seed of SEEDS)
  describe(`the sakura tree maze, seed ${seed}`, () => {
    const was = [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on];
    let level: Level, physics: PhysicsWorld;
    const ours = (tag?: string) => tag === 'sakura-trail' || tag === 'sakura-wall';
    const posts = () => new Map(level.spawns.enemies.map((e) => [e.id, e]));
    const h = (x: number, z: number) => physics.terrainHeight(x, z);
    const slope = (x: number, z: number) => (Math.atan(Math.hypot(h(x + 1, z) - h(x - 1, z), h(x, z + 1) - h(x, z - 1)) / 2) * 180) / Math.PI;
    beforeAll(() => {
      SAKURA_MAZE_ON.on = SAKURA_GROUND_ON.on = true;
      level = buildJourney(seed);
      physics = new PhysicsWorld(level);
    }, T);
    afterAll(() => { [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on] = was; });

    it('the trail is walkable end to end, and nothing stands in it', () => {
      const trail = sakuraTrail();
      for (const [x, z] of trail) expect(slope(x, z), `slope at (${x}, ${z})`).toBeLessThan(37); // (as the user walked it; 46 is where he slides)
      const inWay = level.solids.filter((s) => {
        if (s.shape !== 'cylinder') return false;
        const [x, z, r] = [(s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2, (s.box.max.x - s.box.min.x) / 2];
        return trail.some((p) => Math.hypot(p[0] - x, p[1] - z) < r + 1.3 && s.box.max.y > h(p[0], p[1]) + 0.4);
      });
      expect(inWay.map((s) => `${s.tag} ${s.id} at (${s.box.min.x.toFixed(1)}, ${s.box.min.z.toFixed(1)}), ${(s.box.max.x - s.box.min.x).toFixed(1)} m wide`)).toEqual([]);
    });

    it('no trunk of its own stands between the chase camera and a player who looks where the path goes next', () => {
      const trail = sakuraTrail();
      const hides = level.decor.filter((d) => ours(d.tag)).filter((d) =>
        trail.some(([x, z], i) => {
          const q = trail[i + 12];
          if (!q) return false;
          const l = Math.hypot(q[0] - x, q[1] - z), [u, v] = [(q[0] - x) / l, (q[1] - z) / l], [a, b] = [d.pos.x - x, d.pos.z - z];
          const behind = -(a * u + b * v);
          return behind > 0.5 && behind < 5.6 && Math.abs(a * v - b * u) < 0.95;
        }));
      expect(hides.map((d) => `(${d.pos.x}, ${d.pos.z})`)).toEqual([]);
    }, T);

    it('the berserker has his level ground, and nobody’s post is on a steep bank', () => {
      const [cx, cz] = S.clearings.court;
      let [lo, hi] = [Infinity, -Infinity];
      for (let x = cx - 6; x <= cx + 6; x++) for (let z = cz - 6; z <= cz + 6; z++) (lo = Math.min(lo, h(x, z))), (hi = Math.max(hi, h(x, z)));
      expect(hi - lo).toBeLessThanOrEqual(1.1);
      for (const [name, camp] of Object.entries(S.camps)) for (const m of camp.men) if (!m.on) expect(slope(m.at[0], m.at[1]), `${name} (${m.at})`).toBeLessThan(26);
    });

    it('three keepers hold the gate, each in a group of his own, inside its court; the lieutenant’s men are his and do not count', () => {
      const [g] = level.barredGates!.filter((q) => q.groups.includes(S.camps.berserker.group)), held = level.spawns.enemies.filter((e) => memberIds(level, g).has(e.id));
      for (const id of S.camps.lieutenant.ids) expect(posts().get(id)!.groupId, `${id}`).toBe(S.camps.lieutenant.group);
      expect(held.map((e) => e.id).sort((a, b) => a - b)).toEqual([S.heavy.id, S.camps.lieutenant.ids[0], S.camps.berserker.ids[0]]);
      expect(Math.min(...sakuraTrail().map(([x, z]) => Math.hypot(x - posts().get(S.heavy.id)!.pos.x, z - posts().get(S.heavy.id)!.pos.z))), 'the trail runs through the heavy’s yard').toBeLessThan(6);
      for (const e of held) {
        expect(e.ambush).toBeUndefined();
        expect(e.pos.x > g.court.min.x && e.pos.x < g.court.max.x && e.pos.z > g.court.min.z && e.pos.z < g.court.max.z, `${e.id}`).toBe(true);
      }
      expect((g as { keepers?: true }).keepers).toBe(true);
    });

    it('camp 2 and the camp in the hollow are two fights: 24 m apart, and neither sees the other', () => {
      const all = posts(), near: string[] = [];
      for (const a of S.camps.camp2.ids) for (const b of S.camps.hollow.ids) {
        const p = all.get(a)!.pos, q = all.get(b)!.pos, d = Math.hypot(p.x - q.x, p.z - q.z);
        expect(d, `${a}, ${b}`).toBeGreaterThanOrEqual(24);
        if (d < 40 && physics.lineOfSight({ x: p.x, y: p.y + 1.55, z: p.z }, { x: q.x, y: q.y + 1.55, z: q.z })) near.push(`${a} sees ${b} from ${d.toFixed(1)} m`);
      }
      console.log(`TREE MAZE seed ${seed}: camp 2 and the hollow: ${near.join('; ') || 'no line between them'}`);
      expect(near.filter((q) => Number(q.match(/from ([\d.]+)/)![1]) < 30)).toEqual([]);
    });

    it('there is no perch over the lieutenant’s camp: nothing to stand on 1.6 m up with a clear throw at him or his men, and he slides off the tall rock', () => {
      const men = S.camps.lieutenant.ids.map((id) => posts().get(id)!), bad: string[] = [], shed: Solid[] = [];
      for (const s of level.solids) {
        const [x, z] = [(s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2], over = men.filter((m) => Math.hypot(m.pos.x - x, m.pos.z - z) < S.perch.reach && s.box.max.y - m.pos.y > S.perch.up);
        if (!over.length) continue;
        if (s.slideTop || s.tag === 'trunk') { if (s.tag === 'rock') shed.push(s); continue; }
        if (over.some((m) => physics.lineOfSight({ x, y: s.box.max.y + 1.4, z }, { x: m.pos.x, y: m.pos.y + 1.2, z: m.pos.z }))) bad.push(`${s.id} ${s.tag ?? s.material} at (${x.toFixed(1)}, ${z.toFixed(1)}), ${(s.box.max.y - men[0].pos.y).toFixed(1)} m up`);
      }
      // (and the ground itself: how high is the highest place on a walkable bank with a clear throw?)
      let bank = [0, 0, 0];
      for (let x = 46; x < 102; x += 2) for (let z = -186; z < -132; z += 2) if (slope(x, z) < 46 && men.some((m) => Math.hypot(m.pos.x - x, m.pos.z - z) < S.perch.reach && physics.lineOfSight({ x, y: h(x, z) + 1.4, z }, { x: m.pos.x, y: m.pos.y + 1.2, z: m.pos.z }))) if (h(x, z) - men[0].pos.y > bank[0]) bank = [h(x, z) - men[0].pos.y, x, z];
      // (the real player set down on each shed top, all over it: gone from it within 3 s)
      const rests: string[] = [];
      for (const s of shed) for (let k = 0; k < 13; k++) {
        const r = ((s.box.max.x - s.box.min.x) / 2) * (k === 0 ? 0 : k < 7 ? 0.45 : 0.85), a = k * 1.047, sim = new Sim(level);
        const p = createPlayer({ spawn: { x: (s.box.min.x + s.box.max.x) / 2 + Math.sin(a) * r, y: s.box.max.y + 0.05, z: (s.box.min.z + s.box.max.z) / 2 + Math.cos(a) * r }, yaw: a });
        sim.add(p);
        for (let i = 0; i < 180; i++) sim.step(emptyInput(), FIXED_DT);
        if (p.pos.y > s.box.max.y - 0.6) rests.push(`${s.id} from ${k}`);
      }
      console.log(`TREE MAZE seed ${seed}: the lieutenant's camp: perches ${bad.length ? bad.join('; ') : 'none'}; tops that shed him: ${shed.map((s) => `${s.id} (${(s.box.max.y - men[0].pos.y).toFixed(1)} m up, ${(s.box.max.x - s.box.min.x).toFixed(1)} m wide)`).join(', ') || 'none'}, rests ${rests.length}; highest bank with a clear throw ${bank[0].toFixed(1)} m up at (${bank[1]}, ${bank[2]})`);
      expect(bad).toEqual([]);
      expect(rests).toEqual([]);
    }, T);

    it('both ink caches can be taken in peace: 16 m from every post, and in nobody’s sight within 30', () => {
      const near: string[] = [];
      for (const [name, at] of Object.entries(S.caches)) {
        const c = level.pickups!.find((q) => Math.hypot(q.pos.x - at[0], q.pos.z - at[1]) < 0.1)!;
        expect(level.pickups!.filter((q) => q.id === S.cacheIds[name]), `cache ${name}, by the id a saved run knows it by`).toEqual([c]);
        const chest = { x: c.pos.x, y: c.pos.y + 1.2, z: c.pos.z };
        const lines = [sakuraTrail()];
        expect(Math.min(...lines.flatMap((l) => l.map((q) => Math.hypot(q[0] - at[0], q[1] - at[1])))), `${name} off the trail`).toBeLessThan(5);
        for (const e of level.spawns.enemies) {
          const d = Math.hypot(e.pos.x - c.pos.x, e.pos.z - c.pos.z), sees = d < 30 && physics.lineOfSight({ x: e.pos.x, y: e.pos.y + 1.55, z: e.pos.z }, chest);
          if (d < 34) near.push(`${name}: ${e.id} ${d.toFixed(1)} m${sees ? ', SEES IT' : ''}`);
          expect(d, `${name}, ${e.id}`).toBeGreaterThanOrEqual(16);
        }
      }
      console.log(`TREE MAZE seed ${seed}: round the caches: ${near.join('; ') || 'nobody within 34 m'}`);
      expect(near.filter((q) => q.includes('SEES'))).toEqual([]);
    });

    // (no slit in the wall: sakuraWall.test.ts)
    it('over both gates the wall runs on to its full height, as wide as the gate (without it 2,055 of 12,000 tries got in over the stream)', () => {
      const w = S.water, t = S.toll, m = (w.z0 + w.z1) / 2, n = (t.x0 + t.x1) / 2, king = level.solids.filter((s) => s.tag === 'king-wall' && s.slideTop === true && s.climbable === false);
      const whole = (x0: number, x1: number, z0: number, z1: number, from: number) => king.some(({ box: b }) => b.min.x <= x0 + 1e-6 && b.max.x >= x1 - 1e-6 && b.min.z <= z0 + 1e-6 && b.max.z >= z1 - 1e-6 && b.min.y <= from + 1e-6 && b.max.y >= 15.2 - 1e-6);
      expect(whole(w.wall[0], w.wall[1], m - 0.5, m + 0.5, w.top), 'over the stream').toBe(true);
      expect(whole(n - 0.5, n + 0.5, t.wall[0], t.wall[1], t.top), 'over the toll gate').toBe(true);
    });

    it('its top keeps the rule: 8.2 m over every place to stand in front of it (3 m less from beyond 26 m), nobody can rest on it, and no tree or rock is beside it', () => {
      const pieces = level.solids.filter((s) => s.tag === 'king-wall');
      expect(pieces.length).toBeGreaterThan(18);
      for (const s of pieces) {
        expect(s.slideTop && s.climbable === false, `${s.id}`).toBe(true);
        expect(Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z)).toBeLessThanOrEqual(1.5 + 1e-6);
      }
      // (in front of it: the maze's side, up to the hillsides too steep to stand on; loose rocks and all)
      const front = (x: number, z: number) => (z < -84 ? x > (z < -170.2 ? 14 : z < -157.2 ? 38.3 : z < -104 ? 32.8 : 28.8) : x > 24.8);
      const low: string[] = [];
      let worst = Infinity;
      for (const { key, run: [a, b, c, d], top } of W.runs) {
        const away = (x: number, z: number) => { const dx = c - a, dz = d - b, t = Math.max(0, Math.min(1, ((x - a) * dx + (z - b) * dz) / (dx * dx + dz * dz))); return Math.hypot(x - a - dx * t, z - b - dz * t); };
        const over = (y: number, m: number, what: string) => { const left = top - y - W.over + (m > W.within ? W.farther : 0); worst = Math.min(worst, left); if (left < -0.05) low.push(`${key}: ${what} at y ${y.toFixed(1)}, ${m.toFixed(0)} m off, leaves ${(top - y).toFixed(1)} m`); };
        for (let x = 12; x < 76; x++) for (let z = -212; z < -60; z++) { const m = away(x, z); if (m > 1 && m <= W.reach && front(x, z) && slope(x, z) < 46 && h(x, z) < 14.5) over(h(x, z), m, `ground (${x}, ${z})`); }
        for (const s of level.solids) if (!s.slideTop && s.tag !== 'trunk' && s.tag !== 'king-wall' && !s.tag?.startsWith('sakura-')) {
          const [x, z] = [(s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2], m = away(x, z) - Math.max(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z) / 2;
          if (s.tag === 'camp-watch-roof' && key === W.roofShort.key) continue; // (by name: the row on the tower's roof)
          if (m <= W.reach && front(x, z) && z < -60 && z > -212 && s.box.max.y < 22) over(s.box.max.y, m, `${s.tag} ${s.id} (${x.toFixed(0)}, ${z.toFixed(0)})`);
        }
      }
      // (what the rule leaves out as too high to stand on in play: ground from 14.5 m up, tops from 22 m up. It may only be left out while nobody gets there: by hops of up to 9.5 m up and 12 m across,
      // more than he has, from the maze's floor)
      const spots: { x: number; y: number; z: number; high: boolean }[] = [];
      for (let x = 12; x < 76; x++) for (let z = -212; z < -60; z++) if (front(x, z) && slope(x, z) < 46) spots.push({ x, y: h(x, z), z, high: h(x, z) >= 14.5 });
      for (const s of level.solids) if (!s.slideTop && s.tag !== 'trunk' && s.tag !== 'king-wall' && !s.tag?.startsWith('sakura-')) { const [x, z] = [(s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2]; if (front(x, z) && x < 76 && z < -60 && z > -212) spots.push({ x, y: s.box.max.y, z, high: s.box.max.y >= 22 }); }
      const got = new Set(spots.filter((q) => !q.high)), queue = [...got], left = new Set(spots.filter((q) => q.high));
      for (let q = queue.pop(); q; q = queue.pop()) for (const t of left) if (t.y - q.y <= 9.5 && Math.hypot(t.x - q.x, t.z - q.z) <= 12) { left.delete(t); got.add(t); queue.push(t); }
      const reached = spots.filter((q) => q.high && got.has(q)), high = spots.filter((q) => q.high);
      console.log(`TREE MAZE seed ${seed}: left out of the wall's rule as too high: ${high.length} places, by generous hops ${reached.length} of them within reach${reached.length ? `, the lowest ${reached.sort((a, b) => a.y - b.y).slice(0, 5).map((q) => `(${q.x.toFixed(0)}, ${q.y.toFixed(1)}, ${q.z.toFixed(0)})`).join(' ')}` : ''}`);
      expect(reached).toEqual([]);
      console.log(`TREE MAZE seed ${seed}: the wall's top, least to spare over the rule ${worst.toFixed(2)} m${low.length ? `; TOO LOW: ${low.slice(0, 6).join(' | ')}` : ''}`);
      expect(low).toEqual([]);
      const beside = level.solids.filter((s) => (s.tag === 'trunk' || s.tag === 'rock') && s.shape === 'cylinder').filter((s) => { const [x, z] = [(s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2]; return front(x, z) && z > -205 && z < -62 && wallD(x, z) < 4; });
      expect(beside.map((s) => `${s.tag} ${s.id}`)).toEqual([]);
    }, T);

    it('on foot there is one way to the Fort shrine and the bridge: through the toll gate; and to each keeper the trail is the quick way', () => {
      // (24 m past both ends of the wall, x -6 in the south and z -58 at the cliff: a way round either end counts too)
      const map = quickMap(new Sim(level), { x0: -30, z0: -232, x1: 116, z1: -34 }), [bar] = level.barredGates![0].bar;
      const shut = (x: number, z: number) => x > bar.min.x - 0.3 && x < bar.max.x + 0.3 && z > bar.min.z - 0.3 && z < bar.max.z + 0.3;
      const trail = sakuraTrail(), shrine = S.shrines.fort, bridge = [28, -145] as const;
      for (const [name, from] of [['the ford', trail[0]], ['the heavy’s yard', [48, -178]], ['the gate', [42, -145]], ['the meadow', [44, -90]]] as [string, readonly [number, number]][])
        for (const to of [shrine, bridge]) { const w = quickWay(map, from, to, { blocked: shut }); expect(w, `from ${name} with the gate shut: ${wayText(w, 4)}`).toBeNull(); }
      expect(quickWay(map, [42, -145], bridge), 'the gate open').not.toBeNull();
      expect(quickWay(map, [42, -145], shrine), 'the gate open').not.toBeNull();
      // (the same ruler for both: along the trail and the way in to him, and anywhere but on it)
      const lines = [trail, ...Object.values(S.sides)], near = (x: number, z: number, m: number) => lines.some((l) => l.some((p, i) => { const q = l[Math.max(0, i - 1)], dx = p[0] - q[0], dz = p[1] - q[1], t = Math.max(0, Math.min(1, ((x - q[0]) * dx + (z - q[1]) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(x - q[0] - dx * t, z - q[1] - dz * t) < m; }));
      const stops: [string, readonly [number, number]][] = [['the ford', trail[0]], ['the lieutenant', S.camps.lieutenant.men[0].at], ['the hollow', S.camps.hollow.men[0].at], ['the berserker', [42, -145]]], text: string[] = [];
      for (let i = 1; i < stops.length; i++) {
        const [a, b] = [stops[i - 1][1], stops[i][1]], ends = (x: number, z: number) => Math.min(Math.hypot(x - a[0], z - a[1]), Math.hypot(x - b[0], z - b[1])) < 9;
        const by = quickWay(map, a, b, { blocked: (x, z) => !near(x, z, 2.2) && !ends(x, z) }), off = quickWay(map, a, b, { blocked: (x, z) => near(x, z, 2.2) && !ends(x, z) }), any = quickWay(map, a, b);
        text.push(`to ${stops[i][0]}: trail ${by?.secs.toFixed(1)} s, never on it ${off?.secs.toFixed(1) ?? '-'} s, anyhow ${any?.secs.toFixed(1)} s`);
        expect(by, stops[i][0]).not.toBeNull();
        expect(off === null || off.secs > by!.secs, `${stops[i][0]}: ${wayText(off)}`).toBe(true);
      }
      console.log(`TREE MAZE seed ${seed}, on foot: ${text.join(' | ')}`);
    }, T);

    it('the Fort shrine stands behind the wall: no line from the berserker’s post', () => {
      const c = level.checkpoints.find((q) => q.name === 'Fort shrine')!, him = posts().get(S.camps.berserker.ids[0])!;
      expect(physics.lineOfSight({ x: him.pos.x, y: him.pos.y + 1.55, z: him.pos.z }, { x: c.pos.x, y: c.pos.y + 1.2, z: c.pos.z })).toBe(false);
      expect(level.checkpoints.filter((q) => q.shrine && q.pos.z > -262 && q.pos.z < -100 && q.pos.x > 0).map((q) => q.name)).toEqual(['Sakura shrine', 'Fort shrine']);
    });

    it('its growth keeps the rules for ground that slows', () => {
      const r = growthReport(level);
      console.log(`SAKURA MAZE built, seed ${seed}: ${r.shares.map((s) => `${s.what}: ${Math.round(s.area)} m², ${Math.round(s.full * 100)} % at full effect, ${Math.round(s.mean * 100)} % of the slow-down`).join('; ')}`);
      expect(r.problems.filter((p) => p.startsWith('growth'))).toEqual([]);
    });

    it('is a wood: thick on both sides, every tree on its ground', () => {
      const trees = level.decor.filter((d) => ours(d.tag));
      expect(trees.length).toBeGreaterThan(270); // (292 on the first walk: "feels really good")
      for (const d of trees) expect(Math.abs(d.pos.y - h(d.pos.x, d.pos.z)), `(${d.pos.x}, ${d.pos.z})`).toBeLessThan(0.05);
    });

    // --- the watchtower camp in the hollow
    const K = S.watch, watch = (tag: string) => level.solids.filter((s) => s.tag === `camp-watch-${tag}`);
    const boxD = (b: Solid['box'], x: number, z: number) => Math.hypot(Math.max(b.min.x - x, 0, x - b.max.x), Math.max(b.min.z - z, 0, z - b.max.z));
    const middle = (b: Solid['box']) => [(b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2] as const;
    const floorOf = () => { const f = watch('floor'); expect(f).toHaveLength(1); return f[0].box; };
    /** her eye, or her chest, over the middle of the floor */
    const her = (up: number) => { const b = floorOf(), [x, z] = middle(b); return { x, y: b.max.y + up, z }; };
    /** a line with a point every `step` metres or closer */
    const fine = (line: readonly (readonly [number, number])[], step: number) => line.flatMap((p, i) => {
      const q = line[i + 1];
      if (!q) return [p];
      const n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / step));
      return Array.from({ length: n }, (_, k) => [p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n] as const);
    });

    it('the watchtower: its floor 3.5 m up, a flat roof over her, and a stair he can walk', () => {
      const f = floorOf(), steps = watch('stair').sort((a, b) => a.box.min.x - b.box.min.x), roof = watch('roof');
      let ground = -Infinity;
      for (let x = f.min.x; x <= f.max.x + 1e-6; x += 0.25) for (let z = f.min.z; z <= f.max.z + 1e-6; z += 0.25) ground = Math.max(ground, h(x, z));
      expect(f.max.y - ground, 'over the ground under it').toBeGreaterThanOrEqual(K.floor.least - 0.1);
      // (one flat slab he can stand on, over the whole floor: the user's platform)
      expect(roof).toHaveLength(1);
      const [r] = roof;
      expect(r.slideTop, 'he may land on it').toBeFalsy();
      expect(r.box.max.y - f.max.y).toBeCloseTo(K.roof.top, 2);
      expect(r.box.min.y - f.max.y, 'her headroom').toBeGreaterThanOrEqual(2 - 1e-3);
      expect([r.box.min.x, r.box.max.x, r.box.min.z, r.box.max.z].map((v) => Math.round(v * 100) / 100)).toEqual([f.min.x, f.max.x, f.min.z, f.max.z].map((v) => Math.round(v * 100) / 100));
      expect(watch('post')).toHaveLength(4);
      // (the risers: ground to first tread, tread to tread, last tread to the floor's edge)
      const foot = Math.min(...[0, 0.5, 1].map((t) => h(K.stair.x0, K.stair.z0 + (K.stair.z1 - K.stair.z0) * t)));
      const tops = [foot, ...steps.map((s) => s.box.max.y), f.max.y], risers = tops.slice(1).map((y, i) => y - tops[i]), treads = steps.map((s) => s.box.max.x - s.box.min.x);
      const pitch = (Math.atan(Math.max(...risers) / Math.min(...treads)) * 180) / Math.PI;
      console.log(`WATCH seed ${seed}: floor y ${f.max.y.toFixed(2)}, ${(f.max.y - ground).toFixed(2)} m up; ${steps.length} treads of ${Math.min(...treads).toFixed(3)} m, risers ${Math.min(...risers).toFixed(3)} to ${Math.max(...risers).toFixed(3)} m, ${pitch.toFixed(1)} degrees`);
      expect(Math.max(...risers)).toBeLessThanOrEqual(0.3 + 2e-3);
      expect(Math.min(...risers)).toBeGreaterThan(0.1);
      expect(pitch).toBeLessThanOrEqual(30.5);
      expect(steps[0].box.min.x).toBeCloseTo(K.stair.x0, 2);
      expect(steps[steps.length - 1].box.max.x, 'the stair meets the floor').toBeCloseTo(f.min.x, 2);
      steps.forEach((s, i) => { if (i) expect(s.box.min.x).toBeCloseTo(steps[i - 1].box.max.x, 2); expect(s.box.min.y, 'no gap under a tread').toBeLessThan(Math.min(h(s.box.min.x, s.box.min.z), h(s.box.max.x, s.box.max.z))); });
      const she = posts().get(2509)!;
      expect(she.pos.y).toBeCloseTo(f.max.y, 2);
      expect((she as { class?: string }).class).toBe('archer');
    });

    it('the King’s wall keeps its height over the tower’s roof: 26 m off or more, and the farther rule holds from up there', () => {
      const f = watch('roof')[0].box, text: string[] = [];
      for (const { key, run: [a, b, c, d], top } of W.runs) {
        const m = Math.min(...fine([[a, b], [c, d]], 0.25).map(([x, z]) => boxD(f, x, z)));
        expect(m, key).toBeGreaterThanOrEqual(26);
        if (m > W.reach) continue;
        const spare = top - W.over + W.farther - f.max.y;
        text.push(`${key} ${m.toFixed(1)} m off, ${spare.toFixed(2)} m to spare`);
        // (one run by name: the leaps from the roof at it are tried in sakuraTower.test.ts)
        expect(spare, key).toBeGreaterThanOrEqual(key === W.roofShort.key ? -W.roofShort.by : 0);
      }
      console.log(`WATCH seed ${seed}: the wall over the tower: ${text.join('; ') || 'no run within its reach'}`);
    });

    it('she is no part of the keepers’ fights: 26 m from every one of them, and no line to them', () => {
      const f = floorOf(), eye = her(1.55);
      for (const id of [...S.camps.lieutenant.ids, ...S.camps.berserker.ids]) {
        const p = posts().get(id)!.pos;
        expect(boxD(f, p.x, p.z), `${id}`).toBeGreaterThanOrEqual(26);
        // (crowns are no solids: over the bare trunks a line runs on for ever, and no archer looks farther than this)
        if (boxD(f, p.x, p.z) < 45) expect(physics.lineOfSight(eye, { x: p.x, y: p.y + 1.55, z: p.z }), `${id}`).toBe(false);
      }
    });

    it('from the path he sees her over the palisade, and she sees nobody on it', () => {
      const eye = her(1.55), chest = her(1), trail = sakuraTrail(), path = fine(trail, 0.5), seen = path.filter(([x, z]) => Math.hypot(x - eye.x, z - eye.z) <= 30 && physics.lineOfSight(eye, { x, y: h(x, z) + 1.45, z }));
      // (the way down to the opening: from there on he has his back to her)
      const turn = path.reduce((b, p, i) => (Math.hypot(p[0] - K.opening[0], p[1] - K.opening[1]) < Math.hypot(path[b][0] - K.opening[0], path[b][1] - K.opening[1]) ? i : b), 0);
      const from = path.slice(0, turn + 1).filter(([, z]) => z >= -92 && z <= -78), sees = from.filter(([x, z]) => physics.lineOfSight({ x, y: h(x, z) + 3.2, z }, chest));
      console.log(`WATCH seed ${seed}: she sees ${seen.length} places on the path${seen.length ? `: ${seen.slice(0, 6).map(([x, z]) => `(${x.toFixed(1)}, ${z.toFixed(1)})`).join(' ')}` : ''}; he sees her from ${sees.length} of ${from.length}`);
      expect(seen).toEqual([]);
      const metres = sees.reduce((m, p) => { const q = path[path.indexOf(p) + 1]; return m + Math.hypot(q[0] - p[0], q[1] - p[1]); }, 0);
      expect(metres).toBeGreaterThanOrEqual(6);
    });

    it('the palisade is closed but for its one opening, and keeps off the path', () => {
      const [ox, oz, r] = K.opening, half = 0.25;
      const gaps = (line: readonly (readonly [number, number])[]) => fine(line, 0.25).filter(([x, z]) => {
        const g = Math.max(...[[0, 0], [half, half], [half, -half], [-half, half], [-half, -half]].map(([a, b]) => h(x + a, z + b)));
        return [0, 0.5, 1, 1.5, 2, 2.5].some((y) => physics.isFree({ min: { x: x - half, y: g + 0.02 + y, z: z - half }, max: { x: x + half, y: g + 0.5 + y, z: z + half } }));
      });
      const line = watchLine(), open = gaps(line), text = (l: readonly (readonly [number, number])[]) => l.map(([x, z]) => `(${x.toFixed(2)}, ${z.toFixed(2)})`);
      const wide = open.length ? Math.hypot(open[open.length - 1][0] - open[0][0], open[open.length - 1][1] - open[0][1]) + 2 * half : 0;
      console.log(`WATCH seed ${seed}: palisade ${line.length} points from ${text([line[0]])} to ${text([line[line.length - 1]])}; opening ${wide.toFixed(2)} m wide`);
      expect(text(open.filter(([x, z]) => Math.hypot(x - ox, z - oz) > r + K.palisade.step + 0.3)), 'a way through').toEqual([]);
      expect(wide, 'the opening lets him in').toBeGreaterThan(1.2);
      expect(text(gaps([[K.screen[0][0] + half, K.screen[0][1]], [K.screen[1][0] - half, K.screen[1][1]]])), 'the screen').toEqual([]);
      const path = fine(sakuraTrail(), 0.1);
      for (const s of watch('palisade')) expect(Math.min(...path.map(([x, z]) => boxD(s.box, x, z))), `piece ${s.id} at ${text([middle(s.box)])}`).toBeGreaterThanOrEqual(1.9);
    });

    it('nobody rests on its palisade, carts or posts, and no trunk or plant crowds it', () => {
      const shed = ['palisade', 'cart', 'post'].flatMap(watch), all = [...shed, ...watch('roof'), ...watch('floor'), ...watch('stair')];
      expect(watch('cart')).toHaveLength(2);
      for (const s of shed) expect(s.slideTop === true && s.climbable === false, `${s.tag} ${s.id}`).toBe(true);
      const close: string[] = [];
      for (const t of level.solids) if (t.tag === 'trunk') { const [x, z] = middle(t.box), r = (t.box.max.x - t.box.min.x) / 2; for (const s of all) if (boxD(s.box, x, z) - r < 1) close.push(`trunk ${t.id} at (${x.toFixed(1)}, ${z.toFixed(1)}) by ${s.tag} ${s.id}`); }
      for (const d of level.decor) if (d.tag === 'shrub' || d.tag === 'fern' || d.kind === 'stoneLantern') for (const s of all) if (boxD(s.box, d.pos.x, d.pos.z) < K.free) close.push(`${d.tag ?? d.kind} at (${d.pos.x.toFixed(1)}, ${d.pos.z.toFixed(1)}) by ${s.tag} ${s.id}`);
      expect(close).toEqual([]);
      // (and the crowns keep off the two lines to the tower)
      const [tx, tz] = middle(floorOf());
      for (const line of K.views) for (const d of level.decor) if (ours(d.tag)) {
        const dx = tx - line[0], dz = tz - line[1], t = Math.max(0, Math.min(1, ((d.pos.x - line[0]) * dx + (d.pos.z - line[1]) * dz) / (dx * dx + dz * dz)));
        expect(Math.hypot(d.pos.x - line[0] - dx * t, d.pos.z - line[1] - dz * t), `cherry at (${d.pos.x}, ${d.pos.z})`).toBeGreaterThanOrEqual(K.view - 0.01);
      }
    });

    // --- the cave behind the watchtower: a level of its own, with its floor dug and its stones up (every row above stands without them)
    describe('the cave behind the watchtower', () => {
      /** the middle of its mouth, between the inner sides */
      const MID = (S.cave.sides[1][3] + S.cave.sides[2][1]) / 2;
      const C = S.cave, tags = ['roof', 'side', 'boulder', 'stone'] as const;
      let cave: Level, phys: PhysicsWorld;
      beforeAll(() => {
        const had = CAVE_GROUND_ON.on;
        SAKURA_MAZE_ON.on = SAKURA_GROUND_ON.on = CAVE_GROUND_ON.on = true;
        try { cave = buildJourney(seed); } finally { CAVE_GROUND_ON.on = had; }
        phys = new PhysicsWorld(cave);
      }, T);
      const g = (x: number, z: number) => phys.terrainHeight(x, z), over = (x: number, z: number, up: number) => ({ x, y: g(x, z) + up, z }), text = (x: number, z: number) => `(${x.toFixed(1)}, ${z.toFixed(1)})`;
      const stones = () => tags.flatMap((t) => cave.solids.filter((s) => s.tag === `cave-${t}`));
      const candle = () => { const d = cave.decor.filter((q) => q.tag === 'cave-candle'); expect(d).toHaveLength(1); return d[0].pos; };
      const find = () => { const f = (cave as Level & { finds?: { id: number; kind: string; pos: { x: number; y: number; z: number } }[] }).finds!.filter((q) => q.id === C.find.id); expect(f).toHaveLength(1); return f[0]; };
      const floor = () => cave.solids.find((s) => s.tag === 'camp-watch-floor')!.box;
      const way = () => cave.paths!.find((p) => p.id === 'sakura-cave-way')!.points.map((p) => [p.x, p.z] as const);
      /** what stops the line from `a` to `b`, or null */
      const stop = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => { const r = phys.raycast(a, b); return r && (r.solid ? r.solid.tag ?? r.solid.material : 'the ground'); };
      /** no solid between a step's height and his head, over this spot */
      const open = (x: number, z: number, y = g(x, z)) => !phys.querySolids({ min: { x: x - 0.005, y: y + 0.45, z: z - 0.005 }, max: { x: x + 0.005, y: y + 1.7, z: z + 0.005 } }).length;

      it('from all over the tower’s floor he sees the candle; from the path and the clearing neither it nor the find', () => {
        const f = floor(), c = candle(), item = find().pos, blind: string[] = [], seen: string[] = [];
        for (let i = 0; i < 5; i++) for (let k = 0; k < 5; k++) {
          const x = f.min.x + 0.3 + ((f.max.x - f.min.x - 0.6) * i) / 4, z = f.min.z + 0.3 + ((f.max.z - f.min.z - 0.6) * k) / 4, by = stop({ x, y: f.max.y + 1.7, z }, c);
          if (by) blind.push(`${text(x, z)}: ${by}`);
        }
        const [cx, cz, r] = S.clearings.hollow, eyes: [string, number, number][] = fine(sakuraTrail(), 0.5).filter(([x, z]) => Math.hypot(x - c.x, z - c.z) <= 40).map(([x, z]) => ['the path', x, z]);
        const onPath = eyes.length;
        for (let x = cx - r; x <= cx + r; x += 0.5) for (let z = cz - r; z <= cz + r; z += 0.5) if (Math.hypot(x - cx, z - cz) <= r && g(x, z) < g(cx, cz) + 1) eyes.push(['the clearing', x, z]); // (its floor: on some seeds the slope to the shelf comes into its edge)
        for (const [what, x, z] of eyes) {
          const eye = over(x, z, 3.2);
          if (phys.querySolids({ min: { x: x - 0.01, y: eye.y - 0.01, z: z - 0.01 }, max: { x: x + 0.01, y: eye.y + 0.01, z: z + 0.01 } }).length) continue; // (inside the tower)
          if (!stop(eye, c)) seen.push(`the candle from ${what} ${text(x, z)}`);
          if (!stop(eye, { ...item, y: item.y + 0.1 })) seen.push(`the find from ${what} ${text(x, z)}`);
        }
        console.log(`CAVE seed ${seed}: the candle from ${25 - blind.length} of 25 places on the floor${blind.length ? `, not from ${blind.join('; ')}` : ''}; from ${onPath} places on the path and ${eyes.length - onPath} in the clearing: ${seen.length ? seen.slice(0, 8).join('; ') : 'neither'}`);
        expect(onPath).toBeGreaterThan(20);
        // (one place, on seed 5: behind the tower, between it and the slope, where nobody comes by. Named and left, the Mechanics Lead)
        expect(seen.filter((q) => !(seed === 5 && q.includes('(62.2, -66.1)')))).toEqual([]);
        // (the floor's own south-east post hides it from a few places: one step aside and it is there)
        expect(blind.filter((q) => !q.endsWith('camp-watch-post')), 'hidden by something else than a post').toEqual([]);
        expect(blind.length).toBeLessThanOrEqual(6);
      }, T);

      it('the archer cannot see him at the find; from the mouth he sees her chest and her head, a step aside at most (the tower’s front post is thin)', () => {
        const she = cave.spawns.enemies.find((e) => e.id === 2509)!.pos, [x, z] = C.find.at, mouths = [-0.6, 0, 0.6].map((s) => over(70.4, MID + s, 1.6));
        // (wherever he can stand to take it, and any part of him)
        const shot: string[] = [];
        let places = 0;
        for (let a = -1; a <= 1 + 1e-6; a += 0.2) for (let b = -1; b <= 1 + 1e-6; b += 0.2) {
          const [px, pz] = [x + a, z + b], y = Math.max(...[-0.32, 0, 0.32].flatMap((c) => [-0.32, 0, 0.32].map((d) => g(px + c, pz + d))));
          if (Math.hypot(a, b) > 1 || y > g(x, z) + 0.4 || !phys.isFree({ min: { x: px - 0.35, y: y + 0.02, z: pz - 0.35 }, max: { x: px + 0.35, y: y + 1.7, z: pz + 0.35 } })) continue;
          places++;
          for (const up of [0.5, 1, 1.45, 1.65]) if (!stop({ ...she, y: she.y + 1.55 }, { x: px, y: y + up, z: pz })) shot.push(`${text(px, pz)}, ${up} m up`);
        }
        console.log(`CAVE seed ${seed}: ${places} places to stand at the find, ${shot.length} lines of hers to him${shot.length ? `: ${shot.slice(0, 6).join('; ')}` : ''}`);
        expect(places).toBeGreaterThan(5);
        expect(shot).toEqual([]);
        const clear = mouths.map((m) => [1, 1.55].map((up) => stop(m, { ...she, y: she.y + up })));
        expect(clear.filter((q) => q.every((by) => by === null)).length, JSON.stringify(clear)).toBeGreaterThanOrEqual(2);
      });

      it('nothing stands on its trail or beside it, and the cave is 2.2 m wide up to the find', () => {
        const line = fine(way(), 0.1), bad: string[] = [];
        for (let i = 1; i < line.length - 1; i++) {
          const [x, z] = line[i], a = line[i - 1], b = line[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
          if (x < S.watch.tower.x1) continue; // (from the tower's back on)
          for (let s = -0.7; s <= 0.7 + 1e-6; s += 0.1) { const p = x + ((b[1] - a[1]) * s) / l, q = z - ((b[0] - a[0]) * s) / l; if (!open(p, q)) { bad.push(`${text(p, q)}, ${Math.abs(s).toFixed(1)} m beside the trail at ${text(x, z)}`); break; } }
        }
        for (let x = 70; x < C.find.at[0]; x += 0.1) for (let s = -1.1; s <= 1.1 + 1e-6; s += 0.1) if (!open(x, MID + s)) { bad.push(`in the cave at ${text(x, MID + s)}`); break; }
        expect(bad).toEqual([]);
      });

      it('… and wherever the trail is drawn in it, a square of 2.2 m passes from the tower’s back into the cave', () => {
        const free = (x: number, z: number) => !phys.querySolids({ min: { x: x - 1.09, y: g(x, z) + 0.5, z: z - 1.09 }, max: { x: x + 1.09, y: g(x, z) + 1.7, z: z + 1.09 } }).length;
        const key = (i: number, k: number) => `${i},${k}`, queue: [number, number][] = [[650, -663]], seen = new Set([key(650, -663)]);
        expect(free(65, -66.3), 'behind the tower').toBe(true);
        let inside = false;
        while (queue.length && !inside) {
          const [i, k] = queue.shift()!;
          inside = i >= 711;
          for (const [a, b] of [[i + 1, k], [i - 1, k], [i, k + 1], [i, k - 1]]) if (a >= 630 && a <= 720 && b >= -740 && b <= -620 && !seen.has(key(a, b)) && free(a / 10, b / 10)) seen.add(key(a, b)), queue.push([a, b]);
        }
        expect(inside).toBe(true);
      }, T);

      it('the find lies on its stone, on the cave’s floor: he has room to stand before it', () => {
        const f = find(), s = cave.solids.filter((q) => q.tag === 'cave-stone'), [x, z] = C.find.at;
        const stand = x - C.find.side / 2 - 0.4, y = Math.max(...[-0.32, 0, 0.32].flatMap((a) => [-0.32, 0, 0.32].map((b) => g(stand + a, z + b))));
        console.log(`CAVE seed ${seed}: along z ${z} the ground is ${[70, 71, 72, 72.5, 73, 73.5, 74, 75].map((q) => `${g(q, z).toFixed(2)} at x ${q}`).join(', ')}; the find at y ${f.pos.y.toFixed(2)}, the roof over it from ${C.roof[2][4]}`);
        expect(s).toHaveLength(1);
        expect([f.kind, f.pos.x, f.pos.z]).toEqual(['shuriken', x, z]);
        expect(f.pos.y).toBeCloseTo(s[0].box.max.y, 6);
        expect(f.pos.y, 'under the roof').toBeLessThan(C.roof[2][4]);
        expect(phys.isFree({ min: { x: stand - 0.35, y: y + 0.02, z: z - 0.35 }, max: { x: stand + 0.35, y: y + 1.7, z: z + 0.35 } }), `a body at ${text(stand, z)}, feet at ${y.toFixed(2)}`).toBe(true);
      });

      it('no stone of it is a step up: none over 12.4, none wider than 1.5 m, and the shelf 8.5 m and more over them', () => {
        const all = stones();
        expect(all).toHaveLength(C.roof.length + C.sides.length + C.boulders.length + 1);
        const high = Math.max(...all.map((s) => s.box.max.y)), x0 = Math.min(...all.map((s) => s.box.min.x)), x1 = Math.max(...all.map((s) => s.box.max.x));
        for (const s of all) {
          expect(s.slideTop === true && s.climbable === false && s.material === 'rock', `${s.tag} ${s.id}`).toBe(true);
          expect(Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z), `${s.tag} ${s.id}`).toBeLessThanOrEqual(1.5);
        }
        let shelf = Infinity;
        for (let x = x0; x <= x1 + 1e-6; x += 0.2) shelf = Math.min(shelf, g(x, -60));
        console.log(`CAVE seed ${seed}: its highest stone ${high.toFixed(2)}, the shelf from ${shelf.toFixed(2)}`);
        expect(high).toBeLessThanOrEqual(12.4);
        expect(shelf - high).toBeGreaterThanOrEqual(8.5);
      });

      it('nothing grows on it: no trunk, plant or lantern within 1.6 m, nor within 2.5 m of the line from the tower to the candle', () => {
        const f = middle(floor()), c = candle(), line = fine(way(), 0.1), sight = fine([f, [c.x, c.z]], 0.1), all = stones(), close: string[] = [];
        const near = (what: string, x: number, z: number, r: number) => {
          const d = Math.min(...all.map((s) => boxD(s.box, x, z)), ...line.map((p) => Math.hypot(p[0] - x, p[1] - z))) - r, v = Math.min(...sight.map((p) => Math.hypot(p[0] - x, p[1] - z))) - r;
          if (d < C.free || v < C.view) close.push(`${what} at ${text(x, z)}: ${d.toFixed(1)} m, ${v.toFixed(1)} m from the line`);
        };
        for (const s of cave.solids) if (s.tag === 'trunk' || (s.tag === 'rock' && s.shape === 'cylinder')) near(`${s.tag} ${s.id}`, ...middle(s.box), (s.box.max.x - s.box.min.x) / 2);
        for (const d of cave.decor) if (['grass', 'reeds', 'bamboo', 'blossom', 'pine', 'maple', 'stoneLantern'].includes(d.kind)) near(d.tag ?? d.kind, d.pos.x, d.pos.z, 0);
        expect(close).toEqual([]);
        // (the growth that slows: none on all this ground, and its rules hold with the cave in it)
        const slow = [...line, ...sight, ...all.map((s) => middle(s.box))].filter(([x, z]) => cave.growths!.some((q) => growthDepth(cave, q, x, z) > 0));
        expect(slow.map(([x, z]) => text(x, z))).toEqual([]);
        expect(growthReport(cave).problems.filter((p) => p.startsWith('growth'))).toEqual([]);
      }, T);
    });
  });
