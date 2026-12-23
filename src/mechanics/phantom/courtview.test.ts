// A COURT's WHITES ARRIVE WHERE HE CAN SEE THEM (the Mechanics Lead; WHITE_ARRIVAL.courts, a second switch, off by default): their strikes
// open in his picture and are silent, as the hunters' and the road's. PER STRIKE: one that may open out of his picture
// (PhantomActor.blindStrike, once the court has struck nobody for PHANTOM_AI.courtBlindAfter) says so in its view from the step before
// its first warning until it is over, so its warnings are drawn.
import { afterEach, describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, Rng } from '../../core/math';
import { clearPath } from '../shared/hitbox';
import { arrivalRank, CHEST, WHITE_ARRIVAL } from './appear';
import { at, huntField, huntWorldReal, traceOf } from './huntkit';
import { PHANTOM_AI } from './phantom';
import { solid } from './testkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const BLIND_AFTER = PHANTOM_AI.courtBlindAfter;
afterEach(() => {
  Object.assign(WHITE_ARRIVAL, { inView: false, courts: false, marks: 0, onScreen: 0, fallbacks: 0, strikes: new Map(), kept: { lost: 0, waited: 0, noSpot: 0, leaves: 0 } });
  (PHANTOM_AI as B).courtBlindAfter = BLIND_AFTER;
});

const LEASH = box3(-20, -1, -12, 20, 8, 12);
const LONE = [at(-4, 0, 7), at(0, 0, 7.5), at(4, 0, 7)];
type Who = 'court' | 'road' | 'hunter' | 'plain';

/** the flat field with one group of whites (`who`), he among them; the real player */
function world(o: { unseen?: boolean; who?: Who; lone?: B[]; solids?: B[]; him: B; trigger?: B; activation?: boolean }) {
  const who = o.who ?? 'court', f = huntField({ spacing: 0, nest: false, pair: false, glade: false, lone: o.lone ?? LONE } as B) as B;
  if (o.solids) f.level.solids.push(...o.solids);
  if (who !== 'hunter') {
    delete f.level.hunts;
    for (const e of f.level.spawns.enemies) {
      delete e.ambush.hunt;
      e.groupId = 14;
      Object.assign(e.ambush, { at: o.trigger ?? at(0, 0, 0), radius: 14 }, who === 'court' ? { leash: LEASH } : {}, o.unseen ? { unseen: true } : {});
      if (who === 'plain') delete e.ambush;
    }
  }
  return huntWorldReal(f.level, o.him, 0, { activation: o.activation ?? true }) as B;
}

