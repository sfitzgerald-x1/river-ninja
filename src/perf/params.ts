// Timing inputs of the perf page's scripted run (?run=1), read from the query and validated up front: a non-finite or
// out-of-range value (`tail=oops`, `speed=-1`, `deadline=Infinity`) is an error before any window opens, never a NaN
// that silently disables the run's finish test or its deadline.
import { FAR_VARIANTS, type FarVariant } from './farField';

export interface RunParams {
  /** m/s along the route (0 = stand still: the deadline ends the run) */
  speed: number;
  /** look-around amplitude (0 = none) */
  look: number;
  /** seconds held at the route's end */
  tail: number;
  /** seconds standing at the spawn turning round (0 = run the route) */
  hold: number;
  /** synthetic dense foliage density (0 = none) */
  foliage: number;
  /** the page's own deadline in seconds (null = computed from the route) */
  deadline: number | null;
  /** hold mode: stand 6 m from the arena's boss (following it) instead of at the spawn, so the fight runs */
  engage: boolean;
  /** hold mode: a FIXED camera yaw (radians; 0 looks along +Z, π south) instead of turning round; null = turn */
  lookYaw: number | null;
  /** record the main pass's draws / triangles by owner at the frame with the most draw calls (src/perf/census.ts) */
  census: boolean;
  /** the level's far ground (`Level.farTerrain`) replaced by a costing variant (src/perf/farField.ts); 'stock' = as the game */
  far: FarVariant;
  /** hold mode: stand at x, z (a validated pose on the floor nearest y, else the start's height) instead of the start */
  stand: { x: number; z: number; y?: number } | null;
  /** scripted key presses (`&keys=KeyR@2/3,KeyX@5`: code @ first sim second [/ repeat every n s]), 0.15 s each */
  keys: KeyPress[];
}

export interface KeyPress {
  code: string;
  at: number;
  every: number | null;
}

/**
 * Codes a key script may press: the game's held bindings (src/core/input.ts KEYMAP) except pause / debug (they would
 * stop the run) and toggles (KeyC: a toggle has no hold). A test checks each is still bound there.
 */
export const SCRIPT_ACTIONS: Readonly<Record<string, string>> = {
  KeyW: 'forward',
  ArrowUp: 'forward',
  KeyS: 'back',
  ArrowDown: 'back',
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  Space: 'jump',
  ShiftLeft: 'dodge',
  KeyE: 'throw',
  ControlLeft: 'sneak',
  KeyQ: 'lock',
  KeyX: 'ability1',
  KeyR: 'ability2',
  KeyF: 'ability3',
};
export const SCRIPTABLE_KEYS: readonly string[] = Object.keys(SCRIPT_ACTIONS);

/** `KeyR@2/3,KeyX@5` → presses. Every bad item is an error: empty entries, codes the game does not bind (or that
 *  would pause it), bad times. Times count from when gameplay accepts input (after the spawn-in), not from the window. */
export function parseKeys(raw: string, errors: string[]): KeyPress[] {
  const out: KeyPress[] = [];
  if (raw.trim() === '') return out;
  raw.split(',').forEach((part, i) => {
    const item = part.trim();
    if (!item) {
      errors.push(`&keys entry ${i + 1} is empty`);
      return;
    }
    const m = /^([A-Za-z][A-Za-z0-9]*)@([0-9.eE+-]+)(?:\/([0-9.eE+-]+))?$/.exec(item);
    const at = m ? Number(m[2]) : NaN;
    const every = m?.[3] !== undefined ? Number(m[3]) : null;
    if (!m || !Number.isFinite(at) || at < 0 || (every !== null && !(Number.isFinite(every) && every >= 0.3))) {
      errors.push(`&keys item ${JSON.stringify(item)} must be Code@seconds[/every ≥ 0.3]`);
      return;
    }
    if (!SCRIPTABLE_KEYS.includes(m[1])) {
      errors.push(`&keys item ${JSON.stringify(item)}: ${m[1]} is not a scriptable game key (${SCRIPTABLE_KEYS.join(' ')})`);
      return;
    }
    out.push({ code: m[1], at, every });
  });
  return out;
}

/** A press of `k` is held at t (0.15 s presses)? */
export function keyHeldAt(k: KeyPress, t: number): boolean {
  if (t < k.at) return false;
  const local = k.every ? (t - k.at) % k.every : t - k.at;
  return local < 0.15;
}

