// THE WALLED VILLAGE's FIGHTS (summerTown.ts; the Mechanics Lead's list, 2026-12-22): nine who count for the second gate, in three
// fights that never join. The rice camp just inside the main gate (three bandits by a fire, an archer on a low stand the player
// can climb); the village squad among the houses (leg 2's own 2005, 2007 and archer 2008, with 2010 at the brook bridge); and the
// berserker ALONE on the square before the second gate, behind two houses, so the village does not start with him by accident.
// Every id is explicit and new; 2002, 2003, 2006 and 2009 leave and stay unused.
import { box3, yawOf } from '../../core/math';
import type { Level } from '../../core/contract';
import { trunkBaseRadius, TRUNK_COLUMN_HEIGHT } from '../trunks';
import type { Parts } from './kit';
import { feet, fightGround } from './leg2';

export const TOWN_FIGHTS = {
  /** the first group of ours (`late` in leg4.ts counts up from it: the rice camp, then the berserker) */
  group: 205,
  /** on the brook's south bank, at the foot of the stone bridge (7 m further north than at first: the Mechanics Lead, 2026-12-22, so that the
   *  sorcerer on the bridge house's roof has its ground in reach). `archer` holds his place in the group until his class is on main */
  camp: { fire: [-19.6, 109.8], bandits: [{ id: 2020, at: [-18.3, 111.6], sit: true }, { id: 2021, at: [-18.3, 108], sit: true }, { id: 2022, at: [-22.8, 106.4], sit: false }], archer: { id: 2023, at: [-16, 103.6] }, stand: { half: 1.1, h: 2 } },
  /** THE SORCERER's PLACE (the user: "Put a sorceror on the roof closest to the path"): in the air over the bridge house's south slope */
  /** (`yaw`: 28° off south toward the bridge: both its ends and the camp lie within his 50° either way, the lane behind him does not;
   *  `ground`: the point on the camp his fighting ground is measured from) */
  sorcerer: { at: [-13.75, 130], over: 0.5, yaw: -2.653, ground: [-14, 107], takesThePlaceOf: 2023 },
  /** taken out for good; and 2010, who joins the village squad (group 202) by the brook bridge */
  out: [2002, 2003, 2006, 2009],
  bridgeGuard: { id: 2010, at: [34.3, 111.6], group: 202 },
  /** an ink cache beside the lane between the squad's fight and the berserker (the Mechanics Lead, 2026-12-22) */
  cache: { id: 2002, at: [23.4, 138.9] },
  /** the berserker's square, 12 × 12 m; a rush from his post ends on the houses or on a tree (that stuns him) */
  duel: { id: 2024, at: [-8, 144.2], faces: [6.2, 141.4], trees: [[-0.6, 140.2], [-8.5, 152.8]] },
  /** THREE HOUSES (the user, 2026-12-22, of the walled plots that stood here: "dont make these stone gardens, just remove them and replace with
   *  houses"), in the hamlet's own kit. The first faces the stone bridge, the second stands by the lane behind it: together they hide the
   *  berserker from the lane and the rice camp; the third keeps the village squad and the berserker out of each other's sight. [name, tag, x, z, along its door face, deep, walls, door] */
  houses: [
{ name: 'bridge house', tag: 'farm-tile', x: -13.75, z: 131.9, w: 9.5, d: 4.4, h: 2.7, door: '-z' },
    { name: 'lane house', tag: 'farm-thatch', x: -16.4, z: 140, w: 7, d: 4.4, h: 2.7, door: '-x' },
    { name: 'field house', tag: 'farm-thatch', x: 8, z: 131.4, w: 9, d: 5.4, h: 2.7, door: '+z' },
  ],
  floorTop: 24.45,
  /** the resume shrine, moved in place (its id and its place in the order stay): the Hamlet shrine to the trail before the bridge, beside its
   *  middle, more than 20 m from each of the bridge guard's three (the Mechanics Lead). None inside */
  shrines: { outside: { was: 'Hamlet shrine', name: 'River shrine', at: [-57.4, 99.3], toward: [-62.4, 107] } },
  /** the cliff road's plain checkpoint, for a fall at the leap, just past the second gate. No shrine (the captain, 2026-12-22) */
  leap: { was: 'cliff road', at: [-28.5, 153], toward: [-31, 159.5] },
} as const;

/** THE ALARM AT THE POND CAMP (the user, 2026-12-23: "make sure they are alerted as soon as you enter through the first gate unless you are in
 *  stealth", then "instead it should be the last gate as you see the island tree"): the last of the three red gates on the pond stairs, at
 *  (-38, -65.5), the stairs' whole width and 2 m deep, higher than he jumps. It calls leg 2's two reds at their fire (`EnemySpawn.alarm`);
 *  they stand where they stood. Who comes from anywhere else sets off nothing (the captain) */
export const CAMP_ALARM = { reds: [2000, 2001], gate: [-38, -65.5], box: [-40.5, 18.5, -66.5, -35.5, 26, -64.5] } as const;

/** the groups of the three houses (590 and 591 are the ring's and its bridge's) */
export const HOUSE_GROUPS = [592, 593, 594] as const;

