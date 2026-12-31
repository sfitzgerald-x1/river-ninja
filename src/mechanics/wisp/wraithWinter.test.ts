import { expect, it } from 'vitest';
import { FIXED_DT, type EnemySpawn } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { at, flatLevel } from '../archer/testkit';
import { squadFor } from '../enemies/squad';
import { NO_HIT } from '../shared/damage';
import { inPicture } from '../shared/perception';
import { findLevelRiseSpot } from './wallRoute';
import { WISP, type WispHost } from './wisp';
import { WRAITH, WraithActor } from './wraith';

const reach = WISP.charge.maxLen + WISP.charge.short;
function fixture(mode: 'acts' | 'plain' | 'solo' | 'winter', z = 8.5, id = 3314) {
  const L = flatLevel(), ground = [box3(-50, -2, -50, 50, 10, 50)];
  const sp: EnemySpawn = { id, kind: 'ninja', class: 'wisp', pos: at(0, 0, z), yaw: Math.PI, groupId: id === 4010 ? 4010 : 700, ground };
  L.spawns.enemies = [sp];
  if (mode !== 'solo') L.battles = [{ groupId: 700, ground, gap: 0.4,
    opening: id === 7716 ? { mourning: true, quiet: 1.5, alone: 5 } : undefined, // funeral after the knight fell
    acts: mode === 'acts' ? [{ ground, company: [id], mains: [3118] }] : undefined }];
  if (mode === 'winter') L.battles = [{ groupId: 700, ground, gap: 0.4, lanes: { far: [3118, 3365], gap: 3 },
    acts: [{ ground, company: [3314, 3300, 3301, 3302], mains: [3118, 3365], press: 3 }] }];
  const sim = new Sim(L), p = components.createPlayer(sim, L), w = new WraithActor(sp, L);
  sim.add(w);
  const input = (away: boolean) => ({ ...emptyInput(), cameraYaw: away ? Math.PI : 0,
    cameraPos: at(0, 2.2, away ? 4 : -4), aimDir: at(0, 0, away ? -1 : 1), fovY: Math.PI / 3, aspect: 16 / 9 });
  const ctx = sim.context(input(false), FIXED_DT);
  const step = (away = false) => sim.step(input(away), FIXED_DT);
  w.notice(ctx, p.pos, 'sight');
  // Enter the last dissolve tick: a stall target reserved before dissolution, or a post return after an outside hit.
  const dissolve = (stall: Vec3 | null) => Object.assign(w, { seq: 'dissolve', t: WISP.dissolve - FIXED_DT,
    stallRiseTarget: stall, pendingRiseToPost: !stall });
  const occupy = (pos: Vec3) => {
    const other = new WraithActor({ ...sp, id: 3365, pos }, L);
    Object.assign(other, { seq: 'rise' });
    sim.add(other);
  };
  return { sim, w, p, ctx, step, dissolve, occupy };
}

it.each(['stall', 'post'])('rechecks the %s destination on emergence and picks a visible free alternative', (path) => {
  const { ctx, w, p, step, dissolve, occupy } = fixture('acts');
  const target = path === 'stall' ? findLevelRiseSpot(ctx, (w as unknown as { host: WispHost }).host, w, p, 1).spot : w.pos;
  expect(target).not.toBeNull();
  const occupied = { ...target! };
  dissolve(path === 'stall' ? occupied : null);
  occupy(occupied);
  const c = step();
  expect(w.currentSeq()).toBe('rise');
  expect(distXZ(w.pos, occupied)).toBeGreaterThanOrEqual(3);
  expect(inPicture(c, { ...w.pos, y: w.pos.y + WISP.chest })).toBe(true);
});

it('two reservations resolve in actor order on a tie, in time order otherwise', () => {
  for (const stallA of [true, false]) for (const stallB of [true, false]) {
    for (const reverse of [false, true]) for (const delay of [-1, 0, 1]) {
      const { sim, ctx, w: a, step } = fixture('acts', 8.5, 3118);
      const b = new WraithActor({ ...ctx.level.spawns.enemies[0], id: 3314, pos: at(0.06, 0, 8.5) }, ctx.level);
      sim.add(b);
      if (reverse) sim.actors.splice(-2, 2, b, a);
      const reserve = (w: WraithActor, stall: boolean, extra: number) => Object.assign(w, {
        seq: 'dissolve', t: WISP.dissolve - (1 + extra) * FIXED_DT,
        stallRiseTarget: stall ? { ...w.pos } : null, pendingRiseToPost: !stall,
      });
      reserve(a, stallA, Math.max(0, -delay));
      reserve(b, stallB, Math.max(0, delay));
      const first = (delay < 0 || (delay === 0 && reverse)) ? b : a;
      const target = { ...first.pos };
      step();
      expect(first.currentSeq()).toBe('rise');
      expect(distXZ(first.pos, target)).toBeCloseTo(0);
      if (delay) {
        expect((first === a ? b : a).currentSeq()).toBe('dissolve');
        step();
      }
      expect([a.currentSeq(), b.currentSeq()]).toEqual(['rise', 'rise']);
      const gap = distXZ(a.pos, b.pos);
      console.log(`stall=${stallA}/${stallB} reverse=${reverse} delay=${delay} first=${first.id} gap=${gap.toFixed(3)}m`);
      expect(gap).toBeGreaterThanOrEqual(3);
    }
  }
});

