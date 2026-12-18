// E7: regressions from the Empress re-review (at a5901c6, with the real heavy overlaid) — each built from the
// reviewer's reproduction as reported.
import { describe, expect, it } from 'vitest';
import { FIXED_DT as dt, type HitInfo, type SimContext } from '../../core/contract';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { throwShuriken } from '../shared/enemy';
import { fireField } from '../shared/fire';
import { EMPRESS, FIRE } from '../shared/tuning';
import { COURT, empressCourt } from './court';
import type { Pattern } from './empress';
import { court, type Court } from './testkit';

const P = { x: 0, y: 0, z: -1 };
const moved = (w: Court, p: Vec3) => {
  Object.assign(w.player.pos, p);
  Object.assign(w.player.vel, { x: 0, y: 0, z: 0 });
  (w.empress as unknown as { prevPlayerPos: Vec3 }).prevPlayerPos = { ...w.player.pos };
};
const heal = (w: Court) => (w.player as unknown as { health: { heal(n: number): void } }).health.heal(5);
const start = (pat: Pattern, o: { level?: ReturnType<typeof empressCourt>; at?: Vec3; heavies?: boolean } = {}) => {
  const w = court({ heavies: o.heavies ?? false, playerAt: o.at ?? P, level: o.level });
  w.empress.force = pat;
  w.step();
  w.engage();
  return w;
};
/** A player shuriken spawned just in front of her chest: it strikes her during the NEXT step's projectile update. */
const shuriken = (w: Court) =>
  throwShuriken(w.ctx(), w.kit.shuriken, { ownerId: w.player.id, faction: 'player', pos: { ...w.empress.pos, y: w.empress.pos.y + 0.9, z: w.empress.pos.z - 0.65 }, vel: { x: 0, y: 0, z: 38 }, damage: 4, hitKind: 'shuriken', poiseDamage: 2 });
const liveBolts = (w: Court) => w.sim.projectiles.filter((p) => p.alive() && p.view().owner === 'enemy' && !p.view().stuck).length;
const act = (w: Court) => w.empress.debug().act;

/** The step (1-based, from engage) whose update releases the fan — measured on an undisturbed run. */
function releaseStep(): number {
  const w = start('fan');
  for (let i = 1; i < 600; i++) {
    w.step();
    if (w.events('throw', (p) => p.ownerId === w.empress.id).length) return i;
  }
  throw new Error('no release');
}

describe('E7 1: a tie at the release goes to the player', () => {
  it('the 4th shuriken resolving on the release step or before: a break, 0 bolts one step later; on the step after: the fan flies, no break', () => {
    const R = releaseStep();
    const rows: string[] = [];
    for (const k of [R - 2, R - 1, R, R + 1]) {
      const w = start('fan');
      for (let i = 1; i <= k + 1; i++) {
        if (i === R - 30 || i === R - 25 || i === R - 20 || i === k) shuriken(w); // three during the charge, the 4th to land on step k
        w.step();
        heal(w);
      }
      rows.push(`4th on step ${k - R >= 0 ? '+' : ''}${k - R}: breaks ${w.empress.stats.breaks}, bolts alive ${liveBolts(w)}, act ${act(w)}`);
      if (k <= R) {
        expect(w.empress.stats.breaks).toBe(1);
        expect(liveBolts(w)).toBe(0);
        expect(act(w)).toBe('drop');
      } else {
        expect(w.empress.stats.breaks).toBe(0);
        expect(liveBolts(w)).toBe(5);
        expect(act(w)).not.toBe('drop');
      }
    }
    console.log(`E7 1 (release on step ${R}): ${rows.join(' · ')}`);
  });

  it('the player killed before her update on the release step: no throw after playerDied, 0 live bolts on the next step', () => {
    const R = releaseStep();
    const w = start('fan');
    for (let i = 1; i < R; i++) w.step();
    deliverHit(w.ctx(), w.player, makeHit(w.player, w.player, { kind: 'enemySlash', damage: 999, knockback: 0 }));
    w.step();
    w.step();
    const died = w.events('playerDied')[0]?.time ?? Infinity;
    const throwsAfter = w.events('throw', (p) => p.ownerId === w.empress.id).filter((e) => e.time >= died).length;
    console.log(`E7 1 death on the release step: throws after playerDied ${throwsAfter}, bolts alive ${liveBolts(w)}`);
    expect(throwsAfter).toBe(0);
    expect(liveBolts(w)).toBe(0);
  });
});

