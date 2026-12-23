// Turn a Probe recording into a benchmark report (JSON-able): frame stats, CPU / GPU per system, renderer totals,
// every hitch with its cause candidates (the system that blew its budget, shaders compiled / textures uploaded / a GC
// drop in the same frame, where on the route), and long-animation-frame script attribution.
import { CHANNELS, type Channel, type FrameEvent, type Probe } from './probe';
import { channelStats, summarize, type FrameStats } from './stats';

export const SYSTEMS: Channel[] = ['step', 'player', 'ai', 'physics', 'chars', 'world', 'vfx', 'hud', 'scene', 'shadow', 'post', 'cpu', 'gpuScene', 'gpuPost'];

export interface Hitch {
  frame: number;
  ms: number;
  where: string;
  cpu: number;
  steps: number;
  /** the systems' ms this frame, biggest first */
  top: [Channel, number][];
  events: string[];
}

export interface PerfReport {
  label: string;
  frames: FrameStats;
  /** frames after the first `warmupS` seconds of play */
  steady: FrameStats;
  systems: Record<string, { mean: number; p95: number; p99: number; max: number }>;
  renderer: { callsMean: number; callsMax: number; trisMeanK: number; trisMaxK: number; programs: number; textures: number };
  /** shader programs in the window: CREATED (new by identity, summed over the frames that created any) and the NET
   *  change of three's program cache (its size at the window's last frame minus its size when the window opened —
   *  evictions in any frame included). null when the baseline is unknown (none passed, and its ring slot overwritten). */
  programs: { created: number; net: number | null };
  heap: { startMB: number; endMB: number; allocMBps: number; gcDrops: number };
  hitches: Hitch[];
  events: FrameEvent[];
  longFrames: Probe['longFrames'];
  gpuTiming: boolean;
  durationS: number;
  /** `&until=`: the section whose ENTRY ends the run, and whether the run got there */
  until?: { query: string; section: string; entryAt: number; reached: boolean; frame: number };
  /** scripted fight activity during the window (events counted while the window was open) */
  fight?: Record<string, unknown>;
}

/**
 * @param programsBefore three's program-cache size when the window opened (`probe.lastProgramCount` read at that
 *   moment). Pass it: the ring keeps only `capacity` frames, so a long window's pre-window frame can be overwritten.
 *   Without it the baseline is read from the ring when that frame is still retained, else the net change is null.
 */
export function buildReport(p: Probe, from: number, to: number, label: string, where: (frame: number) => string, warmupS = 2, programsBefore?: number): PerfReport {
  const frame = p.series('frame', from, to);
  const n = frame.length;
  let acc = 0;
  let warm = 0;
  while (warm < n && acc < warmupS * 1000) acc += frame[warm++];
  const systems: PerfReport['systems'] = {};
  for (const ch of SYSTEMS) systems[ch] = channelStats(p.series(ch, from, to));
  const calls = p.series('calls', from, to);
  const tris = p.series('tris', from, to);
  const heap = p.series('heap', from, to);
  let durMs = 0;
  for (let i = 0; i < n; i++) durMs += frame[i];
  const hitches: Hitch[] = [];
  const evByFrame = new Map<number, string[]>();
  const events = p.events.filter((e) => e.frame >= from && e.frame < to);
  for (const e of events) {
    if (e.kind === 'longtask' || e.kind === 'note') continue;
    const l = evByFrame.get(e.frame) ?? [];
    l.push(`${e.kind}: ${e.detail}`);
    evByFrame.set(e.frame, l);
  }
  for (let i = 0; i < n; i++) {
    const ms = frame[i];
    if (ms <= 33.4) continue;
    const f = from + i;
    const top = (['player', 'ai', 'chars', 'world', 'vfx', 'hud', 'scene', 'shadow', 'post', 'gpuScene', 'gpuPost'] as Channel[])
      .map((ch) => [ch, p.value(ch, f)] as [Channel, number])
      .filter(([, v]) => v > 1)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4);
    // a stall often shows up one frame late (the compile / upload happens in the previous frame's work)
    const evs = [...(evByFrame.get(f) ?? []), ...(evByFrame.get(f - 1) ?? []).map((s) => `(prev frame) ${s}`)];
    hitches.push({ frame: f, ms, where: where(f), cpu: p.value('cpu', f), steps: p.value('steps', f), top, events: evs });
  }
  const mean = (a: Float32Array) => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
  const max = (a: Float32Array) => a.reduce((s, v) => Math.max(s, v), 0);
  return {
    label,
    frames: summarize(frame),
    steady: summarize(frame.subarray(warm)),
    systems,
    programs: {
      created: events.reduce((n, e) => n + (e.kind === 'program' && e.net !== undefined ? (e.added ?? 0) : 0), 0),
      net: programsNet(p, from, to, programsBefore),
    },
    renderer: {
      callsMean: mean(calls),
      callsMax: max(calls),
      trisMeanK: mean(tris) / 1000,
      trisMaxK: max(tris) / 1000,
      programs: p.value('programs', to - 1),
      textures: p.value('textures', to - 1),
    },
    heap: { startMB: heap[0] ?? 0, endMB: heap[n - 1] ?? 0, allocMBps: 0, gcDrops: events.filter((e) => e.kind === 'gc').length },
    hitches,
    events,
    longFrames: p.longFrames,
    gpuTiming: p.gpuTiming,
    durationS: durMs / 1000,
  };
}

/** Channels exported for CSV / plotting. */
export function framesCsv(p: Probe, from: number, to: number): string {
  const rows = [CHANNELS.join(',')];
  for (let f = from; f < to; f++) rows.push(CHANNELS.map((c) => p.value(c, f).toFixed(3)).join(','));
  return rows.join('\n');
}

/** The window's net program-cache change: end minus the baseline at window open (see buildReport). */
function programsNet(p: Probe, from: number, to: number, before: number | undefined): number | null {
  if (to <= from) return 0;
  const end = p.value('programs', to - 1);
  if (before !== undefined && before >= 0) return end - before;
  const retained = from - 1 >= Math.max(0, p.count - p.capacity); // the pre-window frame is still in the ring
  if (from > 0 && retained) return end - p.value('programs', from - 1);
  return null;
}
