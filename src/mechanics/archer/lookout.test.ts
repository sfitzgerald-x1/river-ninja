// LOOKOUT on the guarded vines (the river valley's GUARDED_VINES, frozen in fixtures/), real player, archer UNAWARE at its post with the watch points the
// world will provide (proposed EnemySpawn.watch): per vine the FOOT, 4 m out from the foot along the approach, and the
// MID-HEIGHT point. Measured:
//  - a careless run-up (walk / run / sprint straight at the vine from 16 m out, jump on, climb, never react) at every
//    phase of the archer's scan: noticed (alert) when / where, arrow loosed before the top-out, hit;
//  - the stealth answers that must stay possible: (a) a sneak timed to the scan, (b) a shuriken distraction (how long the
//    route is unwatched), (c) killing the archer first (its plunge / behind openings);
//  - an archer already ALERT at the attach hits the climber (vertical lead).
// Big sweeps run only with MEASURE=1 (load rule); the always-on subset is small.
import { describe, expect, it, vi } from 'vitest';
import type { Action, Level, Solid } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { angleDiff, dist3, distXZ, yawOf } from '../../core/math';
import { vineNormal } from '../../poc/world/vineCover';
import { throwShuriken } from '../shared/enemy';
import { COMBAT, STEALTH } from '../shared/tuning';
import { assassinationOpening } from '../shared/perception';
import { thawLevel } from '../shared/testing/frozenLevel';
import { HERON_LOOKOUT, HERON_LOOKOUT_VINES } from './fixtures/heronLookout';
import { KUROKAWA_LOOKOUT, KUROKAWA_LOOKOUT_VINES } from './fixtures/kurokawaLookout';
import { type ArcherActor } from './archer';
import { arena, type Arena } from './testkit';

vi.setConfig({ testTimeout: 300_000 });
const MEASURE = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.MEASURE === '1';
const PI = Math.PI;

// VALLEY-FIX: the geometry is FROZEN — two pieces cut from the river valley (removed from the game) around archer 110's
// post at Heron with its two guarded vines and archer 122's at Kurokawa with its one (fixtures/), physics inside each
// piece bit-identical to the valley it was cut from (shared/testing/frozenLevel)
const LEVELS: Record<number, Level> = { 110: thawLevel(HERON_LOOKOUT), 122: thawLevel(KUROKAWA_LOOKOUT) };
const levelOf = (archerId: number): Level => LEVELS[archerId];
const GUARDED_VINES = [...HERON_LOOKOUT_VINES, ...KUROKAWA_LOOKOUT_VINES];

interface Route {
  g: (typeof GUARDED_VINES)[number];
  v: Solid;
  n: { x: number; z: number };
  face: number;
  foot: Vec3;
  start: Vec3;
  watch: Vec3[];
  wallStart: Vec3;
  wallFoot: Vec3;
  /** Outward distance of a point from the face. */
  out(p: Vec3): number;
}

function route(g: (typeof GUARDED_VINES)[number], startOut = 16, extraOut: number[] = []): Route {
  const level = levelOf(g.archerId);
  const vines = level.solids.filter((s) => s.material === 'vine');
  const v = vines.find((vv) => Math.hypot((vv.box.min.x + vv.box.max.x) / 2 - g.at.x, (vv.box.min.z + vv.box.max.z) / 2 - g.at.z) < 0.5)!;
  const w0 = arena([], { x: 0, y: 0, z: 0 }, { level });
  const phys = w0.sim.physics;
  const n = vineNormal(phys, v);
  const face = n.x > 0 ? v.box.max.x : n.x < 0 ? v.box.min.x : n.z > 0 ? v.box.max.z : v.box.min.z;
  const cx = (v.box.min.x + v.box.max.x) / 2;
  const cz = (v.box.min.z + v.box.max.z) / 2;
  const along = (o: number) => (n.x !== 0 ? { x: face + n.x * o, z: cz } : { x: cx, z: face + n.z * o });
  const ground = (p: { x: number; z: number }) => ({ ...p, y: phys.groundHeight(p.x, p.z, v.box.max.y - 0.5).y });
  const foot = ground(along(0.5));
  const watch = [foot, ground(along(4)), { ...along(0.3), y: (v.box.min.y + v.box.max.y) / 2 }, ...extraOut.map((o) => ground(along(o)))];
  // the wall-base approach: waits 6.5 m along the face (just outside the 6 m zone round the foot) on the side away from
  // the archer, 0.8 m out
  const archer = level.spawns.enemies.find((e) => e.id === g.archerId)!;
  const t = n.x !== 0 ? { x: 0, z: 1 } : { x: 1, z: 0 };
  const side = Math.sign((cx - archer.pos.x) * t.x + (cz - archer.pos.z) * t.z) || 1;
  const wallStart = ground({ x: (n.x !== 0 ? face + n.x * 0.8 : cx) + t.x * side * 6.5, z: (n.z !== 0 ? face + n.z * 0.8 : cz) + t.z * side * 6.5 });
  const wallFoot = ground({ x: n.x !== 0 ? face + n.x * 0.8 : cx, z: n.z !== 0 ? face + n.z * 0.8 : cz });
  return { g, v, n, face, foot, start: ground(along(startOut)), wallStart, wallFoot, watch, out: (p) => (n.x !== 0 ? (p.x - face) * n.x : (p.z - face) * n.z) };
}

