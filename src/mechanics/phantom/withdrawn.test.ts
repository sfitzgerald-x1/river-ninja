// A COURT's WHITES WITHDRAW (`ambush.leash` groups; the Mechanics Lead's ruling for the palace): with no place to arrive at him
// from, a risen white goes out of sight, untouchable, still hunting him — its gate waits for it and he wins no hearts back — and
// comes back only from a real place, by a marked arrival, announced by the `ambush` cue, not before 3 s.
import { afterEach, describe, expect, it } from 'vitest';
import { BarredGates, holdsCourt, OUT_S } from '../../core/barredGates';
import { FIXED_DT, type EnemySpawn, type Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3 } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { clearPath } from '../shared/hitbox';
import { anyEngaged, regenSuppressed } from '../shared/engagement';
import { PHANTOM } from '../shared/tuning';
import { COURT_RETURN, PHANTOM_AI } from './phantom';
import { at, flatLevel, setup as rawSetup, solid, spawn } from './testkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
type Amb = NonNullable<EnemySpawn['ambush']>;
const COURT = box3(-40, -1, -10, 40, 8, 10);
/** a 2 × 2 m pillar, 3.5 m high, in the court: from the ground nothing of theirs reaches him on it, and his throws reach them */
const TOP = 3.5;
const trio = (amb: Partial<Amb> = {}) => [[141, -4], [142, 0], [143, 4]].map(([id, x]) => spawn(id, at(x, 0, 6), 0, 'phantom', { groupId: 14, ambush: { at: at(0, 0, 0), radius: 14, leash: COURT, ...amb } }));
function court(spawns: EnemySpawn[], gate = false) {
  const l = flatLevel([solid(box3(-1, 0, -1, 1, TOP, 1))]) as Level;
  l.spawns = { ...l.spawns, enemies: spawns };
  if (gate) l.barredGates = [{ id: 3, bar: [box3(-41, 0, -10.5, -39, 4, -10)], court: box3(-40, -0.5, -10, 40, 3, 10), groups: [14] }];
  const w = rawSetup(spawns, at(0, 0, -58), l) as B;
  w.step();
  return w;
}
const stand = (w: B, x: number, y: number, z: number) => (Object.assign(w.player.pos, { x, y, z }), Object.assign(w.player.vel, at(0, 0, 0)), (w.player.health.hp = 5));
const up = (w: B) => stand(w, 0.6, TOP + 0.001, 0);
const run = (w: B, s: number, hold: () => void, each?: () => void) => {
  for (let i = 0; i < Math.round(s * 60); i++) (hold(), w.step(), each?.());
};
/** when each one now withdrawn withdrew */
const away = new Map<number, number>();
const note = (w: B) => (w.phantoms as B[]).forEach((h) => h.withdrawn() && !away.has(h.id) && away.set(h.id, w.sim.time));
/** (shut) s each of them stood in his throwing line meanwhile */
const open = new Map<number, number>();
/** risen and fighting on the ground, then he is on the pillar until every one of them has withdrawn; how long that took */
function shut(w: B) {
  run(w, 4, () => stand(w, 0, 0, -5));
  expect(w.phantoms.every((h: B) => h.awareness() !== 'unaware')).toBe(true);
  // (one at the pillar's foot, out of his sight and of his throws, is in no hurry: what counts is how long he could have hit it)
  let t = 0;
  open.clear();
  away.clear();
  for (; t < 60 && !w.phantoms.every((h: B) => h.withdrawn()); t += 1 / 60) {
    run(w, 1 / 60, () => up(w), () => note(w));
    for (const h of w.phantoms as B[]) if (h.alive() && clearPath(w.ctx(), { x: w.player.pos.x, y: w.player.pos.y + 0.9, z: w.player.pos.z }, h.bounds())) open.set(h.id, (open.get(h.id) ?? 0) + 1 / 60);
  }
  expect(w.phantoms.every((h: B) => h.withdrawn()), 'all withdrawn').toBe(true);
  run(w, 0.9, () => up(w)); // (the last one's vanish, 0.35 s, and its 0.5 s unseen play out: from then its place is its post)
  return t;
}

afterEach(() => void (COURT_RETURN.hidden = true));
/** every cue, and every portal opened by one of them with what it is */
const watch = (w: B) => {
  const cues: B[] = [], opens: B[] = [];
  w.sim.events.on('ambush', (e: B) => cues.push({ t: w.sim.time, ...e.pos }));
  w.sim.events.on('teleport', (e: B) => e.phase === 'appear' && opens.push({ t: w.sim.time, id: e.actorId, ...e.to }));
  return { cues, opens };
};
const back = (h: B) => h.alive() && !h.withdrawn() && h.seq === 'none' && !h.view().untargetable;