interface Strike { id: number; t: number; k: number; first: number; seen: boolean; warned: boolean; done: boolean }
interface Opts {
  seconds: number;
  yaw: (t: number) => number;
  him?: (t: number) => B;
  lone?: B[];
  solids?: B[];
  trigger?: B;
  /** which arrival places are allowed (default: all); `seen`: it is in his picture now */
  places?: (q: B, seen: boolean, t: number) => boolean;
  /** stop at the first strike */
  one?: boolean;
  /** before each step */
  before?: (w: B, k: number) => void;
  /** after each step */
  after?: (w: B, k: number) => void;
}
/** A court's fight with both switches on; the group is woken on step 6 (as its gate's alert wakes it). `t` counts from there. */
function fight(o: Opts) {
  WHITE_ARRIVAL.inView = WHITE_ARRIVAL.courts = true;
  const him = o.him ?? (() => at(0, 0, -4)), w = world({ lone: o.lone, solids: o.solids, him: him(0), trigger: o.trigger }), p = w.player, W = w.hunters as B[];
  const WAKE = 6, strikes: Strike[] = [], cues: { k: number; t: number; pos: B }[] = [];
  const says = new Map<number, boolean[]>(W.map((h) => [h.id, []])), seq = new Map<number, string[]>(W.map((h) => [h.id, []]));
  let inp = scriptedInput() as B, k = 0, t = 0;
  const seen = (q: B) => arrivalRank(w.sim.context(inp, FIXED_DT), p, q) !== null;
  if (o.places) for (const h of W) { const own = h.appearFilter.bind(h); h.appearFilter = (...a: B[]) => ((g) => (q: B) => g(q) && o.places!(q, seen(q), t))(own(...a)); }
  w.sim.events.on('ambush', (e: B) => cues.push({ k, t, pos: { ...e.pos } }));
  w.sim.events.on('enemyTelegraph', (e: B) => {
    if (!says.has(e.enemyId)) return;
    // (its first warning: the cue of a return, played at this very place within the last 4 s; else its portal or its tell, now)
    const cue = cues.filter((c) => k - c.k < 240 && Math.hypot(c.pos.x - e.pos.x, c.pos.y - e.pos.y, c.pos.z - e.pos.z) < 0.01).pop();
    strikes.push({ id: e.enemyId, t, k, first: cue?.k ?? k, seen: seen(e.pos), warned: false, done: false });
  });
  for (; k < WAKE + o.seconds * 60 && !(o.one && strikes.length && k > strikes[0].k + 150); k++) {
    t = Math.max(0, (k - WAKE) / 60);
    const a = o.yaw(t), q = him(t);
    Object.assign(p.pos, q);
    Object.assign(p.vel, at(0, 0, 0));
    p.health.hp = p.health.max = 1e6;
    inp = scriptedInput([], [], [], a);
    inp.cameraPos = { x: q.x - Math.sin(a) * 6.3, y: q.y + 2.6, z: q.z - Math.cos(a) * 6.3 };
    inp.aimDir = { x: Math.sin(a) * 0.99, y: -0.15, z: Math.cos(a) * 0.99 };
    if (k === WAKE) W[0].notice(w.sim.context(inp, FIXED_DT), { ...p.pos }, 'group');
    o.before?.(w, k);
    w.step(inp);
    for (const h of W) {
      says.get(h.id)!.push(h.view().arrivesInView === true);
      seq.get(h.id)!.push(h.seq);
    }
    o.after?.(w, k);
  }
  for (const s of strikes) {
    const said = says.get(s.id)!, was = seq.get(s.id)!;
    let end = s.k;
    while (end < was.length && ['tell', 'leap', 'recover'].includes(was[end])) end++;
    s.done = end < was.length;
    s.warned = s.first > 0 && said.slice(s.first - 1, end).every((v) => !v);
  }
  return { w, W, strikes, cues, says, seq, silent: strikes.filter((s) => !s.seen && !s.warned) };
}
const count = (l: Strike[]) => `${l.length} strikes, ${l.filter((s) => s.seen).length} in his picture, ${l.filter((s) => !s.seen).length} out of it, ${l.filter((s) => !s.seen && s.warned).length} of those warned of`;

/** courtinview.test.ts's fight: 25 s round a pillar, 45 s out of reach on it, 15 s down again; his camera behind him, turning */
function pillar(o: { inView: boolean; courts: boolean; who: Who; seconds?: number }) {
  Object.assign(WHITE_ARRIVAL, { inView: o.inView, courts: o.courts });
  const TOP = 3.5, w = world({ who: o.who, solids: [solid(box3(-1, 0, -1, 1, TOP, 1))], him: at(0, 0, -4) }), p = w.player, frames: string[] = [];
  let opens = 0, says = 0;
  w.sim.events.on('teleport', (e: B) => void (e.phase === 'appear' && opens++));
  for (let k = 0; k < (o.seconds ?? 85) * 60; k++) {
    const t = k / 60, u = t * 0.6, up = t >= 25 && t < 70, a = up ? 0.3 * t : -u;
    const q = up ? at(0.6, TOP + 0.001, 0) : at(-Math.sin(u) * 4, 0, -Math.cos(u) * 4);
    Object.assign(p.pos, up ? q : { x: q.x, z: q.z }, t >= 70 && t < 70.02 ? { y: 0 } : {});
    p.health.hp = p.health.max = 1e6;
    const inp = scriptedInput([], [], [], a) as B;
    inp.cameraPos = { x: p.pos.x - Math.sin(a) * 6.3, y: p.pos.y + 2.6, z: p.pos.z - Math.cos(a) * 6.3 };
    w.step(inp);
    for (const h of w.hunters as B[]) if (h.view().arrivesInView) says++;
    frames.push(traceOf(w.hunters));
  }
  return { frames, opens, says };
}
const differ = (a: string[], b: string[]) => a.findIndex((x, i) => x !== b[i]);

