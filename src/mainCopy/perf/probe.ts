// Frame-timing probe: per-frame wall interval, CPU time per system, GPU time per pass (EXT_disjoint_timer_query_webgl2),
// renderer.info totals, JS heap (GC drops), long tasks / long animation frames, and first-use events (new shader
// programs, new textures). Fixed-capacity typed arrays: recording a frame allocates nothing.
import { ProgramFrames } from './programs';

export const CHANNELS = [
  'frame', // rAF interval (ms) — what the player sees
  'cpu', // the loop's own work this frame (fixed steps + render hook)
  'step', // all fixed sim steps this frame
  'steps', // count of fixed steps this frame
  'player', // the player's update (movement + its physics)
  'ai', // every non-player actor's update (AI + its physics + nav)
  'physics', // PhysicsWorld queries (outermost calls only), across all actors — overlaps player / ai
  'chars', // CharacterRenderer.sync + syncProjectiles (animation mixers, skinning prep, scarf cloth)
  'world', // WorldRenderer.update (grove bending, culling, leaves, fog)
  'vfx', // VfxSystem.update + drawScreen
  'hud', // Hud.update + draw
  'scene', // CPU of renderer.render(scene) — culling, sorting, uniform upload, draw submission, shadow map
  'shadow', // CPU of the shadow map pass (inside 'scene')
  'post', // CPU of the post passes (post.render minus the scene render)
  'gpuScene', // GPU time of the whole frame's post render (scene + shadow map + every post pass); with &gpuspan=0 the scene render only
  'gpuPost', // with &gpuspan=0 only: GPU time of the other render calls (summed per call — over-counts on ANGLE / Metal)
  'calls', // draw calls this frame (all passes)
  'tris', // triangles this frame (all passes)
  'programs', // shader programs alive
  'textures', // textures alive
  'heap', // used JS heap (MB)
] as const;
export type Channel = (typeof CHANNELS)[number];
const CH = Object.fromEntries(CHANNELS.map((c, i) => [c, i])) as Record<Channel, number>;

export interface FrameEvent {
  frame: number;
  t: number; // performance.now() at frame end
  /** 'program' frame events: the created programs' three.js cache keys */
  keys?: string[];
  /** 'program' frame events: net cache growth this frame (creations minus evictions) */
  net?: number;
  /** 'program' render events: each program a draw created, with the object that drew it */
  created?: { key: string; label: string; object: string }[];
  kind: 'program' | 'texture' | 'gc' | 'longtask' | 'note';
  detail: string;
  ms?: number;
  /** 'program' events: programs added to three's cache this frame (the frame summary; render-call attributions of the
   *  same growth carry no count) */
  added?: number;
}

interface GpuQuery {
  q: WebGLQuery;
  frame: number;
  ch: number;
}

export class Probe {
  readonly capacity: number;
  readonly data: Float32Array[];
  count = 0; // frames recorded (monotonic)
  private cur: Float64Array;
  events: FrameEvent[] = [];
  longFrames: { start: number; duration: number; blocking: number; scripts: { src: string; fn: string; ms: number; invoker: string }[] }[] = [];
  private programFrames = new ProgramFrames();
  /** three's program-cache size at the last recorded frame (kept outside the ring: a window reads its baseline here
   *  when it opens, so a long window cannot lose it to the ring wrapping); -1 before the first */
  lastProgramCount = -1;
  private lastTextures = -1;
  private lastHeap = 0;
  allocMB = 0; // summed positive heap deltas (allocation estimate)
  gcDrops = 0;
  // GPU timing
  private gl: WebGL2RenderingContext | null = null;
  private ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null = null;
  private pool: WebGLQuery[] = [];
  private pending: GpuQuery[] = [];
  private active: GpuQuery | null = null;
  gpuDisjoint = 0;
  enabled = true;
  /** set by the scripted run: tags events with where the camera is */
  where = '';

  constructor(capacity = 60 * 60 * 10) {
    this.capacity = capacity;
    this.data = CHANNELS.map(() => new Float32Array(capacity));
    this.cur = new Float64Array(CHANNELS.length);
    this.observe();
  }

