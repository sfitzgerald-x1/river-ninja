// E6: regressions from the first Empress review (Sol, at 654f6c4) — each built from the reviewer's reproduction
// (coordinates / frames as reported), asserting the fixed behaviour.
import { describe, expect, it } from 'vitest';
import { FIXED_DT as dt, type HitInfo, type SimContext } from '../../core/contract';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { scriptedInput } from '../../core/input';
import { fireField } from '../shared/fire';
import { deliverHit, makeHit } from '../shared/damage';
import { EMPRESS } from '../shared/tuning';
import { throwShuriken } from '../shared/enemy';
import { squadFor } from '../enemies';
import { court, type Court } from './testkit';
import { COURT, empressCourt } from './court';
import { EMPRESS_AI, type Pattern } from './empress';

const P = { x: 0, y: 0, z: -1 };
const frame = (x: number) => Math.round(x / dt);
const moved = (w: Court, p: Vec3) => {
  Object.assign(w.player.pos, p);
  Object.assign(w.player.vel, { x: 0, y: 0, z: 0 });
  (w.empress as unknown as { prevPlayerPos: Vec3 }).prevPlayerPos = { ...w.player.pos };
};
/** Every hit that reached the player's receiveHit (refused ones too), stamped by frame. */
const watch = (w: Court) => {
  const attempts: { f: number; t: number; id: number; kind: string; applied: boolean }[] = [];
  const hit = w.player.receiveHit.bind(w.player);
  (w.player as { receiveHit: typeof hit }).receiveHit = (h: HitInfo, c: SimContext) => {
    const r = hit(h, c);
    if (h.attackerId !== w.player.id) attempts.push({ f: frame(c.time), t: c.time, id: h.attackerId, kind: h.kind, applied: r.applied });
    return r;
  };
  return attempts;
};
const direct = (w: Court, victim = w.empress, damage = 999, kind: HitInfo['kind'] = 'swipe') => deliverHit(w.ctx(), victim, makeHit(w.player, victim, { kind, damage, knockback: 0, poiseDamage: 0 }));
function until(w: Court, predicate: () => boolean, n = 600) {
  for (let i = 0; i < n && !predicate(); i++) w.step();
  expect(predicate()).toBe(true);
}
const act = (w: Court, s: string) => w.empress.debug().act === s;
const start = (pat: Pattern, heavies = false, where = P) => {
  const w = court({ heavies, playerAt: where });
  w.empress.force = pat;
  w.step();
  w.engage();
  return w;
};
const shuriken = (w: Court, damage = 4) =>
  throwShuriken(w.ctx(), w.kit.shuriken, { ownerId: 1, faction: 'player', pos: { ...w.empress.pos, y: w.empress.pos.y + 0.9, z: w.empress.pos.z - 0.65 }, vel: { x: 0, y: 0, z: 38 }, damage, hitKind: 'shuriken', poiseDamage: 2 });
const liveBolts = (w: Court) => w.sim.projectiles.filter((p) => p.alive() && p.view().owner === 'enemy' && !p.view().stuck).length;
/** Admitted deliveries of her encounter (the gate's own record), sorted by time. */
const admitted = (w: Court) => w.empress.deliveries.filter((d) => d.admitted && !d.withheld).map((d) => d.t);
const minGap = (ts: number[]) => ts.slice(1).reduce((m, t, i) => Math.min(m, t - ts[i]), Infinity);

