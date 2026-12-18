// Route acceptance for the river valley: walk a declared route sampling the real support surface, headroom, water and
// each declared feature; check the declared shafts and checkpoints; flood-fill the walkable terrain (rim test).
import type { Level } from '../core/contract';
import { box3, boxContainsXZ, boxesOverlap } from '../core/math';
import { bodyBox, PhysicsWorld } from '../core/physics';
import { BODY, ENVELOPE, TREE } from './metrics';
import { footprintGrade } from './terrain';
import { CHECKPOINT_ROUTE_RADIUS, EXPLORE_ROUTE, GALLERY_ROUTE, MAIN_ROUTE, polyDist, STEALTH_ROUTE, routeLine, SHAFTS, type GapMove, type RouteMove, type RoutePoint } from './riverValley';

const STEP = 0.5;
const MAX_RISE: Record<RouteMove, number> = { hop: 1.2, walk: ENVELOPE.autoStep, bridge: ENVELOPE.autoStep, slide: ENVELOPE.autoStep, gap: ENVELOPE.autoStep, vault: ENVELOPE.vault, jumpUp: ENVELOPE.ledgeGrabStep, climb: Infinity };
const GAP_MAX: Record<GapMove, number> = { run: ENVELOPE.safeRunGap, sprint: ENVELOPE.safeSprintGap, wallRun: ENVELOPE.safeWallRunGap, sprintDouble: ENVELOPE.safeDoubleGap };
const f1 = (v: number) => v.toFixed(1);
/** A HOP (stone to stone): at most this far (x/z, run jump) and this much up or down, onto a standable top. */
const HOP_LEN = 4;
const HOP_RISE = 1.2;
/** A running jump over a gap may land up to this much higher than it took off (jump apex 2.2 m). */
const GAP_LAND_RISE = 1;

