// FORT VOLLEY — ONE ADMISSION CHECK (the enemies reviewer's second read, its own layouts with the REAL Bandit King): the
// turn goes to a post whose own, real draw check admits a draw on this step (this step's sighting, range, line, the lane
// clear of allies, the hold, the duel radius, its shot book) — there is no second predicate that can disagree with it.
// (1) The King standing in the longest-waiting post's firing lane does not stall the fort: the other two keep
// alternating every 4.9 s, and the blocked post shoots next when its lane clears. (2) The preferred post going blind on
// the very tick the gap expires costs no extra tick: the other post draws on that tick.
import { expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { box3, type Vec3 } from '../../core/math';
import { makeBanditKing } from '../bandit';
import { ARCHER_AI } from './archer';
import { arena, archerSpawn, at, flatLevel, solid } from './testkit';

const F = 15;
const watch = [at(0, 1.2, 0)];
const defaults = [at(13.5, 10, -12.5), at(-19.5, 6, 0), at(11.5, 7.5, 12.5)];
type King = ReturnType<typeof makeBanditKing>;
function prep(o: { posts: Vec3[]; bossAt: Vec3; narrowThird?: boolean }) {
  const home = { ...o.bossAt };
  const solids = o.posts.map((p, i) => {
    const r = o.narrowThird && i === 2 ? 0.4 : 1.5;
    return solid(box3(p.x - r, 0, p.z - r, p.x + r, p.y, p.z + r));
  });
  const level = flatLevel(solids);
  const w = arena(o.posts.map((p, i) => archerSpawn(110 + i, { ...p }, Math.atan2(-p.x, -p.z), { groupId: 2, fortId: F, watch: [...watch] })), at(0, 0, 0), { level, player: 'real' });
  const king: King = makeBanditKing({ id: 990, kind: 'shogun', boss: 'banditKing', pos: { ...home }, yaw: 0, groupId: 990, fortId: F }, level, { shuriken: w.kit.shuriken }, { henchmen: false });
  w.sim.add(king);
  const ctl = king as unknown as { decideIn: number };
  const step = (p?: Vec3) => {
    Object.assign(king.pos, home);
    Object.assign(king.vel, at(0, 0, 0));
    ctl.decideIn = 1e6;
    if (p) {
      Object.assign(w.player.pos, p);
      Object.assign(w.player.vel, at(0, 0, 0));
    }
    w.step(w.input([]));
  };
  step();
  king.notice(w.ctx(), w.player.pos, 'boss');
  expect(king.engaged).toBe(true);
  return { w, king, home, step };
}
type W = ReturnType<typeof prep>['w'];
const drawers = (w: W) => w.archers.filter((a) => a.debug().shot === 'draw');
const waver = (i: number) => at(Math.sin(i * 0.09) * 1.3, 0, Math.cos(i * 0.09) * 0.07);
const runTo = (fn: () => boolean, step: () => void, seconds = 12) => {
  for (let i = 0; i < Math.round(seconds / FIXED_DT); i++) {
    if (fn()) return;
    step();
  }
  expect(fn()).toBe(true);
};

it('the King in the longest-waiting post\'s lane: the other two keep alternating every 4.9 s; it shoots next when its lane clears', () => {
  const { w, king, home, step } = prep({ posts: [...defaults.slice(0, 2), at(0, 0.55, -24)], bossAt: at(0, 0, -12), narrowThird: true });
  // the King updates before the posts (the reviewer's order)
  w.sim.actors.splice(w.sim.actors.indexOf(king), 1);
  w.sim.actors.splice(1, 0, king);
  w.alertAll();
  const far = w.archers[2];
  for (let i = 0; i < 1320; i++) step(waver(i));
  const rel = w.releases();
  const ts = rel.map((r) => r.time);
  const gaps = ts.slice(1).map((t, k) => +(t - ts[k]).toFixed(3));
  console.log(`[lane] blocked 22 s: releases ${rel.map((r) => r.p.ownerId).join(',')}, gaps ${gaps.join(' ')}`);
  expect(w.releases(far.id)).toHaveLength(0);
  expect(rel.length).toBeGreaterThanOrEqual(4);
  expect(Math.max(...gaps)).toBeLessThanOrEqual(ARCHER_AI.fortVolleyGap + 1.0);
  // the lane clears: the blocked post (never loosed: the longest-waiting) takes the next turn
  home.x = 4;
  const n = w.releases().length;
  let i = 1320;
  runTo(() => w.releases().length > n, () => step(waver(i++)));
  expect(w.releases()[n].p.ownerId).toBe(far.id);
});

it('the preferred post goes blind on the very tick the gap expires: the other post draws on that tick (no extra tick)', () => {
  const rangePosts = [...defaults.slice(0, 2), at(0, 3, -33.1)];
  const { w, king, step } = prep({ posts: rangePosts, bossAt: at(0, 0, 12), narrowThird: true });
  w.alertAll();
  let i = 0;
  const tick = () => step(waver(i++));
  runTo(() => w.releases().length === 1, tick);
  expect(w.releases().map((x) => x.p.ownerId)).toEqual([110]);
  const t = w.releases()[0].time + ARCHER_AI.fortVolleyGap;
  runTo(() => w.sim.time >= t - 1e-8, tick);
  expect(king.engaged).toBe(true);
  expect((w.archers[1] as unknown as { seen: boolean }).seen).toBe(true);
  expect(drawers(w)).toHaveLength(0);
  w.sim.physics.setDynamicSolids([solid(box3(-13, 0, -4, -6, 18, 4))]); // 111 (the preferred: it has waited longest) goes blind
  tick();
  expect((w.archers[1] as unknown as { seen: boolean }).seen).toBe(false);
  console.log(`[blind] expiry tick ${w.sim.time.toFixed(3)}: drawing ${drawers(w).map((a) => a.id).join(',')}`);
  expect(drawers(w).map((a) => a.id)).toEqual([110]);
});
