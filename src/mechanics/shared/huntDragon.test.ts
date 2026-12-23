// The hunting fire dragon (huntDragon.ts): its rules, one test each, and the bars it was designed to (20 seeded duels each
// against the REAL player on a flat floor), then report rows `[dragon-row]` that only print (but e), then water, a deck, a plinth and a runner at its head.
//   DRAGON_SWEEP=1 npx vitest run src/mechanics/shared/huntDragon.test.ts     # the bars over other strikes, one line each
import { describe, expect, it } from 'vitest';
import { BODY_SIZE, FIXED_DT, type Action, type InputState, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { angleDiff, box3, clamp, distXZ, forwardFromYaw, Rng, yawOf, type Vec3 } from '../../core/math';
import { arena, at, flatLevel, solid, type Arena } from '../archer/testkit';
import type { HitResultEx, MechanicsHitInfo } from './damage';
import { fireField } from './fire';
import { clearRuns, HUNT_DRAGON, HuntDragon, twoWaysOut, type HuntDragonEnd, type HuntDragonNumbers, type HuntDragonSpec, type HuntDragonView } from './huntDragon';
import type { StubPlayer } from './testing/stubs';
import { ABILITY, FIRE, MOVE } from './tuning';

const ENV: Record<string, string | undefined> = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const T = { timeout: 120_000 };
/** The roller's search: 1400 duels. */
const SEARCH = { timeout: 600_000 };
const OWNER = 501;
/** Shared by every duel: nothing writes to a level without zones or rivers. */
const FLAT = flatLevel();

/** m: a round pond on the flat floor, WATER deep right up to its edge, POND from its middle. */
const POND = 3;
const WATER = 0.2;
const pondLevel = (x: number, z: number, solids: Level['solids'] = []): Level => ({
  ...flatLevel(solids),
  // (a river of 2 cm with round ends; a river's widths are full widths)
  rivers: [{ points: [{ x: x - 0.01, y: z }, { x: x + 0.01, y: z }], widths: [2 * POND, 2 * POND], surfaceY: [WATER, WATER], flow: 0 }],
});

const make = (pos: Vec3, yaw: number, extra: Partial<HuntDragonSpec> = {}): HuntDragon => new HuntDragon({ ownerId: OWNER, at: pos, yaw, mayHurt: () => true, ...extra });
const stepsOf = (seconds: number): number => Math.round(seconds / FIXED_DT);
const fireHits = (w: Arena): number => w.events('hit', (p) => p.kind === 'enemyFire' && p.targetId === w.player.id).length;
/** One step of the world, then (optionally) put the player somewhere, then the dragon. */
function tick(w: Arena, d: HuntDragon, input: InputState = emptyInput(), place?: Vec3): void {
  w.step(input);
  if (place) Object.assign(w.player.pos, place);
  d.update(w.ctx());
}
/** The view of a dragon that must still be there, its line copied (the dragon changes its own in place). */
function seen(d: HuntDragon): HuntDragonView {
  const v = d.view();
  if (!v) throw new Error(`the dragon is gone (${d.endedBy()})`);
  return { ...v, line: v.line.map((p) => ({ ...p })) };
}
/** From now on he is out of sight: still Phase, or only the blink of a Phase step. */
function hide(w: Arena, phased: boolean): void {
  w.player.stealth = () => ({ sneaking: false, hidden: true, untargetable: true, noiseRadius: 0, ...(phased ? { phased: true } : {}) });
}
/** Plan distance from a point to the published line (written apart from the module's own). */
function toLine(line: readonly Readonly<Vec3>[], p: Vec3): number {
  let best = distXZ(line[0], p);
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i];
    const l2 = (b.x - a.x) ** 2 + (b.z - a.z) ** 2;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / l2)) : 0;
    best = Math.min(best, Math.hypot(p.x - (a.x + (b.x - a.x) * t), p.z - (a.z + (b.z - a.z) * t)));
  }
  return best;
}
const lineLength = (line: readonly Readonly<Vec3>[]): number => line.reduce((s, p, i) => (i ? s + distXZ(line[i - 1], p) : 0), 0);

/** A stub player and a dragon that has flown 1 s dead straight along +z (it cannot turn): its body is a known line. */
function straight(level: Level = FLAT): { w: Arena; d: HuntDragon; head: number } {
  const w = arena([], at(0, 0, 40), { player: 'stub', level });
  w.run(0.2);
  const d = make(at(0, 0, 0), 0, { numbers: { turnRadius: 1e9, strikeTurnRadius: 1e9 } });
  for (let k = 0; k < stepsOf(HUNT_DRAGON.coil + 1); k++) tick(w, d, emptyInput(), at(0, 0, 40));
  return { w, d, head: seen(d).line[0].z };
}
/** m its head flies on the next step with a body put beside it (the strike). */
const ADVANCE = HUNT_DRAGON.strikeSpeed * FIXED_DT;

