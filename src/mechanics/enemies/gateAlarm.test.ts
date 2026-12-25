// CALLED BY A GATE (EnemySpawn.alarm; the user: "make sure they are alerted as soon as you enter through the … gate unless you are in stealth"):
// two reds sit by their fire, their backs to a gate 38 m away. Real player, real moves. The gate's box is x -4 … 4, z -1 … 1; he comes from z < 0.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn, InputState } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { box3, distXZ, yawOf, type Vec3 } from '../../core/math';
import type { Solid } from '../../core/contract';
import { NINJA } from '../shared/tuning';
import { alarmProblems } from './alarm';
import { at, setupActivated, setupReal, solid, spawn, wideFlat } from './testkit';

const GATE = box3(-4, -1, -1, 4, 6, 1);
const FIRE = 38;
const pair = (alarm = true, extra: Partial<EnemySpawn> = {}): EnemySpawn[] => [-1.2, 1.2].map((x, i) => spawn(2000 + i, at(x, 0, FIRE), 0, { rest: 'sit', ...(alarm ? { alarm: { gates: [GATE] } } : {}), ...extra }));
type W = ReturnType<typeof setupReal>;
const states = (w: W) => w.ninjas.map((n) => n.awareness());
const inGate = (p: Vec3) => p.x >= GATE.min.x && p.x <= GATE.max.x && p.z >= GATE.min.z && p.z <= GATE.max.z && p.y <= GATE.max.y;
/** He goes the way `input` says until he is through (or 6 s); the times he first stood in the gate and each red went alert. */
const cross = (w: W, input: (t: number, p: Vec3) => InputState, done = (p: Vec3) => p.z > 2) => {
  let entered = -1;
  const t0 = w.sim.time, alert = w.ninjas.map(() => -1);
  for (let i = 0; i < 360 && !done(w.player.pos); i++) {
    w.step(input(w.sim.time - t0, w.player.pos));
    if (entered < 0 && inGate(w.player.pos)) entered = w.sim.time;
    w.ninjas.forEach((n, k) => { if (alert[k] < 0 && n.awareness() === 'alert') alert[k] = w.sim.time; });
  }
  return { entered, alert };
};
const slow = (): InputState => { const s = scriptedInput(['forward']); s.move.y = 0.4; return s; };
/** Out of their sight and hearing: he is gone. */
const vanish = (w: W): void => { Object.assign(w.player.pos, at(0, 0, -120)); };
const LOUDLY: Record<string, (t: number, p: Vec3) => InputState> = {
  walks: slow,
  runs: () => scriptedInput(['forward']),
  sprints: () => scriptedInput(['forward', 'sprint']),
  'jumps, sneak held': (_t, p) => scriptedInput(p.z > -2.5 ? ['forward', 'sneak', 'jump'] : ['forward'], p.z > -2.5 && p.z < -2 ? ['jump'] : []),
  'rolls standing up': (_t, p) => scriptedInput(['forward'], p.z > -1.8 && p.z < -1.2 ? ['dodge'] : []),
  'runs crouched': () => scriptedInput(['forward', 'sneak', 'sprint']),
};

