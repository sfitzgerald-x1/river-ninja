// The sorcerer against his brief: he flies for the whole fight, keeps his distance over his own ground, is hit only from
// range, both spells and their warnings, the turn-taking beside others, and the basics every enemy has. REAL player and REAL
// combat kit throughout.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Actor, InputState, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, distXZ, Rng } from '../../core/math';
import { makeHit } from '../shared/damage';
import { fireField } from '../shared/fire';
import { chestOf } from '../shared/targeting';
import { COMBAT, MOVE } from '../shared/tuning';
import { FLIGHT, Ground } from './flight';
import { RING_HALF, SORCERER, leavesWay, nearShrine, patchAllowed } from './spells';
import { arena, at, flat, solid, spawn, type Arena } from './testkit';

vi.setConfig({ testTimeout: 60_000 });
/** THE WAY HE MOVED BEFORE (SORCERER.close = false: 15-18 m away, backing off at 11 m/s, darting, never lower), for the tests that are about
 *  it or whose figures were taken at that distance. All others run on the default. */
const asBefore = () => {
  (SORCERER as { close: boolean }).close = false;
};
afterEach(() => {
  (SORCERER as { close: boolean }).close = true;
});
const LAP = 14; // s: long enough for a whole cycle
const until = (w: Arena, f: () => boolean, max = LAP) => expect(w.run(max, undefined, f)).toBe(true);
const act = (w: Arena, i = 0) => w.sorcerers[i].debug().act;
const hitBy = (w: Arena, kind: 'shuriken' | 'heavy' | 'fire', damage: number, heavy = false) =>
  w.sorcerers[0].receiveHit(makeHit(w.player, w.sorcerers[0], { kind, damage, knockback: 2.5, heavy }), w.ctx());
/** One alerted sorcerer 11 m in front of a player who looks at him. */
const duel = (o: Parameters<typeof arena>[2] = {}, d = 11) => {
  const w = arena([spawn(301, at(0, 0, d))], at(0, 0, 0), o);
  w.step();
  w.alertAll();
  return w;
};
/** Never hurt, so a long watch is not cut short by the player's death. */
const watcher = (o: Parameters<typeof arena>[2] = {}, d = 11) => duel({ maxHp: 500, ...o }, d);
/** The camera turned toward him (its resting pitch), `down` held (W: straight at him), `pressed` this step. */
const facing = (w: Arena, down: string[] = [], pressed: string[] = []): InputState => {
  const s = w.sorcerers[0].pos;
  const p = w.player.pos;
  return scriptedInput(down as never, pressed as never, [], Math.atan2(s.x - p.x, s.z - p.z));
};
/** His whole figure, projected by the game's own camera: is it on the screen? (the test's own arithmetic) */
const onScreen = (w: Arena): boolean => {
  const c = w.rig.position;
  const f = w.rig.forward();
  const right = { x: -Math.cos(w.rig.yaw), z: Math.sin(w.rig.yaw) };
  const pitch = Math.asin(f.y);
  return [0, 2.1].every((h) => {
    const q = w.sorcerers[0].pos;
    const d = { x: q.x - c.x, y: q.y + h - c.y, z: q.z - c.z };
    const depth = d.x * f.x + d.y * f.y + d.z * f.z;
    const v = d.y * Math.cos(pitch) - (d.x * Math.sin(w.rig.yaw) + d.z * Math.cos(w.rig.yaw)) * Math.sin(pitch);
    return depth > 0 && Math.abs(v / depth) <= Math.tan(Math.PI / 6) && Math.abs((d.x * right.x + d.z * right.z) / depth) <= (Math.tan(Math.PI / 6) * 16) / 9;
  });
};
/** Nothing but his fireballs (at more than half his health) while `f` runs: neither ring nor cage. */
const boltsOnly = (f: () => void) => {
  const flags = [SORCERER.ringFor as { on: boolean }, SORCERER.cage as { on: boolean }];
  const was = flags.map((q) => q.on);
  for (const q of flags) q.on = false;
  try {
    f();
  } finally {
    flags.forEach((q, i) => (q.on = was[i]));
  }
};
/** Until a cast of his has left him: from here no blow lands, and the next cast is more than 2 s away. */
const between = (w: Arena) => {
  until(w, () => act(w) === 'cast');
  until(w, () => act(w) === 'none');
};
/** Every charge he begins during `run`, and whether he was on screen as it began. */
const charges = (w: Arena) => {
  const out: { spell: string; seen: boolean }[] = [];
  let was = 'none';
  return {
    out,
    note: () => {
      const d = w.sorcerers[0].debug();
      if (d.act === 'charge' && was !== 'charge') out.push({ spell: d.spell!, seen: onScreen(w) });
      was = d.act;
      return false;
    },
  };
};

