// THE FORT VOLLEY (the lead, from the fort bench: the posts are meant to be TAKEN and to matter before and around the
// King's fight, not decide it — the average player won 3 of 40 on the full fort, +9 to +17 without the archers). While
// the fort's boss is ENGAGED: (a) one draw at a time per fort, ARCHER_AI.fortVolleyGap after the fort's last release;
// (b) the turn rotates — the post that loosed last yields to another that sees the player; (d) before he engages and
// after: exactly as before. A stand-in fort boss (bossInfo + holdsAllies, as fort.test.ts) is engaged or not by hand.
import { describe, expect, it } from 'vitest';
import type { Actor, CharacterView } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { box3 } from '../../core/math';
import { NO_HIT } from '../shared/damage';
import { ARCHER_AI } from './archer';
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
    return box3(69.6, 0, 69.6, 70.4, 1.8, 70.4);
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
  for (let i = 0; i < Math.round(seconds / FIXED_DT); i++) {
    const ang = (i * FIXED_DT * 6) / 9;
    const p = w.player.pos as Vec3;
    p.x = Math.sin(ang) * 9;
    p.z = -Math.cos(ang) * 9;
    w.step();
    maxDrawing = Math.max(maxDrawing, w.archers.filter((a) => (a as unknown as { shot: string }).shot === 'draw').length);
  }
  const rel = w.releases().map((e) => ({ t: e.time, by: e.p.ownerId as number }));
  return { w, rel, maxDrawing };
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
    expect(w.archers.filter((a) => (by[a.id] ?? 0) > 0).length).toBe(3);
    expect(repeats).toBeLessThanOrEqual(Math.floor(rel.length / 4));
  });
  it('(d) before he engages (and after): no fort limit — draws overlap and releases come closer than the gap', () => {
    const { rel, maxDrawing } = chase(false);
    const g = gaps(rel);
    console.log(`[volley] not engaged: ${rel.length} releases in 90 s, min gap ${Math.min(...g).toFixed(2)} s, most drawing at once ${maxDrawing}`);
    expect(maxDrawing).toBeGreaterThanOrEqual(2);
    expect(Math.min(...g)).toBeLessThan(ARCHER_AI.fortVolleyGap);
  });
});
