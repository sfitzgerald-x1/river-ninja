// `SharedTurn.mayTick` (the Lead, 25 Dec): a burn tick keeps the lanes' second from everybody else's hit. On summer's tower top the sorcerer's fire on the
// floor ticked every 1.5 s and a red struck between two ticks: two hits of different enemies within a second, 6 to 12 times a fight. The squad's own
// spacing (`canSlash`) says yes outright wherever a shared turn exists, so nothing kept them apart.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { SharedTurn, type TurnSpec } from './turn';

const DT = FIXED_DT, CASTER = 1, BOW = 2, RED = 3;
const lanes: TurnSpec = { gap: 0.4, lanes: { far: [CASTER, BOW] } };

/** A patch of CASTER's burns him from 0 s, wanting a tick every 1.5 s; RED slashes whenever he may (0.45 s of warning, over 0.3 s after his hit).
 *  → every hit, as [when, who]. */
const play = (secs: number, spec: TurnSpec, asks = true): [number, number][] => {
  const t = new SharedTurn(spec), hits: [number, number][] = [];
  let cool = 0, red: { due: number; end: number } | null = null;
  for (let i = 0; i * DT < secs; i++) {
    const now = i * DT;
    if (red && now >= red.due - 1e-9 && red.due > -1) { hits.push([red.due, RED]); red.due = -Infinity; }
    if (red && now >= red.end - 1e-9) { t.end(RED, now); red = null; }
    if (!red && t.ask(RED, now, false, 0.45, now + 0.75)) { t.begin(RED, now, now + 0.75); red = { due: now + 0.45, end: now + 0.75 }; }
    if (now >= cool - 1e-9 && (!asks || t.mayTick(CASTER, now))) { hits.push([now, CASTER]); cool = now + 1.5; }
  }
  return hits.sort((a, b) => a[0] - b[0]);
};
const closest = (hits: [number, number][]): number => {
  let d = Infinity;
  for (let i = 1; i < hits.length; i++) if (hits[i][1] !== hits[i - 1][1]) d = Math.min(d, hits[i][0] - hits[i - 1][0]);
  return d;
};
const count = (hits: [number, number][], who: number): number => hits.filter((h) => h[1] === who).length;
/** The longest time between two hits of `who`, the start and the end of the play counted as hits. */
const longest = (hits: [number, number][], who: number, secs: number): number => {
  const at = [0, ...hits.filter((h) => h[1] === who).map((h) => h[0]), secs];
  return Math.max(...at.slice(1).map((v, i) => v - at[i]));
};

