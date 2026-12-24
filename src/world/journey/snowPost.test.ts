import { chainOfLevel } from '../ascent/closure';
// FIRST 60 m ARCHER POST (snowPost.ts, the Snow Ascent north of Hunt 1) on its rock ledge and lookout tower: seeds 1–3.
// The tower's and the rock's solids and their ids (nothing else in the level moves but what grew there), her deck over the road, the three clear of
// every shrine, hunt ground and other group, the outpost and the road before her at 40–60 m in clear sight and arc of the 60 m bow, the quiet
// starting place, a player who walks up the ledge, climbs up behind her and kills her, and her outpost's alarm: silent kills tell her nothing, an
// open fight does.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Action, type Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { dist3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { createArcher } from '../../mechanics/archer';
import { ARCHER_AI, huntGround, inHuntGround, onGround, otherGrounds } from '../../mechanics/archer/archer';
import { ARROW, flightClear, solveShot } from '../../mechanics/archer/ballistics';
import { arena, type Arena } from '../../mechanics/archer/testkit';
import { createCombatKit } from '../../mechanics/combat';
import { createNinja } from '../../mechanics/enemies';
import { createPlayer } from '../../mechanics/player';
import { deliverHit, makeHit } from '../../mechanics/shared/damage';
import { byClass, spawnEnemies } from '../../mechanics/shared/enemy';
import { isUnstandableTop } from '../../mechanics/shared/kinematics';
import { ARCHER, NINJA } from '../../mechanics/shared/tuning';
import { buildJourney } from '../ascent/journey';
import { STRETCH_OF } from '../stretch';
import { SNOW_POST, SNOW_POST_OF, SNOW_POST_ON } from './snowPost';
import { YARD_GROVE_OF } from './yardGrove';

type P3 = { x: number; y: number; z: number };
const LONG = { ...ARROW, life: ARCHER.longBow.arrowLife };
/** her eye as the shot is solved from it, and as she looks */
const EYES = [1.35, NINJA.eyeHeight];
const HER = SNOW_POST.archer.id;
const BLADES: readonly number[] = SNOW_POST.outpost.map((o) => o.id);
const build = (seed: number, on: boolean): Level => {
  const was = SNOW_POST_ON.on;
  SNOW_POST_ON.on = on;
  try { return buildJourney(seed); } finally { SNOW_POST_ON.on = was; }
};
const inArc = (ph: PhysicsWorld, eye: P3, to: P3): boolean => {
  const shot = solveShot(eye, to, LONG);
  return ph.lineOfSight(eye, to) && shot.reachable && flightClear(ph, eye, shot.vel, shot.flight, 0.6, LONG);
};
const flat = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
const squadOf = (L: Level) => L.spawns.enemies.filter((e) => e.groupId === SNOW_POST.group);
const huntsOf = (L: Level) => (L.hunts ?? []).map(huntGround).filter((h): h is NonNullable<typeof h> => !!h);

