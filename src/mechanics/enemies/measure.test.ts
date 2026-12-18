// Play-measurements of the ninjas against the REAL player + combat kit (v2 item 2). Opt-in: MEASURE=1 npx vitest run
// src/mechanics/enemies/measure.test.ts — prints numbers, asserts nothing beyond "it ran".
import { describe, expect, it } from 'vitest';
import type { InputState } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { dist3, distXZ, norm3, Rng, sub3, yawOf } from '../../core/math';
import { chestOf } from '../shared/targeting';
import { COMBAT, NINJA, PLAYER } from '../shared/tuning';
import { swipeReach, TACTICS } from './tactics';
import { squadFor } from './index';
import { at, setup, setupReal, spawn } from './testkit';
import { createNinja, NinjaActor } from './index';
import { createPlayer } from '../player';
import type { PlayerOptions } from '../shared/player';
import { HEADER, row, runCohort, slideLoopBot, spamBot, type EnemyMaker } from '../combat/bench';
import { FIXED_DT } from '../../core/contract';
import { deliverHit, makeHit } from '../shared/damage';
import { KNOCKDOWN } from '../shared/tuning';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const on = env.MEASURE === '1';
const PI = Math.PI;
type W = ReturnType<typeof setupReal>;

/** Input that aims the camera from the player's chest at `target` (shuriken aim + soft target + move frame). */
function aimAt(w: W, target: Vec3, down: string[] = [], pressed: string[] = []): InputState {
  const from = chestOf(w.player);
  const d = norm3(sub3(target, from));
  const i = scriptedInput(down as never, pressed as never, [], yawOf(d));
  i.cameraPos = { x: from.x - d.x * 0.5, y: from.y - d.y * 0.5, z: from.z - d.z * 0.5 };
  i.aimDir = d;
  i.cameraPitch = Math.asin(Math.max(-1, Math.min(1, d.y)));
  return i;
}

const squad4 = (cx: number, cz: number, g = 10) => [
  spawn(960, at(cx, 0, cz + 3), PI, { groupId: g }),
  spawn(961, at(cx + 3, 0, cz), -PI / 2, { groupId: g }),
  spawn(962, at(cx - 3, 0, cz), PI / 2, { groupId: g }),
  spawn(963, at(cx, 0, cz - 3), 0, { groupId: g }),
];

const fmt = (t: number) => (t < 0 ? 'never' : t.toFixed(2));

interface FightOpts {
  size?: number;
  bot?: 'good' | 'decent' | 'spam' | 'panic';
  seed?: number;
}
interface FightResult {
  won: boolean;
  clear: number; // s after the alert (−1: not cleared)
  pips: number; // player HP lost
  slashes: number; // completed ninja slashes (strikes)
  playerSwipes: number;
  multi: number; // player swipes that hit 2+ ninjas
  attackerReach: number; // ninja-seconds melee-token holders spent inside a standing swipe's reach
  ringerReach: number; // ninja-seconds everyone else spent there
  perfect: number;
  throws: number;
  combos: number; // player combos whose first swipe hit a ninja
  c2: number; // … whose swipe 2 hit that same ninja
  c3: number; // … whose swipe 3 hit it
  c123: number; // … all three
}

/**
 * One fight: a squad of `size` evenly on a ring of `radius` around (−10, 10) facing in; the player at the centre
 * shifted by `offset` along x. Bots: 'good' — rolls through every close telegraph at 86 % (frame-perfect) and swipes
 * at any exposed ninja within 3 m; 'decent' — reacts 0.25 s after a close telegraph starts and misses 20 % of those
 * dodges (seeded), same offence. Ends when the squad is dead (win) or the player dies (loss), at most 60 s.
 */
