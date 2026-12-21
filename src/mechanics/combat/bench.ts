// COMBAT DEPTH BENCHMARK (plan §10.3): scripted player bots against real enemies, so the player side (combat) and
// the enemy side (enemies, heavy) measure the same thing. Test-only helpers: nothing in the game imports this file.
//
// A fight: a squad of `size` enemies evenly on a ring of `radius` m around a centre, facing in; the player at the
// centre shifted by `offset` m along x; everyone alerted at once. It ends when the squad is dead (win), the player dies
// (loss) or `maxTime` runs out (loss). Factories are injected (player, enemy per spawn) so this module imports neither
// src/mechanics/player nor src/mechanics/enemies; a heavy or a mixed squad is just another `enemy` factory.
//
// BOTS see only what a player could see: character / projectile VIEWS, the player's own HUD and the event stream
// (telegraphs, hits, perfect dodges, their own swipes). They never read enemy internals. Each bot is a closure
// (it may remember what it saw) returning the step's InputState.
import type { AbilityId, AbilityView, CharacterView, EnemySpawn, GameEvents, HitInfo, InputState, Level, ProjectileView, SimContext } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { box3, Rng, yawOf } from '../../core/math';
import { Sim } from '../../core/sim';
import { terrainFromFn } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import type { EnemyActor, EnemyDeps } from '../shared/enemy';
import type { PlayerActor, PlayerOptions } from '../shared/player';
import { makeHit } from '../shared/damage';
import { chestOf } from '../shared/targeting';
import { finishable } from './reward';
import { ABILITY, COMBAT, KNOCKDOWN, MOVE, NINJA, PLAYER, REWARD, STROKES } from '../shared/tuning';
import { DEPTH, swipeTiming, type DepthConfig, type SwipeRhythm } from './depth';
import { createCombatKit } from './kit';

// ------------------------------------------------------------------------------------------------ world
export type PlayerFactory = (o: PlayerOptions) => PlayerActor;
export type EnemyMaker = (spawn: EnemySpawn, level: Level, deps: EnemyDeps) => EnemyActor;

export interface BenchEvent {
  type: keyof GameEvents;
  p: Record<string, unknown>;
  time: number;
}

/** Flat open ground, x / z −60…60 (no solids). */
export function flatArena(): Level {
  return {
    name: 'bench flat',
    bounds: box3(-60, -30, -60, 60, 60, 60),
    terrain: terrainFromFn(-60, -60, 1, 121, 121, () => 0),
    solids: [],
    zones: [],
    rivers: [],
    decor: [],
    spawns: { player: { x: 0, y: 0, z: 0 }, playerYaw: 0, enemies: [] },
    forts: [],
    checkpoints: [],
    backdrop: { paper: '#f2eee4', ink: '#151515', wash: '#5d7b9b', accent: '#f08a4b', sunDir: { x: 0, y: 1, z: 0 }, fog: 0, seed: 1 },
  };
}

// ------------------------------------------------------------------------------------------------ what a bot sees
export interface BotSense {
  /** Sim seconds. */
  t: number;
  /** The player's own view + HUD. */
  me: CharacterView;
  hp: number;
  ammo: number;
  /** Living enemies' views (anything not dead / assassinated). */
  enemies: CharacterView[];
  /** Live, flying enemy projectiles. */
  projectiles: ProjectileView[];
  /** Events emitted during the PREVIOUS step. */
  events: BenchEvent[];
  /** Horizontal distance from the player to `v`. */
  dist(v: { pos: Vec3 }): number;
  /** Input that turns the camera (and so the soft target / throw aim / move frame) toward `target`. */
  aim(target: Vec3, down?: string[], pressed?: string[], released?: string[]): InputState;
  /** Approximate chest of a character view (feet + 1 m). */
  chest(v: { pos: Vec3 }): Vec3;
  /** V3: the HUD's ability views (all three, ABILITY_ORDER). */
  abilities?: AbilityView[];
  /** The HUD's context prompt ('Assassinate'). */
  prompt?: string | null;
}
export type Bot = (s: BotSense) => InputState;
export type BotMaker = (rng: Rng) => Bot;

const DEAD = new Set(['dead', 'assassinated']);
/** Enemy animations that mean "it is attacking or about to": not a safe moment to swing into it. */
const THREAT = new Set(['windup', 'attack', 'leapStrike', 'portal', 'bowDraw', 'sweep', 'slam', 'thrust']);
/** Enemy animations that mean "it is open": recovering, reeling. */
const OPEN = new Set(['recover', 'hurt', 'stagger', 'knockdown']); // (a downed enemy is an opening: the slide cut's point)

// ------------------------------------------------------------------------------------------------ bots
const nearest = (s: BotSense): CharacterView | null => s.enemies.reduce<CharacterView | null>((b, e) => (!b || s.dist(e) < s.dist(b) ? e : b), null);
/** Walk toward the nearest enemy until 2.5 m, then stand (camera on it). */
const approach = (s: BotSense, near: CharacterView, pressed: string[] = []): InputState => (s.dist(near) > 2.5 ? s.aim(s.chest(near), ['forward'], pressed) : s.aim(s.chest(near), [], pressed));
const DIRS = ['forward', 'back', 'left', 'right'] as const;

/** SPAM: attack every 7 frames whenever an enemy is within 3.5 m; walks at the nearest; never dodges, never throws. */
/** SPRINT, THEN MASH: sprint in, open with the sprint attack, then SPAM (the link out of a sprint slash must not make
 *  mashing better). */
export const sprintMashBot: BotMaker = (rng) => approachOpener('sprint', spamBot)(rng);

export const spamBot: BotMaker = () => {
  let lastPress = -Infinity;
  return (s) => {
    const near = nearest(s);
    if (!near) return emptyInput();
    const press = s.dist(near) <= 3.5 && s.t - lastPress >= 7 * FIXED_DT - 1e-9;
    if (press) lastPress = s.t;
    return approach(s, near, press ? ['attack'] : []);
  };
};

/** FIXED-LOOK (§11.10a): the camera never turns (it keeps its first heading), the stick never moves, attack every
 *  7 frames whenever anything is within 3.5 m — it should only hit what walks into its crosshair. */
export const fixedLookBot: BotMaker = () => {
  let lastPress = -Infinity;
  let yaw: number | null = null;
  return (s) => {
    const near = nearest(s);
    const i = emptyInput();
    yaw ??= near ? Math.atan2(near.pos.x - s.me.pos.x, near.pos.z - s.me.pos.z) : 0;
    i.cameraYaw = yaw;
    const fwd = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
    i.aimDir = fwd;
    i.cameraPos = { x: s.me.pos.x - fwd.x * 3, y: s.me.pos.y + 1.8, z: s.me.pos.z - fwd.z * 3 };
    if (near && s.dist(near) <= 3.5 && s.t - lastPress >= 7 * FIXED_DT - 1e-9) {
      lastPress = s.t;
      i.pressed.attack = true;
      i.down.attack = true;
    }
    return i;
  };
};

/** PANIC: SPAM, plus a dodge roll in a random direction 0.25 s after it takes a hit. */
export const panicBot: BotMaker = (rng) => {
  const spam = spamBot(rng);
  let rollAt = -1;
  return (s) => {
    if (s.events.some((e) => e.type === 'playerDamaged')) rollAt = s.t + 0.25;
    const base = spam(s);
    if (rollAt >= 0 && s.t >= rollAt) {
      rollAt = -1;
      const near = nearest(s);
      const dir = DIRS[Math.floor(rng.next() * 4)];
      return near ? s.aim(s.chest(near), [dir], ['dodge']) : scriptedInput([dir], ['dodge']);
    }
    return base;
  };
};

/**
 * Timed-swipe knowledge a player can see: the blade's active frames end `startup + active` after the swipe starts; a
 * rhythm window (when the combat module has one) opens `start`…`end` after that. Set by the depth bench per variant.
 */
export interface RhythmHint {
  /**
   * Seconds after a swipe's start (its `swipe` event: comboIndex, rhythm) at which the next press lands in the middle of
   * the timed window, or null: no window — chain as soon as it is open.
   */
  pressAfter: (swipe: { comboIndex: number; rhythm?: SwipeRhythm }) => number | null;
  /** Riposte window after a perfect dodge (s), or 0: none. */
  riposte: number;
}
export const NO_RHYTHM: RhythmHint = { pressAfter: () => null, riposte: 0 };
/** What a player learns from the depth rules on (the blade's timing is visible; the window glints). */
export function hintFor(cfg: DepthConfig = DEPTH): RhythmHint {
  return {
    pressAfter: (sw) => {
      if (!cfg.rhythm || sw.comboIndex >= 2) return null;
      const t = swipeTiming(COMBAT.swipes[sw.comboIndex], sw.rhythm ?? 'normal', cfg);
      return t.startup + t.active + (cfg.timedWindowStart + cfg.timedWindowEnd) / 2;
    },
    riposte: cfg.riposte ? cfg.riposteWindow : 0,
  };
}

/**
 * DECENT: reacts 0.25 s after a close (≤ 3.2 m) telegraph STARTS and misses 20 % of those dodges (the enemies'
 * "decent" policy); swings at exposed enemies within 3 m (every 0.12 s while chaining); with a rhythm window it presses
 * the next swipe inside it with ± 60 ms jitter.
 */
export const decentBot =
  (hint: RhythmHint = NO_RHYTHM): BotMaker =>
  (rng) => {
    const prev = new Map<number, string>();
    const planned: number[] = [];
    let swingAt = -Infinity;
    let lastSwipe: { t: number; idx: number; rhythm?: SwipeRhythm } | null = null;
    let timedAt = -1;
    return (s) => {
      for (const e of s.events) if (e.type === 'swipe' && e.p.ownerId === s.me.id) lastSwipe = { t: e.time, idx: e.p.comboIndex as number, rhythm: e.p.rhythm as SwipeRhythm | undefined };
      for (const n of s.enemies) {
        // (plan §11.17: a tell — 0.25 ± 0.04 s, 20 % missed; the 0–3 frames come from the fight's seeded reaction delay)
        if (n.anim === 'windup' && prev.get(n.id) !== 'windup' && s.dist(n) < 3.2 && rng.next() >= 0.2) planned.push(s.t + 0.25 + (rng.next() * 2 - 1) * 0.04);
        prev.set(n.id, n.anim);
      }
      const near = nearest(s);
      if (!near) return emptyInput();
      const due = planned.findIndex((pt) => pt <= s.t + 1e-9);
      if (due >= 0) {
        planned.splice(due, 1);
        return s.aim(s.chest(near), ['forward'], ['dodge']);
      }
      const prey = s.enemies.filter((n) => !THREAT.has(n.anim) && s.dist(n) < 3).sort((a, b) => s.dist(a) - s.dist(b))[0];
      if (prey) {
        // in a combo with a rhythm window: wait for it (± 60 ms)
        if (lastSwipe && lastSwipe.idx < 2) {
          const after = hint.pressAfter({ comboIndex: lastSwipe.idx, rhythm: lastSwipe.rhythm });
          if (after !== null) {
            if (timedAt < lastSwipe.t) timedAt = lastSwipe.t + after + (rng.next() * 2 - 1) * 0.06;
            if (s.t < timedAt - 1e-9 && s.t - lastSwipe.t < after + 0.3) return s.aim(s.chest(prey));
          }
        }
        if (s.t - swingAt > 0.12) {
          swingAt = s.t;
          return s.aim(s.chest(prey), [], ['attack']);
        }
      }
      return approach(s, near);
    };
  };

/**
 * SKILLED: dodges every telegraphed strike within 3.2 m near its end (wind-up progress > 0.86, the enemies' "good"
 * policy), and every enemy projectile about to reach it; swings only into an open enemy (recover / hurt / stagger) or
 * right after its own dodge; presses combo steps in the rhythm window; ripostes after a perfect dodge; charge-spins when
 * ≥ 2 enemies are within reach and none is winding up.
 */
/**
 * When the SKILLED bot rolls through a blade's slash: the press leads the hit by the MIDDLE of the window in which the
 * roll's i-frames cover it even with up to REACT_MAX frames of reaction delay — from the tuning (the dodge's i-frame
 * window, the blade's slash telegraph), not a frame-tight 0.86 (which fails with 2–3 frames of delay).
 */
const REACT_MAX = 3;
const DODGE_LEAD = (MOVE.dodgeIFrameStart + REACT_MAX * FIXED_DT + MOVE.dodgeIFrameEnd) / 2;
const DODGE_AT = Math.max(0.5, 1 - DODGE_LEAD / NINJA.slashTelegraph);

