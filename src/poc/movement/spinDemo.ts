// THE AIR SPIN, shared by the demo page (?demo=spin), its picture and its test: a flat level with three earth banks, the three
// rules the page can switch between, and the scripted key sequences. The rules live HERE only: the player's own combat module is
// wrapped, nothing in the combat or tuning files changes.
import type { Action, InputState, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { terrainFromFn } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { createCombatKit } from '../../mechanics/combat';
import type { Player } from '../../mechanics/player/player';
import { COMBAT } from '../../mechanics/shared/tuning';

/** today: as in the game; spin: the spin's low gravity only while falling; both: the same for the air swipe too. */
export type SpinRule = 'today' | 'spin' | 'both';
/**
 * The page's three switches. `best` = the greatest height of his feet found under the rule (m), `keys` = the presses that give
 * it (BEST below). The keys that are best under A give LESS than a plain double jump under B and C: 3.38 and 3.01 m.
 */
export const RULES: { id: SpinRule; name: string; label: string; best: number; keys: string }[] = [
  { id: 'today', name: 'A', label: 'Today: the spin floats him even while he rises', best: 6.36, keys: 'the two-spin sequence on the right.' },
  {
    id: 'spin',
    name: 'B',
    label: 'The spin floats him only while he falls',
    best: 4.66,
    keys: 'hold Space and tap the mouse as you leave the ground. At 0.4 s press the mouse and Space together, hold both, let go of the mouse after 0.35 s.',
  },
  { id: 'both', name: 'C', label: 'The spin and the air swipe float him only while he falls', best: 3.83, keys: 'no mouse. Hold Space, then press Space again at 0.4 s and hold it.' },
];

/** Earth banks (near-sheer terrain: no wall run, no ledge to grab), their tops a landing at `h`; the near edge at z 12. */
export const BANKS = [
  { x: 14, h: 4.5 },
  { x: 0, h: 5.5 },
  { x: -14, h: 6.2 },
] as const;
export const BANK = { half: 4, z0: 12, z1: 20, cell: 0.5 } as const;

export function spinLevel(banks = true): Level {
  const L = makeTestLevel();
  L.solids.length = 0;
  L.spawns.enemies = [];
  const loose = L as unknown as Record<string, unknown>;
  for (const k of ['zones', 'rivers', 'forts', 'decor', 'checkpoints']) if (Array.isArray(loose[k])) loose[k] = [];
  L.terrain = terrainFromFn(-40, -40, BANK.cell, 161, 161, (x, z) => {
    const b = banks && BANKS.find((q) => Math.abs(x - q.x) <= BANK.half && z >= BANK.z0 && z <= BANK.z1);
    return b ? b.h : 0;
  });
  L.spawns.player = { x: 0, y: 0, z: 0 };
  L.spawns.playerYaw = 0;
  return L;
}

/** The real combat kit, its directive's low gravity taken away while he rises where the rule says so. */
export function spinKit(rule: () => SpinRule, abilities?: (kit: ReturnType<typeof createCombatKit>) => void) {
  const kit = createCombatKit();
  abilities?.(kit);
  const c = kit.combat;
  const update = c.update.bind(c);
  c.update = (ctx, self, motor) => {
    const d = update(ctx, self, motor);
    const r = rule();
    if (r === 'today' || motor.vel.y <= 0) return d;
    const spin = d.gravityScale === COMBAT.spin.gravityScale;
    const swipe = d.gravityScale === COMBAT.airSwipe.gravityScale;
    return spin || (swipe && r === 'both') ? { ...d, gravityScale: 1 } : d;
  };
  return kit;
}

/** Ticks (1/60 s) from take-off. `attack`: held from / to; a negative start is the charge held on the ground. */
export interface SpinScript {
  attack: [number, number][];
  double: number;
}
/** The input for tick `t` (the jump is pressed at 0). Space is held while he rises. */
export function scriptInput(s: SpinScript, t: number, p: Player, yaw: number, forward = false): InputState {
  const down: Action[] = [];
  const pressed: Action[] = [];
  const released: Action[] = [];
  if (forward) down.push('forward', 'sprint');
  let held = 0;
  for (const [a, b] of s.attack) {
    if (t === a) pressed.push('attack');
    if (t >= a && t < b) {
      down.push('attack');
      held = (t - a) * FIXED_DT;
    }
    if (t === b) released.push('attack');
  }
  if (t === 0 || t === s.double) pressed.push('jump');
  if (pressed.includes('jump') || (!p.motor.grounded && p.vel.y > 0)) down.push('jump');
  const i = scriptedInput(down, pressed, released, yaw);
  i.held.attack = held;
  return i;
}
export const scriptStart = (s: SpinScript): number => Math.min(0, ...s.attack.map((a) => a[0])) - 2;

/** The picture's three columns (the last one is what V plays under rule A). Times are the best found from a standstill: spinDemo.test.ts. */
export const PICTURE: { title: string; keys: string[]; script: SpinScript; feet: number }[] = [
  { title: 'Jump + double jump', keys: ['Space, held', 'Space again 0.4 s later, held'], script: { attack: [], double: 24 }, feet: 3.83 },
  {
    title: 'One spin + double jump',
    keys: ['Hold left mouse for 0.5 s', 'Space, held', 'Let go of the mouse at take-off', 'Space again at 0.6 s, held'],
    script: { attack: [[-30, 1]], double: 36 },
    feet: 5.99,
  },
  {
    title: 'Two spins + double jump',
    keys: ['Hold left mouse for 0.5 s', 'Space, held', 'Let go of the mouse at take-off', 'Space again at 0.6 s, held', 'Hold left mouse with it, let go after 0.3 s'],
    script: { attack: [[-30, 1], [37, 56]], double: 36 },
    feet: 6.36,
  },
];

/** The best sequence found under each rule (V plays it; the heights in RULES). Under C no attack beats the plain double jump. */
export const BEST: Record<SpinRule, SpinScript> = {
  today: PICTURE[2].script,
  spin: { attack: [[1, 9], [24, 45]], double: 26 },
  both: PICTURE[0].script,
};

/** The readout: the greatest height of his feet over the spot he left the ground from, this airtime and the best so far. */
export class AirPeak {
  peak = 0;
  best = 0;
  private from = 0;
  private airborne = false;
  step(y: number, grounded: boolean): void {
    if (grounded) {
      this.from = y;
      this.airborne = false;
      return;
    }
    if (!this.airborne) this.peak = 0;
    this.airborne = true;
    this.peak = Math.max(this.peak, y - this.from);
    this.best = Math.max(this.best, this.peak);
  }
  /** A new rule: both numbers start again, and a jump already under way does not count for it. */
  clear(): void {
    this.peak = this.best = 0;
    this.from = Infinity;
  }
}
