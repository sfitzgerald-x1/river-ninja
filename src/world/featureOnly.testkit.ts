// WHAT ONE FEATURE CHANGES: two levels compared record by record, every field of `Level`, any field added later too (Sol, 2026-12-22: a switch
// that changes something may still change more than it should). The caller expects the whole answer: a field he does not name must not differ.
//
// Lists whose records carry an `id` are matched by it: added, removed, changed, whether those in both keep their order, and whether an id
// stands twice. Anything else is one value: `.` says that it differs. No rounding, and no JSON (which takes NaN and Infinity for the same).
import type { Level } from '../core/contract';

export interface FieldDiff {
  added: unknown[];
  removed: unknown[];
  /** [id, the names of the fields that differ] */
  changed: [unknown, string[]][];
  /** something no id tells apart: the value itself, the order of the records in both, or an id used twice */
  other?: string;
}

export function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  const kind = Object.prototype.toString.call(a);
  if (kind !== Object.prototype.toString.call(b)) return false;
  if (kind === '[object Map]' || kind === '[object Set]') return same([...(a as Set<unknown>)], [...(b as Set<unknown>)]);
  if (Array.isArray(a) || ArrayBuffer.isView(a)) {
    const [p, q] = [a as unknown[], b as unknown[]];
    if (p.length !== q.length) return false;
    for (let i = 0; i < p.length; i++) if (!same(p[i], q[i])) return false;
    return true;
  }
  // (a field that is there and undefined is not the same as none)
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => Object.hasOwn(b, k) && same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

type Rec = Record<string, unknown> & { id: unknown };
const records = (v: unknown): v is Rec[] => Array.isArray(v) && v.length > 0 && v.every((q) => typeof q === 'object' && q !== null && 'id' in q);

function fieldDiff(a: unknown, b: unknown): FieldDiff | null {
  if (same(a, b)) return null;
  const none = (v: unknown) => v === undefined || (Array.isArray(v) && v.length === 0);
  if (!((records(a) || none(a)) && (records(b) || none(b)) && (records(a) || records(b)))) return { added: [], removed: [], changed: [], other: 'the value' };
  const la = (a ?? []) as Rec[], lb = (b ?? []) as Rec[];
  const ma = new Map(la.map((q) => [q.id, q])), mb = new Map(lb.map((q) => [q.id, q]));
  const out: FieldDiff = { added: lb.filter((q) => !ma.has(q.id)), removed: la.filter((q) => !mb.has(q.id)), changed: [] };
  const both = la.filter((q) => mb.has(q.id));
  for (const q of both) {
    const r = mb.get(q.id)!;
    const names = [...new Set([...Object.keys(q), ...Object.keys(r)])].filter((k) => Object.hasOwn(q, k) !== Object.hasOwn(r, k) || !same(q[k], r[k]));
    if (names.length) out.changed.push([q.id, names]);
  }
  if (ma.size !== la.length || mb.size !== lb.length) out.other = 'an id stands twice';
  else if (!same(both.map((q) => q.id), lb.filter((q) => ma.has(q.id)).map((q) => q.id))) out.other = 'the order';
  return out;
}

/** Every field that differs from `off` to `on`: `spawns` and `terrain` by their own fields, as 'spawns.enemies', 'terrain.heights'. */
export function levelDiff(off: Level, on: Level): Record<string, FieldDiff> {
  const flat = (l: Level): Map<string, unknown> => {
    const out = new Map<string, unknown>();
    for (const [k, v] of Object.entries(l)) {
      if (k === 'spawns' || k === 'terrain') for (const [n, w] of Object.entries(v as object)) out.set(`${k}.${n}`, w);
      else out.set(k, v);
    }
    return out;
  };
  const a = flat(off), b = flat(on);
  const out: Record<string, FieldDiff> = {};
  for (const k of new Set([...a.keys(), ...b.keys()])) {
    const d = fieldDiff(a.get(k), b.get(k));
    if (d) out[k] = d;
  }
  return out;
}

/** The same in short, for a message: 'checkpoints +3 -0 ~0' */
export const inShort = (d: Record<string, FieldDiff>): string[] =>
  Object.entries(d).map(([k, f]) => `${k} +${f.added.length} -${f.removed.length} ~${f.changed.length}${f.other ? ` (${f.other})` : ''}${f.changed.length ? ` ${f.changed.slice(0, 4).map(([id, n]) => `#${id}: ${n.join(' ')}`).join('; ')}` : ''}`);
