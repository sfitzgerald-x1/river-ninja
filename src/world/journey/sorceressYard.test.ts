// THE SORCERESS BEFORE THE FORTRESS GATE (sorceressYard.ts) on the finished journey, seeds 1-3: with her switch off nothing changes; with it on only
// its own changes; her entry and the gate that counts her; her two covers; the sight from the road; the ink cache; the lock; the hay; and the level
// check of `joinsWhenFallen` (joins.ts). On the level alone: the fights come with her class. One line per seed and row: SORCERESS.
import { beforeAll, describe, expect, it } from 'vitest';
import { barredGateProblems, memberIds } from '../../core/barredGates';
import { FIXED_DT, type EnemySpawn, type Level, type Solid } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { yawOf, type Box3, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { Heightfield } from '../../core/terrain';
import { createPlayer } from '../../mechanics/player';
import { buildJourney } from '../ascent/journey';
import { inShort, levelDiff } from '../featureOnly.testkit';
import { BODY } from '../metrics';
import { KIT_PHASE } from '../relief';
import { slideTopProblems } from '../slideTop';
import { STRETCH_OF } from '../stretch';
import { GATEKEEPERS, GATEKEEPERS_ON, gateLeaves, mainGate } from './gatekeepers';
import { joinsProblems } from './joins';
import { SORCERESS, SORCERESS_ON } from './sorceressYard';
import { STABLES } from './stables';
import { YARD_GROVE_OF } from './yardGrove';

const T = 1_800_000;
const G = GATEKEEPERS;
const S = SORCERESS;
const make = (seed: number, four: boolean, her: boolean): Level => {
  const was = [GATEKEEPERS_ON.on, SORCERESS_ON.on];
  GATEKEEPERS_ON.on = four;
  SORCERESS_ON.on = her;
  try {
    return buildJourney(seed);
  } finally {
    [GATEKEEPERS_ON.on, SORCERESS_ON.on] = was;
  }
};
/** those who stay with her */
const three = (['ronin', 'red1', 'red2'] as const).map((who) => ({ who, id: G.posts[who].id, at: G.posts[who].at }));
const TAGS: readonly string[] = S.covers.map((c) => c.tag);
const gapXZ = (a: Box3, b: Box3) => Math.hypot(Math.max(0, a.min.x - b.max.x, b.min.x - a.max.x), Math.max(0, a.min.z - b.max.z, b.min.z - a.max.z));
const toBox = (b: Box3, p: { x: number; z: number }) => Math.hypot(Math.max(0, b.min.x - p.x, p.x - b.max.x), Math.max(0, b.min.z - p.z, p.z - b.max.z));
const inXZ = (b: Box3, p: { x: number; z: number }) => p.x > b.min.x && p.x < b.max.x && p.z > b.min.z && p.z < b.max.z;
const name = (s: Solid) => `#${s.id} ${s.tag ?? s.material}`;

for (const seed of [1, 2, 3])
  describe(`the Sorceress before the gate, seed ${seed}`, () => {
    /** the switches off; the four alone; with her */
    let off: Level, four: Level, L: Level;
    let ph: PhysicsWorld;
    let hf: Heightfield;
    let her: EnemySpawn;
    let covers: Solid[];
    const constants = JSON.stringify([S, G]);
    const y = (x: number, z: number) => ph.groundHeight(x, z).y;
    const sees = (a: Vec3, b: Vec3) => ph.lineOfSight(a, b);
    const say = (row: string, text: string) => console.log(`SORCERESS seed ${seed}, ${row}: ${text}`);
    beforeAll(() => {
      off = make(seed, false, false);
      four = make(seed, true, false);
      L = make(seed, true, true);
      ph = new PhysicsWorld(L);
      hf = new Heightfield(L.terrain);
      her = L.spawns.enemies.find((e) => e.id === S.id)!;
      covers = L.solids.filter((s) => TAGS.includes(s.tag ?? ''));
    }, T);

    it('a. her switch without the four changes nothing', () => {
      const diff = inShort(levelDiff(off, make(seed, false, true)));
      say('a', `${diff.length} fields differ`);
      expect(diff).toEqual([]);
    }, T);

    it('b. with both on, against the four alone, only its own changes', () => {
      const d = levelDiff(four, L);
      say('b', inShort(d).join('; '));
      expect(Object.keys(d).sort()).toEqual(['solids', 'spawns.enemies']);
      const ids = (v: unknown[]) => (v as { id: number }[]).map((q) => q.id);
      const E = d['spawns.enemies'], B = d.solids;
      for (const f of [E, B]) expect({ changed: f.changed, other: f.other }).toEqual({ changed: [], other: undefined });
      expect([ids(E.removed), ids(E.added)]).toEqual([[G.posts.sorcerer.id], [S.id]]);
      const H = S.hay;
      expect((B.removed as Solid[]).map(({ tag, box: { min, max } }) => [tag, min.x, max.x, min.z, max.z])).toEqual([['stable-hay', H.x0, H.x1, H.z0, H.z1]]);
      expect((B.added as Solid[]).map((s) => s.tag)).toEqual(TAGS);
      // (each id is new: over every one there was, and over every one an earlier step retired)
      const listed = (l: Level) => STRETCH_OF.get(l)!.replaced ?? [];
      const last = Math.max(four.solids.reduce((m, s) => Math.max(m, s.id), 0), ...listed(four).filter((q) => q.kind === 'solid').map((q) => Number(q.id)));
      expect(ids(B.added)).toEqual([last + 1, last + 2]);
      expect(listed(L).filter((q) => q.by === 'the sorceress')).toEqual([
        { kind: 'enemy', id: G.posts.sorcerer.id, by: 'the sorceress', removed: true },
        { kind: 'solid', id: ids(B.removed)[0], by: 'the sorceress', removed: true },
        { kind: 'enemy', id: S.id, by: 'the sorceress', added: true },
        ...ids(B.added).map((id) => ({ kind: 'solid', id, by: 'the sorceress', added: true })),
      ]);
      expect(JSON.stringify([S, G]), 'the constants, after every build').toBe(constants);
    });

    it('c. her entry, and the gate counts her with the other three', () => {
      const [x, z] = S.at, [fx, fz] = G.comesIn[0];
      expect(her).toMatchObject({ leg: 4, kind: 'ninja', class: 'sorceress', groupId: G.group, joinsWhenFallen: [[2250], [2252, 2253]], joinsWithin: 4 });
      expect([her.pos.x, her.pos.z]).toEqual([x, z]);
      expect(her.yaw).toBeCloseTo(yawOf({ x: fx - x, y: 0, z: fz - z }), 9);
      const g = ph.groundHeight(x, z);
      expect(g.solid, 'on the ground').toBeNull();
      expect(Math.abs(her.pos.y - hf.height(x, z))).toBeLessThan(0.02);
      expect(hf.slopeDeg(x, z)).toBeLessThan(10);
      expect(ph.isFree({ min: { x: x - 0.5, y: g.y + 0.1, z: z - 0.5 }, max: { x: x + 0.5, y: g.y + 2, z: z + 0.5 } }), 'room to stand').toBe(true);
      const shrine = L.checkpoints.find((c) => c.shrine && c.name === STABLES.names.shrine[1])!.pos;
      const far = Math.hypot(x - shrine.x, z - shrine.z);
      expect(far).toBeGreaterThan(G.shrine.quiet);
      const ronin = L.spawns.enemies.find((e) => e.id === G.posts.ronin.id)!;
      expect(her.ground).toEqual(ronin.ground);
      expect(her.ground).not.toBe(ronin.ground);
      her.ground!.forEach((b, i) => {
        expect(b).not.toBe(ronin.ground![i]);
        expect(b.min).not.toBe(ronin.ground![i].min);
        expect(b.max).not.toBe(ronin.ground![i].max);
      });
      expect(her.ground!.some((b) => inXZ(b, her.pos)), 'on her own ground').toBe(true);
      // THE GATE
      const ids = [...three.map((q) => q.id), S.id].sort((p, q) => p - q);
      const group = L.spawns.enemies.filter((e) => e.groupId === G.group);
      expect(group.map((e) => e.id).sort((p, q) => p - q)).toEqual(ids);
      const gates = (L.barredGates ?? []).filter((q) => q.id === G.gate.id);
      expect(gates.map((q) => ({ groups: q.groups, keepers: q.keepers }))).toEqual([{ groups: [G.group], keepers: true }]);
      expect([...memberIds(L, gates[0])].sort((p, q) => p - q), 'whom it waits for').toEqual(ids);
      const { min, max } = gates[0].court;
      expect(group.filter(({ pos: p }) => !(inXZ(gates[0].court, p) && p.y > min.y && p.y < max.y)).map((e) => `#${e.id} outside the court`)).toEqual([]);
      expect(barredGateProblems(L)).toEqual([]);
      say('c', `her post at y ${her.pos.y.toFixed(2)}, ${hf.slopeDeg(x, z).toFixed(1)} degrees, ${far.toFixed(1)} m from the shrine; the court's floor band ${min.y.toFixed(1)} ... ${max.y.toFixed(1)}`);
    });

    it('d. her two covers: as designed, no slot beside them, they hide a body from her, and no top holds him', () => {
      const bad: string[] = [], notes: string[] = [];
      expect(covers.map((s) => s.tag)).toEqual(TAGS);
      const hang = { x: S.at[0], y: y(S.at[0], S.at[1]) + S.hangs, z: S.at[1] };
      const sim = new Sim({ ...L, spawns: { ...L.spawns, enemies: [] } });
      const p = createPlayer({ spawn: { x: 0, y: 100, z: 690 }, yaw: 0 });
      sim.add(p);
      for (const [i, c] of S.covers.entries()) {
        const s = covers[i], b = s.box, top = b.max.y;
        // its shape
        let low = Infinity, high = -Infinity;
        for (let x = c.x0; x <= c.x1 + 1e-9; x += 0.25) for (let z = c.z0; z <= c.z1 + 1e-9; z += 0.25) (low = Math.min(low, hf.height(x, z))), (high = Math.max(high, hf.height(x, z)));
        expect([b.min.x, b.max.x, b.min.z, b.max.z]).toEqual([c.x0, c.x1, c.z0, c.z1]);
        expect(top - high).toBeCloseTo(c.h, 6);
        expect(low - b.min.y).toBeCloseTo(0.4, 6);
        expect({ leg: s.leg, material: s.material, slideTop: s.slideTop, climbable: s.climbable }).toEqual({ leg: 4, material: c.material, slideTop: true, climbable: false });
        // no slot
        let gap = Infinity, next = '';
        for (const o of L.solids) {
          if (o === s) continue;
          const d = gapXZ(b, o.box);
          if (d < gap) (gap = d), (next = name(o));
          if (d < 1.6 - 1e-9) bad.push(`${c.tag}: ${name(o)} only ${d.toFixed(2)} m from it`);
        }
        // out of her sight: he stands close behind it on the line through its middle, she looks at his middle and at both his sides
        const mx = (c.x0 + c.x1) / 2, mz = (c.z0 + c.z1) / 2, l = Math.hypot(mx - hang.x, mz - hang.z);
        const ux = (mx - hang.x) / l, uz = (mz - hang.z) / l;
        let far = l;
        while (toBox(b, { x: hang.x + ux * far, z: hang.z + uz * far }) < BODY.player.radius + 0.15) far += 0.05;
        const [bx, bz] = [hang.x + ux * far, hang.z + uz * far], feet = y(bx, bz);
        if (ph.groundHeight(bx, bz).solid) bad.push(`${c.tag}: no open ground behind it at (${bx.toFixed(1)}, ${bz.toFixed(1)})`);
        for (let up = 0.2; up <= 1.7 + 1e-9; up += 0.1) for (const side of [-1, 0, 1]) {
          const to = { x: bx - uz * side * BODY.player.radius, y: feet + up, z: bz + ux * side * BODY.player.radius };
          const hit = ph.raycast(hang, to);
          if (hit?.solid?.id !== s.id) bad.push(`${c.tag}: she sees him behind it ${up.toFixed(1)} m up, side ${side}${hit ? ` (what stops the line is ${hit.solid ? name(hit.solid) : 'the ground'})` : ''}`);
        }
        // the real player, dropped onto it
        let n = 0, slowest = 0;
        for (let x = c.x0; x <= c.x1 + 1e-9; x += 0.25) for (let z = c.z0; z <= c.z1 + 1e-9; z += 0.25) {
          n++;
          p.respawn({ x, y: top + 1, z }, sim.context(emptyInput(), FIXED_DT));
          let t = 0;
          for (; t < 4; t += FIXED_DT) {
            sim.step(emptyInput(), FIXED_DT);
            if (p.motor.grounded && p.pos.y < top - 1 && !ph.groundHeight(p.pos.x, p.pos.z, p.pos.y + 0.1).solid) break;
          }
          slowest = Math.max(slowest, t);
          if (t >= 4) bad.push(`${c.tag}: put down at (${x}, ${z}), after 4 s at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)}), ${p.motor.mode}`);
        }
        notes.push(`${c.tag} top ${top.toFixed(2)}, ground ${low.toFixed(2)} ... ${high.toFixed(2)}, ${gap.toFixed(1)} m to ${next}; ${n} places on it, on the ground after ${slowest.toFixed(1)} s at most`);
      }
      say('d', notes.join('; '));
      expect(bad).toEqual([]);
      expect(slideTopProblems(L)).toEqual([]);
    }, T);

    it('e. coming in he sees all of them, the gate and its lock in one picture', () => {
      // (camera, marks and limits: the gatekeepers' own row)
      const O = mainGate(L);
      const leaves = gateLeaves(L, (x, z) => hf.height(x, z));
      const gy = hf.height((O.x0 + O.x1) / 2, G.gate.z0 - 1);
      const marks: [string, Vec3][] = [
        ...three.map(({ who, at: [x, z] }) => [who, { x, y: y(x, z) + 1.3, z }] as [string, Vec3]),
        ['the Sorceress', { x: S.at[0], y: y(S.at[0], S.at[1]) + S.hangs + 1.3, z: S.at[1] }],
        ['the lock', { x: (O.x0 + O.x1) / 2, y: leaves[0].min.y + G.gate.lock.up * (leaves[0].max.y - leaves[0].min.y), z: G.gate.z0 - G.gate.lock.off }],
        ['the west leaf', { x: O.x0 + 0.5, y: gy + 4, z: G.gate.z0 - 0.1 }],
        ['the east leaf', { x: O.x1 - 0.5, y: gy + 4, z: G.gate.z0 - 0.1 }],
      ];
      const bad: string[] = [], notes: string[] = [];
      for (const [x, z] of G.comesIn) {
        const mid = marks.reduce((a, [, m]) => ({ x: a.x + m.x / marks.length, z: a.z + m.z / marks.length }), { x: 0, z: 0 });
        const l = Math.hypot(mid.x - x, mid.z - z);
        const cam = { x: x - ((mid.x - x) / l) * 4, z: z - ((mid.z - z) / l) * 4 };
        const from = { x: cam.x, y: Math.max(y(cam.x, cam.z), y(x, z)) + 2.6, z: cam.z };
        for (const [who, m] of marks) {
          const hit = ph.raycast(from, m);
          if (!sees(from, m)) bad.push(`from (${x}, ${z}): ${who} is hidden by ${hit?.solid ? name(hit.solid) : 'the ground'}`);
        }
        const at = marks.map(([, m]) => (Math.atan2(m.x - from.x, m.z - from.z) * 180) / Math.PI);
        const wide = Math.max(...at) - Math.min(...at);
        notes.push(`from (${x}, ${z}) ${wide.toFixed(0)} degrees wide`);
        if (wide >= 80) bad.push(`from (${x}, ${z}): ${wide.toFixed(0)} degrees wide (the camera takes 91, the limit is 80)`);
      }
      say('e', notes.join('; '));
      expect(bad).toEqual([]);
    });

    it('f. the ink cache: in view all the way up the road, 16 m from the ronin and both reds', () => {
      const [x, z] = G.cache.at;
      const p = (L.pickups ?? []).filter((q) => Math.hypot(q.pos.x - x, q.pos.z - z) < 0.1);
      expect(p.length).toBe(1);
      expect(ph.groundHeight(x, z).solid).toBeNull();
      // LEFT OUT BY NAME: the Sorceress (11.7 m). The Lead wants it near her, something to grab in the middle of the fight
      const far = three.map(({ who, at }) => ({ who, d: Math.hypot(at[0] - x, at[1] - z) }));
      const bad = far.filter((q) => q.d <= G.cache.clear).map((q) => `${q.who} stands ${q.d.toFixed(1)} m from it`);
      const { x: rx, z0, z1 } = G.cache.seenFrom;
      for (let q = z0; q <= z1; q += 2) if (!sees({ x: rx, y: y(rx, q) + 1.6, z: q }, { x, y: p[0].pos.y + 0.8, z })) bad.push(`hidden from (${rx}, ${q})`);
      say('f', `${far.map((q) => `${q.who} ${q.d.toFixed(1)} m`).join(', ')}, the Sorceress ${Math.hypot(S.at[0] - x, S.at[1] - z).toFixed(1)} m from the cache`);
      expect(bad).toEqual([]);
    });

    it('g. the lock holds: from neither top does he get onto the wall or the rock', () => {
      // (method and limits: the gatekeepers' rows "nothing he can stand on comes within 8.2 m", "the yard leads nowhere" and "the crest stands 9.5 m";
      //  their few lines are copied here, none of them is exported)
      const bad: string[] = [];
      const h = (x: number, z: number) => hf.height(x, z);
      const highest = Math.max(...covers.map((s) => s.box.max.y));
      const wall = L.solids.filter((s) => /^(curtain|curtain-tower|g0-gatehouse|g0-gatehouse-lintel|water-gate)$/.test(s.tag ?? ''));
      const walls = wall.filter((s) => s.tag === 'curtain' || s.tag === 'curtain-tower');
      expect(walls.length).toBeGreaterThan(0);
      const wallTop = Math.min(...wall.map((s) => s.box.max.y));
      if (wallTop - highest < 8.2) bad.push(`the wall's lowest top is only ${(wallTop - highest).toFixed(2)} m over a cover`);
      /** the rock's crest: across it, at each step along the south face and then up the gorge's rim, the highest place by `height` */
      const crest = (height: (x: number, z: number) => number, along: number, across: number): Vec3[] => {
        const out: Vec3[] = [];
        for (let x = 16; x <= 56; x += along) {
          const z0 = 684 + ((x - 12) * 19) / 46;
          let best = { x, y: -Infinity, z: z0 };
          for (let z = z0 - 8; z <= z0 + 8; z += across) if (height(x, z) > best.y) best = { x, y: height(x, z), z };
          out.push(best);
        }
        for (let z = 706; z <= 744; z += along) {
          let best = { x: 46, y: -Infinity, z };
          for (let x = 46; x <= 58; x += across) if (height(x, z) > best.y) best = { x, y: height(x, z), z };
          out.push(best);
        }
        return out;
      };
      const caps = L.solids.filter((q) => q.slideTop && q.tag === 'rock-face-cap').map((q) => q.box);
      expect(caps.length).toBeGreaterThan(0);
      const over = (x: number, z: number) => Math.max(h(x, z), ...caps.filter((c) => inXZ(c, { x, z })).map((c) => c.max.y));
      const low = Math.min(...crest(over, 0.5, 0.25).map((q) => q.y));
      if (low - highest < 9.5) bad.push(`the rock's crest is only ${(low - highest).toFixed(2)} m over a cover`);
      // as places to jump off with Phase: what is left over his highest reach
      const tops = crest(h, 1, 0.5);
      const capped = (x: number, z: number) => caps.some((c) => inXZ(c, { x, z }) && c.min.y <= h(x, z) && c.max.y > h(x, z) + 0.1);
      const ledges: Vec3[] = [];
      for (let x = 10; x <= 58; x += 0.5) for (let z = 678; z <= 746; z += 0.5) if (h(x, z) > 79 && hf.slopeDeg(x, z) <= 51 && !capped(x, z) && !tops.some((q) => Math.hypot(q.x - x, q.z - z) < 1.5)) ledges.push({ x, y: h(x, z), z });
      let overWall = Infinity, overRock = Infinity;
      const reached = new Set<Vec3>();
      for (const { box: b } of covers) {
        const left = (top: number, d: number) => top - b.max.y - Math.max(0, KIT_PHASE.lip(d));
        for (const w of walls) overWall = Math.min(overWall, left(w.box.max.y, gapXZ(b, w.box)));
        for (const q of tops) overRock = Math.min(overRock, left(q.y, toBox(b, q)));
        for (const q of ledges) if (left(q.y, toBox(b, q)) < 0.8) reached.add(q);
      }
      if (overWall <= 0.8) bad.push(`a wall top lies ${overWall.toFixed(2)} m over his reach (more than 0.8)`);
      if (overRock <= 0.8) bad.push(`the rock's crest lies ${overRock.toFixed(2)} m over his reach (more than 0.8)`);
      // (a level half metre on the flank counts only if it holds the real player for three seconds)
      for (const q of reached) {
        const sim = new Sim({ ...L, spawns: { ...L.spawns, enemies: [] } });
        const p = createPlayer({ spawn: { x: q.x, y: q.y + 0.1, z: q.z }, yaw: 0, autoRespawn: false });
        sim.add(p);
        for (let k = 0; k < 180; k++) sim.step(emptyInput(), FIXED_DT);
        if (Math.hypot(p.pos.x - q.x, p.pos.z - q.z) < 1 && p.pos.y > q.y - 0.6) bad.push(`a ledge within his reach holds him: (${q.x}, ${q.y.toFixed(1)}, ${q.z})`);
      }
      say('g', `the higher top ${highest.toFixed(2)}: the wall ${(wallTop - highest).toFixed(2)} m over it, the crest ${(low - highest).toFixed(2)} m; beyond his reach with Phase the wall by ${overWall.toFixed(2)} m, the crest by ${overRock.toFixed(2)} m; ${reached.size} of ${ledges.length} level spots on the flank tried`);
      expect(bad).toEqual([]);
    }, T);

    it("h. the user's hay: two stacks and the bamboo bundles at the stables, none by the grove", () => {
      const things = L.solids.filter((s) => s.tag === 'stable-hay' || s.tag === 'stable-bamboo');
      expect(things.map((s) => s.tag).sort()).toEqual(['stable-bamboo', 'stable-hay', 'stable-hay']);
      const ids = YARD_GROVE_OF.get(L)!.ids!;
      const canes = L.decor.filter((d) => d.kind === 'bamboo' && d.id >= ids[0] && d.id <= ids[1]);
      expect(canes.length).toBeGreaterThan(0);
      const { paddock: P, yard: Y } = STABLES;
      const bad: string[] = [];
      let near = Infinity;
      for (const s of things) {
        const { min, max } = s.box;
        if (min.x < Math.min(P.x0, Y.x0) || max.x > Y.x1 || min.z < Y.z0 || max.z > Y.z1) bad.push(`${name(s)} is not at the stables`);
        for (const c of canes) {
          const d = toBox(s.box, c.pos);
          near = Math.min(near, d);
          if (d < 8) bad.push(`${name(s)}: the cane #${c.id} (${c.pos.x}, ${c.pos.z}) stands ${d.toFixed(1)} m from it`);
        }
      }
      say('h', `the nearest of ${canes.length} canes stands ${near.toFixed(1)} m off`);
      expect(bad).toEqual([]);
    });

    it('i. the level check names her for each fault in her lists, and is silent on the level as built', () => {
      expect(joinsProblems(L)).toEqual([]);
      const [ronin, red1, red2] = three.map((q) => q.id);
      const nobody = 9998;
      expect(L.spawns.enemies.some((e) => e.id === nobody)).toBe(false);
      const stranger = L.spawns.enemies.find((e) => e.groupId !== G.group)!.id;
      const broken: [string, number[][], RegExp][] = [
        ['a. an id not on the level', [[nobody], [red1, red2]], /not on this level/],
        ['b. no list', [], /is empty/],
        ['b. an empty list', [[ronin], []], /\[1\] is empty/],
        ['c. an id of another group', [[ronin], [red1, stranger]], /outside her own group/],
        ['d. her own id', [[ronin, S.id], [red1, red2]], /her own fall/],
      ];
      const bad: string[] = [];
      for (const [fault, joinsWhenFallen, says] of broken) {
        const got = joinsProblems({ ...L, spawns: { ...L.spawns, enemies: L.spawns.enemies.map((e) => (e.id === S.id ? { ...e, joinsWhenFallen } : e)) } });
        if (got.length !== 1 || !got[0].includes(`#${S.id}`) || !says.test(got[0])) bad.push(`${fault}: ${got.join(' | ') || 'no report'}`);
      }
      say('i', `${broken.length} broken levels, ${broken.length - bad.length} reported as they should`);
      expect(bad).toEqual([]);
    });
  });
