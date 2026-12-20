// SOL's REVIEW OF #429 (the tops, 054ccace): two blockers, pinned.
//  1. A TELL OPENS ONLY FOR A STRIKE THAT CAN LAND: a gate closed between the chosen portal and a standing player while
//     the phantom is gone (before its mark opens) — the strike is re-checked at the mark; no warning is lit for a cut
//     that cannot land, and no swing is made at nothing.
//  2. A PHASED-OUT GROUP COMES BACK WHEN ONLY GROUND STRIKES EXIST: a sealed 5 × 5 m room, the player on a 3 m block in
//     it (no strike of any kind: all phase out); he steps down onto the floor — every held member returns by a MARKED
//     arrival within a bounded time, and they fight him.
import { describe, expect, it } from 'vitest';
import type { Fort, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { GateController } from '../../core/gates';
import { emptyInput, scriptedInput } from '../../core/input';
import { box3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { setupReal as setupRonin } from '../ronin/testkit';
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

  // ROUND 2 (Sol's read of 88310d1b)
  it('(r2.1) the REPLACEMENT portal is checked like the first: beside a boss ward (its landing filtered short), no tell is published for a leap that then cancels', () => {
    const FORT_ID = 31;
    const WARD = box3(16, 0, -10, 16.4, 14, 10);
    let blocked = 0, tells = 0, cancelledAfterTell = 0, hits = 0;
    for (let seed = 0; seed < 6; seed++) {
      const l = flatLevel();
      const fort: Fort = { id: FORT_ID, name: 'Ward Keep', bounds: box3(-20, 0, -12, 20, 8, 12), courtyard: box3(-16, 0, -10, 16, 8, 10), entrances: [], bossSpawnId: -1, wards: [WARD] } as Fort;
      const w = setup([spawn(971, at(10, 0, -3 + seed * 1.2), 0, 'phantom', { fortId: FORT_ID })], at(17.15, 0, 0), { ...l, forts: [fort] }, 0) as B;
      w.run(0.05);
      const q = w.phantoms[0] as B;
      alertOn(w, q);
      let didBlock = false, told = false;
      w.sim.events.on('enemyTelegraph', (e: B) => { if (e.enemyId === q.id && didBlock) { tells++; told = true; } });
      w.sim.events.on('teleportCancelled', (e: B) => { if (e.actorId === q.id && told) { cancelledAfterTell++; told = false; } });
      w.sim.events.on('hit', (e: B) => { if (e.attackerId === q.id && e.damage > 0 && didBlock) { hits++; told = false; } });
      for (let k = 0; k < 8 * 60; k++) {
        w.player.health.hp = w.player.health.max;
        if (!didBlock && q.seq === 'gone' && q.appearAt) {
          // the first chosen portal becomes unstandable before its mark opens: startTell must search a REPLACEMENT
          const a = q.appearAt;
          w.sim.physics.addSolid(solid(box3(a.x - 0.4, 0, a.z - 0.4, a.x + 0.4, 1.5, a.z + 0.4), 'wood', 'crate'));
          didBlock = true;
          blocked++;
        }
        w.step();
      }
    }
    console.log(`[429] (r2.1) replacements forced ${blocked} · tells after ${tells} · a tell then its leap cancelled ${cancelledAfterTell} · hits ${hits}`);
    expect(blocked).toBeGreaterThan(0);
    expect(cancelledAfterTell).toBe(0);
  });

  it('(r2.2) the door line\u2019s return is validated against the target its search used, never a stale group sighting', () => {
    const level: Level = buildJourney(1, { arenas: ['A3'] });
    const boss = level.spawns.enemies.find((e) => e.boss === 'hollowRonin')!;
    const fort = level.forts.find((f) => f.id === boss.fortId)! as Fort;
    const w = setupRonin(level.spawns.enemies.filter((e) => e.groupId === boss.groupId), { x: 61.7, y: 59, z: 495 }, level, Math.PI) as B;
    const sim = w.sim;
    const gates = new GateController(sim, { swing: true });
    const p = w.player;
    const es = w.phantoms as B[];
    const step = (input = emptyInput()) => { sim.step(input, FIXED_DT); gates.step(); };
    step();
    w.ronin.notice(w.ctx(), { ...p.pos }, 'hit');
    for (const e of es) e.notice(w.ctx(), { ...p.pos }, 'group');
    const top = { ...p.pos, y: sim.physics.groundHeight(61.7, 495, 59).y + 0.002 };
    for (let i = 0; i < 1200 && !es.some((e) => e.waitingClose); i++) {
      Object.assign(p.pos, top);
      if (p.health.hp < 3) p.health.hp = p.health.max;
      step(scriptedInput([], i % 120 === 18 ? ['attack'] : [], [], Math.PI));
    }
    const waiting = es.filter((e) => e.waitingClose).length;
    // he drops into the sealed court; every escort's group sighting is left STALE (the wall top), dated now
    const seal = fort.sealInside ?? fort.courtyard;
    const c = { x: (seal.min.x + seal.max.x) / 2, z: (seal.min.z + seal.max.z) / 2 };
    const inside = { x: c.x, y: sim.physics.groundHeight(c.x, c.z, top.y).y + 0.002, z: c.z };
    for (const e of es) if (e.squad) { e.squad.center = { ...top }; e.squad.centerTime = sim.time; }
    let tells = 0, returnTells = 0, badTells = 0;
    sim.events.on('enemyTelegraph', (e: B) => {
      const q = es.find((x) => x.id === e.enemyId);
      if (!q) return;
      tells++;
      const fromReturn = q.returnMarks?.length && Math.hypot(q.returnMarks[q.returnMarks.length - 1].pos.x - e.pos.x, q.returnMarks[q.returnMarks.length - 1].pos.z - e.pos.z) < 0.01;
      if (fromReturn) returnTells++;
      if (fromReturn && !q.leapLands(w.ctx(), e.pos, { ...p.pos }, q.seqFrom ?? e.pos)) badTells++;
    });
    for (let i = 0; i < 10 * 60; i++) {
      Object.assign(p.pos, inside);
      if (p.health.hp < 3) p.health.hp = p.health.max;
      step();
    }
    console.log(`[429] (r2.2) escorts waiting out the close ${waiting} · tells after he dropped in ${tells} (from a door-line return ${returnTells}) · a return tell whose cut cannot land on him ${badTells}`);
    expect(waiting).toBeGreaterThan(0);
    expect(returnTells).toBeGreaterThan(0);
    expect(badTells).toBe(0);
  });

  it('(r2.3) a held member\u2019s return mark blocked before it turns physical: withdrawn, back to holding — never materialized unmarked', () => {
    const walls = [box3(-2.8, 0, -2.8, 2.8, 4, -2.5), box3(-2.8, 0, 2.5, 2.8, 4, 2.8), box3(-2.8, 0, -2.5, -2.5, 4, 2.5), box3(2.5, 0, -2.5, 2.8, 4, 2.5)];
    const level = flatLevel([...walls.map((b) => solid(b, 'stone', 'wall')), solid(box3(-0.5, 0, -0.5, 0.5, 3, 0.5), 'stone', 'block')]);
    const sp = [spawn(961, at(-1.8, 0, 1.8), Math.PI, 'phantom', { groupId: 9 }), spawn(962, at(1.8, 0, 1.8), Math.PI, 'phantom', { groupId: 9 }), spawn(963, at(1.8, 0, -1.8), 0, 'phantom', { groupId: 9 })];
    const w = setupReal(sp, { x: 0, y: 3.01, z: 0 }, level) as B;
    w.player.health.max = 999;
    w.player.health.hp = 999;
    w.run(0.2);
    for (const q of w.phantoms as B[]) alertOn(w, q);
    const place = (x: number, y: number, z: number) => { Object.assign(w.player.pos, { x, y, z }); Object.assign(w.player.vel, { x: 0, y: 0, z: 0 }); };
    for (let i = 0; i < 10 * 60; i++) { w.step(); place(0, 3.01, 0); }
    // the first return mark that opens: block it (a crate dropped on it) before it turns physical
    let victim: B = null, markAt: B = null, cancelled = 0, unmarked = 0, backToHold = false;
    const lastMark = new Map<number, { x: number; z: number }>();
    w.sim.events.on('teleport', (e: B) => {
      if (e.phase !== 'appear') return;
      lastMark.set(e.actorId, { x: e.to.x, z: e.to.z });
      if (!victim) victim = (w.phantoms as B[]).find((q) => q.id === e.actorId);
    });
    w.sim.events.on('teleportCancelled', (e: B) => { if (victim && e.actorId === victim.id) cancelled++; });
    const presentPrev = new Map<number, boolean>();
    for (let i = 0; i < 6 * 60; i++) {
      // the tick after its mark opens: a crate dropped where its body will stand (before it turns physical)
      if (victim && !markAt && victim.seq === 'tell') {
        markAt = { ...victim.pos };
        w.sim.physics.addSolid(solid(box3(markAt.x - 0.45, 0, markAt.z - 0.45, markAt.x + 0.45, 2.5, markAt.z + 0.45), 'wood', 'post'));
      }
      w.step();
      place(0, 0.01, -1.6);
      w.player.health.hp = 999;
      if (victim && !backToHold && victim.perchWait && victim.seq === 'gone') backToHold = true;

      for (const q of w.phantoms as B[]) {
        const present = !q.dead && q.seq === 'none';
        // fully present again: where its last OPENED mark was (never somewhere unmarked)
        if (present && !presentPrev.get(q.id)) { const m = lastMark.get(q.id); if (!m || Math.hypot(q.pos.x - m.x, q.pos.z - m.z) > 0.3) unmarked++; }
        presentPrev.set(q.id, present);
      }
    }
    console.log(`[429] (r2.3) blocked mark #${victim?.id} at (${markAt?.x.toFixed(2)}, ${markAt?.z.toFixed(2)}) · withdrawn ${cancelled} · back to holding ${backToHold} · materialized away from its last opened mark ${unmarked}`);
    expect(victim).not.toBeNull();
    expect(cancelled).toBeGreaterThan(0);
    expect(backToHold).toBe(true);
    expect(unmarked).toBe(0);
  });
});