describe('rules', () => {
  it('the coil: it neither moves nor hurts a body standing on it; it starts to fly on the step at `coil`', T, () => {
    const n = stepsOf(HUNT_DRAGON.coil);
    // a body on the very spot: nothing through the coil, hit on the first step of flight
    const w = arena([], at(0, 0, 0), { player: 'real', level: FLAT });
    w.run(0.5);
    const spot = at(0, 0, 0);
    expect(distXZ(w.player.pos, spot)).toBeLessThan(0.01);
    const d = make(spot, 0);
    for (let k = 0; k < n; k++) {
      tick(w, d);
      const v = seen(d);
      expect(v.phase, `step ${k}`).toBe('coil');
      expect(v.line).toEqual([spot]);
      expect(fireHits(w)).toBe(0);
    }
    tick(w, d);
    expect(d.endedBy()).toBe('hit');
    // nobody near: it leaves its spot on that same step
    const w2 = arena([], at(0, 0, 20), { player: 'real', level: FLAT });
    w2.run(0.5);
    const d2 = make(at(0, 0, 0), 1);
    let first = -1;
    for (let k = 0; k <= n; k++) {
      tick(w2, d2);
      if (first < 0 && distXZ(seen(d2).line[0], at(0, 0, 0)) > 0) first = k;
    }
    console.log(`[dragon] coil: hits during it 0, first flight step ${first} (want ${n})`);
    expect(first).toBe(n);
    expect(seen(d2).phase).toBe('hunt');
    expect(seen(d2).yaw).toBeCloseTo(0, 6); // (it turned freely toward him while it coiled)
  });

  it('it never turns or moves faster than the numbers of the range it is in', T, () => {
    const ranges = [
      { name: 'chase', gap: 6, speed: HUNT_DRAGON.speed, radius: HUNT_DRAGON.turnRadius, striking: false },
      { name: 'strike', gap: 4, speed: HUNT_DRAGON.strikeSpeed, radius: HUNT_DRAGON.strikeTurnRadius, striking: true },
    ];
    for (const r of ranges) {
      const w = arena([], at(0, 0, 10), { player: 'stub', level: FLAT });
      w.run(0.2);
      const d = make(at(0, 0, 0), 0, { mayHurt: () => false });
      let turn = 0, move = 0, steps = 0;
      let was: HuntDragonView | null = null;
      for (let k = 0; k < stepsOf(HUNT_DRAGON.coil + HUNT_DRAGON.hunt) + 5; k++) {
        // he is always `gap` m from its head, well off to one side of its heading, and changes sides
        const v: HuntDragonView | null = d.view();
        if (!v) break;
        const f = forwardFromYaw(v.yaw + (Math.floor(k / 40) % 2 ? 2 : -2));
        tick(w, d, emptyInput(), at(v.line[0].x + f.x * r.gap, 0, v.line[0].z + f.z * r.gap));
        const now: HuntDragonView | null = d.alive() ? seen(d) : null; // (a copy: it is compared with the next step's)
        if (now && was && now.phase === 'hunt') {
          turn = Math.max(turn, Math.abs(angleDiff(was.yaw, now.yaw)) / FIXED_DT);
          move = Math.max(move, distXZ(was.line[0], now.line[0]) / FIXED_DT);
          expect(now.striking).toBe(r.striking);
          expect(lineLength(now.line)).toBeLessThanOrEqual(HUNT_DRAGON.length + 1e-6);
          steps++;
        }
        was = now;
      }
      const most = r.speed / r.radius;
      console.log(`[dragon] ${r.name}: turn ${turn.toFixed(4)} rad/s (most ${most.toFixed(4)}), speed ${move.toFixed(4)} m/s (most ${r.speed}), ${steps} flight steps, ended by ${d.endedBy()}`);
      expect(turn).toBeLessThanOrEqual(most + 1e-6);
      expect(turn).toBeGreaterThan(most * 0.99); // (it was made to turn as hard as it can)
      expect(move).toBeLessThanOrEqual(r.speed + 1e-6);
      expect(move).toBeGreaterThan(r.speed * 0.99);
      expect(d.endedBy()).toBe('time');
    }
  });

  it('at 5.2 m it turns and flies by the chase numbers, at 4.8 m by the strike\'s, and back again; its line stays exactly `length` long', T, () => {
    const w = arena([], at(0, 0, 20), { player: 'stub', level: FLAT });
    w.run(0.2);
    const d = make(at(0, 0, 0), 0, { mayHurt: () => false });
    for (let k = 0; k < stepsOf(HUNT_DRAGON.coil); k++) tick(w, d, emptyInput(), at(0, 0, 20));
    expect(seen(d).striking).toBe(false);
    const row: string[] = [];
    let flown = 0;
    for (const gap of [5.2, 4.8, 5.2, 4.8]) {
      const strike = gap < HUNT_DRAGON.strikeRange;
      const speed = strike ? HUNT_DRAGON.strikeSpeed : HUNT_DRAGON.speed;
      const rate = speed / (strike ? HUNT_DRAGON.strikeTurnRadius : HUNT_DRAGON.turnRadius);
      for (let k = 0; k < 30; k++) {
        const was = seen(d);
        const f = forwardFromYaw(was.yaw + 2);
        tick(w, d, emptyInput(), at(was.line[0].x + f.x * gap, 0, was.line[0].z + f.z * gap));
        const now = seen(d);
        const moved = distXZ(was.line[0], now.line[0]);
        flown += moved;
        expect(now.striking, `${gap} m, step ${k}`).toBe(strike);
        expect(moved / FIXED_DT, `${gap} m, step ${k}: speed`).toBeCloseTo(speed, 6);
        expect(angleDiff(was.yaw, now.yaw) / FIXED_DT, `${gap} m, step ${k}: turn`).toBeCloseTo(rate, 6);
        expect(lineLength(now.line)).toBeCloseTo(Math.min(flown, HUNT_DRAGON.length), 6);
      }
      row.push(`${gap} m: ${speed} m/s, ${rate.toFixed(2)} rad/s`);
    }
    console.log(`[dragon] range: ${row.join(' · ')}`);
  });

  it('the published line is what hurts: 1.19 m from it is hit, 1.21 m is not (both sides, ahead of the head, behind the tail)', T, () => {
    const spots: [string, (head: number, off: number) => Vec3][] = [
      ['left', (h, off) => at(-off, 0, h - 1.5)],
      ['right', (h, off) => at(off, 0, h - 1.5)],
      ['ahead', (h, off) => at(0, 0, h + off)],
      ['tail', (h, off) => at(0, 0, h - HUNT_DRAGON.length - off)],
    ];
    const row: string[] = [];
    for (const [name, spot] of spots) {
      for (const off of [1.19, 1.21]) {
        const { w, d, head } = straight();
        const p = spot(head + ADVANCE, off);
        tick(w, d, emptyInput(), p);
        const hit = fireHits(w) === 1;
        row.push(`${name} ${off} ${hit ? 'hit' : 'miss'}`);
        expect(hit, `${name} at ${off} m`).toBe(off < HUNT_DRAGON.halfWidth);
        expect(d.endedBy()).toBe(hit ? 'hit' : null);
        if (!hit) expect(toLine(seen(d).line, p), `${name}: his distance to the published line`).toBeCloseTo(off, 6);
      }
    }
    console.log(`[dragon] shape: ${row.join(', ')}`);
  });

  it('the published line is what hurts on a curved flight too: the hit test asks exactly when he is inside what is drawn', T, () => {
    const w = arena([], at(0, 0, 10), { player: 'stub', level: FLAT });
    w.run(0.2);
    const ask = { n: 0 };
    const d = make(at(0, 0, 0), 0, { mayHurt: () => (ask.n++, false) });
    let inside = 0, outside = 0;
    for (let k = 0; k < stepsOf(HUNT_DRAGON.coil + HUNT_DRAGON.hunt); k++) {
      // he jumps about its body, near its edge, at changing heights
      const line = d.view()?.line ?? [at(0, 0, 0)];
      const c = line[(k * 5) % line.length];
      const f = forwardFromYaw(k * 0.37);
      const r = 0.6 + (k % 13) * 0.1;
      const p = at(c.x + f.x * r, (k % 7) * 0.55, c.z + f.z * r);
      ask.n = 0;
      tick(w, d, emptyInput(), p);
      const v = seen(d);
      const gap = toLine(v.line, p);
      if (v.phase === 'coil' || Math.abs(gap - v.halfWidth) < 1e-6) continue;
      const covered = gap < v.halfWidth && p.y <= v.hurtHeight;
      expect(ask.n, `step ${k}: ${gap.toFixed(3)} m from the line, ${p.y.toFixed(2)} m up`).toBe(covered ? 1 : 0);
      if (covered) inside++;
      else outside++;
    }
    console.log(`[dragon] curved: ${inside} steps inside, ${outside} outside, the line and the hit test agree on all`);
    expect(inside).toBeGreaterThan(20);
    expect(outside).toBeGreaterThan(20);
  });

  it('feet 2.9 m above the ground are hit, 3.1 m are not', T, () => {
    const got = [2.9, 3.1].map((y) => {
      const { w, d, head } = straight();
      tick(w, d, emptyInput(), at(0, y, head - 1));
      return fireHits(w);
    });
    console.log(`[dragon] height: at 2.9 m ${got[0]} hit, at 3.1 m ${got[1]} hits`);
    expect(got).toEqual([1, 0]);
  });

  it("a wall between it and him bursts it ('wall')", T, () => {
    const w = arena([], at(0, 0, 10), { player: 'real', level: flatLevel([solid(box3(-4, 0, 5, 4, 4, 5.6))]) });
    w.run(0.5);
    const d = make(at(0, 0, 0), 0);
    let z = 0;
    for (let k = 0; k < 300 && d.alive(); k++) {
      z = seen(d).line[0].z;
      tick(w, d);
    }
    console.log(`[dragon] wall: ended by ${d.endedBy()}, last head at z ${z.toFixed(2)} (its face 5.00), hits ${fireHits(w)}`);
    expect(d.endedBy()).toBe('wall');
    expect(z).toBeGreaterThan(4);
    expect(z).toBeLessThan(5);
    expect(fireHits(w)).toBe(0);
  });

  it('no ending lights a fire: no fire zone event of any kind, no patch', T, () => {
    const endings: Record<HuntDragonEnd, () => { w: Arena; d: HuntDragon }> = {
      hit: () => scene(at(0, 0, 10)),
      berserk: () => scene(at(0, 0, 10), { berserk: true }),
      wall: () => scene(at(0, 0, 10), { wall: true }),
      water: () => scene(at(0, 0, 50), { water: true }),
      time: () => scene(at(0, 0, 50)),
      owner: () => scene(at(0, 0, 50), { endAt: 90 }),
    };
    function scene(p: Vec3, o: { berserk?: boolean; wall?: boolean; water?: boolean; endAt?: number } = {}): { w: Arena; d: HuntDragon } {
      const level = o.wall ? flatLevel([solid(box3(-4, 0, 5, 4, 4, 5.6))]) : o.water ? pondLevel(0, 8) : FLAT;
      const w = arena([], p, { player: 'real', level });
      if (o.berserk) w.player.grantAbility?.('berserk');
      w.run(0.5);
      const d = make(at(0, 0, 0), 0);
      for (let k = 0; k < 300 && d.alive(); k++) {
        if (k === o.endAt) d.end();
        tick(w, d, o.berserk && k === 0 ? w.input([], ['ability1']) : emptyInput());
      }
      w.run(0.5);
      return { w, d };
    }
    const row: string[] = [];
    for (const [end, run] of Object.entries(endings)) {
      const { w, d } = run();
      const zones = w.events('fireZone').length + w.events('fireZoneEnd').length + fireField(w.sim.physics).views().length;
      row.push(`${d.endedBy()} ${zones}`);
      expect(d.endedBy()).toBe(end);
      expect(d.view()).toBeNull();
      expect(zones, `${end}: fire zones`).toBe(0);
      expect(fireHits(w), `${end}: hits`).toBe(end === 'hit' ? 1 : 0);
    }
    console.log(`[dragon] fire zones by ending: ${row.join(', ')}`);
  });

  it('mayHurt false for 0.5 s: no hit in that time, a hit right after while he is still in its shape', T, () => {
    const w = arena([], at(0, 0, 10), { player: 'real', level: FLAT });
    w.run(0.5);
    const ask = { first: NaN, last: NaN, n: 0 };
    // (5 m of body: he stays in its shape for the whole time, whatever its head does)
    const d = make(at(0, 0, 0), 0, {
      numbers: { length: 5 },
      mayHurt: (ctx) => {
        if (!ask.n++) ask.first = ctx.time;
        ask.last = ctx.time;
        return ctx.time >= ask.first + 0.5 - 1e-9;
      },
    });
    for (let k = 0; k < 300 && d.alive(); k++) {
      tick(w, d);
      if (d.alive()) expect(fireHits(w)).toBe(0);
    }
    console.log(`[dragon] mayHurt: asked ${ask.n} times, held for ${(ask.last - ask.first).toFixed(3)} s, then ${fireHits(w)} hit`);
    expect(d.endedBy()).toBe('hit');
    expect(ask.last - ask.first).toBeCloseTo(0.5, 6);
    expect(ask.n).toBe(stepsOf(0.5) + 1); // (asked on every step)
    expect(fireHits(w)).toBe(1);
  });

  it("mayHurt is only a question: asked on every step he rolls through too; that a hit landed is told once, by endedBy()", T, () => {
    const w = arena([], at(0, 0, 10), { player: 'stub', level: FLAT });
    w.run(0.2);
    const p = w.player as StubPlayer;
    const THROUGH = 10;
    let asked = 0, through = 0, landed = 0;
    // (5 m of body: he stays in its shape for all these steps)
    const d = make(at(0, 0, 0), 0, { numbers: { length: 5 }, mayHurt: () => (asked++, true) });
    for (let k = 0; k < 300; k++) {
      const before = asked;
      const was = d.endedBy();
      w.step();
      p.dodgeInvulnerable = asked < THROUGH; // a roll's protection (the stub clears it at each of its own steps)
      d.update(w.ctx());
      if (asked > before && d.alive()) {
        through++;
        expect(fireHits(w), `step ${k}: asked, rolled through`).toBe(0);
      }
      if (was === null && d.endedBy() === 'hit') landed++;
    }
    console.log(`[dragon] mayHurt is a question: asked ${asked} times, ${through} of them rolled through, landed ${landed}, hits ${fireHits(w)}`);
    expect(through).toBe(THROUGH);
    expect(asked).toBe(THROUGH + 1); // (and never again once it is gone)
    expect(landed).toBe(1);
    expect(fireHits(w)).toBe(1);
  });

  it('end() in the coil and in flight: gone on that call, never hits afterwards, a second call changes nothing', T, () => {
    const row: string[] = [];
    for (const [name, steps] of [['coil', 20], ['flight', stepsOf(HUNT_DRAGON.coil) + 40]] as const) {
      const w = arena([], at(0, 0, 10), { player: 'real', level: FLAT });
      w.run(0.5);
      const d = make(at(0, 0, 0), 0);
      for (let k = 0; k < steps; k++) tick(w, d);
      expect(seen(d).phase).toBe(name === 'coil' ? 'coil' : 'hunt');
      d.end();
      expect([d.alive(), d.view(), d.endedBy()]).toEqual([false, null, 'owner']);
      d.end();
      for (let k = 0; k < 300; k++) tick(w, d);
      expect([d.alive(), d.view(), d.endedBy()]).toEqual([false, null, 'owner']);
      expect(fireHits(w)).toBe(0);
      row.push(`${name}: ${d.endedBy()}, hits ${fireHits(w)}`);
    }
    console.log(`[dragon] end(): ${row.join(' · ')}`);
  });

  it('its published line is one array for its whole life, whatever its length', T, () => {
    const w = arena([], at(0, 0, 30), { player: 'stub', level: FLAT });
    w.run(0.2);
    const d = make(at(0, 0, 0), 0);
    const line = d.view()!.line;
    let steps = 0, longest = 0;
    for (; d.alive() && steps < 300; steps++) {
      expect(d.view()!.line).toBe(line);
      longest = Math.max(longest, lineLength(line));
      tick(w, d, emptyInput(), at(0, 0, 30));
    }
    console.log(`[dragon] one line for ${steps} steps, at most ${longest.toFixed(2)} m long, its head last at ${d.head().z.toFixed(1)} m`);
    expect(longest).toBeCloseTo(HUNT_DRAGON.length, 6);
    expect(d.head()).toEqual(line[0]);
  });

  it('one hit only: after it, it is gone', T, () => {
    const w = arena([], at(0, 0, 10), { player: 'real', level: FLAT });
    w.run(0.5);
    const hp = w.player.hp();
    const d = make(at(0, 0, 0), 0);
    for (let k = 0; k < 300; k++) tick(w, d);
    d.end(); // (too late to change how it ended)
    console.log(`[dragon] one hit: ${fireHits(w)} hit, hp ${hp} → ${w.player.hp()}, ended by ${d.endedBy()}`);
    expect(d.endedBy()).toBe('hit');
    expect(d.view()).toBeNull();
    expect(fireHits(w)).toBe(1);
    expect(w.player.hp()).toBe(hp - 1); // (one heart, whatever the table says)
  });

  it('one evaded pass sends ONE real hit, then only asks; it hits him as soon as he can be hurt', T, () => {
    const w = arena([], at(0, 0, 10), { player: 'stub', level: FLAT });
    w.run(0.2);
    const p = w.player as StubPlayer;
    const got: string[] = [];
    const receive = p.receiveHit.bind(p);
    p.receiveHit = (hit, ctx) => {
      const r = receive(hit, ctx);
      got.push(`${(hit as MechanicsHitInfo).conditional ? 'ask' : 'real'}:${r.applied ? 'applied' : r.withheld ? 'withheld' : 'evaded'}`);
      return r;
    };
    const d = make(at(0, 0, 0), 0, { numbers: { length: 5 } });
    for (let k = 0; k < 300 && d.alive(); k++) {
      w.step();
      p.dodgeInvulnerable = got.length < 16; // (the stub clears it at each of its own steps)
      d.update(w.ctx());
    }
    console.log(`[dragon] evaded pass: ${got.filter((g) => g === 'real:evaded').length} real refused, ${got.filter((g) => g === 'ask:evaded').length} asked and refused, then ${got.slice(-2).join(', ')}`);
    expect(got).toEqual(['real:evaded', ...Array<string>(15).fill('ask:evaded'), 'ask:withheld', 'real:applied']);
    expect(d.endedBy()).toBe('hit');
  });

  it('once lost it never turns again, though he reappears; a phased body in its way is not touched', T, () => {
    const w = arena([], at(0, 0, 10), { player: 'stub', level: FLAT });
    w.run(0.2);
    const shown = w.player.stealth.bind(w.player);
    const d = make(at(0, 0, 0), 0);
    for (let k = 0; k < stepsOf(HUNT_DRAGON.coil) + 10; k++) tick(w, d);
    const yaw = seen(d).yaw;
    w.player.stealth = () => ({ sneaking: false, hidden: true, untargetable: true, phased: true, noiseRadius: 0 });
    for (let k = 0; k < 5; k++) {
      const head = seen(d).line[0];
      tick(w, d, emptyInput(), at(head.x, 0, head.z)); // right in it
    }
    expect(fireHits(w)).toBe(0);
    expect(seen(d).lost).toBe(true);
    w.player.stealth = shown;
    for (let k = 0; k < 60; k++) tick(w, d, emptyInput(), at(20, 0, 5));
    console.log(`[dragon] lost: yaw ${yaw.toFixed(4)} → ${seen(d).yaw.toFixed(4)}, hits ${fireHits(w)}`);
    expect(seen(d).lost).toBe(true);
    expect(seen(d).yaw).toBeCloseTo(yaw, 9);
  });

  it('lost in the strike it flies straight on at the strike\'s speed, lost in the chase at the chase\'s, wherever he is then', T, () => {
    const row: string[] = [];
    for (const [gap, later, speed] of [[4.8, 20, HUNT_DRAGON.strikeSpeed], [5.2, 1, HUNT_DRAGON.speed]] as const) {
      const w = arena([], at(0, 0, 20), { player: 'stub', level: FLAT });
      w.run(0.2);
      const d = make(at(0, 0, 0), 0);
      for (let k = 0; k < stepsOf(HUNT_DRAGON.coil) + 10; k++) tick(w, d, emptyInput(), at(0, 0, 20));
      const { yaw, line } = seen(d);
      hide(w, true);
      tick(w, d, emptyInput(), at(line[0].x + gap, 0, line[0].z));
      expect(seen(d).lost).toBe(true);
      for (let k = 0; k < 20; k++) {
        const head = seen(d).line[0];
        tick(w, d, emptyInput(), at(head.x + later, 0, head.z));
        expect(distXZ(head, seen(d).line[0]) / FIXED_DT).toBeCloseTo(speed, 6);
      }
      expect(seen(d).striking).toBe(gap < HUNT_DRAGON.strikeRange);
      expect(seen(d).yaw).toBeCloseTo(yaw, 9);
      row.push(`at ${gap} m: ${speed} m/s`);
    }
    console.log(`[dragon] lost speed: ${row.join(', ')}`);
  });

  it('the blink of a Phase step does not lose him: it keeps its heading and cannot hit him, then it hunts on', T, () => {
    const w = arena([], at(0, 0, 10), { player: 'stub', level: FLAT });
    w.run(0.2);
    const shown = w.player.stealth.bind(w.player);
    const d = make(at(0, 0, 0), 0);
    for (let k = 0; k < stepsOf(HUNT_DRAGON.coil) + 10; k++) tick(w, d, emptyInput(), at(0, 0, 10));
    const yaw = seen(d).yaw;
    hide(w, false);
    for (let k = 0; k < 6; k++) {
      const head = seen(d).line[0];
      tick(w, d, emptyInput(), k < 3 ? at(head.x + 1, 0, head.z) : at(6, 0, 10)); // in its shape, then off to one side
      expect(seen(d).lost).toBe(false);
      expect(seen(d).yaw).toBeCloseTo(yaw, 9);
    }
    expect(fireHits(w)).toBe(0);
    w.player.stealth = shown;
    tick(w, d, emptyInput(), at(6, 0, 10));
    expect(seen(d).yaw).toBeGreaterThan(yaw + 0.01);
    for (let k = 0; k < 300 && d.alive(); k++) tick(w, d, emptyInput(), at(6, 0, 10));
    console.log(`[dragon] blink: not lost, then ended by ${d.endedBy()}`);
    expect(d.endedBy()).toBe('hit');
  });

  it("a Phase step's protection ends: held in its shape after one step, he is hit as soon as the step's 0.2 s are over", T, () => {
    const w = arena([], at(0, 0, 10), { player: 'real', level: FLAT });
    w.player.grantAbility?.('phase');
    w.run(0.5);
    const p = w.player;
    const answers: string[] = [];
    const receive = p.receiveHit.bind(p);
    p.receiveHit = (hit, ctx) => {
      const r = receive(hit, ctx) as HitResultEx;
      answers.push(r.applied ? 'applied' : r.withheld ? 'withheld' : r.evadedBy ?? 'refused');
      return r;
    };
    const d = make(at(0, 0, 0), 0);
    let pressed = -1, hitAt = -1, guarded = 0;
    for (let k = 0; k < 300 && d.alive(); k++) {
      const press = pressed < 0 && distXZ(d.head(), p.pos) < HUNT_DRAGON.halfWidth + 0.4; // (about to touch him)
      if (press) pressed = k;
      w.step(press ? w.input(['forward'], ['ability3']) : emptyInput());
      if (pressed >= 0) {
        Object.assign(p.pos, d.head()); // (the step carried him 6 m off: back on its head, on every step)
        if ((p as unknown as { directive: { invulnerable?: boolean } }).directive.invulnerable) guarded++;
      }
      d.update(w.ctx());
      if (d.alive()) expect(seen(d).lost, 'a blink does not lose him').toBe(false);
      if (hitAt < 0 && fireHits(w) > 0) hitAt = k;
    }
    const after = hitAt - pressed; // (steps; the press is step 0 and protected)
    console.log(`[dragon] Phase step: protected ${guarded} steps, hit on step ${after} after the press, ended by ${d.endedBy()}; answers ${answers.join(' ')}`);
    expect(w.events('abilityUsed', (e) => e.id === 'phase').length, 'one Phase step').toBe(1);
    expect(guarded).toBe(stepsOf(ABILITY.phase.iframes));
    expect(answers, 'it was refused by the step first').toContain('phase');
    expect(d.endedBy()).toBe('hit');
    expect(after).toBeGreaterThanOrEqual(guarded);
    expect(after).toBeLessThan(guarded + 3);
    expect(fireHits(w)).toBe(1);
  });

  it('still Phase in the coil does not lose him if he is back when it flies; no living player does, at once', T, () => {
    const w = arena([], at(10, 0, 0), { player: 'stub', level: FLAT });
    w.run(0.2);
    const shown = w.player.stealth.bind(w.player);
    const d = make(at(0, 0, 0), 0);
    hide(w, true);
    for (let k = 0; k < 20; k++) tick(w, d, emptyInput(), at(10, 0, 0));
    expect([seen(d).phase, seen(d).lost]).toEqual(['coil', false]);
    expect(seen(d).yaw).toBeCloseTo(0, 9); // (it does not see where he is)
    w.player.stealth = shown;
    tick(w, d, emptyInput(), at(10, 0, 0));
    expect(seen(d).yaw).toBeCloseTo(Math.PI / 2, 6);
    for (let k = 0; k < 300 && d.alive(); k++) tick(w, d, emptyInput(), at(10, 0, 0));
    expect(d.endedBy()).toBe('hit');
    // dead in its flight
    const w2 = arena([], at(0, 0, 20), { player: 'stub', level: FLAT });
    w2.run(0.2);
    const d2 = make(at(0, 0, 0), 0);
    for (let k = 0; k < stepsOf(HUNT_DRAGON.coil) + 10; k++) tick(w2, d2, emptyInput(), at(0, 0, 20));
    w2.player.alive = () => false;
    tick(w2, d2, emptyInput(), at(20, 0, 5));
    expect(seen(d2).lost).toBe(true);
    for (let k = 0; k < 20; k++) tick(w2, d2, emptyInput(), at(20, 0, 5));
    console.log(`[dragon] phased in the coil: ended by ${d.endedBy()}; dead player: lost ${seen(d2).lost}, yaw ${seen(d2).yaw.toFixed(4)}`);
    expect(seen(d2).yaw).toBeCloseTo(0, 6);
  });

  it('a thin wall shelters a body pressed against its far side, though the shape reaches over it', T, () => {
    const got = [true, false].map((walled) => {
      const { w, d, head } = straight(walled ? flatLevel([solid(box3(0.5, 0, -5, 0.6, 4, 60))]) : FLAT);
      const x = 0.6 + BODY_SIZE.player.radius + 0.002;
      for (let k = 1; k <= 10 && d.alive(); k++) {
        const p = at(x, 0, head + k * ADVANCE - 1);
        tick(w, d, emptyInput(), p);
        if (d.alive()) expect(toLine(seen(d).line, p)).toBeLessThan(HUNT_DRAGON.halfWidth);
      }
      return { hits: fireHits(w), end: d.endedBy() };
    });
    console.log(`[dragon] thin wall: behind it ${got[0].hits} hits, without it ${got[1].hits}`);
    expect(got).toEqual([{ hits: 0, end: null }, { hits: 1, end: 'hit' }]);
  });

  it('it flies over a 0.5 m step, head on and at a slant; a 0.8 m one bursts it', T, () => {
    const row: string[] = [];
    for (const [high, end] of [[0.5, 'time'], [0.8, 'wall']] as const)
      for (const far of [at(0, 0, 60), at(40, 0, 60)]) {
        const w = arena([], far, { player: 'stub', level: flatLevel([solid(box3(-20, 0, 5, 40, high, 12))]) });
        w.run(0.2);
        const d = make(at(0, 0, 0), 0);
        let top = 0, z = 0;
        for (let k = 0; k < 300 && d.alive(); k++) {
          const head = seen(d).line[0];
          top = Math.max(top, head.y);
          z = head.z;
          tick(w, d, emptyInput(), far);
        }
        row.push(`${high} m ${far.x ? 'slant' : 'head on'}: ${d.endedBy()} at z ${z.toFixed(1)}`);
        expect(d.endedBy(), `${high} m`).toBe(end);
        expect(top).toBeCloseTo(end === 'time' ? high : 0, 6);
        if (end === 'time') expect(z).toBeGreaterThan(12.5); // (up, across and down again)
        else expect(z).toBeLessThan(5);
      }
    console.log(`[dragon] steps: ${row.join(', ')}`);
  });

  it('it comes down off a ledge without bursting on it, and a runner may leave one of 0.9 m', T, () => {
    for (const high of [0.9, 1.6]) {
      const level = flatLevel([solid(box3(-6, 0, -6, 6, high, 4))]);
      const w = arena([], at(0, 0, 14), { player: 'stub', level });
      w.run(0.2);
      const d = make(at(0, high, 0), 0);
      let low = Infinity;
      for (let k = 0; k < stepsOf(HUNT_DRAGON.coil + HUNT_DRAGON.hunt) && d.alive(); k++) {
        tick(w, d, emptyInput(), at(0, 0, 14));
        if (d.alive()) low = Math.min(low, seen(d).line[0].y);
      }
      console.log(`[dragon] off a ${high} m ledge: ended by ${d.endedBy()}, its head came down to ${low.toFixed(2)} m`);
      expect(low).toBeLessThan(0.01);
      expect(d.endedBy()).toBe('hit');
    }
    const w = arena([], at(0, 0.9, 0), { player: 'stub', level: flatLevel([solid(box3(-6, 0, -6, 6, 0.9, 4))]) });
    expect(clearRuns(w.ctx(), at(0, 0.9, 0), {})[0]).toBeCloseTo(12, 6);
  });
});