export const skilledBot =
  (hint: RhythmHint = NO_RHYTHM): BotMaker =>
  () => {
    const handled = new Set<string>();
    let dodgedAt = -Infinity;
    let perfectAt = -Infinity;
    let swingAt = -Infinity;
    let lastSwipe: { t: number; idx: number; rhythm?: SwipeRhythm } | null = null;
    let charging = false;
    let chargeAt = 0;
    return (s) => {
      for (const e of s.events) {
        if (e.type === 'swipe' && e.p.ownerId === s.me.id) lastSwipe = { t: e.time, idx: e.p.comboIndex as number, rhythm: e.p.rhythm as SwipeRhythm | undefined };
        if (e.type === 'perfectDodge') perfectAt = e.time;
      }
      const near = nearest(s);
      if (!near) return charging ? ((charging = false), scriptedInput([], [], ['attack'])) : emptyInput();
      // 1. a telegraph about to land, or a projectile about to arrive → roll (toward the threat's side: forward/aside)
      const threat = s.enemies.find((n) => n.anim === 'windup' && n.animProgress > DODGE_AT && s.dist(n) < 3.2 && !handled.has(`${n.id}:${Math.floor(s.t)}`));
      const incoming = s.projectiles.find((p) => {
        const c = s.chest(s.me);
        const d = { x: c.x - p.pos.x, y: c.y - p.pos.y, z: c.z - p.pos.z };
        const sp = Math.hypot(p.vel.x, p.vel.y, p.vel.z) || 1;
        const along = (d.x * p.vel.x + d.y * p.vel.y + d.z * p.vel.z) / sp;
        if (along <= 0 || along / sp > 0.2) return false;
        const lat = Math.hypot(d.x - (p.vel.x / sp) * along, d.y - (p.vel.y / sp) * along, d.z - (p.vel.z / sp) * along);
        return lat < 0.7;
      });
      if (threat || incoming) {
        if (threat) handled.add(`${threat.id}:${Math.floor(s.t)}`);
        dodgedAt = s.t;
        charging = false;
        return s.aim(s.chest(threat ?? near), [incoming && !threat ? 'left' : 'forward'], ['dodge'], ['attack']);
      }
      // 2. charging: release when ≥ 2 are within reach or a wind-up starts nearby
      const inSpin = s.enemies.filter((n) => s.dist(n) < 3.2).length;
      if (charging) {
        const danger = s.enemies.some((n) => n.anim === 'windup' && s.dist(n) < 3.2 && n.animProgress > 0.5);
        if (danger || s.t - chargeAt >= COMBAT.chargeFull || inSpin < 2) {
          charging = false;
          return s.aim(s.chest(near), [], [], ['attack']);
        }
        return s.aim(s.chest(near), ['attack']);
      }
      // 3. a riposte after a perfect dodge
      if (hint.riposte > 0 && s.t - perfectAt < hint.riposte - 0.05 && s.t - swingAt > 0.12) {
        perfectAt = -Infinity;
        swingAt = s.t;
        return s.aim(s.chest(near), [], ['attack']);
      }
      // 4. offence into openings
      const open = s.enemies.filter((n) => s.dist(n) < 3 && (OPEN.has(n.anim) || (s.t - dodgedAt < 0.5 && !THREAT.has(n.anim)))).sort((a, b) => s.dist(a) - s.dist(b))[0];
      const calm = !s.enemies.some((n) => n.anim === 'windup' && s.dist(n) < 3.5);
      if (!open && calm && inSpin >= 2 && s.t - swingAt > 0.5) {
        charging = true;
        chargeAt = s.t;
        return s.aim(s.chest(near), ['attack'], ['attack']);
      }
      if (open) {
        if (lastSwipe && lastSwipe.idx < 2) {
          const after = hint.pressAfter({ comboIndex: lastSwipe.idx, rhythm: lastSwipe.rhythm });
          if (after !== null && s.t - lastSwipe.t < after - 1e-9) return s.aim(s.chest(open));
        }
        if (s.t - swingAt > 0.12) {
          swingAt = s.t;
          return s.aim(s.chest(open), [], ['attack']);
        }
        return s.aim(s.chest(open));
      }
      return approach(s, near);
    };
  };

/**
 * FROM ABOVE: the opener for a fight that starts on a pillar above the squad — hop off toward the nearest enemy and
 * press attack once falling (the drop attack), then play `inner`.
 */
export const fromAbove =
  (inner: BotMaker): BotMaker =>
  (rng) => {
    const bot = inner(rng);
    let phase: 'hop' | 'fall' | 'done' = 'hop';
    return (s) => {
      const near = nearest(s);
      if (phase === 'done' || !near) return bot(s);
      if (phase === 'hop') {
        phase = 'fall';
        return s.aim(s.chest(near), ['forward', 'jump'], ['jump']);
      }
      if (s.me.vel.y < 0) {
        phase = 'done';
        return s.aim(s.chest(near), [], ['attack']);
      }
      return s.aim(s.chest(near), ['forward', 'jump']);
    };
  };

/**
 * DIVE LOOP (the reviewer's exploit): jump at the nearest enemy (a DOUBLE jump at the apex when `double`), press sneak +
 * attack as soon as it falls (the old "down + attack" dive), land and repeat; between hops it mashes like SPAM. Under
 * the D1 rule a jump from the same ground never dives, so this collapses into air swipes.
 */
export const diveLoopBot =
  (double: boolean): BotMaker =>
  (rng) => {
    const spam = spamBot(rng);
    let phase: 'ground' | 'rise' | 'fall' = 'ground';
    let doubled = false;
    let lastHop = -Infinity;
    return (s) => {
      const near = nearest(s);
      if (!near) return emptyInput();
      const v = s.me.vel.y;
      if (phase === 'ground') {
        if (s.me.grounded && s.dist(near) <= 4 && s.t - lastHop >= 0.4) {
          phase = 'rise';
          doubled = false;
          lastHop = s.t;
          return s.aim(s.chest(near), ['forward', 'jump'], ['jump']);
        }
        return spam(s);
      }
      if (phase === 'rise') {
        if (double && !doubled && v < 1) {
          doubled = true;
          return s.aim(s.chest(near), ['forward', 'jump'], ['jump']);
        }
        if (v < 0 && (!double || doubled)) {
          phase = 'fall';
          return s.aim(s.chest(near), ['sneak'], ['attack']);
        }
        return s.aim(s.chest(near), ['forward', 'jump']);
      }
      if (s.me.grounded) phase = 'ground';
      return s.aim(s.chest(near), ['sneak']);
    };
  };

/** KITE: backs away from the nearest enemy and throws shurikens whenever it has ammo (for the ammo variant). */
export const kiteBot: BotMaker = () => {
  let next = 0;
  return (s) => {
    const near = nearest(s);
    if (!near) return emptyInput();
    const fire = s.t >= next && s.ammo > 0;
    if (fire) next = s.t + COMBAT.throwCooldown + 0.02;
    return s.aim(s.chest(near), s.dist(near) < 9 ? ['back'] : [], fire ? ['throw'] : []);
  };
};

/**
 * THROW THEN SWORD (deliberate play with the auto-target): open with up to three throws on cooldown while the nearest
 * enemy is still more than 2.5 m away (the squads start 3 – 5 m out), then play `inner`.
 */
export const throwThenSword =
  (inner: BotMaker): BotMaker =>
  (rng) => {
    const bot = inner(rng);
    let next = 0;
    let opened = false;
    let thrown = 0;
    return (s) => {
      const near = nearest(s);
      if (!near) return emptyInput();
      if (!opened && s.ammo > 0 && thrown < 3 && s.dist(near) > 2.5) {
        const fire = s.t >= next;
        if (fire) {
          next = s.t + COMBAT.throwCooldown + 0.02;
          thrown++;
        }
        return s.aim(s.chest(near), [], fire ? ['throw'] : []);
      }
      opened = true;
      return bot(s);
    };
  };

/**
 * SPRINT-ATTACK LOOP (C3 fairness): back off to ≥ 8 m, sprint at the nearest enemy, sprint-attack from ≤ 4.5 m, wait
 * out the recovery, repeat. Never dodges.
 */
export const sprintLoopBot: BotMaker = () => {
  let phase: 'back' | 'run' | 'rec' = 'back';
  let until = 0;
  let runFrom = 0;
  return (s) => {
    const near = nearest(s);
    if (!near) return emptyInput();
    const d = s.dist(near);
    if (phase === 'back') {
      if (d >= 8 || s.t >= until + 1.5) {
        phase = 'run';
        runFrom = s.t;
      }
      return s.aim(s.chest(near), ['back']);
    }
    if (phase === 'run') {
      if (d <= 4.5 && s.t - runFrom >= COMBAT.sprintAttack.minSprint + 0.1) {
        phase = 'rec';
        until = s.t + COMBAT.sprintAttack.startup + COMBAT.sprintAttack.active + COMBAT.sprintAttack.recovery + 0.15;
        return s.aim(s.chest(near), ['forward', 'sprint'], ['attack']);
      }
      if (s.t - runFrom > 3) phase = 'back';
      return s.aim(s.chest(near), ['forward', 'sprint']);
    }
    if (s.t >= until) {
      phase = 'back';
      until = s.t;
    }
    return s.aim(s.chest(near));
  };
};

/**
 * SLIDE-CUT LOOP (C3 fairness): back off to ≥ 9 m, sprint at the nearest, slide from ≤ 6 m, cut its legs, then mash
 * swipes for 1 s on the (hopefully) downed blade, repeat. Never dodges.
 */
export const slideLoopBot: BotMaker = () => {
  let phase: 'back' | 'run' | 'slide' | 'mash' = 'back';
  let t0 = 0;
  let lastPress = -Infinity;
  return (s) => {
    const near = nearest(s);
    if (!near) return emptyInput();
    const d = s.dist(near);
    if (phase === 'back') {
      if (d >= 9 || s.t - t0 >= 1.8) {
        phase = 'run';
        t0 = s.t;
      }
      return s.aim(s.chest(near), ['back']);
    }
    if (phase === 'run') {
      if (d <= 6 && s.t - t0 >= 0.6) {
        phase = 'slide';
        t0 = s.t;
        return s.aim(s.chest(near), ['forward', 'sprint', 'sneak'], ['sneak']);
      }
      if (s.t - t0 > 3) {
        phase = 'back';
        t0 = s.t;
      }
      return s.aim(s.chest(near), ['forward', 'sprint']);
    }
    if (phase === 'slide') {
      if (s.t - t0 >= COMBAT.slideAttack.minSlideTime + 0.03) {
        phase = 'mash';
        t0 = s.t;
        return s.aim(s.chest(near), ['forward', 'sneak'], ['attack']);
      }
      return s.aim(s.chest(near), ['forward', 'sneak']);
    }
    if (s.t - t0 >= 1.0 + COMBAT.slideAttack.recovery) {
      phase = 'back';
      t0 = s.t;
      return s.aim(s.chest(near));
    }
    const press = d <= 3.5 && s.t - lastPress >= 7 * FIXED_DT - 1e-9;
    if (press) lastPress = s.t;
    return approach(s, near, press ? ['attack'] : []);
  };
};

/** An opener for `inner`: back off to ≥ `gap` m once, then a sprint attack ('sprint') or a slide cut ('slide'). */
/**
 * THE OPENERS, measured fairly (`FightOpts.approach`): run at the nearest enemy and open with the move at its natural
 * distance — 'run' sprints in and hands over at 4 m (the baseline), 'sprint' sprint-attacks at ≤ 4.5 m after
 * minSprint, 'slide' slides at ≤ 6 m and cuts after minSlideTime — then `inner` fights on. With `followUp` the sprint
 * opener presses light two as the timed window opens (the link a hit earns), else it hands over after 0.8 s.
 */
export const approachOpener =
  (move: 'run' | 'sprint' | 'slide', inner: BotMaker, followUp = false): BotMaker =>
  (rng) => {
    const bot = inner(rng);
    let done = false;
    let follow = 0;
    let runFrom = -1;
    let slideAt = -1;
    return (s) => {
      if (done) return bot(s);
      const near = nearest(s);
      if (!near) return bot(s);
      if (runFrom < 0) runFrom = s.t;
      const d = s.dist(near);
      if (s.t - runFrom > 5) done = true;
      if (move === 'run') {
        if (d <= 4) done = true;
        return done ? bot(s) : s.aim(s.chest(near), ['forward', 'sprint']);
      }
      if (move === 'sprint') {
        if (follow) {
          if (s.events.some((e) => e.type === 'swipeWindow')) {
            done = true;
            return s.aim(s.chest(near), ['forward'], ['attack']);
          }
          if (s.t - follow > 0.8) done = true;
          return s.aim(s.chest(near), ['forward']);
        }
        if (s.events.some((e) => e.type === 'swipe' && (e.p as { kind?: string }).kind === 'sprint')) {
          if (!followUp) {
            done = true;
            return bot(s);
          }
          follow = s.t;
          return s.aim(s.chest(near), ['forward']);
        }
        if (d <= 4.5 && s.t - runFrom >= COMBAT.sprintAttack.minSprint + 0.1) return s.aim(s.chest(near), ['forward', 'sprint'], ['attack']);
        return s.aim(s.chest(near), ['forward', 'sprint']);
      }
      if (s.events.some((e) => e.type === 'swipe' && (e.p as { kind?: string }).kind === 'slide')) {
        done = true;
        return bot(s);
      }
      if (slideAt >= 0) {
        if (s.t - slideAt >= COMBAT.slideAttack.minSlideTime + 0.03) return s.aim(s.chest(near), ['forward', 'sneak'], ['attack']);
        if (s.t - slideAt > 1.2) done = true;
        return s.aim(s.chest(near), ['forward', 'sneak']);
      }
      if (d <= 6 && s.t - runFrom >= 0.6) {
        slideAt = s.t;
        return s.aim(s.chest(near), ['forward', 'sprint', 'sneak'], ['sneak']);
      }
      return s.aim(s.chest(near), ['forward', 'sprint']);
    };
  };

/**
 * SLIDE → LIGHT TWO → SLIDE (the knockdown-lock probe): back off 1 s, sprint in, slide at ≤ 6 m, cut, press light two
 * as its window opens (the link), repeat — never dodges. With KNOCKDOWN.immunity a blade cannot be kept down.
 */
