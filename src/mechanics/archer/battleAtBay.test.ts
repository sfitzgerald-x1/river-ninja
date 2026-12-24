// CORNERED IN A BATTLE: TURNS AT BAY (Mechanics Lead 521f54e0, d0e60ccb):
// Inside 6 m in a battle, an archer still steps back if she can (no draw while gaining distance).
// Once she has not gained distance for 2 s, she turns at bay: steps inside her guardBox if her cover or floor
// edge blocks her line, and opens her full draw asked of the battle's turn. Outside a battle: unchanged.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { box3, distXZ } from '../../core/math';
import { isOpenRail } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { WATCH_V2_ON } from '../../world/journey/watchV2On';
import { ARCHER } from '../shared/tuning';
import { arena, archerSpawn, at, flatLevel, solid } from './testkit';

const T = { timeout: 120_000 };

describe('cornered in a battle: turns at bay after 2 s without gaining distance (Lead 521f54e0)', () => {
  it('guard-box archer in a battle with player 3 m off and a rail behind her: opens a full draw within 2 s (+ turn wait)', T, () => {
    const rail = solid(box3(-3, 0, -1.2, 3, 0.95, -1.0), 'wood', { tag: 'cherry-walk-rail', slideTop: true });
    const base = flatLevel([rail]);
    const B = { groupId: 701, gap: 0.4, ground: [box3(-12, -2, -12, 12, 8, 12)] };
    const L: Level = { ...base, battles: [B] };
    const sp = archerSpawn(9851, at(0, 0, 0), 0, { groupId: 701, guardBox: box3(-1.2, -1, -1.0, 1.2, 4, 1.0) });
    const w = arena([sp], at(0, 0, 3.0), { level: L, player: 'stub' });
    w.run(0.05);
    w.alertAll();
    let firstDrawAt = Infinity;
    w.run(5.0, undefined, () => {
      Object.assign(w.player.pos, at(0, 0, 3.0));
      const e = w.events('enemyTelegraph', (q) => q.enemyId === 9851 && q.kind === 'shoot')[0];
      if (e && firstDrawAt === Infinity) firstDrawAt = w.sim.time;
    });
    const telegraphs = w.events('enemyTelegraph', (q) => q.enemyId === 9851 && q.kind === 'shoot');
    console.log(`[bat-atbay] cornered at 3 m: firstDrawAt=${firstDrawAt.toFixed(2)} s, draws=${telegraphs.length}`);
    expect(firstDrawAt, 'does not draw before 2 s').toBeGreaterThanOrEqual(1.95);
    expect(firstDrawAt, 'opens draw promptly after 2 s').toBeLessThanOrEqual(3.0);
    for (const e of telegraphs) expect(e.p.duration, 'full warning length').toBe(ARCHER.drawTelegraph);
  });

  it('with room behind her in a battle, she steps back and does NOT draw while gaining distance', T, () => {
    const base = flatLevel();
    const B = { groupId: 702, gap: 0.4, ground: [box3(-20, -2, -25, 20, 8, 25)] };
    const L: Level = { ...base, battles: [B] };
    const sp = archerSpawn(9852, at(0, 0, 0), 0, { groupId: 702 });
    const w = arena([sp], at(0, 0, 3.5), { level: L, player: 'stub' });
    const a = w.archers[0];
    w.run(0.05);
    w.alertAll();
    // Run 1.5 s while she actively retreats away from him
    w.run(1.5, undefined, () => { Object.assign(w.player.pos, at(0, 0, 3.5)); });
    const dAfter = distXZ(a.pos, w.player.pos);
    const draws = w.events('enemyTelegraph', (q) => q.enemyId === 9852 && q.kind === 'shoot').length;
    console.log(`[bat-atbay] open room retreat (1.5 s): d 3.5 -> ${dAfter.toFixed(2)} m, draws=${draws}`);
    expect(dAfter, 'she stepped back').toBeGreaterThan(5.0);
    expect(draws, 'no draw while gaining distance inside 6 m').toBe(0);
  });

  it('real Watch Case 1 (#2145 at (106.5, 60.4, 502.1)) & Case 2 (#2149 with player hanging at (105.6, 75.2, 499.2))', T, () => {
    const was = WATCH_V2_ON.on;
    WATCH_V2_ON.on = true;
    try {
      const L = buildJourney(1);
      for (const [label, id, spot, anim] of [
        ['Watch Case 1 (#2145 across 0.9 m cover)', 2145, at(106.5, 60.4, 502.1), 'idle'],
        ['Watch Case 2 (#2149 hanging under edge)', 2149, at(105.6, 75.2, 499.2), 'ledgeHang'],
      ] as const) {
        const sp = L.spawns.enemies.find((e) => e.id === id)!;
        const w = arena([structuredClone(sp)], { ...spot }, { level: L, player: 'stub' });
        const a = w.archers[0];
        if (anim === 'ledgeHang') {
          const origView = w.player.view.bind(w.player);
          w.player.view = () => ({ ...origView(), anim: 'ledgeHang' });
        }
        w.run(0.05);
        w.alertAll();
        let firstDrawAt = Infinity;
        w.run(6.5, undefined, () => {
          Object.assign(w.player.pos, spot);
          w.alertAll();
          const e = w.events('enemyTelegraph', (q) => q.enemyId === id && q.kind === 'shoot')[0];
          if (e && firstDrawAt === Infinity) firstDrawAt = w.sim.time;
        });
        const draws = w.events('enemyTelegraph', (q) => q.enemyId === id && q.kind === 'shoot').length;
        const rels = w.releases(id).length;
        const hasLineNow = w.sim.physics.lineOfSight({ x: a.pos.x, y: a.pos.y + 1.35, z: a.pos.z }, { x: spot.x, y: spot.y + 1.02, z: spot.z }, isOpenRail);
        const gb = sp.guardBox!;
        const floor = w.sim.physics.groundHeight(a.pos.x, a.pos.z, a.pos.y + 0.6).solid?.box;
        const boxInfo = `box x=[${gb.min.x.toFixed(1)}..${gb.max.x.toFixed(1)}] z=[${gb.min.z.toFixed(1)}..${gb.max.z.toFixed(1)}]` +
          (floor ? `, floor x=[${floor.min.x.toFixed(1)}..${floor.max.x.toFixed(1)}] z=[${floor.min.z.toFixed(1)}..${floor.max.z.toFixed(1)}]` : '');
        const reason = draws > 0 ? `drew at ${firstDrawAt.toFixed(2)} s (rels=${rels})` : !hasLineNow ? `no line in her box (${boxInfo}), role=${a.debug().role}` : `role=${a.debug().role}`;
        console.log(`[bat-atbay] ${label}: a=(${a.pos.x.toFixed(1)},${a.pos.y.toFixed(1)},${a.pos.z.toFixed(1)}) -> ${reason}`);
        if (id === 2145) {
          expect(draws, `${label}: must draw`).toBeGreaterThan(0);
          expect(firstDrawAt, `${label}: within 4 s after 2 s`).toBeLessThanOrEqual(6.0);
        } else if (draws > 0) {
          expect(firstDrawAt, `${label}: within 4 s after 2 s`).toBeLessThanOrEqual(6.0);
        }
      }
    } finally { WATCH_V2_ON.on = was; }
  });
});
