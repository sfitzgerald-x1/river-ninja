// THE FORT VOLLEY (the lead, from the fort bench: the posts are meant to be TAKEN and to matter before and around the
// King's fight, not decide it — the average player won 3 of 40 on the full fort, +9 to +17 without the archers). While
// the fort's boss is ENGAGED: (a) one draw at a time per fort, ARCHER_AI.fortVolleyGap after the fort's last release;
// (b) the turn rotates — the longest-waiting post that sees the player next; (d) before he engages and after: exactly as
// before. THE DUEL RADIUS (the lead's ruling, "they will not shoot into their King's melee"): while he is engaged no post
// archer draws at a player within ARCHER_AI.fortDuelRadius (8 m) of his body, and a draw under way is dropped the tick
// the player steps in. A stand-in fort boss (bossInfo + holdsAllies, as fort.test.ts) is engaged or not by hand. (The
// volley tests keep the player well clear of him: the boss stands 70 m off.)
import { describe, expect, it } from 'vitest';
import type { Actor, CharacterView } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { box3 } from '../../core/math';
import { NO_HIT } from '../shared/damage';
import { ARCHER_AI } from './archer';
import { PRESSURE, slotHolders } from './pressure';
import { archerSpawn, arena, at, flatLevel, solid } from './testkit';

const FORT = 7;
const post = (b: Box3) => ({ box: b, pos: at((b.min.x + b.max.x) / 2, b.max.y, (b.min.z + b.max.z) / 2) });
const POSTS = [post(box3(12, 0, -14, 15, 10, -11)), post(box3(-21, 0, -6, -18, 6, 6)), post(box3(10, 0, 11, 13, 7.5, 14))];
const WATCH = [at(0, 1.2, 0), at(-5, 1.2, -4), at(5, 1.2, 4)];
class FakeBoss {
  readonly id = 990;
  readonly kind = 'shogun' as const;
  readonly faction = 'enemy' as const;
  readonly pos = at(70, 0, 70);
  readonly vel = at(0, 0, 0);
  readonly yaw = 0;
  engaged = true;
  bossInfo() {
    return { name: 'King', fortId: FORT, engaged: this.engaged, phase: 1 as const, boss: 'banditKing' as const };
  }
  holdsAllies() {
    return false;
  }
  notice() {}
  bounds(): Box3 {
    return box3(this.pos.x - 0.6, this.pos.y, this.pos.z - 0.6, this.pos.x + 0.6, this.pos.y + 2.2, this.pos.z + 0.6);
  }
  alive() {
    return true;
  }
  hp() {
    return 100;
  }
  maxHp() {
    return 100;
  }
  awareness() {
    return 'alert' as const;
  }
  receiveHit() {
    return NO_HIT;
  }
  update() {}
  view(): CharacterView {
    return { id: this.id, kind: 'shogun', pos: { ...this.pos }, vel: { ...this.vel }, yaw: 0, anim: 'idle', animTime: 0, animProgress: 0, comboIndex: 0, charge: 0, grounded: true, wallNormal: null, climbDir: null, height: 1.8, hp: 100, maxHp: 100, invulnerable: false, hitFlash: 0, awareness: 'alert', hidden: false, aim: null, targetId: null } as unknown as CharacterView;
  }
}
/** Three post archers of fort FORT alerted to a player circling the court for `seconds`; per-tick draw states and every
 *  release (time, archer). */
function chase(engaged: boolean, seconds = 90) {
  const spawns = POSTS.map((p, i) => archerSpawn(110 + i, { ...p.pos }, Math.atan2(-p.pos.x, -p.pos.z), { groupId: 2, fortId: FORT, watch: WATCH.map((v) => ({ ...v })) }));
  const w = arena(spawns, at(0, 0, -9), { level: flatLevel(POSTS.map((p) => solid(p.box))), player: 'stub' });
  const boss = new FakeBoss();
  boss.engaged = engaged;
  w.sim.add(boss as unknown as Actor);
  w.step();
  w.alertAll();
  let maxDrawing = 0;
  let maxHolders = 0;
  for (let i = 0; i < Math.round(seconds / FIXED_DT); i++) {
    const ang = (i * FIXED_DT * 6) / 9;
    const p = w.player.pos as Vec3;
    p.x = Math.sin(ang) * 9;
    p.z = -Math.cos(ang) * 9;
    w.step();
    maxDrawing = Math.max(maxDrawing, w.archers.filter((a) => (a as unknown as { shot: string }).shot === 'draw').length);
    maxHolders = Math.max(maxHolders, slotHolders(w.sim.physics, w.player.id).length);
  }
  const rel = w.releases().map((e) => ({ t: e.time, by: e.p.ownerId as number }));
  return { w, rel, maxDrawing, maxHolders };
}
const gaps = (rel: { t: number }[]) => rel.slice(1).map((r, k) => r.t - rel[k].t);