type Lookout = Partial<ArcherActor['lookout']>;
let LOOK: Lookout = {};
/** Extra watch points (another route the same archer covers) — S-d measurement only. */
let EXTRA_WATCH: Vec3[] = [];
/** `frac` ∈ [0, 1): where in the ARCHER'S REAL scan cycle (ArcherActor.scanCycle) the approach starts. */
function rig(r: Route, frac: number, sneakStart = false, wall = false, at?: Vec3) {
  const level = levelOf(r.g.archerId);
  const spawn = level.spawns.enemies.find((e) => e.id === r.g.archerId)!;
  const yaw = Math.atan2(-r.n.x, -r.n.z);
  const from = at ?? (wall ? r.wallStart : r.start);
  const w = arena([{ ...spawn, patrol: undefined }], { x: from.x, y: from.y + 0.02, z: from.z }, { level, playerYaw: yaw });
  const a = w.archers[0];
  Object.assign(a.lookout, LOOK);
  a.setWatch([...r.watch, ...EXTRA_WATCH]);
  w.setCamera(yaw);
  // let the scan run to the wanted phase of its real cycle (the player waits out of sight, sneaking if asked)
  const cycle = a.scanCycle();
  w.run(0.2 + frac * cycle, () => w.input(sneakStart ? ['sneak'] : []));
  return { w, a, yaw, cycle };
}

type Gait = 'walk' | 'run' | 'sprint' | 'sneak' | 'wall';