describe('NEVER FOR EVER (the Captain): with no arrival spot at all a court’s white comes back on foot', () => {
  // (the final review, on 65a3d877: a first rise that was blocked went into its hold without the clock, and stayed away for good)
  for (const nowhere of [false, true])
    it(`ITS VERY FIRST PORTAL ${nowhere ? 'finds nowhere to open' : 'is blocked: he phases onto its mark before it is solid'}, then he rests where no strike reaches him: it is back within 33 s all the same, the gate shut, no heart back`, () => {
      const w = court([spawn(142, at(0, 0, 6), 0, 'phantom', { groupId: 14, ambush: { at: at(0, 0, 0), radius: 14, leash: COURT, unseen: true } })], true);
      const gates = new BarredGates(w.sim, { warn: () => undefined }), h = w.phantoms[0] as B;
      const real = h.spotOk;
      if (nowhere) h.spotOk = () => false;
      // (a mark opens at least 4.5 m from him and is solid 0.23 s later: too soon for a sprint, not for one phase step onto it)
      let marked = 0;
      stand(w, 0, 0, 1.4);
      for (let i = 0; i < 600 && !h.perchWait; i++) {
        if (!nowhere && h.appearAt) marked++;
        stand(w, 0, 0.001, marked > 5 ? 5.7 : 1.4);
        w.step();
      }
      h.spotOk = real;
      expect(h.perchWait, 'its first rise was refused and it holds').toBe(true);
      expect(marked > 0).toBe(!nowhere);
      expect([h.perchOuts, h.bodyPresent()], 'it has never withdrawn from a fight, and never stood there').toEqual([0, false]);
      const t0 = w.sim.time, { cues, opens } = watch(w);
      let came = Infinity;
      for (let i = 0; i < 45 * 60 && came === Infinity; i++) {
        up(w);
        w.step();
        gates.step();
        expect(gates.isOpen(3)).toBe(false);
        if (back(h)) came = w.sim.time - t0;
      }
      console.log(`[first] ${nowhere ? 'nowhere to rise' : 'mark blocked'}: back after ${came.toFixed(2)} s; cues ${cues.length}, portals ${opens.length}`);
      expect(came).toBeLessThanOrEqual(33);
      expect(opens[opens.length - 1].t - cues[cues.length - 1].t).toBeGreaterThanOrEqual(0.8 - 1e-6);
      expect(regenSuppressed(w.ctx(), w.player) || anyEngaged(w.ctx(), w.player)).toBe(true);
    });
  it('no spot anywhere near him, he inside, the gate shut: each stands in the court again 31.3 s after withdrawing (31.6 at most), cue at least 0.8 s before its portal; the gate still shut, no heart back', () => {
    const w = court(trio(), true), gates = new BarredGates(w.sim, { warn: () => undefined });
    shut(w);
    const { cues, opens } = watch(w);
    const at0 = new Map<number, number>(), off = new Map(away);
    let free = 0;
    run(w, 34, () => up(w), () => {
      gates.step();
      if (!regenSuppressed(w.ctx(), w.player)) free++;
      for (const h of w.phantoms as B[]) if (!at0.has(h.id) && back(h)) at0.set(h.id, w.sim.time - off.get(h.id)!);
    });
    console.log(`[post] back on foot (${(w.phantoms as B[]).map((h) => h.returnStep).join(', ')}) ${[...at0].map(([id, q]) => `#${id} ${q.toFixed(2)} s`).join(' ')} after withdrawing; steps he could heal ${free}`);
    expect(at0.size).toBe(3);
    for (const q of at0.values()) expect(q).toBeLessThanOrEqual(31.6);
    for (const o of opens) expect(cues.some((c) => c.x === o.x && c.z === o.z && o.t - c.t >= 0.8 - 1e-9 && o.t - c.t < 2), `#${o.id} announced`).toBe(true);
    expect([gates.isOpen(3), free]).toEqual([false, 0]);
  }, 120_000);

  it('he rests up there 130 s: each comes back out of his sight and holds there, none in his clear line for over 1.5 s in all; the gate stays shut', () => {
    const w = court(trio(), true), gates = new BarredGates(w.sim, { warn: () => undefined });
    shut(w);
    const inLine = new Map<number, number[]>(), most = new Map<number, number>(), shows = new Map<number, number>(), was = new Map<number, boolean>();
    let total = 0;
    run(w, 130, () => up(w), () => {
      gates.step();
      for (const h of w.phantoms as B[]) {
        if (was.get(h.id) && !h.withdrawn()) shows.set(h.id, (shows.get(h.id) ?? 0) + 1);
        was.set(h.id, h.withdrawn());
        const l = inLine.get(h.id) ?? [];
        if (h.alive() && clearPath(w.ctx(), { x: w.player.pos.x, y: w.player.pos.y + 0.9, z: w.player.pos.z }, h.bounds())) (l.push(w.sim.time), total++);
        while (l.length && l[0] < w.sim.time - 9) l.shift();
        inLine.set(h.id, l);
        most.set(h.id, Math.max(most.get(h.id) ?? 0, l.length / 60));
      }
    });
    console.log(`[post] resting 130 s: returns ${[...shows].map(([id, q]) => `#${id} ×${q}`).join(' ')}; the most in his line in any 9 s ${[...most].map(([id, q]) => `#${id} ${q.toFixed(2)} s`).join(' ')}; in all ${(total / 60).toFixed(1)} s`);
    for (const q of most.values()) expect(q).toBeLessThanOrEqual(2.5); // (the sweep's limit)
    for (const id of [141, 142, 143]) expect(shows.get(id) ?? 0).toBeGreaterThanOrEqual(1);
    expect(total / 60).toBeLessThanOrEqual(1.5);
    expect((w.phantoms as B[]).every((h) => h.alive() && !h.withdrawn()), 'on their feet in the court').toBe(true);
    expect(gates.isOpen(3)).toBe(false);
  }, 120_000);

  it('no place to stand on foot when its time comes, its post blocked too: it stays away, and tries again every 3 s (withdrawnMin)', () => {
    const w = court([trio()[1]]), h = w.phantoms[0];
    shut(w);
    const { cues } = watch(w);
    const t0 = away.get(h.id)!, q = { ...h.post };
    w.sim.physics.setDynamicSolids([solid(box3(q.x - 1, 0, q.z - 1, q.x + 1, 12, q.z + 1))]); // (no place on its top either)
    const find = h.postOk;
    h.postOk = () => false; // (nor anywhere else)
    run(w, 40, () => up(w));
    expect([cues.length, h.withdrawn()]).toEqual([0, true]);
    w.sim.physics.setDynamicSolids([]);
    h.postOk = find;
    let t = 0;
    for (; t < 40 && !back(h); t += 1 / 60) run(w, 1 / 60, () => up(w));
    expect(w.sim.time - t0).toBeGreaterThanOrEqual(40);
    expect(w.sim.time - t0).toBeLessThanOrEqual(44.8);
  }, 60_000);

  it('EVERY return cancelled (a place keeps turning up at its cue and is gone as the portal opens): the 30 s run on, and it is back on foot within 33 s', () => {
    const w = court([trio()[1]], true), h = w.phantoms[0], gates = new BarredGates(w.sim, { warn: () => undefined });
    shut(w);
    const { cues, opens } = watch(w), t0 = away.get(h.id)!;
    // (down on the floor, where it finds a place; at every cue he is up on the pillar until its portal should have opened)
    for (let k = 0; k < 40 * 60 && !back(h); k++) {
      const since = cues.length ? w.sim.time - cues[cues.length - 1].t : 9;
      run(w, 1 / 60, () => (since < 1.5 ? up(w) : stand(w, 0, 0, -5)), () => gates.step());
    }
    console.log(`[post] every return cancelled: ${cues.length} cues, ${opens.length} portals; back ${(w.sim.time - t0).toFixed(2)} s after withdrawing, ${Math.hypot(h.pos.x - h.post.x, h.pos.z - h.post.z).toFixed(2)} m from its post`);
    expect(cues.length).toBeGreaterThan(4);
    expect(opens.length).toBe(1);
    expect(h.returnStep).not.toBeNull();
    expect(w.sim.time - t0).toBeLessThanOrEqual(33);
    expect(gates.isOpen(3)).toBe(false);
  }, 60_000);

  it('he waits for it at its post and NO strike of any kind exists: standing on it or 3 m beside it, it comes out of his sight, is in his clear line for at most 1.6 s (its portal’s 0.5 s, then 1.0 s), and strikes nobody', () => {
    for (const beside of [0, 3]) {
      const w = court([trio()[1]]), h = w.phantoms[0], hits: number[] = [], tells: number[] = [];
      shut(w);
      const { cues, opens } = watch(w);
      h.appearFilter = () => () => false; // (no arrival spot in its court, and no ground its leap may land on)
      w.sim.events.on('hit', (e: B) => e.targetId === w.player.id && hits.push(w.sim.time));
      w.sim.events.on('enemyTelegraph', () => tells.push(w.sim.time));
      let line = 0;
      run(w, away.get(h.id)! + 38 - w.sim.time, () => stand(w, h.post.x + beside, 0.001, h.post.z), () => {
        if (h.alive() && clearPath(w.ctx(), { x: w.player.pos.x, y: w.player.pos.y + 0.9, z: w.player.pos.z }, h.bounds())) line += 1 / 60;
      });
      console.log(`[post] no strike at all, he ${beside ? `${beside} m beside` : 'on'} its post: cues ${cues.length}, portals ${opens.length}, cuts ${hits.length}, in his line ${line.toFixed(2)} s, withdrawn again ${h.withdrawn()}`);
      expect([cues.length > 0, opens.length > 0, tells.length, hits.length]).toEqual([true, true, 0, 0]);
      expect(line).toBeLessThanOrEqual(1.6);
    }
  }, 60_000);

  it('a post in his clear line gives way to a place on its floor that is not (COURT_RETURN.hidden), and it keeps its wounds', () => {
    expect(COURT_RETURN.hidden).toBe(true);
    for (const hidden of [false, true]) {
      COURT_RETURN.hidden = hidden;
      const w = court([trio()[1]]), h = w.phantoms[0];
      shut(w);
      const { opens } = watch(w);
      const t0 = away.get(h.id)!;
      h.health.hp = 10;
      for (let k = 0; k < 40 * 60 && !opens.length; k++) run(w, 1 / 60, () => up(w));
      expect([opens.length, h.hp()]).toEqual([1, 10]);
      expect(opens[0].t - t0).toBeLessThanOrEqual(31.1);
      const o = opens[0], seen = clearPath(w.ctx(), { x: w.player.pos.x, y: w.player.pos.y + 0.9, z: w.player.pos.z }, box3(o.x - 0.35, o.y, o.z - 0.35, o.x + 0.35, o.y + 1.7, o.z + 0.35));
      console.log(`[post] hidden ${hidden}: back at (${o.x.toFixed(1)}, ${o.y.toFixed(1)}, ${o.z.toFixed(1)}), ${seen ? 'in' : 'out of'} his line`);
      expect(seen).toBe(!hidden);
      expect(Math.hypot(o.x - h.post.x, o.z - h.post.z) < 0.05).toBe(!hidden);
    }
  }, 60_000);

  it('back out of his sight and with no strike on him it holds its place; he comes down: it strikes him within 9 s; he steps to where he sees it: it is gone within 2 s', () => {
    for (const how of ['down', 'sees']) {
      const w = court([trio()[1]]), h = w.phantoms[0];
      shut(w);
      for (let k = 0; k < 40 * 60 && !back(h); k++) run(w, 1 / 60, () => up(w));
      const q = { ...h.pos }, tells: number[] = [];
      let line = 0;
      run(w, 20, () => up(w), () => clearPath(w.ctx(), { x: w.player.pos.x, y: w.player.pos.y + 0.9, z: w.player.pos.z }, h.bounds()) && (line += 1 / 60));
      expect([back(h), Math.hypot(h.pos.x - q.x, h.pos.z - q.z) < 0.1, line]).toEqual([true, true, 0]);
      w.sim.events.on('enemyTelegraph', () => tells.push(w.sim.time));
      const t0 = w.sim.time;
      let gone = -1;
      if (how === 'down') {
        run(w, 9, () => stand(w, 0, 0, -5));
        console.log(`[post] held 20 s at (${q.x.toFixed(1)}, ${q.z.toFixed(1)}); he comes down: its warning after ${(tells[0] - t0).toFixed(2)} s`);
        expect(tells.length).toBeGreaterThan(0);
      } else {
        h.appearFilter = () => () => false; // (and still no strike of any kind)
        for (let k = 0; k < 6 * 60 && gone < 0; k++) run(w, 1 / 60, () => stand(w, q.x, q.y + 3.2, q.z + 3), () => h.withdrawn() && gone < 0 && (gone = w.sim.time - t0));
        console.log(`[post] he sees it there: gone after ${gone.toFixed(2)} s`);
        expect(gone).toBeGreaterThan(0);
        expect(gone).toBeLessThanOrEqual(2);
      }
    }
  }, 60_000);

  it('no place out of his line in its whole court: its post, in his line, no later than any other return, and it comes back whole: a hit at each never adds up', () => {
    const w = court([trio()[1]]), h = w.phantoms[0], find = h.postReturn;
    shut(w);
    const { cues, opens } = watch(w), t0 = away.get(h.id)!, q = h.post;
    // (its court for that one question: the open ground right about its post)
    h.postReturn = function (ctx: B, him: B) {
      Object.defineProperty(this, 'courtBox', { configurable: true, get: () => box3(q.x - 0.9, q.y - 1, q.z - 0.9, q.x + 0.9, q.y + 3, q.z + 0.9) });
      const r = find.call(this, ctx, him);
      delete this.courtBox;
      return r;
    };
    h.health.hp = 10;
    for (let k = 0; k < 40 * 60 && !opens.length; k++) run(w, 1 / 60, () => up(w));
    console.log(`[post] nowhere to hide: ${h.returnStep}, ${cues.length} cue, back ${(opens[0].t - t0).toFixed(2)} s after withdrawing, hp ${h.hp()}`);
    expect([h.returnStep, opens[0].x, opens[0].z, h.hp()]).toEqual(['last', q.x, q.z, h.maxHp()]);
    expect(opens[0].t - t0).toBeLessThanOrEqual(31.1);
  }, 60_000);
});

describe('its place is judged again as the portal opens', () => {
  it('he answers the leaves by stepping up out of reach (the reviewer’s case): no portal, it stays withdrawn; down again, a fresh cue comes first', () => {
    const w = court([trio()[1]]), h = w.phantoms[0];
    shut(w);
    const { cues, opens } = watch(w), down = () => stand(w, 0, 0, -5);
    for (let k = 0; k < 900 && !cues.length; k++) run(w, 1 / 60, down);
    expect([cues.length, opens.length]).toEqual([1, 0]);
    run(w, 3, () => up(w));
    expect([opens.length, h.withdrawn(), h.alive()]).toEqual([0, true, false]);
    for (let k = 0; k < 900 && !opens.length; k++) run(w, 1 / 60, down);
    expect([cues.length, opens.length]).toEqual([2, 1]);
    expect(opens[0].t - cues[1].t).toBeGreaterThanOrEqual(0.8 - 1e-9);
  }, 60_000);

  it('AN ORDINARY ABSENCE (no withdrawal) is over within 0.35 + 0.5 + 2 = 2.85 s, short of the gate’s 5; with nowhere at all to stand it withdraws, and its gate goes on waiting', () => {
    expect(PHANTOM.vanishTime + PHANTOM.unseenTime + PHANTOM_AI.maxHold).toBeLessThan(OUT_S);
    const w = court([trio()[1]], true), h = w.phantoms[0], gates = new BarredGates(w.sim, { warn: () => undefined }), down = () => stand(w, 0, 0, -5);
    run(w, 3, down, () => gates.step());
    for (let k = 0; k < 900 && h.seq !== 'gone'; k++) run(w, 1 / 60, down, () => gates.step());
    expect([h.seq, h.withdrawn()]).toEqual(['gone', false]);
    // (nowhere to come back to, and its arrival refused: another white would now wait bodiless without a bound)
    h.findRestSpot = () => null;
    h.restoreSafely(w.ctx(), 'blocked');
    expect([h.seq, h.withdrawn(), h.alive(), h.noBodyContact]).toEqual(['gone', true, false, true]);
    run(w, 10, down, () => gates.step());
    expect(gates.isOpen(3)).toBe(false);
  }, 60_000);
});

describe('a court’s whites withdraw', () => {
  it('no place to strike him from: all away soon, and for 30 s from then none flickers, is hit, or opens its gate', () => {
    const w = court(trio(), true), gates = new BarredGates(w.sim, { warn: () => undefined });
    const t = shut(w), from = w.log.length;
    let seen = 0, hits = 0, lost = 0;
    const rest = Math.min(...away.values()) + PHANTOM_AI.withdrawnMax - w.sim.time - 0.05;
    run(w, rest, () => up(w), () => {
      gates.step();
      for (const h of w.phantoms as B[]) {
        if (!h.withdrawn() || h.view().presence > 0 || !h.view().untargetable || !h.noBodyContact) seen++;
        if (deliverHit(w.ctx(), h, makeHit(w.player, h, { kind: 'shuriken', damage: 9, knockback: 0 })).applied) hits++;
        if (Math.hypot(h.pos.x - h.post.x, h.pos.y - h.post.y, h.pos.z - h.post.z) > 1e-9 || !holdsCourt(w.sim, w.sim.level.barredGates[0].court, h)) lost++;
      }
    });
    const after = w.log.slice(from).filter((e: B) => e.type === 'ambush' || (e.type === 'teleport' && e.p.phase === 'appear'));
    console.log(`[withdrawn] all three away ${t.toFixed(1)} s after he climbed; until 30 s after the first: ticks one showed ${seen}, hits ${hits}, off its gate’s floor ${lost}, cues and arrivals ${after.length}`);
    console.log(`[withdrawn] s in his throwing line before that: ${[...open].map(([id, q]) => `#${id} ${q.toFixed(2)}`).join(' ')}`);
    for (const q of open.values()) expect(q).toBeLessThan(PHANTOM_AI.exposeMax + 0.1);
    expect([seen, hits, lost, after.length]).toEqual([0, 0, 0, 0]);
    expect(gates.isOpen(3)).toBe(false);
  }, 120_000);

  it('the clock adds up each step’s own length: 48 full steps and 12 of a hit-stop at 0.4 × are 0.880 s, not 1.0', () => {
    const w = court(trio());
    run(w, 4, () => stand(w, 0, 0, -5)); // (risen, and fighting him on the ground)
    const h = (w.phantoms as B[])[0], step = (k: number, scale: number) => {
      for (let i = 0; i < k; i++) {
        up(w);
        Object.assign(h.pos, at(0.6, 0.001, 7)); // (held in his clear line; no leap at the wall ends it sooner)
        Object.assign(h, { futileJump: false, struckUnanswered: false });
        w.sim.step(scriptedInput(), FIXED_DT * scale);
      }
    };
    for (let k = 0; k < 600 && !(h.noPlace >= 2 && h.seq === 'none'); k++) (step(1, 1), h.noPlace < 2 && (h.exposed.length = 0));
    expect([h.noPlace >= 2, h.withdrawn()]).toEqual([true, false]);
    h.exposed.length = 0;
    step(48, 1);
    step(12, 0.4);
    expect(h.exposed.length, 'in his line on every one of them').toBe(60);
    step(7, 1); // 0.880 + 0.117 = 0.997 s
    expect(h.withdrawn()).toBe(false);
    step(1, 1); // 1.013 s
    expect(h.withdrawn()).toBe(true);
  });

  it('a solid set over a withdrawn one’s kept place (the reviewer’s case) is not “stuck in a wall”: its gate goes on waiting for it, and opens once it is dead', () => {
    const w = court([trio()[1]], true), h = w.phantoms[0], said: string[] = [], gates = new BarredGates(w.sim, { warn: (m) => said.push(m) });
    shut(w);
    const q = { ...h.pos };
    w.sim.physics.setDynamicSolids([solid(box3(q.x - 1, 0, q.z - 1, q.x + 1, 3, q.z + 1))]);
    run(w, 20, () => up(w), () => gates.step());
    expect([h.withdrawn(), gates.isOpen(3), said]).toEqual([true, false, []]);
    deliverHit(w.ctx(), h, makeHit(w.player, h, { kind: 'swipe', damage: 999, knockback: 0 })); // (untouchable: nothing happens)
    expect(h.hp()).toBeGreaterThan(0);
    h.health.hp = 0;
    run(w, 2, () => up(w), () => gates.step());
    expect(gates.isOpen(3)).toBe(true);
  }, 60_000);

  it('a place again: each comes back by a marked arrival, its cue at least 0.8 s before, never within 3 s of withdrawing, and strikes with its full warning', () => {
    const w = court(trio());
    shut(w);
    const back: string[] = [];
    const leaves: B[] = []; // (every cue with its place: an arrival answers to the one played where it opens)
    let cuts = 0;
    const tell = new Map<number, number>();
    w.sim.events.on('ambush', (e: B) => leaves.push({ t: w.sim.time, ...e.pos, by: (w.phantoms as B[]).filter((h) => h.withdrawn() && h.appearAt && h.appearAt.x === e.pos.x && h.appearAt.z === e.pos.z).map((h) => h.id) }));
    w.sim.events.on('teleport', (e: B) => {
      if (e.phase !== 'appear' || !away.has(e.actorId)) return;
      // (PAIRED: a cue from this same white, at this place, after its withdrawal began)
      const mine = leaves.filter((c) => c.by.length === 1 && c.by[0] === e.actorId && c.t >= away.get(e.actorId)! && Math.hypot(c.x - e.to.x, c.y - e.to.y, c.z - e.to.z) < 1e-6).pop();
      expect(mine, `#${e.actorId} came back with no cue at its place`).toBeDefined();
      const cue = mine.t;
      const gone = w.sim.time - away.get(e.actorId)!;
      away.delete(e.actorId);
      back.push(`#${e.actorId} after ${gone.toFixed(2)} s, cue ${(w.sim.time - cue).toFixed(2)} s before`);
      expect(gone).toBeGreaterThanOrEqual(PHANTOM_AI.withdrawnMin - 0.05);
      expect(w.sim.time - cue).toBeGreaterThanOrEqual(PHANTOM_AI.ambushNoStrike - 1e-6);
    });
    w.sim.events.on('enemyTelegraph', (e: B) => tell.set(e.enemyId, w.sim.time));
    w.sim.events.on('swipe', (e: B) => e.ownerId !== w.player.id && (cuts++, expect(w.sim.time - tell.get(e.ownerId)!).toBeGreaterThanOrEqual(0.8 - 0.02)));
    // (up and down: they go and come back again and again)
    for (let n = 0; n < 4; n++) (run(w, 9, () => stand(w, 0, 0, -5), () => note(w)), run(w, 9, () => up(w), () => note(w)));
    console.log(`[withdrawn] ${back.length} returns: ${back.slice(0, 6).join(' · ')}; ${cuts} cuts`);
    // every return announced was made: no leaves for an arrival that could not open
    const opened = w.events('teleport', (e: B) => e.phase === 'appear');
    const idle = leaves.filter((c) => c.t < w.sim.time - 1.5 && !opened.some((e: B) => Math.hypot(e.p.to.x - c.x, e.p.to.z - c.z) < 1e-6));
    console.log(`[withdrawn] ${leaves.length} cues, ${idle.length} without an arrival`);
    expect(idle.length).toBe(0);
    expect(back.length).toBeGreaterThan(3);
    expect(cuts).toBeGreaterThan(3);
  }, 120_000);

  it('THE CUE’s PLACE IS FIXED: the portal opens where the cue played, or not at all: blocked meanwhile, it stays away 3 s more', () => {
    const w = court([trio()[1]]), h = w.phantoms[0];
    shut(w);
    const cue: B[] = [], open: B[] = [];
    w.sim.events.on('ambush', (e: B) => cue.push({ t: w.sim.time, ...e.pos }));
    w.sim.events.on('teleport', (e: B) => e.phase === 'appear' && open.push({ t: w.sim.time, ...e.to }));
    const down = () => stand(w, 0, 0, -5);
    for (let k = 0; k < 900 && !cue.length; k++) run(w, 1 / 60, down);
    expect(cue.length).toBe(1);
    // (a block drops on the place)
    w.sim.physics.setDynamicSolids([solid(box3(cue[0].x - 0.6, 0, cue[0].z - 0.6, cue[0].x + 0.6, 3, cue[0].z + 0.6))]);
    run(w, 1.2, down);
    expect(open.length, 'nobody came there, nor anywhere else').toBe(0);
    expect(h.withdrawn()).toBe(true);
    for (let k = 0; k < 1200 && !open.length; k++) run(w, 1 / 60, down);
    expect(cue.length).toBe(2);
    expect(cue[1].t - cue[0].t).toBeGreaterThanOrEqual(PHANTOM_AI.withdrawnMin);
    expect([open[0].x, open[0].z]).toEqual([cue[1].x, cue[1].z]);
  }, 60_000);

  it('a long jump of his (put back on the bank after the moat) brings none back unannounced', () => {
    const w = court(trio());
    shut(w);
    const n = w.log.length;
    let cue = -Infinity;
    w.sim.events.on('ambush', () => (cue = w.sim.time));
    let shown = 0;
    run(w, 6, () => stand(w, 8, 0, -6), () => (w.phantoms as B[]).forEach((h) => (h.alive() && w.sim.time - cue > 30 ? shown++ : undefined)));
    expect(shown).toBe(0);
    expect(w.log.slice(n).filter((e: B) => e.type === 'teleportCancelled')).toEqual([]);
  }, 60_000);

  it('an ordinary fight on the open floor: they strike, and none withdraws in 60 s', () => {
    const w = court(trio());
    let away = 0, cuts = 0;
    w.sim.events.on('swipe', (e: B) => e.ownerId !== w.player.id && cuts++);
    run(w, 60, () => stand(w, 12, 0, 0), () => (w.phantoms as B[]).forEach((h) => h.withdrawn() && away++));
    console.log(`[withdrawn] open floor, 60 s: ${cuts} cuts, ${away} steps withdrawn`);
    expect(cuts).toBeGreaterThan(8);
    expect(away).toBe(0);
  }, 60_000);

  it('`withdrawn()` is false for one that has not risen (hidden in sight, or unseen), for one fighting, and once the group lets him go', () => {
    for (const unseen of [false, true]) {
      const w = court(trio(unseen ? { unseen: true } : {}));
      const none = () => expect((w.phantoms as B[]).some((h) => h.withdrawn())).toBe(false);
      run(w, 5, () => stand(w, 0, 0, -58), none);
      run(w, 8, () => stand(w, 0, 0, -5), none);
      shut(w);
      run(w, 2, () => stand(w, 0, 0, -58));
      run(w, 5, () => stand(w, 0, 0, -58), none);
    }
  }, 120_000);

  it('hearts: withdrawn ones count as engaged wherever he is in the court; let go, they do not', () => {
    const w = court(trio());
    shut(w);
    for (const x of [0.6, 39]) {
      stand(w, x, x === 39 ? 0 : TOP + 0.001, 0);
      expect((w.phantoms as B[]).some((h) => h.alive())).toBe(false);
      expect(anyEngaged(w.ctx(), w.player)).toBe(true);
      expect(regenSuppressed(w.ctx(), w.player)).toBe(true);
    }
    run(w, 3, () => stand(w, 0, 0, -58));
    expect(anyEngaged(w.ctx(), w.player)).toBe(false);
    expect(regenSuppressed(w.ctx(), w.player)).toBe(false);
  }, 60_000);

  it('a white without a court’s box (a road ambusher, an ordinary one) never reports it', () => {
    for (const s of [trio({ leash: undefined }), [spawn(141, at(0, 0, 6), 0)]]) {
      const w = court(s);
      run(w, 2, () => stand(w, 0, 0, -5));
      run(w, 12, () => up(w), () => expect((w.phantoms as B[]).some((h) => h.withdrawn())).toBe(false));
    }
  }, 60_000);
});

describe('the court rules’ final text (contract: armAfter, leash)', () => {
  const RED = 13;
  const tied = { armAfter: [RED] };
  const red = (x: number, z: number) => spawn(131, at(x, 0, z), 0, 'blade', { groupId: RED });
  const woke = (w: B) => w.events('ambush', (p: B) => p.groupId === 14).length;

  it('while a squad holds down a group its gate counts, no shout, boss or stray hit wakes it; his own hit on one of them does', () => {
    for (const gate of [true, false])
      for (const reason of ['group', 'boss', 'hit'] as const) {
        const w = court([...trio(tied), red(8, -4)], gate);
        run(w, 0.2, () => stand(w, 0, 0, -58));
        w.phantoms[0].notice(w.ctx(), at(0, 0, 0), reason);
        // (a group no gate counts: its road trigger and a squad notice are held back, as before)
        expect(woke(w), `${reason}, ${gate ? 'gated' : 'no gate'}`).toBe(gate || reason === 'group' ? 0 : 1);
        if (!gate) continue;
        deliverHit(w.ctx(), w.phantoms[0], makeHit(w.player, w.phantoms[0], { kind: 'shuriken', damage: 1, knockback: 0 }));
        expect(woke(w), 'his own hit').toBe(1);
      }
  });

  it('a prerequisite’s second outside the court runs also while the re-arm holds the trigger down', () => {
    const w = court([...trio(tied), red(8, -4)], true), r = w.enemies.find((e: B) => e.id === 131);
    // (he resumes inside the trigger: it is held down until he has left it or gone 4 m; the red leaves the court meanwhile)
    const out = () => (Object.assign(r.pos, at(30, 0, 30)), Object.assign(r.vel, at(0, 0, 0)));
    run(w, 0.2, () => (stand(w, 0, 0, -5), Object.assign(r.pos, at(8, 0, -4))));
    w.sim.events.emit('playerRespawn', { pos: { ...w.player.pos } } as B);
    run(w, 1.2, () => (stand(w, 0, 0, -5), out()));
    expect(woke(w), 'not 4 m from where he resumed').toBe(0);
    run(w, 0.1, () => (stand(w, 4, 0, -5), out()));
    expect(woke(w), 'exactly 4 m, the red a second outside already').toBe(1);
  });

  it('without a gate, a squad member stuck in a solid blocks for 4.9 s and no longer at 5; one that comes out before blocks again', () => {
    const go = (outAt: number, seconds: number) => {
      const w = court([...trio(tied), red(8, -4)]), r = w.enemies.find((e: B) => e.id === 131);
      const pin = (x: number, z: number) => (Object.assign(r.pos, at(x, 0, z)), Object.assign(r.vel, at(0, 0, 0)));
      let k = 0;
      run(w, seconds, () => (stand(w, 0, 0, -5), k++ / 60 >= outAt ? pin(8, -4) : pin(0, 0))); // (0, 0): inside the pillar)
      return woke(w);
    };
    expect(go(Infinity, 4.9)).toBe(0);
    expect(go(Infinity, 5.1)).toBe(1);
    expect(go(4.5, 9), 'out at 4.5 s').toBe(0);
  });
});
