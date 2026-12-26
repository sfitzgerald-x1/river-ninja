// THE DRILL YARD's word to a bandit and to the lieutenant (enemies/drillYard.ts, drillOrder): who has fallen behind keeps closing by a route, and the last alive come by
// themselves. The word is put in his ear here; when it is given is the runner's.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FIXED_DT, type NinjaClass } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, distXZ } from '../../core/math';
import type { BanditActor } from './bandit';
import { alertOn, at, flatLevel, setup, solid, spawn } from './testkit';

type Order = { readonly last: boolean; readonly close: boolean } | undefined;
const ear = vi.hoisted(() => ({ word: undefined as unknown }));
vi.mock('../enemies/drillYard', () => ({ drillOrder: () => ear.word }));
const say = (o: Order) => void (ear.word = o);
beforeEach(() => say(undefined));

const PI = Math.PI, SECS = (s: number) => Math.round(s / FIXED_DT);
const CLOSE: Order = { last: false, close: true }, LAST: Order = { last: true, close: false };
/** A wall 24 m wide and 5 m high between them. */
const wall = () => flatLevel([solid(box3(-12, 0, 14, 12, 5, 14.6), 'stone')]);

for (const cls of ['bandit', 'lieutenant'] as NinjaClass[])
  describe(`the yard's word to a ${cls}`, () => {
    /** Alert at 34 m, the wall between them: the nearest he comes in `secs`, the steps in which he was not alert. */
    const chase = (word: Order, secs = 14) => {
      say(undefined); // (the play before may have left its word)
      const w = setup([spawn(900, at(0, 0, 34), PI, {}, cls)], at(0, 0, 0), wall()), b = w.enemies[0] as BanditActor;
      w.step(emptyInput());
      alertOn(w, b);
      let near = Infinity, lost = 0;
      for (let k = 0; k < SECS(secs); k++) {
        // (as the runner gives it: beyond 12 m)
        say(word?.close && distXZ(b.pos, w.player.pos) <= 12 ? undefined : word);
        w.step(emptyInput());
        near = Math.min(near, distXZ(b.pos, w.player.pos));
        if (b.awareness() !== 'alert') lost++;
      }
      return { near, lost };
    };
    it('fallen behind, a wall between them: he never loses him and comes round it to within 12 m; without the word he gives him up (the control)', () => {
      const sent = chase(CLOSE), plain = chase(undefined);
      expect(sent.near).toBeLessThanOrEqual(12);
      expect(plain.lost).toBeGreaterThan(SECS(1));
      expect(sent.lost).toBeLessThan(plain.lost);
    });

    it('one of the last: unaware, 40 m off and with his back to the player, he comes; without the word he stays (the control)', () => {
      const run = (word: Order) => {
        say(undefined); // (the play before has left its word)
        const w = setup([spawn(900, at(0, 0, 40), 0, {}, cls)], at(0, 0, 0)), b = w.enemies[0] as BanditActor;
        w.step(emptyInput());
        say(word);
        w.step(emptyInput());
        const first = b.awareness();
        for (let k = 0; k < SECS(10); k++) w.step(emptyInput());
        return { first, off: distXZ(b.pos, w.player.pos) };
      };
      const sent = run(LAST), plain = run(undefined);
      expect(sent.first).toBe('alert');
      expect(sent.off).toBeLessThan(5);
      expect(plain).toEqual({ first: 'unaware', off: 40 });
    });

    it('a word that says neither changes nothing, step for step', () => {
      const run = (word: Order) => {
        say(word);
        const w = setup([spawn(900, at(3, 0, 26), PI, {}, cls)], at(0, 0, 0), wall()), b = w.enemies[0] as BanditActor, steps: string[] = [];
        w.step(emptyInput());
        alertOn(w, b);
        for (let k = 0; k < SECS(12); k++) {
          w.step(emptyInput());
          steps.push(JSON.stringify([b.pos, b.yaw, b.awareness(), b.view().anim]));
        }
        return steps;
      };
      const plain = run(undefined), neither = run({ last: false, close: false }), sent = run(LAST);
      expect(neither.findIndex((s, i) => s !== plain[i])).toBe(-1);
      expect(sent.findIndex((s, i) => s !== plain[i])).toBeGreaterThan(-1); // (the control: a word does show)
    });
  });

describe('a lieutenant below a player whom nobody can reach', () => {
  /** A block 3 m high without any way up, the lieutenant near it; his two men 40 m off, behind a wall where no throw from up there reaches them. */
  const men = (word: Order) => {
    say(undefined);
    const level = flatLevel([solid(box3(-3, 0, -3, 3, 3, 3), 'stone'), solid(box3(-6, 0, 38, 6, 4, 38.6), 'stone')]);
    const w = setup([spawn(900, at(0, 0, 9), PI, {}, 'lieutenant'), spawn(901, at(-1, 0, 41), PI), spawn(902, at(1, 0, 41), PI)], at(0, 3, 0), level), all = w.enemies as BanditActor[];
    w.step(emptyInput());
    for (const b of all) alertOn(w, b);
    let sieged = 0;
    for (let k = 0; k < SECS(16); k++) {
      // (the word is for those who have fallen behind)
      say(k > SECS(4) ? word : undefined);
      w.step(emptyInput());
      if ((all[0] as unknown as { besieged(): unknown }).besieged()) sieged++;
    }
    return { sieged, off: all.slice(1).map((b) => distXZ(b.pos, w.player.pos)) };
  };
  it('his men come on at the yard\u2019s word; without it they keep in cover where they are (the control)', () => {
    const sent = men(LAST), plain = men(undefined);
    expect(plain.sieged).toBeGreaterThan(SECS(4)); // (or nothing holds them there, and the row shows nothing)
    for (const d of plain.off) expect(d).toBeGreaterThan(30);
    for (const d of sent.off) expect(d).toBeLessThan(8);
  });
});