it('an interrupted half second does not authorize an off-camera warning or an immediate one on return', () => {
  const { w, step } = fixture('acts');
  step();
  for (let i = 0; i < 110; i++) step(); // risen and visible for > 0.5 s, but the rise mark still holds the charge
  expect(w.currentSeq()).toBe('hover');
  for (let i = 0; i < 36; i++) step(true);
  expect(w.stats.charges).toBe(0);
  for (let i = 1; i < Math.round(WRAITH.inPictureBeforeWarn / FIXED_DT); i++) step();
  expect(w.stats.charges).toBe(0);
  for (let i = 0; i < 12; i++) step();
  expect(w.stats.charges).toBe(1);
});

it.each([3118, 3314])('rejects a 38 m grave and tries the visible ring for #%i', (id) => {
  const { w, p, step } = fixture('acts', 38, id);
  step();
  expect(w.currentSeq()).toBe('rise');
  expect(distXZ(w.pos, p.pos)).toBeLessThanOrEqual(reach);
});

it('a free post beyond charge reach cannot bypass the distance gate', () => {
  const { w, p, step, dissolve } = fixture('acts', 38);
  dissolve(null);
  step();
  expect(w.currentSeq()).toBe('rise');
  expect(distXZ(w.pos, p.pos)).toBeLessThanOrEqual(reach);
});

it.each(['solo', 'plain'] as const)('keeps legacy post in %s', (mode) => {
  const { w, step, occupy, dissolve } = fixture(mode, 38);
  occupy({ ...w.pos });
  dissolve(null);
  step();
  expect(w.currentSeq()).toBe('rise');
  expect(w.pos.z).toBe(38);
});

it.each([4010, 7716])('requires a fresh half second in view for #%i after looking away', (id) => {
  const { sim, w, step } = fixture(id === 4010 ? 'solo' : 'plain', 8.5, id);
  const half = Math.round(WRAITH.inPictureBeforeWarn / FIXED_DT);
  let away = false, outside = 0, warnings = 0;
  sim.events.on('enemyTelegraph', e => {
    if (e.enemyId !== id) return;
    warnings++;
    if (away) outside++;
  });
  for (let i = 0; i < (id === 4010 ? half : 111); i++) step(); // visible, but still on first cooldown / rise mark
  expect(w.currentSeq()).toBe('hover');
  expect(warnings).toBe(0);
  away = true;
  for (let i = 0; i < 120; i++) step(true);
  away = false;
  for (let i = 1; i < half; i++) step();
  const early = warnings;
  for (let i = 0; i < 5; i++) step();
  console.log(`[visibility] #${id}: ${outside}/${warnings} warnings out of picture`);
  expect(early).toBe(0);
  expect(warnings).toBe(1);
});

it.each([[4010, true], [4010, false], [7716, true], [7716, false]] as const)(
  '#%i checks its chest, not its feet, for the full warning gate (chest visible: %s)', (id, chestVisible) => {
    const { sim, w, step } = fixture(id === 4010 ? 'solo' : 'plain', 8.5, id);
    for (let i = 0; i < (id === 4010 ? 30 : 111); i++) step(); // awake; the funeral's knight is down
    expect(w.currentSeq()).toBe('hover');
    step(true); // lose any prior credit, including idle → hover
    // Seen from 4 m behind the player, the chest is at −5°, the feet at −10°. Crop one at the frame edge.
    const pitch = (chestVisible ? 22.5 : -37.5) * Math.PI / 180;
    const view = { ...emptyInput(), cameraPos: at(0, 2.2, -4), cameraPitch: pitch,
      aimDir: at(0, Math.sin(pitch), Math.cos(pitch)), fovY: Math.PI / 3, aspect: 16 / 9 };
    const half = Math.round(WRAITH.inPictureBeforeWarn / FIXED_DT);
    const warnings: number[] = [];
    let tick = 0;
    sim.events.on('enemyTelegraph', e => { if (e.enemyId === id) warnings.push(tick); });
    const due = id === 4010 ? half : half + 1; // funeral turn grants the bid on the following step
    for (tick = 1; tick <= (chestVisible ? due : 2 * half); tick++) {
      const ctx = sim.context(view, FIXED_DT);
      expect(inPicture(ctx, w.pos)).toBe(!chestVisible);
      expect(inPicture(ctx, { ...w.pos, y: w.pos.y + WISP.chest })).toBe(chestVisible);
      sim.step(view, FIXED_DT);
    }
    expect(warnings).toEqual(chestVisible ? [due] : []);
  });