function fight(radius: number, offset: number, o: FightOpts = {}): FightResult {
  const size = o.size ?? 4;
  const bot = o.bot ?? 'good';
  const rng = new Rng(o.seed ?? 1);
  const cx = -10;
  const cz = 10;
  const spawns = Array.from({ length: size }, (_, k) => {
    const a = (k * 2 * PI) / size;
    return spawn(960 + k, at(cx + Math.sin(a) * radius, 0, cz + Math.cos(a) * radius), a + PI, { groupId: 10 });
  });
  const w = setupReal(spawns, at(cx + offset, 0, cz));
  w.run(0.2);
  const alertAt = w.sim.time;
  for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
  const sq = squadFor(w.sim.physics, 10);
  let swingAt = -1;
  let frame = 0;
  let rollAt = -1;
  let seenDamage = 0;
  const handled = new Set<string>();
  const planned: number[] = []; // decent bot: scheduled dodge times
  let clear = -1;
  let lost = false;
  let attackerReach = 0;
  let ringerReach = 0;
  const reach = swipeReach();
  const prevAction = new Map<number, string>();
  w.run(
    60,
    () => {
      const t = w.sim.time;
      frame++;
      const alive = w.ninjas.filter((n) => n.alive());
      if (!alive.length || lost) {
        if (!alive.length && clear < 0) clear = t - alertAt;
        return emptyInput();
      }
      if (bot === 'spam' || bot === 'panic') {
        // SPAM: attack every 7 frames when the nearest ninja is within 3.5 m, else walk at it; never dodges.
        // PANIC: the same, plus a roll in a random direction 0.25 s after taking a hit.
        const dmg = w.events('playerDamaged').length;
        if (bot === 'panic' && dmg > seenDamage) {
          seenDamage = dmg;
          rollAt = t + 0.25;
        }
        if (rollAt >= 0 && t >= rollAt) {
          rollAt = -1;
          return scriptedInput(['forward'] as never, ['dodge'] as never, [], rng.next() * 2 * PI);
        }
        const tgt = alive.sort((a, b) => distXZ(a.pos, w.player.pos) - distXZ(b.pos, w.player.pos))[0];
        const d = distXZ(tgt.pos, w.player.pos);
        if (d <= 3.5) return aimAt(w, chestOf(tgt), [], frame % 7 === 0 ? ['attack'] : []);
        return aimAt(w, chestOf(tgt), ['forward']);
      }
      for (const n of alive) {
        const d = n.debug();
        const close = distXZ(n.pos, w.player.pos) < 3.2;
        if (bot === 'good') {
          const key = `${n.id}:${Math.floor(t)}`;
          if (d.action === 'windup' && n.view().animProgress > 0.86 && close && !handled.has(key)) {
            handled.add(key);
            return aimAt(w, chestOf(n), ['forward'], ['dodge']);
          }
        } else if (d.action === 'windup' && prevAction.get(n.id) !== 'windup' && close) {
          if (rng.next() >= 0.2) planned.push(t + 0.25); // reacts 0.25 s after the telegraph starts; misses 20 %
        }
        prevAction.set(n.id, d.action);
      }
      if (bot === 'decent') {
        const due = planned.findIndex((pt) => pt <= t);
        if (due >= 0) {
          planned.splice(due, 1);
          const tgt = alive.sort((a, b) => distXZ(a.pos, w.player.pos) - distXZ(b.pos, w.player.pos))[0];
          return aimAt(w, chestOf(tgt), ['forward'], ['dodge']);
        }
      }
      const prey = alive
        .filter((n) => ['recover', 'hurt', 'stagger', 'throwRelease', 'none', 'backstep'].includes(n.debug().action) && distXZ(n.pos, w.player.pos) < 3)
        .sort((a, b) => distXZ(a.pos, w.player.pos) - distXZ(b.pos, w.player.pos))[0];
      if (prey && t - swingAt > 0.12) {
        swingAt = t;
        return aimAt(w, chestOf(prey), [], ['attack']);
      }
      const tgt = alive.sort((a, b) => distXZ(a.pos, w.player.pos) - distXZ(b.pos, w.player.pos))[0];
      return distXZ(tgt.pos, w.player.pos) > 2.5 ? aimAt(w, chestOf(tgt), ['forward']) : aimAt(w, chestOf(tgt));
    },
    () => {
      if (w.events('playerDied').length) lost = true;
      if (lost || clear >= 0) return;
      for (const n of w.ninjas) {
        if (!n.alive() || distXZ(n.pos, w.player.pos) > reach) continue;
        if (sq.melee.has(n.id)) attackerReach += 1 / 60;
        else ringerReach += 1 / 60;
      }
    },
  );
  const pid = w.player.id;
  const swipes = w.events('swipe', (p) => p.ownerId === pid).map((e) => e.time);
  const hits = w.events('hit', (p) => p.attackerId === pid && (p.kind === 'swipe' || p.kind === 'spin'));
  let multi = 0;
  for (let k = 0; k < swipes.length; k++) {
    const t0 = swipes[k];
    const t1 = k + 1 < swipes.length ? swipes[k + 1] : Infinity;
    const targets = new Set(hits.filter((h) => h.time >= t0 && h.time < t1).map((h) => h.p.targetId));
    if (targets.size >= 2) multi++;
  }
  // combo connect: for each swipe with comboIndex 0 that hit a ninja, did swipes 1 and 2 of the same combo hit it?
  const sw = w.events('swipe', (p) => p.ownerId === pid);
  const hitBy = (k: number) => {
    const t0 = sw[k].time;
    const t1 = k + 1 < sw.length ? sw[k + 1].time : Infinity;
    return new Set(hits.filter((h) => h.time >= t0 && h.time < t1).map((h) => h.p.targetId as number));
  };
  let combos = 0;
  let c2 = 0;
  let c3 = 0;
  let c123 = 0;
  for (let k = 0; k < sw.length; k++) {
    if (sw[k].p.comboIndex !== 0) continue;
    const first = [...hitBy(k)][0];
    if (first === undefined) continue;
    combos++;
    const s2 = k + 1 < sw.length && sw[k + 1].p.comboIndex === 1 && hitBy(k + 1).has(first);
    const s3 = k + 2 < sw.length && sw[k + 1].p.comboIndex === 1 && sw[k + 2].p.comboIndex === 2 && hitBy(k + 2).has(first);
    if (s2) c2++;
    if (s3) c3++;
    if (s2 && s3) c123++;
  }
  return {
    combos,
    c2,
    c3,
    c123,
    won: clear >= 0 && !lost,
    clear,
    pips: Math.min(PLAYER.maxHp, w.events('playerDamaged').reduce((acc, e) => acc + (e.p.amount as number), 0)),
    slashes: w.events('swipe', (p) => p.ownerId !== pid).length,
    playerSwipes: swipes.length,
    multi,
    attackerReach,
    ringerReach,
    perfect: w.events('perfectDodge').length,
    throws: w.events('throw', (p) => p.ownerId !== pid).length,
  };
}

