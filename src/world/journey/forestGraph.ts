// THE HUNTERS' FOREST AS A ROUTE GRAPH (the enemies coder's `MazeGraph`, for its walkers: a fighter who knows the way, a
// rolling sprinter, a never-dodging sprinter, a lost player, a stealth player, a climber). Read from the BUILT level (its
// trails, its hunt, its hides): positions are the level's own.
//  - nodes: every clearing of the design (the entry `way`, junctions, dead ends as `deadEnd` leaves, the glade as a `way`,
//    the two exits `exit`), each hide (`thicket`, with its box) and each hunter's post (`way`, `hunter-<id>`);
//  - edges: each trail a `walk` (the lit way's `main`: start → goal), the run gap GS → GN a `walk` (no skill edge with no
//    stands on its rims) with the movement coder's fast-line `recipe` where its faces stand, and for each hide a `sneak`
//    from the nearest clearing into it and on to its hunter's back.
import type { Level } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { FOREST_DESIGN } from './forestHunt.design';
import { FOREST_HUNT } from './forestHunt';

export interface MazeGraph {
  nodes: { id: string; pos: Vec3; kind: 'way' | 'junction' | 'deadEnd' | 'gate' | 'shrine' | 'top' | 'thicket' | 'exit'; court?: string; box?: { min: Vec3; max: Vec3 } }[];
  edges: { from: string; to: string; kind: 'walk' | 'stairs' | 'drop' | 'sneak' | 'climb'; main?: boolean; path?: string; recipe?: { start: Vec3; yaw: number; down: string[]; presses: { frame: number; action: string }[] } }[];
  start: string;
  goal: string;
}

export function forestGraph(level: Level): MazeGraph {
  const hunt = (level.hunts ?? []).find((h) => h.id === FOREST_HUNT.id);
  if (!hunt) throw new Error('forestGraph: the level has no hunters\' forest');
  const paths = new Map((level.paths ?? []).map((p) => [p.id, p]));
  const yAt = (x: number, z: number) => {
    // (the nearest trail point's height: the level's own walking surface)
    let best = { d: Infinity, y: 0 };
    for (const id of hunt.trails) for (const q of paths.get(id)?.points ?? []) {
      const d = Math.hypot(q.x - x, q.z - z);
      if (d < best.d) best = { d, y: q.y };
    }
    return best.y;
  };
  const kindOf = (k: string): MazeGraph['nodes'][number]['kind'] => (k === 'entry' || k === 'glade' ? 'way' : k === 'exit' ? 'exit' : k === 'deadEnd' ? 'deadEnd' : 'junction');
  const nodes: MazeGraph['nodes'] = FOREST_DESIGN.nodes.map((n) => ({ id: n.id, pos: { x: n.x, y: yAt(n.x, n.z), z: n.z }, kind: kindOf(n.kind) }));
  const main = new Set<string>();
  const way = [...FOREST_DESIGN.litWay, 'X1'];
  for (let i = 0; i + 1 < way.length; i++) main.add([way[i], way[i + 1]].sort().join('|'));
  const edges: MazeGraph['edges'] = [];
  for (const t of FOREST_DESIGN.trails) {
    const id = `forest-trail-${t.a}-${t.b}`;
    if (!paths.has(id)) continue;
    const m = main.has([t.a, t.b].sort().join('|'));
    // (a main edge points along the way: from the node nearer the start)
    const fwd = !m || way.indexOf(t.a) < way.indexOf(t.b);
    edges.push({ from: fwd ? t.a : t.b, to: fwd ? t.b : t.a, kind: 'walk', ...(m ? { main: true } : {}), path: id });
  }
  // the run gap, GS → GN: with no stands on its rims it is no skill edge — a walker gets down the ramp and through its channel
  // (the movement coder's row: 22 / 30 walking, 25 / 30 holding W on seed 1; plain floor on a seed without the gap) — a `walk`,
  // carrying the real player's fast line where the gap's faces stand (the movement coder's recipe, 30 / 30, 3.5 s)
  const faces = level.solids.some((q) => q.tag === 'runnable' && q.box.min.z > 570 && q.box.max.z < 610 && q.box.min.x > -44 && q.box.max.x < -30);
  edges.push({
    from: FOREST_DESIGN.gap.a,
    to: FOREST_DESIGN.gap.b,
    kind: 'walk',
    ...(faces ? { recipe: { start: { x: -41, y: 66.86, z: 571 }, yaw: 0.4, down: ['forward', 'sprint'], presses: [{ frame: 130, action: 'jump' }, { frame: 152, action: 'jump' }] } } : {}),
  });
  // the hides: a thicket node each, a sneak in from the nearest clearing and on to its hunter's back
  const hides = level.zones.filter((z) => z.kind === 'thicket' && z.tag === 'hunter-hide');
  const hunters = level.spawns.enemies.filter((e) => e.ambush?.hunt === FOREST_HUNT.id);
  for (const z of hides) {
    const c = { x: (z.box.min.x + z.box.max.x) / 2, z: (z.box.min.z + z.box.max.z) / 2 };
    const e = hunters.reduce((b, q) => (Math.hypot(q.pos.x - c.x, q.pos.z - c.z) < Math.hypot(b.pos.x - c.x, b.pos.z - c.z) ? q : b), hunters[0]);
    const near = FOREST_DESIGN.nodes.reduce((b, n) => (Math.hypot(n.x - c.x, n.z - c.z) < Math.hypot(b.x - c.x, b.z - c.z) ? n : b), FOREST_DESIGN.nodes[0]);
    const tid = `thicket-${z.id}`;
    const hid = `hunter-${e.id}`;
    nodes.push({ id: tid, pos: { x: c.x, y: z.box.min.y + 0.05, z: c.z }, kind: 'thicket', box: { min: { ...z.box.min }, max: { ...z.box.max } } });
    if (!nodes.some((n) => n.id === hid)) nodes.push({ id: hid, pos: { ...e.pos }, kind: 'way' });
    edges.push({ from: near.id, to: tid, kind: 'sneak' }, { from: tid, to: hid, kind: 'sneak' });
  }
  return { nodes, edges, start: 'S0', goal: 'X1' };
}
