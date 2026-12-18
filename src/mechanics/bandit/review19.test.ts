// B-BAND bench (no behaviour change): what the grunt's swing does VERTICALLY today, with the REAL player — so any
// future change to its height band (feet − 0.2 … feet + its body height) or to the player's jump is measured against
// it. Measured 2026-12-18 (the lead's ruling: the band stays; a narrower band made a tell-reading "hold jump" bot nearly
// untouchable against a pack — 1.95 → 0.10 pips lost against five — easier than the roll).
// One grunt, held where it stands; 20 swings per cell (1.2–1.75 m away, −30°…+30° off its facing).
import { describe, expect, it, vi } from 'vitest';
import type { InputState } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3 } from '../../core/math';
import { BANDIT } from '../shared/tuning';
import { packFight } from './gruntbots';
import { at, flatLevel, setupReal, solid, spawn } from './testkit';

// CI timing (shared, loaded runners): every test in this file gets an explicit 30 s budget — ≥ 6 × the slowest local wall
// time in the bandit suite (2.6 s) — instead of vitest's 5 s default; tests that set their own budget keep it
vi.setConfig({ testTimeout: 30_000 });

const DT = FIXED_DT;
const TELL = Math.round(BANDIT.swing.telegraph / DT);
const MEASURE = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.MEASURE === '1';

interface Cell {
  /** the player stands on a block this high in front of the grunt (negative: the grunt stands that high — a dip) */
  step?: number;
  /** input at frame f relative to the swing's first active tick (f = 0) */
  input?: (f: number) => InputState;
}

/** One swing (k = 0..19 varies the distance and the bearing); true when it hits the player. */
function swing(cell: Cell, k: number): boolean {
  const d = 1.2 + (k % 5) * 0.14;
  const bear = (((Math.floor(k / 5) - 1.5) / 1.5) * 30 * Math.PI) / 180;
  const st = cell.step ?? 0;
  const solids = st > 0 ? [solid(box3(-3, 0, 0.75, 3, st, 4))] : st < 0 ? [solid(box3(-1.5, 0, -1.5, 1.5, -st, 0.55))] : [];
  const pz = Math.cos(bear) * d;
  const w = setupReal([spawn(301, at(0, Math.max(0, -st), 0), 0)], at(Math.sin(bear) * d, Math.max(0, st), st > 0 ? Math.max(pz, 1.16) : pz), flatLevel(solids), Math.PI);
  w.step();
  const b = w.bandits()[0];
  const pinned = { ...b.pos };
  let hit = false;
  w.sim.events.on('hit', (e) => {
    if (e.attackerId === b.id && e.targetId === w.player.id) hit = true;
  });
  for (let i = 0; i < 10; i++) w.step(scriptedInput([], [], [], Math.PI));
  expect(b.debugStartSwing(w.ctx())).toBe(true);
  for (let i = 0; i < TELL + 20; i++) {
    Object.assign(b.pos, pinned);
    const f = i - TELL + 1;
    w.step(cell.input ? cell.input(f) : scriptedInput([], [], [], Math.PI));
  }
  return hit;
}
const hits = (cell: Cell) => Array.from({ length: 20 }, (_, k) => swing(cell, k)).filter(Boolean).length;
/** Jump held from the press at frame(s) `fs` (relative to the first active tick). */
const jumpAt = (fs: number[]) => (f: number) => scriptedInput(['jump'], fs.includes(f) ? ['jump'] : [], [], Math.PI);

describe("B-BAND bench: the grunt's swing in the vertical, as it is today", () => {
  it('standing, crouched (sneak held), on a 0.34 m kerb, a 0.6 m crate, a 1.2 m ledge, and 0.5 m below it: every swing hits', () => {
    const rows: [string, Cell][] = [
      ['standing', {}],
      ['crouch / sneak', { input: () => scriptedInput(['sneak'], [], [], Math.PI) }],
      ['kerb 0.34 m', { step: 0.34 }],
      ['crate 0.6 m', { step: 0.6 }],
      ['ledge 1.2 m', { step: 1.2 }],
      ['dip 0.5 m', { step: -0.5 }],
    ];
    for (const [name, cell] of rows) {
      const n = hits(cell);
      console.log(`[b-band] ${name}: ${n}/20 hit`);
      expect(n, name).toBe(20);
    }
  }, 300_000);

  it('a held jump pressed on the tell\'s end (6 frames before the blade) is hit; one pressed 30 frames early is hit; a double jump (30 and 15 frames before) clears', () => {
    const onTime = hits({ input: jumpAt([-6]) });
    const early = hits({ input: jumpAt([-30]) });
    const double = hits({ input: jumpAt([-30, -15]) });
    console.log(`[b-band] held jump −6 f: ${onTime}/20 hit; −30 f: ${early}/20 hit; double jump −30 / −15 f: ${double}/20 hit`);
    expect(onTime).toBe(20);
    expect(early).toBe(20);
    expect(double).toBe(0);
  }, 300_000);

  it.runIf(MEASURE)('MEASURE: the jump-mash cohort (aimed mash that holds jump on every tell) loses ≥ 1.5 pips against five (40 layouts)', () => {
    for (const n of [3, 5]) {
      const rs = Array.from({ length: 40 }, (_, s) => packFight('jumpmash', n, s + 1));
      const wins = rs.filter((r) => r.won);
      const mean = rs.reduce((a, r) => a + r.pipsLost, 0) / 40;
      console.log(`[b-band] jumpmash vs ${n}: wins ${wins.length}/40, died ${rs.filter((r) => r.died).length}, clean ${wins.filter((r) => r.pipsLost === 0).length}, mean pips ${mean.toFixed(2)}`);
      if (n === 5) expect(mean).toBeGreaterThanOrEqual(1.5);
    }
  }, 3_600_000);
});
