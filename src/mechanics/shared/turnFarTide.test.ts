// `farTide` (the captain, 26 Dec): in the far lane a tide's bows and the posted archers take turns. Spring's first plays with tides: of the far lane's 94
// warnings 90 were the walk's nine posted archers', four the tides' bows'. A tide's bow who has a line and stands in his picture asked and asked, and the
// longest waiter of nine was always somebody else. Only WHO begins next is decided here: the lane's pause and every time are what they were.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { SharedTurn, type TurnSpec } from './turn';

const DT = FIXED_DT;
/** posted archers, a tide's bows, the caster, and a blade for the other lane */
const P1 = 11, P2 = 12, P3 = 13, T1 = 21, T2 = 22, C = 31;
const spec = (far: number[]): TurnSpec => ({ gap: 0.4, lanes: { far, gap: 3 } });
const WARN = 1.2, OPEN = 1.5;

interface Shot { at: number; id: number }
/** Everybody in `asks(now)` asks on every step, begins as soon as he may (unless `balks` says he does not), and his attack is over `OPEN` s later. */
function play(far: number[], tide: number[] | null, secs: number, asks: (now: number) => number[], opts: { caster?: number; balks?: (id: number, now: number) => boolean; pauseAt?: number } = {}): Shot[] {
  const t = new SharedTurn(spec(far));
  if (opts.caster !== undefined) t.farShare(opts.caster);
  if (tide) t.farTide(tide);
  const shots: Shot[] = [];
  let open: { id: number; until: number } | null = null, shift = 0;
  for (let i = 0; i < Math.round(secs / DT); i++) {
    let now = i * DT + shift;
    if (opts.pauseAt !== undefined && Math.abs(i * DT - opts.pauseAt) < DT / 2) {
      t.pause(now);
      open = null;
      shift += 2;
      now += 2;
      t.resume(now, now);
    }
    if (open && now >= open.until - 1e-9) { t.end(open.id, now); open = null; }
    for (const id of asks(now)) {
      if (!t.ask(id, now, false, WARN, now + WARN + 0.3)) continue;
      if (opts.balks?.(id, now)) continue;
      t.begin(id, now, now + WARN + 0.3);
      shots.push({ at: Math.round(now * 1000) / 1000, id });
      open = { id, until: now + OPEN };
    }
  }
  return shots;
}
const ids = (s: Shot[]): number[] => s.map((x) => x.id);
const times = (s: Shot[]): number[] => s.map((x) => x.at);
const isTide = (id: number): boolean => id === T1 || id === T2;

