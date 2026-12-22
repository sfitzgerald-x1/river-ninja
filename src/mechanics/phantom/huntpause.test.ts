// THE HUNT PAUSES FOR OTHER ENEMIES (HUNT_PAUSE; the Mechanics Lead, 2026-12-22): a camp's reds, a lone blue or ronin posted in the bamboo.
// While he fights one of them near its post no wave of white hunters opens; afterwards they come back, never more than five on him in all.
import { afterEach, describe, expect, it } from 'vitest';
import { scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { HUNT_PAUSE, HUNT_WAVES } from './hunt';
import { at, huntField, huntWorld, huntWorldReal, Puppet, traceOf } from './huntkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const P0 = { ...HUNT_PAUSE }, W0 = { ...HUNT_WAVES }, T = 600_000;
afterEach(() => (Object.assign(HUNT_PAUSE, P0), void Object.assign(HUNT_WAVES, W0)));
type Where = { pos: Vec3; vel?: Vec3 };
type Other = { post: Vec3; alert: (t: number) => boolean; dies?: number; gone?: (t: number) => boolean };

/** the 9 m field, the player on `plan`, `others` standing at their posts; every warning, cut, wave and count of strikers */
function fight(plan: (t: number) => Where, others: Other[], seconds: number) {
  const f = huntField({ spacing: 9, glade: false }) as B, ids = others.map((_, i) => 9500 + i);
  others.forEach((o, i) => f.level.spawns.enemies.push({ id: ids[i], kind: 'ninja', pos: { ...o.post }, yaw: 0, groupId: 9000 + i }));
  const pl = new Puppet(plan(0).pos);
  pl.hpNow = 9999;
  pl.plan = plan;
  const w = huntWorld(f.level, pl, { activation: true, skip: new Set(ids) });
  others.forEach((o, i) => {
    const a = new Puppet({ ...o.post }) as B;
    Object.assign(a, { id: ids[i], kind: 'enemy', faction: 'enemy' });
    a.hp = () => (w.sim.time < (o.dies ?? Infinity) ? 6 : 0);
    a.alive = () => a.hp() > 0 && !o.gone?.(w.sim.time);
    a.awareness = () => (o.alert(w.sim.time) ? 'alert' : 'unaware');
    w.sim.add(a);
  });
  const ends: number[] = [];
  w.sim.events.on('hunt' as never, ((e: B) => e.state === 'ended' && ends.push(w.sim.time)) as never);
  const tells: { t: number; by: number }[] = [], cuts: { t: number; by: number }[] = [], waves: number[] = [];
  let most = 0, last = 0;
  w.sim.events.on('enemyTelegraph', (e: B) => tells.push({ t: w.sim.time, by: e.enemyId }));
  w.sim.events.on('swipe', (e: B) => e.ownerId !== pl.id && cuts.push({ t: w.sim.time, by: e.ownerId }));
  w.run(seconds, undefined, () => {
    const c = w.ctl();
    if (!c) return;
    if (c.stats.waves > last) (waves.push(w.sim.time), (last = c.stats.waves));
    const on = others.filter((o) => w.sim.time < (o.dies ?? Infinity) && o.alert(w.sim.time)).length;
    if (c.phase === 'wave') most = Math.max(most, on + w.hunters.filter((h) => h.huntRole() === 'striker' && h.huntLiving()).length);
  });
  return { tells, cuts, waves, ends, most, woken: w.ctl()?.stats.wakes ?? 0 };
}
/** in along the trail, then circling (0, −10) at 4.2 m/s */
const circle = (t: number): Where => {
  if (t < 2) return { pos: at(0, 0, -30 + t * 10), vel: at(0, 0, 10) };
  const u = (t - 2) * 0.7;
  return { pos: at(Math.sin(u) * 6, 0, -10 + Math.cos(u) * 6), vel: at(Math.cos(u) * 4.2, 0, -Math.sin(u) * 4.2) };
};
/** one sleeping hunter at (0, 0, 0) and `n` posted enemies alert to him; they stand by, the first falls at `falls` s */
function camp(n: number, falls: number, post = at(0, 0, 0), glade = false, far = 0) {
  const f = huntField({ spacing: 0, nest: false, pair: false, glade, lone: [post] }) as B;
  const posts = Array.from({ length: n }, (_, i) => at(post.x + 13 + far + i, 0, post.z + 3)), ids = posts.map((_, i) => 9500 + i);
  posts.forEach((q, i) => f.level.spawns.enemies.push({ id: ids[i], kind: 'ninja', pos: q, yaw: 0, groupId: 9000 + i }));
  const guards = (w: B) =>
    posts.map((q, i) => {
      const a = new Puppet({ ...q }) as B;
      Object.assign(a, { id: ids[i], kind: 'enemy', faction: 'enemy', awareness: () => 'alert' });
      a.hp = () => (i || w.sim.time < falls ? 6 : 0);
      a.receiveHit = () => ({ applied: false, damage: 0, killed: false }); // (a Puppet hit to 0 would report the PLAYER's death)
      a.alive = () => a.hp() > 0;
      w.sim.add(a);
      return a;
    });
  /** alert enemies and striking hunters on him now */
  const onHim = (w: B, gs: B[]) => gs.filter((g) => g.alive()).length + w.hunters.filter((h: B) => h.huntRole() === 'striker' && h.huntLiving()).length;
  return { f, guards, onHim, skip: new Set(ids) };
}
/** he strikes the sleeper from 10 m at 0.2 s and again on EVERY step until `until`, standing (or as `plan` says) */
function struck(n: number, falls: number, seconds: number, activation: boolean, plan?: (t: number) => Where, post?: Vec3, until = Infinity, glade = false, far = 0) {
  const k = camp(n, falls, post, glade, far), start = plan ? plan(0).pos : at(0, 0, -10), pl = new Puppet(start) as B;
  Object.assign(pl, { hpNow: 9999, plan: plan ?? (() => ({ pos: start })) });
  const w = huntWorld(k.f.level, pl, { activation, skip: k.skip }) as B, gs = k.guards(w), h = w.hunters[0];
  const up = pl.update.bind(pl), hits: number[] = [], tells: number[] = [], cuts: number[] = [];
  let most = 0, broken = 0;
  pl.update = (c: B) => {
    up(c);
    const hp = h.hp();
    if (c.time >= 0.2 - 1e-6 && c.time < until) deliverHit(c, h, makeHit(pl, h, { kind: 'shuriken' as never, damage: 1, knockback: 0 }));
    if (h.hp() < hp) hits.push(c.time);
  };
  w.sim.events.on('enemyTelegraph', (e: B) => e.enemyId === h.id && tells.push(w.sim.time));
  w.sim.events.on('swipe', (e: B) => e.ownerId === h.id && cuts.push(w.sim.time));
  w.run(seconds, undefined, () => {
    most = Math.max(most, k.onHim(w, gs));
    // (his hit itself breaks the truce for its 4 s: from then on)
    const c = w.ctl() as B;
    if (hits.length && w.sim.time > hits[0] + 4.1 && c?.inGlade(pl) && c.truceBroken(w.sim.time)) broken++;
  });
  return { broken, hits, tells, cuts, most, role: h.huntRole(), owed: w.ctl()?.owed ?? null };
}
const CAMP = at(0, 0, -10), s = (q: number) => q.toFixed(2);

describe('THE HUNT PAUSES FOR OTHER ENEMIES', () => {
  it('he fights a camp from the start: hunters may wake, no wave opens, no warning; without the rule they strike', () => {
    const on = fight(circle, [{ post: CAMP, alert: () => true }], 40);
    HUNT_PAUSE.on = false;
    const off = fight(circle, [{ post: CAMP, alert: () => true }], 40);
    console.log(`[pause] in a camp's fight: ${on.waves.length} waves, ${on.tells.length} warnings, ${on.woken} woken; without the rule ${off.waves.length} waves, ${off.tells.length} warnings`);
    expect([on.waves.length, on.tells.length]).toEqual([0, 0]);
    expect(on.woken).toBeGreaterThan(0);
    expect(off.tells.length).toBeGreaterThan(3);
  }, T);

  it('60 fights, the camp alerted at 60 moments: no wave opens and no warning from then on; one that had begun is cut as ever', () => {
    Object.assign(HUNT_WAVES, { wave: 1000 }); // (one endless wave: there is always one to interrupt)
    let begun = 0, late = 0, waves = 0, lost = 0;
    for (let k = 0; k < 60; k++) {
      const from = 3 + k * 0.2, r = fight(circle, [{ post: CAMP, alert: (t) => t >= from }], from + 6);
      late += r.tells.filter((e) => e.t > from + 0.04).length;
      waves += r.waves.filter((t) => t > from + 0.04).length;
      for (const e of r.tells.filter((q) => q.t <= from && q.t > from - 0.75)) (begun++, r.cuts.some((c) => c.by === e.by && c.t > e.t && c.t < e.t + 1.2) || lost++);
    }
    console.log(`[pause] 60 fights: ${late} warnings and ${waves} waves after the alarm; ${begun} warnings open at the alarm, ${lost} of them without their cut`);
    expect([late, waves, lost]).toEqual([0, 0, 0]);
    expect(begun).toBeGreaterThan(5);
  }, T);

  it('the last of them falls: the first wave no sooner than 8 s later, and then it does come', () => {
    const r = fight(circle, [{ post: CAMP, alert: () => true, dies: 15 }, { post: at(3, 0, -12), alert: () => true, dies: 20 }], 45);
    console.log(`[pause] the last falls at 20 s: waves at ${r.waves.map(s).join(' ')}, first warning ${s(r.tells[0]?.t ?? NaN)} s`);
    expect(r.waves[0]).toBeGreaterThanOrEqual(28 - 1e-6);
    expect(r.tells[0].t).toBeGreaterThanOrEqual(28 - 1e-6);
    expect(r.waves[0]).toBeLessThanOrEqual(28.1);
    expect(r.tells[0].t).toBeLessThanOrEqual(33);
  }, T);

  it('he draws one of them 40 m into the bamboo: 8 s after he passes 30 m from its post the hunt is on again, never more than five on him', () => {
    const post = at(0, 0, -70), out = (t: number): Where => (t < 10 ? { pos: at(0, 0, -70 + t * 4), vel: at(0, 0, 4) } : { pos: at(Math.sin((t - 10) * 0.7) * 6, 0, -30 + (1 - Math.cos((t - 10) * 0.7)) * 6 + 6), vel: at(Math.cos((t - 10) * 0.7) * 4.2, 0, Math.sin((t - 10) * 0.7) * 4.2) });
    const r = fight(out, [{ post, alert: () => true }], 40);
    console.log(`[pause] past 30 m at 7.5 s: waves at ${r.waves.map(s).join(' ')}, first warning ${s(r.tells[0]?.t ?? NaN)} s, at most ${r.most} on him`);
    expect(r.waves[0]).toBeGreaterThanOrEqual(15.5 - 0.05);
    expect(r.waves[0]).toBeLessThanOrEqual(15.7);
    expect(r.tells[0].t).toBeLessThanOrEqual(21);
    expect(r.most).toBeLessThanOrEqual(5);
  }, T);

  // (the reviewer: the hunt's end put its phase back and lost the rest of the 8 s)
  it('he leaves the hunt from a camp\'s fight and is back before the 8 s are over, far from the camp: they still count', () => {
    // (the camp at the west edge; out over it for 3.2 s, which ends the hunt; in again 34 m along the edge)
    const post = at(-80, 0, -20);
    const plan = (t: number): Where => {
      if (t < 6) return { pos: at(-80 + Math.sin(t * 2) * 2, 0, -16), vel: at(Math.cos(t * 2) * 4, 0, 0) };
      if (t < 7.4) return { pos: at(-80 - (t - 6) * 10, 0, -16), vel: at(-10, 0, 0) };
      if (t < 11) return { pos: at(-94, 0, Math.min(16, -16 + (t - 7.4) * 10)), vel: at(0, 0, 10) };
      if (t < 13.4) return { pos: at(-94 + (t - 11) * 10, 0, 16), vel: at(10, 0, 0) };
      const u = (t - 13.4) * 0.7;
      return { pos: at(-70 + Math.sin(u) * 6, 0, 22 - Math.cos(u) * 6), vel: at(Math.cos(u) * 4.2, 0, Math.sin(u) * 4.2) };
    };
    // (the last step he fights near the post: when he is 30 m from it, on his way along the edge)
    let left = 0;
    for (let t = 6; t < 12; t += 1 / 60) if (Math.hypot(plan(t).pos.x - post.x, plan(t).pos.z - post.z) <= HUNT_PAUSE.near) left = t;
    const r = fight(plan, [{ post, alert: () => true }], 40);
    console.log(`[pause] out of the hunt and back: past 30 m at ${s(left)} s, ended ${r.ends.map(s).join(' ')}, waves at ${r.waves.map(s).join(' ')}, first warning ${s(r.tells[0]?.t ?? NaN)} s`);
    expect(r.ends.length).toBeGreaterThan(0);
    expect(r.ends[0]).toBeLessThan(left + 8);
    expect(r.tells.length).toBeGreaterThan(0);
    expect(r.tells[0].t).toBeGreaterThanOrEqual(left + 8 - 0.05);
    expect(r.waves[0]).toBeGreaterThanOrEqual(left + 8 - 0.05);
  }, T);

  for (const activation of [false, true])
    it(`the reviewer's case, step for step (activation ${activation ? 'on' : 'off'}): the hunt ends at the rim, he is back 32 m from the post at once: no wave before the pause's own end`, () => {
      const start = at(0, 0, -66), out = at(0, 0, -99), back = at(0, 0, -34);
      const f = huntField({ spacing: 0, nest: false, pair: false, glade: false, lone: [start, back] }) as B;
      f.level.spawns.enemies.push({ id: 9500, kind: 'ninja', pos: { ...start }, yaw: 0, groupId: 9000 });
      const pl = new Puppet(start);
      pl.hpNow = 9999;
      const w = huntWorld(f.level, pl, { activation, skip: new Set([9500]) }), a = new Puppet({ ...start }) as B;
      Object.assign(a, { id: 9500, kind: 'enemy', faction: 'enemy', awareness: () => 'alert' });
      w.sim.add(a);
      const tick = (q: Vec3, n: number, each?: () => void) => {
        for (let i = 0; i < n; i++) (Object.assign(pl.pos, q), Object.assign(pl.vel, at(0, 0, 0)), w.step(), each?.());
      };
      const c = () => w.ctl() as B;
      tick(start, 5);
      expect([c().active, c().phase, c().stats.waves]).toEqual([true, 'lull', 0]);
      const until = c().pauseUntil as number;
      tick(out, 70);
      expect([c().active, c().pauseUntil]).toEqual([false, until]);
      let first = Infinity;
      tick(back, 520, () => void (c().stats.waves && first === Infinity && (first = w.sim.time)));
      console.log(`[pause] the rim and back, activation ${activation}: the pause ends at step ${Math.round(until * 60)}, the first wave opens at ${Math.round(first * 60)}`);
      expect(first).toBeGreaterThanOrEqual(until - 1e-6);
      expect(first).toBeLessThanOrEqual(until + 0.1);
    }, T);

  it('one that has only vanished for a moment, alive and alert, still counts', () => {
    const r = fight(circle, [{ post: CAMP, alert: () => true, gone: (t) => t > 5 }], 30);
    expect([r.waves.length, r.tells.length]).toEqual([0, 0]);
  }, T);

  it('others still on him count: three of them leave room for two hunters, five for none', () => {
    const far = (n: number): Other[] => Array.from({ length: n }, (_, i) => ({ post: at(-40 + i * 3, 0, 60), alert: () => true }));
    const none = fight(circle, [], 40), three = fight(circle, far(3), 40), five = fight(circle, far(5), 40);
    console.log(`[pause] on him at once: none posted ${none.most}, three ${three.most}, five ${five.most}; warnings ${none.tells.length}, ${three.tells.length}, ${five.tells.length}`);
    expect(three.tells.length).toBeGreaterThan(0);
    expect(three.most).toBeLessThanOrEqual(5);
    expect([five.tells.length, five.waves.length]).toEqual([0, 0]);
    // (one of the five falls at 20 s: room for one hunter, and it comes)
    const four = fight(circle, far(5).map((o, i) => (i ? o : { ...o, dies: 20 })), 45);
    console.log(`[pause] one of five falls at 20 s: waves at ${four.waves.map(s).join(' ')}, ${four.tells.length} warnings, at most ${four.most} on him from then`);
    expect(four.waves[0]).toBeGreaterThanOrEqual(20);
    expect(four.tells.length).toBeGreaterThan(0);
    expect(four.most).toBeLessThanOrEqual(5);
  }, T);

  for (const activation of [false, true])
    describe(`a sleeper he hits while five are on him (activation ${activation ? 'on' : 'off'})`, () => {
      it('the reviewer\u2019s case, a real shuriken or Ink Fire from 10 m: never six on him, no second hit; its warned strike within 3 s of one falling', () => {
        for (const kind of ['throw', 'ability2'] as const) {
          const k = camp(5, 8), w = huntWorldReal(k.f.level, at(0, 0, -10), 0, { activation, skip: k.skip }) as B, p = w.player, gs = k.guards(w), h = w.hunters[0];
          Object.assign(p.health, { hp: 500, max: 999 });
          if (kind === 'ability2') p.combat.grantAbility('fire');
          const drops: number[] = [], tells: number[] = [], cuts: number[] = [];
          w.sim.events.on('enemyTelegraph', (e: B) => e.enemyId === h.id && tells.push(w.sim.time));
          w.sim.events.on('swipe', (e: B) => e.ownerId === h.id && cuts.push(w.sim.time));
          let most = 0, hp = h.hp();
          for (let i = 0; i < 13 * 60; i++) {
            const press = i === 12 || (i > 12 && i < 7 * 60 && i % 30 === 12);
            const q = scriptedInput([], press ? [kind] : [], [], 0) as B;
            Object.assign(q, { cameraPos: at(p.pos.x, p.pos.y + 1.02, p.pos.z), aimDir: at(0, 0, 1) });
            w.step(q);
            if (h.hp() < hp) drops.push(w.sim.time);
            hp = h.hp();
            most = Math.max(most, k.onHim(w, gs));
          }
          console.log(`[pause] ${kind} at a sleeper, five on him, activation ${activation}: hurt at ${drops.map(s).join(' ')}, at most ${most} on him; one falls at 8 s: warned ${tells.map(s).join(' ')}, cut ${cuts.map(s).join(' ')}`);
          expect(drops.length).toBe(1);
          expect(most).toBe(5);
          expect(tells[0]).toBeGreaterThanOrEqual(8);
          expect(tells[0]).toBeLessThanOrEqual(11);
          expect(cuts[0] - tells[0]).toBeGreaterThanOrEqual(0.79);
        }
      }, T);

      it('struck again on every step: only the hit that woke it lands', () => {
        const r = struck(5, 8, 13, activation, undefined, undefined, 7.9);
        expect([r.hits.length, r.most]).toEqual([1, 5]);
        expect(r.tells[0]).toBeGreaterThanOrEqual(8);
        expect(r.tells[0]).toBeLessThanOrEqual(11);
      }, T);

      it('70 s of it: the debt neither lapses nor lets him strike it; the first of the five falls, and it is paid', () => {
        const r = struck(5, 70, 75, activation, undefined, undefined, 69.9);
        expect([r.hits.length, r.most, r.tells.filter((x) => x < 70).length]).toEqual([1, 5, 0]);
        expect(r.tells[0]).toBeLessThanOrEqual(73);
      }, T);

      it('the fifth joins in as its warning is open: that warning runs its course, and nothing opens after it', () => {
        const k = camp(5, Infinity), pl = new Puppet(at(0, 0, -10)) as B;
        Object.assign(pl, { hpNow: 9999, plan: () => ({ pos: at(0, 0, -10) }) });
        const w = huntWorld(k.f.level, pl, { activation, skip: k.skip }) as B, gs = k.guards(w), h = w.hunters[0], up = pl.update.bind(pl);
        let told = Infinity, cut = Infinity, after = 0, fifth = false, most = 0, hurtInRecovery = 0;
        gs[4].awareness = () => (fifth ? 'alert' : 'unaware');
        const strike = (c: B) => deliverHit(c, h, makeHit(pl, h, { kind: 'shuriken' as never, damage: 1, knockback: 0 }));
        pl.update = (c: B) => {
          up(c);
          fifth ||= c.time > told + 0.2;
          if (c.time >= 0.2 - 1e-6 && c.time < 0.215) strike(c);
          // (after its cut it stands there and can be struck, demoted or not)
          if (c.time > cut + 0.2 && c.time < cut + 0.3) hurtInRecovery += Number(strike(c).applied);
        };
        w.sim.events.on('enemyTelegraph', () => (told === Infinity ? (told = w.sim.time) : after++));
        w.sim.events.on('swipe', (e: B) => e.ownerId === h.id && cut === Infinity && (cut = w.sim.time));
        w.run(20, undefined, () => void (most = Math.max(most, gs.filter((g: B) => g.awareness() === 'alert').length + Number(h.huntRole() === 'striker'))));
        expect(most).toBe(5);
        expect(hurtInRecovery).toBeGreaterThan(0);
        expect(told).toBeLessThan(4);
        expect(cut - told).toBeGreaterThanOrEqual(0.79);
        expect(cut - told).toBeLessThan(1.2);
        expect([after, h.huntRole()]).toEqual([0, 'shadow']);
      }, T);

      it('with four on him it answers at once', () => {
        const r = struck(4, Infinity, 6, activation, undefined, undefined, 0.215);
        console.log(`[pause] four on him, activation ${activation}: struck at ${r.hits.map(s).join(' ')}, warned ${r.tells.map(s).join(' ')}, at most ${r.most} on him`);
        expect(r.tells[0]).toBeLessThanOrEqual(3.2);
        expect(r.cuts.length).toBeGreaterThan(0);
        expect(r.most).toBeLessThanOrEqual(5);
      }, T);

      it('he takes the debt into the glade, five on him: 60 s there, one of them falls meanwhile: no warning, the truce whole; out again with four, it is paid', () => {
        // (past the sleeper at 5 m/s into the glade, there from 6 s to 66 s; one of the five falls at 40 s; out again by 71 s)
        const z = (t: number) => (t < 1 ? 20 : t < 6 ? 20 + (t - 1) * 5 : t < 66 ? 45 : Math.max(20, 45 - (t - 66) * 5));
        const plan = (t: number): Where => ({ pos: at(4, 0, z(t)), vel: at(0, 0, (t >= 1 && t < 6) ? 5 : t >= 66 && t < 71 ? -5 : 0) });
        const r = struck(5, 40, 76, activation, plan, at(0, 0, 29), 0.215, true);
        console.log(`[pause] the debt and the glade, activation ${activation}: struck at ${r.hits.map(s).join(' ')}, truce broken there on ${r.broken} steps, warned ${r.tells.map(s).join(' ')}, cut ${r.cuts.map(s).join(' ')}`);
        expect([r.hits.length, r.broken, r.most]).toEqual([1, 0, 5]);
        expect(r.tells[0]).toBeGreaterThanOrEqual(66 + Math.sqrt(8 * 8 - 4 * 4) / 5 - 1e-6); // (he crosses the glade's edge, 8 m, on his line at x 4)
        expect(r.tells[0]).toBeLessThan(72);
        expect(r.cuts[0] - r.tells[0]).toBeGreaterThanOrEqual(0.79);
      }, T);

      it('the reviewer\u2019s case: they are posted far off (no 8 s), he steps into the glade at once, one falls at 1.1 s while his own hit still holds the truce open: not collected there', () => {
        const z = (t: number) => (t < 0.3 ? 36.5 : t < 1 ? 36.5 + (t - 0.3) * 5 : t < 20 ? 40 : Math.max(30, 40 - (t - 20) * 5));
        const r = struck(5, 1.1, 30, activation, (t) => ({ pos: at(4, 0, z(t)), vel: at(0, 0, 0) }), at(0, 0, 29), 0.215, true, 45);
        console.log(`[pause] far posts, into the glade at once, activation ${activation}: struck at ${r.hits.map(s).join(' ')}, warned ${r.tells.map(s).join(' ')}`);
        expect([r.hits.length, r.broken]).toEqual([1, 0]);
        expect(r.tells[0]).toBeGreaterThanOrEqual(20 + (40 - (45 - Math.sqrt(48))) / 5 - 1e-6);
        expect(r.tells[0]).toBeLessThan(24);
      }, T);

      it('from outside the bounds, five on him: his hit does not land, nobody wakes; with four it does, and it answers him', () => {
        const from = (n: number) => struck(n, Infinity, 6, activation, () => ({ pos: at(0, 0, -96) }), at(0, 0, -88), 0.215);
        const five = from(5), four = from(4);
        expect([five.hits.length, five.tells.length, five.role]).toEqual([0, 0, 'asleep']);
        expect(four.hits.length).toBe(1);
        expect(four.tells.length).toBeGreaterThan(0);
      }, T);

      it('the debt lapses as he leaves the bounds: it goes home and never strikes, also once there is room', () => {
        const out = (t: number): Where => ({ pos: at(0, 0, -89 - Math.min(5, Math.max(0, t - 1) * 5)), vel: at(0, 0, t > 1 && t < 2 ? -5 : 0) });
        const r = struck(5, 6, 14, activation, out, at(0, 0, -80), 0.215);
        expect(r.hits.length).toBe(1);
        expect([r.tells.length, r.role, r.owed]).toEqual([0, 'asleep', null]);
      }, T);
    });

  it('back from a death: 20 of 20 with no warning for 8 s, sleepers in reach and one of them struck; without the rule some; the same up to the death', () => {
    const back = (k: number, resume: number) => {
      HUNT_PAUSE.resume = resume;
      const f = huntField({ spacing: 9, glade: false }) as B, pl = new Puppet(circle(0).pos) as B, dies = 6 + k * 0.35, up = dies + 1.2;
      Object.assign(pl, { hpNow: 9999, plan: circle });
      const w = huntWorld(f.level, pl, { activation: k % 2 === 0 }) as B, tells: number[] = [], before: string[] = [], step = pl.update.bind(pl);
      let state = 0, struckOne: B = null, hits = 0;
      pl.update = (c: B) => {
        step(c);
        if (state === 0 && c.time >= dies) (state = 1, (pl.hpNow = 0), c.events.emit('playerDied', { pos: { ...pl.pos } }));
        else if (state === 1 && c.time >= up) (state = 2, (pl.hpNow = 9999), c.events.emit('playerRespawn', { pos: { ...pl.pos } }));
        else if (state === 2 && k % 3 === 0 && c.time > up + 2 && c.time < up + 7) {
          // (every third time he strikes the nearest sleeper, again and again)
          const h = w.hunters.filter((q: B) => q.huntLiving() && (q === struckOne || (!struckOne && q.huntRole() === 'asleep'))).sort((a: B, b: B) => Math.hypot(a.pos.x - pl.pos.x, a.pos.z - pl.pos.z) - Math.hypot(b.pos.x - pl.pos.x, b.pos.z - pl.pos.z))[0];
          if (!h) return;
          const hp = h.hp();
          deliverHit(c, h, makeHit(pl, h, { kind: 'shuriken' as never, damage: 1, knockback: 0 }));
          if (h.hp() < hp) (hits++, (struckOne = h));
        }
      };
      w.sim.events.on('enemyTelegraph', () => tells.push(w.sim.time));
      w.run(up + 16, undefined, () => void (w.sim.time < dies && before.push(traceOf(w.hunters))));
      return { early: tells.filter((t) => t > up && t < up + 8 - 0.02).length, later: tells.filter((t) => t >= up + 8 - 0.02).length, hits, before: before.join('\n') };
    };
    let early = 0, came = 0, twice = 0, without = 0, same = 0;
    for (let k = 0; k < 20; k++) {
      const on = back(k, 8), off = back(k, 0);
      early += on.early;
      came += Number(on.later > 0);
      twice += Number(on.hits > 1);
      without += off.early;
      same += Number(on.before === off.before && on.before.length > 0);
    }
    console.log(`[pause] back from a death, 20 times: ${early} warnings within 8 s, the hunt on again after it in ${came}, struck twice in its wait ${twice}; without the rule ${without} warnings; the same before the death in ${same}`);
    expect([early, twice, same]).toEqual([0, 0, 20]);
    expect(came).toBeGreaterThan(15);
    expect(without).toBeGreaterThan(5);
  }, T);

  it('a loaded save: 20 of 20 with no warning until 8 s after he has stepped out of the ink, running through sleepers; without the rule some', () => {
    const IN = 0.9;
    const load = (k: number, resume: number) => {
      HUNT_PAUSE.resume = resume;
      const f = huntField({ spacing: 9, glade: false }) as B, yaw = (k * Math.PI) / 10, from = at(0, 0, -20);
      const w = huntWorldReal(f.level, from, yaw, { activation: k % 2 === 0 }) as B, p = w.player, tells: number[] = [];
      Object.assign(p.health, { hp: 500, max: 999 });
      p.bindEvents(w.sim.events);
      // (what the game does as a saved run is continued)
      w.sim.events.emit('playerSpawn', { pos: { ...p.pos }, yaw, reason: 'start', duration: IN });
      w.sim.events.on('enemyTelegraph', () => tells.push(w.sim.time));
      for (let i = 0; i < 16 * 60; i++) {
        const q = scriptedInput(['forward'], [], [], yaw + i * 0.012) as B;
        q.cameraPos = at(p.pos.x - Math.sin(q.cameraYaw) * 6, p.pos.y + 2.6, p.pos.z - Math.cos(q.cameraYaw) * 6);
        w.step(q);
      }
      return { early: tells.filter((x) => x < IN + 8 - 0.02).length, later: tells.filter((x) => x >= IN + 8 - 0.02).length };
    };
    let early = 0, came = 0, without = 0;
    for (let k = 0; k < 20; k++) {
      const on = load(k, 8);
      early += on.early;
      came += Number(on.later > 0);
      without += load(k, 0).early;
    }
    console.log(`[pause] a loaded save, 20 times: ${early} warnings within 8 s of his first step, the hunt on after it in ${came}; without the rule ${without}`);
    expect(early).toBe(0);
    expect(came).toBeGreaterThan(15);
    expect(without).toBeGreaterThan(5);
  }, T);

  it('no pause: one that is unaware, one posted outside the bounds, one that holds its post 35 m off and sees him', () => {
    const none = fight(circle, [], 30).tells;
    expect(none.length).toBeGreaterThan(0);
    expect(fight(circle, [{ post: CAMP, alert: () => false }], 30).tells).toEqual(none);
    expect(fight(circle, [{ post: at(95, 0, -10), alert: () => true }], 30).tells).toEqual(none);
    expect(fight(circle, [{ post: at(0, 0, 31.1), alert: () => true }], 30).tells.length).toBeGreaterThan(0);
  }, T);
});
