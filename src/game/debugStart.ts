// Debug starts: jump straight to any section of the level instead of playing it linearly (user: "Can you make it to
// where I can test the other sections without having to play linearly while debugging locally?"). Owned by the captain.
//
// URL:  ?at=<section id>          e.g. ?at=boss2 (outside the 2nd arena's gate), ?at=arena3 (inside the 3rd arena),
//                                 ?at=cp4 (checkpoint 4), ?at=start, or any authored Level.sections id
//       ?at=x,z  /  ?at=x,y,z     raw world coordinates (snapped to the ground; y is a hint for stacked floors)
//       &yaw=<degrees>            optional facing override
//       &skip=<n>                 skip the first n forts (boss + garrison) (default: bossN / arenaN skip the forts before them;
//                                 authored sections use their `skip`; checkpoints and raw coordinates skip nothing)
//       &autumn=1&wave=last       (with &skip=3) the temple garden's autumn with only its last wave still to come, out of the maple hall
// In-game: press ` (backquote) to open the section list (dev server, or any build with ?debug).
// A debug start skips the forts before the chosen section: each skipped fort's whole garrison (its boss, the boss's group
// and every enemy inside the fort) is not spawned and its exit seal opens. The run is marked as practice: the end screen
// offers no share link.
import type { Level } from '../core/contract';
import type { Vec3 } from '../core/math';
import { yawOf } from '../core/math';
import { onCap, type CapProbe } from '../mechanics/shared/kinematics';
import { RETURN_POSE } from '../mechanics/shared/tuning';

export interface DebugSection {
  id: string;
  name: string;
  pos: Vec3;
  yaw: number;
  /** Index into level.forts of the first fort still ahead of this section (bosses before it are skipped). */
  fortsBefore: number;
}

export interface GroundProbe {
  terrainHeight(x: number, z: number): number;
  groundHeight(x: number, z: number, fromY?: number): { y: number; solid?: { slideTop?: boolean } | null };
  /** (optional: PhysicsWorld has it) the FULL-FOOTPRINT check — one idle physics step of a standing body there must not
   *  stop on a slideTop cap (#470: a cap smaller than any sample spacing is still found) */
  moveAndCollide?(body: { pos: Vec3; vel: Vec3; radius: number; height: number }, dt: number, opts?: { wasGrounded?: boolean; stepHeight?: number; snapDown?: number }): unknown;
}

/** #470: is a standing body with its feet at `p` on a slideTop cap anywhere under its full footprint? The shared
 *  predicate (core's downward probe); false when the probe cannot step bodies. */
function capUnder(probe: GroundProbe, p: Vec3): boolean {
  if (!probe.moveAndCollide) return false;
  return onCap(probe as CapProbe, p, RETURN_POSE.radius, RETURN_POSE.height);
}

const center = (b: { min: Vec3; max: Vec3 }): Vec3 => ({ x: (b.min.x + b.max.x) / 2, y: (b.min.y + b.max.y) / 2, z: (b.min.z + b.max.z) / 2 });

/** Stand at (x, z): the highest walkable surface at most a little above `hintY` (so a hint at a lower floor never
 *  picks the roof above it), or the top surface near the terrain when there is no hint. A slideTop cap there is no
 *  footing (#470): the nearest point on rings 0.5–3 m round (x, z) whose surface is not a cap, never the terrain
 *  beneath the cap; null when there is none. */
export function groundAt(probe: GroundProbe, x: number, z: number, hintY?: number): Vec3 | null {
  const at = (px: number, pz: number): Vec3 | null => {
    const from = hintY !== undefined ? hintY + 0.6 : probe.terrainHeight(px, pz) + 2.5;
    const g = probe.groundHeight(px, pz, from);
    if (g.solid?.slideTop) return null;
    const y = Number.isFinite(g.y) ? g.y : probe.terrainHeight(px, pz);
    const p = { x: px, y: y + 0.05, z: pz };
    // (the full footprint, not the centre sample: a cap between samples is no footing either)
    if (capUnder(probe, p)) return null;
    return p;
  };
  const here = at(x, z);
  if (here) return here;
  for (let r = 0.5; r <= 3 + 1e-9; r += 0.5) {
    const n = Math.max(8, Math.round((2 * Math.PI * r) / 0.5));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const p = at(x + Math.cos(a) * r, z + Math.sin(a) * r);
      if (p) return p;
    }
  }
  return null;
}

/** Every jump target the level offers, in route order: start, authored sections, then per fort (outside the gate and
 *  inside the arena), then checkpoints. Positions are snapped to the ground with `probe`. */
export function debugSections(level: Level, probe: GroundProbe): DebugSection[] {
  const out: DebugSection[] = [];
  out.push({ id: 'start', name: 'Run start', pos: { ...level.spawns.player }, yaw: level.spawns.playerYaw, fortsBefore: 0 });
  for (const s of level.sections ?? []) {
    const pos = groundAt(probe, s.pos.x, s.pos.z, s.pos.y);
    if (pos) out.push({ id: s.id, name: s.name, pos, yaw: s.yaw, fortsBefore: clampSkip(level, s.skip ?? 0) });
  }
  level.forts.forEach((f, i) => {
    const court = center(f.courtyard);
    // A closed ("seal-only") fort has no gate and no entrances: its shut door is its first seal. It gets only `bossN`,
    // standing outside that door (where the chapter end triggers); no `arenaN`, which would drop the player inside an
    // empty, sealed court.
    const closed = !f.gate && !f.entrances[0];
    const doorBox = f.gate ?? f.entrances[0] ?? f.seal?.[0];
    const door = doorBox ? center(doorBox) : null;
    if (!door) return;
    let ox = door.x - court.x;
    let oz = door.z - court.z;
    const len = Math.hypot(ox, oz) || 1;
    ox /= len;
    oz /= len;
    const outside = groundAt(probe, door.x + ox * 8, door.z + oz * 8, door.y);
    const inside = groundAt(probe, door.x - ox * 6, door.z - oz * 6, f.courtyard.min.y);
    const facing = (p: Vec3) => yawOf({ x: court.x - p.x, y: 0, z: court.z - p.z });
    if (outside) out.push({ id: `boss${i + 1}`, name: `${f.name}: outside the gate`, pos: outside, yaw: facing(outside), fortsBefore: i });
    if (closed || !inside) return;
    out.push({ id: `arena${i + 1}`, name: `${f.name}: inside the arena`, pos: inside, yaw: facing(inside), fortsBefore: i });
  });
  for (const c of level.checkpoints) {
    const pos = groundAt(probe, c.pos.x, c.pos.z, c.pos.y);
    if (pos) out.push({ id: `cp${c.id}`, name: `Checkpoint ${c.id}`, pos, yaw: level.spawns.playerYaw, fortsBefore: 0 });
  }
  return out;
}