describe("a gate's alarm", () => {
  it('he walks, runs, sprints, jumps or rolls through: both are called on that very step, 20 of 20 each', () => {
    // GUARDS ninja.ts gateCrossed() / gateCall()
    for (const [how, input] of Object.entries(LOUDLY)) for (let k = 0; k < 20; k++) {
      const w = setupReal(pair(), at((k % 7) - 3, 0, -6 - k * 0.07), wideFlat());
      w.run(0.2);
      const r = cross(w, input);
      expect(r.entered, `${how} ${k}: he came through`).toBeGreaterThan(0);
      for (const t of r.alert) {
        expect(t, `${how} ${k}`).toBeGreaterThan(0);
        expect(Math.abs(t - r.entered), `${how} ${k}: at once`).toBeLessThan(how.includes('sneak') ? 0.5 : 0.04);
      }
      expect(w.events('awareness', (e) => e.level === 'alert').map((e) => e.p.reason), 'as a mate calls').toEqual(['group', 'group']);
      expect(w.events('gateAlarm').map((e) => e.p), 'said once for both').toEqual([{ groupId: 1, gate: { x: 0, y: 2.5, z: 0 }, from: { x: expect.closeTo(0, 1), y: expect.closeTo(0, 1), z: expect.closeTo(FIRE, 0) } }]);
    }
  });
  it('without the field nobody hears him there: the row asks something', () => {
    for (const input of Object.values(LOUDLY)) {
      const w = setupReal(pair(false), at(0, 0, -6), wideFlat());
      w.run(0.2);
      expect(cross(w, input).alert).toEqual([-1, -1]);
    }
  });
  it('sneaking, rolling out of the crouch (the user: it stays stealthy), or in Phase at a run: nothing, 20 of 20; one step upright in the box, and they are called', () => {
    // GUARDS ninja.ts gateCrossed(): the stealth test
    for (const how of ['sneaks', 'rolls out of the crouch', 'phase', 'stands up inside'] as const) for (let k = 0; k < 20; k++) {
      const w = setupReal(pair(), at((k % 7) - 3, 0, how === 'phase' ? -6 : -2.2 - k * 0.03), wideFlat());
      if (how === 'phase') (w.player as unknown as { stealth(): object }).stealth = () => ({ sneaking: false, hidden: true, untargetable: true, phased: true, noiseRadius: 0 });
      w.run(0.4, how === 'phase' ? emptyInput() : scriptedInput(['sneak']));
      const r = cross(w, (_t, p) => (how === 'phase' ? scriptedInput(['forward']) : scriptedInput(how === 'stands up inside' && p.z > 0 ? ['forward'] : ['forward', 'sneak'], how === 'rolls out of the crouch' && p.z > -1.8 && p.z < -1.2 ? ['dodge'] : [])));
      expect(r.entered, `${how} ${k}`).toBeGreaterThan(0);
      if (how === 'stands up inside') {
        expect(Math.min(...r.alert), `${how} ${k}`).toBeGreaterThan(0);
        expect(Math.max(...r.alert) - r.entered, `${how} ${k}: as he stands up, about 1 m on at a sneak`).toBeLessThan(1);
      }
      else {
        w.run(3, how === 'phase' ? emptyInput() : scriptedInput(['sneak']));
        expect(states(w), `${how} ${k}`).toEqual(['unaware', 'unaware']);
        expect(w.events('gateAlarm').length, `${how} ${k}: nothing moves`).toBe(0);
      }
    }
  });
  it('called, they run all the way to where he crossed and only then search; he is gone, so they go home. Nobody on the way is woken', () => {
    // GUARDS ninja.ts perceive(): `!this.calledTo`. Today's clock alone lets him go after about 3 s, some 20 m short of the gate.
    for (let k = 0; k < 5; k++) {
      const other = spawn(2050, at(5, 0, 20), 0, { groupId: 9 });
      const w = setupReal([...pair(), other], at(k - 2, 0, -5), wideFlat()), [a, b, by] = w.ninjas;
      w.run(0.2);
      const from = cross(w, () => scriptedInput(['forward'])).entered;
      const spot = at(k - 2, 0, -1);
      vanish(w);
      const near = [Infinity, Infinity], there = [Infinity, Infinity], search = [Infinity, Infinity], home = [Infinity, Infinity];
      w.run(45, emptyInput(), () => {
        [a, b].forEach((n, i) => {
          const d = distXZ(n.pos, spot), t = w.sim.time - from;
          near[i] = Math.min(near[i], d);
          if (d < 3 && there[i] === Infinity) there[i] = t;
          if (n.awareness() === 'searching' && search[i] === Infinity) search[i] = t;
          if (n.awareness() === 'unaware' && home[i] === Infinity) home[i] = t;
        });
        expect(by.awareness(), 'one of another group beside their way').toBe('unaware');
      });
      console.log(`GATE ALARM ${k}: at the gate after ${there.map((t) => t.toFixed(1)).join(' / ')} s, search from ${search.map((t) => t.toFixed(1)).join(' / ')} s, gave up at ${home.map((t) => t.toFixed(1)).join(' / ')} s, nearest ${near.map((d) => d.toFixed(1)).join(' / ')} m`);
      for (const i of [0, 1]) {
        expect(there[i], 'at the gate').toBeLessThan(12);
        expect(search[i], 'not before it is there').toBeGreaterThanOrEqual(there[i] - 0.1);
        expect(search[i] - there[i], 'and then at once (gateArrive)').toBeLessThan(1);
        expect(home[i] - search[i], 'an ordinary search').toBeGreaterThan(NINJA.searchTime - 0.1);
        expect(home[i] - search[i]).toBeLessThan(NINJA.searchTime + 1);
      }
      expect([a, b].map((n) => distXZ(n.pos, at(0, 0, FIRE)) < 3), 'home again').toEqual([true, true]);
    }
  });
  it('he meets them on the way: an ordinary fight, with warnings', () => {
    const w = setupReal(pair(), at(0, 0, -5), wideFlat());
    w.run(0.2);
    cross(w, () => scriptedInput(['forward']));
    w.run(12, emptyInput(), () => { (w.player as unknown as { health: { hp: number; max: number } }).health.hp = (w.player as unknown as { health: { max: number } }).health.max; });
    const told = w.events('enemyTelegraph').length, hits = w.events('hit', (e) => e.targetId === w.player.id);
    expect(told, 'they attack him').toBeGreaterThan(0);
    if (hits.length) expect(w.events('enemyTelegraph')[0].time, 'no blow before the first warning').toBeLessThan(hits[0].time);
  });
  it('on every visit: called again once they are back at the fire and calm, not before; and after his death', () => {
    // GUARDS ninja.ts gateCrossed(): `gateSpent`, armed again at home (the captain); its reset in standDown()
    const w = setupReal(pair(), at(0, 0, -5), wideFlat());
    const again = () => { Object.assign(w.player.pos, at(0, 0, -5)); w.run(0.1); return cross(w, () => scriptedInput(['forward'])).alert.map((t) => t > 0); };
    const said = () => w.events('gateAlarm').length;
    w.run(0.2);
    expect(again()).toEqual([true, true]);
    vanish(w);
    w.run(1);
    again();
    expect(said(), 'while they are still on their way to it').toBe(1);
    vanish(w);
    w.run(45);
    expect(states(w)).toEqual(['unaware', 'unaware']);
    expect(w.ninjas.map((n) => distXZ(n.pos, at(0, 0, FIRE)) < 3), 'home').toEqual([true, true]);
    expect(again(), 'the second visit').toEqual([true, true]);
    expect(said()).toBe(2);
    vanish(w);
    w.run(2);
    w.sim.events.emit('playerDied', { pos: { ...w.player.pos } });
    w.run(1);
    w.sim.events.emit('playerRespawn', { pos: { ...w.player.pos } });
    w.run(1);
    expect(again(), 'after a death, wherever they are').toEqual([true, true]);
    expect(said()).toBe(3);
  });
  it('one is back at the fire, the other still walking home: only the first is called, one event, and it points to him', () => {
    // GUARDS ninja.ts gateCrossed(): `!this.returning`; gateCall(): `!(m instanceof NinjaActor && m.gateSpent)`
    const alarm = { alarm: { gates: [GATE] } }, near = at(0, 0, 25), far = at(0, 0, 90);
    const w = setupReal([spawn(2000, near, 0, alarm), spawn(2001, far, 0, alarm)], at(0, 0, -5), wideFlat());
    w.run(0.2);
    expect(cross(w, () => scriptedInput(['forward'])).alert.every((t) => t > 0)).toBe(true);
    vanish(w);
    const [a, b] = w.ninjas;
    for (let i = 0; i < 120 * 60 && !(a.awareness() === 'unaware' && distXZ(a.pos, near) < 0.2); i++) w.step(emptyInput());
    // (he had the longer way there: he is let walk on until he is out of earshot of the gate, or he would simply hear and see him come)
    for (let i = 0; i < 60 * 60 && b.pos.z < 45; i++) w.step(emptyInput());
    expect([a.awareness(), b.awareness()]).toEqual(['unaware', 'unaware']);
    expect(distXZ(a.pos, near), 'the one is home').toBeLessThan(0.5);
    expect(distXZ(b.pos, far), 'the other still on his way').toBeGreaterThan(10);
    Object.assign(w.player.pos, at(0, 0, -5));
    w.run(0.1);
    expect(cross(w, () => scriptedInput(['forward'])).alert.map((t) => t > 0)).toEqual([true, false]);
    expect(w.events('awareness', (e) => e.enemyId === 2001 && e.level === 'alert').length, 'only the first time').toBe(1);
    const said = w.events('gateAlarm');
    expect(said.length).toBe(2);
    expect((said[1].p.from as Vec3).z, 'where he sat').toBeCloseTo(near.z, 0);
  });
  it('from the other side, out through the gate: called all the same', () => {
    const w = setupReal(pair(), at(0, 0, 5), wideFlat(), Math.PI);
    w.run(0.2);
    const r = cross(w, () => scriptedInput(['forward'], [], [], Math.PI), (p) => p.z < -2);
    expect(r.alert.every((t) => t > 0)).toBe(true);
  });
  it.each([FIRE, 150])('they sleep %i m from him and are called all the same (the Sim asks a sleeper on every step)', (far) => {
    // GUARDS ninja.ts canSleep(): `this.gateCrossed(ctx)`
    const w = setupActivated([-1.2, 1.2].map((x, i) => spawn(2000 + i, at(x, 0, far), 0, { rest: 'sit', alarm: { gates: [GATE] } })), at(0, 0, -5), wideFlat());
    w.run(2);
    expect(w.ninjas.map((n) => n.canSleep(w.ctx()) !== false), 'asleep before').toEqual([true, true]);
    w.run(1.5, scriptedInput(['forward']));
    expect(w.player.pos.z).toBeGreaterThan(-1);
    expect(w.ninjas.map((n) => n.awareness())).toEqual(['alert', 'alert']);
  });
  it('sneaking through bypasses the alarm: he gets the first at the fire, but his neighbour hears the kill', () => {
    const w = setupReal(pair(), at(-1.2, 0, -3), wideFlat());
    w.run(0.4, scriptedInput(['sneak']));
    const [n, mate] = w.ninjas;
    for (let i = 0; i < 2400 && n.hp() > 0; i++) {
      const back = at(n.pos.x, 0, n.pos.z - 1), d = distXZ(w.player.pos, back);
      const yaw = d > 0.35 ? yawOf({ x: back.x - w.player.pos.x, y: 0, z: back.z - w.player.pos.z }) : 0;
      w.step(d > 0.35 ? scriptedInput(['forward', 'sneak'], [], [], yaw) : scriptedInput(['sneak'], i % 20 === 0 ? ['attack'] : [], [], 0));
    }
    expect(n.hp()).toBe(0);
    expect(w.events('assassinate').map((e) => e.p.targetId)).toEqual([2000]);
    expect(w.events('gateAlarm')).toHaveLength(0);
    expect(mate.awareness()).toBe('suspicious');
    w.run(2, scriptedInput(['sneak']));
    expect(mate.awareness()).toBe('alert');
  });
  // ------------------------------------------------------------------------------------------ the second reading's findings
  const called = (w: W, secs: number) => {
    const spot = at(0, 0, 0), near = w.ninjas.map(() => Infinity), search = w.ninjas.map(() => Infinity), t0 = w.sim.time;
    w.run(secs, emptyInput(), () => w.ninjas.forEach((n, i) => {
      if (search[i] < Infinity) return;
      near[i] = Math.min(near[i], distXZ(n.pos, spot));
      if (n.awareness() === 'searching') search[i] = w.sim.time - t0;
    }));
    return { near, search };
  };
  it('a long wall across their way: they go round it and all the way to the gate before they search', () => {
    // GUARDS ninja.ts combat(): `if (!this.calledTo) this.trackProgress`
    const w = setupReal(pair(), at(0, 0, -5), wideFlat([solid(box3(-12, 0, 18, 12, 5, 19))]));
    w.run(0.2);
    cross(w, () => scriptedInput(['forward']));
    vanish(w);
    const r = called(w, 25);
    console.log(`GATE ALARM round a wall: nearest before the search ${r.near.map((d) => d.toFixed(1)).join(' / ')} m, search after ${r.search.map((t) => t.toFixed(1)).join(' / ')} s`);
    expect(Math.max(...r.near)).toBeLessThan(3.5);
  });
  it('penned in, they cannot get there: the call ends all the same', () => {
    // GUARDS ninja.ts: `calledUntil`
    const pen: Solid[] = [solid(box3(-4, 0, FIRE - 4, 4, 9, FIRE - 3)), solid(box3(-4, 0, FIRE + 3, 4, 9, FIRE + 4)), solid(box3(-4, 0, FIRE - 4, -3, 9, FIRE + 4)), solid(box3(3, 0, FIRE - 4, 4, 9, FIRE + 4))];
    const w = setupReal(pair(), at(0, 0, -5), wideFlat(pen));
    w.run(0.2);
    cross(w, () => scriptedInput(['forward']));
    vanish(w);
    w.run(30);
    expect(states(w)).toEqual(['unaware', 'unaware']);
  });
  it('a Phase step across the gate, 6 m in one step, is going through it; a respawn beyond it is not', () => {
    // GUARDS ninja.ts gateCrossed(): the whole way of the step, and `gateStep`
    // (begun while sneaking he stays in stealth through it: `quietThen`)
    for (const [from, to, sneaks, calls] of [[-2.2, 3.8, false, true], [-2.2, 3.8, true, false], [-2.2, 0.5, true, false], [-2.2, 30, false, false]] as const) {
      const w = setupReal(pair(), at(0, 0, from), wideFlat()), input = sneaks ? scriptedInput(['sneak']) : emptyInput();
      w.run(0.5, input);
      Object.assign(w.player.pos, at(0, 0, to));
      w.run(0.2, input);
      expect(w.events('gateAlarm').length, `${from} to ${to}, ${sneaks ? 'sneaking' : 'upright'}`).toBe(calls ? 1 : 0);
    }
  });
  it('he crosses while they are still after him but have lost him: they learn of the gate; while they see him nothing is used up', () => {
    // GUARDS ninja.ts gateCall(): the first line about the group, `m.sawAt` (not `seen`: it is cleared before the gate is asked)
    const w = setupReal(pair(), at(0, 0, -30), wideFlat());
    w.run(0.2);
    for (const n of w.ninjas) n.notice(w.ctx(), at(8, 0, FIRE + 6), 'group'); // (a wrong track, away from the gate)
    w.run(0.3);
    expect(states(w)).toEqual(['alert', 'alert']);
    Object.assign(w.player.pos, at(0, 0, -4));
    w.run(0.1);
    cross(w, () => scriptedInput(['forward']));
    vanish(w);
    expect(w.events('gateAlarm').length).toBe(1);
    expect(Math.max(...called(w, 20).near), 'to the gate').toBeLessThan(3.5);

    const v = setupReal([spawn(2000, at(0, 0, 12), Math.PI, { alarm: { gates: [GATE] } })], at(0, 0, 3), wideFlat());
    v.run(3, emptyInput(), () => { (v.player as unknown as { health: { invuln: number } }).health.invuln = 5; });
    expect(v.ninjas[0].awareness()).toBe('alert');
    Object.assign(v.player.pos, at(0, 0, 0));
    v.step(emptyInput());
    v.step(emptyInput());
    expect(v.events('gateAlarm').length, 'it sees him').toBe(0);
  });
  it('he runs out through the gate with both behind him: it says nothing; they lose him and go home, he comes back at a run: called, once', () => {
    // GUARDS ninja.ts gateCall(): `m.sawAt` (the strips fluttered in the middle of the fight, and nobody came the second time)
    const w = setupReal(pair(), at(0, 0, 20), wideFlat());
    const whole = () => { (w.player as unknown as { health: { invuln: number } }).health.invuln = 5; };
    w.run(0.2);
    for (const n of w.ninjas) n.notice(w.ctx(), { ...w.player.pos }, 'group');
    w.run(1, emptyInput(), whole);
    expect(states(w)).toEqual(['alert', 'alert']);
    for (let z = 20; z > -8; z -= 6 / 60) {
      Object.assign(w.player.pos, at(0, 0, z));
      whole();
      w.step(emptyInput());
    }
    expect(states(w), 'they are after him').toEqual(['alert', 'alert']);
    expect(w.events('gateAlarm').length, 'in the middle of the fight').toBe(0);
    vanish(w);
    w.run(45);
    expect(w.ninjas.map((n) => distXZ(n.pos, at(0, 0, FIRE)) < 3), 'home again').toEqual([true, true]);
    expect(states(w)).toEqual(['unaware', 'unaware']);
    Object.assign(w.player.pos, at(0, 0, -5));
    w.run(0.1);
    expect(cross(w, () => scriptedInput(['forward'])).alert.every((t) => t > 0), 'both come').toBe(true);
    expect(w.events('gateAlarm').length).toBe(1);
  });
  it('one of the two sees him, the other is too far off to: nobody is called', () => {
    // GUARDS ninja.ts gateCall(): that it asks the whole group and not only itself
    const alarm = { alarm: { gates: [GATE] } };
    const w = setupReal([spawn(2000, at(0, 0, 12), Math.PI, alarm), spawn(2001, at(0, 0, 90), Math.PI, alarm)], at(0, 0, 3), wideFlat());
    const whole = () => { (w.player as unknown as { health: { invuln: number } }).health.invuln = 5; };
    w.run(0.1);
    for (const n of w.ninjas) n.notice(w.ctx(), { ...w.player.pos }, 'group');
    w.run(2, emptyInput(), whole);
    expect(states(w)).toEqual(['alert', 'alert']);
    expect(w.ninjas[1].pos.z, 'far off').toBeGreaterThan(50);
    Object.assign(w.player.pos, at(0, 0, 0));
    w.step(emptyInput());
    w.step(emptyInput());
    expect(w.events('gateAlarm').length).toBe(0);
  });
  it('an old fight in which he was out of their reach does not cancel the call', () => {
    // GUARDS ninja.ts gateCall(): `this.unreachable = false`
    const w = setupReal(pair(), at(0, 0, -5), wideFlat());
    w.run(0.2);
    for (const n of w.ninjas) (n as unknown as { unreachable: boolean }).unreachable = true;
    cross(w, () => scriptedInput(['forward']));
    vanish(w);
    expect(Math.max(...called(w, 20).near)).toBeLessThan(3.5);
  });
  it('he dies during the call: they go home, and the gate is armed again', () => {
    // GUARDS ninja.ts standDown(): `this.gateAt = this.calledTo = null`
    const w = setupReal(pair(), at(0, 0, -5), wideFlat());
    w.run(0.2);
    cross(w, () => scriptedInput(['forward']));
    vanish(w);
    w.run(1);
    w.sim.events.emit('playerDied', { pos: { ...w.player.pos } });
    w.run(0.2);
    expect(states(w)).toEqual(['unaware', 'unaware']);
    w.sim.events.emit('playerRespawn', { pos: { ...w.player.pos } });
    w.run(20);
    expect(w.ninjas.map((n) => distXZ(n.pos, at(0, 0, FIRE)) < 3)).toEqual([true, true]);
    Object.assign(w.player.pos, at(0, 0, -5));
    w.run(0.1);
    expect(cross(w, () => scriptedInput(['forward'])).alert.every((t) => t > 0)).toBe(true);
  });
  it('the level check says in plain words what is wrong with an alarm', () => {
    const say = (a: Partial<EnemySpawn>, b: Partial<EnemySpawn> = a) => alarmProblems({ ...wideFlat(), spawns: { ...wideFlat().spawns, enemies: [spawn(1, at(0, 0, 0), 0, a), spawn(2, at(2, 0, 0), 0, b)] } });
    const alarm = { gates: [GATE] };
    expect(say({ alarm })).toEqual([]);
    expect(say({})).toEqual([]);
    expect(say({ alarm, guardBox: GATE })[0]).toContain('guardBox');
    expect(say({ alarm }, {})[0]).toContain('group 1');
    expect(say({ alarm: { gates: [] } })[0]).toContain('no gate');
    expect(say({ alarm, class: 'archer' })[0]).toContain('archer');
  });
  it('beside a guard box, a reserve or an ambush the field is ignored', () => {
    const w = setupReal(pair(true, { guardBox: box3(-6, -1, FIRE - 6, 6, 5, FIRE + 6) }), at(0, 0, -5), wideFlat());
    w.run(0.2);
    expect(cross(w, () => scriptedInput(['forward'])).alert).toEqual([-1, -1]);
  });
  it('without the field a red is as he was: the same fight with an absent field and with one whose gate he never enters', () => {
    const run = (alarm: EnemySpawn['alarm']) => {
      const w = setupReal([-1.2, 1.2].map((x, i) => spawn(2000 + i, at(x, 0, 14), Math.PI, alarm ? { alarm } : {})), at(0, 0, 0), wideFlat());
      const steps: string[] = [];
      w.run(20, (t) => scriptedInput(t % 3 < 1 ? ['forward'] : [], t % 2 < 0.02 ? ['attack'] : []), () => steps.push(JSON.stringify([w.player.pos, ...w.ninjas.map((n) => [n.pos, n.hp(), n.awareness()])])));
      return steps;
    };
    const plain = run(undefined), far = run({ gates: [box3(150, 0, 150, 152, 4, 152)] });
    expect(far.findIndex((s, i) => s !== plain[i])).toBe(-1);
  });
});