export const slideLinkLoopBot: BotMaker = () => {
  let phase: 'back' | 'run' | 'slide' | 'link' = 'back';
  let t0 = -1;
  return (s) => {
    const near = nearest(s);
    if (!near) return emptyInput();
    if (t0 < 0) t0 = s.t;
    const d = s.dist(near);
    if (phase === 'back') {
      if (s.t - t0 >= 1.0 && d >= 5) {
        phase = 'run';
        t0 = s.t;
      }
      if (s.t - t0 > 2.5) {
        phase = 'run';
        t0 = s.t;
      }
      return s.aim(s.chest(near), ['back', 'sprint']);
    }
    if (phase === 'run') {
      if (d <= 6 && s.t - t0 >= 0.6) {
        phase = 'slide';
        t0 = s.t;
        return s.aim(s.chest(near), ['forward', 'sprint', 'sneak'], ['sneak']);
      }
      if (s.t - t0 > 3) {
        phase = 'back';
        t0 = s.t;
      }
      return s.aim(s.chest(near), ['forward', 'sprint']);
    }
    if (phase === 'slide') {
      if (s.events.some((e) => e.type === 'swipe' && (e.p as { kind?: string }).kind === 'slide')) {
        phase = 'link';
        t0 = s.t;
        return s.aim(s.chest(near));
      }
      if (s.t - t0 > 1.0) {
        phase = 'back';
        t0 = s.t;
      }
      if (s.t - t0 >= COMBAT.slideAttack.minSlideTime + 0.03) return s.aim(s.chest(near), ['forward', 'sneak'], ['attack']);
      return s.aim(s.chest(near), ['forward', 'sneak']);
    }
    // link: light two as the window opens; then back off again
    if (s.events.some((e) => e.type === 'swipeWindow') || s.t - t0 > 0.9) {
      phase = 'back';
      t0 = s.t;
      return s.aim(s.chest(near), [], ['attack']);
    }
    return s.aim(s.chest(near));
  };
};

export const withOpener =
  (move: 'sprint' | 'slide', inner: BotMaker): BotMaker =>
  (rng) => {
    const bot = inner(rng);
    const opener = move === 'sprint' ? sprintLoopBot(rng) : slideLoopBot(rng);
    let done = false;
    let started = -1;
    return (s) => {
      if (done) return bot(s);
      if (started < 0) started = s.t;
      const i = opener(s);
      // the opener's first strike has happened (and a beat after it): hand over
      if (s.events.some((e) => e.type === 'swipe' && (e.p as { kind?: string }).kind === move) || s.t - started > 4) done = true;
      return i;
    };
  };

/**
 * A KNOCKDOWN stand-in around any enemy (until the enemies module implements shared KNOCKDOWN): a surviving 'legSweep'
 * hit puts it down for KNOCKDOWN.down + getUp — it does not update (no AI, no attacks), reads 'knockdown', takes
 * damage normally, the down time is never extended — then KNOCKDOWN.immunity of only-flinch. Bench only.
 */
export const withKnockdown =
  (make: EnemyMaker): EnemyMaker =>
  (spawn, level, deps) => {
    // (methods patched on the INSTANCE — never a Proxy: the sim and the enemy's own code compare actor identity)
    const inner = make(spawn, level, deps);
    let downT = 0;
    let immuneT = 0;
    const update = inner.update.bind(inner);
    const recv = inner.receiveHit.bind(inner);
    const view = inner.view.bind(inner);
    inner.update = (ctx: SimContext) => {
      if (downT > 0 && inner.alive()) {
        downT -= ctx.dt;
        if (downT <= 0) immuneT = KNOCKDOWN.immunity;
        return;
      }
      immuneT = Math.max(0, immuneT - ctx.dt);
      update(ctx);
    };
    inner.receiveHit = (hit: HitInfo, ctx: SimContext) => {
      const r = recv(hit, ctx);
      if (r.applied && !r.killed && (hit.kind as string) === 'legSweep' && downT <= 0 && immuneT <= 0) downT = KNOCKDOWN.down + KNOCKDOWN.getUp;
      return r;
    };
    inner.view = () => (downT > 0 && inner.alive() ? { ...view(), anim: 'knockdown' as CharacterView['anim'], telegraph: undefined } : view());
    return inner;
  };

/** HEAVY-MASH (V1 fairness): the heavy button every 7 frames within 3.5 m of the nearest; walks at it; never dodges. */
export const heavyMashBot: BotMaker = () => {
  let lastPress = -Infinity;
  return (s) => {
    const near = nearest(s);
    if (!near) return emptyInput();
    const press = s.dist(near) <= 3.5 && s.t - lastPress >= 7 * FIXED_DT - 1e-9;
    if (press) lastPress = s.t;
    return approach(s, near, press ? ['heavy'] : []);
  };
};
/** MIXED-MASH: alternating light / heavy presses every 7 frames within 3.5 m; never dodges. */
export const mixedMashBot: BotMaker = () => {
  let lastPress = -Infinity;
  let heavy = false;
  return (s) => {
    const near = nearest(s);
    if (!near) return emptyInput();
    const press = s.dist(near) <= 3.5 && s.t - lastPress >= 7 * FIXED_DT - 1e-9;
    if (press) {
      lastPress = s.t;
      heavy = !heavy;
    }
    return approach(s, near, press ? [heavy ? 'heavy' : 'attack'] : []);
  };
};
/**
 * SKILLED + STROKES: `inner` (SKILLED), plus the heavy button where it pays — a heavy into a blade's COMMITTED wind-up
 * (CharacterView.telegraphCommitted) within reach, a launcher (heavy on the third press of a combo) on an ISOLATED light
 * enemy, and heavies instead of lights against armour (a heavy samurai).
 */
export const withStrokes =
  (inner: BotMaker): BotMaker =>
  (rng) => {
    const bot = inner(rng);
    let lastHeavy = -Infinity;
    let lastIdx = -1;
    let lastSwipeAt = -Infinity;
    return (s) => {
      for (const e of s.events) {
        const p = e.p as { ownerId?: number; comboIndex?: number; style?: string };
        if (e.type === 'swipe' && p.ownerId === s.me.id) {
          lastIdx = p.style ? -1 : (p.comboIndex ?? -1);
          lastSwipeAt = s.t;
        }
      }
      const i = bot(s);
      const near = nearest(s);
      if (!near) return i;
      const d = s.dist(near);
      const pr = i.pressed as Record<string, boolean>;
      const armoured = near.ninjaClass === 'heavy' || near.kind === 'shogun';
      const isolated = !s.enemies.some((o) => o !== near && Math.hypot(o.pos.x - near.pos.x, o.pos.z - near.pos.z) < 5);
      if (near.telegraphCommitted && d <= 3.2 && s.t - lastHeavy > 0.8) {
        pr.attack = false;
        pr.heavy = true;
        lastHeavy = s.t;
      } else if (pr.attack && armoured) {
        pr.attack = false;
        pr.heavy = true;
        lastHeavy = s.t;
      } else if (pr.attack && lastIdx === 1 && s.t - lastSwipeAt < 0.6 && isolated) {
        pr.attack = false;
        pr.heavy = true;
        lastHeavy = s.t;
      }
      return i;
    };
  };

/**
 * HEAVY PLAY vs armour (V2 bench, the lead's policy): `inner` (SKILLED), but against an armoured target the heavy
 * button only where it pays — as the counter-heavy right after a perfect dodge, and into the target's recovery /
 * stagger (L, L, H when its third press would land in an opening); everything else stays light.
 */
export const withHeavyPlay =
  (inner: BotMaker): BotMaker =>
  (rng) => {
    const bot = inner(rng);
    let perfectAt = -Infinity;
    let lastIdx = -1;
    let lastSwipeAt = -Infinity;
    return (s) => {
      for (const e of s.events) {
        const p = e.p as { id?: number; ownerId?: number; comboIndex?: number; style?: string };
        if (e.type === 'perfectDodge' && p.id === s.me.id) perfectAt = s.t;
        if (e.type === 'swipe' && p.ownerId === s.me.id) {
          lastIdx = p.style ? -1 : (p.comboIndex ?? -1);
          lastSwipeAt = s.t;
        }
      }
      const i = bot(s);
      const near = nearest(s);
      if (!near) return i;
      const pr = i.pressed as Record<string, boolean>;
      const armoured = near.ninjaClass === 'heavy' || near.kind === 'shogun';
      if (!armoured || !pr.attack) return i;
      const open = OPEN.has(near.anim as string);
      const counter = s.t - perfectAt < STROKES.heavy.counterStartup + 0.5;
      const third = lastIdx === 1 && s.t - lastSwipeAt < 0.6;
      if (counter || (open && (third || lastIdx < 0))) {
        pr.attack = false;
        pr.heavy = true;
      }
      return i;
    };
  };

const abReady = (s: BotSense, id: AbilityId): AbilityView | null => {
  const v = s.abilities?.find((a) => a.id === id);
  if (!v || !v.unlocked) return null;
  if (id === 'berserk') return v.cooldown <= 1e-6 && !(v.active && v.active > 0) ? v : null;
  if (id === 'fire') return (v.charges ?? 0) >= 1 ? v : null;
  return (v.charges ?? 0) >= 0.5 ? v : null;
};
const press = (i: InputState, a: string): InputState => {
  (i.pressed as Record<string, boolean>)[a] = true;
  (i.down as Record<string, boolean>)[a] = true;
  return i;
};

/** ABILITY-MASH: `inner`, and every ability pressed the moment it is ready (Phase standing still when it can). */
export const withAbilityMash =
  (inner: BotMaker): BotMaker =>
  (rng) => {
    const bot = inner(rng);
    let lastFire = -Infinity;
    return (s) => {
      const i = bot(s);
      if (!nearest(s)) return i;
      if (abReady(s, 'berserk')) press(i, 'ability1');
      if (abReady(s, 'fire') && s.t - lastFire > 0.55) {
        press(i, 'ability2');
        lastFire = s.t;
      }
      if ((abReady(s, 'phase')?.charges ?? 0) >= 1) press(i, 'ability3');
      return i;
    };
  };

/** BERSERK-MASH: press X whenever it is ready, mash (SPAM) in between. */
export const berserkMashBot: BotMaker = (rng) => {
  const spam = spamBot(rng);
  return (s) => {
    const i = spam(s);
    if (abReady(s, 'berserk') && nearest(s) && s.dist(nearest(s)!) < 5) press(i, 'ability1');
    return i;
  };
};

// ---------------------------------------------------------------------------------------------- A9 kit bots
const FIRE_LV = ABILITY.fire.levelTimes;
/** Is Berserk running (the HUD's `active`)? (abReady is null while it runs: it reads "ready to press".) */
const berserking = (s: BotSense): boolean => !!s.abilities?.find((a) => a.id === 'berserk')?.active;
/** (diagnostics) Fire holds started and released by the A9 bots in this process. */
export const holdStats = { started: 0, released: 0 };
/** A9 FIRE-HOLD MASHER: SPAM, and with 3 Fire charges and a PACK (≥ 2 enemies within 4 m of the nearest) it holds R to
 *  level 3 (until the hold passes levelTimes[1]) and releases into it; Berserk when ready. */
export const fireHoldMashBot: BotMaker = (rng) => {
  const spam = spamBot(rng);
  let holdFrom = -Infinity;
  return (s) => {
    const near = nearest(s);
    if (!near) return spam(s);
    const fire = abReady(s, 'fire');
    if (holdFrom > -Infinity) {
      const rate = berserking(s) ? ABILITY.berserk.attackRate : 1;
      if ((s.t - holdFrom) * rate < FIRE_LV[1] + 0.05) return s.aim(s.chest(near), ['ability2']);
      holdFrom = -Infinity;
      holdStats.released++;
      return s.aim(s.chest(near)); // release
    }
    const i = spam(s);
    if (abReady(s, 'berserk') && s.dist(near) < 5) press(i, 'ability1');
    const pack = s.enemies.filter((n) => Math.hypot(n.pos.x - near.pos.x, n.pos.z - near.pos.z) < 4).length >= 2;
    if (fire && (fire.charges ?? 0) >= 3 && pack) {
      holdFrom = s.t;
      holdStats.started++;
      return s.aim(s.chest(near), ['ability2'], ['ability2']);
    }
    return i;
  };
};
/** A9: X, then spam E (a throw every step) on top of SPAM — throws at ×2 in Berserk. */
export const berserkThrowSpamBot: BotMaker = (rng) => {
  const spam = spamBot(rng);
  return (s) => {
    const i = spam(s);
    const near = nearest(s);
    if (!near) return i;
    if (abReady(s, 'berserk') && s.dist(near) < 8) press(i, 'ability1');
    press(i, 'throw');
    return i;
  };
};
/** A9: X, then spam R taps (three in ~0.75 s in Berserk) on top of SPAM; a level-3 hold if 3 charges are back. */
export const berserkFireSpamBot: BotMaker = (rng) => {
  const spam = spamBot(rng);
  const hold = fireHoldMashBot(rng);
  return (s) => {
    const near = nearest(s);
    if (!near) return spam(s);
    const fire = abReady(s, 'fire');
    if ((fire?.charges ?? 0) >= 3 && !berserking(s)) return hold(s);
    const i = spam(s);
    if (abReady(s, 'berserk') && s.dist(near) < 8) press(i, 'ability1');
    if (fire && s.t * 60 % 2 < 1) press(i, 'ability2'); // a tap on alternate steps (released on the next)
    return i;
  };
};
/** A9 STEP-SPAM: SPAM with a free Phase step sideways on every visible tell and whenever the lockout allows. */
export const stepSpamBot: BotMaker = (rng) => {
  const spam = spamBot(rng);
  let lastStep = -Infinity;
  return (s) => {
    const i = spam(s);
    const near = nearest(s);
    if (!near) return i;
    const tell = s.enemies.some((n) => n.anim === 'windup' && s.dist(n) < 4);
    if (s.t - lastStep >= ABILITY.phase.stepLockout && (tell || rng.next() < 0.5)) {
      lastStep = s.t;
      (i.down as Record<string, boolean>).left = true;
      i.move = { x: -1, y: 0 };
      press(i, 'ability3');
    }
    return i;
  };
};

// ---------------------------------------------------------------------------------------------- A10 reward bots
/** A10 MASHER: the attack button every 4 frames whenever an enemy is within 3.5 m (a finisher whenever the prompt
 *  shows: the button IS the finisher there). */
