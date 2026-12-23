// THE SILENT STRIP (the lead, cc854da5): archer 2051 does not draw at a player who stands within 13 m of the ambush circle of the white 2053. Is that a
// place to throw at her from for nothing? He stands still there, outside the circle, and throws a star every 3 s for a minute; the real white is in it.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type EnemySpawn } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { SUMMER_WOOD, summerSwitches } from '../../world/journey/summerWood';
import { stealthOf } from '../shared/perception';
import { yawToward } from '../shared/targeting';
import { arena } from './testkit';

describe('archer 2051 and a thrower in the silent strip', () => {
  it('no stretch of 10 s in which his stars land on her and nothing of hers or of the white begins', { timeout: 1_800_000 }, () => {
    const undo = summerSwitches(true);
    const four = SUMMER_WOOD.quiet as unknown as { on: boolean };
    const was = four.on;
    four.on = true;
    const L = buildJourney(1);
    four.on = was;
    undo();
    const her = L.spawns.enemies.find((e) => e.id === 2051)!;
    const white = L.spawns.enemies.find((e) => e.id === 2053)!;
    expect(her.guardBox).toBeDefined();
    const c = white.ambush!;
    const probe = arena([structuredClone(her)], her.pos, { level: L, player: 'stub' });
    const ph = probe.sim.physics;
    const bow = { x: her.pos.x, y: her.pos.y + 1.35, z: her.pos.z };
    const all: Vec3[] = [];
    for (let z = 44; z <= 58; z += 0.5)
      for (let x = -6; x <= 17; x += 0.5) {
        const y = ph.groundHeight(x, z, her.pos.y + 4).y;
        const p = { x, y, z };
        if (Math.hypot(x - c.at.x, z - c.at.z) <= c.radius + 0.5 || !probe.archers[0].inNoDrawZone(probe.ctx(), p)) continue;
        if (ph.lineOfSight({ x, y: y + 1.2, z }, bow) && ph.lineOfSight({ x, y: y + 0.6, z }, { x, y: y + 1.8, z })) all.push(p);
      }
    console.log(`[strip] ${all.length} places in the silent strip with a line to her stand`);
    expect(all.length).toBeGreaterThan(0);
    const places = Array.from({ length: Math.min(10, all.length) }, (_, i) => all[Math.floor(((i + 0.5) * all.length) / Math.min(10, all.length))]);
    const worst: string[] = [];
    let landed = 0;
    const both: string[] = [];
    // (standing still; and running to and fro, 6 m away from the circle and back: the white listens for a run)
    for (const runs of [false, true])
      for (const p of places) {
        const spawn: EnemySpawn = structuredClone(her);
        const off = Math.hypot(p.x - c.at.x, p.z - c.at.z), out = { x: (p.x - c.at.x) / off, z: (p.z - c.at.z) / off };
        let away = true;
        const w = arena([spawn, structuredClone(white)], { x: p.x, y: p.y + 0.05, z: p.z }, { level: L, playerYaw: yawToward(p, her.pos) });
        const a = w.archers[0];
        const pale = w.enemies.find((e) => e.id === 2053)!;
        type Hp = { health: { heal(n: number): void } };
        let next = 1, hits = 0, lost = 0, since = -1, longest = 0, moved = 0, rose = -1, first = -1, begun = 0, whiteBegun = 0, hid = 0, saw = 0, steps = 0;
        w.run(60, (t) => {
          // (he aims at her chest from behind his shoulder: facing her alone, he threw 400 stars under her stand)
          const from = { x: w.player.pos.x, y: w.player.pos.y + 1.5, z: w.player.pos.z };
          const d = { x: a.pos.x - from.x, y: a.pos.y + 1 - from.y, z: a.pos.z - from.z }, l = Math.hypot(d.x, d.y, d.z);
          const u = { x: d.x / l, y: d.y / l, z: d.z / l };
          w.setCamera(yawToward(w.player.pos, a.pos));
          const i = w.input([], t < next ? [] : ['throw']);
          if (runs) {
            // (he looks at her and runs across his view: world direction into the stick)
            const gone = (w.player.pos.x - p.x) * out.x + (w.player.pos.z - p.z) * out.z;
            if (gone > 6) away = false;
            else if (gone < 0) away = true;
            const s = away ? 1 : -1, y = yawToward(w.player.pos, a.pos), f = { x: Math.sin(y), z: Math.cos(y) };
            i.move = { x: s * (out.z * f.x - out.x * f.z), y: s * (out.x * f.x + out.z * f.z) };
          }
          i.cameraPos = { x: from.x - u.x * 0.5, y: from.y - u.y * 0.5, z: from.z - u.z * 0.5 };
          i.aimDir = u;
          i.cameraPitch = Math.asin(u.y);
          if (t >= next) next += 3;
          return i;
        }, () => {
          const t = w.sim.time;
          const struck = w.events('hit', (e) => e.targetId === 2051);
          for (const h of struck.slice(hits)) lost += Number(h.p.damage) || 0;
          if (struck.length > hits && since < 0) since = t;
          hits = struck.length;
          const mine = w.events('enemyTelegraph', (e) => e.enemyId === 2051).length, his = w.events('enemyTelegraph', (e) => e.enemyId === 2053).length;
          if (mine > begun || his > whiteBegun) {
            if (first < 0) first = t;
            since = -1;
          }
          begun = mine;
          whiteBegun = his;
          if (since >= 0) longest = Math.max(longest, t - since);
          if (rose < 0 && pale.awareness() === 'alert') rose = t;
          moved = Math.max(moved, Math.hypot(w.player.pos.x - p.x, w.player.pos.z - p.z));
          steps++;
          if (stealthOf(w.player).hidden) hid++;
          if ((a as unknown as { seen: boolean }).seen) saw++;
          (a as unknown as Hp).health.heal(99);
          (w.player as unknown as Hp).health.heal(9);
        });
        landed += hits;
        // (her draw and a warning of the white's open at the same moment: never two groups at once)
        const open = (id: number) => w.events('enemyTelegraph', (e) => e.enemyId === id).map((e) => [e.time, e.time + Number(e.p.duration)] as const);
        const same = open(2051).flatMap(([a0, a1]) => open(2053).filter(([b0, b1]) => b0 < a1 && a0 < b1).map(([b0]) => Math.max(a0, b0)));
        const caught = w.events('projectileImpact', (e) => e.onEntity !== true).slice(0, 1).map((e) => e.p.pos as Vec3).map((q) => `(${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`)[0] ?? 'none';
        const thrown = w.events('throw', (e) => e.ownerId === w.player.id).length;
        const what = `${runs ? 'he runs' : 'he stands'}, he at (${p.x.toFixed(1)}, ${p.z.toFixed(1)}), ${Math.hypot(p.x - her.pos.x, p.z - her.pos.z).toFixed(1)} m from her stand, ${(Math.hypot(p.x - c.at.x, p.z - c.at.z) - c.radius).toFixed(1)} m outside the circle`;
        console.log(`[strip] ${what}: ${thrown} stars, ${hits} land (the first that did not ended at ${caught}), ${lost.toFixed(0)} health lost in all; she begins ${begun}, the white ${whiteBegun}, the first after ${first < 0 ? 'never' : `${first.toFixed(1)} s`}; the white alert ${rose < 0 ? 'never' : `after ${rose.toFixed(1)} s`}; longest stretch from a hit without an answer ${longest.toFixed(1)} s; she sees him ${Math.round((100 * saw) / steps)} %, he is hidden ${Math.round((100 * hid) / steps)} %; answers in a zone ${a.zoneStats.answers}, refused ${a.zoneStats.refused}; her draw and the white's warning open together ${same.length} times${same.length ? ` (${same.map((q) => q.toFixed(1)).join(', ')} s)` : ''}; at most ${moved.toFixed(1)} m from there`);
        if (same.length) both.push(`${what}: ${same.length}`);
        if (longest >= 10 - FIXED_DT) worst.push(`${what}: ${longest.toFixed(1)} s`);
      }
    expect(landed, 'some of his stars reach her, or this row says nothing').toBeGreaterThanOrEqual(10);
    expect.soft(both, 'her draw and a warning of the white are never open together').toEqual([]);
    expect(worst).toEqual([]);
  });
});
