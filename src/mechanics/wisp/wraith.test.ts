// THE MAUSOLEUM WRAITH GUARD (src/mechanics/wisp/wraith.ts): Captain 990a4107, Mechanics Lead 624fd9c7.
// Every rule has a row with a // GUARDS comment.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Actor, type Battle, type EnemySpawn, type InputState, type Level, type SimContext } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, distXZ, forwardFromYaw, type Vec3 } from '../../core/math';
import { heldBattles, NO_BATTLES, persistableKilled } from '../../game/runSave';
import { squadFor } from '../enemies';
import { Battles } from '../enemies/battle';
import { at, flatLevel, setupReal } from '../enemies/testkit';
import { onGround, standsBy } from '../shared/battle';
import { deliverHit, makeHit, type HitResultEx } from '../shared/damage';
import { inPicture } from '../shared/perception';
import { yawToward } from '../shared/targeting';
import { TURN } from '../shared/turn';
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

// ---------------------------------------------------------------- IN A HEART BATTLE (Level.battles names its group)
const WRAITH_ID = 4901;
const FELLOW_ID = 4902;
const G = 490;

/** A fellow member who only stands there and knows of the player: the row says when he falls. */
function makeFellow(pos: Vec3): { actor: Actor; fall(): void } {
  let hp = 1;
  const vel = at(0, 0, 0);
  const actor: Actor & { groupId: number } = {
    id: FELLOW_ID, groupId: G, kind: 'ninja', faction: 'enemy', pos, vel, yaw: 0,
    bounds: () => box3(pos.x - 0.35, 0, pos.z - 0.35, pos.x + 0.35, 1.7, pos.z + 0.35),
    alive: () => hp > 0,
    hp: () => hp,
    maxHp: () => 1,
    awareness: () => 'alert',
    receiveHit: () => ({ applied: false, damage: 0, killed: false }),
    update: () => {},
    view: () => ({ id: FELLOW_ID, kind: 'ninja', pos, vel, yaw: 0, anim: 'idle', animTime: 0, animProgress: 0, comboIndex: 0, charge: 0, grounded: true, wallNormal: null, climbDir: null, height: 1.7, hp, maxHp: 1, invulnerable: false, hitFlash: 0, awareness: 'alert', hidden: false, aim: null, targetId: null }),
  };
  return { actor, fall: () => void (hp = 0) };
}

/** The wraith in a battle run by the real runner. The player is put back on `he` and made whole before every step, and looks at the wraith
 *  (while there is none to see: where he last looked) through a camera 4 m behind him. */