describe('THE FORT VOLLEY (the boss engaged)', () => {
  it('(a) one draw at a time per fort, and fortVolleyGap between two of its releases', () => {
    const { rel, maxDrawing } = chase(true);
    const g = gaps(rel);
    console.log(`[volley] engaged: ${rel.length} releases in 90 s, min gap ${Math.min(...g).toFixed(2)} s, most drawing at once ${maxDrawing}`);
    expect(rel.length).toBeGreaterThan(5);
    expect(maxDrawing).toBe(1);
    expect(Math.min(...g)).toBeGreaterThanOrEqual(ARCHER_AI.fortVolleyGap - 1e-6);
  });
  it('(b) the turn rotates: no post looses twice in a row while another sees him', () => {
    const { rel, w } = chase(true);
    const by: Record<number, number> = {};
    for (const r of rel) by[r.by] = (by[r.by] ?? 0) + 1;
    const repeats = rel.slice(1).filter((r, k) => r.by === rel[k].by).length;
    console.log(`[volley] releases per post ${w.archers.map((a) => by[a.id] ?? 0).join(' / ')}, back-to-back repeats ${repeats}`);
    // every post that sees the court gets turns; a repeat only when no other post saw him
    expect(w.archers.filter((a) => (by[a.id] ?? 0) > 0).length).toBeGreaterThanOrEqual(2);
    expect(repeats).toBeLessThanOrEqual(Math.floor(rel.length / 4));
  });
  // RESTATED for the archer budget (the lead's ruling (i′)): "draws overlap" is gone — before he engages the budget queues
  // the posts like any archers and rotates their turns, so two draws no longer start together; there is still no FORT limit.
  it('(d) before he engages (and after): no fort limit; at most k hold a turn at once; releases come closer together than the fort\'s gap', () => {
    const { rel, maxDrawing, maxHolders } = chase(false);
    const g = gaps(rel);
    console.log(`[volley] not engaged: ${rel.length} releases in 90 s, min gap ${Math.min(...g).toFixed(2)} s, most drawing at once ${maxDrawing}, most holding a turn ${maxHolders}`);
    expect(maxHolders).toBeLessThanOrEqual(PRESSURE.k);
    expect(maxDrawing).toBeLessThanOrEqual(PRESSURE.k);
    expect(Math.min(...g)).toBeLessThan(ARCHER_AI.fortVolleyGap);
  });
});

/** Three post archers alerted to a player standing at `at`; the stand-in boss at `bossAt`. */
function duel(engaged: boolean, at: Vec3, bossAt: Vec3) {
  const spawns = POSTS.map((p, i) => archerSpawn(110 + i, { ...p.pos }, Math.atan2(-p.pos.x, -p.pos.z), { groupId: 2, fortId: FORT, watch: WATCH.map((v) => ({ ...v })) }));
  const w = arena(spawns, at, { level: flatLevel(POSTS.map((p) => solid(p.box))), player: 'stub' });
  const boss = new FakeBoss();
  boss.engaged = engaged;
  Object.assign(boss.pos, bossAt);
  w.sim.add(boss as unknown as Actor);
  w.step();
  w.alertAll();
  return { w, boss };
}
const draws = (w: ReturnType<typeof duel>['w']) => w.events('enemyTelegraph', (p) => p.kind === 'shoot').length;
const drawing = (w: ReturnType<typeof duel>['w']) => w.archers.filter((a) => (a as unknown as { shot: string }).shot === 'draw').length;