/** Approach to the foot at `gait` (or sneaking), jump on, climb to the top; returns the outcome. */
function runUp(r: Route, frac: number, gait: Gait, opts: { alertOnAttach?: boolean; waitForWindow?: boolean; afterTop?: number } = {}) {
  const { w, a, yaw } = rig(r, frac, gait === 'sneak' || gait === 'wall', gait === 'wall');
  const t0 = w.sim.time;
  let jumped = -1;
  let k = 0;
  let attachedAt = -1;
  let topAt = -1;
  let topLos = false;
  const note: { v: { t: number; dFoot: number; beforeAttach: number | null; dArcher: number } | null } = { v: null };
  let started = !opts.waitForWindow;
  let startedAt = started ? t0 : -1;
  const vineYaw = yawOf({ x: r.foot.x - a.pos.x, y: 0, z: r.foot.z - a.pos.z });
  // timed sneak: wait (crouched, out of range) for an OBSERVED facing → not-facing edge of the archer's real yaw, then go
  let wasFacing = Math.abs(angleDiff(a.yaw, vineYaw)) < deg(55);
  w.run(60, () => {
    if (!started) {
      const facing = Math.abs(angleDiff(a.yaw, vineYaw)) < deg(55);
      if (wasFacing && !facing) {
        started = true;
        startedAt = w.sim.time;
      }
      wasFacing = facing;
      return w.input(['sneak']);
    }
    k++;
    if (gait === 'wall' && jumped < 0) {
      // sneak along the wall base to the vine, then face the wall and hop on
      if (distXZ(w.player.pos, r.wallFoot) > 0.35) {
        w.setCamera(yawOf({ x: r.wallFoot.x - w.player.pos.x, y: 0, z: r.wallFoot.z - w.player.pos.z }));
        return w.input(['forward', 'sneak']);
      }
      w.setCamera(yaw);
      jumped = k;
      return w.input(['forward', 'jump'], ['jump']);
    }
    const climbing = w.player.motor.mode === 'climb' || attachedAt >= 0;
    const near = r.out(w.player.pos) <= 0.35 + (gait === 'sprint' ? 1.6 : gait === 'run' ? 1.2 : 0.8);
    const press = jumped < 0 && near;
    if (press) jumped = k;
    const hold = jumped >= 0 && k - jumped < 30;
    const down: Action[] = ['forward', ...(hold ? (['jump'] as const) : [])];
    if (!climbing && jumped < 0 && gait === 'sprint') down.push('sprint');
    if (!climbing && jumped < 0 && gait === 'sneak') down.push('sneak');
    const i = w.input(down, press ? ['jump'] : []);
    if (!climbing && jumped < 0 && (gait === 'walk' || gait === 'sneak')) i.move = { x: 0, y: gait === 'walk' ? 0.45 : 1 };
    return i;
  }, () => {
    const mode = w.player.motor.mode;
    if (mode === 'climb' && attachedAt < 0) {
      attachedAt = w.sim.time;
      if (opts.alertOnAttach) {
        a.notice(w.ctx(), { ...w.player.pos }, 'group');
        (a as unknown as { flourish: number }).flourish = 0; // already alert before attach (no wake-up flourish)
      }
    }
    if (!note.v && started && !opts.alertOnAttach && a.awareness() === 'alert')
      note.v = { t: w.sim.time - startedAt, dFoot: distXZ(w.player.pos, r.foot), beforeAttach: attachedAt < 0 ? null : w.sim.time - attachedAt, dArcher: dist3(a.pos, w.player.pos) };
    if (attachedAt >= 0 && topAt < 0 && mode !== 'climb' && mode !== 'mantle' && w.player.motor.grounded && w.player.pos.y > r.foot.y + 2) {
      topAt = w.sim.time;
      const bow = { x: a.pos.x, y: a.pos.y + 1.35, z: a.pos.z };
      const chest = { x: w.player.pos.x, y: w.player.pos.y + 1.02, z: w.player.pos.z };
      topLos = w.sim.physics.lineOfSight(bow, chest);
    }
    return topAt >= 0 && w.sim.time > topAt + Math.max(1, opts.afterTop ?? 0);
  });
  const after = opts.afterTop ?? 0;
  const end = topAt >= 0 ? topAt + after : Infinity;
  const hitEv = w.arrowHits().filter((e) => e.time >= startedAt && e.time <= end);
  const hits = hitEv.length;
  const hitsGround = attachedAt >= 0 ? hitEv.filter((e) => e.time < attachedAt).length : hits;
  const hitsVine = attachedAt >= 0 && topAt >= 0 ? hitEv.filter((e) => e.time >= attachedAt && e.time <= topAt).length : 0;
  const hitsTop = topAt >= 0 ? hitEv.filter((e) => e.time > topAt).length : 0;
  const relEv = w.releases().filter((e) => e.time >= startedAt && e.time <= end);
  const loosed = relEv.length;
  const drawsClimb = w.events('enemyTelegraph', (e) => e.enemyId === a.id && e.kind === 'shoot').filter((e) => attachedAt >= 0 && e.time >= attachedAt && e.time <= (topAt >= 0 ? topAt : Infinity));
  const loosedOnTop = topAt >= 0 ? relEv.filter((e) => e.time > topAt).length : 0;
  let minClimbDraw = Infinity;
  for (const d of drawsClimb) {
    const r0 = w.releases().find((e) => e.time >= d.time);
    if (r0) minClimbDraw = Math.min(minClimbDraw, r0.time - d.time);
  }
  return { attached: attachedAt >= 0, topped: topAt >= 0, noticed: note.v, hits, hitsGround, hitsVine, hitsTop, loosed, drawsClimb: drawsClimb.length, minClimbDraw, loosedOnTop, topLos, approach: attachedAt >= 0 ? attachedAt - startedAt : NaN, climb: topAt >= 0 ? topAt - attachedAt : NaN, a, w };
}

const deg = (d: number) => (d * PI) / 180;
const pct = (h: number, n: number) => `${h}/${n} (${Math.round((100 * h) / Math.max(1, n))} %)`;
const HERON = GUARDED_VINES.filter((g) => g.archerId === 110);
const PHASES = MEASURE ? 16 : 6;
/** Sample i of n spread over the real scan cycle. */
const frac = (i: number, n: number) => (i + 0.5) / n;

