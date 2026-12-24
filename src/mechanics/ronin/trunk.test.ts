// THE TRUNK-TOP RULE (user: "trees are scenery you collide with at the base"; boss wards likewise — shared kinematics):
// (1) blink.ts's spot check (the Ronin's AND the Shogun's portal / evade spots) refuses a 'trunk' or 'ward' TOP as a
// destination; (2) the Ronin adopts shared offTrunkTop after his own collision step: on a trunk top he is never grounded,
// slides off by the helper's judged exit (never into a hazard), and nothing of his starts until he stands on real ground.
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { Rng, box3 } from '../../core/math';
import type { Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { deliverHit, makeHit } from '../shared/damage';
import { isUnstandableTop } from '../shared/kinematics';
import { at, engage, graveyard, RONIN_ID, roninSpawns, setup, solid, type World } from './testkit';

/** The graveyard dressed with low wide tops he could stand on (1.3 × 1.3 m, 0.6 m high), tagged `tag` ('stone' = a control). */
function dressed(tag: 'trunk' | 'ward' | 'stone' | 'mixed'): Level {
  const l = graveyard();
  let k = 0;
  for (const z of [-6, 0, 4.5, 10]) for (const x of [-10, -6, -2, 2, 6, 10]) {
    const t = tag === 'mixed' ? (k++ % 2 ? 'ward' : 'trunk') : tag;
    l.solids.push(solid(box3(x - 0.65, 0, z - 0.65, x + 0.65, 0.6, z + 0.65), 'wood', t) as Solid);
  }
  return l;
}
/** 200 seeded portal / evade / feint picks; every destination he announced (teleport `to`). */
function picks(level: () => Level, n = 200): { dests: Vec3[]; w: World[] } {
  const rng = new Rng(4711);
  const dests: Vec3[] = [];
  const worlds: World[] = [];
  let done = 0;
  while (done < n) {
    const w = setup(roninSpawns(0, at(rng.range(-8, 8), 0, rng.range(-8, 8))), at(rng.range(-8, 8), 0, rng.range(-11, -8)), level(), 0);
    worlds.push(w);
    const ph = (w.player as unknown as { health: { hp: number; max: number } }).health;
    ph.max = ph.hp = 999;
    w.sim.events.on('teleport', (e) => {
      if (e.actorId === RONIN_ID) dests.push({ ...e.to });
    });
    w.run(0.05);
    engage(w);
    const r = w.ronin;
    for (let i = 0; i < 20 && done < n; i++, done++) {
      Object.assign(w.player.pos, at(rng.range(-12, 12), 0, rng.range(-12, 12)));
      const roll = rng.next();
      if (roll < 0.4) deliverHit(w.ctx(), r, makeHit(w.player, r, { kind: 'swipe', damage: 1, poiseDamage: 0, heavy: false, knockback: 0 }));
      else if (roll < 0.75) r.debugStartAttack('step', w.ctx());
      else {
        r.debugSetPhase(w.ctx(), 2);
        r.debugStartAttack('feint', w.ctx());
      }
      w.run(1.6);
    }
  }
  return { dests, w: worlds };
}
const onTop = (w: World, d: Vec3) => {
  const g = w.sim.physics.groundHeight(d.x, d.z, d.y + 0.2);
  // ('raised': one of the DRESSING's 0.6 m tops — the subject; the graveyard's own 3 m boundary wall top, where an evade
  // may land in this fort-less fixture, is not)
  return isUnstandableTop(g.solid) ? 'unstandable' : g.solid && g.solid.box.max.y > 0.5 && g.solid.box.max.y < 0.7 ? 'raised' : 'ground';
};

describe('the trunk-top rule: no portal / evade / feint spot on a trunk or ward top', () => {
  it('200 seeded picks in a court dressed with low trunk and ward tops: none of his destinations is on one (the same picks with the tops untagged DO use them)', () => {
    const tagged = picks(() => dressed('mixed'));
    const control = picks(() => dressed('stone'));
    expect(tagged.dests.length).toBeGreaterThan(150);
    const bad = tagged.dests.filter((d) => onTop(tagged.w[0], d) === 'unstandable');
    expect(bad).toEqual([]);
    expect(tagged.dests.filter((d) => onTop(tagged.w[0], d) === 'raised')).toEqual([]);
    expect(control.dests.filter((d) => onTop(control.w[0], d) === 'raised').length).toBeGreaterThan(0);
  });
  it('the spot check itself: every point on a trunk or ward top is refused, the same top untagged is accepted', () => {
    for (const tag of ['trunk', 'ward', 'stone'] as const) {
      const w = setup(roninSpawns(0), at(0, 0, -12), dressed(tag), 0);
      w.run(0.05);
      let ok = 0;
      for (const [x, z] of [[-6, 0], [2, 4.5], [10, 10], [-2, -6]]) if (w.ronin.spotOk(w.ctx(), at(x, 0.601, z))) ok++;
      if (tag === 'stone') expect(ok).toBeGreaterThan(0);
      else expect(ok).toBe(0);
    }
  });
});

describe('the Ronin on a trunk top: slides off by the shared helper, never into a hazard, nothing starts meanwhile', () => {
  for (const hazard of [false, true])
    it(`put on a 1.8 m trunk top${hazard ? ' with a kill volume along one side' : ''}: never grounded there, off it within 0.5 s, on real ground${hazard ? ', never inside the kill volume' : ''}; no attack starts while he slides`, () => {
      const l = graveyard();
      l.solids.push({ ...solid(box3(-0.3, 0, 3.7, 0.3, 1.8, 4.3), 'wood', 'trunk'), shape: 'cylinder' } as Solid);
      if (hazard) l.zones.push({ id: 99_001, kind: 'killVolume', box: box3(0.45, -1, 2, 3, 1.2, 6) });
      const w = setup(roninSpawns(0, at(0, 0, 9)), at(0, 0, -4), l, 0);
      w.run(0.05);
      engage(w);
      const r = w.ronin;
      Object.assign(r.pos, at(0.05, 1.85, 4));
      r.vel = { x: 0, y: 0, z: 0 };
      let onTopTicks = 0;
      let groundedOnTop = 0;
      let inside = 0;
      const starts: string[] = [];
      for (let i = 0; i < 60; i++) {
        w.step();
        const top = Math.abs(r.pos.y - 1.8) < 0.06;
        if (top) {
          onTopTicks++;
          if (r.view().grounded) groundedOnTop++;
          const s = r.debug().state;
          if (s === 'stepVanish' || s === 'dashWindup' || s === 'evade') starts.push(s);
        }
        if (w.sim.physics.inZone(r.bounds(), 'killVolume')) inside++;
      }
      expect(groundedOnTop).toBe(0);
      expect(onTopTicks).toBeLessThanOrEqual(30);
      expect(r.pos.y).toBeLessThan(0.05);
      expect(r.alive()).toBe(true);
      expect(inside).toBe(0);
      expect(starts).toEqual([]);
    });
});

it('the live seed-1 Ronin court has no colliding trunk in its play area', { timeout: 180_000 }, () => {
  const level = buildJourney(1);
  const boss = level.spawns.enemies.find((e) => e.boss === 'hollowRonin');
  expect(boss, 'live Ronin spawn').toBeDefined();
  const fort = level.forts.find((f) => f.bossSpawnId === boss!.id);
  expect(fort, 'live Ronin fort').toBeDefined();
  const { min, max } = fort!.sealInside ?? fort!.courtyard;
  // Include trunks partly inside at a boundary, not just those with a centre inside.
  const trunks = level.solids.filter(({ tag, box }) => tag === 'trunk'
    && box.max.x > min.x && box.min.x < max.x && box.max.z > min.z && box.min.z < max.z);
  expect(trunks.map(({ id, box }) => ({ id, box }))).toEqual([]);
});