describe('THE DUEL RADIUS (the boss engaged)', () => {
  it(`60 s with the player inside ${ARCHER_AI.fortDuelRadius} m of the engaged boss: no draw starts, nothing is loosed`, () => {
    const { w } = duel(true, at(0, 0, -5), at(0, 0, -1)); // 3.4 m from his body
    w.run(60);
    expect(draws(w)).toBe(0);
    expect(w.releases().length).toBe(0);
  });
  it('a draw under way is DROPPED on the tick he steps inside; outside it again (9 m) the volley applies', () => {
    const { w, boss } = duel(true, at(0, 0, -9), at(0, 0, 3.6)); // 12 m from his body
    w.run(15, undefined, () => drawing(w) > 0);
    expect(drawing(w)).toBe(1);
    const before = w.releases().length;
    boss.pos.z = -5; // he is now 3.4 m from the player
    w.step();
    expect(drawing(w)).toBe(0);
    expect(w.archers.reduce((n, a) => n + a.aborts.duel, 0)).toBe(1);
    expect(w.releases().length).toBe(before);
    // at 9 m (8.4 m from his body): the volley — one at a time, the gap between releases
    boss.pos.z = -9 + 9;
    w.run(45);
    const rel = w.releases().slice(before).map((e) => e.time);
    expect(rel.length).toBeGreaterThan(2);
    expect(Math.min(...rel.slice(1).map((t, k) => t - rel[k]))).toBeGreaterThanOrEqual(ARCHER_AI.fortVolleyGap - 1e-6);
  });
  it('the boss NOT engaged: the player at his side is shot at as on main (no radius, no volley gap)', () => {
    const { w } = duel(false, at(0, 0, -5), at(0, 0, -1));
    w.run(40);
    const rel = w.releases().map((e) => e.time);
    expect(rel.length).toBeGreaterThan(4);
    expect(Math.min(...rel.slice(1).map((t, k) => t - rel[k]))).toBeLessThan(ARCHER_AI.fortVolleyGap);
  });
});

/** Archers of fort FORT on the given posts, alerted to a stub player standing at `at`; the stand-in boss far off. */
function posted(posts: ReturnType<typeof post>[], at0: Vec3, engaged: boolean) {
  const spawns = posts.map((p, i) => archerSpawn(110 + i, { ...p.pos }, Math.atan2(at0.x - p.pos.x, at0.z - p.pos.z), { groupId: 2, fortId: FORT, watch: [at(at0.x, 1.2, at0.z)] }));
  const w = arena(spawns, at0, { level: flatLevel(posts.map((p) => solid(p.box))), player: 'stub' });
  const boss = new FakeBoss();
  boss.engaged = engaged;
  w.sim.add(boss as unknown as Actor);
  w.step();
  w.alertAll();
  return { w, boss };
}
const relTimes = (w: ReturnType<typeof posted>['w'], from = 0) => w.releases().filter((e) => e.time >= from).map((e) => ({ t: e.time, by: e.p.ownerId as number }));

describe('THE VOLLEY — the turn goes only to a post that can start a draw now (review)', () => {
  // two posts 14–16 m from the player, a third 43.3 m off: it SEES him (alert sight 44 m) but cannot shoot (maxRange 40)
  const NEAR = [post(box3(12, 0, -1.5, 15, 6, 1.5)), post(box3(-15, 0, -1.5, -12, 6, 1.5))];
  const FAR = post(box3(-1.5, 0, 41.8, 1.5, 6, 44.8));
  it('a post that sees him but is out of range never holds the turn: the two in range alternate every gap (± one draw)', () => {
    const { w } = posted([...NEAR, FAR], at(0, 0, 0), true);
    w.run(60);
    const rel = relTimes(w, 5);
    const g = rel.slice(1).map((r, k) => r.t - rel[k].t);
    const far = w.archers[2];
    console.log(`[volley-review] far post ${far.pos.z.toFixed(1)} m: releases ${rel.length}, gaps ${g.map((x) => x.toFixed(2)).join(' ')}, by ${rel.map((r) => r.by).join(',')}`);
    expect(rel.some((r) => r.by === far.id)).toBe(false);
    expect(Math.max(...g)).toBeLessThanOrEqual(ARCHER_AI.fortVolleyGap + 1.0);
  });
  it('a post coming into range takes its place by waiting time: it shoots next', () => {
    const { w } = posted([...NEAR, FAR], at(0, 0, 0), true);
    w.run(20);
    const far = w.archers[2];
    // the player walks 5 m toward the far post (2.5 m/s): it is now in range, and it has waited longest (never loosed)
    w.run(2, undefined, () => {
      w.player.pos.z = Math.min(5, w.player.pos.z + 2.5 * FIXED_DT);
    });
    // the next draw STARTED after the walk is the far post's (a draw begun during the walk, by a post in range, may finish)
    const shoots = () => w.events('enemyTelegraph', (p) => p.kind === 'shoot');
    const d0 = shoots().length;
    w.run(15, undefined, () => shoots().length > d0);
    expect(shoots()[d0].p.enemyId).toBe(far.id);
  });
});