describe('lookout: careless run-up and climb vs an unaware archer scanning ONE route (shared postDwell / watchDwell)', () => {
  it('per route × gait over the real scan cycle: noticed / loosed / hit — careless RUN shot ≥ 70 % over the guarded vines', () => {
    const lines: string[] = [];
    let runShot = 0;
    let runN = 0;
    let hGround = 0, hVine = 0, hTop = 0;
    for (const g of GUARDED_VINES) {
      const r = route(g);
      for (const gait of (MEASURE ? ['walk', 'run', 'sprint'] : ['run']) as Gait[]) {
        let noticed = 0;
        let loosed = 0;
        let shot = 0;
        let attached = 0;
        const dF: number[] = [];
        const before: number[] = [];
        let appr = 0;
        let climb = 0;
        let cycle = 0;
        for (let i = 0; i < PHASES; i++) {
          const o = runUp(r, frac(i, PHASES), gait, gait === 'run' ? { afterTop: 2.0 } : {});
          cycle = o.a.scanCycle();
          if (o.attached) attached++;
          if (o.noticed) {
            noticed++;
            dF.push(o.noticed.dFoot);
            if (o.noticed.beforeAttach === null) before.push(o.approach - o.noticed.t);
          }
          if (o.loosed) loosed++;
          if (o.hits) shot++;
          if (gait === 'run') { hGround += o.hitsGround; hVine += o.hitsVine; hTop += o.hitsTop; }
          if (Number.isFinite(o.approach)) appr += o.approach;
          if (Number.isFinite(o.climb)) climb += o.climb;
        }
        if (gait === 'run') {
          runShot += shot;
          runN += PHASES;
        }
        const mean = (xs: number[]) => (xs.length ? (xs.reduce((x, y) => x + y, 0) / xs.length).toFixed(1) : '—');
        lines.push(
          `vine (${g.at.x}, ${g.at.z}) archer ${g.archerId} ${gait.padEnd(6)} [cycle ${cycle.toFixed(1)} s]: approach ${(appr / Math.max(1, attached)).toFixed(1)} s + climb ${(climb / Math.max(1, attached)).toFixed(1)} s · attached ${attached}/${PHASES} · ` +
            `noticed ${pct(noticed, PHASES)} (mean ${mean(dF)} m from the foot; ${before.length} before the attach, mean ${mean(before)} s before it) · arrow loosed ${pct(loosed, PHASES)} · SHOT ${pct(shot, PHASES)}`,
        );
      }
    }
    console.log(`LOOKOUT — careless run-up from 16 m out, ${PHASES} phases of the real cycle each\n${lines.join('\n')}\ncareless RUN shot overall (approach + climb + 2.0 s on top): ${pct(runShot, runN)} (target ≥ 70 %) · hits: ground ${hGround}, vine ${hVine}, top ${hTop}`);
    expect(runShot / runN).toBeGreaterThanOrEqual(0.7);
  });

  it('an archer already ALERT at the attach draws at the climber (>= 1.2 s) and looses again or hits within 2.0 s on top', () => {
    const lines: string[] = [];
    let answeredOnTop = 0;
    for (const g of GUARDED_VINES) {
      const o = runUp(route(g), 0, 'run', { alertOnAttach: true, afterTop: 2.0 });
      lines.push(`vine (${g.at.x}, ${g.at.z}) archer ${g.archerId}: climbDraws ${o.drawsClimb}, minDraw ${Number.isFinite(o.minClimbDraw) ? o.minClimbDraw.toFixed(2) + ' s' : '—'}, loosedOnTop ${o.loosedOnTop}, hits ${o.hits} (g=${o.hitsGround},v=${o.hitsVine},t=${o.hitsTop}), topLOS ${o.topLos}, climb ${o.climb.toFixed(1)} s`);
      expect(o.drawsClimb, `vine (${g.at.x}, ${g.at.z}): draw open while climbing`).toBeGreaterThanOrEqual(1);
      if (Number.isFinite(o.minClimbDraw)) expect(o.minClimbDraw, `vine (${g.at.x}, ${g.at.z}): draw >= 1.2 s`).toBeGreaterThanOrEqual(1.2 - 1e-6);
      if (o.loosedOnTop > 0 || o.hits > 0) answeredOnTop++;
    }
    console.log(`ALERT AT THE ATTACH\n${lines.join('\n')}`);
    expect(answeredOnTop).toBeGreaterThanOrEqual(GUARDED_VINES.length - 1);
  });
});

