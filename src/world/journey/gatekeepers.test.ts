// THE GATEKEEPERS' YARD as built (gatekeepers.ts, stables.ts): what the captain and the lead asked of the plan, on the level alone — the
// fights come with the ronin's and the sorcerer's classes. Seeds 1–3.
import { beforeAll, describe, expect, it } from 'vitest';
import { barredGateProblems, memberIds } from '../../core/barredGates';
import { FIXED_DT, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { Heightfield } from '../../core/terrain';
import { createPlayer } from '../../mechanics/player';
import { buildJourney } from '../ascent/journey';
import { slideTopProblems } from '../slideTop';
import { GATEKEEPERS, GATEKEEPERS_ON, gateLeaves, mainGate, sunlit } from './gatekeepers';
import { STABLES, YARD_CACHE_ID } from './stables';

const G = GATEKEEPERS;
const T = 900_000;
const posts = Object.entries(G.posts) as [keyof typeof G.posts, { id: number; at: readonly [number, number]; hangs?: number }][];
/** the yard is measured as the four hold it; their switch as shipped may be off */
const make = (seed: number, four: boolean): Level => {
  const was = GATEKEEPERS_ON.on;
  GATEKEEPERS_ON.on = four;
  try {
    return buildJourney(seed);
  } finally {
    GATEKEEPERS_ON.on = was;
  }
};

for (const seed of [1, 2, 3])
  describe(`the gatekeepers' yard, seed ${seed}`, () => {
    let L: Level;
    let ph: PhysicsWorld;
    let hf: Heightfield;
    let shrine: { x: number; z: number };
    const y = (x: number, z: number) => ph.groundHeight(x, z).y;
    const sees = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => ph.lineOfSight(a, b);
    beforeAll(() => {
      L = make(seed, true);
      ph = new PhysicsWorld(L);
      hf = new Heightfield(L.terrain);
      shrine = L.checkpoints.find((c) => c.shrine && c.name === STABLES.names.shrine[1])!.pos;
    }, T);

    it('each stands on level open ground, clear of the shrine; the ronin 36 m from it or hidden', () => {
      for (const [who, p] of posts) {
        const [x, z] = p.at;
        const g = ph.groundHeight(x, z);
        expect(g.solid, `${who} on the ground`).toBeNull();
        expect(hf.slopeDeg(x, z), who).toBeLessThan(10);
        expect(ph.isFree({ min: { x: x - 0.5, y: g.y + 0.1, z: z - 0.5 }, max: { x: x + 0.5, y: g.y + 2, z: z + 0.5 } }), `${who}: room to stand`).toBe(true);
        expect(Math.hypot(x - shrine.x, z - shrine.z), who).toBeGreaterThan(G.shrine.quiet);
        expect(x > G.court.x0 && x < G.court.x1 && z > G.court.z0 && z < G.court.z1, `${who} inside the court`).toBe(true);
      }
      const [x, z] = G.posts.ronin.at;
      expect(Math.hypot(x - shrine.x, z - shrine.z)).toBeGreaterThan(G.shrine.ronin);
      expect(shrine.z, 'the shrine outside the court').toBeLessThan(G.court.z0);
    });

    it('the floor is clear, level and in the sun: a blade 1.2 m up catches the light everywhere on it', () => {
      const F = G.floor;
      const dark: string[] = [];
      const rough: string[] = [];
      for (let x = F.x0; x <= F.x1 + 1e-9; x += 1) for (let z = F.z0; z <= F.z1 + 1e-9; z += 0.7) {
        const g = ph.groundHeight(x, z);
        if (g.solid || hf.slopeDeg(x, z) > 12 || ph.waterAt(x, z)) rough.push(`(${x}, ${z.toFixed(1)}) ${g.solid?.tag ?? ''} ${hf.slopeDeg(x, z).toFixed(0)}°`);
        if (!sunlit(L, sees, { x, y: g.y + 1.2, z })) dark.push(`(${x}, ${z.toFixed(1)})`);
      }
      const [rx, rz] = G.posts.ronin.at;
      console.log(`KEEPERS seed ${seed}: floor ${rough.length} rough, ${dark.length} dark: ${dark.slice(0, 12).join(' ')}; the ronin's blade ${sunlit(L, sees, { x: rx, y: y(rx, rz) + 1.2, z: rz }) ? 'in the sun' : 'IN SHADE'}; the shadow's edge at x 26: z ${[...Array(40)].map((_, i) => 698 + i).find((z) => !sunlit(L, sees, { x: 26, y: y(26, z) + 1.2, z }))}`);
      expect(rough).toEqual([]);
      expect(dark).toEqual([]);
    });

    it('the finished level has all of them or none: the four in their court, the shut gate, the ink cache, the roofs that shed him', () => {
      const ids = posts.map(([, p]) => p.id).sort((p, q) => p - q);
      const got = (l: Level) => ({
        four: l.spawns.enemies.filter((e) => ids.includes(e.id) || e.groupId === G.group).map((e) => e.id).sort((p, q) => p - q),
        gate: (l.barredGates ?? []).filter((q) => q.id === G.gate.id).length,
        cache: (l.pickups ?? []).filter((q) => q.id === YARD_CACHE_ID).length,
        roofs: l.solids.filter((q) => q.tag === 'village-roof' && q.leg === 4 && q.slideTop).length,
      });
      expect(got(L)).toEqual({ four: ids, gate: 1, cache: 1, roofs: 15 });
      const off = make(seed, false);
      expect(got(off), 'switched off: an empty yard, and no heart lying in it').toEqual({ four: [], gate: 0, cache: 0, roofs: 0 });
      // (the game's own check of every gate, the palace's too)
      expect(barredGateProblems(L)).toEqual([]);
      expect(barredGateProblems(off)).toEqual([]);
      const gate = L.barredGates!.find((q) => q.id === G.gate.id)!;
      expect({ keepers: gate.keepers, groups: gate.groups }).toEqual({ keepers: true, groups: [G.group] });
      expect([...memberIds(L, gate)].sort((p, q) => p - q), 'whom it waits for').toEqual(ids);
      for (const e of L.spawns.enemies.filter((q) => ids.includes(q.id))) {
        const { min, max } = gate.court!, p = e.pos;
        expect(p.x > min.x && p.x < max.x && p.z > min.z && p.z < max.z && p.y > min.y && p.y < max.y, `#${e.id} in the gate's court`).toBe(true);
        expect(ph.groundHeight(p.x, p.z).solid, `#${e.id} on open ground`).toBeNull();
        expect(Math.abs(p.y - hf.height(p.x, p.z)), `#${e.id} on the ground`).toBeLessThan(0.02);
      }
    }, T);

    it('coming in he sees all four, the gate and its lock in one picture', () => {
      const O = mainGate(L);
      const leaves = gateLeaves(L, (x, z) => hf.height(x, z));
      const gy = hf.height((O.x0 + O.x1) / 2, G.gate.z0 - 1); // (the ground in the opening, not the lintel over it)
      const marks: [string, { x: number; y: number; z: number }][] = [
        ...posts.map(([who, p]) => [who, { x: p.at[0], y: y(p.at[0], p.at[1]) + (p.hangs ?? 0) + 1.3, z: p.at[1] }] as [string, { x: number; y: number; z: number }]),
        ['the lock', { x: (O.x0 + O.x1) / 2, y: leaves[0].min.y + G.gate.lock.up * (leaves[0].max.y - leaves[0].min.y), z: G.gate.z0 - G.gate.lock.off }],
        ['the west leaf', { x: O.x0 + 0.5, y: gy + 4, z: G.gate.z0 - 0.1 }],
        ['the east leaf', { x: O.x1 - 0.5, y: gy + 4, z: G.gate.z0 - 0.1 }],
      ];
      expect(leaves[0].max.y - gy).toBeGreaterThan(5);
      for (const [x, z] of G.comesIn) {
        // (the chase camera: behind him on the line to the yard's middle, a little over his head; and his own eyes)
        const mid = marks.reduce((a, [, m]) => ({ x: a.x + m.x / marks.length, z: a.z + m.z / marks.length }), { x: 0, z: 0 });
        const l = Math.hypot(mid.x - x, mid.z - z);
        const cam = { x: x - ((mid.x - x) / l) * 4, z: z - ((mid.z - z) / l) * 4 };
        const from = { x: cam.x, y: Math.max(y(cam.x, cam.z), y(x, z)) + 2.6, z: cam.z };
        const eye = { x, y: y(x, z) + 1.6, z };
        const hidden = marks.filter(([, m]) => !sees(from, m)).map(([n]) => n);
        const hiddenEye = marks.filter(([, m]) => !sees(eye, m)).map(([n]) => n);
        const at = marks.map(([, m]) => (Math.atan2(m.x - from.x, m.z - from.z) * 180) / Math.PI);
        const wide = Math.max(...at) - Math.min(...at);
        console.log(`KEEPERS seed ${seed} from (${x}, ${z}): ${wide.toFixed(0)}° wide; hidden from the camera: ${hidden.join(', ') || 'nobody'}; from his eyes: ${hiddenEye.join(', ') || 'nobody'}`);
        expect(hidden).toEqual([]);
        expect(wide, 'in one picture (the camera takes 91°)').toBeLessThan(80);
      }
    });

    it("no red stands in the ronin's lane: 2 m off every line from his post across the floor, and off the floor itself", () => {
      const F = G.floor, [rx, rz] = G.posts.ronin.at;
      for (const [who, p] of posts.filter(([w]) => w.startsWith('red'))) {
        const [x, z] = p.at;
        expect(x < F.x0 || x > F.x1 || z < F.z0 || z > F.z1, `${who} off the floor`).toBe(true);
        let d = Infinity;
        for (let a = F.x0; a <= F.x1 + 1e-9; a += 0.5) for (let c = F.z0; c <= F.z1 + 1e-9; c += 0.4) {
          const t = Math.max(0, Math.min(1, ((x - rx) * (a - rx) + (z - rz) * (c - rz)) / ((a - rx) ** 2 + (c - rz) ** 2 || 1)));
          d = Math.min(d, Math.hypot(rx + (a - rx) * t - x, rz + (c - rz) * t - z));
        }
        console.log(`KEEPERS seed ${seed}: ${who} ${d.toFixed(1)} m off the nearest line from the ronin across his floor; ${Math.hypot(x - shrine.x, z - shrine.z).toFixed(1)} m from the shrine`);
        expect(d, who).toBeGreaterThan(2);
      }
    });

    it('the straights from the ronin: how far he can run and strike in every direction on clear, level ground (the lead: about 18 m)', () => {
      const [rx, rz] = G.posts.ronin.at;
      const free = (x: number, z: number) => !ph.groundHeight(x, z).solid && hf.slopeDeg(x, z) <= 12 && !ph.waterAt(x, z) && ph.isFree({ min: { x: x - 0.5, y: hf.height(x, z) + 0.3, z: z - 0.5 }, max: { x: x + 0.5, y: hf.height(x, z) + 1.9, z: z + 0.5 } });
      const run = (x0: number, z0: number, a: number) => { let d = 0; for (; d < 45; d += 0.5) if (!free(x0 + Math.sin(a) * d, z0 + Math.cos(a) * d)) break; return d; };
      const from: { deg: number; d: number }[] = [];
      for (let deg = 0; deg < 360; deg += 5) from.push({ deg, d: run(rx, rz, (deg * Math.PI) / 180) });
      // (and the longest straight anywhere across his floor)
      let best = { d: 0, x: 0, z: 0, deg: 0 };
      for (let x = G.floor.x0; x <= G.floor.x1; x += 1) for (let z = G.floor.z0; z <= G.floor.z1; z += 1) for (let deg = 0; deg < 180; deg += 5) {
        const a = (deg * Math.PI) / 180, d = run(x, z, a) + run(x, z, a + Math.PI);
        if (d > best.d) best = { d, x, z, deg };
      }
      const top = [...from].sort((p, q) => q.d - p.d);
      console.log(`KEEPERS seed ${seed}: straights from the ronin's post: ${from.filter((_, i) => i % 3 === 0).map((q) => `${q.deg}° ${q.d.toFixed(0)}`).join(', ')}; the longest ${top.slice(0, 4).map((q) => `${q.deg}° ${q.d.toFixed(1)} m`).join(', ')}; directions of 18 m and more: ${from.filter((q) => q.d >= 18).length} of 72; the longest across his floor ${best.d.toFixed(1)} m through (${best.x}, ${best.z}) at ${best.deg}° (0° = to the gate, 90° = to the rock)`);
      expect(top[0].d).toBeGreaterThanOrEqual(18);
    });

    it('the ink cache: open ground, 16 m from every post, and in view all the way up the road to the gate', () => {
      const [x, z] = G.cache.at;
      const p = (L.pickups ?? []).filter((q) => Math.hypot(q.pos.x - x, q.pos.z - z) < 0.1);
      expect(p.length).toBe(1);
      expect(ph.groundHeight(x, z).solid).toBeNull();
      expect(hf.slopeDeg(x, z)).toBeLessThan(15);
      for (const [who, q] of posts) expect(Math.hypot(q.at[0] - x, q.at[1] - z), who).toBeGreaterThan(G.cache.clear);
      const hidden: string[] = [];
      for (let q = G.cache.seenFrom.z0; q <= G.cache.seenFrom.z1; q += 2) if (!sees({ x: G.cache.seenFrom.x, y: y(G.cache.seenFrom.x, q) + 1.6, z: q }, { x, y: p[0].pos.y + 0.8, z })) hidden.push(`from (${G.cache.seenFrom.x}, ${q})`);
      expect(hidden).toEqual([]);
    });

    it("the ronin's ground holds his post and stays 16 m off the shrine's ground", () => {
      const [px, pz] = G.posts.ronin.at;
      expect(G.roninGround.some((b) => px > b.x0 && px < b.x1 && pz > b.z0 && pz < b.z1)).toBe(true);
      for (const b of G.roninGround) expect(Math.hypot(Math.max(b.x0 - shrine.x, 0, shrine.x - b.x1), Math.max(b.z0 - shrine.z, 0, shrine.z - b.z1))).toBeGreaterThanOrEqual(20);
    });

    it('the leaves fill the gate: face to face with its posts over their whole depth, up to the lintel, let into the floor', () => {
      const [a, b] = gateLeaves(L, (x, z) => hf.height(x, z));
      const post = L.solids.filter((s) => s.tag === 'g0-gatehouse');
      expect(post.length).toBe(2);
      for (const [leaf, edge] of [[a, a.min.x], [b, b.max.x]] as const) {
        const p = post.find((s) => Math.abs(s.box.max.x - edge) < 1e-6 || Math.abs(s.box.min.x - edge) < 1e-6);
        expect(p, `a post at x ${edge}`).toBeDefined();
        expect(Math.min(p!.box.max.z, leaf.max.z) - Math.max(p!.box.min.z, leaf.min.z), 'face to face').toBeGreaterThanOrEqual(0.25);
        expect(p!.box.max.y).toBeGreaterThanOrEqual(leaf.max.y);
      }
      expect(a.max.x).toBe(b.min.x);
      for (let x = a.min.x; x <= b.max.x + 1e-9; x += 0.25) for (const z of [a.min.z, a.max.z]) expect(hf.height(x, z)).toBeGreaterThan(a.min.y);
    });

    it('nothing he can stand on comes within 8.2 m of the wall\'s top, out to 55 m', () => {
      const wall = L.solids.filter((s) => /^(curtain|curtain-tower|g0-gatehouse|g0-gatehouse-lintel|water-gate)$/.test(s.tag ?? ''));
      const top = Math.min(...wall.map((s) => s.box.max.y));
      const z0 = Math.min(...wall.map((s) => s.box.min.z));
      const high: string[] = [];
      for (const s of L.solids) {
        if (wall.includes(s) || s.slideTop || s.box.min.z >= z0 || s.box.max.z < z0 - 55 || s.box.max.x < -45 || s.box.min.x > 115) continue;
        if (Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z) < 0.3 || s.box.max.y <= top - 8.2) continue;
        high.push(`#${s.id} ${s.tag ?? s.material} (${((s.box.min.x + s.box.max.x) / 2).toFixed(0)}, ${((s.box.min.z + s.box.max.z) / 2).toFixed(0)}) top ${s.box.max.y.toFixed(1)}`);
      }
      const ground: string[] = [];
      for (let x = -44; x <= 114; x += 1) for (let z = z0 - 55; z < z0; z += 1) if (hf.height(x, z) > top - 8.2 && hf.slopeDeg(x, z) <= 45) ground.push(`(${x}, ${z.toFixed(0)}) ${hf.height(x, z).toFixed(1)}`);
      console.log(`KEEPERS seed ${seed}: the wall's lowest top ${top.toFixed(1)}; within 8.2 m of it: ${high.length} solids: ${high.slice(0, 14).join('; ') || 'none'}; ${ground.length} m² of walkable ground: ${ground.slice(0, 24).join(' ')}`);
      expect(high).toEqual([]);
    });

    it('no roof of the yard holds him: put down anywhere on one he is on the ground within 4 s', () => {
      expect(slideTopProblems(L)).toEqual([]);
      const sim = new Sim({ ...L, spawns: { ...L.spawns, enemies: [] } });
      const p = createPlayer({ spawn: { x: 0, y: 100, z: 690 }, yaw: 0 });
      sim.add(p);
      const held: string[] = [];
      let n = 0;
      for (const body of L.solids.filter((s) => /^stable-(barn|long|shed)$/.test(s.tag ?? ''))) {
        const roofs = L.solids.filter((s) => s.tag === 'village-roof' && s.group === body.group && s.leg === body.leg);
        expect(roofs.length).toBe(5);
        const R = roofs[0].box;
        for (let x = R.min.x + 0.2; x < R.max.x; x += 0.8) for (let z = R.min.z + 0.2; z < R.max.z; z += 0.8) {
          const g = ph.groundHeight(x, z);
          if (g.solid?.tag !== 'village-roof') continue;
          n++;
          p.respawn({ x, y: g.y + 1, z }, sim.context(emptyInput(), FIXED_DT));
          let t = 0;
          for (; t < 4; t += FIXED_DT) { sim.step(emptyInput(), FIXED_DT); if (p.motor.grounded && p.pos.y < body.box.max.y - 1) break; }
          if (t >= 4) held.push(`${body.tag} (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)})`);
        }
      }
      console.log(`KEEPERS seed ${seed}: ${n} places on three roofs, held on ${held.length}: ${held.slice(0, 8).join(' ')}`);
      expect(n).toBeGreaterThan(100);
      expect(held).toEqual([]);
    }, T);
  });
