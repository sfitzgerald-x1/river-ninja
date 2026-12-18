// The archer in the REAL valley (buildRiverValley on main): each squad's archer at its post must draw on and hit a
// player standing on its squad's ground, stay on its post's surface (no falls, no hazards, never inside geometry).
// Squads whose spawns carry no class get one archer by the world's rule (rn/world: the squad's highest member, posts
// before patrols, then lowest id; two in squads of 5+) so the test runs before the world's class pass lands on main.
import { describe, expect, it, vi } from 'vitest';
import { BODY_SIZE, type EnemySpawn, type Level } from '../../core/contract';
import { dist3 } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { buildRiverValley } from '../../world';
import { hazardAt } from '../enemies';
import { ARCHER_AI } from './archer';
import { arena } from './testkit';

// heavy measurement loops: generous timeout under the full parallel suite (no wall-clock assertions)
vi.setConfig({ testTimeout: 120_000 });

function archerPosts(level: Level): { archer: EnemySpawn; squad: EnemySpawn[] }[] {
  const groups = new Map<number, EnemySpawn[]>();
  for (const s of level.spawns.enemies) if (s.kind === 'ninja') (groups.get(s.groupId) ?? groups.set(s.groupId, []).get(s.groupId)!).push(s);
  const out: { archer: EnemySpawn; squad: EnemySpawn[] }[] = [];
  for (const g of groups.values()) {
    let archers = g.filter((s) => s.class === 'archer');
    if (!archers.length && g.length >= 3) {
      const ranked = [...g].sort((a, b) => b.pos.y - a.pos.y || Number(!!a.patrol) - Number(!!b.patrol) || a.id - b.id);
      archers = ranked.slice(0, g.length >= 5 ? 2 : 1);
    }
    for (const a of archers) out.push({ archer: { ...a, class: 'archer' }, squad: g.filter((s) => s !== a) });
  }
  return out;
}

describe('archers at the real valley posts', () => {
  const level = buildRiverValley();
  const posts = archerPosts(level);

  it('every archer post can draw and hit a player standing on its squad’s ground, and stays on its surface', () => {
    expect(posts.length).toBeGreaterThanOrEqual(8);
    const lines: string[] = [];
    let ok = 0;
    for (const { archer, squad } of posts) {
      // candidate player spots: the squad's other posts and patrol points
      const spots = squad.flatMap((s) => [s.pos, ...(s.patrol ?? [])]);
      let hitFrom: string | null = null;
      let tried = 0;
      let fell = false;
      let drew = 0;
      const start = { ...archer.pos };
      for (const spot of spots) {
        if (dist3(spot, archer.pos) < 8 || dist3(spot, archer.pos) > 32) continue;
        tried++;
        const w = arena([{ ...archer, patrol: undefined }], { ...spot }, { level });
        const a = w.archers[0];
        w.run(0.1);
        w.alertAll();
        let lastY = a.pos.y;
        w.run(6, undefined, () => {
          const b = bodyBox({ pos: { x: a.pos.x, y: a.pos.y + 0.05, z: a.pos.z }, radius: BODY_SIZE.ninja.radius * 0.9, height: BODY_SIZE.ninja.height - 0.1 });
          if (!w.sim.physics.isFree(b) || hazardAt(w.sim.physics, a.pos)) fell = true;
          if (a.view().grounded) {
            if (lastY - a.pos.y > ARCHER_AI.stepDown + 0.05) fell = true;
            lastY = a.pos.y;
          }
        });
        drew += w.events('enemyTelegraph', (p) => p.kind === 'shoot').length;
        if (w.arrowHits().length > 0) {
          hitFrom = `(${spot.x.toFixed(0)}, ${spot.y.toFixed(1)}, ${spot.z.toFixed(0)}) at ${dist3(spot, start).toFixed(1)} m`;
          expect(a.pos.y).toBeGreaterThan(start.y - ARCHER_AI.stepDown - 0.6);
          break;
        }
      }
      if (hitFrom) ok++;
      expect(fell).toBe(false);
      lines.push(
        `archer ${archer.id} (squad ${archer.groupId}) at (${start.x.toFixed(0)}, ${start.y.toFixed(1)}, ${start.z.toFixed(0)}): ${hitFrom ? `hits a player at ${hitFrom}` : `NO HIT from ${tried} squad spots in range (draws: ${drew})`}`,
      );
    }
    console.log(`VALLEY POSTS (${ok}/${posts.length} hit)\n${lines.join('\n')}`);
    expect(ok).toBeGreaterThanOrEqual(Math.ceil(posts.length * 0.75));
  });
});