describe('lookout: the stealth answers stay possible', () => {
  it('(a) a wall-base sneak timed to the scan (go on an observed facing → not-facing edge) is unseen ≥ 80 %', () => {
    const lines: string[] = [];
    let ok = 0;
    let n = 0;
    for (const g of GUARDED_VINES) {
      const r = route(g);
      for (const how of (MEASURE ? ['wall', 'sneak'] : ['wall']) as ('wall' | 'sneak')[]) {
        let good = 0;
        let topped = 0;
        const m = MEASURE ? 8 : 3;
        const times: number[] = [];
        for (let i = 0; i < m; i++) {
          const o = runUp(r, frac(i, m), how, { waitForWindow: true });
          if (o.topped) topped++;
          const unseen = !o.noticed && o.hits === 0 && o.topped;
          if (unseen) good++;
          if (Number.isFinite(o.approach + o.climb)) times.push(o.approach + o.climb);
        }
        if (how === 'wall') {
          ok += good;
          n += m;
        }
        const mean = times.length ? (times.reduce((x, y) => x + y, 0) / times.length).toFixed(1) : '—';
        lines.push(`(a) ${how === 'wall' ? 'wall base (waits 6.5 m along the face)' : 'straight in from 16 m out  '} vine (${g.at.x}, ${g.at.z}) archer ${g.archerId}: unseen to the top ${pct(good, m)} (topped ${topped}/${m}; go → top ${mean} s)`);
      }
    }
    lines.push(`(a) wall-base timed sneak overall ${pct(ok, n)} (target ≥ 80 %)`);
    console.log(`TIMED SNEAK\n${lines.join('\n')}`);
    expect(ok / n).toBeGreaterThanOrEqual(0.8);
  });

  it('(b) unit: a shuriken impact near the post makes it look (suspicious, stays on its post); (c) the kill-first openings', () => {
    const lines: string[] = [];
    for (const g of HERON) {
      const r = route(g);
      const { w, a } = rig(r, 0);
      const post = { ...a.pos };
      const vineYaw = yawOf({ x: r.foot.x - a.pos.x, y: 0, z: r.foot.z - a.pos.z });
      const away = { x: a.pos.x - ((r.foot.x - a.pos.x) / distXZ(r.foot, a.pos)) * 4, z: a.pos.z - ((r.foot.z - a.pos.z) / distXZ(r.foot, a.pos)) * 4 };
      const target = { x: away.x, y: w.sim.physics.groundHeight(away.x, away.z, a.pos.y + 1).y, z: away.z };
      const from = { x: a.pos.x, y: a.pos.y + 6, z: a.pos.z };
      const d = { x: target.x - from.x, y: target.y - from.y, z: target.z - from.z };
      const l = Math.hypot(d.x, d.y, d.z);
      throwShuriken(w.ctx(), w.kit.shuriken, { ownerId: w.player.id, faction: 'player', pos: from, vel: { x: (d.x / l) * 38, y: (d.y / l) * 38, z: (d.z / l) * 38 }, damage: 8, hitKind: 'shuriken', gravity: 0 });
      let suspicious = false;
      w.run(6, () => w.input(), () => {
        if (a.awareness() === 'suspicious') suspicious = true;
      });
      lines.push(`(b) unit: archer ${g.archerId} suspicious ${suspicious}, moved ${distXZ(a.pos, post).toFixed(2)} m (route bearing ${(vineYaw * 180 / PI).toFixed(0)}°)`);
      expect(suspicious).toBe(true);
      expect(distXZ(a.pos, post)).toBeLessThan(0.5);
    }
    for (const id of [110, 122]) {
      const level = levelOf(id);
      const spawn = level.spawns.enemies.find((e) => e.id === id)!;
      const probe = arena([], { x: 0, y: 0, z: 0 }, { level });
      let best = { x: spawn.pos.x, y: -Infinity, z: spawn.pos.z };
      for (const [dx, dz] of [[0, 1.4], [0, 2], [0, 2.6], [0, -1.4], [1.4, 0], [-1.4, 0], [1, 1], [-1, 1]]) {
        const x = spawn.pos.x + dx;
        const z = spawn.pos.z + dz;
        const y = probe.sim.physics.groundHeight(x, z, spawn.pos.y + 12).y;
        if (y > best.y) best = { x, y, z };
      }
      const w = arena([{ ...spawn, patrol: undefined }], { x: best.x, y: best.y + 0.02, z: best.z }, { level });
      w.run(0.5);
      const a = w.archers[0];
      const open = assassinationOpening(w.player, a);
      lines.push(`(c) archer ${id}: player ${(w.player.pos.y - a.pos.y).toFixed(1)} m above / ${distXZ(w.player.pos, a.pos).toFixed(1)} m beside → opening ${open ?? 'none'}${open ? `, assassinable ${a.canBeAssassinatedBy(w.player)}` : ''}`);
    }
    console.log(`STEALTH (b, c)\n${lines.join('\n')}`);
  });

  it('(b) REAL throw: from a spot 2 m off the wall-base wait point the player throws (E) at the ground beside the post (FAR side from the route) — the guard looks at it ≥ 5.8 s without walking, the bypass opens ≥ 2 of 3 routes; a ROUTE-side throw opens none', () => {
    const lines: string[] = [];
    let bypass = 0;
    let routeSideOpened = 0;
    const windows: number[] = [];
    let unheard = 0; // (throws that landed out of his hearing: left out of the 5.8 s)
    const results: { imp: boolean; geometry: boolean; turned: boolean }[] = [];
    for (const g of GUARDED_VINES) {
      const r = route(g);
      const level = levelOf(g.archerId);
      const spot = (() => {
        const p = { x: r.wallStart.x + r.n.x * 2, z: r.wallStart.z + r.n.z * 2 };
        const probe = arena([], { x: 0, y: 0, z: 0 }, { level });
        return { ...p, y: probe.sim.physics.groundHeight(p.x, p.z, r.wallStart.y + 3).y };
      })();
      /** One trial: wait until the archer WATCHES this route (the hard case), throw, then (bypass) sneak in and climb. */
      const trial = (sneakIn: boolean, side = 1) => {
        const v = rig(r, 0, true, true, spot);
        const vineYaw = yawOf({ x: r.foot.x - v.a.pos.x, y: 0, z: r.foot.z - v.a.pos.z });
        const facing = () => Math.abs(angleDiff(v.a.yaw, vineYaw)) < deg(55);
        v.w.run(20, () => v.w.input(['sneak']), () => facing());
        // the designated impact surface: the ground 5 m in front of the archer and 5 m to the side AWAY from the route
        const fwd = { x: Math.sin(v.a.yaw), z: Math.cos(v.a.yaw) };
        const au = { x: (v.a.pos.x - r.foot.x) / distXZ(v.a.pos, r.foot), z: (v.a.pos.z - r.foot.z) / distXZ(v.a.pos, r.foot) };
        const post = level.spawns.enemies.find((e) => e.id === g.archerId)!;
        const pf = { x: Math.sin(post.yaw), z: Math.cos(post.yaw) };
        void fwd;
        const chest = { x: v.w.player.pos.x, y: v.w.player.pos.y + 1.1, z: v.w.player.pos.z };
        // a surface on the archer's own level (its ground / roof), 3–6 m away on the side away from the route and in
        // front of it, with a clear line from the thrower and not near the archer's body
        let target: Vec3 | null = null;
        for (const [k, f] of [[5, 5], [4, 4], [3, 3], [5, 2], [3, 1.5], [2, 3], [5, 0]]) {
          const tx = v.a.pos.x + au.x * k * side + pf.x * f;
          const tz = v.a.pos.z + au.z * k * side + pf.z * f;
          const ty = v.w.sim.physics.groundHeight(tx, tz, v.a.pos.y + 3).y;
          if (Math.abs(ty - v.a.pos.y) > 1.5) continue;
          const t = { x: tx, y: ty, z: tz };
          if (!v.w.sim.physics.lineOfSight(chest, { ...t, y: t.y + 0.3 })) continue;
          target = t;
          break;
        }
        target ??= { x: v.a.pos.x + au.x * 5 * side + pf.x * 5, y: v.a.pos.y, z: v.a.pos.z + au.z * 5 * side + pf.z * 5 };
        // aim above the mark by the shuriken's drop (flat COMBAT.shurikenFlatTime, then COMBAT.shurikenGravity)
        const flatDist = Math.hypot(target.x - chest.x, target.z - chest.z);
        const tFly = flatDist / COMBAT.shurikenSpeed;
        const drop = 0.5 * COMBAT.shurikenGravity * Math.max(0, tFly - COMBAT.shurikenFlatTime) ** 2;
        const d = { x: target.x - chest.x, y: target.y + 0.2 + drop - chest.y, z: target.z - chest.z };
        const l = Math.hypot(d.x, d.y, d.z);
        const i = v.w.input(['sneak'], ['throw']);
        i.cameraPos = { ...chest };
        i.aimDir = { x: d.x / l, y: d.y / l, z: d.z / l };
        v.w.setCamera(Math.atan2(d.x, d.z));
        v.w.step(i);
        v.w.step(v.w.input(['sneak'], [], ['throw']));
        v.w.setCamera(v.yaw);
        let impact: { pos: Vec3; onEntity: boolean } | null = null;
        v.w.run(3, () => v.w.input(['sneak']), () => {
          const e = v.w.events('projectileImpact')[0];
          if (e) impact = { pos: e.p.pos as Vec3, onEntity: e.p.onEntity as boolean };
          return !!impact;
        });
        let offStart = -1;
        let offEnd = -1;
        let jumped = false;
        let attached = false;
        let topped = false;
        let leg = 0;
        v.w.run(14, () => {
          if (!sneakIn) return v.w.input(['sneak']);
          // sneak back to the wall-base wait point, along the wall to the vine, hop on, climb
          const goal = leg === 0 ? r.wallStart : r.wallFoot;
          if (!jumped && distXZ(v.w.player.pos, goal) > 0.35) {
            v.w.setCamera(yawOf({ x: goal.x - v.w.player.pos.x, y: 0, z: goal.z - v.w.player.pos.z }));
            return v.w.input(['forward', 'sneak']);
          }
          if (leg === 0) {
            leg = 1;
            return v.w.input(['sneak']);
          }
          v.w.setCamera(v.yaw);
          if (!jumped) {
            jumped = true;
            return v.w.input(['forward', 'jump'], ['jump']);
          }
          return v.w.input(['forward']);
        }, () => {
          const off = !facing();
          if (off && offStart < 0) offStart = v.w.sim.time;
          if (!off && offStart >= 0 && offEnd < 0) offEnd = v.w.sim.time;
          if (v.w.player.motor.mode === 'climb') attached = true;
          if (attached && v.w.player.motor.mode !== 'climb' && v.w.player.motor.mode !== 'mantle' && v.w.player.motor.grounded && v.w.player.pos.y > r.foot.y + 2) topped = true;
          return sneakIn ? topped && v.w.sim.time > 0 : offEnd >= 0;
        });
        const window = offStart >= 0 ? (offEnd >= 0 ? offEnd : v.w.sim.time) - offStart : 0;
        return { impact: impact as { pos: Vec3; onEntity: boolean } | null, a: v.a, window, suspicious: v.w.events('awareness', (p) => p.enemyId === g.archerId && p.level === 'suspicious').length > 0, topped, alerted: v.w.events('awareness', (p) => p.enemyId === g.archerId && p.level === 'alert').length > 0, hits: v.w.arrowHits().length };
      };
      const look = trial(false);
      const by = trial(true);
      const ok = by.topped && !by.alerted && by.hits === 0;
      if (ok) bypass++;
      // the same throw on the ROUTE's side of the post must not open the route
      const lookR = trial(false, -1);
      const byR = trial(true, -1);
      const okR = byR.topped && !byR.alerted && byR.hits === 0;
      if (okR) routeSideOpened++;
      // (he hears a shuriken land within noiseImpact; one farther off need not turn him)
      const heard = !!look.impact && dist3(look.impact.pos, look.a.pos) <= STEALTH.noiseImpact;
      if (heard) windows.push(look.window);
      else if (look.impact) unheard++;
      const imp = look.impact;
      lines.push(
        `route (${g.at.x}, ${g.at.z}) archer ${g.archerId}: impact ${imp ? `on ${imp.onEntity ? 'a BODY' : 'geometry'} ${dist3(imp.pos, look.a.pos).toFixed(1)} m from the archer` : 'NONE'} · guard turned (suspicious) ${look.suspicious} · route unwatched ${look.window.toFixed(1)} s in a row · bypass (sneak back to the wall, in, climb) ${ok ? 'SUCCEEDS' : `fails (topped ${by.topped}, alerted ${by.alerted}, hits ${by.hits})`} · ROUTE-SIDE throw: ${lookR.impact ? 'impact' : 'no impact'}, unwatched ${lookR.window.toFixed(1)} s, bypass ${okR ? 'OPENED (bad)' : 'stays shut'}`,
      );
      results.push({ imp: !!imp, geometry: !!imp && !imp.onEntity, turned: look.suspicious });
    }
    console.log(`REAL-THROW DISTRACTION\n${lines.join('\n')}`);
    // every impact that happened is on geometry; the Heron throws land and turn the guard (from this approach spot the throw at
    // the Kurokawa gatehouse roof falls short and lands out of the guard's hearing: reported)
    for (const r of results) if (r.imp) expect(r.geometry).toBe(true);
    expect(results.filter((r) => r.imp && r.turned).length).toBeGreaterThanOrEqual(2);
    console.log(`bypass after a real throw: ${bypass}/${GUARDED_VINES.length}; measured ${windows.length} throws, left out ${unheard} that landed more than ${STEALTH.noiseImpact} m from the guard`);
    // a POSTED lookout looks at a distraction for ARCHER.distractDwell without walking: the route is unwatched ≥ 5.8 s
    // and the far-side throw opens ≥ 2 of 3 routes (the throw at the Kurokawa gatehouse roof lands out of hearing); a
    // route-side throw keeps the route watched
    for (const wdw of windows) expect(wdw).toBeGreaterThanOrEqual(5.8);
    expect(bypass).toBeGreaterThanOrEqual(2);
    expect(routeSideOpened).toBe(0);
  });
});

