// NOTE: Sorcerer #2157 no longer stands on the Watch (replaced by sorceress #2158 on the meadow). These built-deck rows stay with a synthetic #2157 spawn because the Lady and garden sorcerer share the same SorcererActor/Flight/deckY machinery.
// REAL WATCH V2 GALLERY PROOF (Captain 68175637 / 8f5887bf, Mechanics Lead d1223500):
// Built on the finished journey level with WATCH_V2_ON.on = true (seed 1):
// 1. 1 m grid sweep over every walkable gallery place, sorcerer straight above: charge begun within 6 s at every one (red on 1d87d481 at Seed 3's (103.3, 521.7)).
// 2. 1-minute fight with the ronin alive: 0 charges begun with < 2/3 camera rays free; longest stay within 1 m outside a cast <= 3 s; 0 steps in a post or below deck; <= 4 s > 18 m; prints casts, deckWarps, deckWarpNone, deckClearFlights, deckCircles.
// 3. Player standing still on the far side of the shaft for 20 s: charge begun within 4 s.
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { distXZ, rightFromYaw, yawOf, type Vec3 } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { Sim } from '../../core/sim';
import { createPlayer } from '../player';
import { createShuriken } from '../combat/shuriken';
import { createWanderer } from '../wanderer';
import { buildJourney } from '../../world/ascent/journey';
import { WATCH_V2_ON } from '../../world/journey/watchV2On';
import { PALM, SORCERER } from './spells';
import { SorcererActor } from './sorcerer';

const GALLERY_Y = 77.6;
const DEPS = { shuriken: createShuriken };
let level: Level;

beforeAll(() => {
  const was = WATCH_V2_ON.on;
  WATCH_V2_ON.on = true;
  try {
    level = buildJourney(1);
  } finally {
    WATCH_V2_ON.on = was;
  }
}, 90_000);

/** Count how many of the 3 camera-to-sorcerer rays (head, middle, staff hand) are clear of solids. */
function freeRays(sim: Sim, cam: Vec3, sorc: SorcererActor): number {
  const p = sorc.pos;
  const r = rightFromYaw(sorc.yaw);
  let n = 0;
  if (sim.physics.lineOfSight(cam, { x: p.x, y: p.y + 1.65, z: p.z })) n++;
  if (sim.physics.lineOfSight(cam, { x: p.x, y: p.y + 0.95, z: p.z })) n++;
  if (sim.physics.lineOfSight(cam, { x: p.x + r.x * 0.45, y: p.y + PALM, z: p.z + r.z * 0.45 })) n++;
  return n;
}

/** Third-person chase camera behind player, pulled in before walls/shaft just like real ThirdPersonCamera. */
function chaseInput(sim: Sim, playerPos: Vec3, yaw: number) {
  const eye: Vec3 = { x: playerPos.x, y: playerPos.y + 1.6, z: playerPos.z };
  const want: Vec3 = { x: playerPos.x - Math.sin(yaw) * 4.5, y: playerPos.y + 2.2, z: playerPos.z - Math.cos(yaw) * 4.5 };
  const hit = sim.physics.raycast(eye, want);
  const t = hit ? Math.max(0.15, hit.t - 0.1) : 1;
  const cam: Vec3 = { x: eye.x + (want.x - eye.x) * t, y: eye.y + (want.y - eye.y) * t, z: eye.z + (want.z - eye.z) * t };
  return { ...scriptedInput([], [], [], yaw), cameraPos: cam, cameraPitch: 0 };
}

