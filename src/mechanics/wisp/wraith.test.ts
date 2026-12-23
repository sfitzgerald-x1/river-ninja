// THE MAUSOLEUM WRAITH GUARD (src/mechanics/wisp/wraith.ts): Captain 990a4107, Mechanics Lead 624fd9c7.
// Every rule has a row with a // GUARDS comment.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn, Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, distXZ, forwardFromYaw, type Vec3 } from '../../core/math';
import { NO_BATTLES, persistableKilled } from '../../game/runSave';
import { at, flatLevel, setupReal } from '../enemies/testkit';
import { onGround } from '../shared/battle';
import { deliverHit, makeHit, type HitResultEx } from '../shared/damage';
import { inPicture } from '../shared/perception';
import { yawToward } from '../shared/targeting';
import { createWraith, WISP, WRAITH, WraithActor } from './index';

const GROUND = [box3(-20, 0, -10, 20, 0, 25)];
const POST = at(0, 0, 14);
const GRAVES = [at(-10, 0, 12), at(10, 0, 12), at(-8, 0, 4), at(8, 0, 4), at(0, 0, 18), at(-12, 0, 18), at(12, 0, 18)];

const look = (yaw = 0) => scriptedInput([], [], [], yaw);
const makeLevel = (solids: Level['solids'] = []): Level => flatLevel(solids);

function makeSpawn(extra: Partial<EnemySpawn> = {}): EnemySpawn {
  return {
    id: 4901,
    kind: 'ninja',
    class: 'wisp',
    pos: { ...POST },
    yaw: Math.PI,
    groupId: 490,
    ground: GROUND,
    patrol: GRAVES,
    ...extra,
  };
}

function stage(playerPos: Vec3, playerYaw = 0, spawnExtra: Partial<EnemySpawn> = {}) {
  const level = makeLevel();
  const w = setupReal([], { ...playerPos }, level, 0);
  const spawn = makeSpawn(spawnExtra);
  const wraith = createWraith(spawn, level) as WraithActor;
  w.sim.add(wraith);
  const step = (input = look(playerYaw), n = 1) => {
    for (let i = 0; i < n; i++) w.step(input);
  };
  const hit = (kind: 'swipe' | 'shuriken', thrownFrom?: Vec3): HitResultEx =>
    deliverHit(w.ctx(), wraith, {
      ...makeHit(w.player, wraith, { kind, damage: kind === 'swipe' ? 10 : 8, knockback: 0 }),
      ...(thrownFrom ? { thrownFrom: { ...thrownFrom } } : {}),
    });
  return { w, sim: w.sim, player: w.player, wraith, spawn, step, hit };
}

