// THE `huntTruce` CONTRACT (#474; the captain's reviewer's read, the Mechanics Lead's ruling 9ac14cd0): each clause pinned
// with the real player on the fixture field (glade (0, 45) r 8). Hits of his are delivered from inside his own update (as
// his blade's would be), through deliverHit, so each raises the real `hit` and its damage / kill.
import { describe, expect, it } from 'vitest';
import type { SimContext } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { deliverHit, makeHit } from '../shared/damage';
import { HUNT_TRUCE } from './hunt';
import { at, GLADE, huntField, huntWorldReal } from './huntkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const BACKSTOP = 120_000;
const EDGE = GLADE.pos.z + GLADE.radius;

/** a world with lone hunters at `posts`, him at `start`; `act(step, ctx)` runs inside his update each step */
function world(start: number, posts: number[], opts: { x?: number; activation?: boolean } = {}) {
  const f = huntField({ spacing: 0, nest: false, pair: false, lone: posts.map((z, i) => at((opts.x ?? 0) + i * 3, 0, z)) });
  const w = huntWorldReal(f.level, at(0, 0, start), 0, { activation: opts.activation ?? true }) as B;
  const p = w.player as B;
  p.health.hp = p.health.max = 120;
  const log: { t: number; e: string; d?: B }[] = [];
  for (const e of ['huntTruce', 'hunt', 'ambush', 'hit', 'playerDied', 'enemyTelegraph'])
    w.sim.events.on(e as never, (d: B) => log.push({ t: w.sim.time, e: e === 'huntTruce' ? `truce:${d.state}` : e === 'hunt' ? `hunt:${d.state}` : e, d }));
  let act: ((n: number, ctx: SimContext) => void) | null = null, n = 0;
  const keep = p.update.bind(p);
  p.update = (ctx: SimContext) => {
    keep(ctx);
    act?.(n, ctx);
  };
  const run = (steps: number, a: typeof act = null, input: () => B = () => scriptedInput()) => {
    act = a;
    for (let k = 0; k < steps; k++, n++) w.step(input());
    act = null;
  };
  const blow = (ctx: SimContext, h: B, damage: number, kind = 'swipe') => deliverHit(ctx, h, makeHit(p, h, { kind: kind as never, damage, knockback: 0 }));
  return { w, p, log, run, blow, h: w.hunters as B[], ctl: () => w.ctl() as B };
}
const of = <T extends { e: string }>(log: T[], e: string): T[] => log.filter((l) => l.e === e);