function battleStage(he: Vec3, rules: Partial<Battle> = {}, withFellow = false, id = WRAITH_ID) {
  const spawn = makeSpawn({ id });
  const fellow = withFellow ? makeFellow(at(0, 0, -8)) : null;
  const level: Level = { ...makeLevel(), battles: [{ groupId: G, gap: 0.4, ground: GROUND, ...rules }] };
  const enemies: EnemySpawn[] = [spawn, ...(fellow ? [{ id: FELLOW_ID, kind: 'ninja' as const, pos: at(0, 0, -8), yaw: 0, groupId: G }] : [])];
  level.spawns = { ...level.spawns, enemies };
  const w = setupReal([], { ...he }, level, 0);
  const wraith = createWraith(spawn, level) as WraithActor;
  w.sim.add(wraith);
  if (fellow) w.sim.add(fellow.actor);
  const battles = new Battles(level);
  const camera = (yaw: number): InputState => {
    const i = look(yaw);
    const f = forwardFromYaw(yaw);
    i.cameraPos = at(me.he.x - f.x * 4, 2.2, me.he.z - f.z * 4);
    i.aimDir = { x: f.x, y: 0, z: f.z };
    i.fovY = Math.PI / 3;
    i.aspect = 16 / 9;
    return i;
  };
  const me = {
    w, wraith, fellow, battles, level,
    he: { ...he },
    yaw: 0,
    /** false: he keeps looking along `yaw` */
    follow: true,
    turn: () => squadFor(w.sim.physics, G).turn!,
    ctx: (): SimContext => w.sim.context(camera(me.yaw), FIXED_DT),
    strikes: [] as { tellId: number; dangerStart: number; at: number }[],
    cancelled: [] as number[],
    rises: 0,
    step(): void {
      Object.assign(w.player.pos, me.he);
      w.player.health.hp = w.player.health.max;
      if (me.follow && !wraith.untargetableNow()) me.yaw = yawToward(me.he, wraith.pos);
      w.sim.step(camera(me.yaw), FIXED_DT);
      battles.step(me.ctx());
    },
    /** Steps until `done`, for `secs` at most: whether it came. */
    until(secs: number, done: () => boolean): boolean {
      for (let i = 0; i < Math.round(secs * 60); i++) {
        me.step();
        if (done()) return true;
      }
      return false;
    },
    run: (secs: number, each: () => void = () => {}): void => void me.until(secs, () => (each(), false)),
    hit: (): HitResultEx => deliverHit(me.ctx(), wraith, makeHit(w.player, wraith, { kind: 'swipe', damage: 10, knockback: 0 })),
    /** The rules of every grave it rises from, read on the step in which it begins to rise. */
    expectGoodRise(what: string): void {
      expect(wraith.currentSeq(), what).toBe('rise');
      expect(onGround(GROUND, wraith.pos.x, wraith.pos.z), `${what}: on the ground`).toBe(true);
      expect(distXZ(wraith.pos, me.he), `${what}: >= 5 m`).toBeGreaterThanOrEqual(WRAITH.minRiseDist - 0.05);
      expect(inPicture(me.ctx(), { ...wraith.pos, y: wraith.pos.y + WISP.chest }), `${what}: in his picture`).toBe(true);
    },
  };
  w.sim.events.on('groundTell', (e) => {
    if (e.ownerId !== id) return;
    if (e.kind === 'wispRise') me.rises++;
    if (e.kind === 'wispStrike') me.strikes.push({ tellId: e.tellId!, dangerStart: e.dangerStart!, at: w.sim.time });
  });
  w.sim.events.on('groundTellCancel', (e) => {
    if (e.ownerId === id) me.cancelled.push(e.tellId);
  });
  return me;
}
type BattleStage = ReturnType<typeof battleStage>;

function expectBuried(s: BattleStage, what: string): void {
  const v = s.wraith.view();
  expect(s.wraith.currentSeq(), what).toBe('buried');
  expect([v.hidden, v.presence, v.untargetable, s.wraith.noBodyContact], what).toEqual([true, 0, true, true]);
}