describe('room to run', () => {
  it('clearRuns stops at a wall and at the edge of `inside`; twoWaysOut wants two ways that both lead away', T, () => {
    const open = arena([], at(0, 0, 0), { player: 'stub', level: FLAT }).ctx();
    const wall = arena([], at(0, 0, 0), { player: 'stub', level: flatLevel([solid(box3(-20, 0, 5, 20, 4, 6))]) }).ctx();
    // a corridor along z: from its middle only +z and −z are open, and −z leads to the threat
    const corridor = arena([], at(0, 0, 0), { player: 'stub', level: flatLevel([solid(box3(-3, 0, -30, -2, 4, 30)), solid(box3(2, 0, -30, 3, 4, 30))]) }).ctx();
    const o = at(0, 0, 0), threat = at(0, 0, -10);
    const free = clearRuns(open, o, {});
    const walled = clearRuns(wall, o, {});
    const ring = clearRuns(open, o, { rays: 8, max: 6, inside: (p) => Math.hypot(p.x, p.z) < 3.2 });
    const ways = [twoWaysOut(open, o, threat), twoWaysOut(corridor, o, threat), twoWaysOut(open, o, threat, { inside: (p) => p.z < 3 && p.x < 3 })];
    // a step he can take does not end a run, a higher one does
    const step = (high: number): number => clearRuns(arena([], at(0, 0, 0), { player: 'stub', level: flatLevel([solid(box3(-20, 0, 3, 20, high, 40))]) }).ctx(), o, {})[0];
    const stepped = [step(MOVE.stepHeight), step(MOVE.stepHeight + 0.02), step(0.6)];
    expect(stepped).toEqual([12, 2.5, 2.5]);
    console.log(`[dragon] room: open ${Math.min(...free)}–${Math.max(...free)} m, toward the wall ${walled[0]} m, ring ${ring[0]} m, over a step of ${MOVE.stepHeight} m ${stepped[0]} m, 2 cm higher ${stepped[1]} m, of 0.6 m ${stepped[2]} m, two ways out: open ${ways[0]}, corridor ${ways[1]}, corner ${ways[2]}`);
    expect(free).toEqual(Array<number>(24).fill(12));
    expect(walled[0]).toBe(4.5); // (his body's front at 4.85; the next sample would be in the wall)
    expect(walled[12]).toBe(12);
    expect(ring).toEqual(Array<number>(8).fill(3));
    expect(ways).toEqual([true, false, false]);
  });
});