function crowded(id: number) {
  const f = fixture('winter', 8.5, id), turn = squadFor(f.ctx.physics, f.w.groupId).turn!;
  const blades = [3300, 3301, 3302];
  turn.stage(null, new Set(blades), 3);
  function tick() {
    for (const blade of blades) turn.mayPress(blade, f.sim.time, 2);
    f.step();
  }
  const front = () => blades.filter(id => turn.hasPlace(id, f.sim.time));
  return { ...f, turn, tick, front };
}

it('a main waiting on the far lane hovers at 7–10 m, not the refused 8–12 m ring', () => {
  const { turn, sim, w, p, tick, front } = crowded(3118);
  for (let i = 0; i < 114; i++) tick();
  turn.ask(3365, sim.time, false, 1.2, 1.2);
  tick();
  expect(turn.ask(3365, sim.time, false, 1.2, 1.2)).toBe(true);
  turn.begin(3365, sim.time, sim.time + 1.2);
  for (let i = 0; i < 65; i++) tick();
  expect(w.stats.charges).toBe(0);
  expect(turn.bidding(w.id, sim.time)).toBe(true);
  expect(distXZ(w.pos, p.pos)).toBeCloseTo(WISP.hover.ideal, 1);
  expect(front()).toEqual([3300, 3301, 3302]);
});

it('both mains can charge past a full front, but share one far warning and keep the blade hit a second away', () => {
  const { sim, p, ctx, turn, tick, front } = crowded(3118);
  // Their approaches diverge, so neither body stops the other's dash.
  const other = new WraithActor({ ...ctx.level.spawns.enemies[0], id: 3365, pos: at(-3.5, 0, 8.5) }, ctx.level);
  sim.add(other);
  other.notice(ctx, p.pos, 'sight');
  const starts: number[] = [], hits: number[] = [], ids: number[] = [];
  sim.events.on('groundTell', e => {
    if (e.kind !== 'wispStrike') return;
    expect(turn.holds(e.ownerId)).toBe(true);
    expect(turn.hasPlace(e.ownerId, sim.time)).toBe(false);
    expect(distXZ(e.a, p.pos)).toBeGreaterThanOrEqual(WISP.hover.min);
    expect(distXZ(e.a, p.pos)).toBeLessThanOrEqual(WISP.hover.max);
    expect(front()).toEqual([3300, 3301, 3302]);
    starts.push(sim.time);
    ids.push(e.ownerId);
  });
  p.receiveHit = () => { hits.push(sim.time); return NO_HIT; };
  let bladeHit = Infinity;
  for (let i = 0; i < 9 * 60; i++) {
    const t = sim.time;
    // Bid against the second charge. A recovering wraith, unlike a hovering one, still presses.
    if (starts.length === 2 && bladeHit === Infinity && turn.ask(3300, t, false, 0.42, 0.42)) {
      bladeHit = t + 0.42;
      turn.begin(3300, t, bladeHit + FIXED_DT);
    }
    if (t >= bladeHit && turn.holds(3300)) turn.end(3300, t);
    tick();
    if (i === 150) expect(starts).toHaveLength(1);
    if (i === 60 || hits.length === 1) expect(front()).toEqual([3300, 3301, 3302]);
  }
  console.log('[winter far] warnings', starts, 'contacts', hits, 'blade due', bladeHit);
  expect(ids.sort()).toEqual([3118, 3365]);
  expect(hits).toHaveLength(2);
  expect(starts[1] - hits[0]).toBeGreaterThanOrEqual(3 - 1e-8);
  expect(Number.isFinite(bladeHit)).toBe(true);
  expect(bladeHit - hits[1]).toBeGreaterThanOrEqual(1 - 1e-8);
  expect(turn.stats.clashes).toBe(0);
});

it('the lake ghost still needs a pressing place at the same distance', () => {
  const { w, turn, sim, tick, step } = crowded(3314);
  for (let i = 0; i < 3 * 60; i++) tick();
  expect(w.stats.charges).toBe(0);
  turn.drop(3300, sim.time);
  for (let i = 0; i < 6; i++) step();
  expect(w.stats.charges).toBe(1);
});
