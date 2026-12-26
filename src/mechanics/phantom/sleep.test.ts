// E-SLEEP FOR THE WHITE ASSASSIN (Actor.canSleep; core's activation — Perf's prerequisite, Mechanics Lead 5b2da847).
// Only a HIDDEN AMBUSH MEMBER lying in wait may sleep (thinned beyond ACTIVATION.full, paused beyond dormant), and only
// while skipping its update cannot be noticed: activation ON must give the SAME world, tick for tick, as OFF — through
// every wake: the road trigger (entered from the thinned band and from the dormant one), a hit, a squad-mate's alert.
// A boss's escorts never sleep (Squad.atRest: a living boss in the group). A LONE GUARD who has never noticed anything sleeps by the
// same terms (the Mechanics Lead, 2026-12-25: `lonePost`); every other phantom never sleeps.
import { afterEach, describe, expect, it } from 'vitest';
import type { EnemySpawn } from '../../core/contract';
import { ACTIVATION } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { buildJourney } from '../../world/ascent/journey';
import { deliverHit, makeHit } from '../shared/damage';
import { roninSpawns, setupReal as roninWorld } from '../ronin/testkit';
import { createPhantom } from './index';
import { at, flatLevel, setup, setupReal, spawn, TESTKIT } from './testkit';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const ROAD = at(0, 0, 40);
const ambusher = (id: number, x: number, z: number, extra: Partial<EnemySpawn> = {}) => spawn(id, at(x, 0, z), Math.PI, 'phantom', { groupId: 7, ambush: { at: ROAD, radius: 5 }, ...extra });
const trio = () => [ambusher(701, -6, 44), ambusher(702, 6, 44), ambusher(703, 0, 49)];
// At 100 m a posted guard cannot answer. Use pursuers for the remote wake and flash cases;
// moving the thrower closer would stop testing a hit during genuinely skipped updates.
const pursuers = () => trio().map(s => ({ ...s, ambush: { ...s.ambush!, pursue: true } }));
function distantStar(w: B, a: B, accepted = true) {
  const hit = deliverHit(w.ctx(), a, makeHit(w.player, a, { kind: 'shuriken', damage: 1, knockback: 0 }));
  expect(hit.applied).toBe(accepted);
  expect(w.events('ambush')).toHaveLength(accepted ? 1 : 0);
}
afterEach(() => { TESTKIT.activation = false; });

/** One run: the world with activation on or off; `script(w, tick)` acts before each step and returns the input. The
 *  record: every step, every actor's id, position (5 dp), awareness and sequence, EVERY PHANTOM'S WHOLE view() (what the
 *  player sees: its animation clock, hit flash, presence, …), and every event. */
function record(act: boolean, from: { x: number; z: number }, seconds: number, script: (w: B, k: number) => B, spawns: () => EnemySpawn[] = trio) {
  TESTKIT.activation = act;
  const w = setupReal(spawns(), at(from.x, 0, from.z), flatLevel(), 0) as B;
  TESTKIT.activation = false;
  // (Sol, #448) REAL skipped updates: every call of each phantom's update(), counted
  const updates: Record<number, number> = {};
  for (const q of w.phantoms as B[]) { const u = q.update.bind(q); q.update = (c: B) => { updates[q.id] = (updates[q.id] ?? 0) + 1; u(c); }; }
  const log: string[] = [];
  w.sim.events.onAny((type: string, p: B) => log.push(`${w.sim.time.toFixed(4)} ${type} ${JSON.stringify(p, (_k, v) => (typeof v === 'number' ? Number(v.toFixed(5)) : v))}`));
  let h = 2166136261 >>> 0;
  const slept: Record<number, number> = {};
  for (let k = 0; k < Math.round(seconds * 60); k++) {
    const input = script(w, k);
    for (const q of w.phantoms as B[]) if (q.canSleep(w.ctx())) slept[q.id] = (slept[q.id] ?? 0) + 1;
    w.step(input);
    for (const a of w.sim.actors as B[]) {
      const s = `${a.id}:${a.pos.x.toFixed(5)},${a.pos.y.toFixed(5)},${a.pos.z.toFixed(5)}:${a.awareness?.() ?? ''}:${a.seq ?? ''};`;
      for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
    }
    for (const q of w.phantoms as B[]) {
      const v = JSON.stringify(q.view(), (_k, x) => (typeof x === 'number' ? Number(x.toFixed(6)) : x));
      for (let i = 0; i < v.length; i++) h = Math.imul(h ^ v.charCodeAt(i), 16777619) >>> 0;
    }
  }
  return { hash: h.toString(16), log, slept, updates, w };
}
/** (Sol, #448) sleep REALLY happened in the activation-on run: every member was updated fewer times than with it off. */
function skipped(on: { updates: Record<number, number> }, off: { updates: Record<number, number> }, ids: number[]): string {
  for (const id of ids) {
    expect(on.updates[id], `member ${id} updated on`).toBeGreaterThan(0);
    expect(on.updates[id], `member ${id}: fewer updates with activation on`).toBeLessThan(off.updates[id]);
  }
  return ids.map((id) => `${id} ${on.updates[id]}/${off.updates[id]}`).join(', ');
}
const toward = (w: B, to: { x: number; z: number }, sprint = true) => scriptedInput(sprint ? ['forward', 'sprint'] : ['forward'], [], [], Math.atan2(to.x - w.player.pos.x, to.z - w.player.pos.z));
const still = () => scriptedInput([], [], [], 0);