describe.skipIf(!MEASURE)('lookout timing grid (MEASURE=1): careless run shot vs timed wall-base sneak, all guarded vines', () => {
  it('postDwell / watchDwell variants', () => {
    const grid: { name: string; look: Lookout }[] = [
      { name: 'shared (post 6, watch 12)', look: {} },
      { name: 'post 5.5, watch 12', look: { postDwell: 5.5 } },
      { name: 'post 7, watch 12', look: { postDwell: 7 } },
      { name: 'post 6, watch 10', look: { watchDwell: 10 } },
      { name: 'post 6, watch 14', look: { watchDwell: 14 } },
    ];
    const lines: string[] = [];
    for (const v of grid) {
      LOOK = v.look;
      let shot = 0;
      let n = 0;
      let ok = 0;
      let sn = 0;
      for (const g of GUARDED_VINES) {
        const r = route(g);
        for (let i = 0; i < 8; i++) {
          const o = runUp(r, frac(i, 8), 'run');
          n++;
          if (o.hits) shot++;
        }
        for (let i = 0; i < 4; i++) {
          const o = runUp(r, frac(i, 4), 'wall', { waitForWindow: true });
          sn++;
          if (!o.noticed && !o.hits && o.topped) ok++;
        }
      }
      lines.push(`${v.name.padEnd(26)}: careless run shot ${pct(shot, n)} · timed wall sneak unseen ${pct(ok, sn)}`);
    }
    LOOK = {};
    console.log(`LOOKOUT GRID\n${lines.join('\n')}`);
  });
});

