// Bench honesty (always on), the bench standard: a TELL is noticed once per occurrence from its first frame — decent
// 0.25 ± 0.04 s + 0–3 frames (20 % missed), skilled 0–3 frames; what follows an attack he recognised is ANTICIPATED —
// decent ± 0.08 s, skilled 0–3 frames late (never on the first frame of a cue he caused). Three pinned probes, recorded
// INDEPENDENTLY of the bot's own notice: the cue's onset (from the sim) and EVERY input from the first tick, tagged with
// the policy branch that produced it. Each asserts (1) no reaction of that branch between the onset and the notice and
// (2) the reaction DOES occur, within its window after the notice.
import { describe, expect, it } from 'vitest';
import { FIXED_DT as dt, moveDirWorld, type InputState } from '../../core/contract';
import { deliverHit, makeHit } from '../shared/damage';
import { fireField } from '../shared/fire';
import { fight, type BotKind } from './bots';
import type { Court } from './testkit';

const DECENT = [0.21 - 1e-9, 0.29 + 3 * dt + 1e-9];
const SKILLED = [0, 3 * dt + 1e-9];

interface Probe {
  onset: number;
  noticed: number;
  firstReaction: number;
  early: number;
}
/** One short fight. `onsetOf` reports the cue's onset from the sim (independent of the bot); every input is recorded. */
/** The REAL action of each reaction (the branch tag alone is not enough: the input must do it). */
const ACTION: Record<string, (i: InputState) => boolean> = {
  burnOut: (i) => {
    const d = moveDirWorld(i);
    return Math.hypot(d.x, d.z) > 1e-6;
  },
  levitateThrow: (i) => !!i.pressed.throw || !!i.pressed.lock,
  punishHer: (i) => !!i.pressed.attack || !!i.down.attack || !!i.released.attack,
};
function probe(kind: BotKind, seed: number, cue: string, branch: string, onStep: (w: Court) => number | null): Probe {
  const onsets: number[] = [];
  let noticed = -1;
  const inputs: { t: number; branch: string; acts: boolean }[] = [];
  fight(kind, seed, {
    heavies: false,
    maxTime: 8,
    onStep: (w) => {
      const t = onStep(w);
      if (t !== null) onsets.push(t);
    },
    onNotice: (c, _from, at) => {
      if (c === cue && noticed < 0) noticed = at;
    },
    // EVERY input from the first tick, with whether it performs this branch's real action (the InputState itself)
    onInput: (w, i, b) => inputs.push({ t: w.sim.time, branch: b, acts: ACTION[branch](i) }),
  });
  // the occurrence he noticed: the latest onset at or before the notice (a missed earlier one draws no reaction at all)
  const onset = noticed < 0 ? (onsets[0] ?? -1) : Math.max(-1, ...onsets.filter((t) => t <= noticed + 1e-9));
  const mine = inputs.filter((x) => x.branch === branch);
  // any reaction of this branch before the notice — after the noticed onset, or to an earlier (missed) occurrence
  const early = mine.filter((x) => x.t < (noticed < 0 ? Infinity : noticed) - 1e-9 && x.t >= (onsets[0] ?? 0) - 1e-9).length;
  // the reaction: the first input of this branch that really performs its action
  const first = mine.find((x) => x.acts && x.t >= noticed - 1e-9);
  return { onset, noticed, firstReaction: first ? first.t : -1, early };
}
const frames = (s: number) => (s / dt).toFixed(1);