const LAYOUTS: [number, number][] = [];
for (let r = 3; r <= 5 + 1e-9; r += 0.5) for (const off of [-0.6, 0, 0.6]) LAYOUTS.push([r, off]);
const median = (a: number[]) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : NaN);
function summary(rs: FightResult[]): string {
  const cleared = rs.filter((r) => r.won).map((r) => r.clear);
  const swipes = rs.reduce((a, r) => a + r.playerSwipes, 0);
  const multi = rs.reduce((a, r) => a + r.multi, 0);
  return [
    `won ${rs.filter((r) => r.won).length}/${rs.length}`,
    `clear median ${fmt(median(cleared) ?? -1)} s (${fmt(Math.min(...cleared))}–${fmt(Math.max(...cleared))})`,
    `pips lost median ${median(rs.map((r) => r.pips))} (max ${Math.max(...rs.map((r) => r.pips))})`,
    `ninja slashes median ${median(rs.map((r) => r.slashes))}`,
    `2+ swipes ${((100 * multi) / Math.max(1, swipes)).toFixed(0)} %`,
    `attacker s in reach median ${median(rs.map((r) => r.attackerReach)).toFixed(2)}`,
    `ringer s in reach median ${median(rs.map((r) => r.ringerReach)).toFixed(2)}`,
    (() => {
      const n = rs.reduce((a, r) => a + r.combos, 0);
      const pc = (k: 'c2' | 'c3' | 'c123') => ((100 * rs.reduce((a, r) => a + r[k], 0)) / Math.max(1, n)).toFixed(0);
      return `combo connect (of ${n} first hits): swipe 2 ${pc('c2')} %, swipe 3 ${pc('c3')} %, all three ${pc('c123')} %`;
    })(),
  ].join(' · ');
}

