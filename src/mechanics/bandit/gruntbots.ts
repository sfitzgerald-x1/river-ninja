// Scripted player bots against a pack of bandit grunts (test-only; G2 balance measurement). REAL player + REAL kit on
// flat ground; the bots read only views and GameEvents.
//   facing     — fixed-facing mash: faces the pack's centre once, clicks attack every 7 frames, never moves or dodges
//   aimed      — aimed mash: aims at the nearest bandit, walks into range, clicks every 7 frames, never dodges
//   deliberate — combo windows: strikes a bandit that is open (recovering, flinching, or early in an uncommitted tell),
//                rhythm every 9 frames, and rolls away from a committed tell about to land within reach
//                (B-REACH 3: a single committed grunt is rolled LATE and ACROSS for the perfect dodge, then the riposte)
// BENCH HONESTY (audit): the deliberate bot is skilled-tier — every cue it answers (a tell, a grunt it sees OPEN, a
// grunt it sees COMMIT, a perfect dodge's riposte) waits a seeded 0–3 frame delay from the cue's first visible frame,
// one roll per occurrence, cleared when the cue ends (botkit Cues); the rolls come from their own seeded stream.
//   jumpmash   — the aimed masher that also JUMPS on every tell it sees (B-BAND: jumping answers one swing, not a pack)
import type { Action, Actor, EnemySpawn, InputState, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { distXZ, Rng, type Vec3 } from '../../core/math';
import type { Player } from '../player';
import { DEPTH } from '../combat/depth';
import { BANDIT, MOVE } from '../shared/tuning';
import { isBandit } from './bandit';
import { aimedAt, alongYaw, Cues, gruntBackOffReach, gruntRollReach } from './botkit';
import { at, flatLevel, setupReal, spawn } from './testkit';

const DT = FIXED_DT;
export type GruntBot = 'facing' | 'aimed' | 'deliberate' | 'jumpmash';

export interface PackResult {
  won: boolean;
  /** Bandits of the pack dead at the end. */
  kills: number;
  died: boolean;
  t: number;
  pipsLost: number;
  /** The player's perfect dodges in the fight (a roll whose i-frames a blade actually met). */
  perfectDodges: number;
}

/** One fight of `kind` against `n` alerted bandits on a seeded layout (ring 3.5–6 m round the player). */
/** An AMBUSH instead of an alerted ring (RETURN's kiting measurement): its spawns and level, the player's start, and an
 *  approach script — the input each step until it answers null (the ambush has sprung), then the bot fights. */
export interface PackAmbush {
  spawns: EnemySpawn[];
  level: Level;
  playerAt: Vec3;
  approach: (w: ReturnType<typeof setupReal>, p: Player) => InputState | null;
}

export function packFight(kind: GruntBot, n: number, seed: number, maxTime = 30, trace?: (line: string) => void, onTick?: (doing: string, w: ReturnType<typeof setupReal>, p: Player) => void, ambush?: PackAmbush): PackResult {
  const rng = new Rng(0x9a7 + seed * 7919 + n * 31);
  const spawns = ambush
    ? ambush.spawns
    : Array.from({ length: n }, (_, k) => {
        const a = rng.range(0, Math.PI * 2);
        const d = rng.range(3.5, 6);
        return spawn(301 + k, at(Math.sin(a) * d, 0, Math.cos(a) * d), a + Math.PI);
      });
  const w = setupReal(spawns, ambush ? ambush.playerAt : at(0, 0, 0), ambush ? ambush.level : flatLevel(), 0);
  const p = w.player as unknown as Player;
  w.step();
  if (!ambush) for (const b of w.bandits()) b.notice(w.ctx(), p.pos, 'group');
  let pips = 0;
  w.sim.events.on('playerDamaged', (e) => (pips += e.amount));
  // the deliberate bot's reaction rolls (own stream: the layout above keeps its seed): a seeded 0–3 frame delay
  const crng = new Rng(0xc0e5 + seed * 131 + n * 7);
  const frames03 = () => Math.floor(crng.next() * 4) * DT;
  const cues = new Cues(() => ({ react: frames03(), miss: false }));
  const tells: { t: number; dur: number; enemy: number; react: number }[] = [];
  w.sim.events.on('enemyTelegraph', (e) => tells.push({ t: w.sim.time, dur: e.duration, enemy: e.enemyId, react: kind === 'deliberate' ? frames03() : 0 }));
  const cx = spawns.reduce((s, q) => s + q.pos.x, 0) / n;
  const cz = spawns.reduce((s, q) => s + q.pos.z, 0) / n;
  const fixedYaw = Math.atan2(cx, cz);
  const LEAD = Math.ceil(MOVE.dodgeIFrameStart / DT) + 2;
  // B-REACH 3: the deliberate bot dodges like a good player — against ONE committed grunt it rolls LATE and ACROSS
  // the swing, so its i-frames are up as the blade lands and outlast the whole active window (the roll then earns the
  // perfect dodge and its riposte); with two or more committed inside reach it rolls away early (LEAD), as before
  const ACROSS_LEAD = Math.ceil((MOVE.dodgeIFrameStart + DT) / DT);
  if (MOVE.dodgeIFrameEnd - ACROSS_LEAD * DT < BANDIT.swing.active) throw new Error('the roll\'s i-frames must cover the swing\'s active frames');
  let perfectAt = -99;
  let perfects = 0;
  let rollAt = -99;
  let riposted = true;
  w.sim.events.on('perfectDodge', (e) => {
    if (e.id !== p.id) return;
    perfectAt = w.sim.time;
    perfects++;
    riposted = false;
  });
  let i = 0;
  let jumpHeld = false;
  let doing = 'start';
  const tellEnd = new Map<number, number>(); // enemy → centre distance at its last tell's end
  if (trace)
    w.sim.events.on('hit', (e) => {
      if (e.targetId !== p.id) return;
      const g = w.sim.actors.find((a) => a.id === e.attackerId);
      trace(`${w.sim.time.toFixed(2)} pip from ${e.attackerId}: bot ${doing} (motor ${p.motor.mode}), centre distance at its tell's end ${tellEnd.get(e.attackerId)?.toFixed(2) ?? '-'} m, at contact ${g ? distXZ(g.pos, p.pos).toFixed(2) : '-'} m`);
    });
  let lastAtk = -99;
  let lastRoll = -99;
  const living = () => w.bandits().filter((b) => b.alive());
  const nearest = (list: Actor[] = living()) => [...list].sort((a, b) => distXZ(a.pos, p.pos) - distXZ(b.pos, p.pos))[0];
  const policy = (): InputState => {
    i++;
    const now = w.sim.time;
    if (kind === 'facing') return i % 7 === 0 ? alongYaw(p, fixedYaw, null, [], ['attack']) : alongYaw(p, fixedYaw, null, []);
    if (kind === 'jumpmash') {
      // B-BAND: the aimed masher that JUMPS on every tell it sees — a human reaction (0.25 s) after a grunt within 3 m
      // starts one, jump held for 0.4 s — and keeps mashing (attacking every 7 frames, in the air too)
      const t = nearest();
      if (!t) return scriptedInput([]);
      const seen = tells.some((tl) => {
        const e = living().find((x) => x.id === tl.enemy);
        const since = now - tl.t;
        return !!e && distXZ(e.pos, p.pos) < 3 && since >= 0.25 && since < 0.25 + 0.4;
      });
      const go: Action[] = distXZ(p.pos, t.pos) > 1.9 ? ['forward'] : [];
      const down: Action[] = seen ? [...go, 'jump'] : go;
      const pressed: Action[] = [];
      if (seen && !jumpHeld) pressed.push('jump');
      jumpHeld = seen;
      if (i % 7 === 0) pressed.push('attack');
      return aimedAt(p, t, down, pressed);
    }
    if (kind === 'aimed') {
      const t = nearest();
      if (!t) return scriptedInput([]);
      const go: Action[] = distXZ(p.pos, t.pos) > 1.9 ? ['forward'] : [];
      return i % 7 === 0 ? aimedAt(p, t, go, ['attack']) : aimedAt(p, t, go);
    }
    // deliberate
    const live = living();
    // every view cue is updated on every frame before any branch may return: first frame seen, cleared when it ends
    cues.update('riposte', !riposted && now - perfectAt <= DEPTH.riposteWindow - DT, now);
    for (const b of w.bandits()) {
      const v = b.view();
      const alive = b.alive();
      cues.update(`open:${b.id}`, alive && (v.anim === 'recover' || v.anim === 'hurt' || v.anim === 'stagger' || (v.anim === 'windup' && !v.telegraphCommitted) || v.anim === 'run' || v.anim === 'walk' || v.anim === 'idle'), now);
      cues.update(`committed:${b.id}`, alive && !!v.telegraphCommitted, now);
    }
    // the riposte: after a perfect dodge, the first swipe the roll's tail allows, at the nearest grunt in its lunge
    if (cues.ready('riposte', now) && now - rollAt >= MOVE.dodgeCancelFrom) {
      const r = nearest(live.filter((b) => distXZ(b.pos, p.pos) <= DEPTH.riposteRange));
      if (r) {
        cues.answer('riposte', now);
        riposted = true;
        lastAtk = i;
        doing = `riposte ${r.id}`;
        return aimedAt(p, r, [], ['attack']);
      }
    }
    const canRoll = p.motor.mode !== 'dodge' && i - lastRoll > Math.ceil(MOVE.dodgeCooldown / DT);
    const committedNear = live.filter((b) => b.view().anim === 'windup' && cues.ready(`committed:${b.id}`, now) && distXZ(b.pos, p.pos) < gruntRollReach());
    const danger = tells
      .filter((t) => {
        const e = live.find((x) => x.id === t.enemy);
        const left = t.dur - (now - t.t);
        return !!e && now - t.t >= t.react - 1e-9 && left > -DT && left <= LEAD * DT && distXZ(e.pos, p.pos) < gruntRollReach() && e.view().telegraph === 'slash';
      })
      .sort((a, b) => a.t + a.dur - (b.t + b.dur))[0];
    if (danger && canRoll) {
      const e = live.find((x) => x.id === danger.enemy)!;
      const away = Math.atan2(p.pos.x - e.pos.x, p.pos.z - e.pos.z);
      if (committedNear.length >= 2) {
        lastRoll = i;
        rollAt = now;
        doing = `roll away from ${e.id} at ${distXZ(e.pos, p.pos).toFixed(2)} m (${committedNear.length} committed)`;
        return alongYaw(p, away, e, ['forward'], ['dodge']);
      }
      const left = danger.dur - (now - danger.t);
      if (left <= ACROSS_LEAD * DT) {
        // across: the side with fewer grunts in it
        const side = (sgn: number) => {
          const y = away + (sgn * Math.PI) / 2;
          const dx = Math.sin(y);
          const dz = Math.cos(y);
          let crowd = 0;
          for (const b of live) {
            if (b === e) continue;
            const l = distXZ(b.pos, p.pos);
            if (l < 4 && l > 1e-6) crowd += ((b.pos.x - p.pos.x) * dx + (b.pos.z - p.pos.z) * dz) / l;
          }
          return crowd;
        };
        const sgn = side(1) <= side(-1) ? 1 : -1;
        lastRoll = i;
        rollAt = now;
        doing = `roll across ${e.id} at ${distXZ(e.pos, p.pos).toFixed(2)} m`;
        return alongYaw(p, away + (sgn * Math.PI) / 2, e, ['forward'], ['dodge']);
      }
      // the single swing is coming: hold, facing it, and roll at the last moment
      doing = `wait for ${e.id} at ${distXZ(e.pos, p.pos).toFixed(2)} m`;
      return aimedAt(p, e, []);
    }
    const open = live.filter((b) => cues.ready(`open:${b.id}`, now));
    const t = nearest(open) ?? nearest();
    if (!t) return scriptedInput([]);
    const d = distXZ(p.pos, t.pos);
    if (d > 2.0) {
      doing = `approach ${t.id}`;
      return aimedAt(p, t, ['forward']);
    }
    // a committed swing within reach that is not ours to interrupt: step back out of it instead of trading
    const committed = live.find((b) => cues.ready(`committed:${b.id}`, now) && distXZ(b.pos, p.pos) < gruntBackOffReach());
    // (a single committed grunt with a roll available is waited for and rolled across, above; this is the fallback)
    if (committed && !open.includes(committed) && !(canRoll && committedNear.length === 1 && committedNear[0] === committed)) {
      doing = `back off ${committed.id} at ${distXZ(committed.pos, p.pos).toFixed(2)} m`;
      return aimedAt(p, committed, ['back']);
    }
    if (i - lastAtk >= 9) {
      lastAtk = i;
      doing = `attack ${t.id}`;
      return aimedAt(p, t, [], ['attack']);
    }
    return aimedAt(p, t, []);
  };
  let t = 0;
  let approaching = !!ambush;
  for (let k = 0; k < Math.round(maxTime / DT) && p.alive() && living().length > 0; k++) {
    const pre = approaching ? ambush!.approach(w, p) : null;
    if (approaching && !pre) approaching = false;
    w.step(pre ?? policy());
    t += DT;
    onTick?.(doing, w, p);
    if (trace)
      for (const tl of tells) {
        const end = tl.t + tl.dur;
        if (end <= w.sim.time && end > w.sim.time - DT - 1e-9) {
          const g = w.sim.actors.find((a) => a.id === tl.enemy);
          if (g) tellEnd.set(tl.enemy, distXZ(g.pos, p.pos));
        }
      }
  }
  void isBandit;
  return { won: living().length === 0 && p.alive(), kills: w.bandits().filter((b) => !b.alive()).length, died: !p.alive(), t, pipsLost: pips, perfectDodges: perfects };
}
