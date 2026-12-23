// FIRST 60 m ARCHER POST (snowPost.ts, meadow C) on its lookout tower: seeds 1–3.
// The tower's solids and their ids (nothing else in the level moves), the archer on her deck, free bodies outside every hunt ground and other group's
// ground, the outpost 40–55 m ahead in clear sight and arc of the 60 m bow, all of the north road between 40 and 60 m in her arc, her tower in sight
// from the road before the outpost, no sight of the Spur shrine, and a player who climbs up behind her and kills her.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Action, type Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { createArcher } from '../../mechanics/archer';
import { huntGround, inHuntGround, onGround, otherGrounds } from '../../mechanics/archer/archer';
import { ARROW, flightClear, solveShot } from '../../mechanics/archer/ballistics';
import { createCombatKit } from '../../mechanics/combat';
import { createNinja } from '../../mechanics/enemies';
import { createPlayer } from '../../mechanics/player';
import { byClass, spawnEnemies } from '../../mechanics/shared/enemy';
import { isUnstandableTop } from '../../mechanics/shared/kinematics';
import { ARCHER, NINJA } from '../../mechanics/shared/tuning';
import { chainOfLevel } from '../ascent/closure';
import { buildJourney } from '../ascent/journey';
import { STRETCH_OF } from '../stretch';
import { SNOW_POST, SNOW_POST_OF, SNOW_POST_ON } from './snowPost';

type P3 = { x: number; y: number; z: number };
const LONG = { ...ARROW, life: ARCHER.longBow.arrowLife };
/** her eye as the shot is solved from it, and as she looks */
const EYES = [1.35, NINJA.eyeHeight];
const build = (seed: number, on: boolean): Level => {
  const was = SNOW_POST_ON.on;
  SNOW_POST_ON.on = on;
  try { return buildJourney(seed); } finally { SNOW_POST_ON.on = was; }
};
const inArc = (ph: PhysicsWorld, eye: P3, to: P3): boolean => {
  const shot = solveShot(eye, to, LONG);
  return ph.lineOfSight(eye, to) && shot.reachable && flightClear(ph, eye, shot.vel, shot.flight, 0.6, LONG);
};

/** He comes up behind her, sneaking, jumps on to the ladder, climbs, and strikes once he is beside her. */
function climbAndStrike(L: Level): { climbed: boolean; how: string[]; hurt: number } {
  const { deckTop } = SNOW_POST_OF.get(L)!;
  const [tx, tz] = SNOW_POST.tower.spec.at;
  const lv: Level = { ...L, spawns: { ...L.spawns, enemies: L.spawns.enemies.filter((e) => e.groupId === SNOW_POST.group) } };
  const sim = new Sim(lv);
  const kit = createCombatKit();
  const from = { x: tx - 5, z: tz };
  const p = createPlayer({ spawn: { ...from, y: sim.physics.groundHeight(from.x, from.z, deckTop + 10).y }, yaw: Math.PI / 2, combat: kit.combat });
  sim.add(p);
  spawnEnemies(lv, { ninja: byClass({ blade: createNinja, archer: createArcher }) }, { shuriken: kit.shuriken }, (a) => sim.add(a));
  const archer = sim.actors.find((a) => a.id === SNOW_POST.archer.id)!;
  const how: string[] = [];
  let hurt = 0;
  sim.events.on('hit', (h) => {
    if (h.targetId === archer.id && h.killed) how.push(h.kind);
    if (h.targetId === p.id) hurt += h.damage;
  });
  let jumpAt = -1;
  let up = -1;
  for (let k = 0; k < 600 && archer.alive(); k++) {
    const deck = p.pos.y > deckTop - 0.05;
    if (deck && up < 0) up = k;
    if (!deck && jumpAt < 0 && p.pos.x > tx - 3) jumpAt = k;
    const beside = deck && Math.hypot(archer.pos.x - p.pos.x, archer.pos.z - p.pos.z) < 1.6;
    const down: Action[] = [];
    if (!beside) down.push('forward');
    if (deck || jumpAt < 0) down.push('sneak');
    if (!deck && jumpAt >= 0 && k < jumpAt + 30) down.push('jump');
    const pressed: Action[] = k === jumpAt ? ['jump'] : beside && k - up >= 18 && (k - up) % 15 === 3 ? ['attack'] : [];
    sim.step(scriptedInput(down, pressed, [], deck ? Math.atan2(archer.pos.x - p.pos.x, archer.pos.z - p.pos.z) : Math.PI / 2), FIXED_DT);
  }
  return { climbed: up >= 0, how, hurt };
}

