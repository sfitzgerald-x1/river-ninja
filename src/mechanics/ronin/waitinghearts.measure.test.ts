// (a measurement, never merged: read its [wait] lines) how many hearts come back BY WAITING in the Hollow Ronin's accepted rows, and what changes without them
import { expect, it } from 'vitest';
import { roninFight, shrineArena, type RoninBot } from './bots';
type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const med = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] : NaN);
function one(kind: RoninBot, seed: number, off: boolean, arena: boolean) {
  let hearts = 0;
  const at: number[] = [];
  const f = roninFight(kind, seed, {
    phantoms: 3, abilities: true, maxTime: 300, ...(arena ? shrineArena(1) : {}),
    onSetup: (w: B) => {
      const p = w.player, own = p.regen.bind(p);
      p.regen = (ctx: B) => {
        const b = p.health.hp;
        own(ctx);
        if (p.health.hp > b) {
          hearts += p.health.hp - b;
          at.push(ctx.time);
          if (off) p.health.hp = b;
        }
      };
    },
  } as B);
  return { f, hearts, at };
}
for (const arena of [false, true]) for (const kind of ['decent', 'skilled'] as RoninBot[])
  it(`${kind}, ${arena ? 'his real shrine' : 'the bench floor'}`, () => {
    const on: B[] = [], off: B[] = [];
    let fights = 0, hearts = 0, changed = 0;
    for (let s = 0; s < 20; s++) {
      const a = one(kind, s, false, arena), b = a.hearts ? one(kind, s, true, arena) : a;
      on.push(a.f); off.push(b.f);
      if (a.hearts) {
        fights++; hearts += a.hearts;
        const res = (x: B) => (x.won ? 'won' : x.died ? 'died' : 'time');
        if (res(a.f) !== res(b.f)) changed++;
        console.log(`[wait]   ${kind} ${arena ? 'shrine' : 'floor'} seed ${s}: ${a.hearts} back at ${a.at.map((t) => t.toFixed(0)).join(' ')} s; ${res(a.f)} ${a.f.t.toFixed(0)} s, ${a.f.pipsLost} lost -> without ${res(b.f)} ${b.f.t.toFixed(0)} s, ${b.f.pipsLost} lost`);
      }
    }
    const row = (x: B[]) => `${x.filter((f) => f.won).length}/20 won, hearts lost median ${med(x.map((f) => f.pipsLost))} (wins ${med(x.filter((f) => f.won).map((f) => f.pipsLost))}), win ${med(x.filter((f) => f.won).map((f) => f.t)).toFixed(0)} s`;
    console.log(`[wait] ${kind} ${arena ? 'shrine' : 'floor'}: hearts back by waiting in ${fights} of 20 fights, ${hearts} in all; results changed ${changed}; with: ${row(on)}; without: ${row(off)}`);
    expect(on.length).toBe(20);
  }, 7_200_000);