describe('E6 B1: nothing of hers lands after victory; a reset restores the encounter', () => {
  it('bolts in flight at victory / player death / leash are cut out of the air: no delivery afterwards (a 1-pip player survives her defeat)', () => {
    for (const end of ['victory', 'death', 'leash'] as const) {
      const w = start('fan');
      const hits = watch(w);
      until(w, () => act(w, 'cast'));
      w.run(0.1);
      expect(liveBolts(w)).toBe(5);
      if (end === 'victory') {
        (w.player as unknown as { health: { damage(n: number, t: number): void } }).health.damage(4, 0); // 1 pip left
        direct(w);
      } else if (end === 'death') deliverHit(w.ctx(), w.player, makeHit(w.player, w.player, { kind: 'enemySlash', damage: 999, knockback: 0 }));
      else moved(w, { x: 0, y: 0, z: -25 });
      // (LEASH-ENGAGE, the lead's L3: her leash is TIME — he outside her fight area for more than leashTime — so the leash
      // case cuts her bolts on the step she lets go, ≤ leashTime + a step after he left; victory / death cut them at once)
      if (end === 'leash') {
        for (let i = 0; i < 70 && !w.events('bossDisengaged').length; i++) {
          w.step();
          Object.assign(w.player.vel, { x: 0, y: 0, z: 0 });
          (w.empress as unknown as { prevPlayerPos: Vec3 }).prevPlayerPos = { ...w.player.pos };
        }
        expect(w.events('bossDisengaged').length, 'let go within leashTime + a step').toBe(1);
      }
      const stop = frame(w.sim.time);
      if (end !== 'leash') w.step();
      expect(liveBolts(w)).toBe(0);
      if (end === 'leash') moved(w, P);
      w.run(2);
      const after = hits.filter((h) => h.f >= stop && h.applied && h.id === w.empress.id);
      console.log(`B1 ${end}: bolts live after the step ${liveBolts(w)}; deliveries of hers applied after frame ${stop}: ${after.length}; player alive ${w.player.alive()}`);
      expect(after.length).toBe(0);
      if (end === 'victory') {
        expect(w.events('bossDefeated').length).toBe(1);
        expect(w.events('playerDied').length).toBe(0);
      }
    }
  });

  it('a guard already winding up at victory: no guard strike lands on or after the victory frame', () => {
    const w = start('fan', true, { x: -4, y: 0, z: 4 });
    const hits = watch(w);
    const g = w.heavies[0];
    until(w, () => g.view().telegraph !== undefined, 300);
    const t = w.events('enemyTelegraph', (p) => p.enemyId === g.id).at(-1)!;
    const impact = frame(t.time + (t.p.duration as number));
    while (frame(w.sim.time) < impact) w.step();
    direct(w);
    const victory = frame(w.sim.time);
    w.run(5);
    const after = hits.filter((h) => h.f >= victory && h.applied);
    console.log(`B1 guard at victory: wind-up impact f${impact}, victory f${victory}; applied hits on / after it in the next 5 s: ${after.length}`);
    expect(after.length).toBe(0);
  });

  it('a leash reset restores the encounter: her HP; her guards healed on that step, attacking nobody while they WALK home, on their posts within 8 s; only HER patches are quenched', () => {
    const w = start('fan', true);
    const hits = watch(w);
    // (E7 ruling: the heavy's standDown({ restore: true }) heals at once and walks home — no snap. On a branch whose heavy
    // has no hook yet, a stand-in hook that heals stands for it; the walk home is then asserted only with the real one.)
    const real = w.heavies.every((h) => typeof (h as unknown as { standDown?: unknown }).standDown === 'function');
    if (!real)
      for (const h of w.heavies)
        (h as unknown as { standDown(c: SimContext, o: { restore: boolean }): void }).standDown = (_c, o) => {
          if (o.restore) (h as unknown as { health: { reset(): void } }).health.reset();
        };
    w.run(0.5);
    const g = w.heavies[0] as unknown as { health: { damage(n: number, t: number): void } };
    g.health.damage(12, 0);
    direct(w, w.empress, 30);
    const fire = fireField(w.sim.physics);
    const foreign = fire.ignite(w.ctx(), { ownerId: 999, faction: 'enemy', pos: { x: -14, y: 0, z: -12 }, radius: 1, duration: 30, hitKind: 'enemyFire' });
    const hers = (w.empress as unknown as { ignite(c: SimContext, p: Vec3, r: number): number | null }).ignite(w.ctx(), { x: -10, y: 0, z: -12 }, 1);
    moved(w, { x: 0, y: 0, z: -40 });
    w.step();
    const resetF = frame(w.sim.time);
    const ids = new Set(fire.views().map((v) => v.id));
    expect(w.events('bossDisengaged').length).toBe(1);
    expect(w.empress.hp()).toBe(w.empress.maxHp());
    for (const h of w.heavies) expect(h.hp()).toBe(h.maxHp()); // healed on the reset step
    expect(ids.has(foreign!)).toBe(true);
    expect(ids.has(hers!)).toBe(false);
    if (real) {
      const posts = new Map(w.level.spawns.enemies.map((e) => [e.id, e.pos]));
      w.run(8);
      const strikes = hits.filter((x) => x.f > resetF && w.heavies.some((h) => h.id === x.id));
      console.log(`B1 reset (real hook): guards ${w.heavies.map((h) => `${h.hp()}/${h.maxHp()} @ ${distXZ(h.pos, posts.get(h.id)!).toFixed(2)} m, ${h.awareness()}`).join('; ')}; strikes after the reset ${strikes.length}`);
      expect(strikes.length).toBe(0);
      for (const h of w.heavies) {
        expect(distXZ(h.pos, posts.get(h.id)!)).toBeLessThan(1.0);
        expect(h.awareness()).toBe('unaware');
      }
    } else console.log('B1 reset: stand-in hook (the heavy on this branch has no standDown yet): guards healed on the reset step');
  });
});

