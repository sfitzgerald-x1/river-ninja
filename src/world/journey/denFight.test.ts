// THE FIGHT IN THE DEN (denFight.ts) on the finished journey, built with it off and on: off, the level has no trace of it; on, exactly five
// more enemies and one battle; the posts, the ground, the sight lines and the berserker's lanes are what the lead ordered; and what the
// level check says of it today is only that the classes are not ready. No fighting here yet: the rows owed are listed in denFight.ts.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type EnemySpawn, type Level } from '../../core/contract';
import { yawOf } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import type { Player } from '../../mechanics/player';
import { inp } from '../../mechanics/player/testkit';
import { battleProblems, onGround } from '../../mechanics/shared/battle';
import { buildJourney } from '../ascent/journey';
import { EMPRESS_DEN_ON } from '../empressDen';
import { STRETCH_OF } from '../stretch';
import { CAMPFIRE_GROUND_ON } from '../campfireGround';
import { CAMPFIRE_ON } from './campfire';
import { DEN, DEN_ON } from './den';
import { DEN_FIGHT, DEN_FIGHT_ON, DEN_TRIAL, denGround, denTrialFromQuery } from './denFight';
import { along, EMPRESS_WOODS } from './empressWoods';
import { HEART_WELL } from './heartWell';

const T = 1_800_000;
type P2 = readonly [number, number];
type Solid = Level['solids'][number];

// (the brief's numbers once more, by hand: a change in the constant has to be made here too. Saves use the ids and the groups)
const TREE: P2 = [62, 248], WELL: P2 = [66.5, 248], ENTRY: P2 = [52, 237];
const RONIN: P2 = [71, 248], SORCERER: P2 = [66, 237], BERSERKER: P2 = [57, 248];
const THREE: { who: string; id: number; class: string; at: P2 }[] = [
  { who: 'ronin', id: 2254, class: 'wanderer', at: RONIN },
  { who: 'sorcerer', id: 2255, class: 'sorcerer', at: SORCERER },
  { who: 'berserker', id: 2256, class: 'berserker', at: BERSERKER },
];
const REDS: { id: number; group: number; at: P2; faces: P2 }[] = [
  { id: 2257, group: 272, at: [19, 201], faces: [5, 193] },
  { id: 2258, group: 273, at: [36.5, 218], faces: [27, 211] },
];
const IDS = [...THREE, ...REDS].map((q) => q.id);

