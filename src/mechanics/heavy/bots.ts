// Scripted player bots for the heavy-samurai measurements (test-only; imported by *.test.ts). Real player + real kit.
// Every bot works against a GROUP (heavies + blades): it reads the tells of every living enemy, answers the most urgent
// one (the soonest strike), punishes whichever enemy is open (recovery / stagger / hurt), and retargets after a kill.
//   spam    — attacks the nearest living enemy every 7 frames, walks in, never dodges
//   panic   — rolls (seeded direction) the instant ANY tell appears; otherwise mashes like spam
//   skilled — frame-perfect answers (cleave: sidestep; sweep / shove / blade slash: roll through; thrust / throw: roll
//             sideways), punishes open enemies (charge spin into a heavy's long recovery, else the combo)
//   decent  — skilled with a 0.25 s ± 0.04 reaction and 20 % of the tells missed
// HEAVY-GUARD (the flanker rules, as the lone-heavy guard bench): skilled / decent never swing at a heavy's closed FRONT —
// they answer each heavy swing toward his flank (roll THROUGH the sweep, sidestep the cleave, roll off the thrust) and
// punish his RECOVERY from BEHIND (he does not turn in it; his front takes × 0.6); a stagger is punished from anywhere
import type { Action, Actor, InputState } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { distXZ, norm3, Rng, sub3 } from '../../core/math';
import type { Player } from '../player';
import { chestOf, yawToward } from '../shared/targeting';
import { HEAVY, MOVE } from '../shared/tuning';
import { isHeavy, type HeavyActor } from './heavy';
import { at, flatLevel, setupReal, spawn } from './testkit';

const DT = FIXED_DT;

/** Camera-relative input aimed at `target` from behind `from` (the camera fields the real kit reads). */
export function aimed(from: Actor, target: Actor, down: Action[] = [], pressed: Action[] = [], yawOffset = 0): InputState {
  const yaw = yawToward(from.pos, target.pos) + yawOffset;
  const i = scriptedInput(down, pressed, [], yaw);
  const c = chestOf(from);
  const fwd = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
  i.cameraPos = { x: c.x - fwd.x * 3, y: c.y + 1, z: c.z - fwd.z * 3 };
  i.aimDir = norm3(sub3(chestOf(target), i.cameraPos));
  return i;
}

export interface FightResult {
  won: boolean;
  died: boolean;
  t: number;
  pipsLost: number;
  heavyHp: number;
  damageBy: Record<string, number>;
  staggers: number;
  shoves: number;
  /** (bench) shoves that hit him; a fingerprint of every step: all bodies, headings and health, in full, and every event */
  shoveHits: number;
  trace: string;
  /** When the first heavy fell (s), or null. */
  heavyDownAt: number | null;
}

export type BotKind = 'spam' | 'panic' | 'skilled' | 'decent';

/**
 * One fight of the real player against `heavies` heavies (default 1) and `blades` blades on flat ground; `seed` varies
 * the start (and the decent bot's reactions / misses, the panic bot's roll directions). Ends when the player or every
 * enemy is down, or at maxTime.
 */
