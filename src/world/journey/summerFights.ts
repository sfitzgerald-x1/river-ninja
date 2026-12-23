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

/** The summer wood's own switch (summerWood.ts says what it does; it stands here, in a file that imports neither the wood nor the road,
 *  because the village's last step asks it too) */
export const SUMMER_WOOD_ON = { on: false };

/** THE GATE KEEPERS (the user, 2026-12-23: "One of the camps on the right should have a lieutenant bandit, this combined with the blue knight
 *  are the 'gate keepers' for the village gate" and "just move the 9th shrine inside the village gate"). ONE SWITCH, `on`: the lieutenant, the
 *  knight, the deeper clearing of the find, the barred main gate, the shrine behind it and the ink cache. Off: the level as it was.
 *  Read it through `keepersOn`: nothing of it stands without the wood. It is `SUMMER_WOOD.keepers`. */
export const SUMMER_KEEPERS = {
  on: false as boolean,
  /** in the second wood camp, whom he leads (their group). 2041, the bandit whose place he takes, is RETIRED: never used again */
  lieutenant: { id: 2054, camp: 'wood camp 2', takesThePlaceOf: 2041, at: [-41.6, 50.4],
    /** HIS BORDER (`EnemySpawn.letGo`, his men the same): farther than `post` from his post and the player more than `gap` from him, and all three go
     *  home: the user wants the two keepers as two fights, and he came along to within 3 m of the knight (the Mechanics Lead, 2026-12-23) */
    // (the first camp's three have the same, the Mechanics Lead 2026-12-23: a player who kept them close brought them 130 m to the village's gate. Each of them
    // goes by his own distance, one by one)
    // (`gap` 6, was 8: a runner gets hardly 7 m ahead of him, so straight across the river he came to within 20 m of the knight in 7 of 20 passes on seed 1 and
    // 13 on seed 8; at 6 m in 0 and 2, and two are allowed. The fights are the same. Never 4: a man who waits for his turn stands 4.6 m off, and would walk home in the middle of a fight)
    letGo: { post: 20, gap: 6 } },
  /** THE BLUE KNIGHT across the find's trail, facing the fork, alone (group 217). `clear`: m round him with no trunk and no slow growth */
  knight: { id: 2055, at: [20, 64], faces: [5, 59], clear: 4 },
  /** THE SORCERER's PLACE at the back of the clearing. HE IS NOT BUILT: his class is not on this base. summerWood.ts says where his one line goes
   *  (group 218). `faces`: the clearing's mouth */
  sorcerer: { id: 2056, group: 218, at: [38.5, 68.5], faces: [38, 76] },
  /** a pile of felled logs on the clearing's west edge, between his post and the knight's ground [x0, z0, x1, z1, height at least]: as high as it takes that
   *  nobody within 14 m of the knight sees him, nor he them. From the clearing's mouth he is seen whole */
  pile: [35.7, 64.7, 36.5, 70.4, 2.6],
  /** the find's trail and its clearing, an oval of two circles [x, z, radius]. The trail swings north and enters from there: the clearing opens
   *  round a bend, and from the knight's ground no line runs along the trail to the sorcerer's post */
  find: [[5, 59], [16, 63], [25, 68], [31, 74.5], [38, 76], [46, 74]],
  oval: [[46, 73.5, 6.5], [40, 72.5, 5.5]],
  /** THE TRAIL ENDS IN THE WOOD (the user, 2026-12-23: "just add some trees around the shuriken location so it feels like a forrest path deadend"): maples in a
   *  horseshoe behind and beside the stone and the old pagoda, bushes and ferns under them, the trail its only opening; and the wood closes in along the last
   *  stretch. The oval above stays what is free of SLOW growth. `box` [x0, z0, x1, z1]: where they may stand. In m: `ring` from the find to a trunk, `trail` from
   *  the trail's middle to its bark, `sight` from every line on which the blade is seen from the trail, `wall` from the town's wall, `space` trunk to trunk */
  deadEnd: { box: [32, 63, 62, 80], ring: 3.1, trail: 1.6, sight: 0.55, pagoda: 1.5, wall: 5.5, space: 2.1, scale: [1.05, 1.35], slope: 45,
    under: { cell: 0.85, trail: 1.3, low: 1.9, find: 1.7, pagoda: 1, sight: 0.9, bush: [0.85, 1.3], fern: [0.8, 1.15] } },
  /** THE MAIN GATE, barred until both have fallen (`SUMMER_TOWN.gates.main`). `bar`: half its thickness; `court` [x0, z0, x1, z1]: both posts and
   *  the ways between them, at any height */
  gate: { bar: 0.25, court: [-70, -14, 56, 100] },
  /** THE SHRINE BEHIND THE BAR, instead of the River shrine: level ground, out of every villager's sight, 5 m and more from the wall and the water. `id`: new, fixed for good.
   *  `zone` [x0, z0, x1, z1]: across the road, wholly behind the bar; so that it saves on whichever side he runs past; the shrine stands 3.1 m off the road's middle */
  shrine: { id: 94, was: 'Hamlet shrine', name: 'Village gate shrine', at: [-32, 140.5], toward: [-25.4, 135.1], zone: [-34, 135.5, -30, 139.5] },
  /** THE RICE CAMP's ARCHER steps back 7.6 m south, still over her fire: from where she stood she saw whoever rests at the shrine (nowhere behind the
   *  gate was out of her sight). 44.5 m from every place within 3 m of it: out of her reach (the Mechanics Lead's 44 m) */
  archer: { id: 2023, at: [-15.5, 96] },
  /** THE THREE REDS before the gate (2046 to 2048) keep to their own bank (`EnemySpawn.guardBox` [x0, z0, x1, z1]): it ends at the foot of the gate's
   *  bridge, 22 m from the shrine, so that neither they nor their blades come within its 15 m (the Mechanics Lead, 2026-12-23). They have
   *  something to throw, so a box is allowed for them */
  reds: {
    camp: 'bridge guard', box: [-68.5, 118, -54, 130.4], // (its west edge 3.5 m off the rock: at -70 seven spots on a roof inside the gate, which sheds him, saw the edge)
    /** TIMBER STACKS along their bank, end to end (x from and to, the ends in z, height): from inside the gate he threw at them from 24 to 37 m, and
     *  they throw 18 m; what he does not see he cannot throw at (the Mechanics Lead, 2026-12-23). Their ground ends short of the line through the
     *  open gate, and these two stand clear of it and of the stacks. From the top of the bridge he looks over, within their 18 m. `h`: each its own,
     *  as timber is stacked; none lower than 2.6: enough on their level floor (22.5: ringGround.ts, `camp`). On the uncut hillside, which climbs from x -62 on, a man looked over them.
     *  THE NORTH END AND THE GROUND HANG TOGETHER: the northernmost line from inside through the gateway to the ground's far corner passes the stacks
     *  0.3 m inside their end. A larger ground, or shorter stacks, and he sees them again */
    stacks: { x: [-54.8, -54], z: [118, 123.7, 129.4, 135], h: [2.75, 3.1, 2.6] },
    // (2046 at the log south of the fire: on its far side he was seen from the bridge past the stacks' north end, 19 m off, and the reds throw 18:
    //  3 of 20 runs with one dead who had not thrown back, 2 are allowed)
    posts: { 2046: [-64.8, 125.8], 2047: [-62.7, 129.8], 2048: [-56, 129.6] } as Readonly<Record<number, readonly [number, number]>>,
  },
  /** AN INK CACHE where the two paths meet, in the open beside the road; `cache` is its own switch (measured with it and without) */
  cache: true as boolean,
  cacheAt: { id: 2057, at: [-55.4, 98.6], clear: 1.5 },
} as const;
/** are the keepers on? (asked at every build, never at load) */
export const keepersOn = (): boolean => SUMMER_WOOD_ON.on && SUMMER_KEEPERS.on;

