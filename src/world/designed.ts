// The DESIGNED LEVEL's set pieces (criticalPath.ts data → geometry, spawns, zones): the sakura camp, the river watch,
// the shrine alley, the fork, the moat with its bridge and stepping stones, the gate arch, the barracks yard in Heron
// Gate's outer ward. The spawn grove itself is a bamboo grove (forest.ts) with the critical path carved through it.
import type { EnemySpawn, River } from '../core/contract';
import { box3 } from '../core/math';
import type { LevelBuilder } from './builder';
import { ALLEY, BARRACKS, CAMP, CRITICAL_PATH, DESCENT, FORK, GATE_ARCH, MOAT, SAKURA, STONES, type BeatSquad } from './criticalPath';
import { tree } from './forest';
import { crate, house, lowWall } from './structures';
import { rectXZ, type TerrainComposer } from './terrain';

/** The moat as a still River (centreline along x at MOAT.z, surface MOAT.surfaceDrop under the bench). */
export function moatRiver(groundY: number): River {
  const n = 8;
  const points: { x: number; y: number }[] = [];
  for (let i = 0; i <= n; i++) points.push({ x: MOAT.x0 + ((MOAT.x1 - MOAT.x0) * i) / n, y: MOAT.z });
  return { points, widths: points.map(() => MOAT.width), surfaceY: points.map(() => groundY - MOAT.surfaceDrop), flow: 0 };
}

/** Carve the moat into the bench (after the pads). */
export function carveMoat(tc: TerrainComposer, groundY: number): River {
  const r = moatRiver(groundY);
  tc.carveRiver(r, { depths: r.points.map(() => MOAT.depth), bankReach: 6 });
  return r;
}

/** Solid ids of the designed set pieces, by name (for tests / the POC). */
export const DESIGNED: Record<string, number[]> = {};
const note = (k: string, id: number) => (DESIGNED[k] ??= []).push(id);

/** The big sakura: blossom decor (tag 'sakura'), a thick round climbable trunk to the fork, the branch over the fire. */
function sakura(b: LevelBuilder): void {
  const [x, z] = CAMP.sakura;
  const y = b.th(x, z);
  const h = SAKURA.half;
  const t = b.grounded(rectXZ(x - h, z - h, x + h, z + h), y + SAKURA.fork, 'wood', { tag: 'trunk', climbable: true, shape: 'cylinder' });
  note('sakura', t.id);
  b.decorAt('blossom', x, z, { scale: SAKURA.scale, yaw: 0.6, y, tag: 'sakura' });
  // the big branch: from the trunk's north face along +z, its top at the fork (a 1 m beam to stand on, unsupported)
  const top = y + SAKURA.fork;
  const br = b.solid(box3(x - SAKURA.branchW / 2, top - 0.5, z + h, x + SAKURA.branchW / 2, top, z + h + SAKURA.branchLen), 'wood', { tag: 'branch' });
  note('branch', br.id);
}

/** Squads of the critical path: explicit classes, sitters, posts on structures (feet on the support under them). */
function placeSquad(b: LevelBuilder, q: BeatSquad): EnemySpawn[] {
  const out = b.squad(
    q.groupId,
    q.members.map((m) => ({ x: m.x, z: m.z, yaw: m.yaw, patrol: m.patrol })),
  );
  out.forEach((e, i) => {
    const m = q.members[i];
    e.class = m.cls;
    if (m.sit) e.rest = 'sit';
    if (m.watch) e.watch = m.watch.map(([wx, wz, h]) => ({ x: wx, y: Math.round((b.th(wx, wz) + h) * 1000) / 1000, z: wz }));
    if (m.cls === 'heavy') {
      // the heavy's body is 0.5 m in radius: its feet rest on the highest ground under that footprint
      e.pos = b.feet(m.x, m.z, 0.5);
      if (e.patrol) e.patrol = m.patrol!.map(([px, pz]) => b.feet(px, pz, 0.5));
    }
  });
  return out;
}

