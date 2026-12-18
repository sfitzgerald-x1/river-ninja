// Scripted player bots for the Hollow Ronin fairness bench (test-only). Real player + real kit, BASE KIT ONLY (no
// abilities: the Ronin is boss 3, the player will have Rush and Ink Fire there, which only make it easier).
//   spam    — attacks the nearest enemy every 7 frames, walks in, never dodges
//   decent  — reads tells with a 0.25 s ± 0.04 reaction, misses 20 % of them; rolls the cut / the dash; attacks the
//             Ronin only while he shows EXPOSED (a swipe combo), else keeps its distance; kills phantoms in their recovery
//   skilled — the same, frame-perfect, and it chases the exposed window (runs in, swipes) and punishes every recovery
//   second  — skilled + the "second hit": when he is POISED and in range it throws a shuriken to force an evade, then a
//             second shuriken at his arrival point (it lands inside the exposed window)
import type { Action, Actor, InputState } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { distXZ, norm3, Rng, sub3 } from '../../core/math';
import type { Player } from '../player';
import { chestOf, yawToward } from '../shared/targeting';
import { MOVE, RONIN } from '../shared/tuning';
import { RONIN_ID } from './testkit';
import { graveyard, roninSpawns, setupReal, at, engage, solid } from './testkit';
import { box3 } from '../../core/math';

const DT = FIXED_DT;

/** Camera-relative input aimed at `target` from behind `from` (the camera fields the real kit reads). */
export function aimedAt(from: Actor, target: Actor, down: Action[] = [], pressed: Action[] = []): InputState {
  const yaw = yawToward(from.pos, target.pos);
  const i = scriptedInput(down, pressed, [], yaw);
  const c = chestOf(from);
  const fwd = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
  i.cameraPos = { x: c.x - fwd.x * 3, y: c.y + 1, z: c.z - fwd.z * 3 };
  i.aimDir = norm3(sub3(chestOf(target), i.cameraPos));
  return i;
}

export type RoninBot = 'spam' | 'aimed' | 'decent' | 'skilled' | 'second' | 'kiter' | 'kiterNoDodge' | 'percher';
export interface RoninFight {
  won: boolean;
  died: boolean;
  t: number;
  pipsLost: number;
  evades: number;
  closeHits: number; // pairs of hits on the player < 0.25 s apart
  hitLog: string[];
  hpLeft: number;
}