describe('mayTick: fire on the ground keeps the second from a blade\'s hit', () => {
  it('the fault, as a control: a patch that does not ask ticks within a second of the red\'s slash', () => {
    const hits = play(20, lanes, false);
    console.log(`[tick] not asking: ${count(hits, CASTER)} ticks, ${count(hits, RED)} slashes, closest pair ${closest(hits).toFixed(3)} s`);
    expect(closest(hits)).toBeLessThan(1.0 - 1e-6);
  });

  it('asking, no tick and no slash fall within a second of each other', () => {
    const hits = play(20, lanes);
    console.log(`[tick] asking: ${count(hits, CASTER)} ticks, ${count(hits, RED)} slashes in 20 s, closest pair ${closest(hits).toFixed(3)} s; longest without a tick ${longest(hits, CASTER, 20).toFixed(2)} s, without a slash ${longest(hits, RED, 20).toFixed(2)} s`);
    expect(closest(hits)).toBeGreaterThanOrEqual(1.0 - 1e-6);
  });

  it('A BURN STAYS A BURN: with a red slashing as often as he may, whoever stands in the fire is still ticked, never longer than 3.5 s apart', () => {
    const hits = play(20, lanes);
    expect(count(hits, CASTER)).toBeGreaterThanOrEqual(6);
    expect(longest(hits, CASTER, 20)).toBeLessThanOrEqual(3.5);
  });

  it('FIRE IS NO SHELTER FROM THE BLADES: standing in it, he is still slashed, never longer than 3.5 s apart', () => {
    const hits = play(20, lanes);
    expect(count(hits, RED)).toBeGreaterThanOrEqual(6);
    expect(longest(hits, RED, 20)).toBeLessThanOrEqual(3.5);
  });

  it('the wait a held-back tick asks of the others has an end: behind a far holder whose cast runs for 8 s more, the blade begins as if no fire waited', () => {
    const t = new SharedTurn(lanes);
    let bow = NaN;
    for (let i = 0; i < 4 && Number.isNaN(bow); i++) if (t.ask(BOW, i * DT, false, 0.9, i * DT + 9.0)) { t.begin(BOW, i * DT, i * DT + 9.0); bow = i * DT; }
    // her first hit is due 0.9 s on and her last may come 9 s on: the tick cannot land for ten seconds, so it holds nobody up
    let first = NaN;
    for (let i = Math.round(bow / DT) + 1; i * DT < 3 && Number.isNaN(first); i++) {
      const now = i * DT;
      t.mayTick(CASTER, now);
      if (t.ask(RED, now, false, 0.45, now + 0.75)) first = now;
    }
    const alone = new SharedTurn(lanes);
    let b2 = NaN, plain = NaN;
    for (let i = 0; i < 4 && Number.isNaN(b2); i++) if (alone.ask(BOW, i * DT, false, 0.9, i * DT + 9.0)) { alone.begin(BOW, i * DT, i * DT + 9.0); b2 = i * DT; }
    for (let i = Math.round(b2 / DT) + 1; i * DT < 3 && Number.isNaN(plain); i++) if (alone.ask(RED, i * DT, false, 0.45, i * DT + 0.75)) plain = i * DT;
    expect(Number.isNaN(first)).toBe(Number.isNaN(plain));
    if (!Number.isNaN(plain)) expect(first).toBe(plain);
  });

  it('with nobody else attacking it ticks on its own clock, every 1.5 s to the step: his own ticks do not wait for each other', () => {
    const t = new SharedTurn(lanes), at: number[] = [];
    let cool = 0;
    for (let i = 0; i * DT < 6.1; i++) {
      const now = i * DT;
      if (now >= cool - 1e-9 && t.mayTick(CASTER, now)) { at.push(now); cool = now + 1.5; }
    }
    expect(at.length).toBe(5);
    for (let i = 1; i < at.length; i++) expect(at[i] - at[i - 1]).toBeLessThanOrEqual(1.5 + DT + 1e-9);
  });

  it('nor does it wait for his own cast: a holder who is himself is no other enemy', () => {
    const t = new SharedTurn(lanes);
    let begun = NaN;
    for (let i = 0; i < 4 && Number.isNaN(begun); i++) if (t.ask(CASTER, i * DT, false, 0.8, i * DT + 2.0)) { t.begin(CASTER, i * DT, i * DT + 2.0); begun = i * DT; }
    expect(begun).not.toBeNaN();
    expect(t.mayTick(CASTER, begun + 0.5)).toBe(true);
  });

  it('it keeps its second from a mate of its own lane as well: an arrow due in half a second holds it back until a second after the arrow', () => {
    const t = new SharedTurn(lanes);
    let begun = NaN;
    for (let i = 0; i < 4 && Number.isNaN(begun); i++) if (t.ask(BOW, i * DT, false, 0.9, i * DT + 1.2)) { t.begin(BOW, i * DT, i * DT + 1.2); begun = i * DT; }
    expect(t.mayTick(CASTER, begun + 0.4)).toBe(false); // (her arrow is due 0.5 s on)
    t.end(BOW, begun + 1.2);
    expect(t.mayTick(CASTER, begun + 1.2 + 0.5)).toBe(false);
    expect(t.mayTick(CASTER, begun + 1.2 + 1.0)).toBe(true);
  });

  it('and the next attack of the other lane keeps its second from a tick: a slash that would land 0.45 s after one waits', () => {
    const t = new SharedTurn(lanes);
    expect(t.mayTick(CASTER, 0)).toBe(true);
    let red = NaN;
    for (let i = 1; i * DT < 4 && Number.isNaN(red); i++) if (t.ask(RED, i * DT, false, 0.45, i * DT + 0.75)) red = i * DT;
    expect(red + 0.45).toBeGreaterThanOrEqual(1.0 - 1e-6);
    expect(red).toBeLessThan(1.0);
  });

  it('it holds no turn and pauses no lane: a bow may begin in the step after a tick as if it had not been', () => {
    const t = new SharedTurn(lanes);
    t.mayTick(CASTER, 0);
    expect(t.current()).toBeNull();
    let bow = NaN;
    for (let i = 1; i < 6 && Number.isNaN(bow); i++) if (t.ask(BOW, i * DT, false, 1.2, i * DT + 1.5)) bow = i * DT;
    expect(bow).toBeLessThanOrEqual(3 * DT + 1e-9); // (her arrow lands 1.2 s on: more than a second after the tick)
  });

  it('with one lane it says yes, as ever: no shipped one-lane fight moves', () => {
    const t = new SharedTurn({ gap: 0.4 });
    for (let i = 0; i < 4; i++) if (t.ask(RED, i * DT, false, 0.45, i * DT + 0.75)) { t.begin(RED, i * DT, i * DT + 0.75); break; }
    expect(t.mayTick(CASTER, 0.3)).toBe(true);
  });
});