describe('E-SLEEP: the white assassin', () => {
  it('who sleeps: a hidden member at rest and a lone guard, far off — and nobody else', () => {
    const pair = [spawn(711, at(30, 0, 40), Math.PI, 'phantom', { groupId: 9 }), spawn(712, at(36, 0, 40), Math.PI, 'phantom', { groupId: 9 })];
    const route = spawn(713, at(-20, 0, 40), Math.PI, 'phantom', { groupId: 10, patrol: [at(-20, 0, 40), at(-26, 0, 40)] });
    const w = setupReal([...trio(), spawn(710, at(20, 0, 40), Math.PI, 'phantom', { groupId: 8 }), ...pair, route], at(0, 0, -55), flatLevel(), 0) as B;
    for (let k = 0; k < 30; k++) w.step(still());
    const ctx = w.ctx();
    const hidden = (w.phantoms as B[]).filter((q) => q.groupId === 7);
    const plain = (w.phantoms as B[]).find((q) => q.id === 710);
    expect(hidden.every((q) => q.canSleep(ctx))).toBe(true);
    expect(plain.canSleep(ctx)).toBe(true); // a lone guard, nothing noticed yet
    for (const id of [711, 712, 713]) expect((w.phantoms as B[]).find((q) => q.id === id).canSleep(ctx), `${id}: a mate, a route`).toBe(false);
    // a pending RE-ARM (a respawn) keeps the group awake until its check has run at full rate
    w.sim.events.emit('playerRespawn', { pos: { ...w.player.pos } });
    expect(hidden.some((q) => q.canSleep(ctx))).toBe(false);
    w.step(still());
    expect(hidden.every((q) => q.canSleep(w.ctx()))).toBe(true);
    // the player dead: nobody sleeps (his death is handled in update)
    w.player.health.hp = 0;
    expect(hidden.some((q) => q.canSleep(w.ctx()))).toBe(false);
  });
  it('a SPRUNG group never sleeps (a hit on a hidden member springs it)', () => {
    const w = setupReal(pursuers(), at(0, 0, -55), flatLevel(), 0) as B;
    for (let k = 0; k < 10; k++) w.step(still());
    const [a, b] = w.phantoms as B[];
    expect(a.canSleep(w.ctx())).toBe(true);
    distantStar(w, a);
    expect((w.phantoms as B[]).some((q) => q.canSleep(w.ctx()))).toBe(false);
    w.step(still());
    expect(b.canSleep(w.ctx())).toBe(false);
  });
  it('a boss’s escorts never sleep (Sol, #448 r3: a small fixture, escorts that would otherwise be ELIGIBLE)', () => {
    // the Hollow Ronin and two phantoms of his group, each flagged as a hidden ambusher (else eligible to sleep), the player
    // 40 m off; the CONTROL: the same two phantoms in a group with no boss do sleep
    const flag = (sp: EnemySpawn[]) => sp.map((e) => (e.boss ? e : { ...e, ambush: { at: at(0, 0, -30), radius: 2 } }));
    const w = roninWorld(flag(roninSpawns(2, at(0, 0, 2))), at(0, 0, -40), undefined, 0) as B;
    for (let k = 0; k < 20; k++) w.sim.step(still(), 1 / 60);
    const esc = (w.sim.actors as B[]).filter((a) => typeof a.canSleep === 'function' && a.view().ninjaClass === 'phantom');
    const c = w.sim.context(still(), 1 / 60);
    expect(esc.length).toBe(2);
    expect(esc.every((q) => q.atRest())).toBe(true); // at rest: only the boss in the group keeps them awake
    expect(esc.some((q) => q.canSleep(c))).toBe(false);
    const ctl = roninWorld(flag(roninSpawns(2, at(0, 0, 2))).filter((e) => !e.boss).map((e) => ({ ...e, groupId: 77 })), at(0, 0, -40), undefined, 0) as B;
    for (let k = 0; k < 20; k++) ctl.sim.step(still(), 1 / 60);
    const free = (ctl.sim.actors as B[]).filter((a) => typeof a.canSleep === 'function' && a.view().ninjaClass === 'phantom');
    expect(free.length).toBe(2);
    expect(free.every((q) => q.canSleep(ctl.sim.context(still(), 1 / 60)))).toBe(true);
  });
  for (const [label, from] of [['from the THINNED band (100 m)', { x: 0, z: -55 }], ['from the DORMANT band (141 m)', { x: -55, z: -55 }]] as const)
    it(`the road trigger, entered sprinting ${label}: activation on = off, tick for tick (actors, awareness, events)`, () => {
      const go = (w: B) => toward(w, ROAD);
      const off = record(false, from, 22, go);
      const on = record(true, from, 22, go);
      const springs = off.log.filter((l) => l.includes(' ambush ')).length;
      console.log(`[sleep] trigger ${label}: hash off #${off.hash} on #${on.hash} · ambush events ${springs} · steps each member could sleep (on): ${JSON.stringify(on.slept)}`);
      expect(springs).toBe(1);
      expect(on.hash).toBe(off.hash);
      expect(on.log).toEqual(off.log);
      expect(Object.keys(on.slept).length).toBe(3); // (not vacuous: all three members slept on the way in)
      expect(Object.values(on.slept).every((n) => n > 60)).toBe(true);
      console.log(`[sleep] trigger ${label}: updates on/off ${skipped(on, off, [701, 702, 703])}`);
    });
  it.each([true, false])('100 m hit on a sleeper: only a pursuing trio wakes on that step (pursue=%s): on = off', (pursue) => {
    const script = (w: B, k: number) => {
      if (k === 30) distantStar(w, w.phantoms[2], pursue);
      return still();
    };
    const members = pursue ? pursuers : trio;
    const off = record(false, { x: 0, z: -55 }, 10, script, members);
    const on = record(true, { x: 0, z: -55 }, 10, script, members);
    expect(on.log.filter(line => line.includes(' ambush '))).toHaveLength(pursue ? 1 : 0);
    console.log(`[sleep] hit: hash off #${off.hash} on #${on.hash} · updates on/off ${skipped(on, off, [701, 702, 703])}`);
    expect(on.hash).toBe(off.hash);
    expect(on.log).toEqual(off.log);
  });
  it('a SQUAD-MATE’s alert (its shout) while he is 100 m off: on = off', () => {
    const script = (w: B, k: number) => { if (k === 30) { const a = (w.phantoms as B[])[1]; a.notice(w.ctx(), { ...w.player.pos }, 'group'); } return still(); };
    const off = record(false, { x: 0, z: -55 }, 10, script);
    const on = record(true, { x: 0, z: -55 }, 10, script);
    console.log(`[sleep] squad-mate: hash off #${off.hash} on #${on.hash}`);
    expect(on.hash).toBe(off.hash);
    expect(on.log).toEqual(off.log);
  });
  it('THE BOUND: a player inside any ambush trigger (padded 1 m) has every member of that group at full rate', () => {
    // (was: every member within ACTIVATION.full of its triggers' far edges — a palace court's trigger is wider than that.
    //  The guarantee itself, on the built level: sleepNow refuses, at the point of each trigger's edge farthest from each
    //  member. CONTROL: the same settled members do sleep with him well outside every trigger of their group.)
    for (const seed of ((globalThis as B).process?.env?.SLEEP_ALL_SEEDS === '1') ? [1, 2, 3] : [1]) {
      const L = buildJourney(seed);
      const groups = new Map<number, B[]>();
      for (const e of L.spawns.enemies) if (e.class === 'phantom' && e.ambush && e.ambush.hunt === undefined) groups.set(e.groupId, [...(groups.get(e.groupId) ?? []), e]);
      const bad: string[] = [];
      let checks = 0;
      let worst = 0;
      for (const [g, ms] of groups) {
        const c = ms[0].ambush.at;
        const far = { x: c.x + 400, y: c.y, z: c.z };
        const w = setup(ms, far, L) as B;
        const stand = (q: { x: number; y: number; z: number }) => (Object.assign(w.player.pos, q), Object.assign(w.player.vel, { x: 0, y: 0, z: 0 }));
        w.run(1.5, undefined, () => stand(far));
        const ctx = w.ctx(); // (one step's context for every question below: the group's live triggers are gathered per step)
        for (const q of w.phantoms as B[]) if (!q.canSleep(ctx)) bad.push(`control: group ${g} member ${q.id} never sleeps, even with him 400 m away`);
        for (const q of w.phantoms as B[])
          for (const t of ms) {
            const { at, radius } = t.ambush;
            const dx = at.x - q.pos.x;
            const dz = at.z - q.pos.z;
            const l = Math.hypot(dx, dz) || 1;
            stand({ x: at.x + (dx / l) * (radius + 1), y: at.y, z: at.z + (dz / l) * (radius + 1) });
            const d = Math.hypot(w.player.pos.x - q.pos.x, w.player.pos.z - q.pos.z);
            worst = Math.max(worst, d);
            checks++;
            if (q.canSleep(ctx)) bad.push(`group ${g} member ${q.id} may sleep with him ${d.toFixed(1)} m away, inside ${t.id}'s trigger`);
          }
      }
      console.log(`[sleep] bound seed ${seed}: ${groups.size} ambush groups, ${checks} member × trigger edges, the farthest ${worst.toFixed(1)} m from the member (ACTIVATION.full ${ACTIVATION.full} m)`);
      expect(checks).toBe([...groups.values()].reduce((n, ms) => n + ms.length ** 2, 0));
      expect(checks).toBeGreaterThan(0);
      expect(bad).toEqual([]);
    }
  }, 120_000);
  it('EDGE WANDER: he wanders across the thinned band’s edge (55–70 m off) for 60 s, three seeds: every view on = off', () => {
    for (const seed of [1, 2, 3]) {
      // a FRESH wander (its own RNG) for each run: the same path on and off
      const wander = () => {
      let r = seed * 2654435761 >>> 0;
      const rnd = () => ((r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 4294967296);
      let yaw = 0, until = 0;
      return (w: B, k: number) => {
        const d = Math.hypot(w.player.pos.x - ROAD.x, w.player.pos.z - ROAD.z);
        if (k >= until) { yaw = rnd() * Math.PI * 2; until = k + 30 + Math.floor(rnd() * 90); }
        // keep him in the 55–70 m ring round the group: turn him back in or out when he leaves it
        const yIn = Math.atan2(ROAD.x - w.player.pos.x, ROAD.z - w.player.pos.z);
        const y = d > 70 ? yIn : d < 55 ? yIn + Math.PI : yaw;
        return scriptedInput(rnd() < 0.3 ? ['forward', 'sprint'] : ['forward'], [], [], y);
      };
      };
      const off = record(false, { x: 0, z: -22 }, 60, wander());
      const on = record(true, { x: 0, z: -22 }, 60, wander());
      console.log(`[sleep] edge wander seed ${seed}: hash off #${off.hash} on #${on.hash} · steps each member could sleep (on): ${JSON.stringify(on.slept)} · updates on/off ${skipped(on, off, [701, 702, 703])}`);
      expect(on.hash).toBe(off.hash);
      expect(on.log).toEqual(off.log);
    }
  });
  it('a residual HIT FLASH across a quick respawn (the reviewer’s staged case): no sleep while it runs; every view on = off', () => {
    const script = (w: B, k: number) => {
      const a = (w.phantoms as B[])[0];
      if (k === 30) distantStar(w, a);
      if (k === 33) w.sim.events.emit('playerRespawn', { pos: { ...w.player.pos } }); // 3 ticks later: re-hidden, flash still running
      if (k === 34) {
        expect(a.health.flash).toBeGreaterThan(0);
        expect(a.canSleep(w.ctx())).toBe(false);
      }
      return still();
    };
    const off = record(false, { x: 0, z: -55 }, 8, script, pursuers);
    const on = record(true, { x: 0, z: -55 }, 8, script, pursuers);
    console.log(`[sleep] flash across a respawn: hash off #${off.hash} on #${on.hash}`);
    expect(on.hash).toBe(off.hash);
    expect(on.log).toEqual(off.log);
  });
  it('a group made MID-RUN matches one made at the start, view for view (the Lead’s gate on resume2Review), activation off and on', () => {
    // the same hidden trio, (A) built with the world, (B) added to a world already 10 s old: every step after its first,
    // each member's whole view() (ids aside) must be identical — its animation clock counts from ITS first update
    const views = (act: boolean, late: boolean) => {
      TESTKIT.activation = act;
      const w = setupReal(late ? [] : trio(), at(0, 0, -55), flatLevel(), 0) as B;
      TESTKIT.activation = false;
      for (let k = 0; late && k < 600; k++) w.step(still());
      const ms: B[] = late ? trio().map((sp) => createPhantom(sp, w.sim.level, {} as B) as B) : (w.phantoms as B[]);
      if (late) for (const m of ms) w.sim.add(m);
      const out: string[] = [];
      for (let k = 0; k < 300; k++) {
        w.step(still());
        out.push(ms.map((m) => JSON.stringify({ ...m.view(), id: 0 })).join('|')); // EXACT numbers, as resume2Review compares
      }
      return out;
    };
    for (const act of [false, true]) {
      const a = views(act, false), b = views(act, true);
      const first = a.findIndex((x, i) => x !== b[i]);
      console.log(`[sleep] made mid-run vs at the start, activation ${act ? 'on' : 'off'}: first differing step ${first}`);
      expect(first).toBe(-1);
    }
  });
  it('(Sol, #448) THE ROAD TRIGGER: a trio ~90 m beyond its trigger, he PHASES into it — the spring on the same tick, activation on = off', () => {
    // (the flat level spans ±60 m) the trigger in one corner, radius 5; the trio ~113 m away in the other — thinned while he
    // runs in from 30 m (~94 m from them) and while he stands at the trigger
    const T = at(-40, 0, -40);
    const amb = (id: number, x: number, z: number) => spawn(id, at(x, 0, z), Math.PI, 'phantom', { groupId: 7, ambush: { at: T, radius: 5 } });
    const far = () => [amb(701, 35, 40), amb(702, 41, 40), amb(703, 38, 44)];
    const script = (w: B, k: number) => {
      if (k === 0) w.player.grantAbility?.('phase');
      const d = Math.hypot(w.player.pos.x - T.x, w.player.pos.z - T.z);
      const yaw = Math.atan2(T.x - w.player.pos.x, T.z - w.player.pos.z);
      // sprint in from 30 m; 10 m from its centre, one Phase step (6 m) lands him inside it
      if (d <= 10 && !w.__phased) { w.__phased = true; return scriptedInput(['forward'], ['ability3'], [], yaw); }
      return d > 3 ? scriptedInput(['forward', 'sprint'], [], [], yaw) : still();
    };
    const off = record(false, { x: -40, z: -10 }, 6, script, far);
    const on = record(true, { x: -40, z: -10 }, 6, script, far);
    const spring = (r: { log: string[] }) => r.log.find((l) => l.includes(' ambush '))?.split(' ')[0] ?? 'none';
    console.log(`[sleep] trigger reached by a Phase, the trio ~90 m beyond: spring off ${spring(off)} on ${spring(on)} · hash off #${off.hash} on #${on.hash} · updates on/off ${skipped(on, off, [701, 702, 703])}`);
    expect(spring(off)).not.toBe('none');
    expect(spring(on)).toBe(spring(off));
    expect(on.hash).toBe(off.hash);
    expect(on.log).toEqual(off.log);
  });
  it('(Sol, #448) the view’s animTime is MAIN’s summed clock, bit for bit (activation off): 0 on a clip change, else exactly the last value + FIXED_DT', () => {
    // a plain phantom and a hidden trio, 60 s with him walking about 40 m off (clips change as the plain one patrols)
    const w = setupReal([...trio(), spawn(710, at(20, 0, 30), Math.PI, 'phantom', { groupId: 8 })], at(0, 0, -20), flatLevel(), 0) as B;
    const last = new Map<number, { anim: string; t: number }>();
    let steps = 0, changes = 0;
    for (let k = 0; k < 60 * 60; k++) {
      w.step(scriptedInput(k % 240 < 120 ? ['forward'] : ['back'], [], [], 0));
      for (const q of w.phantoms as B[]) {
        const v = q.view();
        const prev = last.get(q.id);
        if (prev && prev.anim === v.anim) { expect(v.animTime).toBe(prev.t + 1 / 60); steps++; }
        else if (prev) { expect(v.animTime).toBe(0); changes++; }
        last.set(q.id, { anim: v.anim, t: v.animTime });
      }
    }
    console.log(`[sleep] animTime: ${steps} steps summed exactly, ${changes} clip changes reset to 0`);
    expect(steps).toBeGreaterThan(10000);
  });
  it('(Sol, #448 r3) HIT-STOP: a step of 0.4 × FIXED_DT — animTime is main’s sum of the ACTUAL dt (activation off)', () => {
    const w = setupReal([...trio(), spawn(710, at(20, 0, 30), Math.PI, 'phantom', { groupId: 8 })], at(0, 0, -20), flatLevel(), 0) as B;
    const last = new Map<number, { anim: string; t: number }>();
    let checked = 0;
    for (let k = 0; k < 240; k++) {
      const dt = k % 40 === 17 ? 0.4 / 60 : k % 40 === 18 ? 0.25 / 60 : 1 / 60; // hit-stop steps among the fixed ones
      w.sim.step(still(), dt);
      for (const q of w.phantoms as B[]) {
        const v = q.view();
        const prev = last.get(q.id);
        if (prev && prev.anim === v.anim) { expect(v.animTime).toBe(prev.t + dt); checked++; }
        last.set(q.id, { anim: v.anim, t: v.animTime });
      }
    }
    console.log(`[sleep] hit-stop: ${checked} view steps equal to main's sum of the actual dt`);
    expect(checked).toBeGreaterThan(800);
  });
  it('(Sol, #448 r3) THE LIVE ROSTER: a distant squad-mate ADDED whose trigger covers the standing player — the group wakes on the same tick, activation on = off', () => {
    const script = (w: B, k: number) => {
      // at 1 s, a fourth member of group 7 is added 40 m beyond the trio, its trigger round the player's feet
      if (k === 60) w.sim.add(createPhantom(spawn(704, at(0, 0, 56), Math.PI, 'phantom', { groupId: 7, ambush: { at: { ...w.player.pos }, radius: 5 } }), w.sim.level, {} as B) as B);
      return still();
    };
    const off = record(false, { x: 0, z: -55 }, 4, script);
    const on = record(true, { x: 0, z: -55 }, 4, script);
    const aw = (r: { log: string[] }) => r.log.filter((l) => l.includes(' awareness ')).slice(0, 4).map((l) => l.split(' ').slice(0, 3).join(' '));
    console.log(`[sleep] a squad-mate added: hash off #${off.hash} on #${on.hash} · first awareness events off ${JSON.stringify(aw(off))} on ${JSON.stringify(aw(on))} · updates on/off ${skipped(on, off, [701, 702, 703])}`);
    expect(on.hash).toBe(off.hash);
    expect(on.log).toEqual(off.log);
  });
  it('(Sol, #448 r4) TWO SQUADS: B’s spring re-hides A after A has updated — A does not sleep on a stale clip; activation on = off', () => {
    // A (group 7, added first, so it updates first) posted in the far corner (50, 50); B (group 8) with its trigger near the
    // player in the other corner. A is woken by a squad-mate's alert while he is ~100 m off; then he walks into B's trigger:
    // B's spring makes A let go (re-hidden) AFTER A's update that tick, while A still shows its 'alerted' clip; A's members
    // stay beyond the full band (> 60 m)
    const T_B = at(-45, 0, -45);
    const two = () => [
      spawn(701, at(46, 0, 50), Math.PI, 'phantom', { groupId: 7, ambush: { at: at(50, 0, 40), radius: 3 } }),
      spawn(702, at(54, 0, 50), Math.PI, 'phantom', { groupId: 7, ambush: { at: at(50, 0, 40), radius: 3 } }),
      spawn(703, at(50, 0, 54), Math.PI, 'phantom', { groupId: 7, ambush: { at: at(50, 0, 40), radius: 3 } }),
      spawn(801, at(-48, 0, -52), 0, 'phantom', { groupId: 8, ambush: { at: T_B, radius: 4 } }),
      spawn(802, at(-42, 0, -52), 0, 'phantom', { groupId: 8, ambush: { at: T_B, radius: 4 } }),
    ];
    const script = (w: B, k: number) => {
      if (k === 20) { const a = (w.phantoms as B[]).find((q) => q.id === 701); a.notice(w.ctx(), { ...w.player.pos }, 'group'); }
      // (A's 'alerted' flourish lasts 0.4 s: he steps into B's trigger — 0.05 m beyond its edge — on the tick A wakes)
      if (k < 20) return still();
      const d = Math.hypot(w.player.pos.x - T_B.x, w.player.pos.z - T_B.z);
      return d > 1 ? scriptedInput(['forward'], [], [], Math.atan2(T_B.x - w.player.pos.x, T_B.z - w.player.pos.z)) : still();
    };
    const off = record(false, { x: -45, z: -40.95 }, 6, script, two);
    const on = record(true, { x: -45, z: -40.95 }, 6, script, two);
    const ev = (r: { log: string[] }, s: string) => r.log.filter((l) => l.includes(s)).length;
    console.log(`[sleep] two squads: hash off #${off.hash} on #${on.hash} · ambush cues off ${ev(off, ' ambush ')} on ${ev(on, ' ambush ')} · A updates on/off ${[701, 702, 703].map((id) => `${id} ${on.updates[id]}/${off.updates[id]}`).join(', ')}`);
    expect(ev(off, ' ambush ')).toBeGreaterThanOrEqual(2); // A woken, then B sprang (releasing A)
    expect(on.hash).toBe(off.hash);
    expect(on.log).toEqual(off.log);
    expect([701, 702, 703].every((id) => on.updates[id] < off.updates[id])).toBe(true); // A really slept after
  });

  it('second spring from behind (>= 12 m from remembered pose after rehide): stays alert on every step without dropping to searching', () => {
    // (Lead 75fe6e8d: red without clearing prevPlayerPos in rehide — drops to searching for 7-8 steps on both activation false & true)
    for (const act of [false, true]) {
      TESTKIT.activation = act;
      const w = setupReal(
        [701, 702, 703].map((id, i) => spawn(id, at(-6 + 6 * i, 0, 50), 0, 'phantom', { groupId: 7, ambush: { at: at(0, 0, 40), radius: 5 } })),
        at(0, 0, 20),
        flatLevel(),
        0,
      ) as B;
      TESTKIT.activation = false;
      const put = (z: number) => Object.assign(w.player.pos, { x: 0, y: 0, z });
      const run = (n: number) => {
        for (let k = 0; k < n; k++) {
          w.player.health.hp = w.player.health.max;
          w.player.health.invuln = 5;
          w.step(still());
        }
      };
      run(20);
      // Round 1: spring at z=40, move to z=55 (15 m off), then respawn at shrine (z=-50) so rehide() runs
      put(40); run(10);
      put(55); run(10);
      put(-50); w.sim.events.emit('playerRespawn', { pos: { ...w.player.pos } }); run(90);
      // Round 2: enter trigger from behind their backs (z=35, 20 m from remembered z=55)
      let dropped = 0;
      for (let step = 0; step < 30; step++) {
        put(35); run(1);
        for (const q of w.phantoms as B[]) if (q.awareness() === 'searching') dropped++;
      }
      expect(dropped, `activation=${act}: must never drop from alert to searching on second spring from behind`).toBe(0);
      expect((w.phantoms as B[]).every((q) => q.awareness() === 'alert'), `activation=${act}: all stay alert`).toBe(true);
    }
  });
});