describe('the fairness bench reacts honestly (inputs recorded from the first tick)', () => {
  it('stepping out of burning ground (a tell): noticed after the reaction time; no walk-out before it; the walk-out happens', () => {
    const rows: string[] = [];
    for (const [kind, band] of [['decent', DECENT], ['skilled', SKILLED]] as const) {
      let lit = -1;
      const r = probe(kind, 3, 'burn', 'burnOut', (w) => {
        if (lit < 0) {
          fireField(w.sim.physics).ignite(w.ctx(), { pos: { ...w.player.pos, y: 0 }, radius: 2.5, duration: 6, faction: 'enemy', ownerId: 990, hitKind: 'enemyFire' });
          lit = w.sim.time;
          return lit;
        }
        return null;
      });
      rows.push(`${kind}: lit at ${r.onset.toFixed(3)} s, noticed after ${frames(r.noticed - r.onset)} f, first walk-out ${r.firstReaction < 0 ? 'none' : `${frames(r.firstReaction - r.onset)} f`}, early walk-outs ${r.early}`);
      expect(r.noticed - r.onset).toBeGreaterThanOrEqual(band[0]);
      expect(r.noticed - r.onset).toBeLessThanOrEqual(band[1]);
      expect(r.early).toBe(0);
      expect(r.firstReaction).toBeGreaterThanOrEqual(0);
      expect(r.firstReaction - r.noticed).toBeLessThanOrEqual(2 * dt + 1e-9);
    }
    console.log(`bench burn: ${rows.join('; ')}`);
  });

  it('throwing at her levitation (a tell): noticed after the reaction time; no throw / lock before it; the volley starts', () => {
    const rows: string[] = [];
    for (const [kind, band, seed] of [['decent', DECENT, 5], ['skilled', SKILLED, 5]] as const) {
      let was = false;
      const r = probe(kind, seed, 'levitate', 'levitateThrow', (w) => {
        const lev = w.empress.debug().act === 'rise';
        const start = lev && !was;
        was = lev;
        return start ? w.sim.time : null;
      });
      rows.push(`${kind}: rise at ${r.onset.toFixed(2)} s, noticed ${r.noticed.toFixed(2)} s, first throw / lock ${r.firstReaction < 0 ? 'none' : `${r.firstReaction.toFixed(2)} s`}, early ${r.early}`);
      expect(r.noticed).toBeGreaterThanOrEqual(0);
      expect(r.early).toBe(0);
      expect(r.firstReaction).toBeGreaterThanOrEqual(0);
      expect(r.firstReaction - r.noticed).toBeLessThanOrEqual(2 * dt + 1e-9);
      // the notice belongs to a rise: its delay from that rise's onset is inside the band
      expect(r.noticed - r.onset).toBeGreaterThanOrEqual(band[0]);
      expect(r.noticed - r.onset).toBeLessThanOrEqual(band[1]);
    }
    console.log(`bench levitate: ${rows.join('; ')}`);
  });

  it('punishing her broken-cast stun (anticipated: he caused it): decent 1 frame … 0.08 s, skilled 1–3 frames; no punish before it; the punish happens', () => {
    const rows: string[] = [];
    for (const [kind, band] of [['decent', [dt - 1e-9, 0.08 + 1e-9]], ['skilled', [dt - 1e-9, 3 * dt + 1e-9]]] as const) {
      let broke = -1;
      const r = probe(kind, 7, 'open:drop', 'punishHer', (w) => {
        if (broke >= 0 || w.empress.debug().act !== 'charge') return null;
        deliverHit(w.ctx(), w.empress, makeHit(w.player, w.empress, { kind: 'drop', heavy: true, damage: 5, poiseDamage: 0, knockback: 0 }));
        broke = w.sim.time;
        return broke;
      });
      rows.push(`${kind}: broken at ${r.onset.toFixed(2)} s, anticipated after ${frames(r.noticed - r.onset)} f, first punish input ${r.firstReaction < 0 ? 'none' : `${frames(r.firstReaction - r.onset)} f`}, early ${r.early}`);
      expect(r.noticed - r.onset).toBeGreaterThanOrEqual(band[0]);
      expect(r.noticed - r.onset).toBeLessThanOrEqual(band[1]);
      expect(r.early).toBe(0);
      expect(r.firstReaction).toBeGreaterThanOrEqual(0);
    }
    console.log(`bench punish: ${rows.join('; ')}`);
  });
});
