// Greybox 3D test range for POC pages and unit tests, independent of the real world. Owned by the captain.
// Laid out along +Z from the spawn: every traversal feature, a stream, tall grass, enemy groups and a fort.
//
//   z  0..40    start meadow, gentle hill to the east (+x), stepping stones, low wall to vault, boxes to climb
//   z 40..70    a stream (shallow, 10 m wide) crossing the meadow, a log bridge and a deep pool
//   z 70..110   climbing: 12 m sheer cliff (climbable) with a ledge, wall-run wall over a gap, wall-jump shaft
//   z 110..140  tall-grass field with a patrolling ninja pair (stealth), low tunnel to slide through
//   z 150..200  fort: 8 m climbable walls, a gate, roofs, courtyard arena with the shogun
import type { Level, Solid, Zone } from './contract';
import { box3, boxAt } from './math';
import { terrainFromFn } from './terrain';

export function makeTestLevel(): Level {
  let id = 1;
  const solids: Solid[] = [];
  const zones: Zone[] = [];
  const S = (b: ReturnType<typeof box3>, material: Solid['material'], extra: Partial<Solid> = {}) => solids.push({ id: 100 + id++, box: b, material, ...extra });
  const Z = (kind: Zone['kind'], b: ReturnType<typeof box3>, tag?: string) => zones.push({ id: 100 + id++, kind, box: b, tag });

  // Terrain: flat base at y=0, a hill to the east, a stream bed across z 45..55. The plateau behind the cliff is a solid box.
  const streamZ = 50;
  const terrain = terrainFromFn(-80, -40, 2, 81, 141, (x, z) => {
    let h = 0;
    h += 6 * Math.exp(-((x - 35) ** 2 + (z - 20) ** 2) / 300); // hill
    const ds = Math.abs(z - streamZ);
    if (ds < 7) h -= 1.4 * (1 - (ds / 7) ** 2); // stream bed
    if (Math.hypot(x + 18, z - streamZ) < 6) h -= 2.5 * (1 - Math.hypot(x + 18, z - streamZ) / 6); // deep pool
    h += 40 * Math.max(0, Math.abs(x) - 60) / 20; // valley walls
    return h;
  });

  // start meadow props
  for (let i = 0; i < 5; i++) S(boxAt(-6 + i * 1.6, 0, 12 + i * 2.2, 1.2, 0.5 + i * 0.6, 1.2), 'rock', { tag: 'rock' }); // ascending blocks
  S(boxAt(4, 0, 20, 6, 1.0, 0.5), 'stone', { tag: 'wall' }); // low wall to vault
  S(boxAt(10, 0, 28, 3, 3, 3), 'wood', { tag: 'crate', climbable: true }); // crate
  S(boxAt(10, 3, 28, 2, 2, 2), 'wood', { tag: 'crate', climbable: true });

  // stream: log bridge
  S(box3(-2, -0.2, 44, 0, 0.3, 56), 'wood', { tag: 'bridge' });
  // stepping stones
  for (let i = 0; i < 4; i++) S(boxAt(8, -1.2, 45 + i * 3, 1.2, 1.4, 1.2), 'rock', { tag: 'rock' });
  Z('deepWater', box3(-24, -4, 44, -12, -0.4, 56));

  // cliff (climbable, 12 m) spanning x -30..30 at z 80..82, with plateau behind
  S(box3(-30, 0, 80, 30, 12, 82), 'rock', { tag: 'cliff', climbable: true });
  S(box3(-30, 0, 82, 30, 12, 106), 'rock', { tag: 'plateau' });
  // ledge halfway up
  S(box3(-8, 6, 79, 8, 6.4, 80), 'rock', { tag: 'ledge' });
  // wall-run wall over a gap at the east end: a 4 m deep pit with a long wall beside it
  S(box3(32, 0, 70, 34, 5, 100), 'stone', { tag: 'wall' });
  // wall-jump shaft: two parallel walls 3 m apart, 10 m tall, west side
  S(box3(-45, 0, 70, -44, 10, 78), 'stone', { tag: 'wall' });
  S(box3(-41, 0, 70, -40, 10, 78), 'stone', { tag: 'wall' });

  // grass field + tunnel (on the plateau top, y = 12)
  Z('grass', box3(-25, 12, 86, 10, 13.2, 100), 'field');
  // low tunnel along x (14..24): 1.1 m clearance (y 12..13.1) — slide through; walls close both long sides
  S(box3(14, 13.1, 87.6, 24, 13.5, 92.4), 'rock', { tag: 'tunnel-roof' });
  S(box3(14, 13.5, 87.6, 24, 16, 92.4), 'rock', { tag: 'tunnel' });
  S(box3(14, 12, 87.6, 24, 13.1, 88), 'rock', { tag: 'tunnel-wall' });
  S(box3(14, 12, 92, 24, 13.1, 92.4), 'rock', { tag: 'tunnel-wall' });

  // fort on the meadow past the plateau: z 150..190 (terrain returns to 0 after z 108)
  const fx0 = -20;
  const fx1 = 20;
  const fz0 = 150;
  const fz1 = 190;
  const wallH = 8;
  const t = 1.5;
  S(box3(fx0, 0, fz0, -3, wallH, fz0 + t), 'stone', { tag: 'fort-wall', climbable: true, group: 1 }); // south wall, west of gate
  S(box3(3, 0, fz0, fx1, wallH, fz0 + t), 'stone', { tag: 'fort-wall', climbable: true, group: 1 }); // south wall, east of gate
  S(box3(-3, 4, fz0, 3, wallH, fz0 + t), 'wood', { tag: 'gate', group: 1 }); // lintel over the gate
  S(box3(fx0, 0, fz1 - t, fx1, wallH, fz1), 'stone', { tag: 'fort-wall', climbable: true, group: 1 });
  S(box3(fx0, 0, fz0, fx0 + t, wallH, fz1), 'stone', { tag: 'fort-wall', climbable: true, group: 1 });
  S(box3(fx1 - t, 0, fz0, fx1, wallH, fz1), 'stone', { tag: 'fort-wall', climbable: true, group: 1 });
  // corner tower with a roof
  S(box3(fx1 - 6, 0, fz1 - 6, fx1, 12, fz1), 'plaster', { tag: 'tower', climbable: true, group: 1 });
  S(box3(fx1 - 7, 12, fz1 - 7, fx1 + 1, 12.6, fz1 + 1), 'roof', { tag: 'roof', group: 1 });
  Z('fortInterior', box3(fx0 + t, 0, fz0 + t, fx1 - t, wallH + 4, fz1 - t), 'fort-1');
  Z('shadow', box3(fx1 - 7, 0, fz1 - 7, fx1, 12, fz1));

  // Out-of-bounds safety net only (terrain lifts bodies, so it is unreachable in normal play).
  // The TEST hazard is the 'deepWater' stream pool above (−1 pip + return to safe ground).
  Z('killVolume', box3(-200, -60, -200, 200, -20, 400));

  return {
    name: 'Greybox Test Range 3D',
    bounds: box3(-78, -30, -38, 78, 120, 236),
    terrain,
    solids,
    zones,
    rivers: [
      {
        points: [
          { x: -80, y: streamZ + 4 },
          { x: -20, y: streamZ },
          { x: 30, y: streamZ - 2 },
          { x: 80, y: streamZ + 3 },
        ],
        widths: [10, 10, 10, 10],
        surfaceY: [-0.4, -0.4, -0.4, -0.4],
        flow: 1.2,
      },
    ],
    decor: [
      { id: 1, kind: 'pine', pos: { x: 20, y: 0, z: 8 }, yaw: 0, scale: 1, seed: 1 },
      { id: 2, kind: 'pine', pos: { x: -16, y: 0, z: 30 }, yaw: 1, scale: 1.3, seed: 2 },
      { id: 3, kind: 'rock', pos: { x: -10, y: 0, z: 6 }, yaw: 0.4, scale: 1, seed: 3 },
      { id: 4, kind: 'lantern', pos: { x: -4, y: 0, z: 140 }, yaw: 0, scale: 1, seed: 4 },
      { id: 5, kind: 'torii', pos: { x: 0, y: 0, z: 130 }, yaw: 0, scale: 1, seed: 5 },
      { id: 6, kind: 'reeds', pos: { x: 14, y: -0.5, z: 46 }, yaw: 0, scale: 1, seed: 6 },
      { id: 7, kind: 'bamboo', pos: { x: -30, y: 0, z: 20 }, yaw: 0, scale: 1, seed: 7 },
    ],
    spawns: {
      player: { x: 0, y: 0, z: 0 },
      playerYaw: 0,
      enemies: [
        { id: 900, kind: 'ninja', pos: { x: 6, y: 0, z: 34 }, yaw: Math.PI, groupId: 1, patrol: [{ x: 6, y: 0, z: 34 }, { x: 16, y: 0, z: 36 }] },
        { id: 901, kind: 'ninja', pos: { x: 9, y: 0, z: 37 }, yaw: Math.PI, groupId: 1 },
        { id: 902, kind: 'ninja', pos: { x: -10, y: 12, z: 92 }, yaw: Math.PI / 2, groupId: 2, patrol: [{ x: -20, y: 12, z: 92 }, { x: 5, y: 12, z: 92 }] },
        { id: 903, kind: 'ninja', pos: { x: -6, y: 12, z: 96 }, yaw: -Math.PI / 2, groupId: 2, patrol: [{ x: 5, y: 12, z: 96 }, { x: -20, y: 12, z: 96 }] },
        { id: 904, kind: 'ninja', pos: { x: -2, y: 0, z: 145 }, yaw: Math.PI, groupId: 3 },
        { id: 905, kind: 'ninja', pos: { x: 2, y: 0, z: 145 }, yaw: Math.PI, groupId: 3 },
        { id: 950, kind: 'shogun', pos: { x: 0, y: 0, z: 175 }, yaw: Math.PI, groupId: 4, fortId: 1 },
      ],
    },
    forts: [
      {
        id: 1,
        name: 'Test Keep',
        bounds: box3(fx0, 0, fz0, fx1, 12.6, fz1),
        courtyard: box3(fx0 + t, 0, fz0 + t, fx1 - t, wallH + 4, fz1 - t),
        entrances: [box3(-3, 0, fz0, 3, 4, fz0 + t), box3(fx0, wallH, fz0, fx1, wallH + 2, fz1)],
        bossSpawnId: 950,
      },
    ],
    checkpoints: [
      { id: 1, pos: { x: 0, y: 0, z: 0 } },
      { id: 2, pos: { x: 0, y: 12, z: 86 } },
      { id: 3, pos: { x: 0, y: 0, z: 140 } },
    ],
    backdrop: { paper: '#f2eee4', ink: '#151515', wash: '#5d7b9b', accent: '#f08a4b', sunDir: { x: -0.2, y: 0.35, z: 0.92 }, fog: 0.008, seed: 7 },
  };
}