/** The camp, the houses and the trees, as parts of the village's late structure. */
export function townFights(P: Parts): void {
  const F = TOWN_FIGHTS;
  const th = (x: number, z: number) => P.hf.height(x, z);
  const [fx, fz] = F.camp.fire;
  fightGround(P, 'rice camp', [fx - 1, fz]);
  P.decor('campfire', fx, fz, { scale: 0.9 });
  const [ax, az] = F.camp.archer.at;
  const s = F.camp.stand;
  const g = P.range(ax - s.half, az - s.half, ax + s.half, az + s.half);
  P.solid(box3(ax - s.half, g.min - 0.4, az - s.half, ax + s.half, g.max + s.h, az + s.half), 'wood', { tag: 'lookout-deck', key: 'rice-camp-stand' });
  P.out.squads.push({
    key: 'rice camp',
    members: [
      ...F.camp.bandits.map((b) => ({ id: b.id, kind: 'ninja' as const, class: 'bandit' as const, pos: feet(th, b.at[0], b.at[1]), yaw: b.sit ? yawOf({ x: fx - b.at[0], y: 0, z: fz - b.at[1] }) : 0, ...(b.sit ? { rest: 'sit' as const } : {}) })),
      { id: F.camp.archer.id, kind: 'ninja' as const, class: 'archer' as const, pos: { x: ax, y: g.max + s.h, z: az }, yaw: yawOf({ x: fx - ax, y: 0, z: fz - az }) },
    ],
  });

  // the berserker, alone on his square, his face to the road the player comes by (from the squad's end of the lane); and the houses that hide him
  const [dx, dz] = F.duel.at;
  fightGround(P, 'berserker', [dx, dz]);
  P.out.pickups = [...(P.out.pickups ?? []), { id: F.cache.id, pos: feet(th, F.cache.at[0], F.cache.at[1]) }];
  P.out.squads.push({ key: 'berserker', members: [{ id: F.duel.id, kind: 'ninja' as const, class: 'berserker' as const, pos: feet(th, dx, dz), yaw: yawOf({ x: F.duel.faces[0] - dx, y: 0, z: F.duel.faces[1] - dz }) }] });
  // (their roofs shed him: a place to stand up there would be a step over the second gate's wall. The courses are steps in the model of a
  // sloping roof; from wherever he comes down on one it is at most 0.83 m to that course's own edge, and so on down to the eaves)
  for (const q of F.houses) {
    const b = P.house(q.name, q.tag, q.x, q.z, q.w, q.d, q.h, q.door);
    for (const r of P.out.solids) {
      if (r.group !== b.group) continue;
      if (r.tag === 'village-roof') r.slideTop = true;
      // (8.2 m under the river side's wall and more: no floor by the gates over `floorTop`)
      if (r.tag === 'porch') r.box.max.y = Math.min(r.box.max.y, F.floorTop);
    }
  }
  for (const [k, [x, z]] of F.duel.trees.entries()) {
    const seed = 6011 + k * 41;
    const r = trunkBaseRadius('maple', 1.35, seed)!;
    const y = th(x, z);
    P.decor('maple', x, z, { y, scale: 1.35, seed, yaw: 1.1 + k, tag: 'summer' });
    P.solid(box3(x - r, y - 0.6, z - r, x + r, y + TRUNK_COLUMN_HEIGHT, z + r), 'wood', { tag: 'trunk', shape: 'cylinder', key: `duel-tree-${k}` });
  }
  for (const q of [...Object.values(F.shrines), F.leap]) P.clear(q.at[0] - 4, q.at[1] - 4, q.at[0] + 4, q.at[1] + 4, { trees: true, undergrowth: true, zones: true });
}

/** On the finished level, in the village's last step (`townRoad`): who leaves, who moves, the shrine with its lantern, and the leap's checkpoint. */
export function townRoster(level: Level, height: (x: number, z: number) => number): void {
  const F = TOWN_FIGHTS;
  level.spawns.enemies = level.spawns.enemies.filter((e) => !(F.out as readonly number[]).includes(e.id));
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  const on = (x: number, z: number) => ({ x, y: r3(height(x, z)), z });
  level.spawns.enemies = level.spawns.enemies.map((e) => (e.id === F.bridgeGuard.id ? { ...e, groupId: F.bridgeGuard.group, pos: on(F.bridgeGuard.at[0], F.bridgeGuard.at[1]), yaw: Math.PI } : e));
  const [ax0, ay0, az0, ax1, ay1, az1] = CAMP_ALARM.box;
  level.spawns.enemies = level.spawns.enemies.map((e) => ((CAMP_ALARM.reds as readonly number[]).includes(e.id) ? { ...e, alarm: { gates: [box3(ax0, ay0, az0, ax1, ay1, az1)] } } : e));
  const leap = level.checkpoints.find((q) => q.name === F.leap.was);
  if (!leap) throw new Error(`no checkpoint '${F.leap.was}' to move`);
  const [lx, lz] = F.leap.at;
  Object.assign(leap, { pos: on(lx, lz), yaw: r3(yawOf({ x: F.leap.toward[0] - lx, y: 0, z: F.leap.toward[1] - lz })) });
  for (const s of Object.values(F.shrines)) {
    const c = level.checkpoints.find((q) => q.name === s.was);
    if (!c) throw new Error(`no checkpoint '${s.was}' to move`);
    const [x, z] = s.at;
    const yaw = r3(yawOf({ x: s.toward[0] - x, y: 0, z: s.toward[1] - z }));
    const old = c.pos;
    const stood = level.decor.find((d) => d.kind === 'stoneLantern' && d.tag === 'resume-shrine' && Math.hypot(d.pos.x - old.x, d.pos.z - old.z) < 4);
    if (!stood) throw new Error(`no lantern by '${s.was}' to move`);
    Object.assign(c, { pos: on(x, z), yaw, name: s.name });
    delete (c as { activateZones?: unknown }).activateZones;
    Object.assign(stood, { pos: on(x + 1.2, z), yaw });
  }
}