describe('flight', () => {
  it('calm he stands at his post; roused he is at his height in about a second and never lower again', () => {
    asBefore();
    const w = arena([spawn(301, at(0, 0, 11), 0)], at(0, 0, 0), { maxHp: 500 });
    w.run(1);
    expect(w.sorcerers[0].pos.y).toBeLessThan(0.05);
    w.alertAll();
    const t = w.sim.time;
    until(w, () => w.sorcerers[0].pos.y > SORCERER.height - 0.05, 2);
    expect(w.sim.time - t).toBeLessThan(1.3);
    w.run(40, undefined, () => (expect(w.sorcerers[0].pos.y).toBeGreaterThan(SORCERER.height - 0.1), false));
    expect(w.sorcerers[0].stats.casts.fan + w.sorcerers[0].stats.casts.ring).toBeGreaterThan(6);
  });

  it('hovers 0.7 m above the highest point any stroke of the sword reaches from a double jump (measured)', () => {
    let top = 0;
    for (let second = 0.2; second <= 0.62; second += 0.06)
      for (let cut = 0; cut <= 0.5; cut += 0.05) {
        const w = arena([spawn(301, at(0, 0, 70))], at(0, 0, 0));
        w.run(0.2);
        const t0 = w.sim.time;
        const on = (t: number, a: number) => t - t0 >= a - 1e-6 && t - t0 < a + FIXED_DT - 1e-6;
        w.run(1.6, (t) => scriptedInput(['jump'], [...(on(t, 0) || on(t, second) ? ['jump'] : []), ...(on(t, second + cut) ? ['attack'] : [])] as never, [], 0), () => {
          const v = w.player.view();
          const A = COMBAT.airSwipe;
          if (v.anim === 'airSwipe' && v.animTime >= A.startup - FIXED_DT && v.animTime <= A.startup + A.active + FIXED_DT) top = Math.max(top, chestOf(w.player).y + COMBAT.airSwipe.halfHeight);
          return false;
        });
      }
    console.log(`[sorcerer] the highest a sword stroke reaches from a double jump: ${top.toFixed(2)} m; he hovers at ${SORCERER.height} m`);
    expect(top).toBeGreaterThan(5);
    // (whether a stroke MEETS him at his height is reach.test's question)
  });

  for (const [gait, keys] of [['running', ['forward']], ['sprinting', ['forward', 'sprint']]] as const)
    it(`a player ${gait} at him for 30 s: he keeps his distance, never hangs over him, keeps to his ground and in range`, () => {
      asBefore();
      const w = watcher();
      const s = w.sorcerers[0];
      let near = 0;
      let still = 0;
      let worst = 0;
      let n = 0;
      // (the same between two casts alone; and the longest he was so near without a break, s)
      let [nearFree, free, stays, longest] = [0, 0, 0, 0];
      let thrownFrom = Infinity;
      w.sim.events.on('throw', (e) => {
        if (e.ownerId === s.id) thrownFrom = Math.min(thrownFrom, distXZ(e.pos, w.player.pos));
      });
      w.run(1.5);
      w.run(30, () => facing(w, [...keys]), () => {
        n++;
        const under = distXZ(s.pos, w.player.pos) < 4;
        if (under) near++;
        if (act(w) === 'none') {
          free++;
          if (under) nearFree++;
        }
        stays = under ? stays + 1 : 0;
        longest = Math.max(longest, stays * FIXED_DT);
        still = Math.hypot(s.vel.x, s.vel.z) < 0.5 && act(w) !== 'charge' ? still + 1 : 0;
        worst = Math.max(worst, still * FIXED_DT);
        expect(distXZ(s.pos, at(0, 0, 11))).toBeLessThanOrEqual(SORCERER.leash + 1e-6);
        expect(distXZ(s.pos, w.player.pos)).toBeLessThan(COMBAT.throwAutoRange - 2);
        return false;
      });
      const over = near / n;
      console.log(`[sorcerer] chased (${gait}) 30 s: ${((100 * near) / n).toFixed(1)} % of the time within 4 m over the ground (${((100 * nearFree) / free).toFixed(1)} % between two casts), ${longest.toFixed(2)} s together at most, no ball from nearer than ${thrownFrom.toFixed(1)} m, longest hang ${worst.toFixed(2)} s, ${s.stats.casts.fan + s.stats.casts.ring} casts, ${s.stats.darts} darts`);
      // (his warning is 1.7 s, it was 1.2, and in a warning he only backs away, at 11 m/s: a sprinter, at 12.5, comes up to him in it. So the bar holds for a
      // sprinter wherever he is free to dart; and in a cast nobody stays under him for longer than the warning and the room he then makes, or is thrown at from there)
      expect(nearFree / free).toBeLessThan(gait === 'running' ? 0.1 : 0.2);
      if (gait === 'running') expect(over).toBeLessThan(0.1);
      expect(longest).toBeLessThan(SORCERER.charge + SORCERER.room.most);
      expect(thrownFrom).toBeGreaterThanOrEqual(8.5);
      expect(thrownFrom).toBeLessThan(Infinity);
      // (a runner gives him >= 9.3 m room for > 4 casts; a non-stop 8.5 m/s sprinter keeps him darting, >= 1 cast from >= 9.3 m)
      expect(s.stats.casts.fan + s.stats.casts.ring).toBeGreaterThanOrEqual(gait === 'running' ? 5 : 1);
      expect(worst).toBeLessThan(1);
    });

  it('cornered between three walls he goes past the player instead of hanging there', () => {
    asBefore();
    const w = watcher({ level: flat({ solids: [solid(box3(-9, 0, 20, 9, 9, 21)), solid(box3(-9, 0, 4, -8, 9, 20)), solid(box3(8, 0, 4, 9, 9, 20))] }) }, 17);
    const s = w.sorcerers[0];
    w.run(1.5);
    let out = false;
    w.run(20, () => facing(w, ['forward']), () => ((out = out || s.pos.z < w.player.pos.z - 2), out));
    expect(out).toBe(true);
  });

  // every line he never crosses, with a player who runs at him and pushes him against it for 25 s
  const LINES: [string, () => Level, (p: { x: number; y: number; z: number }) => boolean][] = [
    ['a town wall 3.5 m high', () => flat({ solids: [solid(box3(-40, 0, 16, 40, 3.5, 16.6))] }), (p) => p.z < 16],
    ['a roof', () => flat({ solids: [solid(box3(-40, 4, 16, 40, 4.4, 24))] }), (p) => p.z < 16],
    ['a tree trunk', () => flat({ solids: Array.from({ length: 27 }, (_, k) => solid(box3(-40 + k * 3 - 0.3, 0, 16, -40 + k * 3 + 0.3, 12, 16.6), { tag: 'trunk', shape: 'cylinder' } as never)) }), (p) => p.z < 16],
    ['an open gate', () => flat({ extra: { forts: [{ id: 1, name: 'f', bounds: box3(-40, 0, 16, 40, 9, 60), courtyard: box3(-1, 0, 50, 1, 9, 52), entrances: [], bossSpawnId: 9, gate: box3(-40, 0, 16, 40, 5, 17) }] } }), (p) => p.z < 16],
    ['an arena seal', () => flat({ extra: { forts: [{ id: 1, name: 'f', bounds: box3(-40, 0, 16, 40, 9, 60), courtyard: box3(-1, 0, 50, 1, 9, 52), entrances: [], bossSpawnId: 9, seal: [box3(-40, 0, 16, 40, 5, 17)] }] } }), (p) => p.z < 16],
    ["a court's edge", () => flat({ extra: { forts: [{ id: 1, name: 'f', bounds: box3(-40, 0, 16, 40, 9, 60), courtyard: box3(-40, 0, 16, 40, 9, 60), entrances: [], bossSpawnId: 9 }] } }), (p) => p.z < 16],
    ["a cliff's edge", () => flat({ height: (_, z) => (z > 16 ? -12 : 0) }), (p) => p.z < 17],
    ['dense growth', () => flat({ zones: [{ id: 1, kind: 'thicket', box: box3(-40, -1, 16, 40, 5, 40) } as never] }), (p) => p.z < 16],
  ];
  for (const [name, level, ok] of LINES) for (const close of [true, false])
    it(`never crosses ${name}${close ? '' : ' (the way he moved before)'}`, () => {
      if (!close) asBefore();
      const w = watcher({ level: level() });
      const s = w.sorcerers[0];
      let far = -Infinity;
      w.run(1.5);
      w.run(25, () => facing(w, w.player.pos.z < 12 ? ['forward'] : []), () => {
        far = Math.max(far, s.pos.z);
        expect(ok(s.pos)).toBe(true);
        return false;
      });
      expect(far).toBeGreaterThan(close ? 11 : 12); // (he was driven up to it)
      expect(s.stats.casts.fan + s.stats.casts.ring).toBeGreaterThan(2);
    });

  it('a player who gives up and leaves: he does not follow off his ground, nor cast at him there; he answers a hit once', () => {
    const w = watcher({}, 11);
    const s = w.sorcerers[0];
    w.run(3);
    let from = 0;
    const off = () => distXZ(w.player.pos, at(0, 0, 11)) > SORCERER.leash;
    const c = charges(w);
    w.run(12, () => scriptedInput(['forward'], [], [], Math.PI), () => {
      if (off()) c.note();
      from = Math.max(from, distXZ(s.pos, at(0, 0, 11)));
      return distXZ(w.player.pos, at(0, 0, 11)) > 27;
    });
    w.run(12, () => facing(w), c.note);
    expect(from).toBeLessThanOrEqual(SORCERER.leash + 1e-6);
    expect(c.out).toHaveLength(0);
    hitBy(w, 'shuriken', 1);
    w.run(8, () => facing(w), c.note);
    expect(c.out).toHaveLength(1);
  });

  // (user's autumn field, 2026-12-22: by drifting a few centimetres a step he slid over the cliff's edge, hung there and found no way back)
  it('over a 12 m edge he goes neither by short steps nor along it, 20 of 20 ways', () => {
    const w = arena([spawn(301, at(0, 0, 0))], at(-10, 0, 0), { level: flat({ height: (x) => (x > 14 ? -12 : 0) }) });
    w.step();
    const G = new Ground(w.level, at(0, 0, 0));
    let over = 0;
    for (let i = 0; i < 20; i++) {
      // (from square on to the edge to nearly along it, by steps of 1 to 6 cm; where a step is refused he tries the next way, as he does)
      const step = 0.01 + (i % 6) * 0.01;
      const p = at(12, 0, 0);
      let low = 0;
      for (let k = 0; k < 4000; k++) {
        const a = ((i * 4.5 + (k % 3) * 10) * Math.PI) / 180;
        const dir = { x: Math.cos(a), z: Math.sin(a) * (p.z > 8 ? -1 : 1) };
        if (G.reach(w.ctx(), p, dir, step) < step - 1e-9) continue;
        p.x += dir.x * step;
        p.z += dir.z * step;
        low = Math.min(low, w.sim.physics.terrainHeight(p.x, p.z));
      }
      if (low < -FLIGHT.cliff - 1e-6) over++;
    }
    console.log(`[sorcerer] a 12 m edge, short steps from 20 bearings: over it in ${over} of 20`);
    expect(over).toBe(0);
  });

  it('driven to a cliff by a player who runs at him he stays on top, from 20 starts', () => {
    let over = 0;
    for (let i = 0; i < 20; i++) {
      const w = arena([spawn(301 + i, at(4 + (i % 5) * 2, 0, 0))], at(-8 + (i % 4) * 2, 0, (i - 10) * 1.5), { level: flat({ height: (x, z) => (x > 14 || z < -16 ? -12 : 0) }), maxHp: 500 });
      w.step();
      w.alertAll();
      let low = 0;
      w.run(20, () => facing(w, w.player.pos.x < 12 && w.player.pos.z > -14 ? ['forward'] : []), () => ((low = Math.min(low, w.sim.physics.terrainHeight(w.sorcerers[0].pos.x, w.sorcerers[0].pos.z))), false));
      if (low < -FLIGHT.cliff - 1e-6) over++;
    }
    console.log(`[sorcerer] driven to a cliff for 20 s: over it in ${over} of 20 starts`);
    expect(over).toBe(0);
  });

  // (60 fights of 30 s: 11 to 61 s, by how busy the machine is)
  it('two of him keep apart, in the way he moves now and in the way he moved before; one alone flies exactly as he would without that rule', { timeout: 300_000 }, () => {
    const S = SORCERER as { apart: number; close: boolean };
    const was = S.apart;
    const fly = (apart: number, many: number, from: number) => {
      S.apart = apart;
      try {
        const w = arena(Array.from({ length: many }, (_, i) => spawn(301 + i, at(i, 0, 0))), at(-14 * Math.sin(from), 0, -14 * Math.cos(from)), { yaw: from, maxHp: 500 });
        w.step();
        w.alertAll();
        const track: number[] = [];
        let [near, n] = [0, 0];
        w.run(30, () => facing(w, w.sim.time % 8 < 3 ? ['forward'] : []), () => {
          n++;
          for (const s of w.sorcerers) track.push(s.pos.x, s.pos.y, s.pos.z);
          if (many > 1 && distXZ(w.sorcerers[0].pos, w.sorcerers[1].pos) < 3) near++;
          return false;
        });
        return { track, near: near / n };
      } finally {
        S.apart = was;
      }
    };
    // (one fight of 30 s says little: twelve, the player coming from another side each time)
    const sides = Array.from({ length: 12 }, (_, k) => (k * Math.PI) / 6);
    const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
    for (const close of [true, false]) {
      if (!close) asBefore();
      expect(S.close).toBe(close);
      for (const a of sides.slice(0, 3)) expect(fly(8, 1, a).track).toEqual(fly(0, 1, a).track);
      const [off, on] = [0, 8].map((apart) => sides.map((a) => fly(apart, 2, a).near));
      console.log(`[sorcerer] two of him, posted 1 m from each other, ${close ? 'as he moves now' : 'as he moved before'}, 12 fights of 30 s: within 3 m `
        + `${(100 * mean(off)).toFixed(1)} % of the time without the rule, ${(100 * mean(on)).toFixed(1)} % with it (worst fight ${(100 * Math.max(...on)).toFixed(0)} %)`);
      expect(mean(on)).toBeLessThan(0.15);
      expect(mean(on)).toBeLessThan(mean(off));
    }
  });

  // THE LEAD'S QUESTION: how much open ground does he need? A round clearing walled by dense growth, a player who runs at him
  it('(measured) the clearing he needs to keep his distance from a player who runs at him', () => {
    asBefore();
    for (const across of [12, 20, 30, 40, 50, 160]) {
      const zones: unknown[] = [];
      for (let x = -40; x < 40; x += 2) for (let z = -40; z < 40; z += 2) if (Math.hypot(x + 1, z + 1) > across / 2) zones.push({ id: zones.length + 1, kind: 'thicket', box: box3(x, -1, z, x + 2, 5, z + 2) });
      const w = arena([spawn(301, at(0, 0, 0))], at(0, 0, -Math.min(across / 2 - 1, 20)), { level: flat({ zones: zones as never }), maxHp: 500 });
      const s = w.sorcerers[0];
      w.step();
      w.alertAll();
      w.run(1.5);
      let far = 0;
      let still = 0;
      let under = 0;
      let n = 0;
      w.run(30, () => facing(w, ['forward']), () => {
        n++;
        const d = distXZ(s.pos, w.player.pos);
        if (d >= 12.5) far++;
        if (d < 4) under++;
        if (Math.hypot(s.vel.x, s.vel.z) < 0.5) still++;
        return false;
      });
      const pct = (k: number) => `${((100 * k) / n).toFixed(0)} %`;
      console.log(`[sorcerer] ${across > 100 ? 'open ground (his leash alone)' : `clearing ${across} m across`}, chased 30 s: 12.5 m or more away ${pct(far)}, within 4 m ${pct(under)}, hanging still ${pct(still)}, ${s.stats.darts} darts, ${s.stats.casts.fan} fans, ${s.stats.casts.ring} rings`);
    }
  });

  // a clearing with a river 12 m wide and 2 m deep along the side he is driven toward; he may or may not fly over it
  it('(measured) a clearing beside a river, with and without leave to fly over water', () => {
    asBefore();
    const flag = SORCERER as { overWater: boolean };
    for (const across of [20, 30])
      for (const over of [false, true]) {
        flag.overWater = over;
        try {
          const bank = across / 2;
          const zones: unknown[] = [];
          for (let x = -40; x < 40; x += 2) for (let z = -40; z < 40; z += 2) if (Math.hypot(x + 1, z + 1) > across / 2 && !(z + 1 > bank && z + 1 < bank + 12)) zones.push({ id: zones.length + 1, kind: 'thicket', box: box3(x, -1, z, x + 2, 5, z + 2) });
          const wet = (z: number) => z > bank && z < bank + 12;
          const level = flat({ zones: zones as never, height: (_, z) => (wet(z) ? -2 : 0), extra: { rivers: [{ points: [{ x: -80, y: bank + 6 }, { x: 80, y: bank + 6 }], widths: [12, 12], surfaceY: [-0.2, -0.2], flow: 1 }] as never } });
          const w = arena([spawn(301, at(0, 0, 0))], at(0, 0, 1 - bank), { level, maxHp: 500 });
          const s = w.sorcerers[0];
          w.step();
          w.alertAll();
          w.run(1.5);
          let [far, still, under, water, n] = [0, 0, 0, 0, 0];
          w.run(30, () => facing(w, ['forward']), () => {
            n++;
            const d = distXZ(s.pos, w.player.pos);
            if (d >= 12.5) far++;
            if (d < 4) under++;
            if (wet(s.pos.z - 0.5)) water++; // (the first half metre is the bank's slope)
            if (Math.hypot(s.vel.x, s.vel.z) < 0.5) still++;
            if (over) expect(s.pos.y).toBeGreaterThan(SORCERER.height - 0.8);
            expect(s.pos.z).toBeLessThan(bank + 12.6); // (never over the far bank)
            return false;
          });
          const pct = (k: number) => `${((100 * k) / n).toFixed(0)} %`;
          console.log(`[sorcerer] clearing ${across} m with a river, ${over ? 'MAY fly over water' : 'may not'}, chased 30 s: 12.5 m or more away ${pct(far)}, within 4 m ${pct(under)}, over water ${pct(water)}, hanging still ${pct(still)}, ${s.stats.darts} darts, ${s.stats.casts.fan} fans, ${s.stats.casts.ring} rings`);
          if (!over) expect(water).toBe(0);
        } finally {
          flag.overWater = true;
        }
      }
  });

  it('over a slope, and against a player on a rock, he keeps his height above whichever stands higher (up to FLIGHT.follow)', () => {
    asBefore();
    const N = SORCERER.near as { over: number };
    const over = N.over;
    N.over = 99; // (this is about following the player up; how far he then comes down to him: cap.test.ts)
    const w = watcher({ level: flat({ height: (x) => x * 0.25 }) });
    const s = w.sorcerers[0];
    w.run(1.6);
    let foot = 0;
    w.run(20, () => facing(w, ['left']), () => {
      if (w.player.view().grounded) foot = w.player.pos.y;
      const g = s.pos.x * 0.25;
      expect(Math.abs(s.pos.y - Math.min(Math.max(g, foot), g + FLIGHT.follow) - SORCERER.height)).toBeLessThan(0.5);
      return false;
    });
    for (const rock of [1.2, 2]) {
      const r = arena([spawn(301, at(0, 0, 16))], at(0, rock, 0), { level: flat({ solids: [solid(box3(-2, 0, -2, 2, rock, 2))] }), maxHp: 500 });
      r.step();
      r.alertAll();
      r.run(4, () => facing(r));
      const h = r.sorcerers[0].pos.y;
      expect(h).toBeCloseTo(SORCERER.height + rock, 1);
      const seen = [15, 18].map((d) => (Object.assign(r.sorcerers[0].pos, { x: 0, z: d }), r.rig.follow(r.player.pos, 1, r.sim.physics), (r.rig.yaw = 0), r.rig.follow(r.player.pos, 1, r.sim.physics), onScreen(r)));
      console.log(`[sorcerer] a player on a rock of ${rock} m: he hangs at ${h.toFixed(2)} m, all of him on the resting screen at 15 m ${seen[0]}, at 18 m ${seen[1]}`);
      expect(seen).toEqual([true, true]);
      // (he does not bob with a hop)
      Object.assign(r.sorcerers[0].pos, { x: 0, z: 16 });
      let most = 0;
      r.run(1, (t) => facing(r, [], Math.abs((t % 1) - 0.5) < 0.01 ? ['jump'] : []), () => ((most = Math.max(most, Math.abs(r.sorcerers[0].pos.y - h))), false));
      expect(most).toBeLessThan(0.1);
    }
    // killed over water he lies on its surface
    const d = arena([spawn(301, at(0, -2, 16))], at(0, -2, 0), { level: flat({ height: () => -2, extra: { rivers: [{ points: [{ x: -80, y: 0 }, { x: 80, y: 0 }], widths: [160, 160], surfaceY: [0, 0], flow: 0 }] as never } }), maxHp: 500 });
    d.step();
    d.alertAll();
    d.run(3, () => facing(d));
    hitBy(d, 'shuriken', 99);
    d.run(4, () => facing(d));
    expect(d.sorcerers[0].isDead()).toBe(true);
    expect(d.sorcerers[0].pos.y).toBeCloseTo(0, 1);
    N.over = over;
  });
});