// ---------------------------------------------------------------------------
// The bars: 20 seeded duels each, as functions of the numbers
// ---------------------------------------------------------------------------
type Numbers = Partial<HuntDragonNumbers>;
interface Moment {
  w: Arena;
  /** Steps since the coil began. */
  k: number;
  /** His reaction in this duel: 0..2 steps. */
  react: number;
  view: HuntDragonView;
  /** m from its head to him. */
  head: number;
  /** Yaw straight away from where it was born. */
  away: number;
  /** Where he stood when the coil began. */
  start: Vec3;
  seed: number;
}
/** A player's way of playing one duel; a fresh one is made for each. */
type Play = () => (m: Moment) => InputState;
interface Duel {
  end: HuntDragonEnd | null;
  hit: boolean;
  steps: number;
  still: number;
  /** Sword strokes he made. */
  swings: number;
  /** m: the nearest its line came to him in flight (before the step that ended it). */
  near: number;
  /** m: the farthest he was from where he had stood. */
  far: number;
  /** m/s: his fastest step. */
  top: number;
  /** Where its head was last seen (the step that ends it shows nothing). */
  last: Vec3;
}
/** Where a duel is fought: the level, the bearing it is born on if it is not the seed's own, and how high he stands (0). */
type Site = (seed: number, bearing: number) => { level: Level; bearing?: number; stand?: number };
/** Which side a duel leans to, so both are played. */
const side = (seed: number): 1 | -1 => (seed % 2 ? 1 : -1);
const yawTo = (from: Vec3, to: Vec3): number => yawOf(at(to.x - from.x, 0, to.z - from.z));
const SEEDS = 20;
const idle = (): InputState => emptyInput();
/** Move toward the world yaw (the camera looks along it, forward is held). */
const go = (w: Arena, yaw: number, pressed: Action[] = []): InputState => {
  w.setCamera(yaw);
  return w.input(['forward'], pressed);
};