export const mash4Bot: BotMaker = () => {
  let lastPress = -Infinity;
  return (s) => {
    const near = nearest(s);
    if (!near) return emptyInput();
    const press = s.dist(near) <= 3.5 && s.t - lastPress >= 4 * FIXED_DT - 1e-9;
    if (press) lastPress = s.t;
    return approach(s, near, press ? ['attack'] : []);
  };
};
/** A10 FINISHER FISHER: fights only to create and take finishers — the heavy to break an enemy, the button on the
 *  'Finish' prompt at once; otherwise keeps 3 m off and dodges tells (decent timing). */
export const finisherFisherBot: BotMaker = (rng) => withLaunchFinish(decentNoSwing(rng), (s, near) => s.dist(near) < 2.2 && !THREAT.has(near.anim))(rng);
/** (the fisher's base: decent's dodging and approach, never a swing of its own) */
const decentNoSwing = (rng: Rng): BotMaker => {
  const decent = decentBot(NO_RHYTHM)(rng);
  return () => (s) => {
    const i = decent(s);
    (i.pressed as Record<string, boolean>).attack = false;
    return i;
  };
};
/**
 * A10: wrap a bot with THE LAUNCHER → FINISHER play: when `start(s, near)` holds it opens with light, light, heavy (the
 * launcher: the window the bot itself opened is anticipated — plan §11.17) and presses the button on the 'Finish'
 * prompt (out of the launcher's recovery, REWARD.finisher.cancelsRecovery); any 'Finish' prompt is always taken.
 */
export const withLaunchFinish =
  (inner: BotMaker, start: (s: BotSense, near: CharacterView) => boolean): BotMaker =>
  (rng) => {
    const bot = inner(rng);
    let phase = 0; // 0 idle · 1 light one sent · 2 light two sent · 3 launcher sent (waiting for the prompt)
    let at = -Infinity;
    let lights = 0;
    return (s) => {
      for (const e of s.events) if (e.type === 'swipe' && e.p.ownerId === s.me.id && phase > 0 && phase < 3) lights = Math.max(lights, (e.p.comboIndex as number) + 1);
      const near = nearest(s);
      if (!near) {
        phase = 0;
        return bot(s);
      }
      if (s.prompt === 'Finish') {
        phase = 0;
        return s.aim(s.chest(near), [], ['attack']);
      }
      if (phase === 0 && start(s, near)) {
        phase = 1;
        at = s.t;
        lights = 0;
        return s.aim(s.chest(near), [], ['attack']);
      }
      if (phase === 1 && lights >= 1 && s.t - at >= 0.26) {
        phase = 2;
        at = s.t;
        return s.aim(s.chest(near), [], ['attack']);
      }
      if (phase === 2 && lights >= 2 && s.t - at >= 0.26) {
        phase = 3;
        at = s.t;
        return s.aim(s.chest(near), [], ['heavy']);
      }
      if (phase > 0 && s.t - at > 1.4) phase = 0; // (the string fell apart: back to the inner bot)
      if (phase > 0) return s.aim(s.chest(near));
      return bot(s);
    };
  };
/** A10: the bench standard's finisher play for decent / skilled / the streak holder — at ≤ 3 pips, a target ALONE within
 *  reach (no other enemy within 4 m of it), not winding up: launcher → finisher. */
export const lowHpLoneTarget = (s: BotSense, near: CharacterView): boolean =>
  s.hp <= 3 && s.dist(near) < 2.2 && !THREAT.has(near.anim) && s.enemies.filter((n) => n !== near && Math.hypot(n.pos.x - near.pos.x, n.pos.z - near.pos.z) < 4).length === 0;
/** A10 STREAK HOLDER: decent with everything, takes every finisher, and while holding a tier backs off from two or more
 *  enemies within 3 m (safety first: the streak ends only when hit). */
export const streakHolderBot: BotMaker = (rng) => {
  const inner = withLaunchFinish(withAbilities(decentBot(NO_RHYTHM)), lowHpLoneTarget)(rng);
  let streak = 0;
  return (s) => {
    for (const e of s.events) {
      if ((e.type as string) === 'streak') streak = e.p.count as number;
    }
    const near = nearest(s);
    if (!near) return inner(s);
    if (s.prompt === 'Finish') return s.aim(s.chest(near), [], ['attack']);
    const crowd = s.enemies.filter((n) => s.dist(n) < 3).length;
    if (streak >= REWARD_TIER1 && crowd >= 2) return s.aim(s.chest(near), ['back']);
    return inner(s);
  };
};
const REWARD_TIER1 = 3;

/**
 * BERSERK → MASH → PHASE AWAY → FIRE (the abilities reviewer's loop): X when ready and mash while it lasts; when it
 * ends, a Phase step straight back (half a charge) and Ink Fire at the nearest; mash again in between. Never dodges.
 */
export const berserkPhaseFireBot: BotMaker = (rng) => {
  const spam = spamBot(rng);
  let wasBerserk = false;
  let fleeAt = -Infinity;
  let lastFire = -Infinity;
  return (s) => {
    const near = nearest(s);
    if (!near) return spam(s);
    const b = abReady(s, 'berserk');
    const active = !!s.abilities?.find((v) => v.id === 'berserk')?.active;
    if (wasBerserk && !active) fleeAt = s.t;
    wasBerserk = active;
    if (!active && s.t - fleeAt < 0.05 && (abReady(s, 'phase')?.charges ?? 0) >= 0.5) return s.aim(s.chest(near), ['back'], ['ability3']);
    if (!active && s.t - fleeAt < 1.2 && abReady(s, 'fire') && s.t - lastFire > 0.55) {
      lastFire = s.t;
      return s.aim(s.chest(near), [], ['ability2']);
    }
    const i = spam(s);
    if (b && s.dist(near) < 5) press(i, 'ability1');
    return i;
  };
};

/** FIRE KITER: backs off, Ink Fire on every charge and shurikens on cooldown; never the sword. */
export const fireKiterBot: BotMaker = (rng) => {
  const kite = kiteBot(rng);
  let lastFire = -Infinity;
  return (s) => {
    const i = kite(s);
    if (abReady(s, 'fire') && s.t - lastFire > 0.55) {
      press(i, 'ability2');
      lastFire = s.t;
    }
    return i;
  };
};

/**
 * PHASE-ASSASSIN LOOP: go invisible (still Phase, whole charge), walk behind the nearest enemy (to 1.2 m behind its
 * back), left click when the prompt shows; repeat when the charge is back; SPAM while waiting. Never dodges.
 */
export const phaseAssassinBot: BotMaker = (rng) => {
  const spam = spamBot(rng);
  return (s) => {
    const near = nearest(s);
    if (!near) return emptyInput();
    const phased = !!s.me.phased || (s.abilities?.find((a) => a.id === 'phase')?.active ?? 0) > 0;
    if (!phased) {
      if ((abReady(s, 'phase')?.charges ?? 0) >= 1) return press(emptyInput(), 'ability3');
      return spam(s);
    }
    const back = { x: near.pos.x - Math.sin(near.yaw) * 1.2, y: near.pos.y, z: near.pos.z - Math.cos(near.yaw) * 1.2 };
    const d = Math.hypot(back.x - s.me.pos.x, back.z - s.me.pos.z);
    const i = s.aim(s.chest(near), d > 0.4 ? ['forward'] : []);
    // steer toward the point behind it (the aim looks at the enemy; move in the camera frame toward `back`)
    const yaw = Math.atan2(back.x - s.me.pos.x, back.z - s.me.pos.z) - i.cameraYaw;
    if (d > 0.4) i.move = { x: -Math.sin(yaw), y: Math.cos(yaw) };
    if (s.prompt === 'Assassinate' || d <= 0.6) press(i, 'attack');
    return i;
  };
};

/** SKILLED WITH ABILITIES: `inner`, plus Berserk when ≥ 2 enemies are within 4 m, Ink Fire at an enemy 4 – 14 m away
 *  (a group if it can), and a Phase step toward a target more than 8 m away. */
export const withAbilities =
  (inner: BotMaker): BotMaker =>
  (rng) => {
    const bot = inner(rng);
    let lastFire = -Infinity;
    // one Phase press per occasion: a step the motor refused (no teleport event) is not re-pressed until the bot has
    // moved 1 m from where it was refused
    let pressedPhaseAt: { x: number; z: number } | null = null;
    let refusedAt: { x: number; z: number } | null = null;
    return (s) => {
      const i = bot(s);
      const near = nearest(s);
      if (pressedPhaseAt) {
        if (!s.events.some((e) => e.type === 'teleport')) refusedAt = pressedPhaseAt;
        pressedPhaseAt = null;
      }
      if (refusedAt && Math.hypot(s.me.pos.x - refusedAt.x, s.me.pos.z - refusedAt.z) >= 1) refusedAt = null;
      if (!near) return i;
      const close = s.enemies.filter((e) => s.dist(e) < 4).length;
      if (close >= 2 && abReady(s, 'berserk')) press(i, 'ability1');
      const d = s.dist(near);
      if (d >= 4 && d <= 14 && abReady(s, 'fire') && s.t - lastFire > 0.55) {
        const j = s.aim(s.chest(near), [], ['ability2']);
        lastFire = s.t;
        return j;
      }
      if (d > 8 && abReady(s, 'phase') && !refusedAt) {
        const j = s.aim(s.chest(near), ['forward'], ['ability3']);
        pressedPhaseAt = { x: s.me.pos.x, z: s.me.pos.z };
        return j;
      }
      return i;
    };
  };

/** BACK-SLASH KITER (V2 fairness): back + attack whenever the back slash is off cooldown and a blade is within 3.5 m,
 *  backing away otherwise; never dodges. */
export const backKiterBot: BotMaker = () => {
  let lastBack = -Infinity;
  return (s) => {
    const near = nearest(s);
    if (!near) return emptyInput();
    const d = s.dist(near);
    if (d <= 3.5 && s.t - lastBack >= STROKES.backSlash.cooldown + 0.05) {
      lastBack = s.t;
      return s.aim(s.chest(near), ['back'], ['attack']);
    }
    return s.aim(s.chest(near), d < 6 ? ['back'] : ['forward']);
  };
};

/** CIRCLE-MASH (V2 fairness): circle the nearest with A / D (switching every second) and press attack every 7 frames
 *  within 3.5 m — sideways presses are wide arcs. Never dodges. */
export const circleMashBot: BotMaker = () => {
  let lastPress = -Infinity;
  return (s) => {
    const near = nearest(s);
    if (!near) return emptyInput();
    const side = Math.floor(s.t) % 2 === 0 ? 'left' : 'right';
    const d = s.dist(near);
    const press = d <= 3.5 && s.t - lastPress >= 7 * FIXED_DT - 1e-9;
    if (press) lastPress = s.t;
    return s.aim(s.chest(near), d > 2.5 ? ['forward', side] : [side], press ? ['attack'] : []);
  };
};

/**
 * PIERCE SHIM (until the enemy modules honour MechanicsHitInfo.pierce in their own commit): a hit with `pierce` reaches
 * an armoured receiver as if its armour multiplier were 1 (shared armourMul) — its damage is divided by `armourMul` so
 * the receiver's own multiplication cancels out. Bench only.
 */
export const withPierce =
  (make: EnemyMaker, mul: number): EnemyMaker =>
  (spawn, level, deps) => {
    // (methods patched on the INSTANCE — never a Proxy: the sim and the enemy's own code compare actor identity)
    const inner = make(spawn, level, deps);
    const recv = inner.receiveHit.bind(inner);
    inner.receiveHit = (hit: HitInfo, ctx: SimContext) => recv((hit as { pierce?: boolean }).pierce && mul < 1 ? { ...hit, damage: hit.damage / mul } : hit, ctx);
    return inner;
  };

// ------------------------------------------------------------------------------------------------ the fight
export interface FightOpts {
  player: PlayerFactory;
  /** The enemy factory for every spawn, or `enemyAt(k)` for a mixed squad (k = 0 … size − 1). */
  enemy: EnemyMaker;
  enemyAt?: (k: number) => EnemyMaker;
  bot: BotMaker;
  size?: number;
  radius?: number;
  offset?: number;
  seed?: number;
  /** 'range' = the test range meadow at (−10, 10) (the enemies' harness); 'flat' = open flat ground at (0, 0). */
  ground?: 'range' | 'flat';
  maxTime?: number;
  /** Start the player on a pillar this tall (m) at its spawn point (the "from above" cohort). */
  pillar?: number;
  /** V3: abilities unlocked for this fight (the real Player honours their directive fields). */
  abilities?: readonly AbilityId[];
  /** V3 GAUNTLET: this many squads in a row (default 1); between them `waveGap` s of no enemies (walking); pips,
   *  charges and cooldowns carry over (no heal); each later squad spawns around the player where he stands. */
  waves?: number;
  waveGap?: number;
  /** The squad's ring centre this far NORTH (+Z) of the player (an approach from range); default 0 = around him. */
  approach?: number;
  /** The SEED drives the fight (the gauntlet must not alias): each enemy's start point within a 0.75 m disc around its
   *  ring slot, the bot's reaction delay (0–3 frames for the whole fight) and the wave gap (6–10 s; `waveGap` ignored). */
  vary?: boolean;
  /** With `vary`: the largest reaction delay in frames (default REACT_MAX = 3; the skilled bot leads its rolls for it). */
  reactMax?: number;
  /** A10 SNEAK: the first squad is NOT alerted at the start (a camp: guards facing its centre, unaware). */
  unaware?: boolean;
  /** A10: the player starts with this many pips. */
  startHp?: number;
  /** A10 SNEAK: every guard of the first squad faces this yaw (a camp looking away from the approach). */
  campYaw?: number;
  /** CLOSE QUARTERS (fixture studies): add the space's solids to the level before the sim is built. */
  level?: (l: Level) => void;
  /** CLOSE QUARTERS: the first squad's spawn points (absolute x / z), instead of the ring. */
  place?: (k: number) => { x: number; z: number; y?: number };
  /** CLOSE QUARTERS: when an enemy counts as down for the clear (default `!alive()`); a phantom is not alive() while it
   *  is vanished, so a study of phantoms passes `isDead`. */
  down?: (e: EnemyActor) => boolean;
  /** CLOSE QUARTERS: called after every fight step (measurements only: nothing here may change the fight). */
  onStep?: (s: { sim: Sim; player: PlayerActor; enemies: EnemyActor[]; input: InputState }) => void;
}

