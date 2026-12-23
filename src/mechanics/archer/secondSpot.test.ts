// AN ARCHER's SECOND SPOT (EnemySpawn.secondSpot; the Mechanics Lead's ruling): a man she is alert to stands on the roof over her post and
// she has no shot at him from it: she walks down her stair to the spot, shoots from there and goes home when he is off the roof. The tower
// is built here from solids to the real one's measurements, shifted by SHIFT (world → the flat level, its ground at 0).
//
// WHAT THE SPOT CAN DO (row b0, by geometry): from the stair's foot her bow has a clear line past the roof's edge to a man on its western
// 1.4 m, and he is 31 to 38° up: more than the 30° an archer sees at her post, so she looks up to 45° while she is alert and away from it
// (the lead's ruling; row s). The eastern half is cover from her (row c). `relay` (a group mate's call, `notice`) keeps her alert at the spot
// where a row needs it.
import { describe, expect, it } from 'vitest';
import { BODY_SIZE, type EnemySpawn, type HitInfo, type InputState, type Level } from '../../core/contract';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { groundTop } from '../enemies';
import { deliverHit, makeHit } from '../shared/damage';
import { yawToward } from '../shared/targeting';
import { LAUNCH, NINJA } from '../shared/tuning';
import { ARCHER_AI, type ArcherActor } from './archer';
import { secondSpotProblems } from './secondSpot';
import { arena, archerSpawn, at, bladeSpawn, factory, flatLevel, solid, type Arena, type PlayerKind } from './testkit';

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const e = (x: unknown) => x as Any;
const say = (s: string) => console.log(`[second-spot] ${s}`);
const T_ROW = { timeout: 120_000 };
const T_LONG = { timeout: 600_000 };

// ---------------------------------------------------------------- the tower
const SHIFT = at(-57, -6.6, 68);
const T = (x: number, y: number, z: number): Vec3 => at(x + SHIFT.x, y + SHIFT.y, z + SHIFT.z);
const boxT = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
  const a = T(x0, y0, z0), b = T(x1, y1, z1);
  return box3(a.x, a.y, a.z, b.x, b.y, b.z);
};
const GROUND = 6.6, FLOOR = 10.11, ROOF = 12.31, TREADS = 11;
const TREAD = (59.5 - 53.4) / TREADS;
const RISE = (FLOOR - GROUND) / (TREADS + 1); // 0.2925 (the last rise is the step from the lowest tread to the ground)
const topOf = (k: number) => FLOOR - RISE * k; // tread k = 1 (under the floor) … 11 (the lowest)
/** The top under the point x (world) of the stair, floor or ground. */
const topAt = (x: number) => (x >= 59.5 ? FLOOR : x < 53.4 ? GROUND : topOf(Math.min(TREADS, Math.floor((59.5 - x) / TREAD) + 1)));
function tower(missing: readonly number[] = []): Level {
  const s = [solid(boxT(59.5, GROUND, -69.5, 62.5, FLOOR, -66.5)), solid(boxT(59.5, ROOF - 0.2, -69.5, 62.5, ROOF, -66.5), 'wood', { tag: 'roof' })];
  for (let k = 1; k <= TREADS; k++) if (!missing.includes(k)) s.push(solid(boxT(59.5 - TREAD * k, GROUND, -69.5, 59.5 - TREAD * (k - 1), topOf(k), -66.5)));
  for (const x of [59.5, 62.35]) for (const z of [-69.5, -66.65]) s.push(solid(boxT(x, FLOOR, z, x + 0.15, ROOF - 0.2, z + 0.15), 'wood'));
  return flatLevel(s);
}
const POST = T(61.7, FLOOR, -69.1);
const WATCH = T(54, 8, -77);
const GIVEN = T(53.8, topAt(53.8), -68.7);
const CLEARING = T(54, GROUND, -77);
const HIDE = T(130, GROUND, -67.6); // 68 m off, behind the tower: beyond every sight and hearing of hers
const onRoof = (x: number) => T(x, ROOF, -68);
const lookout = (spot?: Vec3, extra: Partial<EnemySpawn> = {}): EnemySpawn => archerSpawn(10, POST, yawToward(POST, WATCH), { watch: [WATCH], ...(spot ? { secondSpot: spot } : {}), ...extra });