const apart = (a: P2, b: P2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const at = (p: P2) => `(${p[0].toFixed(1)}, ${p[1].toFixed(1)})`;
const name = (s: Solid) => `${s.tag ?? s.material} ${s.id}`;
const toBox = (b: Solid['box'], [x, z]: P2) => Math.hypot(Math.max(b.min.x - x, 0, x - b.max.x), Math.max(b.min.z - z, 0, z - b.max.z));
/** m in plan from a point to a solid's side (0: over, under or in it) */
const toSolid = (s: Solid, p: P2): number => {
  if (s.shape !== 'cylinder') return toBox(s.box, p);
  const r = Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z) / 2;
  return Math.max(0, apart(p, [(s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2]) - r);
};

function build(seed: number, place: boolean, fight: boolean): Level {
  const switches = [DEN_ON, DEN_FIGHT_ON, EMPRESS_DEN_ON, CAMPFIRE_ON, CAMPFIRE_GROUND_ON], was = switches.map((s) => s.on);
  // (without the campfire, the other heart battle: here the den's is the only one)
  CAMPFIRE_ON.on = CAMPFIRE_GROUND_ON.on = false;
  DEN_ON.on = place;
  DEN_FIGHT_ON.on = fight;
  // (the clearing's levelled ground comes with the den: in every state here, so that it is no difference between them)
  EMPRESS_DEN_ON.on = true;
  try { return buildJourney(seed); } finally { switches.forEach((s, i) => (s.on = was[i])); }
}
const oursIn = (l: Level) => l.spawns.enemies.filter((e) => IDS.includes(e.id) || [271, 272, 273].includes(e.groupId));

it('both switches are on as shipped', () => {
  expect([DEN_ON.on, DEN_FIGHT_ON.on]).toEqual([true, true]);
});

it('the fight switched on without the place does nothing', () => {
  const l = build(1, false, true);
  expect(oursIn(l)).toEqual([]);
  expect((l.battles ?? []).filter((b) => b.groupId === DEN_FIGHT.group)).toEqual([]);
}, T);

/** as the game has it, before any row switches it for itself */
const SHIPS_ON = DEN_FIGHT_ON.on;

for (const seed of [1, 2, 3])
  describe(`the fight in the den, seed ${seed}`, () => {
    let off: Level, on: Level, again: Level, ph: PhysicsWorld;
    const least: string[] = [];
    const note = (what: string, m: number) => { least.push(`${what} ${Number.isFinite(m) ? `${m.toFixed(2)} m` : 'none'}`); };
    const h = (x: number, z: number) => ph.terrain.height(x, z);
    const spawn = (id: number): EnemySpawn => on.spawns.enemies.find((e) => e.id === id)!;
    const denBattle = () => on.battles!.find((b) => b.groupId === DEN_FIGHT.group)!;
    const ground = () => denBattle().ground!;
    beforeAll(() => {
      off = build(seed, true, false);
      on = build(seed, true, true);
      again = build(seed, true, true);
      ph = new PhysicsWorld(on);
    }, T);
    afterAll(() => console.log(`DEN FIGHT seed ${seed}, the least distances: ${least.join('; ')}`));

    /** the steepest ground within `r` m of a point, in degrees */
    const steepest = ([x, z]: P2, r: number) => {
      let most = 0;
      for (let dx = -r; dx <= r + 1e-9; dx += 0.25) for (let dz = -r; dz <= r + 1e-9; dz += 0.25) if (Math.hypot(dx, dz) <= r + 1e-9) most = Math.max(most, ph.terrain.slopeDeg(x + dx, z + dz));
      return most;
    };
    /** the solids that stand out of the ground, or hang over it (what lies wholly under it is in nobody's way) */
    const standing = (p: P2, r: number) => on.solids.filter((s) => toSolid(s, p) < r && s.box.max.y > h(...p) + 0.05);

    // (a)
    it('a. with the place on and the fight off there is no enemy of ours and no battle', () => {
      expect(oursIn(off)).toEqual([]);
      expect((off.battles ?? []).filter((b) => b.groupId === DEN_FIGHT.group)).toEqual([]);
    });

    // (b)
    it('b. on: exactly these five more enemies, last in the list, and one battle; every other field is the same, ids and order too', () => {
      const n = off.spawns.enemies.length;
      expect(on.spawns.enemies.slice(0, n)).toEqual(off.spawns.enemies);
      const want = [...THREE.map((q) => ({ ...q, group: 271, faces: ENTRY })), ...REDS.map((q) => ({ ...q, class: 'blade' }))].map((q) => ({
        id: q.id, leg: 2, kind: 'ninja', class: q.class, groupId: q.group,
        pos: { x: q.at[0], y: Math.round(h(...q.at) * 1000) / 1000, z: q.at[1] },
        yaw: Math.atan2(q.faces[0] - q.at[0], q.faces[1] - q.at[1]),
      }));
      expect(on.spawns.enemies.slice(n)).toEqual(want);
      expect(new Set(on.spawns.enemies.map((e) => e.id)).size, 'an id used twice').toBe(n + 5);
      expect({ ...on.spawns, enemies: [] }).toEqual({ ...off.spawns, enemies: [] });
      expect((on.battles ?? []).filter((b) => b.groupId === DEN_FIGHT.group).length).toBe(1);
      const keys = new Set([...Object.keys(off), ...Object.keys(on)] as (keyof Level)[]);
      for (const k of keys) if (k !== 'spawns' && k !== 'battles') expect(on[k], `Level.${k}`).toEqual(off[k]);
      // (named in the stretch's record, as every enemy added after it)
      expect((STRETCH_OF.get(on)?.replaced ?? []).filter((q) => q.by === DEN_FIGHT.by)).toEqual(IDS.map((id) => ({ kind: 'enemy', id, by: DEN_FIGHT.by, added: true })));
    }, T);

    // (c)
    it('c. the entry: the group, who stands by, the well, and no other rule', () => {
      const { ground: boxes, well, ...rest } = denBattle();
      expect(rest).toEqual({ groupId: 271, gap: 0.4, pressing: { max: 2, within: 6 }, opening: { quiet: 1.5, alone: 5 }, standBy: [{ id: 2254, fallen: 1 }] });
      expect(Object.keys(rest).sort()).toEqual(['gap', 'groupId', 'opening', 'pressing', 'standBy']);
      expect(well).toEqual({ x: 66.5, y: Math.round(h(...WELL) * 1000) / 1000, z: 248 });
      expect(boxes).toEqual(denGround(well!.y));
    });

    it('c. the ground: 6 to 10 boxes that cover the whole circle but for the strip by the river, no corner farther than 16.5 m, no gap between two; the posts and the well 1 m inside', () => {
      const G = ground(), y = denBattle().well!.y;
      expect(G.length).toBeGreaterThanOrEqual(6);
      expect(G.length).toBeLessThanOrEqual(10);
      // (the west edge is the test's own number: x 50.75, 3.75 m inside the circle. West of it no box, east of it no gap)
      expect(Math.min(...G.map((b) => b.min.x))).toBe(50.75);
      const bare: string[] = [];
      for (let dx = -11.25; dx <= 15; dx += 0.25) for (let dz = -15; dz <= 15; dz += 0.5) if (Math.hypot(dx, dz) <= 15 && !onGround(G, TREE[0] + dx, TREE[1] + dz)) bare.push(at([TREE[0] + dx, TREE[1] + dz]));
      expect(bare, 'points of the circle on no box').toEqual([]);
      const corners = G.flatMap((b) => [b.min.x, b.max.x].flatMap((x) => [b.min.z, b.max.z].map((z) => apart([x, z], TREE))));
      note("the ground's farthest corner from the tree's middle", Math.max(...corners));
      expect(Math.max(...corners)).toBeLessThanOrEqual(16.5);
      const row = [...G].sort((a, b) => a.min.x - b.min.x);
      for (let i = 1; i < row.length; i++) expect(row[i - 1].max.x - row[i].min.x, `boxes ${i - 1} and ${i} overlap`).toBeGreaterThanOrEqual(0.1 - 1e-6);
      for (const b of G) {
        expect(b.min.y).toBeCloseTo(y - 5, 3);
        expect(b.max.y).toBeCloseTo(y + 30, 3);
      }
      for (const [who, p] of [...THREE.map((q) => [q.who, q.at] as const), ['well', WELL] as const])
        for (let k = 0; k < 16; k++) expect(onGround(G, p[0] + Math.sin((k * Math.PI) / 8), p[1] + Math.cos((k * Math.PI) / 8)), `1 m from the ${who}, ${k * 22.5}°`).toBe(true);
      // (the lead: at least 6 m from the berserker to every edge, so that no single knockback puts him over it)
      for (let k = 0; k < 72; k++) for (let r = 0.25; r <= 6; r += 0.25) expect(onGround(G, BERSERKER[0] + r * Math.sin((k * Math.PI) / 36), BERSERKER[1] + r * Math.cos((k * Math.PI) / 36)), `${r} m from the berserker, ${k * 5}°`).toBe(true);
    });

    it('c. no other enemy of the level has his post, a watch point or his patrol on the ground', () => {
      const bad: string[] = [];
      for (const e of on.spawns.enemies) {
        if (e.groupId === 271) continue;
        for (const [what, ps] of [['post', [e.pos]], ['watch', e.watch ?? []]] as const) for (const p of ps) if (onGround(ground(), p.x, p.z)) bad.push(`${e.id} ${what} ${at([p.x, p.z])}`);
        // (the whole way he walks, not its corners only)
        const way = e.patrol ?? [];
        way.forEach((a, i) => {
          const b = way[(i + 1) % way.length], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.25));
          for (let k = 0; k <= n; k++) {
            const p: P2 = [a.x + ((b.x - a.x) * k) / n, a.z + ((b.z - a.z) * k) / n];
            if (onGround(ground(), ...p)) { bad.push(`${e.id} patrol leg ${i} ${at(p)}`); break; }
          }
        });
      }
      expect(bad).toEqual([]);
    });

    // (d)
    it('d. each of the three stands on open level ground; the ronin has 3 m of clear floor round him except toward the well', () => {
      for (const { who, id, at: p } of THREE) {
        expect(spawn(id).pos.y, `${who}: on the ground`).toBeCloseTo(h(...p), 2);
        expect(steepest(p, 1.5), `${who}: the steepest ground within 1.5 m`).toBeLessThan(10);
        expect(ph.waterAt(...p), `${who}: dry`).toBeNull();
        expect(on.solids.filter((s) => toSolid(s, p) === 0).map(name), `${who}: solids over or under him`).toEqual([]);
        expect(standing(p, 1.4).map(name), `${who}: solids within 1.4 m`).toEqual([]);
        note(`${who} to a solid`, Math.min(...standing(p, 30).map((s) => toSolid(s, p))));
      }
      expect(standing(RONIN, 3).filter((s) => !s.tag?.startsWith(HEART_WELL.tag)).map(name), 'within 3 m of the ronin').toEqual([]);
      expect(steepest(RONIN, 3), 'the steepest ground within 3 m of the ronin').toBeLessThan(10);
    });

    // (e)
    it("e. coming in, he sees all three and the well's roof", () => {
      expect(EMPRESS_WOODS.trail.line[EMPRESS_WOODS.trail.line.length - 1]).toEqual(ENTRY);
      const eye = { x: ENTRY[0], y: h(...ENTRY) + 1.6, z: ENTRY[1] };
      const hidden: string[] = [];
      for (const { who, id, at: [x, z] } of THREE) {
        // (the sorcerer hovers: DEN_FIGHT.hover)
        const chest = { x, y: spawn(id).pos.y + (who === 'sorcerer' ? DEN_FIGHT.hover : 1.2), z };
        const hit = ph.raycast(eye, chest);
        if (hit) hidden.push(`the ${who}: behind ${hit.solid ? name(hit.solid) : 'the ground'} at ${at([hit.point.x, hit.point.z])}`);
      }
      // (the first thing on the line to the roof's middle is the roof itself)
      const roof = ph.raycast(eye, { x: WELL[0], y: h(...WELL) + (HEART_WELL.roof.y0 + HEART_WELL.roof.y1) / 2, z: WELL[1] });
      if (roof?.solid?.tag !== HEART_WELL.roofTag) hidden.push(`the well's roof: behind ${roof?.solid ? name(roof.solid) : 'the ground'}`);
      expect(hidden).toEqual([]);
    });

    // (f)
    it("f. the berserker's rush: from his post to twenty places on the player's side the line keeps 1.5 m from the trunk, the well and the ronin", () => {
      // (THE PLAYER'S SIDE: the quarter of the clearing he comes in by, 45° to each side of the line from the tree to the trail's end, from 5 m
      // off the tree's middle out to the free ring's edge. Behind the trunk, as seen from the berserker, no straight line can be free)
      const way = Math.atan2(ENTRY[0] - TREE[0], ENTRY[1] - TREE[1]);
      const places: P2[] = [5, 7.5, 10, 12.5].flatMap((r) => [-2, -1, 0, 1, 2].map((k): P2 => [TREE[0] + r * Math.sin(way + (k * Math.PI) / 8), TREE[1] + r * Math.cos(way + (k * Math.PI) / 8)]));
      expect(places.length).toBe(20);
      const things: { what: string; at: P2; r: number }[] = [{ what: 'trunk', at: TREE, r: DEN.tree.r }, { what: 'well', at: WELL, r: HEART_WELL.roof.r }, { what: 'ronin', at: RONIN, r: 0 }];
      const bad: string[] = [];
      for (const p of places) if (standing(p, 0.42).length) bad.push(`${at(p)} is no free floor: ${standing(p, 0.42).map(name).join(', ')}`);
      for (const { what, at: q, r } of things) {
        const off = places.map((p) => along([BERSERKER, p], ...q) - r);
        note(`the rush to the ${what}`, Math.min(...off));
        off.forEach((m, i) => { if (m < 1.5) bad.push(`to ${at(places[i])}: ${m.toFixed(2)} m from the ${what}`); });
      }
      expect(bad).toEqual([]);
    });

    // (g)
    it('g. the two reds stand on level ground by the trail, off the ground of the battle, 24 m apart', () => {
      for (const { id, at: p } of REDS) {
        const off = along(EMPRESS_WOODS.trail.line, ...p);
        note(`${id} to the trail`, off);
        expect(off, `${id}: to the trail's line`).toBeLessThanOrEqual(6);
        expect(steepest(p, 1.5), `${id}: the steepest ground within 1.5 m`).toBeLessThan(10);
        expect(onGround(ground(), ...p), `${id}: on the battle's ground`).toBe(false);
      }
      const two = apart(REDS[0].at, REDS[1].at);
      note('the two reds from each other', two);
      expect(two).toBeGreaterThanOrEqual(24);
    });

    // (nobody within earshot of the den: the captain. Measured to the clearing, whose circle the ground's boxes overreach by up to 1.43 m)
    it('g. each red is 24 m or more from the clearing, so from everybody in it', () => {
      const off = REDS.map(({ id, at: p }) => ({ id, m: apart(p, TREE) - DEN_FIGHT.circle.r }));
      for (const { id, m } of off) note(`${id} to the clearing`, m);
      expect(off.filter((q) => q.m < 24).map((q) => `${q.id}: ${q.m.toFixed(2)} m`)).toEqual([]);
      for (const { id, at: p } of REDS) expect(standing(p, 1.4).map(name), `${id}: solids within 1.4 m`).toEqual([]);
    });

    it('g. neither red has a clear line to a checkpoint within 36 m', () => {
      const seen: string[] = [];
      for (const { id, at: p } of REDS) {
        const eye = { x: p[0], y: spawn(id).pos.y + 1.55, z: p[1] };
        note(`${id} to a checkpoint`, Math.min(...on.checkpoints.map((c) => apart(p, [c.pos.x, c.pos.z]))));
        for (const c of on.checkpoints) if (apart(p, [c.pos.x, c.pos.z]) <= 36 && ph.lineOfSight(eye, { x: c.pos.x, y: c.pos.y + 1.2, z: c.pos.z })) seen.push(`${id} sees checkpoint ${c.id} (${c.name ?? ''}) ${at([c.pos.x, c.pos.z])}`);
      }
      expect(seen).toEqual([]);
    });

    // (the lead, since the two moved: only they are in the sim, real ones; the three's classes are not ready)
    it('g. walking the trail he sees each red before that red notices him, running and sprinting', () => {
      const line = EMPRESS_WOODS.trail.line, bad: string[] = [];
      for (const sprint of [false, true]) for (const red of REDS) {
        const L: Level = structuredClone({ ...on, battles: undefined });
        L.spawns.enemies = L.spawns.enemies.filter((e) => e.id === red.id);
        const sim = new Sim(L, { activation: true });
        L.spawns.player = { x: line[0][0], y: h(...line[0]), z: line[0][1] };
        const player = components.createPlayer(sim, L) as unknown as Player;
        components.spawnSome(sim, L, L.spawns.enemies);
        const how = `${red.id}, ${sprint ? 'sprinting' : 'running'}`;
        let saw: { t: number; m: number } | undefined, noticed: { t: number; m: number; level: string } | undefined, yaw = 0;
        const foe = () => sim.actors.find((q) => q.id === red.id)!;
        const far = () => apart([player.pos.x, player.pos.z], [foe().pos.x, foe().pos.z]);
        sim.events.on('awareness', (e) => { if (!noticed && e.enemyId === red.id && e.level !== 'unaware') noticed = { t: sim.time, m: far(), level: e.level }; });
        for (const to of line.slice(1)) {
          for (let n = 0; n < 1200 && !noticed && apart([player.pos.x, player.pos.z], to) > 1.2; n++) {
            yaw = yawOf({ x: to[0] - player.pos.x, y: 0, z: to[1] - player.pos.z });
            const i = inp({ yaw, down: ['forward', ...(sprint ? ['sprint' as const] : [])] }), p = player.pos;
            i.cameraPos = { x: p.x - 5 * Math.sin(yaw), y: p.y + 2.2, z: p.z - 5 * Math.cos(yaw) };
            sim.step(i, FIXED_DT);
            // (seen: a clear line from his eyes to the red's chest, and the red within 40 degrees of where he looks: well inside the picture)
            const f = foe().pos, turn = Math.abs(Math.atan2(Math.sin(yawOf({ x: f.x - p.x, y: 0, z: f.z - p.z }) - yaw), Math.cos(yawOf({ x: f.x - p.x, y: 0, z: f.z - p.z }) - yaw)));
            if (!saw && turn < (40 * Math.PI) / 180 && sim.physics.lineOfSight({ x: p.x, y: p.y + 1.6, z: p.z }, { x: f.x, y: f.y + 1.2, z: f.z })) saw = { t: sim.time, m: far() };
          }
          if (noticed) break;
        }
        console.log(`DEN FIGHT seed ${seed} the trail, ${how}: he sees him ${saw ? `${saw.m.toFixed(1)} m off at ${saw.t.toFixed(1)} s` : 'never'}; noticed ${noticed ? `${noticed.m.toFixed(1)} m off at ${noticed.t.toFixed(1)} s (${noticed.level})` : 'never'}`);
        if (!saw || (noticed && noticed.t <= saw.t)) bad.push(how);
        // (a walk that got stuck proves nothing)
        else if (!noticed && apart([player.pos.x, player.pos.z], line[line.length - 1]) > 1.5) bad.push(`${how}: stuck at ${at([player.pos.x, player.pos.z])}`);
      }
      expect(bad).toEqual([]);
    }, T);

    // (h) While the fight is off, a class of the three may still lack its part in battles (`BATTLE_READY`): each one that lands on main takes its own
    // sentence away, and this row stays green. Once the fight ships switched on, none may lack it; the rows owed about the fighting: denFight.ts
    it('h. the level check finds nothing but which classes of the three have no part in battles yet; none of them once the fight ships switched on', () => {
      const found = battleProblems(on);
      const missing = THREE.map((q) => `Battle 271: ${q.id} (${q.class}) is of a class that has no part of its own in battles yet.`).filter((q) => found.includes(q));
      console.log(`DEN FIGHT seed ${seed}: without a part in battles: ${missing.length ? missing.map((q) => q.match(/\((\w+)\)/)![1]).join(', ') : 'none, the three are ready'}`);
      expect(found).toEqual(missing);
      if (SHIPS_ON) expect(missing, 'the fight ships switched on').toEqual([]);
    });

    // (i)
    it('i. a second build in the same process gives the same enemies and the same battle, and shares nothing with the first', () => {
      expect(again.spawns.enemies).toEqual(on.spawns.enemies);
      expect(again.battles).toEqual(on.battles);
      const objects = (o: unknown, into = new Set<object>()): Set<object> => {
        if (o && typeof o === 'object' && !into.has(o)) { into.add(o); Object.values(o).forEach((v) => objects(v, into)); }
        return into;
      };
      const mine = (l: Level) => objects([...oursIn(l), ...l.battles!]);
      const [first, second, own] = [mine(on), mine(again), objects([DEN_FIGHT, DEN, EMPRESS_WOODS])];
      expect([...first].filter((o) => second.has(o) || own.has(o))).toEqual([]);
    });

    // (j) Trial switch (Captain 0c5ef388): default 'today' is byte-for-byte identical to today's den; 'a' adds lull 1.0; 'b' adds lull 1.0 + lanes.far [caster]
    it('j. trial switch: default is byte-for-byte today; a sets lull 1.0; b adds lanes.far [sorcerer]; standBy untouched', () => {
      const base = on.battles!.find((b) => b.groupId === DEN_FIGHT.group)!;
      expect(DEN_TRIAL.mode).toBe('today');
      expect('lull' in base).toBe(false);
      expect('lanes' in base).toBe(false);
      expect(denTrialFromQuery('')).toBe('today');
      expect(denTrialFromQuery('?den=today')).toBe('today');
      expect(denTrialFromQuery('?den=a')).toBe('a');
      expect(denTrialFromQuery('?den=b')).toBe('b');
      expect(denTrialFromQuery('?den=other')).toBe('today');
      const was = DEN_TRIAL.mode;
      try {
        DEN_TRIAL.mode = 'today';
        const todayB = buildJourney(seed).battles!.find((b) => b.groupId === DEN_FIGHT.group)!;
        expect(JSON.stringify(todayB)).toBe(JSON.stringify(base));
        DEN_TRIAL.mode = 'a';
        const aB = buildJourney(seed).battles!.find((b) => b.groupId === DEN_FIGHT.group)!;
        expect(aB.lull).toBe(1.0);
        expect('lanes' in aB).toBe(false);
        expect(aB.standBy).toEqual(base.standBy);
        DEN_TRIAL.mode = 'b';
        const bB = buildJourney(seed).battles!.find((b) => b.groupId === DEN_FIGHT.group)!;
        expect(bB.lull).toBe(1.0);
        expect(bB.lanes).toEqual({ far: [DEN_FIGHT.sorcerer.id] });
        expect(bB.standBy).toEqual(base.standBy);
      } finally {
        DEN_TRIAL.mode = was;
      }
    }, T);
  });
