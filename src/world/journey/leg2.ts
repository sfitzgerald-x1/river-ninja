// THE JOURNEY, LEG 2 — the structures on the terrain coder's leg 2 ground (`ascentJourneyDraft()`, LEG2_FEATURES):
// forest (the pond camp, the forest gate, the ford's stepping stones, the ambush stretch) → the hamlet (six houses, the
// barn, the mill on the brook, the well, the brook bridge, the shrine at its gate) → the washed-out cliff road (the
// placeholder gap) → the spur stair, its shrine and the court bridge. DRAFT for the lead's rulings (PLAN-leg2.md).
// Frame as everywhere: +Y up, −X is EAST.
import type { Level, Solid } from '../../core/contract';
import { box3, yawOf } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { TORII, toriiScale } from '../ascent/kit';
import { Parts } from './kit';
import { GAP_DEFAULT, type JourneyCtx, type LegStructures } from './types';

/** Leg 2's group-id base (proposed range 200–299) and the fixed places the plan names. */
export const LEG2 = {
  groupBase: 200,
  hamlet: { yard: { x0: 8, z0: 88, x1: 48, z1: 116 }, y: 23.5, square: { x0: 23, z0: 98, x1: 35, z1: 110 } },
  shrines: { hamlet: { name: 'Hamlet shrine', x: 12, z: 80.3, toward: [18, 86] as [number, number] }, spur: { name: 'Spur shrine', x: -23.5, z: 189.8, toward: [-21, 199] as [number, number] } },
  /** The cliff road's ground lips on the road line (measured on seeds 1–2: road height 24.4 to z 157.4, again from 174.0). */
  gap: { road: 24.4, south: { x: -29.95, z: 157.4 }, north: { x: -32.4, z: 174.0 } },
  /** The spur's axis-aligned leg (the terrain coder's next leg 2 commit). */
  spur: { x: -30.5, z0: 175, z1: 184, y0: 24.4, y1: 29.5, width: 3.6 },
  courtBridge: { x0: -22.6, x1: -18.6, z0: 196, z1: 214, top: 29.65 },
  brookBridge: { x0: 34.2, x1: 37.8, z0: 117.5, z1: 124.5, top: 23.62 },
  ford: { from: [-18, 31] as [number, number], to: [-10, 50] as [number, number], upstream: 3 },
  fights: { J1: [-6, 54], J2: [29, 104], J3: [-8, 144], F0: [-64, -52] } as Record<string, [number, number]>,
} as const;