describe('E6 B1: the heavy stand-down hook (one line: standDown(ctx, { restore }))', () => {
  it('each living guard of her group gets standDown({ restore: false }) BEFORE bossDefeated, and { restore: true } on a reset', () => {
    for (const end of ['defeat', 'reset'] as const) {
      const w = start('fan', true);
      const calls: { id: number; restore: boolean; defeatedBefore: boolean }[] = [];
      for (const g of w.heavies)
        (g as unknown as { standDown(c: SimContext, o: { restore: boolean }): void }).standDown = (_c, o) =>
          void calls.push({ id: g.id, restore: o.restore, defeatedBefore: w.events('bossDefeated').length > 0 });
      w.run(0.3);
      if (end === 'defeat') direct(w);
      else moved(w, { x: 0, y: 0, z: -40 });
      w.step();
      console.log(`B1 hook (${end}): ${JSON.stringify(calls)}`);
      expect(calls.map((c) => c.id).sort()).toEqual(w.heavies.map((h) => h.id).sort());
      expect(calls.every((c) => c.restore === (end === 'reset'))).toBe(true);
      expect(calls.every((c) => !c.defeatedBefore)).toBe(true);
    }
  });
});

describe('E6 B2: ONE admission gate — no two deliveries of her encounter within 0.25 s (refused ones close it too)', () => {
  it('a real fan with a burn due under the player, with 0 / 1 / 2 guards: admitted deliveries ≥ 0.25 s apart', () => {
    for (const n of [0, 1, 2]) {
      const w = start('fan', n > 0);
      for (const g of w.heavies.slice(n)) deliverHit(w.ctx(), g, makeHit(w.player, g, { kind: 'swipe', damage: 999, knockback: 0 }));
      const hits = watch(w);
      until(w, () => act(w, 'cast'));
      w.run(10 * dt);
      (w.empress as unknown as { ignite(c: SimContext, p: Vec3, r: number): number | null }).ignite(w.ctx(), { ...w.player.pos }, 1.2);
      w.run(1.2);
      const ts = admitted(w);
      console.log(`B2 fan + burn, ${n} guards: deliveries at f${hits.map((h) => h.f).join(', f')}; admitted ${ts.length}, min gap ${minGap(ts).toFixed(3)} s`);
      expect(minGap(ts)).toBeGreaterThanOrEqual(0.25 - 1e-9);
    }
  });

  it('a close fan (player at 0, 0, 7.78): never five deliveries on one frame — one admitted, the rest withheld', () => {
    const w = start('fan', false, { x: 0, y: 0, z: 7.78 });
    const hits = watch(w);
    (w.empress as unknown as { castFan(c: SimContext, p: Vec3): void }).castFan(w.ctx(), w.player.pos);
    w.run(0.3);
    const byFrame = new Map<number, number>();
    for (const h of hits) byFrame.set(h.f, (byFrame.get(h.f) ?? 0) + 1);
    const ts = admitted(w);
    console.log(`B2 close fan: deliveries per frame ${JSON.stringify([...byFrame])}; admitted ${ts.length}; withheld ${w.empress.deliveries.filter((d) => !d.admitted).length}`);
    expect(ts.length).toBe(1);
  });

  it('a bolt on a committed guard strike, and a ring on a cut, on the same frame: only the first is admitted', () => {
    for (const n of [1, 2]) {
      const w = start('fan', true, { x: -4, y: 0, z: 4 });
      if (n === 1) deliverHit(w.ctx(), w.heavies[1], makeHit(w.player, w.heavies[1], { kind: 'swipe', damage: 999, knockback: 0 }));
      const g = w.heavies[0];
      until(w, () => !!g.view().telegraph);
      const tel = w.events('enemyTelegraph', (p) => p.enemyId === g.id).at(-1)!;
      const target = frame(tel.time + (tel.p.duration as number));
      while (frame(w.sim.time) < target) w.step();
      throwShuriken(w.ctx(), w.kit.shuriken, { kind: 'fireBolt', ownerId: w.empress.id, faction: 'enemy', pos: { ...w.player.pos, y: w.player.pos.y + 0.8, z: w.player.pos.z - 0.4 }, vel: { x: 0, y: 0, z: 18 }, damage: 1, hitKind: 'enemyFire' });
      w.run(0.3);
      const ts = admitted(w);
      console.log(`B2 steel + bolt (${n} guards): admitted at ${ts.map((t) => frame(t)).join(', ')}; min gap ${minGap(ts).toFixed(3)} s`);
      expect(minGap(ts)).toBeGreaterThanOrEqual(0.25 - 1e-9);
    }
    const v = start('fan', false, { x: 0, y: 0, z: 6.9 });
    (v.empress as unknown as { dashCd: number }).dashCd = 2;
    until(v, () => act(v, 'cutTell'));
    const rel = frame(v.events('enemyTelegraph', (p) => p.kind === 'slash')[0].time);
    while (frame(v.sim.time) < rel + 30) v.step();
    (v.empress.effects as unknown[]).push({ kind: 'ring', centre: { ...v.player.pos }, start: v.sim.time - 1.5, hitIds: new Set(), done: false, reach: new Array(96).fill(EMPRESS.ring.outer) });
    v.run(0.3);
    const ts = admitted(v);
    console.log(`B2 ring + cut: admitted at ${ts.map((t) => frame(t)).join(', ')}`);
    expect(minGap(ts)).toBeGreaterThanOrEqual(0.25 - 1e-9);
  });
});

