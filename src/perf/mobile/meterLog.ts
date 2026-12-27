// What the phone display (meter.ts) keeps and says: pure, so it can be tested without a phone.

/** The browser by the name on its icon. For the summary only: the game decides nothing by it. */
export function browserName(agent: string): string {
  const at = (re: RegExp, name: string) => { const m = re.exec(agent); return m ? `${name} ${m[1]}` : null; };
  return at(/SamsungBrowser\/([\d.]+)/, 'Samsung Internet') ?? at(/Firefox\/([\d.]+)/, 'Firefox') ?? at(/FxiOS\/([\d.]+)/, 'Firefox (iOS)') ?? at(/(?:EdgA|EdgiOS|Edg)\/([\d.]+)/, 'Edge')
    ?? at(/OPR\/([\d.]+)/, 'Opera') ?? at(/CriOS\/([\d.]+)/, 'Chrome (iOS)') ?? at(/; wv\).*Chrome\/([\d.]+)/, "another app's own window, Chrome") ?? at(/Chrome\/([\d.]+)/, 'Chrome') ?? at(/Version\/([\d.]+).*Safari/, 'Safari') ?? 'unknown browser';
}

/** One drawn picture. Times in ms. */
export interface Picture {
  /** when the next one began (ms, any clock) */
  at: number;
  /** until the next one began: what the player sees */
  ms: number;
  /** of that, the game's own work on the processor */
  work: number;
  /** fixed steps made for it */
  steps: number;
  /** the work's parts, in the order of `PARTS`; the rest is "other" */
  parts: readonly number[];
  running: boolean;
  /** a finger moved on the glass while it stood (Chrome on Android may raise the rate only then) */
  finger: boolean;
  /** dots per CSS pixel the 3D picture is drawn at */
  size: number;
  /** drawn at an even 30 (paceOn.ts) */
  paced?: boolean;
  /** where he stood on the map (m) */
  x?: number;
  z?: number;
}

/** A stretch of 50 ms and more in which the page's own thread did nothing but one picture ("long animation frame"). Times in ms. */
export interface Busy {
  /** when it began, by the clock of `Picture.at` */
  from: number;
  ms: number;
  /** of that: laying out and painting the page */
  page: number;
  /** its longest script and how long that ran ('' if none) */
  script: string;
}

export const PARTS = ['steps', 'figures', 'world', 'effects', 'HUD', 'drawing'] as const;

/** How long pictures stand, by the display rate they come nearest to. */
const RATES: readonly (readonly [string, number])[] = [['120', 10], ['90', 14], ['60', 20], ['40', 28], ['30', 40], ['slower', Infinity]];

/** Longer than this and the game was not on the screen (another tab, a locked phone): not a late picture. */
const AWAY = 1000;
/** Two pictures in a row whose times differ by more than this are seen as a jerk. */
const JERK = 5;
/** So many of the longest pictures are kept with all they were made of, no two of them within APART ms: one hitch is one entry. */
const WORST = 20;
const APART = 2000;
/** A clean-up of the memory is only told once the thread is free again: it may be this much late (ms). */
const TOLD_LATE = 150;
/** Busy stretches and clean-ups remembered until their picture is counted. */
const HEARD = 32;
/** A picture that stands longer than this is late for an even 30 (ms). */
const LATE = 40;
/** Pictures kept for the medians, per group: ten minutes at 60 a second. The oldest go first. */
const KEEP = 36000;

const quantile = (sorted: ArrayLike<number>, q: number): number => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] : 0);

class Group {
  readonly ms = new Float32Array(KEEP);
  n = 0;
  time = 0;
  work = 0;
  steps = 0;
  jerks = 0;
  worst = 0;
  readonly parts = new Float64Array(PARTS.length);
  /** how many pictures came at each rate: with the finger still, and moving */
  readonly rates = [new Uint32Array(RATES.length), new Uint32Array(RATES.length)];
  gpu = 0;
  gpuN = 0;
  constructor(readonly size: number, readonly running: boolean, readonly paced: boolean) {}

  add(p: Picture, before: number): void {
    this.ms[this.n++ % KEEP] = p.ms;
    this.time += p.ms;
    this.work += p.work;
    this.steps += p.steps;
    if (before > 0 && Math.abs(p.ms - before) > JERK) this.jerks++;
    this.worst = Math.max(this.worst, p.ms);
    for (let i = 0; i < this.parts.length; i++) this.parts[i] += p.parts[i] ?? 0;
    this.rates[p.finger ? 1 : 0][RATES.findIndex(([, max]) => p.ms <= max)]++;
  }

