// Scripted player bots for the Shogun master bench (test-only). REAL player + REAL combat kit, and the PRODUCTION
// abilities (combat/abilities.ts, shared ABILITY; plan §11.3), pressed through the real inputs like the combat coder's
// gauntlet bots: BERSERK = ability1 (X), FIRE = ability2 (R: a led bolt, auto-aimed like a shuriken), PHASE = ability3 (F:
// a 6 m step with the stick held, or the still invisibility with the stick centred). Granted with `grantAbility`, read
// back through `player.hud().abilities`.
// Cohorts: spam + all three · aimed mash + all three · decent ± abilities (0.25 s reactions, 20 % missed tells) · skilled
// ± abilities (frame reads) · FIRE CAMPER (≥ 12 m, only Fire and shurikens) · BERSERK RUSH (mashes every Berserk window,
// backs off otherwise). Every bot also reacts 0–3 frames late, the delay drawn from its seed. A carry-over start (3 of
// 5 pips, Berserk on cooldown) is an option.
import type { AbilityId, AbilityView, Action, InputState, ProjectileLike } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { distXZ, Rng } from '../../../core/math';
import { bodyBox } from '../../../core/physics';
import type { Player } from '../../player';
import { aimedAt } from '../../ronin/bots';
import { fireField } from '../../shared/fire';
import { ABILITY, COMBAT, MOVE, SHOGUN_MASTER as M } from '../../shared/tuning';
import { ECHO } from './echo';
import { CHAIN_RANGE, MASTER_AI, REACH_DELTA } from './master';
import { at, engage, setupReal } from './testkit';

const DT = FIXED_DT;
export type MasterBot = 'spam' | 'aimed' | 'baseSkilled' | 'skilled' | 'decent' | 'kiter' | 'berserkRusher' | 'fireCamper' | 'berserkRush' | 'phaseStill' | 'invisStander';
export interface Abilities {
  berserk: boolean;
  fire: boolean;
  phase: boolean;
}
export interface MasterFight {
  /** (SHOGUN-PRESENCE) his ATTACK STARTS this fight by kind (chain / counter / rush / cast / step / antiAir) and their times */
  attackMix: Record<string, number>;
  /** (SHOGUN-PRESENCE B) while he is IDLE (between attacks): frames, the summed centre distance to the player, frames
   *  with the player inside the PLAYER's light-swing reach of his body (swing radius + his radius), frames inside his
   *  counter's trigger distance (whiffRange); and his feints. */
  idle: { frames: number; distSum: number; inSwordReach: number; inWhiff: number; feints: number };
  attackTimes: number[];
  won: boolean;
  died: boolean;
  t: number;
  pipsLost: number;
  /** The sum of playerDamaged amounts (for comparison with the old bench, which reported this). */
  damageEvents: number;
  closeHits: number;
  hpLeft: number;
  phaseReached: number;
  /** Damage taken, by hit kind / his attack. */
  byAttack: Record<string, number>;
  /** The attack that took the last pip (on a loss). */
  killer: string | null;
  /** Ability uses this fight (abilityUsed events): berserk / fire / phaseStep / phaseStill. */
  uses: Record<string, number>;
  /** His casts started / broken, and by what (the last player hit on him before the fall). */
  casts: number;
  /** Casts in which he released at least one bolt. */
  castsCompleted: number;
  broken: Record<string, number>;
  /** The player's pips lost to his fire (bolts and burning ground). */
  firePips: number;
  /** Seconds the fight spent in his phase 2 (0 if never reached). */
  phase2Time: number;
  /** Pips regeneration would have given back (noRegen only). */
  regenSuppressed: number;
  /** Damage dealt to him, by his state: recoveries / break stuns / staggers / exposed / berserk (other) / other. */
  dmgBySource: Record<string, number>;
  /** Anticipated punishes started: their source attack, the moment, and the predicted opening start. */
  punishStarts: { src: string; t: number; P: number }[];
  /** Damage the player dealt him during break stuns (fall + stun after a broken cast). */
  stunDamage: number;
  /** Casts with no bolt and no break: the state he left the cast for. */
  otherEnds: Record<string, number>;
  /** The player's Fire thrown while he levitates / casts, and how it reached him (a direct hit / only the splash). */
  castFire: { thrown: number; direct: number; splash: number };
  /** Player hits on him that were deflected (not applied), per his phase; Fire bolts among them. */
  deflects: [number, number, number];
  fireDeflects: number;
  /** Every Fire hit (direct / splash) on him, per his phase: applied, refused (cut), evaded. */
  fireOnHim: { applied: number; refused: number; evaded: number }[];
  /** Seconds he spent with the player lost (his unseen-player rule), and his strikes at a last known position. */
  lostTime: number;
  /** Damage dealt to him during the player's Berserk windows, and the number of windows. */
  berserkDamage: number;
  berserkWindows: number;
  /** His hits on the player that Berserk turned away. */
  berserkTurned: number;
  /** Still-Phase stalls: seconds from the still Phase to his next attack start (each). */
  stalls: number[];
  /** Phase steps, and those whose line crossed his burning ground. */
  phaseSteps: number;
  phaseStepsThroughFire: number;
  trace?: string[];
}
export interface FightOptions {
  abilities?: Abilities;
  maxTime?: number;
  trace?: boolean;
  /** Carry-over start: pips (of 5) and Berserk on cooldown. */
  carry?: { pips: number; berserkOnCooldown: boolean };
  /** Bench-only: suppress the player's regeneration (after every step, any hp gain is undone — regeneration is the only
   *  heal in this fight; player.ts untouched). */
  noRegen?: boolean;
  onStep?: (m: import('./master').ShogunMaster, p: Player, t: number) => void;
  /** A REAL level (e.g. `buildAscent(seed)`) and his spawn record on it, in place of the bench fixture (templeHall). The
   *  player starts at the same seeded offset from him as on the fixture, turned with his spawn yaw. */
  realLevel?: { level: import('../../../core/contract').Level; spawn: import('../../../core/contract').EnemySpawn };
}

