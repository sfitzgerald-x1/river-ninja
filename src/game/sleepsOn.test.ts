// NOT ASKED, AND THE SAME (Actor.sleepsOn, src/core/sleepers.ts): one of each class that takes part, asleep at his post far from the player. Asked canSleep on every step, or once in eight and
// sleepsOn between, or both on one step: he must be the same in every field after it. And at a sign of his own sleepsOn has to say no.
import { describe, expect, it } from 'vitest';
import type { Actor } from '../core/contract';
import { emptyInput } from '../core/input';
import { Sim } from '../core/sim';
import { components } from './registry';
import { buildJourney } from '../world/ascent';

const L = buildJourney(1), DT = 1 / 60, CLASSES = ['NinjaActor', 'BanditActor', 'LieutenantActor', 'HeavyActor', 'PhantomActor'];
/** Everything he keeps that is a number, a word, a yes or no, or a place; `Set`s by their size. */
function state(a: Actor): string {
  const plain = (v: unknown, deep: number): unknown => {
    if (typeof v === 'number') return Object.is(v, -0) ? '-0' : String(v);
    if (v === null || typeof v !== 'object') return typeof v === 'function' ? undefined : v;
    if (v instanceof Set || v instanceof Map) return v.size;
    if (deep > 1 || (Object.getPrototypeOf(v) !== Object.prototype && !/LastLook|Health/.test(v.constructor?.name ?? ''))) return undefined;
    return Object.fromEntries(Object.entries(v).map(([k, w]) => [k, plain(w, deep + 1)]));
  };
  return JSON.stringify(Object.fromEntries(Object.entries(a).filter(([k]) => k !== 'squad').map(([k, v]) => [k, plain(v, 0)])));
}
/** The journey, a second in: whoever sleeps lies asleep. */
function world() {
  const sim = new Sim(L, { activation: true }), he = components.createPlayer(sim, L);
  components.spawnEnemies(sim, L);
  for (let i = 0; i < 60; i++) sim.step(emptyInput(), DT);
  const far = (a: Actor) => Math.hypot(a.pos.x - he.pos.x, a.pos.z - he.pos.z) > 150;
  return { sim, of: (cls: string) => sim.actors.filter((a) => a.constructor.name === cls && a.sleepsOn && far(a) && a.canSleep!(sim.context(emptyInput(), DT)) === true) };
}
type Way = (a: Actor, c: Parameters<NonNullable<Actor['sleepsOn']>>[0], i: number) => void;
function after(way: Way): Map<string, string> {
  const w = world(), out = new Map<string, string>(), all = CLASSES.flatMap((c) => w.of(c));
  for (let i = 1; i <= 24; i++) {
    (w.sim.player!.pos as { x: number }).x += 0.1; // (he walks: what they note of him changes)
    const c = w.sim.context(emptyInput(), DT);
    for (const a of all) way(a, c, i);
    w.sim.time += DT;
  }
  for (const a of all) out.set(`${a.constructor.name} ${a.id}`, state(a));
  return out;
}

describe('one who is not asked is the same as one who is', () => {
  const asked = after((a, c) => void a.canSleep!(c));
  it('some of every class that takes part sleep far off', () => {
    for (const c of CLASSES) expect([...asked.keys()].filter((k) => k.startsWith(c)).length, c).toBeGreaterThan(0);
  });
  it('asked once in eight steps, and resting between', () => expect(after((a, c, i) => (i % 8 === a.id % 8 ? void a.canSleep!(c) : expect(a.sleepsOn!(c), `${a.constructor.name} ${a.id}`).toBe(true)))).toEqual(asked));
  it('rested and asked on the same step', () => expect(after((a, c) => { a.sleepsOn!(c); a.canSleep!(c); })).toEqual(asked));

  it('a stranger brushes past the last of a held group: the whole group is the same on every step, asked each time or not (they may be held again in any step)', () => {
    /** Every step's state of a sleeping red's or bandit's group far off, `rests` off: nobody has sleepsOn. */
    const play = (cls: string, group: number, rests: boolean): string[] => {
      const { sim } = world(), them = sim.actors.filter((a) => (a as { groupId?: number }).groupId === group), out: string[] = [];
      if (!rests) for (const a of sim.actors) if (a.sleepsOn) (a as { sleepsOn?: unknown }).sleepsOn = undefined;
      // (the last of them: whoever is asked after the one he touches uses up the squad's call to wake in that step, after the last it is still there in the next)
      const p = { ...them.filter((a) => a.constructor.name === cls).at(-1)!.pos }, away = { x: p.x + 45, y: p.y + 60, z: p.z };
      const stranger = { id: 99001, groupId: 99001, faction: 'enemy', kind: 'ninja', pos: { ...away }, vel: { x: 0, y: 0, z: 0 }, alive: () => true, hp: () => 1, update: () => {}, awareness: () => 'unaware', view: () => ({ id: 99001, kind: 'ninja', pos: stranger.pos, vel: stranger.vel, yaw: 0, anim: 'idle', animTime: 0, animProgress: 0, grounded: true }), bounds: () => ({ min: { x: stranger.pos.x - 0.3, y: stranger.pos.y, z: stranger.pos.z - 0.3 }, max: { x: stranger.pos.x + 0.3, y: stranger.pos.y + 1.7, z: stranger.pos.z + 0.3 } }) } as unknown as Actor;
      sim.add(stranger);
      for (let i = 0; i < 48; i++) {
        Object.assign(stranger.pos, i >= 20 && i < 23 ? { x: p.x + 0.7, y: p.y, z: p.z } : away);
        sim.step(emptyInput(), DT);
        out.push(them.map((a) => `${a.id} ${state(a)}`).join('\n'));
      }
      return out;
    };
    const { sim } = world(), he = sim.player!, groups = new Map<string, Set<number>>();
    for (const a of sim.actors) if (a.sleepsOn && /Ninja|Bandit/.test(a.constructor.name) && Math.hypot(a.pos.x - he.pos.x, a.pos.z - he.pos.z) > 190 && a.canSleep!(sim.context(emptyInput(), DT)) === 'hold') (groups.get(a.constructor.name) ?? groups.set(a.constructor.name, new Set()).get(a.constructor.name)!).add((a as unknown as { groupId: number }).groupId);
    expect([...groups.keys()].sort()).toEqual(['BanditActor', 'NinjaActor']);
    for (const [cls, ids] of groups)
      for (const g of [...ids].slice(0, 2)) {
        const asked = play(cls, g, false), now = play(cls, g, true), i = asked.findIndex((s, k) => s !== now[k]);
        expect(i, `${cls}, group ${g}: the first step that differs`).toBe(-1);
        expect(new Set(asked).size, 'it was woken, and it was held').toBeGreaterThan(3);
      }
  });

  it('hurt, or alerted by a mate, he says no by himself', () => {
    const w = world();
    for (const cls of CLASSES) {
      const [a] = w.of(cls), c = w.sim.context(emptyInput(), DT);
      expect(a.sleepsOn!(c), cls).toBe(true);
      (a as unknown as { aware: string }).aware = 'suspicious';
      expect(a.sleepsOn!(c), `${cls}, suspicious`).toBe(false);
    }
  });
});