export const TOWN_FIGHTS = {
  /** the first group of ours (`late` in leg4.ts counts up from it: the rice camp, then the berserker) */
  group: 205,
  /** on the brook's south bank, at the foot of the stone bridge (7 m further north than at first: the Mechanics Lead, 2026-12-22, so that the
   *  sorcerer on the bridge house's roof has its ground in reach). `archer` holds his place in the group until his class is on main */
  // `rules`: NO BORDER. The bandits' `letGo` with a distance they never reach (their camp to the maze's first is 103 m), for the two rules that hang on the field
  // today: the cap on throws from beyond their sight, and wading. They never let go of anyone. Never put a lieutenant into this group: his men
  // go home with him, however far that is. It comes out when both rules are every bandit's (the Mechanics Lead and the bandits' coder, 2026-12-23)
  camp: { rules: { post: 200, gap: 8 }, fire: [-19.6, 109.8], bandits: [{ id: 2020, at: [-18.3, 111.6], sit: true }, { id: 2021, at: [-18.3, 108], sit: true }, { id: 2022, at: [-22.8, 106.4], sit: false }], archer: { id: 2023, at: [-16, 103.6] }, stand: { half: 1.1, h: 2 } },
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
interface TownShrine { was: string; name: string; at: readonly [number, number]; toward: readonly [number, number]; id?: number; zone?: readonly [number, number, number, number] }
/** The village's resume shrine as this build has it: on the trail before the bridge, or behind the gate with a new id. */
export const townShrine = (): TownShrine => (keepersOn() ? SUMMER_KEEPERS.shrine : TOWN_FIGHTS.shrines.outside);

/** where the rice camp's archer stands in this build */
export const riceArcher = (): readonly [number, number] => (keepersOn() ? SUMMER_KEEPERS.archer.at : TOWN_FIGHTS.camp.archer.at);

export function townFights(P: Parts): void {
  const F = TOWN_FIGHTS;
  const th = (x: number, z: number) => P.hf.height(x, z);
  const [fx, fz] = F.camp.fire;
  fightGround(P, 'rice camp', [fx - 1, fz]);
  P.decor('campfire', fx, fz, { scale: 0.9, yaw: -Math.PI / 2, tag: 'camp-bandit' }); // (open toward the road, west of it)
  const [ax, az] = riceArcher();
  const s = F.camp.stand;
  const g = P.range(ax - s.half, az - s.half, ax + s.half, az + s.half);
  P.solid(box3(ax - s.half, g.min - 0.4, az - s.half, ax + s.half, g.max + s.h, az + s.half), 'wood', { tag: 'lookout-deck', key: 'rice-camp-stand' });
  P.out.squads.push({
    key: 'rice camp',
    members: [
      ...F.camp.bandits.map((b) => ({ id: b.id, kind: 'ninja' as const, class: 'bandit' as const, pos: feet(th, b.at[0], b.at[1]), yaw: b.sit ? yawOf({ x: fx - b.at[0], y: 0, z: fz - b.at[1] }) : 0, ...(b.sit ? { rest: 'sit' as const } : {}), letGo: { ...F.camp.rules } })),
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
  for (const q of [townShrine(), F.leap]) P.clear(q.at[0] - 4, q.at[1] - 4, q.at[0] + 4, q.at[1] + 4, { trees: true, undergrowth: true, zones: true });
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
  {
    const s = townShrine();
    const c = level.checkpoints.find((q) => q.name === s.was);
    if (!c) throw new Error(`no checkpoint '${s.was}' to move`);
    const [x, z] = s.at;
    const yaw = r3(yawOf({ x: s.toward[0] - x, y: 0, z: s.toward[1] - z }));
    const old = c.pos;
    const stood = level.decor.find((d) => d.kind === 'stoneLantern' && d.tag === 'resume-shrine' && Math.hypot(d.pos.x - old.x, d.pos.z - old.z) < 4);
    if (!stood) throw new Error(`no lantern by '${s.was}' to move`);
    Object.assign(c, { pos: on(x, z), yaw, name: s.name });
    delete (c as { activateZones?: unknown }).activateZones;
    if (s.zone) {
      const [x0, z0, x1, z1] = s.zone;
      const y = height((x0 + x1) / 2, (z0 + z1) / 2);
      c.activateZones = [box3(x0, r3(y - 0.5), z0, x1, r3(y + 3), z1)];
    }
    if (s.id !== undefined) {
      // (it lies in another compartment now, behind the bar: a run saved at the old one resumes at the shrine before it on the route)
      if (level.checkpoints.some((q) => q.id === s.id)) throw new Error(`shrine ${s.id}: the id is taken`);
      const before = level.checkpoints.slice(0, level.checkpoints.indexOf(c)).filter((q) => q.shrine).pop();
      if (!before) throw new Error(`no shrine before '${s.was}' for its old runs`);
      (level.retiredShrines ??= []).push({ id: c.id, to: before.id });
      c.id = s.id;
    }
    Object.assign(stood, { pos: on(x + 1.2, z), yaw });
  }
}
