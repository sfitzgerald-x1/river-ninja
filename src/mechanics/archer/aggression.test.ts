// STEP B — ARCHER AGGRESSION & MANEUVERING (Lead 85d743f5 / b6f555c6):
// 1. Begun draw is NOT given up when a friend steps into the path mid-draw (and view carries shoot telegraph from frame 1).
// 2. Floor bow holds a clear-line spot inside [12, 26] m without hopping & draws as soon as outside retreatWithin.
// 3. Friend-in-lane 0.5 s / 2.0 s continuous clock on a narrow ridge (and view carries shoot telegraph from frame 1).
// 4. No draw shown when the arrow arc (`flightClear(..., 0)`) is blocked by an overhead lintel/eave.
// 5. Raised-perch walk-along-deck fallback inside `planBand` finds a clear spot on a 1.2 m-wide perch inside guardBox.
// 6. Walking to a `planBand` goal: sets off blocked, line opens halfway -> pauses and draws immediately (no shooting on the run).
// 7. Inside a battle with a far lane: blade blocks lane for 3 s on a narrow perch -> `couldDraw` opens at 2 s, gets turn, draws & looses.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level, type Solid } from '../../core/contract';
import { box3, distXZ } from '../../core/math';
import { BanditActor } from '../bandit/bandit';
import { squadFor } from '../enemies';
import { SharedTurn } from '../shared/turn';
import { flightCheckStats } from './archer';
import { arena, archerSpawn, at, flatLevel } from './testkit';

