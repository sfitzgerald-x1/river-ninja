// SOL's REVIEW OF #429 (the tops, 054ccace), as the Mechanics Lead ruled it (b3f8593e: the re-plan withdrawn):
//  1. THE TELL GATE: a tell opens only where the strike's LINE and HEIGHT exist from the leap's own final landing — his
//     feet ≤ 2.0 m above it, and, within the blade's reach, the blade's clear path to his body. If either fails at the mark
//     or at launch (he climbed; a solid came between) the attempt is settled once, no swing. RANGE lost by his own
//     movement is a DODGE: the mark, the full tell, the swing at the marked ground, no damage — exactly as on main (the
//     flat-ground traces are main's, hash for hash). Beyond the blade's reach distance governs (a solid between a short
//     landing and him decides nothing the whiff has not decided) — so a gate across the leap's path plays as on main.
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
  it('(1) a gate closed across the leap\u2019s path while it is gone: as on main — the gate stops the leap short; no cut reaches him through it', () => {
    let gates = 0, hitsThrough = 0, tellsAfter = 0;
    for (let seed = 0; seed < 8; seed++) {
      const a = seed * 0.785;
      const w = setup([spawn(951, at(Math.sin(a) * 7, 0, Math.cos(a) * 7), a + Math.PI)], at(0, 0, 0), flatLevel(), 0) as B;
      w.run(0.05);
      const q = w.phantoms[0] as B;
      alertOn(w, q);
      let gated = false;
      w.sim.events.on('enemyTelegraph', (e: B) => { if (gated && e.enemyId === q.id) tellsAfter++; });
      w.sim.events.on('hit', (e: B) => { if (gated && e.attackerId === q.id && e.targetId === w.player.id && e.damage > 0) hitsThrough++; });
      for (let k = 0; k < 4 * 60; k++) {
        w.player.health.hp = w.player.health.max;
        if (!gated && q.seq === 'gone' && q.appearAt) {
          const m = { x: (q.appearAt.x + w.player.pos.x) / 2, z: (q.appearAt.z + w.player.pos.z) / 2 };
          w.sim.physics.addSolid(solid(box3(m.x - 0.9, 0, m.z - 0.9, m.x + 0.9, 3, m.z + 0.9), 'wood', 'gate'));
          gated = true;
          gates++;
        }
        w.step();
      }
    }
    console.log(`[429] (1) gates ${gates} · tells after the gate ${tellsAfter} · cuts that reached him through it ${hitsThrough}`);
    expect(gates).toBeGreaterThan(0);
    expect(hitsThrough).toBe(0);
  });

  // THE TELL GATE's two branches (the Lead's (2))
  const gateRun = (mode: 'climb' | 'post' | 'none', seed: number) => {
    const a = (seed - 2.5) * 0.15;
    const solids = mode === 'climb' ? [solid(box3(-0.8, 0, -1.6, 0.8, 3.0, -0.4), 'stone', 'ledge')] : [];
    const w = setup([spawn(985, at(Math.sin(a) * 6.5, 0, Math.cos(a) * 6.5), a + Math.PI)], at(0, 0, 0), flatLevel(solids), Math.PI) as B;
    w.run(0.05);
    const q = w.phantoms[0] as B;
    alertOn(w, q);
    let tellK = -1, k = 0, done = false, cancelled = 0, swings = 0, hits = 0;
    w.sim.events.on('enemyTelegraph', (e: B) => { if (e.enemyId === q.id && tellK < 0) tellK = k; });
    w.sim.events.on('teleportCancelled', (e: B) => { if (e.actorId === q.id && tellK >= 0) cancelled++; });
    w.sim.events.on('swipe', (e: B) => { if (e.ownerId === q.id && tellK >= 0) swings++; });
    w.sim.events.on('hit', (e: B) => { if (e.attackerId === q.id && e.damage > 0 && tellK >= 0) hits++; });
    for (k = 0; k < 8 * 60 && !(tellK >= 0 && k > tellK + 70); k++) {
      w.player.health.hp = w.player.health.max;
      if (tellK >= 0 && k === tellK + 18 && !done) {
        done = true;
        if (mode === 'climb') Object.assign(w.player.pos, { x: 0, y: 3.004, z: -1.0 }); // up a 3 m ledge beside him
        // a thin slab rises across the line between where it will land (≈ 1.1 m out, +z) and him, within the blade's reach
        if (mode === 'post') w.sim.physics.addSolid(solid(box3(-1.4, 0, 0.5, 1.4, 3, 0.6), 'wood', 'slab'));
      }
      w.step();
    }
    return { told: tellK >= 0, cancelled, swings, hits };
  };
  it('the tell gate, its CANCEL branch: he climbs out of its height, or a solid comes between within the blade\u2019s reach, during the tell — cancelled once, no swing, no damage', () => {
    for (const mode of ['climb', 'post'] as const) {
      let n = 0, cancelled = 0, swings = 0, hits = 0;
      for (let seed = 0; seed < 6; seed++) { const r = gateRun(mode, seed); if (!r.told) continue; n++; cancelled += r.cancelled; swings += r.swings; hits += r.hits; }
      console.log(`[429] gate ${mode}: tells ${n} · cancelled ${cancelled} · swings ${swings} · hits ${hits}`);
      expect(n).toBeGreaterThan(0);
      expect(cancelled).toBe(n);
      expect(swings).toBe(0);
      expect(hits).toBe(0);
    }
    // control: nothing changes during the tell — the cut lands
    let hits = 0, n = 0;
    for (let seed = 0; seed < 6; seed++) { const r = gateRun('none', seed); if (r.told) { n++; hits += r.hits; } }
    console.log(`[429] gate control: tells ${n} · hits ${hits}`);
    expect(hits).toBe(n);
  });

  it('the tell gate, its DODGE branch: a player who RUNS ON (sprinting circles on empty flat ground past 1–3 phantoms, 12 seeds × 30 s) — every physically valid reserved portal publishes its tell at its ORIGINAL mark, and a warned attack swings at the marked ground without damage', () => {
    // OBSERVABLE behaviour, platform-robust (no float hash pins — CI's x64 and a dev arm64 differ in the last bits):
    // (a) a reserved attack portal whose original mark is still physically valid (the code's own spotOk + appear filter)
    //     when its tell is due publishes the tell THERE — never moved (re-planned) and never withdrawn: range lost by his
    //     movement is a dodge, not a reason to change the mark;
    // (b) at least one completed warned attack swings and lands no damage (the whiff at the marked ground).
    // The 12 trace hashes are logged against main's for reference.
    const MAIN = ['8c47a498', 'c6c61728', '281948ed', 'ed5cbb97', '68deff4f', '811c9dc5', 'f37a7ec0', '6df55e7b', '910d3c00', '7304e407', 'b1af2ff3', '6b60ebdf'];
    const got: string[] = [];
    let validMarks = 0, movedOrGone = 0, warnedSwings = 0, whiffs = 0, hits = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const nPh = 1 + (seed % 3);
      const sp = [];
      for (let i = 0; i < nPh; i++) { const a = seed * 1.7 + i * 2.1; sp.push(spawn(990 + i, at(Math.sin(a) * 9, 0, 20 + Math.cos(a) * 9), a + Math.PI, 'phantom', { groupId: 9 })); }
      const w = setupReal(sp, at(0, 0, 20), flatLevel()) as B;
      const p = w.player; p.health.max = 999; p.health.hp = 999;
      const ids = new Set((w.phantoms as B[]).map((q) => q.id));
      for (const q of w.phantoms as B[]) {
        const orig = q.startTell.bind(q);
        q.startTell = (c: B, t: B) => {
          const mark = q.appearAt ? { ...q.appearAt } : null;
          const attack = !!mark && !q.returnFort && !q.returnPlain;
          const valid = attack && q.spotOk(c, mark, q.appearFilter());
          const r = orig(c, t);
          if (valid) {
            validMarks++;
            if (q.seq !== 'tell' || !q.appearAt || Math.hypot(q.appearAt.x - mark!.x, q.appearAt.z - mark!.z) > 1e-6) movedOrGone++;
          }
          return r;
        };
      }
      // a warned attack: its tell, then its swing; it whiffs if no hit by that member lands within 2 ticks of the swing
      const tellAt = new Map<number, number>();
      const pending: { id: number; k: number }[] = [];
      let k = 0;
      w.sim.events.on('enemyTelegraph', (e: B) => { if (ids.has(e.enemyId)) tellAt.set(e.enemyId, k); });
      w.sim.events.on('swipe', (e: B) => { if (ids.has(e.ownerId) && tellAt.has(e.ownerId)) { warnedSwings++; pending.push({ id: e.ownerId, k }); tellAt.delete(e.ownerId); } });
      w.sim.events.on('hit', (e: B) => {
        if (e.targetId !== p.id || !ids.has(e.attackerId) || !(e.damage > 0)) return;
        hits++;
        const i = pending.findIndex((x) => x.id === e.attackerId && k - x.k <= 2);
        if (i >= 0) pending.splice(i, 1);
      });
      let h = 2166136261 >>> 0;
      for (const name of ['teleport', 'swipe', 'teleportCancelled', 'hit', 'enemyTelegraph']) w.sim.events.on(name, (e: B) => { const s2 = name + JSON.stringify(e); for (let i = 0; i < s2.length; i++) h = Math.imul(h ^ s2.charCodeAt(i), 16777619) >>> 0; });
      w.run(0.2);
      for (const q of w.phantoms as B[]) alertOn(w, q);
      for (k = 0; k < 30 * 60; k++) {
        p.health.hp = 999;
        const yaw = (seed % 2 ? 1 : -1) * k * (2 * Math.PI) / (18 * 60) + seed;
        w.step(scriptedInput(['forward', 'sprint'], [], [], yaw));
        for (let i = pending.length - 1; i >= 0; i--) if (k - pending[i].k > 2) { whiffs++; pending.splice(i, 1); }
      }
      got.push(h.toString(16));
    }
    console.log(`[429] dodge branch: valid reserved marks ${validMarks} (moved or withdrawn ${movedOrGone}) · warned swings ${warnedSwings} (whiffs ${whiffs}) · hits ${hits} · traces = main's ${got.filter((g, i) => g === MAIN[i]).length}/12 (informational)`);
    expect(validMarks).toBeGreaterThan(0);
    expect(movedOrGone).toBe(0);
    expect(whiffs).toBeGreaterThan(0);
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
    let plainTicks = 0, plainCue = 0;
    for (let i = 0; i < 30 * 60; i++) {
      w.step(); place(0, 0.01, -1.6); w.player.health.hp = 999;
      // (Sol r3) a PLAIN return (its mark, no attack) publishes no attack cue: the view's telegraph is never 'leap'
      for (const q of w.phantoms as B[]) if (q.returnPlain && q.seq === 'tell') { plainTicks++; if (q.view().telegraph === 'leap') plainCue++; }
    }
    expect(plainTicks).toBeGreaterThan(0);
    expect(plainCue).toBe(0);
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
    // (Sol r3) the FIRST door-line return's tell is validated against the target its search used: his position now
    const firstCall = new Map<number, number>(); // escort → distance from the handed target to him, first return call
    for (const e of es) {
      const orig = e.startTell.bind(e);
      e.startTell = (c: B, t: B) => { if (e.returnFort && !firstCall.has(e.id)) firstCall.set(e.id, t ? Math.hypot(t.x - p.pos.x, t.z - p.pos.z) + Math.abs(t.y - p.pos.y) : Infinity); return orig(c, t); };
    }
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
    console.log(`[429] (r2.2) escorts waiting out the close ${waiting} · tells after he dropped in ${tells} (from a door-line return ${returnTells}) · a return tell whose cut cannot land on him ${badTells} · first return's handed target off him by ${[...firstCall].map(([id, d]) => `#${id} ${d.toFixed(2)} m`).join(', ') || '-'}`);
    expect(firstCall.size).toBeGreaterThan(0);
    for (const d of firstCall.values()) expect(d).toBeLessThan(0.05);
    expect(waiting).toBeGreaterThan(0);
    expect(returnTells).toBeGreaterThan(0);
    expect(badTells).toBe(0);
  }, 120_000);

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

  it('(r4) a held member\u2019s FIRST return after he drops off a 3 m rock is validated against where he is (the search\u2019s target), on the same tick', () => {
    const sp = [spawn(941, at(-2.5, 0, 6), Math.PI, 'phantom', { groupId: 9 }), spawn(942, at(2.5, 0, 6), Math.PI, 'phantom', { groupId: 9 }), spawn(943, at(0, 0, 8), Math.PI, 'phantom', { groupId: 9 })];
    const w = setupReal(sp, { x: 0, y: 3.01, z: 0.7 }, flatLevel([solid(box3(-1, 0, -1, 1, 3, 1), 'stone', 'rock')])) as B;
    w.player.health.max = 999;
    w.player.health.hp = 999;
    w.run(0.2);
    for (const q of w.phantoms as B[]) alertOn(w, q);
    const place = (x: number, y: number, z: number) => { Object.assign(w.player.pos, { x, y, z }); Object.assign(w.player.vel, { x: 0, y: 0, z: 0 }); };
    for (let i = 0; i < 8 * 60; i++) { w.step(); place(0, 3.01, 0.7); }
    const held = (w.phantoms as B[]).filter((q) => !q.dead && q.perchWait).length;
    // every held member's FIRST return call: the target it is handed against where he stands
    const first = new Map<number, number>();
    for (const q of w.phantoms as B[]) {
      const orig = q.startTell.bind(q);
      q.startTell = (c: B, t: B) => { if (q.perchReturn && !first.has(q.id)) first.set(q.id, t ? Math.hypot(t.x - w.player.pos.x, t.z - w.player.pos.z) + Math.abs(t.y - w.player.pos.y) : Infinity); return orig(c, t); };
    }
    for (let i = 0; i < 8 * 60; i++) { w.step(); place(0, 0.01, 4); w.player.health.hp = 999; }
    console.log(`[429] (r4) held ${held} · first return calls ${[...first].map(([id, d]) => `#${id} target off him ${d.toFixed(2)} m`).join(', ')}`);
    expect(held).toBeGreaterThan(0);
    expect(first.size).toBeGreaterThan(0);
    for (const d of first.values()) expect(d).toBeLessThan(0.05);
  });
});