  lines(): string[] {
    const s = this.ms.slice(0, Math.min(this.n, KEEP)).sort(), n = this.n, avg = (v: number) => (v / n).toFixed(1);
    let other = this.work;
    for (const v of this.parts) other -= v;
    const share = (rates: Uint32Array) => {
      const all = rates.reduce((a, c) => a + c, 0);
      return [...rates].map((c, i) => [RATES[i][0], Math.round((100 * c) / Math.max(1, all))] as const).filter(([, v]) => v > 0).map(([r, v]) => `${r}: ${v}%`).join(', ') || '-';
    };
    return [
      `[${this.running ? 'running' : 'other'}, size ${this.size.toFixed(2)}${this.paced ? ', pace 30' : ''}] ${(this.time / 1000).toFixed(0)} s, picture ${quantile(s, 0.5).toFixed(1)}/${quantile(s, 0.95).toFixed(1)}/${this.worst.toFixed(0)} ms (median/95%/worst), jerks ${Math.round((100 * this.jerks) / n)}%`,
      `  rate, finger moving ${share(this.rates[1])} | still ${share(this.rates[0])}`,
      `  work ${avg(this.work)} ms (${PARTS.map((name, i) => `${name} ${avg(this.parts[i])}`).join(', ')}, other ${avg(Math.max(0, other))}), ${(this.steps / n).toFixed(2)} steps, graphics chip ${this.gpuN ? `${(this.gpu / this.gpuN).toFixed(1)} ms` : 'not reported'}`,
    ];
  }
}

/** ms of a picture that fell into a busy stretch (`Picture.at` is its end) */
const shared = (p: Picture, b: Busy | null): number => (b ? Math.max(0, Math.min(p.at, b.from + b.ms) - Math.max(p.at - p.ms, b.from)) : 0);

/** What probably held a long picture up. A guess by what the browser tells, and said as one. */
export function cause(p: Picture, busy: Busy | null, cleaned: boolean, hears: boolean): string {
  const most = p.ms * 0.6;
  if (p.work >= most) return "the game's own work";
  if (!hears) return 'unknown, this browser does not say';
  if (shared(p, busy) < most) return "not our thread: the graphics chip, the browser or the phone";
  if (busy!.page >= most) return 'the page being laid out and painted'; // (measured: before a clean-up, which may have been a small one beside it)
  return cleaned ? 'the memory being cleaned up' : 'our thread, outside the picture';
}

export class MeterLog {
  private readonly groups = new Map<string, Group>();
  /** per minute: how many pictures stood 0, 1, 2 … ms (the last: that and longer), so that nothing is made anew for a picture */
  private readonly minutes: { ms: number; n: number; late: number; stood: Uint16Array }[] = [];
  private begun = -1;
  private before = 0;
  private recent: Picture[] = [];
  /** the longest pictures, longest first, and what was usual in the second before each */
  private worst: { p: Picture; usual: number; busy: Busy | null; cleaned: boolean }[] = [];
  /** the browser tells of busy stretches (Chrome does): only then does silence mean that the thread was free */
  hears = false;
  private stretches: Busy[] = [];
  private cleanUps: number[] = [];
  private cleaned = 0;

  addBusy(b: Busy): void {
    this.stretches.push(b);
    if (this.stretches.length > HEARD) this.stretches.shift();
    this.explain();
  }
  addCleanUp(at: number): void {
    this.cleaned++;
    this.cleanUps.push(at);
    if (this.cleanUps.length > HEARD) this.cleanUps.shift();
    this.explain();
  }
  /** Both are told after the picture or before it is counted, so each longest picture looks for its own at either moment. */
  private explain(): void {
    for (const w of this.worst) {
      const from = w.p.at - w.p.ms;
      for (const b of this.stretches) if (shared(w.p, b) > shared(w.p, w.busy)) w.busy = b;
      w.cleaned ||= this.cleanUps.some((t) => t >= from && t <= w.p.at + TOLD_LATE);
    }
  }

  add(p: Picture): void {
    if (!(p.ms > 0) || p.ms > AWAY) {
      this.before = 0;
      this.recent.length = 0;
      return;
    }
    if (this.begun < 0) this.begun = p.at;
    this.group(p.size, p.running, !!p.paced).add(p, this.before);
    this.before = p.ms;
    const m = Math.floor((p.at - this.begun) / 60000), minute = (this.minutes[m] ??= { ms: 0, n: 0, late: 0, stood: new Uint16Array(201) });
    minute.ms += p.ms;
    minute.n++;
    if (p.ms > LATE) minute.late++;
    minute.stood[Math.min(200, Math.round(p.ms))]++;
    this.recent.push(p);
    this.remember(p);
    let old = 0;
    while (this.recent[old].at < p.at - 10000) old++;
    if (old > 120) this.recent.splice(0, old); // (in batches: not a shift of the whole list for every picture)
  }