describe('Step B — archer aggression & maneuvering (Lead 85d743f5 / b6f555c6)', () => {
  it('1. begun draw is NOT given up when a friend steps into the path mid-draw; view carries shoot telegraph from draw frame 1', () => {
    const w = arena([archerSpawn(9801, at(0, 0, 16), Math.PI, { groupId: 9801 })], at(0, 0, 0), { level: flatLevel(), player: 'stub' });
    const deps = { shuriken: () => { throw new Error('unused'); } };
    const friend = new BanditActor({ id: 9802, kind: 'ninja', class: 'bandit', pos: at(5, 0, 8), yaw: Math.PI, groupId: 9801 }, deps);
    friend.update = () => {};
    w.sim.add(friend);
    w.run(0.05);
    w.alertAll();
    let drawStartFrame = -1;
    let frame1Mark = false;
    for (let i = 0; i < 180; i++) {
      w.run(FIXED_DT, undefined, () => w.alertAll());
      const v = w.archers[0].view();
      if (v.anim === 'bowDraw' && drawStartFrame < 0) {
        drawStartFrame = i;
        frame1Mark = v.telegraph === 'shoot';
        console.log(`[stepB view-telegraph] frame=${i} anim=${v.anim} telegraph=${v.telegraph}`);
      }
      if (drawStartFrame >= 0 && i === drawStartFrame + 18) {
        friend.pos.x = 0; friend.pos.y = 0; friend.pos.z = 8;
      }
    }
    expect(drawStartFrame, 'draw began').toBeGreaterThanOrEqual(0);
    expect(frame1Mark, 'view carries shoot telegraph from draw frame 1').toBe(true);
    expect(w.releases(9801).length, 'begun draw completed and loosed despite friend stepping in').toBeGreaterThanOrEqual(1);
    expect(w.arrowHits().length, 'arrow passed own side and reached player').toBeGreaterThanOrEqual(1);
  });

  it('2. floor bow holds a clear-line spot inside [12, 26] m without hopping, and draws as soon as outside retreatWithin after backing off', () => {
    const w = arena([archerSpawn(9811, at(0, 0, 15), Math.PI, { groupId: 9811 })], at(0, 0, 0), { level: flatLevel(), player: 'stub' });
    w.run(0.05);
    w.alertAll();
    const start = { ...w.archers[0].pos };
    w.run(3.0, undefined, () => w.alertAll());
    expect(distXZ(w.archers[0].pos, start), 'held clear-line spot inside band without hopping').toBeLessThan(0.5);
    expect(w.releases(9811).length).toBeGreaterThanOrEqual(1);

    const w2 = arena([archerSpawn(9812, at(0, 0, 5), Math.PI, { groupId: 9812 })], at(0, 0, 0), { level: flatLevel(), player: 'stub' });
    w2.run(0.05);
    w2.alertAll();
    w2.run(0.3, undefined, () => w2.alertAll());
    w2.player.pos.z = -3.5;
    w2.run(1.5, undefined, () => w2.alertAll());
    expect(w2.events('enemyTelegraph').length, 'drew as soon as player was outside retreatWithin').toBeGreaterThanOrEqual(1);
  });

  it('3. friend-in-lane 0.5 s / 2.0 s continuous clock: blocked on a 1.0 m ridge with no clear spot -> draws after 2.0 s with shoot telegraph from frame 1', () => {
    const ridge: Solid = { id: 98901, box: box3(-0.6, 0, 15.4, 0.6, 4.0, 16.6), material: 'wood', tag: 'ridge' };
    const w = arena([archerSpawn(9821, at(0, 4.0, 16), Math.PI, { groupId: 9821 })], at(0, 0, 0), { level: flatLevel([ridge]), player: 'stub' });
    const deps = { shuriken: () => { throw new Error('unused'); } };
    const friend = new BanditActor({ id: 9822, kind: 'ninja', class: 'bandit', pos: at(0, 0, 2.0), yaw: Math.PI, groupId: 9821 }, deps);
    friend.update = () => {};
    w.sim.add(friend);
    w.run(0.05);
    w.alertAll();
    w.run(1.8, undefined, () => w.alertAll());
    expect(w.events('enemyTelegraph').length, 'does not bypass friend before 2.0 s').toBe(0);
    let sawMarkFrame1 = false;
    for (let i = 0; i < Math.round(2.5 / FIXED_DT); i++) {
      w.run(FIXED_DT, undefined, () => w.alertAll());
      const v = w.archers[0].view();
      if (v.anim === 'bowDraw' && !sawMarkFrame1) {
        sawMarkFrame1 = v.telegraph === 'shoot';
        console.log(`[stepB behind-friend-telegraph] t=${w.sim.time.toFixed(2)}s anim=${v.anim} telegraph=${v.telegraph}`);
      }
    }
    expect(sawMarkFrame1, 'view carries shoot telegraph from frame 1 when drawing from behind a friend').toBe(true);
    expect(w.releases(9821).length, 'looses arrow after 2.0 s friend fallback').toBeGreaterThanOrEqual(1);
  });

  it('4. no draw shown when straight line is clear but curved arrow arc hits an overhead lintel (flightClear(..., 0))', () => {
    const lintel: Solid = { id: 98902, box: box3(-4, 1.45, 10.5, 4, 3.0, 11.5), material: 'stone', tag: 'lintel' };
    const w = arena([archerSpawn(9831, at(0, 0, 22), Math.PI, { groupId: 9831 })], at(0, 0, 0), { level: flatLevel([lintel]), player: 'stub' });
    flightCheckStats.calls = 0;
    w.run(0.05);
    w.alertAll();
    const t0 = performance.now();
    w.run(2.0, undefined, () => w.alertAll());
    const elapsedMs = performance.now() - t0;
    console.log(`[stepB flightClear] calls=${flightCheckStats.calls} in 2 s (totalRunMs=${elapsedMs.toFixed(2)}ms)`);
    expect(flightCheckStats.calls, 'begin-draw flightClear ran').toBeGreaterThan(0);
    expect(w.events('enemyTelegraph').length, 'no false warning shown when arrow arc hits lintel').toBe(0);
  });

  it('5. narrow raised perch: walk-along-deck fallback inside planBand finds a clear spot inside guardBox', () => {
    const perch: Solid = { id: 98903, box: box3(-10, 0, 15.4, 10, 4.0, 16.6), material: 'wood', tag: 'perch' };
    const pillar: Solid = { id: 98904, box: box3(-1.5, 0, 13.0, 12.0, 7.0, 14.2), material: 'stone', tag: 'pillar' };
    const gb = box3(-8, 3, 15, 8, 7, 17);
    const w = arena([archerSpawn(9841, at(0, 4.0, 16), Math.PI, { groupId: 9841, guardBox: gb })], at(0, 0, 0), { level: flatLevel([perch, pillar]), player: 'stub' });
    w.run(0.05);
    w.alertAll();
    w.run(4.0, undefined, () => w.alertAll());
    expect(w.archers[0].pos.x, 'slid west along the 1.2 m perch to clear the pillar').toBeLessThan(-1.8);
    expect(w.archers[0].pos.x, 'stayed inside guardBox').toBeGreaterThanOrEqual(-8.1);
    expect(w.archers[0].pos.y, 'stayed on the 4.0 m perch').toBeCloseTo(4.0, 1);
    expect(w.events('enemyTelegraph').length, 'opened a warning after sliding clear').toBeGreaterThan(0);
  });

  it('6. walking to a planBand goal: sets off blocked, line opens halfway -> pauses and draws immediately', () => {
    const wall: Solid = { id: 98905, box: box3(-2.5, 0, 9.5, 2.5, 4.0, 10.5), material: 'stone', tag: 'wall' };
    const w = arena([archerSpawn(9851, at(0, 0, 18), Math.PI, { groupId: 9851 })], at(0, 0, 0), { level: flatLevel([wall]), player: 'stub' });
    w.run(0.05);
    w.alertAll();
    w.run(0.8, undefined, () => w.alertAll());
    expect(w.events('enemyTelegraph').length, 'did not draw while blocked').toBe(0);
    w.player.pos.x = -6.0;
    w.run(0.6, undefined, () => w.alertAll());
    expect(w.events('enemyTelegraph').length, 'paused mid-walk and drew as soon as line opened').toBeGreaterThanOrEqual(1);
    expect(Math.hypot(w.archers[0].vel.x, w.archers[0].vel.z), 'stands still while drawing (no shooting on the run)').toBeLessThan(0.1);
  });

  it('7. inside a battle with a far lane: blade blocks lane for 3 s on a narrow perch -> couldDraw opens at 2 s, gets far turn, draws & looses', () => {
    const ridge: Solid = { id: 98906, box: box3(-0.6, 0, 15.4, 0.6, 4.0, 16.6), material: 'wood', tag: 'ridge' };
    const bat = { groupId: 9861, gap: 0.4, lanes: { far: [9861], gap: 1.5 }, ground: [box3(-20, -1, -20, 20, 10, 20)] };
    const L = { ...flatLevel([ridge]), battles: [bat] };
    const w = arena([archerSpawn(9861, at(0, 4.0, 16), Math.PI, { groupId: 9861 })], at(0, 0, 0), { level: L, player: 'stub' });
    const turn = new SharedTurn({ gap: 0.4, lanes: { far: [9861], gap: 1.5 } });
    squadFor(w.sim.physics, 9861).turn = turn;
    const deps = { shuriken: () => { throw new Error('unused'); } };
    const friend = new BanditActor({ id: 9862, kind: 'ninja', class: 'bandit', pos: at(0, 0, 2.0), yaw: Math.PI, groupId: 9861 }, deps);
    friend.update = () => {};
    w.sim.add(friend);
    w.run(0.05);
    w.alertAll();
    w.run(1.8, undefined, () => w.alertAll());
    expect(w.archers[0].couldDraw(w.ctx()), 'couldDraw false before 2.0 s').toBe(false);
    expect(w.events('enemyTelegraph').length, 'no draw before 2.0 s').toBe(0);
    let couldDrawTrue = false;
    w.run(2.2, undefined, () => {
      w.alertAll();
      if (w.archers[0].couldDraw(w.ctx())) couldDrawTrue = true;
    });
    expect(couldDrawTrue, 'couldDraw opened after 2.0 s fallback inside battle').toBe(true);
    expect(w.events('enemyTelegraph').length, 'drew via far lane after 2.0 s').toBeGreaterThanOrEqual(1);
    expect(w.releases(9861).length, 'loosed arrow after 2.0 s in battle').toBeGreaterThanOrEqual(1);
  });

  it('8. far-lane front (Lead c9419562 / zzLaneFront): beside an arc-blocked first archer the second looses as many as alone (within 1)', () => {
    const G = 9900, A = 9901, B = 9902;
    const lintel: Solid = { id: 98902, box: box3(-4, 1.45, 10.5, 4, 3.0, 11.5), material: 'stone', tag: 'lintel' };
    const play = (withA: boolean, withLintel: boolean) => {
      const spawns = [archerSpawn(B, at(15, 0, 15), Math.PI, { groupId: G })];
      if (withA) spawns.unshift(archerSpawn(A, at(0, 0, 22), Math.PI, { groupId: G }));
      const bat = { groupId: G, gap: 0.4, lanes: { far: [A, B], gap: 1.0 }, ground: [box3(-40, -1, -40, 40, 20, 40)] };
      const L: Level = { ...flatLevel(withLintel ? [lintel] : []), battles: [bat] };
      const w = arena(spawns, at(0, 0, 0), { level: L, player: 'stub' });
      squadFor(w.sim.physics, G).turn = new SharedTurn({ gap: 0.4, lanes: { far: [A, B], gap: 1.0 } });
      w.run(0.05);
      w.alertAll();
      w.run(12, undefined, () => w.alertAll());
      const warns = w.events('enemyTelegraph');
      return { a: withA ? w.releases(A).length : 0, b: w.releases(B).length, warnsA: warns.filter((e) => e.p.enemyId === A).length, warnsB: warns.filter((e) => e.p.enemyId === B).length };
    };
    const alone = play(false, true), clear = play(true, false), blocked = play(true, true);
    console.log(`[lane-front] 12 s: B alone looses ${alone.b}; beside a CLEAR A: A ${clear.a}, B ${clear.b}; beside an ARC-BLOCKED A (straight line free): A ${blocked.a} (warnings ${blocked.warnsA}), B ${blocked.b} (warnings ${blocked.warnsB})`);
    expect(alone.b).toBeGreaterThan(0);
    expect(blocked.a, 'arc-blocked first archer looses 0').toBe(0);
    expect(blocked.b, 'second beside arc-blocked first looses as many as alone (within 1)').toBeGreaterThanOrEqual(alone.b - 1);
  });
});