/** Walk one route; returns problems (empty = the envelope covers every leg). */
export function checkRoute(level: Level, route: RoutePoint[], label: string, phys = new PhysicsWorld(level)): string[] {
  const out: string[] = [];
  const t = phys.terrain;
  let prev = phys.groundHeight(route[0].x, route[0].z, t.height(route[0].x, route[0].z) + 0.5).y;
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1];
    const b = route[i];
    const move = b.move ?? 'walk';
    const leg = `${label} leg ${i} (${f1(a.x)}, ${f1(a.z)}) → (${f1(b.x)}, ${f1(b.z)}) [${move}${b.note ? `: ${b.note}` : ''}]`;
    if (move === 'hop') {
      // one jump from the current top onto the next: short, level within HOP_RISE, a dry standable landing
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const g = phys.groundHeight(b.x, b.z, prev + HOP_RISE + 0.01);
      const w = phys.waterAt(b.x, b.z);
      const head = phys.querySolids(box3(b.x - 0.3, g.y + 0.05, b.z - 0.3, b.x + 0.3, g.y + ENVELOPE.standClearance, b.z + 0.3));
      if (len > HOP_LEN) out.push(`${leg}: a ${len.toFixed(2)} m hop (≤ ${HOP_LEN})`);
      else if (Math.abs(g.y - prev) > HOP_RISE) out.push(`${leg}: lands ${(g.y - prev).toFixed(2)} m off the take-off height (≤ ${HOP_RISE})`);
      else if (w && w.surfaceY - g.y > 0.3) out.push(`${leg}: lands in ${(w.surfaceY - g.y).toFixed(2)} m of water`);
      else if (head.length) out.push(`${leg}: no headroom on the landing (solid ${head[0].id})`);
      prev = g.y;
      continue;
    }
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / STEP));
    const startY = prev;
    let bigRises = 0;
    let bridged = 0;
    let gapLen = 0;
    let inGap = false;
    let gapDone = false;
    let fail: string | null = null;
    for (let k = 1; k <= n && !fail; k++) {
      const x = a.x + ((b.x - a.x) * k) / n;
      const z = a.z + ((b.z - a.z) * k) / n;
      const fromY = move === 'gap' ? startY + GAP_LAND_RISE + 0.01 : prev + MAX_RISE[move] + 0.01;
      const g = phys.groundHeight(x, z, fromY);
      const rise = g.y - prev;
      const at = `(${f1(x)}, ${f1(z)})`;
      if (g.solid?.tag === 'roof') fail = `walks on a roof (solid ${g.solid.id}) at ${at}`;
      else if (move === 'gap') {
        const pit = g.y < startY - 1.5;
        if (pit) {
          if (gapDone) fail = `a second pit at ${at}`;
          inGap = true;
          gapLen += Math.hypot(b.x - a.x, b.z - a.z) / n;
        } else if (inGap) {
          inGap = false;
          gapDone = true;
          if (g.y - startY < -ENVELOPE.autoStep || g.y - startY > GAP_LAND_RISE) fail = `lands ${(g.y - startY).toFixed(2)} m off the take-off height at ${at}`;
          else if (g.y - startY > ENVELOPE.autoStep && g.solid?.climbable && !b.lipClimb) fail = `lands on a climbable lip ${(g.y - startY).toFixed(2)} m above the take-off at ${at}: plan a jump-climb onto it (lipClimb)`;
        }
      } else if (rise > ENVELOPE.autoStep + 0.01) {
        bigRises++;
        if (move === 'walk' || move === 'bridge' || move === 'slide') fail = `needs a ${rise.toFixed(2)} m step at ${at} (walk ≤ ${ENVELOPE.autoStep})`;
        else if (move === 'climb' && rise > ENVELOPE.wallRunUpStep && !g.solid?.climbable && !phys.querySolids(box3(x - 0.35, prev + 0.5, z - 0.35, x + 0.35, g.y - 0.5, z + 0.35)).some((o) => o.climbable)) fail = `${rise.toFixed(2)} m face at ${at} is not climbable (solid ${g.solid?.id ?? 'terrain'})`;
        else if (move === 'climb' && bigRises === 1) fail = climbStartProblem(phys, a, b, x, z, prev, k, n);
      }
      const onSolid = g.solid !== null || phys.querySolids(box3(x - 0.05, g.y - 0.05, z - 0.05, x + 0.05, g.y + 0.01, z + 0.05)).some((s) => s.box.max.y >= g.y - 0.05);
      if (!fail && move !== 'gap' && !onSolid) {
        // footprint-wide grade (the core blocks sustained walking up > ≈ 50°): ≤ 35° + 0.5 with margin
        const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        const gr = footprintGrade(t, x, z, (b.x - a.x) / len, (b.z - a.z) / len);
        if (gr > ENVELOPE.walkSlopeDeg + 0.5) fail = `crosses a ${gr.toFixed(0)}° grade at ${at} (walk ≤ ${ENVELOPE.walkSlopeDeg}°)`;
      }
      if (!fail) {
        const need = move === 'slide' ? ENVELOPE.slideClearance : ENVELOPE.standClearance;
        const col = phys.querySolids(box3(x - 0.01, g.y + 0.05, z - 0.01, x + 0.01, g.y + need, z + 0.01));
        if (col.length) fail = `headroom under solid ${col[0].id}${col[0].tag ? ` (${col[0].tag})` : ''} is ${(col[0].box.min.y - g.y).toFixed(2)} m at ${at} (needs ${need})`;
      }
      if (!fail) {
        const w = phys.waterAt(x, z);
        if (move === 'bridge' && w) {
          if (g.solid?.tag === 'bridge') bridged++;
          else fail = `over water without a bridge deck at ${at}`;
        } else if (w && w.surfaceY - g.y > 0.8) fail = `wades ${(w.surfaceY - g.y).toFixed(2)} m deep water at ${at}`;
      }
      prev = g.y;
    }
    if (!fail && move === 'bridge' && bridged === 0) fail = 'declares a bridge but crosses no water on a deck';
    if (!fail && (move === 'vault' || move === 'jumpUp' || move === 'climb') && bigRises === 0) fail = `declares ${move} but meets no obstacle`;
    if (!fail && move === 'gap') {
      const kind = b.gap ?? 'run';
      if (!gapDone) fail = 'declares a gap but crosses no pit (or never lands)';
      else if (gapLen > GAP_MAX[kind] + 1e-6) fail = `pit ${gapLen.toFixed(1)} m is longer than a ${kind} gap (≤ ${GAP_MAX[kind]})`;
    }
    if (fail) out.push(`${leg}: ${fail}`);
  }
  return out;
}

