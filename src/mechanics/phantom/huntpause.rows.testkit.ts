// THE HUNT PAUSES FOR OTHER ENEMIES: the helpers and the rows of huntpause.test.ts (the full form) and huntpause*.fast.test.ts (the
// short one), as functions that take the numbers. Test-only; nothing runs on import. A file that uses a row puts the settings back
// after each (`afterEach(putBack)`).
import { expect } from 'vitest';
import { scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { HUNT_PAUSE, HUNT_WAVES } from './hunt';
import { at, huntField, huntWorld, huntWorldReal, Puppet, traceOf } from './huntkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const P0 = { ...HUNT_PAUSE }, W0 = { ...HUNT_WAVES };
export const putBack = (): void => (Object.assign(HUNT_PAUSE, P0), void Object.assign(HUNT_WAVES, W0));
type Where = { pos: Vec3; vel?: Vec3 };
type Other = { post: Vec3; alert: (t: number) => boolean; dies?: number; gone?: (t: number) => boolean };

/** the 9 m field, the player on `plan`, `others` standing at their posts; every warning, cut, wave and count of strikers */
function fight(plan: (t: number) => Where, others: Other[], seconds: number, activation: boolean) {
  const f = huntField({ spacing: 9, glade: false }) as B, ids = others.map((_, i) => 9500 + i);
  others.forEach((o, i) => f.level.spawns.enemies.push({ id: ids[i], kind: 'ninja', pos: { ...o.post }, yaw: 0, groupId: 9000 + i }));
  const pl = new Puppet(plan(0).pos);
  pl.hpNow = 9999;
  pl.plan = plan;
  const w = huntWorld(f.level, pl, { activation, skip: new Set(ids) });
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

// ---- THE CAMP'S FIGHT, THE PAUSE'S END
/** a camp's fight from the start for `seconds`, with the rule and without it: more than `bar` warnings without */
export function campFromTheStart(o: { activation: boolean; seconds: number; bar: number }): void {
  const on = fight(circle, [{ post: CAMP, alert: () => true }], o.seconds, o.activation);
  HUNT_PAUSE.on = false;
  const off = fight(circle, [{ post: CAMP, alert: () => true }], o.seconds, o.activation);
  console.log(`[pause] in a camp's fight: ${on.waves.length} waves, ${on.tells.length} warnings, ${on.woken} woken; without the rule ${off.waves.length} waves, ${off.tells.length} warnings`);
  expect([on.waves.length, on.tells.length]).toEqual([0, 0]);
  expect(on.woken).toBeGreaterThan(0);
  expect(off.tells.length).toBeGreaterThan(o.bar);
}
/** one fight per moment of `moments`, the camp alerted at it, run for `tail` s more; more than `bar` warnings open at an alarm.
 *  `which`: also log the moments that had one open */
export function alarms(o: { activation: (k: number) => boolean; moments: readonly number[]; tail: number; bar: number; which?: boolean }): void {
  Object.assign(HUNT_WAVES, { wave: 1000 }); // (one endless wave: there is always one to interrupt)
  let begun = 0, late = 0, waves = 0, lost = 0;
  const open: number[] = [];
  o.moments.forEach((from, k) => {
    const r = fight(circle, [{ post: CAMP, alert: (t) => t >= from }], from + o.tail, o.activation(k));
    late += r.tells.filter((e) => e.t > from + 0.04).length;
    waves += r.waves.filter((t) => t > from + 0.04).length;
    const now = r.tells.filter((q) => q.t <= from && q.t > from - 0.75);
    if (now.length) open.push(from);
    for (const e of now) (begun++, r.cuts.some((c) => c.by === e.by && c.t > e.t && c.t < e.t + 1.2) || lost++);
  });
  if (o.which) console.log(`[pause] a warning open at the alarm at: ${open.map(s).join(' ') || 'none'} (of ${o.moments.map(s).join(' ')})`);
  console.log(`[pause] ${o.moments.length} fights: ${late} warnings and ${waves} waves after the alarm; ${begun} warnings open at the alarm, ${lost} of them without their cut`);
  expect([late, waves, lost]).toEqual([0, 0, 0]);
  expect(begun).toBeGreaterThan(o.bar);
}
/** two of them, falling at `dies` (the later one last) */
export function lastFalls(o: { activation: boolean; dies: readonly [number, number]; seconds: number }): void {
  const [first, last] = o.dies, open = last + 8;
  const r = fight(circle, [{ post: CAMP, alert: () => true, dies: first }, { post: at(3, 0, -12), alert: () => true, dies: last }], o.seconds, o.activation);
  console.log(`[pause] the last falls at ${last} s: waves at ${r.waves.map(s).join(' ')}, first warning ${s(r.tells[0]?.t ?? NaN)} s`);
  expect(r.waves[0]).toBeGreaterThanOrEqual(open - 1e-6);
  expect(r.tells[0].t).toBeGreaterThanOrEqual(open - 1e-6);
  expect(r.waves[0]).toBeLessThanOrEqual(open + 0.1);
  expect(r.tells[0].t).toBeLessThanOrEqual(open + 5);
}
/** he walks 40 m away from the post at 4 m/s, then circles there; `ahead`: the run begins that many seconds into it (≤ 7) */
export function drawnAway(o: { activation: boolean; ahead: number; seconds: number }): void {
  const post = at(0, 0, -70), past = 7.5 - o.ahead;
  const out = (t: number): Where => (t < 10 ? { pos: at(0, 0, -70 + t * 4), vel: at(0, 0, 4) } : { pos: at(Math.sin((t - 10) * 0.7) * 6, 0, -30 + (1 - Math.cos((t - 10) * 0.7)) * 6 + 6), vel: at(Math.cos((t - 10) * 0.7) * 4.2, 0, Math.sin((t - 10) * 0.7) * 4.2) });
  const r = fight((t) => out(t + o.ahead), [{ post, alert: () => true }], o.seconds, o.activation);
  console.log(`[pause] past 30 m at ${past} s: waves at ${r.waves.map(s).join(' ')}, first warning ${s(r.tells[0]?.t ?? NaN)} s, at most ${r.most} on him`);
  expect(r.waves[0]).toBeGreaterThanOrEqual(past + 8 - 0.05);
  expect(r.waves[0]).toBeLessThanOrEqual(past + 8 + 0.2);
  expect(r.tells[0].t).toBeLessThanOrEqual(past + 13.5);
  expect(r.most).toBeLessThanOrEqual(5);
}
/** (the reviewer: the hunt's end put its phase back and lost the rest of the 8 s) out of the bounds and in again, far from the camp */
export function outAndBack(o: { activation: boolean; seconds: number }): void {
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
  const r = fight(plan, [{ post, alert: () => true }], o.seconds, o.activation);
  console.log(`[pause] out of the hunt and back: past 30 m at ${s(left)} s, ended ${r.ends.map(s).join(' ')}, waves at ${r.waves.map(s).join(' ')}, first warning ${s(r.tells[0]?.t ?? NaN)} s`);
  expect(r.ends.length).toBeGreaterThan(0);
  expect(r.ends[0]).toBeLessThan(left + 8);
  expect(r.tells.length).toBeGreaterThan(0);
  expect(r.tells[0].t).toBeGreaterThanOrEqual(left + 8 - 0.05);
  expect(r.waves[0]).toBeGreaterThanOrEqual(left + 8 - 0.05);
}
/** the reviewer's case step for step: 5 steps at the post, 70 beyond the rim, `back` steps 32 m from the post (the pause ends at about step 485) */
export function rimAndBack(activation: boolean, o: { back: number }): void {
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
  tick(back, o.back, () => void (c().stats.waves && first === Infinity && (first = w.sim.time)));
  console.log(`[pause] the rim and back, activation ${activation}: the pause ends at step ${Math.round(until * 60)}, the first wave opens at ${Math.round(first * 60)}`);
  expect(first).toBeGreaterThanOrEqual(until - 1e-6);
  expect(first).toBeLessThanOrEqual(until + 0.1);
}
/** he vanishes at `gone` s and stays so, alive and alert */
export function onlyVanished(o: { activation: boolean; gone: number; seconds: number }): void {
  const r = fight(circle, [{ post: CAMP, alert: () => true, gone: (t) => t > o.gone }], o.seconds, o.activation);
  expect([r.waves.length, r.tells.length]).toEqual([0, 0]);
}
/** alert ones far from him: none (only logged; null: not run), three, five; then one of five falls at `falls` s. Seconds of each run */
export function othersCount(o: { activation: boolean; none: number | null; three: number; five: number; falls: number; four: number }): void {
  const far = (n: number): Other[] => Array.from({ length: n }, (_, i) => ({ post: at(-40 + i * 3, 0, 60), alert: () => true }));
  const none = o.none === null ? null : fight(circle, [], o.none, o.activation), three = fight(circle, far(3), o.three, o.activation), five = fight(circle, far(5), o.five, o.activation);
  console.log(`[pause] on him at once: none posted ${none?.most ?? 'not run'}, three ${three.most}, five ${five.most}; warnings ${none?.tells.length ?? 'not run'}, ${three.tells.length}, ${five.tells.length}`);
  expect(three.tells.length).toBeGreaterThan(0);
  expect(three.most).toBeLessThanOrEqual(5);
  expect([five.tells.length, five.waves.length]).toEqual([0, 0]);
  // (one of the five falls: room for one hunter, and it comes)
  const four = fight(circle, far(5).map((q, i) => (i ? q : { ...q, dies: o.falls })), o.four, o.activation);
  console.log(`[pause] one of five falls at ${o.falls} s: waves at ${four.waves.map(s).join(' ')}, ${four.tells.length} warnings, at most ${four.most} on him from then`);
  expect(four.waves[0]).toBeGreaterThanOrEqual(o.falls);
  expect(four.tells.length).toBeGreaterThan(0);
  expect(four.most).toBeLessThanOrEqual(5);
}
/** four runs of `seconds`: nobody posted; one unaware; one outside the bounds; one 35 m off */
export function noPause(o: { activation: boolean; seconds: number }): void {
  const go = (others: Other[]) => fight(circle, others, o.seconds, o.activation).tells;
  const none = go([]);
  expect(none.length).toBeGreaterThan(0);
  expect(go([{ post: CAMP, alert: () => false }])).toEqual(none);
  expect(go([{ post: at(95, 0, -10), alert: () => true }])).toEqual(none);
  expect(go([{ post: at(0, 0, 31.1), alert: () => true }]).length).toBeGreaterThan(0);
}

// ---- A SLEEPER HE HITS WHILE FIVE ARE ON HIM (`falls`: when the first of the five does)
/** a real throw from 10 m, again every 0.5 s until 1 s before `falls`; one run of `seconds` per kind */
export function realHit(activation: boolean, o: { kinds: readonly ('throw' | 'ability2')[]; falls: number; seconds: number }): void {
  for (const kind of o.kinds) {
    const k = camp(5, o.falls), w = huntWorldReal(k.f.level, at(0, 0, -10), 0, { activation, skip: k.skip }) as B, p = w.player, gs = k.guards(w), h = w.hunters[0];
    Object.assign(p.health, { hp: 500, max: 999 });
    if (kind === 'ability2') p.combat.grantAbility('fire');
    const drops: number[] = [], tells: number[] = [], cuts: number[] = [];
    w.sim.events.on('enemyTelegraph', (e: B) => e.enemyId === h.id && tells.push(w.sim.time));
    w.sim.events.on('swipe', (e: B) => e.ownerId === h.id && cuts.push(w.sim.time));
    let most = 0, hp = h.hp();
    for (let i = 0; i < o.seconds * 60; i++) {
      const press = i === 12 || (i > 12 && i < (o.falls - 1) * 60 && i % 30 === 12);
      const q = scriptedInput([], press ? [kind] : [], [], 0) as B;
      Object.assign(q, { cameraPos: at(p.pos.x, p.pos.y + 1.02, p.pos.z), aimDir: at(0, 0, 1) });
      w.step(q);
      if (h.hp() < hp) drops.push(w.sim.time);
      hp = h.hp();
      most = Math.max(most, k.onHim(w, gs));
    }
    console.log(`[pause] ${kind} at a sleeper, five on him, activation ${activation}: hurt at ${drops.map(s).join(' ')}, at most ${most} on him; one falls at ${o.falls} s: warned ${tells.map(s).join(' ')}, cut ${cuts.map(s).join(' ')}`);
    expect(drops.length).toBe(1);
    expect(most).toBe(5);
    expect(tells[0]).toBeGreaterThanOrEqual(o.falls);
    expect(tells[0]).toBeLessThanOrEqual(o.falls + 3);
    expect(cuts[0] - tells[0]).toBeGreaterThanOrEqual(0.79);
  }
}
export function struckEveryStep(activation: boolean, o: { falls: number; seconds: number }): void {
  const r = struck(5, o.falls, o.seconds, activation, undefined, undefined, o.falls - 0.1);
  expect([r.hits.length, r.most]).toEqual([1, 5]);
  expect(r.tells[0]).toBeGreaterThanOrEqual(o.falls);
  expect(r.tells[0]).toBeLessThanOrEqual(o.falls + 3);
}
export function longDebt(activation: boolean, o: { falls: number; seconds: number }): void {
  const r = struck(5, o.falls, o.seconds, activation, undefined, undefined, o.falls - 0.1);
  expect([r.hits.length, r.most, r.tells.filter((x) => x < o.falls).length]).toEqual([1, 5, 0]);
  expect(r.tells[0]).toBeLessThanOrEqual(o.falls + 3);
}
/** the fifth is alert from 0.2 s into the warning on */
export function fifthJoins(activation: boolean, o: { seconds: number }): void {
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
  w.run(o.seconds, undefined, () => void (most = Math.max(most, gs.filter((g: B) => g.awareness() === 'alert').length + Number(h.huntRole() === 'striker'))));
  expect(most).toBe(5);
  expect(hurtInRecovery).toBeGreaterThan(0);
  expect(told).toBeLessThan(4);
  expect(cut - told).toBeGreaterThanOrEqual(0.79);
  expect(cut - told).toBeLessThan(1.2);
  expect([after, h.huntRole()]).toEqual([0, 'shadow']);
}
export function fourOnHim(activation: boolean, o: { seconds: number }): void {
  const r = struck(4, Infinity, o.seconds, activation, undefined, undefined, 0.215);
  console.log(`[pause] four on him, activation ${activation}: struck at ${r.hits.map(s).join(' ')}, warned ${r.tells.map(s).join(' ')}, at most ${r.most} on him`);
  expect(r.tells[0]).toBeLessThanOrEqual(3.2);
  expect(r.cuts.length).toBeGreaterThan(0);
  expect(r.most).toBeLessThanOrEqual(5);
}
/** past the sleeper at 5 m/s into the glade, there from 6 s to `out` s; one of the five falls at `falls` s; out again by `out` + 5 s */
export function debtInTheGlade(activation: boolean, o: { out: number; falls: number; seconds: number }): void {
  const z = (t: number) => (t < 1 ? 20 : t < 6 ? 20 + (t - 1) * 5 : t < o.out ? 45 : Math.max(20, 45 - (t - o.out) * 5));
  const plan = (t: number): Where => ({ pos: at(4, 0, z(t)), vel: at(0, 0, (t >= 1 && t < 6) ? 5 : t >= o.out && t < o.out + 5 ? -5 : 0) });
  const r = struck(5, o.falls, o.seconds, activation, plan, at(0, 0, 29), 0.215, true);
  console.log(`[pause] the debt and the glade, activation ${activation}: struck at ${r.hits.map(s).join(' ')}, truce broken there on ${r.broken} steps, warned ${r.tells.map(s).join(' ')}, cut ${r.cuts.map(s).join(' ')}`);
  expect([r.hits.length, r.broken, r.most]).toEqual([1, 0, 5]);
  expect(r.tells[0]).toBeGreaterThanOrEqual(o.out + Math.sqrt(8 * 8 - 4 * 4) / 5 - 1e-6); // (he crosses the glade's edge, 8 m, on his line at x 4)
  expect(r.tells[0]).toBeLessThan(o.out + 6);
  expect(r.cuts[0] - r.tells[0]).toBeGreaterThanOrEqual(0.79);
}
/** far posts, into the glade at once, out of it from `out` s on (> 4.3: his hit's own 4 s are over by then); one falls at 1.1 s */
export function farPostsGlade(activation: boolean, o: { out: number; seconds: number }): void {
  const z = (t: number) => (t < 0.3 ? 36.5 : t < 1 ? 36.5 + (t - 0.3) * 5 : t < o.out ? 40 : Math.max(30, 40 - (t - o.out) * 5));
  const r = struck(5, 1.1, o.seconds, activation, (t) => ({ pos: at(4, 0, z(t)), vel: at(0, 0, 0) }), at(0, 0, 29), 0.215, true, 45);
  console.log(`[pause] far posts, into the glade at once, activation ${activation}: struck at ${r.hits.map(s).join(' ')}, warned ${r.tells.map(s).join(' ')}`);
  expect([r.hits.length, r.broken]).toEqual([1, 0]);
  expect(r.tells[0]).toBeGreaterThanOrEqual(o.out + (40 - (45 - Math.sqrt(48))) / 5 - 1e-6);
  expect(r.tells[0]).toBeLessThan(o.out + 4);
}
/** two runs of `seconds`: five on him, four */
export function fromOutside(activation: boolean, o: { seconds: number }): void {
  const from = (n: number) => struck(n, Infinity, o.seconds, activation, () => ({ pos: at(0, 0, -96) }), at(0, 0, -88), 0.215);
  const five = from(5), four = from(4);
  expect([five.hits.length, five.tells.length, five.role]).toEqual([0, 0, 'asleep']);
  expect(four.hits.length).toBe(1);
  expect(four.tells.length).toBeGreaterThan(0);
}
/** out over the bounds between 1 and 2 s (the hunt ends about 2.2 s) */
export function debtLapses(activation: boolean, o: { falls: number; seconds: number }): void {
  const out = (t: number): Where => ({ pos: at(0, 0, -89 - Math.min(5, Math.max(0, t - 1) * 5)), vel: at(0, 0, t > 1 && t < 2 ? -5 : 0) });
  const r = struck(5, o.falls, o.seconds, activation, out, at(0, 0, -80), 0.215);
  expect(r.hits.length).toBe(1);
  expect([r.tells.length, r.role, r.owed]).toEqual([0, 'asleep', null]);
}

// ---- BACK FROM A DEATH, A LOADED SAVE
/** he dies at `dies` s; `strikes`: back again, he strikes the nearest sleeper from 2 s to 7 s after it */
export interface Death { dies: number; activation: boolean; strikes: boolean }
/** each death with the rule and without it, run for `tail` s after his return; more than `came` hunts on again, more than `without`
 *  warnings without the rule. `which`: also log the deaths that had one */
export function backFromADeath(o: { deaths: readonly Death[]; tail: { on: number; off: number }; came: number; without: number; which?: boolean }): void {
  const back = (d: Death, resume: number, tail: number) => {
    HUNT_PAUSE.resume = resume;
    const f = huntField({ spacing: 9, glade: false }) as B, pl = new Puppet(circle(0).pos) as B, dies = d.dies, up = dies + 1.2;
    Object.assign(pl, { hpNow: 9999, plan: circle });
    const w = huntWorld(f.level, pl, { activation: d.activation }) as B, tells: number[] = [], before: string[] = [], step = pl.update.bind(pl);
    let state = 0, struckOne: B = null, hits = 0;
    pl.update = (c: B) => {
      step(c);
      if (state === 0 && c.time >= dies) (state = 1, (pl.hpNow = 0), c.events.emit('playerDied', { pos: { ...pl.pos } }));
      else if (state === 1 && c.time >= up) (state = 2, (pl.hpNow = 9999), c.events.emit('playerRespawn', { pos: { ...pl.pos } }));
      else if (state === 2 && d.strikes && c.time > up + 2 && c.time < up + 7) {
        // (he strikes the nearest sleeper, again and again)
        const h = w.hunters.filter((q: B) => q.huntLiving() && (q === struckOne || (!struckOne && q.huntRole() === 'asleep'))).sort((a: B, b: B) => Math.hypot(a.pos.x - pl.pos.x, a.pos.z - pl.pos.z) - Math.hypot(b.pos.x - pl.pos.x, b.pos.z - pl.pos.z))[0];
        if (!h) return;
        const hp = h.hp();
        deliverHit(c, h, makeHit(pl, h, { kind: 'shuriken' as never, damage: 1, knockback: 0 }));
        if (h.hp() < hp) (hits++, (struckOne = h));
      }
    };
    w.sim.events.on('enemyTelegraph', () => tells.push(w.sim.time));
    w.run(up + tail, undefined, () => void (w.sim.time < dies && before.push(traceOf(w.hunters))));
    return { early: tells.filter((t) => t > up && t < up + 8 - 0.02).length, later: tells.filter((t) => t >= up + 8 - 0.02).length, hits, before: before.join('\n') };
  };
  let early = 0, came = 0, twice = 0, without = 0, same = 0;
  const each: string[] = [];
  for (const d of o.deaths) {
    const on = back(d, 8, o.tail.on), off = back(d, 0, o.tail.off);
    early += on.early;
    came += Number(on.later > 0);
    twice += Number(on.hits > 1);
    without += off.early;
    same += Number(on.before === off.before && on.before.length > 0);
    each.push(`${s(d.dies)} s: ${off.early} without the rule, ${on.later} after the 8 s, ${on.hits} hits`);
  }
  if (o.which) console.log(`[pause] each death: ${each.join(' · ')}`);
  console.log(`[pause] back from a death, ${o.deaths.length} times: ${early} warnings within 8 s, the hunt on again after it in ${came}, struck twice in its wait ${twice}; without the rule ${without} warnings; the same before the death in ${same}`);
  expect([early, twice, same]).toEqual([0, 0, o.deaths.length]);
  expect(came).toBeGreaterThan(o.came);
  expect(without).toBeGreaterThan(o.without);
}
/** he runs off at `k` × 18°, turning */
export interface Load { k: number; activation: boolean }
/** each load with the rule and without it, for `seconds`; the bars and `which` as above */
export function loadedSave(o: { loads: readonly Load[]; seconds: { on: number; off: number }; came: number; without: number; which?: boolean }): void {
  const IN = 0.9;
  const load = (l: Load, resume: number, seconds: number) => {
    HUNT_PAUSE.resume = resume;
    const f = huntField({ spacing: 9, glade: false }) as B, yaw = (l.k * Math.PI) / 10, from = at(0, 0, -20);
    const w = huntWorldReal(f.level, from, yaw, { activation: l.activation }) as B, p = w.player, tells: number[] = [];
    Object.assign(p.health, { hp: 500, max: 999 });
    p.bindEvents(w.sim.events);
    // (what the game does as a saved run is continued)
    w.sim.events.emit('playerSpawn', { pos: { ...p.pos }, yaw, reason: 'start', duration: IN });
    w.sim.events.on('enemyTelegraph', () => tells.push(w.sim.time));
    for (let i = 0; i < seconds * 60; i++) {
      const q = scriptedInput(['forward'], [], [], yaw + i * 0.012) as B;
      q.cameraPos = at(p.pos.x - Math.sin(q.cameraYaw) * 6, p.pos.y + 2.6, p.pos.z - Math.cos(q.cameraYaw) * 6);
      w.step(q);
    }
    return { early: tells.filter((x) => x < IN + 8 - 0.02).length, later: tells.filter((x) => x >= IN + 8 - 0.02).length };
  };
  let early = 0, came = 0, without = 0;
  const each: string[] = [];
  for (const l of o.loads) {
    const on = load(l, 8, o.seconds.on), off = load(l, 0, o.seconds.off);
    early += on.early;
    came += Number(on.later > 0);
    without += off.early;
    each.push(`k ${l.k}: ${off.early} without the rule, ${on.later} after the 8 s`);
  }
  if (o.which) console.log(`[pause] each load: ${each.join(' · ')}`);
  console.log(`[pause] a loaded save, ${o.loads.length} times: ${early} warnings within 8 s of his first step, the hunt on after it in ${came}; without the rule ${without}`);
  expect(early).toBe(0);
  expect(came).toBeGreaterThan(o.came);
  expect(without).toBeGreaterThan(o.without);
}
