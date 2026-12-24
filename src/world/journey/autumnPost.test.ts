// THE ARCHER's OUTPOST ON THE AUTUMN SLOPE (autumnPost.ts), on the built journey, seeds 1 to 3: where the three stand; her lines and her arrow's flight to the
// outpost; a quiet start; the climb to her back; a quiet kill she never learns of and an open fight she joins; and that the switch takes all of it back.
// The numbers are written out here, not read from the module.
import { beforeAll, describe, expect, it } from 'vitest';
import type { EnemySpawn, Level } from '../../core/contract';
import { dist3, distXZ, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Heightfield } from '../../core/terrain';
import { ARCHER_AI } from '../../mechanics/archer/archer';
import { ARROW, flightClear, solveShot } from '../../mechanics/archer/ballistics';
import { arena, type Arena } from '../../mechanics/archer/testkit';
import { deliverHit, makeHit } from '../../mechanics/shared/damage';
import { yawToward } from '../../mechanics/shared/targeting';
import { ARCHER } from '../../mechanics/shared/tuning';
import { buildJourney } from '../ascent/journey';
import { inShort, levelDiff } from '../featureOnly.testkit';
import { AUTUMN_POST_OF, AUTUMN_POST_ON } from './autumnPost';
import { inPolygon } from './forestHunt';

const T = 1_800_000;
const GROUP = 275;
const [HER, NORTH, SOUTH] = [2270, 2271, 2272];
const LONG = { ...ARROW, life: ARCHER.longBow.arrowLife };
const EYE = 1.55;

const build = (seed: number, on = true): Level => {
  const was = AUTUMN_POST_ON.on;
  AUTUMN_POST_ON.on = on;
  try { return buildJourney(seed); } finally { AUTUMN_POST_ON.on = was; }
};
const up = (p: Vec3, y: number): Vec3 => ({ x: p.x, y: p.y + y, z: p.z });
/** where the arrow leaves her bow, she at `feet`, turned to `to` */
const bowOf = (feet: Vec3, to: Vec3): Vec3 => {
  const yaw = yawToward(feet, to);
  return { x: feet.x + Math.sin(yaw) * ARCHER_AI.bowForward, y: feet.y + ARCHER_AI.bowHeight, z: feet.z + Math.cos(yaw) * ARCHER_AI.bowForward };
};
const draws = (w: Arena) => w.events('enemyTelegraph', (p) => p.enemyId === HER && p.kind === 'shoot');
const alerts = (w: Arena) => w.events('awareness', (p) => p.level === 'alert');

it('is on by default, and she has the long bow by name', () => {
  expect(AUTUMN_POST_ON.on).toBe(true);
  expect(ARCHER_AI.longBow.has(HER)).toBe(true);
});