describe.skipIf(!on)('measurements (real player)', () => {
  it('perch kill zone: a 4-squad below a NON-climbable 5 m wall, the player throwing shurikens from its top', () => {
    // wall-run wall x 32…34, z 70…100, 5 m, stone (not climbable); the squad stands east of it
    const w = setupReal(squad4(40, 85), at(33, 5, 85));
    w.run(0.2);
    for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
    let next = 0;
    let t = 0;
    let clearedAt = -1;
    w.run(90, () => {
      t = w.sim.time;
      const alive = w.ninjas.filter((n) => n.alive());
      if (!alive.length) {
        if (clearedAt < 0) clearedAt = t;
        return emptyInput();
      }
      const tgt = alive.sort((a, b) => dist3(a.pos, w.player.pos) - dist3(b.pos, w.player.pos))[0];
      const fire = t >= next && w.player.hud().shuriken > 0;
      if (fire) next = t + 0.3;
      return aimAt(w, chestOf(tgt), [], fire ? ['throw'] : []);
    });
    const dmg = w.events('playerDamaged').reduce((s, e) => s + (e.p.amount as number), 0);
    const kills = w.ninjas.filter((n) => !n.alive()).length;
    const landed = w.events('hit', (p) => p.attackerId === w.player.id && p.kind === 'shuriken').length;
    console.log('[perch] cleared after', clearedAt.toFixed(1), 's · ninjas killed', kills, '/ 4 · player shuriken hits', landed, '· player damage', dmg, '· player throws', w.events('throw', (p) => p.ownerId === w.player.id).length, '· ninja throws', w.events('throw', (p) => p.ownerId !== w.player.id).length, '· deaths', w.events('playerDied').length);
    expect(true).toBe(true);
  });

  it('escape upward: the player on the plateau edge above the cliff pair, then walks out of sight', () => {
    const w = setupReal([spawn(970, at(10, 0, 73), 0, { groupId: 11 }), spawn(971, at(15, 0, 72), 0, { groupId: 11 })], at(12, 12, 85), undefined, PI);
    w.run(0.2);
    const alertAt = w.sim.time;
    for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
    let topAt = -1;
    let firstThrow = -1;
    w.run(8, emptyInput(), () => {
      // completion = the climber standing (grounded) on the plateau
      if (topAt < 0 && w.ninjas.some((n) => n.pos.y > 11.9 && n.view().grounded)) topAt = w.sim.time - alertAt;
      if (firstThrow < 0 && w.events('throw').length) firstThrow = w.events('throw')[0].time - alertAt;
    });
    const dmg = w.events('playerDamaged').length;
    console.log('[escape-up] climber standing on top', topAt.toFixed(2), 's after the alert · first throw', firstThrow.toFixed(2), 's · player hits taken', dmg);
    const t0 = w.sim.time;
    w.sim.player = null;
    let searchAt = -1;
    let unawareAt = -1;
    w.run(30, emptyInput(), () => {
      if (searchAt < 0 && w.ninjas.every((n) => !n.alive() || n.awareness() !== 'alert')) searchAt = w.sim.time - t0;
      if (unawareAt < 0 && w.ninjas.every((n) => !n.alive() || n.awareness() === 'unaware')) unawareAt = w.sim.time - t0;
    });
    console.log('[escape-up] after the player vanishes: all searching after', searchAt.toFixed(2), 's · all unaware after', unawareAt.toFixed(2), 's');
    expect(true).toBe(true);
  });

  it('tactics variants: the good-play bot over 15 layouts (env VARIANTS=name:key=v,...;name2:...)', () => {
    const variants: [string, Partial<typeof TACTICS>][] = (env.VARIANTS ?? 'all on:')
      .split(';')
      .filter((v) => v.trim())
      .map((v) => {
        const [name, kvs] = v.split(':');
        const o: Record<string, number | boolean> = {};
        for (const kv of (kvs ?? '').split(',').filter((x) => x)) {
          const [key, val] = kv.split('=');
          o[key] = val === 'true' || val === 'on' ? true : val === 'false' || val === 'off' ? false : Number(val);
        }
        return [name, o as Partial<typeof TACTICS>];
      });
    const base = { ...TACTICS };
    for (const [name, o] of variants) {
      Object.assign(TACTICS, base, o);
      const rs = LAYOUTS.map(([r, off]) => fight(r, off));
      console.log(`[variant] ${name}: ${summary(rs)}`);
    }
    Object.assign(TACTICS, base);
    expect(true).toBe(true);
  }, 900_000);

  it('a decent (not frame-perfect) bot: 0.25 s reaction, 20 % missed dodges — 4-squad and 6-squad', () => {
    const base = { ...TACTICS };
    for (const [name, o] of [['v2 (all off)', { exposure: false, pincer: false, backstep: false, turtle: false, longWindup: false }], ['chosen', {}]] as [string, Partial<typeof TACTICS>][]) {
      Object.assign(TACTICS, base, o);
      for (const size of [4, 6]) {
        const rs = LAYOUTS.map(([r, off], k) => fight(r, off, { size, bot: 'decent', seed: 101 + k }));
        console.log(`[decent ${size}-squad, ${name}] ${summary(rs)}`);
      }
    }
    Object.assign(TACTICS, base);
    expect(true).toBe(true);
  }, 900_000);

  it('combat depth (plan §10.3): spam / panic / decent / good bots × TACTICS variants (env DEPTH=name:key=v,...;… · BOTS · SIZES)', () => {
    const parse = (spec: string): [string, Partial<typeof TACTICS>][] =>
      spec
        .split(';')
        .filter((v) => v.trim())
        .map((v) => {
          const [name, kvs] = v.split(':');
          const o: Record<string, number | boolean> = {};
          for (const kv of (kvs ?? '').split(',').filter((x) => x)) {
            const [key, val] = kv.split('=');
            o[key] = val === 'true' || val === 'on' ? true : val === 'false' || val === 'off' ? false : Number(val);
          }
          return [name, o as Partial<typeof TACTICS>];
        });
    const variants = parse(env.DEPTH ?? 'baseline:committed=off,punishRecovery=off,meleeRearm=0.8;all on:');
    const bots = (env.BOTS ?? 'spam,panic,decent,good').split(',') as FightOpts['bot'][];
    const sizes = (env.SIZES ?? '4').split(',').map(Number);
    const base = { ...TACTICS };
    for (const [name, o] of variants) {
      Object.assign(TACTICS, base, o);
      for (const size of sizes)
        for (const bot of bots) {
          // UNTIMED=1 approximates the combat half of plan §10.3 for the mashers: only a TIMED third swipe is the
          // heavy finisher, so a spam / panic bot's third swipe is light (local, restored after the run)
          const fin = COMBAT.swipes[2] as { heavy: boolean };
          const untimed = env.UNTIMED === '1' && (bot === 'spam' || bot === 'panic');
          if (untimed) fin.heavy = false;
          const rs = LAYOUTS.map(([r, off], k) => fight(r, off, { size, bot, seed: 101 + k }));
          fin.heavy = true;
          console.log(`[depth] ${name} · ${size === 1 ? 'lone' : `${size}-squad`} · ${bot}: ${summary(rs)}`);
        }
    }
    Object.assign(TACTICS, base);
    expect(true).toBe(true);
  }, 3_600_000);

  it('E2c slide-cut loop: a scripted leg cut every 2.2 s (+ two swipes) on the nearest blade of a 4-squad — not lockable', () => {
    // the real combat kit has no slide attack yet: a scripted hit source on the stub player. Hits deal 0 damage (a pure
    // lock test over 60 s); the player walks at the nearest blade; after each leg cut he is planted for the slide
    // attack's recovery (COMBAT.slideAttack.recovery) — the punish window
    const w = setup(squad4(0, 4), at(0, 0, 0));
    w.run(0.05);
    for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
    const T = 60;
    const down = new Map<number, number>();
    const downs = new Map<number, number[]>();
    let next = 0.5;
    let swipesDue: number[] = [];
    let target: (typeof w.ninjas)[number] | null = null;
    let recoverUntil = -1;
    let hitsTaken = 0;
    let hitsInRecovery = 0;
    let immunityBreaks = 0;
    const hp0 = w.player.health.hp;
    const t0 = w.sim.time;
    for (let f = 0; f < T * 60; f++) {
      const t = w.sim.time - t0;
      const near = w.ninjas.filter((n) => n.alive()).sort((a, b) => distXZ(a.pos, w.player.pos) - distXZ(b.pos, w.player.pos))[0];
      const inp = t < recoverUntil || !near ? emptyInput() : scriptedInput(['forward'], [], [], yawOf(sub3(near.pos, w.player.pos)));
      if (t >= next && near && distXZ(near.pos, w.player.pos) <= COMBAT.slideAttack.radius) {
        const wasDown = near.isDown();
        const before = near.debug().action;
        deliverHit(w.ctx(), near, makeHit(w.player, near, { kind: 'legSweep', damage: 0, knockback: 0 }));
        if (!wasDown && near.isDown() && before !== 'down') {
          const prev = downs.get(near.id) ?? [];
          if (prev.length && t - prev[prev.length - 1] < KNOCKDOWN.down + KNOCKDOWN.getUp + KNOCKDOWN.immunity - 1e-6) immunityBreaks++;
          downs.set(near.id, [...prev, t]);
        }
        target = near;
        swipesDue = [t + 0.3, t + 0.6];
        recoverUntil = t + COMBAT.slideAttack.recovery;
        next = t + 2.2;
      }
      if (target && swipesDue.length && t >= swipesDue[0]) {
        swipesDue.shift();
        if (target.alive() && distXZ(target.pos, w.player.pos) <= 2.6) deliverHit(w.ctx(), target, makeHit(w.player, target, { kind: 'swipe', damage: 0, knockback: 3 }));
      }
      const hpBefore = w.player.health.hp;
      w.step(inp);
      if (w.player.health.hp < hpBefore) {
        hitsTaken++;
        if (w.sim.time - t0 <= recoverUntil + 1e-9) hitsInRecovery++;
      }
      w.player.health.hp = hp0; // refill: a 60 s lock test, not a fight
      for (const n of w.ninjas) if (n.isDown()) down.set(n.id, (down.get(n.id) ?? 0) + 1);
    }
    const rows = w.ninjas.map((n) => `${n.id}: down ${(((down.get(n.id) ?? 0) / (T * 60)) * 100).toFixed(1)} % (${(downs.get(n.id) ?? []).length} knockdowns)`);
    console.log(`[E2c] slide-cut loop, 60 s: ${rows.join(' · ')} · player hits taken ${hitsTaken} (${(hitsTaken / (T / 60)).toFixed(1)} / min, ${hitsInRecovery} inside the slide recovery) · immunity breaks ${immunityBreaks}`);
    expect(immunityBreaks).toBe(0);
  });
  it('sprint escape: the player sprints straight away from the alerted squad', () => {
    const w = setupReal(squad4(-10, 10), at(-10, 0, 14));
    w.run(0.2);
    for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
    w.run(1.5);
    const sq = squadFor(w.sim.physics, 10);
    const t0 = w.sim.time;
    const gaps: string[] = [];
    let maxTok = 0;
    let searchAt = -1;
    w.run(12, scriptedInput(['forward', 'sprint'], [], [], 0), () => {
      const t = w.sim.time - t0;
      maxTok = Math.max(maxTok, sq.melee.size + sq.throwers.size);
      if (Math.abs(t % 2) < 1 / 60) gaps.push(`${t.toFixed(0)}s:${Math.min(...w.ninjas.filter((n) => n.alive()).map((n) => distXZ(n.pos, w.player.pos))).toFixed(1)}m`);
      if (searchAt < 0 && w.ninjas.every((n) => n.awareness() !== 'alert')) searchAt = t;
    });
    console.log('[sprint] nearest-ninja gap', gaps.join(' '), '· all searching after', searchAt.toFixed(1), 's · ninja throws', w.events('throw', (p) => p.ownerId !== w.player.id).length, '· hits taken', w.events('playerDamaged').length, '· max tokens', maxTok, '· player speed', Math.hypot(w.player.vel.x, w.player.vel.z).toFixed(1));
    expect(true).toBe(true);
  });

  it('noise radii vs vision: hearing distances on the test range', () => {
    console.log('[noise] hearing radius (m): walk 3 · run 7 · sprint 10 · land 8 (falls > ~2 m) · slide / wall-run / dodge 7 · attack 7 — vision', NINJA.visionRange, 'm (24 alert)');
    expect(true).toBe(true);
  });
});

