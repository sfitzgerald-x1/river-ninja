// LOOKOUT on the guarded vines (world GUARDED_VINES), real player, archer UNAWARE at its post with the watch points the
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
import { FIXED_DT } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { angleDiff, dist3, distXZ, yawOf } from '../../core/math';
import { vineNormal } from '../../poc/world/vineCover';
import { throwShuriken } from '../shared/enemy';
import { assassinationOpening } from '../shared/perception';
import { buildRiverValley, GUARDED_VINES } from '../../world';
import { type ArcherActor } from './archer';
import { arena, type Arena } from './testkit';

vi.setConfig({ testTimeout: 300_000 });
const MEASURE = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.MEASURE === '1';
const PI = Math.PI;

const level: Level = buildRiverValley();
const vines = level.solids.filter((s) => s.material === 'vine');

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
function rig(r: Route, phase: number, sneakStart = false, wall = false) {
  const spawn = level.spawns.enemies.find((e) => e.id === r.g.archerId)!;
  const yaw = Math.atan2(-r.n.x, -r.n.z);
  const from = wall ? r.wallStart : r.start;
  const w = arena([{ ...spawn, patrol: undefined }], { x: from.x, y: from.y + 0.02, z: from.z }, { level, playerYaw: yaw });
  const a = w.archers[0];
  Object.assign(a.lookout, LOOK);
  a.setWatch(r.watch);
  w.setCamera(yaw);
  // let the scan run to the wanted phase (the player waits out of sight, sneaking if asked)
  w.run(0.2 + phase, () => w.input(sneakStart ? ['sneak'] : []));
  return { w, a, yaw };
}

type Gait = 'walk' | 'run' | 'sprint' | 'sneak' | 'wall';

/** Approach to the foot at `gait` (or sneaking), jump on, climb to the top; returns the outcome. */
function runUp(r: Route, phase: number, gait: Gait, opts: { alertOnAttach?: boolean; waitForWindow?: boolean } = {}) {
  const { w, a, yaw } = rig(r, phase, gait === 'sneak' || gait === 'wall', gait === 'wall');
  const t0 = w.sim.time;
  let jumped = -1;
  let k = 0;
  let attachedAt = -1;
  let topAt = -1;
  const note: { v: { t: number; dFoot: number; beforeAttach: number | null; dArcher: number } | null } = { v: null };
  let started = !opts.waitForWindow;
  let startedAt = started ? t0 : -1;
  const vineYaw = yawOf({ x: r.foot.x - a.pos.x, y: 0, z: r.foot.z - a.pos.z });
  let wasFacing = true;
  w.run(40, () => {
    if (!started) {
      // timed sneak: wait (crouched, out of range) until the archer turns AWAY from this vine, then go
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
      if (opts.alertOnAttach) a.notice(w.ctx(), { ...w.player.pos }, 'group');
    }
    if (!note.v && started && !opts.alertOnAttach && a.awareness() === 'alert')
      note.v = { t: w.sim.time - startedAt, dFoot: distXZ(w.player.pos, r.foot), beforeAttach: attachedAt < 0 ? null : w.sim.time - attachedAt, dArcher: dist3(a.pos, w.player.pos) };
    if (attachedAt >= 0 && topAt < 0 && mode !== 'climb' && mode !== 'mantle' && w.player.motor.grounded && w.player.pos.y > r.foot.y + 2) topAt = w.sim.time;
    return topAt >= 0 && w.sim.time > topAt + 1;
  });
  const end = topAt >= 0 ? topAt : Infinity;
  const hits = w.arrowHits().filter((e) => e.time >= startedAt && e.time <= end).length;
  const loosed = w.releases().filter((e) => e.time >= startedAt && e.time <= end).length;
  return { attached: attachedAt >= 0, topped: topAt >= 0, noticed: note.v, hits, loosed, approach: attachedAt >= 0 ? attachedAt - startedAt : NaN, climb: topAt >= 0 ? topAt - attachedAt : NaN, a, w };
}

const deg = (d: number) => (d * PI) / 180;
const pct = (h: number, n: number) => `${h}/${n} (${Math.round((100 * h) / Math.max(1, n))} %)`;
const HERON = GUARDED_VINES.filter((g) => g.archerId === 110);
const PHASES = MEASURE ? 16 : 4;
const PHASE_STEP = 8 / PHASES; // s: the Heron archer's scan cycle is postDwell 3 + 2 directions × 2.5 = 8 s

