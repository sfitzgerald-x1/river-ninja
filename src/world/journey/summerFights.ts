// THE WALLED VILLAGE's FIGHTS (summerTown.ts; the Mechanics Lead's list, 2026-12-22): nine who count for the second gate, in three
// fights that never join. The rice camp just inside the main gate (three bandits by a fire, an archer on a low stand the player
// can climb); the village squad among the houses (leg 2's own 2005, 2007 and archer 2008, with 2010 at the brook bridge); and the
// berserker ALONE on the square before the second gate, behind a screen, so the village does not start with him by accident.
// Every id is explicit and new; 2002, 2003, 2006 and 2009 leave and stay unused.
import { box3, yawOf } from '../../core/math';
import type { Level } from '../../core/contract';
import { trunkBaseRadius, TRUNK_COLUMN_HEIGHT } from '../trunks';
import type { Parts } from './kit';
import { feet, fightGround } from './leg2';

export const TOWN_FIGHTS = {
  /** the first group of ours (`late` in leg4.ts counts up from it: the rice camp, then the berserker) */
  group: 205,
  camp: { fire: [-19.6, 102.8], bandits: [{ id: 2020, at: [-18.3, 104.6], sit: true }, { id: 2021, at: [-18.3, 101], sit: true }, { id: 2022, at: [-23.5, 108], sit: false }], archer: { id: 2023, at: [-16, 97] }, stand: { half: 1.1, h: 2 } },
  /** taken out for good; and 2010, who joins the village squad (group 202) by the brook bridge */
  out: [2002, 2003, 2006, 2009],
  bridgeGuard: { id: 2010, at: [34.3, 111.6], group: 202 },
  /** the berserker's square, 12 × 12 m; a rush from his post ends on the screen or on a tree (that stuns him) */
  duel: { id: 2024, at: [-8, 144.2], trees: [[-0.6, 140.2], [-8.5, 152.8]] },
  /** the screen: a plastered village wall, L-shaped, its gap at the north by the second gate. A sight screen, no lock */
  screen: { x: -18.5, z0: 127.5, z1: 144.2, x1: -11, thick: 0.6, h: 2.5 },
  /** the kitchen garden where the second farmhouse stood: low plastered walls and fruit trees, a gap in each long side. It keeps the
   *  village squad and the berserker out of each other's sight; nothing on it can be stood on */
  garden: { x0: 3, z0: 127.8, x1: 13, z1: 135.6, gap: 2.4, trees: [[6, 130], [10.2, 133.4]] },
  /** resume shrines, moved in place (their ids and order stay): the Hamlet shrine to the trail before the bridge, the cliff road's
   *  checkpoint a shrine now, just past the second gate. None inside */
  shrines: { outside: { was: 'Hamlet shrine', name: 'River shrine', at: [-58.5, 115.5], toward: [-60, 127] }, past: { was: 'cliff road', name: 'Cliff road shrine', at: [-28.5, 153], toward: [-31, 159.5] } },
} as const;

/** The camp, the screen and the trees, as parts of the village's late structure. */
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

  // the berserker's square and its screen (he himself comes with his class)
  fightGround(P, 'berserker', [F.duel.at[0], F.duel.at[1]]);
  const Q = F.screen;
  const h = Q.thick / 2;
  const wall = (x0: number, z0: number, x1: number, z1: number, key: string) => {
    const r = P.range(x0, z0, x1, z1);
    P.solid(box3(x0, r.min - 0.5, z0, x1, r.max + Q.h, z1), 'plaster', { tag: 'village-screen', key }).slideTop = true;
    P.clear(x0 - 1.5, z0 - 1.5, x1 + 1.5, z1 + 1.5, { trees: true, undergrowth: true, zones: false, rocks: true });
  };
  wall(Q.x - h, Q.z0 - h, Q.x + h, Q.z1, 'screen-long');
  wall(Q.x + h, Q.z0 - h, Q.x1, Q.z0 + h, 'screen-short');
  const G = F.garden;
  const mid = (G.x0 + G.x1) / 2;
  // (the long sides' gaps lie at opposite ends: no line runs through both)
  wall(G.x0, G.z0, G.x1 - G.gap, G.z0 + Q.thick, 'garden-south');
  wall(G.x0 + G.gap, G.z1 - Q.thick, G.x1, G.z1, 'garden-north');
  wall(G.x0, G.z0 + Q.thick, G.x0 + Q.thick, G.z1 - Q.thick, 'garden-west');
  wall(G.x1 - Q.thick, G.z0 + Q.thick, G.x1, G.z1 - Q.thick, 'garden-east');
  P.clear(G.x0, G.z0, G.x1, G.z1, { trees: true, undergrowth: true, zones: true, rocks: true });
  P.decor('stoneLantern', mid, G.z0 + 3.4, { scale: 0.9, tag: 'village-lamp' });
  for (const [k, [x, z]] of [...F.duel.trees, ...G.trees].entries()) {
    const seed = 6011 + k * 41;
    const r = trunkBaseRadius('maple', 1.35, seed)!;
    const y = th(x, z);
    P.decor('maple', x, z, { y, scale: 1.35, seed, yaw: 1.1 + k, tag: 'summer' });
    P.solid(box3(x - r, y - 0.6, z - r, x + r, y + TRUNK_COLUMN_HEIGHT, z + r), 'wood', { tag: 'trunk', shape: 'cylinder', key: `duel-tree-${k}` });
  }
  for (const q of Object.values(F.shrines)) P.clear(q.at[0] - 4, q.at[1] - 4, q.at[0] + 4, q.at[1] + 4, { trees: true, undergrowth: true, zones: true });
}

/** On the finished level, with the road's last step: who leaves, who moves, and the two shrines. */
export function townRoster(level: Level, height: (x: number, z: number) => number): void {
  const F = TOWN_FIGHTS;
  level.spawns.enemies = level.spawns.enemies.filter((e) => !(F.out as readonly number[]).includes(e.id));
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  const on = (x: number, z: number) => ({ x, y: r3(height(x, z)), z });
  level.spawns.enemies = level.spawns.enemies.map((e) => (e.id === F.bridgeGuard.id ? { ...e, groupId: F.bridgeGuard.group, pos: on(F.bridgeGuard.at[0], F.bridgeGuard.at[1]), yaw: Math.PI } : e));
  for (const s of Object.values(F.shrines)) {
    const c = level.checkpoints.find((q) => q.name === s.was);
    if (!c) throw new Error(`no checkpoint '${s.was}' to move`);
    const [x, z] = s.at;
    const yaw = r3(yawOf({ x: s.toward[0] - x, y: 0, z: s.toward[1] - z }));
    const old = c.pos;
    const stood = c.shrine ? level.decor.find((d) => d.kind === 'stoneLantern' && d.tag === 'resume-shrine' && Math.hypot(d.pos.x - old.x, d.pos.z - old.z) < 4) : undefined;
    Object.assign(c, { pos: on(x, z), yaw, name: s.name, shrine: true });
    delete (c as { activateZones?: unknown }).activateZones;
    const lamp = on(x + (s === F.shrines.outside ? 1.2 : -1.2), z);
    if (stood) Object.assign(stood, { pos: lamp, yaw });
    else {
      const id = level.decor.reduce((m, d) => Math.max(m, d.id), 0) + 1;
      level.decor.push({ id, kind: 'stoneLantern', pos: lamp, yaw, scale: 1, seed: id * 7919, tag: 'resume-shrine', leg: 2 });
    }
  }
}
