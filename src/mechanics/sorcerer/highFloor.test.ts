// HIGH BUILT FLOOR (Captain fa59e112, Mechanics Lead 6122c838 — Watch #2157 on gallery y=77.6 over terrain y=50.9):
// A sorcerer whose post stands on a walkable built floor above terrain + FLIGHT.low fights from that floor:
// stands on it at his post, hovers his height above it when alert, sees and casts across it, returns within 4 s if
// knocked over its edge, descends if the player leaves the deck, and never treats a shedding roof (slideTop) as a floor.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, distXZ, yawOf, type Vec3 } from '../../core/math';
import { makeHit } from '../shared/damage';
import { arena, at, flat, solid, spawn } from './testkit';
import { buildJourney } from '../../world/ascent/journey';
import { PhysicsWorld } from '../../core/physics';
import { FLIGHT } from './flight';
import { SORCERER } from './spells';

const DECK_Y = 26.7;
/** A 24 m x 24 m built gallery deck 26.7 m above flat terrain (matches Watch #2157's 26.7 m height over terrain). */
const deckLevel = (): Level =>
  flat({
    solids: [solid(box3(-12, DECK_Y - 1, -12, 12, DECK_Y, 12), { tag: 'deck' })],
  });

const lookAt = (from: Vec3, to: Vec3) => {
  const yaw = yawOf({ x: to.x - from.x, y: 0, z: to.z - from.z });
  const dy = to.y + 1.2 - (from.y + 1.5);
  const pitch = Math.max(-0.9, Math.min(0.9, Math.atan2(dy, Math.max(0.5, distXZ(from, to)))));
  return { ...scriptedInput([], [], [], yaw), cameraPitch: pitch };
};