/**
 * A climb starts from the AIR: the player jumps at the face and holds toward it. So the first face of a 'climb' leg needs
 * TAKEOFF m of level standing room in front of it (ground within the auto step of the foot of the face) and jump
 * headroom (standing height + the jump apex) over that run-up.
 */
const TAKEOFF = 1.2;
const JUMP_HEADROOM = 1.7 + 2.2;
function climbStartProblem(phys: PhysicsWorld, a: { x: number; z: number }, b: { x: number; z: number }, fx: number, fz: number, footY: number, k: number, n: number): string | null {
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  const ux = (b.x - a.x) / len;
  const uz = (b.z - a.z) / len;
  const before = ((k - 1) / n) * len;
  if (before < TAKEOFF - 1e-6) return `the climb face at (${f1(fx)}, ${f1(fz)}) leaves only ${before.toFixed(2)} m to jump from (needs ${TAKEOFF})`;
  const face = { x: fx - ux * (len / n), z: fz - uz * (len / n) };
  // probes: a body (half-width 0.3) standing 0.4 … 1.6 m back from the face
  for (let d = 0.4; d <= TAKEOFF + 0.4 + 1e-6; d += 0.2) {
    const x = face.x - ux * d;
    const z = face.z - uz * d;
    const g = phys.groundHeight(x, z, footY + ENVELOPE.autoStep + 0.01);
    if (Math.abs(g.y - footY) > ENVELOPE.autoStep) return `no level run-up to jump onto the climb face: ground ${(g.y - footY).toFixed(2)} m off at (${f1(x)}, ${f1(z)})`;
    const col = phys.querySolids(box3(x - 0.3, g.y + 0.05, z - 0.3, x + 0.3, g.y + JUMP_HEADROOM, z + 0.3));
    if (col.length) return `no jump headroom in front of the climb face: solid ${col[0].id}${col[0].tag ? ` (${col[0].tag})` : ''} at (${f1(x)}, ${f1(z)})`;
  }
  return null;
}