export interface FightResult {
  won: boolean;
  died: boolean;
  /** s from the alert to the last kill; −1 when not cleared. */
  clear: number;
  pipsLost: number;
  playerSwipes: number;
  /** Player swipes (not spins) that damaged nothing and cut nothing before the next swipe. */
  whiffs: number;
  /** Ninja slash telegraphs, and how many of them became a strike. */
  slashTells: number;
  slashes: number;
  perfectDodges: number;
  /** Player swipes flagged `riposte` / `timed` / `mash` in their event (0 before the depth changes). */
  ripostes: number;
  timed: number;
  throws: number;
  /** Drop attacks started (dropStart). */
  dives: number;
  /** Enemies dead at the end. */
  kills: number;
  /** V3: the player's assassinations, and still-Phase uses (abilityUsed phase without `to`). */
  assassinations?: number;
  phaseUses?: number;
  /** V3: Phase steps taken, and how many of them the motor refused (snapResult 'blocked' → refunded). */
  phaseSteps?: number;
  phaseBlocked?: number;
  /** A9: damage dealt by source. */
  damage?: { melee: number; shuriken: number; fire: number };
  /** A10: the reward's numbers. */
  reward?: RewardStats;
  /** A10: the player's pips at the end of the fight. */
  hpEnd?: number;
  /** A10: finisher windows opened / in reach / executed. */
  windows?: WindowStats;
  /** A10: the player's pips at the start of fights 2, 3, … of a gauntlet. */
  hpAtFight?: number[];
  /** A10: 'Finish' prompts shown (rising edges), the player's opener hits that landed, and pips lost in the exposed
   *  tail of an execution. */
  promptsShown?: number;
  openerHits?: { heavy: number; legSweep: number; launcher: number };
  pipsLostExposed?: number;
  /** A10 OPEN-ISOLATED bot: its openers. */
  openIsolated?: OpenStats;
  /** A10 LAST-ONE bot: its launcher attempts on the squad's last enemy. */
  lastOne?: LastOneStats;
  /** A10: pips each heal source asked for and got. */
  healStats?: Record<'finisher' | 'boss' | 'assassination', { asked: number; got: number }>;
}

export function fight(o: FightOpts): FightResult {
  const size = o.size ?? 4;
  const radius = o.radius ?? 4;
  const ground = o.ground ?? 'range';
  const level = ground === 'flat' ? flatArena() : makeTestLevel();
  o.level?.(level);
  const [cx, cz] = ground === 'flat' ? [0, 0] : [-10, 10];
  const px = cx + (o.offset ?? 0);
  if (o.pillar) level.solids.push({ id: 9990, box: box3(px - 0.7, 0, cz - 0.7, px + 0.7, o.pillar, cz + 0.7), material: 'stone' });
  const rng = new Rng(o.seed ?? 1);
  // (vary: an independent stream, so the bot's own random draws are not shifted by the variation)
  const vrng = new Rng((o.seed ?? 1) * 7919 + 17);
  const reactFrames = o.vary ? Math.floor(vrng.next() * ((o.reactMax ?? REACT_MAX) + 1)) : 0; // (0–reactMax frames, default REACT_MAX = 3)
  const nextGap = () => (o.vary ? 6 + 4 * vrng.next() : (o.waveGap ?? 0));
  const queued: InputState[] = [];
  const sim = new Sim(level);
  const log: BenchEvent[] = [];
  sim.events.onAny((type, p) => log.push({ type, p: p as Record<string, unknown>, time: sim.time }));
  const kit = createCombatKit();
  const player = o.player({ spawn: { x: px, y: o.pillar ?? 0, z: cz }, yaw: 0, combat: kit.combat });
  // (V3: the abilities through the REAL seams — the Player honours berserk / phased / vanish / snapTo itself)
  if (o.abilities?.length) for (const id of o.abilities) kit.combat.grantAbility?.(id);
  sim.add(player);
  const enemies: EnemyActor[] = [];
  let wave: EnemyActor[] = [];
  const spawnWave = (w: number, at: { x: number; z: number }) => {
    wave = [];
    for (let k = 0; k < size; k++) {
      const a = (k * 2 * Math.PI) / size;
      // (vary: a point in a 0.75 m disc around the ring slot, from the seed)
      const jr = o.vary ? 0.75 * Math.sqrt(vrng.next()) : 0;
      const ja = o.vary ? vrng.next() * 2 * Math.PI : 0;
      const placed = w === 0 && o.place ? o.place(k) : null;
      const pos = placed ? { x: placed.x + Math.sin(ja) * jr, y: placed.y ?? 0, z: placed.z + Math.cos(ja) * jr } : { x: at.x + Math.sin(a) * radius + Math.sin(ja) * jr, y: 0, z: at.z + Math.cos(a) * radius + Math.cos(ja) * jr };
      const spawn: EnemySpawn = { id: 960 + w * 20 + k, kind: 'ninja', pos, yaw: w === 0 && o.campYaw !== undefined ? o.campYaw : placed ? yawOf({ x: px - pos.x, y: 0, z: cz - pos.z }) : a + Math.PI, groupId: 10 + w };
      const make = o.enemyAt ? o.enemyAt(k) : o.enemy;
      const e = make(spawn, level, { shuriken: kit.shuriken });
      enemies.push(e);
      wave.push(e);
      sim.add(e);
    }
  };
  spawnWave(0, { x: cx, z: cz + (o.approach ?? 0) }); // (around the player, or `approach` m north of him)
  const ctx = () => sim.context(emptyInput(), FIXED_DT);
  for (let i = 0; i < 12; i++) sim.step(emptyInput(), FIXED_DT);
  const alertAt = sim.time;
  if (!o.unaware) for (const e of enemies) e.notice(ctx(), player.pos, 'group');
  if (o.startHp !== undefined) {
    const from = { id: 9999, pos: { x: player.pos.x + 30, y: 0, z: player.pos.z - 30 } };
    player.receiveHit(makeHit(from, player, { kind: 'enemySlash', damage: Math.max(0, player.maxHp() - o.startHp), knockback: 0, heavy: false }), ctx());
    for (let i = 0; i < Math.round(1.2 / FIXED_DT); i++) sim.step(emptyInput(), FIXED_DT);
  }
  const waves = o.waves ?? 1;
  let waveNo = 0;
  let gapLeft = -1;
  const bot = o.bot(rng);
  const botStats = (bot as { stats?: LastOneStats | OpenStats }).stats;
  const maxSteps = Math.round(((o.maxTime ?? 60) * waves + (o.vary ? 10 : (o.waveGap ?? 0)) * (waves - 1)) / FIXED_DT);
  let clear = -1;
  let died = false;
  const windows: WindowStats = { opened: { heavy: 0, legSweep: 0, launcher: 0, other: 0 }, inRange: 0, pressed: 0, executed: 0 };
  const openWin = new Map<number, { inRange: boolean; pressed: boolean; near: boolean }>();
  let lastApplied: InputState | null = null;
  const lastKind = new Map<number, string>();
  let winSeen = 0;
  const hpAtFight: number[] = [];
  let promptsShown = 0;
  let promptWas = false;
  let seen = log.length;
  for (let i = 0; i < maxSteps; i++) {
    // A10: FINISHER WINDOWS — a target turning finishable (attributed to the player's last hit kind on it) and whether
    // it was ever within REWARD.finisher.range (horizontal; a launched one within 2.5 m above his feet)
    for (const e of log.slice(winSeen)) if (e.type === 'hit' && e.p.attackerId === player.id) lastKind.set(e.p.targetId as number, e.p.kind as string);
    winSeen = log.length;
    for (const e of wave) {
      const fin = e.alive() && finishable(e);
      const w = openWin.get(e.id);
      if (fin && !w) {
        const k = lastKind.get(e.id) ?? 'other';
        const key = k === 'heavy' ? 'heavy' : k === 'legSweep' ? 'legSweep' : k === 'launcher' ? 'launcher' : 'other';
        windows.opened[key]++;
        openWin.set(e.id, { inRange: false, pressed: false, near: false });
      } else if (!fin && w) {
        if (w.inRange) windows.inRange++;
        if (w.pressed) windows.pressed++;
        openWin.delete(e.id);
      }
      const ow = openWin.get(e.id);
      if (ow) {
        ow.near = Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z) <= REWARD.finisher.range + 1e-9 && e.pos.y - player.pos.y <= 2.5;
        if (ow.near) ow.inRange = true;
        if (ow.near && lastApplied?.pressed.attack) ow.pressed = true;
      }
    }
    {
      const pr = player.hud().prompt === 'Finish';
      if (pr && !promptWas) promptsShown++;
      promptWas = pr;
    }
    const living = wave.filter((e) => (o.down ? !o.down(e) : e.alive()));
    if (!living.length) {
      if (waveNo + 1 >= waves) {
        clear = sim.time - alertAt;
        break;
      }
      // between squads: walking time (no enemies); then the next squad around the player, alerted
      if (gapLeft < 0) gapLeft = nextGap();
      gapLeft -= FIXED_DT;
      if (gapLeft <= 0) {
        waveNo++;
        gapLeft = -1;
        hpAtFight.push(player.alive() ? player.hp() : 0);
        spawnWave(waveNo, { x: player.pos.x, z: player.pos.z });
        sim.step(emptyInput(), FIXED_DT);
        for (const e of wave) e.notice(ctx(), player.pos, 'group');
      }
    }
    if (log.slice(seen).some((e) => e.type === 'playerDied') || !player.alive()) {
      died = true;
      break;
    }
    const events = log.slice(seen);
    seen = log.length;
    const sense: BotSense = {
      t: sim.time,
      me: player.view(),
      hp: player.hud().hp,
      ammo: player.hud().shuriken,
      abilities: player.hud().abilities ?? [],
      prompt: player.hud().prompt,
      enemies: wave.map((e) => e.view()).filter((v) => !DEAD.has(v.anim)),
      projectiles: sim.projectiles.map((p) => p.view()).filter((v) => v.owner !== player.faction && !v.stuck),
      events,
      dist: (v) => Math.hypot(v.pos.x - player.pos.x, v.pos.z - player.pos.z),
      chest: (v) => ({ x: v.pos.x, y: v.pos.y + 1.0, z: v.pos.z }),
      aim: (target, down = [], pressed = [], released = []) => {
        const from = chestOf(player);
        const d = { x: target.x - from.x, y: target.y - from.y, z: target.z - from.z };
        const l = Math.hypot(d.x, d.y, d.z) || 1;
        const u = { x: d.x / l, y: d.y / l, z: d.z / l };
        const inp = scriptedInput(down as never, pressed as never, released as never, yawOf(u));
        inp.cameraPos = { x: from.x - u.x * 0.5, y: from.y - u.y * 0.5, z: from.z - u.z * 0.5 };
        inp.aimDir = u;
        inp.cameraPitch = Math.asin(Math.max(-1, Math.min(1, u.y)));
        return inp;
      },
    };
    // (vary: the bot's input reaches the player reactFrames frames late — a reaction delay for the whole fight)
    queued.push(bot(sense));
    lastApplied = queued.length > reactFrames ? queued.shift()! : emptyInput();
    sim.step(lastApplied, FIXED_DT);
    o.onStep?.({ sim, player, enemies: wave, input: lastApplied });
  }
  if (!died && clear < 0 && !enemies.some((e) => (o.down ? !o.down(e) : e.alive()))) clear = sim.time - alertAt;
  // (A10: a few more steps so combat books the LAST kill — the streak, the spill, a heal — the clear time is taken)
  if (!died) for (let i = 0; i < 3; i++) sim.step(emptyInput(), FIXED_DT);
  const pid = player.id;
  const swipes = log.filter((e) => e.type === 'swipe' && e.p.ownerId === pid);
  // (every blade stroke counts: swipes, the heavy / launcher, the sprint / slide attack — not shurikens, drops or spins)
  const BLADE = new Set(['swipe', 'heavy', 'launcher', 'sprintSlash', 'legSweep']);
  const mine = log.filter((e) => (e.type === 'hit' && e.p.attackerId === pid && BLADE.has(e.p.kind as string)) || (e.type === 'deflect' && e.p.attackerId === pid));
  let whiffs = 0;
  for (let k = 0; k < swipes.length; k++) {
    const t0 = swipes[k].time;
    const t1 = k + 1 < swipes.length ? swipes[k + 1].time : Infinity;
    if (!mine.some((h) => h.time >= t0 && h.time < t1)) whiffs++;
  }
  const slashTells = log.filter((e) => e.type === 'enemyTelegraph' && e.p.kind === 'slash').length;
  return {
    won: clear >= 0 && !died,
    died,
    clear,
    pipsLost: Math.min(PLAYER.maxHp, log.filter((e) => e.type === 'playerDamaged').reduce((a, e) => a + (e.p.amount as number), 0)),
    playerSwipes: swipes.length,
    whiffs,
    slashTells,
    slashes: log.filter((e) => e.type === 'swipe' && e.p.ownerId !== pid).length,
    perfectDodges: log.filter((e) => e.type === 'perfectDodge').length,
    ripostes: swipes.filter((e) => e.p.riposte === true).length,
    timed: swipes.filter((e) => e.p.timed === true).length,
    throws: log.filter((e) => e.type === 'throw' && e.p.ownerId === pid).length,
    dives: log.filter((e) => (e.type as string) === 'dropStart' && e.p.ownerId === pid).length,
    kills: enemies.filter((e) => !e.alive()).length,
    assassinations: log.filter((e) => e.type === 'assassinate' && e.p.attackerId === pid).length,
    phaseSteps: log.filter((e) => (e.type as string) === 'abilityUsed' && e.p.id === 'phase' && !!e.p.to).length,
    phaseBlocked: (kit.combat as unknown as { ab: { stepsRefunded: number } }).ab.stepsRefunded,
    phaseUses: log.filter((e) => (e.type as string) === 'abilityUsed' && e.p.id === 'phase' && !e.p.to).length,
    damage: damageBySource(log, pid),
    reward: rewardStats(log, pid, sim.time),
    hpEnd: player.alive() ? player.hp() : 0,
    promptsShown,
    openerHits: {
      heavy: log.filter((e) => e.type === 'hit' && e.p.attackerId === pid && e.p.kind === 'heavy').length,
      legSweep: log.filter((e) => e.type === 'hit' && e.p.attackerId === pid && e.p.kind === 'legSweep').length,
      launcher: log.filter((e) => e.type === 'hit' && e.p.attackerId === pid && e.p.kind === 'launcher').length,
    },
    pipsLostExposed: (() => {
      const fins = log.filter((e) => (e.type as string) === 'finisher' && e.p.attackerId === pid).map((e) => e.time);
      return log.filter((e) => e.type === 'playerDamaged' && fins.some((t) => e.time >= t + REWARD.finisher.protect - 1e-9 && e.time <= t + REWARD.finisher.duration + 1e-9)).reduce((a, e) => a + (e.p.amount as number), 0);
    })(),
    ...(botStats && 'landed' in botStats && !('heavy' in (botStats as object)) ? { lastOne: botStats as LastOneStats } : {}),
    ...(botStats && 'heavy' in (botStats as object) ? { openIsolated: botStats as unknown as OpenStats } : {}),
    windows: (() => {
      for (const w of openWin.values()) {
        if (w.inRange) windows.inRange++;
        if (w.pressed) windows.pressed++;
      }
      windows.executed = log.filter((e) => (e.type as string) === 'finisher' && e.p.attackerId === pid).length;
      return windows;
    })(),
    hpAtFight,
    healStats: JSON.parse(JSON.stringify((kit.combat as unknown as { healStats: object }).healStats)),
  };
}