describe('THE VOLLEY — the engagement edges (review)', () => {
  // RESTATED (its PRECONDITION only, the lead's ruling (i′)): the budget rotates the posts' turns before he engages, so two
  // posts drawing together is built with the budget raised to k = 3 inside this test; its RULE is asserted exactly as before.
  // (This does NOT show that the precondition — two posts drawing at once — arises under k = 2: it need not.)
  it('on the step the boss engages, at most one draw under way survives (the earliest started)', () => {
    const k0 = PRESSURE.k;
    PRESSURE.k = 3;
    try {
    const { w, boss } = posted(POSTS, at(0, 0, -9), false);
    // the player circles 9 m round the court (as the chase) until two posts are drawing together (no fort limit yet)
    for (let i = 0; i < Math.round(90 / FIXED_DT) && drawing(w) < 2; i++) {
      const ang = (i * FIXED_DT * 6) / 9;
      const p = w.player.pos as Vec3;
      p.x = Math.sin(ang) * 9;
      p.z = -Math.cos(ang) * 9;
      w.step();
    }
    expect(drawing(w)).toBeGreaterThanOrEqual(2);
    const started = w.archers.filter((a) => (a as unknown as { shot: string }).shot === 'draw').map((a) => ({ id: a.id, at: (a as unknown as { drawAt: number }).drawAt }));
    const earliest = started.reduce((b, x) => (x.at < b.at ? x : b)).id;
    boss.engaged = true;
    w.step();
    expect(drawing(w)).toBe(1);
    expect(w.archers.find((a) => (a as unknown as { shot: string }).shot === 'draw')!.id).toBe(earliest);
    expect(w.archers.reduce((n, a) => n + a.aborts.volley, 0)).toBe(started.length - 1);
    } finally {
      PRESSURE.k = k0;
    }
  });
  it('after he disengages (or dies, or resets) the next engagement starts clean: no wait on the old fight', () => {
    const { w, boss } = posted(POSTS, at(0, 0, -9), true);
    w.run(20, undefined, () => w.releases().length > 0);
    const t0 = w.releases()[0].time;
    boss.engaged = false;
    w.step();
    boss.engaged = true;
    // a draw starts well before the old fight's gap would have allowed one (its last release + fortVolleyGap)
    const d0 = w.events('enemyTelegraph', (p) => p.kind === 'shoot').length;
    w.run(ARCHER_AI.fortVolleyGap, undefined, () => w.events('enemyTelegraph', (p) => p.kind === 'shoot').length > d0);
    const next = w.events('enemyTelegraph', (p) => p.kind === 'shoot').at(-1)!.time;
    expect(next).toBeLessThan(t0 + ARCHER_AI.fortVolleyGap);
  });
  it('a reset mid-draw: the draw under way runs on as on main (the record is cleared), and the next fight starts clean', () => {
    const { w, boss } = posted(POSTS, at(0, 0, -9), true);
    w.run(20, undefined, () => drawing(w) > 0);
    const n0 = w.releases().length;
    boss.engaged = false; // his reset
    w.run(3);
    expect(w.releases().length).toBeGreaterThan(n0); // the draw under way was loosed
    boss.engaged = true;
    const d0 = w.events('enemyTelegraph', (p) => p.kind === 'shoot').length;
    w.run(ARCHER_AI.fortVolleyGap + 3, undefined, () => w.events('enemyTelegraph', (p) => p.kind === 'shoot').length > d0);
    expect(w.events('enemyTelegraph', (p) => p.kind === 'shoot').length).toBeGreaterThan(d0);
  });
});