  /** index of the frame being accumulated */
  get frame(): number {
    return this.count;
  }

  add(ch: Channel, ms: number): void {
    this.cur[CH[ch]] += ms;
  }
  set(ch: Channel, v: number): void {
    this.cur[CH[ch]] = v;
  }

  note(detail: string): void {
    this.events.push({ frame: this.count, t: performance.now(), kind: 'note', detail });
  }

  /** Commit the accumulating frame. `info` = renderer.info (programs / textures read here). */
  endFrame(frameMs: number, info?: { programs?: unknown[] | null; memory: { textures: number } }): void {
    const c = this.cur;
    c[CH.frame] = frameMs;
    const now = performance.now();
    if (info) {
      const progs = info.programs?.length ?? 0;
      const tex = info.memory.textures;
      // programs CREATED this frame are found by identity (the cache can evict one and create another in the same frame:
      // its length is not a creation count); net growth is kept as its own number
      const diff = this.programFrames.next(info.programs ?? []);
      this.lastProgramCount = progs;
      if (diff && diff.created.length)
        this.events.push({
          frame: this.count,
          t: now,
          kind: 'program',
          added: diff.created.length,
          net: diff.net,
          detail: `+${diff.created.length} programs created (cache ${progs}, net ${diff.net >= 0 ? '+' : ''}${diff.net}: ${diff.created.map((p) => p.label).join(', ')}) ${this.where}`,
          ms: frameMs,
          keys: diff.created.map((p) => p.key),
        });
      if (this.lastTextures >= 0 && tex > this.lastTextures)
        this.events.push({ frame: this.count, t: now, kind: 'texture', detail: `+${tex - this.lastTextures} textures (${tex}) ${this.where}`, ms: frameMs });
      this.lastTextures = tex;
      c[CH.programs] = progs;
      c[CH.textures] = tex;
    }
    const mem = (performance as { memory?: { usedJSHeapSize: number } }).memory;
    if (mem) {
      const mb = mem.usedJSHeapSize / 1048576;
      c[CH.heap] = mb;
      if (this.lastHeap) {
        const d = mb - this.lastHeap;
        if (d > 0) this.allocMB += d;
        else if (d < -1) {
          this.gcDrops++;
          this.events.push({ frame: this.count, t: now, kind: 'gc', detail: `heap ${this.lastHeap.toFixed(1)} → ${mb.toFixed(1)} MB ${this.where}`, ms: frameMs });
        }
      }
      this.lastHeap = mb;
    }
    const i = this.count % this.capacity;
    for (let k = 0; k < c.length; k++) {
      this.data[k][i] = c[k];
      c[k] = 0;
    }
    this.count++;
    this.pollGpu();
  }

  /** Frames available in the ring (oldest first via `at`). */
  get length(): number {
    return Math.min(this.count, this.capacity);
  }
  /** Value of channel `ch` for the k-th frame from the oldest retained. */
  at(ch: Channel, k: number): number {
    const start = this.count - this.length;
    return this.data[CH[ch]][(start + k) % this.capacity];
  }
  /** Copy a channel's last `n` frames (or all retained). */
  series(ch: Channel, from = 0, to = this.count): Float32Array {
    const lo = Math.max(from, this.count - this.length);
    const out = new Float32Array(Math.max(0, to - lo));
    for (let f = lo; f < to; f++) out[f - lo] = this.data[CH[ch]][f % this.capacity];
    return out;
  }
  value(ch: Channel, frame: number): number {
    return this.data[CH[ch]][frame % this.capacity];
  }

  reset(): void {
    this.count = 0;
    this.events.length = 0;
    this.longFrames.length = 0;
    this.allocMB = 0;
    this.gcDrops = 0;
    this.cur.fill(0);
  }

  // ---- GPU timer queries ------------------------------------------------------------------------------------------

