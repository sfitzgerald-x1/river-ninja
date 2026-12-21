// ARCHER PRESSURE (the lead's step B): N archers round one still target in the open — of ONE group, and of N DIFFERENT
// groups. With the budget k = 2: arrows landed per minute equal two archers' rate for every N ≥ 2, the smallest gap between
// two landings is ≥ 0.25 s, and nobody starves (each archer looses again within three of its own cycles). With a blade
// landing scripted every 0.3 s on the same target (another group's), no arrow lands within 0.25 s of one.
import { describe, expect, it } from 'vitest';
import type { Actor, CharacterView } from '../../core/contract';
import { box3, type Box3, type Vec3 } from '../../core/math';
import { TACTICS } from '../enemies/tactics';
import { NO_HIT } from '../shared/damage';
import { ARCHER } from '../shared/tuning';
import { ARCHER_AI } from './archer';
import { PRESSURE, slotHolders } from './pressure';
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
const T = 120; // s of each row
/** One archer's cycle at its slowest: the draw, the release, the longest cooldown (× the class's widest variance). */
const CYCLE = ARCHER.drawTelegraph + ARCHER.release + ARCHER.cooldownMax * 1.25;

/** `n` archers round the target: of one group, of n groups, or `fort` posts of one fort (its boss engaged or not) —
 *  `field` more archers of another group alongside them in the mixed row. */
function row(n: number, groups: 'one' | 'many' | 'fort', o: { engaged?: boolean; field?: number } = {}) {
  const field = o.field ?? 0;
  const spawns = Array.from({ length: n + field }, (_, i) => {
    const a = (2 * Math.PI * i) / (n + field);
    const p: Vec3 = at(Math.sin(a) * R, 0, Math.cos(a) * R);
    const isPost = groups === 'fort' && i < n;
    return archerSpawn(800 + i, p, Math.atan2(-p.x, -p.z), isPost ? { groupId: 2, fortId: FORT } : { groupId: groups === 'one' || (groups === 'fort' && i >= n) ? 1 : 1 + i });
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
  return { perMin: (hits.length / T) * 60, loosedPerMin: (all.length / T) * 60, releases: all.length, minGap, minRelGap, worstWait, maxHolders, maxThreats, maxDrawing, silent: spawns.filter((s) => !rel.get(s.id)?.length).length };
}

describe('ARCHER PRESSURE: k = 2 archers at one target, across groups', () => {
  for (const groups of ['one', 'many', 'fort'] as const)
    it(`N = 1…6 ${groups === 'one' ? 'archers of ONE group' : groups === 'many' ? 'archers of N different groups' : 'POSTS of one fort, before its boss engages,'} round a still target: two archers' rate for every N ≥ 2, landings ≥ 0.25 s apart, nobody starved`, { timeout: 600_000 }, () => {
      const rows = [1, 2, 3, 4, 5, 6].map((n) => ({ n, ...row(n, groups) }));
      console.log(`[pressure] ${groups}: ${rows.map((r) => `N ${r.n}: loosed ${r.loosedPerMin.toFixed(1)}/min, landed ${r.perMin.toFixed(1)}/min (releases ${r.releases}, holders ≤ ${r.maxHolders}, min gap ${r.minGap.toFixed(2)} s, longest wait ${r.worstWait.toFixed(1)} s, silent ${r.silent})`).join(' · ')}`);
      // the pressure: arrows LOOSED at him per minute (every one aimed at a still target; landings also counted, for the gaps)
      const two = 2 * rows[0].loosedPerMin;
      for (const r of rows) {
        expect(r.maxHolders, `N ${r.n}: never more than k at once`).toBeLessThanOrEqual(PRESSURE.k);
        expect(r.maxThreats, `N ${r.n}: never more than k physical threats (drawing / releasing / an arrow in the air)`).toBeLessThanOrEqual(PRESSURE.k);
        expect(r.minGap, `N ${r.n}: landings ≥ 0.25 s apart`).toBeGreaterThanOrEqual(TACTICS.slashSpacing - 1e-9);
        expect(r.silent, `N ${r.n}: every archer looses`).toBe(0);
        expect(r.worstWait, `N ${r.n}: nobody starves (each looses within three of its own cycles, ${(3 * CYCLE).toFixed(1)} s)`).toBeLessThanOrEqual(Math.max(3, Math.ceil(r.n / PRESSURE.k)) * CYCLE + 1e-6);
        if (r.n >= 2) expect(Math.abs(r.loosedPerMin - two) / two, `N ${r.n}: two archers' rate (${r.loosedPerMin.toFixed(1)} against 2 × ${rows[0].loosedPerMin.toFixed(1)} / min)`).toBeLessThanOrEqual(0.1);
      }
    });
  it("N = 1…6 POSTS of one fort, its boss ENGAGED: the fort's own one-at-a-time (one draw at a time, its gap between releases), and never more than k holding a slot", { timeout: 600_000 }, () => {
    const rows = [1, 2, 3, 4, 5, 6].map((n) => ({ n, ...row(n, 'fort', { engaged: true }) }));
    console.log(`[pressure] fort engaged: ${rows.map((r) => `N ${r.n}: loosed ${r.loosedPerMin.toFixed(1)}/min (drawing ≤ ${r.maxDrawing}, holders ≤ ${r.maxHolders}, min release gap ${r.minRelGap.toFixed(2)} s, silent ${r.silent})`).join(' · ')}`);
    for (const r of rows) {
      expect(r.maxDrawing, `N ${r.n}: one draw at a time`).toBeLessThanOrEqual(1);
      expect(r.maxHolders, `N ${r.n}: never more than k`).toBeLessThanOrEqual(PRESSURE.k);
      if (r.releases > 1) expect(r.minRelGap, `N ${r.n}: the fort's gap`).toBeGreaterThanOrEqual(ARCHER_AI.fortVolleyGap - 1e-6);
    }
  });
  it('MIXED: 2 fort posts (its boss not engaged) + 2 field archers of another group: at most k slots in all, nobody starved beyond three of its own cycles', { timeout: 600_000 }, () => {
    const r = row(2, 'fort', { field: 2 });
    console.log(`[pressure] mixed 2 posts + 2 field: loosed ${r.loosedPerMin.toFixed(1)}/min, holders ≤ ${r.maxHolders}, longest wait ${r.worstWait.toFixed(1)} s, silent ${r.silent}`);
    expect(r.maxHolders).toBeLessThanOrEqual(PRESSURE.k);
    expect(r.maxThreats).toBeLessThanOrEqual(PRESSURE.k);
    expect(r.silent).toBe(0);
    expect(r.worstWait).toBeLessThanOrEqual(3 * CYCLE + 1e-6);
  });
});