describe('lookout: careless run-up and climb vs an unaware archer scanning its routes', () => {
  it('per route × gait over the scan phases: noticed / loosed / hit (target: shot ≥ 70 % on the two Heron routes)', () => {
    const lines: string[] = [];
    let heronShot = 0;
    let heronN = 0;
    for (const g of MEASURE ? GUARDED_VINES : HERON) {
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
        for (let i = 0; i < PHASES; i++) {
          const o = runUp(r, i * PHASE_STEP, gait);
          if (o.attached) attached++;
          if (o.noticed) {
            noticed++;
            dF.push(o.noticed.dFoot);
            if (o.noticed.beforeAttach === null) before.push(o.approach - o.noticed.t);
          }
          if (o.loosed) loosed++;
          if (o.hits) shot++;
          appr += o.approach;
          climb += o.climb;
        }
        if (g.archerId === 110) {
          heronShot += shot;
          heronN += PHASES;
        }
        const mean = (xs: number[]) => (xs.length ? (xs.reduce((s, x) => s + x, 0) / xs.length).toFixed(1) : '—');
        lines.push(
          `vine (${g.at.x}, ${g.at.z}) archer ${g.archerId} ${gait.padEnd(6)}: approach ${(appr / PHASES).toFixed(1)} s + climb ${(climb / PHASES).toFixed(1)} s · attached ${attached}/${PHASES} · ` +
            `noticed ${pct(noticed, PHASES)} (mean ${mean(dF)} m from the foot; ${before.length} before the attach, mean ${mean(before)} s before it) · arrow loosed ${pct(loosed, PHASES)} · SHOT ${pct(shot, PHASES)}`,
        );
      }
    }
    console.log(`LOOKOUT — careless run-up from 16 m out, ${PHASES} scan phases each\n${lines.join('\n')}`);
    console.log(`Heron routes shot: ${pct(heronShot, heronN)} (target ≥ 70 %)`);
    expect(heronN).toBeGreaterThan(0);
  });

  it('an archer already ALERT at the attach hits the climber on every guarded vine (vertical lead)', () => {
    const lines: string[] = [];
    let hit = 0;
    for (const g of GUARDED_VINES) {
      const o = runUp(route(g), 0, 'run', { alertOnAttach: true });
      lines.push(`vine (${g.at.x}, ${g.at.z}) archer ${g.archerId}: arrows ${o.loosed}, hits ${o.hits}, climb ${o.climb.toFixed(1)} s`);
      if (o.hits) hit++;
    }
    console.log(`ALERT AT THE ATTACH\n${lines.join('\n')}`);
    expect(hit).toBeGreaterThanOrEqual(GUARDED_VINES.length - 1);
  });
});