/** He comes up behind her, sneaking: up the slabs on to the ledge without a jump, jumps on to the ladder, climbs, and strikes once he is beside her. */
function climbAndStrike(L: Level): { walkedUp: boolean; climbed: boolean; how: string[]; hurt: number } {
  const { deckTop, ledgeTop, approach } = SNOW_POST_OF.get(L)!;
  const [tx] = SNOW_POST.tower.spec.at;
  const lv: Level = { ...L, spawns: { ...L.spawns, enemies: squadOf(L) } };
  const sim = new Sim(lv);
  const kit = createCombatKit();
  const p = createPlayer({ spawn: { ...approach, y: sim.physics.groundHeight(approach.x, approach.z, ledgeTop + 1).y }, yaw: Math.PI / 2, combat: kit.combat });
  sim.add(p);
  spawnEnemies(lv, { ninja: byClass({ blade: createNinja, archer: createArcher }) }, { shuriken: kit.shuriken }, (a) => sim.add(a));
  const archer = sim.actors.find((a) => a.id === HER)!;
  const how: string[] = [];
  let hurt = 0;
  sim.events.on('hit', (h) => {
    if (h.targetId === archer.id && h.killed) how.push(h.kind);
    if (h.targetId === p.id) hurt += h.damage;
  });
  let jumpAt = -1;
  let up = -1;
  let walkedUp = false;
  for (let k = 0; k < 1500 && archer.alive(); k++) {
    const deck = p.pos.y > deckTop - 0.05;
    if (deck && up < 0) up = k;
    if (!deck && jumpAt < 0 && p.pos.x > tx - 2.8) {
      walkedUp = Math.abs(p.pos.y - ledgeTop) < 0.1;
      jumpAt = k;
    }
    const beside = deck && flat(archer.pos, p.pos) < 1.6;
    const down: Action[] = [];
    if (!beside) down.push('forward');
    if (deck || jumpAt < 0) down.push('sneak');
    if (!deck && jumpAt >= 0 && k < jumpAt + 30) down.push('jump');
    const pressed: Action[] = k === jumpAt ? ['jump'] : beside && k - up >= 18 && (k - up) % 15 === 3 ? ['attack'] : [];
    sim.step(scriptedInput(down, pressed, [], deck ? Math.atan2(archer.pos.x - p.pos.x, archer.pos.z - p.pos.z) : Math.PI / 2), FIXED_DT);
  }
  return { walkedUp, climbed: up >= 0, how, hurt };
}

/** The three as the level has them, and a player held at (x, z), the blades held on their posts. */
function outpostWith(L: Level, x: number, z: number) {
  const ph = new PhysicsWorld(L);
  const him = { x, y: ph.groundHeight(x, z, ph.terrainHeight(x, z) + 1).y, z };
  const w = arena(squadOf(L), him, { level: L, player: 'stub' });
  const posts = new Map(squadOf(L).filter((e) => BLADES.includes(e.id)).map((e) => [e.id, { ...e.pos }]));
  const run = (secs: number, each?: () => boolean | void) =>
    w.run(secs, undefined, () => {
      for (const e of w.enemies) {
        const post = posts.get(e.id);
        if (post && e.hp() > 0) Object.assign(e.pos, { x: post.x, z: post.z });
      }
      Object.assign(w.player.pos, { x, z });
      (w.player as unknown as { health: { heal(n: number): void } }).health.heal(9);
      return each?.();
    });
  return { w, him, run };
}
const alerts = (w: Arena) => w.events('awareness', (p) => p.level === 'alert');
const draws = (w: Arena) => w.events('enemyTelegraph', (p) => p.kind === 'shoot' && p.enemyId === HER);

