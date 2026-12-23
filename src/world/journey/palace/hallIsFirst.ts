// THE HALL BEFORE THE LANE: its numbers, and the one question whether a level has it. A file of its own, without imports of the palace's:
// the graph, the gates and the garrison ask it, and what builds it (`hallFirst.ts`) needs the copings.
import type { Level } from '../../../core/contract';

/** THE SWITCH, off for now. Not one of `PALACE_STAGES`: tests that compare builds turn every stage on again when they are done. */
export const HALL_FIRST_ON = { on: false };

export type Span = readonly [number, number];
/** a built piece, found by its tag and its plan (and its top, where one is given) */
export interface HallPlan { tag: string; x: Span; z: Span; top?: number }
/** a piece as it stands in the end, its coping included */
export interface HallPart extends HallPlan {
  name: string;
  top: number;
  /** its underside; absent: the foot of the wall it is cut from */
  foot?: number;
  /** it stands on the ground: where that lies under its foot (another seed), the foot goes down to it */
  ground?: true;
  /** its last 0.3 m is a coping (`copeWalls`) */
  coped?: true;
  /** of a cut wall: the part that keeps its id */
  keeps?: true;
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;

const SOUTH: Span = [831.5, 833], WEST_X: Span = [-42, -41];
/** the hall's new way out, over its landing: the opening, and the flight from it down into the lane */
const OUT = { x: [-31, -29] as Span, y: [70.5, 73.5] as Span, z: SOUTH };
const FLIGHT = { n: 9, tread: 0.4, floor: 68, foot: 67.04 };

export const HALL_FIRST = {
  /** how near a built piece must lie to its numbers here (m) */
  near: 0.05,
  wayIn: { x: [-39.5, -35.5] as Span, y: [68, 72.5] as Span, z: SOUTH },
  wayOut: OUT,
  /** the flight below the way out, as one footprint */
  flight: { x: OUT.x, z: [827.9, 831.5] as Span },
  /** the spaces of the plan (`graph.ts`): [x0, z0, x1, z1] */
  hall: [-41, 833, -29, 852] as const,
  forecourt: [-40, 823.5, -32, 831.5] as const,
  stairHall: [-41, 853, -29, 864] as const,
  /** the lane begins behind its new cross wall, the gallery at its deck's new west edge */
  laneFrom: -31,
  galleryFrom: -29,
  /** the main way's points between G-D's passage and the lane: in by the door, up the landing's flight, out, down the new flight */
  way: [[-37.5, 828.5], [-37.5, 834.75], [-30, 834.75], [-30, 825.8]] as readonly (readonly [number, number])[],
  /** the hall's heavy: his old post stood beside the new way in. From here the whole floor lies within his 14 m, 13.4 at most, so there is no corner he
   *  can't reach (no box holds a heavy); he looks at the new door. `to`: where the ground he waits on ends, at the wall across the hall */
  heavy: { id: 3020, at: [-31, 68, 843] as [number, number, number], yaw: -2.565, to: 852 },
  /** its red (the lead): side-on to the door, so that whoever sneaks in can still get to him; he keeps to the hall's floor and is not lured out */
  red: { group: 508, id: 3021, yaw: Math.PI / 2 },

  /** two flights that go, whole: the gallery's west one and the one up to the hall's north gallery. By the place they fill: their steps are counted from the
   *  ground, which lies differently on every seed. `top`: where each ends */
  flights: [
    { tag: 'walk-stair', x: [-30, -26.7], z: [828, 831.5], top: 70.5 },
    { tag: 'walk-stair', x: [-35.3, -32], z: [859.5, 863], top: 70.5 },
  ] as (HallPlan & { top: number })[],

  removed: [
    // the hall's north gallery
    { tag: 'walk-deck', x: [-32, -29], z: [858, 866], top: 70.5 },
    // the landing's two merlons: from their tops the walls would have to be 82.4 high
    { tag: 'merlon', x: [-32, -30.8], z: [836.1, 836.5], top: 71.7 },
    { tag: 'merlon', x: [-30.2, -29], z: [836.1, 836.5], top: 71.7 },
  ] as HallPlan[],

  /** two walls cut into parts: `whole` with its coping, as built (`top`: the coping's). `rock`: its west end is where the rock begins, on seed 1 here */
  cuts: [
    {
      whole: { x: [-62, 24] as Span, z: SOUTH, top: 81 }, rock: true,
      parts: [
        { name: 'court-wall, west part', tag: 'court-wall', x: [-62, -42], z: SOUTH, top: 81, coped: true },
        { name: 'hall, west of the way in', tag: 'court-wall', x: [-42, -39.5], z: SOUTH, top: 82, coped: true },
        { name: 'lintel of the way in', tag: 'lintel', x: [-39.5, -35.5], z: SOUTH, foot: 72.5, top: 82, coped: true },
        { name: 'hall, between the doors', tag: 'court-wall', x: [-35.5, -31], z: SOUTH, top: 82, coped: true },
        { name: 'sill of the way out', tag: 'door-sill', x: OUT.x, z: SOUTH, top: OUT.y[0] },
        { name: 'lintel of the way out', tag: 'lintel', x: OUT.x, z: SOUTH, foot: OUT.y[1], top: 82, coped: true },
        { name: 'hall, east end', tag: 'court-wall', x: [-29, -28], z: SOUTH, top: 82, coped: true },
        // (82.4 is needed over the gallery's merlons, 71.7, with a launched enemy)
        { name: 'court-wall, east part', tag: 'court-wall', x: [-28, 24], z: SOUTH, top: 82.5, coped: true, keeps: true },
      ] as HallPart[],
    },
    {
      whole: { x: WEST_X, z: [833, 869] as Span, top: 81 }, rock: false,
      parts: [
        { name: 'hall west wall, south part', tag: 'court-wall', x: WEST_X, z: [833, 853], top: 82, coped: true, keeps: true },
        { name: 'hall west wall, north part', tag: 'court-wall', x: WEST_X, z: [853, 869], top: 81, coped: true },
      ] as HallPart[],
    },
  ],

  /** the gallery's deck, carried west to `galleryFrom` */
  deck: { was: { tag: 'walk-deck', x: [-26.7, 14.38], z: [828, 831.5], top: 70.5 } as HallPlan, name: 'gallery deck, carried west', x: [-29, 14.38] as Span },

  added: [
    { name: 'fill of side gate 14\'s door', tag: 'court-wall', x: [-29, -28], z: [833.5, 835.5], foot: 70.5, top: 73.5 },
    { name: 'wall across the hall', tag: 'court-wall', x: [-41, -29], z: [852, 853], foot: 66.45, top: 82, ground: true, coped: true },
    // (81.3 is needed over the sill of W2's door in G-D's passage, 70.5, which he reaches before gate 5: the lead's rule, 10.8 m)
    { name: 'wall across the lane', tag: 'court-wall', x: [-32, -31], z: [823.5, 831.5], foot: 67.16, top: 82, ground: true, coped: true },
    // (each step runs to the wall: no undercut)
    ...Array.from({ length: FLIGHT.n }, (_, k): HallPart => ({
      name: `step ${k + 1} from the top`, tag: 'walk-stair', x: OUT.x, z: [r3(831.5 - FLIGHT.tread * (k + 1)), 831.5],
      foot: FLIGHT.foot, top: r3(OUT.y[0] - ((OUT.y[0] - FLIGHT.floor) * k) / FLIGHT.n), ground: true,
    })),
    { name: 'merlon at the deck\'s west edge', tag: 'merlon', x: [-29, -28.6], z: [828, 830.3], foot: 70.5, top: 71.7 },
  ] as HallPart[],

  /** beside the top steps: it hides him there from the gallery's archer; its last 0.3 m sheds him like a wall's coping */
  cheek: { name: 'cheek wall', tag: 'cheek-wall', x: [-29, -28.6], z: [830.3, 831.5], foot: 70.5, top: 72.6, coped: true } as HallPart,

  /** the wall that tells the two orders apart (`hallIsFirst`) */
  mark: { tag: 'court-wall', x: [-32, -31], z: [823.5, 831.5] } as HallPlan,
};

/** does a box of this tag lie on that plan (and end at its top, where one is given) */
export function onPlan(s: Level['solids'][number], q: HallPlan): boolean {
  const near = (a: number, b: number) => Math.abs(a - b) <= HALL_FIRST.near, { min, max } = s.box;
  return s.tag === q.tag && near(min.x, q.x[0]) && near(max.x, q.x[1]) && near(min.z, q.z[0]) && near(max.z, q.z[1]) && (q.top === undefined || near(max.y, q.top));
}

/** Does the audience hall come before the lane on this level? Asked of the walls, not of the switch, so that lists and level agree. */
export function hallIsFirst(level: Level): boolean {
  return level.solids.some((s) => onPlan(s, HALL_FIRST.mark));
}
