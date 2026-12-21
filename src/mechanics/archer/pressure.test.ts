// ARCHER PRESSURE (the lead's step B): N archers round one still target in the open — of ONE group, and of N DIFFERENT
// groups. With the budget k = 2: arrows landed per minute equal two archers' rate for every N ≥ 2, the smallest gap between
// two landings is ≥ 0.25 s, and nobody starves (each archer looses again within three of its own cycles). With a blade
// landing scripted every 0.3 s on the same target (another group's), no arrow lands within 0.25 s of one.
import { describe, expect, it } from 'vitest';
import type { Actor, CharacterView } from '../../core/contract';
import { box3, type Box3, type Vec3 } from '../../core/math';
import { squadFor } from '../enemies';
import { TACTICS } from '../enemies/tactics';
import { NO_HIT } from '../shared/damage';
import { ARCHER } from '../shared/tuning';
import { ARCHER_AI } from './archer';
import { PRESSURE, slotHolders } from './pressure';
import { createArcher } from './index';
import { arena, archerSpawn, at } from './testkit';

const FORT = 7;
/** The fort's boss (its fight engaged or not), far from the court so its hold never applies. */
class FakeBoss {
  readonly id = 990;
  readonly kind = 'shogun' as const;
  readonly faction = 'enemy' as const;
  readonly pos = at(70, 0, 70);
  readonly vel = at(0, 0, 0);
  readonly yaw = 0;
  constructor(public engaged: boolean) {}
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

const R = 18; // m from the target
const ROW_T = 120; // s of each row
/** One archer's cycle at its slowest: the draw, the release, the longest cooldown (× the class's widest variance). */
const CYCLE = ARCHER.drawTelegraph + ARCHER.release + ARCHER.cooldownMax * 1.25;

/** `n` archers round the target: of one group, of n groups, or `fort` posts of one fort (its boss engaged or not) —
 *  `field` more archers of another group alongside them in the mixed row. */
function row(n: number, groups: 'one' | 'many' | 'fort', o: { engaged?: boolean; field?: number; seconds?: number; fieldGroups?: 'one' | 'many' } = {}) {
  const T = o.seconds ?? ROW_T;
  const field = o.field ?? 0;
  const spawns = Array.from({ length: n + field }, (_, i) => {
    const a = (2 * Math.PI * i) / (n + field);
    const p: Vec3 = at(Math.sin(a) * R, 0, Math.cos(a) * R);
    const isPost = groups === 'fort' && i < n;
    return archerSpawn(800 + i, p, Math.atan2(-p.x, -p.z), isPost ? { groupId: 2, fortId: FORT } : { groupId: groups === 'one' || (groups === 'fort' && i >= n && o.fieldGroups !== 'many') ? 1 : 10 + i });
  });
  const w = arena(spawns, at(0, 0, 0), { player: 'stub' });
  if (groups === 'fort') w.sim.add(new FakeBoss(!!o.engaged) as unknown as Actor);
  w.step();
  w.alertAll();
  const heal = () => (w.player as unknown as { health?: { heal(n: number): void } }).health?.heal(99);
  let maxHolders = 0;
  let maxThreats = 0;
  let maxDrawing = 0;
  const owner = new Map<number, number>();
  w.sim.events.on('throw', (e) => {
    if ((e as { kind?: string }).kind === 'arrow') owner.set((e as { projectileId: number }).projectileId, (e as { ownerId: number }).ownerId);
  });
  while (w.sim.time < T) {
    w.step();
    heal();
    Object.assign(w.player.pos, { x: 0, y: 0, z: 0 });
    // (the cap from PHYSICAL threats — archers drawing / releasing and the owners of arrows in the air — not the budget's books)
    const th = new Set<number>();
    for (const a of w.archers as unknown as { id: number; alive(): boolean; shot: string }[]) if (a.alive() && (a.shot === 'draw' || a.shot === 'release')) th.add(a.id);
    for (const p of w.sim.projectiles as unknown as { id: number; alive(): boolean; isStuck?(): boolean; view(): { kind: string } }[]) if (p.alive() && !(p.isStuck?.() ?? false) && p.view().kind === 'arrow' && owner.has(p.id)) th.add(owner.get(p.id)!);
    maxThreats = Math.max(maxThreats, th.size);
    maxHolders = Math.max(maxHolders, slotHolders(w.sim.physics, w.player.id).length);
    maxDrawing = Math.max(maxDrawing, w.archers.filter((a) => (a as unknown as { shot: string }).shot === 'draw').length);
  }
  const hits = w.arrowHits().map((e) => e.time).sort((a, b) => a - b);
  const rel = new Map<number, number[]>();
  for (const e of w.releases()) {
    const id = e.p.ownerId as number;
    if (!rel.has(id)) rel.set(id, []);
    rel.get(id)!.push(e.time);
  }
  let minGap = Infinity;
  for (let i = 1; i < hits.length; i++) minGap = Math.min(minGap, hits[i] - hits[i - 1]);
  let worstWait = 0;
  for (const s of spawns) {
    const ts = [0, ...(rel.get(s.id) ?? []), T];
    for (let i = 1; i < ts.length; i++) worstWait = Math.max(worstWait, ts[i] - ts[i - 1]);
  }
  const all = [...rel.values()].flat().sort((a, b) => a - b);
  let minRelGap = Infinity;
  for (let i = 1; i < all.length; i++) minRelGap = Math.min(minRelGap, all[i] - all[i - 1]);
  const posts = groups === 'fort' ? spawns.slice(0, n).map((x) => x.id) : [];
  const byPost = posts.reduce((q, id) => q + (rel.get(id)?.length ?? 0), 0);
  return { byPost, perMin: (hits.length / T) * 60, loosedPerMin: (all.length / T) * 60, releases: all.length, minGap, minRelGap, worstWait, maxHolders, maxThreats, maxDrawing, silent: spawns.filter((s) => !rel.get(s.id)?.length).length };
}

describe('ARCHER PRESSURE: k = 2 archers at one target, across groups', () => {
  // (one test per roster size — each ≈ 1–3 s at one worker; the N = 1 row of each kind is its single archer's rate)
  const one: Record<string, number> = {};
  for (const groups of ['one', 'many', 'fort'] as const)
    for (const n of [1, 2, 3, 4, 5, 6])
      it(`N = ${n} ${groups === 'one' ? 'archers of ONE group' : groups === 'many' ? 'archers of N different groups' : 'POSTS of one fort, before its boss engages,'} round a still target: ${n === 1 ? "one archer's rate" : "two archers' rate"}, landings ≥ 0.25 s apart, nobody starved`, { timeout: 120_000 }, () => {
        const r = row(n, groups);
        console.log(`[pressure] ${groups} N ${n}: loosed ${r.loosedPerMin.toFixed(1)}/min, landed ${r.perMin.toFixed(1)}/min (releases ${r.releases}, holders ≤ ${r.maxHolders}, min gap ${r.minGap.toFixed(2)} s, longest wait ${r.worstWait.toFixed(1)} s, silent ${r.silent})`);
        if (n === 1) one[groups] = r.loosedPerMin;
        const single = one[groups] ?? row(1, groups).loosedPerMin;
        expect(r.maxHolders, `N ${n}: never more than k at once`).toBeLessThanOrEqual(PRESSURE.k);
        expect(r.maxThreats, `N ${n}: never more than k physical threats (drawing / releasing / an arrow in the air)`).toBeLessThanOrEqual(PRESSURE.k);
        expect(r.minGap, `N ${n}: landings ≥ 0.25 s apart`).toBeGreaterThanOrEqual(TACTICS.slashSpacing - 1e-9);
        expect(r.silent, `N ${n}: every archer looses`).toBe(0);
        expect(r.worstWait, `N ${n}: nobody starves (each looses within three of its own cycles, ${(3 * CYCLE).toFixed(1)} s)`).toBeLessThanOrEqual(Math.max(3, Math.ceil(n / PRESSURE.k)) * CYCLE + 1e-6);
        // the pressure: arrows LOOSED at him per minute (every one aimed at a still target)
        if (n >= 2) expect(Math.abs(r.loosedPerMin - 2 * single) / (2 * single), `N ${n}: two archers' rate (${r.loosedPerMin.toFixed(1)} against 2 × ${single.toFixed(1)} / min)`).toBeLessThanOrEqual(0.1);
      });
  for (const n of [1, 2, 3, 4, 5, 6])
    it(`N = ${n} POSTS of one fort, its boss ENGAGED: the fort's own one-at-a-time (one draw at a time, its gap between releases), and never more than k holding a turn`, { timeout: 120_000 }, () => {
      const r = row(n, 'fort', { engaged: true });
      console.log(`[pressure] fort engaged N ${n}: loosed ${r.loosedPerMin.toFixed(1)}/min (drawing ≤ ${r.maxDrawing}, holders ≤ ${r.maxHolders}, min release gap ${r.minRelGap.toFixed(2)} s, silent ${r.silent})`);
      expect(r.maxDrawing, `N ${n}: one draw at a time`).toBeLessThanOrEqual(1);
      expect(r.maxHolders, `N ${n}: never more than k`).toBeLessThanOrEqual(PRESSURE.k);
      if (r.releases > 1) expect(r.minRelGap, `N ${n}: the fort's gap`).toBeGreaterThanOrEqual(ARCHER_AI.fortVolleyGap - 1e-6);
    });
  it('MIXED: 2 fort posts (its boss not engaged) + 2 field archers of another group: at most k turns in all, nobody starved beyond three of its own cycles', { timeout: 120_000 }, () => {
    const r = row(2, 'fort', { field: 2 });
    console.log(`[pressure] mixed 2 posts + 2 field: loosed ${r.loosedPerMin.toFixed(1)}/min, holders ≤ ${r.maxHolders}, longest wait ${r.worstWait.toFixed(1)} s, silent ${r.silent}`);
    expect(r.maxHolders).toBeLessThanOrEqual(PRESSURE.k);
    expect(r.maxThreats).toBeLessThanOrEqual(PRESSURE.k);
    expect(r.silent).toBe(0);
    expect(r.worstWait).toBeLessThanOrEqual(3 * CYCLE + 1e-6);
  });
  // SOL #446 (2): field archers must not shut an ENGAGED fort's volley out — the fort's nominee competes for the turns
  it("SOL #446 (2) MIXED, the fort's boss ENGAGED: 2 posts + 2 field archers of TWO other groups, 45 s: the fort still looses (its volley gets turns), never more than k threats", { timeout: 120_000 }, () => {
    const r = row(2, 'fort', { field: 2, engaged: true, seconds: 45, fieldGroups: 'many' });
    console.log(`[pressure] mixed, fort engaged, 45 s: fort releases ${r.byPost}, field releases ${r.releases - r.byPost}, threats ≤ ${r.maxThreats}`);
    expect(r.byPost, "the fort's posts loose").toBeGreaterThanOrEqual(5);
    expect(r.releases - r.byPost, 'the field archers loose').toBeGreaterThanOrEqual(5);
    expect(r.maxThreats).toBeLessThanOrEqual(PRESSURE.k);
  });
});

// SOL #446 (1): an archer that cannot draw this step (its squad's landing book refuses it) must never block an award
describe('SOL #446 (1): a waiter its own squad refuses blocks nobody', () => {
  it("three archers of three squads; the first two squads' landing books refuse every arrival window: the third, clear archer shoots (10 s)", { timeout: 120_000 }, () => {
    const spawns = [0, 1, 2].map((i) => {
      const a = (2 * Math.PI * i) / 3;
      const p: Vec3 = at(Math.sin(a) * R, 0, Math.cos(a) * R);
      return archerSpawn(800 + i, p, Math.atan2(-p.x, -p.z), { groupId: 1 + i });
    });
    const w = arena(spawns, at(0, 0, 0), { player: 'stub' });
    w.step();
    w.alertAll();
    // squads 1 and 2: ten scripted members whose slashes land every 0.2 s ahead — every arrow window of theirs is refused
    const blockers: { sq: ReturnType<typeof squadFor>; ids: number[] }[] = [1, 2].map((g) => {
      const sq = squadFor(w.sim.physics, g);
      const ids = Array.from({ length: 12 }, (_, k) => 970000 + g * 100 + k);
      for (const id of ids) sq.join({ id, pos: { x: 0, y: 0, z: 30 }, alive: () => true } as never);
      return { sq, ids };
    });
    const heal = () => (w.player as unknown as { health?: { heal(n: number): void } }).health?.heal(99);
    while (w.sim.time < 10) {
      for (const b of blockers) b.ids.forEach((id, k) => b.sq.reserveSlash(id, w.sim.time + 0.2 * (k + 1)));
      w.step();
      heal();
      Object.assign(w.player.pos, { x: 0, y: 0, z: 0 });
    }
    const by = (id: number) => w.releases(id).length;
    console.log(`[pressure] Sol #446 (1): releases ${spawns.map((s) => `${s.id}: ${by(s.id)}`).join(' · ')}`);
    expect(by(802), 'the clear archer of the third squad shoots').toBeGreaterThanOrEqual(1);
  });
});

// SOL #446 re-read (1): four ENGAGED forts of one post each, and a field archer arriving late that UPDATES FIRST (the forts
// award after the actor loop): the forts and the field archer compete in one award decision — it shoots.
describe('SOL #446 re-read (1): engaged forts cannot starve a field archer that stays eligible', () => {
  it('four engaged forts (one post each) + a late field archer first in the update order, 90 s: the field archer looses, never more than k threats', { timeout: 120_000 }, () => {
    class Boss extends FakeBoss {
      constructor(
        readonly bid: number,
        readonly fort: number,
      ) {
        super(true);
        (this as unknown as { id: number }).id = bid;
      }
      bossInfo() {
        return { ...super.bossInfo(), fortId: this.fort };
      }
    }
    const spawns = [0, 1, 2, 3].map((i) => {
      const a = (2 * Math.PI * i) / 5;
      const p: Vec3 = at(Math.sin(a) * R, 0, Math.cos(a) * R);
      return archerSpawn(800 + i, p, Math.atan2(-p.x, -p.z), { groupId: 20 + i, fortId: 30 + i });
    });
    const w = arena(spawns, at(0, 0, 0), { player: 'stub' });
    for (let i = 0; i < 4; i++) w.sim.add(new Boss(990 + i, 30 + i) as unknown as Actor);
    w.step();
    w.alertAll();
    const heal = () => (w.player as unknown as { health?: { heal(n: number): void } }).health?.heal(99);
    for (let i = 0; i < 300; i++) {
      w.step();
      heal();
      Object.assign(w.player.pos, { x: 0, y: 0, z: 0 });
    }
    // the late field archer, FIRST in the update order
    const a = (2 * Math.PI * 4) / 5;
    const p: Vec3 = at(Math.sin(a) * R, 0, Math.cos(a) * R);
    const late = createArcher(archerSpawn(850, p, Math.atan2(-p.x, -p.z), { groupId: 40 }), w.sim.level, { shuriken: w.kit.shuriken });
    w.sim.actors.unshift(late as unknown as Actor);
    late.notice(w.ctx(), { ...w.player.pos }, 'group');
    let maxThreats = 0;
    const owner = new Map<number, number>();
    w.sim.events.on('throw', (e) => {
      if ((e as { kind?: string }).kind === 'arrow') owner.set((e as { projectileId: number }).projectileId, (e as { ownerId: number }).ownerId);
    });
    while (w.sim.time < 95) {
      w.step();
      heal();
      Object.assign(w.player.pos, { x: 0, y: 0, z: 0 });
      const th = new Set<number>();
      for (const x of w.sim.actors as unknown as { id: number; alive(): boolean; shot?: string }[]) if (x.shot && x.alive() && (x.shot === 'draw' || x.shot === 'release')) th.add(x.id);
      for (const q of w.sim.projectiles as unknown as { id: number; alive(): boolean; isStuck?(): boolean; view(): { kind: string } }[]) if (q.alive() && !(q.isStuck?.() ?? false) && q.view().kind === 'arrow' && owner.has(q.id)) th.add(owner.get(q.id)!);
      maxThreats = Math.max(maxThreats, th.size);
    }
    const lateN = w.releases(850).length;
    console.log(`[pressure] Sol #446 re-read (1): the late field archer ${lateN} arrows in 90 s; posts ${spawns.map((s) => w.releases(s.id).length).join(' / ')}; threats ≤ ${maxThreats}`);
    expect(lateN, 'the late field archer looses').toBeGreaterThanOrEqual(1);
    expect(maxThreats).toBeLessThanOrEqual(PRESSURE.k);
  });
});

// SOL #446, third read: ONE engaged fort with THREE posts + THREE field archers (six bows, a design-producible arrangement):
// a post continuously eligible must draw within three of its fort's own cycles (its gap + its draw), whatever the actor
// order — the fort's wait age is carried into the shared award. Never more than k threats.
describe("SOL #446 third read: an engaged fort's post is never stretched past three fort cycles by field archers", () => {
  for (const order of ['forward', 'reverse'] as const)
    it(`3 posts (boss engaged) + 3 field archers of 3 groups, ${order} actor order, 120 s: every post's eligible wait ≤ 3 fort cycles, ≤ k threats`, { timeout: 120_000 }, () => {
      const n = 3;
      const field = 3;
      const spawns = Array.from({ length: n + field }, (_, i) => {
        const a = (2 * Math.PI * i) / (n + field);
        const p: Vec3 = at(Math.sin(a) * R, 0, Math.cos(a) * R);
        return archerSpawn(870 + i, p, Math.atan2(-p.x, -p.z), i < n ? { groupId: 2, fortId: FORT } : { groupId: 20 + i });
      });
      const w = arena(spawns, at(0, 0, 0), { player: 'stub' });
      w.sim.add(new FakeBoss(true) as unknown as Actor);
      if (order === 'reverse') w.sim.actors.reverse();
      w.step();
      w.alertAll();
      const heal = () => (w.player as unknown as { health?: { heal(n: number): void } }).health?.heal(99);
      type P = { id: number; alive(): boolean; shot: string; pressureFacts(): { eligibleSince: number; eligibleAt: number } };
      const posts = w.archers.filter((a) => (a as unknown as { id: number }).id < 870 + n) as unknown as P[];
      const worst = new Map<number, number>();
      const owner = new Map<number, number>();
      w.sim.events.on('throw', (e) => {
        if ((e as { kind?: string }).kind === 'arrow') owner.set((e as { projectileId: number }).projectileId, (e as { ownerId: number }).ownerId);
      });
      let maxThreats = 0;
      const wasDrawing = new Map<number, boolean>();
      while (w.sim.time < 120) {
        w.step();
        heal();
        Object.assign(w.player.pos, { x: 0, y: 0, z: 0 });
        const now = w.sim.time;
        for (const p of posts) {
          const f = p.pressureFacts();
          const drawing = p.shot === 'draw';
          // its continuous eligible wait: from the step it became eligible to its draw (or to now, while still waiting)
          if (drawing && !wasDrawing.get(p.id)) worst.set(p.id, Math.max(worst.get(p.id) ?? 0, now - f.eligibleSince));
          else if (!drawing && now - f.eligibleAt <= 2 / 60) worst.set(p.id, Math.max(worst.get(p.id) ?? 0, now - f.eligibleSince));
          wasDrawing.set(p.id, drawing);
        }
        const th = new Set<number>();
        for (const a of w.archers as unknown as { id: number; alive(): boolean; shot: string }[]) if (a.alive() && (a.shot === 'draw' || a.shot === 'release')) th.add(a.id);
        for (const q of w.sim.projectiles as unknown as { id: number; alive(): boolean; isStuck?(): boolean; view(): { kind: string } }[]) if (q.alive() && !(q.isStuck?.() ?? false) && q.view().kind === 'arrow' && owner.has(q.id)) th.add(owner.get(q.id)!);
        maxThreats = Math.max(maxThreats, th.size);
      }
      const fortCycle = ARCHER_AI.fortVolleyGap + ARCHER.drawTelegraph;
      const rel = posts.map((p) => w.releases(p.id).length);
      console.log(`[pressure] Sol #446 third read (${order}): posts' longest eligible waits ${posts.map((p) => (worst.get(p.id) ?? 0).toFixed(2)).join(' / ')} s (bound ${(3 * fortCycle).toFixed(2)} s); post releases ${rel.join(' / ')}; field releases ${spawns.slice(n).map((s) => w.releases(s.id).length).join(' / ')}; threats ≤ ${maxThreats}`);
      for (const p of posts) expect(worst.get(p.id) ?? 0, `post ${p.id}: its eligible wait`).toBeLessThanOrEqual(3 * fortCycle + 1e-6);
      expect(maxThreats).toBeLessThanOrEqual(PRESSURE.k);
    });
});