/** One key state per game ACTION: entries for the same action MERGE — the same code twice, or aliases such as KeyW and
 *  ArrowUp, which the game folds into one `forward` flag — held while any of them is, and sent as one canonical code (the
 *  first used). So an overlapping entry's release can never cut another's hold short, and a press is counted once per
 *  rising edge. */
export function keyGroups(keys: readonly KeyPress[]): { action: string; code: string; presses: KeyPress[] }[] {
  const by = new Map<string, { action: string; code: string; presses: KeyPress[] }>();
  for (const k of keys) {
    const action = SCRIPT_ACTIONS[k.code] ?? k.code;
    const g = by.get(action);
    if (g) g.presses.push(k);
    else by.set(action, { action, code: k.code, presses: [k] });
  }
  return [...by.values()];
}

export function codeHeldAt(g: { presses: readonly KeyPress[] }, t: number): boolean {
  for (const k of g.presses) if (keyHeldAt(k, t)) return true;
  return false;
}

// (an invalid &far or a malformed &stand is IGNORED with a warning — the default extent / pose — never a startup abort)
function farParam(v: string | null, warnings: string[]): FarVariant {
  if (v === null) return 'stock';
  if ((FAR_VARIANTS as readonly string[]).includes(v)) return v as FarVariant;
  warnings.push(`&far="${v}" ignored (one of ${FAR_VARIANTS.join(', ')}): the stock far ground`);
  return 'stock';
}
function standParam(v: string | null, warnings: string[]): { x: number; z: number; y?: number } | null {
  if (v === null) return null;
  const t = v.split(',').map((s) => s.trim());
  const m = t.map(Number);
  // every token non-blank (Number('') is 0) and finite; two or three of them
  if ((t.length === 2 || t.length === 3) && t.every((s) => s !== '') && m.every(Number.isFinite))
    return t.length === 3 ? { x: m[0], z: m[1], y: m[2] } : { x: m[0], z: m[1] };
  warnings.push(`&stand="${v}" ignored (x,z or x,z,y — finite numbers): the default pose`);
  return null;
}

/** Read and check the run's timing inputs; `errors` lists every bad one (values fall back to the defaults there). */
export function readRunParams(q: URLSearchParams): { params: RunParams; errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = []; // inputs ignored (their defaults used); never fatal
  const num = (name: string, fallback: number, min: number, minOpen = false): number => {
    const raw = q.get(name);
    if (raw === null) return fallback;
    const v = raw.trim() === '' ? NaN : Number(raw);
    if (!Number.isFinite(v) || (minOpen ? v <= min : v < min)) {
      errors.push(`&${name}=${JSON.stringify(raw)} must be a finite number ${minOpen ? '>' : '≥'} ${min}`);
      return fallback;
    }
    return v;
  };
  const params: RunParams = {
    speed: num('speed', 9, 0),
    // (&look=today|aaa is World Art's renderer switch; pass through without error on the perf page)
    look: q.get('look') === 'today' || q.get('look') === 'aaa' ? 1 : num('look', 1, 0),
    tail: num('tail', 2, 0),
    hold: num('hold', 0, 0),
    // (a bare &foliage means density 1)
    foliage: q.has('foliage') && q.get('foliage') === '' ? 1 : num('foliage', 0, 0),
    deadline: q.has('deadline') ? num('deadline', 0, 0, true) || null : null,
    engage: q.get('engage') === '1',
    lookYaw: q.has('lookYaw') ? num('lookYaw', 0, -1e9) : null,
    census: q.get('census') === '1',
    far: farParam(q.get('far'), warnings),
    stand: standParam(q.get('stand'), warnings),
    keys: parseKeys(q.get('keys') ?? '', errors),
  };
  return { params, errors, warnings };
}

/** The longest a scripted run's window may stay open (s). */
export const MAX_DEADLINE_S = 1800;

/**
 * The deadline (s) for a run: the explicit one, else the hold + 60 s, else the expected run time + 60 s — every one
 * capped at MAX_DEADLINE_S here, in seconds, BEFORE any conversion (a finite 1e308 s would overflow to Infinity ms).
 */
export function runDeadline(p: RunParams, metresToGo: number): number {
  const s = p.deadline !== null ? p.deadline : p.hold > 0 ? p.hold + 60 : Math.max(0, metresToGo) / Math.max(0.5, p.speed) + p.tail + 60;
  return Math.min(MAX_DEADLINE_S, s);
}