  attachGl(gl: WebGL2RenderingContext): boolean {
    if (this.gl) return !!this.ext;
    this.gl = gl;
    this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as never;
    return !!this.ext;
  }
  get gpuTiming(): boolean {
    return !!this.ext;
  }
  /** Begin a GPU timing span for channel `ch` (ignored when one is already open: queries cannot nest). */
  gpuBegin(ch: 'gpuScene' | 'gpuPost'): boolean {
    const gl = this.gl;
    if (!gl || !this.ext || this.active || !this.enabled) return false;
    const q = this.pool.pop() ?? gl.createQuery();
    if (!q) return false;
    gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q);
    this.active = { q, frame: this.count, ch: CH[ch] };
    return true;
  }
  /** Run `fn` inside a GPU span for `ch` (when one can open), closing it even if `fn` throws. */
  gpuSpan<T>(ch: 'gpuScene' | 'gpuPost', fn: () => T): T {
    const open = this.gpuBegin(ch);
    try {
      return fn();
    } finally {
      if (open) this.gpuEnd();
    }
  }
  gpuEnd(): void {
    const gl = this.gl;
    if (!gl || !this.ext || !this.active) return;
    gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.pending.push(this.active);
    this.active = null;
  }
  private pollGpu(): void {
    const gl = this.gl;
    if (!gl || !this.ext || !this.pending.length) return;
    // A disjoint (GPU reset, power-state or clock change) invalidates EVERY query in flight, finished or not; reading the
    // flag clears it, so a query still pending now would be published as valid on a later poll. Drop them all.
    if (gl.getParameter(this.ext.GPU_DISJOINT_EXT)) {
      for (const p of this.pending) {
        this.gpuDisjoint++;
        if (gl.getQueryParameter(p.q, gl.QUERY_RESULT_AVAILABLE)) this.pool.push(p.q);
        else gl.deleteQuery(p.q); // its result may still land: never reuse it
      }
      this.pending.length = 0;
      return;
    }
    let w = 0;
    for (let r = 0; r < this.pending.length; r++) {
      const p = this.pending[r];
      if (!gl.getQueryParameter(p.q, gl.QUERY_RESULT_AVAILABLE)) {
        this.pending[w++] = p;
        continue;
      }
      const ns = gl.getQueryParameter(p.q, gl.QUERY_RESULT) as number;
      if (this.count - p.frame < this.capacity) this.data[p.ch][p.frame % this.capacity] += ns / 1e6;
      this.pool.push(p.q);
    }
    this.pending.length = w;
  }

  // ---- long tasks / long animation frames -------------------------------------------------------------------------

  private observe(): void {
    if (typeof PerformanceObserver === 'undefined') return;
    const types = PerformanceObserver.supportedEntryTypes ?? [];
    if (types.includes('long-animation-frame')) {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as unknown as LoafEntry[]) {
          if (this.longFrames.length > 2000) break;
          this.longFrames.push({
            start: e.startTime,
            duration: e.duration,
            blocking: e.blockingDuration ?? 0,
            scripts: (e.scripts ?? []).map((s) => ({ src: shortSrc(s.sourceURL), fn: s.sourceFunctionName || '', ms: s.duration, invoker: s.invoker || '' })),
          });
          this.events.push({ frame: this.count, t: e.startTime, kind: 'longtask', detail: `long frame ${e.duration.toFixed(0)} ms ${this.where}`, ms: e.duration });
        }
      }).observe({ type: 'long-animation-frame', buffered: true });
    } else if (types.includes('longtask')) {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) this.events.push({ frame: this.count, t: e.startTime, kind: 'longtask', detail: `long task ${e.duration.toFixed(0)} ms ${this.where}`, ms: e.duration });
      }).observe({ type: 'longtask', buffered: true });
    }
  }
}

interface LoafEntry {
  startTime: number;
  duration: number;
  blockingDuration?: number;
  scripts?: { sourceURL: string; sourceFunctionName: string; duration: number; invoker: string }[];
}

function shortSrc(url: string): string {
  try {
    const u = new URL(url);
    return u.pathname.replace(/^\/(src\/)?/, '').replace(/\?.*$/, '');
  } catch {
    return url;
  }
}
