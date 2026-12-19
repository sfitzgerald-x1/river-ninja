// THE FORT'S POST ARCHERS (the Bandit King's ruined fort, user: "more archer positions than just one — because that
// adds more challenge"): three archers posted on three tops (a tower, a wall-walk, a gatehouse stub), their own group,
// EnemySpawn.fortId = the fort's. (1) they start no draw — and drop one under way — while the fort's engaged boss holds
// its allies (shared bossHoldsAlliesAt); an arrow already loosed flies; (2) they stay on their posts through a chase round
// the fort; (3) quiet beyond reach, they resume when he comes back; (4) a kill of one is silent for whoever cannot see it.
// A FAKE BOSS (bossInfo + holdsAllies, as shared/hold.test.ts) stands in for the King here.
import { describe, expect, it } from 'vitest';
import type { Actor, CharacterView, HitInfo } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { box3 } from '../../core/math';
import { deliverHit, makeHit, NO_HIT } from '../shared/damage';
import type { ArcherActor } from './archer';
import { archerSpawn, arena, at, flatLevel, solid, type Arena } from './testkit';

const FORT = 7;
const GROUP = 2;
interface Post {
  box: Box3;
  pos: Vec3;
}
const post = (b: Box3): Post => ({ box: b, pos: at((b.min.x + b.max.x) / 2, b.max.y, (b.min.z + b.max.z) / 2) });
const TOWER = post(box3(12, 0, -14, 15, 10, -11));
const WALK = post(box3(-21, 0, -6, -18, 6, 6));
const STUB = post(box3(10, 0, 11, 13, 7.5, 14));
const POSTS = [TOWER, WALK, STUB];
const yawTo = (from: Vec3, to: Vec3) => Math.atan2(to.x - from.x, to.z - from.z);
const level = () => flatLevel(POSTS.map((p) => solid(p.box)));