describe('first 60 m archer post (Snow Ascent), its ledge, its tower and its outpost', () => {
  it('is on by default, and she has the 60 m bow', () => {
    expect(SNOW_POST_ON.on).toBe(true);
    expect([...ARCHER_AI.longBow]).toEqual([HER]);
  });

  for (const seed of [1, 2, 3])
    describe(`seed ${seed}`, () => {
      let made: { L: Level; off: Level } | undefined;
      /** (built once, by the first test that asks) */
      const level = () => (made ??= { L: build(seed, true), off: build(seed, false) });
      const T = { timeout: 300_000 };

      it('adds its ledge, its tower and its three; every other record keeps its id and its place', T, () => {
        const { L, off } = level();
        const { ids, deck, grove } = SNOW_POST_OF.get(L)!;
        expect(SNOW_POST_OF.get(off)).toBeUndefined();
        expect(squadOf(off)).toEqual([]);
        const mine = new Set(ids);
        const own = L.solids.filter((s) => mine.has(s.id));
        expect(own.map((s) => s.id)).toEqual(ids);
        expect(ids).toEqual(ids.map((_, i) => SNOW_POST.tower.firstId - i));
        expect(own.every((s) => s.leg === 4)).toBe(true);
        const count = (tag: string) => own.filter((s) => s.tag === tag).length;
        expect({ deck: count('lookout-deck'), ladder: count('lookout-ladder'), roof: count('lookout-roof'), posts: count('lookout-post'), rails: count('lookout-rail') }).toEqual({ deck: 1, ladder: 1, roof: 1, posts: 6, rails: 4 });
        expect(count('snow-crag-top'), 'the ledge and a slab or more before it').toBeGreaterThanOrEqual(2);
        expect(own.filter((s) => s.climbable).map((s) => s.tag)).toEqual(['lookout-ladder']);
        expect(new Set(L.solids.map((s) => s.id)).size).toBe(L.solids.length);
        expect(L.solids.filter((s) => !mine.has(s.id))).toEqual(off.solids);
        expect(L.solids.at(-1)).toEqual(off.solids.at(-1));
        expect(L.spawns.enemies.filter((e) => e.groupId !== SNOW_POST.group)).toEqual(off.spawns.enemies);
        // (what grew there goes: undergrowth, and pieces of the yard's grove; nothing else does)
        const kept = new Set(L.decor.map((d) => d.id));
        const gone = off.decor.filter((d) => !kept.has(d.id));
        const planted = new Set(grove);
        expect(gone.filter((d) => planted.has(d.id)).map((d) => d.id)).toEqual(grove);
        expect(gone.every((d) => planted.has(d.id) || d.kind === 'grass' || d.kind === 'reeds')).toBe(true);
        expect(L.decor).toEqual(off.decor.filter((d) => kept.has(d.id)));
        const G = YARD_GROVE_OF.get(L)!, was = YARD_GROVE_OF.get(off)!;
        expect(G.canes + G.under + G.rocks, "the grove's own record").toBe(was.canes + was.under + was.rocks - grove.length);
        const all = STRETCH_OF.get(L)!.replaced!;
        expect(all.filter((r) => r.kind === 'decor' && planted.has(Number(r.id))), 'no record of a piece never planted').toEqual([]);
        const listed = all.filter((r) => r.by === 'the 60 m archer post');
        expect(listed.filter((r) => r.kind === 'solid' && r.added).map((r) => r.id)).toEqual(ids);
        expect(listed.filter((r) => r.kind === 'enemy' && r.added).map((r) => r.id)).toEqual(squadOf(L).map((e) => e.id));
        expect(listed.filter((r) => r.kind === 'decor' && r.removed).map((r) => r.id)).toEqual(gone.filter((d) => !planted.has(d.id)).map((d) => d.id));
        // no cane against the rock, the tower or the ladder's foot
        const near = L.decor.filter((d) => d.kind === 'bamboo' && own.some(({ box: { min, max } }) => Math.hypot(Math.max(min.x - d.pos.x, 0, d.pos.x - max.x), Math.max(min.z - d.pos.z, 0, d.pos.z - max.z)) < 1));
        expect(near.map((d) => `#${d.id} (${d.pos.x}, ${d.pos.z})`)).toEqual([]);
        // its own ground: nothing of the level stands in it, and no foot hangs free or in water
        const before = new PhysicsWorld(off);
        for (const s of own) expect(before.querySolids(s.box), `${s.tag} ${s.id} stands free`).toEqual([]);
        for (const s of own.filter((q) => q.box.min.y < deck.min.y - 1e-6))
          for (const x of [s.box.min.x, s.box.max.x]) for (const z of [s.box.min.z, s.box.max.z]) {
            expect(before.terrainHeight(x, z), `${s.tag} ${s.id} foot`).toBeGreaterThan(s.box.min.y);
            expect(before.waterAt(x, z), `${s.tag} ${s.id} dry`).toBeFalsy();
          }
      });

      it('her deck stands 5 m and more over the road at the outpost', T, () => {
        const { L } = level();
        const ph = new PhysicsWorld(L);
        const { deckTop, ledgeTop } = SNOW_POST_OF.get(L)!;
        const [x, z] = SNOW_POST.archer.at;
        const road = SNOW_POST.outpost.map(({ at }) => ph.terrainHeight(at[0], at[1]));
        console.log(`SNOW POST seed ${seed}: ground ${ph.terrainHeight(x, z).toFixed(2)}, ledge ${ledgeTop.toFixed(2)}, deck ${deckTop.toFixed(2)}, road ${road.map((y) => y.toFixed(2)).join(' / ')}`);
        for (const y of road) expect(deckTop - y).toBeGreaterThanOrEqual(5);
        expect(ledgeTop - ph.terrainHeight(x, z), 'the ledge').toBeGreaterThanOrEqual(2);
        expect(deckTop - ledgeTop, 'he walks upright under the deck').toBeGreaterThanOrEqual(2.9);
      });

      it('she stands on her deck, the blades on the ground, all far from shrines, hunts and every other group', T, () => {
        const { L } = level();
        const ph = new PhysicsWorld(L);
        const hunts = huntsOf(L);
        expect(hunts.length).toBeGreaterThan(0);
        const grounds = otherGrounds(L, SNOW_POST.group);
        const others = L.spawns.enemies.filter((e) => e.groupId !== SNOW_POST.group);
        const shrines = L.checkpoints.filter((c) => c.shrine);
        const squad = squadOf(L);
        expect(squad.map((e) => [e.id, e.class])).toEqual([[HER, 'archer'], ...BLADES.map((id) => [id, 'blade'])]);
        expect(ph.groundHeight(squad[0].pos.x, squad[0].pos.z, squad[0].pos.y + 0.15).solid?.tag).toBe('lookout-deck');
        expect(squad[0].pos.y).toBeCloseTo(SNOW_POST_OF.get(L)!.deckTop, 6);
        for (const e of squad) {
          const p = e.pos;
          expect(ph.querySolids({ min: { x: p.x - 0.33, y: p.y + 0.02, z: p.z - 0.33 }, max: { x: p.x + 0.33, y: p.y + 1.68, z: p.z + 0.33 } }), `enemy ${e.id} body free`).toEqual([]);
          const g = ph.groundHeight(p.x, p.z, p.y + 0.15);
          expect(p.y - g.y, `enemy ${e.id} grounded`).toBeLessThanOrEqual(0.2);
          expect(isUnstandableTop(g.solid), `enemy ${e.id} standable`).toBe(false);
          expect(hunts.some((h) => inHuntGround(h, p.x, p.z)), `enemy ${e.id} outside hunts`).toBe(false);
          expect(onGround(grounds, p), `enemy ${e.id} outside other groups' ground`).toBe(false);
          for (const c of shrines) expect(flat(c.pos, p), `enemy ${e.id} from ${c.name}`).toBeGreaterThanOrEqual(20);
          for (const o of others) expect(flat(o.pos, p), `enemy ${e.id} from ${o.id} (group ${o.groupId})`).toBeGreaterThanOrEqual(35);
        }
      });

      it('sees and reaches the outpost, and the road before her at 40–60 m', T, () => {
        const { L } = level();
        const ph = new PhysicsWorld(L);
        const hunts = huntsOf(L);
        const [archer, ...blades] = squadOf(L);
        const eyes = EYES.map((h) => ({ ...archer.pos, y: archer.pos.y + h }));
        for (const eye of eyes)
          for (const b of blades) {
            const target = { ...b.pos, y: b.pos.y + 1.02 };
            const d = dist3(eye, target);
            expect(d, `outpost ${b.id} distance`).toBeGreaterThanOrEqual(40);
            expect(d, `outpost ${b.id} distance`).toBeLessThanOrEqual(55);
            expect(inArc(ph, eye, target), `sight and 60 m arc to outpost ${b.id}`).toBe(true);
          }
        // THE ROAD, every metre of the paths that pass the outpost (x -4 … 20, before the rock face): the torii's posts may hide a step of it
        const road = new Map<string, boolean>();
        for (const path of L.paths ?? [])
          for (let i = 1; i < path.points.length; i++) {
            const a = path.points[i - 1], b = path.points[i], n = Math.max(1, Math.ceil(flat(a, b) * 2));
            for (let k = 0; k <= n; k++) {
              const x = a.x + ((b.x - a.x) * k) / n, z = a.z + ((b.z - a.z) * k) / n;
              if (x < -4 || x > 20 || z < 660 || z > 682) continue;
              const c = { x, y: ph.terrainHeight(x, z) + 1.02, z };
              const d = dist3(eyes[0], c);
              if (d <= 40 || d > 60) continue;
              expect(hunts.some((h) => inHuntGround(h, x, z)), `road (${x.toFixed(1)}, ${z.toFixed(1)}) outside hunts`).toBe(false);
              const key = `${Math.round(x)},${Math.round(z)}`;
              road.set(key, (road.get(key) ?? false) || inArc(ph, eyes[0], c));
            }
          }
        const open = [...road.values()].filter(Boolean).length;
        console.log(`SNOW POST seed ${seed}: ${open} of ${road.size} square metres of the road's line at 40–60 m in her arc`);
        expect(open).toBeGreaterThanOrEqual(12);
        expect(open / road.size).toBeGreaterThanOrEqual(0.8);
      });

      it('he starts out of their sight on the road, with the blades and her tower in his', T, () => {
        const { L } = level();
        const ph = new PhysicsWorld(L);
        const { x, z, yaw } = SNOW_POST.start;
        const g = ph.groundHeight(x, z, ph.terrainHeight(x, z) + 1);
        expect(isUnstandableTop(g.solid)).toBe(false);
        expect(huntsOf(L).some((h) => inHuntGround(h, x, z)), 'outside hunts').toBe(false);
        const his = { x, y: g.y + 1.55, z };
        const [archer, ...blades] = squadOf(L);
        for (const e of [archer, ...blades]) {
          expect(flat(e.pos, { x, z }), `from ${e.id}`).toBeGreaterThan(e.id === HER ? ARCHER.longBow.maxRange : NINJA.visionRange + 2);
          expect(ph.lineOfSight(his, { ...e.pos, y: e.pos.y + 1.5 }), `sees ${e.id}`).toBe(true);
          const turn = (Math.atan2(e.pos.x - x, e.pos.z - z) * 180) / Math.PI - yaw;
          expect(Math.abs(turn), `${e.id} in the picture`).toBeLessThan(35);
        }
        const { w, run } = outpostWith(L, x, z);
        run(10);
        expect(alerts(w)).toEqual([]);
      });

      it('he walks up the ledge, climbs the ladder behind her and assassinates her, unhurt', T, () => {
        expect(climbAndStrike(level().L)).toEqual({ walkedUp: true, climbed: true, how: ['assassination'], hurt: 0 });
      });

      it('both blades killed before they know of him: she stays unaware and never draws', T, () => {
        // (he stands behind them; the kills themselves are dealt, not played)
        const { w, run } = outpostWith(level().L, -4, 666);
        run(0.5);
        expect(alerts(w), 'the fixture: nobody has seen him').toEqual([]);
        for (const e of w.enemies.filter((q) => BLADES.includes(q.id))) deliverHit(w.ctx(), e, makeHit(w.player, e, { kind: 'swipe', damage: 999, knockback: 0 }));
        expect(w.enemies.filter((e) => e.hp() > 0).map((e) => e.id)).toEqual([HER]);
        run(10);
        expect(w.archers[0].awareness()).toBe('unaware');
        expect(draws(w)).toHaveLength(0);
      });

      it('an open fight at the outpost alerts her about 1 s later; she draws and shoots from beyond 40 m', T, () => {
        // (on the road before the blades, 2.6 m and more beside each of them as she sees it: no man of hers in her lane)
        const { w, him, run } = outpostWith(level().L, 4, 666);
        let drawn = NaN;
        run(20, () => {
          if (Number.isNaN(drawn) && draws(w).length) drawn = dist3(w.archers[0].pos, him);
          return w.releases(HER).length > 0;
        });
        const first = alerts(w).find((e) => BLADES.includes(e.p.enemyId as number));
        const told = alerts(w).find((e) => e.p.enemyId === HER);
        expect(first, 'a blade spots him').toBeDefined();
        expect(told, 'she is told').toBeDefined();
        const after = told!.time - first!.time;
        console.log(`SNOW POST seed ${seed}: she is alert ${after.toFixed(3)} s after her man, draws from ${drawn.toFixed(1)} m`);
        expect(told!.p.reason).toBe('group');
        expect(after).toBeGreaterThanOrEqual(ARCHER_AI.outpostCallDelay - 1e-6);
        expect(after).toBeLessThanOrEqual(ARCHER_AI.outpostCallDelay + 0.1);
        expect(drawn).toBeGreaterThan(40);
        expect(w.releases(HER).length, 'she looses').toBeGreaterThan(0);
      });

      it('Hunt 1 within 60 m is a no-draw zone for her (0 points allowed)', T, () => {
        const L = level().L;
        const { w } = outpostWith(L, 4, 666);
        const a = w.archers[0];
        const ctx = w.ctx();
        const hunts = huntsOf(L);
        let checked = 0, allowed = 0;
        for (let x = -65; x <= 40; x += 2) for (let z = 640; z <= 660; z += 2) {
          if (!hunts.some((h) => inHuntGround(h, x, z))) continue;
          if (Math.hypot(x - a.pos.x, z - a.pos.z) > 60) continue;
          checked++;
          const y = w.sim.physics.groundHeight(x, z, 90).y;
          if (!a.inNoDrawZone(ctx, { x, y, z })) allowed++;
        }
        expect(checked, 'Hunt 1 reaches inside 60 m').toBeGreaterThan(0);
        expect(allowed, 'never draws at a player on Hunt 1 ground').toBe(0);
      });

      it('along the road from 60 m to 40 m from her deck, every seen point is within 12 m of cover that breaks her line', T, () => {
        const L = level().L;
        const ph = new PhysicsWorld(L);
        const her = L.spawns.enemies.find((e) => e.id === HER)!;
        const { deckTop } = SNOW_POST_OF.get(L)!;
        const bow = { x: her.pos.x, y: deckTop + 1.35, z: her.pos.z };
        const raw = chainOfLevel(L);
        let maxDist = 0, worst = '';
        for (let i = 1; i < raw.length; i++) {
          const a = raw[i - 1], b = raw[i], n = Math.max(1, Math.round(flat(a, b)));
          for (let k = 0; k < n; k++) {
            const x = a.x + ((b.x - a.x) * k) / n, z = a.z + ((b.z - a.z) * k) / n;
            const d = Math.hypot(x - her.pos.x, z - her.pos.z);
            if (d < 40 || d > 60) continue;
            const y = ph.groundHeight(x, z, a.y + ((b.y - a.y) * k) / n + 3).y;
            if (!ph.lineOfSight(bow, { x, y: y + 1.02, z })) continue;
            let best = Infinity;
            for (let dx = -12; dx <= 12; dx += 2) for (let dz = -12; dz <= 12; dz += 2) {
              const dd = Math.hypot(dx, dz);
              if (dd >= best) continue;
              const hx = x + dx, hz = z + dz, hy = ph.groundHeight(hx, hz, y + 3).y;
              if (!ph.lineOfSight(bow, { x: hx, y: hy + 1.02, z: hz })) best = dd;
            }
            if (best > maxDist) { maxDist = best; worst = `(${x.toFixed(1)},${z.toFixed(1)}) d=${d.toFixed(1)}m`; }
          }
        }
        console.log(`SNOW POST seed ${seed}: max distance to cover (60->40 m) = ${maxDist.toFixed(1)} m at ${worst}`);
        expect(maxDist).toBeLessThanOrEqual(12);
      });

      it('quietly killing both outpost blades leaves him unshot at beyond 40 m', T, () => {
        const L = level().L;
        const { w, him, run } = outpostWith(L, 4, 666);
        for (const id of BLADES) {
          const b = w.enemies.find((e) => e.id === id)!;
          deliverHit(w.ctx(), b, makeHit(w.player, b, { kind: 'assassination' as never, damage: 999, knockback: 0, heavy: true }));
        }
        // Walk along the road in the 42..58 m band after the quiet kill
        Object.assign(him, { x: 10, y: w.sim.physics.groundHeight(10, 668, 90).y, z: 668 });
        run(8);
        expect(dist3(w.archers[0].pos, him)).toBeGreaterThan(40);
        expect(draws(w), 'unshot beyond 40 m after quiet kill').toHaveLength(0);
      });
    });
});
