// BENCH HONESTY (the bench standard): a TELL or any unpredictable cue is REACTED to (botkit Cues: one roll per
// occurrence on its first visible frame, cleared when it ends); what follows an attack the bot RECOGNISED is ANTICIPATED
// at the predictable moment with a timing error (decent ± 0.08 s, skilled 0–3 frames late), never after a missed tell.
import { describe, expect, it, vi } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { Cues } from './botkit';
import { fight } from './bots';

// CI timing (shared, loaded runners): every test in this file gets an explicit 30 s budget — ≥ 6 × the slowest local wall
// time in the bandit suite (2.6 s) — instead of vitest's 5 s default; tests that set their own budget keep it
vi.setConfig({ testTimeout: 30_000 });

const DT = FIXED_DT;

describe('bench honesty: every cue goes through the reaction rule', () => {
  it("a DECENT bot ANTICIPATES what follows an attack it recognised: it acts at the predictable moment ± 0.08 s, never on an attack whose tell it missed; an unpredictable opening (a poise break) waits its reaction", () => {
    let acted = 0;
    let missed = 0;
    let poise = 0;
    for (const seed of [1, 2]) {
      const r = fight('decent', seed, { camp: 'ascent', maxTime: 60, cueLog: true });
      for (const a of r.anticipations ?? []) {
        expect(Math.abs(a.err)).toBeLessThanOrEqual(0.08 + 1e-9);
        if (a.miss) {
          missed++;
          expect(a.actedAt, `a missed ${a.kind} was punished`).toBeNull();
        } else if (a.actedAt !== null) {
          acted++;
          expect(a.predicted).not.toBeNull();
          // judged on the EMITTED input (actedAt / attackAt are recorded only when the policy selected the punish)
          if (a.kind === 'slam' || a.kind === 'rush') {
            // RULE 2b: a drawn / moving threat (the leap's ring, his charge) — closed into only after the bot SAW it
            // resolve (he landed / stopped), at least one observed tick later, the error as lateness
            expect(a.resolvedAt, `a ${a.kind} punish began before he was seen to land / stop`).not.toBeNull();
            expect(a.actedAt).toBeGreaterThanOrEqual(Math.max(a.predicted!, a.resolvedAt!) + Math.max(Math.abs(a.err), DT) - 1e-9);
          } else expect(a.actedAt).toBeGreaterThanOrEqual(a.predicted! + a.err - 1e-9);
          if (a.attackAt !== null) expect(a.attackAt).toBeGreaterThanOrEqual(a.actedAt - 1e-9);
        }
      }
      for (const c of r.cues ?? []) {
        if (c.key !== 'open') continue;
        poise++;
        expect(c.react).toBeGreaterThanOrEqual(0.21 - 1e-9);
        if (c.miss) expect(c.answeredAt).toBeNull();
        else if (c.answeredAt !== null) expect(c.answeredAt - c.start).toBeGreaterThanOrEqual(Math.max(c.react, DT) - 1e-9);
      }
    }
    console.log(`[honesty] decent: ${acted} anticipated punishes (each at its moment + error), ${missed} attacks missed (never punished), ${poise} poise breaks (reaction)`);
    expect(acted).toBeGreaterThan(0);
  });

  it('a SKILLED bot anticipates 0–3 frames late and never misses', () => {
    const r = fight('skilled', 1, { camp: 'ascent', maxTime: 60, cueLog: true });
    const acted = (r.anticipations ?? []).filter((a) => a.actedAt !== null);
    expect(acted.length).toBeGreaterThan(0);
    for (const a of r.anticipations ?? []) {
      expect(a.miss).toBe(false);
      expect(Math.round(a.err / DT)).toBeGreaterThanOrEqual(0);
      expect(Math.round(a.err / DT)).toBeLessThanOrEqual(3);
    }
    for (const a of acted) expect(a.actedAt!).toBeGreaterThanOrEqual(a.predicted! + a.err - 1e-9);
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
    // a cue with a ZERO reaction (a skilled bot's 0-frame roll) is still never answered on the frame it was first seen
    const instant = new Cues(() => ({ react: 0, miss: false }));
    instant.update('x', true, 10);
    expect(instant.ready('x', 10)).toBe(false);
    instant.update('x', true, 10 + DT);
    expect(instant.ready('x', 10 + DT)).toBe(true);
    expect(cues.log.map((c) => c.react)).toEqual([0.25, 0.3, 0.25]);
  });
});
