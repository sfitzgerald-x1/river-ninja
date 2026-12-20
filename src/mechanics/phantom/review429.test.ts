// SOL's REVIEW OF #429 (the tops, 054ccace): two blockers, pinned.
//  1. A TELL OPENS ONLY FOR A STRIKE THAT CAN LAND: a gate closed between the chosen portal and a standing player while
//     the phantom is gone (before its mark opens) — the strike is re-checked at the mark; no warning is lit for a cut
//     that cannot land, and no swing is made at nothing.
//  2. A PHASED-OUT GROUP COMES BACK WHEN ONLY GROUND STRIKES EXIST: a sealed 5 × 5 m room, the player on a 3 m block in
//     it (no strike of any kind: all phase out); he steps down onto the floor — every held member returns by a MARKED
//     arrival within a bounded time, and they fight him.
import { describe, expect, it } from 'vitest';
import { box3 } from '../../core/math';
import { alertOn, at, flatLevel, setup, setupReal, solid, spawn } from './testkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any

describe('Sol, #429', () => {
  it('(1) a gate closed between the chosen portal and him while it is gone: no tell for a cut that cannot land, no swing at nothing', () => {
    let gates = 0, badTells = 0, emptySwings = 0, tellsAfter = 0, hitsAfter = 0;
    for (let seed = 0; seed < 8; seed++) {
      const a = seed * 0.785;
      const w = setup([spawn(951, at(Math.sin(a) * 7, 0, Math.cos(a) * 7), a + Math.PI)], at(0, 0, 0), flatLevel(), 0) as B;
      w.run(0.05);
      const q = w.phantoms[0] as B;
      alertOn(w, q);
      let gated = false, swingK = -1, hitK = -1, k = 0;
      w.sim.events.on('enemyTelegraph', (e: B) => {
        if (!gated || e.enemyId !== q.id) return;
        tellsAfter++;
        if (!q.leapLands(w.ctx(), e.pos, { ...w.player.pos })) badTells++; // (a warning for a cut that cannot land)
      });
      w.sim.events.on('swipe', (e: B) => { if (gated && e.ownerId === q.id) swingK = k; });
      w.sim.events.on('hit', (e: B) => { if (gated && e.attackerId === q.id && e.targetId === w.player.id && e.damage > 0) { hitK = k; hitsAfter++; } });
      for (k = 0; k < 10 * 60; k++) {
        w.player.health.hp = w.player.health.max;
        if (!gated && q.seq === 'gone' && q.appearAt) {
          // the gate: a 3 m-tall block across the line from the chosen portal to him, midway
          const m = { x: (q.appearAt.x + w.player.pos.x) / 2, z: (q.appearAt.z + w.player.pos.z) / 2 };
          w.sim.physics.addSolid(solid(box3(m.x - 0.9, 0, m.z - 0.9, m.x + 0.9, 3, m.z + 0.9), 'wood', 'gate'));
          gated = true;
          gates++;
        }
        w.step();
        if (swingK >= 0 && k - swingK > 2) {
          if (hitK < swingK) emptySwings++;
          swingK = -1;
        }
      }
    }
    console.log(`[429] (1) gates ${gates} · tells after the gate ${tellsAfter} (for a cut that cannot land ${badTells}) · swings at nothing ${emptySwings} · hits after ${hitsAfter}`);
    expect(gates).toBeGreaterThan(0);
    expect(badTells).toBe(0);
    expect(emptySwings).toBe(0);
  });

  it('(2) a sealed 5 × 5 m room, him on a 3 m block: all phase out; he steps down — every held member returns by a marked arrival within 4 s, and they fight him', () => {
    const walls = [box3(-2.8, 0, -2.8, 2.8, 4, -2.5), box3(-2.8, 0, 2.5, 2.8, 4, 2.8), box3(-2.8, 0, -2.5, -2.5, 4, 2.5), box3(2.5, 0, -2.5, 2.8, 4, 2.5)];
    const level = flatLevel([...walls.map((b) => solid(b, 'stone', 'wall')), solid(box3(-0.5, 0, -0.5, 0.5, 3, 0.5), 'stone', 'block')]);
    const sp = [spawn(961, at(-1.8, 0, 1.8), Math.PI, 'phantom', { groupId: 9 }), spawn(962, at(1.8, 0, 1.8), Math.PI, 'phantom', { groupId: 9 }), spawn(963, at(1.8, 0, -1.8), 0, 'phantom', { groupId: 9 })];
    const w = setupReal(sp, { x: 0, y: 3.01, z: 0 }, level) as B;
    w.player.health.max = 999;
    w.player.health.hp = 999;
    w.run(0.2);
    for (const q of w.phantoms as B[]) alertOn(w, q);
    const ids = new Set((w.phantoms as B[]).map((q) => q.id));
    const returnedAt = new Map<number, number>();
    let down = -1, hitsAfter = 0;
    w.sim.events.on('teleport', (e: B) => { if (down >= 0 && ids.has(e.actorId) && e.phase === 'appear' && !returnedAt.has(e.actorId)) returnedAt.set(e.actorId, w.sim.time - down); });
    w.sim.events.on('hit', (e: B) => { if (down >= 0 && ids.has(e.attackerId) && e.targetId === w.player.id && e.damage > 0) hitsAfter++; });
    const place = (x: number, y: number, z: number) => { Object.assign(w.player.pos, { x, y, z }); Object.assign(w.player.vel, { x: 0, y: 0, z: 0 }); };
    for (let i = 0; i < 10 * 60; i++) { w.step(); place(0, 3.01, 0); }
    const held = (w.phantoms as B[]).filter((q) => !q.dead && q.perchWait).map((q) => q.id);
    down = w.sim.time;
    for (let i = 0; i < 30 * 60; i++) { w.step(); place(0, 0.01, -1.6); w.player.health.hp = 999; }
    const stillGone = (w.phantoms as B[]).filter((q) => !q.dead && (q.seq === 'gone' || q.perchWait)).length;
    console.log(`[429] (2) held when he steps down ${held.length} (${held.join(', ')}) · returned (by mark) ${held.map((id) => `#${id} ${returnedAt.has(id) ? `+${returnedAt.get(id)!.toFixed(2)} s` : 'NO'}`).join(', ')} · still gone after 30 s ${stillGone} · hits on him after ${hitsAfter}`);
    expect(held.length).toBe(3);
    for (const id of held) {
      expect(returnedAt.has(id), `#${id} returned by a mark`).toBe(true);
      expect(returnedAt.get(id)!).toBeLessThanOrEqual(4);
    }
    expect(stillGone).toBe(0);
    expect(hitsAfter).toBeGreaterThan(0);
  });
});