function duel(seed: number, numbers: Numbers, play: Play, site: Site = () => ({ level: FLAT })): Duel {
  const rng = new Rng(seed * 7919 + 13);
  const drawn = rng.range(0, Math.PI * 2);
  const yawError = rng.range(-0.2, 0.2);
  const react = rng.int(0, 2);
  const { level, bearing = drawn, stand = 0 } = site(seed, drawn);
  const w = arena([], at(0, stand, 0), { player: 'real', level });
  w.player.grantAbility?.('phase');
  w.run(0.5);
  const me = { ...w.player.pos };
  const f = forwardFromYaw(bearing);
  const born = at(me.x + f.x * 10, 0, me.z + f.z * 10);
  const away = yawOf(at(me.x - born.x, 0, me.z - born.z));
  const d = make(born, away + yawError, { numbers });
  const act = play();
  const most = stepsOf(d.numbers.coil + d.numbers.hunt) + 5;
  let near = Infinity, far = 0, top = 0;
  let last = born;
  for (let k = 0; k < most; k++) {
    const view = d.view();
    if (!view) break;
    last = view.line[0];
    const was = { ...w.player.pos };
    if (view.phase === 'hunt') near = Math.min(near, toLine(view.line, was));
    tick(w, d, act({ w, k, react, view, head: distXZ(view.line[0], was), away, start: me, seed }));
    far = Math.max(far, distXZ(me, w.player.pos));
    top = Math.max(top, distXZ(was, w.player.pos) / FIXED_DT);
  }
  return {
    end: d.endedBy(),
    hit: fireHits(w) > 0,
    steps: w.events('abilityUsed', (p) => p.id === 'phase' && p.to !== undefined).length,
    still: w.events('abilityUsed', (p) => p.id === 'phase' && p.to === undefined).length,
    swings: w.events('swipe', (p) => p.ownerId === w.player.id).length,
    near,
    far,
    top,
    last,
  };
}
const duels = (numbers: Numbers, play: Play, site?: Site): Duel[] => Array.from({ length: SEEDS }, (_, i) => duel(i + 1, numbers, play, site));
const hitsOf = (ds: Duel[]): number => ds.filter((d) => d.hit).length;
const ends = (ds: Duel[]): string => {
  const n = new Map<string, number>();
  for (const d of ds) n.set(String(d.end), (n.get(String(d.end)) ?? 0) + 1);
  return [...n].map(([e, c]) => `${e} ${c}`).join(', ');
};