describe('his rhythm', () => {
  it('charges 1.2 s, announced on its first step and carried by his view, then at least 3.0 s before the next', () => {
    const w = watcher();
    for (let n = 0; n < 4; n++) {
      until(w, () => act(w) === 'charge');
      const t0 = w.sim.time;
      expect(w.events('enemyTelegraph').at(-1)!.p).toMatchObject({ kind: 'fire', duration: SORCERER.charge });
      while (act(w) === 'charge') {
        expect(w.sorcerers[0].view()).toMatchObject({ telegraph: 'fire', castPhase: 'charge', anim: 'levitate' });
        w.step();
      }
      const cast = w.sim.time;
      expect(cast - t0).toBeCloseTo(SORCERER.charge, 1);
      expect(w.sorcerers[0].view().anim).toBe('cast');
      until(w, () => act(w) === 'charge');
      expect(w.sim.time - cast).toBeGreaterThanOrEqual(SORCERER.rest - 0.02);
    }
  });
});

describe('the first charge as he rises (variant E)', () => {
  const flag = SORCERER as { early: boolean };
  const early = (f: () => void) => {
    flag.early = true;
    try {
      f();
    } finally {
      flag.early = false;
    }
  };
  it('begins sooner, with its whole warning, and no bolt leaves before he is at his height', () =>
    early(() => {
      const w = watcher({}, 16);
      const s = w.sorcerers[0];
      const t0 = w.sim.time;
      until(w, () => act(w) === 'charge', 3);
      const t1 = w.sim.time;
      expect(t1 - t0).toBeLessThan(0.8);
      expect(w.events('enemyTelegraph').at(-1)!.p).toMatchObject({ kind: 'fire', duration: SORCERER.charge });
      until(w, () => act(w) === 'cast', 3);
      expect(w.sim.time - t1).toBeCloseTo(SORCERER.charge, 1);
      expect(s.pos.y).toBeGreaterThan(SORCERER.height - 0.1);
      console.log(`[sorcerer] variant E: first charge ${(t1 - t0).toFixed(2)} s after he is roused, its bolts ${(w.sim.time - t0).toFixed(2)} s after`);
    }));
  // (a throw at an enemy who has not noticed the player flies where it is aimed, and is drawn to him only within 8 degrees of the
  // crosshair, for every class: the player looks AT him here. The resting camera points at the ground a few metres ahead)
  for (const E of [false, true])
    it(`a shuriken from hiding counts double, rouses him, and puts his first charge off by the full 2 s${E ? ' (variant E)' : ''}`, () => {
      flag.early = E;
      try {
        for (const d of [8, 14, 22]) {
          const w = arena([spawn(301, at(0, 0, d), 0)], at(0, 0, 0), { maxHp: 500 }); // (his back to the player)
          const s = w.sorcerers[0];
          w.rig.pitch = -0.1;
          w.run(0.5);
          expect(s.view().awareness).toBe('unaware');
          w.step(facing(w, [], ['throw']));
          until(w, () => s.view().hp < SORCERER.hp, 2);
          expect(SORCERER.hp - s.view().hp).toBe(2 * COMBAT.shurikenDamage);
          expect(s.view().awareness).toBe('alert');
          const t = w.sim.time;
          if (d > 14) continue; // (22 m: the player stands at the edge of his ground)
          until(w, () => act(w) === 'charge', 6);
          expect(w.sim.time - t).toBeGreaterThanOrEqual(SORCERER.shaken - 0.02);
        }
      } finally {
        flag.early = false;
      }
    });
});

