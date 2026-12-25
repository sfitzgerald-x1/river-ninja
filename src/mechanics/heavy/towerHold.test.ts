// The summer tower, not a stack of boxes. Reproduce the runner's stand-by and
// release; the player is pinned so the knight's responses can be measured alone.
import { beforeAll, expect, it } from 'vitest';
import { FIXED_DT, type Battle, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { HALL_FIRST_ON } from '../../world/journey/palace/hallIsFirst';
import * as palaceGround from '../../world/palaceGround';
import { Battles } from '../enemies/battle';
import { inArena, setActiveActGround, setArrivedInAct, setStandsBy, standsBy } from '../shared/battle';
import { deliverHit, makeHit } from '../shared/damage';
import { inPicture } from '../shared/perception';
import { H, HEAVY_AI, HEAVY_LEAP } from './heavy';
import { alertOn, at, setup } from './testkit';

// The summer court and its groups land in other pieces: these rows are skipped until both files are here, then run by themselves.
const court = Object.values(import.meta.glob('../../world/journey/palace/courtBattle.testkit.ts', { eager: true }))[0] as { courtLevel(seed: number, groups: boolean): Level } | undefined;
const garden = Object.values(import.meta.glob('../../world/journey/palace/gardenGroups.ts', { eager: true }))[0] as { placeGardenGroups(level: Level): Battle } | undefined;
const templeCourt = Object.values(import.meta.glob('../../world/journey/palace/templeCourt.ts', { eager: true }))[0] as { TEMPLE_COURT_ON: { on: boolean } } | undefined;
const NO_COURT = !court || !garden;
/** The court is off as shipped: on while this level is built, then as it was. */
function buildCourt(): { level: Level; battle: Battle } {
  const switches = [HALL_FIRST_ON, templeCourt!.TEMPLE_COURT_ON, (palaceGround as unknown as { TEMPLE_COURT_GROUND_ON: { on: boolean } }).TEMPLE_COURT_GROUND_ON];
  const before = switches.map((s) => s.on);
  try {
    for (const s of switches) s.on = true;
    const level = court!.courtLevel(1, false);
    return { level, battle: garden!.placeGardenGroups(level) };
  } finally { switches.forEach((s, i) => { s.on = before[i]; }); }
}

let level: Level, summer: Battle, top: Vec3, terrace: Vec3, lawn: Vec3;
beforeAll(() => {
  if (NO_COURT) return;
  const built = buildCourt();
  level = built.level;
  summer = built.battle;
  const b = { ...summer };
  level.battles = [b];
  const leaps = b.leaps!;
  top = leaps[2].high;
  terrace = leaps[2].low;
  lawn = at(65, leaps[0].low.y, 865);
  const drum = (q: Vec3) => {
    const { min, max } = level.solids.find(s => s.tag === 'summer-tower' && s.box.max.y === q.y)!.box;
    return box3(min.x, q.y - 0.5, min.z, max.x, q.y + 3, max.z);
  };
  b.towerHold = { ...(b.towerHold ?? { id: 3110, top: drum(top), terrace: drum(terrace) }), belowSec: 25 }; // (these rows' own number: the garden's may change)
}, 120_000);

// Start 10, on the lawn west of the old stand-by box. Run the actual joining
// and siege rules, without the gate crowd: only the sorcerer's call is needed
// to see when the shared engagedOn condition fires. No scripted release.
it.skipIf(NO_COURT).each([[26, 858], [40, 855]])('summer from the gate (%i, %i): sets out after 18 s, joining alone does not call the siege', (x, z) => {
  const act = summer.acts![1], keeper = act.keeper!, caster = act.caster!;
  const wave = act.later!.find(l => l.ids.includes(caster))!;
  const b: Battle = { groupId: summer.groupId, gap: summer.gap, ground: summer.ground, strip: summer.strip,
    towerHold: summer.towerHold, leaps: summer.leaps, standBy: summer.standBy?.filter(s => s.id === keeper),
    acts: [{ keeper, ground: act.ground, mains: [keeper, caster], later: [wave] }] };
  const post = level.spawns.enemies.find(s => s.id === keeper)!;
  const enemies = [{ ...post, pos: { ...top } }];
  const scene = { ...level, battles: [b], spawns: { ...level.spawns, enemies } };
  const w = setup(enemies, at(x, lawn.y + 0.001, z), scene), runner = new Battles(scene);
  const h = w.heavies[0], p = w.player, ph = w.sim.physics;
  p.update = () => {};
  p.grounded = true;
  p.pos.y = ph.groundHeight(x, z, lawn.y + 1).y + 0.001;
  let alert = Infinity, joined = Infinity, flight = Infinity, down = Infinity, reach = Infinity, siege = Infinity;
  let outside = 0;
  for (let step = 0; step < 60 * 60; step++) {
    p.health.hp = p.health.max;
    w.step();
    const calls = runner.step(w.ctx()), t = w.sim.time;
    if (h.awareness() === 'alert') alert = Math.min(alert, t);
    if (Number.isFinite(alert) && !standsBy(ph, h)) joined = Math.min(joined, t);
    if (calls.arrivals?.some(c => c.ids.includes(caster))) siege = Math.min(siege, t);
    if (!Number.isFinite(alert)) continue;
    if (t === alert) setArrivedInAct(ph, b.groupId, new Set([keeper]));
    if (!inArena(ph, h, h.pos.x, h.pos.z, h.pos.y)) outside++;
    if (!h.view().grounded && h.pos.y < top.y - 0.1) flight = Math.min(flight, t);
    if (h.pos.y < lawn.y + 0.1) down = Math.min(down, t);
    if (Math.abs(h.pos.y - p.pos.y) < 2 && distXZ(h.pos, p.pos) < 6) reach = Math.min(reach, t);
    if (Number.isFinite(reach) && Number.isFinite(siege)) break;
  }
  const hit = w.events('hit', e => e.attackerId === keeper && e.targetId === p.id)[0]?.time ?? Infinity;
  console.log('WATCH gate', { x, z, alert, joined, flight, down, reach, siege, hit, outside });
  expect(joined - alert).toBeLessThanOrEqual(2 * FIXED_DT);
  expect(flight - alert).toBeGreaterThanOrEqual(18 - FIXED_DT);
  expect(flight - alert).toBeLessThan(20);
  expect(down - alert).toBeLessThan(30);
  expect(reach - alert).toBeLessThan(55);
  expect(outside).toBe(0);
  expect(siege).toBeCloseTo(Math.min(hit, 35), 1);
}, 60_000);

function watch(start = top) {
  const b = level.battles![0], post = level.spawns.enemies.find(s => s.id === 3110)!;
  const w = setup([{ ...post, pos: { ...start }, yaw: Math.atan2(lawn.x - start.x, lawn.z - start.z) }], { ...lawn }, level);
  const h = w.heavies[0], p = w.player;
  setActiveActGround(w.sim.physics, b.groupId, b.acts![1].ground!);
  // Leave pose and grounding under the test's control, including mid-jump and hangs.
  p.update = () => {};
  function pin(q: Vec3, grounded = true) {
    Object.assign(p.pos, q, { y: q.y + 0.001 });
    p.grounded = grounded;
    p.yaw = Math.atan2(h.pos.x - q.x, h.pos.z - q.z);
    p.health.hp = p.health.max;
  }
  pin(lawn);
  setStandsBy(w.sim.physics, h.id, true);
  w.step();
  setStandsBy(w.sim.physics, h.id, false);
  const wake = w.sim.time;
  function run(q: Vec3, seconds: number, each?: () => void, grounded = true) {
    for (let i = 0; i < Math.round(seconds / FIXED_DT); i++) {
      pin(q, grounded);
      if (i % 30 === 0) alertOn(w, h);
      w.step();
      each?.();
    }
  }
  const star = (damage: number) => deliverHit(w.ctx(), h, makeHit(p, h, { kind: 'shuriken', damage, knockback: 0 }));
  const tells = () => w.events('enemyTelegraph', e => e.enemyId === h.id);
  return { w, h, p, wake, pin, run, star, tells };
}

it.skipIf(NO_COURT)('lawn: visible on the upper platforms through 24 s, starts the descent by 26 s', () => {
  const { w, h, wake, run } = watch();
  const input = { ...emptyInput(), aspect: 16 / 9, cameraPos: at(lawn.x - 3, lawn.y + 2.2, lawn.z + 3), aimDir: at(25, 9, -16) };
  let lowest = Infinity, visible = 0, crouch = Infinity, flight = Infinity;
  run(lawn, 27.1, () => {
    const t = w.sim.time - wake;
    if (t <= 24 + 1e-8) {
      lowest = Math.min(lowest, h.pos.y);
      if (inPicture({ ...w.ctx(), input }, { ...h.pos, y: h.pos.y + H - 0.1 })) visible++;
    }
    if (h.view().anim === 'crouch') crouch = Math.min(crouch, t);
    if (!h.view().grounded) flight = Math.min(flight, t);
  });
  console.log('WATCH lawn', { lowest, visible, crouch, flight });
  expect(lowest).toBeGreaterThanOrEqual(terrace.y - 0.01);
  expect(visible).toBe(24 / FIXED_DT);
  expect(crouch).toBeGreaterThanOrEqual(25 - 1e-8);
  expect(crouch).toBeLessThanOrEqual(26);
  expect(flight - crouch).toBeGreaterThanOrEqual(HEAVY_LEAP.windup - FIXED_DT);
  expect(flight - crouch).toBeLessThanOrEqual(HEAVY_LEAP.windup + 2 * FIXED_DT);
});

it.skipIf(NO_COURT)('comes all the way down when the player guards the foot of the summer tower', () => {
  // Seed 1, foot holder, start 5. The lower drum is too shallow at one
  // sample along its rim; the next one lands inside the player's 2 m circle.
  const foot = at(81.02, lawn.y, 849.79);
  const { w, h, wake, run } = watch();
  const landings: number[] = [];
  let airborne = false, clearance = Infinity, firstFlight = Infinity;
  run(foot, 32, () => {
    const elapsed = w.sim.time - wake;
    const flying = !h.view().grounded;
    if (flying) firstFlight = Math.min(firstFlight, elapsed);
    if (airborne && !flying) {
      landings.push(elapsed);
      clearance = Math.min(clearance, distXZ(h.pos, foot));
    }
    airborne = flying;
  });
  console.log('DESCENT at tower foot', { firstFlight, landings, clearance });
  expect(firstFlight).toBeGreaterThanOrEqual(25 + HEAVY_LEAP.windup - FIXED_DT);
  expect(landings).toHaveLength(3);
  expect(clearance).toBeGreaterThanOrEqual(HEAVY_LEAP.playerClear);
  expect(h.pos.y).toBeCloseTo(foot.y, 1);
  expect(distXZ(h.pos, foot)).toBeLessThan(6);
});

it.skipIf(NO_COURT)('a blocked or zero-cost star leaves the watch intact; a damaging star starts pursuit', () => {
  const { h, star, run, w } = watch();
  run(lawn, 2);
  const hp = h.hp();
  expect(star(6).deflected).toBe(true);
  run(lawn, 1);
  h.yaw += Math.PI;
  expect(star(0).damage).toBe(0);
  run(lawn, 2);
  expect(h.hp()).toBe(hp);
  expect(h.holdsOff()).toBe(true);
  h.yaw += Math.PI;
  expect(star(6).damage).toBeGreaterThan(0);
  expect(h.hp()).toBeLessThan(hp);
  expect(h.holdsOff()).toBe(false);
  const t = w.sim.time;
  let flight = Infinity;
  run(lawn, 4, () => { if (!h.view().grounded) flight = Math.min(flight, w.sim.time - t); });
  console.log('WATCH star to flight', flight);
  expect(flight).toBeLessThanOrEqual(4);
  expect(h.pos.y).toBeLessThan(top.y - 1);
});

it.skipIf(NO_COURT)('a jump cannot release him; one step on top does, until death or restart', () => {
  const { h, w, run, tells } = watch();
  const beside = at(top.x + 2, top.y, top.z);
  run(beside, 1, undefined, false);
  expect(h.holdsOff()).toBe(true);
  const t = w.sim.time;
  run(beside, 4);
  expect(tells()[0].time - t).toBeLessThanOrEqual(4);
  expect(h.holdsOff()).toBe(false);
  run(lawn, 6);
  expect(h.holdsOff()).toBe(false);
  expect(h.pos.y).toBeLessThan(top.y - 1);
  h.restart(w.ctx());
  run(lawn, 2);
  expect(h.holdsOff()).toBe(true);
  run(beside, FIXED_DT);
  run(lawn, FIXED_DT);
  expect(h.holdsOff()).toBe(false);
  w.sim.events.emit('playerRespawn', { pos: lawn });
  run(lawn, FIXED_DT);
  expect(h.holdsOff()).toBe(true);
});

it.skipIf(NO_COURT)('fights on the middle terrace without descending farther; the time on the lawn adds up', () => {
  const { h, run, tells } = watch();
  run(lawn, 20);
  const across = at(86.3, terrace.y, 849.5);
  let lowest = Infinity;
  run(across, 10, () => { lowest = Math.min(lowest, h.pos.y); });
  expect(lowest).toBeCloseTo(terrace.y, 2);
  expect(tells().length).toBeGreaterThan(0);
  expect(h.holdsOff()).toBe(false);
  run(lawn, 5 - FIXED_DT);
  expect(h.holdsOff()).toBe(true);
  expect(h.pos.y).toBeCloseTo(terrace.y, 2);
  run(lawn, FIXED_DT);
  expect(h.holdsOff()).toBe(false);
  run(lawn, 6);
  expect(h.pos.y).toBeLessThan(terrace.y - 1);
});

it.skipIf(NO_COURT)('a cut at the terrace rim releases him even if the player drops away', () => {
  const { h, w, run, p } = watch(terrace);
  const edge = at(87.1, terrace.y, 851.4);
  run(edge, FIXED_DT);
  h.yaw = p.yaw;
  const r = deliverHit(w.ctx(), h, makeHit(p, h, { kind: 'swipe', damage: 6, knockback: 0 }));
  expect(r.damage).toBeGreaterThan(0);
  run(lawn, 5);
  expect(h.holdsOff()).toBe(false);
  expect(h.pos.y).toBeLessThan(terrace.y - 1);
});

it.skipIf(NO_COURT).each(['top', 'terrace'] as const)('a hang 1.8 m under the %s rim takes no turn or unannounced blow', name => {
  const upper = name === 'top', mark = upper ? top : terrace;
  // Stand just inside the lip above the hanging player, not across the platform.
  const above = upper ? at(91.15, mark.y, 850.2) : at(84.4, mark.y, 844.55);
  const { w, h, run, tells } = watch(above);
  const rim = upper ? at(91.15, mark.y - 1.8, 851.13) : at(83.55, mark.y - 1.8, 844.55);
  run(rim, 8, undefined, false);
  const hits = w.events('hit', e => e.attackerId === h.id);
  console.log('WATCH hang', name, 'warnings', tells().length, 'hits', hits.length, 'drift', distXZ(h.pos, above));
  expect(h.holdsOff()).toBe(true);
  expect(tells()).toHaveLength(0);
  expect(hits).toHaveLength(0);
  expect(distXZ(h.pos, above)).toBeLessThan(0.1);
});

it.skipIf(NO_COURT)('inside the top box at the right height but without drum support is not a stand', () => {
  const { h, run } = watch();
  const b = level.battles![0].towerHold!.top;
  run(at(b.min.x + 0.1, top.y, b.max.z - 0.1), 1);
  expect(h.holdsOff()).toBe(true);
});

it.skipIf(NO_COURT)('a top stand does not skip the joining grace', () => {
  const { run, wake, tells } = watch();
  run(at(top.x + 2, top.y, top.z), 4);
  const warning = tells()[0].time - wake;
  console.log('WATCH top to warning', warning);
  expect(warning).toBeGreaterThanOrEqual(HEAVY_AI.joinHold - FIXED_DT - 1e-9);
  expect(warning).toBeLessThanOrEqual(4);
});