/** Every critical-path squad, in beat order (called after the rest of the valley's squads so their ids stay put). */
export function criticalSquads(b: LevelBuilder): EnemySpawn[] {
  return CRITICAL_PATH.flatMap((beat) => beat.squads.flatMap((q) => placeSquad(b, q)));
}

/** The set pieces along the path (solids, decor, zones) — before the trees, so the forest keeps out of them. */
export function criticalPieces(b: LevelBuilder): void {
  // --- beat 2: the sakura camp
  sakura(b);
  b.decorAt('campfire', CAMP.fire[0], CAMP.fire[1], { scale: 1 });
  for (const [dx, dz] of [
    [-2.6, 1.6],
    [2.8, 1.2],
  ])
    b.decorAt('rock', CAMP.fire[0] + dx, CAMP.fire[1] + dz, { scale: 0.4, yaw: dx });
  // grass from the thicket edge up to the sitters' backs
  b.grass(rectXZ(67.6, -164.5, 73.4, -159.2), 1.2, 'camp');
  // --- beat 3: the river watch — a rock outcrop and a timber watch platform (archer posts), boulder steps behind each
  const o = DESCENT.outcrop;
  note('outcrop', b.grounded(rectXZ(o.x0, o.z0, o.x1, o.z1), b.terrainRange(rectXZ(o.x0, o.z0, o.x1, o.z1)).max + o.top, 'rock', { tag: 'rock' }).id);
  const os = DESCENT.outcropStep;
  b.grounded(rectXZ(os.x0, os.z0, os.x1, os.z1), b.terrainRange(rectXZ(os.x0, os.z0, os.x1, os.z1)).max + os.top, 'rock', { tag: 'rock' });
  const p = DESCENT.platform;
  const pr = rectXZ(p.cx - p.half, p.cz - p.half, p.cx + p.half, p.cz + p.half);
  const deck = b.terrainRange(pr).max + p.top;
  for (const [px, pz] of [
    [pr.x0 + 0.25, pr.z0 + 0.25],
    [pr.x1 - 0.25, pr.z0 + 0.25],
    [pr.x0 + 0.25, pr.z1 - 0.25],
    [pr.x1 - 0.25, pr.z1 - 0.25],
  ])
    b.grounded(rectXZ(px - 0.2, pz - 0.2, px + 0.2, pz + 0.2), deck - 0.3, 'wood', { tag: 'pillar', shape: 'cylinder' });
  note('platform', b.solid(box3(pr.x0, deck - 0.3, pr.z0, pr.x1, deck, pr.z1), 'wood', { tag: 'platform' }).id);
  const ps = DESCENT.platformStep;
  b.grounded(rectXZ(ps.x0, ps.z0, ps.x1, ps.z1), b.terrainRange(rectXZ(ps.x0, ps.z0, ps.x1, ps.z1)).max + ps.top, 'rock', { tag: 'rock' });
  // cover along the bank: boulders and grass
  for (const [bx, bz] of [
    [24.5, -113],
    [33, -104],
    [24.8, -95],
  ])
    b.grounded(rectXZ(bx - 1, bz - 0.9, bx + 1, bz + 0.9), b.terrainRange(rectXZ(bx - 1, bz - 0.9, bx + 1, bz + 0.9)).max + 1.1, 'rock', { tag: 'rock' });
  b.grass(rectXZ(34, -126, 40, -112), 1.2, 'bank');
  b.grass(rectXZ(34.5, -100, 40.5, -88), 1.2, 'bank');
  // --- beat 4: the shrine alley — two plain 5 m walls 3 m apart (their tops are the high line), the ruined yard beyond
  const A = ALLEY;
  const ground = b.terrainRange(rectXZ(A.x0, A.zSouth - A.wallT, A.x1, A.zNorth + A.wallT)).max;
  for (const r of [rectXZ(A.x0, A.zSouth - A.wallT, A.x1, A.zSouth), rectXZ(A.x0, A.zNorth, A.x1, A.zNorth + A.wallT)]) note('alley', b.grounded(r, ground + A.wallH, 'plaster', { tag: 'shrine-wall' }).id);
  const Y = A.yard;
  // low garden walls round the yard (vault), open on the lane side and towards the ramp
  lowWall(b, rectXZ(Y.x0, Y.z0, Y.x1 - 3, Y.z0 + 0.6), 1.1);
  lowWall(b, rectXZ(Y.x0, Y.z1 - 0.6, Y.x1 - 3, Y.z1), 1.1);
  b.decorAt('torii', 70.5, -70, { yaw: Math.PI / 2, scale: 1 });
  b.decorAt('stoneLantern', 64, -75.5, {});
  b.decorAt('stoneLantern', 64, -64.5, {});
  for (const [mx, mz, s] of [
    [72.5, -76, 0.8],
    [72, -63.5, 0.75],
  ])
    tree(b, 'maple', mx, mz, s, mx);
  // --- beat 5: the fork marker
  b.decorAt('stoneLantern', FORK[0] + 2, FORK[1] + 1, {});
  b.decorAt('banner', FORK[0] + 2.3, FORK[1] - 1, { yaw: 0.4 });
  // --- beat 6: grass behind the road sentry, the moat bridge (3 m, open sides), the gate arch with its crate step
  b.grass(rectXZ(109.5, 31, 116.5, 36), 1.2, 'road');
  const bx = MOAT.bridgeX;
  const by = b.th(bx, MOAT.bridgeZ0 - 1);
  const deckY = by + 0.15;
  note('moat-bridge', b.solid(box3(bx - 1.5, deckY - 0.4, MOAT.bridgeZ0, bx + 1.5, deckY, MOAT.bridgeZ1), 'wood', { tag: 'bridge', group: 2004 }).id);
  for (const z of [MOAT.bridgeZ0 + 5, MOAT.bridgeZ0 + 10, MOAT.bridgeZ0 + 15])
    for (const x of [bx - 1.1, bx + 1.1]) b.grounded(rectXZ(x - 0.25, z - 0.25, x + 0.25, z + 0.25), deckY - 0.4, 'wood', { tag: 'pillar', shape: 'cylinder', group: 2004 });
  const G = GATE_ARCH;
  for (const x of [G.x0, G.x1]) b.grounded(rectXZ(x - 0.35, G.z - 0.35, x + 0.35, G.z + 0.35), G.top - 0.5, 'wood', { tag: 'pillar', shape: 'cylinder' });
  note('gate-arch', b.solid(box3(G.x0 - 0.9, G.top - 0.5, G.z - G.beamW / 2, G.x1 + 0.9, G.top, G.z + G.beamW / 2), 'wood', { tag: 'beam' }).id);
  const top1 = crate(b, G.crates[0], G.crates[1]);
  crate(b, G.crates[0] + 1.2, G.crates[1]);
  crate(b, G.crates[0], G.crates[1], 1.2, top1);
  // --- beat 7: the stepping stones (flat tops 0.35 m over the water), grass up to the south-west tower
  const water = b.th(MOAT.x0 + 10, MOAT.z - 30) - MOAT.surfaceDrop;
  for (const [sx, sz] of STONES) note('stones', b.grounded(rectXZ(sx - 0.65, sz - 0.65, sx + 0.65, sz + 0.65), water + 0.35, 'rock', { tag: 'rock' }).id);
  b.grass(rectXZ(139.5, 64, 145.5, 83.5), 1.2, 'moat');
  for (let i = 0; i < 7; i++) b.decorAt('reeds', 141.8 + (i % 2) * 5.5, 49.5 + i * 1.5, { scale: 1.1, yaw: i });
  // --- beat 7 / inside: the barracks in the outer ward (close quarters with the west wall), a stair to the east wall-walk
  const B = BARRACKS;
  house(b, { cx: (B.x0 + B.x1) / 2, cz: (B.z0 + B.z1) / 2, w: B.x1 - B.x0, d: B.z1 - B.z0, wallH: B.wallH, flush: ['+x', '-x', '+z', '-z'], group: 1200 });
}