describe('coming up on him unseen', () => {
  const N = 20;
  /** The player comes from bearing `from` (0: straight before him) to `to` m; how it went. */
  const come = (from: number, to: number, keys: string[], o: { level?: Level; start?: number; out?: boolean } = {}) => {
    const d0 = o.start ?? 32;
    const w = arena([spawn(301, at(0, 0, 0), Math.PI)], at(-Math.sin(from) * d0, 0, -Math.cos(from) * d0), { level: o.level, maxHp: 500 });
    const s = w.sorcerers[0];
    w.rig.pitch = -0.1;
    let noticed = NaN;
    const off = () => distXZ(s.pos, w.player.pos);
    const see = () => {
      if (Number.isNaN(noticed) && s.view().awareness !== 'unaware') noticed = off();
    };
    w.run(20, () => facing(w, keys), () => (see(), off() <= to));
    // (behind cover: he steps out to the side until he has a clear throw)
    const clear = (dx: number) => {
      const c = chestOf(w.player);
      return w.sim.physics.lineOfSight({ x: c.x + dx, y: c.y, z: c.z }, chestOf(s));
    };
    if (o.out) w.run(3, () => facing(w, ['left', 'sneak']), () => (see(), clear(0) && clear(-0.15)));
    const unseen = s.view().awareness === 'unaware';
    const low = keys.filter((k) => k === 'sneak');
    w.step(facing(w, low, ['throw']));
    w.run(1.2, () => facing(w, low), () => s.view().hp < SORCERER.hp);
    return { unseen, noticed, damage: SORCERER.hp - s.view().hp };
  };
  it('from shadow, growth, cover or out of his view the player comes unseen and his throw counts double; what the open gives', () => {
    {
      const zone = (kind: string) => flat({ zones: [{ id: 1, kind, box: box3(-40, -1, -40, 40, 8, -3) } as never] });
      const wall = () => flat({ solids: [solid(box3(-6, 0, -12.4, 0.5, 2.4, -12))] });
      const fan = (k: number) => ((k / (N - 1)) * 2 - 1) * 0.5; // (up to 29 degrees either way of straight before him)
      const ways: [string, (k: number) => ReturnType<typeof come>][] = [
        ['in shadow, sneaking, to 15 m', (k) => come(fan(k), 15, ['forward', 'sneak'], { level: zone('shadow'), start: 28 })],
        ['through thick growth, sneaking, to 10 m', (k) => come(fan(k), 10, ['forward', 'sneak'], { level: zone('thicket'), start: 24 })],
        ['out of his view, sneaking, to 12 m', (k) => come((k % 2 ? 1 : -1) * (1.05 + (k / N) * 2.05), 12, ['forward', 'sneak'], { start: 24 })],
        ['behind a wall, then a step out, at 13 m', (k) => come(0, 13 + k * 0.1, ['forward', 'sneak'], { level: wall(), start: 16, out: true })],
        ['in the open from the front, sneaking', (k) => come(fan(k), 12, ['forward', 'sneak'])],
        ['in the open from the front, running', (k) => come(fan(k), 12, ['forward'])],
      ];
      const bad: string[] = [];
      for (const [n, [name, go]] of ways.entries()) {
        const rs = Array.from({ length: N }, (_, k) => go(k));
        const seenAt = rs.map((q) => q.noticed).filter((v) => !Number.isNaN(v)).sort((a, b) => a - b);
        const double = rs.filter((q) => q.damage === 2 * COMBAT.shurikenDamage).length;
        console.log(`[sorcerer] coming ${name}: unseen as he throws ${rs.filter((q) => q.unseen).length} of ${N}, double damage ${double}, plain ${rs.filter((q) => q.damage === COMBAT.shurikenDamage).length}${seenAt.length ? `, first noticed at ${seenAt[0].toFixed(1)}-${seenAt.at(-1)!.toFixed(1)} m` : ''}`);
        if (n < 4 && double < N) bad.push(`${name}: ${double}`);
      }
      expect(bad).toEqual([]);
    }
  });
});

