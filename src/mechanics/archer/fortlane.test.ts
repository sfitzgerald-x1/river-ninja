// FORT VOLLEY — ONE ADMISSION CHECK (the enemies reviewer's second read, its own layouts with the REAL Bandit King): the
// turn goes to a post whose own, real draw check admits a draw on this step (this step's sighting, range, line, the lane
// clear of allies, the hold, the duel radius, its shot book) — there is no second predicate that can disagree with it.
// (1) The King standing in the longest-waiting post's firing lane does not stall the fort: the other two keep
// alternating every 4.9 s, and the blocked post shoots next when its lane clears. (2) The preferred post going blind on
// the very tick the gap expires costs no extra tick: the other post draws on that tick.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { box3, type Vec3 } from '../../core/math';
import { makeBanditKing } from '../bandit';
import { ARCHER_AI } from './archer';
import { arena, archerSpawn, at, flatLevel, solid } from './testkit';

const F = 15;
const watch = [at(0, 1.2, 0)];
const defaults = [at(13.5, 10, -12.5), at(-19.5, 6, 0), at(11.5, 7.5, 12.5)];
type King = ReturnType<typeof makeBanditKing>;
function prep(o: { posts: Vec3[]; bossAt: Vec3; narrowThird?: boolean; engaged?: boolean; extra?: ReturnType<typeof solid>[]; start?: Vec3 }) {
  const home = { ...o.bossAt };
  const solids = o.posts.map((p, i) => {
    const r = o.narrowThird && i === 2 ? 0.4 : 1.5;
    return solid(box3(p.x - r, 0, p.z - r, p.x + r, p.y, p.z + r));
  });
  const level = flatLevel([...solids, ...(o.extra ?? [])]);
  const w = arena(o.posts.map((p, i) => archerSpawn(110 + i, { ...p }, Math.atan2(-p.x, -p.z), { groupId: 2, fortId: F, watch: [...watch] })), o.start ?? at(0, 0, 0), { level, player: 'real' });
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
    // (he sways on one spot under their arrows for up to a minute: kept alive, or he would die, come back there and never be 3 m from it, and
    //  nobody draws at a man who has just come back: shared/arrival.ts)
    (w.player as unknown as { health: { heal(n: number): void } }).health.heal(9);
    w.step(w.input([]));
  };
  step();
  if (o.engaged !== false) {
    king.notice(w.ctx(), w.player.pos, 'boss');
    expect(king.engaged).toBe(true);
  }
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

