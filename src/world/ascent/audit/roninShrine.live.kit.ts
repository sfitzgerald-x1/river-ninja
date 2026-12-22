// PROBE KIT (arena audit, fact-finding): the Hollow Ronin's fight LIVE on the journey as the game runs it — the whole level,
// every spawn, activation on, the swinging GateController with the camera check, the real player, the game's own camera rig
// (ThirdPersonCamera following him, its yaw / position / forward fed back as the input's, as core/input.ts samples it).
// The player starts at the debug start 'A3-entry' (just INSIDE the gate, z 490.45) and WALKS (analog stick input only), walks to the cell during the fight and stands.
import type { HitInfo, InputState, Level } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { ThirdPersonCamera } from '../../../core/camera';
import { GateController } from '../../../core/gates';
import { emptyInput } from '../../../core/input';
import { Sim } from '../../../core/sim';
import { applyDebugStart, resolveDebugStart } from '../../../game/debugStart';
import { createArcher } from '../../../mechanics/archer';
import { createBandit, createBanditKing } from '../../../mechanics/bandit';
import { createShogun } from '../../../mechanics/boss';
import { createCombatKit } from '../../../mechanics/combat';
import { createDragonEmpress } from '../../../mechanics/empress';
import { createNinja } from '../../../mechanics/enemies';
import { createHeavy } from '../../../mechanics/heavy';
import { createPhantom } from '../../../mechanics/phantom';
import { createPlayer } from '../../../mechanics/player';
import { createHollowRonin } from '../../../mechanics/ronin';
import { byClass, spawnEnemies, type EnemyFactory } from '../../../mechanics/shared/enemy';
import { placeOnGround } from '../../../mechanics/shared/kinematics';
import { buildJourney } from '../journey';
type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** The pips a player who killed everything has at the Ronin (tuning.ts PLAYER.hearts: start 4, +1 at 10, 25 kills; 49 there). */
export const HEARTS = 6;
export type Look = 'centre' | 'ronin' | 'back' | 'crouch';
export interface Cfg { phase: 1 | 2 | 3; escorts: 'alive' | 'dead'; look: Look; seconds?: number }
export interface Cell { x: number; z: number }

export function liveLevel(seed: number): Level {
  const level = buildJourney(seed);
  const probe = new Sim(level).physics;
  applyDebugStart(level, resolveDebugStart(new URLSearchParams('at=A3-entry'), level, probe as never)!);
  return level;
}

function world(level: Level) {
  const sim = new Sim(level, { activation: true });
  const kit = createCombatKit();
  const cam = new ThirdPersonCamera();
  const seg = { from: cam.target, to: { x: 0, y: 0, z: 0 } };
  const gates = new GateController(sim, { swing: true, camera: () => { seg.from = cam.target; cam.idealEye(seg.to); return seg; } });
  const player = createPlayer({ spawn: level.spawns.player, yaw: level.spawns.playerYaw, combat: kit.combat, autoRespawn: false, maxHp: HEARTS }) as B;
  sim.add(player);
  player.bindEvents?.(sim.events);
  const ninja = byClass({ blade: createNinja, archer: createArcher, heavy: createHeavy, phantom: createPhantom, bandit: createBandit });
  const bosses: Record<string, EnemyFactory> = { hollowRonin: createHollowRonin, banditKing: createBanditKing, dragonEmpress: createDragonEmpress };
  const shogun: EnemyFactory = (s, l, d) => ((s.boss && bosses[s.boss]) || createShogun)(s, l, d);
  spawnEnemies(level, { ninja, shogun }, { shuriken: kit.shuriken }, (a) => sim.add(a));
  cam.snap(player.pos, level.spawns.playerYaw);
  const ronin = sim.actors.find((a) => (a as B).bossInfo?.()?.boss === 'hollowRonin') as B;
  const phantoms = sim.actors.filter((a) => a !== ronin && (a as B).groupId === ronin.groupId) as B[];
  return { sim, player, cam, gates, ronin, phantoms };
}

const yawTo = (a: Cell, b: Cell) => Math.atan2(b.x - a.x, b.z - a.z);
const dist = (a: Cell, b: Cell) => Math.hypot(a.x - b.x, a.z - b.z);
/** The way from the gate to the cell over the floor (clear of the low walls, the graves and the plinth). */
export function routeTo(c: Cell): Cell[] {
  if (c.z < 500) return [{ x: 41, z: 492 }, { x: 44.3, z: 493.9 }, { x: 55.5, z: 493.95 }, { x: 59.5, z: 494.4 }, c];
  if (c.x < 45) return [{ x: 41, z: 492 }, { x: 39.3, z: 494.5 }, { x: 39.3, z: 508 }, { x: 39.3, z: c.z }, c];
  return [{ x: 41, z: 492 }, { x: 44.3, z: 493.9 }, { x: 44.3, z: 499 }, { x: 46.8, z: 500.5 }, { x: 46.8, z: 509 }, { x: 51, z: 519.5 }, { x: 54.5, z: c.z }, c];
}