/** A stand-in boss of the fort: engaged / holding as the test sets it; far off and inert. */
class FakeBoss {
  readonly id = 990;
  readonly kind = 'shogun' as const;
  readonly faction = 'enemy' as const;
  readonly pos = at(70, 0, 70);
  readonly vel = at(0, 0, 0);
  readonly yaw = 0;
  engaged = true;
  holds = false;
  bossInfo() {
    return { name: 'King', fortId: FORT, engaged: this.engaged, phase: 1 as const, boss: 'banditKing' as const };
  }
  holdsAllies() {
    return this.holds;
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
  receiveHit(_h: HitInfo) {
    return NO_HIT;
  }
  update() {}
  view(): CharacterView {
    return { id: this.id, kind: 'shogun', pos: { ...this.pos }, vel: { ...this.vel }, yaw: 0, anim: 'idle', animTime: 0, animProgress: 0, comboIndex: 0, charge: 0, grounded: true, wallNormal: null, climbDir: null, height: 1.8, hp: 100, maxHp: 100, invulnerable: false, hitFlash: 0, awareness: 'alert', hidden: false, aim: null, targetId: null } as unknown as CharacterView;
  }
}

/** Each post watches the court (as the world's posts do: watch points at 1.2 m over the ground). */
const WATCH = [at(0, 1.2, 0), at(-5, 1.2, -4), at(5, 1.2, 4)];
const fort = (posts: Post[], playerAt: Vec3, o: { fortId?: boolean; engaged?: boolean } = {}) => {
  const spawns = posts.map((p, i) => archerSpawn(110 + i, { ...p.pos }, yawTo(p.pos, at(0, 0, 0)), { groupId: GROUP, watch: WATCH.map((v) => ({ ...v })), ...(o.fortId === false ? {} : { fortId: FORT }) }));
  const w = arena(spawns, playerAt, { level: level(), player: 'stub' });
  const boss = new FakeBoss();
  if (o.engaged === false) boss.engaged = false;
  w.sim.add(boss as unknown as Actor);
  w.step();
  return { w, boss };
};
/** On its post's top: feet at the top's height, its centre over the top (a body may stand with its centre at the edge). */
const onPost = (a: ArcherActor, p: Post) =>
  a.pos.x >= p.box.min.x - 0.1 && a.pos.x <= p.box.max.x + 0.1 && a.pos.z >= p.box.min.z - 0.1 && a.pos.z <= p.box.max.z + 0.1 && Math.abs(a.pos.y - p.box.max.y) < 0.1;
const arrowsInAir = (w: Arena) => w.kit.projectiles().filter((p) => p.alive() && p.view().kind === 'arrow' && !p.view().stuck).length;
const draws = (w: Arena, id: number) => w.events('enemyTelegraph', (p) => p.enemyId === id && p.kind === 'shoot');
const movePlayer = (w: Arena, to: Vec3) => {
  w.player.pos.x = to.x;
  w.player.pos.y = to.y;
  w.player.pos.z = to.z;
};

describe("THE FORT'S POST ARCHERS", () => {
  it("(1) THE BOSS'S HOLD: no arrow leaves while the fort's engaged boss holds — a draw under way is dropped; released, it shoots again", () => {
    const { w, boss } = fort([TOWER], at(0, 0, 0));
    const a = w.archers[0];
    w.alertAll();
    w.run(8, undefined, () => draws(w, a.id).length > 0);
    expect(draws(w, a.id).length).toBe(1); // a draw is under way
    const before = w.releases(a.id).length;
    boss.holds = true;
    w.run(5);
    expect(w.releases(a.id).length).toBe(before); // nothing loosed during the hold…
    expect(a.aborts.hold).toBeGreaterThanOrEqual(1); // …the draw under way was dropped
    expect(draws(w, a.id).length).toBe(1); // …and no new one started
    boss.holds = false;
    w.run(8, undefined, () => w.releases(a.id).length > before);
    expect(w.releases(a.id).length).toBe(before + 1);
  });
  it('(1) an arrow ALREADY LOOSED flies on through a hold; a boss not in its fight, or an archer with no fort, holds nothing', () => {
    const { w, boss } = fort([TOWER], at(0, 0, 0));
    const a = w.archers[0];
    w.alertAll();
    w.run(12, undefined, () => w.releases(a.id).length > 0);
    const id = w.releases(a.id)[0].p.projectileId as number;
    boss.holds = true;
    w.run(3);
    const fate = w.events('projectileImpact', (p) => p.projectileId === id);
    expect(fate.length).toBe(1); // it landed (on him or the ground) during the hold
    // the boss out of its fight: no hold
    boss.engaged = false;
    const n = w.releases(a.id).length;
    w.run(10, undefined, () => w.releases(a.id).length > n);
    expect(w.releases(a.id).length).toBeGreaterThan(n);
    // an archer with no fortId: as on main, whatever the boss does
    const c = fort([TOWER], at(0, 0, 0), { fortId: false });
    c.boss.holds = true;
    c.w.alertAll();
    c.w.run(12, undefined, () => c.w.releases(c.w.archers[0].id).length > 0);
    expect(c.w.releases(c.w.archers[0].id).length).toBe(1);
  });
  it('(2) a 60 s chase round the fort: every archer stays on its post, shoots, and never more than two arrows are in the air', () => {
    const { w, boss } = fort(POSTS, at(0, 0, -9));
    boss.engaged = false; // (before the boss's fight: the fort's volley limit is fort2.test.ts's)
    w.alertAll();
    let maxAir = 0;
    let off = 0;
    const R = 9;
    const n = Math.round(60 / FIXED_DT);
    for (let i = 0; i < n; i++) {
      const t = i * FIXED_DT;
      const ang = (t * 6) / R; // 6 m/s round the court
      movePlayer(w, at(Math.sin(ang) * R, 0, -Math.cos(ang) * R));
      w.step();
      maxAir = Math.max(maxAir, arrowsInAir(w));
      for (let k = 0; k < 3; k++) if (!onPost(w.archers[k], POSTS[k])) off++;
    }
    const per = w.archers.map((a) => w.releases(a.id).length);
    console.log(`[fort] 60 s chase: releases per post ${per.join(' / ')}, most arrows in the air ${maxAir}, ticks off a post ${off}`);
    expect(off).toBe(0);
    expect(maxAir).toBeLessThanOrEqual(2);
    for (const r of per) expect(r).toBeGreaterThan(0);
  });
  it('(3) beyond reach they go quiet (no arrows, still on their posts); when he comes back they shoot again', () => {
    const { w } = fort(POSTS, at(0, 0, 0));
    w.alertAll();
    w.run(6);
    movePlayer(w, at(0, 0, 75)); // ≥ 60 m from every post: beyond sight and maxRange
    w.run(3); // (an arrow loosed before he left may still land)
    const quiet = w.releases().length;
    w.run(25);
    expect(w.releases().length).toBe(quiet);
    for (let k = 0; k < 3; k++) expect(onPost(w.archers[k], POSTS[k])).toBe(true);
    movePlayer(w, at(0, 0, 0));
    w.run(25, undefined, () => w.releases().length > quiet);
    expect(w.releases().length).toBeGreaterThan(quiet);
  });
  it('(4) reached on its post: no flight off the top — it backs along its own surface or jabs (the cornered dagger)', () => {
    const { w } = fort([WALK], at(WALK.pos.x, WALK.box.max.y, WALK.pos.z - 1.4));
    const a = w.archers[0];
    w.alertAll();
    let off = 0;
    for (let i = 0; i < Math.round(8 / FIXED_DT); i++) {
      w.step();
      if (!onPost(a, WALK)) off++;
    }
    const jabs = w.events('enemyTelegraph', (p) => p.enemyId === a.id && p.kind === 'slash').length;
    console.log(`[fort] player on the wall-walk 1.4 m away: ticks off the post ${off}, jab telegraphs ${jabs}, role ${(a as unknown as { role: string }).role}`);
    expect(off).toBe(0);
  });
  it('(4) an unaware post archer can be assassinated from behind on its own top (BEFORE the boss engages: once he does, his whole fort is alert)', () => {
    const { w } = fort([WALK], at(70, 0, -70), { engaged: false });
    const a = w.archers[0];
    w.run(0.5);
    // behind it (it faces the court, +x): on the wall-walk 0.9 m to its west
    movePlayer(w, at(a.pos.x - 0.9, a.pos.y, a.pos.z));
    w.step(w.input(['sneak']));
    w.step(w.input(['sneak']));
    expect(a.awareness()).toBe('unaware');
    expect(a.canBeAssassinatedBy(w.player)).toBe(true);
  });
  for (const how of ['assassination', 'swipe'] as const)
    it(`(4) a ${how === 'assassination' ? 'SILENT kill' : 'killing blow'} on one post archer alerts no one who cannot see it; the dying archer never shouts`, () => {
      // the tower archer faces the court; the wall-walk archer is turned away to the west and cannot see the tower
      const spawns = [archerSpawn(110, { ...TOWER.pos }, yawTo(TOWER.pos, at(0, 0, 0)), { groupId: GROUP, fortId: FORT }), archerSpawn(111, { ...WALK.pos }, -Math.PI / 2, { groupId: GROUP, fortId: FORT })];
      const w = arena(spawns, at(70, 0, -70), { level: level(), player: 'stub' });
      // (before the boss engages: once he does, his whole fort is alert)
      const boss = new FakeBoss();
      boss.engaged = false;
      w.sim.add(boss as unknown as Actor);
      w.run(0.5);
      const [a, b] = w.archers;
      const hit = makeHit(w.player, a, { kind: how, damage: 999, knockback: 0, heavy: how === 'assassination' });
      deliverHit(w.ctx(), a, hit);
      expect(a.alive()).toBe(false);
      w.run(10);
      expect(b.awareness()).toBe('unaware');
      expect(w.events('awareness', (p) => p.enemyId === b.id).length).toBe(0);
    });
});
