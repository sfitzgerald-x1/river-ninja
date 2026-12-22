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
import { KING_WALL as W, SAKURA_MAZE as S, SAKURA_MAZE_ON, sakuraTrail, wallD } from './sakuraMaze';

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
      for (const [name, camp] of Object.entries(S.camps)) for (const m of camp.men) expect(slope(m.at[0], m.at[1]), `${name} (${m.at})`).toBeLessThan(26);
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
        const c = level.pickups!.find((q) => Math.hypot(q.pos.x - at[0], q.pos.z - at[1]) < 0.1)!, chest = { x: c.pos.x, y: c.pos.y + 1.2, z: c.pos.z };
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
          if (m <= W.reach && front(x, z) && z < -60 && z > -212 && s.box.max.y < 22) over(s.box.max.y, m, `${s.tag} ${s.id} (${x.toFixed(0)}, ${z.toFixed(0)})`);
        }
      }
      console.log(`TREE MAZE seed ${seed}: the wall's top, least to spare over the rule ${worst.toFixed(2)} m${low.length ? `; TOO LOW: ${low.slice(0, 6).join(' | ')}` : ''}`);
      expect(low).toEqual([]);
      const beside = level.solids.filter((s) => (s.tag === 'trunk' || s.tag === 'rock') && s.shape === 'cylinder').filter((s) => { const [x, z] = [(s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2]; return front(x, z) && z > -205 && z < -62 && wallD(x, z) < 4; });
      expect(beside.map((s) => `${s.tag} ${s.id}`)).toEqual([]);
    }, T);

    it('on foot there is one way to the Fort shrine and the bridge: through the toll gate; and to each keeper the trail is the quick way', () => {
      const map = quickMap(new Sim(level), { x0: 8, z0: -232, x1: 116, z1: -62 }), [bar] = level.barredGates![0].bar;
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
  });
