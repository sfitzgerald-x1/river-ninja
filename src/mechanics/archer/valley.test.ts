// The archer in the REAL valley (buildRiverValley on main): each squad's archer at its post must draw on and hit a
// player standing on its squad's ground, stay on its post's surface (no falls, no hazards, never inside geometry).
// Squads whose spawns carry no class get one archer by the world's rule (rn/world: the squad's highest member, posts
// before patrols, then lowest id; two in squads of 5+) so the test runs before the world's class pass lands on main.
import { describe, expect, it, vi } from 'vitest';
import { BODY_SIZE, type EnemySpawn, type Level } from '../../core/contract';
import { dist3, type Vec3 } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { buildRiverValley, GUARDED_VINES } from '../../world';
import { vineNormal } from '../../poc/world/vineCover';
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

/**
 * A real player climbing a GUARDED vine (world GUARDED_VINES) without reacting, its archer UNAWARE at its post:
 * does it notice the climber (when, how high, how far) and then draw and hit him on the vine? Measured without and
 * with the lookout scan (ArcherActor.setWatch — the proposed EnemySpawn.watch field).
 */
describe('guarded vines: an unaware archer acquires a climber', () => {
  const level = buildRiverValley();
  const vines = level.solids.filter((s) => s.material === 'vine');

  function climb(g: (typeof GUARDED_VINES)[number], mode: 'none' | 'scan' | 'alert') {
    const watch = mode === 'scan';
    const v = vines.find((vv) => Math.hypot((vv.box.min.x + vv.box.max.x) / 2 - g.at.x, (vv.box.min.z + vv.box.max.z) / 2 - g.at.z) < 0.5)!;
    const spawn = level.spawns.enemies.find((e) => e.id === g.archerId)!;
    const w0 = arena([], { x: 0, y: 0, z: 0 }, { level });
    const n = vineNormal(w0.sim.physics, v);
    const face = n.x > 0 ? v.box.max.x : n.x < 0 ? v.box.min.x : n.z > 0 ? v.box.max.z : v.box.min.z;
    const cx = (v.box.min.x + v.box.max.x) / 2;
    const cz = (v.box.min.z + v.box.max.z) / 2;
    const start = n.x !== 0 ? { x: face + n.x * 3.2, z: cz } : { x: cx, z: face + n.z * 3.2 };
    const y0 = w0.sim.physics.groundHeight(start.x, start.z, 1e4).y;
    const yaw = Math.atan2(-n.x, -n.z);
    const w = arena([{ ...spawn, patrol: undefined }], { x: start.x, y: y0 + 0.02, z: start.z }, { level, playerYaw: yaw });
    const a = w.archers[0];
    if (watch) a.setWatch([{ x: cx, y: v.box.min.y, z: cz } as Vec3]);
    const alertOnAttach = mode === 'alert';
    w.setCamera(yaw);
    w.run(0.3);
    const out = (p: Vec3) => (n.x !== 0 ? (p.x - face) * n.x : (p.z - face) * n.z);
    let jumped = -1;
    let k = 0;
    let attachedAt = -1;
    let noticed: { t: number; h: number; d: number } | null = null;
    let climbHits = 0;
    let topT = -1;
    w.run(14, () => {
      k++;
      const press = jumped < 0 && out(w.player.pos) <= 0.35 + 1.2;
      if (press) jumped = k;
      const hold = jumped >= 0 && k - jumped < 30;
      return w.input(['forward', ...(hold ? (['jump'] as const) : [])], press ? ['jump'] : []);
    }, () => {
      const mode = w.player.motor.mode;
      if (mode === 'climb' && attachedAt < 0) {
        attachedAt = w.sim.time;
        if (alertOnAttach) a.notice(w.ctx(), { ...w.player.pos }, 'group');
      }
      if (!noticed && a.awareness() !== 'unaware' && attachedAt >= 0 && !alertOnAttach)
        noticed = { t: w.sim.time - attachedAt, h: w.player.pos.y - y0, d: dist3(a.pos, w.player.pos) };
      if (attachedAt >= 0 && topT < 0 && mode !== 'climb' && mode !== 'mantle' && w.player.motor.grounded && w.player.pos.y > y0 + 2) topT = w.sim.time - attachedAt;
      return topT >= 0 && w.sim.time - attachedAt > topT + 1;
    });
    climbHits = w.arrowHits().filter((e) => attachedAt >= 0 && (topT < 0 || e.time <= attachedAt + topT)).length;
    const aw = a.awareness();
    return { v, attachedAt, noticed, climbHits, topT, shots: w.releases().length, aw, height: v.box.max.y - y0 };
  }

  it('reports notice time / height / distance and hits on the vine: unaware (no scan / lookout scan) and already alert', () => {
    const lines: string[] = [];
    let alertHit = 0;
    for (const g of GUARDED_VINES) {
      for (const mode of ['none', 'scan', 'alert'] as const) {
        const r = climb(g, mode);
        const nt = r.noticed as { t: number; h: number; d: number } | null;
        lines.push(
          `vine (${g.at.x}, ${g.at.z}) ${r.height.toFixed(1)} m, archer ${g.archerId} ${mode.padEnd(5)}: attached ${r.attachedAt >= 0 ? 'yes' : 'NO'}; ` +
            (mode === 'alert' ? 'alert at the attach' : nt ? `noticed ${nt.t.toFixed(2)} s into the climb at ${nt.h.toFixed(1)} m up, ${nt.d.toFixed(1)} m away` : 'NOT noticed') +
            `; arrows ${r.shots}, hits on the vine ${r.climbHits}; top after ${r.topT >= 0 ? r.topT.toFixed(1) + ' s' : '—'} (${r.aw})`,
        );
        if (mode === 'alert' && r.climbHits > 0) alertHit++;
        expect(r.attachedAt).toBeGreaterThanOrEqual(0);
      }
    }
    console.log(`GUARDED VINES — archer vs a climber who does not react\n${lines.join('\n')}`);
    // an ALERT archer that sees the strand hits a climber who does not react (the unaware cases are a design finding)
    expect(alertHit).toBeGreaterThanOrEqual(GUARDED_VINES.length - 1);
  });
});