export function fight(kind: BotKind, seed: number, opts: { heavies?: number; blades?: number; phantoms?: number; maxTime?: number } = {}): FightResult {
  const rng = new Rng(0x7e57 + seed * 977);
  const bearing = rng.range(-0.6, 0.6);
  const dist = rng.range(4, 6);
  const c = at(Math.sin(bearing) * dist, 0, Math.cos(bearing) * dist);
  const nh = opts.heavies ?? 1;
  const spawns = [];
  for (let k = 0; k < nh; k++) spawns.push(spawn(301 + k, at(c.x + (k - (nh - 1) / 2) * 2.2, 0, c.z + (k % 2) * 1.2), bearing + Math.PI));
  for (let b = 0; b < (opts.blades ?? 0); b++) spawns.push(spawn(401 + b, at((b ? 3.5 : -3.5) + c.x, 0, c.z + 1.5), Math.PI, 'blade'));
  // (the journey's leg-4 group: a heavy with a blade and a PHANTOM)
  for (let f = 0; f < (opts.phantoms ?? 0); f++) spawns.push(spawn(501 + f, at((f ? -3.5 : 3.5) + c.x, 0, c.z + 2.5), Math.PI, 'phantom'));
  const w = setupReal(spawns, at(0, 0, 0), flatLevel(), bearing);
  const p = w.player as unknown as Player;
  w.step();
  for (const e of w.enemies) (e as unknown as { notice(c: unknown, a: unknown, r: string): void }).notice(w.ctx(), { ...p.pos }, 'group');
  const LEAD = Math.ceil(MOVE.dodgeIFrameStart / DT) + 1;
  const tells: { t: number; kind: string; dur: number; enemy: number; miss: boolean; react: number; answered: boolean }[] = [];
  w.sim.events.on('enemyTelegraph', (e) =>
    tells.push({ t: w.sim.time, kind: e.kind, dur: e.duration, enemy: e.enemyId, miss: kind === 'decent' && rng.next() < 0.2, react: kind === 'decent' ? 0.25 + rng.range(-0.04, 0.04) : 0, answered: false }),
  );
  let pips = 0;
  w.sim.events.on('playerDamaged', (e) => (pips += e.amount));
  const heavies = w.heavies as HeavyActor[];
  const first = heavies[0];
  const damageBy: Record<string, number> = {};
  w.sim.events.on('hit', (e) => {
    if (e.attackerId !== p.id) return;
    const t = w.enemies.find((x) => x.id === e.targetId);
    const k = `${t && isHeavy(t) ? (t as HeavyActor).debug().action : 'blade'}/${e.kind}`;
    damageBy[k] = (damageBy[k] ?? 0) + e.damage;
  });
  let staggers = 0;
  const prevAction = new Map<number, string>();
  let n = 0;
  let holdCharge = 0;
  let lastAtk = -99;
  let sidestepUntil = -1;
  let sideSign = 1;
  let panicUntil = -1;
  let panicDir: Action = 'left';
  const maxT = opts.maxTime ?? 60;
  const living = () => w.enemies.filter((e) => e.alive());
  const nearest = () => living().sort((a, b) => distXZ(a.pos, p.pos) - distXZ(b.pos, p.pos))[0];
  const isOpen = (e: Actor) => {
    const a = e.view().anim;
    return a === 'recover' || a === 'stagger' || a === 'hurt';
  };
  const mash = (): InputState => {
    const t = nearest();
    if (!t) return scriptedInput([]);
    const go: Action[] = distXZ(p.pos, t.pos) > 2.0 ? ['forward'] : [];
    return n % 7 === 0 ? aimed(p, t, go, ['attack']) : aimed(p, t, go);
  };
  const policy = (): InputState => {
    n++;
    const now = w.sim.time;
    if (kind === 'spam') return mash();
    if (kind === 'panic') {
      const fresh = tells.find((t) => !t.answered && now - t.t < t.dur);
      if (fresh) {
        fresh.answered = true;
        panicDir = (['left', 'right', 'back', 'forward'] as Action[])[Math.floor(rng.next() * 4)];
        panicUntil = now + 0.05;
        const t = nearest();
        return t ? aimed(p, t, [panicDir], ['dodge']) : scriptedInput([panicDir], ['dodge']);
      }
      if (now < panicUntil) {
        const t = nearest();
        return t ? aimed(p, t, [panicDir]) : scriptedInput([panicDir]);
      }
      return mash();
    }
    // skilled / decent: the most urgent tell of a living enemy (soonest strike) that this bot noticed
    const urgent = tells
      .filter((t) => {
        const e = w.enemies.find((x) => x.id === t.enemy);
        return !!e && e.alive() && !t.miss && now - t.t >= t.react && now - t.t < t.dur + 0.3;
      })
      .sort((a, b) => a.t + a.dur - (b.t + b.dur))[0];
    if (urgent) {
      const owner = w.enemies.find((x) => x.id === urgent.enemy)!;
      const left = urgent.dur - (now - urgent.t);
      holdCharge = 0;
      if (urgent.kind === 'slam' && left > -0.15) {
        if (sidestepUntil < now) {
          sidestepUntil = now + left + 0.15;
          sideSign = n % 2 ? 1 : -1;
        }
        return aimed(p, owner, [sideSign > 0 ? 'right' : 'left']);
      }
      const dodging = p.motor.mode === 'dodge';
      if ((urgent.kind === 'sweep' || urgent.kind === 'slash') && left <= LEAD * DT && left > 0 && !dodging) return aimed(p, owner, ['forward'], ['dodge']);
      if ((urgent.kind === 'thrust' || urgent.kind === 'throw' || urgent.kind === 'shoot') && left <= LEAD * DT && left > 0 && !dodging) return aimed(p, owner, ['right'], ['dodge']);
      if (left > 0) return aimed(p, owner, distXZ(p.pos, owner.pos) < 3 ? ['back'] : []);
    }
    // punish: the nearest OPEN enemy; else keep a respectful distance from the nearest one
    const open = living()
      .filter(isOpen)
      .sort((a, b) => distXZ(a.pos, p.pos) - distXZ(b.pos, p.pos))[0];
    if (open) {
      const dist = distXZ(p.pos, open.pos);
      // HEAVY-GUARD: a heavy's recovery from BEHIND — go round to his back (sprinting) when standing in his front arc
      if (isHeavy(open) && (open as HeavyActor).debug().action === 'recover' && (open as HeavyActor).inFront(p.pos)) {
        const h = open as HeavyActor;
        const rel = Math.atan2(p.pos.x - h.pos.x, p.pos.z - h.pos.z) - h.yaw;
        const side = Math.sin(rel) >= 0 ? 1 : -1;
        const back = { x: h.pos.x + Math.sin(h.yaw + side * 2.4) * 1.4, y: p.pos.y, z: h.pos.z + Math.cos(h.yaw + side * 2.4) * 1.4 };
        const yaw = yawToward(p.pos, back);
        const i = aimed(p, open, ['sprint']);
        // move keys toward `back` relative to the camera yaw that faces him
        const cy = yawToward(p.pos, open.pos);
        const rx = Math.sin(yaw - cy);
        const fz = Math.cos(yaw - cy);
        const keys: Action[] = [];
        if (fz > 0.3) keys.push('forward');
        else if (fz < -0.3) keys.push('back');
        if (rx > 0.3) keys.push('right');
        else if (rx < -0.3) keys.push('left');
        for (const k of keys) i.down[k] = true;
        i.move = { x: (i.down.right ? 1 : 0) - (i.down.left ? 1 : 0), y: (i.down.forward ? 1 : 0) - (i.down.back ? 1 : 0) };
        return i;
      }
      if (dist > 1.9) return aimed(p, open, ['forward']);
      if (isHeavy(open)) {
        const d = (open as HeavyActor).debug();
        const left = d.action === 'stagger' ? HEAVY.staggerTime - d.actionT : (d.attack === 'cleave' ? HEAVY.cleave.recover : d.attack === 'thrust' ? HEAVY.thrust.recover : HEAVY.sweep.recover) - d.actionT;
        if (holdCharge > 0) {
          holdCharge += DT;
          if (holdCharge >= 0.95 || left < 0.25) {
            holdCharge = 0;
            return aimed(p, open, []);
          }
          return aimed(p, open, ['attack']);
        }
        if (d.action === 'recover' && d.poise <= 40 && left >= 1.1) {
          holdCharge = DT;
          return aimed(p, open, ['attack'], ['attack']);
        }
      }
      if (n - lastAtk >= 9) {
        lastAtk = n;
        return aimed(p, open, [], ['attack']);
      }
      return aimed(p, open, []);
    }
    holdCharge = 0;
    const t = nearest();
    if (!t) return scriptedInput([]);
    const dist = distXZ(p.pos, t.pos);
    if (dist > 3.0) return aimed(p, t, ['forward']);
    if (dist < 2.4) return aimed(p, t, ['back']);
    return aimed(p, t, []);
  };
  let t = 0;
  let heavyDownAt: number | null = null;
  let h32 = 2166136261 >>> 0;
  const mix = (q: string) => {
    for (let i = 0; i < q.length; i++) h32 = Math.imul(h32 ^ q.charCodeAt(i), 16777619) >>> 0;
  };
  for (let k = 0; k < Math.round(maxT / DT) && living().length > 0 && p.alive(); k++) {
    w.step(policy());
    t += DT;
    for (const e of [p as unknown as Actor, ...w.enemies]) mix(`${e.pos.x},${e.pos.y},${e.pos.z},${(e as unknown as { yaw?: number }).yaw},${e.hp()};`);
    for (const h of heavies) {
      const a = h.debug().action;
      if (a === 'stagger' && prevAction.get(h.id) !== 'stagger') staggers++;
      prevAction.set(h.id, a);
    }
    if (heavyDownAt === null && heavies.some((h) => !h.alive())) heavyDownAt = t;
  }
  const shoves = w.events('enemyTelegraph', (e) => e.kind === 'slash' && heavies.some((h) => h.id === e.enemyId)).length;
  const shoveHits = w.events('hit', (e) => e.targetId === p.id && e.kind === 'enemyRush' && heavies.some((h) => h.id === e.attackerId)).length;
  for (const e of w.log) mix(`${e.type}@${e.time}${JSON.stringify(e.p)}`);
  return { won: living().length === 0, died: !p.alive(), t, pipsLost: pips, heavyHp: first.hp(), damageBy, staggers, shoves, shoveHits, trace: h32.toString(16), heavyDownAt };
}
