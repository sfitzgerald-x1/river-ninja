// CLOSE QUARTERS — a fixture study for the Shogun's "palace fortress" (the Mechanics Lead's request): how small a space
// can be and still be a fair, filmable fight. Real Player, the bench's average fighter (decentBot, no abilities), real
// enemy classes (blade ninja = melee, archer = the thrower, heavy). Spaces: corridors, rooms, a veranda, stair flights,
// two rooms joined by a door; the open flat as the control. Per fight: outcome, pips lost, clear time, enemies STALLED
// (alive, > 3 m from him, moving < 0.2 m/s for ≥ 1 s), and a ThirdPersonCamera following him (distance; the nearest
// enemy within 6 m off screen or behind). Long rows only under MEASURE=1 (CQ_SPACES (names joined by |) / CQ_SEEDS / CQ_PART narrow them).
import { describe, expect, it } from 'vitest';
import type { InputState, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { ThirdPersonCamera } from '../../core/camera';
import { box3, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { createArcher } from '../archer';
import { createNinja } from '../enemies';
import { createHeavy } from '../heavy';
import { createPhantom } from '../phantom';
import { createPlayer } from '../player';
import { terrainFromFn } from '../../core/terrain';
import type { PlayerOptions } from '../shared/player';
import { decentBot, fight, hintFor, type EnemyMaker, type FightResult } from './bench';

const ENV = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
/** The fortress's design bar: SEVEN pips (PLAYER.hearts: 4 at the start, + 1 at 10 / 25 / 60 unique kills — 7 by the
 *  fortress); the road's 5 as the control column. */
const withPips = (n: number) => (o: PlayerOptions) => createPlayer({ ...o, maxHp: n } as PlayerOptions);
const NINJA = createNinja as unknown as EnemyMaker;
const ARCHER = createArcher as unknown as EnemyMaker;
const HEAVY = createHeavy as unknown as EnemyMaker;
const PHANTOM = createPhantom as unknown as EnemyMaker;

// ------------------------------------------------------------------------------------------------ the spaces
type Place = (k: number, n: number) => { x: number; z: number; y?: number };
interface Space {
  name: string;
  /** Solids (and a ceiling at `ceil` m when given). */
  build: (l: Level, ceil: number | null) => void;
  /** Spawn points for a squad of n: index 0 is the front member (the heavy in heavy rows). */
  place: Place;
}
let sid = 50_000;
const solid = (l: Level, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => l.solids.push({ id: sid++, box: box3(x0, y0, z0, x1, y1, z1), material: 'stone' });
const wallH = (ceil: number | null) => Math.max(6, ceil ?? 0);
const roof = (l: Level, ceil: number | null, x0: number, z0: number, x1: number, z1: number) => {
  if (ceil !== null) solid(l, x0, ceil, z0, x1, ceil + 0.3, z1);
};
/** A long corridor W wide along z (walls both sides, 0.5 m thick), open at its far ends. Ahead: front melee / heavy at
 *  4.5 m, the thrower at 9 m; one melee BEHIND him at 4.5 m (the fortress's two-ended ambush). */
const corridor = (W: number): Space => ({
  name: `corridor ${W} m`,
  build: (l, ceil) => {
    solid(l, -W / 2 - 0.5, 0, -30, -W / 2, wallH(ceil), 30);
    solid(l, W / 2, 0, -30, W / 2 + 0.5, wallH(ceil), 30);
    roof(l, ceil, -W / 2 - 0.5, -30, W / 2 + 0.5, 30);
  },
  place: (k, n) => (n === 1 ? { x: 0, z: 4.5 } : [{ x: 0, z: 4.5 }, { x: 0, z: -4.5 }, { x: 0, z: 9 }][k]),
});
/** A closed room S × S; the squad on a ring of radius min(4, S/2 − 1.2) round him. */
const room = (S: number): Space => ({
  name: `room ${S}×${S}`,
  build: (l, ceil) => {
    const h = S / 2;
    solid(l, -h - 0.5, 0, -h - 0.5, h + 0.5, wallH(ceil), -h);
    solid(l, -h - 0.5, 0, h, h + 0.5, wallH(ceil), h + 0.5);
    solid(l, -h - 0.5, 0, -h, -h, wallH(ceil), h);
    solid(l, h, 0, -h, h + 0.5, wallH(ceil), h);
    roof(l, ceil, -h - 0.5, -h - 0.5, h + 0.5, h + 0.5);
  },
  place: (k, n) => {
    const r = Math.min(4, S / 2 - 1.2);
    const a = n === 1 ? 0 : (k * 2 * Math.PI) / n;
    return { x: Math.sin(a) * r, z: Math.cos(a) * r };
  },
});
/** A veranda D deep along z: a wall on its −x side, a 1.2 m rail on its +x side (0.2 m), open ground beyond the rail. */
const veranda = (D: number): Space => ({
  name: `veranda ${D} m`,
  build: (l, ceil) => {
    solid(l, -D / 2 - 0.5, 0, -30, -D / 2, wallH(ceil), 30);
    solid(l, D / 2, 0, -30, D / 2 + 0.2, 1.2, 30);
    roof(l, ceil, -D / 2 - 0.5, -30, D / 2 + 0.2, 30);
  },
  place: corridor(D).place,
});
/** A stair flight W wide: 0.25 m risers every 0.5 m from z 2 to z 12 (5 m up), walls both sides, a landing beyond; he
 *  starts at its foot, they stand on it. */
const stair = (W: number): Space => ({
  name: `stair ${W} m`,
  build: (l, ceil) => {
    for (let i = 0; i < 20; i++) solid(l, -W / 2, 0, 2 + i * 0.5, W / 2, 0.25 * (i + 1), 2.5 + i * 0.5);
    solid(l, -W / 2, 0, 12, W / 2, 5, 20);
    solid(l, -W / 2 - 0.5, 0, -10, -W / 2, 11, 20);
    solid(l, W / 2, 0, -10, W / 2 + 0.5, 11, 20);
    if (ceil !== null) for (let i = 0; i < 6; i++) solid(l, -W / 2 - 0.5, ceil + i * 1.0, -10 + i * 5, W / 2 + 0.5, ceil + i * 1.0 + 0.3, -5 + i * 5); // (a stepped ceiling `ceil` over the flight)
  },
  // (on the flight: the step under z has its top at 0.25 × (⌊(z − 2) / 0.5⌋ + 1))
  place: (k, n) => (n === 1 ? { x: 0, z: 5.25, y: 1.75 } : [{ x: 0, z: 5.25, y: 1.75 }, { x: 0, z: 6.75, y: 2.5 }, { x: 0, z: 10.25, y: 4.25 }][k]),
});
/** Two 8 × 8 rooms joined by a door d wide in their shared wall; he is in the south room, they start in the north. */
const doors = (d: number): Space => ({
  name: `two rooms, door ${d} m`,
  build: (l, ceil) => {
    const H = wallH(ceil);
    solid(l, -4.5, 0, -4.5, 4.5, H, -4); // south
    solid(l, -4.5, 0, 12, 4.5, H, 12.5); // north
    solid(l, -4.5, 0, -4, -4, H, 12); // west
    solid(l, 4, 0, -4, 4.5, H, 12); // east
    solid(l, -4, 0, 3.75, -d / 2, H, 4.25); // the shared wall, a door d wide at its centre
    solid(l, d / 2, 0, 3.75, 4, H, 4.25);
    roof(l, ceil, -4.5, -4.5, 4.5, 12.5);
  },
  place: (k, n) => (n === 1 ? { x: 0, z: 8 } : [{ x: -1.5, z: 8 }, { x: 1.5, z: 8.5 }, { x: 0, z: 10.5 }][k]),
});
/** THE POSTED CORRIDOR (the real case): W wide, 20 m long (z 3 … 23), closed at its far end; he enters from its open
 *  mouth (he starts 3 m outside it); the two blades posted at 6–7 m in, the thrower at 15 m. */
const corridorPosted = (W: number): Space => ({
  name: `corridor ${W} m × 20, entered`,
  build: (l, ceil) => {
    solid(l, -W / 2 - 0.5, 0, 3, -W / 2, wallH(ceil), 23);
    solid(l, W / 2, 0, 3, W / 2 + 0.5, wallH(ceil), 23);
    solid(l, -W / 2 - 0.5, 0, 23, W / 2 + 0.5, wallH(ceil), 23.5);
    roof(l, ceil, -W / 2 - 0.5, 3, W / 2 + 0.5, 23.5);
  },
  place: (k, n) => (n === 1 ? { x: 0, z: 9 } : n === 2 ? [{ x: 0, z: 9 }, { x: 0, z: 16 }][k] : [{ x: -W / 4, z: 9 }, { x: W / 4, z: 10 }, { x: 0, z: 18 }][k]),
});
/** A veranda D deep with a 1.2 m rail and a 3 m DROP on its open side (the ground beyond the rail 3 m lower). */
const verandaDrop = (D: number): Space => ({
  name: `veranda ${D} m, 3 m drop`,
  build: (l, ceil) => {
    const edge = D / 2 + 0.2;
    l.terrain = terrainFromFn(-60, -60, 0.5, 241, 241, (x) => (x > edge + 0.25 ? -3 : 0));
    solid(l, -D / 2 - 0.5, 0, -30, -D / 2, wallH(ceil), 30);
    solid(l, D / 2, 0, -30, edge, 1.2, 30);
    solid(l, edge, -3, -30, edge + 0.25, 0, 30); // (the veranda's edge face down to the ground below)
    roof(l, ceil, -D / 2 - 0.5, -30, edge, 30);
  },
  place: (k, n) => (n === 2 ? [{ x: 0, z: 4.5 }, { x: 0, z: 12 }][k] : corridor(D).place(k, n)),
});
const OPEN: Space = { name: 'open (control)', build: () => {}, place: (k, n) => ({ x: Math.sin((k * 2 * Math.PI) / n) * 4, z: Math.cos((k * 2 * Math.PI) / n) * 4 }) };

const SPACES: Space[] = [OPEN, corridor(3), corridor(4), corridor(5), corridor(6), corridor(8), corridorPosted(4), corridorPosted(5), room(6), room(8), room(10), room(12), veranda(2.5), veranda(3.5), verandaDrop(3.5), stair(3), stair(5), doors(2), doors(3)];

// ------------------------------------------------------------------------------------------------ the opponents
interface Opp {
  name: string;
  size: number;
  at: (k: number) => EnemyMaker;
}
const OPPS: Opp[] = [
  { name: 'squad (2 melee + thrower)', size: 3, at: (k) => (k < 2 ? NINJA : ARCHER) },
  { name: 'heavy alone', size: 1, at: () => HEAVY },
  { name: 'heavy + 2 melee', size: 3, at: (k) => (k === 0 ? HEAVY : NINJA) },
];
/** Two white assassins (the phantom class): only in the spaces the lead named (corridors 4 / 5 / 6, the 12 × 12 hall)
 *  and the open control. */
/** THE HEAVY's COMPANY (the lead's extra rows): a heavy with one thrower, a heavy with one blade. */
const HEAVY_THROWER: Opp = { name: 'heavy + 1 thrower', size: 2, at: (k) => (k === 0 ? HEAVY : ARCHER) };
const HEAVY_BLADE: Opp = { name: 'heavy + 1 blade', size: 2, at: (k) => (k === 0 ? HEAVY : NINJA) };
const WHITE: Opp = { name: '2 white assassins', size: 2, at: () => PHANTOM };
const WHITE_SPACES = new Set(['open (control)', 'corridor 4 m', 'corridor 5 m', 'corridor 6 m', 'room 12×12']);

// ------------------------------------------------------------------------------------------------ one fight, measured
interface Cam {
  ticks: number;
  sum: number;
  min: number;
  under: number;
  near: number;
  off: number;
}
interface Run {
  r: FightResult;
  stalledS: number;
  cam: Cam;
  /** The thrower (the squad's third member): arrows loosed, hits on him, hits on its own side. */
  arrows: { loosed: number; onHim: number; onAllies: number };
  /** Ticks with both blades alive: both within 2.5 m of him / one / none (do they queue?). */
  queue: { both: number; one: number; ticks: number };
  /** Went over the veranda's rail (feet more than 1 m below its floor): him / any of them. */
  over: { him: boolean; them: number; himBack: boolean; themBack: number; themDead: number };
  /** White assassins: arrivals (teleport appear), cancelled marks, phase-outs, and the valid points of each search. */
  white: { arrivals: number; cancels: number; phaseOuts: number; okPoints: number[] };
}
const HALF_H = Math.atan(Math.tan((30 * Math.PI) / 180) * (16 / 9)); // (60° vertical fov at 16:9)
const HALF_V = (30 * Math.PI) / 180;
function run(space: Space, opp: Opp, seed: number, ceil: number | null, pips = 5): Run {
  const arrows = { loosed: 0, onHim: 0, onAllies: 0 };
  const queue = { both: 0, one: 0, ticks: 0 };
  const over = { him: false, them: 0, himBack: false, themBack: 0, themDead: 0 };
  let lastEnemies: { id: number; pos: Vec3; alive(): boolean }[] = [];
  let lastPlayerY = 0;
  const overIds = new Set<number>();
  const white = { arrivals: 0, cancels: 0, phaseOuts: 0, okPoints: [] as number[] };
  const lastSearch = new Map<number, unknown>();
  let subscribed = false;
  const pitchUp = space.name.startsWith('stair');
  const cam = new ThirdPersonCamera();
  let phys: PhysicsWorld | null = null;
  const c: Cam = { ticks: 0, sum: 0, min: Infinity, under: 0, near: 0, off: 0 };
  const lastPos = new Map<number, Vec3>();
  const slowFor = new Map<number, number>();
  let stalled = 0;
  let snapped = false;
  let enemyIds: number[] = [];
  let phantoms: { id: number; perchOuts: number; debug(): { search: { candidates: { ok: boolean }[] } | null } }[] = [];
  const r = fight({
    player: withPips(pips),
    enemy: NINJA,
    enemyAt: opp.at,
    bot: decentBot(hintFor()),
    size: opp.size,
    ground: 'flat',
    seed,
    vary: true,
    maxTime: 90,
    level: (l) => space.build(l, ceil),
    place: (k) => space.place(k, opp.size),
    down: (e) => ((e as unknown as { isDead?: () => boolean }).isDead ? (e as unknown as { isDead: () => boolean }).isDead() : !e.alive()),
    onStep: ({ sim, player, enemies, input }: { sim: { physics: PhysicsWorld }; player: { pos: Vec3; alive(): boolean }; enemies: { id: number; pos: Vec3; alive(): boolean }[]; input: InputState }) => {
      phys ??= sim.physics;
      if (!subscribed) {
        subscribed = true;
        enemyIds = enemies.map((e) => e.id);
        phantoms = enemies.filter((e) => typeof (e as unknown as { perchOuts?: number }).perchOuts === 'number') as unknown as typeof phantoms;
        const ti = [...Array(opp.size).keys()].find((k) => opp.at(k) === ARCHER);
        const thrower = ti === undefined ? undefined : enemies[ti]?.id;
        const ev = (sim as unknown as { events: { onAny(f: (t: string, p: Record<string, unknown>) => void): void } }).events;
        ev.onAny((t, p) => {
          if (thrower !== undefined && t === 'throw' && p.ownerId === thrower) arrows.loosed++;
          if (thrower !== undefined && t === 'hit' && p.attackerId === thrower && (p.damage as number) > 0) {
            if (enemyIds.includes(p.targetId as number)) arrows.onAllies++;
            else arrows.onHim++;
          }
          if (t === 'teleport' && p.phase === 'appear' && phantoms.some((q) => q.id === p.actorId)) white.arrivals++;
          if (t === 'teleportCancelled' && phantoms.some((q) => q.id === p.actorId)) white.cancels++;
        });
      }
      for (const q of phantoms) {
        const sr = q.debug().search;
        if (sr && sr !== lastSearch.get(q.id)) {
          lastSearch.set(q.id, sr);
          white.okPoints.push(sr.candidates.filter((c) => c.ok).length);
        }
      }
      if (player.pos.y < -1) over.him = true;
      lastEnemies = enemies;
      lastPlayerY = player.pos.y;
      for (const e of enemies) if (e.pos.y < -1 && !overIds.has(e.id)) {
        overIds.add(e.id);
        over.them++;
      }
      if (opp.size === 3 && opp.at(0) === NINJA && opp.at(1) === NINJA) {
        const [b0, b1] = enemies;
        if (b0?.alive() && b1?.alive()) {
          queue.ticks++;
          const n = [b0, b1].filter((e) => Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z) < 2.5).length;
          if (n === 2) queue.both++;
          else if (n === 1) queue.one++;
        }
      }
      if (!snapped) {
        cam.snap(player.pos, input.cameraYaw);
        snapped = true;
      }
      cam.yaw = input.cameraYaw;
      if (pitchUp) {
        // (a player on a stair looks up the flight: the camera pitched at the nearest living enemy's chest, a little low)
        let tgt: Vec3 | null = null;
        let bd2 = Infinity;
        for (const e of enemies) {
          if (!e.alive()) continue;
          const d2 = (e.pos.x - player.pos.x) ** 2 + (e.pos.z - player.pos.z) ** 2;
          if (d2 < bd2) {
            bd2 = d2;
            tgt = e.pos;
          }
        }
        if (tgt) {
          const dy = tgt.y + 1.0 - (player.pos.y + 1.5);
          cam.pitch = Math.max(cam.minPitch, Math.min(cam.maxPitch, Math.atan2(dy, Math.sqrt(bd2)) - 0.1));
        }
      }
      cam.follow(player.pos, FIXED_DT, phys);
      const d = Math.hypot(cam.position.x - cam.target.x, cam.position.y - cam.target.y, cam.position.z - cam.target.z);
      c.ticks++;
      c.sum += d;
      c.min = Math.min(c.min, d);
      if (d < 1.5) c.under++;
      // the nearest living enemy within 6 m: off screen (outside the frustum's angles) or behind the camera
      let best: Vec3 | null = null;
      let bd = 6;
      for (const e of enemies) {
        if (!e.alive()) continue;
        const h = Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z);
        if (h < bd) {
          bd = h;
          best = e.pos;
        }
      }
      if (best) {
        c.near++;
        const f = cam.forward();
        const v = { x: best.x - cam.position.x, y: best.y + 1.0 - cam.position.y, z: best.z - cam.position.z };
        const along = v.x * f.x + v.y * f.y + v.z * f.z;
        const rgt = { x: -f.z, z: f.x };
        const side = (v.x * rgt.x + v.z * rgt.z) / Math.hypot(rgt.x, rgt.z);
        const up = v.y - f.y * along;
        if (along <= 0.05 || Math.abs(Math.atan2(side, along)) > HALF_H || Math.abs(Math.atan2(up, along)) > HALF_V) c.off++;
      }
      // STALLED: alive, > 3 m from him, moving < 0.2 m/s for ≥ 1 s
      for (const e of enemies) {
        const p0 = lastPos.get(e.id);
        lastPos.set(e.id, { ...e.pos });
        if (!e.alive() || !p0) continue;
        const sp = Math.hypot(e.pos.x - p0.x, e.pos.z - p0.z) / FIXED_DT;
        const far = Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z) > 3;
        const t = far && sp < 0.2 ? (slowFor.get(e.id) ?? 0) + FIXED_DT : 0;
        slowFor.set(e.id, t);
        if (t >= 1 - 1e-9) stalled += t - FIXED_DT < 1 - 1e-9 ? t : FIXED_DT; // (the first second counted once it is reached)
      }
    },
  } as Parameters<typeof fight>[0]);
  for (const q of phantoms) white.phaseOuts += q.perchOuts;
  over.himBack = over.him && lastPlayerY > -1;
  for (const e of lastEnemies) if (overIds.has(e.id)) {
    if ((e as unknown as { isDead?: () => boolean }).isDead?.() ?? !e.alive()) over.themDead++;
    else if (e.pos.y > -1) over.themBack++;
  }
  return { r, stalledS: stalled, cam: c, arrows, queue, over, white };
}

