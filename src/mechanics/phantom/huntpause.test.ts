// THE HUNT PAUSES FOR OTHER ENEMIES (HUNT_PAUSE; the Mechanics Lead, 2026-12-22): a camp's reds, a lone blue or ronin posted in the bamboo.
// While he fights one of them near its post no wave of white hunters opens; afterwards they come back, never more than five on him in all.
import { afterEach, describe, expect, it } from 'vitest';
import type { Vec3 } from '../../core/math';
import { HUNT_PAUSE, HUNT_WAVES } from './hunt';
import { at, huntField, huntWorld, Puppet } from './huntkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const P0 = { ...HUNT_PAUSE }, W0 = { ...HUNT_WAVES }, T = 600_000;
afterEach(() => (Object.assign(HUNT_PAUSE, P0), void Object.assign(HUNT_WAVES, W0)));
type Where = { pos: Vec3; vel?: Vec3 };
type Other = { post: Vec3; alert: (t: number) => boolean; dies?: number };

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
    a.alive = () => w.sim.time < (o.dies ?? Infinity);
    a.awareness = () => (o.alert(w.sim.time) ? 'alert' : 'unaware');
    w.sim.add(a);
  });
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
  return { tells, cuts, waves, most, woken: w.ctl()?.stats.wakes ?? 0 };
}
/** in along the trail, then circling (0, −10) at 4.2 m/s */
const circle = (t: number): Where => {
  if (t < 2) return { pos: at(0, 0, -30 + t * 10), vel: at(0, 0, 10) };
  const u = (t - 2) * 0.7;
  return { pos: at(Math.sin(u) * 6, 0, -10 + Math.cos(u) * 6), vel: at(Math.cos(u) * 4.2, 0, -Math.sin(u) * 4.2) };
};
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

  it('no pause: one that is unaware, one posted outside the bounds, one that holds its post 35 m off and sees him', () => {
    const none = fight(circle, [], 30).tells;
    expect(none.length).toBeGreaterThan(0);
    expect(fight(circle, [{ post: CAMP, alert: () => false }], 30).tells).toEqual(none);
    expect(fight(circle, [{ post: at(95, 0, -10), alert: () => true }], 30).tells).toEqual(none);
    expect(fight(circle, [{ post: at(0, 0, 31.1), alert: () => true }], 30).tells.length).toBeGreaterThan(0);
  }, T);
});