describe('the wraith in a heart battle (wraith.ts)', () => {
  it("an opening: buried, unseen and not to be hit until its `alone` is over, then it rises from a grave in the player's picture", () => {
    // GUARDS WraithActor.runBuried() / released() (TURN.alone), receiveHit() while buried, pickGrave()
    const s = battleStage(at(0, 0, 4), { opening: { quiet: 1, alone: 3 } });
    expectBuried(s, 'before the first step');
    s.run(2.9, () => expectBuried(s, `t=${s.w.sim.time.toFixed(2)}`));
    expect(s.battles.reports()[0].state, 'it woke, and so the battle began').toBe('fighting');
    const blow = makeHit(s.w.player, s.wraith, { kind: 'swipe', damage: 10, knockback: 0 });
    expect(s.wraith.receiveHit(blow, s.ctx())).toEqual({ applied: false, damage: 0, killed: false });
    expect(s.wraith.lives()).toBe(3);
    expect(s.rises).toBe(0);

    expect(s.until(0.5, () => s.wraith.currentSeq() === 'rise'), 'released, it rises').toBe(true);
    s.expectGoodRise('first rise');
    expect(distXZ(s.wraith.pos, s.he), '>= 8 m where a grave allows it').toBeGreaterThanOrEqual(WRAITH.farRiseDist);
    expect(s.rises).toBe(1);
    // the same rise as ever: not to be hit below half presence, whole at its end
    expect(s.wraith.view().hidden).toBe(false);
    expect(s.hit().applied).toBe(false);
    expect(s.until(WRAITH.riseTime[0] + 0.1, () => s.wraith.currentSeq() === 'hover')).toBe(true);
    expect(s.wraith.view().presence).toBeUndefined();
  });

  it('funeral #7716 stays over the grave through the lift and before contact, then returns to the knight’s picture', () => {
    const s = battleStage(at(0, 0, 5.5), { opening: { mourning: true, first: FELLOW_ID, quiet: 1.5, alone: 5 } }, true, 7716);
    const wr = s.wraith;
    s.follow = false;
    s.w.sim.step(s.ctx().input, FIXED_DT); // alert fellow, battle not yet opened
    expect(wr.currentSeq()).toBe('rise');
    Object.assign(s.fellow!.actor.pos, at(-8, 0, 3));
    s.yaw = yawToward(s.he, s.fellow!.actor.pos); // knight to his left; grave behind him, 8.5 m away
    for (let i = 0; i < 5 * 60; i++) {
      s.w.sim.step(s.ctx().input, FIXED_DT);
      expect(distXZ(wr.pos, POST)).toBe(0);
    }
    expect(wr.pos).toEqual(POST);
    expect(wr.currentSeq()).toBe('hover');
    const release = s.w.sim.time + 5;
    s.run(5);
    expect(s.strikes).toHaveLength(0);
    expect((wr as unknown as { outOfPicT: number }).outOfPicT).toBe(0);
    let first = Infinity, streak = 0;
    const warnings: number[] = [];
    s.w.sim.events.on('enemyTelegraph', e => { if (e.enemyId === wr.id) warnings.push(streak); });
    s.run(40, () => {
      streak = inPicture(s.ctx(), { ...wr.pos, y: wr.pos.y + WISP.chest }) ? streak + 1 : 0;
      if (streak) first = Math.min(first, s.w.sim.time - release);
    });
    const times = s.strikes.map(t => t.at - release);
    console.log(`[funeral steer] back=${first.toFixed(2)}s warns=${times.map(t => t.toFixed(2))} prior visible ticks=${warnings}`);
    expect(times.length).toBeGreaterThan(0);
    expect(times[0]).toBeLessThanOrEqual(10);
    expect(warnings).toHaveLength(times.length);
    expect(Math.min(...warnings)).toBeGreaterThanOrEqual(29); // warning tick itself is the 30th
    for (const [i, last] of times.entries()) expect((times[i + 1] ?? 40) - last).toBeLessThanOrEqual(15);
  });

  it('standing by: buried until the battle lets it join', () => {
    // GUARDS WraithActor.released(): standsBy
    const s = battleStage(at(0, 0, 4), { standBy: [{ id: WRAITH_ID, fallen: 1 }] }, true);
    s.step();
    expect(standsBy(s.w.sim.physics, s.wraith)).toBe(true);
    s.run(4, () => expectBuried(s, `t=${s.w.sim.time.toFixed(2)}`));
    s.fellow!.fall();
    expect(s.until(1, () => s.wraith.currentSeq() === 'rise')).toBe(true);
    s.expectGoodRise('it joins');
  });

  it('a grave near him or behind him is not taken: >= 5 m where nothing in his picture is 8 m away, and none out of his picture', () => {
    // GUARDS pickGrave(): farRiseDist before minRiseDist, inPicture
    const near = battleStage(at(0, 0, 11)); // (the post 3 m ahead, one grave 7 m ahead, the others out of the picture)
    expect(near.until(1, () => near.wraith.currentSeq() === 'rise')).toBe(true);
    near.expectGoodRise('7 m ahead');
    expect(distXZ(near.wraith.pos, at(0, 0, 18))).toBeLessThan(0.1);

    const back = battleStage(at(0, 0, 11));
    back.yaw = Math.PI; // (the two graves at z 4 are before him now)
    expect(back.until(1, () => back.wraith.currentSeq() === 'rise')).toBe(true);
    back.expectGoodRise('looking the other way');
    expect(back.wraith.pos.z).toBeLessThan(5);
  });

  it("no warning while another member holds the turn; called off, or dissolved, its own turn is free in that step", () => {
    // GUARDS tryWindup(): turn.ask before the warning; callOff() and receiveHit(): groundTellCancel + turn.end
    const s = battleStage(at(0, 0, 4), {}, true);
    expect(s.until(1, () => s.wraith.currentSeq() === 'rise')).toBe(true);
    s.turn().begin(FELLOW_ID, s.w.sim.time, s.w.sim.time + 1000);
    s.run(12);
    expect(s.strikes, 'the turn is another one\'s').toEqual([]);
    s.turn().end(FELLOW_ID, s.w.sim.time);
    const freed = s.w.sim.time;
    expect(s.until(10, () => s.strikes.length === 1), 'then it is its own').toBe(true);
    expect(s.strikes[0].at).toBeGreaterThanOrEqual(freed + 0.4 - FIXED_DT - 1e-6);
    expect(s.wraith.currentSeq()).toBe('windup');
    expect(s.turn().holds(WRAITH_ID)).toBe(true);

    s.wraith.callOff(s.ctx());
    expect(s.cancelled).toEqual([s.strikes[0].tellId]);
    expect(s.turn().holds(WRAITH_ID)).toBe(false);
    expect([s.wraith.currentSeq(), s.wraith.tell()]).toEqual(['hover', null]);

    expect(s.until(12, () => s.strikes.length === 2), 'it warns again').toBe(true);
    expect(s.turn().holds(WRAITH_ID)).toBe(true);
    expect(s.hit()).toEqual({ applied: true, damage: 1, killed: false });
    expect(s.cancelled).toEqual([s.strikes[0].tellId, s.strikes[1].tellId]);
    expect(s.turn().holds(WRAITH_ID), 'dissolved in its warning').toBe(false);
    expect(s.wraith.currentSeq()).toBe('dissolve');

    expect(s.until(20, () => s.strikes.length === 3)).toBe(true);
    const turn = s.turn();
    expect(turn.holds(WRAITH_ID)).toBe(true);
    s.wraith.retire(s.ctx());
    expect(s.cancelled.at(-1)).toBe(s.strikes[2].tellId);
    expect(turn.holds(WRAITH_ID), 'taken out of the game').toBe(false);
  });

  it('left alone it charges again and again, and ends every turn itself', () => {
    // GUARDS runCut(): endTurn on the contact tick; begin()'s `latest` lies past it
    const s = battleStage(at(0, 0, 4));
    s.run(40);
    expect(s.strikes.length).toBeGreaterThanOrEqual(3);
    expect(s.wraith.stats.cuts).toBeGreaterThan(0);
    expect(s.turn().stats).toMatchObject({ overran: 0, clashes: 0 });
  });

  it('a cut on its contact tick is not called off', () => {
    // GUARDS callOff(): contactAt
    const s = battleStage(at(0, 0, 4));
    expect(s.until(15, () => s.strikes.length === 1)).toBe(true);
    const { at: from, dangerStart } = s.strikes[0];
    expect(s.until(2, () => s.w.sim.time >= from + dangerStart - 1e-9)).toBe(true);
    const cuts = s.wraith.stats.cuts;
    s.wraith.callOff(s.ctx());
    expect(s.cancelled).toEqual([]);
    s.step();
    expect(s.wraith.stats.cuts).toBe(cuts + 1);
  });

  it('without a place near the player it holds off in the ring and begins nothing', () => {
    // GUARDS runHover(): turn.mayPress, TURN.ring
    const s = battleStage(at(0, 0, 4), { pressing: { max: 1, within: 6 } }, true);
    expect(s.until(1, () => s.wraith.currentSeq() === 'rise')).toBe(true);
    // (the fellow keeps the one place; TURN.pressFor is 6 s)
    s.run(4.5, () => {
      s.turn().mayPress(FELLOW_ID, s.w.sim.time, 3);
      if (s.wraith.currentSeq() === 'hover') expect(distXZ(s.wraith.pos, s.he)).toBeGreaterThanOrEqual(TURN.ring.min - 0.5);
    });
    expect(s.wraith.currentSeq()).toBe('hover');
    expect(s.strikes).toEqual([]);
    expect(s.until(10, () => s.strikes.length > 0), 'the place is free').toBe(true);
  });

  it("across the battle's edge it opens no warning and loses no life", () => {
    // GUARDS seesPlayer() / receiveHit(): edgeBetween
    const s = battleStage(at(0, 0, 4));
    expect(s.until(3, () => s.wraith.currentSeq() === 'hover')).toBe(true);
    const before = s.strikes.length;
    s.he = at(0, 0, -12); // (2 m outside)
    s.run(6);
    expect(s.strikes.length).toBe(before);
    expect(s.hit().applied, 'turned at the edge').toBe(false);
    const blow = makeHit(s.w.player, s.wraith, { kind: 'swipe', damage: 10, knockback: 0 });
    expect(s.wraith.receiveHit(blow, s.ctx())).toEqual({ applied: true, damage: 0, killed: false });
    expect(s.wraith.lives()).toBe(3);

    // buried, it does not even wake for him out there
    const out = battleStage(at(0, 0, -12));
    out.run(3, () => expectBuried(out, 'he is outside'));
    expect(out.wraith.awareness()).toBe('unaware');
  });

  it('on the ground: two lives, each risen again from a grave before him, and the third kill; the warning stays 1.0 s on all three', () => {
    // GUARDS receiveHit() in a battle, pickGrave() on lives 2 and 3, WISP.charge.minWarning; the save's rule for a battle not won
    const s = battleStage(at(0, 0, 6));
    for (let life = 1; life <= 3; life++) {
      expect(s.until(3, () => s.wraith.currentSeq() === 'rise'), `life ${life} rises`).toBe(true);
      s.expectGoodRise(`life ${life}`);
      const seen = s.strikes.length;
      expect(s.until(20, () => s.strikes.length > seen), `life ${life} warns`).toBe(true);
      expect(s.strikes[seen].dangerStart, `life ${life}`).toBeGreaterThanOrEqual(WISP.charge.minWarning - 1e-6);
      expect(s.hit()).toEqual({ applied: true, damage: 1, killed: life === 3 });
      expect([s.wraith.lives(), s.wraith.alive()]).toEqual([3 - life, life < 3]);
      expect(s.turn().holds(WRAITH_ID)).toBe(false);
    }
    expect(persistableKilled([WRAITH_ID], [], new Set(), heldBattles(s.level, new Set())), 'not saved before the battle is won').toEqual([]);
    s.step();
    expect(s.battles.reports()[0].state).toBe('won');
  });

  it("a battle of another group changes nothing for the tomb's guard", () => {
    // GUARDS the constructor: `battle` only for its own group
    const level: Level = { ...makeLevel(), battles: [{ groupId: 7701, gap: 0.4, ground: [box3(40, 0, 40, 50, 0, 50)] }] };
    const guard = createWraith(makeSpawn(), level) as WraithActor;
    expect(guard.currentSeq()).toBe('idle');
    expect([guard.view().hidden, guard.view().presence, guard.view().untargetable]).toEqual([false, undefined, undefined]);
    expect(guard.pos).toEqual(POST);
  });

  it('on its own ground with cover blocking sight or charge lane (west lantern corner, heart well, great tree, tall marker): seeks a clear spot and opens its first warning within 4 s without returning', () => {
    // GUARDS runHover() LOS/charge-lane seeking (Captain bb1a1448, Lead 09cb2dac)
    // Cove corner: west cliff wall at x=-3.5 + west stone lantern between player (0, 8) and wraith (-1, 2) -> stalls 26 s on main without cure
    const coveSolids: Level['solids'] = [
      { id: 900, material: 'stone', tag: 'cliff', box: box3(-6, 0, -5, -3.2, 8, 15) },
      { id: 901, material: 'stone', tag: 'mausoleum-lantern', shape: 'cylinder', box: box3(-1.3, 0, 6.1, -0.3, 2.2, 7.1) },
      { id: 902, material: 'stone', tag: 'grave', box: box3(-1.6, 0, 1.4, -0.6, 1.4, 2.2) },
    ];
    const cases: { name: string; solids: Level['solids']; player: Vec3; wraith: Vec3 }[] = [
      { name: 'tomb west lantern corner', solids: coveSolids, player: at(0, 0, 8), wraith: at(-2.5, 0, 1.5) },
      { name: 'heart well (r=1.4, h=3.0)', solids: [{ id: 910, material: 'stone', tag: 'heart-well', shape: 'cylinder', box: box3(-1.4, 0, 8.6, 1.4, 3.0, 11.4) }], player: at(0, 0, 7), wraith: at(0, 0, 13) },
      { name: 'great tree (r=1.32, h=12)', solids: [{ id: 911, material: 'wood', tag: 'trunk', shape: 'cylinder', box: box3(-1.32, 0, 8.68, 1.32, 12, 11.32) }], player: at(0, 0, 7), wraith: at(0, 0, 13) },
      { name: 'tall marker (r=0.46, h=2.2)', solids: [{ id: 912, material: 'stone', tag: 'mourners-marker', shape: 'cylinder', box: box3(-0.46, 0, 9.54, 0.46, 2.2, 10.46) }], player: at(0, 0, 7), wraith: at(0, 0, 13) },
    ];
    for (const c of cases) {
      const level = makeLevel(c.solids);
      const w = setupReal([], c.player, level, 0);
      const wr = createWraith(makeSpawn({ ground: [box3(-20, 0, -5, 20, 0, 25)] }), level) as WraithActor;
      w.sim.add(wr);
      wr.pos.x = c.wraith.x; wr.pos.y = c.wraith.y; wr.pos.z = c.wraith.z;
      (wr as unknown as { setSeq: (s: string) => void }).setSeq('hover');
      (wr as unknown as { inPictureT: number }).inPictureT = WRAITH.inPictureBeforeWarn;
      let warnedAt = -1;
      let returned = false;
      for (let i = 0; i < Math.round(4.0 / FIXED_DT); i++) {
        // Track it from the player: a fixed +Z view leaves the west lantern behind the camera.
        const input = look(yawToward(w.player.pos, wr.pos));
        input.cameraPos = { ...w.player.pos, y: w.player.pos.y + 1.5 };
        w.step(input);
        const seq = wr.currentSeq();
        if (seq === 'return') returned = true;
        if (seq === 'windup' || seq === 'dash') { warnedAt = w.sim.time; break; }
      }
      expect(returned, `${c.name}: must not enter return while player is on its ground`).toBe(false);
      expect(warnedAt, `${c.name}: must open first warning within 4 s (got ${warnedAt})`).toBeGreaterThan(0);
    }
  });

  it('the clear spot it seeks is the nearest of its ring, and its charge is not played through from any that is farther', () => {
    // GUARDS findSightSpot() (each spot looked at costs a whole charge: 10,000 questions to the world in one step at the mourners' grave)
    type Inner = { findSightSpot(c: SimContext, p: Actor, band: typeof WISP.hover): Vec3 | null; planCharge(c: SimContext, aim: Vec3, from: Vec3): unknown; seesFrom(c: SimContext, q: Vec3, p: Actor): boolean };
    const tree: Level['solids'] = [{ id: 911, material: 'wood', tag: 'trunk', shape: 'cylinder', box: box3(-1.32, 0, 8.68, 1.32, 12, 11.32) }];
    for (const from of [at(0, 0, 13), at(2, 0, 13), at(-3, 0, 12), at(0.5, 0, 16)]) {
      const level = makeLevel(tree), w = setupReal([], at(0, 0, 7), level, 0);
      const wr = createWraith(makeSpawn({ ground: [box3(-20, 0, -5, 20, 0, 25)] }), level) as WraithActor, inner = wr as unknown as Inner;
      w.sim.add(wr);
      Object.assign(wr.pos, from);
      const c = w.ctx(), plan = inner.planCharge.bind(wr), looked: number[] = [];
      let clear = 0;
      inner.planCharge = (k, aim, q) => { const r = plan(k, aim, q); looked.push(distXZ(wr.pos, q)); if (r) clear++; return r; };
      const spot = inner.findSightSpot(c, w.player, WISP.hover)!, far = distXZ(wr.pos, spot), r = distXZ(w.player.pos, spot);
      expect(plan(c, w.player.pos, spot), 'he can charge from it').not.toBeNull();
      expect(clear, 'clear charges played through').toBeLessThanOrEqual(2);
      const home = yawToward(w.player.pos, wr.pos);
      for (let k = 0; k < 24; k++) {
        const f = forwardFromYaw(home + (k * Math.PI) / 12), q = at(w.player.pos.x + f.x * r, 0, w.player.pos.z + f.z * r);
        if (distXZ(wr.pos, q) < far - 1e-6) expect(inner.seesFrom(c, q, w.player) && !!plan(c, w.player.pos, q), `nearer, at bearing ${k}`).toBe(false);
      }
    }
  });

  it('player leaves its ground: still returns to post after disengageTime (8 s)', () => {
    // GUARDS runHover() !onOwnGround disengage path
    const s = stage(at(0, 0, 5), 0, { ground: [box3(-20, 0, 0, 20, 0, 25)] });
    s.step(look(0), 10);
    expect(s.wraith.currentSeq()).toBe('hover');
    // Move player off ground (z = -6)
    s.player.pos.z = -6;
    let returned = false;
    for (let i = 0; i < Math.round(9.0 / FIXED_DT); i++) {
      s.step(look(0), 1);
      if (s.wraith.currentSeq() === 'return' || s.wraith.currentSeq() === 'idle') { returned = true; break; }
    }
    expect(returned).toBe(true);
  });

  it('open ground over 20 s: step-for-step identical to main (LOS-seeking never fires in plain sight)', () => {
    // GUARDS runHover() invariance in open ground (Lead 09cb2dac)
    const s = stage(at(0, 0, 5), 0);
    const snaps: string[] = [];
    for (let i = 0; i < Math.round(20 / FIXED_DT); i++) {
      s.step(look(0), 1);
      if (i % 120 === 0) snaps.push(`${i}:${s.wraith.currentSeq()}:${s.wraith.pos.x.toFixed(3)},${s.wraith.pos.z.toFixed(3)}`);
    }
    expect(snaps).toEqual([
      '0:hover:0.000,14.000',
      '120:recover:-0.095,6.196',
      '240:hover:-0.320,9.037',
      '360:hover:-2.026,12.483',
      '480:recover:-0.373,5.748',
      '600:hover:-1.349,8.479',
      '720:hover:-3.899,11.309',
      '840:recover:-0.530,5.239',
      '960:hover:-2.167,7.572',
      '1080:hover:-5.387,9.673',
    ]);
  });
});