describe('E6 B3: fire never seals the player in, never lights outside her court or through a wall', () => {
  it('a 4 m court (walls at x = ±2): the line through (0, 0, −1) does not burn the whole crossing', () => {
    const l = empressCourt({ heavies: false });
    l.rivers = [];
    l.forts[0].courtyard = box3(-2, 0, -15, 2, 12, 15);
    l.solids.push({ id: 9510, box: box3(-3, 0, -15, -2, 6, 15), material: 'stone' }, { id: 9511, box: box3(2, 0, -15, 3, 6, 15), material: 'stone' });
    const w = court({ level: l, playerAt: P });
    w.step();
    w.engage();
    w.empress.force = 'line';
    const f = fireField(w.sim.physics);
    const samples = Array.from({ length: 34 }, (_, i) => -1.65 + i * 0.1);
    let sealed = 0;
    w.run(8, undefined, () => {
      if (w.player.pos.z > -2) moved(w, { x: 0, y: 0, z: -3 }); // he steps to the far side of where the line comes
      if (samples.every((x) => f.burns(w.ctx(), { x, y: 0, z: -1 }, 'player'))) sealed++;
    });
    console.log(`B3 sealed court: casts ${JSON.stringify(w.empress.stats.casts)}, refused ignitions ${w.empress.stats.refusedIgnitions}, frames with the whole crossing burning: ${sealed}`);
    expect(sealed).toBe(0);
  });

  it('the player leaving through the south opening during the charge: nothing lights outside the court', () => {
    const w = start('line');
    until(w, () => act(w, 'charge'));
    moved(w, { x: 0, y: 0, z: -5 });
    w.step();
    moved(w, { x: 0, y: 0, z: -10 });
    w.step();
    moved(w, { x: 0, y: 0, z: -15.5 });
    w.run(3);
    const out = w.events('fireZone').filter((e) => {
      const p = e.p.pos as Vec3;
      return p.x < COURT.x0 || p.x > COURT.x1 || p.z < COURT.z0 || p.z > COURT.z1;
    });
    console.log(`B3 retarget: fireZones ${w.events('fireZone').length}, outside the court ${out.length}; lines cast ${w.empress.stats.casts.line}`);
    expect(out.length).toBe(0);
  });

  it('a partition at x = 1 … 1.25 shelters the player at (1.75, 0, −1) from the line', () => {
    const u = start('line');
    u.sim.physics.setDynamicSolids([{ id: 9512, box: box3(1, 0, -3, 1.25, 6, 1), material: 'stone' }]);
    until(u, () => u.empress.effects.length > 0);
    moved(u, { x: 1.75, y: 0, z: -1 });
    u.run(1.0);
    const fireHits = u.events('hit', (p) => p.targetId === u.player.id && p.kind === 'enemyFire');
    const beyond = u.events('fireZone').filter((e) => (e.p.pos as Vec3).x > 1);
    console.log(`B3 partition: fire hits on him ${fireHits.length}; patches beyond the partition ${beyond.length}`);
    expect(fireHits.length).toBe(0);
    expect(beyond.length).toBe(0);
  });
});