for (const seed of [1, 2, 3])
  describe(`the archer's outpost on the autumn slope, seed ${seed}`, () => {
    let L: Level, phys: PhysicsWorld, hf: Heightfield;
    let her: EnemySpawn, blades: EnemySpawn[], start: { pos: Vec3; yaw: number };
    const ground = (x: number, z: number): Vec3 => ({ x, y: hf.height(x, z), z });
    /** the real enemies of the level near the outpost (those named, or all within 130 m), the player at `at` */
    const rig = (at: Vec3, o: { only?: number[]; player: 'real' | 'stub'; yaw?: number }): Arena =>
      arena(
        L.spawns.enemies.filter((e) => (o.only ? o.only.includes(e.id) : e.kind === 'ninja' && e.boss === undefined && Math.hypot(e.pos.x - 15, e.pos.z - 350) < 130)).map((e) => structuredClone(e)),
        up(at, 0.02), { level: L, player: o.player, playerYaw: o.yaw },
      );
    beforeAll(() => {
      L = build(seed);
      phys = new PhysicsWorld(L);
      hf = new Heightfield(L.terrain);
      her = L.spawns.enemies.find((e) => e.id === HER)!;
      blades = [NORTH, SOUTH].map((id) => L.spawns.enemies.find((e) => e.id === id)!);
      start = L.sections!.find((q) => q.id === 'leg3-autumn-post')!;
      const rec = AUTUMN_POST_OF.get(L)!;
      console.log(`AUTUMN POST seed ${seed}: deck ${rec.deck.toFixed(2)}, ${(rec.deck - hf.height(40, 352)).toFixed(2)} m over the road (${hf.height(40, 352).toFixed(2)}); ${rec.trunks.length} trunks and ${rec.plants.length} plants cleared; ${rec.solids.length} pieces`);
    }, T);

    it('1. her deck stands at least 5 m over the road at the outpost, clear of everything but trees', () => {
      expect([her.class, her.pos.x, her.pos.z]).toEqual(['archer', -10, 352]);
      expect(phys.groundHeight(-10, 352, her.pos.y + 0.5).y, 'she stands on the deck').toBeCloseTo(her.pos.y, 3);
      expect(her.pos.y - hf.height(40, 352)).toBeGreaterThanOrEqual(5);
      expect(her.pos.y - hf.height(-10, 352)).toBeCloseTo(3.2, 2);
      for (const b of blades) expect(Math.abs(b.pos.y - hf.height(b.pos.x, b.pos.z)), `${b.id} on the road, not on a gate`).toBeLessThan(0.01);
      expect(AUTUMN_POST_OF.get(L)!.touching).toEqual([]);
    });

    it('2. the three: 50 m apart, away from the shrines, every other group and every hunt', () => {
      const own = L.spawns.enemies.filter((e) => e.groupId === GROUP);
      expect(own.map((e) => e.id).sort()).toEqual([HER, NORTH, SOUTH]);
      for (const b of blades) {
        expect(distXZ(b.pos, her.pos)).toBeGreaterThan(48);
        expect(distXZ(b.pos, her.pos)).toBeLessThan(55);
      }
      for (const e of own) {
        for (const c of L.checkpoints.filter((q) => q.shrine)) expect(distXZ(e.pos, c.pos), `${e.id} to shrine ${c.id}`).toBeGreaterThanOrEqual(20);
        for (const o of L.spawns.enemies) if (o.groupId !== GROUP) expect(distXZ(e.pos, o.pos), `${e.id} to ${o.id}`).toBeGreaterThanOrEqual(35);
        for (const h of L.hunts ?? []) expect(inPolygon(h.bounds, e.pos.x, e.pos.z), `${e.id} in hunt ${h.id}`).toBe(false);
      }
    });

    it('3. her sight and her arrow reach both blades, and the road 40 to 60 m from her', () => {
      const eye = up(her.pos, EYE);
      const reach = (feet: Vec3) => {
        const chest = up(feet, 1.02), bow = bowOf(her.pos, feet);
        const shot = solveShot(bow, chest, LONG);
        return { sight: phys.lineOfSight(eye, up(feet, EYE)), arrow: shot.reachable && flightClear(phys, bow, shot.vel, shot.flight, 0.6, LONG), bow: phys.lineOfSight(eye, bow) };
      };
      for (const b of blades) expect(reach(b.pos), `${b.id}`).toEqual({ sight: true, arrow: true, bow: true });
      // (the road: the gates' posts, one every 1.6 m, each hide a strip of it: so it is the share that counts)
      const road: Vec3[] = [];
      for (const p of L.paths!.filter((q) => q.id === 'thousand-gates-paving' || q.id === 'waystation-road'))
        for (let i = 1; i < p.points.length; i++) {
          const [a, b] = [p.points[i - 1], p.points[i]];
          const n = Math.max(1, Math.round(distXZ(a, b) / 0.5));
          for (let k = 0; k < n; k++) {
            const q = ground(a.x + ((b.x - a.x) * k) / n, a.z + ((b.z - a.z) * k) / n);
            const d = distXZ(q, her.pos);
            if (q.z > 335 && d >= 40 && d <= 60) road.push(q);
          }
        }
      const clear = road.filter((q) => { const r = reach(q); return r.sight && r.arrow; });
      console.log(`AUTUMN POST seed ${seed}: the road 40 … 60 m from her: ${clear.length} of ${road.length} places clear; hidden: ${road.filter((q) => !clear.includes(q)).map((q) => `(${q.x.toFixed(1)}, ${q.z.toFixed(1)})`).join(' ')}`);
      expect(road.length).toBeGreaterThan(20);
      expect(clear.length / road.length).toBeGreaterThanOrEqual(0.6);
    });

    it('4. a quiet start: nobody is alerted in 20 s at the preview start', () => {
      for (const b of blades) expect(distXZ(b.pos, start.pos), `${b.id}`).toBeGreaterThanOrEqual(25);
      const w = rig(start.pos, { player: 'stub', yaw: start.yaw });
      expect(w.enemies.length).toBeGreaterThan(5);
      w.run(20);
      expect(alerts(w).map((e) => e.p.enemyId)).toEqual([]);
    }, T);

    it('4. up the ladder behind her, and she is assassinated on her deck without a draw', () => {
      const from = ground(-14.5, 352);
      const yaw = Math.PI / 2; // (toward +x: the ladder, then her back)
      const w = rig(from, { only: [HER], player: 'real', yaw });
      w.setCamera(yaw);
      const a = w.archers[0], p = w.player;
      let since = Infinity; // steps since the jump
      let topped = false;
      for (let i = 0; i < 60 * 15 && a.alive(); i++, since++) {
        topped ||= p.motor.grounded && distXZ(p.pos, a.pos) < 1.6 && p.pos.y > AUTUMN_POST_OF.get(L)!.deck - 0.15;
        if (topped) {
          const close = distXZ(p.pos, a.pos) <= 1.6;
          w.step(w.input(close ? ['sneak'] : ['forward', 'sneak'], close && i % 15 === 0 ? ['attack'] : []));
        } else if (p.motor.grounded && p.pos.x > -12.6 && since > 60) (since = 0), w.step(w.input(['forward', 'jump'], ['jump']));
        else if (since < 10) w.step(w.input(['forward', 'jump']));
        else w.step(w.input(p.motor.grounded ? ['forward', 'sneak'] : ['forward']));
      }
      expect(topped, `he is on the deck (he ended at (${p.pos.x.toFixed(2)}, ${p.pos.y.toFixed(2)}, ${p.pos.z.toFixed(2)}), ${p.motor.mode})`).toBe(true);
      w.run(0.5);
      console.log('[t4] ' + JSON.stringify({ px: +p.pos.x.toFixed(2), py: +p.pos.y.toFixed(2), pz: +p.pos.z.toFixed(2), ax: +a.pos.x.toFixed(2), ay: +a.pos.y.toFixed(2), az: +a.pos.z.toFixed(2), hp: a.hp(), aw: a.awareness(), can: a.canBeAssassinatedBy(p), d: +distXZ(p.pos, a.pos).toFixed(2) }));
      console.log('[t4b] ' + JSON.stringify({ px: +p.pos.x.toFixed(2), py: +p.pos.y.toFixed(2), pz: +p.pos.z.toFixed(2), ax: +a.pos.x.toFixed(2), ay: +a.pos.y.toFixed(2), hp: a.hp(), aw: a.awareness(), mode: p.motor.mode, can: a.canBeAssassinatedBy(p), topped }));
      expect(a.alive()).toBe(false);
      expect(['assassinated', 'dead']).toContain(a.view().anim);
      expect(draws(w)).toHaveLength(0);
    }, T);

    it('5. both blades killed quietly: she stays unaware and draws at nobody', () => {
      const w = rig(ground(42, 354.5), { only: [HER, NORTH, SOUTH], player: 'stub' });
      w.run(0.2);
      for (const id of [NORTH, SOUTH]) {
        const e = w.enemies.find((q) => q.id === id)!;
        expect(e.awareness(), `${id} knows nothing yet`).not.toBe('alert');
        deliverHit(w.ctx(), e, makeHit(w.player, e, { kind: 'assassination', damage: 999, knockback: 0, heavy: true }));
        expect(e.hp()).toBeLessThanOrEqual(0);
        w.run(0.3);
      }
      let known = '';
      w.run(15, undefined, () => void (known ||= w.archers[0].awareness() === 'unaware' ? '' : w.archers[0].awareness()));
      expect(distXZ(w.player.pos, her.pos), 'he stands beyond an ordinary bow').toBeGreaterThan(40);
      expect(known).toBe('');
      expect([draws(w).length, w.releases(HER).length]).toEqual([0, 0]);
    }, T);

    it('5. an open fight at the outpost: after a second she is alert, and she draws and shoots from more than 40 m', () => {
      const him = ground(40, 350.9); // (between the two; her line to him runs through the next gap between the posts)
      const w = rig(him, { only: [HER, NORTH, SOUTH], player: 'stub' });
      w.run(0.05);
      const a = w.archers[0];
      const two = w.enemies.filter((e) => e.id !== HER);
      for (const e of two) e.notice(w.ctx(), { ...w.player.pos }, 'group');
      const t0 = w.sim.time;
      expect(a.awareness()).toBe('unaware');
      w.run(12, undefined, () => {
        // (all held on their places, and he is healed: only what she sees and does is measured)
        for (const e of two) Object.assign(e.pos, { x: blades.find((b) => b.id === e.id)!.pos.x, z: blades.find((b) => b.id === e.id)!.pos.z });
        Object.assign(w.player.pos, { x: him.x, z: him.z });
        (w.player as unknown as { health: { heal(n: number): void } }).health.heal(9);
        return w.releases(HER).length > 0;
      });
      const told = alerts(w).find((e) => e.p.enemyId === HER);
      console.log(`AUTUMN POST seed ${seed}: open fight: alert after ${told ? (told.time - t0).toFixed(2) : '-'} s, first draw ${draws(w)[0] ? (draws(w)[0].time - t0).toFixed(2) : '-'} s, loosed ${w.releases(HER).length}`);
      expect(told, 'she is alerted').toBeDefined();
      expect(told!.time - t0).toBeGreaterThanOrEqual(0.95);
      expect(told!.time - t0).toBeLessThanOrEqual(2);
      expect(draws(w).length).toBeGreaterThan(0);
      expect(w.releases(HER).length).toBeGreaterThan(0);
      expect(dist3(a.pos, w.player.pos)).toBeGreaterThan(40);
    }, T);
  });