const ALL: Abilities = { berserk: true, fire: true, phase: true };
const NONE: Abilities = { berserk: false, fire: false, phase: false };

export function masterFight(kind: MasterBot, seed: number, opts: FightOptions = {}): MasterFight {
  const rng = new Rng(0x5a51 + seed * 7919);
  const abil: Abilities =
    opts.abilities ?? (kind === 'baseSkilled' || kind === 'kiter' ? NONE : kind === 'berserkRusher' ? { berserk: true, fire: false, phase: false } : kind === 'fireCamper' ? { berserk: false, fire: true, phase: false } : ALL);
  const sx = rng.range(-3, 3);
  const sz = rng.range(-8, -5);
  const RL = opts.realLevel;
  // (the fixture: him at (0, 0, 6) facing −z, the player at (sx, 0, sz)) — on a real level the same offset from his spawn
  const start = (() => {
    if (!RL) return at(sx, 0, sz);
    const a = RL.spawn.yaw - Math.PI;
    const ox = sx, oz = sz - 6;
    return { x: RL.spawn.pos.x + ox * Math.cos(a) + oz * Math.sin(a), y: RL.spawn.pos.y, z: RL.spawn.pos.z - ox * Math.sin(a) + oz * Math.cos(a) };
  })();
  const w = RL ? setupReal(start, RL.spawn, RL.level) : setupReal(start);
  const p = w.player as unknown as Player;
  const m = w.master;
  const MID = m.id; // his ACTUAL id (the fixture's 980, a real level's spawn id): every tell / hit the bots read keys on it
  // the production abilities: granted the way the shrine bells do
  const combat = (p as unknown as { combat: { grantAbility?(id: AbilityId): void; ab?: { berserkCd: number } } }).combat;
  for (const id of ['berserk', 'fire', 'phase'] as AbilityId[]) if (abil[id === 'berserk' ? 'berserk' : id === 'fire' ? 'fire' : 'phase']) combat.grantAbility?.(id);
  if (opts.carry) {
    const h = (p as unknown as { health: { hp: number } }).health;
    h.hp = opts.carry.pips;
    if (opts.carry.berserkOnCooldown && combat.ab) combat.ab.berserkCd = ABILITY.berserk.cooldown;
  }
  const startHp = p.hp();
  w.step();
  engage(w);
  const delay = (seed % 4) * DT; // 0–3 frames late, by seed
  const fireOnHim = [0, 1, 2].map(() => ({ applied: 0, refused: 0, evaded: 0 }));
  const castFire = { thrown: 0, direct: 0, splash: 0 };
  {
    const real = m.receiveHit.bind(m);
    (m as unknown as { receiveHit: typeof m.receiveHit }).receiveHit = (h, c) => {
      const r = real(h, c);
      if (h.kind === 'fire' && (h as { thrown?: boolean }).thrown && (m.debug().state === 'levitate' || m.debug().state === 'cast')) {
        if ((h as { splash?: boolean }).splash) castFire.splash++;
        else castFire.direct++;
      }
      if (h.kind === 'fire' && (h as { thrown?: boolean }).thrown) {
        const f = fireOnHim[m.debug().phase - 1];
        if ((r as { evaded?: boolean }).evaded) f.evaded++;
        else if (r.applied) f.applied++;
        else f.refused++;
      }
      return r;
    };
  }
  let lostTime = 0;

  const ab = (id: AbilityId): AbilityView | null => {
    const v = p.hud().abilities?.find((a) => a.id === id);
    if (!v || !v.unlocked) return null;
    if (id === 'berserk') return v.cooldown <= 1e-6 && !(v.active && v.active > 0) ? v : null;
    if (id === 'fire') return (v.charges ?? 0) >= 1 ? v : null;
    return (v.charges ?? 0) >= ABILITY.phase.stepCost - 1e-9 ? v : null;
  };
  const berserkOn = () => (p.hud().abilities?.find((a) => a.id === 'berserk')?.active ?? 0) > 0;
  let lastFire = -Infinity;
  const fireNow = (moves: Action[] = []): InputState | null => {
    if (!ab('fire') || w.sim.time - lastFire < ABILITY.fire.cooldown + 0.05) return null;
    lastFire = w.sim.time;
    return aimedAt(p, m, moves, ['ability2']);
  };

  // ---- counters
  const trace: string[] = [];
  const tells: { t: number; kind: string; dur: number; miss: boolean; react: number; third: boolean; at?: { x: number; z: number }; r?: number }[] = [];
  // (B1) AN ECHO'S TELL IS A TELL LIKE ANY OTHER: the same reaction and miss roll; it is answered by a roll away from
  // that echo that never ends inside another pending tell's reach (the other echo's, his own from the portal)
  w.sim.events.on('enemyTelegraph', (e) => {
    if (e.enemyId !== MID) {
      const echo = w.sim.actors.find((a) => a.id === e.enemyId && (a.view() as { summonedBy?: number }).summonedBy === MID);
      if (!echo || kind === 'spam' || kind === 'aimed' || kind === 'berserkRush' || kind === 'fireCamper') return;
      const decentE = kind === 'decent' || kind === 'invisStander';
      tells.push({ t: w.sim.time, kind: 'echo', dur: e.duration, miss: decentE && rng.next() < 0.2, react: (decentE ? 0.25 + rng.range(-0.04, 0.04) : 0) + delay, third: false, at: { x: echo.pos.x, z: echo.pos.z }, r: ECHO.reach });
      return;
    }
    if (e.kind === 'fire') {
      casts++;
      castBolts.push(0);
    }
    const decent = kind === 'decent' || kind === 'invisStander';
    const rec = { t: w.sim.time, kind: e.kind, dur: e.duration, miss: decent && rng.next() < 0.2, react: (decent ? 0.25 + rng.range(-0.04, 0.04) : 0) + delay, third: e.kind === 'slash' && Math.abs(e.duration - M.chain.gaps[1]) < 1e-9 };
    if (e.kind === 'leap') Object.assign(rec, { at: { x: e.pos.x, z: e.pos.z }, r: CHAIN_RANGE });
    tells.push(rec);
    // RULE 2 (anticipation): an attack recognised from its tell has a PREDICTABLE end — its recovery / exposed window
    // starts at a known moment after the tell; the bot may act AT that moment with its timing error (decent ± 0.08 s,
    // skilled 0–3 frames late), and only if it did not miss the tell. One plan per recognised attack.
    const st0 = m.debug().state;
    const now0 = w.sim.time;
    let plan: { src: string; P: number; W: number } | null = null;
    if (e.kind === 'slash' && st0 === 'chainWindup' && Math.abs(e.duration - M.chain.telegraph) < 1e-9)
      plan = { src: 'chain', P: now0 + e.duration + M.chain.gaps[0] + M.chain.gaps[1] + 0.12, W: M.chain.recover };
    else if (e.kind === 'slash' && st0 === 'counterWindup') plan = { src: 'counter', P: now0 + e.duration, W: M.counter.recover };
    else if (e.kind === 'slash' && st0 === 'antiAirWindup') plan = { src: 'antiAir', P: now0 + e.duration, W: MASTER_AI.antiAir.recover };
    else if (e.kind === 'rush') plan = { src: 'rush', P: now0 + e.duration + M.rush.time, W: m.debug().phase === 3 ? MASTER_AI.rushRecoverChained : M.rush.recover };
    else if (e.kind === 'leap') plan = { src: 'step', P: now0 + e.duration, W: M.step.exposed };
    if (plan) addPlan(plan.src, plan.P, plan.W, rec.miss);
    if (stallFrom !== null) {
      stalls.push(w.sim.time - stallFrom);
      stallFrom = null;
    }
  });
  // anticipation plans (rule 2) and the punish log (for the probes): err is rolled ONCE per plan
  type Plan = { src: string; P: number; W: number; err: number; missed: boolean; commit?: boolean; started?: number };
  const plans: Plan[] = [];
  const punishStarts: { src: string; t: number; P: number }[] = [];
  // RULE 2b: an anticipated punish never enters a hit area that is still TELEGRAPHED — of his attacks only the shadow
  // step draws one (its portal marks where the cut lands), so its error applies only as LATENESS; his chain / counter /
  // rush / anti-air draw no area in the game (the rush lane is the POC's debug layer only): early stays possible there
  function addPlan(src: string, P: number, W: number, missed: boolean): void {
    const e0 = kind === 'decent' || kind === 'invisStander' ? rng.range(-0.08, 0.08) : delay;
    const err = src === 'step' ? Math.abs(e0) : e0;
    plans.push({ src, P, W, err, missed });
    if (plans.length > 8) plans.shift();
  }
  let pips = 0;
  const hitTimes: number[] = [];
  const byAttack: Record<string, number> = {};
  let killer: string | null = null;
  let lastOnMe = '';
  w.sim.events.on('hit', (e) => {
    if (e.targetId === p.id && e.damage > 0) {
      const d = m.debug();
      lastOnMe = `${e.kind}/${d.attack ?? d.state}${d.state === 'chain' ? d.chainCut : ''}`;
      byAttack[lastOnMe] = (byAttack[lastOnMe] ?? 0) + e.damage;
      if (/fire/i.test(e.kind)) firePips += e.damage;
    }
    if (e.targetId === MID && e.attackerId === p.id) {
      myLastHitAt = w.sim.time;
      lastOnHim = `${e.kind}${(e as { splash?: boolean }).splash ? ' splash' : ''}`;
      if (berserkOn()) berserkDamage += e.damage;
      if (inBreakStun) stunDamage += e.damage;
      const ds = m.debug().state;
      const src = m.exposed() ? 'exposed' : ds === 'recover' ? 'recoveries' : ds === 'stun' || ds === 'fall' ? 'break stuns' : ds === 'stagger' ? 'staggers' : berserkOn() ? 'berserk (other)' : 'other';
      dmgBySource[src] = (dmgBySource[src] ?? 0) + e.damage;
    }
  });
  w.sim.events.on('playerDamaged', (e) => {
    pips += e.amount;
    if (e.amount > 0) hitTimes.push(w.sim.time);
    if (e.hp <= 0) killer = lastOnMe;
  });
  // deflects: his hits turned away by Berserk; the player's hits on him not applied (per phase; Fire among them)
  let berserkTurned = 0;
  const deflects: [number, number, number] = [0, 0, 0];
  let fireDeflects = 0;
  let lastThrownKind = '';
  w.sim.events.on('throw', (e) => {
    if (e.ownerId === p.id) lastThrownKind = e.kind ?? 'shuriken';
    if (e.ownerId === p.id && e.kind === 'fireBolt' && (m.debug().state === 'levitate' || m.debug().state === 'cast')) castFire.thrown++;
    if (e.ownerId === MID && e.kind === 'fireBolt' && castBolts.length) castBolts[castBolts.length - 1]++;
    if (opts.trace && e.ownerId === p.id) trace.push(`${w.sim.time.toFixed(2)} THROW ${e.kind} d ${distXZ(p.pos, m.pos).toFixed(2)} his ${m.debug().state}`);
  });
  if (opts.trace) {
    w.sim.events.on('hit', (e) => {
      if (e.targetId === MID) trace.push(`${w.sim.time.toFixed(2)} HIT-HIM ${e.kind}${(e as { splash?: boolean }).splash ? ' splash' : ''} ${e.damage} his ${m.debug().state}`);
    });
    w.sim.events.on('deflect', (e) => trace.push(`${w.sim.time.toFixed(2)} DEFLECT ${e.attackerId}->${e.targetId} his ${m.debug().state}`));
    w.sim.events.on('teleport', (e) => trace.push(`${w.sim.time.toFixed(2)} TELEPORT ${JSON.stringify(e).slice(0, 80)}`));
  }
  w.sim.events.on('deflect', (e) => {
    if (e.attackerId === MID && e.targetId === p.id && berserkOn()) berserkTurned++;
    if (e.attackerId === p.id && e.targetId === MID) {
      deflects[m.debug().phase - 1]++;
      if (lastThrownKind === 'fireBolt') fireDeflects++;
    }
  });
  const uses: Record<string, number> = {};
  let stallFrom: number | null = null;
  const stalls: number[] = [];
  let phaseSteps = 0;
  let phaseStepsThroughFire = 0;
  w.sim.events.on('abilityUsed', (e) => {
    if (e.ownerId !== p.id) return;
    const key = e.id === 'phase' ? (e.to ? 'phaseStep' : 'phaseStill') : e.id;
    uses[key] = (uses[key] ?? 0) + 1;
    if (e.id === 'berserk') berserkWindows++;
    if (e.id === 'phase' && !e.to) stallFrom = w.sim.time;
    if (e.id === 'phase' && e.to) {
      phaseSteps++;
      // did the step's line cross his burning ground?
      const fire = fireField(w.sim.physics);
      const a = e.pos;
      const b = e.to;
      for (let k = 1; k < 12; k++) {
        const q = { x: a.x + ((b.x - a.x) * k) / 12, y: a.y, z: a.z + ((b.z - a.z) * k) / 12 };
        if (fire.burns(w.ctx(), q, 'player')) {
          phaseStepsThroughFire++;
          break;
        }
      }
    }
  });
  let casts = 0;
  const dmgBySource: Record<string, number> = {};
  let myLastHitAt = -1;
  let inBreakStun = false;
  let stunDamage = 0;
  let castPhase = 0;
  const otherEnds: Record<string, number> = {};
  const castBolts: number[] = [];
  let firePips = 0;
  let phase2Time = 0;
  let regenSuppressed = 0;
  const broken: Record<string, number> = {};
  let lastOnHim = '';
  let berserkDamage = 0;
  let berserkWindows = 0;
  let prevState = '';
  const attackMix: Record<string, number> = {};
  const attackTimes: number[] = [];
  const idle = { frames: 0, distSum: 0, inSwordReach: 0, inWhiff: 0, feints: 0 };
  let wasFeint = false;
  const ATTACK_STARTS: Record<string, string> = { chainWindup: 'chain', counterStep: 'counter', rushWindup: 'rush', levitate: 'cast', stepVanish: 'step', antiAirWindup: 'antiAir' };
  const boltLast = new Map<number, string>();

  const LEAD = Math.ceil(MOVE.dodgeIFrameStart / DT) + 1;
  /** The escape direction (camera-relative to a camera behind the player facing him): of back / left / right, the one
   *  whose end point (`dist` m) is open floor in the hall and farthest from him — a cornered player rolls sideways. */
  // (the bench audit, the Mechanics Lead: a point search that never succeeds — e.g. a box from the test hall on a real
  // level — fails the run) asked / found, per search, this fight
  const searched = { escape: [0, 0], echoRoll: [0, 0] };
  const escape = (dist: number, prefer: Action = 'back'): Action => {
    const ax = p.pos.x - m.pos.x;
    const az = p.pos.z - m.pos.z;
    const l = Math.hypot(ax, az) || 1;
    const back = { x: ax / l, z: az / l };
    const dirs: [Action, { x: number; z: number }][] = [
      ['back', back],
      ['left', { x: -back.z, z: back.x }],
      ['right', { x: back.z, z: -back.x }],
    ];
    let best: Action = prefer;
    let bestD = -Infinity;
    searched.escape[0]++;
    let found = false;
    for (const [a, v] of dirs) {
      const to = { x: p.pos.x + v.x * dist, y: p.pos.y + 0.1, z: p.pos.z + v.z * dist };
      if (!m.inArena(to) || !w.sim.physics.isFree(bodyBox({ pos: to, radius: 0.4, height: 1.6 }))) continue;
      if (!found) searched.escape[1]++;
      found = true;
      const r = m.arenaRect();
      const clear = Math.min(to.x - r.x0, r.x1 - to.x, to.z - r.z0, r.z1 - to.z);
      const dd = Math.hypot(to.x - m.pos.x, to.z - m.pos.z) + Math.min(clear, 4) * 0.8 + (a === prefer ? 0.5 : 0);
      if (dd > bestD) {
        bestD = dd;
        best = a;
      }
    }
    return best;
  };
  // (B1) a roll while an ECHO's tell is pending: away from the tell answered (src), never ending inside another pending
  // tell's reach (+ the body); of back / left / right / forward and the four diagonals (camera-relative: the camera is
  // behind the player facing him), the one whose end is farthest outside every pending reach, then most clear of the edge
  const echoRoll = (src: { x: number; z: number } | undefined, now: number): Action[] => {
    const pend = tells.filter((t) => t.at && t.r !== undefined && now - t.t < t.dur + 0.15);
    const ax = p.pos.x - m.pos.x;
    const az = p.pos.z - m.pos.z;
    const l = Math.hypot(ax, az) || 1;
    const bk = { x: ax / l, z: az / l };
    const lf = { x: -bk.z, z: bk.x };
    const opts: [Action[], { x: number; z: number }][] = [
      [['back'], bk], [['left'], lf], [['right'], { x: -lf.x, z: -lf.z }], [['forward'], { x: -bk.x, z: -bk.z }],
      [['back', 'left'], { x: (bk.x + lf.x) / Math.SQRT2, z: (bk.z + lf.z) / Math.SQRT2 }], [['back', 'right'], { x: (bk.x - lf.x) / Math.SQRT2, z: (bk.z - lf.z) / Math.SQRT2 }],
      [['forward', 'left'], { x: (-bk.x + lf.x) / Math.SQRT2, z: (-bk.z + lf.z) / Math.SQRT2 }], [['forward', 'right'], { x: (-bk.x - lf.x) / Math.SQRT2, z: (-bk.z - lf.z) / Math.SQRT2 }],
    ];
    let best: Action[] = ['back'];
    let bestS = -Infinity;
    searched.echoRoll[0]++;
    let found2 = false;
    for (const [acts, v] of opts) {
      const to = { x: p.pos.x + v.x * 3.4, y: p.pos.y + 0.1, z: p.pos.z + v.z * 3.4 };
      if (!m.inArena(to) || !w.sim.physics.isFree(bodyBox({ pos: to, radius: 0.4, height: 1.6 }))) continue;
      if (!found2) searched.echoRoll[1]++;
      found2 = true;
      let margin = Infinity;
      for (const t of pend) margin = Math.min(margin, Math.hypot(to.x - t.at!.x, to.z - t.at!.z) - (t.r! + 0.4));
      if (src) margin = Math.min(margin, Math.hypot(to.x - src.x, to.z - src.z) - (ECHO.reach + 0.4));
      const r = m.arenaRect();
      const clear = Math.min(to.x - r.x0, r.x1 - to.x, to.z - r.z0, r.z1 - to.z);
      const sc = Math.min(margin, 3) * 2 + Math.min(clear, 4) * 0.5;
      if (sc > bestS) {
        bestS = sc;
        best = acts;
      }
    }
    return best;
  };
  // (honest) PERCEPTION for cues that are not telegraph events (his fire under the player's feet, his bolts in flight, his
  // openings): ONE roll per occurrence and the bot's own reaction — decent 0.25 ± 0.04 s + the 0–3 frame delay with a 20 %
  // miss; skilled the frame delay only — exactly like the telegraphs
  const perceived = new Map<string, { t: number; react: number; miss: boolean }>();
  const seen = (key: string): boolean => {
    let r = perceived.get(key);
    if (!r) {
      const decent = kind === 'decent' || kind === 'invisStander';
      r = { t: w.sim.time, react: (decent ? 0.25 + rng.range(-0.04, 0.04) : 0) + delay, miss: decent && rng.next() < 0.2 };
      perceived.set(key, r);
    }
    return !r.miss && w.sim.time - r.t >= r.react - 1e-9;
  };
  // the bot's own roll (it knows when it pressed it): what is left of it, and how far it still carries (≤ the linear
  // 12 → 5 m/s profile over MOVE.dodgeTime)
  let rollAt = -Infinity;
  const rollLeft = (t: number) => Math.max(0, MOVE.dodgeTime - (t - rollAt));
  const rollCarry = (left: number) => {
    const T = MOVE.dodgeTime;
    const v = (u: number) => MOVE.dodgeSpeedStart + (MOVE.dodgeSpeedEnd - MOVE.dodgeSpeedStart) * (u / T);
    return ((v(T - left) + MOVE.dodgeSpeedEnd) / 2) * left;
  };
  let fireEpisode = -1;
  let openEpisode = -1;
  let n = 0;
  let lastAtk = -99;
  const open = () => {
    const st = m.debug().state;
    return st === 'recover' || st === 'footRecover' || st === 'stun' || st === 'stagger' || m.exposed(); // (footRecover: what follows his sidestep — seen, not predicted)
  };
  const fireNear = () => fireField(w.sim.physics).burns(w.ctx(), p.pos, 'player');
  /** Mash + every ability pressed the moment it is ready (the gauntlet's ABILITY-MASH). */
  const mash = (base: InputState): InputState => {
    const i = base;
    const pr = i.pressed as Record<string, boolean>;
    const dn = i.down as Record<string, boolean>;
    if (abil.berserk && ab('berserk')) pr.ability1 = dn.ability1 = true;
    if (abil.fire && ab('fire') && w.sim.time - lastFire > 0.55) {
      pr.ability2 = dn.ability2 = true;
      lastFire = w.sim.time;
    }
    if (abil.phase && (ab('phase')?.charges ?? 0) >= 1) pr.ability3 = dn.ability3 = true;
    return i;
  };
  const policy = (): InputState => {
    n++;
    const now = w.sim.time;
    const d = distXZ(p.pos, m.pos);
    if (kind === 'spam') return mash(n % 7 === 0 ? aimedAt(p, m, d > 2 ? ['forward'] : [], ['attack']) : aimedAt(p, m, d > 2 ? ['forward'] : []));
    if (kind === 'aimed') return mash(n % 7 === 0 ? aimedAt(p, m, d > 1.8 ? ['forward'] : [], ['attack']) : aimedAt(p, m, d > 1.8 ? ['forward'] : []));
    if (kind === 'kiter') {
      const mv: Action[] = d < 9 ? ['back'] : d > 13 ? ['forward'] : [];
      return n % 12 === 0 ? aimedAt(p, m, mv, ['throw']) : aimedAt(p, m, mv);
    }
    if (kind === 'fireCamper') {
      // keeps ≥ 12 m; only Fire and shurikens
      // backs away INSIDE his hall (a camper who leaves it just resets him): the open direction farthest from him
      const mv: Action[] = d < 12 ? [escape(2.5)] : d > 16 ? ['forward'] : [];
      const f = abil.fire ? fireNow(mv) : null;
      if (f) return f;
      return n % 12 === 0 ? aimedAt(p, m, mv, ['throw']) : aimedAt(p, m, mv);
    }
    if (kind === 'berserkRush' || kind === 'berserkRusher') {
      // opens every Berserk window with mashing, backs off otherwise
      if (berserkOn()) return n % 7 === 0 ? aimedAt(p, m, d > 1.8 ? ['forward', 'sprint'] : [], ['attack']) : aimedAt(p, m, d > 1.8 ? ['forward', 'sprint'] : []);
      if (ab('berserk') && d < 5) return aimedAt(p, m, [], ['ability1']);
      if (ab('berserk')) return aimedAt(p, m, ['forward', 'sprint']);
      return aimedAt(p, m, d < 8 ? ['back'] : []);
    }
    // the INVISIBLE STANDER (abilities v2): the decent reader, but whenever the still Phase is ready and he is not attacking it
    // goes invisible where it stands, holds still, and attacks OUT of the invisibility (the × 1.5 opener) the moment he is
    // within its sword's reach outside a tell or a cut; it leaves the invisibility only by that attack or at its end
    if (kind === 'invisStander') {
      const still = (p.hud().abilities?.find((a) => a.id === 'phase')?.active ?? 0) > 0;
      const s0 = m.debug().state;
      if (still) return d <= COMBAT.swipes[0].radius + M.radius && (s0 === 'idle' || s0 === 'recover' || s0 === 'stun' || s0 === 'stagger' || s0 === 'return') ? aimedAt(p, m, [], ['attack']) : aimedAt(p, m, []);
      if ((ab('phase')?.charges ?? 0) >= 1 && (s0 === 'idle' || s0 === 'recover') && d > 3 && d < 10) return aimedAt(p, m, [], ['ability3']); // (stick centred: the still form)
    }
    // the still-Phase probe: the skilled reader, but whenever the charge is full and he is not attacking, it goes invisible
    // where it stands and stays still for the whole invisibility
    if (kind === 'phaseStill') {
      const still = (p.hud().abilities?.find((a) => a.id === 'phase')?.active ?? 0) > 0;
      if (still) return aimedAt(p, m, []);
      const s0 = m.debug().state;
      if ((ab('phase')?.charges ?? 0) >= 1 && (s0 === 'idle' || s0 === 'recover') && d > 3 && d < 10) return aimedAt(p, m, [], ['ability3']); // (stick centred: the still form)
    }
    // the readers: skilled and decent (abilities or not)
    const st = m.debug().state;
    const phase = m.debug().phase;
    // timestamp every current cue from its first frame, and END every absent cue's episode, here — before any early return
    // (a higher-priority branch must neither delay a cue's perception nor let the NEXT occurrence inherit an old episode's
    // timestamp and miss roll). Bolts and tells are keyed per occurrence already.
    {
      if (fireNear()) {
        if (fireEpisode < 0) fireEpisode = n;
        seen(`fire@${fireEpisode}`);
      } else fireEpisode = -1;
      if (open()) {
        if (openEpisode < 0) openEpisode = n;
        seen(`open@${openEpisode}`);
      } else openEpisode = -1;
      for (const pr of w.sim.projectiles as ProjectileLike[]) {
        const v = pr.view();
        if (v.kind === 'fireBolt' && v.owner === 'enemy') seen(`bolt@${v.id}`);
      }
    }
    // a cast: break it — Fire, else three shurikens
    // (honest) a cast is answered like every other tell: after the bot's own reaction (decent 0.25 ± 0.04 s, both + the
    // 0–3 frame delay) and never when the bot missed its tell (decent: 20 %); until then — or when missed — it plays on
    if (st === 'levitate' || st === 'cast') {
      let ct: (typeof tells)[number] | undefined;
      for (let k = tells.length - 1; k >= 0 && !ct; k--) if (tells[k].kind === 'fire') ct = tells[k];
      if (ct && !ct.miss && now - ct.t >= ct.react) {
        const f = abil.fire ? fireNow() : null;
        if (f) return f;
        return n % 10 === 0 ? aimedAt(p, m, [], ['throw']) : aimedAt(p, m, []);
      }
    }
    // standing in his fire: Phase through it (a step out), else walk out
    if (fireNear()) {
      if (fireEpisode < 0) fireEpisode = n;
      if (seen(`fire@${fireEpisode}`)) {
        if (abil.phase && ab('phase')) return aimedAt(p, m, [escape(6, 'left')], ['ability3']);
        return aimedAt(p, m, [escape(2, 'left')]);
      }
    } else fireEpisode = -1;
    // phase 3 flurries: Berserk into his chain (decent misses it with its usual 20 %)
    // (honest) through the chain's TELL: one miss roll per tell (made when it was shown) and the bot's reaction timestamp
    if (abil.berserk && phase === 3 && st === 'chainWindup' && ab('berserk')) {
      let tl: (typeof tells)[number] | undefined;
      for (let k = tells.length - 1; k >= 0 && !tl; k--) if (tells[k].kind === 'slash') tl = tells[k];
      if (tl && !tl.miss && now - tl.t >= tl.react && now - tl.t < tl.dur + 0.3) return aimedAt(p, m, [], ['ability1']);
    }
    const urgent = tells.filter((t) => !t.miss && now - t.t >= t.react && now - t.t < t.dur + 0.3).sort((a, b) => a.t + a.dur - (b.t + b.dur))[0];
    if (urgent && !berserkOn()) {
      const left = urgent.dur - (now - urgent.t);
      // the delayed third cut: a Phase step away from it (when the ability is there)
      if (urgent.third && left <= 0.2 && left > 0 && abil.phase && ab('phase')) return aimedAt(p, m, [escape(6)], ['ability3']);
      if (left <= LEAD * DT && left > 0 && p.motor.mode !== 'dodge') {
        if (opts.trace) trace.push(`${now.toFixed(2)} ROLL ${urgent.kind} d ${d.toFixed(2)}`);
        const echoPending = tells.some((t) => t.kind === 'echo' && now - t.t < t.dur + 0.15);
        if (urgent.kind === 'echo' || echoPending) return aimedAt(p, m, echoRoll(urgent.at, now), ['dodge']);
        return aimedAt(p, m, [escape(3.4, urgent.kind === 'rush' ? 'left' : urgent.kind === 'leap' ? 'right' : 'back')], ['dodge']);
      }
      if (left > 0) return aimedAt(p, m, []);
    }
    // his fire bolts: roll out of one about to arrive
    for (const pr of w.sim.projectiles as ProjectileLike[]) {
      const v = pr.view();
      if (v.kind !== 'fireBolt' || v.owner !== 'enemy') continue;
      if (!seen(`bolt@${v.id}`)) continue; // (honest) a bolt is seen from its first frame in flight, then the reaction
      const dd = Math.hypot(v.pos.x - p.pos.x, v.pos.y - (p.pos.y + 1), v.pos.z - p.pos.z);
      if (dd < 3.2 && p.motor.mode !== 'dodge') return aimedAt(p, m, [escape(3.4, 'left')], ['dodge']);
    }
    // punish his openings (never two light hits outside one: the counter) — Berserk trades through his chain
    const isOpen = open();
    if (isOpen && openEpisode < 0) openEpisode = n;
    if (!isOpen) openEpisode = -1;
    // the plan this moment belongs to: from (P + its error, if early) to the end of its window; an opening that starts
    // EARLY inside a plan's span (a rush stopped short) re-anchors P to what the bot sees
    let plan: Plan | undefined;
    for (let k = plans.length - 1; k >= 0 && !plan; k--) {
      const pl = plans[k];
      if (isOpen && now < pl.P && now >= pl.P - 0.35 && openEpisode === n) pl.P = now;
      if (now >= pl.P + Math.min(pl.err, 0) - 1e-9 && now <= pl.P + pl.W) plan = pl;
    }
    // (an anticipated moment that did not happen — he was interrupted — cancels the plan)
    if (plan && !isOpen && now > plan.P + 0.15) plan = undefined;
    let punish = berserkOn();
    if (!punish && plan) {
      if (!plan.missed) {
        if (plan.commit === undefined && now >= plan.P + plan.err - 1e-9) {
          // RULE 3 (reach), decided once AT its anticipated moment: its lateness + what is left of its own roll + closing
          // at sprint from where that roll ends (≤ the roll's remaining carry farther) + one swipe's start-up fits with
          // ≥ 0.1 s to spare
          const left = rollLeft(now);
          const close = Math.max(0, d + rollCarry(left) - 1.8) / MOVE.sprintSpeed;
          plan.commit = Math.max(0, plan.err) + left + close + COMBAT.swipes[0].startup + 0.1 <= plan.W + 1e-9;
        }
        if (plan.commit && now >= plan.P + plan.err - 1e-9) {
          punish = true;
          if (plan.started === undefined) {
            plan.started = now;
            punishStarts.push({ src: plan.src, t: now, P: plan.P });
          }
        }
      }
      // (a missed tell: no punish of that attack's opening, and no reaction to it either)
    } else if (!punish && isOpen && seen(`open@${openEpisode}`)) punish = true; // an opening with no recognised source: RULE 1
    if (punish) {
      if (d > 1.8) return aimedAt(p, m, ['forward', 'sprint']);
      if (n - lastAtk >= 9) {
        lastAtk = n;
        return aimedAt(p, m, [], ['attack']);
      }
      if ((st === 'stun' || st === 'stagger') && abil.fire) {
        const f = (ab('fire')?.charges ?? 0) > 1 ? fireNow() : null;
        if (f) return f;
      }
      return aimedAt(p, m, []);
    }
    // otherwise: wait just outside his chain range, facing him — and drift away from the walls
    // (SHOGUN-PRESENCE) the band follows the swordsman the bot SEES: a longer blade, kept that much farther away
    if (d < 3.4 + REACH_DELTA) return aimedAt(p, m, [escape(2.0)]);
    if (d > 4.6 + REACH_DELTA) return aimedAt(p, m, ['forward']);
    {
      const r = m.arenaRect();
      const clear = Math.min(p.pos.x - r.x0, r.x1 - p.pos.x, p.pos.z - r.z0, r.z1 - p.pos.z);
      if (clear < 4) {
        const side = escape(2.0, 'left');
        if (side !== 'back') return aimedAt(p, m, [side]);
      }
    }
    return emptyInput() && aimedAt(p, m, []);
  };
  let t = 0;
  const maxT = opts.maxTime ?? 300;
  let phaseReached = 1;
  for (let k = 0; k < Math.round(maxT / DT) && m.alive() && p.alive(); k++) {
    const hpBefore = p.hp();
    const pin = policy();
    if (pin.pressed.dodge) rollAt = w.sim.time;
    w.step(pin);
    if (opts.noRegen && p.alive() && p.hp() > hpBefore) {
      regenSuppressed += p.hp() - hpBefore;
      (p as unknown as { health: { hp: number } }).health.hp = hpBefore;
    }
    opts.onStep?.(m, p, w.sim.time);
    const st = m.debug().state;
    // a broken cast: levitate / cast → fall; credited to the player's last hit on him
    if ((prevState === 'levitate' || prevState === 'cast') && st === 'fall') {
      broken[lastOnHim || '?'] = (broken[lastOnHim || '?'] ?? 0) + 1;
      inBreakStun = true;
      addPlan('break', w.sim.time, 0.3 + M.fire.breakStun, false); // the bot broke it: anticipated (fall + stun)
    }
    if (prevState !== 'stagger' && st === 'stagger' && w.sim.time - myLastHitAt < 0.2) addPlan('stagger', w.sim.time, M.staggerTime, false);
    if (inBreakStun && st !== 'fall' && st !== 'stun') inBreakStun = false;
    // a cast that ends with no bolt released and no break: how did it end?
    if ((prevState === 'levitate' || prevState === 'cast') && st !== 'levitate' && st !== 'cast' && st !== 'fall' && castBolts.length && castBolts[castBolts.length - 1] === 0) {
      const why = !m.alive() ? 'his death' : `${st}${m.debug().phase !== castPhase ? ' (phase change)' : ''}`;
      otherEnds[why] = (otherEnds[why] ?? 0) + 1;
    }
    if (st === 'levitate' && prevState !== 'levitate') castPhase = m.debug().phase;
    if (st === 'idle') {
      const dd = Math.hypot(p.pos.x - m.pos.x, p.pos.z - m.pos.z);
      idle.frames++;
      idle.distSum += dd;
      if (dd <= COMBAT.swipes[0].radius + (m.bounds().max.x - m.bounds().min.x) / 2) idle.inSwordReach++;
      if (dd <= MASTER_AI.whiffRange) idle.inWhiff++;
    }
    {
      const fe = !!(m.view() as { feint?: boolean }).feint;
      if (fe && !wasFeint) idle.feints++;
      wasFeint = fe;
    }
    if (st !== prevState && ATTACK_STARTS[st]) {
      attackMix[ATTACK_STARTS[st]] = (attackMix[ATTACK_STARTS[st]] ?? 0) + 1;
      attackTimes.push(w.sim.time);
    }
    prevState = st;
    if (opts.trace) {
      const live = new Set<number>();
      for (const pr of w.sim.projectiles as ProjectileLike[]) {
        const v = pr.view();
        if (v.kind !== 'fireBolt' || v.owner !== 'player') continue;
        live.add(v.id);
        boltLast.set(v.id, `${v.pos.x.toFixed(2)},${v.pos.y.toFixed(2)},${v.pos.z.toFixed(2)}`);
      }
      for (const [id, last] of boltLast) if (!live.has(id)) {
        trace.push(`${w.sim.time.toFixed(2)} BOLT-END ${id} last ${last} him ${m.pos.x.toFixed(2)},${m.pos.y.toFixed(2)},${m.pos.z.toFixed(2)} ${st}`);
        boltLast.delete(id);
      }
    }
    if (opts.trace && (st === 'chain' || st === 'chainWindup')) trace.push(`${w.sim.time.toFixed(2)}   · ${st}/${m.debug().chainCut} d ${distXZ(p.pos, m.pos).toFixed(2)}`);
    phaseReached = Math.max(phaseReached, m.debug().phase);
    if (m.debug().lostPlayer) lostTime += DT;
    if (m.debug().phase === 2) phase2Time += DT;
    t += DT;
  }
  if (stallFrom !== null) stalls.push(w.sim.time - stallFrom);
  let close = 0;
  for (let i = 1; i < hitTimes.length; i++) if (hitTimes[i] - hitTimes[i - 1] < 0.25 - 1e-6) close++;
  // (the bench audit) a search asked often in this fight that never once found a point is a broken bench, not a fight
  for (const [name, [asked, found]] of Object.entries(searched)) if (asked >= 20 && found === 0) throw new Error(`masterFight bench: the bot's ${name} search was asked ${asked} times and never found a point (a box from the wrong level?)`);
  return {
    attackMix,
    idle,
    attackTimes,
    won: !m.alive(),
    died: !p.alive(),
    t,
    pipsLost: startHp - p.hp(),
    damageEvents: pips,
    closeHits: close,
    hpLeft: m.hp(),
    phaseReached,
    byAttack,
    killer,
    uses,
    casts,
    castsCompleted: castBolts.filter((b) => b > 0).length,
    broken,
    firePips,
    phase2Time,
    regenSuppressed,
    dmgBySource,
    punishStarts,
    stunDamage,
    otherEnds,
    castFire,
    deflects,
    fireDeflects,
    fireOnHim,
    lostTime,
    berserkDamage,
    berserkWindows,
    berserkTurned,
    stalls,
    phaseSteps,
    phaseStepsThroughFire,
    trace,
  };
}