export function runCell(level: Level, cell: Cell, cfg: Cfg) {
  const w = world(level);
  const { sim, player, cam, gates, ronin, phantoms } = w;
  const f = level.forts.find((q) => q.id === 3)! as B;
  const court = { x: (f.courtyard.min.x + f.courtyard.max.x) / 2, z: (f.courtyard.min.z + f.courtyard.max.z) / 2 };
  let camMax = 0, camOrigin = 0, camActorBad = 0, disengaged = 0, engagedAt = -1, deaths = 0;
  sim.events.on('bossDisengaged', (e) => { if (e.fortId === 3) disengaged++; });
  sim.events.on('bossEngaged', (e) => { if (e.fortId === 3 && engagedAt < 0) engagedAt = sim.time; });
  sim.events.on('playerDied', () => { deaths++; });
  const step = (dir: Cell | null, mag: number, yaw: number, sneak = false, jump = false) => {
    const i: InputState = emptyInput();
    cam.yaw = yaw;
    i.cameraYaw = cam.yaw; i.cameraPitch = cam.pitch; i.cameraPos = { ...cam.position }; i.aimDir = cam.forward(); i.fovY = Math.PI / 3; i.aspect = 16 / 9;
    if (dir) {
      const s = Math.sin(yaw), c = Math.cos(yaw);
      i.move = { x: (-c * dir.x + s * dir.z) * mag, y: (s * dir.x + c * dir.z) * mag };
    }
    if (sneak) { i.down.sneak = true; i.held.sneak = 1; }
    if (jump) { i.pressed.jump = true; i.down.jump = true; }
    sim.step(i, FIXED_DT);
    gates.step();
    cam.follow(player.pos, FIXED_DT, sim.physics);
    camMax = Math.max(camMax, Math.hypot(cam.position.x - player.pos.x, cam.position.y - player.pos.y, cam.position.z - player.pos.z));
    if (Math.hypot(cam.position.x, cam.position.z) < 5) camOrigin++;
    const pc = player.camera?.();
    if (!pc || Math.hypot(pc.pos.x - player.pos.x, pc.pos.z - player.pos.z) > 13) camActorBad++;
  };
  const dirTo = (q: Cell) => { const d = dist(player.pos, q) || 1; return { x: (q.x - player.pos.x) / d, z: (q.z - player.pos.z) / d }; };
  const start = { ...player.pos };
  // ---- the walk in, during the fight (his hits land and are healed: the walk is what is asked, not the survival)
  const route = routeTo(cell);
  let jumps = 0, failedAt = '';
  for (const [k, q] of route.entries()) {
    const last = k === route.length - 1;
    let t = 0, best = Infinity, stall = 0;
    while (dist(player.pos, q) > (last ? 0.25 : 0.6)) {
      const d = dist(player.pos, q);
      if (d < best - 0.05) best = d, stall = 0; else stall++;
      const jump = stall > 0 && stall % 90 === 0;
      if (jump) jumps++, best = Infinity;
      step(dirTo(q), last ? Math.min(1, Math.max(0.25, d / 2)) : 1, yawTo(player.pos, q), false, jump);
      player.health.hp = player.health.max;
      if ((t += FIXED_DT) > 40) { failedAt = `leg ${k} to (${q.x}, ${q.z}) from (${player.pos.x.toFixed(2)}, ${player.pos.y.toFixed(2)}, ${player.pos.z.toFixed(2)})`; break; }
    }
    if (failedAt) break;
  }
  const arrivedAt = sim.time;
  const base = { cell, cfg, start, arrivedAt, engagedAt, jumps, failedAt };
  if (failedAt) return { ...base, ok: false as const };
  // ---- hold the cell: stand; knocked off it, walk back on the stick
  const yawNow = () => (cfg.look === 'ronin' ? yawTo(player.pos, ronin.pos) : cfg.look === 'back' ? yawTo(court, cell) : yawTo(cell, court));
  let healed = true;
  const hold = () => {
    const d = dist(player.pos, cell);
    if (d > 0.3) step(dirTo(cell), Math.min(1, Math.max(0.25, d / 2)), yawNow());
    else step(null, 0, yawNow(), cfg.look === 'crouch');
    if (healed) player.health.hp = player.health.max;
  };
  let waitSeal = 0;
  while (!gates.isClosed(3) && waitSeal < 15) { hold(); waitSeal += FIXED_DT; }
  const ctx = () => sim.context(emptyInput(), FIXED_DT);
  if (cfg.escorts === 'dead') for (const e of phantoms) if (e.alive()) e.die(ctx(), true);
  if (cfg.phase >= 2) {
    // (his real beat; it is refused only when he is not in phase 1 / not engaged)
    if (!ronin.debugBeat(ctx())) return { ...base, ok: false as const, failedAt: `beat refused (engaged ${ronin.bossInfo().engaged}, phase ${ronin.debug().phase})` };
    for (let g = 0; g < 600 && ronin.debug().state === 'beat'; g++) hold();
    if (cfg.phase === 3) ronin.debugSetPhase(ctx(), 3);
  }
  const hp0 = ronin.hp();
  const t0 = sim.time;
  const T = cfg.seconds ?? 30;
  type Ev = { t: number; who: string; kind: string; d: number; dmg?: number };
  const tells: Ev[] = [], hits: Ev[] = [];
  const who = (id: number) => (id === ronin.id ? 'ronin' : phantoms.some((p) => p.id === id) ? 'phantom' : (sim.actors.find((a) => a.id === id) as B)?.host === ronin ? 'wisp' : `other:${id}`);
  const off = [
    sim.events.on('enemyTelegraph', (e) => tells.push({ t: sim.time - t0, who: who(e.enemyId), kind: e.kind, d: dist(e.pos, player.pos) })),
    sim.events.on('groundTell', (e) => { if (e.kind === 'wispStrike') tells.push({ t: sim.time - t0, who: who(e.ownerId), kind: e.kind, d: dist(e.b!, player.pos) }); }),
    sim.events.on('hit', (e) => { if (e.targetId === player.id) hits.push({ t: sim.time - t0, who: who(e.attackerId), kind: e.kind as HitInfo['kind'], d: 0, dmg: e.damage }); }),
  ];
  let inCell = 0, onFloor = 0, n = 0, sealed = 0, warded = 0, unreachable = 0, maxOff = 0, yMin = Infinity, yMax = -Infinity, wispsMax = 0;
  const N = Math.round(T / FIXED_DT);
  for (; n < N; n++) {
    hold();
    const o = Math.max(Math.abs(player.pos.x - cell.x), Math.abs(player.pos.z - cell.z));
    maxOff = Math.max(maxOff, o);
    if (o <= 0.5) inCell++, (yMin = Math.min(yMin, player.pos.y)), (yMax = Math.max(yMax, player.pos.y));
    if (player.motor?.grounded) onFloor++;
    if (gates.isClosed(3)) sealed++;
    if (gates.isWarded(3)) warded++;
    if (ronin.debug().unreachable) unreachable++;
    wispsMax = Math.max(wispsMax, sim.actors.filter((a) => (a as B).host === ronin && a.alive()).length);
  }
  for (const u of off) (u as unknown as (() => void) | undefined)?.();
  // the longest stretch with no NEW telegraph and no hit from anyone (from t0 to T), and the same for the Ronin alone
  const gap = (evs: Ev[]) => { const m = [0, ...evs.map((e) => e.t), T].sort((a, b) => a - b); let g = 0; for (let i = 1; i < m.length; i++) g = Math.max(g, m[i] - m[i - 1]); return g; };
  let cum = 0, deadAt = -1;
  for (const h of hits) { cum += h.dmg ?? 0; if (cum >= HEARTS && deadAt < 0) deadAt = h.t; }
  const by = (evs: Ev[], q: string) => evs.filter((e) => e.who === q);
  return {
    ...base, ok: true as const, waitSeal, roninHp: hp0, roninPhase: ronin.debug().phase, t0,
    firstTell: tells[0] ?? null, firstHit: hits[0] ?? null, firstRoninTell: by(tells, 'ronin')[0]?.t ?? null, firstRoninHit: by(hits, 'ronin')[0]?.t ?? null,
    nTells: tells.length, nHits: hits.length, dmg: cum, deadAt, gapAll: gap([...tells, ...hits]), gapRonin: gap([...by(tells, 'ronin'), ...by(hits, 'ronin')]),
    byWho: Object.fromEntries(['ronin', 'phantom', 'wisp'].map((q) => [q, [by(tells, q).length, by(hits, q).length]])),
    others: [...tells, ...hits].filter((e) => e.who.startsWith('other')).length,
    inCell: inCell / N, grounded: onFloor / N, sealed: sealed / N, warded: warded / N, unreachable: unreachable / N, maxOff, yMin, yMax, wispsMax, disengaged, deaths, camMax, camOrigin, camActorBad,
    tells, hits,
  };
}

/** Can the real motor STAND in the cell with nothing around (no enemies): set down by `placeOnGround`, 2 s without input. */
export function standIn(level: Level, c: Cell, y: number) {
  const sim = new Sim(level);
  const p = createPlayer({ spawn: placeOnGround(sim.physics, { x: c.x, y: y + 0.01, z: c.z }, 0.35), yaw: 0 }) as B;
  sim.add(p);
  for (let i = 0; i < 120; i++) sim.step(emptyInput(), FIXED_DT);
  const g = sim.physics.groundHeight(p.pos.x, p.pos.z, p.pos.y + 0.1);
  return { grounded: !!p.motor.grounded, drift: dist(p.pos, c), y: p.pos.y, on: g.solid ? `${g.solid.id}:${g.solid.tag}` : 'ground' };
}