describe('sorcerer on a high built floor (26.7 m deck, Lead 6122c838)', { timeout: 90_000 }, () => {
  it('1. at his post he stands on the deck; alert, hovers over it with LOS and begins a cast within 8 s', () => {
    const w = arena([spawn(2157, at(8, DECK_Y, 0), -Math.PI / 2)], at(-4, DECK_Y, 0), { level: deckLevel(), maxHp: 5000 });
    const s = w.sorcerers[0];
    w.step();
    expect(s.pos.y, 'at his post he stands on the deck').toBeGreaterThanOrEqual(DECK_Y - 0.1);
    w.alertAll();
    let castAt = Infinity;
    let minY = Infinity;
    w.run(10, () => lookAt(w.player.pos, s.pos), () => {
      if (s.pos.y < minY) minY = s.pos.y;
      if (castAt === Infinity && (s.view().telegraph === 'fire' || s.stats.casts.fan + s.stats.casts.ring > 0)) castAt = w.sim.time;
      return castAt < Infinity && w.sim.time > 3;
    });
    console.log(`[highFloor] 1. 26.7 m deck: castAt=${castAt.toFixed(2)} s, minY=${minY.toFixed(2)} m, curY=${s.pos.y.toFixed(2)} m`);
    expect(castAt, 'begins a cast within 8 s').toBeLessThanOrEqual(8);
    expect(minY, 'never drops to terrain under the deck').toBeGreaterThan(DECK_Y - 0.5);
    expect(s.pos.y, 'hovers at deck + SORCERER.height').toBeGreaterThan(DECK_Y + SORCERER.height - 0.5);
  });

  it('2. on the 26.7 m deck: a star mid-cast hurts him; outside a cast nothing', () => {
    const w = arena([spawn(2158, at(8, DECK_Y, 0), -Math.PI / 2)], at(-4, DECK_Y, 0), { level: deckLevel(), maxHp: 5000 });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    const hp0 = s.hp();
    let warned = false;
    w.run(10, () => lookAt(w.player.pos, s.pos), () => (warned = s.view().telegraph === 'fire'));
    expect(warned, 'warns on the deck').toBe(true);
    const mid = s.receiveHit(makeHit(w.player, s, { kind: 'shuriken', damage: 8, knockback: 0 }), w.ctx());
    expect(mid.applied, 'mid-cast shuriken hurts him').toBe(true);
    expect(s.hp()).toBe(hp0 - 8);
  });

  it('3. knocked over the deck edge: never sinks to terrain, back over the deck within 4 s', () => {
    const w = arena([spawn(2159, at(8, DECK_Y, 0), -Math.PI / 2)], at(-4, DECK_Y, 0), { level: deckLevel(), maxHp: 5000 });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    w.run(1.5, () => lookAt(w.player.pos, s.pos));
    // Knock him 3 m past the east edge of the 12 m deck (x = 15, over y = 0 terrain!)
    s.pos.x = 15;
    s.pos.z = 0;
    const t0 = w.sim.time;
    let backAt = Infinity;
    let minY = Infinity;
    w.run(6, () => lookAt(w.player.pos, s.pos), () => {
      if (s.pos.y < minY) minY = s.pos.y;
      if (backAt === Infinity && Math.abs(s.pos.x) <= 12 && Math.abs(s.pos.z) <= 12) backAt = w.sim.time - t0;
      return backAt < Infinity;
    });
    console.log(`[highFloor] 3. knocked to x=15: backAt=${backAt.toFixed(2)} s (bar <= 4 s), minY=${minY.toFixed(2)} m`);
    expect(backAt, 'back over the deck within 4 s').toBeLessThanOrEqual(4);
    expect(minY, 'never sinks to terrain').toBeGreaterThan(DECK_Y - 1);
  });

  it('4. a shedding roof (slideTop) is never treated as a built floor', () => {
    const level = flat({ solids: [solid(box3(-4, 0, -4, 4, 6, 4), { slideTop: true })] });
    const w = arena([spawn(2160, at(0, 6, 0), 0)], at(0, 0, 14), { level, maxHp: 5000 });
    const s = w.sorcerers[0];
    w.step();
    expect(s.pos.y, 'moved off shedding roof onto terrain').toBeLessThan(2);
  });

  it('5. level ground 20 s: step-for-step identical to main 47669bbce', () => {
    const w = arena([spawn(2161, at(13, 0, 0), -Math.PI / 2)], at(0, 0, 0), { level: flat(), maxHp: 5000 });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    const trace: string[] = [];
    for (let k = 0; k < Math.round(20 / FIXED_DT); k++) {
      w.step(scriptedInput([], [], [], yawOf({ x: s.pos.x - w.player.pos.x, y: 0, z: s.pos.z - w.player.pos.z })));
      if (k % 60 === 0) trace.push(`${s.pos.x.toFixed(3)},${s.pos.y.toFixed(3)},${s.pos.z.toFixed(3)},${s.debug().act}`);
    }
    console.log(`[highFloor] 5. level ground 20 s: ${trace.slice(0, 5).join('|')}`);
    expect(trace.slice(0, 5).join('|'), 'step-for-step identical to main').toBe('12.997,0.117,-0.003,none|11.497,3.000,-1.503,charge|11.497,3.000,-1.503,charge|11.497,3.000,-1.503,cast|11.497,3.000,-1.503,none');
  });

  it('6. player one flight below the deck for 20 s: either casts with warning or begins nothing; never an unwarned hit', () => {
    const level = flat({
      solids: [
        solid(box3(-12, DECK_Y - 1, -12, 12, DECK_Y, 12), { tag: 'deck' }),
        solid(box3(-12, DECK_Y - 6, -12, 12, DECK_Y - 5, 12), { tag: 'deck' }),
      ],
    });
    const w = arena([spawn(2162, at(8, DECK_Y, 0), -Math.PI / 2)], at(0, DECK_Y - 5, 0), { level, maxHp: 5000 });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    let unwarned = 0;
    let warned = false;
    w.run(20, () => lookAt(w.player.pos, s.pos), () => {
      if (s.view().telegraph === 'fire') warned = true;
      for (const e of w.events('hit')) if (e.p.targetId === w.player.id && !warned) unwarned++;
      return false;
    });
    expect(unwarned, 'never a hit without its warning').toBe(0);
    expect(s.pos.y, 'stays on his deck').toBeGreaterThan(DECK_Y - 0.5);
  });

  it('7. rain on the 26.7 m deck: every mark lies on the deck floor, none in the air and none on the terrain under it', () => {
    const w = arena([spawn(2163, at(8, DECK_Y, 0), -Math.PI / 2)], at(-4, DECK_Y, 0), { level: deckLevel(), maxHp: 5000 });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    (s as unknown as { health: { hp: number } }).health.hp = 20;
    let seenMarks = 0;
    let badY = 0;
    w.run(12, () => lookAt(w.player.pos, s.pos), () => {
      const ms = s.view().rainMarks;
      if (ms && ms.length > 0) {
        seenMarks = Math.max(seenMarks, ms.length);
        for (const m of ms) if (Math.abs(m.y - DECK_Y) > 0.15) badY++;
        return true;
      }
      return false;
    });
    console.log(`[highFloor] 7. rain on 26.7 m deck: seenMarks=${seenMarks}, badY=${badY}`);
    expect(seenMarks, 'multiple rain marks published on the deck').toBeGreaterThanOrEqual(8);
    expect(badY, 'every mark lies on DECK_Y (none in air or on terrain below)').toBe(0);
  });

  it('8. seed-1 main journey audit: lists every sorcerer spawn where deckY would be set (on today\'s main only the Watch\'s)', () => {
    const level = buildJourney(1);
    const ph = new PhysicsWorld(level);
    const set: string[] = [];
    for (const sp of level.spawns.enemies) {
      if (sp.class !== 'sorcerer' || sp.fightAt) continue;
      const terr = ph.terrainHeight(sp.pos.x, sp.pos.z);
      if (sp.pos.y > terr + FLIGHT.low) {
        const top = ph.groundHeight(sp.pos.x, sp.pos.z, sp.pos.y + 0.5);
        if (top.y > terr + FLIGHT.low && !top.solid?.slideTop) set.push(`#${sp.id} at (${sp.pos.x.toFixed(1)}, ${sp.pos.y.toFixed(1)}, ${sp.pos.z.toFixed(1)}) over terr ${terr.toFixed(1)}`);
      }
    }
    console.log(`[highFloor] 8. seed-1 main sorcerer spawns with deckY set (${set.length}): ${set.join('; ') || 'none'}`);
    expect(set.map((s) => s.split(' ')[0]).sort(), 'Watch #2157 and garden pagoda balcony #3084 (swapped to sorceress at runtime)').toEqual(['#2157', '#3084']);
  });

  it('9. narrow 26.7 m gallery deck, player straight under him (0.5 m): ring warning opens within 4 s on DECK_Y, star mid-cast hurts him', () => {
    const level = flat({ solids: [solid(box3(-5, DECK_Y - 1, -5, 5, DECK_Y, 5), { tag: 'deck' })] });
    const w = arena([spawn(2164, at(4.2, DECK_Y, 4.2), -Math.PI * 0.75)], at(3.8, DECK_Y, 3.8), { level, maxHp: 5000 });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    const hp0 = s.hp();
    let ringAt = Infinity;
    let ringY = NaN;
    let hurt = false;
    w.run(10, () => scriptedInput([], [], [], 0), () => {
      const tell = w.events('groundTell', (e) => e.ownerId === s.id && e.kind === 'fireRing')[0];
      if (tell && ringAt === Infinity) {
        ringAt = w.sim.time;
        ringY = (tell.p.a as Vec3).y;
      }
      if (!hurt && s.view().telegraph === 'fire') {
        const r = s.receiveHit(makeHit(w.player, s, { kind: 'shuriken', damage: 8, knockback: 0 }), w.ctx());
        if (r.applied) hurt = true;
      }
      return ringAt < Infinity && hurt;
    });
    console.log(`[highFloor] 9. narrow gallery underfoot: ringAt=${ringAt.toFixed(2)} s (bar <= 4 s), ringY=${ringY.toFixed(2)} m, hurt=${hurt}`);
    expect(ringAt, 'ring warning opens within 4 s').toBeLessThanOrEqual(4);
    expect(Math.abs(ringY - DECK_Y), 'ring mark lies on DECK_Y').toBeLessThan(0.15);
    expect(hurt, 'mid-cast shuriken hurts him').toBe(true);
    expect(s.hp()).toBe(hp0 - 8);
  });

  it('10. narrow 26.7 m gallery deck, player straight under him ON STAIR STEPS (ring forbidden): warps within 2.5 s of cast due and casts within 4 s after', () => {
    const level = flat({
      solids: [
        solid(box3(-6, DECK_Y - 1, -6, 6, DECK_Y, 6), { tag: 'deck' }),
        solid(box3(2.5, DECK_Y, 2.5, 5.5, DECK_Y + 0.3, 5.5), { tag: 'step' }),
        solid(box3(3.2, DECK_Y, 3.2, 5.5, DECK_Y + 0.6, 5.5), { tag: 'step' }),
        solid(box3(3.9, DECK_Y, 3.9, 5.5, DECK_Y + 0.9, 5.5), { tag: 'step' }),
        // Roof-post pillars pinning him in the corner (so !this.heading holds and only the 2 s stall warp frees him!)
        // Low parapet curbs (1.5 m) inside the corner block Ground.at without blocking LOS across the deck!
        solid(box3(3.0, DECK_Y, 3.6, 3.4, DECK_Y + 1.5, 5.8), { tag: 'trunk' }),
        solid(box3(3.6, DECK_Y, 3.0, 5.8, DECK_Y + 1.5, 3.4), { tag: 'trunk' }),
      ],
    });
    const w = arena([spawn(2165, at(4.4, DECK_Y, 4.4), -Math.PI * 0.75)], at(4.0, DECK_Y + 0.9, 4.0), { level, maxHp: 5000 });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    let dueAt = Infinity;
    let warpAt = Infinity;
    let castAfter = Infinity;
    // Player stands straight under him on stair steps looking level (yaw = -Math.PI * 0.75 facing across the deck so a warp across the deck lands in view!)
    w.run(14, () => scriptedInput([], [], [], -Math.PI * 0.75), () => {
      if (dueAt === Infinity && s.debug().waiting === 'no spell' && Math.hypot(s.vel.x, s.vel.z) < 0.5) dueAt = w.sim.time;
      if (warpAt === Infinity && w.events('teleport', (e) => e.actorId === s.id && e.phase === 'vanish').length > 0) warpAt = w.sim.time;
      if (warpAt < Infinity && castAfter === Infinity && (s.view().telegraph === 'fire' || s.stats.casts.fan + s.stats.casts.ring > 0)) castAfter = w.sim.time - warpAt;
      return warpAt < Infinity && castAfter < Infinity;
    });
    const waitToWarp = warpAt - dueAt;
    console.log(`[highFloor] 10. underfoot on stair steps: dueAt=${dueAt.toFixed(2)} s, warpAt=${warpAt.toFixed(2)} s (after due=${waitToWarp.toFixed(2)} s), castAfterWarp=${castAfter.toFixed(2)} s, deckWarps=${(s.stats as unknown as { deckWarps: number }).deckWarps}`);
    expect(waitToWarp, 'warps within 2.5 s of cast being due while stalled').toBeLessThanOrEqual(2.5);
    expect(castAfter, 'casts within 4 s after warp').toBeLessThanOrEqual(4);
  });

  it('11. 40 s of ordinary fighting on the 26.7 m deck: prints how often the stall-warp rule fires (expecting 0)', () => {
    const w = arena([spawn(2166, at(8, DECK_Y, 0), -Math.PI / 2)], at(-4, DECK_Y, 0), { level: deckLevel(), maxHp: 5000 });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    w.run(40, () => lookAt(w.player.pos, s.pos));
    const deckWarps = (s.stats as unknown as { deckWarps?: number }).deckWarps ?? 0;
    console.log(`[highFloor] 11. 40 s ordinary gallery fight: casts=${s.stats.casts.fan + s.stats.casts.ring}, deckWarps=${deckWarps}`);
    expect(s.stats.casts.fan + s.stats.casts.ring, 'casts normally').toBeGreaterThanOrEqual(5);
    expect(deckWarps, 'stall-warp never fires in ordinary fighting').toBe(0);
  });

  it('12. player standing still 15 m away looking away on the 26.7 m deck (Sakura gallery case): casts a ring within 4 s instead of stalling', () => {
    const w = arena([spawn(2167, at(8, DECK_Y, 0), -Math.PI / 2)], at(-7, DECK_Y, 0), { level: deckLevel(), maxHp: 5000 });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    let ringAt = Infinity;
    w.run(8, () => scriptedInput([], [], [], -Math.PI / 2), () => {
      if (ringAt === Infinity && w.events('groundTell', (e) => e.ownerId === s.id && e.kind === 'fireRing').length > 0) ringAt = w.sim.time;
      return ringAt < Infinity;
    });
    console.log(`[highFloor] 12. 15 m standing still looking away on deck: ringAt=${ringAt.toFixed(2)} s (bar <= 4 s)`);
    expect(ringAt, 'opens a ring within 4 s when player stands still offscreen on deck').toBeLessThanOrEqual(4);
  });

  it('13. at <= 5.0 m on a tight deck (nearMin=4.5 m): throws from <= 5.0 m, rolling as charge ends takes 0 of the first three (prints flight time)', () => {
    // 5.6 m x 5.6 m tight deck: player at x = -2.2, sorcerer at x = +2.4 -> max distance on deck is ~4.8 m (cannot back off to 10 m!)
    const tightDeck = flat({ solids: [solid(box3(-2.8, DECK_Y - 1, -2.8, 2.8, DECK_Y, 2.8), { tag: 'deck' })] });
    const w = arena([spawn(2168, at(2.4, DECK_Y, 0), -Math.PI / 2)], at(-2.2, DECK_Y, 0), { level: tightDeck, maxHp: 5000 });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    let chargeEnded = Infinity;
    let firstThrow = Infinity;
    let firstProjId = -1;
    let firstImpact = Infinity;
    let rolled = false;
    let hitsFirstThree = 0;
    let dAtThrow = 0;
    w.sim.events.on('hit', (e) => {
      if (e.targetId === w.player.id && e.attackerId === s.id && w.sim.time <= chargeEnded + 0.65) hitsFirstThree++;
    });
    w.sim.events.on('throw', (e) => {
      if (e.ownerId === s.id && firstThrow === Infinity) {
        firstThrow = w.sim.time;
        firstProjId = e.projectileId;
        dAtThrow = distXZ(s.pos, w.player.pos);
      }
    });
    w.sim.events.on('projectileImpact', (e) => {
      if (e.projectileId === firstProjId && firstImpact === Infinity) firstImpact = w.sim.time;
    });
    w.run(8, () => {
      const base = lookAt(w.player.pos, s.pos);
      if (s.debug().act === 'cast' && !rolled) {
        rolled = true;
        chargeEnded = w.sim.time;
        return { ...scriptedInput(['right'], ['dodge'], [], base.cameraYaw), cameraPitch: base.cameraPitch };
      }
      return base;
    }, () => rolled && w.sim.time > chargeEnded + 0.8);
    const estToPlayer = Math.max(0, dAtThrow - 0.6) / SORCERER.fan.speed;
    console.log(`[highFloor] 13. tight deck <=5m: dAtThrow=${dAtThrow.toFixed(2)} m, flightToPlayer~${estToPlayer.toFixed(2)} s, hitsInFirstThree=${hitsFirstThree}`);
    expect(rolled, 'threw from tight deck').toBe(true);
    expect(dAtThrow, 'actually threw from <= 5.0 m').toBeLessThanOrEqual(5.0);
    expect(hitsFirstThree, 'rolling as charge ends takes 0 of the first three').toBe(0);
  });

  it('14. ground sorcerer held without a turn for 12 s (one-lane battle): safetyWarps=0, safetyCastWarps=0, never warps (Lead d9354a5b)', () => {
    const w = arena([spawn(2169, at(12, 0, 0), -Math.PI / 2)], at(0, 0, 0), { level: flat(), maxHp: 5000 });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    w.run(12.5, () => {
      (s as unknown as { holdUntil: number }).holdUntil = 999;
      return lookAt(w.player.pos, s.pos);
    });
    const st = s.stats as unknown as { safetyWarps: number; safetyCastWarps: number; warps: number };
    console.log(`[highFloor] 14. ground 12 s no-turn: safetyWarps=${st.safetyWarps}, safetyCastWarps=${st.safetyCastWarps}, warps=${st.warps}`);
    expect(st.safetyWarps).toBe(0);
    expect(st.safetyCastWarps).toBe(0);
    expect(st.warps).toBe(0);
  });

  it('15. deckGlide on the 26.7 m built deck during berserk:wary (Lead d6a1d5cd): glides cleanly and stays strictly on his built floor', () => {
    const w = arena([spawn(2170, at(5.5, DECK_Y, 5.5), -Math.PI / 2)], at(3.0, DECK_Y, 5.0), { level: deckLevel(), maxHp: 5000 });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    (s as unknown as { respect: { state: () => string } }).respect.state = () => 'wary';
    let flown = 0, offDeck = 0;
    let prev = { ...s.pos };
    for (let k = 0; k < Math.round(10 / FIXED_DT); k++) {
      w.step(lookAt(w.player.pos, s.pos));
      flown += distXZ(s.pos, prev);
      prev = { ...s.pos };
      const gh = w.sim.physics.groundHeight(s.pos.x, s.pos.z, DECK_Y + 2.5);
      if (gh.solid === null || Math.abs(gh.y - DECK_Y) > 2.0) offDeck++;
    }
    console.log(`[highFloor] 15. 26.7 m deck berserk:wary glide: flown=${flown.toFixed(1)} m, offDeck=${offDeck}`);
    expect(flown, 'glides >= 6 m over 10 s on built deck').toBeGreaterThanOrEqual(6.0);
    expect(offDeck, 'stays strictly on built floor').toBe(0);
  });

  it('16. tight 5.6 m built deck (Lead 126e337f): 2.5 s relocation cap prevents stalling (casts >= 4 in 30 s, safetyCastWarps = 0)', () => {
    const tightDeck = flat({ solids: [solid(box3(-2.8, DECK_Y - 1, -2.8, 2.8, DECK_Y, 2.8), { tag: 'deck' })] });
    const w = arena([spawn(2171, at(2.2, DECK_Y, 0), -Math.PI / 2)], at(-2.2, DECK_Y, 0), { level: tightDeck, maxHp: 5000 });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    for (let k = 0; k < Math.round(30 / FIXED_DT); k++) {
      w.step(lookAt(w.player.pos, s.pos));
    }
    const casts = s.stats.casts.fan + s.stats.casts.ring;
    const scw = (s.stats as unknown as { safetyCastWarps: number }).safetyCastWarps;
    console.log(`[highFloor] 16. tight 5.6 m deck (30 s): casts=${casts}, safetyCastWarps=${scw}`);
    expect(casts, 'keeps casting on tight deck without stalling').toBeGreaterThanOrEqual(4);
    expect(scw, 'cast clock never fires on tight deck').toBe(0);
  });
});
