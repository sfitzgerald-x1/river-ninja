// Scripted player bots for the Dragon Empress fairness bench (test-only). REAL player + REAL combat kit, base kit only;
// one cohort adds a stand-in BERSERK (5 s invincible, 30 s cooldown) since the player module has no abilities yet.
//   spam    — mashes the sword at the nearest enemy (the Empress first), walks in, never dodges
//   skilled — frame-exact answers: fan → a sideways roll as the bolts arrive, then out of the burning band; line → steps
//             off it during the tell; ring → rolls outward through the thin flame; burning ground → walks out; heavy
//             tells as the heavy bench (cleave: sidestep; sweep / shove / two-cut: roll through; thrust: roll sideways);
//             breaks a levitation with 3 shurikens when it has them; punishes every landing (combo; a charge spin into a
//             broken cast) — and the heavies' recoveries when she is out of reach
//   decent  — skilled with 0.25 s ± 0.04 reactions and 20 % of the tells missed
import type { Action, Actor, InputState } from '../../core/contract';
import { FIXED_DT, moveDirWorld } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { distXZ, forwardFromYaw, norm3, rightFromYaw, Rng, sub3, type Vec3 } from '../../core/math';
import { isHeavy, type HeavyActor } from '../heavy/heavy';
import type { Player } from '../player';
import { Health } from '../shared/damage';
import { fireField } from '../shared/fire';
import { chestOf, yawToward } from '../shared/targeting';
import { COMBAT, EMPRESS, HEAVY, MOVE } from '../shared/tuning';
import type { EmpressActor, LineEffect, RingEffect } from './empress';
import { court, type Court } from './testkit';

const DT = FIXED_DT;

/** Camera-relative input aimed at `target` (camera behind the player; the real kit reads cameraPos / aimDir). */
function aimedAt(from: Actor, target: Vec3, chest: Vec3, down: Action[] = [], pressed: Action[] = [], released: Action[] = []): InputState {
  const yaw = yawToward(from.pos, target);
  const i = scriptedInput(down, pressed, released, yaw);
  const c = chestOf(from);
  const fwd = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
  i.cameraPos = { x: c.x - fwd.x * 3, y: c.y + 1, z: c.z - fwd.z * 3 };
  i.aimDir = norm3(sub3(chest, i.cameraPos));
  return i;
}

export type BotKind = 'spam' | 'decent' | 'skilled';

export interface FightResult {
  won: boolean;
  died: boolean;
  t: number;
  pipsLost: number;
  pipsBy: Record<string, number>;
  empressHp: number;
  heaviesKilled: number;
  casts: number;
  breaks: number;
  shurikensThrown: number;
  shurikenHitsOnHer: number;
  berserks: number;
  deflected: number;
  /** Mean distance her ↔ player while engaged (m), dashes and pillar hops per minute. */
  meanDist: number;
  dashesPerMin: number;
  hopsPerMin: number;
  /** Casts after which the player hit her during her landing recovery. */
  punished: number;
  /** Heavy tells that started while her fire was in the air / about to land (R2: should be 0). */
  heavyTellsInFire: number;
  /** Closest gap between two damaging hits on the player from different attackers (s). */
  closestGap: number;
  /** Guard strikes STARTED (heavy tells) in the fight. */
  guardStrikes: number;
}

export interface FightOptions {
  heavies?: boolean;
  maxTime?: number;
  berserk?: boolean;
  /** With heavies: how many fight (1 removes the second guard from the court; a measurement for the design). */
  heavyCount?: number;
  /** Bot strategy vs the guards: 'hunt' (v1: walk up to the nearest guard and bait it) or 'escort' (default since the
   *  H-ESCORT footwork: leave the holding guards alone, punish a guard only right after its strike, play her). */
  guardPlay?: 'hunt' | 'escort';
  /** MEASUREMENT ONLY: a guard's strike costs 1 pip instead of 2 (the hit's damage is halved on its way into the player). */
  guardPip1?: boolean;
  /** MEASUREMENT ONLY (R5): ESCORT guard stats — hp 120 (a fresh Health), poise 45 at the start (the heavy refills to its
   *  own HEAVY.poise after a stagger: the module has no per-spawn override yet). */
  escort?: boolean;
  /** MEASUREMENT ONLY (R5): the second guard is out of the court until she reaches phase 2. */
  secondAtPhase2?: boolean;
  trace?: (line: string) => void;
  /** Called after every sim step (diagnostics). */
  onStep?: (w: Court) => void;
}

