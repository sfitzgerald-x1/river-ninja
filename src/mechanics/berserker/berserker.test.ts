// THE BERSERKER: his attacks, his openings, the pair's turns, and the basics every enemy has.
import { describe, expect, it } from 'vitest';
import type { HitInfo, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { angleDiff, box3, clamp, distXZ, Rng, type Box3, type Vec3 } from '../../core/math';
import { findAssassinationTarget, isMajorEnemy } from '../shared/perception';
import { AMBUSH, BANDIT_KING, KNOCKDOWN, MOVE } from '../shared/tuning';
import { arenaLevel, arenaSpawns } from './arena';
import { BERSERKER as B, type BerserkerAttack } from './index';
import { alert, at, flat, setup, solid, spawn, zone, type World } from './testkit';

const hitOf = (w: World, extra: Partial<HitInfo> = {}): HitInfo => ({ attackerId: w.player.id, kind: 'swipe', damage: 10, knockback: at(0, 0, 0), pos: { ...w.player.pos }, heavy: false, ...extra });
/** A player who cannot die, standing where he is put. */
const immortal = (w: World, pos?: Vec3) => () => {
  w.player.health.hp = w.player.health.max;
  if (pos) {
    Object.assign(w.player.pos, pos);
    Object.assign(w.player.vel, at(0, 0, 0));
  }
};
function startAt(attack: BerserkerAttack, d: number, level = flat()) {
  const w = setup([spawn(701, at(0, 0, d))], at(0, 0, 0), level);
  const b = w.berserkers()[0];
  w.step();
  expect(b.debugStart(w.ctx(), attack)).toBe(true);
  return { w, b };
}
/** Steps until `ok`, or throws. Returns the seconds it took. */
function until(w: World, ok: () => boolean, max = 5, each?: () => void): number {
  for (let t = 0; t < max; t += FIXED_DT) {
    if (ok()) return t;
    each?.();
    w.step();
  }
  throw new Error('never happened');
}

describe('his three attacks', () => {
  const rows: [BerserkerAttack, number, string, number, number][] = [
    ['rush', 7, 'rush', B.rush.telegraph, B.rush.recover],
    ['chop', 6, 'slam', B.chop.telegraph, B.chop.recover],
    ['combo', 2, 'slash', B.combo.telegraph, B.combo.recover],
  ];
  it.each(rows)('%s: its tell at full length, one strike, then its whole opening', (attack, d, kind, tell, recover) => {
    const { w, b } = startAt(attack, d);
    const keep = immortal(w);
    expect(w.events('enemyTelegraph')[0].p).toMatchObject({ enemyId: 701, kind, duration: tell });
    w.step(); // (the view is refreshed by his update)
    expect(b.view()).toMatchObject({ ninjaClass: 'berserker', anim: 'windup', telegraph: kind, height: 1.9, radius: 0.42 });
    expect(until(w, () => b.debug().action !== 'tell', 2, keep)).toBeCloseTo(tell, 1);
    until(w, () => b.debug().action === 'recover', 3, keep);
    // hits in the opening hurt him and never shorten it
    const hp = b.hp();
    const open = until(w, () => b.debug().action !== 'recover', 3, () => {
      keep();
      if (b.hp() === hp) b.receiveHit(hitOf(w, { heavy: true }), w.ctx());
    });
    expect(open).toBeCloseTo(recover, 1);
    expect(b.hp()).toBe(hp - 10);
  });

  it('they cost what the table says, once each', () => {
    for (const [attack, d, , , ] of rows) {
      const { w, b } = startAt(attack, d);
      w.player.health.max = w.player.health.hp = 50;
      until(w, () => b.debug().action === 'recover' || b.debug().action === 'stun', 4);
      const hits = w.events('hit', (p) => p.targetId === w.player.id).map((e) => e.p.damage);
      if (attack === 'rush') expect(hits).toEqual([B.rush.damage]);
      if (attack === 'chop') expect(hits).toEqual([B.chop.damage]);
      if (attack === 'combo') {
        expect(hits.length).toBeGreaterThanOrEqual(1);
        expect(new Set(hits)).toEqual(new Set([B.combo.damage]));
        expect(w.events('swipe', (p) => p.ownerId === 701).map((e) => e.p.comboIndex)).toEqual([0, 1]);
      }
    }
  });

  it('the rush holds the heading it started with: a player who steps aside during the run is missed', () => {
    const { w, b } = startAt('rush', 8);
    until(w, () => b.debug().action === 'rush');
    Object.assign(w.player.pos, at(2, 0, 0));
    until(w, () => b.debug().action === 'recover');
    expect(w.events('hit', (p) => p.targetId === w.player.id)).toEqual([]);
    expect(Math.abs(b.pos.x)).toBeLessThan(0.3);
  });

  it('he turns with the player until he runs, as the King does; the lane published then holds every place he can hurt', () => {
    const inside = (t: Record<string, unknown>, p: { x: number; z: number }) => {
      const a = t.a as Vec3;
      const b = t.b as Vec3;
      const l = Math.hypot(b.x - a.x, b.z - a.z);
      const u = { x: (b.x - a.x) / l, z: (b.z - a.z) / l };
      const along = (p.x - a.x) * u.x + (p.z - a.z) * u.z;
      return along >= -1e-6 && along <= l + 1e-6 && Math.abs((p.x - a.x) * u.z - (p.z - a.z) * u.x) <= (t.halfWidth as number) + 1e-6;
    };
    // open ground, a trunk he glances off, a wall, a lip; the player darts sideways as the line is fixed
    const grounds = [flat(), flat([solid(0.3, 0, 1, 1.2, 9, 1.9, { tag: 'trunk', shape: 'cylinder' })]), flat([solid(-4, 0, -3, 4, 4, -2)]), flat([], [], (_x, z) => (z < -1 ? -8 : 0))];
    for (const [k, level] of grounds.entries())
      for (const dart of [-6, 0, 6]) {
        const { w, b } = startAt('rush', 7, level);
        const aim = b.yaw;
        let shown: ReturnType<typeof b.view>['rushAim'];
        until(w, () => w.events('groundTell').length > 0, 1, () => {
          immortal(w)();
          w.player.pos.x += dart * FIXED_DT;
          shown = b.view().rushAim ?? shown;
        });
        if (dart) expect(Math.abs(angleDiff(aim, b.yaw))).toBeGreaterThan(0.2);
        expect(Math.abs(angleDiff(aim, b.yaw))).toBeLessThanOrEqual(BANDIT_KING.charge.turnRate * (B.rush.telegraph + 2 * FIXED_DT));
        const tell = w.events('groundTell')[0];
        const yaw = b.yaw;
        expect(tell.p).toMatchObject({ kind: 'rushLane', litEvent: true });
        // the lane shown while he still turned swings into exactly this one, then goes
        expect(distXZ(shown!.a, tell.p.a as Vec3)).toBeLessThan(0.05);
        expect(distXZ(shown!.b, tell.p.b as Vec3)).toBeLessThan(0.6);
        expect(b.view().rushAim).toBeUndefined();
        expect(tell.time - w.events('enemyTelegraph')[0].time).toBeCloseTo(B.rush.telegraph - B.rush.lock, 1);
        const each = () => {
          immortal(w)();
          w.player.pos.x += dart * FIXED_DT;
          expect(inside(tell.p, b.pos)).toBe(true);
          expect(b.yaw).toBe(yaw);
        };
        until(w, () => b.debug().action === 'recover' || b.debug().action === 'stun', 3, each);
        const order = w.log.filter((e) => e.type.startsWith('groundTell') || (e.type === 'hit' && e.p.targetId === w.player.id)).map((e) => e.type);
        expect(order.filter((x) => x !== 'hit')).toEqual(['groundTell', 'groundTellLit', 'groundTellEnd']);
        if (order.includes('hit')) expect(order.indexOf('hit')).toBe(2);
        expect(Math.abs(w.events('groundTellLit')[0].time - tell.time - (tell.p.dangerStart as number)), `ground ${k}`).toBeLessThan(1.5 * FIXED_DT);
        if (dart === 0 && k === 0) expect(order).toContain('hit');
      }
  });

  it('a trunk he only clips with a shoulder stuns him too, as it would the King', () => {
    for (const off of [0, 0.35, 0.65]) {
      const { w, b } = startAt('rush', 7, flat([solid(off - 0.45, 0, -2.5, off + 0.45, 9, -1.6, { tag: 'trunk', shape: 'cylinder' })]));
      until(w, () => b.debug().action === 'rush', 2, immortal(w));
      Object.assign(w.player.pos, at(-4, 0, 0));
      until(w, () => b.debug().action !== 'rush', 2);
      expect(b.debug().action, `trunk ${off} m off his line`).toBe('stun');
    }
  });

  it('a hit that breaks the warning off AFTER his update takes the shown lane away at once, before his next one; one that does not leaves it', () => {
    const lethal = { damage: 9999 };
    const rows: [string, number, Partial<HitInfo>, boolean][] = [
      ['a heavy stroke', 0.2, { heavy: true }, false],
      ['a heavy Phase shuriken', 0.2, { kind: 'shuriken', heavy: true }, false],
      ['a leg sweep', 0.2, { kind: 'legSweep', heavy: true }, false],
      ['his death', 0.2, lethal, false],
      ['his death, late', 0.6, lethal, false],
      ['a light cut', 0.2, {}, true],
      ['a heavy stroke once he is committed', 0.55, { heavy: true }, true],
    ];
    for (const [what, when, hit, stays] of rows) {
      const { w, b } = startAt('rush', 7);
      w.run(when, immortal(w));
      expect(b.view().rushAim, what).toBeDefined();
      b.receiveHit(hitOf(w, hit), w.ctx());
      const v = b.view(); // (what is drawn this frame)
      expect(v.rushAim !== undefined, what).toBe(stays);
      expect(v.telegraph === 'rush', what).toBe(stays);
      w.step();
      expect(b.view().rushAim !== undefined, `${what}, a step on`).toBe(stays);
    }
  });

  it('a rush whose first step is refused never lights its lane: it is called off; one that takes a step lights it, then ends it', () => {
    const seen = new Set<string>();
    for (let z = 5.5; z > 3.6; z -= 0.1) {
      const w = setup([spawn(701, at(0, 0, z))], at(0, 0, z - 5), flat([], [], (_x, q) => (q < 4 ? -8 : 0)));
      const b = w.berserkers()[0];
      w.step();
      if (b.pos.y < -0.3 || !b.debugStart(w.ctx(), 'rush')) continue;
      until(w, () => b.debug().action === 'rush', 2, immortal(w, at(0, 0, z - 5)));
      const from = { ...b.pos };
      until(w, () => b.debug().action === 'recover', 2, immortal(w, at(0, 0, z - 5)));
      const tells = w.log.filter((e) => e.type.startsWith('groundTell')).map((e) => e.type);
      const moved = distXZ(from, b.pos) > 1e-6;
      expect(tells, `from ${z.toFixed(1)}`).toEqual(['groundTell', ...(moved ? ['groundTellLit', 'groundTellEnd'] : ['groundTellCancel'])]);
      seen.add(moved ? 'ran' : 'refused');
    }
    expect([...seen].sort()).toEqual(['ran', 'refused']);
  });

  it('a gate shut right against him as he starts: his first step goes nowhere, so the lane never lights and nobody is hurt; the wall stuns him', () => {
    for (const gap of [0, 0.1]) {
      const { w, b } = startAt('rush', 7);
      // (never 6 m in one step: he would take that for a respawn and drop it)
      until(w, () => w.events('groundTell').length > 0, 1, immortal(w, at(0, 0, 3)));
      expect(w.events('groundTellLit')).toEqual([]);
      // (the player squeezed in beside him: within his reach, had he run)
      const face = b.pos.z - B.radius - 0.001 - gap;
      w.sim.physics.addSolid(solid(-3, 0, face - 0.4, 3, 5, face, { tag: 'gate' }));
      until(w, () => b.debug().action !== 'tell' && b.debug().action !== 'rush', 1, immortal(w, at(0.7, 0, b.pos.z)));
      expect(b.debug().action).toBe('stun');
      const tells = w.log.filter((e) => e.type.startsWith('groundTell')).map((e) => e.type);
      expect(tells, `gap ${gap}`).toEqual(gap === 0 ? ['groundTell', 'groundTellCancel'] : ['groundTell', 'groundTellLit', 'groundTellEnd']);
      if (gap === 0) expect(w.events('hit', (p) => p.targetId === w.player.id)).toEqual([]);
    }
  });

  it('a rush that grazes along a wall hurts only inside the lane he published', () => {
    let hits = 0;
    let misses = 0;
    for (const lean of [0.02, 0.05, 0.08, 0.12])
      for (let off = 0.78; off < 1; off += 0.02)
        for (const along of [3, 5, 7]) {
          // the wall runs down his right-hand side (+x), his line leans into it; the player stands at the lane's other edge
          const w = setup([spawn(701, at(0, 0, 7))], at(lean * 7, 0, 0), flat([solid(0.46, 0, -6, 1.5, 9, 6.2)]));
          const b = w.berserkers()[0];
          w.step();
          b.yaw = Math.atan2(lean * 7, -7);
          expect(b.debugStart(w.ctx(), 'rush')).toBe(true);
          const aim = at(Math.min(lean * 7, 0.1), 0, 0);
          until(w, () => w.events('groundTell').length > 0, 2, immortal(w, aim));
          const t = w.events('groundTell')[0].p as unknown as { a: Vec3; b: Vec3; halfWidth: number };
          const l = distXZ(t.a, t.b);
          const u = { x: (t.b.x - t.a.x) / l, z: (t.b.z - t.a.z) / l };
          // `off` m to the side away from the wall
          const n = u.z < 0 ? { x: u.z, z: -u.x } : { x: -u.z, z: u.x };
          const p = at(t.a.x + u.x * along + n.x * off, 0, t.a.z + u.z * along + n.z * off);
          until(w, () => b.debug().action === 'recover' || b.debug().action === 'stun', 3, immortal(w, p));
          const hit = w.events('hit', (q) => q.targetId === w.player.id).length > 0;
          if (hit) {
            hits++;
            expect(off, `lean ${lean}, ${along} m along`).toBeLessThanOrEqual(t.halfWidth + 1e-5);
          } else misses++;
        }
    console.log(`[berserker] grazing a wall: ${hits} hits, all inside the lane; ${misses} misses`);
    expect(hits).toBeGreaterThan(0);
    expect(misses).toBeGreaterThan(0);
  });

  it('losing sight of the player mid-warning: the lane stays, he runs at the last place he saw him, and only who stands there is hit', () => {
    for (const stepsAside of [false, true]) {
      const { w, b } = startAt('rush', 7, flat(stepsAside ? [solid(1, 0, 1.5, 5, 4, 2)] : []));
      const start = w.sim.time;
      let steps = 0;
      let lanes = 0;
      let blind = 0;
      const each = () => {
        const gone = w.sim.time - start >= 0.3;
        immortal(w, stepsAside && gone ? at(2, 0, 0) : at(0, 0, 0))();
        // (unseen where he stands: as if he had turned invisible)
        if (gone && !stepsAside) (w.player as { stealth(): object }).stealth = () => ({ sneaking: false, hidden: true, noiseRadius: 0, phased: true, untargetable: true });
        if (b.debug().action === 'tell') {
          steps++;
          if (b.view().rushAim) lanes++;
          if (gone) blind++;
        }
      };
      w.step();
      until(w, () => b.debug().action === 'rush', 2, each);
      expect(blind).toBeGreaterThan(15);
      expect(lanes).toBe(steps);
      expect(Math.abs(angleDiff(b.yaw, Math.PI))).toBeLessThan(0.1); // at 0, 0: where he last saw him
      until(w, () => b.debug().action !== 'rush', 2, each);
      expect(w.events('hit', (p) => p.targetId === w.player.id).length).toBe(stepsAside ? 0 : 1);
    }
  });

  it('he never starts a warning at a player he has neither seen nor heard for 0.6 s', () => {
    const w = setup([spawn(701, at(0, 0, 9))], at(0, 0, 0));
    const b = w.berserkers()[0];
    w.step();
    alert(w, b);
    (w.player as { stealth(): object }).stealth = () => ({ sneaking: false, hidden: true, noiseRadius: 0, phased: true, untargetable: true });
    const t0 = w.sim.time;
    w.run(12, immortal(w, at(0, 0, 0)));
    expect(w.events('enemyTelegraph').filter((e) => e.time - t0 > 0.6 + 2 * FIXED_DT)).toEqual([]);
    expect(b.awareness()).not.toBe('alert');
  });

  // A bank 1.2 m deep from z = -1 on (deeper than a rush goes), with a stepping stone 1 to 2.2 m out
  const bank = () => flat([solid(-0.7, -1.2, -3.2, 0.7, -0.4, -2)], [], (_x, z) => (z < -1 ? -1.2 : 0));
  const stone = at(0, -0.4, -2.6);

  it('a player behind a drop his rush cannot cross: he starts none, and his chops and swings come instead', () => {
    const tally = (level: Level, p: Vec3) => {
      const w = setup([spawn(701, at(0, 0, 8))], p, level);
      const b = w.berserkers()[0];
      w.step();
      alert(w, b);
      w.run(60, immortal(w, p));
      return { b, hits: w.events('hit', (q) => q.targetId === w.player.id).length };
    };
    const out = tally(bank(), stone);
    const open = tally(bank(), at(0, 0, 0));
    expect(out.b.stats.rush).toBe(0);
    expect(out.b.stats.shortGround).toBeGreaterThan(0);
    expect(out.b.stats.chop).toBeGreaterThan(2);
    expect(out.b.stats.combo).toBeGreaterThan(2);
    expect(open.b.stats.rush).toBeGreaterThan(0);
    expect(out.hits).toBeGreaterThan(15); // (against the open ground beside it: glade.test.ts, the real stream)
  });

  it('a rush he has begun is committed: a player who gets onto the stone while he winds up is not reached, and he recovers for its full time', () => {
    const w = setup([spawn(701, at(0, 0, 8))], at(0, 0, -0.6), bank());
    const b = w.berserkers()[0];
    w.step();
    alert(w, b);
    until(w, () => b.debug().attack === 'rush' && b.debug().action === 'tell', 4, immortal(w, at(0, 0, -0.6)));
    w.run(0.2, immortal(w, at(0, 0, -0.6)));
    until(w, () => b.debug().action === 'rush', 2, immortal(w, stone));
    until(w, () => b.debug().action !== 'rush', 2, immortal(w, stone));
    expect(b.debug().action).toBe('recover');
    expect(b.pos.z).toBeLessThan(0.5); // it ran on past where the player had stood, to the bank
    expect(distXZ(b.pos, stone)).toBeGreaterThan(0.95);
    expect(until(w, () => b.debug().action !== 'recover', 3, immortal(w, stone))).toBeCloseTo(B.rush.recover, 1);
    expect(w.events('hit', (p) => p.targetId === w.player.id)).toEqual([]);
  });

  it('thick growth: he never rushes or leaps into it or out of it, and a rush past the player ends at its edge', () => {
    const cane = zone('thicket', -20, -2, -20, 20, 4, -2);
    // the growth begins 2 m behind the player: the run ends before it
    const { w, b } = startAt('rush', 6, flat([], [cane]));
    until(w, () => b.debug().action === 'recover', 3, immortal(w));
    expect(b.pos.z).toBeGreaterThan(-2);
    // the player stands in it, then the berserker does: walking and swinging only
    for (const [his, hers] of [[at(0, 0, 4), at(0, 0, -4)], [at(0, 0, -9), at(0, 0, 0)]] as const) {
      const w2 = setup([spawn(701, his, Math.atan2(hers.x - his.x, hers.z - his.z))], hers, flat([], [cane]));
      const b2 = w2.berserkers()[0];
      w2.step();
      alert(w2, b2);
      w2.run(12, () => {
        immortal(w2, hers)();
        const d = b2.debug();
        if (d.attack === 'rush' || d.attack === 'chop') {
          expect(b2.pos.z).toBeGreaterThan(-2);
          expect(hers.z).toBeGreaterThan(-2);
        }
      });
      expect(b2.stats.combo).toBeGreaterThan(0);
    }
  });

  it('a hunting ground off its trails is dense growth to him: he only walks and swings there', () => {
    const level = flat();
    const c = (x: number, z: number) => ({ x, y: 0, z });
    level.hunts = [{ id: 1, bounds: [c(-30, -30), c(30, -30), c(30, 30), c(-30, 30)], trails: [], clearings: [], denseOffTrail: true } as never];
    const w = setup([spawn(701, at(0, 0, 7))], at(0, 0, 0), level);
    const b = w.berserkers()[0];
    w.step();
    alert(w, b);
    w.run(12, immortal(w, at(0, 0, 0)));
    expect(b.stats).toMatchObject({ rush: 0, chop: 0, springs: 0 });
    expect(b.stats.combo).toBeGreaterThan(1);
  });

  it('dense growth slows his chase to the limit it puts on the player, and only there', () => {
    const top = (dense: boolean) => {
      const level = flat();
      const c = (x: number, z: number) => ({ x, y: 0, z });
      level.hunts = [{ id: 1, bounds: [c(-40, -40), c(40, -40), c(40, 40), c(-40, 40)], trails: [], clearings: [], denseOffTrail: dense } as never];
      const w = setup([spawn(701, at(0, 0, 20))], at(0, 0, 0), level);
      const b = w.berserkers()[0];
      w.step();
      alert(w, b);
      let v = 0;
      let z = b.pos.z;
      until(w, () => distXZ(b.pos, w.player.pos) < 11, 8, () => {
        immortal(w, at(0, 0, 0))();
        if (b.debug().action === 'none') v = Math.max(v, Math.abs(z - b.pos.z) / FIXED_DT);
        z = b.pos.z;
      });
      return v;
    };
    const open = top(false);
    expect(open).toBeGreaterThan(B.chaseSpeed * 0.85);
    expect(top(true) / open).toBeCloseTo(MOVE.dense.run / B.chaseSpeed, 1);
  });

  it('a heavy hit early in the warning leaves no lane on the ground; he starts no rush across a shrine', () => {
    const { w, b } = startAt('rush', 7);
    w.run(0.2, immortal(w));
    b.receiveHit(hitOf(w, { heavy: true }), w.ctx());
    w.run(0.5, immortal(w));
    expect(w.log.filter((e) => e.type.startsWith('groundTell'))).toEqual([]);
    const level = flat();
    level.checkpoints = [{ id: 1, pos: at(0, 0, 3), radius: 4, shrine: true } as never];
    const w2 = setup([spawn(701, at(0, 0, 8))], at(0, 0, -1.5), level);
    w2.step();
    alert(w2, w2.berserkers()[0]);
    w2.run(1.5, immortal(w2, at(0, 0, -1.5)));
    expect(w2.events('enemyTelegraph', (p) => p.kind === 'rush')).toEqual([]);
  });

  it('a wall stuns him, and he takes half as much again while stunned', () => {
    const { w, b } = startAt('rush', 6, flat([solid(-4, 0, -3, 4, 4, -2)]));
    until(w, () => b.debug().action === 'rush');
    Object.assign(w.player.pos, at(3, 0, 3));
    until(w, () => b.debug().action === 'stun');
    expect(w.events('wallContact').length).toBe(1);
    const hp = b.hp();
    b.receiveHit(hitOf(w), w.ctx());
    expect(hp - b.hp()).toBeCloseTo(10 * B.stunDamageMul, 5);
    expect(until(w, () => b.debug().action !== 'stun')).toBeCloseTo(B.rush.wallStun, 1);
  });

  it('the rush stops short of a drop, deep water and a kill zone', () => {
    const cliff = flat([], [], (_x, z) => (z < -1 ? -8 : 0));
    const water = flat([], [zone('deepWater', -20, -2, -20, 20, 0.5, -1)]);
    const kill = flat([], [zone('killVolume', -20, -2, -20, 20, 2, -1)]);
    for (const level of [cliff, water, kill]) {
      const { w, b } = startAt('rush', 6, level);
      until(w, () => b.debug().action === 'recover', 3, immortal(w));
      expect(b.pos.z).toBeGreaterThan(-1.2);
      w.run(1.5, immortal(w));
      expect(b.alive()).toBe(true);
      expect(b.pos.y).toBeGreaterThan(-0.5);
    }
  });

  it('the chop marks its landing, lights it before the damage and clears it after; a kill in the air calls it off', () => {
    const { w, b } = startAt('chop', 6);
    until(w, () => b.debug().action === 'recover', 3, immortal(w));
    const order = w.log.filter((e) => ['groundTell', 'groundTellLit', 'hit', 'groundTellEnd', 'groundTellCancel'].includes(e.type)).map((e) => e.type);
    expect(order).toEqual(['groundTell', 'groundTellLit', 'hit', 'groundTellEnd']);
    const tell = w.events('groundTell')[0];
    expect(w.events('groundTellLit')[0].time - tell.time).toBeGreaterThanOrEqual((tell.p.dangerStart as number) - 1.5 * FIXED_DT);

    const { w: w2, b: b2 } = startAt('chop', 6);
    until(w2, () => b2.debug().action === 'leap');
    w2.run(0.1);
    b2.receiveHit(hitOf(w2, { damage: 500 }), w2.ctx());
    w2.run(1);
    expect(w2.events('groundTellCancel').length).toBe(1);
    expect(w2.events('groundTellLit').length).toBe(0);
    expect(w2.events('hit', (p) => p.targetId === w2.player.id)).toEqual([]);
  });

  it('a light hit never stops a tell; a heavy one does early, not late', () => {
    const { w, b } = startAt('rush', 7);
    w.run(0.1);
    b.receiveHit(hitOf(w), w.ctx());
    expect(b.debug().action).toBe('tell');
    b.receiveHit(hitOf(w, { heavy: true }), w.ctx());
    expect(b.debug().action).toBe('stagger');
    const { w: w2, b: b2 } = startAt('rush', 7);
    w2.run(B.rush.telegraph * 0.8);
    b2.receiveHit(hitOf(w2, { heavy: true }), w2.ctx());
    expect(b2.debug().action).toBe('tell');
  });

  it('left to himself he uses all three, never one three times running', () => {
    const w = setup([spawn(701, at(0, 0, 9))], at(0, 0, 0));
    const b = w.berserkers()[0];
    w.step();
    alert(w, b);
    // a player who keeps opening the gap: at the end of each opening he stands 2, 4 or 7 m off (never a jump over 6 m)
    let n = 0;
    let was = '';
    w.run(60, () => {
      const now = b.debug().action;
      const d = [2, 4, 7][n % 3];
      if (was === 'recover' && now !== 'recover') {
        n++;
        // in front of him, turned back toward the middle when he nears the edge of the ground
        const yaw = Math.hypot(b.pos.x, b.pos.z) > 25 ? Math.atan2(-b.pos.x, -b.pos.z) : b.yaw;
        b.yaw = yaw;
        immortal(w, at(b.pos.x + Math.sin(yaw) * d, 0, b.pos.z + Math.cos(yaw) * d))();
      } else immortal(w)();
      was = now;
    });
    expect(b.stats.rush + b.stats.chop + b.stats.combo).toBeGreaterThanOrEqual(15); // one about every 3 to 4 s
    console.log(`[berserker] 60 s of openings: ${JSON.stringify(b.stats)}`);
    expect(Math.min(b.stats.rush, b.stats.chop, b.stats.combo)).toBeGreaterThan(1);
    const first = w.events('enemyTelegraph').filter((e) => (e.p.duration as number) > 0.4).map((e) => e.p.kind);
    for (let i = 2; i < first.length; i++) expect(first[i] === first[i - 1] && first[i] === first[i - 2]).toBe(false);
  });
});

describe('the spring back (measured option)', () => {
  const table = B as unknown as { springBack: number };
  const on = (f: () => void) => () => {
    const was = table.springBack;
    table.springBack = 6;
    try {
      f();
    } finally {
      table.springBack = was;
    }
  };
  it('after two close attacks he springs back in sight, then rushes with the full warning; at most once in 8 s', on(() => {
    const w = setup([spawn(701, at(0, 0, 2.5))], at(0, 0, 0));
    const b = w.berserkers()[0];
    w.step();
    alert(w, b);
    const springs: number[] = [];
    let after: string | null = null;
    w.run(30, () => {
      const before = b.stats.springs;
      immortal(w)();
      if (springs.length < before) springs.push(w.sim.time);
      if (springs.length === 1 && after === null && b.debug().action === 'tell') after = b.debug().attack;
    });
    expect(springs.length).toBeGreaterThanOrEqual(2);
    expect(after).toBe('rush');
    for (let i = 1; i < springs.length; i++) expect(springs[i] - springs[i - 1]).toBeGreaterThanOrEqual(B.springEvery - 0.1);
    for (const e of w.events('enemyTelegraph', (p) => p.kind === 'rush')) expect(e.p.duration).toBe(B.rush.telegraph);
  }));
  it('he likes the side that puts a trunk behind the player: who steps aside sees him run into it', on(() => {
    // the trunk stands off to one side, behind the player only as seen from part of the ring he may spring to
    const w = setup([spawn(701, at(0, 0, 2.5))], at(0, 0, 0), flat([solid(-1.6, 0, -3.2, -0.7, 9, -2.3, { tag: 'trunk', shape: 'cylinder' })]));
    const b = w.berserkers()[0];
    w.step();
    alert(w, b);
    until(w, () => b.stats.springs > 0, 20, immortal(w, at(0, 0, 0)));
    until(w, () => b.debug().action === 'rush', 5, immortal(w, at(0, 0, 0)));
    const yaw = b.yaw;
    Object.assign(w.player.pos, at(Math.cos(yaw) * 2.5, 0, -Math.sin(yaw) * 2.5)); // one step aside
    until(w, () => b.debug().action === 'stun' || b.debug().action === 'recover', 2);
    expect(b.debug().action).toBe('stun');
  }));

  it('with no room, a drop, water, a thicket or a gate behind him he does not spring', on(() => {
    const box = [solid(-2, 0, -1.5, -1.6, 4, 5), solid(1.6, 0, -1.5, 2, 4, 5), solid(-2, 0, 4.6, 2, 4, 5), solid(-2, 0, -1.9, 2, 4, -1.5)];
    const island = flat([], [], (x, z) => (Math.hypot(x, z - 1) > 4.5 ? -8 : 0));
    const moat = flat([], [zone('deepWater', -20, -2, 5, 20, 0.5, 20), zone('deepWater', -20, -2, -20, 20, 0.5, -4), zone('deepWater', -20, -2, -20, -4, 0.5, 20), zone('deepWater', 4, -2, -20, 20, 0.5, 20)]);
    const cane = flat([], [zone('thicket', -20, -2, 4.5, 20, 4, 20), zone('thicket', -20, -2, -20, 20, 4, -3.5), zone('thicket', -20, -2, -20, -3.5, 4, 20), zone('thicket', 3.5, -2, -20, 20, 4, 20)]);
    const gated = flat();
    gated.forts = [{ id: 1, name: 'g', bounds: solid(-30, 0, -30, 30, 5, 30).box, courtyard: solid(-30, 0, -30, 30, 5, 30).box, entrances: [], bossSpawnId: -1, gate: solid(-30, 0, -30, 30, 5, 30).box } as never];
    for (const level of [flat(box), island, moat, cane, gated]) {
      const w = setup([spawn(701, at(0, 0, 2.5))], at(0, 0, 0), level);
      const b = w.berserkers()[0];
      w.step();
      alert(w, b);
      w.run(20, immortal(w, at(0, 0, 0)));
      expect(b.stats.springs).toBe(0);
      expect(b.stats.combo + b.stats.chop).toBeGreaterThan(2);
    }
  }));
});

describe('the pair', () => {
  it('one attacks at a time, their strikes are at least 0.9 s apart, and the other stays out from behind the player', () => {
    const w = setup(arenaSpawns('hall'), at(0, 0, -4), arenaLevel('hall'));
    const [a, b] = w.berserkers();
    w.step();
    alert(w, a);
    alert(w, b);
    let both = 0;
    let behind = 0;
    let ticks = 0;
    w.run(60, () => {
      immortal(w)();
      if (a.attacking() && b.attacking()) both++;
      const [att, other] = a.attacking() ? [a, b] : b.attacking() ? [b, a] : [null, null];
      if (att && other && other.debug().waiting && distXZ(other.pos, w.player.pos) < B.pair.ringMax) {
        ticks++;
        const p = w.player.pos;
        const u = { x: p.x - att.pos.x, z: p.z - att.pos.z };
        const v = { x: other.pos.x - p.x, z: other.pos.z - p.z };
        const cos = (u.x * v.x + u.z * v.z) / (Math.hypot(u.x, u.z) * Math.hypot(v.x, v.z) || 1);
        if (cos > Math.cos((40 * Math.PI) / 180)) behind++;
      }
    });
    expect(both).toBe(0);
    expect(ticks).toBeGreaterThan(100);
    expect(behind / ticks).toBeLessThan(0.1);
    const strikes = w.log.filter((e) => (e.type === 'swipe' && [701, 702].includes(e.p.ownerId as number)) || (e.type === 'groundTellLit') || (e.type === 'hit' && e.p.kind === 'enemyRush')).map((e) => ({ t: e.time, by: (e.p.ownerId ?? e.p.attackerId) as number }));
    expect(new Set(strikes.map((s) => s.by)).size).toBe(2); // both of them fight
    for (let i = 1; i < strikes.length; i++) if (strikes[i].by !== strikes[i - 1].by) expect(strikes[i].t - strikes[i - 1].t).toBeGreaterThanOrEqual(0.9 - 2 * FIXED_DT);
  });

  it('with two bandits nobody strikes within 0.25 s of another', () => {
    const w = setup(arenaSpawns('yard'), at(0, 0, 0), arenaLevel('yard'));
    w.step();
    for (const a of w.sim.actors) if (a !== w.player) alert(w, a as never);
    w.run(40, immortal(w));
    const hits = w.events('hit', (p) => p.targetId === w.player.id).map((e) => ({ t: e.time, by: e.p.attackerId }));
    expect(hits.length).toBeGreaterThan(5);
    for (let i = 1; i < hits.length; i++) if (hits[i].by !== hits[i - 1].by) expect(hits[i].t - hits[i - 1].t).toBeGreaterThanOrEqual(0.25 - 1e-6);
  });
});

describe('ground', () => {
  it.each([1.2, 1.7, 3, 5])('he comes down from a %s m block to a player at its foot, and walks home afterwards', (h) => {
    const w = setup([spawn(701, at(0, h, 0))], at(0, 0, -2.6), flat([solid(-1.5, 0, -1.5, 1.5, h, 1.5)]));
    const b = w.berserkers()[0];
    w.step();
    alert(w, b);
    until(w, () => b.pos.y < 0.3 && b.debug().action === 'none', 12, immortal(w));
    expect(b.alive()).toBe(true);
  });

  it('knocked off his post he finds the way back to it round a wall', () => {
    const w = setup([spawn(701, at(0, 0, 8), 0)], at(0, 0, -8), flat([solid(-6, 0, 0, 6, 4, 0.6)]));
    const b = w.berserkers()[0];
    w.step();
    Object.assign(b.pos, at(0, 0, -3));
    alert(w, b);
    w.run(1, immortal(w));
    w.player.health.hp = 0; // he falls: the fight is over
    until(w, () => distXZ(b.pos, at(0, 0, 8)) < 0.5, 25);
    expect(b.awareness()).toBe('unaware');
  });

  /** The player pressed to the far side of a 4 m wall, he to the near side: closer than his blades, and nothing gets through. */
  const pressed = (walls: Solid[]) => {
    const w = setup([spawn(701, at(0, 0, 9))], at(0, 0, -0.8), flat(walls));
    const b = w.berserkers()[0];
    w.step();
    Object.assign(b.pos, at(0, 0, 0.85));
    alert(w, b);
    return { w, b, hits: () => w.events('hit', (p) => p.targetId === w.player.id).length };
  };
  it.each([3, 9])('a player pressed to the other side of a wall reaching %s m to each side: he goes round it and hits him', (half) => {
    const { w, b, hits } = pressed([solid(-half, 0, -0.4, half, 4, 0.4)]);
    const t = until(w, () => hits() > 0, 12, immortal(w, at(0, 0, -0.8)));
    expect(b.pos.z).toBeLessThan(0.4);
    console.log(`[berserker] round a wall ${half} m to each side: hit after ${t.toFixed(1)} s`);
  });

  it('with no way round he does not stand at the wall: he loses the player, goes home, and knows him again once he sees him', () => {
    const room = [solid(-3, 0, -0.4, 3, 4, 0.4), solid(-3, 0, -5.4, 3, 4, -4.6), solid(-3.8, 0, -5.4, -3, 4, 0.4), solid(3, 0, -5.4, 3.8, 4, 0.4)];
    const { w, b, hits } = pressed(room);
    const gone = until(w, () => b.awareness() !== 'alert', 15, immortal(w, at(0, 0, -0.8)));
    until(w, () => b.awareness() === 'unaware' && distXZ(b.pos, at(0, 0, 9)) < 0.6, 30, immortal(w, at(0, 0, -0.8)));
    expect(hits()).toBe(0);
    console.log(`[berserker] no way round: gave up after ${gone.toFixed(1)} s`);
    Object.assign(w.player.pos, at(0, 0, 3)); // out in the open, 6 m before him
    b.yaw = Math.PI;
    until(w, () => b.awareness() === 'alert', 6, immortal(w, at(0, 0, 3)));
  });

  it('a player on a pillar he cannot reach is not stood under: he goes out of sight', () => {
    const w = setup([spawn(701, at(0, 0, 7))], at(0, 6, 0), flat([solid(-0.8, 0, -0.8, 0.8, 6, 0.8), solid(8, 0, 4, 9, 5, 10)]));
    const b = w.berserkers()[0];
    w.step();
    alert(w, b);
    let hidden = 0;
    w.run(12, () => {
      immortal(w, at(0, 6, 0))();
      const p = w.player.pos;
      if (w.sim.time > 6 && !w.sim.physics.lineOfSight(at(p.x, p.y + 1.5, p.z), at(b.pos.x, b.pos.y + 1.2, b.pos.z))) hidden++;
    });
    expect(hidden * FIXED_DT).toBeGreaterThan(2);
  });

  it('guarding a barred court he never leaves it, whatever the player does, and hides from one he cannot reach', () => {
    const level = flat([solid(-1, 0, 4, 1, 4, 5)]);
    const court = solid(-7, -0.5, -7, 7, 3, 7).box;
    level.barredGates = [{ id: 1, bar: [], court, groups: [71] }];
    const w = setup([spawn(701, at(0, 0, 2))], at(0, 0, -4), level);
    const b = w.berserkers()[0];
    w.step();
    alert(w, b);
    let t = 0;
    const spots = [at(0, 0, -4), at(5.5, 0, 5.5), at(9, 0, 0), at(-6.5, 0, -6.5), at(0, 0, -12)];
    w.run(75, () => {
      immortal(w, spots[Math.floor(t++ / 900) % spots.length])();
      expect(Math.max(Math.abs(b.pos.x), Math.abs(b.pos.z))).toBeLessThanOrEqual(7);
    });
    expect(b.stats.rush + b.stats.chop + b.stats.combo).toBeGreaterThan(5);
  });

  it('he starts no attack at a player on a shrine', () => {
    const level = flat();
    level.checkpoints = [{ id: 1, pos: at(0, 0, 0), radius: 4, shrine: true } as never];
    const w = setup([spawn(701, at(0, 0, 6))], at(0, 0, 0), level);
    w.step();
    alert(w, w.berserkers()[0]);
    w.run(8, immortal(w));
    expect(w.events('enemyTelegraph')).toEqual([]);
  });
});

describe("a shrine's quiet", () => {
  type Asks = { atShrine(c: unknown, at: Vec3): boolean; laneClear(c: unknown, at: Vec3): boolean };
  const withShrine = (pos: Vec3, quiet?: Box3[]) => {
    const level = flat();
    level.checkpoints = [{ id: 1, pos, radius: 4, shrine: true, ...(quiet ? { quiet } : {}) } as never];
    return level;
  };
  it('one that names its own: no attack at a player in its boxes; one outside them is attacked, at the shrine itself', () => {
    const tells = (quiet: Box3) => {
      const w = setup([spawn(701, at(0, 0, 6))], at(0, 0, 0), withShrine(at(0, 0, 0), [quiet]));
      w.step();
      alert(w, w.berserkers()[0]);
      w.run(8, immortal(w, at(0, 0, 0)));
      return w.events('enemyTelegraph').length;
    };
    expect(tells(box3(-2, -1, -2, 2, 3, 2))).toBe(0);
    expect(tells(box3(20, -1, -2, 24, 3, 2))).toBeGreaterThan(0);
  });
  it('one that names its own: no charge whose line leads through its boxes; past them, under them or short of them it may', () => {
    const clear = (quiet: Box3) => {
      const w = setup([spawn(701, at(0, 0, 8))], at(0, 0, -1.5), withShrine(at(0, 0, 3), [quiet]));
      w.step();
      const b = w.berserkers()[0];
      Object.assign(b.pos, at(0, 0, 8));
      return (b as unknown as Asks).laneClear(w.ctx(), at(0, 0, -1.5));
    };
    expect(clear(box3(-1, -1, 2, 1, 3, 4)), 'between them').toBe(false);
    expect(clear(box3(-1, -1, -1.9, 1, 3, -1.7)), 'behind the player, before the end of the line').toBe(false);
    expect(clear(box3(2, -1, 2, 4, 3, 4)), 'beside the line, within 3 m of the shrine').toBe(true);
    expect(clear(box3(-1, 2.9, 2, 1, 6, 4)), 'over it').toBe(true);
    expect(clear(box3(-1, -1, -6, 1, 3, -3)), 'beyond its end').toBe(true);
  });
  it('one without boxes: the old answers at 200 random places round it, for the player and for the line of a charge', () => {
    const level = withShrine(at(0, 0, 0));
    const w = setup([spawn(701, at(0, 0, 8))], at(0, 0, 30), level);
    w.step();
    const b = w.berserkers()[0], asks = b as unknown as Asks, S = level.checkpoints[0].pos;
    const rng = new Rng(17);
    const count = { near: 0, crossed: 0 };
    for (let i = 0; i < 200; i++) {
      S.y = rng.range(-4, 4);
      const p = at(rng.range(-4, 4), rng.range(-2, 2), rng.range(-4, 4));
      const near = Math.hypot(p.x, p.z) <= B.shrine && Math.abs(S.y - p.y) <= 3;
      if (near) count.near++;
      expect(asks.atShrine(w.ctx(), p)).toBe(near);
      // the line: from a random place toward a random player, B.rush.maxDistance long, as near to the shrine as it comes
      const from = at(rng.range(-12, 12), 0, rng.range(-12, 12)), to = at(rng.range(-12, 12), 0, rng.range(-12, 12));
      Object.assign(b.pos, from);
      const d = distXZ(from, to), f = { x: (to.x - from.x) / d, z: (to.z - from.z) / d };
      const s = clamp(-(from.x * f.x + from.z * f.z), 0, B.rush.maxDistance);
      const crossed = Math.hypot(from.x + f.x * s, from.z + f.z * s) <= B.shrine && Math.abs(S.y) <= 3;
      if (crossed) count.crossed++;
      expect(asks.laneClear(w.ctx(), to), `from ${from.x}, ${from.z} to ${to.x}, ${to.z}, the shrine at ${S.y}`).toBe(!crossed);
    }
    for (const n of [count.near, count.crossed]) {
      expect(n).toBeGreaterThan(10);
      expect(n).toBeLessThan(190);
    }
  });
});

describe('the basics', () => {
  it('he is a major enemy: no assassination, but the first blow from behind while unaware does double', () => {
    const w = setup([spawn(701, at(0, 0, 3), 0)], at(0, 0, 1.6));
    const b = w.berserkers()[0];
    w.step();
    expect(isMajorEnemy(b)).toBe(true);
    expect(findAssassinationTarget(w.ctx(), w.player)).toBeNull();
    b.receiveHit(hitOf(w), w.ctx());
    expect(B.hp - b.hp()).toBe(10 * AMBUSH.damageMul);
    expect(b.awareness()).toBe('alert');
  });

  it('he notices, loses the player, searches and goes home', () => {
    const w = setup([spawn(701, at(0, 0, 8))], at(0, 0, 0));
    const b = w.berserkers()[0];
    until(w, () => b.awareness() === 'alert', 4, immortal(w));
    w.run(1, immortal(w));
    until(w, () => b.awareness() === 'unaware' && distXZ(b.pos, at(0, 0, 8)) < 0.5, 40, immortal(w, at(50, 0, -50)));
    expect(w.events('awareness').map((e) => e.p.level)).toContain('searching');
  });

  it('in a fight he keeps track of a player who slips behind him and stands still', () => {
    const w = setup([spawn(701, at(0, 0, 6))], at(0, 0, 0));
    const b = w.berserkers()[0];
    w.step();
    alert(w, b);
    until(w, () => b.debug().action === 'recover', 6, immortal(w));
    const f = { x: Math.sin(b.yaw), z: Math.cos(b.yaw) };
    const spot = at(b.pos.x - f.x * 3, 0, b.pos.z - f.z * 3);
    w.run(3, immortal(w, spot));
    expect(b.awareness()).toBe('alert');
    expect(w.events('enemyTelegraph').length).toBeGreaterThan(1);
  });

  it('a finisher executes him only when he is down or staggered at half health or less', () => {
    const w = setup([spawn(701, at(0, 0, 5))], at(0, 0, 0));
    const b = w.berserkers()[0];
    w.step();
    alert(w, b);
    b.receiveHit(hitOf(w, { kind: 'legSweep' }), w.ctx());
    expect(b.debug().action).toBe('down');
    expect(b.finishable()).toBe(false);
    b.receiveHit(hitOf(w, { damage: B.hp * 0.5 }), w.ctx());
    expect(b.finishable()).toBe(true);
    expect(b.receiveHit(hitOf(w, { kind: 'finisher' }), w.ctx())).toMatchObject({ killed: true, executed: true });
    expect(b.view().anim).toBe('finished');
  });

  it('a leg sweep puts him down once, then he is immune for a while', () => {
    const w = setup([spawn(701, at(0, 0, 8))], at(0, 0, 0));
    const b = w.berserkers()[0];
    w.step();
    alert(w, b);
    b.receiveHit(hitOf(w, { kind: 'legSweep', damage: 1 }), w.ctx());
    expect(b.debug().action).toBe('down');
    const down = until(w, () => b.debug().action !== 'down' && b.debug().action !== 'getUp', 3, immortal(w));
    expect(down).toBeCloseTo(KNOCKDOWN.down + KNOCKDOWN.getUp, 1);
    b.receiveHit(hitOf(w, { kind: 'legSweep', damage: 1 }), w.ctx());
    expect(b.debug().action).not.toBe('down');
  });

  it('at rest he may sleep; noticing anything ends it', () => {
    const w = setup([spawn(701, at(0, 0, 40), 0)], at(0, 0, -40));
    const b = w.berserkers()[0];
    w.run(0.5);
    expect(b.canSleep(w.ctx())).toBe(true);
    b.notice(w.ctx(), at(0, 0, 30), 'noise');
    expect(b.canSleep(w.ctx())).toBe(false);
  });

  it('ids are unique while he lives, and free again once he is retired', () => {
    const w = setup([spawn(701, at(0, 0, 8)), spawn(701, at(3, 0, 8))], at(0, 0, -30));
    expect(() => w.step()).toThrow(/second live actor/);
    const w2 = setup([spawn(701, at(0, 0, 8))], at(0, 0, -30));
    const b = w2.berserkers()[0];
    w2.step();
    b.retire(w2.ctx());
    expect(b.gone()).toBe(true);
    const again = setup([spawn(701, at(0, 0, 8))], at(0, 0, -30)).berserkers()[0];
    w2.sim.actors = [w2.player, again];
    w2.run(0.2);
    expect(again.alive()).toBe(true);
  });

  describe('EnemySpawn.hpMul', () => {
    it('absent plays step for step as today; 2x doubles full health, blow count, wounded share, Berserk respect share, and fresh respawn, while charged blows stay as strong', () => {
      const trace = (hpMul?: number) => {
        const w = setup([{ ...spawn(710, at(0, 0, 8)), ...(hpMul === undefined ? {} : { hpMul }) }], at(0, 0, 0));
        const b = w.berserkers()[0];
        alert(w, b);
        const out: string[] = [];
        w.run(5, () => {
          immortal(w)();
          const v = b.view();
          out.push(`${v.hp}/${v.maxHp}:${b.pos.x.toFixed(3)},${b.pos.z.toFixed(3)}:${v.anim}:${b.awareness()}`);
        });
        return out;
      };
      expect(trace(undefined)).toEqual(trace(1));

      // Invalid & fodder hpMul fall back to base B.hp
      for (const extra of [{ hpMul: 0 }, { hpMul: -2 }, { hpMul: NaN }, { hpMul: Infinity }, { hpMul: 2, fodder: true }]) {
        const w = setup([{ ...spawn(711, at(0, 0, 8)), ...extra }], at(0, 0, -20));
        expect(w.berserkers()[0].maxHp(), JSON.stringify(extra)).toBe(B.hp);
      }

      // 2x: 400 HP, 40 light 10-dmg blows (vs 20 at 1x), charged 45-dmg blow still deals 45
      const countBlows = (hpMul: number | undefined, dmg: number) => {
        const w = setup([{ ...spawn(712, at(0, 0, 6)), ...(hpMul === undefined ? {} : { hpMul }) }], at(0, 0, 0));
        const b = w.berserkers()[0];
        alert(w, b);
        let hits = 0;
        while (b.alive() && hits < 100) {
          b.receiveHit(hitOf(w, { damage: dmg }), w.ctx());
          hits++;
        }
        return { max: b.maxHp(), viewMax: b.view().maxHp, hits };
      };
      const base10 = countBlows(undefined, 10), dbl10 = countBlows(2, 10);
      expect(base10).toEqual({ max: B.hp, viewMax: B.hp, hits: Math.ceil(B.hp / 10) });
      expect(dbl10).toEqual({ max: B.hp * 2, viewMax: B.hp * 2, hits: Math.ceil((B.hp * 2) / 10) });
      expect(countBlows(2, 45).hits).toBe(Math.ceil((B.hp * 2) / 45));

      // Wounded share (B.finishHpFrac) and Berserk respect share (> 50% of scaled max) scale with hpMul
      const w2 = setup([{ ...spawn(713, at(0, 0, 6)), hpMul: 2 }], at(0, 0, 0));
      const b2 = w2.berserkers()[0];
      alert(w2, b2);
      b2.health.hp = b2.maxHp() * B.finishHpFrac + 1;
      expect(b2.view().wounded).toBe(false);
      b2.health.hp = b2.maxHp() * B.finishHpFrac;
      expect(b2.view().wounded).toBe(true);
      // Berserk respect: losing 110 HP (> half of old 200, < half of 400) stays 'wary'; losing 205 HP (> half of 400) turns 'away'
      const respect = (b2 as unknown as { respect: { step(on: boolean, aware: boolean): string; took(d: number): void } }).respect;
      expect(respect.step(true, true)).toBe('wary');
      respect.took(110);
      expect(respect.step(true, true)).toBe('wary');
      respect.took(95);
      expect(respect.step(true, true)).toBe('away');

      // After death, respawning from the same spawn restores full 2x health
      const sp = { ...spawn(714, at(0, 0, 6)), hpMul: 2 };
      const w3 = setup([sp], at(0, 0, 0));
      const b3 = w3.berserkers()[0];
      alert(w3, b3);
      b3.receiveHit(hitOf(w3, { damage: B.hp * 2 }), w3.ctx());
      expect(b3.alive()).toBe(false);
      const w4 = setup([sp], at(0, 0, 0));
      expect(w4.berserkers()[0].hp()).toBe(B.hp * 2);
      expect(w4.berserkers()[0].maxHp()).toBe(B.hp * 2);
    });
  });
});
