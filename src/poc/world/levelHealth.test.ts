// Level health of the river valley with the REAL mechanics: tree trunk contact, the player motor driving the declared
// main route (climbs started by a jump), and the ninja squads patrolling among the trunks. In-memory (no browser).
import { describe, expect, it } from 'vitest';
import type { EnemySpawn, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, yawOf } from '../../core/math';
import { Sim } from '../../core/sim';
import { createCombatKit } from '../../mechanics/combat';
import { createNinja } from '../../mechanics/enemies';
import { createPlayer } from '../../mechanics/player';
import { spawnEnemies } from '../../mechanics/shared/enemy';
import { buildRiverValley, MAIN_ROUTE, polyDist } from '../../world';
import { driveRoute } from './routeDriver';

const level = buildRiverValley();
const settle = (sim: Sim, n = 30) => {
  for (let k = 0; k < n; k++) sim.step(emptyInput(), FIXED_DT);
};

/** 24 trunks spread over the valley, each standing alone on gentle ground (no other solid within 6 m). */
function sampleTrunks(sim: Sim): Solid[] {
  const phys = sim.physics;
  const ok = level.solids.filter((s) => {
    if (s.tag !== 'trunk') return false;
    const cx = (s.box.min.x + s.box.max.x) / 2;
    const cz = (s.box.min.z + s.box.max.z) / 2;
    if (phys.querySolids(box3(cx - 6, -1e4, cz - 6, cx + 6, 1e4, cz + 6)).length > 1) return false;
    if (phys.waterAt(cx, cz)) return false;
    for (let a = 0; a < 8; a++) if (phys.terrain.slopeDeg(cx + Math.sin(a * 0.785) * 3.5, cz + Math.cos(a * 0.785) * 3.5) > 20) return false;
    return true;
  });
  // spread: sort into a 6 × 4 grid of x/z bins over the map and take one per bin (fill from the rest)
  const picked: Solid[] = [];
  const bins = new Map<string, Solid>();
  for (const s of ok) {
    const k = `${Math.floor(((s.box.min.x + 300) / 600) * 6)},${Math.floor(((s.box.min.z + 300) / 600) * 4)}`;
    if (!bins.has(k)) bins.set(k, s);
  }
  picked.push(...bins.values());
  for (const s of ok) if (picked.length < 24 && !picked.includes(s)) picked.push(s);
  return picked.slice(0, 24);
}