describe.skipIf(!MEASURE)('lookout with TWO routes on one archer (MEASURE=1, printed): both Heron vines on archer 110, as the spawn data has them', () => {
  it('careless run shot / timed wall sneak unseen per route when the archer scans two directions', () => {
    const lines: string[] = [];
    for (const g of HERON) {
      const other = HERON.find((x) => x !== g)!;
      EXTRA_WATCH = route(other).watch;
      const r = route(g);
      let shot = 0;
      let ok = 0;
      let cycle = 0;
      for (let i = 0; i < 8; i++) {
        const o = runUp(r, frac(i, 8), 'run');
        cycle = o.a.scanCycle();
        if (o.hits) shot++;
      }
      for (let i = 0; i < 4; i++) {
        const o = runUp(r, frac(i, 4), 'wall', { waitForWindow: true });
        if (!o.noticed && !o.hits && o.topped) ok++;
      }
      lines.push(`vine (${g.at.x}, ${g.at.z}) with both routes on archer 110 [cycle ${cycle.toFixed(1)} s]: careless run shot ${pct(shot, 8)} · timed wall sneak unseen ${pct(ok, 4)}`);
    }
    EXTRA_WATCH = [];
    console.log(`TWO ROUTES ON ONE ARCHER\n${lines.join('\n')}`);
  });
});

void ({} as ArcherActor);
void ({} as Arena);
