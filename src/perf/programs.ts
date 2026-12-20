// Which shader programs are NEW, and which draw made them. Three's program cache can evict a program (its last user
// disposed) in the same frame it creates another, so "the cache grew by N" is not "N programs were created": [A,B] →
// [B,C] grew by 0 yet created C. New programs are therefore found by IDENTITY (in the cache now, not before), and a
// draw's program is recorded — cache key and object together — the moment a draw first uses a program nobody has seen.
// Net cache growth stays a separate number.

export interface ProgramLike {
  cacheKey?: string;
  type?: string;
  name?: string;
}

export interface CreatedProgram {
  key: string;
  /** material type / ShaderMaterial name of the program */
  label: string;
}

/** Programs in `now` that were not in `before` (by identity), in cache order. */
export function newPrograms(before: ReadonlySet<unknown>, now: readonly unknown[]): unknown[] {
  const out: unknown[] = [];
  for (const p of now) if (!before.has(p)) out.push(p);
  return out;
}

export const programLabel = (p: unknown): string => {
  const g = p as ProgramLike;
  return `${g.type ?? '?'}${g.name ? ':' + g.name : ''}`;
};

const UNCHANGED: { created: CreatedProgram[]; net: number } = Object.freeze({ created: [], net: 0 }) as never;

/** Per-frame view of three's program cache: what was created (by identity) and the net growth, frame by frame. An
 *  unchanged cache (the usual frame) is recognised element by element and allocates nothing. */
export class ProgramFrames {
  private prev: unknown[] | null = null;
  /** Compare the cache with the previous frame's; the first call only records it (nothing is "created" at start). */
  next(now: readonly unknown[]): { created: CreatedProgram[]; net: number } | null {
    const prev = this.prev;
    if (!prev) {
      this.prev = now.slice();
      return null;
    }
    if (prev.length === now.length) {
      let same = true;
      for (let i = 0; i < now.length && same; i++) same = prev[i] === now[i];
      if (same) return UNCHANGED;
    }
    const created = newPrograms(new Set(prev), now).map((p) => ({ key: String((p as ProgramLike).cacheKey ?? ''), label: programLabel(p) }));
    const net = now.length - prev.length;
    this.prev = now.slice();
    return { created, net };
  }
}

export interface DrawCreation {
  key: string;
  label: string;
  /** who drew it: the object's path, material, pass (shadow) and instance count */
  object: string;
}

/**
 * Attribution at draw time. `beginRender(cache)` marks every program already in the cache as seen (programs compiled
 * between renders — compileAsync, the warm-up's compile step — are not a draw's doing); `afterDraw(program, who)`
 * records a program the first time any draw uses it, with the object that drew it. A program evicted and recreated is
 * a new object, so it is caught again.
 */
export class DrawPrograms {
  private seen = new Set<unknown>();
  private hits: DrawCreation[] = [];
  private objs: unknown[] = [];
  beginRender(cache: readonly unknown[]): void {
    for (const p of cache) this.seen.add(p);
    if (this.hits.length) this.hits = [];
    if (this.objs.length) this.objs = [];
  }
  afterDraw(program: unknown, who: () => string): void {
    if (!program || this.seen.has(program)) return;
    this.seen.add(program);
    this.hits.push({ key: String((program as ProgramLike).cacheKey ?? ''), label: programLabel(program), object: who() });
    this.objs.push(program);
  }
  /** The programs this render call's draws created (since beginRender), with who drew them. */
  created(): readonly DrawCreation[] {
    return this.hits;
  }
  /** The same programs as objects (to find the scene materials they belong to). */
  createdPrograms(): readonly unknown[] {
    return this.objs;
  }
  /** Forget programs that left the cache (so the seen set does not grow without bound). */
  prune(cache: readonly unknown[]): void {
    if (this.seen.size <= cache.length * 2) return;
    this.seen = new Set(cache);
  }
}