describe('first 60 m archer post (meadow C), its tower and its outpost', () => {
  it('is on by default', () => expect(SNOW_POST_ON.on).toBe(true));

  for (const seed of [1, 2, 3])
    describe(`seed ${seed}`, () => {
      let made: { L: Level; off: Level } | undefined;
      /** (built once, by the first test that asks) */
      const level = () => (made ??= { L: build(seed, true), off: build(seed, false) });
      const squadOf = (L: Level) => L.spawns.enemies.filter((e) => e.groupId === SNOW_POST.group);
      const T = { timeout: 300_000 };

      it('adds its tower and its three; every other record keeps its id and its place', T, () => {
        const { L, off } = level();
        const { ids, deck } = SNOW_POST_OF.get(L)!;
        expect(SNOW_POST_OF.get(off)).toBeUndefined();
        expect(squadOf(off)).toEqual([]);
        const mine = new Set(ids);
        const tower = L.solids.filter((s) => mine.has(s.id));
        expect(tower.map((s) => s.id)).toEqual(ids);
        expect(ids).toEqual(ids.map((_, i) => SNOW_POST.tower.firstId - i));
        const count = (tag: string) => tower.filter((s) => s.tag === tag).length;
        expect({ deck: count('lookout-deck'), ladder: count('lookout-ladder'), roof: count('lookout-roof'), posts: count('lookout-post'), rails: count('lookout-rail') }).toEqual({ deck: 1, ladder: 1, roof: 1, posts: 6, rails: 4 });
        expect(tower.filter((s) => s.climbable).map((s) => s.tag)).toEqual(['lookout-ladder']);
        expect(new Set(L.solids.map((s) => s.id)).size).toBe(L.solids.length);
        expect(L.solids.filter((s) => !mine.has(s.id))).toEqual(off.solids);
        expect(L.solids.at(-1)).toEqual(off.solids.at(-1));
        expect(L.spawns.enemies.filter((e) => e.groupId !== SNOW_POST.group)).toEqual(off.spawns.enemies);
        // (undergrowth under the tower goes; nothing else does)
        const kept = new Set(L.decor.map((d) => d.id));
        const gone = off.decor.filter((d) => !kept.has(d.id));
        expect(gone.every((d) => d.kind === 'grass' || d.kind === 'reeds')).toBe(true);
        expect(L.decor).toEqual(off.decor.filter((d) => kept.has(d.id)));
        const listed = STRETCH_OF.get(L)!.replaced!.filter((r) => r.by === 'the 60 m archer post');
        expect(listed.filter((r) => r.kind === 'solid' && r.added).map((r) => r.id)).toEqual(ids);
        expect(listed.filter((r) => r.kind === 'enemy' && r.added).map((r) => r.id)).toEqual(squadOf(L).map((e) => e.id));
        expect(listed.filter((r) => r.kind === 'decor' && r.removed).map((r) => r.id)).toEqual(gone.map((d) => d.id));
        // its own ground: nothing of the level stands in it, and no foot hangs free or in water
        const before = new PhysicsWorld(off);
        for (const s of tower) expect(before.querySolids(s.box), `${s.tag} ${s.id} stands free`).toEqual([]);
        for (const s of tower.filter((q) => q.box.min.y < deck.min.y - 1e-6))
          for (const x of [s.box.min.x, s.box.max.x]) for (const z of [s.box.min.z, s.box.max.z]) {
            expect(before.terrainHeight(x, z), `${s.tag} ${s.id} foot`).toBeGreaterThan(s.box.min.y);
            expect(before.waterAt(x, z), `${s.tag} ${s.id} dry`).toBeFalsy();
          }
      });

      it('the archer stands on her deck, the blades on the ground, outside hunts and other grounds', T, () => {
        const { L } = level();
        const ph = new PhysicsWorld(L);
        const hunts = (L.hunts ?? []).map(huntGround).filter((h): h is NonNullable<typeof h> => !!h);
        const grounds = otherGrounds(L, SNOW_POST.group);
        const squad = squadOf(L);
        expect(squad.map((e) => [e.id, e.class])).toEqual([[SNOW_POST.archer.id, 'archer'], ...SNOW_POST.outpost.map((o) => [o.id, 'blade'])]);
        const [archer, ...blades] = squad;
        expect(archer.watch?.length).toBeGreaterThanOrEqual(1);
        const under = ph.groundHeight(archer.pos.x, archer.pos.z, archer.pos.y + 0.15);
        expect(under.solid?.tag).toBe('lookout-deck');
        expect(archer.pos.y).toBeCloseTo(SNOW_POST_OF.get(L)!.deckTop, 6);
        expect(archer.pos.y - ph.terrainHeight(archer.pos.x, archer.pos.z)).toBeCloseTo(SNOW_POST.tower.spec.height, 2);
        expect(Math.hypot(archer.pos.x + 20, archer.pos.z - 162), 'within 6 m of the place asked for').toBeLessThanOrEqual(6);
        for (const e of squad) {
          const p = e.pos;
          expect(ph.querySolids({ min: { x: p.x - 0.33, y: p.y + 0.02, z: p.z - 0.33 }, max: { x: p.x + 0.33, y: p.y + 1.68, z: p.z + 0.33 } }), `enemy ${e.id} body free`).toEqual([]);
          const g = ph.groundHeight(p.x, p.z, p.y + 0.15);
          expect(p.y - g.y, `enemy ${e.id} grounded`).toBeLessThanOrEqual(0.2);
          expect(isUnstandableTop(g.solid), `enemy ${e.id} standable`).toBe(false);
          expect(hunts.some((h) => inHuntGround(h, p.x, p.z)), `enemy ${e.id} outside hunts`).toBe(false);
          expect(onGround(grounds, p), `enemy ${e.id} outside other groups' ground`).toBe(false);
        }
        // (the 25 m hold for the OUTPOST. The archer herself is 18.9 m from the hamlet's heavy group 203: within 6 m of (-20, 162) no place is 25 m from it)
        const others = L.spawns.enemies.filter((e) => e.groupId !== SNOW_POST.group);
        const nearest = (e: { pos: P3 }) => Math.min(...others.map((o) => Math.hypot(o.pos.x - e.pos.x, o.pos.z - e.pos.z)));
        for (const b of blades) expect(nearest(b), `outpost ${b.id} from every other group`).toBeGreaterThanOrEqual(30);
        expect(nearest(archer), 'the archer from every other group').toBeGreaterThanOrEqual(18);
      });

      it('sees and reaches the outpost and the north road at 40–60 m; is seen from the road first; never sees the Spur shrine', T, () => {
        const { L } = level();
        const ph = new PhysicsWorld(L);
        const [archer, ...blades] = squadOf(L);
        const { deck } = SNOW_POST_OF.get(L)!;
        const eyes = EYES.map((h) => ({ ...archer.pos, y: archer.pos.y + h }));
        for (const eye of eyes)
          for (const b of blades) {
            const target = { ...b.pos, y: b.pos.y + 1.02 };
            const d = Math.hypot(target.x - eye.x, target.y - eye.y, target.z - eye.z);
            expect(d, `outpost ${b.id} distance`).toBeGreaterThanOrEqual(40);
            expect(d, `outpost ${b.id} distance`).toBeLessThanOrEqual(55);
            expect(inArc(ph, eye, target), `sight and 60 m arc to outpost ${b.id}`).toBe(true);
          }
        // from the road he sees her, and the deck she stands on
        for (const [x, z] of [[SNOW_POST.start.x, SNOW_POST.start.z], [25, 144]]) {
          const his = { x, y: ph.terrainHeight(x, z) + 1.55, z };
          for (const eye of eyes) expect(ph.lineOfSight(his, eye), `her from (${x}, ${z})`).toBe(true);
          expect(ph.lineOfSight(his, { x: deck.max.x + 0.05, y: deck.max.y - 0.1, z: archer.pos.z }), `her deck from (${x}, ${z})`).toBe(true);
        }
        // the Spur shrine, from a player's foot there to over his head; any other shrine within 65 m likewise
        const shrines = L.checkpoints.filter((c) => c.shrine && (c.name === 'Spur shrine' || Math.hypot(c.pos.x - archer.pos.x, c.pos.z - archer.pos.z) < 65));
        expect(shrines.map((c) => c.name)).toContain('Spur shrine');
        for (const c of shrines) for (const eye of eyes) for (const h of [0.1, 1.2, 1.55, 1.7])
          expect(ph.lineOfSight(eye, { ...c.pos, y: c.pos.y + h }), `${c.name} at ${h} m`).toBe(false);
        // THE ROAD, every 2 m. South of her (z < 162) all of it from 40 to 60 m is in her arc; the way on, up on the shelf behind her, never is
        const hunts = (L.hunts ?? []).map(huntGround).filter((h): h is NonNullable<typeof h> => !!h);
        const grounds = otherGrounds(L, SNOW_POST.group);
        const chain = chainOfLevel(L);
        const eye = eyes[0];
        let far = 0;
        let open = 0;
        for (let i = 1; i < chain.length; i++) {
          const a = chain[i - 1], b = chain[i];
          const n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.z - a.z) / 2));
          for (let k = 0; k < n; k++) {
            const x = a.x + ((b.x - a.x) * k) / n, z = a.z + ((b.z - a.z) * k) / n;
            const y = ph.groundHeight(x, z, a.y + ((b.y - a.y) * k) / n + 2.5).y;
            const c = { x, y: y + 1.02, z };
            const d = Math.hypot(c.x - eye.x, c.y - eye.y, c.z - eye.z);
            if (d <= 40 || d > 60) continue;
            expect(inArc(ph, eye, c), `road (${x.toFixed(1)}, ${z.toFixed(1)}) in her arc`).toBe(z < archer.pos.z);
            if (z >= archer.pos.z) continue;
            expect(hunts.some((h) => inHuntGround(h, x, z)), '40–60 m road point outside hunts').toBe(false);
            far += 2;
            if (L.checkpoints.every((q) => Math.hypot(x - q.pos.x, z - q.pos.z) > 25) && !onGround(grounds, { x, y, z })) open += 2;
          }
        }
        expect(far, '40–60 m road in her arc').toBeGreaterThanOrEqual(20);
        expect(open, '40–60 m road open outside checkpoint rings and other grounds').toBeGreaterThan(0);
      });

      it('he climbs the ladder behind her and assassinates her, unhurt', T, () => {
        expect(climbAndStrike(level().L)).toEqual({ climbed: true, how: ['assassination'], hurt: 0 });
      });
    });
});