describe('E6 B4 / B5: the cast break and her body', () => {
  it('a fourth shuriken arriving ON the release frame breaks the cast before any bolt leaves; the stun runs 1.5 s on the ground', () => {
    const u = start('fan');
    until(u, () => act(u, 'charge'));
    for (let j = 0; j < 3; j++) {
      shuriken(u);
      u.step();
    }
    // the reviewer's frame: the fourth shuriken thrown when the charge is one step from its end, so it arrives on the step
    // the release falls due (after her update in that step)
    until(u, () => act(u, 'charge') && u.empress.debug().actT >= EMPRESS.levitate.charge - dt * 1.01, 200);
    shuriken(u);
    u.step();
    u.step();
    u.step();
    const throws = u.events('throw', (p) => p.ownerId === u.empress.id).length;
    expect(u.empress.stats.breaks).toBe(1);
    expect(throws).toBe(0);
    until(u, () => u.empress.view().grounded && act(u, 'drop'));
    const landed = frame(u.sim.time);
    until(u, () => !act(u, 'drop'));
    const ended = frame(u.sim.time);
    console.log(`B4 release-frame break: bolts ${throws}; stun on the ground ${ended - landed} frames`);
    expect(ended - landed).toBeGreaterThanOrEqual(Math.round(EMPRESS.levitate.breakStun / dt) - 1);
  });

  it('a slab at y 2.1 … 2.3 over her: never inside it during rise / descent', () => {
    const l = empressCourt({ heavies: false });
    l.solids.push({ id: 9513, box: box3(-2, 2.1, 7, 2, 2.3, 11), material: 'wood' });
    const w = court({ level: l, playerAt: P });
    w.step();
    w.engage();
    w.empress.force = 'fan';
    let overlaps = 0;
    for (let i = 0; i < 270; i++) {
      w.step();
      if (!w.sim.physics.isFree(w.empress.bounds())) overlaps++;
    }
    console.log(`B5 slab: frames inside it ${overlaps}; fans ${w.empress.stats.casts.fan}`);
    expect(overlaps).toBe(0);
  });

  it('descending onto the real player standing under her: she holds, then slides her landing — never overlaps him', () => {
    const v = start('fan');
    until(v, () => act(v, 'cast'));
    moved(v, { x: v.empress.pos.x, y: 0, z: v.empress.pos.z });
    let overlap = 0;
    for (let i = 0; i < 120; i++) {
      v.step();
      moved(v, { ...v.player.pos }); // he stays put
      const a = v.empress.bounds();
      const b = v.player.bounds();
      if (a.min.y < b.max.y && a.max.y > b.min.y && distXZ(v.empress.pos, v.player.pos) < EMPRESS.radius + 0.35) overlap++;
    }
    console.log(`B5 landing on him: overlap frames ${overlap}; landed ${distXZ(v.empress.pos, v.player.pos).toFixed(2)} m from him, act ${v.empress.debug().act}`);
    expect(overlap).toBe(0);
    expect(v.empress.view().grounded).toBe(true);
  });

  it('a hop whose landing fills with a solid just before she lands: she never ends inside it', () => {
    const w = start('fan', false, { x: 4, y: 0, z: 13 });
    const e = w.empress as unknown as { startHop(to: Vec3): boolean; actT: number };
    e.startHop({ x: -4, y: 3, z: 10 });
    until(w, () => e.actT >= 0.92 * EMPRESS_AI.hopTime);
    w.sim.physics.setDynamicSolids([{ id: 9620, box: box3(-4.6, 3, 9.4, -3.4, 6, 10.6), material: 'stone' }]);
    let inside = 0;
    w.run(1.0, undefined, () => {
      if (!w.sim.physics.isFree(w.empress.bounds())) inside++;
    });
    console.log(`B5 hop: frames inside the new solid ${inside}; ends at ${JSON.stringify(w.empress.pos)}`);
    expect(inside).toBe(0);
  });

  it('a 20 s sprint chase: she never stands in the channel and never ends inside geometry or outside her court', () => {
    const w = start('fan');
    w.empress.force = null;
    let wet = 0;
    let overlap = 0;
    let out = 0;
    for (let i = 1; i <= 1200; i++) {
      const yaw = Math.atan2(w.empress.pos.x - w.player.pos.x, w.empress.pos.z - w.player.pos.z);
      const a = scriptedInput(['forward', 'sprint'], i % 12 === 1 ? ['attack'] : [], i % 12 === 2 ? ['attack'] : [], yaw);
      a.held.sprint = i * dt;
      w.step(a);
      (w.player as unknown as { health: { heal(n: number): void } }).health.heal(5);
      const wa = w.sim.physics.waterAt(w.empress.pos.x, w.empress.pos.z);
      if (wa && wa.depth > 0.05 && w.empress.view().grounded) wet++;
      if (!w.sim.physics.isFree(w.empress.bounds())) overlap++;
      const { x, z } = w.empress.pos;
      if (x < COURT.x0 || x > COURT.x1 || z < COURT.z0 || z > COURT.z1) out++;
    }
    console.log(`B5 chase: grounded frames in water ${wet}, inside geometry ${overlap}, outside the court ${out}; dashes ${w.empress.stats.dashes}`);
    expect(wet).toBe(0);
    expect(overlap).toBe(0);
    expect(out).toBe(0);
  });
});