function setup(spot: Vec3 | undefined, player: PlayerKind, playerAt = HIDE) {
  const w = arena([lookout(spot)], playerAt, { level: tower(), player });
  return { w, a: w.archers[0] };
}
const heal = (w: Arena) => void e(w.player).health.heal(5);
/** Put the REAL player somewhere (no respawn for her: he publishes his hazard returns). */
const put = (w: Arena, p: Vec3) => void e(w.player).teleport(p, w.ctx(), 0);
/** The stub stands where it is told, whatever strikes it. */
const pin = (w: Arena, x: number, z: number) => {
  w.player.pos.x = x;
  w.player.pos.z = z;
  heal(w);
};
/** A group mate's call: he is at `p`. */
const relay = (w: Arena, a: ArcherActor, p: Vec3) => a.notice(w.ctx(), { ...p }, 'group');
/** `each` for Arena.run: a relay every half second, then `then`. */
const relaying = (w: Arena, a: ArcherActor, p: Vec3, then: () => boolean | void) => {
  let n = 0;
  return () => {
    if (n++ % 30 === 0) relay(w, a, p);
    heal(w);
    return then();
  };
};
/** Send her out: called to a man on the roof until `there`. */
function sendOut(w: Arena, a: ArcherActor, there: () => boolean, man = onRoof(61)) {
  w.run(0.3);
  let ok = false;
  w.run(8, undefined, relaying(w, a, man, () => (ok = there())));
  expect(ok, 'she went out').toBe(true);
}
const atSpot = (a: ArcherActor, spot = GIVEN) => a.secondSpotLeg() === 'out' && distXZ(a.pos, spot) <= 0.3;
/** Her feet are on the tower: over its floor or stair (her body may stand out past an edge by its radius), never on the ground. */
const onTower = (p: Vec3) => {
  const lo = T(53.4, GROUND, -69.5), hi = T(62.5, GROUND, -66.5), r = 0.36;
  return p.x >= lo.x - r && p.x <= hi.x + r && p.z >= lo.z - r && p.z <= hi.z + r && p.y >= topOf(TREADS) + SHIFT.y - 0.05;
};
const home = (a: ArcherActor) => a.secondSpotLeg() === 'post' && distXZ(a.pos, POST) <= 0.5 && Math.abs(a.pos.y - POST.y) < 0.1;
const settled = (a: ArcherActor) => home(a) || (atSpot(a) && a.view().grounded);
/** World coordinates, for the printed lines. */
const show = (p: Vec3) => `(${(p.x - SHIFT.x).toFixed(2)}, ${(p.y - SHIFT.y).toFixed(2)}, ${(p.z - SHIFT.z).toFixed(2)})`;
const mean = (l: number[]) => (l.length ? l.reduce((s, v) => s + v, 0) / l.length : NaN);
/** The longest time she stood still and idle with him within 5 m, away from her post (at her post every rule is today's). */
function idleMeter(w: Arena, a: ArcherActor) {
  const m = { now: 0, worst: 0, step: () => {} };
  m.step = () => {
    const d = a.debug();
    const still = Math.hypot(a.vel.x, a.vel.z) < 0.3 && d.shot === 'none' && d.react === 'none';
    m.now = a.secondSpotLeg() !== 'post' && still && w.player.alive() && distXZ(a.pos, w.player.pos) <= 5 ? m.now + 1 / 60 : 0;
    m.worst = Math.max(m.worst, m.now);
  };
  return m;
}
/** When she first answers a man beside her: a tell (bow or knife), or 0.5 m farther from him than she was. */
function answerMeter(w: Arena, a: ArcherActor) {
  const t0 = w.sim.time, n0 = w.events('enemyTelegraph').length, d0 = distXZ(a.pos, w.player.pos);
  const m = { t: -1, how: 'nothing', step: () => {} };
  m.step = () => {
    if (m.t >= 0) return;
    if (w.events('enemyTelegraph').length > n0) m.how = String(w.events('enemyTelegraph')[n0].p.kind);
    else if (distXZ(a.pos, w.player.pos) >= d0 + 0.5) m.how = 'backs away';
    else return;
    m.t = w.sim.time - t0;
  };
  return m;
}