describe('E7 3: a wall that closes AFTER the tell shelters the player', () => {
  const wall = () => [{ id: 9701, box: box3(0.85, 0, -3, 1.25, 6, 1), material: 'stone' as const }];
  it('the line: no hit on him behind the partition, no patch beyond it', () => {
    const w = start('line');
    for (let i = 0; i < 600 && !w.empress.effects.length; i++) w.step();
    w.sim.physics.setDynamicSolids(wall());
    moved(w, { x: 1.75, y: 0, z: -1 });
    w.run(3, undefined, () => moved(w, { x: 1.75, y: 0, z: -1 }));
    const fireHits = w.events('hit', (p) => p.targetId === w.player.id && p.kind === 'enemyFire');
    const beyond = w.events('fireZone').filter((e) => (e.p.pos as Vec3).x + (e.p.radius as number) > 0.85);
    console.log(`E7 3 line: fire hits on him ${fireHits.length}; patches reaching past the partition ${beyond.length}`);
    expect(fireHits.length).toBe(0);
    expect(beyond.length).toBe(0);
  });

  it('the ring: its closing flame does not reach him through the partition', () => {
    const w = start('ring');
    for (let i = 0; i < 600 && !w.empress.effects.length; i++) w.step();
    w.sim.physics.setDynamicSolids(wall());
    w.run(2.5, undefined, () => moved(w, { x: 1.75, y: 0, z: -1 }));
    const fireHits = w.events('hit', (p) => p.targetId === w.player.id && p.kind === 'enemyFire');
    console.log(`E7 3 ring: fire hits on him ${fireHits.length}`);
    expect(fireHits.length).toBe(0);
  });
});

/** A chaser at 12.5 m/s toward the point under her that does not walk INTO her body (bodies collide). */
function chase(w: Court) {
  const p = w.player.pos;
  const e = w.empress.pos;
  const d = distXZ(p, e);
  const st = Math.min(d, 12.5 * dt);
  if (d < 1e-6) return;
  const n = { x: p.x + ((e.x - p.x) / d) * st, y: 0, z: p.z + ((e.z - p.z) / d) * st };
  const b = w.empress.bounds();
  const vertical = b.min.y < 1.7 && b.max.y > 0;
  if (vertical && Math.abs(n.x - e.x) < EMPRESS.radius + 0.36 && Math.abs(n.z - e.z) < EMPRESS.radius + 0.36) return; // boxes
  moved(w, n);
}

describe('E7 4: the descent is bounded and never overlaps', () => {
  /** From the start of her descent: steps until she is grounded, overlap / solid / out-of-court / fire / water frames. */
  function descent(w: Court, each: () => void) {
    for (let i = 0; i < 900 && act(w) !== 'descend'; i++) {
      w.step();
      heal(w);
    }
    const fire = fireField(w.sim.physics);
    let n = 0;
    let overlap = 0;
    let solid = 0;
    let bad = 0;
    const anims = new Set<string>();
    while (n < 600 && act(w) === 'descend') {
      each();
      w.step();
      heal(w);
      n++;
      if (act(w) === 'descend') anims.add(w.empress.view().anim);
      const a = w.empress.bounds();
      for (const o of w.sim.actors) {
        if (o === w.empress || !o.alive()) continue;
        const b = o.bounds();
        if (a.min.x < b.max.x && a.max.x > b.min.x && a.min.y < b.max.y && a.max.y > b.min.y && a.min.z < b.max.z && a.max.z > b.min.z) overlap++;
      }
      const e = w.empress.pos;
      if (!w.sim.physics.isFree({ min: { x: e.x - 0.38, y: e.y + 0.27, z: e.z - 0.38 }, max: { x: e.x + 0.38, y: e.y + EMPRESS.height, z: e.z + 0.38 } })) solid++;
      const wa = w.sim.physics.waterAt(e.x, e.z);
      if (e.x < COURT.x0 || e.x > COURT.x1 || e.z < COURT.z0 || e.z > COURT.z1) bad++;
      if (w.empress.view().grounded && ((wa && wa.depth > FIRE.waterDepth) || fire.burns(w.ctx(), e, 'player'))) bad++;
    }
    return { frames: n, overlap, solid, bad, grounded: act(w) !== 'descend', anims: [...anims], glides: w.empress.stats.glides };
  }

  it('a body directly underneath her the whole way down / a sprinter following her landing / a slab added below her after take-off: on the ground within 2.5 s, never overlapping, never in a solid', () => {
    const rows: string[] = [];
    // (a) a body directly under her when she starts down, following her at a sprint (12.5 m/s — a body cannot teleport)
    {
      const w = start('fan');
      for (let i = 0; i < 900 && act(w) !== 'cast'; i++) w.step();
      moved(w, { x: w.empress.pos.x, y: 0, z: w.empress.pos.z });
      const r = descent(w, () => chase(w));
      rows.push(`under her: ${JSON.stringify(r)}`);
      console.log(rows.at(-1));
      expect(r.grounded).toBe(true);
      expect(r.frames * dt).toBeLessThanOrEqual(2.5);
      expect(r.overlap + r.solid + r.bad).toBe(0);
      expect(r.anims).toEqual(['levitate']);
    }
    // (b) a sprinter (12.5 m/s) running at where she is coming down
    {
      const w = start('fan');
      const r = descent(w, () => chase(w));
      rows.push(`sprinter: ${JSON.stringify(r)}`);
      console.log(rows.at(-1));
      expect(r.grounded).toBe(true);
      expect(r.frames * dt).toBeLessThanOrEqual(2.5);
      expect(r.overlap + r.solid + r.bad).toBe(0);
    }
    // (c) a slab at y 1 … 1.3 under her, added after take-off
    {
      const w = start('fan');
      for (let i = 0; i < 600 && act(w) !== 'charge'; i++) w.step();
      const e = w.empress.pos;
      w.sim.physics.setDynamicSolids([{ id: 9702, box: box3(e.x - 1.5, 1.0, e.z - 1.5, e.x + 1.5, 1.3, e.z + 1.5), material: 'wood' }]);
      const r = descent(w, () => undefined);
      rows.push(`slab: ${JSON.stringify(r)}`);
      console.log(rows.at(-1));
      expect(r.grounded).toBe(true);
      expect(r.frames * dt).toBeLessThanOrEqual(2.5);
      expect(r.overlap + r.solid + r.bad).toBe(0);
    }
    console.log(`E7 4 descents:\n  ${rows.join('\n  ')}`);
  });
});

