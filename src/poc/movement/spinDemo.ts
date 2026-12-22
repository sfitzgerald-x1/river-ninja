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
export const RULES: { id: SpinRule; label: string }[] = [
  { id: 'today', label: "Today's spin" },
  { id: 'spin', label: 'Spin floats only while falling' },
  { id: 'both', label: 'Spin and air swipe float only while falling' },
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

/** The picture's three columns (the last one is what V plays). Times are the best found from a standstill: spinDemo.test.ts. */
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