describe('an archer\'s second spot', () => {
  it('a: without the field, and with it while the condition is not met, she is step for step the same; without it she never leaves her surface', T_ROW, () => {
    const x = setup(undefined, 'stub', CLEARING), y = setup(GIVEN, 'stub', CLEARING);
    for (let i = 0; i < 20 * 60; i++) {
      x.w.step();
      y.w.step();
      const s = (a: ArcherActor) => ({ pos: { ...a.pos }, yaw: a.yaw, aware: a.awareness(), shots: a.shotsFired, shot: a.debug().shot });
      expect(s(y.a), `step ${i}`).toEqual(s(x.a));
      expect(y.a.secondSpotLeg()).toBe('post');
    }
    expect(x.a.shotsFired).toBeGreaterThan(0);
    const { w, a } = setup(undefined, 'stub');
    w.run(0.3);
    Object.assign(w.player.pos, onRoof(61));
    let far = 0, low = Infinity;
    w.run(20, undefined, relaying(w, a, onRoof(61), () => {
      far = Math.max(far, distXZ(a.pos, POST));
      low = Math.min(low, a.pos.y);
    }));
    say(`a: 20 s in her view, field or none: identical, ${x.a.shotsFired} arrows each; he on the roof and no field: at most ${far.toFixed(2)} m from her post, never below ${(low - SHIFT.y).toFixed(2)}`);
    expect(low).toBeGreaterThanOrEqual(POST.y - ARCHER_AI.postSurfaceDy);
    expect(far).toBeLessThanOrEqual(ARCHER_AI.postRadius + 0.1);
  });

  it('b0: the geometry: at the spot she has a line to a man on the western 1.3 m of the roof, and he is higher up than she sees at her post, never higher than she sees out there', T_ROW, () => {
    const { w } = setup(undefined, 'stub');
    const phys = w.sim.physics;
    const y = groundTop(phys, GIVEN.x, GIVEN.z, GIVEN.y + 0.45).y; // (where her body rests: the higher tread under it)
    const look = (x: number) => {
      const man = onRoof(x);
      const yaw = yawToward(GIVEN, man);
      const bow = at(GIVEN.x + Math.sin(yaw) * ARCHER_AI.bowForward, y + ARCHER_AI.bowHeight, GIVEN.z + Math.cos(yaw) * ARCHER_AI.bowForward);
      const up = (Math.atan2(man.y + BODY_SIZE.player.height / 2 - (y + NINJA.eyeHeight), distXZ(man, GIVEN)) * 180) / Math.PI;
      return { up, line: phys.lineOfSight(bow, at(man.x, man.y + BODY_SIZE.player.height * 0.6, man.z)) };
    };
    const row = [59.7, 60, 60.3, 60.6, 60.8, 61, 61.5, 62].map((x) => ({ x, ...look(x) }));
    say(`b0: ${row.map((q) => `${q.x}: ${q.up.toFixed(1)}° up, line ${q.line}`).join(' · ')}`);
    for (const q of row.filter((k) => k.x <= 60.8)) {
      expect(q.line, `line at ${q.x}`).toBe(true);
      expect(q.up, `at ${q.x}`).toBeGreaterThan(NINJA.visionUpDeg);
      expect(q.up, `at ${q.x}`).toBeLessThan(ARCHER_AI.secondSpot.upDeg);
    }
  });

  it('s: how far up she sees: 30° at her post, unaware or alert; 45° alert on her way and at the spot; 30° again once she has lost him and at home; without the field 30° always', T_ROW, () => {
    const { w, a } = setup(GIVEN, 'real');
    const up: Record<string, number> = { 'unaware at her post': a.looksUpTo() };
    w.run(0.3);
    relay(w, a, onRoof(60.2));
    w.step();
    expect([a.awareness(), a.secondSpotLeg()]).toEqual(['alert', 'post']);
    up['alert at her post'] = a.looksUpTo();
    sendOut(w, a, () => a.secondSpotLeg() === 'out' && a.awareness() === 'alert' && a.pos.x < T(57, 0, 0).x, onRoof(60.2));
    up['on her way'] = a.looksUpTo();
    sendOut(w, a, () => atSpot(a) && a.awareness() === 'alert', onRoof(60.2));
    up['at the spot'] = a.looksUpTo();
    let lost = false;
    w.run(20, undefined, () => (lost = a.secondSpotLeg() !== 'post' && a.awareness() !== 'alert')); // (nobody calls any more, he is far off)
    expect(lost, 'she lost him out there').toBe(true);
    up['lost him, out there'] = a.looksUpTo();
    let back = false;
    w.run(20, undefined, () => (back = home(a)));
    expect(back, 'home again').toBe(true);
    up['home again'] = a.looksUpTo();
    const plain = setup(undefined, 'real');
    plain.w.run(0.3);
    let most = 0;
    plain.w.run(10, undefined, relaying(plain.w, plain.a, onRoof(60.2), () => void (most = Math.max(most, plain.a.looksUpTo()))));
    up['no field, called for 10 s'] = most;
    say(`s: ${Object.entries(up).map(([k, v]) => `${k} ${v}°`).join(' · ')}`);
    expect(up).toEqual({ 'unaware at her post': 30, 'alert at her post': 30, 'on her way': 45, 'at the spot': 45, 'lost him, out there': 30, 'home again': 30, 'no field, called for 10 s': 30 });
  });

  /** Row b: he lands on the roof at `x`, at one of 20 phases of her scan, and stands there 60 s. */
  const stands = (spot: Vec3, x: number, seed: number) => {
    const { w, a } = setup(spot, 'stub');
    w.run(0.3 + (seed / 20) * a.scanCycle());
    const man = onRoof(x);
    Object.assign(w.player.pos, { x: man.x, y: man.y + 1.5, z: man.z });
    Object.assign(w.player.vel, { x: 0, y: -1, z: 0 });
    w.run(2, undefined, () => {
      pin(w, man.x, man.z);
      return w.player.view().grounded;
    });
    const own = a.awareness() === 'alert';
    if (!own) relay(w, a, man);
    const t0 = w.sim.time;
    let reached = false, far = 0;
    w.run(60, undefined, () => {
      pin(w, man.x, man.z);
      reached ||= distXZ(a.pos, spot) <= 0.3;
      if (reached) far = Math.max(far, distXZ(a.pos, spot));
    });
    const tells = w.events('enemyTelegraph', (p) => p.enemyId === a.id && p.kind === 'shoot');
    return { own, reached, first: tells.length ? tells[0].time - t0 : -1, draws: tells.length, hits: w.arrowHits().length, far };
  };
  const twenty = (name: string, x: number, spot = GIVEN) => {
    const rows = Array.from({ length: 20 }, (_, i) => stands(spot, x, i));
    const drew = rows.filter((r) => r.first >= 0);
    say(`${name}: spot ${show(spot)}: alert by her own senses ${rows.filter((r) => r.own).length} of 20, reached it ${rows.filter((r) => r.reached).length}, drew ${drew.length}; first draw mean ${mean(drew.map((r) => r.first)).toFixed(2)} s, latest ${Math.max(-1, ...drew.map((r) => r.first)).toFixed(2)} s; draws ${mean(rows.map((r) => r.draws)).toFixed(1)} and hits ${mean(rows.map((r) => r.hits)).toFixed(1)} a run; farthest from it afterwards ${Math.max(...rows.map((r) => r.far)).toFixed(2)} m`);
    return rows;
  };
  it('b1: he stands on the western part of the roof (60.2), 20 runs of 60 s: she goes there every time, draws in at least 18, the first within 6 s', T_LONG, () => {
    const rows = twenty('b1 (he at 60.2)', 60.2);
    expect(rows.filter((r) => r.reached).length).toBe(20);
    expect(rows.filter((r) => r.first >= 0 && r.first <= 6).length).toBeGreaterThanOrEqual(18);
  });
  it('b2: the same with him in the middle (61.0), just past what she reaches from the spot (printed)', T_LONG, () => {
    expect(twenty('b2 (he at 61.0)', 61)).toHaveLength(20);
  });

  it.each([['called once', false], ['called again and again', true]] as const)('c: he stands on the roof\'s eastern half, no line even from the spot (%s): no running to and fro', T_ROW, (name, calls) => {
    const { w, a } = setup(GIVEN, 'stub');
    w.run(0.3);
    const man = onRoof(62);
    Object.assign(w.player.pos, man);
    relay(w, a, man);
    // a change of direction: 1 m back from the farthest she had come (setting out counts as the first)
    let turns = 0, dir = 0, ext = a.pos.x, off = 0, n = 0;
    w.run(60, undefined, () => {
      pin(w, man.x, man.z);
      if (calls && n++ % 30 === 0) relay(w, a, man);
      const dx = a.pos.x - ext;
      if (Math.abs(dx) >= 1 && Math.sign(dx) !== dir) {
        dir = Math.sign(dx);
        turns++;
        ext = a.pos.x;
      } else if (dx * dir > 0) ext = a.pos.x;
      if (!onTower(a.pos)) off++;
    });
    say(`c (${name}): ${turns} changes of direction in 60 s, ${off} steps off the tower, ends at ${show(a.pos)} ${a.secondSpotLeg()} / ${a.awareness()}, ${a.shotsFired} arrows`);
    expect(turns).toBeLessThanOrEqual(4);
    expect(off).toBe(0);
  });

  it.each([['into the clearing in her view', CLEARING], ['behind the tower, out of her view', T(72, GROUND, -67.6)]] as const)('d: he leaves the roof %s: back at her post within 10 s', T_ROW, (name, to) => {
    const { w, a } = setup(GIVEN, 'real');
    put(w, at(onRoof(61).x, onRoof(61).y + 0.05, onRoof(61).z));
    sendOut(w, a, () => atSpot(a));
    put(w, at(to.x, to.y + 0.05, to.z));
    const t0 = w.sim.time;
    let back = -1;
    w.run(10, undefined, () => {
      heal(w);
      if (back < 0 && home(a)) back = w.sim.time - t0;
    });
    say(`d (${name}): home after ${back.toFixed(2)} s; at 10 s ${show(a.pos)} ${a.debug().role} / ${a.awareness()}`);
    expect(back).toBeGreaterThanOrEqual(0);
    expect(a.secondSpotLeg()).toBe('post');
    expect(Math.abs(a.pos.y - POST.y)).toBeLessThan(ARCHER_AI.postSurfaceDy);
    expect(distXZ(a.pos, POST)).toBeLessThanOrEqual(ARCHER_AI.postRadius + 0.1);
  });

  /** He comes down on the stair at `dx`, `dz` from her. */
  const dropBeside = (w: Arena, a: ArcherActor, dx: number, dz: number) => {
    const x = a.pos.x + dx, z = a.pos.z + dz;
    put(w, at(x, groundTop(w.sim.physics, x, z, POST.y + 0.4).y + 0.5, z));
  };
  it.each([['stands there', false], ['comes at her', true]] as const)('e: he drops onto the stair 2 m from her and %s: she backs away, stabs or draws within 2 s, never idle for longer', T_ROW, (name, comes) => {
    const { w, a } = setup(GIVEN, 'real');
    sendOut(w, a, () => atSpot(a));
    dropBeside(w, a, 2, 0);
    const answer = answerMeter(w, a), idle = idleMeter(w, a);
    let off = 0;
    const input = (): InputState => {
      if (!comes || distXZ(a.pos, w.player.pos) < 1.2) return w.input();
      w.setCamera(yawToward(w.player.pos, a.pos));
      return w.input(['forward']);
    };
    w.run(8, input, () => {
      heal(w);
      answer.step();
      idle.step();
      if (!onTower(a.pos)) off++;
    });
    say(`e (${name}): ${answer.how} after ${answer.t.toFixed(2)} s; longest idle ${idle.worst.toFixed(2)} s; tells ${w.events('enemyTelegraph').map((t) => t.p.kind).join(' ') || 'none'}; ${off} steps off the tower; ends ${show(a.pos)}`);
    expect(answer.t).toBeGreaterThanOrEqual(0);
    expect(answer.t).toBeLessThanOrEqual(2);
    expect(idle.worst).toBeLessThanOrEqual(2);
    expect(off).toBe(0);
  });

  it('f: two blades of her group walk up the stair\'s northern half past her at the spot: both by within 6 s, she is not pushed off', T_ROW, () => {
    const { w, a } = setup(GIVEN, 'real');
    sendOut(w, a, () => atSpot(a));
    // (as far up as a blade's own steering goes: it refuses the last metre and a half before a roof only 2.0 m over the floor)
    const goal = (z: number) => T(57.6, topAt(57.6), z);
    const blades = [[51.6, -67.2], [50.4, -67.3]].map(([x, z], i) => {
      const from = T(x, GROUND, z);
      const b = factory(bladeSpawn(21 + i, from, yawToward(from, goal(z)), { patrol: [goal(z)] }), w.sim.level, { shuriken: w.kit.shuriken });
      w.sim.add(b);
      return b;
    });
    const t0 = w.sim.time;
    const past = [-1, -1];
    let off = 0, far = 0;
    w.run(6, undefined, relaying(w, a, onRoof(61), () => {
      blades.forEach((b, i) => {
        if (past[i] < 0 && b.pos.x > GIVEN.x + 1.5) past[i] = w.sim.time - t0;
      });
      if (!onTower(a.pos)) off++;
      far = Math.max(far, distXZ(a.pos, GIVEN));
    }));
    say(`f: past her after ${past.map((p) => p.toFixed(2)).join(' and ')} s; she was moved ${far.toFixed(2)} m at most, ${off} steps off the tower`);
    for (const p of past) expect(p).toBeGreaterThanOrEqual(0);
    expect(off).toBe(0);
    expect(atSpot(a)).toBe(true);
  });

  const BLOWS: Record<string, { hit: Parameters<typeof makeHit>[2]; launch?: number }> = {
    "a shuriken's hit": { hit: { kind: 'shuriken', damage: 4, knockback: 3 } },
    'a stroke': { hit: { kind: 'swipe', damage: 10, knockback: 6 } },
    'a launch': { hit: { kind: 'swipe', damage: 6, knockback: 9, heavy: true }, launch: LAUNCH.vy },
    'a leg cut': { hit: { kind: 'legSweep', damage: 4, knockback: 8 } },
  };
  it.each(Object.keys(BLOWS))('g: struck on the way by %s: on or back by the rule, never on the ground beside the stair', T_ROW, (name) => {
    const { hit, launch } = BLOWS[name];
    const ends: string[] = [];
    for (const where of [57.5, 55])
      for (const side of [1.5, -1.5])
        for (const called of [true, false]) {
          const { w, a } = setup(GIVEN, 'real');
          sendOut(w, a, () => a.secondSpotLeg() === 'out' && a.pos.x < T(where, 0, 0).x);
          // (struck from one side, toward the stair's other edge)
          const from = { id: w.player.id, pos: at(a.pos.x, a.pos.y, a.pos.z + side) };
          const r = deliverHit(w.ctx(), a, { ...makeHit(from, a, hit), ...(launch ? { launch } : {}) } as HitInfo);
          expect(r.applied).toBe(true);
          w.step();
          expect(a.debug().react, 'she flinches').not.toBe('none');
          let off = 0, still = 0;
          const each = () => {
            if (!onTower(a.pos)) off++;
            still = settled(a) ? still + 1 : 0;
          };
          w.run(10, undefined, called ? relaying(w, a, onRoof(61), each) : each);
          ends.push(`${home(a) ? 'post' : atSpot(a) ? 'spot' : show(a.pos)}`);
          expect(off, `steps off the tower (x ${where}, side ${side}, called ${called})`).toBe(0);
          expect(still, `settled at the end, ${show(a.pos)}`).toBeGreaterThan(0);
        }
    say(`g (${name}): ends at ${ends.join(', ')}`);
  });

  it.each([['on the way', false], ['at the spot', true]] as const)('h: he is killed, or the run is reset, while she is out (%s): back at her post, unaware', T_ROW, (name, there) => {
    for (const how of ['killed', 'reset'] as const) {
      const { w, a } = setup(GIVEN, 'real');
      sendOut(w, a, () => (there ? atSpot(a) : a.secondSpotLeg() === 'out' && a.pos.x < T(57, 0, 0).x));
      if (how === 'killed') deliverHit(w.ctx(), w.player, makeHit(a, w.player, { kind: 'enemyArrow', damage: 99, knockback: 0 }));
      else w.player.respawn(HIDE, w.ctx());
      const t0 = w.sim.time;
      let back = -1;
      w.run(10, undefined, () => {
        if (back < 0 && home(a)) back = w.sim.time - t0;
      });
      say(`h (${name}, ${how}): home after ${back.toFixed(2)} s, ${a.awareness()}`);
      expect(back).toBeGreaterThanOrEqual(0);
      expect(home(a)).toBe(true);
      expect(a.awareness()).toBe('unaware');
    }
  });

  it.each([['out', 'killed'], ['out', 'far off'], ['back', 'killed'], ['back', 'far off']] as const)('i: he drops beside her in the middle of the stair on her way %s, and is then %s: she answers, and ends at the spot or her post', T_ROW, (leg, gone) => {
    const { w, a } = setup(GIVEN, 'real');
    if (leg === 'out') sendOut(w, a, () => a.secondSpotLeg() === 'out' && a.pos.x < T(56.5, 0, 0).x);
    else {
      sendOut(w, a, () => atSpot(a));
      let on = false;
      w.run(8, undefined, () => (on = a.secondSpotLeg() === 'back' && a.pos.x > T(55.5, 0, 0).x)); // (nobody calls any more: she has lost him)
      expect(on, 'she is on her way home').toBe(true);
    }
    dropBeside(w, a, 1.2, 0.6);
    const answer = answerMeter(w, a), idle = idleMeter(w, a);
    let off = 0;
    const each = () => {
      answer.step();
      idle.step();
      if (!onTower(a.pos)) off++;
    };
    w.run(3, undefined, () => {
      heal(w);
      each();
    });
    if (gone === 'killed') deliverHit(w.ctx(), w.player, makeHit(a, w.player, { kind: 'enemyArrow', damage: 99, knockback: 0 }));
    else put(w, HIDE);
    const t0 = w.sim.time;
    let t = -1;
    w.run(10, undefined, () => {
      if (!onTower(a.pos)) off++;
      if (!settled(a)) t = -1;
      else if (t < 0) t = w.sim.time - t0;
    });
    say(`i (${leg}, ${gone}): ${answer.how} after ${answer.t.toFixed(2)} s, longest idle ${idle.worst.toFixed(2)} s; ${home(a) ? 'at her post' : atSpot(a) ? 'at the spot' : show(a.pos)} after ${t.toFixed(2)} s; ${off} steps off the tower`);
    expect(answer.t).toBeGreaterThanOrEqual(0);
    expect(answer.t).toBeLessThanOrEqual(2);
    expect(idle.worst).toBeLessThanOrEqual(2);
    expect(t).toBeGreaterThanOrEqual(0);
    expect(off).toBe(0);
  });
});