export function journeyLeg2(ctx: JourneyCtx): LegStructures {
  const P = new Parts(ctx.terrain, 2, LEG2.groupBase);
  const gap = ctx.gap ?? GAP_DEFAULT;
  const phys = new PhysicsWorld({ terrain: ctx.terrain, solids: [], zones: [], rivers: [...ctx.ground.rivers] } as unknown as Level);
  const th = (x: number, z: number) => P.hf.height(x, z);

  // ------------------------------------------------------------------------------------------------ the forest
  // the forest gate: a torii over the road just past the pond crossing
  torii(P, -29.8, -11.5, yawOf({ x: 1, y: 0, z: 13.5 }), toriiScale(3.6));
  // the pond camp by the falls: a fisherman's hut (storehouse) at the pad's east edge, a fire, two blades resting
  P.house('pond-hut', 'storehouse', -69, -52, 6, 4.5, 3.6, '+x');
  P.decor('campfire', -63.5, -52, { scale: 1 });
  // the ford's stepping stones: 3 m upstream of the road, every 1.9 m while wet, one more on each bank
  {
    const [ax, az] = LEG2.ford.from;
    const [bx, bz] = LEG2.ford.to;
    const L = Math.hypot(bx - ax, bz - az);
    const ux = (bx - ax) / L;
    const uz = (bz - az) / L;
    // upstream = left of the road's direction here (the river runs south)
    const ox = -uz * LEG2.ford.upstream;
    const oz = ux * LEG2.ford.upstream;
    const spots: { x: number; z: number; w: ReturnType<PhysicsWorld['waterAt']> }[] = [];
    for (let s = 0; s <= L; s += 1.9) spots.push({ x: ax + ux * s + ox, z: az + uz * s + oz, w: phys.waterAt(ax + ux * s + ox, az + uz * s + oz) });
    const wet = spots.map((p) => !!p.w);
    const first = wet.indexOf(true);
    const last = wet.lastIndexOf(true);
    if (first >= 0) {
      const surf = Math.max(...spots.filter((p) => p.w).map((p) => p.w!.surfaceY));
      for (let k = Math.max(0, first - 1); k <= Math.min(spots.length - 1, last + 1); k++) {
        const p = spots[k];
        const r = 0.6;
        const g = P.range(p.x - r, p.z - r, p.x + r, p.z + r);
        P.solid(box3(p.x - r, g.min - 0.4, p.z - r, p.x + r, Math.max(surf + 0.25, g.max + 0.15), p.z + r), 'rock', { tag: 'stepping-stone', shape: 'cylinder', key: `ford-stone-${k}` });
      }
    }
  }
  // the ambush stretch past the ford: the fight ground cleared of trunks, two tall-grass hides 3.5 m off the road
  fightGround(P, 'J1');
  const road2 = { a: [-10, 50] as const, b: [-5, 55] as const };
  const hide = (s: number, side: 1 | -1) => {
    const L = Math.hypot(road2.b[0] - road2.a[0], road2.b[1] - road2.a[1]);
    const ux = (road2.b[0] - road2.a[0]) / L;
    const uz = (road2.b[1] - road2.a[1]) / L;
    return { x: road2.a[0] + ux * s + side * uz * 3.5, z: road2.a[1] + uz * s - side * ux * 3.5 };
  };
  const h1 = hide(2, 1);
  const h2 = hide(4, -1);
  for (const h of [h1, h2]) {
    const g = P.range(h.x - 1.5, h.z - 1.5, h.x + 1.5, h.z + 1.5);
    P.out.zones.push({ kind: 'grass', box: box3(h.x - 1.5, g.min - 0.05, h.z - 1.5, h.x + 1.5, g.max + 1.2, h.z + 1.5), tag: 'ambush-grass' });
  }
  P.out.squads.push({
    key: 'J1',
    members: [
      { kind: 'ninja', class: 'blade', pos: feet(th, -6.5, 55.5), yaw: yawOf({ x: -14 + 6.5, y: 0, z: 42 - 55.5 }) },
      { kind: 'ninja', class: 'blade', pos: feet(th, h1.x, h1.z), yaw: yawOf({ x: -9 - h1.x, y: 0, z: 51 - h1.z }), ambush: { at: feet(th, -9, 51), radius: 5 } },
      { kind: 'ninja', class: 'blade', pos: feet(th, h2.x, h2.z), yaw: yawOf({ x: -9 - h2.x, y: 0, z: 51 - h2.z }), ambush: { at: feet(th, -9, 51), radius: 5 } },
    ],
  });
  P.out.squads.push({
    key: 'F0',
    members: [
      { kind: 'ninja', class: 'blade', pos: feet(th, -62.3, -50.8), yaw: yawOf({ x: -1.2, y: 0, z: -1.2 }), rest: 'sit' },
      { kind: 'ninja', class: 'blade', pos: feet(th, -62.3, -53.2), yaw: yawOf({ x: -1.2, y: 0, z: 1.2 }), rest: 'sit' },
    ],
  });
  P.out.checks.fights.push({ key: 'F0', x: LEG2.fights.F0[0], z: LEG2.fights.F0[1] });

  // ------------------------------------------------------------------------------------------------ the hamlet
  const Y = LEG2.hamlet.yard;
  // the yard is packed earth: no undergrowth on it (the paddies' rice is the terrain coder's, east of x 8)
  P.clear(Y.x0, Y.z0 - 2, Y.x1, Y.z1 + 2, { trees: true, undergrowth: true, zones: false });
  const H1 = P.house('H1 teahouse', 'teahouse', 14, 94, 8, 6, 3.7, '+x');
  P.house('H2 farmhouse', 'farm-thatch', 17, 104, 7.5, 6, 3.65, '+x');
  P.house('H3 farmhouse', 'farm-tile', 22.5, 112.5, 8.5, 6, 3.8, '+x');
  P.house('H4 lodging', 'lodging', 39, 93, 10, 7, 5.6, '-x');
  const barn = P.house('H5 barn', 'storehouse', 43, 107, 11, 6, 4.2, '-x');
  P.house('H6 bell tower', 'bell-tower', 28.5, 91, 4.5, 4.5, 7, '-z');
  const mill = P.house('M mill', 'farm-thatch', 12.5, 115, 7.5, 6, 3.65, '-z');
  // the wheel in the brook's 1.8 m drop (x 9.5 → 8, z 121), axle along x, its paddles in the lower pool (21.4)
  P.solid(box3(8.57, 21.4 - 0.49, 119.6, 9.43, 21.4 - 0.49 + 3.8, 123.4), 'wood', { tag: 'waterwheel', group: mill.group, key: 'mill-wheel' });
  P.solid(box3(32.65, LEG2.hamlet.y - 0.3, 107.65, 34.35, LEG2.hamlet.y + 2.55, 109.35), 'stone', { tag: 'well', key: 'well' });
  const fence = (x0: number, z0: number, x1: number, z1: number, h: number) => {
    const g = P.range(x0, z0, x1, z1);
    P.solid(box3(x0, g.min - 0.13, z0, x1, g.max + h, z1), 'wood', { tag: 'village-fence' });
  };
  fence(8.2, 100, 8.37, 107, 1.12); // above the paddies' top terrace
  fence(26, 117.5, 32, 117.67, 1.0); // along the brook bank
  fence(47.8, 90, 47.97, 100, 1.12); // the yard's west edge
  // the brook bridge on the lane
  const BB = LEG2.brookBridge;
  P.deck('brook-bridge', (BB.x0 + BB.x1) / 2, BB.z0, (BB.x0 + BB.x1) / 2, BB.z1, BB.x1 - BB.x0, BB.top);
  P.out.paths.push({ id: 'brook-bridge', points: [{ x: 36, y: BB.top, z: BB.z0 }, { x: 36, y: BB.top, z: BB.z1 }], width: 3.6, surface: 'boards', main: true });
  // lamps, laundry, the barn-side fire
  for (const [x, z] of [[18.6, 91], [33.9, 96], [33.6, 117]] as [number, number][]) P.decor('lantern', x, z, { y: th(x, z) + 2.68, scale: 1.1, tag: 'village-lamp' });
  P.decor('fence', 13, 99.2, { yaw: 0.2, tag: 'laundry' });
  P.decor('fence', 17.6, 110.4, { yaw: Math.PI / 2, tag: 'laundry' });
  P.decor('campfire', 36.5, 102.5, { scale: 0.9 });
  // the hamlet shrine at the top of the second flight, by the lane
  shrine(P, th, LEG2.shrines.hamlet);
  // the hamlet's squad: a patrol round the square's north half, a guard at the brook bridge, one resting by the fire, an
  // archer on the barn's ridge watching the lane's entry and the paddies' top terrace
  const ridge = P.ridge(barn);
  fightGround(P, 'J2');
  P.out.squads.push({
    key: 'J2',
    members: [
      { kind: 'ninja', class: 'blade', pos: feet(th, 28, 106), yaw: Math.PI / 2, patrol: [feet(th, 28, 106), feet(th, 37, 106), feet(th, 37, 113), feet(th, 28, 113)] },
      { kind: 'ninja', class: 'blade', pos: feet(th, 35, 116.2), yaw: Math.PI },
      { kind: 'ninja', class: 'blade', pos: feet(th, 37.8, 101.8), yaw: yawOf({ x: 36.5 - 37.8, y: 0, z: 102.5 - 101.8 }), rest: 'sit' },
      { kind: 'ninja', class: 'archer', pos: { x: ridge.x, y: ridge.y, z: ridge.z }, yaw: yawOf({ x: 26 - ridge.x, y: 0, z: 99 - ridge.z }), watch: [feet(th, 26, 99), feet(th, 4, 104)] },
    ],
  });
  void H1;

  // ------------------------------------------------------------------------------------------- the road north
  fightGround(P, 'J3');
  P.out.squads.push({
    key: 'J3',
    members: [
      { kind: 'ninja', class: 'heavy', pos: feet(th, -8, 144.5), yaw: Math.PI / 2 },
      { kind: 'ninja', class: 'blade', pos: feet(th, -11, 146.5), yaw: Math.PI / 2 },
    ],
  });
  for (const [x, z] of [[2, 139.6], [-14, 148.6]] as [number, number][]) P.decor('stoneLantern', x, z, { scale: 1 });

  // ----------------------------------------------------------------------------------- the washed-out cliff road
  {
    const G = LEG2.gap;
    const ground = Math.hypot(G.north.x - G.south.x, G.north.z - G.south.z);
    const over = Math.max(0, (ground - gap.length) / 2);
    const stub = 5;
    const top = G.road + 0.03;
    // each stub: 2.8 m across, 5 m along z, its outer end `over` past the lip
    const s = P.solid(box3(G.south.x - 1.4, top - 0.47, G.south.z + over - stub, G.south.x + 1.4, top, G.south.z + over), 'wood', { tag: 'broken-bridge', key: 'gap-stub-south' });
    const n = P.solid(box3(G.north.x - 1.4, top - 0.47, G.north.z - over, G.north.x + 1.4, top, G.north.z - over + stub), 'wood', { tag: 'broken-bridge', key: 'gap-stub-north' });
    // posts under the stubs' outer ends (World Art's study: a 'porch' post under each broken end)
    for (const [b, zEnd] of [[s.box, s.box.max.z - 0.3], [n.box, n.box.min.z + 0.3]] as [Solid['box'], number][]) {
      const g = P.range(b.min.x, zEnd - 0.3, b.max.x, zEnd + 0.3);
      if (b.min.y - g.min > 0.3) P.solid(box3(b.min.x, g.min - 0.3, zEnd - 0.3, b.max.x, b.min.y, zEnd + 0.3), 'wood', { tag: 'porch', key: 'gap-post' });
    }
    // flags strung across the gap at the stubs' ends (the line's marker)
    P.decor('routeMarker', (G.south.x + G.north.x) / 2, (s.box.max.z + n.box.min.z) / 2, { y: top + 2.2, yaw: 0, tag: 'flags' });
    if (gap.face) {
      // the placeholder runnable face along the gap's east side: straight, 1.4 m thick, 2 m lead-in and run-out
      const z0 = s.box.max.z - 2;
      const z1 = n.box.min.z + 2;
      const g = P.range(-37.3, z0, -35.9, z1);
      P.solid(box3(-37.3, g.min - 0.6, z0, -35.9, G.road + 3.9, z1), 'rock', { tag: 'run-rock', key: 'gap-face' });
      P.decor('routeMarker', -35.85, (z0 + z1) / 2, { y: G.road + 0.6, yaw: Math.PI / 2, tag: 'banner' });
    }
  }

  // ---------------------------------------------------------------------------------- the spur and the approach
  {
    const S = LEG2.spur;
    torii(P, S.x, S.z0 - 1.5, 0, toriiScale(S.width));
    const steps = Math.ceil((S.y1 - S.y0) / 0.18);
    const hw = S.width / 2 + 1;
    for (let i = 0; i < steps; i++) {
      const z0 = S.z0 + ((S.z1 - S.z0) * i) / steps;
      const z1 = S.z0 + ((S.z1 - S.z0) * (i + 1)) / steps;
      const top = S.y0 + ((S.y1 - S.y0) * (i + 1)) / steps;
      const g = P.range(S.x - hw, z0, S.x + hw, z1);
      P.solid(box3(S.x - hw, Math.min(g.min, top) - 0.6, z0, S.x + hw, Math.round(top * 1000) / 1000, z1), 'stone', { tag: 'temple-step', key: `spur-step-${i}` });
    }
    P.clear(S.x - hw - 1, S.z0 - 3, S.x + hw + 1, S.z1 + 1);
    P.out.paths.push({ id: 'spur-stair', points: [{ x: S.x, y: S.y0, z: S.z0 }, { x: S.x, y: S.y1, z: S.z1 }], width: S.width, surface: 'stairs', main: true });
  }
  shrine(P, th, LEG2.shrines.spur);
  {
    const C = LEG2.courtBridge;
    P.deck('court-bridge', (C.x0 + C.x1) / 2, C.z0, (C.x0 + C.x1) / 2, C.z1, C.x1 - C.x0, C.top);
    P.out.paths.push({ id: 'court-bridge', points: [{ x: (C.x0 + C.x1) / 2, y: C.top, z: C.z0 }, { x: (C.x0 + C.x1) / 2, y: C.top, z: C.z1 }], width: 3.6, surface: 'boards', main: true });
  }

  // ------------------------------------------------------------------------------- checkpoints and debug starts
  for (const [x, z, name] of [[-29.5, -10, 'forest gate'], [-18.5, 30.5, 'ford'], [-27.5, 153, 'cliff road']] as [number, number, string][]) P.out.checkpoints.push({ pos: feet(th, x, z), name });
  for (const [id, name, x, z, yaw] of [
    ['leg2-forest', 'Leg 2: the forest gate', -29.5, -10, 0.07],
    ['leg2-ford', 'Leg 2: the ford', -18.5, 30, 0.4],
    ['leg2-hamlet', 'Leg 2: the hamlet gate', 12.5, 78.5, 0.56],
    ['leg2-cliff', 'Leg 2: the cliff road', -27.5, 153, -0.46],
    ['leg2-spur', 'Leg 2: the spur top', -30.5, 186, 0.6],
  ] as [string, string, number, number, number][])
    P.out.sections.push({ id, name, pos: feet(th, x, z), yaw, skip: 1 });
  return P.out;
}