describe('farTide: a tide\'s bows and the posted take turns in the far lane', () => {
  const far = [P1, P2, P3, T1, T2, C];

  it('three posted and one tide bow, all asking: she has every other turn, and no turn comes sooner or later than without the rule', () => {
    const all = () => [P1, P2, P3, T1];
    const without = play(far, null, 60, all), withIt = play(far, [T1], 60, all);
    const share = (s: Shot[]) => s.filter((x) => x.id === T1).length;
    console.log(`[farTide] 60 s, three posted + one tide bow: ${withIt.length} far turns with the rule (${share(withIt)} hers), ${without.length} without (${share(without)} hers)`);
    console.log(`[farTide]   order with: ${ids(withIt).slice(0, 10).join(' ')}; without: ${ids(without).slice(0, 10).join(' ')}`);
    expect(times(withIt)).toEqual(times(without)); // (not one arrow more, and none at another time)
    expect(share(without)).toBeLessThanOrEqual(Math.ceil(without.length / 4));
    for (let k = 1; k < withIt.length; k++) expect(isTide(withIt[k].id), `turn ${k + 1}`).not.toBe(isTide(withIt[k - 1].id)); // (strictly in turn)
    expect(isTide(withIt[0].id)).toBe(true); // (the lane's last turn was nobody's: hers first)
    // (and the posted still go round among themselves, the longest waiter first)
    expect(new Set(ids(withIt).filter((id) => !isTide(id)).slice(0, 3))).toEqual(new Set([P1, P2, P3]));
  });

  it('she does not ask (no line, or he is not looking at her): the posted go on exactly as without the rule, turn for turn', () => {
    const posted = () => [P1, P2, P3];
    const without = play(far, null, 40, posted), withIt = play(far, [T1], 40, posted);
    expect(withIt).toEqual(without);
    // (and when she asks only now and then, the lane never stands empty for her)
    const sometimes = (now: number) => (now > 10 && now < 20 ? [P1, P2, P3, T1] : [P1, P2, P3]);
    const a = play(far, [T1], 40, sometimes), b = play(far, null, 40, sometimes);
    expect(times(a)).toEqual(times(b));
    expect(a.filter((x) => x.id === T1).every((x) => x.at > 10 && x.at < 20 + DT)).toBe(true);
  });

  it('two tide bows up at once are ONE side: tide, posted, tide, posted, and the two of them alternate between themselves', () => {
    const s = play(far, [T1, T2], 60, () => [P1, P2, T1, T2]);
    console.log(`[farTide] two tide bows + two posted: ${ids(s).slice(0, 12).join(' ')}`);
    for (let k = 1; k < s.length; k++) expect(isTide(s[k].id), `turn ${k + 1}`).not.toBe(isTide(s[k - 1].id));
    const tides = ids(s).filter(isTide);
    for (let k = 1; k < tides.length; k++) expect(tides[k]).not.toBe(tides[k - 1]);
  });

  it('only tide bows ask: they go on by themselves, nobody waits for a posted archer who is not there', () => {
    const only = play(far, [T1, T2], 30, () => [T1, T2]), plain = play(far, null, 30, () => [T1, T2]);
    expect(only).toEqual(plain);
  });

  it('a tide bow who is let begin and does not (a rule of her class) gives the turn up after 0.5 s: the posted go on, and she is first again after the next turn', () => {
    // (she balks from 5 s to 15 s: let, and no draw)
    const s = play(far, [T1], 30, () => [P1, P2, T1], { balks: (id, now) => id === T1 && now >= 5 && now < 15 });
    const during = s.filter((x) => x.at >= 5.6 && x.at < 15);
    console.log(`[farTide] she balks 5 to 15 s: ${during.length} posted turns meanwhile, the longest wait between two far turns ${Math.max(...times(s).slice(1).map((v, i) => v - times(s)[i])).toFixed(2)} s`);
    expect(during.length).toBeGreaterThanOrEqual(2);
    expect(during.every((x) => !isTide(x.id))).toBe(true);
    // (no hole: between two far turns never more than an attack, the lane's pause and her half second)
    const gaps = times(s).slice(1).map((v, i) => v - times(s)[i]);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(OPEN + 3 + 0.5 + 4 * DT);
    expect(isTide(s.find((x) => x.at >= 15)!.id)).toBe(true);
  });

  it('the caster\'s share is untouched: every second turn is his, and the turns between go tide, posted, tide, posted', () => {
    const all = () => [P1, P2, T1, C];
    const s = play(far, [T1], 90, all, { caster: C }), plain = play(far, null, 90, all, { caster: C });
    console.log(`[farTide] with the caster: ${ids(s).slice(0, 12).join(' ')}`);
    expect(times(s)).toEqual(times(plain));
    expect(ids(s).map((id, k) => (id === C ? k : -1)).filter((k) => k >= 0)).toEqual(ids(plain).map((id, k) => (id === C ? k : -1)).filter((k) => k >= 0));
    const others = ids(s).filter((id) => id !== C);
    for (let k = 1; k < others.length; k++) expect(isTide(others[k]), `turn ${k + 1} of the others`).not.toBe(isTide(others[k - 1]));
  });

  it('an opening that has lost its first keeps its promise: the longest warning in his view goes first, whichever side it is; the side only settles a tie', () => {
    // (the Enemies coder's review: with the side before the longest warning, a tide bow's 0.5 s would have taken the opening from a posted archer's 1.2 s)
    const first = (tideWarn: number, postWarn: number): number | null => {
      const t = new SharedTurn(spec(far));
      t.farTide([T1]);
      t.open(0, { quiet: 0.5, alone: 5, first: 99 });
      t.look(new Set([P1, T1]));
      t.passFirst();
      for (let i = 0; i < Math.round(3 / DT); i++) {
        const now = i * DT;
        for (const [id, w] of [[P1, postWarn], [T1, tideWarn]] as const) if (t.ask(id, now, false, w, now + w + 0.3)) return id;
      }
      return null;
    };
    expect(first(0.5, 1.2), 'the posted archer has the longest warning').toBe(P1);
    expect(first(1.2, 0.5), 'the tide bow has the longest warning').toBe(T1);
    expect(first(1.2, 1.2), 'a tie: her side has not had the lane yet').toBe(T1);
  });

  it('the blades\' lane, and a battle with one lane, never hear of it', () => {
    const X = 41, Y = 42;
    const a = play([P1, T1], [T1], 20, () => [X, Y]), b = play([P1, T1], null, 20, () => [X, Y]);
    expect(a).toEqual(b);
    const one = new SharedTurn({ gap: 0.4 });
    one.farTide([T1]); // (does nothing)
    expect(one.ask(T1, 0, false, WARN, WARN + 0.3)).toBe(false); // (the first step only queues, as ever)
    expect(one.ask(T1, DT, false, WARN, DT + WARN + 0.3)).toBe(true);
  });

  it('an entrance stops her half second with every other clock, and telling the turn the same bows again changes nothing', () => {
    const all = () => [P1, P2, T1];
    const a = play(far, [T1], 30, all, { pauseAt: 10 }), b = play(far, null, 30, all, { pauseAt: 10 });
    expect(times(a)).toEqual(times(b));
    const t = new SharedTurn(spec(far));
    t.farTide([T1]);
    const seq: number[] = [];
    let open: { id: number; until: number } | null = null;
    for (let i = 0; i < Math.round(30 / DT); i++) {
      const now = i * DT;
      t.farTide([T1]); // (the runner says it on every step)
      if (open && now >= open.until - 1e-9) { t.end(open.id, now); open = null; }
      for (const id of all()) if (t.ask(id, now, false, WARN, now + WARN + 0.3)) { t.begin(id, now, now + WARN + 0.3); seq.push(id); open = { id, until: now + OPEN }; }
    }
    expect(seq).toEqual(ids(play(far, [T1], 30, all)));
    t.farTide([]); // (the act is over: nobody takes turns by side any more)
  });
});
