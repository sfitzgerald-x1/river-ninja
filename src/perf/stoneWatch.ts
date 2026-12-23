// @ts-nocheck
// MEASURING ONLY, NEVER MERGED: how near THE LAST RESORT ever comes (player.ts `stoneT`, called for at 5 s): the highest count of any player of this
// branch, read in every step right after the inside test has added to it and before a return sets it back to nought.
import { Player } from '../mechanics/player/player';
export const stone = { cur: 0, top: 0, called: 0, steps: 0, inside: 0, long: new Map<string, number>() };
const P = Player.prototype, was = P.insideSolid;
P.insideSolid = function (ctx, mode) {
  const r = was.call(this, ctx, mode), t = this.stoneT;
  stone.steps++;
  stone.cur = t;
  if (t > 0) stone.inside++;
  if (t > stone.top) stone.top = t;
  if (this.stuckInStone) stone.called++;
  if (t > 0.6) { const q = this.body.pos, k = [q.x, q.y, q.z].map((n) => n.toFixed(1)).join(' '); stone.long.set(k, Math.max(stone.long.get(k) ?? 0, t)); }
  return r;
};
export function reset(): void { Object.assign(stone, { cur: 0, top: 0, called: 0, steps: 0, inside: 0 }); stone.long.clear(); }
export function report(name: string): void {
  console.log(`STONE ${name}: ${stone.steps} steps asked, ${stone.inside} of them in a solid; the highest count ${stone.top.toFixed(3)} s of 5; called for in ${stone.called}; places over 0.6 s: ${stone.long.size}`);
  for (const [k, t] of [...stone.long].sort((a, b) => b[1] - a[1]).slice(0, 40)) console.log(`STONE ${name}, over 0.6 s at ${k}: ${t.toFixed(2)} s`);
}