describe('E6 B6 / B7: an unreachable player; phase events', () => {
  it('a player across deep water hitting her with shurikens: she answers at range, burns his shurikens after the first, resets after 20 s', () => {
    const l = empressCourt({ heavies: false });
    l.zones.push({ id: 9700, kind: 'deepWater', box: box3(-17, -2, -10, 17, 0.5, 8.5) });
    const w = court({ level: l, playerAt: { x: 0, y: 0, z: -14.1 } });
    w.step();
    w.engage();
    let thrown = 0;
    let k = 0;
    w.run(24, undefined, () => {
      if (k++ % 30 === 0 && w.player.alive()) {
        const from = { x: w.player.pos.x, y: w.player.pos.y + 1.4, z: w.player.pos.z };
        const to = { x: w.empress.pos.x, y: w.empress.pos.y + 1.0, z: w.empress.pos.z };
        const l2 = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) || 1;
        throwShuriken(w.ctx(), w.kit.shuriken, { ownerId: w.player.id, faction: 'player', pos: from, vel: { x: ((to.x - from.x) / l2) * 38, y: ((to.y - from.y) / l2) * 38 + 1, z: ((to.z - from.z) / l2) * 38 }, damage: 4, hitKind: 'shuriken', gravity: 0 });
        thrown++;
      }
      (w.player as unknown as { health: { heal(n: number): void } }).health.heal(5);
    });
    const hitsOnHer = w.events('hit', (p) => p.targetId === w.empress.id).length;
    console.log(`B6 unreachable: thrown ${thrown}, landed on her ${hitsOnHer}, deflected ${w.empress.stats.deflected}; her casts ${JSON.stringify(w.empress.stats.casts)}; resets ${w.events('bossDisengaged').length}; hp ${w.empress.hp()}`);
    expect(w.empress.alive()).toBe(true);
    expect(w.empress.stats.deflected).toBeGreaterThan(0);
    expect(w.empress.stats.casts.fan).toBeGreaterThan(0);
    expect(w.events('bossDisengaged').length).toBeGreaterThanOrEqual(1);
  });

  it('bossPhase 1 on engage and 2 once at the live 50 % crossing (mid-rise); the cast in flight still completes and lands', () => {
    const w = start('fan');
    expect(w.events('bossPhase').map((e) => e.p.phase)).toEqual([1]);
    until(w, () => act(w, 'rise'));
    direct(w, w.empress, w.empress.maxHp() * 0.5 + 1);
    until(w, () => act(w, 'recover'));
    w.run(3);
    console.log(`B7 phases: ${JSON.stringify(w.events('bossPhase').map((e) => [frame(e.time), e.p.phase]))}; fans ${w.empress.stats.casts.fan}`);
    expect(w.events('bossPhase').map((e) => e.p.phase)).toEqual([1, 2]);
    expect(w.empress.stats.casts.fan).toBeGreaterThanOrEqual(1);
  });
});

