// SEVERAL BLADES AT ONCE (the user, 26 December, of the drill yard: "more than four attack at once"; the captain: up to three blades' lanes, for the
// yard only). As many blades' warnings and one bow's may be open at the same moment; the pause after an attack is each lane's own; any two hits of
// different enemies still keep the lanes' `sep`; nobody holds two lanes; the bows keep their share; the lane that is free is offered first; of those
// open together the later comes from another side where one asks from there. With one lane the turn is what it was, step for step.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { SharedTurn } from './turn';

// (an ordinary blade: 0.6 s of warning, its one hit as the warning ends; his class gives the turn back `STRIKE` s later, and he is seen attacking for `SEEN` s
// after his warning, as the Garrison's measure in the running game reckons it; a long warning is a knight's or a bow's draw)
const W = 6, SEP = 0.8, SHORT = 0.6, LONG = 2.0, STRIKE = 0.3, SEEN = 0.4, WINDOW = 0.35;
type Who = { id: number; dist: number; press: boolean; far?: boolean; side?: [number, number]; every?: number };
interface Begun { id: number; at: number; due: number; held: number; end: number; far: boolean; back?: boolean }
interface Run { begun: Begun[]; mostBlades: number; mostOpen: number; twoShare: number; mineIsCurrent: boolean; mineIsHolds: boolean }
/** Everybody asks every step (one with `every`: not before that many s after his last attack was over); whoever is let begins a warning of `warn` s
 *  whose one hit lands as it ends; he gives the turn back `STRIKE` s after that. Several may be open at once. */
const play = (t: SharedTurn, who: Who[], secs: number, warn = SHORT, pauseAt = Infinity): Run => {
  const begun: Begun[] = [], open = new Map<number, Begun>(), again = new Map<number, number>();
  let mostBlades = 0, mostOpen = 0, paused = false, steps = 0, two = 0, mineIsCurrent = true, mineIsHolds = true;
  for (let i = 1; i * FIXED_DT <= secs; i++) {
    const now = i * FIXED_DT;
    if (!paused && now >= pauseAt) {
      t.pause(now);
      open.clear();
      t.resume(now + FIXED_DT);
      paused = true;
      continue;
    }
    for (const [id, b] of open) {
      if (!b.back && now >= b.held) {
        // (as every blade's class does: it asks whether the turn is his, and ends it; a bow asks `holds`, as the archers always have)
        if (!(b.far ? t.holds(id) : t.mine(id))) throw new Error(`${id} cannot give his turn back at ${now.toFixed(3)}`);
        t.end(id, now);
        b.back = true;
      }
      if (now < b.end) continue;
      open.delete(id);
      again.set(id, now + (who.find((w) => w.id === id)!.every ?? 0));
    }
    for (const w of who) if (w.side) t.bladeAt(w.id, w.side[0], w.side[1]);
    for (const w of who) {
      if (now < (again.get(w.id) ?? 0)) continue;
      if (w.press && !t.mayPress(w.id, now, w.dist)) continue;
      const wn = w.far ? Math.max(warn, 1.0) : warn;
      if (open.has(w.id) || !t.ask(w.id, now, false, wn, wn + WINDOW)) continue;
      t.begin(w.id, now, now + wn + WINDOW);
      const b: Begun = { id: w.id, at: now, due: now + wn, held: now + wn + STRIKE, end: now + wn + SEEN, far: !!w.far };
      open.set(w.id, b);
      begun.push(b);
    }
    for (const w of who) {
      if (w.far) continue;
      if (t.mine(w.id) !== (t.current() === w.id)) mineIsCurrent = false;
      if (t.mine(w.id) !== t.holds(w.id)) mineIsHolds = false;
    }
    mostBlades = Math.max(mostBlades, [...open.values()].filter((b) => !b.far).length);
    mostOpen = Math.max(mostOpen, open.size);
    steps++;
    if (open.size >= 2) two++;
  }
  return { begun, mostBlades, mostOpen, twoShare: two / steps, mineIsCurrent, mineIsHolds };
};
// (three bows who each want a shot every 15 s: twelve a minute between them, the yard's measured rate)
const bows: Who[] = [31, 32, 33].map((id) => ({ id, dist: 20, press: false, far: true, every: 13 }));
const yard = (n: number | null, sep = SEP, max = 6): SharedTurn => {
  const t = new SharedTurn({ gap: 0.4, pressing: { max, within: W }, lanes: { far: bows.map((b) => b.id), sep } });
  t.nearFirst(true);
  t.thereFirst(true);
  if (n !== null) t.openBlades(n);
  return t;
};
const blades: Who[] = [1, 2, 3, 4, 5, 6].map((id, k) => ({ id, dist: 1.4 + 0.1 * k, press: true, side: k % 2 ? [1, 0.2 * k] : [-1, 0.2 * k] }));
const order = (r: Run): string => r.begun.map((b) => `${b.id}@${b.at.toFixed(3)}`).join(' ');
/** The smallest time between the hits of two different enemies. */
const nearest = (r: Run): number => {
  const d = [...r.begun].sort((a, b) => a.due - b.due);
  let least = Infinity;
  for (let k = 1; k < d.length; k++) if (d[k].id !== d[k - 1].id) least = Math.min(least, d[k].due - d[k - 1].due);
  return least;
};
const perMin = (r: Run, far: boolean, secs: number): number => r.begun.filter((b) => b.far === far).length * 60 / secs;

