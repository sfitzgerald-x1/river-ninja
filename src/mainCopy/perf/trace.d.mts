// Types for trace.mjs (a node script; the tests import its pure parts).
export class TraceScanner {
  constructor(onEvent: (e: Record<string, unknown>) => boolean, opts?: { want?: RegExp; maxEventBytes?: number });
  push(chunk: string): void;
  end(): { events: number; kept: number; truncated: boolean; skippedLarge: number; badJson: number; partial: boolean };
}
export function overlap(s: number, e: number, a: number, b: number): number;
export interface Collector {
  /** true when the event was used (counted as kept) */
  onEvent(e: Record<string, unknown>): boolean;
  readonly rafs: Map<string, unknown>;
  readonly phasesDropped: number;
}
export function collector(opts?: { maxPhases?: number }): Collector;
export interface LongFrame {
  at: number;
  ms: number;
  callbackMs: number;
  gcMs: number;
  phases: [string, number][];
}
export interface TraceReport {
  mainThread: string;
  callbacks: number;
  longFrames: LongFrame[];
  gc: { minor: number; minorMs: number; minorMax: number; major: number; majorMs: number; majorMax: number; inLongMs: number; biggest: { name: string; ms: number; at: number; inLongMs: number }[] };
  self: [string, number][];
  selfLong: [string, number][];
  fileLong: [string, number][];
  phasesDropped: number;
}
export function analyze(col: Collector, opts?: { longMs?: number; top?: number }): TraceReport;
export function loadTrace(path: string): Promise<{ col: Collector; info: ReturnType<TraceScanner['end']> }>;
export function analyzeTrace(path: string, opts?: { longMs?: number; top?: number }): Promise<{ info: ReturnType<TraceScanner['end']>; report: TraceReport }>;
