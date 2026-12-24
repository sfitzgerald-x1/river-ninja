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
import { growthReport } from '../growthRules';
import { longForm } from './mode';
import { quickMap, quickWay, wayText } from './quickWay.testkit';
import { SAKURA_GROUND_ON } from '../sakuraGround';
import { SAKURA_HIDDEN_ON } from './sakuraHidden';
import { KING_WALL as W, SAKURA_MAZE as S, SAKURA_MAZE_ON, SAKURA_STEPS_ON, sakuraTrail, wallD, watchLine } from './sakuraMaze';

/** NOT PROVEN, AND KNOWN TO FAIL, on these grounds (all twelve were run on 23 December). Every player gets ground 1, and the others only by `?seed=`, so the captain lets them wait
 *  until after the maze is on main (1fad39a8). A ground leaves its list when its row holds there */
const OPEN = {
  /** he sees the archer from 0 to 2 of 43 places on the path, and the bar is 6 m of it. She sees nobody on any ground */
  archer: [2, 3, 8, 10, 12],
  /** by the lieutenant's camp one solid (1452) gives a foothold with a clear throw at him and his men */
  perch: [3],
  /** over a bank at y 12.4, round (68, -87) and 40 m off, the meadow's piece of the King's wall leaves 5.1 m, a hand's breadth less than its rule (8.2, and 3 less from beyond 26 m) */
  wallTop: [12],
} as const;
const holds = (row: keyof typeof OPEN, seed: number) => !(OPEN[row] as readonly number[]).includes(seed);

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 5];
const T = 300_000;
const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
/** the second flight to the tower's roof stands in these rows; STEPS=0: the level without it, as it is by default */
const STEPS = env.STEPS !== '0';