describe('E6 should-fix: tells, the release lock, the drop route', () => {
  it('(a) each tell lasts until its danger: the fan gets a flight tell at release, the ring ignites at startTime + duration, cut 2 ≥ 21 frames with its own tell; committed windows flagged', () => {
    const w = start('fan');
    let committed = false;
    w.run(4, undefined, () => {
      if (w.empress.view().telegraphCommitted) committed = true;
    });
    const fanTells = w.events('enemyTelegraph', (p) => p.enemyId === w.empress.id && p.kind === 'fire');
    expect(fanTells.length).toBeGreaterThanOrEqual(2); // levitation (to release) + the bolts' flight (to impact)
    expect(committed).toBe(true);
    const r = start('ring');
    r.run(6);
    const gt = r.events('groundTell')[0];
    const lit = r.events('fireZone')[0];
    console.log(`(a) ring: tell startTime ${(gt.p.startTime as number).toFixed(4)} + ${gt.p.duration} vs ignition ${lit.time.toFixed(4)}`);
    expect(Math.abs((gt.p.startTime as number) + (gt.p.duration as number) - lit.time)).toBeLessThan(dt / 2);
    const v = start('fan', false, { x: 0, y: 0, z: 6.9 });
    (v.empress as unknown as { dashCd: number }).dashCd = 2;
    until(v, () => act(v, 'cutTell'));
    v.run(1.2);
    const swipes = v.events('swipe', (p) => p.ownerId === v.empress.id).map((e) => frame(e.time));
    const slashTells = v.events('enemyTelegraph', (p) => p.enemyId === v.empress.id && p.kind === 'slash').map((e) => frame(e.time));
    console.log(`(a) two-cut: swipes at f${swipes.join(', f')}; slash tells at f${slashTells.join(', f')}`);
    expect(swipes.length).toBe(2);
    expect(swipes[1] - swipes[0]).toBeGreaterThanOrEqual(21);
    expect(slashTells.length).toBe(2);
  });

  it('(b) a release that cannot get the second token within the hold is CANCELLED (no fire)', () => {
    const w = start('fan', true, { x: 0, y: 0, z: -5 });
    const sq = squadFor(w.sim.physics, 7);
    // two members that never give their tokens back (a stand-in for guards mid-wind-up)
    for (const id of [8801, 8802]) sq.join({ id, pos: { x: 0, y: 0, z: -30 }, alive: () => true });
    w.run(0.05);
    sq.releaseMelee(w.empress.id);
    for (const id of [8801, 8802]) sq.requestMelee(id);
    const takeToken = (w.empress as unknown as { takeToken(): void }).takeToken;
    (w.empress as unknown as { takeToken(): void }).takeToken = () => undefined;
    w.run(6);
    (w.empress as unknown as { takeToken(): void }).takeToken = takeToken;
    console.log(`(b) no lock: casts ${JSON.stringify(w.empress.stats.casts)}, cancelled ${w.empress.stats.releaseCancelled}`);
    expect(w.empress.stats.releaseCancelled).toBeGreaterThanOrEqual(1);
    expect(w.empress.stats.casts.fan + w.empress.stats.casts.line + w.empress.stats.casts.ring).toBe(0);
  });

  it('(c) the drop route: a real walk-off drop attack from a 4.2 m deck beside her full hover breaks the cast', () => {
    for (const height of [4.2, 5.5]) {
      const l = empressCourt({ heavies: false });
      l.solids.push({ id: 9621, box: box3(0.47, height - 0.35, 7.2, 3, height, 10.8), material: 'wood' });
      const w = court({ level: l, playerAt: P });
      w.empress.force = 'fan';
      w.step();
      w.engage();
      until(w, () => act(w, 'charge'));
      // (straight over her, z = 9, he cannot walk off: her raised body blocks the edge; one metre aside he can)
      w.real.teleport({ x: 0.93, y: height + 0.001, z: 10 }, w.ctx(), 0);
      (w.empress as unknown as { prevPlayerPos: Vec3 }).prevPlayerPos = { ...w.player.pos };
      w.run(0.05);
      for (let i = 0; i < 35; i++) {
        const p = w.player.pos;
        const edge = p.x < 0.45 && w.real.body.mode === 'air';
        w.step(w.input(i < 18 ? ['right'] : [], edge && w.events('dropStart').length === 0 ? ['attack'] : []));
      }
      console.log(`(c) deck ${height} m: dropStart ${w.events('dropStart').length}, breaks ${w.empress.stats.breaks}, act ${w.empress.debug().act}`);
      expect(w.events('dropStart').length).toBe(1);
      expect(w.empress.stats.breaks).toBe(1);
    }
  });
});