it('the King in a post\'s lane: the other two keep alternating every 4.9 s; when its lane clears it joins the queue behind them', () => {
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
  // the lane clears: the blocked post JOINS THE QUEUE BEHIND the two already waiting (its wait counts from when it
  // could first draw) — it takes its turn after them, within two more turns
  home.x = 4;
  const n = w.releases().length;
  let i = 1320;
  runTo(() => w.releases().length > n + 2, () => step(waver(i++)), 20);
  const next = w.releases().slice(n, n + 3).map((r) => r.p.ownerId);
  console.log(`[lane] cleared: the next three releases ${next.join(',')}`);
  expect(next).toContain(far.id);
  expect(w.events('playerDied').length, 'he lived through it').toBe(0);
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

// THE DUEL RADIUS's HEIGHT BAND (the lead's ruling): "in the duel" = within 8 m of the King's body in plan AND the feet
// within ARCHER_AI.fortDuelHeight (3.5 m, his leap cap) of his — a percher above him is out of his reach and is shot.
describe('the duel radius counts only a player on the King\'s level', () => {
  const shots = (w: W, from: number) => w.events('enemyTelegraph', (p) => p.kind === 'shoot').filter((e) => e.time >= from);
  it('a player 6 m up on a wall-walk with the King directly below draws arrows at the volley\'s pace', () => {
    const walk = solid(box3(-3, 0, -1.5, 3, 6, 1.5));
    const { w, king, step } = prep({ posts: defaults, bossAt: at(0, 0, 3.5), extra: [walk], start: at(0, 6, 0) });
    w.alertAll();
    const t0 = w.sim.time;
    for (let i = 0; i < Math.round(20 / FIXED_DT); i++) step();
    const rel = w.releases().filter((r) => r.time >= t0).map((r) => r.time);
    const gaps = rel.slice(1).map((t, k) => t - rel[k]);
    console.log(`[duel-height] percher 6 m up, the King ${(w.player.pos.y - king.pos.y).toFixed(1)} m below, ${Math.hypot(w.player.pos.x - king.pos.x, w.player.pos.z - king.pos.z).toFixed(1)} m off: ${rel.length} releases in 20 s, gaps ${gaps.map((g) => g.toFixed(2)).join(' ')}`);
    expect(king.engaged).toBe(true);
    expect(rel.length).toBeGreaterThanOrEqual(3);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(ARCHER_AI.fortVolleyGap - 1e-6);
  });
  it('a player on the floor 7.9 m from his body draws nothing', () => {
    const { w, king, home, step } = prep({ posts: defaults, bossAt: at(0, 0, 9) });
    const half = king.bounds().max.z - king.pos.z;
    home.z = 7.9 + half;
    w.alertAll();
    const t0 = w.sim.time;
    for (let i = 0; i < Math.round(15 / FIXED_DT); i++) step();
    expect(king.engaged).toBe(true);
    expect(shots(w, t0)).toHaveLength(0);
  });
  it('a player on a 3 m crate beside him (inside the band) draws nothing', () => {
    const crate = solid(box3(-1, 0, -1, 1, 3, 1));
    const { w, king, step } = prep({ posts: defaults, bossAt: at(0, 0, 3), extra: [crate], start: at(0, 3, 0) });
    w.alertAll();
    const t0 = w.sim.time;
    for (let i = 0; i < Math.round(15 / FIXED_DT); i++) step();
    expect(king.engaged).toBe(true);
    expect(w.player.pos.y).toBeGreaterThan(2.9);
    expect(shots(w, t0)).toHaveLength(0);
  });
});

// HIS WHOLE FORT KNOWS (the lead's ruling): on the step the fort's boss engages, every living post archer of the fort is
// alerted to the player's position; each still needs its own line to draw; after he disengages they calm down by their
// ordinary timers. Before the engagement an unaware post is still a stealth target (fort.test.ts: assassinable from
// behind); DURING the fight every post is alert, so a silent approach behind one gets no assassination (intended).
describe('his whole fort knows when he engages', () => {
  // two blinds: posts 111 (west) and 112 (south-east) cannot see the player at the origin; 110 can
  const blinds = [solid(box3(-14, 0, -3, -13, 20, 3)), solid(box3(2, 0, 4, 12, 20, 5))];
  it('all three alert on that step; the two without sight draw only once they see him; after he disengages they calm down', () => {
    // (the player starts 70 m off, out of everyone's sight: nobody is engaged or alert; then he walks in — set at the
    // origin — and the King, 12 m off: outside the duel radius and in no post's lane, engages)
    const { w, king, home, step } = prep({ posts: defaults, bossAt: at(0, 0, -12), engaged: false, start: at(0, 0, 70) });
    w.sim.physics.setDynamicSolids(blinds);
    for (let i = 0; i < 5; i++) step(at(0, 0, 70));
    expect(king.engaged).toBe(false);
    expect(w.archers.map((a) => a.awareness())).toEqual(['unaware', 'unaware', 'unaware']);
    step(at(0, 0, 0));
    if (!king.engaged) king.notice(w.ctx(), w.player.pos, 'boss');
    expect(king.engaged).toBe(true);
    step();
    expect(w.archers.map((a) => a.awareness())).toEqual(['alert', 'alert', 'alert']);
    // 15 s blinded: only 110 draws
    const t0 = w.sim.time;
    for (let i = 0; i < Math.round(15 / FIXED_DT); i++) step();
    const by = w.events('enemyTelegraph', (p) => p.kind === 'shoot').filter((e) => e.time >= t0).map((e) => e.p.enemyId);
    expect(king.engaged).toBe(true);
    expect(by.length).toBeGreaterThan(0);
    expect(by.every((id) => id === 110)).toBe(true);
    // the blinds come down: the other two draw once they see him
    w.sim.physics.setDynamicSolids([]);
    const t1 = w.sim.time;
    const drawnSince = () => new Set(w.events('enemyTelegraph', (p) => p.kind === 'shoot').filter((e) => e.time >= t1).map((e) => e.p.enemyId));
    // (until both have drawn, at most 25 s — the player stands at the origin, alive)
    for (let i = 0; i < Math.round(25 / FIXED_DT) && !(drawnSince().has(111) && drawnSince().has(112)); i++) step(at(0, 0, 0));
    expect(w.player.alive()).toBe(true);
    const by2 = drawnSince();
    console.log(`[fort-alert] blinded 15 s: draws by ${[...new Set(by)].join(',')}; lines open 25 s: draws by ${[...by2].join(',')}`);
    expect(by2.has(111) && by2.has(112)).toBe(true);
    // he disengages; the player hides from every post: they calm down by their ordinary timers (none stays alert)
    home.z = -60; // (he goes home, out of sight: no fresh engagement)
    (king as unknown as { disengage(ctx: unknown): void }).disengage(w.ctx());
    expect(king.engaged).toBe(false);
    w.sim.physics.setDynamicSolids([solid(box3(-3, 0, -3, 3, 20, -2.5)), solid(box3(-3, 0, 2.5, 3, 20, 3)), solid(box3(-3, 0, -3, -2.5, 20, 3)), solid(box3(2.5, 0, -3, 3, 20, 3))]);
    for (let i = 0; i < Math.round(60 / FIXED_DT); i++) step();
    console.log(`[fort-alert] after disengage, hidden 60 s: ${w.archers.map((a) => a.awareness()).join(', ')}`);
    expect(w.archers.every((a) => a.awareness() !== 'alert')).toBe(true);
  });
});
