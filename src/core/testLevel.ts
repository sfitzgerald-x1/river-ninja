// Greybox test level for POC pages and unit tests, before / independent of the real world.
// Owned by the captain. Covers every traversal feature: flat run, steps, gaps, one-way platforms,
// a tall climbable wall with a ledge, a wall-jump shaft, water, tall grass, a low tunnel and a fort-like box.
import type { Level, Solid, Zone } from './contract';

export function makeTestLevel(): Level {
  let id = 1;
  const solids: Solid[] = [];
  const zones: Zone[] = [];
  const S = (x: number, y: number, w: number, h: number, extra: Partial<Solid> = {}) =>
    solids.push({ id: id++, rect: { x, y, w, h }, material: 'earth', ...extra });
  const Z = (kind: Zone['kind'], x: number, y: number, w: number, h: number) => zones.push({ id: id++, kind, rect: { x, y, w, h } });

  const G = 1000; // ground top
  // ground segments
  S(-400, G, 2000, 400); // 0..1600 start field
  S(1600, G - 60, 300, 460, { material: 'rock' }); // step up
  S(1900, G - 120, 300, 520, { material: 'rock' }); // step up
  // gap 2200..2450 (water below)
  S(2200, G + 140, 250, 260, { material: 'rock' });
  Z('water', 2200, G + 100, 250, 40);
  S(2450, G, 900, 400);
  // one-way platforms ladder
  S(2550, G - 120, 160, 16, { oneWay: true, material: 'wood' });
  S(2750, G - 240, 160, 16, { oneWay: true, material: 'wood' });
  S(2950, G - 360, 160, 16, { oneWay: true, material: 'wood' });
  // tall climbable cliff with a ledge on top
  S(3350, G - 520, 260, 920, { climbable: true, material: 'rock', tag: 'cliff' });
  S(3610, G, 1200, 400);
  // wall-jump shaft: two walls
  S(3900, G - 600, 40, 600, { material: 'stone' });
  S(4080, G - 600, 40, 480, { material: 'stone' });
  S(3940, G - 600, 140, 20, { material: 'wood', oneWay: true });
  // tall grass for sneaking
  Z('grass', 4200, G - 50, 400, 50);
  // low tunnel (slide)
  S(4810, G - 400, 400, 360, { material: 'rock' });
  S(4810, G, 1400, 400);
  // fort-like structure: climbable walls, roof, interior arena
  S(5400, G - 420, 40, 420, { climbable: true, material: 'wood', tag: 'fort-wall' });
  S(5400, G - 440, 600, 20, { material: 'roof', tag: 'roof' });
  S(5960, G - 420, 40, 300, { climbable: true, material: 'wood', tag: 'fort-wall' });
  Z('fortInterior', 5440, G - 420, 520, 420);
  Z('shadow', 5440, G - 420, 520, 420);
  // river at the end
  Z('water', 6200, G + 20, 800, 380);
  S(6200, G + 60, 800, 340, { material: 'earth' });
  S(7000, G, 1000, 400);
  // world walls
  S(-440, -2000, 40, 3400, { material: 'rock' });
  S(8000, -2000, 40, 3400, { material: 'rock' });
  Z('killPlane', -2000, G + 380, 12000, 100);

  return {
    name: 'Greybox Test Range',
    bounds: { x: -400, y: -200, w: 8400, h: 1580 },
    solids,
    zones,
    decor: [],
    spawns: {
      player: { x: 200, y: G },
      enemies: [
        { id: 900, kind: 'ninja', pos: { x: 1200, y: G }, facing: -1, groupId: 1, patrol: [1000, 1450] },
        { id: 901, kind: 'ninja', pos: { x: 1350, y: G }, facing: -1, groupId: 1 },
        { id: 902, kind: 'ninja', pos: { x: 2900, y: G }, facing: 1, groupId: 2, patrol: [2500, 3300] },
        { id: 903, kind: 'ninja', pos: { x: 4400, y: G }, facing: 1, groupId: 3, patrol: [4300, 4700] },
        { id: 904, kind: 'shogun', pos: { x: 5700, y: G }, facing: -1, groupId: 4, fortId: 1 },
      ],
    },
    forts: [
      {
        id: 1,
        name: 'Test Keep',
        bounds: { x: 5400, y: G - 440, w: 600, h: 440 },
        arena: { x: 5440, y: G - 420, w: 520, h: 420 },
        entrances: [{ x: 5960, y: G - 120, w: 40, h: 120 }],
        bossSpawnId: 904,
      },
    ],
    checkpoints: [
      { id: 1, pos: { x: 200, y: G } },
      { id: 2, pos: { x: 3700, y: G } },
    ],
    backdrop: { paper: '#f2eee4', ink: '#151515', wash: '#5d7b9b', accent: '#f08a4b', sun: { x: 0.5, y: 0.2 }, seed: 7 },
    waterLine: G + 100,
  };
}