describe('the shared turn: several blades at once (the drill yard)', () => {
  it('one lane, and never called, are the same turn step for step; so is three and one again before anybody has begun; and there `mine` is `current() === id`', () => {
    const all = [...blades, ...bows];
    const never = play(yard(null), all, 30);
    expect(order(play(yard(1), all, 30))).toBe(order(never));
    const t = yard(3);
    t.openBlades(1);
    expect(order(play(t, all, 30))).toBe(order(never));
    expect(never.mostBlades, 'one blade at a time, as ever').toBe(1);
    expect(never.mineIsCurrent).toBe(true);
  });
  // WHAT THE LANES' SECOND MEASURES: from the latest moment an attack's hit may land (its `latest`, or when its class gave the turn back) to the next
  // attack's first hit. With a hit window of `WINDOW` s, two enemies' hits are therefore `sep + WINDOW` apart as a rule and `sep` at the least. So at 0.8 s
  // the lanes add blows only as far as one lane's pause had kept them from the 0.8 s; a second lane does that, and a third adds nothing to it.
  it('more lanes, a fight as the yard\'s: more blades\' warnings than one lane gives, the bows keep their twelve a minute, everybody has his turn, each gives it back for his own lane, and no two enemies\' hits are nearer than the lanes\' second', () => {
    const all = [...blades, ...bows], S = 60;
    const line = (n: number, sep: number, r: Run): string => `  ${n} at ${sep.toFixed(1)} s: a blade's warning every ${(60 / perMin(r, false, S)).toFixed(2)} s, bows ${perMin(r, true, S).toFixed(0)} a minute, two or more under way ${(100 * r.twoShare).toFixed(0)} % of the time, most blades open ${r.mostBlades}, hits apart at least ${nearest(r).toFixed(2)} s`;
    const runs = new Map<string, Run>(), out: string[] = [];
    for (const sep of [0.8, 0.5, 0.3]) for (const n of [1, 2, 3]) {
      const r = play(yard(n, sep), all, S);
      runs.set(`${n}/${sep}`, r);
      out.push(line(n, sep, r));
      expect(nearest(r), `${n} lanes at ${sep} s`).toBeGreaterThanOrEqual(sep - 1e-6);
      expect(r.begun.filter((b) => b.far).length, `the bows' share with ${n} lanes at ${sep} s`).toBeGreaterThanOrEqual(runs.get(`1/${sep}`)!.begun.filter((b) => b.far).length - 1);
      for (const w of all) expect(r.begun.some((b) => b.id === w.id), `${w.id} has a turn in 60 s, ${n} lanes at ${sep} s`).toBe(true);
      // (each asks for his own lane, and is told so: nobody was ever unable to give his turn back, or `play` had thrown)
      expect(r.mineIsHolds || n === 1).toBe(true);
    }
    console.log(`[openBlades] 60 s, six pressing (0.6 s warnings, a hit window of ${WINDOW} s) + three bows who want twelve shots a minute; lanes at the lanes' second\n${out.join('\n')}`);
    const one = runs.get('1/0.8')!, two = runs.get('2/0.8')!, three = runs.get('3/0.8')!;
    expect(perMin(two, false, S)).toBeGreaterThan(perMin(one, false, S));
    expect(perMin(three, false, S)).toBeGreaterThanOrEqual(perMin(two, false, S));
    expect(three.mineIsCurrent || three.mostBlades < 2, 'with several open `current` names only one of the holders').toBe(three.mostBlades < 2);
  });
  it('how many blades\' warnings are open at the same moment: as many as fit before the first one\'s hit, the lanes\' second and the hit window apart; three need warnings of 2.5 s and more', () => {
    const open = (warn: number): number => play(yard(3), [...blades, ...bows], 30, warn).mostBlades;
    const got = [SHORT, 1.2, LONG, 3.0].map((w) => `${w} s: ${open(w)}`);
    console.log(`[openBlades] three lanes at 0.8 s, most blades' warnings open at once, by the length of a warning: ${got.join(', ')}`);
    expect(open(SHORT)).toBe(1);
    expect(open(1.2)).toBe(2);
    expect(open(3.0)).toBe(3);
    const r = play(yard(3), [...blades, ...bows], 30, 3.0);
    expect(nearest(r)).toBeGreaterThanOrEqual(SEP - 1e-6);
    expect(r.mineIsCurrent).toBe(false);
  });
  it('the free lane is offered first: one who asks alone, just after another\'s attack was cut short, begins without waiting out that lane\'s pause', () => {
    const lone = (n: number): number => {
      const t = yard(n);
      let began = NaN;
      for (let i = 1; i <= 240 && Number.isNaN(began); i++) {
        const now = i * FIXED_DT;
        if (i < 30) {
          if (t.mayPress(1, now, 1.4) && !t.holds(1) && t.ask(1, now, false, SHORT, SHORT + 0.05)) t.begin(1, now, now + 5);
        } else if (i === 30) t.end(1, now); // (hurt before he struck)
        else if (t.mayPress(2, now, 1.5) && t.ask(2, now, false, SHORT, SHORT + 0.05)) began = now;
      }
      return began - 30 * FIXED_DT;
    };
    const one = lone(1), two = lone(2);
    console.log(`[openBlades] a lone waiter after a cut-short attack begins ${one.toFixed(3)} s later with one lane, ${two.toFixed(3)} s with two`);
    expect(one).toBeGreaterThanOrEqual(0.4 - 1e-6);
    expect(two).toBeLessThanOrEqual(4 * FIXED_DT + 1e-6);
  });
  it('the first choice begins first: a man beside the player and an owed thrower from afar ask in the same step, and with two lanes the cut still opens before the star, whoever of them asks first in a step', () => {
    const first = (throwerAsksFirst: boolean): number => {
      const t = yard(2);
      const cut = (now: number): boolean => t.mayPress(1, now, 1.4) && t.ask(1, now, false, SHORT, SHORT + WINDOW);
      const star = (now: number): boolean => t.ask(40, now, true, SHORT, SHORT + 2.0); // (owed; its hit may land as long as it flies)
      for (let i = 1; i <= 60; i++) {
        const now = i * FIXED_DT;
        const order: [number, (n: number) => boolean][] = throwerAsksFirst ? [[40, star], [1, cut]] : [[1, cut], [40, star]];
        for (const [id, ask] of order) if (ask(now)) return id;
      }
      return NaN;
    };
    expect(first(false)).toBe(1);
    expect(first(true)).toBe(1);
  });
  it('nobody holds two lanes, and of two blades open together the later comes from the other side', () => {
    const on = play(yard(2), [...blades, ...bows], 30, 1.2);
    const b = on.begun.filter((x) => !x.far);
    let pairs = 0, opposite = 0;
    for (let k = 0; k < b.length; k++) for (let m = k + 1; m < b.length; m++) {
      if (b[m].at >= b[k].end - 1e-9) continue; // (not open together)
      expect(b[m].id, 'one man in two lanes').not.toBe(b[k].id);
      pairs++;
      const s = (id: number): [number, number] => blades.find((w) => w.id === id)!.side!;
      if (s(b[k].id)[0] * s(b[m].id)[0] + s(b[k].id)[1] * s(b[m].id)[1] <= 0) opposite++;
    }
    console.log(`[openBlades] two lanes: pairs of blades open together ${pairs}, from opposite sides ${opposite}`);
    expect(pairs).toBeGreaterThan(5);
    expect(opposite / pairs, 'three ask from each side all the time').toBeGreaterThanOrEqual(0.9);
  });
  it('an entrance ends every blade\'s turn, and the fight goes on after it with the hits apart', () => {
    const r = play(yard(3), [...blades, ...bows], 30, 1.2, 10);
    const after = { ...r, begun: r.begun.filter((b) => b.at > 10.1) };
    expect(after.begun.length).toBeGreaterThan(10);
    expect(nearest(after)).toBeGreaterThanOrEqual(SEP - 1e-6);
  });
});