describe('THE huntTruce CONTRACT (#474)', () => {
  it("(1) ONE 'broken' PER QUALIFYING HIT, each with its new `until`; (3) a hit qualifies before the hunt has started; 'restored' on the first step at or past the last `until`", () => {
    const { log, run, blow, h } = world(30, [60]); // (he outside the glade, the hunter 30 m off: asleep)
    const hits: number[] = [];
    run(200, (n, ctx) => {
      if (n === 10 || n === 40) { // (the second while it stands its 0.6 s wake cue, targetable)
        blow(ctx, h[0], 6);
        hits.push(ctx.time);
      }
    });
    run(300);
    const br = of(log, 'truce:broken'), rs = of(log, 'truce:restored');
    const started = of(log, 'hunt:started')[0];
    console.log(`[truce 1] hits at ${hits.map((t) => t.toFixed(3)).join(', ')} · broken ${br.map((b) => `${b.t.toFixed(3)}→until ${b.d.until.toFixed(3)}`).join(', ')} · restored ${rs.map((r) => r.t.toFixed(3)).join(', ')} · hunt started ${started?.t.toFixed(3)}`);
    expect(br.length).toBe(2);
    br.forEach((b, i) => expect(b.d.until).toBeCloseTo(hits[i] + HUNT_TRUCE.breakFor, 6));
    expect(rs.length).toBe(1);
    expect(rs[0].t).toBeGreaterThanOrEqual(br[1].d.until - 1e-9);
    expect(rs[0].t).toBeLessThan(br[1].d.until + 1 / 60 + 1e-6);
    expect(log.indexOf(br[0])).toBeLessThan(log.indexOf(started)); // (before the hunt it starts)
    expect(log.indexOf(br[0])).toBeGreaterThan(log.findIndex((l) => l.e === 'hit')); // (after its own `hit`)
  }, BACKSTOP);

  it('(1) a hit that only WAKES breaks it after its `ambush` and the hunt\'s \'started\'', () => {
    const { log, run, blow, h } = world(30, [60]);
    run(30, (n, ctx) => n === 10 && blow(ctx, h[0], 0));
    const hit0 = of(log, 'hit')[0], br = of(log, 'truce:broken'), amb = of(log, 'ambush')[0], st = of(log, 'hunt:started')[0];
    console.log(`[truce wake] the 0-damage hit raised \`hit\`: ${!!hit0} (damage ${hit0?.d.damage}) · ambush ${amb?.t.toFixed(3)} · started ${st?.t.toFixed(3)} · broken ${br.map((b) => b.t.toFixed(3)).join(', ')} · order ${log.filter((l) => /truce|hunt:|ambush/.test(l.e)).map((l) => l.e).join(' > ')}`);
    expect(hit0?.d.damage).toBe(0);
    expect(br.length).toBe(1);
    expect(log.indexOf(br[0])).toBeGreaterThan(log.indexOf(amb));
    expect(log.indexOf(br[0])).toBeGreaterThan(log.indexOf(st));
  }, BACKSTOP);

  it('(2) AN ASSASSINATION breaks it only when it lands: the `assassinate` event alone breaks nothing; a refused one (he sheltered) breaks nothing; one that kills breaks it', () => {
    const a = world(30, [60]);
    a.run(30, (n, ctx) => n === 10 && ctx.events.emit('assassinate', { attackerId: a.p.id, targetId: a.h[0].id, pos: { ...a.h[0].pos }, yaw: 0 }));
    const b = world(GLADE.pos.z, [GLADE.pos.z + GLADE.radius + 1.5]); // (he inside the glade, the truce holding; the hunter 1.5 m beyond the rim)
    b.run(30, (n, ctx) => n === 10 && b.blow(ctx, b.h[0], 999, 'assassination'));
    const c = world(30, [60]);
    c.run(30, (n, ctx) => n === 10 && c.blow(ctx, c.h[0], 999, 'assassination'));
    console.log(`[truce assassination] event alone: broken ${of(a.log, 'truce:broken').length} · refused (sheltered): hp ${b.h[0].hp()}, broken ${of(b.log, 'truce:broken').length} · landed: killed ${!c.h[0].alive() || c.h[0].isDead?.()}, broken ${of(c.log, 'truce:broken').length}`);
    expect(of(a.log, 'truce:broken').length).toBe(0);
    expect(of(b.log, 'truce:broken').length).toBe(0);
    expect(b.h[0].hp()).toBe(36);
    expect(of(c.log, 'truce:broken').length).toBe(1);
  }, BACKSTOP);

  it('(3) notice and touch wakes do NOT break it', () => {
    const { log, run, h } = world(40, [58]); // (he walks north from z 40 out of the glade, straight at a sleeper 5 m beyond the rim)
    run(240, null, () => scriptedInput(['forward'], [], [], 0));
    console.log(`[truce notice] ambush ${of(log, 'ambush').length} · hunt started ${of(log, 'hunt:started').length} · broken ${of(log, 'truce:broken').length} · hunter role ${h[0].huntRole()}`);
    expect(of(log, 'ambush').length).toBeGreaterThan(0);
    expect(of(log, 'truce:broken').length).toBe(0);
  }, BACKSTOP);

  it("(3) the hunt's END and his death clear a broken truce WITHOUT 'restored'", () => {
    const left = world(30, [60]);
    left.run(20, (n, ctx) => n === 10 && left.blow(ctx, left.h[0], 6));
    left.p.pos.z = 120; // (out of the bounds, ±90: the hunt ends LEFT after its 1 s)
    left.run(420);
    const died = world(30, [60]);
    died.run(20, (n, ctx) => n === 10 && died.blow(ctx, died.h[0], 6));
    died.run(5, (n, ctx) => n === 22 && deliverHit(ctx, died.p, makeHit(died.h[0], died.p, { kind: 'enemySlash', damage: 999, knockback: 0 })));
    died.run(400);
    console.log(`[truce clear] LEFT: ended ${of(left.log, 'hunt:ended').map((e) => `${e.d.reason}@${e.t.toFixed(2)}`).join(',')}, broken ${of(left.log, 'truce:broken').length}, restored ${of(left.log, 'truce:restored').length} · DIED: playerDied ${of(died.log, 'playerDied').length}, broken ${of(died.log, 'truce:broken').length}, restored ${of(died.log, 'truce:restored').length}`);
    expect(of(left.log, 'hunt:ended').length).toBe(1);
    expect(of(left.log, 'truce:broken').length).toBe(1);
    expect(of(left.log, 'truce:restored').length).toBe(0);
    expect(of(died.log, 'playerDied').length).toBe(1);
    expect(of(died.log, 'truce:restored').length).toBe(0);
  }, BACKSTOP);

  it('(3) a projectile released while he is SHELTERED is stamped for good, even if the truce breaks before it lands; one released in the glade while the truce is BROKEN is not stamped', () => {
    const go = (breakFirst: boolean) => {
      const s = world(EDGE - 1, [75]);
      const aim = (actions: B[] = []) => {
        const i = scriptedInput([], actions, [], 0);
        i.cameraPos = at(s.p.pos.x, s.p.pos.y + 1.02, s.p.pos.z);
        i.aimDir = at(0, 0, 1);
        return i;
      };
      const brk = (ctx: SimContext) => (s.ctl() as B).breakTruce(ctx, ctx.time); // (as a hit of his elsewhere would)
      let k = 0, released = -1, rel: { t: number; inside: boolean } | null = null;
      s.w.sim.events.on('throw', (e: B) => {
        if (e.ownerId !== s.p.id || rel) return;
        rel = { t: s.w.sim.time, inside: Math.hypot(s.p.pos.x - GLADE.pos.x, s.p.pos.z - GLADE.pos.z) <= GLADE.radius };
      });
      s.run(150, (n, ctx) => {
        if (breakFirst && n === 5) brk(ctx);
        // (sheltered: the truce breaks on the step after the release, the projectile still in flight)
        if (!breakFirst && rel && released < 0) {
          released = n;
          brk(ctx);
        }
      }, () => aim(k++ === 12 ? ['throw'] : []));
      relLog.push(rel);
      return { hp: s.h[0].hp(), broken: of(s.log, 'truce:broken').length, inside: Math.hypot(s.p.pos.x - GLADE.pos.x, s.p.pos.z - GLADE.pos.z) <= GLADE.radius };
    };
    const relLog: B[] = [];
    const sheltered = go(false), broken = go(true);
    console.log(`[truce stamp] releases ${JSON.stringify(relLog)} · released sheltered, broken in flight: hunter hp ${sheltered.hp} (broken ${sheltered.broken}, he inside ${sheltered.inside}) · released while broken: hunter hp ${broken.hp} (broken ${broken.broken})`);
    expect(sheltered.broken).toBe(1);
    expect(sheltered.hp).toBe(36);
    expect(broken.hp).toBeLessThan(36);
  }, BACKSTOP);

  it('BLOCKER 2: a release while he is sheltered by ONE hunt\'s truce is stamped for EVERY hunt\'s members (two hunts, disjoint bounds)', () => {
    const f = huntField({ spacing: 0, nest: false, pair: false, lone: [at(0, 0, 68)] });
    const base = f.hunt as B;
    const box = (lo: number, hi: number) => [{ x: -90, z: lo }, { x: 90, z: lo }, { x: 90, z: hi }, { x: -90, z: hi }];
    const two = { ...base, id: 2, trails: [], glades: [{ pos: at(26, 0, 73), radius: 6 }] };
    base.bounds = box(-90, 60);
    two.bounds = box(60, 90);
    (f.level as B).hunts = [base, two];
    (f.spawns.at(-1)!.ambush as B).hunt = 2;
    const w = huntWorldReal(f.level, at(0, 0, 52.82), 0, { activation: true }) as B;
    const p = w.player as B, h = w.hunters[0] as B;
    p.health.hp = p.health.max = 120;
    let k = 0;
    const aim = () => {
      const i = scriptedInput([], k++ === 18 ? ['throw'] : [], [], 0);
      i.cameraPos = at(p.pos.x, p.pos.y + 1.02, p.pos.z);
      i.aimDir = at(0, 0, 1);
      return i;
    };
    let ambush = 0;
    w.sim.events.on('ambush', () => ambush++);
    for (let n = 0; n < 150; n++) w.step(aim());
    console.log(`[truce two hunts] hunt 2's hunter hp ${h.hp()} (36: refused) · role ${h.huntRole()} · ambush cues ${ambush}`);
    expect(h.hp()).toBe(36);
    expect(h.huntRole()).toBe('asleep');
  }, BACKSTOP);

  it("THE EVENT: an `onAny` observer sees the hit's `hit` BEFORE its 'broken', and a projectile hit's `until` is its own time + 4 s exactly", () => {
    const { w, p, h } = world(EDGE + 1, [75]);
    const seen: { type: string; t: number; d: B }[] = [];
    w.sim.events.onAny((type: B, d: B) => (type === 'hit' || type === 'huntTruce') && seen.push({ type: type === 'huntTruce' ? `truce:${d.state}` : 'hit', t: w.sim.time, d }));
    let hitAt = -1;
    const keep = h[0].receiveHit.bind(h[0]);
    h[0].receiveHit = (q: B, c: B) => {
      const r = keep(q, c);
      if (r.applied && hitAt < 0) hitAt = c.time;
      return r;
    };
    let k = 0;
    const aim = () => {
      const i = scriptedInput([], k++ === 12 ? ['throw'] : [], [], 0);
      i.cameraPos = at(p.pos.x, p.pos.y + 1.02, p.pos.z);
      i.aimDir = at(0, 0, 1);
      return i;
    };
    for (let n = 0; n < 150; n++) w.step(aim());
    const hit = seen.findIndex((e) => e.type === 'hit' && e.d.targetId === h[0].id), br = seen.findIndex((e) => e.type === 'truce:broken');
    console.log(`[truce event] order ${seen.slice(0, 3).map((e) => e.type).join(' > ')} · hit at ${hitAt.toFixed(4)} · until ${seen[br]?.d.until.toFixed(4)}`);
    expect(hit).toBeGreaterThanOrEqual(0);
    expect(br).toBeGreaterThan(hit);
    expect(seen[br].d.until).toBeCloseTo(hitAt + HUNT_TRUCE.breakFor, 9);
  }, BACKSTOP);
});