describe('struck', () => {
  it("the player's own shurikens reach him up there while he casts, one in each cast: six are needed, and he falls out of the sky", () => {
    const w = watcher();
    const s = w.sorcerers[0];
    w.run(1.2);
    const t0 = w.sim.time;
    let last = -1;
    let hp = s.hp(); // (as this cast began)
    let was = 'none';
    w.run(120, (t) => {
      const { act: now, actT } = s.debug();
      if (now === 'charge' && was !== 'charge') hp = s.hp();
      was = now;
      // (early enough in the warning to be there before it is over; again if it missed)
      const go = now === 'charge' && s.hp() === hp && actT > 0.25 && actT < 1.1 && t - last > 0.45;
      if (go) last = t;
      return facing(w, [], go ? ['throw'] : []);
    }, () => !s.alive());
    const hits = w.events('hit', (p) => p.targetId === 301);
    console.log(`[sorcerer] thrown at from ${distXZ(s.pos, w.player.pos).toFixed(1)} m: ${w.events('throw', (p) => p.ownerId === w.player.id).length} shurikens thrown, ${hits.length} hit, dead ${(w.sim.time - t0).toFixed(1)} s after the first`);
    expect(s.alive()).toBe(false);
    expect(hits).toHaveLength(6);
    expect(s.stats.casts.fan + s.stats.casts.ring).toBeGreaterThanOrEqual(5); // (none of the first five kept its spell from leaving him)
    expect(s.stats.broken).toBe(0);
    expect(s.pos.y).toBeGreaterThan(SORCERER.height - 1);
    w.run(2);
    expect(s.pos.y).toBeLessThan(0.1);
    expect(s.view()).toMatchObject({ anim: 'dead', grounded: true });
  });
  it('lock-on takes him at every distance he keeps', () => {
    const w = watcher();
    w.run(1.5);
    w.step(facing(w, [], ['lock']));
    w.run(0.2, () => facing(w));
    expect(w.events('lockOn').at(-1)!.p.targetId).toBe(301);
    w.run(15, () => facing(w, ['forward']));
    expect(w.events('lockOn').at(-1)!.p.targetId).toBe(301);
  });
  for (const [name, key] of [['shuriken', 'throw'], ['fire bolt', 'ability2']] as const)
    it(`outside a cast the player's ${name} finds him in the air, and he is gone before it lands`, () => {
      const w = watcher();
      const s = w.sorcerers[0];
      if (key === 'ability2') w.kit.combat.grantAbility?.('fire');
      between(w);
      w.run(0.3, () => facing(w));
      expect(act(w)).toBe('none');
      expect(s.stats.warps).toBe(0);
      const from = w.sim.time;
      w.step(facing(w, [], [key]));
      expect(w.run(1.5, () => facing(w), () => s.stats.warps > 0)).toBe(true);
      w.run(0.5, () => facing(w));
      expect(w.events('teleport', (p) => p.actorId === 301).filter((e) => e.time > from).map((e) => e.p.phase)).toEqual(['vanish', 'appear']);
      expect(w.events('hit', (p) => p.targetId === 301)).toHaveLength(0);
      expect(s.hp()).toBe(SORCERER.hp);
    });
  it('Ink Fire in his warning: he is gone before it lands, and neither his charge nor his ring is broken by it', () => {
    const w = watcher();
    const s = w.sorcerers[0];
    w.look(Math.PI);
    until(w, () => act(w) === 'charge' && s.debug().spell === 'ring');
    w.run(0.4);
    const tell = w.events('groundTell').at(-1)!;
    const rings = s.stats.casts.ring;
    const was = { ...s.pos };
    expect(hitBy(w, 'fire', 8)).toMatchObject({ applied: false, evaded: true });
    expect(s.hp()).toBe(SORCERER.hp);
    expect(act(w)).toBe('charge');
    w.step();
    expect(s.view().anim).not.toBe('hurt');
    until(w, () => act(w) !== 'charge', 3);
    expect(act(w)).toBe('cast');
    // (it was early in the warning: the ring closes where it was marked, and when)
    expect(w.sim.time - tell.time).toBeCloseTo(SORCERER.charge, 1);
    expect(w.events('groundTellLit', (p) => p.tellId === tell.p.tellId)).toHaveLength(1);
    expect(w.events('groundTellCancel', (p) => p.tellId === tell.p.tellId)).toHaveLength(0);
    const landed = w.events('teleport', (p) => p.actorId === s.id && p.phase === 'appear').at(-1)?.p.to as { x: number; y: number; z: number } | undefined;
    expect(landed && distXZ(was, landed)).toBeGreaterThan(0.5);
    expect(s.pos.y).toBeGreaterThan(SORCERER.height - 0.2);
    expect(s.stats.casts.ring).toBe(rings + 1);
    expect(s.stats).toMatchObject({ broken: 0, calledOff: 0, warps: 1 });
  });
  it('Part D: neither aloft nor calm at his post is he assassinated (and aloft he is not executed)', () => {
    const f = watcher();
    f.run(2);
    hitBy(f, 'heavy', 20, true);
    expect(f.sorcerers[0].finishable()).toBe(false);
    expect(f.sorcerers[0].canBeAssassinatedBy(f.player as Actor)).toBe(false);
    const w = arena([spawn(301, at(0, 0, 1.5), 0)]);
    w.run(0.5, () => scriptedInput(['sneak'], [], [], 0));
    expect(w.sorcerers[0].canBeAssassinatedBy(w.player as Actor)).toBe(false);
  });
  it('Part D: a dive from higher up against an unaware sorcerer warps him immediately (0 damage, becomes alert)', () => {
    const flag = SORCERER as { calmAloft: boolean };
    flag.calmAloft = true;
    try {
      const w = arena([spawn(301, at(0, 0, 0), 0)], at(0, 14, -2.6), { level: flat({ solids: [solid(box3(-1.5, 0, -5, 1.5, 14, -1.8))] }) });
      const s = w.sorcerers[0];
      let fell = -1;
      let cut = false;
      w.run(3, (t) => {
        if (fell < 0 && !w.player.view().grounded && w.player.pos.y < 13.8 && w.sim.time > 0.2) fell = t;
        const now = fell >= 0 && !cut && t - fell > 0.02;
        if (now) cut = true;
        return scriptedInput(w.player.pos.z < -0.4 ? ['forward', 'sneak'] : [], now ? ['attack'] : [], [], 0);
      });
      const hits = w.events('hit', (p) => p.targetId === 301);
      console.log(`[sorcerer] a dive from 14 m: ${hits.map((h) => `${h.p.kind} ${(h.p.damage as number).toFixed(0)}`).join(', ') || 'missed'}`);
      expect(hits).toHaveLength(0);
      expect(s.stats.warps).toBeGreaterThanOrEqual(1);
      expect(s.awareness()).toBe('alert');
    } finally {
      flag.calmAloft = false;
    }
  });
});