  private remember(p: Picture): void {
    if (this.worst.length === WORST && p.ms <= this.worst[WORST - 1].p.ms) return;
    const near = this.worst.findIndex((w) => Math.abs(w.p.at - p.at) < APART);
    if (near >= 0) {
      if (this.worst[near].p.ms >= p.ms) return;
      this.worst.splice(near, 1);
    }
    const before: number[] = [];
    for (let i = this.recent.length - 2; i >= 0 && this.recent[i].at > p.at - p.ms - 1000; i--) before.push(this.recent[i].ms);
    this.worst.push({ p, usual: quantile(before.sort((a, b) => a - b), 0.5), busy: null, cleaned: false });
    this.worst.sort((a, b) => b.p.ms - a.p.ms);
    this.worst.length = Math.min(WORST, this.worst.length);
    this.explain();
  }

  /** "work" far under the picture's time: it waited for something outside the game. All parts long: the whole phone was slow. */
  private worstLines(): string[] {
    return this.worst.filter((w, i) => i < 3 || w.p.ms > LATE).flatMap(({ p, usual, busy, cleaned }) => {
      const other = p.parts.reduce((a, v) => a - v, p.work);
      return [`  at ${((p.at - this.begun) / 1000).toFixed(0)} s${p.x === undefined || p.z === undefined ? '' : ` (${p.x.toFixed(0)}, ${p.z.toFixed(0)})`}: ${p.ms.toFixed(0)} ms (usual then ${usual.toFixed(0)}), work ${p.work.toFixed(0)} (${PARTS.map((name, i) => `${name} ${(p.parts[i] ?? 0).toFixed(0)}`).join(', ')}, other ${Math.max(0, other).toFixed(0)}), ${p.steps} steps${p.paced ? ', pace 30' : ''}`,
        `    thread busy ${this.hears ? `${shared(p, busy).toFixed(0)} ms${busy ? ` (page ${busy.page.toFixed(0)}${busy.script ? `, longest script ${busy.script}` : ''})` : ''}` : 'unknown'}, memory ${cleaned ? 'cleaned up' : 'not cleaned up'} | probably ${cause(p, busy, cleaned, this.hears)}`];
    });
  }

  /** What the graphics chip took for one picture, known a few pictures later. */
  addGpu(ms: number, size: number, running: boolean, paced = false): void {
    const g = this.groups.get(this.key(size, running, paced));
    if (!g) return;
    g.gpu += ms;
    g.gpuN++;
  }

  /** For the panel: the last second, and the worst picture of the last ten. */
  now(): { ms: number; work: number; steps: number; worst: number; parts: number[] } {
    const last = this.recent[this.recent.length - 1], out = { ms: 0, work: 0, steps: 0, worst: 0, parts: PARTS.map(() => 0) };
    if (!last) return out;
    let n = 0;
    for (let i = this.recent.length - 1; i >= 0 && this.recent[i].at >= last.at - 10000; i--) {
      const p = this.recent[i];
      out.worst = Math.max(out.worst, p.ms);
      if (p.at < last.at - 1000) continue;
      n++;
      out.ms += p.ms;
      out.work += p.work;
      out.steps += p.steps;
      p.parts.forEach((v, k) => (out.parts[k] += v));
    }
    out.ms /= n;
    out.work /= n;
    out.steps /= n;
    out.parts = out.parts.map((v) => v / n);
    return out;
  }

  /** The text the copy button puts on the clipboard. */
  text(about: readonly string[]): string {
    const groups = [...this.groups.values()].filter((g) => g.n >= 30).sort((a, b) => Number(b.running) - Number(a.running) || b.size - a.size);
    const usual = (m: { n: number; stood: Uint16Array }) => { let ms = 0; for (let left = m.n / 2; (left -= m.stood[ms]) > 0; ) ms++; return ms; };
    const minutes = this.minutes.flatMap((m, i) => (m ? [`${i + 1}: ${usual(m)}, ${((100 * m.late) / m.n).toFixed(1)}%`] : []));
    const played = this.minutes.reduce((t, m) => t + (m?.ms ?? 0), 0) / 60000;
    // (one line block, short enough to read in a message)
    const worst = this.worstLines();
    return [...about, `played ${played.toFixed(1)} min`, ...groups.flatMap((g) => g.lines()), ...(worst.length ? ['longest pictures:', ...worst, `memory cleaned up ${this.cleaned} times`] : []), `usual picture (ms) and share over ${LATE} ms, by minute: ${minutes.join(' | ') || '-'}`].join('\n');
  }

  private key(size: number, running: boolean, paced: boolean): string {
    return `${size.toFixed(2)}${running ? 'r' : ''}${paced ? 'p' : ''}`;
  }
  private group(size: number, running: boolean, paced: boolean): Group {
    const k = this.key(size, running, paced);
    let g = this.groups.get(k);
    if (!g) this.groups.set(k, (g = new Group(size, running, paced)));
    return g;
  }
}