const feet = (th: (x: number, z: number) => number, x: number, z: number) => ({ x, y: Math.round(th(x, z) * 1000) / 1000, z });

/** A torii over the road (decor + two round post colliders), as the world coder's `torii()` without its global list. */
function torii(P: Parts, x: number, z: number, yaw: number, scale: number): void {
  P.decor('torii', x, z, { yaw, scale });
  const cx = Math.cos(yaw);
  const cz = -Math.sin(yaw);
  for (const s of [-1, 1]) {
    const px = x + cx * s * TORII.postX * scale;
    const pz = z + cz * s * TORII.postX * scale;
    const r = (TORII.postD * scale) / 2;
    const g = P.range(px - r, pz - r, px + r, pz + r);
    P.solid(box3(px - r, g.min - 0.6, pz - r, px + r, g.max + TORII.postH * scale, pz + r), 'wood', { tag: 'torii-post', shape: 'cylinder' });
  }
  P.clear(x - 4 * scale, z - 2, x + 4 * scale, z + 2, { trees: true, undergrowth: false, zones: false });
}

/** A resume shrine: the checkpoint by the road and its stone lantern a metre off. */
function shrine(P: Parts, th: (x: number, z: number) => number, s: { name: string; x: number; z: number; toward: [number, number] }): void {
  const yaw = yawOf({ x: s.toward[0] - s.x, y: 0, z: s.toward[1] - s.z });
  P.out.checkpoints.push({ pos: feet(th, s.x, s.z), shrine: true, name: s.name, yaw: Math.round(yaw * 1000) / 1000 });
  // the lantern 1.2 m to the shrine's left (away from the road's centre)
  const lx = s.x + Math.cos(yaw) * 1.2;
  const lz = s.z - Math.sin(yaw) * 1.2;
  P.decor('stoneLantern', lx, lz, { yaw, tag: 'resume-shrine' });
  P.out.checks.shrines.push({ name: s.name, x: s.x, z: s.z });
  P.clear(s.x - 3, s.z - 3, s.x + 3, s.z + 3, { trees: true, undergrowth: true, zones: true });
}

/** A fight ground: 12 × 12 m cleared of trunks and recorded for the validator. */
function fightGround(P: Parts, key: string): void {
  const [x, z] = LEG2.fights[key];
  P.clear(x - 6, z - 6, x + 6, z + 6, { trees: true, undergrowth: false, zones: false });
  P.out.checks.fights.push({ key, x, z });
}