it('the switch takes all of it back: only the lookout, the three, the start, and the trees that made way', () => {
  const [off, on] = [build(1, false), build(1)];
  const rec = AUTUMN_POST_OF.get(on)!;
  const diff = levelDiff(off, on);
  expect(Object.keys(diff).filter((k) => !['solids', 'decor', 'sections', 'spawns.enemies'].includes(k)), JSON.stringify(inShort(diff))).toEqual([]);
  const ids = (q: unknown[]) => q.map((r) => (r as { id: unknown }).id);
  expect(ids(diff.solids.added)).toEqual(rec.solids);
  expect(rec.solids).toEqual(rec.solids.map((_, i) => -3500 - i));
  expect(ids(diff.solids.removed)).toEqual(rec.trunks);
  expect(ids(diff['spawns.enemies'].added)).toEqual([HER, NORTH, SOUTH]);
  expect(ids(diff.sections.added)).toEqual(['leg3-autumn-post']);
  if (diff.decor) expect([diff.decor.added, ids(diff.decor.removed)]).toEqual([[], rec.plants]);
  for (const d of Object.values(diff)) expect([d.changed, d.other]).toEqual([[], undefined]);
  expect(on.solids.at(-1), 'the last solid').toEqual(off.solids.at(-1));
  expect(AUTUMN_POST_OF.has(off)).toBe(false);
}, T);
