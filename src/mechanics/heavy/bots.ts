// Scripted player bots for the heavy-samurai measurements (test-only; imported by *.test.ts). Real player + real kit.
import type { Action, Actor, InputState } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { distXZ, norm3, Rng, sub3 } from '../../core/math';
import type { Player } from '../player';
import { chestOf, yawToward } from '../shared/targeting';
import { MOVE } from '../shared/tuning';
import type { HeavyActor } from './heavy';
import { at, setupReal, spawn, flatLevel } from './testkit';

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
  /** When the heavy fell (s), or null. */
  heavyDownAt: number | null;
}

/** Bot policies: `spam` (attack every 7 frames, never dodges), `skilled` (frame-perfect answers + punishes), `decent`. */
export type BotKind = 'spam' | 'skilled' | 'decent';

/**
 * One fight of the real player against one heavy (plus optional blades) on flat ground; seed varies the start bearing /
 * distance (and the decent bot's reaction jitter and misses).
 */
export function fight(kind: BotKind, seed: number, opts: { blades?: number; maxTime?: number } = {}): FightResult {
  const rng = new Rng(0x7e57 + seed * 977);
  const bearing = rng.range(-0.6, 0.6);
  const dist = rng.range(4, 6);
  const heavyAt = at(Math.sin(bearing) * dist, 0, Math.cos(bearing) * dist);
  const spawns = [spawn(301, heavyAt, bearing + Math.PI)];
  for (let b = 0; b < (opts.blades ?? 0); b++) spawns.push(spawn(401 + b, at((b ? 3 : -3) + heavyAt.x, 0, heavyAt.z + 1.5), Math.PI, 'blade'));
  const w = setupReal(spawns, at(0, 0, 0), flatLevel(), bearing);
  const p = w.player as unknown as Player;
  const h = w.heavies[0] as HeavyActor;
  w.step();
  for (const e of w.enemies) (e as unknown as { notice(c: unknown, a: unknown, r: string): void }).notice(w.ctx(), { ...p.pos }, 'group');
  const m = () => p.motor;
  const LEAD = Math.ceil(MOVE.dodgeIFrameStart / DT) + 1;
  // telegraph tracking (for skilled / decent): when each started, whether the decent bot will miss it, reaction time
  const tells: { t: number; kind: string; dur: number; enemy: number; miss: boolean; react: number }[] = [];
  w.sim.events.on('enemyTelegraph', (e) => tells.push({ t: w.sim.time, kind: e.kind, dur: e.duration, enemy: e.enemyId, miss: kind === 'decent' && rng.next() < 0.2, react: kind === 'decent' ? 0.25 + rng.range(-0.04, 0.04) : 0 }));
  let pips = 0;
  w.sim.events.on('playerDamaged', (e) => (pips += e.amount));
  const damageBy: Record<string, number> = {};
  w.sim.events.on('hit', (e) => {
    if (e.attackerId !== p.id || e.targetId !== h.id) return;
    const k = `${h.debug().action}/${e.kind}`;
    damageBy[k] = (damageBy[k] ?? 0) + e.damage;
  });
  let staggers = 0;
  let heavyDownAt: number | null = null;
  let prev = h.debug().action;
  let n = 0;
  let holdCharge = 0;
  let lastAtk = -99;
  let sidestepUntil = -1;
  let sideSign = 1;
  const maxT = opts.maxTime ?? 60;
  const policy = (): InputState => {
    n++;
    const now = w.sim.time;
    const d = h.debug();
    const dist = distXZ(p.pos, h.pos);
    if (kind === 'spam') {
      // mash attack every 7 frames at the nearest living enemy (the heavy first), walk in when out of reach, never dodge
      const t = h.alive() ? h : w.enemies.filter((e) => e.alive()).sort((a, b) => distXZ(a.pos, p.pos) - distXZ(b.pos, p.pos))[0];
      if (!t) return aimed(p, h, []);
      const go: Action[] = distXZ(p.pos, t.pos) > 2.0 ? ['forward'] : [];
      if (n % 7 === 0) return aimed(p, t, go, ['attack']);
      return aimed(p, t, go);
    }
    // skilled / decent: answer the heavy's current telegraph (the most recent one of an enemy still winding up)
    const tell = [...tells].reverse().find((t) => now - t.t < t.dur + 0.3);
    if (tell && h.alive()) {
      const left = tell.dur - (now - tell.t);
      const noticed = !tell.miss && now - tell.t >= tell.react;
      if (noticed && left > -0.25) {
        holdCharge = 0;
        if (tell.kind === 'slam' && left > -0.15) {
          // cleave: sidestep out of the narrow line
          if (sidestepUntil < now) {
            sidestepUntil = now + left + 0.15;
            sideSign = n % 2 ? 1 : -1;
          }
          return aimed(p, h, [sideSign > 0 ? 'right' : 'left']);
        }
        if ((tell.kind === 'sweep' || tell.kind === 'slash') && left <= LEAD * DT && left > 0 && m().mode !== 'dodge') return aimed(p, h, ['forward'], ['dodge']); // roll through
        if (tell.kind === 'thrust' && left <= LEAD * DT && left > 0 && m().mode !== 'dodge') return aimed(p, h, ['right'], ['dodge']); // roll sideways
        if (left > 0) return aimed(p, h, dist < 3 ? ['back'] : []);
      }
    }
    // punish windows: recovery and stagger; else keep a respectful distance (just outside its reach)
    const open = d.action === 'recover' || d.action === 'stagger';
    if (open) {
      if (dist > 1.9) return aimed(p, h, ['forward']);
      // charge-spin to break poise when the window is long enough (a cleave's recovery / a fresh stagger), else combo
      const left = d.action === 'stagger' ? 1.6 - d.actionT : (d.attack === 'cleave' ? 1.3 : d.attack === 'thrust' ? 1.1 : 1.0) - d.actionT;
      if (holdCharge > 0) {
        holdCharge += DT;
        if (holdCharge >= 0.95 || left < 0.25) {
          holdCharge = 0;
          return aimed(p, h, []);
        }
        return aimed(p, h, ['attack']);
      }
      if (d.action === 'recover' && d.poise <= 40 && left >= 1.1) {
        holdCharge = DT;
        return aimed(p, h, ['attack'], ['attack']);
      }
      if (n - lastAtk >= 9) {
        lastAtk = n;
        return aimed(p, h, [], ['attack']);
      }
      return aimed(p, h, []);
    }
    holdCharge = 0;
    if (dist > 3.0) return aimed(p, h, ['forward']);
    if (dist < 2.4) return aimed(p, h, ['back']);
    return aimed(p, h, []);
  };
  let t = 0;
  // the fight lasts until the player or EVERY enemy is down
  for (let k = 0; k < Math.round(maxT / DT) && w.enemies.some((e) => e.alive()) && p.alive(); k++) {
    w.step(policy());
    t += DT;
    const a = h.debug().action;
    if (a === 'stagger' && prev !== 'stagger') staggers++;
    if (heavyDownAt === null && !h.alive()) heavyDownAt = t;
    prev = a;
  }
  const shoves = w.events('enemyTelegraph', (e) => e.kind === 'slash' && e.enemyId === h.id).length;
  return { won: !w.enemies.some((e) => e.alive()), died: !p.alive(), t, pipsLost: pips, heavyHp: h.hp(), damageBy, staggers, shoves, heavyDownAt };
}