describe('a court’s whites arrive where he can see them (WHITE_ARRIVAL.courts)', () => {
  // (without the second switch in the class rule, `inView` alone would change the court's fight, and its views would say so)
  it('1. `courts` off: 85 s of a court’s fight are the same with `inView` on and off, and no view says it arrives in his picture; `courts` on, they are not', () => {
    const off = pillar({ inView: false, courts: false, who: 'court' }), on = pillar({ inView: true, courts: false, who: 'court' }), both = pillar({ inView: true, courts: true, who: 'court', seconds: 30 });
    console.log(`[court view] off: ${off.opens} portals, first difference ${differ(on.frames, off.frames)}; with courts on it is step ${differ(both.frames, off.frames)}`);
    expect(off.opens).toBeGreaterThan(3);
    expect(differ(on.frames, off.frames)).toBe(-1);
    expect(on.says).toBe(0);
    expect(differ(both.frames, off.frames)).toBeGreaterThan(0);
    expect(both.says).toBeGreaterThan(0);
  }, 600_000);

  // (with `blindStrike` set only as its portal opens, or its cue played on the step that chose it, the view of the step before still says
  // "in his picture": every blind strike would be counted silent here)
  it('2. every strike of 20 fights, his camera turning: in his picture, or warned of from the step before its first warning to its end', () => {
    const all: Strike[] = [], silent: string[] = [];
    for (let seed = 1; seed <= 20; seed++) {
      const r = new Rng(seed), rate = (r.chance(0.5) ? 1 : -1) * r.range(0.3, 1.5), a0 = r.range(-Math.PI, Math.PI), u0 = r.range(-Math.PI, Math.PI), walk = r.range(0.2, 0.7);
      // (every other fight: for 20 s he stands still and looks one way, and no place in his picture is free)
      const still = seed % 2 === 0, clock = (t: number) => (still && t > 10 ? 10 + Math.max(0, t - 30) : t);
      const f = fight({
        seconds: 45,
        yaw: (t) => a0 + rate * clock(t),
        him: (t) => at(Math.sin(u0 + walk * clock(t)) * 4, 0, Math.cos(u0 + walk * clock(t)) * 4),
        places: (_q, seen, t) => !(still && t > 10 && t < 30 && seen),
      });
      const done = f.strikes.filter((s) => s.done);
      all.push(...done);
      for (const s of f.silent) if (s.done) silent.push(`seed ${seed}, ${s.t.toFixed(2)} s, white ${s.id}`);
    }
    console.log(`[court view] 20 fights: ${count(all)}`);
    expect(silent).toEqual([]);
    expect(all.filter((s) => s.seen).length).toBeGreaterThan(20);
    expect(all.filter((s) => !s.seen).length).toBeGreaterThan(0);
  }, 900_000);

  // (without the blind clock no strike would ever begin here: nothing in his picture is valid for as long as he stands there)
  it('3. he faces a wall in a corner, nothing in his picture valid, 12 facings: a strike begins within 15 s, out of his picture, warned of', () => {
    const him = at(18.8, 0, 10.8), out: string[] = [];
    for (let i = 0; i < 12; i++) {
      const yaw = (i * Math.PI) / 22; // (from the wall north of him round to the one east of him)
      const f = fight({
        seconds: 17, one: true, yaw: () => yaw, him: () => him, trigger: at(14, 0, 4), lone: [at(10, 0, 0), at(14, 0, -2), at(6, 0, 4)],
        solids: [solid(box3(-22, 0, 12, 22, 6, 13)), solid(box3(20, 0, -14, 21, 6, 12))],
        places: (_q, seen) => !seen, // (the strips along the walls that his picture still shows)
      });
      const s = f.strikes[0];
      out.push(s ? s.t.toFixed(1) : 'none');
      expect(s, `facing ${yaw.toFixed(2)}`).toBeDefined();
      expect([s.t <= 15, s.seen, s.warned], `facing ${yaw.toFixed(2)}: ${s.t.toFixed(2)} s`).toEqual([true, false, true]);
    }
    console.log(`[court view] in the corner, first strike at ${out.join(' ')} s`);
  }, 600_000);

  // (without the check at its portal it would open silently behind him; with withdrawnMin started afresh its next cue would be 3 s away)
  it('4. he turns away between the cue and the opening: nothing opens there, and it asks again within 1.5 s', () => {
    (PHANTOM_AI as B).courtBlindAfter = 1e9; // (no blind strike: only the rule for one in view)
    let sent = -1, cued = -1, refused = -1, again = -1, turned = false, place: B = null;
    const f = fight({
      seconds: 25, lone: [at(0, 0, 7.5)], yaw: () => (turned ? Math.PI : 0),
      before: (w, k) => {
        const h = w.hunters[0];
        if (sent < 0 && k > 12 && h.seq === 'none' && h.awareness() === 'alert') (h.perchOut(w.sim.context(scriptedInput(), FIXED_DT)), (sent = k)); // (it withdraws)
      },
      after: (w, k) => {
        const h = w.hunters[0];
        if (sent < 0) return;
        if (cued < 0 && h.perchReturn) (cued = k), (turned = true), (place = { ...h.appearAt });
        else if (cued >= 0 && refused < 0 && h.perchWait) refused = k;
        else if (refused >= 0 && again < 0 && h.perchReturn) again = k;
      },
    });
    const near = f.strikes.filter((s) => s.k > cued && s.k <= refused);
    console.log(`[court view] sent away at step ${sent}, cue ${cued}, called off ${refused}, asked again and cued ${again}; then ${count(f.strikes)}`);
    expect(sent).toBeGreaterThan(0);
    expect(place).toBeTruthy();
    expect([cued > sent, refused - cued >= 48, near.length]).toEqual([true, true, 0]);
    expect(again).toBeGreaterThan(refused);
    expect(again - refused).toBeLessThanOrEqual(90);
    expect(f.silent).toEqual([]);
    expect(f.strikes.filter((s) => s.k > again).length, 'and it does strike').toBeGreaterThan(0);
  }, 300_000);

  // (without "one at a time" all three would choose a blind place in the same second)
  it('5a. two members never make a blind strike at once', () => {
    let most = 0;
    const began = new Set<number>(), was = new Map<number, boolean>();
    const f = fight({
      seconds: 60, yaw: () => 0, places: (_q, seen) => !seen,
      after: (w, k) => {
        most = Math.max(most, w.hunters.filter((h: B) => h.blindStrike).length);
        for (const h of w.hunters as B[]) (h.blindStrike && !was.get(h.id) && began.add(k), was.set(h.id, h.blindStrike));
      },
    });
    console.log(`[court view] nothing in view for 60 s: ${began.size} blind strikes chosen, at most ${most} at once; ${count(f.strikes)}`);
    expect(began.size).toBeGreaterThan(2);
    expect(most).toBe(1);
    expect(f.silent).toEqual([]);
  }, 300_000);

  // (without the reset the court would go blind 7 s after it rose, however often he had been struck in view)
  it('5b. a strike in his picture starts the blind clock again', () => {
    const at0: number[] = [], after: number[] = [];
    let n = 0, prev = 0, strikes = 0;
    const f = fight({
      seconds: 20, yaw: () => 0,
      before: (w, k) => { if (k === 0) w.sim.events.on('enemyTelegraph', () => strikes++); prev = w.hunters[0].blindClock; },
      after: (w) => { if (strikes > n) ((n = strikes), at0.push(prev), after.push(w.hunters[0].blindClock)); },
    });
    console.log(`[court view] the clock before and after each strike: ${at0.map((a, i) => `${a.toFixed(2)} → ${after[i].toFixed(2)}`).join(', ')}; ${count(f.strikes)}`);
    expect(f.strikes[0]?.seen).toBe(true);
    expect(at0[0]).toBeGreaterThan(0.5);
    expect(Math.max(...after)).toBeLessThan(0.05);
  }, 300_000);

  // (with "any place" asked at once when the clock is due, it would arrive out of his picture although one in it is free)
  it('5d. the blind clock due all the time, places everywhere: it still strikes in his picture', () => {
    (PHANTOM_AI as B).courtBlindAfter = 0;
    const f = fight({ seconds: 40, yaw: () => 0 });
    console.log(`[court view] always due, he looks one way: ${count(f.strikes)}`);
    expect(f.strikes.length).toBeGreaterThan(3);
    expect(f.strikes.filter((s) => !s.seen).length).toBe(0);
    expect(f.silent).toEqual([]);
  }, 300_000);

  // (a clock that ran anyway would let a court he has just entered, or come back to, strike blind at once)
  it('5c. the blind clock stands still before the group has risen and while he is outside the box', () => {
    WHITE_ARRIVAL.inView = WHITE_ARRIVAL.courts = true;
    const w = world({ him: at(18, 0, 0), trigger: at(14, 0, 0), lone: [at(-8, 0, 7), at(-10, 0, 0)] }), h = w.hunters[0], p = w.player;
    let inp = scriptedInput() as B;
    const run = (s: number, x: number) => {
      for (let i = 0; i < Math.round(s * 60); i++) {
        Object.assign(p.pos, at(x, 0, 0));
        p.health.hp = p.health.max = 1e6;
        inp = scriptedInput();
        inp.cameraPos = { x, y: 2.6, z: -6.3 };
        w.step(inp);
      }
      return h.blindClock as number;
    };
    const asleep = run(2, 18); // (he stands where the level put him: the road trigger waits for him to move)
    expect(h.awareness()).toBe('unaware');
    h.notice(w.sim.context(inp, FIXED_DT), { ...p.pos }, 'group');
    const up = run(0.4, 18), out = run(0.5, 22), back = run(0.4, 18);
    console.log(`[court view] the clock: asleep ${asleep.toFixed(2)}, 0.4 s up ${up.toFixed(2)}, 0.5 s outside ${out.toFixed(2)}, 0.4 s back ${back.toFixed(2)}`);
    expect(asleep).toBe(0);
    expect(up).toBeGreaterThan(0.3);
    expect(out).toBeCloseTo(up, 6);
    expect(back).toBeGreaterThan(out + 0.3);
  });

  // (with a probe that counts any place, as with `courts` off, a white whose only places lie behind his camera is never sent away and
  // never strikes: it would stand in his line for the whole stretch)
  it('6. places only behind his camera: no white stands in his clear line for over 2.5 s of any stretch over 9 s without a strike', () => {
    (PHANTOM_AI as B).courtBlindAfter = 12; // (so that there are such stretches)
    const line = new Map<number, number[]>(), SECONDS = 60;
    const f = fight({
      seconds: SECONDS, yaw: () => 0, places: (_q, seen) => !seen,
      after: (w, k) => {
        const p = w.player, ctx = w.sim.context(scriptedInput(), FIXED_DT);
        for (const h of w.hunters as B[])
          if (h.awareness() !== 'unaware' && h.seq === 'none' && h.alive() && !h.view().untargetable && clearPath(ctx, { x: p.pos.x, y: p.pos.y + CHEST, z: p.pos.z }, h.bounds())) line.set(h.id, [...(line.get(h.id) ?? []), k]);
      },
    });
    const ends = [6, ...f.strikes.map((s) => s.k), 6 + SECONDS * 60], out: string[] = [];
    let worst = 0, long = 0;
    for (let i = 1; i < ends.length; i++) {
      if (ends[i] - ends[i - 1] <= 9 * 60) continue;
      long++;
      const most = Math.max(0, ...[...line.values()].map((l) => l.filter((k) => k >= ends[i - 1] && k < ends[i]).length / 60));
      worst = Math.max(worst, most);
      out.push(`${((ends[i] - ends[i - 1]) / 60).toFixed(1)} s: ${most.toFixed(2)}`);
    }
    console.log(`[court view] stretches without a strike, and the longest one white stood in his line: ${out.join(', ')}`);
    expect(long).toBeGreaterThan(0);
    expect(worst).toBeLessThanOrEqual(2.5);
  }, 300_000);

  // (without `postSeen` / `blindRise` its view says "in his picture" as it rises behind him: no sign of it would be drawn)
  for (const behind of [true, false])
    it(`8. the group's first rising, unseen until then, ${behind ? 'behind him: its view does not say it is seen, from the step before to its end' : 'before his eyes: silent'}`, () => {
      WHITE_ARRIVAL.inView = WHITE_ARRIVAL.courts = true;
      const w = world({ him: at(0, 0, -4), unseen: true }), p = w.player, W = w.hunters as B[], yaw = behind ? Math.PI : 0;
      const says = new Map<number, boolean[]>(W.map((h) => [h.id, []])), rises: { id: number; k: number; seen: boolean }[] = [];
      let inp = scriptedInput() as B, k = 0;
      w.sim.events.on('teleport', (e: B) => void (e.phase === 'appear' && !rises.some((r) => r.id === e.actorId) && rises.push({ id: e.actorId, k, seen: arrivalRank(w.sim.context(inp, FIXED_DT), p, e.to) !== null })));
      for (; k < 90; k++) {
        const q = at(0, 0, -4);
        Object.assign(p.pos, q);
        p.health.hp = p.health.max = 1e6;
        inp = scriptedInput([], [], [], yaw);
        inp.cameraPos = { x: q.x - Math.sin(yaw) * 6.3, y: 2.6, z: q.z - Math.cos(yaw) * 6.3 };
        inp.aimDir = { x: Math.sin(yaw) * 0.99, y: -0.15, z: Math.cos(yaw) * 0.99 };
        if (k === 20) W[0].notice(w.sim.context(inp, FIXED_DT), { ...p.pos }, 'group');
        w.step(inp);
        for (const h of W) says.get(h.id)!.push(h.view().arrivesInView === true);
      }
      const said = rises.map((r) => ({ ...r, says: says.get(r.id)!.slice(r.k - 1, r.k + 20) }));
      console.log(`[court view] first risings ${behind ? 'behind him' : 'before him'}: ${said.map((r) => `${r.id} at step ${r.k}, in his picture ${r.seen}, its view says so in ${r.says.filter(Boolean).length} of ${r.says.length} steps`).join('; ')}`);
      expect(rises.length).toBe(W.length);
      for (const r of said) {
        expect(r.seen).toBe(!behind);
        expect(r.says.every((v) => v === !behind), `white ${r.id}`).toBe(true);
      }
    });

  // (a rule keyed on the switch alone, not on `ambush.leash`, would change them)
  for (const who of ['hunter', 'road', 'plain'] as Who[])
    it(`7. ${who}: the same with \`courts\` on and off`, () => {
      const off = pillar({ inView: true, courts: false, who, seconds: 45 }), on = pillar({ inView: true, courts: true, who, seconds: 45 });
      expect(off.opens).toBeGreaterThan(1);
      expect(differ(on.frames, off.frames)).toBe(-1);
      expect(on.says).toBe(off.says);
    }, 300_000);
});
