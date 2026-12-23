// Scripted player bots for the Hollow Ronin fairness bench (test-only). Real player + real kit; optionally the two
// PRODUCTION abilities a real run has at his fight (Berserk and Fire — the King's and the Empress's bells; Phase is his
// own reward). THE BENCH STANDARD (every boss bench): (1) a TELL / an unpredictable cue (an attack's start, his arrival
// after an evade) is REACTED to — one roll per occurrence from its first frame: decent 0.25 ± 0.04 s + a seeded 0–3
// frames, 20 % missed; skilled 0–3 frames; (2) what FOLLOWS a recognised attack (the step-strike's / iai's recovery) is
// ANTICIPATED — the bot acts at the predictable moment with a timing error (decent ± 0.08 s, skilled 0–3 frames late),
// only if it did not miss the tell; (3) it commits to a punish only within REACH (timing + sprint close + a swipe's
// start-up + 0.1 s ≤ the window), once per opening; (4) nothing fires on a first frame; no bot reads hidden state.
//   spam    — attacks the nearest enemy every 7 frames, walks in, never dodges
//   decent  — reads tells with a 0.25 s ± 0.04 reaction, misses 20 % of them; rolls the cut / the dash; attacks the
//             Ronin only while he shows EXPOSED (a swipe combo), else keeps its distance; kills phantoms in their recovery
//   skilled — the same, frame-perfect, and it chases the exposed window (runs in, swipes) and punishes every recovery
//   second  — skilled + the "second hit": when he is POISED and in range it throws a shuriken to force an evade, then a
//             second shuriken at his arrival point (it lands inside the exposed window)
import type { AbilityId, AbilityView, Action, Actor, EnemySpawn, HitInfo, InputState, Level } from '../../core/contract';
import { GateController } from '../../core/gates';
import { PhysicsWorld } from '../../core/physics';
import type { Vec3 } from '../../core/math';
import { buildAscent } from '../../world/ascent';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { distXZ, norm3, Rng, sub3 } from '../../core/math';
import type { Player } from '../player';
import { chestOf, yawToward } from '../shared/targeting';
import { ABILITY, COMBAT, MOVE, RONIN } from '../shared/tuning';
import { RONIN_ID } from './testkit';
import { isWisp, type WispActor } from '../wisp';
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
/** Input moving along world yaw `yaw` (the camera behind that heading), aiming at `look` when given. */
function alongYaw(from: Actor, yaw: number, look: Actor | null, down: Action[] = ['forward']): InputState {
  const i = scriptedInput(down, [], [], yaw);
  const c = chestOf(from);
  i.cameraPos = { x: c.x - Math.sin(yaw) * 3, y: c.y + 1, z: c.z - Math.cos(yaw) * 3 };
  i.aimDir = look ? norm3(sub3(chestOf(look), i.cameraPos)) : { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
  return i;
}

export type RoninBot = 'spam' | 'aimed' | 'decent' | 'skilled' | 'second' | 'kiter' | 'kiterNoDodge' | 'percher' | 'percherFire' | 'berserkRush' | 'invisStander';
export interface RoninFight {
  won: boolean;
  died: boolean;
  t: number;
  pipsLost: number;
  evades: number;
  closeHits: number; // pairs of hits on the player < 0.25 s apart
  hitLog: string[];
  hpLeft: number;
  /** The player's thrown Fire on him: direct / splash × evaded / applied / refused (cut). */
  fire: Record<string, number>;
  /** Ability uses (abilityUsed events). */
  uses: Record<string, number>;
  /** His unreachable resets (bossDisengaged while the player lives). */
  disengages: number;
  /** Anticipated / reacted punishes started: source, moment, and the opening's predicted start. */
  punishStarts: { src: string; t: number; P: number }[];
  /** Pips the player lost by source: his 'drawCut' (the iai dash), 'counter' (an iai dash inside the counter window after
   *  an evade), 'teleportCut' (the step-strike / feint), 'phantom0'..'phantom2' (by the level's order), 'other'. */
  pipsBy: Record<string, number>;
  /** The source of the hit that killed the player (undefined if it lived). */
  deathBy?: string;
  /** WISPS: risen (of them free), charges started / called off by a kill / called off by his rules / landed on the
   *  player, and how they died. Pips lost to them are pipsBy.wisp. */
  wisps: { risen: number; free: number; charges: number; offByKill: number; offByRule: number; landed: number; cuts: number; throws: number; shurikenHits: number; windupNoAmmo: number; windupHisMark: number; inWedge: number; evaded: number; deaths: Record<string, number> };
}

/** (bench switch) the bots' answer to a wisp's charge: true = STEP OUT of its marked wedge (and keep fighting);
 *  false = treat it like any tell (face it, roll at its end). */
export const WISP_BOT = { stepOut: true };

export function roninFight(
  kind: RoninBot,
  seed: number,
  opts: {
    phantoms?: number;
    maxTime?: number;
    trace?: boolean;
    abilities?: boolean;
    /** (test hooks) the level to fight in (default the graveyard); a fort id for the phantoms' spawns; called once with the
     *  world before the engage, and after every step */
    level?: () => Level;
    phantomFortId?: number;
    onSetup?: (w: ReturnType<typeof setupReal>) => void;
    onStep?: (w: ReturnType<typeof setupReal>) => void;
    /** (a real arena) his and his phantoms' spawns as the level places them; the player's start (drawing the same two
     *  seeded numbers as the bench's start); the level's gate controller run every step */
    spawns?: (level: Level) => EnemySpawn[];
    start?: (level: Level, rng: Rng) => Vec3;
    gates?: boolean;
  } = {},
): RoninFight {
  const rng = new Rng(0x40417 + seed * 7919);
  const level = opts.level ? opts.level() : graveyard();
  // the perch camper: a 1.2 m pillar 3.1 m high (no footprint for him on it; too high for his rising cut)
  const percher = kind === 'percher' || kind === 'percherFire';
  if (percher && !opts.start) level.solids.push(solid(box3(-0.6, 0, -6.6, 0.6, 3.1, -5.4), 'stone', 'perch'));
  const spawns = opts.spawns ? opts.spawns(level) : roninSpawns(opts.phantoms ?? 0).map((s) => (s.class === 'phantom' && opts.phantomFortId !== undefined ? { ...s, fortId: opts.phantomFortId } : s));
  const w = setupReal(spawns, opts.start ? opts.start(level, rng) : percher ? at(0, 3.12, -6) : at(rng.range(-3, 3), 0, rng.range(-8, -5)), level, 0);
  const gates = opts.gates ? new GateController(w.sim) : null;
  opts.onSetup?.(w);
  const p = w.player as unknown as Player;
  const r = w.ronin;
  // the abilities a real run has at his fight: Berserk and Fire (granted the way the shrine bells do)
  const withAbilities = !!opts.abilities || kind === 'percherFire' || kind === 'berserkRush' || kind === 'invisStander';
  if (withAbilities) {
    const combat = (p as unknown as { combat: { grantAbility?(id: AbilityId): void } }).combat;
    if (kind !== 'percherFire') combat.grantAbility?.('berserk');
    combat.grantAbility?.('fire');
    if (kind === 'invisStander') combat.grantAbility?.('phase'); // (abilities v2: the still Phase it stands in)
  }
  w.step();
  engage(w);
  for (const ph of w.phantoms) ph.notice(w.ctx(), { ...p.pos }, 'group');
  const delay = (seed % 4) * DT; // the seeded 0–3 frames
  const decentBot = kind === 'decent' || kind === 'invisStander';
  const tells: { t: number; kind: string; dur: number; enemy: number; miss: boolean; react: number }[] = [];
  type Plan = { src: string; P: number; W: number; err: number; missed: boolean; commit?: boolean; started?: number };
  const plans: Plan[] = [];
  const punishStarts: { src: string; t: number; P: number }[] = [];
  // RULE 2b: the step-strike's / feint's portal is a drawn, still-telegraphed hit area: the bot never goes in early there
  // (its error applies only as lateness); the iai dash draws no lane in the game, so early stays possible against it
  const addPlan = (src: string, P: number, W: number, missed: boolean, err?: number) => {
    const e0 = err ?? (decentBot ? rng.range(-0.08, 0.08) : delay);
    plans.push({ src, P, W, err: src === 'stepStrike' ? Math.abs(e0) : e0, missed });
    if (plans.length > 8) plans.shift();
  };
  w.sim.events.on('enemyTelegraph', (e) => {
    const rec = { t: w.sim.time, kind: e.kind, dur: e.duration, enemy: e.enemyId, miss: decentBot && rng.next() < 0.2, react: (decentBot ? 0.25 + rng.range(-0.04, 0.04) : 0) + delay };
    tells.push(rec);
    // RULE 2: his recognised attacks end predictably — the step-strike / feint cuts at its tell's end and recovers
    // (exposed) for RONIN.stepStrike.recover; the iai dash recovers RONIN.iaiDash.recover after its tell + dash
    if (e.enemyId === r.id && e.kind === 'leap') addPlan('stepStrike', rec.t + e.duration, RONIN.stepStrike.recover, rec.miss);
    if (e.enemyId === r.id && e.kind === 'rush') addPlan('iai', rec.t + e.duration + RONIN.iaiDash.time, RONIN.iaiDash.recover, rec.miss);
  });
  // RULE 1: his arrival after an EVADE (where he reappears cannot be predicted) is a cue: reaction + miss from that frame,
  // then the exposed window (RONIN.exposed) is the opening
  let wasEvading = false;
  w.sim.events.on('teleport', (e) => {
    const ev = e as { actorId?: number; phase?: string };
    if (ev.actorId !== r.id || ev.phase !== 'appear' || !wasEvading) return;
    wasEvading = false;
    const miss = decentBot && rng.next() < 0.2;
    const react = (decentBot ? 0.25 + rng.range(-0.04, 0.04) : 0) + delay;
    addPlan('evade', w.sim.time, RONIN.exposed, miss, react);
  });
  // Fire on him: what each thrown Fire hit did (direct / splash × evaded / applied / refused)
  const fire: Record<string, number> = {};
  {
    const real = r.receiveHit.bind(r);
    (r as unknown as { receiveHit: typeof r.receiveHit }).receiveHit = (h: HitInfo, c) => {
      const res = real(h, c);
      // the bot's own hit was evaded (it saw him vanish): his next appearance is the evade's arrival
      if (h.attackerId === p.id && (res as { evaded?: boolean }).evaded) wasEvading = true;
      if (h.kind === 'fire' && (h as { thrown?: boolean }).thrown) {
        const key = `${(h as { splash?: boolean }).splash ? 'splash' : 'direct'} ${(res as { evaded?: boolean }).evaded ? 'evaded' : res.applied ? 'applied' : 'refused'}`;
        fire[key] = (fire[key] ?? 0) + 1;
      }
      return res;
    };
  }
  const uses: Record<string, number> = {};
  w.sim.events.on('abilityUsed', (e) => {
    if (e.ownerId === p.id) uses[e.id] = (uses[e.id] ?? 0) + 1;
  });
  let disengages = 0;
  w.sim.events.on('bossDisengaged', () => {
    if (p.alive()) disengages++;
  });
  const ab = (id: AbilityId): AbilityView | null => {
    const v = p.hud().abilities?.find((a) => a.id === id);
    if (!v || !v.unlocked) return null;
    if (id === 'berserk') return v.cooldown <= 1e-6 && !(v.active && v.active > 0) ? v : null;
    return (v.charges ?? 0) >= 1 ? v : null;
  };
  const berserkOn = () => (p.hud().abilities?.find((a) => a.id === 'berserk')?.active ?? 0) > 0;
  let lastFire = -Infinity;
  // rule-1 perception for cues that are not telegraph events (a phantom's recovery): one roll per occurrence
  const perceived = new Map<string, { t: number; react: number; miss: boolean }>();
  const seen = (key: string): boolean => {
    let q = perceived.get(key);
    if (!q) {
      q = { t: w.sim.time, react: (decentBot ? 0.25 + rng.range(-0.04, 0.04) : 0) + delay, miss: decentBot && rng.next() < 0.2 };
      perceived.set(key, q);
    }
    return !q.miss && w.sim.time - q.t >= q.react - 1e-9;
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
  const phEpisode = new Map<number, number>();
  let pips = 0;
  const hitTimes: number[] = [];
  const hitLog: string[] = [];
  w.sim.events.on('hit', (e) => {
    if (e.targetId === p.id && e.damage > 0) hitLog.push(`${w.sim.time.toFixed(1)}s ${e.kind} by ${e.attackerId} (ronin ${r.debug().state}/${r.debug().attack})`);
  });
  w.sim.events.on('playerDamaged', (e) => {
    pips += e.amount;
    if (e.amount > 0) hitTimes.push(w.sim.time);
    // (its source: the 'hit' that caused it, emitted in the same delivery — before or after this event)
    if (hitSrc !== null) book(hitSrc, e.amount, e.hp <= 0);
    else {
      pendAmt += e.amount;
      pendDeath ||= e.hp <= 0;
    }
  });
  // pips by the source of the damaging hit on the player; damage with no hit (a hazard) books as 'other' at step end
  const pipsBy: Record<string, number> = {};
  let deathBy: string | undefined;
  let hitSrc: string | null = null;
  let pendAmt = 0;
  let pendDeath = false;
  let dashIsCounter = false;
  const book = (src: string, amt: number, died: boolean) => {
    pipsBy[src] = (pipsBy[src] ?? 0) + amt;
    if (died && deathBy === undefined) deathBy = src;
    hitSrc = null;
  };
  w.sim.events.on('hit', (e) => {
    if (e.targetId !== p.id || !(e.damage > 0)) return;
    let src: string;
    if (e.attackerId === r.id) src = r.debug().attack === 'dash' ? (dashIsCounter ? 'counter' : 'drawCut') : `teleportCut${r.debug().stringIndex || ''}`;
    else {
      const k = w.phantoms.findIndex((ph) => ph.id === e.attackerId);
      src = k >= 0 ? `phantom${k}` : w.sim.actors.some((a) => a.id === e.attackerId && isWisp(a)) ? 'wisp' : 'other';
    }
    if (pendAmt > 0) {
      book(src, pendAmt, pendDeath);
      pendAmt = 0;
      pendDeath = false;
    } else hitSrc = src;
  });
  const flushSrc = () => {
    if (pendAmt > 0) book('other', pendAmt, pendDeath);
    pendAmt = 0;
    pendDeath = false;
    hitSrc = null;
  };
  // WISPS: every wisp seen in the fight (they are runtime actors, not w.enemies); his ground marks (a live string / feint)
  const allWisps = new Set<WispActor>();
  const wispsNow = (): WispActor[] => w.sim.actors.filter(isWisp);
  const findFoe = (id: number): Actor | undefined => w.enemies.find((x) => x.id === id) ?? wispsNow().find((x) => x.id === id);
  let hisMarksUntil = -Infinity;
  const isWispId = (id: number): boolean => wispsNow().some((x) => x.id === id);
  const wispMarks: { owner: number; tellId: number; t: number; danger: number; b: Vec3; yaw: number; radius: number; halfAngleDeg: number; side: number; stepFrom?: Vec3; judged?: boolean }[] = [];
  w.sim.events.on('groundTell', (e) => {
    if (e.kind === 'wispStrike' && e.b) {
      wispMarks.push({ owner: e.ownerId, tellId: e.tellId ?? 0, t: w.sim.time, danger: e.dangerStart ?? e.duration, b: { ...e.b }, yaw: e.yaw ?? 0, radius: e.radius ?? 1.8, halfAngleDeg: e.halfAngleDeg ?? 60, side: 0 });
      if (wispMarks.length > 6) wispMarks.shift();
    }
  });
  w.sim.events.on('groundTellCancel', (e) => {
    // (a blocked wisp's HARMLESS cut — its tell cancelled at the plant, the captain's reviewer on #464 — the bot keeps
    //  stepping out of it as before: it judges the danger it saw, not the paint, so its inputs do not move)
    const x = wispsNow().find((q) => q.id === e.ownerId) as unknown as { harmlessTellId?: number } | undefined;
    if (x && x.harmlessTellId === e.tellId && e.tellId) return; // (THAT charge only: keyed by its tell id)
    const k = wispMarks.findIndex((m) => m.owner === e.ownerId && m.tellId === e.tellId);
    if (k >= 0) wispMarks.splice(k, 1);
  });
  let lastWispThrow = -99;
  let wispOffByKill = 0;
  let wispThrows = 0;
  let wispShurikenHits = 0;
  /** steps a wisp was seen winding up while the bot could not throw: no shuriken / a mark of his live */
  let wispNoAmmo = 0;
  let wispHisMark = 0;
  /** (the Lead's audit) the wedge step-out: marks it stepped out of (asked), and at their contact: cleared / still in the
   *  wedge / blocked (moved < 0.3 m: a wall or a clamp refused the step) */
  const stepOut = { asked: 0, cleared: 0, stillIn: 0, blocked: 0 };
  const judgeSteps = (pos: Vec3, now: number): void => {
    for (const m of wispMarks) {
      if (!m.stepFrom || m.judged || now < m.t + m.danger - 1e-9) continue;
      m.judged = true;
      const dx = pos.x - m.b.x;
      const dz = pos.z - m.b.z;
      const dist = Math.hypot(dx, dz);
      const ang = Math.abs(Math.atan2(Math.sin(Math.atan2(dx, dz) - m.yaw), Math.cos(Math.atan2(dx, dz) - m.yaw)));
      const body = 0.35;
      const inWedge = dist < m.radius + body && (dist < body || ang < (m.halfAngleDeg * Math.PI) / 180 + Math.asin(Math.min(1, body / dist)));
      if (inWedge) stepOut.stillIn++;
      else stepOut.cleared++;
      if (Math.hypot(pos.x - m.stepFrom.x, pos.z - m.stepFrom.z) < 0.3) stepOut.blocked++;
    }
  };
  w.sim.events.on('hit', (e) => {
    if (e.attackerId === p.id && e.kind === 'shuriken' && wispsNow().some((x) => x.id === e.targetId)) wispShurikenHits++;
  });
  w.sim.events.on('groundTell', (e) => {
    // (until his cut lands: an announced mark's `duration` adds its lit flare after it)
    if (e.ownerId === r.id && e.kind === 'cutWedge') hisMarksUntil = Math.max(hisMarksUntil, w.sim.time + (e.dangerStart ?? e.duration));
  });
  w.sim.events.on('groundTellCancel', (e) => {
    const x = wispsNow().find((q) => q.id === e.ownerId);
    if (x && x.stats.killedBy && x.stats.killedBy !== 'dissolve') wispOffByKill++;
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
    judgeSteps(p.pos, now);
    if (kind === 'percher') return r.alive() && n % 30 === 0 ? aimedAt(p, r, [], ['throw']) : aimedAt(p, r, []);
    if (kind === 'berserkRush' && r.alive()) {
      // (abilities v2) opens every Berserk window — doubled attack rate — with mashing at him, backs off otherwise
      const d = distXZ(p.pos, r.pos);
      const go: Action[] = d > 1.8 ? ['forward', 'sprint'] : [];
      if ((p.hud().abilities?.find((a) => a.id === 'berserk')?.active ?? 0) > 0) return n % 7 === 0 ? aimedAt(p, r, go, ['attack']) : aimedAt(p, r, go);
      if (ab('berserk') && d < 5) return aimedAt(p, r, [], ['ability1']);
      if (ab('berserk')) return aimedAt(p, r, ['forward', 'sprint']);
      return aimedAt(p, r, d < 8 ? ['back'] : []);
    }
    if (kind === 'invisStander' && r.alive()) {
      // (abilities v2) the decent reader, but whenever the still Phase is ready and he is not attacking it goes invisible where
      // it stands, holds still, and attacks OUT of it the moment he is within its sword's reach outside a tell or a strike
      const d = distXZ(p.pos, r.pos);
      const still = (p.hud().abilities?.find((a) => a.id === 'phase')?.active ?? 0) > 0;
      const s0 = r.debug().state;
      if (still) return d <= COMBAT.swipes[0].radius + RONIN.radius && (s0 === 'idle' || s0 === 'recover' || s0 === 'stagger' || s0 === 'return') ? aimedAt(p, r, [], ['attack']) : aimedAt(p, r, []);
      if ((ab('phase')?.charges ?? 0) >= 1 && (s0 === 'idle' || s0 === 'recover') && d > 3 && d < 10) return aimedAt(p, r, [], ['ability3']);
    }
    if (kind === 'percherFire') {
      // the perch camper with FIRE: every charge (and a shuriken every 0.5 s) from the pillar he cannot reach
      if (r.alive() && ab('fire') && now - lastFire > ABILITY.fire.cooldown + 0.05) {
        lastFire = now;
        return aimedAt(p, r, [], ['ability2']);
      }
      return r.alive() && n % 30 === 0 ? aimedAt(p, r, [], ['throw']) : aimedAt(p, r, []);
    }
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
      const i = n % 7 === 0 ? aimedAt(p, t, go, ['attack']) : aimedAt(p, t, go);
      // with abilities: every ability pressed the moment it is ready (the gauntlet's ABILITY-MASH)
      if (withAbilities) {
        const pr = i.pressed as Record<string, boolean>;
        const dn = i.down as Record<string, boolean>;
        if (ab('berserk')) pr.ability1 = dn.ability1 = true;
        if (ab('fire') && now - lastFire > 0.55) {
          pr.ability2 = dn.ability2 = true;
          lastFire = now;
        }
      }
      return i;
    }
    // answer the soonest noticed tell of a living enemy (his, a phantom's, a wisp's charge)
    const urgent = tells
      .filter((t) => {
        if (WISP_BOT.stepOut && isWispId(t.enemy)) return false; // (a wisp's charge: stepped out of, below — not rolled)
        const e = findFoe(t.enemy);
        return !!e && e.alive() && !t.miss && now - t.t >= t.react && now - t.t < t.dur + 0.3;
      })
      .sort((a, b) => a.t + a.dur - (b.t + b.dur))[0];
    // BERSERK (with abilities): a seen attack tell of HIS is answered with Berserk when it is ready — he deals nothing for 5 s
    if (withAbilities && urgent && urgent.enemy === r.id && ab('berserk')) return aimedAt(p, r, [], ['ability1']);
    // WISPS (the Lead's bench rule): a wisp seen winding up its charge gets a shuriken when one is ready and his string or
    // feint is not live (no mark of his on the ground) — the average bot with its usual reaction and 20 % misses, the
    // skilled one always; never instead of a dodge that is due now
    const dodgeDue = !!urgent && !berserkOn() && urgent.dur - (now - urgent.t) <= LEAD * DT && urgent.dur - (now - urgent.t) > 0;
    // a wisp's marked wedge it stands in (seen: its reaction, 20 % missed for the average bot): it STEPS OUT sideways
    // (the Lead's rule: read the tell as his marks — step out of the wedge), and keeps fighting otherwise
    if (WISP_BOT.stepOut && !dodgeDue) {
      for (const m of wispMarks) {
        if (now > m.t + m.danger + 0.1 || now < m.t) continue;
        const dx = p.pos.x - m.b.x;
        const dz = p.pos.z - m.b.z;
        const dist = Math.hypot(dx, dz);
        const ang = Math.abs(Math.atan2(Math.sin(Math.atan2(dx, dz) - m.yaw), Math.cos(Math.atan2(dx, dz) - m.yaw)));
        const inside = dist < m.radius + 0.7 && (dist < 0.7 || ang < (m.halfAngleDeg * Math.PI) / 180 + 0.35);
        if (!inside || !seen(`wmark${m.owner}@${m.tellId}`)) continue;
        // sideways to the lane, away from its axis — the side chosen once (where it stood when it first saw the mark)
        if (m.side === 0) m.side = Math.sin(m.yaw) * dz - Math.cos(m.yaw) * dx >= 0 ? 1 : -1;
        if (!m.stepFrom) {
          m.stepFrom = { ...p.pos };
          stepOut.asked++;
        }
        const moveYaw = m.yaw + (m.side * Math.PI) / 2;
        return alongYaw(p, moveYaw, r.alive() ? r : null, ['forward', 'sprint']);
      }
    }
    if (!dodgeDue && (decentBot || kind === 'skilled') && wispsNow().some((x) => x.alive() && x.view().anim === 'windup')) {
      if (p.hud().shuriken < 1) wispNoAmmo++;
      else if (now < hisMarksUntil) wispHisMark++;
    }
    if (!dodgeDue && (decentBot || kind === 'skilled') && p.hud().shuriken >= 1 && now >= hisMarksUntil && n - lastWispThrow >= 12) {
      const target = wispsNow().filter((x) => x.alive() && x.view().anim === 'windup' && distXZ(x.pos, p.pos) < 14 && seen(`wisp${x.id}@${x.stats.charges}`)).sort((a, b) => distXZ(a.pos, p.pos) - distXZ(b.pos, p.pos))[0];
      if (target) {
        lastWispThrow = n;
        wispThrows++;
        return aimedAt(p, target, [], ['throw']);
      }
    }
    if (urgent && !berserkOn()) {
      const owner = findFoe(urgent.enemy)!;
      const left = urgent.dur - (now - urgent.t);
      // (his cuts: roll SIDEWAYS — out of the 120° wedge without running 3.4 m away from the opening that follows)
      if (left <= LEAD * DT && left > 0 && p.motor.mode !== 'dodge') return aimedAt(p, owner, [urgent.kind === 'rush' || urgent.enemy === r.id ? 'left' : 'back'], ['dodge']);
      if (left > 0) return aimedAt(p, owner, []);
    }
    if (kind === 'kiter' && r.alive()) {
      const d = distXZ(p.pos, r.pos);
      const mv: Action[] = d < 8 ? ['back'] : d > 11 ? ['forward'] : [];
      return n % 12 === 0 ? aimedAt(p, r, mv, ['throw']) : aimedAt(p, r, mv);
    }
    // punish the Ronin: a plan (rule 2 anticipated, or the rule-1 evade arrival), committed once within reach; or Berserk
    let plan: Plan | undefined;
    const exposedNow = r.alive() && !!r.view().exposed;
    for (let k = plans.length - 1; k >= 0 && !plan; k--) {
      const pl = plans[k];
      if (kind === 'second' && pl.src === 'evade') continue; // (the second-hit bot answers an arrival with its shuriken)
      if (now >= pl.P + Math.min(pl.err, 0) - 1e-9 && now <= pl.P + pl.W) plan = pl;
    }
    if (plan && !exposedNow && now > plan.P + 0.15) plan = undefined; // the moment did not happen (interrupted)
    let punish = r.alive() && berserkOn();
    if (!punish && plan && !plan.missed && r.alive()) {
      const d0 = distXZ(p.pos, r.pos);
      // RULE 3, decided once AT its anticipated moment: its lateness + what is left of its own roll + closing at sprint from
      // where that roll ends (≤ its remaining carry farther) + a swipe's start-up + 0.1 s must fit the window
      if (plan.commit === undefined && now >= plan.P + plan.err - 1e-9) {
        const left = rollLeft(now);
        plan.commit = Math.max(0, plan.err) + left + Math.max(0, d0 + rollCarry(left) - 1.8) / MOVE.sprintSpeed + COMBAT.swipes[0].startup + 0.1 <= plan.W + 1e-9;
      }
      if (plan.commit && now >= plan.P + plan.err - 1e-9) {
        punish = true;
        if (plan.started === undefined) {
          plan.started = now;
          punishStarts.push({ src: plan.src, t: now, P: plan.P });
        }
      }
    }
    if (punish) {
      const d = distXZ(p.pos, r.pos);
      if (d > 1.8) return aimedAt(p, r, ['forward', 'sprint']);
      if (n - lastAtk >= 9) {
        lastAtk = n;
        return aimedAt(p, r, [], ['attack']);
      }
      return aimedAt(p, r, []);
    }
    // FIRE (with abilities): at a poised Ronin 4–14 m away — its burst forces his evade (a charge for an opening)
    if (withAbilities && r.alive() && !exposedNow && ab('fire') && now - lastFire > ABILITY.fire.cooldown + 0.05) {
      const d = distXZ(p.pos, r.pos);
      if (d >= 4 && d <= 14) {
        lastFire = now;
        return aimedAt(p, r, [], ['ability2']);
      }
    }
    // a phantom in its recovery: rule 1 (the bot reacts to it)
    for (const ph of w.phantoms) {
      const rec = ph.alive() && ph.view().anim === 'recover';
      if (rec && !phEpisode.has(ph.id)) phEpisode.set(ph.id, n);
      if (!rec) phEpisode.delete(ph.id);
    }
    const openPh = w.phantoms.filter((ph) => ph.alive() && ph.view().anim === 'recover' && seen(`ph${ph.id}@${phEpisode.get(ph.id)}`)).sort((a, b) => distXZ(a.pos, p.pos) - distXZ(b.pos, p.pos))[0];
    if (openPh) {
      if (distXZ(p.pos, openPh.pos) > 1.8) return aimedAt(p, openPh, ['forward']);
      if (n - lastAtk >= 9) {
        lastAtk = n;
        return aimedAt(p, openPh, [], ['attack']);
      }
      return aimedAt(p, openPh, []);
    }
    // the "second hit" — only what a player SEES: a Ronin standing or walking without the exposed glow gets a shuriken
    // (it forces his evade); when the bot SEES him reappear (the evade's arrival: a rule-1 cue, its own reaction and
    // miss), a second shuriken at the arrival, which lands inside the exposed window
    if (kind === 'second' && r.alive() && n - lastThrow >= 20) {
      const v = r.view();
      const ev = plans.filter((q) => q.src === 'evade' && !q.missed && now >= q.P + q.err - 1e-9 && now <= q.P + q.W).pop();
      if (ev && ev.started === undefined) {
        ev.started = now;
        lastThrow = n;
        return aimedAt(p, r, [], ['throw']);
      }
      if (!v.exposed && (v.anim === 'idle' || v.anim === 'walk') && distXZ(p.pos, r.pos) < 12) {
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
    const pin = policy();
    if (pin.pressed.dodge) rollAt = w.sim.time;
    // (measurement only) is a dash that starts this step his counter (inside the window after an evade)?
    const counterOpen = (r as unknown as { counterUntil: number }).counterUntil > w.sim.time;
    const stateBefore = r.debug().state;
    w.step(pin);
    for (const x of wispsNow()) allWisps.add(x);
    if (r.debug().state === 'dashWindup' && stateBefore !== 'dashWindup') dashIsCounter = counterOpen;
    flushSrc();
    gates?.step();
    opts.onStep?.(w);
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
  const ws = [...allWisps];
  const deaths: Record<string, number> = {};
  for (const x of ws) if (x.stats.killedBy) deaths[x.stats.killedBy] = (deaths[x.stats.killedBy] ?? 0) + 1;
  const wisps = {
    risen: r.coven.stats.risen,
    free: r.coven.stats.free,
    charges: ws.reduce((a, x) => a + x.stats.charges, 0),
    offByKill: wispOffByKill,
    offByRule: ws.reduce((a, x) => a + x.stats.calledOff, 0),
    landed: ws.reduce((a, x) => a + x.stats.landed, 0),
    cuts: ws.reduce((a, x) => a + x.stats.cuts, 0),
    throws: wispThrows,
    shurikenHits: wispShurikenHits,
    windupNoAmmo: wispNoAmmo,
    windupHisMark: wispHisMark,
    inWedge: ws.reduce((a, x) => a + x.stats.inWedge, 0),
    evaded: ws.reduce((a, x) => a + x.stats.evaded, 0),
    stepOut,
    deaths,
  };
  return { won: !r.alive(), died: !p.alive(), t, pipsLost: pips, evades: r.debug().evades, closeHits: close, hitLog, hpLeft: r.hp(), fire, uses, disengages, punishStarts, pipsBy, deathBy, wisps };
}

/**
 * THE REAL ARENA: the Hollow Ronin's sunken shrine in `buildAscent(levelSeed)` — his spawn and his phantoms as the level
 * places them (his group), the real gate controller, and the player's start just inside the shrine's gate (its fort
 * record), on the shrine floor: `{ ...shrineArena(seed), abilities, maxTime }` → roninFight.
 */
export function shrineArena(levelSeed: number): { level: () => Level; spawns: (l: Level) => EnemySpawn[]; start: (l: Level, rng: Rng) => Vec3; gates: true } {
  const fortOf = (l: Level) => {
    const boss = l.spawns.enemies.find((e) => e.boss === 'hollowRonin');
    const fort = boss ? (l.forts ?? []).find((f) => f.id === boss.fortId) : undefined;
    if (!boss || !fort || !fort.gate) throw new Error('shrineArena: no Hollow Ronin fort with a gate');
    return { boss, fort, gate: fort.gate };
  };
  return {
    level: () => buildAscent(levelSeed),
    spawns: (l) => {
      const { boss } = fortOf(l);
      return l.spawns.enemies.filter((e) => e === boss || (e.class === 'phantom' && e.groupId === boss.groupId));
    },
    start: (l, rng) => {
      const { gate } = fortOf(l);
      // the bench's two draws: ±3 m across → ±1.5 m across the gate's 4 m mouth; −8…−5 → 2–5 m inside it
      const dx = rng.range(-3, 3) * 0.5;
      const dz = rng.range(-8, -5) + 10;
      const x = (gate.min.x + gate.max.x) / 2 + dx;
      const z = gate.max.z + dz;
      return { x, y: new PhysicsWorld(l).groundHeight(x, z, gate.min.y + 1).y + 0.02, z };
    },
    gates: true,
  };
}