const med = (a: number[]) => {
  if (!a.length) return NaN;
  const s = [...a].sort((x, y) => x - y);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const pct = (n: number, d: number) => (d ? `${((100 * n) / d).toFixed(0)}%` : '-');

describe('close quarters (fixture study)', () => {
  it('a corridor 3 m wide builds, the fight runs and the camera is measured (smoke, 1 fight)', { timeout: 300_000 }, () => {
    const x = run(corridor(3), OPPS[0], 1, null, 7);
    expect(x.cam.ticks).toBeGreaterThan(0);
    expect(x.r.won || x.r.died || x.r.clear < 0).toBe(true);
  });

  it.runIf(ENV.MEASURE === '1' && (ENV.CQ_PART ?? 'fights') === 'fights')('THE FIGHT ROWS', { timeout: 6 * 3_600_000 }, () => {
    const seeds = Number(ENV.CQ_SEEDS ?? 20);
    const only = ENV.CQ_SPACES ? new Set(ENV.CQ_SPACES.split('|')) : null;
    const onlyOpp = ENV.CQ_OPPS ? new Set(ENV.CQ_OPPS.split('|')) : null;
    const pipCols = (ENV.CQ_PIPS ?? '7,5').split(',').map(Number);
    const opps = [...OPPS, WHITE, HEAVY_THROWER, HEAVY_BLADE];
    for (const opp of opps) {
      if (onlyOpp && !onlyOpp.has(opp.name)) continue;
      for (const sp of SPACES) {
        if (only && !only.has(sp.name)) continue;
        if (opp === WHITE && !WHITE_SPACES.has(sp.name)) continue;
        const cols: string[] = [];
        let extra = '';
        for (const pips of pipCols) {
          const runs: Run[] = [];
          for (let s = 1; s <= seeds; s++) runs.push(run(sp, opp, s, null, pips));
          const deaths = runs.filter((x) => x.r.died).length;
          const wins = runs.filter((x) => x.r.won).length;
          const pipsLost = med(runs.map((x) => x.r.pipsLost));
          const clear = med(runs.filter((x) => x.r.won).map((x) => x.r.clear));
          cols.push(`${pips} pips: wins ${String(wins).padStart(2)}/${seeds} deaths ${String(deaths).padStart(2)} pips lost ${pipsLost.toFixed(1)} clear ${Number.isNaN(clear) ? '   -' : clear.toFixed(1)} s`);
          if (pips === pipCols[0]) {
            const stalled = runs.filter((x) => x.stalledS >= 3).length;
            const ticks = runs.reduce((a, x) => a + x.cam.ticks, 0);
            const under = runs.reduce((a, x) => a + x.cam.under, 0);
            const off = runs.reduce((a, x) => a + x.cam.off, 0);
            const near = runs.reduce((a, x) => a + x.cam.near, 0);
            extra = `stalled ≥ 3 s in ${stalled} | cam < 1.5 m ${pct(under, ticks)}, off-screen ${pct(off, near)}`;
            const ar = runs.reduce((a, x) => ({ l: a.l + x.arrows.loosed, h: a.h + x.arrows.onHim, f: a.f + x.arrows.onAllies }), { l: 0, h: 0, f: 0 });
            if (ar.l) extra += ` | arrows ${ar.l}: on him ${ar.h}, on its own ${ar.f}`;
            const q = runs.reduce((a, x) => ({ b: a.b + x.queue.both, o: a.o + x.queue.one, t: a.t + x.queue.ticks }), { b: 0, o: 0, t: 0 });
            if (q.t) extra += ` | both blades on him ${pct(q.b, q.t)}, one ${pct(q.o, q.t)}`;
            if (sp.name.includes('drop')) {
              const outc = (x: Run) => (x.r.won ? 'won' : x.r.died ? 'died' : 'timed out');
              const him = runs.map((x, i) => (x.over.him ? `seed ${i + 1}: ${outc(x)}, ${x.over.himBack ? 'back up' : 'still below'}` : '')).filter(Boolean);
              const them = runs.reduce((a, x) => ({ n: a.n + x.over.them, b: a.b + x.over.themBack, d: a.d + x.over.themDead }), { n: 0, b: 0, d: 0 });
              extra += ` | over the rail: him ${him.length}/${seeds} [${him.join('; ')}], them ${them.n} (back up ${them.b}, killed ${them.d}, still below alive ${them.n - them.b - them.d})`;
            }
            if (opp === WHITE) {
              const ok = runs.flatMap((x) => x.white.okPoints);
              extra += ` | arrivals ${runs.reduce((a, x) => a + x.white.arrivals, 0)}, cancelled ${runs.reduce((a, x) => a + x.white.cancels, 0)}, phase-outs ${runs.reduce((a, x) => a + x.white.phaseOuts, 0)}, valid points per search median ${med(ok).toFixed(0)} (searches ${ok.length}, with 0 valid ${ok.filter((n) => n === 0).length})`;
            }
          }
        }
        console.log(`CQ | ${opp.name.padEnd(26)} | ${sp.name.padEnd(26)} | ${cols.join(' || ')} | ${extra}`);
      }
    }
  });

  it.runIf(ENV.MEASURE === '1' && ENV.CQ_PART === 'camera')('THE CAMERA ROWS (ceilings)', { timeout: 6 * 3_600_000 }, () => {
    const seeds = Number(ENV.CQ_SEEDS ?? 5);
    const only = ENV.CQ_SPACES ? new Set(ENV.CQ_SPACES.split('|')) : null;
    for (const sp of SPACES) {
      if (only && !only.has(sp.name)) continue;
      for (const ceil of [3, 4, 5, 7, null] as (number | null)[]) {
        const runs: Run[] = [];
        for (let s = 1; s <= seeds; s++) runs.push(run(sp, OPPS[0], s, ceil));
        const ticks = runs.reduce((a, x) => a + x.cam.ticks, 0);
        const camD = runs.reduce((a, x) => a + x.cam.sum, 0) / Math.max(1, ticks);
        const under = runs.reduce((a, x) => a + x.cam.under, 0);
        const off = runs.reduce((a, x) => a + x.cam.off, 0);
        const near = runs.reduce((a, x) => a + x.cam.near, 0);
        const deaths = runs.filter((x) => x.r.died).length;
        console.log(`CQCAM | ${sp.name.padEnd(22)} | ceiling ${ceil === null ? 'none' : `${ceil} m`} | cam ${camD.toFixed(2)} m (min ${Math.min(...runs.map((x) => x.cam.min)).toFixed(2)}, < 1.5 m ${pct(under, ticks)}) | nearest ≤ 6 m off-screen ${pct(off, near)} | deaths ${deaths}/${seeds}`);
      }
    }
  });
});