describe('the fan', () => {
  const hearts = (w: Arena) => w.events('playerDamaged').reduce((n, e) => n + (e.p.amount as number), 0);
  /** s from the first of the nine until their last flames have hurt whom they can, and before a ball of his next cast. */
  const NINE = 5;
  it('throws nine fireballs, three times three; a player who stands still is hit, and loses two hearts at most to all of it', () =>
    boltsOnly(() => {
      const w = duel();
      expect(w.run(LAP, () => facing(w), () => act(w) === 'charge')).toBe(true);
      expect(w.sorcerers[0].debug().spell).toBe('bolts');
      expect(w.sorcerers[0].view()).toMatchObject({ castPattern: 'bolts', castPhase: 'charge' });
      const shots = () => w.events('throw', (p) => p.ownerId === 301);
      expect(w.run(5, () => facing(w), () => shots().length > 0)).toBe(true);
      w.run(NINE, () => facing(w));
      expect(shots()).toHaveLength(SORCERER.fan.threes * SORCERER.fan.balls);
      expect(shots()).toHaveLength(9);
      shots().forEach((e, k, all) => {
        if (k) expect(e.time - all[k - 1].time).toBeCloseTo(k % 3 ? SORCERER.fan.apart : SORCERER.fan.every, 5);
      });
      // (the ball in flight is the warning: nothing is marked on the ground)
      expect(w.events('groundTell', (p) => p.ownerId === 301)).toHaveLength(0);
      expect(hearts(w)).toBeGreaterThanOrEqual(1);
      expect(hearts(w)).toBeLessThanOrEqual(2);
    }));
  // (they turn after him, 18 degrees a second at most and not in their last 3 m: who stands is met, who keeps running across them gets past most)
  it('comes after the player: standing is no shelter, running across the nine is', () =>
    boltsOnly(() => {
      const lost = (keys: (k: number) => string[]) =>
        Array.from({ length: 20 }, (_, k) => {
          const w = arena([spawn(301 + k, at(0, 0, 9.5 + (k % 5) * 0.5))], at(0, 0, 0), { maxHp: 500 });
          w.step();
          w.alertAll();
          expect(w.run(LAP, () => facing(w, keys(k)), () => w.events('throw', (p) => p.ownerId === 301 + k).length > 0)).toBe(true);
          w.run(NINE, () => facing(w, keys(k)));
          expect(w.sorcerers[0].stats.casts).toEqual({ fan: 1, ring: 0 });
          return hearts(w);
        });
      const [stands, runs] = [lost(() => []), lost((k) => [k % 2 ? 'left' : 'right'])];
      const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
      console.log(`[sorcerer] hearts lost to one cast of nine: standing ${stands.join(' ')}; running across ${runs.join(' ')}`);
      expect(Math.min(...stands)).toBeGreaterThanOrEqual(1);
      expect(Math.max(...stands, ...runs)).toBeLessThanOrEqual(2);
      expect(runs.filter((n) => n <= 1).length).toBeGreaterThanOrEqual(15);
      expect(sum(runs)).toBeLessThan(sum(stands));
    }));
  // THE LEAD'S MARK. A player who holds his course at any constant speed, circling or straight across, is met by at least 6 fans
  // of 7; one who turns or stops at any moment from 0.2 to 0.5 s after a fan leaves loses nothing.
  // (A stick gives 0-1.75 m/s and 4.25-8.5 m/s: at half way the motor changes from a walk to a run. 2.2 is the sneak; 3.5 is
  // forced here, no control holds it)
  type Hold = 'circles' | 'straight';
  const SPEEDS = [0, 1, 2.2, 3.5, 4.3, 6, 8.5, 12.5];
  const mover = (speed: number, mode: Hold, answer: { late: number; how: 'stops' | 'turns' } | null, deep = 0, from = 16) => {
    const walk = MOVE as { walkSpeed: number };
    const was = walk.walkSpeed;
    if (speed === 3.5) walk.walkSpeed = 3.5 / 0.49;
    try {
      const k = speed === 3.5 ? 0.49 : speed < 1.75 ? speed / was : speed === 2.2 || speed >= 8.5 ? 1 : speed / MOVE.runSpeed;
      const extra = speed === 2.2 ? ['sneak'] : speed > 8.5 ? ['sprint'] : [];
      const level = deep ? flat({ height: () => -deep, extra: { rivers: [{ points: [{ x: -80, y: 0 }, { x: 80, y: 0 }], widths: [160, 160], surfaceY: [0, 0], flow: 0 }] as never } }) : flat();
      const w = arena([spawn(301, at(0, -deep, from))], at(0, -deep, 0), { level, maxHp: 500 });
      const s = w.sorcerers[0];
      w.step();
      w.alertAll();
      let way: { x: number; z: number } | null = null;
      let sign = 1;
      let [slow, fast] = [99, 0];
      const go = (d: { x: number; z: number }) => {
        const i = facing(w, extra);
        const [sy, cy] = [Math.sin(i.cameraYaw), Math.cos(i.cameraYaw)];
        i.move = { x: (-d.x * cy + d.z * sy) * k, y: (d.x * sy + d.z * cy) * k };
        i.down.forward = true;
        return i;
      };
      w.run(30, (t) => {
        const left = w.events('throw', (p) => p.ownerId === 301).filter((_, n) => n % 3 === 0);
        const since = left.length ? t - left[left.length - 1].time : Infinity;
        const c = s.debug();
        const q = { x: s.pos.x - w.player.pos.x, z: s.pos.z - w.player.pos.z };
        const l = Math.hypot(q.x, q.z) || 1;
        const across = { x: (q.z / l) * sign, z: (-q.x / l) * sign };
        if (speed === 0) return facing(w);
        // straight: one line across his front, from the middle of the charge until the bolts are past; the other way next time
        if (mode === 'straight') {
          if (c.act === 'charge' && c.actT > 0.5) way ??= across;
          else if (way && since > 1.6 && c.act !== 'charge') [way, sign] = [null, -sign];
        }
        const d = mode === 'circles' ? across : way;
        if (!d) return facing(w);
        if (since < 1 && !answer) [slow, fast] = [Math.min(slow, Math.hypot(w.player.vel.x, w.player.vel.z)), Math.max(fast, Math.hypot(w.player.vel.x, w.player.vel.z))];
        if (answer && since >= answer.late && since < 1.6) return answer.how === 'stops' ? facing(w) : go({ x: -d.x, z: -d.z });
        return go(d);
      });
      return { hearts: w.events('playerDamaged').reduce((n, e) => n + (e.p.amount as number), 0), fans: s.stats.casts.fan, slow, fast };
    } finally {
      walk.walkSpeed = was;
    }
  };
  it.runIf((globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.FANS === '1')('(measured) which fan meets every steady course, and is answered by every change of it', { timeout: 1_800_000 }, () => {
    asBefore();
    const late = [0.2, 0.3, 0.4, 0.5];
    const name = 'FAN';
    for (const mode of ['circles', 'straight'] as const) {
      const rows = SPEEDS.map((v) => ({ v, r: mover(v, mode, null) }));
      console.log(`[sorcerer] ${name}, holds his course, ${mode}: ${rows.map(({ v, r }) => `${v} m/s ${r.hearts}/${r.fans}${v && (r.fast - r.slow > 0.4) ? ` (${r.slow.toFixed(1)}-${r.fast.toFixed(1)})` : ''}`).join(', ')}`);
      for (const how of ['stops', 'turns'] as const)
        console.log(`[sorcerer] ${name}, ${mode}, ${how} at 0.2/0.3/0.4/0.5 s: ${SPEEDS.slice(1).map((v) => `${v} m/s ${late.map((l) => mover(v, mode, { late: l, how }).hearts).join('/')}`).join(', ')}`);
    }
    for (const how of ['stops', 'turns'] as const)
      console.log(`[sorcerer] ${name}, in 0.85 m of water, circles, ${how} at 0.2/0.25/0.3/0.4/0.5 s: ${[0.2, 0.25, 0.3, 0.4, 0.5].map((l) => mover(8.5, 'circles', { late: l, how }, 0.85).hearts).join('/')}; holds ${mover(8.5, 'circles', null, 0.85).hearts}`);
  });

  // (the Lead's: can a player in the water answer the fan? If not he may not cast it at him)
  it('(measured) the fan against a player who wades or swims', () => {
    asBefore();
    const flag = SORCERER as { overWater: boolean };
    flag.overWater = true;
    try {
      for (const deep of [0.6, 0.85, 2.5])
        for (const [name, play] of [
          ['keeps one course', () => 'left'],
          ['turns back at 0.25 s', (t: number, n: number) => ((t >= 0.25 ? n : n - 1) % 2 === 1 ? 'right' : 'left')],
          ['turns back at 0.4 s', (t: number, n: number) => ((t >= 0.4 ? n : n - 1) % 2 === 1 ? 'right' : 'left')],
          ['stops at 0.4 s', (t: number) => (t >= 0.4 && t < 1.8 ? '' : 'left')],
          ['stands still', () => ''],
          ['stands, then moves off at 0.4 s', (t: number) => (t >= 0.4 && t < 1.8 ? 'left' : '')],
        ] as [string, (t: number, n: number) => string][]) {
          const level = flat({ height: () => -deep, extra: { rivers: [{ points: [{ x: -80, y: 0 }, { x: 80, y: 0 }], widths: [160, 160], surfaceY: [0, 0], flow: 0 }] as never } });
          const w = arena([spawn(301, at(0, -deep, 16))], at(0, -deep, 0), { level, maxHp: 500 });
          w.step();
          w.alertAll();
          let top = 0;
          w.run(30, (t) => {
            const left = w.events('throw', (p) => p.ownerId === 301).filter((_, k) => k % 3 === 0);
            const key = play(left.length ? t - left[left.length - 1].time : Infinity, left.length);
            top = Math.max(top, Math.hypot(w.player.vel.x, w.player.vel.z));
            return facing(w, key ? [key] : []);
          });
          const st = w.sorcerers[0].stats.casts;
          console.log(`[sorcerer] in ${deep} m of water, ${name}: ${w.events('playerDamaged').reduce((n, e) => n + (e.p.amount as number), 0)} hearts lost to ${st.fan} fans and ${st.ring} rings, 30 s (at most ${top.toFixed(1)} m/s)`);
        }
    } finally {
      flag.overWater = true;
    }
  });

  // the Lead's row: through the game's camera, no fan begins while any of him is off the player's screen
  for (const [name, play] of [
    ['a player who looks at him and stands', (w: Arena) => facing(w)],
    ['a player who circles, camera on him', (w: Arena) => facing(w, ['left'])],
    ['a player who runs at him', (w: Arena) => facing(w, ['forward'])],
    ['a player who never turns his camera', () => scriptedInput([], [], [], 0)],
    ['a player who looks away', () => scriptedInput([], [], [], Math.PI)],
  ] as const)
    it(`begins only with his whole figure on the screen; else he uses the ring: ${name}, 30 s`, () => {
      if (name === 'a player who runs at him') asBefore(); // (now a runner reaches him, and he breaks his charges off)
      const w = watcher({}, 14);
      const c = charges(w);
      w.run(30, () => play(w), c.note);
      const fans = c.out.filter((q) => q.spell === 'bolts' || q.spell === 'fan');
      console.log(`[sorcerer] ${name}, 30 s: ${fans.length} fans (${fans.filter((q) => !q.seen).length} begun off screen), ${c.out.length - fans.length} rings`);
      expect(fans.every((q) => q.seen)).toBe(true);
      expect(c.out.length).toBeGreaterThan(3);
    });
});

describe('the ring', () => {
  const ringOn = (o: Parameters<typeof arena>[2] = {}) => {
    const w = duel(o);
    w.look(Math.PI);
    until(w, () => act(w) === 'charge');
    return w;
  };
  it('is fixed where the player stood as the charge began, and cannot hurt before its warning is over', () => {
    const w = ringOn();
    const tell = w.events('groundTell').at(-1)!;
    expect(tell.p).toMatchObject({ kind: 'fireRing', radius: SORCERER.ring.outer, dangerStart: SORCERER.charge, litEvent: true });
    expect(distXZ(tell.p.a as never, w.player.pos)).toBeLessThan(0.1);
    w.run(3);
    const lit = w.events('groundTellLit')[0].time;
    expect(lit - tell.time).toBeGreaterThanOrEqual(SORCERER.charge - FIXED_DT);
    const hurt = w.events('playerDamaged');
    expect(hurt[0].time).toBeGreaterThanOrEqual(lit);
    expect(w.events('groundTellEnd')).toHaveLength(1);
  });
  // THE ROW (the Lead's ruling): from the ring's centre, REACT s after the mark, straight out. On open ground on the real
  // player's own legs. In dense growth with the speeds of rn/movement-canebrake FORCED (walk 2.6, run 4.7 m/s, a 2.1 m
  // roll: not on main yet), so his feet are placed each step. Sneaking out is printed, not promised.
  const REACT = 0.35;
  const walkOut = (move: (t: number, w: Arena, c: { x: number; y: number; z: number }) => InputState) => {
    const w = duel();
    w.look(Math.PI);
    until(w, () => act(w) === 'charge');
    const c = { ...(w.events('groundTell').at(-1)!.p.a as { x: number; y: number; z: number }) };
    const t0 = w.sim.time;
    let out = 0;
    w.run(1.8, (t) => {
      if (t - t0 <= SORCERER.charge) out = distXZ(c, w.player.pos);
      return move(t - t0 - REACT, w, c);
    });
    expect(w.events('groundTellLit')).toHaveLength(1);
    return { out, hurt: w.events('playerDamaged').length };
  };
  const keys = (down: string[], first: string[] = [], stick = 1) => (t: number): InputState => {
    const EPS = 1e-6; // (the sim's clock is a sum of steps)
    const i = scriptedInput((t < -EPS ? [] : down) as never, (t >= -EPS && t < FIXED_DT - EPS ? first : []) as never, [], Math.PI);
    if (t >= -EPS && stick < 1) i.move = { x: 0, y: stick };
    return i;
  };
  const forced = (at: (t: number) => number) => (t: number, w: Arena, c: { x: number; y: number; z: number }): InputState => {
    Object.assign(w.player.pos as object, { x: c.x, y: c.y, z: c.z - (t < 0 ? 0 : at(t)) });
    return scriptedInput([], [], [], Math.PI);
  };
  for (const [name, move] of [
    ['running, open ground', keys(['forward'])],
    ['rolling, open ground', keys(['forward'], ['dodge'])],
    ['running, dense growth (4.7 m/s forced)', forced((t) => 4.7 * t)],
    ['rolling, dense growth (2.1 m forced)', forced((t) => 2.1 * Math.min(1, t / MOVE.dodgeTime))],
  ] as const)
    it(`${name}: out of it unhurt, ${REACT} s after the mark`, () => {
      const r = walkOut(move);
      console.log(`[sorcerer] ring ${SORCERER.ring.outer} m, ${name}: ${r.out.toFixed(2)} m out as it lights, ${r.hurt ? 'HIT' : 'clear'}`);
      expect(r.hurt).toBe(0);
    });
  // (printed, not promised: the keyboard has no walk, and a player he casts at has been seen and is expected to run or roll)
  it('(information) sneaking and walking out', () => {
    for (const [name, move] of [
      ['sneaking, open ground', keys(['forward', 'sneak'])],
      ['a half-pushed stick (4.25 m/s), open ground', keys(['forward'], [], 0.5)],
      ['walking, dense growth (2.6 m/s forced)', forced((t) => 2.6 * t)],
    ] as const) {
      const r = walkOut(move);
      console.log(`[sorcerer] ring ${SORCERER.ring.outer} m, ${name}: ${r.out.toFixed(2)} m out as it lights, ${r.hurt ? 'HIT' : 'clear'}`);
    }
  });
  it('never hurts a body whose feet are outside the circle it published', () => {
    const w = ringOn();
    const c = { ...w.player.pos };
    Object.assign(w.player.pos as object, { x: c.x + SORCERER.ring.outer + 0.05, y: 0, z: c.z });
    w.run(2);
    expect(RING_HALF).toBeGreaterThan(0.05);
    expect(w.events('playerDamaged')).toHaveLength(0);
  });
});

describe('where his fire may burn', () => {
  const ctxOf = (o: Parameters<typeof flat>[0]) => arena([spawn(301, at(0, 0, 40))], at(0, 0, -20), { level: flat(o) }).ctx();
  it('open ground yes; a deck, a shrine\'s surroundings and a lantern glade no', () => {
    expect(patchAllowed(ctxOf({}), at(0, 0, 0))).not.toBeNull();
    expect(patchAllowed(ctxOf({ solids: [solid(box3(-3, 0, -3, 3, 0.4, 3))] }), at(0, 0.4, 0))).toBeNull();
    expect(patchAllowed(ctxOf({ extra: { checkpoints: [{ pos: at(3, 0, 0), yaw: 0, shrine: true } as never] } }), at(0, 0, 0))).toBeNull();
    expect(patchAllowed(ctxOf({ extra: { hunts: [{ glades: [{ pos: at(0, 0, 0), radius: 3 }] } as never] } }), at(2, 0, 0))).toBeNull();
  });
  it('a shrine that names its own quiet: not in its boxes, but beside the shrine outside them', () => {
    const own = { extra: { checkpoints: [{ pos: at(3, 0, 0), yaw: 0, shrine: true, quiet: [box3(5, -1, -3, 9, 3, 3)] } as never] } };
    expect(patchAllowed(ctxOf(own), at(7, 0, 0))).toBeNull();
    expect(patchAllowed(ctxOf(own), at(0, 0, 0))).not.toBeNull();
  });
  it('nearShrine at a shrine without boxes: the old answer at 200 random places round it, for each of its three users', () => {
    const level = flat({ extra: { checkpoints: [{ pos: at(4, 1, -6), yaw: 0, shrine: true } as never, { pos: at(10, 0, 0), yaw: 0 } as never] } });
    const rng = new Rng(11);
    for (const [r, dy] of [[15, 6], [SORCERER.shrineClear + SORCERER.patch.radius, Infinity], [SORCERER.cage.radius + SORCERER.cage.ground.shrine, Infinity]]) {
      let near = 0;
      for (let i = 0; i < 200; i++) {
        const p = at(4 + rng.range(-1.3, 1.3) * r, 1 + rng.range(-9, 9), -6 + rng.range(-1.3, 1.3) * r);
        const old = Math.hypot(p.x - 4, p.z + 6) <= r && Math.abs(p.y - 1) <= dy;
        if (old) near++;
        expect(nearShrine(level, p, r, dy), `${r} m: ${p.x}, ${p.y}, ${p.z}`).toBe(old);
      }
      expect(near).toBeGreaterThan(20);
      expect(near).toBeLessThan(180);
    }
  });
  it('never across a trail too narrow to pass it; allowed where 1.5 m stays open', () => {
    const walls = (half: number) => ({ solids: [solid(box3(-20, 0, -30, -half, 4, 30)), solid(box3(half, 0, -30, 20, 4, 30))] });
    expect(leavesWay(ctxOf(walls(1.5)), at(0, 0, 0), SORCERER.patch.radius)).toBe(false);
    expect(leavesWay(ctxOf(walls(6)), at(0, 0, 0), SORCERER.patch.radius)).toBe(true);
  });
  it('burns 2.5 s and is gone', () => {
    const w = watcher();
    until(w, () => w.events('fireZone').length > 0, 30);
    const t = w.sim.time;
    until(w, () => w.events('fireZoneEnd').length > 0, 4);
    expect(w.sim.time - t).toBeCloseTo(SORCERER.patch.burn, 1);
  });
});

describe('beside others', () => {
  it('only one sorcerer casts, or has fire in the air, at a time, whatever their groups', () => {
    const w = arena([spawn(301, at(-6, 0, 10)), spawn(302, at(6, 0, 10), Math.PI, { groupId: 2 }), spawn(303, at(0, 0, 12), Math.PI, { groupId: 3 })], at(0, 0, 0), { maxHp: 500 });
    w.step();
    w.alertAll();
    let most = 0;
    w.run(40, undefined, () => ((most = Math.max(most, w.sorcerers.filter((s) => s.casting()).length)), false));
    expect(most).toBe(1);
    for (const s of w.sorcerers) expect(s.stats.casts.fan + s.stats.casts.ring).toBeGreaterThan(0);
  });
  it('no cast at a player beside a resume shrine, or in a lantern glade', () => {
    for (const extra of [{ checkpoints: [{ pos: at(0, 0, 2), yaw: 0, shrine: true } as never] }, { hunts: [{ glades: [{ pos: at(0, 0, 0), radius: 4 }] } as never] }]) {
      const w = duel({ level: flat({ extra }) });
      w.run(12);
      expect(w.sorcerers[0].debug().awareness).toBe('alert');
      expect(w.sorcerers[0].stats.casts).toEqual({ fan: 0, ring: 0 });
    }
  });
});

it('a shrine that names its own quiet: no cast at a player in its boxes, casts at one outside them, 2 m from the shrine', () => {
  const casts = (z0: number, z1: number) => {
    const w = watcher({ level: flat({ extra: { checkpoints: [{ pos: at(0, 0, 2), yaw: 0, shrine: true, quiet: [box3(-3, -1, z0, 3, 3, z1)] } as never] } }) });
    w.run(12);
    expect(w.sorcerers[0].debug().awareness).toBe('alert');
    return w.sorcerers[0].stats.casts.fan + w.sorcerers[0].stats.casts.ring;
  };
  expect(casts(-3, 3)).toBe(0);
  expect(casts(-12, -9)).toBeGreaterThan(0);
});

describe('the basics', () => {
  it('notices a player in front of him; not one who stays behind him and still', () => {
    const seen = arena([spawn(301, at(0, 0, 10))]);
    seen.run(2);
    expect(seen.sorcerers[0].awareness()).toBe('alert');
    const behind = arena([spawn(301, at(0, 0, 10), 0)]);
    behind.run(5);
    expect(behind.sorcerers[0].awareness()).toBe('unaware');
  });
  it('loses a player who is gone, searches, flies home round a wall, lands and faces as he was posted', () => {
    const w = duel({ level: flat({ solids: [solid(box3(-6, 0, 13, 6, 6, 13.6))] }), maxHp: 500 }, 11);
    const s = w.sorcerers[0];
    w.run(1.5);
    // (chased round the wall, so that the straight way home is shut)
    w.run(14, () => facing(w, ['forward']));
    Object.assign(w.player.pos as object, { x: 75, y: 0, z: -75 });
    w.run(60);
    expect(s.awareness()).toBe('unaware');
    expect(distXZ(s.pos, at(0, 0, 11))).toBeLessThan(0.1);
    expect(s.pos.y).toBeLessThan(0.05);
    expect(s.atRest()).toBe(true);
  });
  it('sleeps far away at his post, and wakes to a player who comes near', () => {
    const w = arena([spawn(301, at(0, 0, 70))], at(0, 0, -75), { activation: true });
    w.run(2);
    expect(w.sorcerers[0].canSleep(w.ctx())).toBe(true);
    Object.assign(w.player.pos as object, { x: 0, y: 0, z: 60 });
    w.run(3);
    expect(w.sorcerers[0].awareness()).toBe('alert');
  });
  it("the player's death puts his fire out; retire leaves no fire, no warning and no claim behind", () => {
    for (const how of ['death', 'retire'] as const)
      for (const when of ['warned', 'burning'] as const) {
        const w = watcher();
        if (when === 'warned') w.look(Math.PI);
        const burning = () => fireField(w.sim.physics).views().length;
        until(w, () => (when === 'burning' ? burning() > 0 : act(w) === 'charge' && w.sorcerers[0].debug().spell === 'ring'), 40);
        const s = w.sorcerers[0];
        if (how === 'retire') s.retire(w.ctx());
        else w.sim.events.emit('playerDied', { pos: { ...w.player.pos } });
        expect(s.casting()).toBe(false);
        expect(burning()).toBe(0);
        const tells = w.events('groundTell').length;
        expect(w.events('groundTellCancel').length + w.events('groundTellEnd').length).toBe(tells);
        expect(s.pressureFacts().shootingAt).toBeNull();
      }
  });
  it('a second living sorcerer with the same id stays inert', () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const w = arena([spawn(301, at(0, 0, 10)), spawn(301, at(4, 0, 10))]);
    w.run(1);
    expect(w.sorcerers.map((s) => s.alive())).toEqual([true, false]);
    expect(quiet).toHaveBeenCalledTimes(1);
    quiet.mockRestore();
  });
  it('from the open five shurikens leave him alive and the sixth kills him; after one from hiding four more do', () => {
    const S = COMBAT.shurikenDamage;
    expect(SORCERER.hp).toBeGreaterThan(5 * S);
    expect(SORCERER.hp).toBeLessThanOrEqual(6 * S);
    expect(SORCERER.hp - 2 * S).toBeGreaterThan(3 * S);
    expect(SORCERER.hp - 2 * S).toBeLessThanOrEqual(4 * S);
  });
});
