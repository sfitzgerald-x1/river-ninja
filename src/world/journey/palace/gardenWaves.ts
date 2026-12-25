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
/** `crowd`: the eighteen of the walk, nine bows and nine bandits (`bandits`). `refill`: who comes back, once, as the Butcher falls: each for one of the first crowd (`for`), to his post, out of the door. `mains`: the Butcher, and the
 *  lieutenant, who comes as he falls. `reds`: at how many fallen of the crowd the first and the second three of them come */
export interface GardenCrowd { refill: { members: CrowdMember[]; for: number[]; from: string[] }; bandits: number[]; mains: number[]; crowd: CrowdMember[]; hides: CrowdHide[]; maxAlive: number; reds: { first: number; second: number }; batch: number }

const HIGH = P.tiers.high, MID = P.tiers.mid, G = P.berserkerGate, WEST = -Math.PI / 2;
/** SPRING's NINE BOWS, each with a post of her own: five on the high stage and at the heads of its steps, four on the lower arms. One arrow in the air at a time; what nine of them change is that the lawn has no corner without
 *  a bow over it, and that the walk has to be taken. THE PLACES ARE SEARCHED, not chosen (24 Dec, the Mechanics Lead): of 1312 along the decks the nine with the most
 *  shots at him that still leave less than a tenth of the lawn without a bow: five have one at the seal, five in the lawn's middle, four on the plaza, and 93 % of the lawn is seen. (Five at each left 11.5 % of it bare. Those before were searched
 *  for the lawn alone: two, two and five, and at the seal nobody shot for up to 34 s.) All 4.5 m apart and off the stairs' heads. The first and the fifth see the seal, where he stands as it begins */
const BOWS: readonly { id: number; at: P2; top: number }[] = [
  { id: 3088, at: [47, 882], top: MID }, { id: 3089, at: [65.5, 886], top: MID }, { id: 3130, at: [61, 868.5], top: MID }, { id: 3131, at: [82.5, 886.5], top: MID },
  { id: 3125, at: [56.5, 876], top: HIGH }, { id: 3126, at: [69, 881.5], top: HIGH }, { id: 3127, at: [69, 875.5], top: HIGH }, { id: 3128, at: [64.5, 876], top: HIGH }, { id: 3129, at: [86, 878], top: HIGH },
];
/** THE NINE BANDITS (the user, 24 Dec: the walk first, half bandits and half bows): three stand on the walk from the start, four storm out of the gate as it bursts, two up the plaza's stairs onto the walk's lower arms and two
 *  onto the plaza, and two follow through the gate as soon as there is room (at most 16 up). The three stand near the head of the stair from the seal: he is pressed within 4 to 5 s of having control (the captain; from the far
 *  arms and the gate it took them 10) */
const ON_THE_WALK: readonly { id: number; at: P2; top: number }[] = [{ id: 3120, at: [48.9, 880.4], top: MID }, { id: 3121, at: [46.9, 870.4], top: MID }, { id: 3122, at: [59.2, 877.9], top: HIGH }];
/** up the two plaza stairs: where they run to, over the stair's foot and head */
const UP_THE_STAIRS: Readonly<Record<number, { foot: P2; head: P2; post: P2 }>> = {
  3094: { foot: [91.2, 869], head: [83.4, 869], post: [80, 869.2] }, 3095: { foot: [91.2, 886], head: [83.4, 886], post: [79.5, 886.3] },
};
/** THE RED NINJAS (the user: "more red ninjas should come in as reinforcements, I barely felt them"; the Mechanics Lead's figures): as six of the crowd have fallen three over the wall, as nine have three out of the gate, at half the Butcher's health
 *  four over the wall, at his fall six out of the gate with the lieutenant. They are fodder, do not count toward the twelve, and nobody comes back for them */
export const SPRING_REDS = { gate: [3160, 3161, 3162], wall: [3163, 3164, 3165], half: [3166, 3167, 3168, 3169], fall: [[3170, 3171, 3172], [3173, 3174, 3175]] } as const;
/** [behind the gate's face, beside its middle, before the face, beside the middle]. SOMEBODY IS SEEN IN THE OPENING THE MOMENT IT BURSTS (the user: "The gates open with no enemies jumping out"): the first of every four stands
 *  on the middle line, right behind the leaves. These are 3 m wide each and swing inward: nearer than 1.42 m their ends would strike him, and 1.6 m beside the middle they hid whoever stood there and then went through him.
 *  The second, who runs out with him, stands beside, beyond the leaves' reach, so that both are seen; the fourth comes out behind the first */
const FILES: readonly { id: number; file: readonly [number, number, number, number] }[] = [
  { id: 3094, file: [1.5, 0, 5.4, -1.9] }, { id: 3095, file: [3.4, 1.6, 5.4, 1.9] }, { id: 3096, file: [3.4, -1.6, 3.4, -1.9] }, { id: 3097, file: [2.9, 0, 3.4, 1.9] },
  { id: 3123, file: [3.4, -1.6, 3.4, -1.9] }, { id: 3124, file: [3.4, 1.6, 3.4, 1.9] },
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
      ...ON_THE_WALK.map((b) => posted(b.id, 'bandit', b.at, b.top)),
      ...FILES.map(({ id, file: [a, u, b, v] }): CrowdMember => {
        const from = { x: G.x + a, y: floor, z: G.z + u }, out = { x: G.x - 1, y: floor, z: G.z + u }, up2 = UP_THE_STAIRS[id];
        return up2 ? { id, class: 'bandit', yaw: WEST, from, by: [out, on(up2.foot, P.floor), on(up2.head, MID)], post: on(up2.post, MID) } : { id, class: 'bandit', yaw: WEST, from, by: [out], post: { x: G.x - b, y: floor, z: G.z + v } };
      }),
    ];
  // (new numbers: the runner and the heal for a kill know everybody by his own. They wait in the room behind the door and run to the post of the one they stand for)
  const FIRST_NEW = 3132, back = crowd.map((m, i): CrowdMember => {
    const [a, u] = FILES[i % 4].file; // (four abreast at most, each from a place of his own, straight out before he turns)
    return { ...m, id: FIRST_NEW + i, post: { ...m.post }, from: { x: G.x + a, y: floor, z: G.z + u }, by: [{ x: G.x - 1, y: floor, z: G.z + u }, { x: door.out.x, y: floor, z: G.z + u }] };
  });
  const bandits = crowd.filter((m) => m.class === 'bandit').map((m) => m.id);
  return {
    mains: [3081, 3098], crowd, bandits,
    refill: { members: back, for: crowd.map((m) => m.id), from: ['spring-door'] },
    // (THE BUTCHER is there from the first second: the opening ends with his leap (the user, 25 Dec: "his card should show at the end of the shogun to gate opening sequence, it ends with him leaping"). The six reds who came with
    // his call come by the fallen now, three and three: sixteen may be up, he and nine bows and six bandits are, three bandits follow first)
    reds: { first: 6, second: 9 },
    hides: [{ id: 'spring-door', at: { ...door.inside }, exit: { ...door.out }, maxAtOnce: 4, sign: 'door' }],
    maxAlive: 16, batch: 3,
  };
}