/** BAR 1: runs (never sprints) straight away, `late` seconds after the coil begins. */
const bar1 = (numbers: Numbers, late: number): Duel[] => duels(numbers, () => (m) => (m.k >= stepsOf(late) + m.react ? go(m.w, m.away) : idle()));

/** BAR 2: he keeps to a circle round where he stood and only rolls, when its head is within `trigger` m of him, `deg` off
 *  the line head → him; as many rolls as the kit allows. */
const CIRCLE = 5;
const TRIGGERS = [1.4, 1.6, 1.8, 2, 2.3, 2.6, 3, 3.5, 4, 5];
const ANGLES = [0, 30, 60, 90, 120, 150, 180];
const ROLL_STEPS = Math.ceil(MOVE.dodgeCooldown / FIXED_DT) + 1; // (one spare step: the cooldown counts down in floats)
let measuredRoll: number | null = null;
/** m a roll from rest carries the real player, its stop included. */
function rollLength(): number {
  if (measuredRoll === null) {
    const w = arena([], at(0, 0, 0), { player: 'real', level: FLAT });
    w.run(0.5);
    const from = { ...w.player.pos };
    w.step(go(w, 0, ['dodge']));
    w.run(1);
    measuredRoll = distXZ(from, w.player.pos);
  }
  return measuredRoll;
}
/** The yaw he rolls along. */
function rollYaw(m: Moment, deg: number): number {
  const me = m.w.player.pos;
  const roll = rollLength();
  /** m from the middle of his circle at the end of a roll along `yaw`. */
  const out = (yaw: number): number => {
    const f = forwardFromYaw(yaw);
    return distXZ(at(me.x + f.x * roll, 0, me.z + f.z * roll), m.start);
  };
  const line = yawTo(m.view.line[0], me);
  const off = (deg * Math.PI) / 180;
  const gain = out(line - off) - out(line + off);
  // the side that keeps him nearer the middle; from the middle itself both are the same
  let yaw = line + (Math.abs(gain) < 1e-6 ? side(m.seed) : Math.sign(gain)) * off;
  const home = yawTo(me, m.start);
  const turn = Math.PI / 36;
  for (let i = 0; i < 36 && out(yaw) > CIRCLE; i++) yaw += clamp(angleDiff(yaw, home), -turn, turn);
  return yaw;
}
/** True once its head has been within `trigger` m for his reaction time (he keeps watching it while his roll recovers). */
function answers(trigger: number): (m: Moment) => boolean {
  let held = 0;
  return (m) => {
    if (m.view.phase !== 'hunt' || m.head > trigger) {
      held = 0;
      return false;
    }
    return held++ >= m.react;
  };
}
const roller = (trigger: number, deg: number): Play => () => {
  const ready = answers(trigger);
  let last = -Infinity;
  return (m) => {
    if (!ready(m) || m.k - last < ROLL_STEPS) return idle();
    last = m.k;
    return go(m.w, rollYaw(m, deg), ['dodge']);
  };
};
interface BestRoller {
  hits: number;
  trigger: number;
  deg: number;
  /** m: the farthest any of the rollers tried came from where he had stood. */
  far: number;
}
function bar2(numbers: Numbers): BestRoller {
  const best: BestRoller = { hits: Infinity, trigger: 0, deg: 0, far: 0 };
  for (const trigger of TRIGGERS)
    for (const deg of ANGLES) {
      const ds = duels(numbers, roller(trigger, deg));
      const hits = hitsOf(ds);
      if (hits < best.hits) Object.assign(best, { hits, trigger, deg });
      best.far = Math.max(best.far, ...ds.map((d) => d.far));
    }
  return best;
}
let found: BestRoller | null = null;
/** The best roller against the default dragon; searched once, for the bar and for row b. */
const bestRoller = (): BestRoller => (found ??= bar2({}));

/** BAR 3a: stands until it is about to touch him, Phase-steps through it, then runs on the same way. */
const bar3step = (numbers: Numbers): Duel[] => {
  const near = (numbers.halfWidth ?? HUNT_DRAGON.halfWidth) + 0.6; // (his reaction, 2 steps, is 0.27 m of its strike)
  return duels(numbers, () => {
    let held = 0;
    let through: number | null = null;
    return (m) => {
      if (through !== null) return go(m.w, through);
      if (m.view.phase !== 'hunt' || m.head > near || held++ < m.react) return idle();
      through = m.view.yaw + Math.PI;
      return go(m.w, through, ['ability3']);
    };
  });
};
/** BAR 3b: still Phase from its first flight step. */
const bar3still = (numbers: Numbers): Duel[] => {
  const flies = stepsOf(numbers.coil ?? HUNT_DRAGON.coil);
  return duels(numbers, () => (m) => (m.k === flies + m.react ? m.w.input([], ['ability3']) : idle()));
};