describe('E7 5: reachability', () => {
  it('(a) a wall with a 1.1 m opening: the player walks through — he is reachable, his shurikens land (none burned)', () => {
    const l = empressCourt({ heavies: false });
    l.rivers = [];
    l.solids.push({ id: 9703, box: box3(-17, 0, 3, -0.55, 4, 3.4), material: 'stone' }, { id: 9704, box: box3(0.55, 0, 3, 17, 4, 3.4), material: 'stone' });
    const w = court({ level: l, playerAt: { x: 0, y: 0, z: -1 } });
    w.step();
    w.engage();
    let worst = 0;
    w.run(8, undefined, () => {
      heal(w);
      worst = Math.max(worst, w.empress.unreachable());
    });
    const before = w.empress.stats.deflected;
    for (let i = 0; i < 6; i++) {
      shuriken(w);
      w.run(0.4, undefined, () => void heal(w));
    }
    console.log(`E7 5a: longest unreachable ${worst.toFixed(2)} s, fine searches ${w.empress.stats.fineReach}, shurikens burned ${w.empress.stats.deflected - before}`);
    expect(worst).toBeLessThan(EMPRESS_UNREACH_ANSWER);
    expect(w.empress.stats.deflected - before).toBe(0);
  });

  it('(b) a visible player across deep water, not attacking: ONE reset, then latched for 45 s (no re-engage); walking onto reachable ground engages her once', () => {
    const l = empressCourt({ heavies: false });
    l.zones.push({ id: 9705, kind: 'deepWater', box: box3(-17, -2, 5.1, 17, 0.5, 7.8) });
    const w = court({ level: l, playerAt: { x: 0, y: 0, z: 4.5 } });
    w.step();
    w.engage();
    const hold = () => {
      moved(w, { x: 0, y: 0, z: 4.5 });
      heal(w);
    };
    w.run(22, undefined, hold);
    expect(w.events('bossDisengaged').length).toBe(1);
    const engaged0 = w.events('bossEngaged').length;
    w.run(45, undefined, hold);
    // his shurikens while latched: burned
    const burned0 = w.empress.stats.deflected;
    shuriken(w);
    w.run(0.3, undefined, hold);
    console.log(`E7 5b: disengaged ${w.events('bossDisengaged').length}, engaged after the reset ${w.events('bossEngaged').length - engaged0}, latched ${w.empress.isLatched()}, burned while latched ${w.empress.stats.deflected - burned0}`);
    expect(w.events('bossDisengaged').length).toBe(1);
    expect(w.events('bossEngaged').length).toBe(engaged0);
    expect(w.empress.stats.deflected - burned0).toBe(1);
    // onto ground she can reach (her side of the water, in front of her post where her sentry cone sees him)
    moved(w, { x: 0.5, y: 0, z: 8.2 });
    w.run(3, undefined, () => void heal(w));
    expect(w.events('bossEngaged').length).toBe(engaged0 + 1);
  });
});