/** A10: the reward's numbers for one fight / gauntlet, from the events. */
export interface RewardStats {
  finishers: number;
  healed: { finisher: number; boss: number; assassination: number };
  /** Kills by how (playerKill.how). */
  kills: { hit: number; finisher: number; assassination: number; thrown: number; fire: number };
  spill: { fire: number; phase: number; berserk: number };
  bestStreak: number;
  maxTier: number;
  /** Seconds spent at tier ≥ 1, ≥ 2 and 3. */
  tierTime: [number, number, number];
}
export function rewardStats(log: readonly { type: string; p: Record<string, unknown>; time: number }[], pid: number, end: number): RewardStats {
  const out: RewardStats = { finishers: 0, healed: { finisher: 0, boss: 0, assassination: 0 }, kills: { hit: 0, finisher: 0, assassination: 0, thrown: 0, fire: 0 }, spill: { fire: 0, phase: 0, berserk: 0 }, bestStreak: 0, maxTier: 0, tierTime: [0, 0, 0] };
  let tier = 0;
  let since = 0;
  const close = (t: number) => {
    for (let k = 1; k <= 3; k++) if (tier >= k) out.tierTime[k - 1] += t - since;
    since = t;
  };
  for (const e of log) {
    const t = e.type as string;
    if (t === 'finisher' && e.p.attackerId === pid) out.finishers++;
    else if (t === 'heal') {
      if (e.p.source === 'boss') out.healed.boss += e.p.amount as number;
      else if (e.p.source === 'assassination') out.healed.assassination += e.p.amount as number;
      else out.healed.finisher += e.p.amount as number;
    } else if (t === 'playerKill') {
      const how = e.p.how as keyof RewardStats['kills'];
      if (how in out.kills) out.kills[how]++;
    } else if (t === 'inkSpill') {
      out.spill.fire += e.p.fire as number;
      out.spill.phase += e.p.phase as number;
      out.spill.berserk += e.p.berserk as number;
    } else if (t === 'streak') {
      close(e.time);
      tier = e.p.tier as number;
      out.maxTier = Math.max(out.maxTier, tier);
      out.bestStreak = Math.max(out.bestStreak, e.p.count as number);
    }
  }
  close(end);
  return out;
}

