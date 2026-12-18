// BENCH HONESTY (the audit after the Shogun's): the bots answer every view cue through ONE reaction rule (botkit Cues)
// — one roll per occurrence on its first visible frame, cleared when it ends. Three always-on probes.
import { describe, expect, it, vi } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { Cues } from './botkit';
import { fight } from './bots';

// CI timing (shared, loaded runners): every test in this file gets an explicit 30 s budget — ≥ 6 × the slowest local wall
// time in the bandit suite (2.6 s) — instead of vitest's 5 s default; tests that set their own budget keep it
vi.setConfig({ testTimeout: 30_000 });

const DT = FIXED_DT;

describe('bench honesty: every cue goes through the reaction rule', () => {
  it("a DECENT bot's first input after an opening's first frame (a wall stun, a teeter, a recovery) is no earlier than its reaction time; a missed opening is never answered", () => {
    let answered = 0;
    let missed = 0;
    for (const seed of [1, 2]) {
      const r = fight('decent', seed, { camp: 'ascent', maxTime: 60, cueLog: true });
      for (const c of r.cues ?? []) {
        if (c.key !== 'open') continue;
        expect(c.react).toBeGreaterThanOrEqual(0.21 - 1e-9);
        if (c.miss) {
          missed++;
          expect(c.answeredAt, `a missed opening at ${c.start.toFixed(2)} s was answered`).toBeNull();
        } else if (c.answeredAt !== null) {
          answered++;
          expect(c.answeredAt - c.start).toBeGreaterThanOrEqual(c.react - 1e-9);
        }
      }
    }
    console.log(`[honesty] decent openings: ${answered} answered (each ≥ its reaction after the first frame), ${missed} missed (never answered)`);
    expect(answered).toBeGreaterThan(0);
  });

  it('a SKILLED bot waits its seeded 0–3 frames on every opening', () => {
    const r = fight('skilled', 1, { camp: 'ascent', maxTime: 60, cueLog: true });
    const open = (r.cues ?? []).filter((c) => c.key === 'open');
    expect(open.length).toBeGreaterThan(0);
    for (const c of open) {
      expect(c.miss).toBe(false);
      expect(Math.round(c.react / DT)).toBeGreaterThanOrEqual(0);
      expect(Math.round(c.react / DT)).toBeLessThanOrEqual(3);
      if (c.answeredAt !== null) expect(c.answeredAt - c.start).toBeGreaterThanOrEqual(c.react - 1e-9);
    }
  });

  it('one roll per occurrence: a cue seen again after a gap starts a NEW wait; a missed occurrence stays unanswerable while it lasts', () => {
    const rolls = [
      { react: 0.25, miss: false },
      { react: 0.3, miss: false },
      { react: 0.25, miss: true },
    ];
    let k = 0;
    const cues = new Cues(() => rolls[k++], true);
    let t = 0;
    const step = (visible: boolean) => {
      cues.update('open', visible, t);
      const ok = cues.ready('open', t);
      t += DT;
      return ok;
    };
    // occurrence 1: ready only from 0.25 s after its first frame
    const first: boolean[] = [];
    for (let i = 0; i < 30; i++) first.push(step(true));
    expect(first.indexOf(true)).toBe(Math.round(0.25 / DT));
    // a gap: cleared
    for (let i = 0; i < 5; i++) expect(step(false)).toBe(false);
    // occurrence 2: a NEW wait (0.3 s from ITS first frame), not the old one's
    const second: boolean[] = [];
    for (let i = 0; i < 30; i++) second.push(step(true));
    expect(second.indexOf(true)).toBe(Math.round(0.3 / DT));
    step(false);
    // occurrence 3: missed — never ready while it lasts
    for (let i = 0; i < 60; i++) expect(step(true)).toBe(false);
    expect(k).toBe(3);
    expect(cues.log.map((c) => c.react)).toEqual([0.25, 0.3, 0.25]);
  });
});