/** One fight in the POC court. Win = the Empress defeated; loss = the player died (or maxTime). */
export function fight(kind: BotKind, seed: number, o: FightOptions = {}): FightResult {
  const rng = new Rng(0xe3 + seed * 7919);
  const start = { x: rng.range(-6, 6), y: 0, z: rng.range(-9, -5) };
  const w: Court = court({ heavies: o.heavies ?? true, playerAt: start });
  const p = w.real as Player;
  const E: EmpressActor = w.empress;
  const fire = fireField(w.sim.physics);
  if ((o.heavies ?? true) && o.heavyCount === 1) {
    const extra = w.heavies[1];
    w.sim.actors = w.sim.actors.filter((a) => a !== extra);
    w.heavies.splice(1, 1);
    w.enemies.splice(w.enemies.indexOf(extra), 1);
  }
  if (o.escort)
    for (const h of w.heavies) {
      (h as unknown as { health: Health }).health = new Health(120);
      (h as unknown as { poise: number }).poise = 45;
    }
  let reserve: (typeof w.heavies)[number] | null = null;
  if ((o.heavies ?? true) && o.secondAtPhase2 && w.heavies.length > 1) {
    reserve = w.heavies[1];
    w.sim.actors = w.sim.actors.filter((a) => a !== reserve);
  }
  w.run(0.05);
  w.engage();
  const LEAD = Math.ceil(MOVE.dodgeIFrameStart / DT) + 1;
  // ---- the stand-in berserk: invincible for 5 s, 30 s cooldown (the hits return not-applied, as the shared rule says)
  let berserkUntil = -1;
  let berserkReady = 0;
  let berserks = 0;
  let deflected = 0;
  if (o.berserk) {
    const pl = p as unknown as { receiveHit(h: unknown, c: unknown): unknown };
    const orig = pl.receiveHit.bind(pl);
    pl.receiveHit = (h, c) => {
      if (w.sim.time < berserkUntil) {
        deflected++;
        return { applied: false, damage: 0, killed: false };
      }
      return orig(h, c);
    };
  }
  // ---- what the bot perceives: tells (with reaction delay / misses for the decent bot)
  type Tell = { t: number; kind: string; dur: number; enemy: number; miss: boolean; react: number };
  const tells: Tell[] = [];
  const slow = kind === 'decent';
  w.sim.events.on('enemyTelegraph', (e) => o.trace?.(`  TELL ${w.sim.time.toFixed(2)} ${e.enemyId} ${e.kind} ${e.duration.toFixed(2)} d=${distXZ(p.pos, w.enemies.find((x) => x.id === e.enemyId)!.pos).toFixed(1)}`));
  let heavyTellsInFire = 0;
  let guardStrikes = 0;
  if (o.guardPip1) {
    const pl = p as unknown as { receiveHit(h: { attackerId: number; damage: number }, c: unknown): unknown };
    const orig = pl.receiveHit.bind(pl);
    pl.receiveHit = (h, c) => orig(h.attackerId !== E.id && h.damage >= 2 ? { ...h, damage: 1 } : h, c);
  }
  w.sim.events.on('enemyTelegraph', (e) => {
    if (e.enemyId !== E.id) guardStrikes++;
    if (e.enemyId !== E.id && (E.effects.length > 0 || E.boltIds().length > 0)) heavyTellsInFire++;
  });
  const dmgHits: { t: number; by: number }[] = [];
  w.sim.events.on('playerDamaged', () => void 0);
  w.sim.events.on('hit', (e) => {
    if (e.targetId === p.id && e.damage > 0) dmgHits.push({ t: w.sim.time, by: e.attackerId });
  });
  let punished = 0;
  let punishedThis = false;
  w.sim.events.on('hit', (e) => {
    if (e.attackerId === p.id && e.targetId === E.id && E.debug().act === 'recover' && !punishedThis) {
      punishedThis = true;
      punished++;
    }
  });
  w.sim.events.on('enemyTelegraph', (e) => tells.push({ t: w.sim.time, kind: e.kind, dur: e.duration, enemy: e.enemyId, miss: slow && rng.next() < 0.2, react: slow ? 0.25 + rng.range(-0.04, 0.04) : 0 }));
  /** Effects (line / ring) the bot noticed: missed ones are ignored, noticed ones only after the reaction delay. */
  const noticed = new Map<object, { at: number; miss: boolean }>();
  const sees = (e: object): boolean => {
    let n = noticed.get(e);
    if (!n) noticed.set(e, (n = { at: w.sim.time + (slow ? 0.25 + rng.range(-0.04, 0.04) : 0), miss: slow && rng.next() < 0.2 }));
    return !n.miss && w.sim.time >= n.at;
  };
  const boltNotice = new Map<number, { at: number; miss: boolean }>();
  let pips = 0;
  const pipsBy: Record<string, number> = {};
  w.sim.events.on('hit', (e) => {
    if (e.targetId !== p.id) return;
    let by = e.attackerId === E.id ? `empress/${e.kind}` : `heavy/${e.kind}`;
    if (e.attackerId === E.id && e.kind === 'enemyFire') {
      // which fire: a bolt, a line lighting, the ring, or a burn tick (standing in a patch)
      const src = lastSource(e.pos);
      by = `empress/${src}`;
    }
    pipsBy[by] = (pipsBy[by] ?? 0) + e.damage;
    o.trace?.(`  HIT ${w.sim.time.toFixed(2)} ${by} dmg ${e.damage} P(${p.pos.x.toFixed(1)},${p.pos.z.toFixed(1)}) E ${E.debug().act} mode ${p.motor.mode} last ${lastWhy} safe ${JSON.stringify(safeSpot())} heavyD ${Math.min(...w.heavies.filter((h) => h.alive()).map((h) => distXZ(h.pos, p.pos))).toFixed(1)}`);
  });
  const lastSource = (pos: Vec3): string => {
    if (E.boltIds().some((id) => {
      const pr = w.sim.projectiles.find((q) => q.id === id);
      return !!pr && distXZ(pr.view().pos, p.pos) < 1.5;
    })) return 'bolt';
    if (E.effects.some((e) => e.kind === 'ring')) return fire.burns(w.ctx(), p.pos, 'player') ? 'burn' : 'ring';
    if (fire.burns(w.ctx(), p.pos, 'player')) return 'burn';
    void pos;
    return 'line';
  };
  w.sim.events.on('playerDamaged', (e) => (pips += e.amount));
  let thrown = 0;
  let herHits = 0;
  w.sim.events.on('throw', (e) => {
    if (e.ownerId === p.id) thrown++;
  });
  w.sim.events.on('hit', (e) => {
    if (e.attackerId === p.id && e.targetId === E.id && e.kind === 'shuriken') herHits++;
  });
  let n = 0;
  let lastAtk = -99;
  let lastThrow = -99;
  let holdCharge = 0;
  let dodgeHold = 0;
  let dodgeDir: Action[] = [];
  let sidestepUntil = -1;
  let sideSign = 1;
  let rollOutAt = -1;
  const heavies = w.heavies as unknown as HeavyActor[];
  const living = () => w.enemies.filter((e) => e.alive());

  /** Move keys (camera = toward `face`) that walk the player toward world point `to`. */
  const keysToward = (face: Vec3, to: Vec3): Action[] => {
    const yaw = yawToward(p.pos, face);
    const dx = to.x - p.pos.x;
    const dz = to.z - p.pos.z;
    const fw = forwardFromYaw(yaw);
    const rt = rightFromYaw(yaw);
    const f = dx * fw.x + dz * fw.z;
    const r = dx * rt.x + dz * rt.z;
    const out: Action[] = [];
    if (f > 0.3) out.push('forward');
    else if (f < -0.3) out.push('back');
    if (r > 0.3) out.push('right');
    else if (r < -0.3) out.push('left');
    return out;
  };
  const at = (face: Vec3, down: Action[] = [], pressed: Action[] = [], released: Action[] = []) => aimedAt(p, face, { x: face.x, y: face.y + 1.2, z: face.z }, down, pressed, released);
  const herChest = () => chestOf(E);
  const burningAt = (q: Vec3) => fire.burns(w.ctx(), q, 'player');
  /** The nearest non-burning spot within 4 m (8 directions × 1.5 / 2.5 / 3.5 m), or null. */
  const safeSpot = (avoid?: (q: Vec3) => boolean): Vec3 | null => {
    let best: Vec3 | null = null;
    let bd = Infinity;
    for (const r of [1.5, 2.5, 3.5])
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        const q = { x: p.pos.x + Math.sin(a) * r, y: p.pos.y, z: p.pos.z + Math.cos(a) * r };
        if (burningAt(q) || avoid?.(q)) continue;
        if (Math.abs(q.x) > 16 || Math.abs(q.z) > 14) continue;
        const d = r + distXZ(q, E.pos) * 0.01;
        if (d < bd) {
          bd = d;
          best = q;
        }
      }
    return best;
  };

  const spamPolicy = (): InputState => {
    const t = E.alive() ? E : living().sort((a, b) => distXZ(a.pos, p.pos) - distXZ(b.pos, p.pos))[0];
    if (!t) return scriptedInput([]);
    const go: Action[] = distXZ(p.pos, t.pos) > 2.0 ? ['forward'] : [];
    return n % 7 === 0 ? at(t.pos, go, ['attack']) : at(t.pos, go);
  };

  const policy = (): InputState => {
    n++;
    const now = w.sim.time;
    if (kind === 'spam') return spamPolicy();
    const d = E.debug();
    // 0. finishing a dodge roll: keep the direction for a few frames
    if (dodgeHold > 0) {
      dodgeHold--;
      return at(E.pos, dodgeDir);
    }
    // the stand-in berserk: pressed as she lands (the punish window) when it is ready
    if (o.berserk && now >= berserkReady && (d.act === 'recover' || d.act === 'drop' || d.act === 'stagger') && distXZ(p.pos, E.pos) < 6) {
      berserkUntil = now + 5;
      berserkReady = now + 5 + 30;
      berserks++;
    }
    const invincible = now < berserkUntil;
    // 1. THREATS (skipped while invincible: berserk lets him stand in it)
    if (!invincible) {
      // 1a. the ring closing on him: roll outward through the flame when it is about to reach him
      for (const e of E.effects) {
        if (e.kind !== 'ring' || !sees(e)) continue;
        const ring = e as RingEffect;
        const r = E.ringRadius(ring, now);
        const dd = distXZ(p.pos, ring.centre);
        if (dd < r && r - dd < 1.4 + 0.5 && !ring.hitIds.has(p.id) && rollOutAt < now) {
          rollOutAt = now + 0.6;
          dodgeDir = keysToward(E.pos, { x: p.pos.x + (p.pos.x - ring.centre.x) * 10 + 0.01, y: 0, z: p.pos.z + (p.pos.z - ring.centre.z) * 10 });
          if (!dodgeDir.length) dodgeDir = ['back'];
          dodgeHold = 18;
          return at(E.pos, dodgeDir, ['dodge']);
        }
      }
      // 1b. a fire line's tell under him: step off it (away from the line, on his side)
      for (const e of E.effects) {
        if (e.kind !== 'line' || e.lit || !sees(e)) continue;
        const L = e as LineEffect;
        const dx = L.b.x - L.a.x;
        const dz = L.b.z - L.a.z;
        const l = Math.hypot(dx, dz) || 1;
        const nx = -dz / l;
        const nz = dx / l;
        const side = (p.pos.x - L.a.x) * nx + (p.pos.z - L.a.z) * nz;
        if (Math.abs(side) <= EMPRESS.line.halfWidth + 1.2) {
          const s = side >= 0 ? 1 : -1;
          const goal = { x: p.pos.x + nx * s * 4, y: 0, z: p.pos.z + nz * s * 4 };
          const keys = keysToward(E.pos, goal);
          if (p.motor.mode !== 'dodge' && keys.length) {
            dodgeDir = keys;
            dodgeHold = 20;
            return at(E.pos, keys, ['dodge']);
          }
          return at(E.pos, [...keys, 'sprint']);
        }
      }
      // 1c. fan bolts coming at him: a sideways roll as they arrive
      for (const id of E.boltIds()) {
        let bn = boltNotice.get(id);
        if (!bn) boltNotice.set(id, (bn = { at: now + (slow ? 0.25 + rng.range(-0.04, 0.04) : 0), miss: slow && rng.next() < 0.2 }));
        if (bn.miss || now < bn.at) continue;
        const pr = w.sim.projectiles.find((q) => q.id === id);
        if (!pr) continue;
        const v = pr.view();
        const rel = sub3(chestOf(p), v.pos);
        const sp = Math.hypot(v.vel.x, v.vel.y, v.vel.z) || 1;
        const along = (rel.x * v.vel.x + rel.y * v.vel.y + rel.z * v.vel.z) / sp;
        if (along <= 0) continue;
        const miss = Math.hypot(rel.x - (v.vel.x / sp) * along, rel.z - (v.vel.z / sp) * along);
        if (miss > 1.6) continue;
        const tti = along / sp;
        // inside the measured window (a sideways roll pressed 3–30 frames before impact clears the fan): roll ≈ 0.15 s out
        if (tti <= 0.15 && p.motor.mode !== 'dodge') {
          dodgeDir = [n % 2 ? 'left' : 'right'];
          dodgeHold = 22;
          return at(E.pos, dodgeDir, ['dodge']);
        }
      }
      // 1e. standing in burning ground: walk out first (unless a strike lands within 0.3 s — answered below)
      const imminent = tells.some((t) => !t.miss && t.kind !== 'fire' && now - t.t >= t.react && t.dur - (now - t.t) < 0.3 && t.dur - (now - t.t) > -0.1);
      if (burningAt(p.pos) && !imminent) {
        const s = safeSpot();
        if (s) return at(E.pos, [...keysToward(E.pos, s), 'sprint']);
      }
      // 1d. heavy tells / her two-cut (as the heavy bench answers them)
      const urgent = tells
        .filter((t) => {
          const e = w.enemies.find((x) => x.id === t.enemy);
          return !!e && e.alive() && !t.miss && t.kind !== 'fire' && now - t.t >= t.react && now - t.t < t.dur + 0.3;
        })
        .sort((a, b) => a.t + a.dur - (b.t + b.dur))[0];
      if (urgent) {
        const owner = w.enemies.find((x) => x.id === urgent.enemy)!;
        const left = urgent.dur - (now - urgent.t);
        // a heavy's strike reaches far (the thrust lunges 5 m): answer every heavy tell within 8 m; her two-cut within 4 m
        const close = distXZ(p.pos, owner.pos) < (owner === E ? 4 : urgent.kind === 'thrust' ? 8.5 : 5.5);
        if (close) {
          holdCharge = 0;
          if (urgent.kind === 'slam' && left > -0.15) {
            if (sidestepUntil < now) {
              sidestepUntil = now + left + 0.15;
              sideSign = n % 2 ? 1 : -1;
            }
            return at(owner.pos, [sideSign > 0 ? 'right' : 'left']);
          }
          const dodging = p.motor.mode === 'dodge';
          if ((urgent.kind === 'sweep' || urgent.kind === 'slash') && left <= LEAD * DT && left > 0 && !dodging) {
            dodgeDir = owner === E ? ['back'] : ['forward'];
            dodgeHold = 12;
            return at(owner.pos, dodgeDir, ['dodge']);
          }
          if (urgent.kind === 'thrust' && left <= LEAD * DT && left > 0 && !dodging) {
            dodgeDir = ['right'];
            dodgeHold = 12;
            return at(owner.pos, dodgeDir, ['dodge']);
          }
          if (left > 0) return at(owner.pos, distXZ(p.pos, owner.pos) < 3 ? ['back'] : []);
        }
      }
    }
    // 2. OFFENCE
    const dE = distXZ(p.pos, E.pos);
    const cooled = now - lastThrow >= COMBAT.throwCooldown + 0.02;
    // 2a. break a levitation with three shurikens (lock-on first so the auto-target does not pick a heavy)
    if ((d.act === 'rise' || d.act === 'charge') && p.hud().shuriken >= 3 - d.shurikenHits && dE <= 19 && cooled) {
      const lockOnHer = (p.hud() as { lockOn?: Vec3 | null }).lockOn;
      if (!lockOnHer || distXZ(lockOnHer, E.pos) > 1) {
        lastThrow = now - COMBAT.throwCooldown + 2 * DT;
        return aimedAt(p, E.pos, herChest(), [], ['lock']);
      }
      lastThrow = now;
      return aimedAt(p, E.pos, herChest(), [], ['throw']);
    }
    // 2b. punish her when she is open
    const open = d.act === 'recover' || d.act === 'drop' || d.act === 'stagger' || d.act === 'cutRecover' || d.act === 'flinch';
    const guarded = heavies.some((h) => h.alive() && distXZ(h.pos, E.pos) < 4.5 && h.view().anim !== 'recover' && h.view().anim !== 'stagger');
    if (open && E.alive() && !guarded) {
      if (dE > 1.9) return at(E.pos, ['forward', 'sprint']);
      const left = d.act === 'drop' ? EMPRESS.levitate.breakStun - d.actT : d.act === 'stagger' ? EMPRESS.staggerTime - d.actT : 0.6;
      if (holdCharge > 0) {
        holdCharge += DT;
        if (holdCharge >= 0.95 || left < 0.25) {
          holdCharge = 0;
          return at(E.pos, [], [], ['attack']);
        }
        return at(E.pos, ['attack']);
      }
      if (kind === 'skilled' && left >= 1.1) {
        holdCharge = DT;
        return at(E.pos, ['attack'], ['attack']);
      }
      if (n - lastAtk >= 9) {
        lastAtk = n;
        return at(E.pos, [], ['attack']);
      }
      return at(E.pos, []);
    }
    holdCharge = 0;
    // her fire is in the air: no swing now (a swing's recovery would eat the roll) — hold, keep the heavies off
    if (E.boltIds().length > 0 || E.effects.length > 0) {
      const nh = heavies.filter((h) => h.alive()).sort((a, b) => distXZ(a.pos, p.pos) - distXZ(b.pos, p.pos))[0];
      if (nh && distXZ(nh.pos, p.pos) < 3) return at(nh.pos, ['back']);
      return at(E.pos, []);
    }
    // 2c. HEAVIES FIRST (the heavy bench's way): punish an open heavy — a charge spin into a long recovery, else the
    // combo — and otherwise hold 2.4–3.0 m from the nearest one, waiting for its strike to answer and punish
    const liveH = heavies.filter((h) => h.alive());
    const hOpen = liveH.filter((h) => (h.view().anim === 'recover' || h.view().anim === 'stagger') && !burningAt(h.pos)).sort((a, b) => distXZ(a.pos, p.pos) - distXZ(b.pos, p.pos))[0];
    if (hOpen && ((o.guardPlay ?? 'escort') === 'hunt' || distXZ(hOpen.pos, p.pos) < 4.5)) {
      if (distXZ(hOpen.pos, p.pos) > 1.9) return at(hOpen.pos, ['forward']);
      const hd = hOpen.debug();
      const left = hd.action === 'stagger' ? HEAVY.staggerTime - hd.actionT : (hd.attack === 'cleave' ? HEAVY.cleave.recover : hd.attack === 'thrust' ? HEAVY.thrust.recover : HEAVY.sweep.recover) - hd.actionT;
      if (holdCharge > 0) {
        holdCharge += DT;
        if (holdCharge >= 0.95 || left < 0.25) {
          holdCharge = 0;
          return at(hOpen.pos, [], [], ['attack']);
        }
        return at(hOpen.pos, ['attack']);
      }
      if (hd.action === 'recover' && hd.poise <= 40 && left >= 1.1) {
        holdCharge = DT;
        return at(hOpen.pos, ['attack'], ['attack']);
      }
      if (n - lastAtk >= 9) {
        lastAtk = n;
        return at(hOpen.pos, [], ['attack']);
      }
      return at(hOpen.pos, []);
    }
    holdCharge = 0;
    if (liveH.length && (o.guardPlay ?? 'escort') === 'hunt') {
      const h = liveH.sort((a, b) => distXZ(a.pos, p.pos) - distXZ(b.pos, p.pos))[0];
      const dh = distXZ(p.pos, h.pos);
      if (dh > 3.0) {
        const step = { x: p.pos.x + (h.pos.x - p.pos.x) * 0.25, y: p.pos.y, z: p.pos.z + (h.pos.z - p.pos.z) * 0.25 };
        if (!burningAt(step)) return at(h.pos, ['forward']);
      }
      if (dh < 2.4) return at(h.pos, ['back']);
      return at(h.pos, []);
    }
    // a spot ~5 m from her, as far from the heavies as it can be (≥ 7 m), not burning, inside the court
    const live = heavies.filter((h) => h.alive());
    let best: Vec3 | null = null;
    let bs = -Infinity;
    for (const r of [4.5, 6, 8])
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        const q = { x: E.pos.x + Math.sin(a) * r, y: 0, z: E.pos.z + Math.cos(a) * r };
        if (Math.abs(q.x) > 15.5 || Math.abs(q.z) > 13.5 || burningAt(q)) continue;
        const hd = live.length ? Math.min(...live.map((h) => distXZ(h.pos, q))) : 99;
        const sc = Math.min(hd, 8) * 2 - distXZ(q, p.pos) * 0.4 - r * 0.3;
        if (sc > bs) {
          bs = sc;
          best = q;
        }
      }
    if (best && distXZ(best, p.pos) > 0.8) return at(E.pos, [...keysToward(E.pos, best), ...(distXZ(best, p.pos) > 4 ? (['sprint'] as Action[]) : [])]);
    return at(E.pos, []);
  };

  /** Never walk INTO burning ground (a roll through it is fine: i-frames; standing in it the policy walks out). */
  let lastWhy = '';
  const guarded = (i: InputState): InputState => {
    lastWhy = Object.keys(i.down).filter((k) => i.down[k as Action]).join('+') + '|' + Object.keys(i.pressed).filter((k) => i.pressed[k as Action]).join('+');
    if (kind === 'spam' || i.pressed.dodge || p.motor.mode === 'dodge' || burningAt(p.pos)) return i;
    const d = moveDirWorld(i);
    if (!d.x && !d.z) return i;
    const ahead = { x: p.pos.x + d.x * 0.9, y: p.pos.y, z: p.pos.z + d.z * 0.9 };
    if (!burningAt(ahead)) return i;
    i.move = { x: 0, y: 0 };
    for (const a of ['forward', 'back', 'left', 'right', 'sprint'] as Action[]) i.down[a] = false;
    return i;
  };
  let t = 0;
  let distSum = 0;
  let distN = 0;
  let lastAct = '';
  let lastTrace = '';
  const maxT = o.maxTime ?? 180;
  for (let k = 0; k < Math.round(maxT / DT) && E.alive() && p.alive(); k++) {
    if (reserve && E.bossInfo().phase === 2) {
      w.sim.actors.push(reserve);
      reserve.notice(w.ctx(), { ...p.pos }, 'boss');
      reserve = null;
    }
    w.step(guarded(policy()));
    o.onStep?.(w);
    t += DT;
    if (E.alive()) {
      distSum += distXZ(E.pos, p.pos);
      distN++;
      const a = E.debug().act;
      if (a === 'recover' && lastAct !== 'recover') punishedThis = false;
      lastAct = a;
    }
    if (o.trace) {
      const d = E.debug();
      const s = `${d.act}`;
      if (s !== lastTrace) o.trace(`${w.sim.time.toFixed(2)} ${s} E(${E.pos.x.toFixed(1)},${E.pos.y.toFixed(1)},${E.pos.z.toFixed(1)}) P(${p.pos.x.toFixed(1)},${p.pos.z.toFixed(1)}) d=${distXZ(E.pos, p.pos).toFixed(1)} cd? choice=${JSON.stringify(d.lastChoice)} hp=${E.hp()}`);
      lastTrace = s;
    }
  }
  return {
    won: !E.alive(),
    died: !p.alive(),
    t,
    pipsLost: pips,
    pipsBy,
    empressHp: E.hp(),
    heaviesKilled: heavies.filter((h) => !h.alive()).length,
    casts: E.stats.casts.fan + E.stats.casts.line + E.stats.casts.ring,
    breaks: E.stats.breaks,
    shurikensThrown: thrown,
    shurikenHitsOnHer: herHits,
    berserks,
    deflected,
    meanDist: distN ? distSum / distN : 0,
    dashesPerMin: (E.stats.dashes / Math.max(1e-9, t)) * 60,
    hopsPerMin: (E.stats.hops / Math.max(1e-9, t)) * 60,
    punished,
    heavyTellsInFire,
    guardStrikes,
    closestGap: (() => {
      let g = Infinity;
      for (let i = 0; i < dmgHits.length; i++) for (let j = i + 1; j < dmgHits.length; j++) if (dmgHits[i].by !== dmgHits[j].by) g = Math.min(g, Math.abs(dmgHits[i].t - dmgHits[j].t));
      return g;
    })(),
  };
}

void isHeavy;
void HEAVY;
