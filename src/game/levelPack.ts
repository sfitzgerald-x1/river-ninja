// The prebuilt level file's compact form (prebuiltLevel.ts). Owned by the captain. LOSSLESS: `unpackLevel(packLevel(json))`
// is the same JSON value to the last bit and in the same key order; nothing is rounded. Three parts of a level are nearly
// all of its file, and only they are packed: `terrain.heights`, `decor` and `solids`. Everything else stays as plain JSON
// (`farTerrain` too: its heights are not whole millimetres, and packed they would be longer).
//  - heights: most are whole millimetres. Such a one is written as an integer, its difference in mm from what its west,
//    south and south-west neighbours predict; any other is written in full, as a string.
//  - decor, solids: a list of records is written as columns (each key once, not once per record).

/** One height or column entry: an integer (mm) or, for a number that is not whole mm, its full digits. */
type Coded = number | string;
/** A column of numbers as they are (`n`), or in mm (`m`), or as the step from the entry before, in mm (`d`) or whole (`w`:
 *  ids); of strings by index into a table (`t`, `i`); of records (`rows`); or of anything else, as it is (`v`). */
type Column = { n: number[] } | { m: Coded[] } | { d: Coded[] } | { w: number[] } | { t: string[]; i: number[] } | { rows: Rows } | { v: unknown[] };
/** Records as columns. `shapes`: the key lists that occur; `s`: each record's shape; `cols`: per key, its values in the
 *  records that have it. */
interface Rows {
  shapes: string[][];
  s: number[];
  /** Pairs, not an object. To the browser every object that begins with x has one shape with the { x, y, z } of a place, as long as they have
   *  as many fields. Put a list or a column under one x, and each write to ANY place in the game leaves a little rubbish behind (it was a fifth
   *  of all of it). So a plan with a list under x names x last. */
  cols: [string, Column][];
}
type Rec = Record<string, unknown>;

/** Integers up to this are counted from one another: sums of a few of them are still exact. */
const exact = (n: number): boolean => Number.isInteger(n) && Math.abs(n) <= 2 ** 50;
/** The mm of `v` when they give `v` back exactly, else null. */
function mmOf(v: number): number | null {
  const m = Math.round(v * 1000);
  return exact(m) && m / 1000 === v ? m : null;
}
/** `v` to the nearest mm: what the next entry is counted from (0 for a number too large to count from). */
const near = (v: number): number => {
  const m = Math.round(v * 1000);
  return exact(m) ? m : 0;
};
const isRec = (v: unknown): v is Rec => !!v && typeof v === 'object' && !Array.isArray(v);

/** The height (mm) that the plane through the neighbours already known gives vertex `i`; `mm`: every height before it. */
function predicted(mm: ArrayLike<number>, i: number, cols: number): number {
  const west = i % cols > 0;
  if (i < cols) return west ? mm[i - 1] : 0;
  return west ? mm[i - 1] + mm[i - cols] - mm[i - cols - 1] : mm[i - cols];
}
function packHeights(h: readonly number[], cols: number): Coded[] {
  const mm = h.map(near);
  return h.map((v, i) => (mmOf(v) === null ? String(v) : mm[i] - predicted(mm, i, cols)));
}
function unpackHeights(p: readonly Coded[], cols: number): number[] {
  const mm = new Float64Array(p.length);
  return p.map((c, i) => {
    if (typeof c === 'string') {
      const v = Number(c);
      mm[i] = near(v);
      return v;
    }
    return (mm[i] = predicted(mm, i, cols) + c) / 1000;
  });
}

function packColumn(vals: unknown[]): Column {
  if (vals.every((v) => typeof v === 'number')) {
    const n = vals as number[];
    const m = n.map((v) => mmOf(v) ?? String(v));
    const d = m.map((c, i) => (typeof c === 'string' || !i ? c : c - near(n[i - 1])));
    // (the shortest; by text length alone, so the same level always gives the same file)
    const forms: Column[] = [{ n }, { m }, { d }];
    if (n.every(exact)) forms.push({ w: n.map((v, i) => (i ? v - n[i - 1] : v)) });
    const size = forms.map((f) => JSON.stringify(f).length);
    return forms[size.indexOf(Math.min(...size))];
  }
  if (vals.every((v) => typeof v === 'string')) {
    const at = new Map<string, number>();
    const i = vals.map((v) => at.get(v) ?? (at.set(v, at.size), at.size - 1));
    return { t: [...at.keys()], i };
  }
  return vals.every(isRec) ? { rows: packRows(vals) } : { v: vals };
}
function unpackColumn(c: Column): unknown[] {
  if ('n' in c) return c.n;
  if ('m' in c) return c.m.map((q) => (typeof q === 'string' ? Number(q) : q / 1000));
  if ('d' in c) {
    let was = 0;
    return c.d.map((q) => {
      const v = typeof q === 'string' ? Number(q) : (was + q) / 1000;
      was = near(v);
      return v;
    });
  }
  if ('w' in c) {
    let was = 0;
    return c.w.map((q) => (was += q));
  }
  if ('i' in c) return c.i.map((q) => c.t[q]);
  return 'rows' in c ? unpackRows(c.rows) : c.v;
}

function packRows(recs: readonly Rec[]): Rows {
  const at = new Map<string, number>();
  const shapes: string[][] = [];
  const vals = new Map<string, unknown[]>();
  const s = recs.map((r) => {
    const keys = Object.keys(r);
    for (const k of keys) {
      const col = vals.get(k);
      if (col) col.push(r[k]);
      else vals.set(k, [r[k]]);
    }
    const id = keys.join('\n');
    let shape = at.get(id);
    if (shape === undefined) {
      at.set(id, (shape = shapes.length));
      shapes.push(keys);
    }
    return shape;
  });
  return { shapes, s, cols: [...vals].map(([k, v]) => [k, packColumn(v)]) };
}
function unpackRows(p: Rows): Rec[] {
  const cols = new Map(p.cols.map(([k, c]) => [k, { k, vals: unpackColumn(c), next: 0 }]));
  const shapes = p.shapes.map((keys) => keys.map((k) => cols.get(k)!));
  const recs = p.s.map((shape) => {
    const r: Rec = {};
    for (const c of shapes[shape]) {
      if (c.next >= c.vals.length) throw new Error(`packed ${c.k}: too few`);
      r[c.k] = c.vals[c.next++];
    }
    return r;
  });
  for (const c of cols.values()) if (c.next !== c.vals.length) throw new Error(`packed ${c.k}: too many`);
  return recs;
}

const LISTS = ['decor', 'solids'] as const;

/** The compact form of `level`, a level as plain JSON data (JSON.parse of its JSON: no undefined, no -0). */
export function packLevel(level: object): object {
  const out: Rec = { ...level };
  const t = out.terrain as Rec;
  out.terrain = { ...t, heights: { p: packHeights(t.heights as number[], t.cols as number) } };
  for (const k of LISTS) out[k] = packRows(out[k] as Rec[]);
  return out;
}
/** The level `packLevel` was given. A part that is not packed is left as it is, for the caller to check. */
export function unpackLevel(packed: object): object {
  const out: Rec = { ...packed };
  const t = out.terrain;
  if (isRec(t) && isRec(t.heights)) out.terrain = { ...t, heights: unpackHeights(t.heights.p as Coded[], t.cols as number) };
  for (const k of LISTS) if (isRec(out[k])) out[k] = unpackRows(out[k] as unknown as Rows);
  return out;
}
