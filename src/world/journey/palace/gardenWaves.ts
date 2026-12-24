// THE CROWDS OF THE GARDEN's BATTLE, the level's side: where each season's fodder stands, comes from and comes back from (the user, 2026-12-24: "greatly increase the fodder enemies in each season",
// "the spring platform feels like it should have a ton of enemies", "bandits and archers on the walk - a mix of both 50/50", "I want the fodder enemies to restore basically when one of the main
// enemies falls"; the rules: the Mechanics Lead's garden-battle.md, section 0). WHO MAY ATTACK, AND WHEN, is the runner's. Read by nobody yet: the runner for waves comes next, and spring is first.
import type { Level } from '../../../core/contract';
import type { Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { doorPlaces, doorTag } from './gardenDoors';
import { GARDEN_PLAN as P, type P2 } from './gardenPlan';
import { palaceLift } from './graph';

/** One of the crowd: `post`, his feet where he stands from the start or runs to; `from`: behind the door, for those who come later. */
export interface CrowdMember { id: number; class: 'bandit' | 'archer'; post: Vec3; yaw: number; from?: Vec3; by?: Vec3[] }
/** Where somebody comes from who is not there yet: `at` he appears, unseen, and leaves by `exit`; `sign`: what is seen there before (3 s, the runner's). */
export interface CrowdHide { id: string; at: Vec3; exit: Vec3; maxAtOnce: number; sign: 'bamboo' | 'wood' | 'sand' | 'ice' | 'door' }
/** `refill`: who comes back, once, as one of the two mains falls with the other up: each for one of the first crowd (`for`), to his post, out of the door. `swells`: the runner counts only these against the caps of the swell, and holds them
 *  back: the bandits, not the bows (the Mechanics Lead: 4, 6 and 9 bandits, the two on the arms among the four); the lieutenant, though a main, comes with its second step */
export interface GardenCrowd { refill: { members: CrowdMember[]; for: number[]; from: string[] }; swells: number[]; mains: number[]; crowd: CrowdMember[]; hides: CrowdHide[]; maxAlive: number; swell: { of: number; at: [number, number]; caps: [number, number, number] }; batch: number }

const HIGH = P.tiers.high, MID = P.tiers.mid, G = P.berserkerGate, WEST = -Math.PI / 2;
/** SPRING's NINE BOWS, each with a post of her own: five on the high stage and at the heads of its steps, four on the lower arms. One arrow in the air at a time; what nine of them change is that the lawn has no corner without
 *  a bow over it, and that the walk has to be taken. THE PLACES ARE SEARCHED, not chosen: of all 582 along the decks the nine that see most of the lawn together, 5 m apart and off the stairs' heads (94 % of it, most of it twice).
 *  They stand 0.8 m from the rail: from a deck's middle one sees planks. The first and the fifth see the seal too, where he stands as it begins */
const BOWS: readonly { id: number; at: P2; top: number }[] = [
  { id: 3088, at: [46.8, 872.6], top: MID }, { id: 3089, at: [62.8, 888.2], top: MID }, { id: 3130, at: [75.5, 874.2], top: MID }, { id: 3131, at: [82, 885.6], top: MID },
  { id: 3125, at: [56.9, 875.8], top: HIGH }, { id: 3126, at: [66.8, 880.9], top: HIGH }, { id: 3127, at: [73.2, 881.7], top: HIGH }, { id: 3128, at: [85.9, 878.2], top: HIGH }, { id: 3129, at: [85.6, 871.8], top: HIGH },
];
/** THE NINE BANDITS: two on the lower arms from the start; four run out with the berserker; three follow as his health sinks */
const ON_THE_ARMS: readonly { id: number; at: P2 }[] = [{ id: 3120, at: [55, 869.3] }, { id: 3121, at: [55, 886] }];
/** [behind the gate's face, beside its middle, before the face, beside the middle]. SOMEBODY IS SEEN IN THE OPENING THE MOMENT IT BURSTS (the user: "The gates open with no enemies jumping out"): the first of every four stands
 *  on the middle line, right behind the leaves. These are 3 m wide each and swing inward: nearer than 1.42 m their ends would strike him, and 1.6 m beside the middle they hid whoever stood there and then went through him.
 *  The second, who runs out with him, stands beside, beyond the leaves' reach, so that both are seen; the fourth comes out behind the first */
const FILES: readonly { id: number; file: readonly [number, number, number, number] }[] = [
  { id: 3094, file: [1.5, 0, 5.4, -1.9] }, { id: 3095, file: [3.4, 1.6, 5.4, 1.9] }, { id: 3096, file: [3.4, -1.6, 3.4, -1.9] }, { id: 3097, file: [2.9, 0, 3.4, 1.9] },
  { id: 3122, file: [1.5, 0, 5.4, 0] }, { id: 3123, file: [3.4, -1.6, 3.4, -1.9] }, { id: 3124, file: [3.4, 1.6, 3.4, 1.9] },
];

/** Spring's crowd on the finished level, or null if the garden is not built. */
export function springCrowd(level: Level): GardenCrowd | null {
  if (!level.solids.some((s) => s.tag === doorTag(1))) return null;
  const up = palaceLift(level), ph = new PhysicsWorld(level), floor = P.floor + up, D = doorPlaces().find((q) => q.group === 1)!;
  const door = { inside: { x: (D.inside.x0 + D.inside.x1) / 2, y: floor, z: (D.inside.z0 + D.inside.z1) / 2 }, out: { x: D.face - 4, y: floor, z: D.mid } };
  const on = ([x, z]: P2, top: number): Vec3 => ({ x, y: ph.groundHeight(x, z, top + up + 0.6).y, z });
  const toSeal = (p: Vec3) => Math.atan2((P.mark.x0 + P.mark.x1) / 2 - p.x, (P.mark.z0 + P.mark.z1) / 2 - p.z);
  const posted = (id: number, cls: 'bandit' | 'archer', at: P2, top: number): CrowdMember => { const post = on(at, top); return { id, class: cls, post, yaw: toSeal(post) }; };
  const crowd: CrowdMember[] = [
      ...BOWS.map((b) => posted(b.id, 'archer', b.at, b.top)),
      ...ON_THE_ARMS.map((b) => posted(b.id, 'bandit', b.at, MID)),
      ...FILES.map(({ id, file: [a, u, b, v] }): CrowdMember => ({
        id, class: 'bandit', yaw: WEST, from: { x: G.x + a, y: floor, z: G.z + u }, by: [{ x: G.x - 1, y: floor, z: G.z + u }], post: { x: G.x - b, y: floor, z: G.z + v },
      })),
    ];
  // (new numbers: the runner and the heal for a kill know everybody by his own. They wait in the room behind the door and run to the post of the one they stand for)
  const FIRST_NEW = 3132, back = crowd.map((m, i): CrowdMember => {
    const [a, u] = FILES[i % 4].file; // (four abreast at most, each from a place of his own, straight out before he turns)
    return { ...m, id: FIRST_NEW + i, post: { ...m.post }, from: { x: G.x + a, y: floor, z: G.z + u }, by: [{ x: G.x - 1, y: floor, z: G.z + u }, { x: door.out.x, y: floor, z: G.z + u }] };
  });
  const bandits = (list: readonly CrowdMember[]) => list.filter((m) => m.class === 'bandit').map((m) => m.id), [arm1, arm2, first1, first2, ...rest] = bandits(crowd);
  return {
    mains: [3081, 3098], crowd,
    refill: { members: back, for: crowd.map((m) => m.id), from: ['spring-door'] },
    swells: [arm1, arm2, first1, first2, 3098, ...rest, ...bandits(back)],
    hides: [{ id: 'spring-door', at: { ...door.inside }, exit: { ...door.out }, maxAtOnce: 4, sign: 'door' }],
    maxAlive: 16, swell: { of: 3081, at: [2 / 3, 1 / 3], caps: [4, 6, 9] }, batch: 3,
  };
}