// ------------------------------------------- v4.2: the REAL kit's slide-cut loop and aimed mash (combat's bench bots)
describe.skipIf(!on)('v4.2 real kit (combat bench): slide-cut loop + aimed mash', () => {
  it('slide-cut loop vs a 4-squad (down time per blade, hits taken per minute, immunity) and aimed mash vs 3 / 5 blades', () => {
    const player = (o: PlayerOptions) => createPlayer(o);
    // the slide loop: per-blade down / getUp frames recorded around each ninja's update
    const downFrames = new Map<number, number>();
    const knockdowns = new Map<number, number>();
    let immunityBreaks = 0;
    let frames = 0;
    const enemy: EnemyMaker = (sp, lvl, deps) => {
      const n = createNinja(sp, lvl, deps) as NinjaActor;
      const upd = n.update.bind(n);
      let prev = '';
      let lastUp = -Infinity;
      n.update = (ctx) => {
        upd(ctx);
        if (n.id === 960) frames++;
        const a = n.debug().action;
        if (a === 'down' || a === 'getUp') downFrames.set(n.id, (downFrames.get(n.id) ?? 0) + 1);
        if (a === 'down' && prev !== 'down') {
          knockdowns.set(n.id, (knockdowns.get(n.id) ?? 0) + 1);
          if (ctx.time - lastUp < KNOCKDOWN.immunity - 1e-6) immunityBreaks++;
        }
        if (prev === 'getUp' && a !== 'getUp') lastUp = ctx.time;
        prev = a;
      };
      return n;
    };
    const slide = runCohort({ player, enemy, bot: slideLoopBot, size: 4, maxTime: 60 });
    const secs = (frames * FIXED_DT) || 1;
    const hitsTaken = slide.reduce((a, r) => a + r.pipsLost, 0);
    const per = [...downFrames.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([id, f]) => `${id}: ${((100 * f * FIXED_DT) / secs).toFixed(1)} % down (${knockdowns.get(id) ?? 0} knockdowns)`);
    console.log(`[v4.2 real] slide-cut loop, 4-squad × 15 layouts (${secs.toFixed(1)} s fought): ${row('slide loop', slide)}`);
    console.log(`[v4.2 real]   down time across all fights (one blade id per squad slot): ${per.join(' · ')} · pips lost ${hitsTaken} (${((60 * hitsTaken) / secs).toFixed(1)} / min) · immunity breaks ${immunityBreaks}`);
    expect(immunityBreaks).toBe(0);
    for (const size of [3, 5]) {
      const rs = runCohort({ player, enemy: createNinja, bot: spamBot, size, maxTime: 60 });
      console.log(`[v4.2 real] aimed mash (spam bot) vs ${size} blades: ${row(`mash ${size}`, rs)}`);
    }
    console.log(`[v4.2 real] ${HEADER}`);
  });
});