describe('E7 6 / 7: cues', () => {
  it('6: the fan flight cue lasts until the swept contact with a player standing 10 m away', () => {
    const w = start('fan', { at: { x: 0, y: 0, z: -1 } });
    let releaseT = -1;
    let hitT = -1;
    w.run(6, undefined, () => {
      if (releaseT < 0 && w.events('throw', (p) => p.ownerId === w.empress.id).length) releaseT = w.events('throw', (p) => p.ownerId === w.empress.id)[0].time;
      if (hitT < 0 && w.events('hit', (p) => p.targetId === w.player.id && p.attackerId === w.empress.id).length) hitT = w.events('hit', (p) => p.targetId === w.player.id)[0].time;
      return hitT >= 0;
    });
    const cue = w.events('enemyTelegraph', (p) => p.enemyId === w.empress.id && p.kind === 'fire').find((e) => Math.abs(e.time - releaseT) < 1e-9)!;
    const f = (x: number) => Math.round(x / dt);
    console.log(`E7 6: cue ${f(cue.p.duration as number)} f, contact ${f(hitT - releaseT)} f after the release (distance ${distXZ(w.empress.pos, w.player.pos).toFixed(1)} m)`);
    expect(Math.abs(f(cue.p.duration as number) - f(hitT - releaseT))).toBeLessThanOrEqual(1);
  });

  it('7: phase two’s second charge has its own charge-start cue; a held release is re-announced', () => {
    const w = start('fan');
    w.empress.health.damage(EMPRESS.hp / 2 + 1);
    w.run(6, undefined, () => void heal(w));
    const casts = w.events('throw', (p) => p.ownerId === w.empress.id);
    const cues = w.events('enemyTelegraph', (p) => p.enemyId === w.empress.id && p.kind === 'fire').map((e) => [Math.round(e.time / dt), +(e.p.duration as number).toFixed(3)]);
    console.log(`E7 7: fire cues [frame, duration] ${JSON.stringify(cues)}; bolts thrown ${casts.length}`);
    expect(cues.some(([, d]) => Math.abs((d as number) - 0.4) < 1e-6)).toBe(true);
  });
});

describe('E7.1: his Fire is a projectile too; the bounds() memo', () => {
  const fireHit = (w: Court, o: { thrown?: boolean; splash?: boolean; poise?: number } = {}) => {
    const h = makeHit(w.player, w.empress, { kind: 'fire', damage: 18, knockback: 2, poiseDamage: o.poise ?? 25 }) as ReturnType<typeof makeHit> & { thrown?: boolean; splash?: boolean };
    if (o.thrown) h.thrown = true;
    if (o.splash) h.splash = true;
    return deliverHit(w.ctx(), w.empress, h);
  };
  it('a thrown Fire hit is burned out of the air while he cannot be reached, and while she is latched; a burn tick is not "thrown"', () => {
    const w = start('fan');
    const e = w.empress as unknown as { unreachT: number; unreachHitTaken: boolean; latched: number | null; engaged: boolean };
    e.unreachT = 3;
    e.unreachHitTaken = true;
    const hp = w.empress.hp();
    const r1 = fireHit(w, { thrown: true });
    expect(r1.applied).toBe(false);
    expect(w.empress.hp()).toBe(hp);
    const r2 = fireHit(w); // a burn tick of his fire: not thrown — it lands
    expect(r2.applied).toBe(true);
    const v = start('fan');
    const f = v.empress as unknown as { latched: number | null; engaged: boolean };
    f.engaged = false;
    f.latched = v.player.id;
    const r3 = fireHit(v, { thrown: true, splash: true });
    expect(r3.applied).toBe(false);
    expect(v.empress.stats.deflected).toBe(1);
  });

  it('two DIRECT thrown Fire hits break a cast (two of the four each); splash hits and burn ticks count none', () => {
    const w = start('fan');
    for (let i = 0; i < 600 && act(w) !== 'charge'; i++) w.step();
    fireHit(w, { thrown: true });
    expect(w.empress.stats.breaks).toBe(0);
    fireHit(w, { thrown: true });
    expect(w.empress.stats.breaks).toBe(1);
    const v = start('fan');
    for (let i = 0; i < 600 && act(v) !== 'charge'; i++) v.step();
    // (no poise in these: four of anything with poise would break her poise instead — a different rule)
    for (let i = 0; i < 4; i++) fireHit(v, { thrown: true, splash: true, poise: 0 });
    for (let i = 0; i < 4; i++) fireHit(v, { poise: 0 }); // burn ticks
    expect(v.empress.stats.breaks).toBe(0);
    expect(act(v)).toBe('charge');
  });

  it('bounds(): the same frozen box while she stands still; a new one when she moves or her hover changes', () => {
    const w = start('fan');
    w.step();
    const a = w.empress.bounds();
    expect(w.empress.bounds()).toBe(a);
    expect(Object.isFrozen(a) && Object.isFrozen(a.min) && Object.isFrozen(a.max)).toBe(true);
    for (let i = 0; i < 600 && act(w) !== 'rise'; i++) w.step();
    w.step();
    const b = w.empress.bounds();
    expect(b).not.toBe(a);
    expect(b.min.y).toBeCloseTo(w.empress.pos.y, 9);
  });
});

const EMPRESS_UNREACH_ANSWER = 2.5;
void (null as unknown as HitInfo | SimContext);
