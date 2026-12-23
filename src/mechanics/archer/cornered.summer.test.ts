// THE LURE ON THE REAL GROUND (the Movement Audit's, without a blow): archer 2051 of the summer village off her stand, a player who keeps behind her.
// On her box's own ground, with its trees and its slow growth: she never leaves it (the village's bridge is 70 m off), and she goes on fighting.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type EnemySpawn } from '../../core/contract';
import { distXZ, type Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { SUMMER_WOOD, summerSwitches } from '../../world/journey/summerWood';
import { yawToward } from '../shared/targeting';
import { ARCHER } from '../shared/tuning';
import { stealthOf } from '../shared/perception';
import { arena } from './testkit';

let side0 = true;
describe('archer 2051 on her own ground', () => {
  it('driven for 60 s from ten sides: never out of her box, never long without a draw or a jab', { timeout: 900_000 }, () => {
    const undo = summerSwitches(true);
    const four = SUMMER_WOOD.quiet as unknown as { on: boolean };
    const was = four.on;
    four.on = true;
    const L = buildJourney(1);
    four.on = was;
    undo();
    const authored: EnemySpawn = L.spawns.enemies.find((e) => e.id === 2051)!;
    expect(authored.guardBox, 'she has her box').toBeDefined();
    const rows: { end: number; k: number; out: number; longest: number; attacks: number; least: number }[] = [];
    // (her box as the level has it, printed; and ending at z 45, short of the ground where a player is another group's: the lead, 25901a9a)
    for (const end of [authored.guardBox!.max.z, 45]) for (let k = 0; k < 10; k++) {
      const spawn = structuredClone(authored);
      spawn.guardBox!.max.z = end;
      const box = spawn.guardBox!;
      const yaw = ((k + 0.3) / 10) * 2 * Math.PI;
      const s = { x: Math.sin(yaw), z: Math.cos(yaw) };
      const w = arena([structuredClone(spawn)], { x: 4 + s.x * 5, y: spawn.pos.y + 1, z: 40 + s.z * 5 }, { level: L });
      const a = w.archers[0];
      w.run(0.1);
      // off her stand, on the open strip
      a.pos.x = 4;
      a.pos.z = 40;
      a.pos.y = w.sim.physics.groundHeight(4, 40, spawn.pos.y + 3).y;
      a.vel.x = a.vel.y = a.vel.z = 0;
      w.alertAll();
      let out = 0, gap = 0, longest = 0, clock = 0, clockMost = 0, silenced = 0, seen = 0, far = 0, near = Infinity;
      // (printed: what she did in the longest stretch without an attack)
      type Step = { saw: boolean; hid: boolean; line: boolean; role: string; reach: boolean; reel: boolean; zone: boolean; refused: number; waited: number; landing: boolean; hears: boolean };
      let now: Step[] = [], worst: Step[] = [];
      w.run(60, (t) => {
        const r = 4 + 2 * Math.sin(t * 0.7 + k);
        const goal: Vec3 = { x: a.pos.x + s.x * r, y: 0, z: a.pos.z + s.z * r };
        if (distXZ(w.player.pos, goal) < 0.3) return w.input();
        w.setCamera(yawToward(w.player.pos, goal));
        return w.input(['forward']);
      }, () => {
        out = Math.max(out, Math.hypot(Math.max(box.min.x - a.pos.x, 0, a.pos.x - box.max.x), Math.max(box.min.z - a.pos.z, 0, a.pos.z - box.max.z)));
        const n = w.events('enemyTelegraph', (p) => p.enemyId === a.id).length;
        const see = a as unknown as { seen: boolean; heard: boolean };
        // (only while she sees him: nobody draws at a player she cannot see)
        gap = n > seen ? 0 : gap + (see.seen ? FIXED_DT : 0);
        clock = n > seen ? 0 : clock + FIXED_DT;
        clockMost = Math.max(clockMost, clock);
        if (a.debug().role === 'cornered' && see.seen && a.inNoDrawZone(w.ctx(), w.player.pos)) silenced += FIXED_DT;
        if (n > seen) now = [];
        seen = n;
        const d = distXZ(a.pos, w.player.pos);
        const chest = { x: w.player.pos.x, y: w.player.pos.y + 1, z: w.player.pos.z };
        now.push({ saw: (a as unknown as { seen: boolean }).seen, hid: stealthOf(w.player).hidden, line: w.sim.physics.lineOfSight({ x: a.pos.x, y: a.pos.y + 1.35, z: a.pos.z }, chest), role: `${a.awareness()}/${a.debug().role}`, reach: d < ARCHER.retreatWithin, reel: a.debug().react !== 'none', zone: a.inNoDrawZone(w.ctx(), w.player.pos), refused: a.zoneStats.refused, waited: a.pressureStats.waited, landing: a.landingWindows().length > 0, hears: see.heard });
        if (gap > longest) worst = [...now];
        longest = Math.max(longest, gap);
        far = Math.max(far, d);
        near = Math.min(near, d);
        (w.player as unknown as { health: { heal(n: number): void } }).health.heal(9);
      });
      // (every arrow's warning: its release less the last draw begun before it)
      const begun = w.events('enemyTelegraph', (p) => p.enemyId === a.id && p.kind === 'shoot').map((e) => e.time);
      const least = Math.min(...w.releases(a.id).map((e) => e.time - Math.max(...begun.filter((t) => t <= e.time))));
      rows.push({ end, k, out, longest, attacks: seen, least });
      console.log(`[cornered-summer] box to z ${end}, side ${Math.round((yaw * 180) / Math.PI)}°: at most ${out.toFixed(3)} m out of her box; ${seen} draws and jabs in 60 s, longest without one ${longest.toFixed(1)} s while she sees him, ${clockMost.toFixed(1)} s by the clock; cornered, seeing him and silenced by where he stands ${silenced.toFixed(1)} s; he ${near.toFixed(1)} to ${far.toFixed(1)} m from her; she ends at (${a.pos.x.toFixed(1)}, ${a.pos.z.toFixed(1)})`);
      if (side0) {
        side0 = false;
        const Z = (a as unknown as { zonesOf(c: unknown): { shrines: { x: number; z: number }[]; ambush: { x: number; z: number; r: number }[] } }).zonesOf(w.ctx());
        const near = [...Z.ambush.map((q) => ({ what: `ambush r ${q.r}`, x: q.x, z: q.z })), ...Z.shrines.map((q) => ({ what: 'shrine', x: q.x, z: q.z }))].filter((q) => Math.hypot(q.x - 8, q.z - 40) < 60);
        console.log(`[cornered-summer] zones within 60 m of her box's middle: ${near.map((q) => `${q.what} (${q.x.toFixed(1)}, ${q.z.toFixed(1)})`).join(' | ') || 'none'}`);
      }
      const part = (f: (q: Step) => boolean) => `${Math.round((100 * worst.filter(f).length) / Math.max(1, worst.length))} %`;
      const roles = new Map<string, number>();
      for (const q of worst) roles.set(q.role, (roles.get(q.role) ?? 0) + 1);
      console.log(`[cornered-summer]   in that stretch: she sees him ${part((q) => q.saw)}, hears him while she does not ${part((q) => !q.saw && q.hears)} of ${part((q) => !q.saw)}, he is hidden by the growth ${part((q) => q.hid)}, a clear line from her bow ${part((q) => q.line)}, he within ${ARCHER.retreatWithin} m ${part((q) => q.reach)}, she reels ${part((q) => q.reel)}, he stands in a zone where she may not draw ${part((q) => q.zone)} (draws refused for it ${worst.length ? worst[worst.length - 1].refused - worst[0].refused : 0}, for the squad's budget ${worst.length ? worst[worst.length - 1].waited - worst[0].waited : 0}), an arrow or jab of hers pending ${part((q) => q.landing)}; ${[...roles].sort((p, q) => q[1] - p[1]).slice(0, 5).map(([k, n]) => `${k} ${(n / 60).toFixed(1)} s`).join(', ')}`);
    }
    for (const r of rows.filter((q) => q.end === 45)) {
      expect.soft(r.out, `side ${r.k}: in her box`).toBeLessThanOrEqual(1e-3);
      expect.soft(r.longest, `side ${r.k}: she fights`).toBeLessThanOrEqual(5);
      expect.soft(r.least, `side ${r.k}: the whole warning`).toBeGreaterThanOrEqual(ARCHER.drawTelegraph - 1e-6);
    }
  });
});