/** A9: the player's damage dealt by source (hit events): melee (sword, drop, assassination), shuriken, Fire. */
export function damageBySource(log: readonly { type: string; p: Record<string, unknown> }[], pid: number): { melee: number; shuriken: number; fire: number } {
  const out = { melee: 0, shuriken: 0, fire: 0 };
  for (const e of log) {
    if (e.type !== 'hit' || e.p.attackerId !== pid) continue;
    const k = e.p.kind as string;
    const d = e.p.damage as number;
    if (k === 'fire') out.fire += d;
    else if (k === 'shuriken') out.shuriken += d;
    else out.melee += d;
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ layouts & tables
/** The enemies' harness layouts: rings of 3 … 5 m (0.5 steps) × player offsets −0.6 / 0 / +0.6 m — 15 fights. */
export const LAYOUTS: readonly [number, number][] = (() => {
  const out: [number, number][] = [];
  for (let r = 3; r <= 5 + 1e-9; r += 0.5) for (const off of [-0.6, 0, 0.6]) out.push([r, off]);
  return out;
})();

export function runCohort(base: Omit<FightOpts, 'radius' | 'offset' | 'seed'>, seed0 = 101): FightResult[] {
  return LAYOUTS.map(([r, off], k) => fight({ ...base, radius: r, offset: off, seed: seed0 + k }));
}

const median = (a: number[]) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : NaN);
const f2 = (x: number) => (Number.isFinite(x) ? x.toFixed(2) : '—');

/** One table row: wins, clear time median (range), pips lost median (max), deaths, whiff %, slashes, dodges, ripostes. */
export function row(name: string, rs: FightResult[]): string {
  const cleared = rs.filter((r) => r.won).map((r) => r.clear);
  const swipes = rs.reduce((a, r) => a + r.playerSwipes, 0);
  const whiffs = rs.reduce((a, r) => a + r.whiffs, 0);
  const tells = rs.reduce((a, r) => a + r.slashTells, 0);
  const slashes = rs.reduce((a, r) => a + r.slashes, 0);
  return [
    name.padEnd(22),
    `${rs.filter((r) => r.won).length}/${rs.length}`.padStart(5),
    `${f2(median(cleared))} (${f2(cleared.length ? Math.min(...cleared) : NaN)}–${f2(cleared.length ? Math.max(...cleared) : NaN)})`.padStart(20),
    `${median(rs.map((r) => r.pipsLost))} (${Math.max(...rs.map((r) => r.pipsLost))})`.padStart(7),
    `${rs.filter((r) => r.died).length}`.padStart(6),
    `${((100 * whiffs) / Math.max(1, swipes)).toFixed(0)} %`.padStart(7),
    `${slashes}/${Math.max(0, tells - slashes)}`.padStart(9),
    `${rs.reduce((a, r) => a + r.perfectDodges, 0)}`.padStart(6),
    `${rs.reduce((a, r) => a + r.ripostes, 0)}`.padStart(6),
    `${rs.reduce((a, r) => a + r.timed, 0)}`.padStart(6),
    `${rs.reduce((a, r) => a + r.dives, 0)}`.padStart(6),
    `${rs.reduce((a, r) => a + r.kills, 0)}`.padStart(6),
  ].join(' │ ');
}
export const HEADER = ['cohort'.padEnd(22), 'wins'.padStart(5), 'clear s med (range)'.padStart(20), 'pips'.padStart(7), 'deaths'.padStart(6), 'whiff'.padStart(7), 'sl c/int'.padStart(9), 'perfd'.padStart(6), 'ripo'.padStart(6), 'timed'.padStart(6), 'dives'.padStart(6), 'kills'.padStart(6)].join(' │ ');

// ------------------------------------------------------------------------------------------------ the gauntlet cohorts
/**
 * THE GAUNTLET COHORTS — one reusable entry point (src/mechanics/combat/gauntlet.measure.test.ts runs it with the gates).
 * A gauntlet = `waves` squads of `size` fought in a row (pips, charges and cooldowns carried over, no heal; 6–10 s of
 * walking between squads), on DISTINCT seeds: each run's seed drives the enemies' start points, the wave gaps and the
 * bot's reaction delay (0–`reactMax` frames, default 3). Pass `enemy` to fight another factory (e.g. the Shogun's
 * guards): every cohort and gate then applies to it unchanged.
 */
export interface GauntletOpts {
  player: FightOpts['player'];
  enemy: EnemyMaker;
  bot: BotMaker;
  abilities?: readonly AbilityId[];
  waves?: number;
  size?: number;
  runs?: number;
  seed0?: number;
  reactMax?: number;
}
export interface GauntletSummary {
  /** A10: medians per run (finishers, pips healed by source, spill seconds, best streak, time at tiers ≥1/≥2/3), and how
   *  many runs reached tier 3 / healed more than 4 pips from finishers. */
  reward: { finishers: number; healedFinisher: number; healedBoss: number; healedAssassination: number; maxHealAssassination: number; kills: { hit: number; finisher: number; assassination: number; thrown: number; fire: number }; spill: { fire: number; phase: number; berserk: number }; bestStreak: number; tierTime: [number, number, number]; tier3Runs: number; heal4Runs: number; maxHealFinisher: number };
  /** A9: median damage dealt per run by source. */
  damage: { melee: number; shuriken: number; fire: number };
  runs: number;
  /** A10: every run's FightResult (per-run reports). */
  results: FightResult[];
  wins: number;
  /** Median clear time of the wins (s), NaN without wins. */
  clear: number;
  /** Median pips lost over all runs, and over the wins. */
  pipsLost: number;
  pipsLostOnWins: number;
  /** Berserk activations per run. */
  berserksPerRun: number;
  /** In which fight (1-based) each lost run died. */
  diedIn: Record<number, number>;
}
export function runGauntlet(o: GauntletOpts): GauntletSummary {
  const waves = o.waves ?? 3;
  const n = o.runs ?? 15;
  const med = (xs: number[]) => {
    const v = [...xs].sort((a, b) => a - b);
    return v.length ? v[Math.floor(v.length / 2)] : NaN;
  };
  let berserks = 0;
  const counted: BotMaker = (rng) => {
    const b = o.bot(rng);
    const f = (s: BotSense) => {
      for (const e of s.events) if ((e.type as string) === 'abilityUsed' && (e.p as { id?: string }).id === 'berserk') berserks++;
      return b(s);
    };
    // (a bot's own counters ride along: the fight reads them at its end)
    const st = (b as { stats?: unknown }).stats;
    if (st) Object.assign(f, { stats: st });
    return f;
  };
  const rs = Array.from({ length: n }, (_, k) =>
    fight({ player: o.player, enemy: o.enemy, bot: counted, size: o.size ?? 4, waves, radius: LAYOUTS[k % LAYOUTS.length][0], offset: LAYOUTS[k % LAYOUTS.length][1], seed: (o.seed0 ?? 1001) + k, vary: true, reactMax: o.reactMax ?? REACT_MAX, abilities: [...(o.abilities ?? [])] }),
  );
  const won = rs.filter((r) => r.won);
  const diedIn: Record<number, number> = {};
  for (const r of rs) {
    if (r.won) continue;
    const f = Math.min(waves, Math.floor(r.kills / (o.size ?? 4)) + 1);
    diedIn[f] = (diedIn[f] ?? 0) + 1;
  }
  const dmed = (k: 'melee' | 'shuriken' | 'fire') => med(rs.map((r) => r.damage?.[k] ?? 0));
  const rw = rs.map((r) => r.reward!);
  const reward = {
    finishers: med(rw.map((x) => x.finishers)),
    healedFinisher: med(rw.map((x) => x.healed.finisher)),
    healedBoss: med(rw.map((x) => x.healed.boss)),
    healedAssassination: med(rw.map((x) => x.healed.assassination)),
    maxHealAssassination: Math.max(0, ...rw.map((x) => x.healed.assassination)),
    kills: { hit: med(rw.map((x) => x.kills.hit)), finisher: med(rw.map((x) => x.kills.finisher)), assassination: med(rw.map((x) => x.kills.assassination)), thrown: med(rw.map((x) => x.kills.thrown)), fire: med(rw.map((x) => x.kills.fire)) },
    spill: { fire: med(rw.map((x) => x.spill.fire)), phase: med(rw.map((x) => x.spill.phase)), berserk: med(rw.map((x) => x.spill.berserk)) },
    bestStreak: med(rw.map((x) => x.bestStreak)),
    tierTime: [med(rw.map((x) => x.tierTime[0])), med(rw.map((x) => x.tierTime[1])), med(rw.map((x) => x.tierTime[2]))] as [number, number, number],
    tier3Runs: rw.filter((x) => x.maxTier >= 3).length,
    heal4Runs: rw.filter((x) => x.healed.finisher > 4).length,
    maxHealFinisher: Math.max(0, ...rw.map((x) => x.healed.finisher)),
  };
  return {
    reward, damage: { melee: dmed('melee'), shuriken: dmed('shuriken'), fire: dmed('fire') }, runs: n, results: rs, wins: won.length, clear: med(won.map((r) => r.clear)), pipsLost: med(rs.map((r) => r.pipsLost)), pipsLostOnWins: med(won.map((r) => r.pipsLost)), berserksPerRun: berserks / n, diedIn };
}
/** One printable line for a GauntletSummary. */
export const gauntletRow = (name: string, g: GauntletSummary): string =>
  `${name.padEnd(36)} ${String(g.wins).padStart(2)}/${g.runs} · clear ${Number.isNaN(g.clear) ? '—' : g.clear.toFixed(2) + ' s'} · pips lost ${g.pipsLost} (wins ${Number.isNaN(g.pipsLostOnWins) ? '—' : g.pipsLostOnWins}) · Berserks / run ${g.berserksPerRun.toFixed(2)} · died in fight ${JSON.stringify(g.diedIn)} · dmg melee/shuriken/fire ${g.damage.melee.toFixed(0)}/${g.damage.shuriken.toFixed(0)}/${g.damage.fire.toFixed(0)}`;
/** A10: the reward line for a GauntletSummary. */
export const rewardRow = (name: string, g: GauntletSummary): string => {
  const r = g.reward;
  return `${name.padEnd(36)} finishers ${r.finishers} · healed finisher/assassination/boss ${r.healedFinisher}/${r.healedAssassination}/${r.healedBoss} (max finisher ${r.maxHealFinisher}, >4 in ${r.heal4Runs} runs; max assassination ${r.maxHealAssassination}) · kills hit/finisher/assassination/thrown/fire ${r.kills.hit}/${r.kills.finisher}/${r.kills.assassination}/${r.kills.thrown}/${r.kills.fire} · spill fire/phase/berserk ${r.spill.fire.toFixed(1)}/${r.spill.phase.toFixed(1)}/${r.spill.berserk.toFixed(1)} s · best streak ${r.bestStreak} · tier 3 in ${r.tier3Runs}/${g.runs} runs · time at tier ≥1/≥2/3 ${r.tierTime.map((t) => t.toFixed(1)).join('/')} s`;
};


// ------------------------------------------------------------------------------------------------ A10 stealth heal
/**
 * THE RECEIVERS' FINISHER RULE, emulated on main's blades until the enemies' E-FINISH (with `executed`) lands: a hit
 * of kind 'finisher' from the living player is an EXECUTION (lethal, `executed: true`) while the blade is finishable
 * on that tick (combat's state fallback: stagger, knockdown, launched); otherwise an ordinary non-heavy 'swipe'.
 */
export const withFinisherReceivers =
  (make: EnemyMaker): EnemyMaker =>
  (spawn, level, deps) => {
    const inner = make(spawn, level, deps);
    // (a REAL E-FINISH receiver — it publishes finishable() and answers `executed` itself — is used as it is)
    if (typeof (inner as { finishable?: unknown }).finishable === 'function') return inner;
    const recv = inner.receiveHit.bind(inner);
    inner.receiveHit = (hit: HitInfo, ctx: SimContext) => {
      if ((hit.kind as string) !== 'finisher') return recv(hit, ctx);
      const pl = ctx.player;
      if (pl && pl.alive() && hit.attackerId === pl.id && finishable(inner)) {
        const res = recv({ ...hit, damage: inner.hp() + 1, pierce: true } as HitInfo, ctx);
        return res.killed ? { ...res, executed: true } : res;
      }
      return recv({ ...hit, kind: 'swipe', heavy: false } as HitInfo, ctx);
    };
    return inner;
  };

/** FARMING (A10): the masher with all three — Berserk and Fire taps on cooldown — who goes invisible whenever the
 *  charge is full and assassinates one engaged enemy each cycle (phaseAssassinBot's approach to its back). */
export const phaseFarmBot: BotMaker = (rng) => {
  const inner = phaseAssassinBot(rng);
  let lastFire = -Infinity;
  return (s) => {
    const i = inner(s);
    if (!nearest(s)) return i;
    const phased = !!s.me.phased || (s.abilities?.find((a) => a.id === 'phase')?.active ?? 0) > 0;
    if (!phased) {
      if (abReady(s, 'berserk')) press(i, 'ability1');
      if (abReady(s, 'fire') && s.t - lastFire > 0.55) {
        press(i, 'ability2');
        lastFire = s.t;
      }
    }
    return i;
  };
};

/** SNEAK (A10): through a camp of unaware guards — to the back of the nearest guard that has not noticed him,
 *  crouched, and the assassination when the prompt shows; once anyone is alerted, `fallback` fights. */
export const sneakBot =
  (fallback: BotMaker): BotMaker =>
  (rng) => {
    const fight = fallback(rng);
    return (s) => {
      const alerted = s.enemies.some((e) => e.awareness === 'alert' || e.awareness === 'searching');
      const quiet = s.enemies.filter((e) => e.awareness === 'unaware' || e.awareness === 'suspicious');
      if (alerted || !quiet.length) return fight(s);
      const near = quiet.reduce((b, e) => (s.dist(e) < s.dist(b) ? e : b));
      const back = { x: near.pos.x - Math.sin(near.yaw) * 1.3, y: near.pos.y, z: near.pos.z - Math.cos(near.yaw) * 1.3 };
      const d = Math.hypot(back.x - s.me.pos.x, back.z - s.me.pos.z);
      const i = s.aim(s.chest(near), ['sneak']);
      const yaw = Math.atan2(back.x - s.me.pos.x, back.z - s.me.pos.z) - i.cameraYaw;
      if (d > 0.35) {
        i.move = { x: -Math.sin(yaw), y: Math.cos(yaw) };
        i.down.forward = true;
      }
      if (s.prompt === 'Assassinate') press(i, 'attack');
      return i;
    };
  };

// ------------------------------------------------------------------------------------------------ A10 finisher play
/** How a bot PLAYS FOR THE FINISHER (bench standard §11.17: the 'Finish' prompt is a TELL — reaction time and a miss
 *  chance; the window that follows the bot's OWN opener is anticipated). */
export interface FinishPlay {
  /** s from the prompt appearing to the press (± 0.04 s), and the share of prompts missed — for a window it did NOT open. */
  react: number;
  miss: number;
  /** Open (launcher; with `slide`, also the slide's leg sweep) only below full health … */
  openBelowFull: boolean;
  /** … take a prompt only below full health (decent), or at any health (skilled: the streak rises). */
  takeAtFull: boolean;
  /** Also open with the slide's leg sweep on an isolated target 4.5–7 m away. */
  slide: boolean;
  /** FINISH EVERYTHING (the upper bound): open on every target in reach, isolated or not, at any health. */
  every?: boolean;
}
export const DECENT_FINISH: FinishPlay = { react: 0.25, miss: 0.2, openBelowFull: true, takeAtFull: false, slide: false };
export const SKILLED_FINISH: FinishPlay = { react: 0.15, miss: 0.05, openBelowFull: true, takeAtFull: true, slide: true };

/**
 * A10: wrap a bot with THE FINISHER PLAY. Openers (its own window, anticipated): the LAUNCHER (light, light, heavy) on
 * an isolated target in reach, and with `slide` the leg sweep from a run; the press on the 'Finish' prompt — at once out
 * of its own opener, else after `react` with a `miss` chance. Never into a telegraphed hit: no press while another enemy
 * within 3 m is winding up; never beyond reach (the prompt only shows within REWARD.finisher.range).
 */
export const withFinishPlay =
  (inner: BotMaker, cfg: FinishPlay): BotMaker =>
  (rng) => {
    const bot = inner(rng);
    let phase: 'idle' | 'l1' | 'l2' | 'launch' | 'run' | 'slide' | 'cut' = 'idle';
    let at = -Infinity;
    let lights = 0;
    let openedAt = -Infinity; // when the bot's own opener connected (its window is anticipated)
    let promptSince = -1;
    let pressAt = Infinity;
    return (s) => {
      for (const e of s.events) {
        if (e.type === 'swipe' && e.p.ownerId === s.me.id && (phase === 'l1' || phase === 'l2')) lights = Math.max(lights, (e.p.comboIndex as number) + 1);
        if (e.type === 'hit' && e.p.attackerId === s.me.id && (e.p.kind === 'launcher' || e.p.kind === 'legSweep')) openedAt = s.t;
      }
      const near = nearest(s);
      if (!near) {
        phase = 'idle';
        return bot(s);
      }
      const full = s.hp >= PLAYER.maxHp;
      const danger = s.enemies.some((n) => n !== near && s.dist(n) < 3 && THREAT.has(n.anim));
      // THE PROMPT
      if (s.prompt === 'Finish') {
        if (promptSince < 0) {
          promptSince = s.t;
          const own = s.t - openedAt < 1.5;
          pressAt = own ? s.t : rng.next() < cfg.miss ? Infinity : s.t + cfg.react + (rng.next() * 2 - 1) * 0.04;
        }
        const want = cfg.every || cfg.takeAtFull || !full;
        if (want && !danger && s.t >= pressAt - 1e-9) {
          phase = 'idle';
          promptSince = -1;
          return s.aim(s.chest(near), [], ['attack']);
        }
        if (want && !danger && pressAt < Infinity) {
          // it has SEEN the prompt and means to take it: no more swings while it reacts (the inner bot still dodges)
          const i = bot(s);
          (i.pressed as Record<string, boolean>).attack = false;
          (i.pressed as Record<string, boolean>).heavy = false;
          return i;
        }
      } else promptSince = -1;
      // THE OPENERS
      const alone = s.enemies.filter((n) => n !== near && Math.hypot(n.pos.x - near.pos.x, n.pos.z - near.pos.z) < 4).length === 0;
      const mayOpen = (cfg.every || !cfg.openBelowFull || !full) && (cfg.every || alone) && !danger && !THREAT.has(near.anim);
      const d = s.dist(near);
      if (phase === 'idle' && mayOpen && d < 2.2) {
        phase = 'l1';
        at = s.t;
        lights = 0;
        return s.aim(s.chest(near), [], ['attack']);
      }
      if (phase === 'idle' && mayOpen && cfg.slide && d >= 4.5 && d <= 7 && s.me.anim !== 'hurt') {
        phase = 'run';
        at = s.t;
      }
      if (phase === 'l1' && lights >= 1 && s.t - at >= 0.26) {
        phase = 'l2';
        at = s.t;
        return s.aim(s.chest(near), [], ['attack']);
      }
      if (phase === 'l2' && lights >= 2 && s.t - at >= 0.26) {
        phase = 'launch';
        at = s.t;
        return s.aim(s.chest(near), [], ['heavy']);
      }
      if (phase === 'run') {
        if (d <= 5.5 && s.t - at >= 0.5) {
          phase = 'slide';
          at = s.t;
          return s.aim(s.chest(near), ['forward', 'sprint', 'sneak'], ['sneak']);
        }
        if (s.t - at > 2 || danger) phase = 'idle';
        else return s.aim(s.chest(near), ['forward', 'sprint']);
      }
      if (phase === 'slide') {
        if (s.t - at >= COMBAT.slideAttack.minSlideTime + 0.03) {
          phase = 'cut';
          at = s.t;
          return s.aim(s.chest(near), ['forward', 'sneak'], ['attack']);
        }
        return s.aim(s.chest(near), ['forward', 'sneak']);
      }
      if (phase !== 'idle' && s.t - at > 1.4) phase = 'idle'; // (the string fell apart: back to the inner bot)
      if (phase !== 'idle') return s.aim(s.chest(near));
      return bot(s);
    };
  };

/**
 * A10 per-run FINISHER WINDOWS (fight() records them): a window = a target turning finishable, attributed to the
 * player's last hit kind on it (heavy stroke's stagger, the leg sweep's knockdown, the launcher), and whether it was ever
 * within REWARD.finisher.range of the player.
 */
export interface WindowStats {
  opened: { heavy: number; legSweep: number; launcher: number; other: number };
  inRange: number;
  /** Windows in which the player pressed attack while the target was finishable and in reach. */
  pressed: number;
  executed: number;
}

/** A10: the per-run finisher accounting of a gauntlet row — medians and totals over its runs. */
export const finishRow = (name: string, g: GauntletSummary): string => {
  const rs = g.results;
  const med = (xs: number[]) => {
    const v = [...xs].sort((a, b) => a - b);
    return v.length ? v[Math.floor(v.length / 2)] : NaN;
  };
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const W = (r: FightResult) => r.windows ?? { opened: { heavy: 0, legSweep: 0, launcher: 0, other: 0 }, inRange: 0, pressed: 0, executed: 0 };
  const hurtRuns = rs.filter((r) => r.pipsLost > 0);
  const hs = (r: FightResult) => r.healStats ?? { finisher: { asked: 0, got: 0 }, boss: { asked: 0, got: 0 }, assassination: { asked: 0, got: 0 } };
  const healed = (r: FightResult) => hs(r).finisher.got + hs(r).assassination.got + hs(r).boss.got;
  const over = (r: FightResult) => hs(r).finisher.asked - hs(r).finisher.got + hs(r).assassination.asked - hs(r).assassination.got + hs(r).boss.asked - hs(r).boss.got;
  const at = (k: number) => rs.filter((r) => (r.hpAtFight ?? []).length > k).map((r) => r.hpAtFight![k]);
  const kills = (r: FightResult) => r.kills;
  return `${name.padEnd(36)} windows opened heavy/sweep/launcher/other ${sum(rs.map((r) => W(r).opened.heavy))}/${sum(rs.map((r) => W(r).opened.legSweep))}/${sum(rs.map((r) => W(r).opened.launcher))}/${sum(rs.map((r) => W(r).opened.other))} (totals) · in reach ${sum(rs.map((r) => W(r).inRange))} · pressed ${sum(rs.map((r) => W(r).pressed))} · executed ${sum(rs.map((r) => W(r).executed))} (median ${med(rs.map((r) => W(r).executed))}, max ${Math.max(0, ...rs.map((r) => W(r).executed))} / run; max share of a run's kills ${Math.max(0, ...rs.map((r) => (kills(r) ? W(r).executed / kills(r) : 0))).toFixed(2)}) · healed ${med(rs.map(healed))} / run (max ${Math.max(0, ...rs.map(healed))}; median ${med(hurtRuns.map(healed))} among the ${hurtRuns.length} runs that took damage) · would have overhealed ${sum(rs.map(over))} (total) · pips lost ${med(rs.map((r) => r.pipsLost))} · HP at the start of fight 2 / 3: median ${med(at(0))} / ${med(at(1))} (n ${at(0).length} / ${at(1).length})`;
};

/**
 * A10 THE OPPORTUNIST (bench standard rule 5 — the only reward-taking policy): the PLAIN bot, unchanged in every other
 * respect, presses attack on the 'Finish' prompt as a TELL (`react` s ± 0.04, `miss` of them missed), only when no other
 * enemy within 3 m is winding up; `decent`: only below full health or when the kill would raise its streak tier.
 */
export const opportunist =
  (inner: BotMaker, cfg: { react: number; miss: number; decent: boolean }): BotMaker =>
  (rng) => {
    const bot = inner(rng);
    let since = -1;
    let pressAt = Infinity;
    let streak = 0;
    return (s) => {
      for (const e of s.events) if ((e.type as string) === 'streak') streak = e.p.count as number;
      const i = bot(s);
      const near = nearest(s);
      if (s.prompt !== 'Finish' || !near) {
        since = -1;
        return i;
      }
      if (since < 0) {
        since = s.t;
        pressAt = rng.next() < cfg.miss ? Infinity : s.t + cfg.react + (rng.next() * 2 - 1) * 0.04;
      }
      const T = REWARD.streak.tiers as readonly number[];
      const raises = T.includes(streak + 1);
      const want = !cfg.decent || s.hp < PLAYER.maxHp || raises;
      const danger = s.enemies.some((n) => n !== near && s.dist(n) < 3 && THREAT.has(n.anim));
      if (want && !danger && s.t >= pressAt - 1e-9) {
        since = -1;
        pressAt = Infinity;
        return s.aim(s.chest(near), [], ['attack']);
      }
      return i;
    };
  };

/** A10 LAST-ONE: what the policy did per fight. */
export interface LastOneStats {
  attempts: number;
  landed: number;
  executed: number;
  pipsLostDuring: number;
  /** The last enemy's anim when he hurt the bot during an attempt (what interrupted it). */
  hurtBy: Record<string, number>;
  /** The target's anim when an attempt ended without its launcher landing. */
  missedOn: Record<string, number>;
}

/**
 * A10 "FINISH THE LAST ONE" (bench rule 5, refined: a bot does not fish where fishing is unsafe — it may where it is
 * free): when exactly ONE living enemy of the squad remains within 12 m and none is winding up within 6 m, the bot —
 * DECENT only below full health, SKILLED always — ends its combo on him with the LAUNCHER (light, light, heavy) and
 * presses on the prompt (its OWN opener: anticipated — decent within 0.08 s, skilled at once; the fight's 0–3 frame
 * reaction delay applies to both). Everything else is the plain bot.
 */
export const lastOne =
  (inner: BotMaker, cfg: { decent: boolean }): BotMaker =>
  (rng) => {
    const bot = inner(rng);
    const stats: LastOneStats = { attempts: 0, landed: 0, executed: 0, pipsLostDuring: 0, hurtBy: {}, missedOn: {} };
    let phase: 'idle' | 'l1' | 'l2' | 'launch' = 'idle';
    let at = -Infinity;
    let lights = 0;
    let landed = false;
    let target: number | null = null;
    let pressAt = Infinity;
    const end = (s: BotSense) => {
      if (phase !== 'idle' && !landed) {
        const t = s.enemies.find((e) => e.id === target);
        const k = t ? t.anim : 'gone';
        stats.missedOn[k] = (stats.missedOn[k] ?? 0) + 1;
      }
      phase = 'idle';
      pressAt = Infinity;
    };
    const f = (s: BotSense): InputState => {
      const near = nearest(s);
      for (const e of s.events) {
        if (e.type === 'swipe' && e.p.ownerId === s.me.id && (phase === 'l1' || phase === 'l2')) lights = Math.max(lights, (e.p.comboIndex as number) + 1);
        if (e.type === 'hit' && e.p.attackerId === s.me.id && e.p.kind === 'launcher' && phase === 'launch') {
          landed = true;
          stats.landed++;
          pressAt = s.t + (cfg.decent ? rng.next() * 0.08 : 0);
        }
        if ((e.type as string) === 'finisher' && e.p.attackerId === s.me.id) {
          stats.executed++;
          end(s);
        }
        if (e.type === 'playerDamaged' && phase !== 'idle') {
          stats.pipsLostDuring += e.p.amount as number;
          const k = near ? near.anim : 'none';
          stats.hurtBy[k] = (stats.hurtBy[k] ?? 0) + 1;
        }
      }
      if (!near) {
        if (phase !== 'idle') end(s);
        return bot(s);
      }
      const within = s.enemies.filter((e) => s.dist(e) < 12);
      const danger = s.enemies.some((e) => s.dist(e) < 6 && THREAT.has(e.anim));
      const wantOpen = within.length === 1 && !danger && (!cfg.decent || s.hp < PLAYER.maxHp);
      if (phase !== 'idle' && s.prompt === 'Finish' && landed && s.t >= pressAt - 1e-9) return s.aim(s.chest(near), [], ['attack']);
      if (phase === 'idle' && wantOpen && s.dist(near) < 2.2 && !THREAT.has(near.anim) && s.me.anim !== 'hurt') {
        phase = 'l1';
        at = s.t;
        lights = 0;
        landed = false;
        target = near.id;
        return s.aim(s.chest(near), [], ['attack']);
      }
      if (phase === 'l1' && lights >= 1 && s.t - at >= 0.26) {
        phase = 'l2';
        at = s.t;
        return s.aim(s.chest(near), [], ['attack']);
      }
      if (phase === 'l2' && lights >= 2 && s.t - at >= 0.26) {
        phase = 'launch';
        at = s.t;
        stats.attempts++;
        return s.aim(s.chest(near), [], ['heavy']);
      }
      if (phase !== 'idle' && (s.t - at > 1.4 || s.me.anim === 'hurt')) end(s); // (the string fell apart, or he was hit)
      if (phase !== 'idle') return s.aim(s.chest(near));
      return bot(s);
    };
    return Object.assign(f, { stats });
  };

/** A10: the LAST-ONE policy's totals over a gauntlet row. */
export const lastOneRow = (name: string, g: GauntletSummary): string => {
  const ls = g.results.map((r) => r.lastOne).filter((x): x is LastOneStats => !!x);
  if (!ls.length) return `${name.padEnd(36)} (no last-one policy)`;
  const sum = (f: (x: LastOneStats) => number) => ls.reduce((a, x) => a + f(x), 0);
  const merge = (f: (x: LastOneStats) => Record<string, number>) => {
    const out: Record<string, number> = {};
    for (const x of ls) for (const [k, v] of Object.entries(f(x))) out[k] = (out[k] ?? 0) + v;
    return JSON.stringify(out);
  };
  return `${name.padEnd(36)} launchers attempted ${sum((x) => x.attempts)} · landed ${sum((x) => x.landed)} · finishers executed out of them ${sum((x) => x.executed)} · pips lost DURING an attempt ${sum((x) => x.pipsLostDuring)} · hurt by (the last enemy's anim) ${merge((x) => x.hurtBy)} · missed on (his anim) ${merge((x) => x.missedOn)}`;
};

/** A10 OPEN-ISOLATED: its openers per fight. */
export interface OpenStats {
  heavy: { attempted: number; landed: number };
  legSweep: { attempted: number; landed: number };
  executed: number;
  /** Pips lost while an opener of its own was in progress (its wind-up, until it landed or fell apart). */
  pipsLostDuringOpener: number;
}

/**
 * A10 "OPEN THE ISOLATED ONE" (bench rule 5): when the bot is below full health (decent) — always (skilled) — and a
 * living enemy stands within 4 m with NO OTHER enemy within 6 m of the bot winding up or attacking, it OPENS on him with
 * the cheapest opener it has instead of starting a light string: the HEAVY STROKE if he is not winding up himself (one
 * press), or the SLIDE's leg sweep when it is approaching him from 6 m or more (a sprint); then presses on the prompt
 * (its own opener: decent within 0.08 s, skilled at once; the fight's 0–3 frame delay applies). If he is winding up:
 * the plain bot (its dodge). Never the three-press launcher as a plan.
 */
export const openIsolated =
  (inner: BotMaker, cfg: { decent: boolean }): BotMaker =>
  (rng) => {
    const bot = inner(rng);
    const stats: OpenStats = { heavy: { attempted: 0, landed: 0 }, legSweep: { attempted: 0, landed: 0 }, executed: 0, pipsLostDuringOpener: 0 };
    let phase: 'idle' | 'heavy' | 'run' | 'slide' | 'cut' | 'wait' = 'idle';
    let at = -Infinity;
    let target: number | null = null;
    let pressAt = Infinity;
    const f = (s: BotSense): InputState => {
      const near = nearest(s);
      for (const e of s.events) {
        if (e.type === 'hit' && e.p.attackerId === s.me.id && e.p.targetId === target && (e.p.kind === 'heavy' || e.p.kind === 'legSweep') && (phase === 'heavy' || phase === 'cut')) {
          stats[e.p.kind as 'heavy' | 'legSweep'].landed++;
          phase = 'wait';
          at = s.t;
          pressAt = s.t + (cfg.decent ? rng.next() * 0.08 : 0);
        }
        if ((e.type as string) === 'finisher' && e.p.attackerId === s.me.id) {
          stats.executed++;
          phase = 'idle';
        }
        if (e.type === 'playerDamaged' && (phase === 'heavy' || phase === 'run' || phase === 'slide' || phase === 'cut')) stats.pipsLostDuringOpener += e.p.amount as number;
      }
      if (!near) {
        phase = 'idle';
        return bot(s);
      }
      // the window its own opener opened: press on the prompt
      if (phase === 'wait') {
        if (s.prompt === 'Finish' && s.t >= pressAt - 1e-9) {
          phase = 'idle';
          return s.aim(s.chest(near), [], ['attack']);
        }
        if (s.t - at > 1.2) phase = 'idle';
        return phase === 'wait' ? s.aim(s.chest(near)) : bot(s);
      }
      if (phase === 'heavy' || phase === 'cut') {
        if (s.t - at > 0.9 || s.me.anim === 'hurt') phase = 'idle';
        else return s.aim(s.chest(near));
      }
      const others = s.enemies.some((e) => e !== near && s.dist(e) < 6 && THREAT.has(e.anim));
      const may = (!cfg.decent || s.hp < PLAYER.maxHp) && !others && s.me.anim !== 'hurt';
      const d = s.dist(near);
      if (phase === 'run') {
        if (!may || s.t - at > 2.5) phase = 'idle';
        else if (d <= 5.5) {
          phase = 'slide';
          at = s.t;
          return s.aim(s.chest(near), ['forward', 'sprint', 'sneak'], ['sneak']);
        } else return s.aim(s.chest(near), ['forward', 'sprint']);
      }
      if (phase === 'slide') {
        if (s.t - at >= COMBAT.slideAttack.minSlideTime + 0.03) {
          phase = 'cut';
          at = s.t;
          stats.legSweep.attempted++;
          return s.aim(s.chest(near), ['forward', 'sneak'], ['attack']);
        }
        return s.aim(s.chest(near), ['forward', 'sneak']);
      }
      const idle = s.me.anim === 'idle' || s.me.anim === 'run' || s.me.anim === 'walk' || s.me.anim === 'sprint';
      if (phase === 'idle' && may && idle) {
        if (d < 4 && !THREAT.has(near.anim)) {
          phase = 'heavy';
          at = s.t;
          target = near.id;
          stats.heavy.attempted++;
          return s.aim(s.chest(near), [], ['heavy']);
        }
        if (d >= 6 && d <= 9 && !THREAT.has(near.anim)) {
          phase = 'run';
          at = s.t;
          target = near.id;
          return s.aim(s.chest(near), ['forward', 'sprint']);
        }
      }
      return bot(s);
    };
    return Object.assign(f, { stats });
  };

/** A10: the opener / prompt / execution totals of a row (any bot), and OPEN-ISOLATED's own counters. */
export const openRow = (name: string, g: GauntletSummary): string => {
  const rs = g.results;
  const sum = (f: (r: FightResult) => number) => rs.reduce((a, r) => a + f(r), 0);
  const os = rs.map((r) => r.openIsolated).filter((x): x is OpenStats => !!x);
  const osum = (f: (x: OpenStats) => number) => os.reduce((a, x) => a + f(x), 0);
  const own = os.length
    ? ` · OWN openers attempted / landed: heavy ${osum((x) => x.heavy.attempted)} / ${osum((x) => x.heavy.landed)}, sweep ${osum((x) => x.legSweep.attempted)} / ${osum((x) => x.legSweep.landed)} · pips lost during an opener ${osum((x) => x.pipsLostDuringOpener)}`
    : '';
  return `${name.padEnd(36)} opener hits landed heavy / sweep / launcher ${sum((r) => r.openerHits?.heavy ?? 0)} / ${sum((r) => r.openerHits?.legSweep ?? 0)} / ${sum((r) => r.openerHits?.launcher ?? 0)} · prompts shown ${sum((r) => r.promptsShown ?? 0)} · finishers executed ${sum((r) => r.windows?.executed ?? 0)} · pips lost in an execution's exposed tail ${sum((r) => r.pipsLostExposed ?? 0)}${own}`;
};