describe('the level\'s check: secondSpotProblems', () => {
  const check = (spawn: EnemySpawn, level = tower()) => {
    level.spawns.enemies = [spawn];
    const p = secondSpotProblems(level);
    for (const s of p) {
      say(`check: ${s}`);
      expect(s).toContain(`spawn ${spawn.id}`);
    }
    return p;
  };
  it('this tower passes, with the spot and without', T_ROW, () => {
    expect(check(lookout(GIVEN))).toEqual([]);
    expect(check(lookout())).toEqual([]);
  });
  it('it fails with the spot in the air, inside the roof\'s post, 0.1 m from a drop, on a stair that misses three treads, on a blade, on an archer without watch', T_ROW, () => {
    expect(check(lookout(at(GIVEN.x, GIVEN.y + 1, GIVEN.z))).join()).toMatch(/off the ground/);
    expect(check(lookout(T(59.575, FLOOR, -69.425))).join()).toMatch(/no room for her body/);
    expect(check(lookout(T(57, topAt(57), -69.4))).join()).toMatch(/from an edge/);
    expect(check(lookout(GIVEN), tower([5, 6, 7])).join()).toMatch(/cannot be walked to/);
    expect(check(bladeSpawn(11, POST, 0, { watch: [WATCH], secondSpot: GIVEN })).join()).toMatch(/only an archer/);
    expect(check(lookout(GIVEN, { watch: undefined })).join()).toMatch(/0 watch points/);
  });
  it('the journey has no problem', T_LONG, () => {
    const L = buildJourney(1);
    const n = L.spawns.enemies.filter((s) => s.secondSpot).length;
    const p = secondSpotProblems(L);
    say(`check: buildJourney(1): ${n} spawns carry a second spot${n ? '' : ' (none has the field today: nothing was checked)'}, ${p.length} problems${p.length ? `: ${p.join(' ')}` : ''}`);
    expect(p).toEqual([]);
  });
});