for (const seed of SEEDS)
  describe(`the sakura tree maze, seed ${seed}`, () => {
    // (without the hidden path, whose trees and white have rows of their own: sakuraHidden.test.ts)
    const was = [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on, SAKURA_STEPS_ON.on, SAKURA_HIDDEN_ON.on];
    let level: Level, physics: PhysicsWorld;
    const ours = (tag?: string) => tag === 'sakura-trail' || tag === 'sakura-wall';
    const posts = () => new Map(level.spawns.enemies.map((e) => [e.id, e]));
    const h = (x: number, z: number) => physics.terrainHeight(x, z);
    const slope = (x: number, z: number) => (Math.atan(Math.hypot(h(x + 1, z) - h(x - 1, z), h(x, z + 1) - h(x, z - 1)) / 2) * 180) / Math.PI;
    beforeAll(() => {
      SAKURA_MAZE_ON.on = SAKURA_GROUND_ON.on = true;
      SAKURA_STEPS_ON.on = STEPS;
      SAKURA_HIDDEN_ON.on = false;
      level = buildJourney(seed);
      physics = new PhysicsWorld(level);
    }, T);
    afterAll(() => { [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on, SAKURA_STEPS_ON.on, SAKURA_HIDDEN_ON.on] = was; });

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

    it.runIf(holds('perch', seed))('there is no perch over the lieutenant’s camp: nothing to stand on 1.6 m up with a clear throw at him or his men, and he slides off the tall rock', () => {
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

    it.runIf(holds('wallTop', seed))('its top keeps the rule: 8.2 m over every place to stand in front of it (3 m less from beyond 26 m), nobody can rest on it, and no tree or rock is beside it', () => {
      const pieces = level.solids.filter((s) => s.tag === 'king-wall');
      expect(pieces.length).toBeGreaterThan(18);
      for (const s of pieces) {
        expect(s.slideTop && s.climbable === false, `${s.id}`).toBe(true);
        expect(Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z)).toBeLessThanOrEqual(1.5 + 1e-6);
      }
      // (in front of it: the maze's side, up to the hillsides too steep to stand on; loose rocks and all)
      const front = (x: number, z: number) => (z < -84 ? x > (z < -170.2 ? 14 : z < -157.2 ? 38.3 : z < -104 ? 32.8 : 28.8) : x > 24.8);
      // (`camp-watch-run` is no place to stand: every one lies under a cap of its own plan, the row on the palisade; the cap, which he may stand on, is asked like any other top)
      const low: string[] = [];
      let worst = Infinity;
      for (const { key, run: [a, b, c, d], top } of W.runs) {
        const away = (x: number, z: number) => { const dx = c - a, dz = d - b, t = Math.max(0, Math.min(1, ((x - a) * dx + (z - b) * dz) / (dx * dx + dz * dz))); return Math.hypot(x - a - dx * t, z - b - dz * t); };
        const over = (y: number, m: number, what: string) => { const left = top - y - W.over + (m > W.within ? W.farther : 0); worst = Math.min(worst, left); if (left < -0.05) low.push(`${key}: ${what} at y ${y.toFixed(1)}, ${m.toFixed(0)} m off, leaves ${(top - y).toFixed(1)} m`); };
        for (let x = 12; x < 76; x++) for (let z = -212; z < -60; z++) { const m = away(x, z); if (m > 1 && m <= W.reach && front(x, z) && slope(x, z) < 46 && h(x, z) < 14.5) over(h(x, z), m, `ground (${x}, ${z})`); }
        for (const s of level.solids) if (!s.slideTop && s.tag !== 'camp-watch-run' && s.tag !== 'trunk' && s.tag !== 'king-wall' && !s.tag?.startsWith('sakura-')) {
          // Skip tops with no standing headroom (< 1 m clear under a covering solid, e.g. camp-watch-post top 12.10 directly under camp-watch-roof 12.11..12.31; the roof itself is checked by W.roofShort and flown at 5.64 m margin)
          if (level.solids.some((u) => u !== s && u.box.min.x <= s.box.min.x + 0.05 && u.box.max.x >= s.box.max.x - 0.05 && u.box.min.z <= s.box.min.z + 0.05 && u.box.max.z >= s.box.max.z - 0.05 && u.box.min.y >= s.box.max.y - 0.05 && u.box.min.y < s.box.max.y + 1.0)) continue;
          const [x, z] = [(s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2], m = away(x, z) - Math.max(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z) / 2;
          if ((s.tag === 'camp-watch-roof' || s.tag === 'camp-watch-steps') && key in W.roofShort) continue; // (by name: the row on the tower's roof, and the steps up to it, all lower)
          if (m <= W.reach && front(x, z) && z < -60 && z > -212 && s.box.max.y < 22) over(s.box.max.y, m, `${s.tag} ${s.id} (${x.toFixed(0)}, ${z.toFixed(0)})`);
        }
      }
      // (what the rule leaves out as too high to stand on in play: ground from 14.5 m up, tops from 22 m up. It may only be left out while nobody gets there: by hops as high as the rule itself reckons, 8.2 m, and 12 m across, more than he has,
      // from the maze's floor and the tower's roof)
      const spots: { x: number; y: number; z: number; high: boolean }[] = [];
      for (let x = 12; x < 76; x++) for (let z = -212; z < -60; z++) if (front(x, z) && slope(x, z) < 46) spots.push({ x, y: h(x, z), z, high: h(x, z) >= 14.5 });
      for (const s of level.solids) if (!s.slideTop && s.tag !== 'camp-watch-run' && s.tag !== 'trunk' && s.tag !== 'king-wall' && !s.tag?.startsWith('sakura-')) { const [x, z] = [(s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2]; if (front(x, z) && x < 76 && z < -60 && z > -212) spots.push({ x, y: s.box.max.y, z, high: s.box.max.y >= 22 }); }
      const got = new Set(spots.filter((q) => !q.high)), queue = [...got], left = new Set(spots.filter((q) => q.high));
      for (let q = queue.pop(); q; q = queue.pop()) for (const t of left) if (t.y - q.y <= W.over && Math.hypot(t.x - q.x, t.z - q.z) <= 12) { left.delete(t); got.add(t); queue.push(t); }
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
      // (the toll gate by its id: it was the first of the list only until the summer's came before it)
      const map = quickMap(new Sim(level), { x0: -30, z0: -232, x1: 116, z1: -34 }), [bar] = level.barredGates!.find((g) => g.id === S.gateId)!.bar;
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
      expect(trees.length).toBeGreaterThan(250); // (292 on the first walk: "feels really good"; some 18 fewer since the bamboo by the ford runs out before them, sakuraBlend.ts)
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
      // (the second flight, to the roof: from the stair's last tread to its landing, up its treads, and from the place to turn onto the roof, no riser over 0.3 m; all under the open sky)
      expect(watch('steps')).toHaveLength(STEPS ? K.steps.risers + 1 : 0);
      if (STEPS) {
        const up = watch('steps').map((s) => s.box).sort((a, b) => a.max.y - b.max.y || a.min.x - b.min.x), land = up[0], turn = up.slice(-2), climb = [steps[steps.length - 1].box.max.y, ...new Set(up.map((b) => b.max.y)), r.box.max.y];
        expect(Math.max(...climb.slice(1).map((y, i) => y - climb[i]))).toBeLessThanOrEqual(0.3 + 2e-3);
        expect(land.max.y).toBeCloseTo(f.max.y, 2);
        expect([land.min.z, land.max.x], 'beside the stair, up to the tower').toEqual([K.stair.z1, f.min.x]);
        expect(land.max.x - land.min.x).toBeGreaterThanOrEqual(2);
        up.slice(1, -2).forEach((b, i) => { expect(b.min.x).toBeCloseTo(up[i].max.x, 2); expect(b.max.x - b.min.x).toBeGreaterThanOrEqual(0.46 - 1e-3); });
        expect(turn[0].max.y).toBeCloseTo(turn[1].max.y, 3);
        expect(Math.max(...turn.map((b) => b.max.x)) - r.box.max.x, 'room to turn').toBeGreaterThanOrEqual(1.35);
        for (const b of up) {
          expect(b.min.y, 'solid down into the ground').toBeLessThan(Math.min(h(b.min.x, b.min.z), h(b.max.x, b.max.z), h(b.min.x, b.max.z), h(b.max.x, b.min.z)));
          const over = level.solids.filter((s) => s.box.min.y >= b.max.y - 0.01 && s.box.min.y < b.max.y + 2 && s.box.min.x < b.max.x - 1e-3 && s.box.max.x > b.min.x + 1e-3 && s.box.min.z < b.max.z - 1e-3 && s.box.max.z > b.min.z + 1e-3);
          expect(over.map((s) => `${s.tag} ${s.id}`), 'nothing over it').toEqual([]);
          // (the hillside may bury its far edge, not the line the bandits' map asks at)
          expect(h((b.min.x + b.max.x) / 2, -66), 'the ground at z -66').toBeLessThan(b.max.y - 0.3);
        }
      }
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
        // (three runs by name: the leaps from the roof at them are tried in sakuraTower.test.ts)
        expect(spare, key).toBeGreaterThanOrEqual(-(W.roofShort[key] ?? 0));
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

    it.runIf(holds('archer', seed))('from the path he sees her over the palisade, and she sees nobody on it', () => {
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
      for (const s of [...watch('palisade'), ...watch('run')]) expect(Math.min(...path.map(([x, z]) => boxD(s.box, x, z))), `piece ${s.id} at ${text([middle(s.box)])}`).toBeGreaterThanOrEqual(1.9);
    });

    it('nobody rests on its palisade or carts, its straight fence and posts are open, and no trunk or plant crowds it', () => {
      // Named exception for drawn route sakura-fence-in (src/game/sakuraFence.test.ts): cap and curved-line run keep slideTop:true; off-line run and all posts stay open.
      const lineOf0 = (s: Solid): string | undefined => (s as { runLineId?: string }).runLineId;
      const shed = ['palisade', 'cart', 'cap'].flatMap(watch).concat(watch('run').filter((r) => !!lineOf0(r))), open = watch('run').filter((r) => !lineOf0(r)).concat(watch('post')), all = [...shed, ...open, ...watch('roof'), ...watch('floor'), ...watch('stair')];
      // (the straight fence: a wall he can run along, wide enough for it, and on each piece a cap of the same plan. Both are open, the Mechanics Lead fc8808a2: he may catch the top and stand on it, but
      // the face is no climbing wall. A piece on a drawn line, `Level.runLines`, names the same one as its cap, and the level has it)
      const lineOf = (s: Solid): string | undefined => (s as { runLineId?: string }).runLineId, lines = ((level as { runLines?: { id: string }[] }).runLines ?? []).map((q) => q.id);
      const runs = watch('run'), caps = watch('cap');
      expect(runs.length).toBeGreaterThanOrEqual(8);
      for (const r of runs) {
        expect((!lineOf(r) || lines.includes(lineOf(r)!)) && Math.max(r.box.max.x - r.box.min.x, r.box.max.z - r.box.min.z) >= 1.2, `run ${r.id}`).toBe(true);
        expect(caps.some(({ box: c, ...s }) => lineOf(s as Solid) === lineOf(r) && c.min.x === r.box.min.x && c.max.x === r.box.max.x && c.min.z === r.box.min.z && c.max.z === r.box.max.z && c.min.y === r.box.max.y), `run ${r.id} has its cap`).toBe(true);
      }
      expect(watch('cart')).toHaveLength(2);
      for (const s of open) expect(!s.slideTop && s.climbable !== true, `${s.tag} ${s.id}`).toBe(true);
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
  });
