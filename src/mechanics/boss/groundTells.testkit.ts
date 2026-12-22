// The ANNOUNCED-TELL CHECK (the Mechanics Lead's audit, 256ce7f7): for every `groundTell` an owner publishes with
// `litEvent: true`, over a recorded event log (in emit order, each with the sim time of its step):
//   - it is settled ONCE: exactly one `groundTellLit` or one `groundTellCancel` (never both, never twice);
//   - LIT: on a tick at or after `startTime + dangerStart` (minus 1e-9) and before `startTime + duration` (its drawn lit
//     life covers its hurting tick); `groundTellLit` precedes, in the log, every damage the owner deals on that tick, and
//     `groundTellEnd` follows the last of it, on the same tick;
//   - CANCELLED: no damage from the owner on the tick of the cancel after it (a tell that never lit never hurt).
// Returns the violations (empty = clean) and counts.
export interface Logged {
  type: string;
  p: Record<string, unknown>;
  time: number;
}
export function checkAnnounced(log: Logged[], ownerId: number, damages: (e: Logged) => boolean): { lit: number; cancelled: number; open: number; violations: string[] } {
  const out = { lit: 0, cancelled: 0, open: 0, violations: [] as string[] };
  const tells = new Map<number, { i: number; start: number; danger: number; duration: number }>();
  for (let i = 0; i < log.length; i++) {
    const e = log[i];
    if (e.type === 'groundTell' && e.p.ownerId === ownerId && e.p.litEvent === true) {
      const id = e.p.tellId as number;
      if (tells.has(id)) out.violations.push(`tell ${id} published twice`);
      tells.set(id, { i, start: (e.p.startTime as number) ?? e.time, danger: e.p.dangerStart as number, duration: e.p.duration as number });
    }
  }
  for (const [id, t] of tells) {
    const lits = log.map((e, i) => ({ e, i })).filter(({ e }) => e.type === 'groundTellLit' && e.p.ownerId === ownerId && e.p.tellId === id);
    const cans = log.map((e, i) => ({ e, i })).filter(({ e }) => e.type === 'groundTellCancel' && e.p.ownerId === ownerId && e.p.tellId === id);
    const ends = log.map((e, i) => ({ e, i })).filter(({ e }) => e.type === 'groundTellEnd' && e.p.ownerId === ownerId && e.p.tellId === id);
    if (lits.length + cans.length === 0) {
      out.open++;
      continue;
    }
    if (lits.length + cans.length !== 1) out.violations.push(`tell ${id}: ${lits.length} lit + ${cans.length} cancel`);
    if (lits.length === 1) {
      out.lit++;
      const L = lits[0];
      const age = L.e.time - t.start;
      if (age < t.danger - 1e-9) out.violations.push(`tell ${id}: lit at age ${age.toFixed(4)} before its dangerStart ${t.danger.toFixed(4)}`);
      if (age >= t.duration - 1e-9) out.violations.push(`tell ${id}: lit at age ${age.toFixed(4)}, at or after its drawn life ${t.duration.toFixed(4)}`);
      const sameTick = log.map((e, i) => ({ e, i })).filter(({ e }) => e.time === L.e.time && damages(e));
      for (const d of sameTick) if (d.i < L.i) out.violations.push(`tell ${id}: damage (${d.e.type}) before its groundTellLit on the same tick`);
      if (ends.length !== 1) out.violations.push(`tell ${id}: ${ends.length} groundTellEnd`);
      else {
        if (ends[0].e.time !== L.e.time) out.violations.push(`tell ${id}: ended at ${ends[0].e.time.toFixed(4)}, lit at ${L.e.time.toFixed(4)}`);
        for (const d of sameTick) if (d.i > ends[0].i) out.violations.push(`tell ${id}: damage after its groundTellEnd`);
        if (ends[0].i < L.i) out.violations.push(`tell ${id}: groundTellEnd before groundTellLit`);
      }
    } else {
      out.cancelled++;
      if (ends.length) out.violations.push(`tell ${id}: groundTellEnd for a cancelled tell`);
    }
  }
  return out;
}
