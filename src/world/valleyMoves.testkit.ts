// THE REAL PLAYER's WHOLE MOVE SET, as scripts that keep heading at a mark (the Mechanics Lead's list: every move that displaces
// him, with and without Phase and Berserk). For the valley's "nobody gets up / through here" tests.
import type { Action } from '../core/contract';
import type { Rng } from '../core/math';
import { createCombatKit } from '../mechanics/combat';

type Press = { down: Action[]; pressed?: Action[]; yaw?: number };
type Move = (k: number, c: { rng: Rng; side: number; grounded: boolean; vy: number; swim: boolean }) => Press;
const every = (k: number, n: number, a: Action): Action[] => (k % n === 0 ? [a] : []);
const f: Action[] = ['forward'];
const run: Action[] = ['forward', 'sprint'];
const hop = (k: number, n: number): Action[] => (k % n < n - 4 ? ['jump'] : []);

export const MOVES: Record<string, Move> = {
  walk: () => ({ down: f }),
  sneak: () => ({ down: ['forward', 'sneak'] }),
  sprint: () => ({ down: run }),
  'sprint + slide': (k) => ({ down: k % 60 > 40 ? ['forward', 'sprint', 'sneak'] : run, pressed: k % 60 === 41 ? ['sneak'] : [] }),
  'repeated jumps': (k) => ({ down: [...f, ...hop(k, 30)], pressed: every(k, 30, 'jump') }),
  'double jump': (k) => ({ down: [...run, 'jump'], pressed: k % 70 === 0 || k % 70 === 22 ? ['jump'] : [] }),
  'jump + air dash': (k) => ({ down: [...run, 'jump'], pressed: k % 80 === 0 || k % 80 === 26 ? ['jump'] : k % 80 === 40 ? ['dodge'] : [] }),
  'roll at it': (k) => ({ down: f, pressed: every(k, 24, 'dodge') }),
  'wall-run': (k, c) => ({ down: [...run, 'jump'], pressed: every(k, 45, 'jump'), yaw: c.side * (0.5 + 0.8 * (((k / 90) | 0) % 2)) }),
  'wall kicks': (k, c) => ({ down: [...f, 'jump'], pressed: every(k, 9, 'jump'), yaw: c.side * ((((k / 9) | 0) % 2) * 2 - 1) * 1.2 }),
  'light swipes': (k) => ({ down: f, pressed: every(k, 8, 'attack') }),
  'air swipes and drops': (k) => ({ down: [...f, 'jump'], pressed: [...every(k, 50, 'jump'), ...(k % 50 > 10 ? every(k, 9, 'attack') : [])] }),
  'heavy strokes': (k) => ({ down: f, pressed: every(k, 20, 'heavy') }),
  'charge spin': (k) => ({ down: k % 80 < 60 ? ['forward', 'attack'] : f, pressed: every(k, 80, 'attack') }),
  'rush slash': (k) => ({ down: run, pressed: k % 60 > 40 ? every(k, 5, 'attack') : [] }),
  'berserk rush': (k) => ({ down: run, pressed: k === 2 ? ['ability1'] : k % 60 > 40 ? every(k, 5, 'attack') : [] }),
  'phase at it': (k) => ({ down: f, pressed: every(k, 32, 'ability3') }),
  'jump + phase': (k) => ({ down: [...run, 'jump'], pressed: k % 110 === 0 || k % 110 === 40 ? ['jump'] : k % 110 === 32 || k % 110 === 78 ? ['ability3'] : k % 110 === 79 ? ['dodge'] : [] }),
  'random mash': (_k, c) => ({ down: [...(c.rng.chance(0.9) ? run : f), ...(c.rng.chance(0.5) ? (['jump'] as Action[]) : [])], pressed: (['jump', 'dodge', 'attack', 'heavy', 'ability3'] as Action[]).filter(() => c.rng.chance(0.07)), yaw: c.rng.range(-1.2, 1.2) }),
};

export function kit(phase: boolean, berserk = phase) {
  const k = createCombatKit();
  if (phase) k.combat.ab.grant('phase');
  if (berserk) k.combat.ab.grant('berserk');
  return k.combat;
}