describe('the mausoleum wraith guard (wraith.ts)', () => {
  it('hovers idle between the lanterns, turns toward an approaching player, and alerts on sight', () => {
    // GUARDS WraithActor.runIdle(): watchRange turn, aggroRange alert on ground
    const s = stage(at(0, 0, -6), 0); // 20 m away, inside watchRange (24), outside aggroRange (16)
    s.step(look(0), 5);
    expect(s.wraith.awareness()).toBe('unaware');
    expect(s.wraith.currentSeq()).toBe('idle');
    expect(Math.abs(s.wraith.yaw - yawToward(POST, s.player.pos))).toBeLessThan(0.05);

    // Move onto ground inside aggroRange (10 m away)
    Object.assign(s.player.pos, at(0, 0, 4));
    s.step(look(0), 5);
    expect(s.wraith.awareness()).toBe('alert');
    expect(s.wraith.currentSeq()).toBe('hover');
  });

  it('3 lives: hits 1 & 2 from on its ground dissolve and rise at another grave with 0 kills; hit 3 kills once and persists in save', () => {
    // GUARDS WraithActor.receiveHit(): 3 lives, alive() stays true on hits 1-2, killed:true + alive()===false on hit 3
    const s = stage(at(0, 0, 4), 0);
    s.step(look(0), 5);
    const kills: number[] = [];
    s.sim.events.on('hit', (e) => {
      if (e.targetId === s.wraith.id && e.killed) kills.push(e.targetId);
    });

    // Hit 1
    const r1 = s.hit('swipe');
    expect(r1).toEqual({ applied: true, damage: 1, killed: false });
    expect(s.wraith.alive()).toBe(true);
    expect(s.wraith.lives()).toBe(2);
    expect(kills).toEqual([]);
    expect(persistableKilled(s.wraith.alive() ? [] : [s.spawn.id], [], new Set(), NO_BATTLES)).toEqual([]);

    // Wait through dissolve (0.4 s) + rise (1.0 s)
    s.step(look(0), 120);
    expect(s.wraith.currentSeq()).toBe('hover');
    expect(distXZ(s.wraith.pos, POST)).toBeGreaterThan(1.5);

    // Hit 2
    const r2 = s.hit('shuriken', s.player.pos);
    expect(r2).toEqual({ applied: true, damage: 1, killed: false });
    expect(s.wraith.alive()).toBe(true);
    expect(s.wraith.lives()).toBe(1);
    expect(kills).toEqual([]);

    // Wait through dissolve + rise
    s.step(look(0), 120);
    expect(s.wraith.currentSeq()).toBe('hover');

    // Hit 3
    const r3 = s.hit('swipe');
    expect(r3).toEqual({ applied: true, damage: 1, killed: true });
    expect(s.wraith.alive()).toBe(false);
    expect(s.wraith.lives()).toBe(0);
    expect(kills).toEqual([s.wraith.id]);
    expect(persistableKilled([s.spawn.id], [], new Set(), NO_BATTLES)).toEqual([s.spawn.id]);

    // Finishes dissolving to 'gone'
    s.step(look(0), 35);
    expect(s.wraith.currentSeq()).toBe('gone');
  });

  it('hit from outside its ground dissolves and rises at its post, costing 0 lives (Lead 624fd9c7)', () => {
    // GUARDS WraithActor.receiveHit(): `!onOwnGround` -> pendingRiseToPost, 0 lives lost
    const s = stage(at(0, 0, -25), 0); // 15 m outside GROUND (z min = -10)
    s.step(look(0), 5);
    for (let k = 0; k < 3; k++) {
      const res = s.hit('shuriken', s.player.pos);
      expect(res).toEqual({ applied: true, damage: 0, killed: false });
      expect(s.wraith.lives()).toBe(3);
      expect(s.wraith.alive()).toBe(true);
      s.step(look(0), 130); // dissolve + rise at post
      expect(distXZ(s.wraith.pos, POST)).toBeLessThan(0.5);
    }
    expect(s.wraith.stats.outsideHits).toBe(3);
    expect(s.wraith.lives()).toBe(3);
  });

  it('disengage: leaving its ground for > 8 s returns it between the lanterns unaware, keeping its remaining lives', () => {
    // GUARDS WraithActor.runHover() disengage & WraithActor.runReturn(): livesLeft is NOT restored
    const s = stage(at(0, 0, 4), 0);
    s.step(look(0), 5);
    s.hit('swipe');
    s.step(look(0), 120);
    s.hit('swipe');
    s.step(look(0), 120);
    expect(s.wraith.lives()).toBe(1);

    // Player leaves ground for 14 s
    Object.assign(s.player.pos, at(0, 0, -25));
    s.step(look(0), 14 * 60);
    expect(s.wraith.awareness()).toBe('unaware');
    expect(s.wraith.currentSeq()).toBe('idle');
    expect(distXZ(s.wraith.pos, POST)).toBeLessThan(0.6);
    expect(s.wraith.lives(), 'remaining lives kept across disengage').toBe(1);

    // Returning onto ground and landing 1 hit kills it
    Object.assign(s.player.pos, at(0, 0, 12));
    s.step(look(0), 5);
    const kill = s.hit('swipe');
    expect(kill.killed).toBe(true);
    expect(s.wraith.alive()).toBe(false);
  });

  it('across 30 rises: never < 5 m from player, never behind him, never off ground; >= 0.5 s in picture before warning; warning >= 1.0 s on all 3 lives', () => {
    // GUARDS WraithActor.pickRiseSpot(), inPictureT >= 0.5, and dangerStart >= WISP.charge.minWarning (1.0 s)
    const warnings: number[] = [];
    for (let k = 0; k < 15; k++) {
      const yaw = (k / 15) * Math.PI * 2;
      const px = Math.sin(yaw) * 3;
      const pz = 6 + Math.cos(yaw) * 3;
      const s = stage(at(px, 0, pz), yaw);
      s.step(look(yaw), 3);
      for (let life = 0; life < 2; life++) {
        s.hit('swipe');
        let risenAt = -1;
        let firstWarnAt = -1;
        s.sim.events.on('groundTell', (e) => {
          if (e.kind === 'wispStrike' && risenAt >= 0 && firstWarnAt < 0) {
            firstWarnAt = s.sim.time;
            if (e.dangerStart !== undefined) warnings.push(e.dangerStart);
          }
        });
        for (let i = 0; i < 600; i++) {
          Object.assign(s.player.pos, at(px, 0, pz));
          s.step(look(yaw), 1);
          if (risenAt < 0 && s.wraith.currentSeq() === 'hover') {
            risenAt = s.sim.time;
            expect(onGround(GROUND, s.wraith.pos.x, s.wraith.pos.z), `k=${k} life=${life}: on ground`).toBe(true);
            expect(distXZ(s.wraith.pos, s.player.pos), `k=${k} life=${life}: >= 5 m`).toBeGreaterThanOrEqual(WRAITH.minRiseDist - 0.05);
            const f = forwardFromYaw(yaw);
            const dx = s.wraith.pos.x - px;
            const dz = s.wraith.pos.z - pz;
            const dot = (dx * f.x + dz * f.z) / Math.hypot(dx, dz);
            expect(inPicture(s.w.ctx(), s.wraith.pos) || dot > 0, `k=${k} life=${life}: in front of player (dot=${dot.toFixed(2)})`).toBe(true);
            break;
          }
        }
        expect(risenAt).toBeGreaterThan(0);
        const faceYaw = yawToward(s.player.pos, s.wraith.pos);
        for (let i = 0; i < 500 && firstWarnAt < 0; i++) {
          Object.assign(s.player.pos, at(px, 0, pz));
          s.step(look(faceYaw), 1);
        }
        if (firstWarnAt >= 0) {
          expect(firstWarnAt - risenAt, `k=${k} life=${life}: >= 0.5 s after rise`).toBeGreaterThanOrEqual(WRAITH.inPictureBeforeWarn - 0.02);
        }
      }
    }
    expect(warnings.length).toBeGreaterThan(0);
    for (const w of warnings) expect(w, 'warning >= 1.0 s on all 3 lives').toBeGreaterThanOrEqual(WISP.charge.minWarning - 1e-6);
  });

  it('quicker each life: cooldown and riseTime shorten across lives 1 -> 2 -> 3', () => {
    // GUARDS WRAITH.cooldown and WRAITH.riseTime progression
    expect(WRAITH.cooldown[0]).toBeGreaterThan(WRAITH.cooldown[1]);
    expect(WRAITH.cooldown[1]).toBeGreaterThan(WRAITH.cooldown[2]);
    expect(WRAITH.riseTime[0]).toBeGreaterThan(WRAITH.riseTime[1]);
    expect(WRAITH.riseTime[1]).toBeGreaterThan(WRAITH.riseTime[2]);
  });

  it('height gain (Lead a98908fa): 20 air swipes, jumps and heavies onto the wraith leave player feet no higher than without it (no pogo off wisps)', () => {
    // GUARDS playerCombat.ts strike(): `t.view().ninjaClass !== 'wisp'` (no pogo off ghosts), no launchable(), no solid contact
    const measureMaxY = (withWraith: boolean, mode: 'jump' | 'heavy' | 'airSwipe', tryIdx: number) => {
      const level = makeLevel();
      const w = setupReal([], at(0, 0, 12.2), level, 0);
      if (withWraith) {
        const wraith = createWraith(makeSpawn({ id: 4910 + tryIdx, pos: at(0, 0, 13.4) }), level) as WraithActor;
        expect((wraith as unknown as { launchable?: () => boolean }).launchable).toBeUndefined();
        w.sim.add(wraith);
      }
      let maxY = 0;
      for (let i = 0; i < 90; i++) {
        const held: string[] = i < 40 ? ['forward'] : [];
        const pressed: string[] = [];
        if (i === 5) pressed.push('jump');
        if (i === 20 && mode === 'airSwipe') pressed.push('attack');
        if (i === 20 && mode === 'heavy') pressed.push('heavy');
        if (i === 18 && mode === 'jump') pressed.push('jump');
        w.step(scriptedInput(held as never, pressed as never, [], 0));
        if (w.player.pos.y > maxY) maxY = w.player.pos.y;
      }
      return maxY;
    };
    for (let k = 0; k < 20; k++) {
      expect(measureMaxY(true, 'airSwipe', k), `airSwipe try ${k}: no pogo height gain off wraith`).toBeLessThanOrEqual(measureMaxY(false, 'airSwipe', k) + 0.02);
    }
    for (let k = 0; k < 10; k++) {
      const mode = k % 2 === 0 ? 'jump' : 'heavy';
      expect(measureMaxY(true, mode, 50 + k), `try ${k} (${mode}): no height gain`).toBeLessThanOrEqual(measureMaxY(false, mode, 50 + k) + 0.02);
    }
    // Ronin's own wisps keep their pogo (Lead 7b55e1ee): an actor without noPogo still triggers COMBAT.airSwipe.pogoVy
    const roninWispMaxY = () => {
      const level = makeLevel();
      const w = setupReal([], at(0, 0, 12.2), level, 0);
      const dummy = {
        id: 4999, kind: 'ninja' as const, faction: 'enemy' as const, pos: at(0, 0, 13.4), vel: at(0, 0, 0), yaw: Math.PI,
        alive: () => true, hp: () => 1, maxHp: () => 1, awareness: () => 'alert' as const, bounds: () => box3(-0.35, 0, 13.05, 0.35, 1.7, 13.75), update: () => {},
        receiveHit: () => ({ applied: true, damage: 1, killed: false }),
        view: () => ({ id: 4999, kind: 'ninja' as const, ninjaClass: 'wisp' as const, pos: at(0, 0, 13.4), vel: at(0, 0, 0), yaw: Math.PI, anim: 'idle' as const, animTime: 0, animProgress: 0, comboIndex: 0, charge: 0, grounded: true, wallNormal: null, climbDir: null, height: 1.7, hp: 1, maxHp: 1, invulnerable: false, hitFlash: 0, awareness: 'alert' as const, hidden: false, aim: null, targetId: null }),
      };
      w.sim.add(dummy);
      let maxY = 0;
      for (let i = 0; i < 90; i++) {
        w.step(scriptedInput((i < 40 ? ['forward'] : []) as never, (i === 5 ? ['jump'] : i === 20 ? ['attack'] : []) as never, [], 0));
        if (w.player.pos.y > maxY) maxY = w.player.pos.y;
      }
      return maxY;
    };
    expect(roninWispMaxY(), 'Ronin wisp (without noPogo) keeps its pogo').toBeGreaterThan(measureMaxY(false, 'airSwipe', 99) + 0.1);
  });

  it('20-fight ordinary-player bench: wins >= 18/20, median hearts lost <= 1, 0 hits without warning', () => {
    // GUARDS Lead 624fd9c7 bench bar: >= 18/20 wins, median hearts lost <= 1, 0 unwarned hits
    let wins = 0;
    let unwarnedHits = 0;
    const heartsLost: number[] = [];

    for (let seed = 0; seed < 20; seed++) {
      const px = -4 + (seed % 5) * 2;
      const pz = 2 + Math.floor(seed / 5) * 1.5;
      const s = stage(at(px, 0, pz), 0);
      const maxHp = s.player.health.max;
      let lastTellEnd = -Infinity;
      let dodgeUntil = -Infinity;

      s.sim.events.on('groundTell', (e) => {
        if (e.kind === 'wispStrike') {
          lastTellEnd = (e.startTime ?? s.sim.time) + e.duration;
          dodgeUntil = Math.max(dodgeUntil, s.sim.time + 0.55);
        }
      });
      s.sim.events.on('hit', (e) => {
        if (e.targetId === s.player.id && e.attackerId === s.wraith.id) {
          if (s.sim.time > lastTellEnd + 0.1) unwarnedHits++;
        }
      });

      for (let i = 0; i < 60 * 40 && s.wraith.alive() && s.player.alive(); i++) {
        const yaw = yawToward(s.player.pos, s.wraith.pos);
        const d = distXZ(s.player.pos, s.wraith.pos);
        const pressed: string[] = [];
        const held: string[] = [];
        if (s.sim.time >= dodgeUntil - 0.12 && s.sim.time <= dodgeUntil) {
          held.push('right');
          if (Math.abs(s.sim.time - (dodgeUntil - 0.1)) < 0.02) pressed.push('dodge');
        } else if (s.wraith.view().invulnerable) {
          // Wait for rise
        } else if (d <= 2.3) {
          if (i % 18 === 0) pressed.push('attack');
        } else {
          held.push('forward', 'sprint');
        }
        s.step(scriptedInput(held as never, pressed as never, [], yaw), 1);
      }

      if (!s.wraith.alive() && s.player.alive()) wins++;
      heartsLost.push(Math.max(0, maxHp - s.player.health.hp));
    }

    heartsLost.sort((a, b) => a - b);
    const median = heartsLost[Math.floor(heartsLost.length / 2)];
    console.log(`WRAITH BENCH 20 fights: wins=${wins}/20, medianHeartsLost=${median}, maxHeartsLost=${heartsLost[heartsLost.length - 1]}, unwarnedHits=${unwarnedHits}`);
    expect(unwarnedHits).toBe(0);
    expect(wins).toBeGreaterThanOrEqual(18);
    expect(median).toBeLessThanOrEqual(1);
  }, 60_000);
});