describe('level health with real actors', () => {
  it('tree contact: the real player walking into 24 trunks from 8 directions reaches the trunk box (gap ≤ 0.02 m), never inside it', () => {
    const sim = new Sim(structuredClone(level));
    const player = createPlayer({ spawn: level.spawns.player, yaw: 0 });
    sim.add(player);
    settle(sim);
    const trunks = sampleTrunks(sim);
    expect(trunks.length).toBe(24);
    const bad: string[] = [];
    for (const t of trunks) {
      const cx = (t.box.min.x + t.box.max.x) / 2;
      const cz = (t.box.min.z + t.box.max.z) / 2;
      for (let d = 0; d < 8; d++) {
        const a = (d * Math.PI) / 4;
        const sx = cx + Math.sin(a) * 3.2;
        const sz = cz + Math.cos(a) * 3.2;
        const ctx = sim.context(emptyInput(), FIXED_DT);
        const yaw = yawOf({ x: cx - sx, y: 0, z: cz - sz });
        player.teleport({ x: sx, y: sim.physics.groundHeight(sx, sz).y + 0.02, z: sz }, ctx, yaw);
        settle(sim, 5);
        let minGap = Infinity;
        let inside = false;
        for (let k = 0; k < 150; k++) {
          const i = emptyInput();
          i.down.forward = true;
          i.move = { x: 0, y: 0.6 }; // a walk: a slow approach (≈ 3.5 m/s), no wall run
          i.cameraYaw = yaw;
          sim.step(i, FIXED_DT);
          const b = player.bounds();
          // beside the stem only (a climb that tops the trunk and steps off its 0.7 m top is not a side contact)
          if (b.max.y <= t.box.min.y || b.min.y >= t.box.max.y - 0.1) continue;
          const gx = Math.max(t.box.min.x - b.max.x, b.min.x - t.box.max.x);
          const gz = Math.max(t.box.min.z - b.max.z, b.min.z - t.box.max.z);
          const gap = Math.max(gx, gz);
          if (gap < -1e-3) inside = true;
          minGap = Math.min(minGap, gap);
          // the approach ends at contact (today's motor may then climb; after the climb change it just stands there)
          if (gap <= 0.02) break;
        }
        if (inside) bad.push(`trunk ${t.id} from ${d * 45}°: body inside the trunk box`);
        else if (!(minGap <= 0.02)) bad.push(`trunk ${t.id} from ${d * 45}°: stopped ${minGap.toFixed(3)} m short of the trunk box`);
      }
    }
    expect(bad).toEqual([]);
  }, 120000);

  it('the real player drives the whole main route (climbs started by a jump): every leg, every checkpoint, no damage', () => {
    const sim = new Sim(structuredClone(level));
    const kit = createCombatKit();
    const player = createPlayer({ spawn: level.spawns.player, yaw: level.spawns.playerYaw, combat: kit.combat });
    sim.add(player);
    settle(sim);
    const r = driveRoute(sim, player, MAIN_ROUTE);
    console.log(`main route: ${r.legs}/${MAIN_ROUTE.length - 1} legs in ${(r.steps * FIXED_DT).toFixed(0)} s sim, checkpoints ${r.checkpoints.join(',')}, hp ${r.hp}`);
    expect(r.failure).toBeNull();
    expect(new Set(r.checkpoints).size).toBe(level.checkpoints.length);
    expect(r.damage).toBe(0);
  }, 60000);

  it('every ninja squad patrols 20 s among the trunks: no straying > 3 m, no solid overlap, never stuck', () => {
    const sim = new Sim(structuredClone(level));
    const kit = createCombatKit();
    spawnEnemies(sim.level, { ninja: createNinja }, { shuriken: kit.shuriken }, (a) => sim.add(a));
    sim.player = null;
    const spawns = new Map(level.spawns.enemies.map((s) => [s.id, s]));
    const ninjas = sim.actors.filter((a) => a.kind === 'ninja');
    const loop = (s: EnemySpawn): [number, number][] => {
      const p = (s.patrol ?? [s.pos]).map((q) => [q.x, q.z] as [number, number]);
      return p.length > 1 ? [...p, p[0]] : [p[0], [p[0][0] + 0.01, p[0][1]]];
    };
    const hist = new Map<number, { x: number; z: number }[]>(ninjas.map((n) => [n.id, []]));
    const bad: string[] = [];
    for (let k = 0; k < 20 / FIXED_DT; k++) {
      sim.step(emptyInput(), FIXED_DT);
      for (const n of ninjas) {
        const s = spawns.get(n.id)!;
        const stray = polyDist(loop(s), n.pos.x, n.pos.z);
        if (stray > 3) bad.push(`ninja ${n.id} strays ${stray.toFixed(1)} m`);
        const b = n.bounds();
        if (sim.physics.querySolids(box3(b.min.x + 0.05, b.min.y + 0.05, b.min.z + 0.05, b.max.x - 0.05, b.max.y - 0.05, b.max.z - 0.05)).length) bad.push(`ninja ${n.id} inside a solid`);
        if (k % 30 === 0) hist.get(n.id)!.push({ x: n.pos.x, z: n.pos.z });
      }
    }
    for (const n of ninjas) {
      if (!spawns.get(n.id)!.patrol) continue;
      const h = hist.get(n.id)!;
      for (let i = 16; i < h.length; i++) {
        let walked = 0;
        for (let k = i - 15; k <= i; k++) walked += Math.hypot(h[k].x - h[k - 1].x, h[k].z - h[k - 1].z);
        if (walked < 0.5) {
          bad.push(`ninja ${n.id} stuck for 8 s near (${h[i].x.toFixed(1)}, ${h[i].z.toFixed(1)})`);
          break;
        }
      }
    }
    expect([...new Set(bad)].slice(0, 10)).toEqual([]);
  }, 60000);
});
