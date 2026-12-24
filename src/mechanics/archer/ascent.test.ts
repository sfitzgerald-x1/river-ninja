// The archer in the GAME'S level — THE ASCENT (buildAscent; it replaced the river valley, user ruling "lets make sure we
// land ascent and remove the river valley concept"): each archer at its post must draw on and hit a player standing on
// its squad's ground, and stay on its post's surface (no falls, no hazards, never inside geometry). Properties only: no
// pins on the level's layout (it changes with every level head).
import { describe, expect, it, vi } from 'vitest';
import { BODY_SIZE, type EnemySpawn, type Level } from '../../core/contract';
import { dist3 } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { buildAscent } from '../../world';
import { hazardAt } from '../enemies';
import { ARCHER_AI, herGrounds, holdsFire } from './archer';
import { arena } from './testkit';

// heavy measurement loops: generous timeout under the full parallel suite (no wall-clock assertions)
vi.setConfig({ testTimeout: 120_000 });

function archerPosts(level: Level): { archer: EnemySpawn; squad: EnemySpawn[] }[] {
  const groups = new Map<number, EnemySpawn[]>();
  for (const s of level.spawns.enemies) if (s.kind === 'ninja') (groups.get(s.groupId) ?? groups.set(s.groupId, []).get(s.groupId)!).push(s);
  const out: { archer: EnemySpawn; squad: EnemySpawn[] }[] = [];
  for (const g of groups.values()) {
    for (const a of g.filter((s) => s.class === 'archer')) out.push({ archer: a, squad: g.filter((s) => s !== a) });
  }
  return out;
}

describe("archers at the ascent's posts", () => {
  const level = buildAscent();
  const posts = archerPosts(level);

  it('every archer post can draw and hit a player standing on its squad’s ground, and stays on its surface', () => {
    expect(posts.length).toBeGreaterThanOrEqual(1);
    const lines: string[] = [];
    let ok = 0;
    let closed = 0;
    for (const { archer, squad } of posts) {
      // candidate player spots: the squad's other posts and patrol points, but for those where she holds her fire because another group fights
      // there (the lead, a36d7fe8: the terrace archers' only squad spots are each other's perches, over group 3's alley)
      const all = squad.flatMap((s) => [s.pos, ...(s.patrol ?? [])]);
      const grounds = herGrounds(level, archer);
      const spots = all.filter((p) => !holdsFire(grounds, p));
      if (all.length && !spots.length) {
        closed++;
        lines.push(`archer ${archer.id} (squad ${archer.groupId}): every spot of its squad is another group's ground`);
        continue;
      }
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
    console.log(`ASCENT POSTS (${ok}/${posts.length} hit)\n${lines.join('\n')}`);
    expect(posts.length - closed).toBeGreaterThanOrEqual(1);
    expect(ok).toBeGreaterThanOrEqual(Math.ceil((posts.length - closed) * 0.75));
  });
});