/** Main route + gallery + shafts + checkpoints near the route + the route ends in a fort courtyard. */
export function checkMainRoute(level: Level): string[] {
  const phys = new PhysicsWorld(level);
  const out = [
    ...checkRoute(level, MAIN_ROUTE, 'main route', phys),
    ...checkRoute(level, STEALTH_ROUTE, 'stealth route', phys),
    ...checkRoute(level, EXPLORE_ROUTE, 'explore route', phys),
    ...checkRoute(level, GALLERY_ROUTE, 'gallery', phys),
  ];
  // wall-jump shafts: inner width between the flanking faces, 3 m above the floor
  for (const s of SHAFTS) {
    const x = s.x;
    const zc = (s.z0 + s.z1) / 2;
    const y = phys.terrain.height(x, zc) + 3;
    const north = phys.raycast({ x, y, z: zc }, { x, y, z: zc + 10 });
    const south = phys.raycast({ x, y, z: zc }, { x, y, z: zc - 10 });
    if (!north || !south) {
      out.push(`shaft at z ${s.z0}…${s.z1}: missing a wall`);
      continue;
    }
    const w = north.point.z - south.point.z;
    if (w < ENVELOPE.shaftMinWidth || w > ENVELOPE.shaftMaxWidth) out.push(`shaft at z ${s.z0}…${s.z1}: inner width ${w.toFixed(2)} m (needs ${ENVELOPE.shaftMinWidth}…${ENVELOPE.shaftMaxWidth})`);
    const wallTop = Math.min(north.solid?.box.max.y ?? -Infinity, south.solid?.box.max.y ?? -Infinity);
    if (wallTop - (y - 3) < 6) out.push(`shaft at z ${s.z0}…${s.z1}: walls only ${(wallTop - y + 3).toFixed(1)} m tall`);
  }
  const lines = [MAIN_ROUTE, STEALTH_ROUTE, EXPLORE_ROUTE].map(routeLine);
  // no tree trunk crowds a route corridor (bamboo canes keep their path's half-width: they line the grove path)
  for (const s of level.solids)
    if (s.tag === 'trunk') {
      const hw = (s.box.max.x - s.box.min.x) / 2;
      const clear = s.material === 'bamboo' ? 0.9 : TREE.laneClear;
      const d = Math.min(...lines.map((l) => polyDist(l, (s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2))) - hw;
      if (d < clear - 1e-6) out.push(`trunk ${s.id}: ${d.toFixed(2)} m from a route line (≥ ${clear})`);
    }
  for (const c of level.checkpoints) {
    const d = Math.min(polyDist(lines[0], c.pos.x, c.pos.z), polyDist(lines[2], c.pos.x, c.pos.z));
    if (d > CHECKPOINT_ROUTE_RADIUS) out.push(`checkpoint ${c.id}: ${d.toFixed(1)} m from the main / explore route (≤ ${CHECKPOINT_ROUTE_RADIUS})`);
  }
  for (const [r, name] of [
    [MAIN_ROUTE, 'main route'],
    [STEALTH_ROUTE, 'stealth route'],
  ] as const) {
    const end = r[r.length - 1];
    if (!level.forts.some((f) => boxContainsXZ(f.courtyard, end.x, end.z))) out.push(`${name}: does not end inside a fort courtyard`);
  }
  return out;
}

/**
 * Flood-fill the walkable terrain from the player start on the vertex grid: a vertex is walkable when its slope is ≤ 50°
 * (physics), a standing body there touches no hazard zone and no solid above step height; neighbours connect when the
 * slope between them is ≤ 50°. Returns the reached count and the closest approach to `level.bounds`.
 */
export function walkableReach(level: Level, starts: { x: number; z: number }[] = [level.spawns.player]): { reached: number; minEdgeDist: number; at: { x: number; z: number } } {
  const phys = new PhysicsWorld(level);
  const t = level.terrain;
  const B = level.bounds;
  const hazards = level.zones.filter((z) => z.kind === 'deepWater' || z.kind === 'killVolume');
  const maxRise = Math.tan((50 * Math.PI) / 180) * t.cellSize;
  const ok = new Int8Array(t.cols * t.rows); // 0 unknown, 1 ok, -1 blocked
  const passable = (c: number, r: number): boolean => {
    const i = r * t.cols + c;
    if (ok[i]) return ok[i] > 0;
    const x = t.originX + c * t.cellSize;
    const z = t.originZ + r * t.cellSize;
    let v = boxContainsXZ(B, x, z) && phys.terrain.slopeDeg(x, z) <= 50;
    if (v) {
      const h = phys.terrain.height(x, z);
      const body = bodyBox({ pos: { x, y: h, z }, radius: BODY.player.radius, height: BODY.player.height });
      if (hazards.some((zn) => boxesOverlap(zn.box, body))) v = false;
      else if (phys.querySolids(box3(body.min.x, h + ENVELOPE.autoStep, body.min.z, body.max.x, h + BODY.player.height, body.max.z)).length) v = false;
    }
    ok[i] = v ? 1 : -1;
    return v;
  };
  const seen = new Uint8Array(t.cols * t.rows);
  const stack: number[] = [];
  for (const sp of starts) {
    const i0 = Math.round((sp.z - t.originZ) / t.cellSize) * t.cols + Math.round((sp.x - t.originX) / t.cellSize);
    if (!seen[i0]) {
      seen[i0] = 1;
      stack.push(i0);
    }
  }
  let reached = 0;
  let minEdge = Infinity;
  let at = { x: starts[0].x, z: starts[0].z };
  while (stack.length) {
    const i = stack.pop()!;
    const c = i % t.cols;
    const r = (i - c) / t.cols;
    if (!passable(c, r)) continue;
    reached++;
    const x = t.originX + c * t.cellSize;
    const z = t.originZ + r * t.cellSize;
    const e = Math.min(x - B.min.x, B.max.x - x, z - B.min.z, B.max.z - z);
    if (e < minEdge) {
      minEdge = e;
      at = { x, z };
    }
    for (const [dc, dr] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const cc = c + dc;
      const rr = r + dr;
      if (cc < 0 || rr < 0 || cc >= t.cols || rr >= t.rows) continue;
      const j = rr * t.cols + cc;
      if (seen[j]) continue;
      if (Math.abs(t.heights[j] - t.heights[i]) > maxRise) continue;
      seen[j] = 1;
      stack.push(j);
    }
  }
  return { reached, minEdgeDist: minEdge, at };
}