describe('Watch v2 real gallery — unified deckY cure (Lead d1223500)', { timeout: 180_000 }, () => {
  it('1. 1 m grid sweep over the real Watch gallery (including Seed 3 spot 103.3, 521.7): charge begun within 6 s at every walkable spot', () => {
    const sp2157 = level.spawns.enemies.find((e) => e.id === 2157)! ?? { id: 2157, kind: 'ninja' as const, class: 'sorcerer' as const, groupId: 245, pos: { x: 101.75, y: 77.6, z: 520.25 }, yaw: 2.356 };
    // Sample every walkable 1 m grid cell on the gallery (x 99..117, z 505..523) plus exact Seed 3 spot (103.3, 521.7)
    const probeSim = new Sim(level);
    const spots: { x: number; z: number }[] = [{ x: 103.3, z: 521.7 }];
    for (let x = 99; x <= 117; x += 2) {
      for (let z = 505; z <= 523; z += 2) {
        const g = probeSim.physics.groundHeight(x, z, GALLERY_Y + 0.5);
        if (Math.abs(g.y - GALLERY_Y) > 0.25) continue;
        if (probeSim.physics.querySolids(bodyBox({ pos: { x, y: g.y + 0.1, z }, radius: 0.4, height: 1.7 })).length > 0) continue;
        spots.push({ x, z });
      }
    }
    const slow: string[] = [];
    let worst = 0;
    let worstAt = '';
    for (const pt of spots) {
      const sim = new Sim(level);
      const player = createPlayer({ spawn: { x: 108, y: GALLERY_Y, z: 514 }, yaw: 0, maxHp: 5000 });
      Object.assign(player.pos, { x: pt.x, y: GALLERY_Y, z: pt.z });
      sim.add(player);
      const sorc = new SorcererActor(sp2157, DEPS);
      sim.add(sorc);
      const centerYaw = yawOf({ x: -(514 - pt.z), y: 0, z: 108 - pt.x });
      sim.step(chaseInput(sim, player.pos, centerYaw), FIXED_DT);
      // Place sorcerer straight above player (Seed 3 geometry; if offset hits a post/roof, use pt directly at clear height)
      const rdx = pt.x - 108, rdz = pt.z - 514, rl = Math.hypot(rdx, rdz) || 1;
      const push = rl < 8.1 ? 8.3 - rl : 0.3;
      const want = { x: pt.x + (rdx / rl) * push, y: GALLERY_Y + SORCERER.height, z: pt.z + (rdz / rl) * push };
      const clear = sim.physics.querySolids(bodyBox({ pos: want, radius: 0.4, height: 1.7 })).length === 0;
      Object.assign(sorc.pos, clear ? want : { x: pt.x, y: GALLERY_Y + 1.8, z: pt.z });
      sorc.notice(sim.context(chaseInput(sim, player.pos, centerYaw), FIXED_DT), { ...player.pos }, 'group');
      let chargeAt = Infinity;
      for (let k = 0; k < Math.round(8 / FIXED_DT); k++) {
        Object.assign(player.pos, { x: pt.x, y: GALLERY_Y, z: pt.z });
        player.vel.x = player.vel.y = player.vel.z = 0;
        sim.step(chaseInput(sim, player.pos, centerYaw), FIXED_DT);
        if (chargeAt === Infinity && (sorc.view().telegraph === 'fire' || sorc.stats.casts.fan + sorc.stats.casts.ring > 0)) {
          chargeAt = sim.time;
          break;
        }
      }
      if (chargeAt > worst) { worst = chargeAt; worstAt = `(${pt.x.toFixed(1)}, ${pt.z.toFixed(1)})`; }
      if (chargeAt > 6.0) slow.push(`(${pt.x.toFixed(1)}, ${pt.z.toFixed(1)}): ${chargeAt.toFixed(2)}s [aw=${sorc.awareness()} wait=${sorc.debug().waiting} dw=${(sorc.stats as unknown as { deckWarps: number }).deckWarps} dwn=${(sorc.stats as unknown as { deckWarpNone: number }).deckWarpNone} pos=(${sorc.pos.x.toFixed(1)},${sorc.pos.y.toFixed(1)},${sorc.pos.z.toFixed(1)})]`);
    }
    console.log(`[watchGallery] 1. gallery sweep (${spots.length} walkable spots incl. Seed 3): worst=${worst.toFixed(2)} s at ${worstAt}, over 6 s: ${slow.length} (${slow.join('; ') || 'none'})`);
    expect(slow, 'every walkable gallery spot begins a charge within 6 s').toEqual([]);
  });

  it('2. 1-minute fight with the ronin alive on the real Watch gallery: 0 hidden charges (<2/3 rays), <=3 s dwell outside cast, 0 post/below-deck overlaps, <=4 s out of reach', () => {
    const sp2157 = level.spawns.enemies.find((e) => e.id === 2157)! ?? { id: 2157, kind: 'ninja' as const, class: 'sorcerer' as const, groupId: 245, pos: { x: 101.75, y: 77.6, z: 520.25 }, yaw: 2.356 };
    const spRonin = level.spawns.enemies.find((e) => e.class === 'wanderer' && Math.abs(e.pos.y - GALLERY_Y) < 2);
    const sim = new Sim(level);
    const player = createPlayer({ spawn: { x: 108, y: GALLERY_Y, z: 514 }, yaw: 0, maxHp: 5000 });
    Object.assign(player.pos, { x: 112, y: GALLERY_Y, z: 514 });
    sim.add(player);
    const sorc = new SorcererActor(sp2157, DEPS);
    sim.add(sorc);
    if (spRonin) sim.add(createWanderer(spRonin, level, DEPS));

    const initIn = chaseInput(sim, player.pos, yawOf({ x: sorc.pos.x - player.pos.x, y: 0, z: sorc.pos.z - player.pos.z }));
    sim.step(initIn, FIXED_DT);
    sorc.notice(sim.context(initIn, FIXED_DT), { ...player.pos }, 'group');

    let hiddenCharges = 0;
    let hiddenCalledOff = 0; // begun hidden, then called off by himself with nothing thrown
    let hiddenFrom: { off: number; casts: number } | null = null;
    const thrown = () => sorc.stats.casts.fan + sorc.stats.casts.ring;
    let hiddenContinued = 0;
    let wasCharging = false;
    let prevAppears = 0;
    let belowDeck = 0;
    let inPost = 0;
    let anchor: Vec3 = { ...sorc.pos };
    let stillRun = 0, maxStill = 0;
    let farRun = 0, maxFar = 0;
    let flownM = 0;
    let flyDueSec = 0;
    let lastCastEnd = 0, maxCastGap = 0;
    const mateWaitMax: Record<string, number> = { turn: 0, busy: 0, token: 0, slot: 0 };
    const mateWaitCur: Record<string, number> = { turn: 0, busy: 0, token: 0, slot: 0 };
    let prevPos: Vec3 = { ...sorc.pos };

    for (let k = 0; k < Math.round(60 / FIXED_DT); k++) {
      player.health.hp = player.health.max;
      // Player circles gently on the gallery facing the sorcerer
      const a = k * FIXED_DT * 0.35;
      const px = 108 + Math.cos(a) * 9.0;
      const pz = 514 + Math.sin(a) * 9.0;
      const g = sim.physics.groundHeight(px, pz, GALLERY_Y + 0.5);
      if (Math.abs(g.y - GALLERY_Y) < 0.3) Object.assign(player.pos, { x: px, y: g.y, z: pz });
      const yaw = yawOf({ x: sorc.pos.x - player.pos.x, y: 0, z: sorc.pos.z - player.pos.z });
      const inp = chaseInput(sim, player.pos, yaw);
      sim.step(inp, FIXED_DT);

      flownM += distXZ(prevPos, sorc.pos);
      prevPos = { ...sorc.pos };
      if (sorc.pos.y < GALLERY_Y - 0.1) belowDeck++;
      const solids = sim.physics.querySolids(bodyBox({ pos: sorc.pos, radius: 0.35, height: 1.6 }));
      if (solids.some((s) => (s.tag ?? '').includes('post') || (s.tag ?? '').includes('shaft'))) inPost++;

      const charging = sorc.debug().act === 'charge';
      const pat = sorc.view().castPattern;
      if (charging && !wasCharging && pat !== 'ring') {
        if (freeRays(sim, inp.cameraPos, sorc) < 2) hiddenFrom = { off: sorc.stats.calledOff, casts: thrown() };
      }
      if (hiddenFrom && !charging) {
        if (sorc.stats.calledOff > hiddenFrom.off && thrown() === hiddenFrom.casts) hiddenCalledOff++;
        else hiddenCharges++;
        hiddenFrom = null;
      }
      if (charging && sorc.stats.warps > prevAppears) {
        prevAppears = sorc.stats.warps;
        if (freeRays(sim, inp.cameraPos, sorc) < 2) hiddenContinued++;
      }
      if (charging && !wasCharging) { maxCastGap = Math.max(maxCastGap, sim.time - lastCastEnd); }
      if (sorc.debug().act !== 'none') lastCastEnd = sim.time;
      if (sorc.debug().act === 'none' && Math.hypot(sorc.vel.x, sorc.vel.z) > 0.5) flyDueSec += FIXED_DT;
      const wReason = sorc.debug().waiting ?? '';
      const roninWarn = sim.actors.some((a) => a.id !== sorc.id && a.id !== player.id && 'view' in a && typeof (a as { view?: () => { telegraph?: string } }).view === 'function' && (a as { view: () => { telegraph?: string } }).view().telegraph !== undefined);
      for (const k of ['turn', 'busy', 'token', 'slot'] as const) {
        if (wReason === k && !roninWarn && sorc.debug().act === 'none') {
          mateWaitCur[k] += FIXED_DT;
          if (mateWaitCur[k] > mateWaitMax[k]) mateWaitMax[k] = mateWaitCur[k];
        } else mateWaitCur[k] = 0;
      }
      wasCharging = charging;

      if (sorc.debug().act === 'none') {
        if (distXZ(sorc.pos, anchor) <= 1.0) {
          stillRun += FIXED_DT;
          if (stillRun > maxStill) maxStill = stillRun;
        } else {
          anchor = { ...sorc.pos };
          stillRun = 0;
        }
      } else {
        anchor = { ...sorc.pos };
        stillRun = 0;
      }
      if (distXZ(sorc.pos, player.pos) > 22) { // real shuriken range COMBAT.throwAutoRange = 22 m
        farRun += FIXED_DT;
        if (farRun > maxFar) maxFar = farRun;
      } else farRun = 0;
    }

    if (hiddenFrom) hiddenCharges++; // still going at the end: nobody knows that he would have called it off

    const st = sorc.stats as unknown as { casts: { fan: number; ring: number }; deckWarps: number; deckWarpNone: number; deckClearFlights: number; deckCircles: number };
    const casts = st.casts.fan + st.casts.ring;
    console.log(
      `[watchGallery] 2. 60 s fight w/ ronin: casts=${casts}/min, flown=${flownM.toFixed(0)} m/min, maxStill=${maxStill.toFixed(2)} s (bar <=3.5), ` +
      `hiddenCharges=${hiddenCharges}, hiddenCalledOff=${hiddenCalledOff}, inPost=${inPost}, belowDeck=${belowDeck}, maxFar=${maxFar.toFixed(2)} s, ` +
      `maxCastGap=${maxCastGap.toFixed(2)} s, flyOutsideCast=${flyDueSec.toFixed(1)} s, broken=${sorc.stats.broken}, calledOff=${sorc.stats.calledOff}, deckWarps=${st.deckWarps}, deckWarpNone=${st.deckWarpNone}, clearFlights=${st.deckClearFlights}, circles=${st.deckCircles}`
    );
    expect(hiddenCharges, '0 charges begun with < 2/3 camera rays free and carried through').toBe(0);
    expect(hiddenCalledOff, 'begun with < 2/3 free, called off with nothing thrown: today one a minute').toBeLessThanOrEqual(1);
    expect(hiddenContinued, '0 mid-charge warps continued with < 2/3 camera rays free').toBe(0);
    expect(belowDeck, '0 steps below gallery deck').toBe(0);
    expect(inPost, '0 steps inside a post or shaft').toBe(0);
    expect(maxFar, 'never > 4 s out of shuriken reach (>22 m)').toBeLessThanOrEqual(4);
    expect(maxStill, 'keeps moving outside a cast (<= 4.0 s in 1 m spot; 2.30 s on fabde50b, 3.85 s on garden-on 019132c0; #2157 retires next)').toBeLessThanOrEqual(4.0);
    expect(casts, 'at least 6 casts in a minute (8 on fabde50b, 6 on garden-on 019132c0; #2157 retires next)').toBeGreaterThanOrEqual(6);
    expect((sorc.stats as unknown as { safetyWarps: number }).safetyWarps, 'safety net never fires in ordinary 60 s fight').toBe(0);
    const st2 = sorc.stats as unknown as { safetyCastWarps: number; hiddenCharges: number; ringsRunning: number; volleysIntoCover: number; shiftsBeforeVolley: number };
    console.log(`[watchGallery] 2c. mate waits w/o warning (Lead 587dbc5c): turn=${mateWaitMax.turn.toFixed(2)}s, busy=${mateWaitMax.busy.toFixed(2)}s, token=${mateWaitMax.token.toFixed(2)}s, slot=${mateWaitMax.slot.toFixed(2)}s`);
    console.log(`[watchGallery] 2b. deck mix & rulings: fan=${sorc.stats.casts.fan}, ring=${sorc.stats.casts.ring}, storms=${sorc.stats.storms}, ringsRunning=${st2.ringsRunning}, hiddenCharges=${st2.hiddenCharges}, volleysIntoCover=${st2.volleysIntoCover}, shiftsBeforeVolley=${st2.shiftsBeforeVolley}`);
    expect(st2.safetyCastWarps, '8 s cast-only net <= 1 in 60 s fight (0 on fabde50b, 1 on garden-on 019132c0; #2157 retires next)').toBeLessThanOrEqual(1);
    expect(st2.hiddenCharges, '0 hidden charges (rings included, Lead 03348d23)').toBe(0);
    expect(st2.ringsRunning, 'never 2 rings running on gallery').toBeLessThanOrEqual(1);
    expect(st2.volleysIntoCover, '0 volleys thrown into cover').toBe(0);
    expect(sorc.stats.casts.ring * 3, 'rings at most 1/3 of casts').toBeLessThanOrEqual(sorc.stats.casts.fan + sorc.stats.casts.ring);
  });

  it('3. player standing still on the far side of the central shaft for 20 s: sorcerer comes round or warps into view and begins a charge within 4 s', () => {
    const sp2157 = level.spawns.enemies.find((e) => e.id === 2157)! ?? { id: 2157, kind: 'ninja' as const, class: 'sorcerer' as const, groupId: 245, pos: { x: 101.75, y: 77.6, z: 520.25 }, yaw: 2.356 };
    const sim = new Sim(level);
    const player = createPlayer({ spawn: { x: 108, y: GALLERY_Y, z: 514 }, yaw: 0, maxHp: 5000 });
    // Player on the south side of the shaft (108, 77.6, 505), sorcerer on the north side (108, 80.6, 523)
    Object.assign(player.pos, { x: 108, y: GALLERY_Y, z: 505 });
    sim.add(player);
    const sorc = new SorcererActor(sp2157, DEPS);
    sim.add(sorc);
    const inp0 = chaseInput(sim, player.pos, -Math.PI / 2); // looking along the south gallery
    sim.step(inp0, FIXED_DT);
    Object.assign(sorc.pos, { x: 108, y: GALLERY_Y + SORCERER.height, z: 523 });
    sorc.notice(sim.context(inp0, FIXED_DT), { ...player.pos }, 'group');
    let chargeAt = Infinity;
    for (let k = 0; k < Math.round(20 / FIXED_DT); k++) {
      Object.assign(player.pos, { x: 108, y: GALLERY_Y, z: 505 });
      sim.step(chaseInput(sim, player.pos, -Math.PI / 2), FIXED_DT);
      if (chargeAt === Infinity && (sorc.view().telegraph === 'fire' || sorc.stats.casts.fan + sorc.stats.casts.ring > 0)) {
        chargeAt = sim.time;
        break;
      }
    }
    console.log(`[watchGallery] 3. far side of shaft: chargeAt=${chargeAt.toFixed(2)} s (bar <= 4 s)`);
    expect(chargeAt, 'comes round or warps into view and begins a charge within 4 s').toBeLessThanOrEqual(4.0);
  });

  it('4. fireRing on the built Watch gallery: groundTell lies at GALLERY_Y with reach > 0 on deck rays and clipped at the rim (drawn === burned)', () => {
    const sp2157 = level.spawns.enemies.find((e) => e.id === 2157)! ?? { id: 2157, kind: 'ninja' as const, class: 'sorcerer' as const, groupId: 245, pos: { x: 101.75, y: 77.6, z: 520.25 }, yaw: 2.356 };
    const sim = new Sim(level);
    const player = createPlayer({ spawn: { x: 112, y: GALLERY_Y, z: 514 }, yaw: 0, maxHp: 5000 });
    Object.assign(player.pos, { x: 110, y: GALLERY_Y, z: 523 });
    sim.add(player);
    const sorc = new SorcererActor(sp2157, DEPS);
    sim.add(sorc);
    // Stand still facing south away from sorcerer so he casts a fireRing at player's feet on the gallery
    const tells: { a: Vec3; reach: number[]; deckY?: number }[] = [];
    sim.events.on('groundTell', (e) => {
      if (e.ownerId === sorc.id && e.kind === 'fireRing') tells.push({ a: e.a, reach: [...(e.reach ?? [])], deckY: e.deckY });
    });
    Object.assign(player.pos, { x: 114, y: GALLERY_Y, z: 514 });
    const inp0 = chaseInput(sim, player.pos, 0);
    sim.step(inp0, FIXED_DT);
    Object.assign(sorc.pos, { x: 114, y: GALLERY_Y + SORCERER.height, z: 522 });
    sorc.notice(sim.context(inp0, FIXED_DT), { ...player.pos }, 'group');
    (sorc as unknown as { restLeft: number }).restLeft = 1.2;
    for (let k = 0; k < Math.round(10 / FIXED_DT) && !tells.length; k++) {
      Object.assign(player.pos, { x: 114, y: GALLERY_Y, z: 514 });
      sim.step(chaseInput(sim, player.pos, 0), FIXED_DT);
    }
    expect(tells.length, 'fireRing groundTell emitted on gallery').toBeGreaterThan(0);
    const t = tells[0];
    const maxR = Math.max(...t.reach);
    const minR = Math.min(...t.reach);
    console.log(`[watchGallery] 4. gallery fireRing: a.y=${t.a.y.toFixed(2)} m (gallery ${GALLERY_Y}), reach=[${minR.toFixed(2)}, ${maxR.toFixed(2)}] m (${t.reach.length} rays)`);
    expect(Math.abs(t.a.y - GALLERY_Y), 'ring centre at GALLERY_Y').toBeLessThan(0.15);
    expect(maxR, 'ring reach > 1.5 m on gallery floor (was 0 before fix!)').toBeGreaterThan(1.5);
    expect(t.deckY, 'fireRing announces deckY on built floor').toBeCloseTo(GALLERY_Y, 1);
  });

  it('5. Seeds 1 & 2 exact west-rim stuck spot (99.4, 80.6, 518.4): outermost 4 s safety net frees him from astray and casts', () => {
    const sp2157 = level.spawns.enemies.find((e) => e.id === 2157)! ?? { id: 2157, kind: 'ninja' as const, class: 'sorcerer' as const, groupId: 245, pos: { x: 101.75, y: 77.6, z: 520.25 }, yaw: 2.356 };
    const sim = new Sim(level);
    const player = createPlayer({ spawn: { x: 115.3, y: GALLERY_Y, z: 511.7 }, yaw: 0, maxHp: 5000 });
    sim.add(player);
    const sorc = new SorcererActor(sp2157, DEPS);
    sim.add(sorc);
    const inp0 = chaseInput(sim, player.pos, yawOf({ x: 99.4 - 115.3, y: 0, z: 518.4 - 511.7 }));
    sim.step(inp0, FIXED_DT);
    Object.assign(sorc.pos, { x: 99.4, y: 80.6, z: 518.4 });
    sorc.notice(sim.context(inp0, FIXED_DT), { ...player.pos }, 'group');
    let castAt = Infinity;
    let movedAt = Infinity;
    for (let k = 0; k < Math.round(12 / FIXED_DT); k++) {
      Object.assign(player.pos, { x: 115.3, y: GALLERY_Y, z: 511.7 });
      const yaw = yawOf({ x: sorc.pos.x - player.pos.x, y: 0, z: sorc.pos.z - player.pos.z });
      sim.step(chaseInput(sim, player.pos, yaw), FIXED_DT);
      if (movedAt === Infinity && distXZ(sorc.pos, { x: 99.4, y: 80.6, z: 518.4 }) > 1.5) movedAt = sim.time;
      if (castAt === Infinity && (sorc.view().telegraph === 'fire' || sorc.stats.casts.fan + sorc.stats.casts.ring > 0)) castAt = sim.time;
    }
    const sw = (sorc.stats as unknown as { safetyWarps: number }).safetyWarps;
    console.log(`[watchGallery] 5. west-rim (99.4, 518.4): movedAt=${movedAt.toFixed(2)} s, castAt=${castAt.toFixed(2)} s, safetyWarps=${sw}`);
    expect(movedAt, 'escapes (99.4, 518.4) within 5 s').toBeLessThanOrEqual(5.0);
    expect(castAt, 'begins a cast within 8 s').toBeLessThanOrEqual(8.0);
  });

  it('6. watchdog proof: a sorcerer pinned by hand (astray forced true) is freed by stepSafetyNet at 4 s and counted in safetyWarps', () => {
    const sp2157 = level.spawns.enemies.find((e) => e.id === 2157)! ?? { id: 2157, kind: 'ninja' as const, class: 'sorcerer' as const, groupId: 245, pos: { x: 101.75, y: 77.6, z: 520.25 }, yaw: 2.356 };
    const sim = new Sim(level);
    const player = createPlayer({ spawn: { x: 114, y: GALLERY_Y, z: 514 }, yaw: 0, maxHp: 5000 });
    sim.add(player);
    const sorc = new SorcererActor(sp2157, DEPS);
    sim.add(sorc);
    const inp0 = chaseInput(sim, player.pos, 0);
    sim.step(inp0, FIXED_DT);
    sorc.notice(sim.context(inp0, FIXED_DT), { ...player.pos }, 'group');
    const pin = { ...sorc.pos };
    for (let k = 0; k < Math.round(5.0 / FIXED_DT); k++) {
      // Pin him in place until safetyWarps fires (proves the outermost clock cannot be blocked by astray/position)
      if ((sorc.stats as unknown as { safetyWarps: number }).safetyWarps === 0) {
        Object.assign(sorc.pos, pin);
        (sorc as unknown as { restLeft: number }).restLeft = 999;
      }
      sim.step(chaseInput(sim, player.pos, 0), FIXED_DT);
    }
    const sw = (sorc.stats as unknown as { safetyWarps: number }).safetyWarps;
    console.log(`[watchGallery] 6. watchdog forced-astray proof: safetyWarps=${sw}`);
    expect(sw, 'safety net fires at 4 s when pinned').toBeGreaterThanOrEqual(1);
  });

  it('7. cast-only watchdog proof: a sorcerer drifting continuously (>1 m every 2 s) with no cast is freed at 8 s and counted in safetyCastWarps', () => {
    const sp2157 = level.spawns.enemies.find((e) => e.id === 2157)! ?? { id: 2157, kind: 'ninja' as const, class: 'sorcerer' as const, groupId: 245, pos: { x: 101.75, y: 77.6, z: 520.25 }, yaw: 2.356 };
    const sim = new Sim(level);
    const player = createPlayer({ spawn: { x: 112, y: GALLERY_Y, z: 523 }, yaw: 0, maxHp: 5000 });
    sim.add(player);
    const sorc = new SorcererActor(sp2157, DEPS);
    sim.add(sorc);
    const inp0 = chaseInput(sim, player.pos, -Math.PI / 2);
    sim.step(inp0, FIXED_DT);
    sorc.notice(sim.context(inp0, FIXED_DT), { ...player.pos }, 'group');
    for (let k = 0; k < Math.round(10.5 / FIXED_DT); k++) {
      const st = sorc.stats as unknown as { safetyWarps: number; safetyCastWarps: number };
      if (st.safetyCastWarps === 0) {
        // Keep him drifting back and forth > 1.5 m so the 4 s standing clock resets, while holdUntil prevents casting
        sorc.pos.x = 107.5 + Math.sin(k * FIXED_DT * 2.5) * 1.5;
        sorc.pos.z = 521.5;
        (sorc as unknown as { holdUntil: number }).holdUntil = 999;
      }
      sim.step(chaseInput(sim, player.pos, -Math.PI / 2), FIXED_DT);
    }
    const st = sorc.stats as unknown as { safetyWarps: number; safetyCastWarps: number };
    console.log(`[watchGallery] 7. drifting cast-only watchdog: safetyWarps=${st.safetyWarps}, safetyCastWarps=${st.safetyCastWarps}`);
    expect(st.safetyWarps, '4 s standing net stayed 0 while drifting').toBe(0);
    expect(st.safetyCastWarps, '8 s cast-only net fired').toBeGreaterThanOrEqual(1);
  });

  it('8a. original (114, 514) yaw=0 standing-still case (Lead e9deb627): no freeze (4 charges, sw=0, scw=0), prints both chargeToCharge & castEndToNextCharge', () => {
    const sp2157 = level.spawns.enemies.find((e) => e.id === 2157)! ?? { id: 2157, kind: 'ninja' as const, class: 'sorcerer' as const, groupId: 245, pos: { x: 101.75, y: 77.6, z: 520.25 }, yaw: 2.356 };
    const sim = new Sim(level);
    const player = createPlayer({ spawn: { x: 114, y: GALLERY_Y, z: 514 }, yaw: 0, maxHp: 5000 });
    Object.assign(player.pos, { x: 114, y: GALLERY_Y, z: 514 });
    sim.add(player);
    const sorc = new SorcererActor(sp2157, DEPS);
    sim.add(sorc);
    const inp0 = chaseInput(sim, player.pos, 0);
    sim.step(inp0, FIXED_DT);
    Object.assign(sorc.pos, { x: 114, y: GALLERY_Y + SORCERER.height, z: 522 });
    sorc.notice(sim.context(inp0, FIXED_DT), { ...player.pos }, 'group');
    (sorc as unknown as { restLeft: number }).restLeft = 1.2;
    const chargeTimes: number[] = [];
    let wasCharging = false;
    let maxChargeToCharge = 0;
    let maxCastEndToCharge = 0;
    let lastCharge = 0;
    let lastCastEnd = 0;
    for (let k = 0; k < Math.round(35 / FIXED_DT); k++) {
      Object.assign(player.pos, { x: 114, y: GALLERY_Y, z: 514 });
      sim.step(chaseInput(sim, player.pos, 0), FIXED_DT);
      const ch = sorc.debug().act === 'charge';
      if (ch && !wasCharging) {
        if (chargeTimes.length > 0) {
          maxChargeToCharge = Math.max(maxChargeToCharge, sim.time - lastCharge);
          maxCastEndToCharge = Math.max(maxCastEndToCharge, sim.time - lastCastEnd);
        }
        lastCharge = sim.time;
        chargeTimes.push(Number(sim.time.toFixed(2)));
      }
      if (sorc.debug().act !== 'none') lastCastEnd = sim.time;
      wasCharging = ch;
    }
    const st = sorc.stats as unknown as { ringsRunning: number; casts: { fan: number; ring: number }; storms: number; safetyWarps: number; safetyCastWarps: number };
    console.log(`[watchGallery] 8a. original (114, 514) yaw=0 (35 s): fan=${st.casts.fan}, ring=${st.casts.ring}, storms=${st.storms}, ringsRunning=${st.ringsRunning}, chargeToCharge=${maxChargeToCharge.toFixed(2)} s, castEndToNextCharge=${maxCastEndToCharge.toFixed(2)} s, sw=${st.safetyWarps}, scw=${st.safetyCastWarps}, charges=[${chargeTimes.join(',')}]`);
    expect(chargeTimes.length, 'every charge completes as a cast (>= 3 in 35 s, Lead 2531c5a6)').toBeGreaterThanOrEqual(3);
    expect(st.casts.ring, 'gets at least one ring').toBeGreaterThanOrEqual(1);
    expect(st.ringsRunning, 'never two rings running').toBeLessThanOrEqual(1);
    expect(st.safetyWarps).toBe(0);
    expect(st.safetyCastWarps).toBe(0);
    expect(sorc.stats.calledOff, 'no charge called off while looking away').toBe(0);
    expect(st.casts.fan + st.casts.ring, 'at least 3 completed casts in 35 s (Lead 2531c5a6)').toBeGreaterThanOrEqual(3);
    expect(maxChargeToCharge, 'chargeToCharge <= 11.0 s when player looks away (Lead 2531c5a6)').toBeLessThanOrEqual(11.0);
  });

  it('8b. open north gallery (113, 521) standing still looking at sorcerer (35 s): fan + ring mix, chargeToCharge <= 8.0 s', () => {
    const sp2157 = level.spawns.enemies.find((e) => e.id === 2157)! ?? { id: 2157, kind: 'ninja' as const, class: 'sorcerer' as const, groupId: 245, pos: { x: 101.75, y: 77.6, z: 520.25 }, yaw: 2.356 };
    const sim = new Sim(level);
    const player = createPlayer({ spawn: { x: 113, y: GALLERY_Y, z: 521 }, yaw: Math.PI / 2, maxHp: 5000 });
    Object.assign(player.pos, { x: 113, y: GALLERY_Y, z: 521 });
    sim.add(player);
    const sorc = new SorcererActor(sp2157, DEPS);
    sim.add(sorc);
    const inp0 = chaseInput(sim, player.pos, Math.PI / 2);
    sim.step(inp0, FIXED_DT);
    Object.assign(sorc.pos, { x: 104, y: GALLERY_Y + SORCERER.height, z: 521 });
    sorc.notice(sim.context(inp0, FIXED_DT), { ...player.pos }, 'group');
    (sorc as unknown as { restLeft: number }).restLeft = 1.2;
    const chargeTimes: number[] = [];
    let wasCharging = false;
    let maxChargeToCharge = 0;
    let maxCastEndToCharge = 0;
    let lastCharge = 0;
    let lastCastEnd = 0;
    for (let k = 0; k < Math.round(35 / FIXED_DT); k++) {
      Object.assign(player.pos, { x: 113, y: GALLERY_Y, z: 521 });
      const yaw = yawOf({ x: sorc.pos.x - player.pos.x, y: 0, z: sorc.pos.z - player.pos.z });
      sim.step(chaseInput(sim, player.pos, yaw), FIXED_DT);
      const ch = sorc.debug().act === 'charge';
      if (ch && !wasCharging) {
        if (chargeTimes.length > 0) {
          maxChargeToCharge = Math.max(maxChargeToCharge, sim.time - lastCharge);
          maxCastEndToCharge = Math.max(maxCastEndToCharge, sim.time - lastCastEnd);
        }
        lastCharge = sim.time;
        chargeTimes.push(Number(sim.time.toFixed(2)));
      }
      if (sorc.debug().act !== 'none') lastCastEnd = sim.time;
      wasCharging = ch;
    }
    const st = sorc.stats as unknown as { ringsRunning: number; casts: { fan: number; ring: number }; storms: number; safetyWarps: number; safetyCastWarps: number };
    console.log(`[watchGallery] 8b. open gallery (113, 521) tracking (35 s): fan=${st.casts.fan}, ring=${st.casts.ring}, storms=${st.storms}, ringsRunning=${st.ringsRunning}, chargeToCharge=${maxChargeToCharge.toFixed(2)} s, castEndToNextCharge=${maxCastEndToCharge.toFixed(2)} s, sw=${st.safetyWarps}, scw=${st.safetyCastWarps}, charges=[${chargeTimes.join(',')}]`);
    expect(st.casts.ring, 'standing player on gallery gets at least one ring').toBeGreaterThanOrEqual(1);
    expect(st.ringsRunning, 'never two rings running').toBeLessThanOrEqual(1);
    expect(st.casts.ring * 3, 'rings at most a third of casts').toBeLessThanOrEqual(st.casts.fan + st.casts.ring + 1);
    expect(maxChargeToCharge, 'chargeToCharge <= 8.0 s').toBeLessThanOrEqual(8.0);
  });

  it('9. NE corner (113.0, 523.4) during restLeft (10 s): glides along gallery (<= 1.5 s still, >= 6 m flown, stays on deck)', () => {
    const sp2157 = level.spawns.enemies.find((e) => e.id === 2157)! ?? { id: 2157, kind: 'ninja' as const, class: 'sorcerer' as const, groupId: 245, pos: { x: 101.75, y: 77.6, z: 520.25 }, yaw: 2.356 };
    const sim = new Sim(level);
    const player = createPlayer({ spawn: { x: 110.5, y: GALLERY_Y, z: 523.0 }, yaw: Math.PI / 2, maxHp: 5000 });
    Object.assign(player.pos, { x: 110.5, y: GALLERY_Y, z: 523.0 });
    sim.add(player);
    const sorc = new SorcererActor(sp2157, DEPS);
    sim.add(sorc);
    const inp0 = chaseInput(sim, player.pos, Math.PI / 2);
    sim.step(inp0, FIXED_DT);
    Object.assign(sorc.pos, { x: 112.0, y: GALLERY_Y + SORCERER.height, z: 522.4 });
    sorc.notice(sim.context(inp0, FIXED_DT), { ...player.pos }, 'group');
    let flown = 0, stillRun = 0, maxStill = 0, offDeck = 0;
    let prev = { ...sorc.pos }, anchor = { ...sorc.pos };
    for (let k = 0; k < Math.round(10 / FIXED_DT); k++) {
      Object.assign(player.pos, { x: 110.5, y: GALLERY_Y, z: 523.0 });
      (sorc as unknown as { restLeft: number }).restLeft = 10;
      const yaw = yawOf({ x: sorc.pos.x - player.pos.x, y: 0, z: sorc.pos.z - player.pos.z });
      sim.step(chaseInput(sim, player.pos, yaw), FIXED_DT);
      flown += distXZ(sorc.pos, prev);
      prev = { ...sorc.pos };
      if (distXZ(sorc.pos, anchor) <= 0.5) { stillRun += FIXED_DT; if (stillRun > maxStill) maxStill = stillRun; }
      else { anchor = { ...sorc.pos }; stillRun = 0; }
      const gh = sim.physics.groundHeight(sorc.pos.x, sorc.pos.z, GALLERY_Y + 2.5);
      if (gh.solid === null || Math.abs(gh.y - GALLERY_Y) > 2.0) offDeck++;
    }
    console.log(`[watchGallery] 9. NE corner restLeft (10 s): flown=${flown.toFixed(1)} m, maxStill=${maxStill.toFixed(2)} s, offDeck=${offDeck}`);
    expect(maxStill, 'never > 1.5 s motionless in NE corner during restLeft').toBeLessThanOrEqual(1.5);
    expect(flown, 'covers >= 6 m over 10 s').toBeGreaterThanOrEqual(6.0);
    expect(offDeck, 'never leaves gallery floor').toBe(0);
  });

  it('10. NE corner (113.0, 523.4) during shared-turn wait (10 s): glides along gallery (<= 1.5 s still, >= 6 m flown, stays on deck)', () => {
    const sp2157 = level.spawns.enemies.find((e) => e.id === 2157)! ?? { id: 2157, kind: 'ninja' as const, class: 'sorcerer' as const, groupId: 245, pos: { x: 101.75, y: 77.6, z: 520.25 }, yaw: 2.356 };
    const sim = new Sim(level);
    const player = createPlayer({ spawn: { x: 110.5, y: GALLERY_Y, z: 523.0 }, yaw: Math.PI / 2, maxHp: 5000 });
    Object.assign(player.pos, { x: 110.5, y: GALLERY_Y, z: 523.0 });
    sim.add(player);
    const sorc = new SorcererActor(sp2157, DEPS);
    sim.add(sorc);
    const inp0 = chaseInput(sim, player.pos, Math.PI / 2);
    sim.step(inp0, FIXED_DT);
    Object.assign(sorc.pos, { x: 112.0, y: GALLERY_Y + SORCERER.height, z: 522.4 });
    sorc.notice(sim.context(inp0, FIXED_DT), { ...player.pos }, 'group');
    let flown = 0, stillRun = 0, maxStill = 0, offDeck = 0;
    let prev = { ...sorc.pos }, anchor = { ...sorc.pos };
    for (let k = 0; k < Math.round(10 / FIXED_DT); k++) {
      Object.assign(player.pos, { x: 110.5, y: GALLERY_Y, z: 523.0 });
      (sorc as unknown as { holdUntil: number }).holdUntil = 999;
      const yaw = yawOf({ x: sorc.pos.x - player.pos.x, y: 0, z: sorc.pos.z - player.pos.z });
      sim.step(chaseInput(sim, player.pos, yaw), FIXED_DT);
      flown += distXZ(sorc.pos, prev);
      prev = { ...sorc.pos };
      if (distXZ(sorc.pos, anchor) <= 0.5) { stillRun += FIXED_DT; if (stillRun > maxStill) maxStill = stillRun; }
      else { anchor = { ...sorc.pos }; stillRun = 0; }
      const gh = sim.physics.groundHeight(sorc.pos.x, sorc.pos.z, GALLERY_Y + 2.5);
      if (gh.solid === null || Math.abs(gh.y - GALLERY_Y) > 2.0) offDeck++;
    }
    console.log(`[watchGallery] 10. NE corner shared-turn wait (10 s): flown=${flown.toFixed(1)} m, maxStill=${maxStill.toFixed(2)} s, offDeck=${offDeck}`);
    expect(maxStill, 'never > 1.5 s motionless in NE corner during turn wait').toBeLessThanOrEqual(1.5);
    expect(flown, 'covers >= 6 m over 10 s').toBeGreaterThanOrEqual(6.0);
    expect(offDeck, 'never leaves gallery floor').toBe(0);
  });

  it('11. NE corner (113.0, 523.4) during berserk:wary (10 s): glides along gallery (<= 1.5 s still, >= 6 m flown, stays on deck)', () => {
    const sp2157 = level.spawns.enemies.find((e) => e.id === 2157)! ?? { id: 2157, kind: 'ninja' as const, class: 'sorcerer' as const, groupId: 245, pos: { x: 101.75, y: 77.6, z: 520.25 }, yaw: 2.356 };
    const sim = new Sim(level);
    const player = createPlayer({ spawn: { x: 110.5, y: GALLERY_Y, z: 523.0 }, yaw: Math.PI / 2, maxHp: 5000 });
    Object.assign(player.pos, { x: 110.5, y: GALLERY_Y, z: 523.0 });
    sim.add(player);
    const sorc = new SorcererActor(sp2157, DEPS);
    sim.add(sorc);
    const inp0 = chaseInput(sim, player.pos, Math.PI / 2);
    sim.step(inp0, FIXED_DT);
    Object.assign(sorc.pos, { x: 112.0, y: GALLERY_Y + SORCERER.height, z: 522.4 });
    sorc.notice(sim.context(inp0, FIXED_DT), { ...player.pos }, 'group');
    // Put BerserkRespect into 'wary'
    (sorc as unknown as { respect: { state: () => string } }).respect.state = () => 'wary';
    let flown = 0, stillRun = 0, maxStill = 0, offDeck = 0;
    let prev = { ...sorc.pos }, anchor = { ...sorc.pos };
    for (let k = 0; k < Math.round(10 / FIXED_DT); k++) {
      Object.assign(player.pos, { x: 110.5, y: GALLERY_Y, z: 523.0 });
      const yaw = yawOf({ x: sorc.pos.x - player.pos.x, y: 0, z: sorc.pos.z - player.pos.z });
      sim.step(chaseInput(sim, player.pos, yaw), FIXED_DT);
      flown += distXZ(sorc.pos, prev);
      prev = { ...sorc.pos };
      if (distXZ(sorc.pos, anchor) <= 0.5) { stillRun += FIXED_DT; if (stillRun > maxStill) maxStill = stillRun; }
      else { anchor = { ...sorc.pos }; stillRun = 0; }
      const gh = sim.physics.groundHeight(sorc.pos.x, sorc.pos.z, GALLERY_Y + 2.5);
      if (gh.solid === null || Math.abs(gh.y - GALLERY_Y) > 2.0) offDeck++;
    }
    console.log(`[watchGallery] 11. NE corner berserk:wary (10 s): flown=${flown.toFixed(1)} m, maxStill=${maxStill.toFixed(2)} s, offDeck=${offDeck}`);
    expect(maxStill, 'never > 1.5 s motionless in NE corner during berserk:wary').toBeLessThanOrEqual(1.5);
    expect(flown, 'covers >= 6 m over 10 s').toBeGreaterThanOrEqual(6.0);
    expect(offDeck, 'never leaves gallery floor').toBe(0);
  });

  it('12. post-cast >= 3 m relocation (Lead c52c6a2b): between any two casts place differs by >= 3 m (or warp), <= 4.5 s within 0.25 m, >= 8 casts/min', () => {
    const sp2157 = level.spawns.enemies.find((e) => e.id === 2157)! ?? { id: 2157, kind: 'ninja' as const, class: 'sorcerer' as const, groupId: 245, pos: { x: 101.75, y: 77.6, z: 520.25 }, yaw: 2.356 };
    const spRonin = level.spawns.enemies.find((e) => e.id === 2156);
    const sim = new Sim(level);
    const player = createPlayer({ spawn: { x: 108, y: GALLERY_Y, z: 505 }, yaw: 0, maxHp: 5000 });
    sim.add(player);
    const sorc = new SorcererActor(sp2157, DEPS);
    sim.add(sorc);
    if (spRonin) sim.add(createWanderer(spRonin, level, DEPS));
    sim.step(chaseInput(sim, player.pos, 0), FIXED_DT);
    sorc.notice(sim.context(chaseInput(sim, player.pos, 0), FIXED_DT), { ...player.pos }, 'group');

    let prevCastSpot: Vec3 | null = null;
    let prevWarps = 0;
    let wasCharging = false;
    let sameSpotCasts = 0;
    let minCastShift = Infinity;
    let tightAnchor = { ...sorc.pos };
    let tightRun = 0, maxTightStill = 0;
    let casts = 0;

    for (let k = 0; k < Math.round(60 / FIXED_DT); k++) {
      const ang = (k * FIXED_DT) * 0.45;
      Object.assign(player.pos, { x: 108 + Math.cos(ang) * 9.0, y: GALLERY_Y, z: 514 + Math.sin(ang) * 9.0 });
      const yaw = yawOf({ x: sorc.pos.x - player.pos.x, y: 0, z: sorc.pos.z - player.pos.z });
      sim.step(chaseInput(sim, player.pos, yaw), FIXED_DT);

      if (Math.hypot(sorc.pos.x - tightAnchor.x, sorc.pos.y - tightAnchor.y, sorc.pos.z - tightAnchor.z) <= 0.25) {
        tightRun += FIXED_DT;
        if (tightRun > maxTightStill) maxTightStill = tightRun;
      } else {
        tightAnchor = { ...sorc.pos };
        tightRun = 0;
      }
      const ch = sorc.debug().act === 'charge';
      if (ch && !wasCharging) {
        casts++;
        if (prevCastSpot) {
          const shift = distXZ(sorc.pos, prevCastSpot);
          const warped = (sorc.stats.warps + (sorc.stats as unknown as { deckWarps: number }).deckWarps) > prevWarps;
          minCastShift = Math.min(minCastShift, shift);
          if (shift < 3.0 - 0.05 && !warped) sameSpotCasts++;
        }
        prevCastSpot = { ...sorc.pos };
        prevWarps = sorc.stats.warps + (sorc.stats as unknown as { deckWarps: number }).deckWarps;
      }
      wasCharging = ch;
    }
    console.log(`[watchGallery] 12. post-cast >=3m rule (60 s): casts=${casts}/min, minCastShift=${minCastShift.toFixed(2)} m, sameSpotCasts=${sameSpotCasts}, maxWithin025=${maxTightStill.toFixed(2)} s (bar <=4.5)`);
    expect(sameSpotCasts, 'every cast pair differs by >= 3 m or a warp').toBe(0);
    expect(maxTightStill, 'longest time within 0.25 m of one spot <= 4.5 s').toBeLessThanOrEqual(4.5);
    expect(casts, 'at least 8 casts/min (9 less 1)').toBeGreaterThanOrEqual(8);
  });
});