const clampSkip = (level: Level, n: number): number => Math.max(0, Math.min(level.forts.length, Math.floor(n)));

/** Parse `?at=` / `&yaw=`. Unknown ids return null (the game starts normally and logs the valid ids). */
export function resolveDebugStart(params: URLSearchParams, level: Level, probe: GroundProbe): DebugSection | null {
  const at = params.get('at');
  if (!at) return null;
  const parts = at.split(',');
  let sec: DebugSection | null = null;
  if (parts.length === 2 || parts.length === 3) {
    // raw coordinates: reject empty tokens and anything outside the level before touching physics
    const nums = parts.map((t) => (t.trim() === '' ? NaN : Number(t)));
    const [x, a, b] = nums;
    const z = nums.length === 2 ? a : b;
    const y = nums.length === 3 ? a : undefined;
    const bx = level.bounds;
    const inside = nums.every(Number.isFinite) && x >= bx.min.x && x <= bx.max.x && z >= bx.min.z && z <= bx.max.z && (y === undefined || (y >= bx.min.y && y <= bx.max.y));
    if (!inside) {
      console.warn(`[debug start] ?at=${at} is not a point inside the level bounds; starting normally`);
      return null;
    }
    const pos = groundAt(probe, x, z, y);
    if (!pos) {
      console.warn(`[debug start] ?at=${at} has no footing (a slideTop cap with none within 3 m); starting normally`);
      return null;
    }
    sec = { id: at, name: `(${at})`, pos, yaw: level.spawns.playerYaw, fortsBefore: 0 };
  } else {
    sec = debugSections(level, probe).find((s) => s.id === at) ?? null;
    if (!sec) {
      console.warn(`[debug start] unknown ?at=${at}; valid: ${debugSections(level, probe).map((s) => s.id).join(', ')}`);
      return null;
    }
  }
  const yaw = Number(params.get('yaw'));
  if (params.has('yaw') && Number.isFinite(yaw)) sec = { ...sec, yaw: (yaw * Math.PI) / 180 };
  const skip = Number(params.get('skip'));
  if (params.has('skip') && Number.isFinite(skip)) sec = { ...sec, fortsBefore: clampSkip(level, skip) };
  return sec;
}

/** Apply a debug start to the level BEFORE the player, enemies and the GateController are created (the controller
 *  snapshots seals into solids at construction): move the player spawn, drop the bosses of the forts behind it, and
 *  open those forts' exit seals (so you can also walk back). */
export function applyDebugStart(level: Level, sec: DebugSection): void {
  level.spawns.player = { ...sec.pos };
  level.spawns.playerYaw = sec.yaw;
  const skipped = level.forts.slice(0, sec.fortsBefore);
  level.spawns.enemies = level.spawns.enemies.filter((e) => !skipped.some((f) => inGarrison(level, f, e)));
  for (const f of skipped) f.seal = undefined;
}

/** A skipped fort loses its whole garrison, not only its boss (user: "skip the bosses … so I can test the whole level
 *  design"): the boss, every spawn sharing the boss's group (henchmen, escorts, phantoms) and every spawn standing
 *  inside the fort's bounds (post archers, gate guards). Enemies on the road outside the fort stay. */
function inGarrison(level: Level, f: Level['forts'][number], e: Level['spawns']['enemies'][number]): boolean {
  if (level.battles?.some((b) => b.groupId === e.groupId)) return false; // (a heart battle on his ground is not his: it could never be won without its members)
  if (e.id === f.bossSpawnId) return true;
  const boss = level.spawns.enemies.find((b) => b.id === f.bossSpawnId);
  if (boss && e.groupId === boss.groupId) return true;
  const b = f.bounds;
  return e.pos.x >= b.min.x && e.pos.x <= b.max.x && e.pos.z >= b.min.z && e.pos.z <= b.max.z && e.pos.y >= b.min.y - 1 && e.pos.y <= b.max.y + 1;
}

/** PRACTICE ONLY (`&autumn=1&wave=last`): of an act's waves only the last is left, as its opening and without the entrance's film, so that its sign shows as the fight begins; and the act's leader does not wait for a wave that never comes. */
export function onlyLastWave(level: Level, groupId: number, act: number): void {
  level.battles = level.battles?.map((b) => (b.groupId !== groupId ? b : { ...b, acts: b.acts?.map((a, i) => {
    if (i !== act - 1 || !a.tides) return a;
    const { of, from, or, entrance: _film, lastAlways: _always, ...rest } = a.tides, k = of.length - 1;
    return { ...a, leaderHold: undefined, tides: { ...rest, of: [of[k]], from: [from[k]], ...(or ? { or: [or[k]] } : {}), opening: 1 } };
  }) }));
}