describe('bars', () => {
  it('1: a run straight away from the start of the coil is never hit; 0.4 s late, at most 2 of 20', T, () => {
    const now = bar1({}, 0);
    const late = bar1({}, 0.4);
    console.log(`[dragon] bar 1: run at once hit ${hitsOf(now)}/${SEEDS} (${ends(now)}), 0.4 s late hit ${hitsOf(late)}/${SEEDS} (${ends(late)})`);
    expect(hitsOf(now)).toBe(0);
    expect(hitsOf(late)).toBeLessThanOrEqual(2);
  });

  it('2: keeping to his 5 m circle and only rolling, the best player is still hit in at least 14 of 20', SEARCH, () => {
    const b = bestRoller();
    console.log(`[dragon] bar 2: the best roller (${b.trigger} m, ${b.deg}°) is hit ${b.hits}/${SEEDS} (want ≥ 14); a roll is ${rollLength().toFixed(2)} m, the farthest from his spot ${b.far.toFixed(2)} m`);
    expect(b.far).toBeLessThan(CIRCLE + 0.05); // (he kept to his circle)
    expect(b.hits).toBeGreaterThanOrEqual(14);
  });

  it('3: a Phase step through it, then a run: at most 1 of 20; still Phase from its first flight step: never', T, () => {
    const step = bar3step({});
    const still = bar3still({});
    console.log(`[dragon] bar 3: Phase step hit ${hitsOf(step)}/${SEEDS} (${ends(step)}), still Phase hit ${hitsOf(still)}/${SEEDS} (${ends(still)})`);
    expect(step.every((d) => d.steps === 1), 'every duel had its Phase step').toBe(true);
    expect(still.every((d) => d.still === 1), 'every duel had its still Phase').toBe(true);
    expect(hitsOf(step)).toBeLessThanOrEqual(1);
    expect(hitsOf(still)).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Report rows: what the dragon does to other ways of playing. They print; only row e has a bar.
// ---------------------------------------------------------------------------
function report(label: string, ds: Duel[], more = ''): void {
  console.log(`[dragon-row] ${label}: hit ${hitsOf(ds)}/${SEEDS} (${ends(ds)})${more && ` · ${more}`}`);
  expect(ds.length).toBe(SEEDS);
  expect(ds.every((d) => d.end !== null), 'every dragon ended').toBe(true);
}
const burstOn = (ds: Duel[]): string => `burst on a wall ${ds.filter((d) => d.end === 'wall').length}`;

/** b: one roll as the best roller's, then a run straight away from its head. */
const rollThenRun = (b: BestRoller): Play => () => {
  const ready = answers(b.trigger);
  let rolled = false;
  return (m) => {
    if (rolled) return go(m.w, yawTo(m.view.line[0], m.w.player.pos));
    if (!ready(m)) return idle();
    rolled = true;
    return go(m.w, rollYaw(m, b.deg), ['dodge']);
  };
};

/** The yaw that runs round `mid` at `radius` m, `way` +1 / −1; off the ring it leans back toward it. */
function round(me: Vec3, mid: Vec3, radius: number, way: number): number {
  return yawTo(mid, me) + way * (Math.PI / 2 + clamp((distXZ(mid, me) - radius) * 0.8, -1, 1));
}
/** c: runs round a circle of 3 m from the start of the warning; his first step leads straight away from it. */
const circler: Play = () => (m) => {
  if (m.k < m.react) return idle();
  const f = forwardFromYaw(m.away + (side(m.seed) * Math.PI) / 2);
  return go(m.w, round(m.w.player.pos, at(m.start.x + f.x * 3, 0, m.start.z + f.z * 3), 3, side(m.seed)));
};

/** d: moves straight away with the stick pushed `stick` far, from the start of the warning. */
const stroller = (stick: number): Play => () => (m) => {
  if (m.k < m.react) return idle();
  const i = go(m.w, m.away);
  i.move = { x: 0, y: stick };
  return i;
};

/** e: swings at it the whole time (each stroke steps up to 0.8 m forward: that is the kit's, not his). */
const swinger: Play = () => (m) => {
  m.w.setCamera(yawTo(m.w.player.pos, m.view.line[0]));
  return m.w.input([], m.k % 7 === 0 ? ['attack'] : []);
};

/** f: the middle of a pillar 4 m beside him, for a dragon born straight opposite `away`. */
const pillarAt = (start: Vec3, away: number, seed: number): Vec3 => {
  const f = forwardFromYaw(away + (side(seed) * Math.PI) / 2);
  return at(start.x + f.x * 4, 0, start.z + f.z * 4);
};
const pillarSite: Site = (seed, bearing) => {
  const c = pillarAt(at(0, 0, 0), bearing + Math.PI, seed);
  return { level: flatLevel([solid(box3(c.x - 1, 0, c.z - 1, c.x + 1, 4, c.z + 1))]) };
};
/** f: from the start of the warning he runs to the pillar's far side as seen from its head, and round it as it comes. */
const pillarRunner: Play = () => (m) => {
  if (m.k < m.react) return idle();
  const RING = 2.4; // m from its middle: his body clears its corners
  const me = m.w.player.pos;
  const pillar = pillarAt(m.start, m.away, m.seed);
  const turn = angleDiff(yawTo(pillar, me), yawTo(m.view.line[0], pillar));
  if (Math.abs(turn) * RING > 0.4) return go(m.w, round(me, pillar, RING, Math.sign(turn)));
  return distXZ(me, pillar) > RING + 0.5 ? go(m.w, yawTo(me, pillar)) : idle();
};

/** g: one wall across his way, one along it, 4 m high; between the end of the first and the face of the second a way of 3 m.
 *  The dragon is born behind him, up to 0.3 rad to either side. */
const cornerSite: Site = (_seed, bearing) => ({
  level: flatLevel([solid(box3(-12, 0, 8, -1.5, 4, 8.6)), solid(box3(1.5, 0, 4, 2.1, 4, 15))]),
  bearing: Math.PI + (bearing - Math.PI) * 0.1,
});
/** g: starts with its flight (with the warning he would be far ahead of it), runs through and turns in behind the first wall. */
const cornerRunner: Play = () => {
  const way = [at(0, 0, 10.2), at(-70, 0, 10.2)];
  return (m) => {
    if (m.k < stepsOf(HUNT_DRAGON.coil) + m.react) return idle();
    if (way.length > 1 && distXZ(m.w.player.pos, way[0]) < 0.8) way.shift();
    return go(m.w, yawTo(m.w.player.pos, way[0]));
  };
};

/** h: a long wall 1 m behind his feet, the dragon born straight in front of him. */
const wallSite: Site = () => ({ level: flatLevel([solid(box3(-70, 0, -1.6, 70, 4, -1))]), bearing: 0 });
/** h: runs along the wall from the start of the warning. */
const wallRunner: Play = () => (m) => (m.k < m.react ? idle() : go(m.w, (side(m.seed) * Math.PI) / 2));

describe('rows', () => {
  it('a: starts running late', T, () => {
    for (const late of [0, 0.4, 0.8, 1.2, 1.5, 1.8]) report(`a. runs ${late} s after the warning begins`, bar1({}, late));
  });

  it('b: one roll, then runs', SEARCH, () => {
    const b = bestRoller();
    report(`b. one roll (${b.trigger} m, ${b.deg}°), then runs`, duels({}, rollThenRun(b)));
  });

  // (b's roller answers the head as it arrives, 1.4 m away: caught, accepted by the lead, since inside 5 m the head turns with him. One who rolls
  //  during the warning and then runs is only a late starter, and the late runner's bar is his)
  it('b2: rolls during the warning, then runs: at most 2 of 20', T, () => {
    const over: string[] = [];
    for (const [way, off] of [['away', 0], ['to the side', Math.PI / 2]] as const)
      for (const t of [0.1, 0.4, 0.8]) {
        const ds = duels({}, () => (m) => {
          const at0 = stepsOf(t) + m.react;
          if (m.k < at0) return idle();
          return m.k === at0 ? go(m.w, m.away + off * side(m.seed), ['dodge']) : go(m.w, m.away);
        });
        const label = `b2. rolls ${way} ${t} s into the warning, then runs`;
        report(label, ds);
        if (hitsOf(ds) > 2) over.push(`${label}: ${hitsOf(ds)}`);
      }
    expect(over).toEqual([]);
  });

  it('c: runs in a circle of 3 m', T, () => {
    const ds = duels({}, circler);
    report('c. runs in a circle of 3 m', ds, `nearest it came ${Math.min(...ds.map((d) => d.near)).toFixed(2)} m · each: ${ds.map((d) => `${d.end} ${d.near.toFixed(2)}`).join(', ')}`);
  });

  // The motor scales walkSpeed by the stick: below half it gives at most 1.75 m/s, from half on at least 4.25 m/s. No
  // stick gives 3.5 m/s, so the row is played on both sides of it.
  it('d: walks away', T, () => {
    for (const stick of [0.49, 0.51]) {
      const ds = duels({}, stroller(stick));
      report(`d. walks away, stick at ${stick}`, ds, `his speed ${Math.max(...ds.map((d) => d.top)).toFixed(2)} m/s`);
    }
  });

  it('e: stands and swings the sword at it: hit at least 19 of 20', T, () => {
    const ds = duels({}, swinger);
    report('e. stands and swings the sword', ds, `strokes ${Math.min(...ds.map((d) => d.swings))}–${Math.max(...ds.map((d) => d.swings))}`);
    expect(ds.every((d) => d.swings > 0), 'he swung in every duel').toBe(true);
    expect(hitsOf(ds)).toBeGreaterThanOrEqual(19);
  });

  it('f: runs round a pillar', T, () => {
    const ds = duels({}, pillarRunner, pillarSite);
    report('f. keeps a pillar between them', ds, burstOn(ds));
  });

  it('g: runs through a corner', T, () => {
    const ds = duels({}, cornerRunner, cornerSite);
    report('g. runs through a corner', ds, burstOn(ds));
  });

  it('h: runs along a wall at his back', T, () => {
    const ds = duels({}, wallRunner, wallSite);
    report('h. runs along a wall at his back', ds, burstOn(ds));
  });
});

describe('water, a deck, a plinth, his heels', () => {
  it('standing in ankle-deep water 3 m from its edge: never hit, every dragon goes out at the edge', T, () => {
    const ds = duels({}, () => idle, () => ({ level: pondLevel(0, 0) }));
    const past = ds.map((d) => POND - distXZ(d.last, at(0, 0, 0)));
    console.log(`[dragon] ankle-deep water: hit ${hitsOf(ds)}/${SEEDS} (${ends(ds)}), its head last seen ${Math.min(...past).toFixed(2)} to ${Math.max(...past).toFixed(2)} m past the edge`);
    expect(hitsOf(ds)).toBe(0);
    expect(ds.every((d) => d.end === 'water')).toBe(true);
    expect(Math.max(...past)).toBeLessThanOrEqual(0.2);
    expect(Math.min(...past)).toBeGreaterThan(-0.2); // (it did come up to the water)
  });

  it('a body in the water within reach of a head on the bank is not even asked about; born on water it ends on its first step of flight', T, () => {
    const p = at(0, 0, -(POND - 0.6));
    const w = arena([], p, { player: 'stub', level: pondLevel(0, 0) });
    w.run(0.2);
    let asked = 0;
    const d = make(at(0, 0, -12), 0, { mayHurt: () => (asked++, true) });
    let near = Infinity;
    for (let k = 0; k < 300 && d.alive(); k++) {
      near = Math.min(near, toLine(seen(d).line, p));
      tick(w, d, emptyInput(), p);
    }
    expect(d.endedBy()).toBe('water');
    expect(near).toBeLessThan(HUNT_DRAGON.halfWidth); // (its shape did cover him)
    expect([asked, fireHits(w)]).toEqual([0, 0]);

    const w2 = arena([], at(0, 0, 20), { player: 'stub', level: pondLevel(0, 0) });
    w2.run(0.2);
    const d2 = make(at(0, 0, 0), 0);
    let steps = 0;
    for (; steps < 300 && d2.alive(); steps++) tick(w2, d2, emptyInput(), at(0, 0, 20));
    console.log(`[dragon] in the water ${near.toFixed(2)} m from it: asked ${asked} times, hits ${fireHits(w)}; born on water: ended by ${d2.endedBy()} on step ${steps - 1} (flight starts on ${stepsOf(HUNT_DRAGON.coil)})`);
    expect(d2.endedBy()).toBe('water');
    expect(steps - 1).toBe(stepsOf(HUNT_DRAGON.coil));
  });

  it('a deck over that water: it flies along it, and a man on the deck does not stand in the river', T, () => {
    const TOP = 0.6;
    const row: string[] = [];
    for (const [name, z] of [['beyond the water', 8], ['over its middle', 0]] as const) {
      const w = arena([], at(0, TOP, z), { player: 'real', level: pondLevel(0, 0, [solid(box3(-2, 0.4, -14, 2, TOP, 14))]) });
      w.run(0.5);
      const d = make(at(0, TOP, -10), 0);
      let over = 0;
      for (let k = 0; k < 300 && d.alive(); k++) {
        const head = seen(d).line[0];
        const water = w.sim.physics.waterAt(head.x, head.z);
        if (water && water.depth > FIRE.waterDepth) over++;
        expect(head.y).toBeCloseTo(TOP, 6);
        tick(w, d);
      }
      row.push(`he stands ${name}: ${over} steps over the water, ended by ${d.endedBy()}`);
      expect(over, name).toBeGreaterThan(5);
      expect(d.endedBy(), name).toBe('hit');
    }
    console.log(`[dragon] deck: ${row.join(' · ')}`);
  });

  it('i: stands in the middle of a plinth of 3 × 3 m, 1 m high (report only)', T, () => {
    const ds = duels({}, () => idle, () => ({ level: flatLevel([solid(box3(-1.5, 0, -1.5, 1.5, 1, 1.5))]), stand: 1 }));
    report('i. stands on a plinth 1 m high', ds, `each: ${ds.map((d) => d.end).join(', ')}`);
  });

  it('at his heels: born 5 m behind a runner without a warning it never hits him, and never stalls', T, () => {
    let hits = 0, min = Infinity, max = 0, slowest = Infinity;
    const changes: number[] = [];
    for (let seed = 1; seed <= SEEDS; seed++) {
      const rng = new Rng(seed * 7919 + 13);
      const yaw = rng.range(0, Math.PI * 2);
      const yawError = rng.range(-0.2, 0.2);
      const w = arena([], at(0, 0, 0), { player: 'real', level: FLAT });
      w.run(0.5);
      for (let k = 0; k < stepsOf(0.5); k++) w.step(go(w, yaw)); // up to his full run
      const f = forwardFromYaw(yaw);
      const me = { ...w.player.pos };
      const d = make(at(me.x - f.x * 5, 0, me.z - f.z * 5), yaw + yawError, { numbers: { coil: 0 } });
      let changed = 0;
      for (let k = 0; k < stepsOf(HUNT_DRAGON.hunt) + 5; k++) {
        if (k) {
          const from = { ...w.player.pos };
          w.step(go(w, yaw));
          expect(distXZ(from, w.player.pos) / FIXED_DT, `seed ${seed}, step ${k}: his speed`).toBeCloseTo(MOVE.runSpeed, 2);
        }
        const was = seen(d);
        d.update(w.ctx()); // (it flies on its very first update: he is 5 m from its head then)
        const now = d.view();
        if (!now) break;
        slowest = Math.min(slowest, distXZ(was.line[0], now.line[0]) / FIXED_DT);
        const gap = distXZ(now.line[0], w.player.pos);
        min = Math.min(min, gap);
        max = Math.max(max, gap);
        if (k && was.striking !== now.striking) changed++;
      }
      hits += fireHits(w);
      changes.push(changed);
      expect(d.endedBy(), `seed ${seed}`).toBe('time');
    }
    console.log(`[dragon] at his heels: hits ${hits}/${SEEDS}, ${min.toFixed(2)}–${max.toFixed(2)} m from its head to him, its slowest step ${slowest.toFixed(2)} m/s, chase ↔ strike ${Math.min(...changes)}–${Math.max(...changes)} times a flight`);
    expect(hits).toBe(0);
    expect(slowest).toBeGreaterThanOrEqual(HUNT_DRAGON.strikeSpeed - 1e-6); // (it never hangs in the air)
    expect(max).toBeLessThan(HUNT_DRAGON.strikeRange + 0.2); // (nor falls behind)
  });
});

// Prints only. One test per row: each is a whole roller's search.
describe('sweep', () => {
  for (const strikeTurnRadius of [0.5, 0.7, 0.9])
    for (const strikeSpeed of [8, 10.5])
      it.runIf(!!ENV.DRAGON_SWEEP)(`strikeTurnRadius ${strikeTurnRadius}, strikeSpeed ${strikeSpeed}`, SEARCH, () => {
        const n: Numbers = { strikeTurnRadius, strikeSpeed };
        const b = bar2(n);
        console.log(`[dragon-sweep] strikeTurnRadius ${strikeTurnRadius} strikeSpeed ${strikeSpeed} · bar 1 at once ${hitsOf(bar1(n, 0))}/${SEEDS}, 0.4 s late ${hitsOf(bar1(n, 0.4))}/${SEEDS} · bar 2 best roller ${b.hits}/${SEEDS} (${b.trigger} m, ${b.deg}°) · bar 3 Phase step ${hitsOf(bar3step(n))}/${SEEDS}, still Phase ${hitsOf(bar3still(n))}/${SEEDS}`);
      });
});
