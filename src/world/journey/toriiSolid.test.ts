// WHOLE-MAP TORII SOLIDITY PROOF (toriiSolid.ts), seeds 1-3:
// Every drawn torii on the entire journey has round solid colliders on both posts from ground to beam (within drawn
// thickness + 15 cm), overhead beams block jumping/wall-running through without creating perches, full passage width
// stays open, posts stop projectiles & player cleanly without trapping a body on the pond stair, and solids <= 6,800.
import { describe, expect, it } from 'vitest';
import { emptyInput } from '../../core/input';
import { FIXED_DT } from '../../core/contract';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { buildJourney } from '../ascent/journey';
import { TORII } from '../ascent/kit';
import { stairWedgeProblems } from '../ascent/validate';
import { bodySurvey } from '../bodySurvey';
import { LEG_BUDGET } from '../relief';
import { TORII_SOLID as W } from './toriiSolid';

const T = 600_000;

describe('every torii on the journey has solid round posts and clear passages', () => {
  for (const seed of [1, 2, 3]) {
    it(`seed ${seed}: every drawn torii has both round posts solid from ground to beam`, () => {
      const L = buildJourney(seed);
      expect(L.solids.length, 'map solids within budget').toBeLessThanOrEqual(LEG_BUDGET.map.solids);
      const torii = L.decor.filter((d) => d.kind === 'torii');
      expect(torii.length).toBeGreaterThanOrEqual(40);
      const missing: string[] = [];
      for (const d of torii) {
        const sc = d.scale;
        const cx = Math.cos(d.yaw), cz = -Math.sin(d.yaw);
        const drawnR = (TORII.postD * sc) / 2;
        for (const side of [-1, 1] as const) {
          const px = d.pos.x + cx * side * TORII.postX * sc;
          const pz = d.pos.z + cz * side * TORII.postX * sc;
          const post = L.solids.find(
            (s) =>
              (s.tag === 'torii-post' || s.tag === 'ronin-post') &&
              s.shape === 'cylinder' &&
              Math.hypot((s.box.min.x + s.box.max.x) / 2 - px, (s.box.min.z + s.box.max.z) / 2 - pz) < 0.35 &&
              s.box.min.y <= d.pos.y + 0.5 &&
              s.box.max.y >= d.pos.y + W.minPostH * sc,
          );
          if (!post) {
            missing.push(`torii ${d.id} @(${d.pos.x.toFixed(1)},${d.pos.y.toFixed(1)},${d.pos.z.toFixed(1)}) side=${side}`);
          } else {
            const solidR = (post.box.max.x - post.box.min.x) / 2;
            expect(solidR - drawnR, `torii ${d.id} post radius within +15 cm`).toBeLessThanOrEqual(0.15 + 1e-6);
          }
        }
      }
      expect(missing, 'no torii missing a solid round post').toEqual([]);
    }, T);
  }

  it('seed 1: pond stair torii posts stop player & projectiles, beams block jumps without perches, passage is wide open, and 0 stuck drops', () => {
    const L = buildJourney(1);
    const ph = new PhysicsWorld(L);
    expect(stairWedgeProblems(L)).toEqual([]);

    // 1. All 3 pond-stair torii (-38, -75.5/-70.5/-65.5) have 2 round non-climbable slideTop posts + 1 slideTop overhead beam
    const pondZs = [-75.5, -70.5, -65.5];
    for (const z of pondZs) {
      const posts = L.solids.filter((s) => s.tag === 'torii-post' && Math.abs((s.box.min.z + s.box.max.z) / 2 - z) < 0.4 && Math.abs((s.box.min.x + s.box.max.x) / 2 + 38) < 3.5);
      expect(posts.length, `2 posts at z=${z}`).toBe(2);
      for (const p of posts) {
        expect(p.shape).toBe('cylinder');
        expect(p.climbable).toBe(false);
        expect(p.slideTop).toBe(true);
      }
      const left = Math.min(...posts.map((p) => p.box.max.x));
      const right = Math.max(...posts.map((p) => p.box.min.x));
      expect(right - left, `clear passage width at z=${z} >= 3.8 m`).toBeGreaterThanOrEqual(3.8);

      const beam = L.solids.find((s) => s.tag === 'torii-top' && Math.abs((s.box.min.z + s.box.max.z) / 2 - z) < 0.5 && Math.abs((s.box.min.x + s.box.max.x) / 2 + 38) < 1);
      expect(beam, `overhead beam at z=${z}`).toBeDefined();
      expect(beam!.climbable).toBe(false);
      expect(beam!.slideTop).toBe(true);
    }

    // 2. Raycast (shuriken/arrow line) is stopped by the east post at (-35.68, 16.5, -75.5) and passes cleanly down the centre (-38)
    const hitPost = ph.raycast({ x: -35.68, y: 16.5, z: -78.0 }, { x: -35.68, y: 16.5, z: -73.0 });
    expect(hitPost?.solid?.tag, 'projectile stops on torii post').toBe('torii-post');
    const clearMid = ph.raycast({ x: -38.0, y: 17.5, z: -78.0 }, { x: -38.0, y: 17.5, z: -73.0 });
    expect(clearMid, 'centre passage clear').toBeNull();

    // 3. Real player running into the east post at (-35.68, -75.5) is stopped/deflected and never passes through it
    const M = { ...L, spawns: { ...L.spawns, player: { x: -35.68, y: 15.2, z: -77.2 }, enemies: [] } };
    const sim = new Sim(M);
    const player = components.createPlayer(sim, M);
    for (let k = 0; k < 45; k++) {
      const inp = emptyInput();
      inp.move = { x: 0, y: 1 };
      inp.cameraYaw = 0;
      sim.step(inp, FIXED_DT);
    }
    // Player did not clip through the post centre (-35.68, -75.5)
    expect(Math.hypot(player.pos.x - -35.68, player.pos.z - -75.5), 'player stays outside post cylinder').toBeGreaterThanOrEqual(0.45);

    // 4. Zero shrines or enemy spawns inside any added post
    const addedPosts = L.solids.filter((s) => s.id <= W.firstId && s.id >= W.lastId && (s.tag === 'torii-post' || s.tag === 'ronin-post'));
    for (const p of addedPosts) {
      for (const c of L.checkpoints) {
        expect(Math.hypot((p.box.min.x + p.box.max.x) / 2 - c.pos.x, (p.box.min.z + p.box.max.z) / 2 - c.pos.z)).toBeGreaterThan(2);
      }
      for (const e of L.spawns.enemies) {
        expect(Math.hypot((p.box.min.x + p.box.max.x) / 2 - e.pos.x, (p.box.min.z + p.box.max.z) / 2 - e.pos.z)).toBeGreaterThan(1.5);
      }
    }

    // 5. Real bodySurvey across both sides of the pond stair: 0 stuck drops
    for (const area of [
      { x0: -36.5, x1: -33.25, z0: -79.25, z1: -63.5 },
      { x0: -42.75, x1: -39.5, z0: -79.25, z1: -63.5 },
    ]) {
      const r = bodySurvey(L, area, 0.5);
      expect(r.stuck, '0 stuck drops along pond stair').toEqual([]);
    }
  }, T);
});
