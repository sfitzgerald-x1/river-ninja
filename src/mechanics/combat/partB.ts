// THE LEAD's PART B (737684f5), taken from the court sweep (courtsweep.measure.test.ts, `risen`), as something a fight can carry along.
//   const b = new PartB(sim, p, whites);   // before the fight
//   sim.step(...); b.step();               // after EVERY step
//   const r = b.result();                  // at its end: r.why === '' passes
// THE RULE: between two strikes begun by ANY white of the court (from first sight on), in a stretch of MORE than 9 s, no white may be
// in his clear line for more than 2.5 s in all, not counting the last 4 s before the strike that ends the stretch, nor up to 2.5 s of
// its OWN strikes and their recoveries (only strikes announced with the full 0.8 s that also leapt).
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Sim } from '../../core/sim';
import { clearPath } from '../shared/hitbox';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const GAP = 9, LINE = 2.5, BEFORE = 4, OWN = 2.5;

export class PartB {
  private t0: number;
  private sight = Infinity;
  private tells: number[] = [];
  private steps = new Map<number, { on: boolean; seg: number }[]>();
  private segOf = new Map<number, number>();
  private segOk = new Set<number>();
  private segs = 0;
  constructor(private sim: Sim, private p: B, private W: B[]) {
    this.t0 = sim.time;
    for (const w of W) this.steps.set(w.id, []);
    sim.events.on('enemyTelegraph', (e: B) => {
      if (!this.steps.has(e.enemyId)) return;
      this.tells.push(sim.time - this.t0);
      this.segOf.set(e.enemyId, e.duration >= 0.8 - 1e-6 ? ++this.segs : 0);
    });
  }
  step(): void {
    const c = this.sim.context(emptyInput(), FIXED_DT), chest = { x: this.p.pos.x, y: this.p.pos.y + 0.9, z: this.p.pos.z };
    for (const w of this.W) {
      const on = w.alive() && !w.view().untargetable && clearPath(c, chest, w.bounds()); // (to its whole body's box, not to a point)
      if (on && this.sight === Infinity) this.sight = this.sim.time - this.t0;
      if (!(w.seq === 'tell' || w.seq === 'leap' || w.seq === 'recover')) this.segOf.set(w.id, 0);
      const g = this.segOf.get(w.id) ?? 0;
      if (g && w.seq === 'leap') this.segOk.add(g);
      this.steps.get(w.id)!.push({ on, seg: g });
    }
  }
  /** idle = the most any white was in his line, by the rule, in a stretch over 9 s; gap = the longest stretch without a strike begun */
  result(): { why: string; idle: number; gap: number; byWhite: Map<number, number> } {
    const end = this.sim.time - this.t0, from = Math.min(this.sight, end), marks = [from, ...this.tells.filter((t) => t > from).sort((a, b) => a - b), end];
    const byWhite = new Map<number, number>(this.W.map((w) => [w.id, 0]));
    let why = '', idle = 0, gap = 0;
    for (let i = 1; i < marks.length; i++) {
      const len = marks[i] - marks[i - 1];
      gap = Math.max(gap, len);
      if (len <= GAP) continue;
      const to = i < marks.length - 1 ? marks[i] - BEFORE : marks[i]; // (the last stretch ends with the fight, not with a strike)
      for (const w of this.W) {
        const r = this.steps.get(w.id)!.slice(Math.round(marks[i - 1] / FIXED_DT), Math.max(0, Math.round(to / FIXED_DT))).filter((q) => q.on);
        const own = r.filter((q) => this.segOk.has(q.seg)).length * FIXED_DT, s = r.length * FIXED_DT - Math.min(OWN, own);
        byWhite.set(w.id, Math.max(byWhite.get(w.id)!, s));
        idle = Math.max(idle, s);
        if (s > LINE) why ||= `nobody began a strike for ${len.toFixed(1)} s from ${marks[i - 1].toFixed(1)} s; #${w.id} ${s.toFixed(2)} s idle in his line`;
      }
    }
    return { why, idle, gap, byWhite };
  }
}
