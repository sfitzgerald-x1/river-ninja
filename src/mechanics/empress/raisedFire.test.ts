// WHAT IS DRAWN MATCHES WHAT HURTS (the user's rule for every fire): her burning ground is measured from the terrain, so a patch on
// a stone top more than EMPRESS_AI.hurtHeight above it would burn nobody. She lights none there; on her floor she does, as before.
import { beforeAll, describe, expect, it } from 'vitest';
import type { CharacterView, Level, SimContext } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { fireField } from '../shared/fire';
import { EMPRESS_AI, TUNE } from './empress';
import { court } from './testkit';

let base: Level;
beforeAll(() => {
  base = buildJourney(1, { arenas: ['A2'] });
}, 120_000);
/** Her second plinth, and a spot on her open floor (both in her real court on the journey). */
const PLINTH = { x: -28.75, z: 225.75 };
const FLOOR = { x: -20, z: 226 };

function rig() {
  const her = base.spawns.enemies.find((s) => s.kind === 'shogun' && s.boss === 'dragonEmpress')!;
  const level: Level = { ...base, spawns: { ...base.spawns, enemies: [{ ...her, pos: { ...her.pos } }] } };
  const y = (p: { x: number; z: number }) => probe.sim.physics.groundHeight(p.x, p.z, 60).y;
  const probe = court({ level, gates: 'swing' });
  const w = court({ level, gates: 'swing', playerAt: { ...FLOOR, y: y(FLOOR) } });
  w.engage();
  w.run(0.1);
  let top = -Infinity;
  for (const s of w.sim.level.solids as { box: Box3 }[]) if (PLINTH.x >= s.box.min.x && PLINTH.x <= s.box.max.x && PLINTH.z >= s.box.min.z && PLINTH.z <= s.box.max.z) top = Math.max(top, s.box.max.y);
  const E = w.empress as unknown as { ignite(c: SimContext, pos: Vec3, r: number, src?: string): number | null; boltLanded(c: SimContext, at: Vec3): void };
  const lit = () => w.events('fireZone', (p) => p.ownerId === w.empress.id).length;
  return { w, E, lit, top: { ...PLINTH, y: top }, floor: { ...FLOOR, y: y(FLOOR) } };
}

describe('her burning ground on raised stone', () => {
  it('the plinth is higher over the ground than her low fire reaches, and her floor is not', { timeout: 120_000 }, () => {
    const { w, top, floor } = rig();
    const over = (p: Vec3) => p.y - w.sim.physics.terrainHeight(p.x, p.z);
    console.log(`[raisedFire] plinth ${over(top).toFixed(2)} m over the ground, floor ${over(floor).toFixed(2)} m`);
    expect(over(top)).toBeGreaterThan(EMPRESS_AI.hurtHeight);
    expect(over(floor)).toBeLessThanOrEqual(EMPRESS_AI.hurtHeight);
  });
  it('no patch is lit on the plinth, by any of her fires; on the floor one is', { timeout: 120_000 }, () => {
    for (const src of ['fan', 'line', 'ring']) {
      const { w, E, lit, top, floor } = rig();
      expect(E.ignite(w.ctx(), top, 1.2, src), `${src} on the plinth`).toBeNull();
      expect(lit()).toBe(0);
      expect(fireField(w.sim.physics).views().length).toBe(0);
      expect(E.ignite(w.ctx(), floor, 1.2, src), `${src} on the floor`).not.toBeNull();
      expect(lit()).toBe(1);
    }
  });
  it('a bolt of her fan that lands on the plinth leaves no patch', { timeout: 120_000 }, () => {
    const { w, E, lit, top } = rig();
    E.boltLanded(w.ctx(), top);
    expect(lit()).toBe(0);
  });
});

describe('her view says when her fire is held back (CharacterView.fireHeldFor)', () => {
  it('present on exactly the steps her opening is active, counting down from punishWindow to 0; no fire of hers hits him on any of them', { timeout: 300_000 }, () => {
    const { w } = rig();
    const E = w.empress as unknown as { force: string | null; openingActive(t: number): boolean; view(): CharacterView; health: { heal(n: number): void } };
    const hits: number[] = [];
    w.sim.events.on('hit', (e) => {
      const x = e as { targetId: number; attackerId?: number; kind: string; damage: number };
      if (x.targetId === w.player.id && x.attackerId === w.empress.id && x.kind === 'enemyFire' && x.damage > 0) hits.push(w.sim.time);
    });
    let openings = 0, last: number | null = null;
    const held = new Set<number>();
    for (const pat of ['fan', 'line', 'ring']) {
      E.force = pat;
      w.run(14, undefined, () => {
        (w.player as unknown as { health: { heal(n: number): void } }).health.heal(9);
        const v = E.view(), at = w.sim.time, active = E.openingActive((w.empress as unknown as { lastTime: number }).lastTime);
        expect(v.fireHeldFor !== undefined, `at ${at.toFixed(3)}`).toBe(active);
        if (v.fireHeldFor !== undefined) {
          held.add((w.empress as unknown as { lastTime: number }).lastTime);
          expect(v.fireHeldFor).toBeGreaterThan(0);
          expect(v.fireHeldFor).toBeLessThanOrEqual(TUNE.punishWindow + 1e-9);
          if (last === null) openings++;
          else expect(v.fireHeldFor).toBeLessThan(last);
        }
        last = v.fireHeldFor ?? null;
      });
    }
    console.log(`[raisedFire] ${openings} openings, ${held.size} held steps, ${hits.length} fire hits on him outside them`);
    expect(openings).toBeGreaterThan(2);
    // (or the rule below would hold because her fire never hurts him at all)
    const outside = hits.filter((t) => ![...held].some((h) => Math.abs(h - t) < 1e-6));
    expect(outside.length, 'her fire does hit him outside her openings').toBeGreaterThan(0);
    for (const t of hits) expect([...held].some((h) => Math.abs(h - t) < 1e-6), `a fire hit at ${t.toFixed(3)} inside an opening`).toBe(false);
  });
});