describe('lookout: the stealth answers stay possible', () => {
  it('(a) a sneak timed to the scan (go when it turns away): unnoticed share; (b) a shuriken distraction: how long the route is unwatched; (c) kill it first', () => {
    const lines: string[] = [];
    // (a) timed to the scan: straight in from 16 m out, and along the wall base from 12 m along the face
    let wallOk = 0;
    let wallN = 0;
    for (const g of HERON) {
      const r = route(g);
      for (const how of ['sneak', 'wall'] as const) {
        let ok = 0;
        let topped = 0;
        const n = MEASURE ? 8 : 3;
        const times: number[] = [];
        for (let i = 0; i < n; i++) {
          const o = runUp(r, i * (8 / n), how, { waitForWindow: true });
          if (o.topped) topped++;
          if (!o.noticed && o.hits === 0 && o.topped) ok++;
          times.push(o.approach + o.climb);
        }
        if (how === 'wall') {
          wallOk += ok;
          wallN += n;
        }
        lines.push(`(a) timed ${how === 'wall' ? 'sneak along the wall base (waits 6.5 m along the face)' : 'sneak straight in from 16 m out'}, vine (${g.at.x}, ${g.at.z}): unnoticed and unhurt to the top ${pct(ok, n)} (topped ${topped}/${n}; go → top ${(times.reduce((x, y) => x + y, 0) / n).toFixed(1)} s)`);
      }
    }
    lines.push(`(a) wall-base timed sneak overall ${pct(wallOk, wallN)} (target ≥ 80 %)`);
    // (b) distraction: from the vine's approach, a shuriken into the ground 4 m beyond the archer (away from the vine)
    for (const g of HERON) {
      const r = route(g);
      const { w, a } = rig(r, 0);
      const post = { ...a.pos };
      const vineYaw = yawOf({ x: r.foot.x - a.pos.x, y: 0, z: r.foot.z - a.pos.z });
      const away = { x: a.pos.x - (r.foot.x - a.pos.x) / distXZ(r.foot, a.pos) * 4, z: a.pos.z - (r.foot.z - a.pos.z) / distXZ(r.foot, a.pos) * 4 };
      const target = { x: away.x, y: w.sim.physics.groundHeight(away.x, away.z, a.pos.y + 1).y, z: away.z };
      const from = { x: a.pos.x, y: a.pos.y + 6, z: a.pos.z }; // dropped from above the archer's line of sight (a stand-in for a lob)
      const d = { x: target.x - from.x, y: target.y - from.y, z: target.z - from.z };
      const l = Math.hypot(d.x, d.y, d.z);
      throwShuriken(w.ctx(), w.kit.shuriken, { ownerId: w.player.id, faction: 'player', pos: from, vel: { x: (d.x / l) * 38, y: (d.y / l) * 38, z: (d.z / l) * 38 }, damage: 8, hitKind: 'shuriken', gravity: 0 });
      let unwatched = 0;
      let run = 0;
      let suspicious = false;
      w.run(12, () => w.input(), () => {
        if (a.awareness() === 'suspicious') suspicious = true;
        const off = Math.abs(angleDiff(a.yaw, vineYaw)) > deg(55);
        run = off ? run + FIXED_DT : 0;
        unwatched = Math.max(unwatched, run);
      });
      lines.push(`(b) distraction (impact 4 m beyond archer ${g.archerId}, away from vine (${g.at.x}, ${g.at.z})): suspicious ${suspicious}, moved ${distXZ(a.pos, post).toFixed(2)} m, route unwatched for ${unwatched.toFixed(1)} s in a row`);
      expect(suspicious).toBe(true);
    }
    // (c) kill it first: the archer is assassinable while unaware — from the wall top above its post (plunge) or from behind
    for (const id of [110, 122]) {
      const spawn = level.spawns.enemies.find((e) => e.id === id)!;
      // the highest standable top within 3 m behind / beside the post (the wall top / ridge above it)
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
      const above = w.player.pos.y - a.pos.y;
      const open = assassinationOpening(w.player, a);
      lines.push(`(c) archer ${id}: player settled ${above.toFixed(1)} m above / ${distXZ(w.player.pos, a.pos).toFixed(1)} m beside it → opening ${open ?? 'none'}${open ? `, assassinable ${a.canBeAssassinatedBy(w.player)}` : ''}`);
    }
    console.log(`STEALTH ANSWERS\n${lines.join('\n')}`);
  });
});

void ({} as ArcherActor);
void ({} as Arena);

describe.skipIf(!MEASURE)('lookout tuning grid (MEASURE=1): careless run shot vs timed wall-base sneak on the Heron routes', () => {
  it('postDwell / watchDwell / ready-on-route variants', () => {
    const grid: { name: string; look: Lookout; extra?: number[] }[] = [
      { name: 'shared (post 3, dwell 2.5, ready)', look: {} },
      { name: 'no ready (alert flourish kept)', look: { readyOnRoute: false } },
      { name: 'post 4, dwell 2.5', look: { postDwell: 4 } },
      { name: 'post 3, dwell 3.5', look: { watchDwell: 3.5 } },
      { name: 'post 4, dwell 3.5', look: { postDwell: 4, watchDwell: 3.5 } },
      { name: 'post 5, dwell 3', look: { postDwell: 5, watchDwell: 3 } },
      { name: 'post 5, dwell 3 + approach pt 9 m out', look: { postDwell: 5, watchDwell: 3 }, extra: [9] },
      { name: 'post 4, dwell 3 + approach pt 9 m out', look: { postDwell: 4, watchDwell: 3 }, extra: [9] },
      { name: 'post 5, dwell 3.5 + approach pt 9 m out', look: { postDwell: 5, watchDwell: 3.5 }, extra: [9] },
    ];
    const lines: string[] = [];
    for (const v of grid) {
      LOOK = v.look;
      let shot = 0;
      let n = 0;
      let sneakOk = 0;
      let sn = 0;
      for (const g of HERON) {
        const r = route(g, 16, v.extra ?? []);
        const cycle = (v.look.postDwell ?? 3) + 2 * (v.look.watchDwell ?? 2.5);
        for (let i = 0; i < 8; i++) {
          const o = runUp(r, (i * cycle) / 8, 'run');
          n++;
          if (o.hits) shot++;
        }
        for (let i = 0; i < 4; i++) {
          const o = runUp(r, (i * cycle) / 4, 'wall', { waitForWindow: true });
          sn++;
          if (!o.noticed && !o.hits && o.topped) sneakOk++;
        }
      }
      lines.push(`${v.name.padEnd(36)}: careless run shot ${pct(shot, n)} · timed wall sneak ok ${pct(sneakOk, sn)}`);
    }
    LOOK = {};
    console.log(`LOOKOUT GRID (Heron routes)\n${lines.join('\n')}`);
  });
});