export function roninFight(kind: RoninBot, seed: number, opts: { phantoms?: number; maxTime?: number; trace?: boolean } = {}): RoninFight {
  const rng = new Rng(0x40417 + seed * 7919);
  const level = graveyard();
  // the perch camper: a 1.2 m pillar 3.1 m high (no footprint for him on it; too high for his rising cut)
  if (kind === 'percher') level.solids.push(solid(box3(-0.6, 0, -6.6, 0.6, 3.1, -5.4), 'stone', 'perch'));
  const w = setupReal(roninSpawns(opts.phantoms ?? 0), kind === 'percher' ? at(0, 3.12, -6) : at(rng.range(-3, 3), 0, rng.range(-8, -5)), level, 0);
  const p = w.player as unknown as Player;
  const r = w.ronin;
  w.step();
  engage(w);
  for (const ph of w.phantoms) ph.notice(w.ctx(), { ...p.pos }, 'group');
  const tells: { t: number; kind: string; dur: number; enemy: number; miss: boolean; react: number }[] = [];
  w.sim.events.on('enemyTelegraph', (e) => tells.push({ t: w.sim.time, kind: e.kind, dur: e.duration, enemy: e.enemyId, miss: kind === 'decent' && rng.next() < 0.2, react: kind === 'decent' ? 0.25 + rng.range(-0.04, 0.04) : 0 }));
  let pips = 0;
  const hitTimes: number[] = [];
  const hitLog: string[] = [];
  w.sim.events.on('hit', (e) => {
    if (e.targetId === p.id && e.damage > 0) hitLog.push(`${w.sim.time.toFixed(1)}s ${e.kind} by ${e.attackerId} (ronin ${r.debug().state}/${r.debug().attack})`);
  });
  w.sim.events.on('playerDamaged', (e) => {
    pips += e.amount;
    if (e.amount > 0) hitTimes.push(w.sim.time);
  });
  const LEAD = Math.ceil(MOVE.dodgeIFrameStart / DT) + 1;
  let n = 0;
  let lastAtk = -99;
  let lastThrow = -99;
  const living = () => w.enemies.filter((e) => e.alive());
  const nearest = () => living().sort((a, b) => distXZ(a.pos, p.pos) - distXZ(b.pos, p.pos))[0];
  const policy = (): InputState => {
    n++;
    const now = w.sim.time;
    if (kind === 'percher') return r.alive() && n % 30 === 0 ? aimedAt(p, r, [], ['throw']) : aimedAt(p, r, []);
    if (kind === 'aimed' && r.alive()) {
      // mashes at the Ronin himself, walking in, never dodging
      const go: Action[] = distXZ(p.pos, r.pos) > 2.0 ? ['forward'] : [];
      return n % 7 === 0 ? aimedAt(p, r, go, ['attack']) : aimedAt(p, r, go);
    }
    if (kind === 'kiterNoDodge' && r.alive()) {
      // keeps 8–11 m and throws whenever it can; never dodges
      const d = distXZ(p.pos, r.pos);
      const mv: Action[] = d < 8 ? ['back'] : d > 11 ? ['forward'] : [];
      return n % 12 === 0 ? aimedAt(p, r, mv, ['throw']) : aimedAt(p, r, mv);
    }
    if (kind === 'spam') {
      const t = nearest();
      if (!t) return scriptedInput([]);
      const go: Action[] = distXZ(p.pos, t.pos) > 2.0 ? ['forward'] : [];
      return n % 7 === 0 ? aimedAt(p, t, go, ['attack']) : aimedAt(p, t, go);
    }
    // answer the soonest noticed tell of a living enemy
    const urgent = tells
      .filter((t) => {
        const e = w.enemies.find((x) => x.id === t.enemy);
        return !!e && e.alive() && !t.miss && now - t.t >= t.react && now - t.t < t.dur + 0.3;
      })
      .sort((a, b) => a.t + a.dur - (b.t + b.dur))[0];
    if (urgent) {
      const owner = w.enemies.find((x) => x.id === urgent.enemy)!;
      const left = urgent.dur - (now - urgent.t);
      if (left <= LEAD * DT && left > 0 && p.motor.mode !== 'dodge') return aimedAt(p, owner, [urgent.kind === 'rush' ? 'left' : 'back'], ['dodge']);
      if (left > 0) return aimedAt(p, owner, []);
    }
    if (kind === 'kiter' && r.alive()) {
      const d = distXZ(p.pos, r.pos);
      const mv: Action[] = d < 8 ? ['back'] : d > 11 ? ['forward'] : [];
      return n % 12 === 0 ? aimedAt(p, r, mv, ['throw']) : aimedAt(p, r, mv);
    }
    // punish: the Ronin while EXPOSED; a phantom in its recovery
    if (r.alive() && r.view().exposed) {
      const d = distXZ(p.pos, r.pos);
      if (d > 1.8) return aimedAt(p, r, kind === 'decent' ? ['forward'] : ['forward', 'sprint']);
      if (n - lastAtk >= 9) {
        lastAtk = n;
        return aimedAt(p, r, [], ['attack']);
      }
      return aimedAt(p, r, []);
    }
    const openPh = w.phantoms.filter((ph) => ph.alive() && ph.view().anim === 'recover').sort((a, b) => distXZ(a.pos, p.pos) - distXZ(b.pos, p.pos))[0];
    if (openPh) {
      if (distXZ(p.pos, openPh.pos) > 1.8) return aimedAt(p, openPh, ['forward']);
      if (n - lastAtk >= 9) {
        lastAtk = n;
        return aimedAt(p, openPh, [], ['attack']);
      }
      return aimedAt(p, openPh, []);
    }
    // the "second hit": force an evade with a shuriken, then throw again at the arrival (inside the exposed window)
    if (kind === 'second' && r.alive() && n - lastThrow >= 20) {
      const st = r.debug().state;
      if (r.debug().poised && st === 'idle' && distXZ(p.pos, r.pos) < 12) {
        lastThrow = n;
        return aimedAt(p, r, [], ['throw']);
      }
      if (st === 'evade' && r.debug().stateT >= RONIN.evade.time * 0.5) {
        lastThrow = n;
        return aimedAt(p, r, [], ['throw']);
      }
    }
    const t = r.alive() ? r : nearest();
    if (!t) return scriptedInput([]);
    const d = distXZ(p.pos, t.pos);
    if (d > 4.5) return aimedAt(p, t, ['forward']);
    if (d < 3) return aimedAt(p, t, ['back']);
    return aimedAt(p, t, []);
  };
  let t = 0;
  const maxT = opts.maxTime ?? 180;
  const trace: string[] = [];
  for (let k = 0; k < Math.round(maxT / DT) && r.alive() && p.alive(); k++) {
    w.step(policy());
    t += DT;
    if (opts.trace && k % 120 === 0) {
      const d = r.debug();
      trace.push(`${t.toFixed(0)}s ronin ${d.state} exposedT ${d.exposedT.toFixed(2)} pos ${r.pos.x.toFixed(1)},${r.pos.z.toFixed(1)} player ${p.pos.x.toFixed(1)},${p.pos.z.toFixed(1)} ${p.motor.mode} d ${distXZ(p.pos, r.pos).toFixed(1)} hp ${r.hp().toFixed(0)} seenTells ${tells.length}`);
    }
  }
  if (opts.trace) hitLog.push(...trace);
  let close = 0;
  for (let i = 1; i < hitTimes.length; i++) if (hitTimes[i] - hitTimes[i - 1] < 0.25 - 1e-6) close++;
  void RONIN_ID;
  return { won: !r.alive(), died: !p.alive(), t, pipsLost: pips, evades: r.debug().evades, closeHits: close, hitLog, hpLeft: r.hp() };
}
