// THE CROWDS OF THE GARDEN's BATTLE, the level's side: where each season's fodder stands, comes from and comes back from (the user, 2026-12-24: "greatly increase the fodder enemies in each season",
// "the spring platform feels like it should have a ton of enemies", "bandits and archers on the walk - a mix of both 50/50", "I want the fodder enemies to restore basically when one of the main
// enemies falls"; the rules: the Mechanics Lead's garden-battle.md, section 0). WHO MAY ATTACK, AND WHEN, is the runner's. Read by nobody yet: the runner for waves comes next, and spring is first.
import type { Level } from '../../../core/contract';
import type { Box3, Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { doorPlaces, doorTag } from './gardenDoors';
import { GARDEN_PLAN as P, type P2 } from './gardenPlan';
import { MAPLE_HALL } from './mapleHallData';
import { palaceLift } from './graph';

/** One of the crowd: `post`, his feet where he stands from the start or runs to; `from`: behind the door, for those who come later. */
export interface CrowdMember { id: number; class: 'bandit' | 'archer' | 'blade'; post: Vec3; yaw: number; from?: Vec3; by?: Vec3[] }
/** Where somebody comes from who is not there yet: `at` he appears, unseen, and leaves by `exit`; `sign`: what is seen there before (3 s, the runner's). */
export interface CrowdHide { id: string; at: Vec3; exit: Vec3; maxAtOnce: number; sign: 'bamboo' | 'wood' | 'sand' | 'ice' | 'bridge' | 'wall' | 'door'; /** from `at` to `exit`, over these */ by?: Vec3[]; /** (tideForm) */ apart?: number; pairs?: true; /** as `Battle.hides` */ cover?: { trunks: { x: number; z: number }[]; behind: [number, number] } }
/** HOW A TIDE STANDS as it comes out of a hiding place: for each of its `n`, [m beside the middle, m behind the front], along the way out. Side by side, or two behind two: the first and the last at the back, for they fan
 *  out to the outer sides, and so nobody crosses another's way. */
export const tideForm = ({ apart = 1.6, pairs }: Pick<CrowdHide, 'apart' | 'pairs'>, n = 4): [number, number][] =>
  Array.from({ length: n }, (_, k) => (pairs ? [(k < n / 2 ? -0.5 : 0.5) * apart, k === 0 || k === n - 1 ? 1.2 : 0] : [(k - (n - 1) / 2) * apart, 0]));
/** `crowd`: the eighteen of the walk, nine bows and nine bandits (`bandits`). `refill`: who comes back, once, as the Butcher falls: each for one of the first crowd (`for`), to his post, out of the door. `mains`: the Butcher, and the
 *  lieutenant, who comes as he falls */
/** ... `storm`: the three reds who burst out of the gate with the first three bandits, over and above all other reds. `company`: everybody of the first crowd and they, in the order they are called: whoever is behind the first fifteen comes as there is room.
 *  `late`: the bows among those: they come over the north wall, as the ones who return do */
export interface GardenCrowd { storm: CrowdMember[]; company: number[]; late: number[]; refill: { members: CrowdMember[]; for: number[]; from: string[] }; bandits: number[]; mains: number[]; crowd: CrowdMember[]; hides: CrowdHide[]; maxAlive: number; /** the seven tides (SPRING_TIDES), and their archers */ tides: { of: number[][]; from: string[]; or: (string | null)[]; opening: number; entrance: true; lastManSec: number; breathSec: number; breathHoldsBows: true; half: { from: number; allFallen: number[] } }; bows: number[]; batch: number }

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
/** SPRING's SIX TIDES, seven until the user had played them with breaks between (27 Dec: "the waves last a bit too long, maybe trim 1 wave"): the fourth is gone, 3166 to 3168 and the archer 3357, the last before the second half (the user, 25 Dec: "for all of the seasons, there should be recurring tides of ninja enemies"; "when the 3 ninjas appear, they should instantly fan out so they cant be easily soloed - and add a fourth member that is
 *  either a white ninja or an archer"; of summer's first, filmed: "Yes, that's it"; the table: garden-tides.md). Each three reds and a white or an archer in turn, out of the gate and over the north wall in turn, one tide after the other
 *  (`Battle.acts[].tides`); from the fourth on (SPRING_HALF) only once the Butcher has fallen, and the lieutenant comes with that one. THE FIRST IS THE GATE's STORM as the entrance shows it (the user, 25 Dec: "Yes, that's it", "but include 3
 *  ninjas with the 3 bandits"): its three run out with the bandits, and its white follows as there is room, the one tide that may be split (the captain). They take the place of the 28 reds who came by the fallen, by the Butcher's half and at
 *  his fall. Of those seven are gone (3169, 3270, 3274 to 3278); the four whites and three archers are new here.
 *  OVER THE WALL only two places let four come down side by side with 6 m of clear lawn before them, of every metre from x 62 to 104: the plan's own F1 and F2 (the captain, 26 Dec: F2, F1, F2). `or`: if he stands right there, the other one */
export const SPRING_TIDES: readonly { reds: readonly number[]; fourth: number; /** the fourth is an archer; else a white */ bow?: true; from: string; or?: string }[] = [
  { reds: [3283, 3284, 3285], fourth: 3352, from: 'spring-door' }, { reds: [3160, 3161, 3162], fourth: 3356, bow: true, from: 'spring-wall-2', or: 'spring-wall-1' },
  { reds: [3163, 3164, 3165], fourth: 3353, from: 'spring-door' },
  { reds: [3170, 3171, 3172], fourth: 3354, from: 'spring-door' }, { reds: [3173, 3174, 3175], fourth: 3358, bow: true, from: 'spring-wall-2', or: 'spring-wall-1' },
  { reds: [3271, 3272, 3273], fourth: 3355, from: 'spring-door' },
];
/** the first tide of the second half, from 0 */
const SPRING_HALF = 3;
/** by class: the storm's three (the first tide's), the other reds, the whites, the archers */
export const SPRING_IDS = { storm: SPRING_TIDES[0].reds, reds: SPRING_TIDES.slice(1).flatMap((t) => [...t.reds]), whites: SPRING_TIDES.filter((t) => !t.bow).map((t) => t.fourth), bows: SPRING_TIDES.filter((t) => t.bow).map((t) => t.fourth) } as const;
/** THE TWO WAYS OVER THE NORTH WALL: which of the plan's descents, and m from one to the next beside him. For the 3 s of their sign they crouch on the coping, 15 m up; then all four drop at once, by the wall's foot, `WALL_OUT` m out onto the lawn */
export const SPRING_WALLS: readonly { id: string; way: string; apart: number }[] = [{ id: 'spring-wall-1', way: 'F1', apart: 1.6 }, { id: 'spring-wall-2', way: 'F2', apart: 1.3 }];
export const WALL_OUT = 4;
/** [behind the gate's face, beside its middle, before the face, beside the middle]. SOMEBODY IS SEEN IN THE OPENING THE MOMENT IT BURSTS (the user: "The gates open with no enemies jumping out"): the first of every four stands
 *  on the middle line, right behind the leaves. These are 3 m wide each and swing inward: nearer than 1.42 m their ends would strike him, and 1.6 m beside the middle they hid whoever stood there and then went through him.
 *  The second, who runs out with him, stands beside, beyond the leaves' reach, so that both are seen; the fourth comes out behind the first */
const FILES: readonly { id: number; file: readonly [number, number, number, number] }[] = [
  { id: 3094, file: [1.5, 0, 5.4, -1.9] }, { id: 3095, file: [3.4, 1.6, 5.4, 1.9] }, { id: 3096, file: [3.4, -1.6, 3.4, -1.9] }, { id: 3097, file: [2.9, 0, 3.4, 1.9] },
  { id: 3123, file: [3.4, -1.6, 3.4, -1.9] }, { id: 3124, file: [3.4, 1.6, 3.4, 1.9] },
];

/** THE THREE REDS WHO STORM OUT WITH THE FIRST THREE BANDITS (the user, 25 Dec, of spring as he played it: "Yes, that's it", "but include 3 ninjas with the 3 bandits"): places as in FILES. The first runs behind the bandit on the middle line, the
 *  second behind the one to the south, the third between the middle and the northern one: right behind him he was hidden all the way (filmed). All three run past the bandits, so that six are seen. */
const STORM_FILES: readonly { id: number; file: readonly [number, number, number, number] }[] = [
  { id: 3283, file: [2.9, 0, 7.4, 0.9] }, { id: 3284, file: [4.9, 1.6, 6.6, 3.6] }, { id: 3285, file: [4.9, -0.7, 7.2, -0.9] },
];
/** WHO WAITS FOR THEM: sixteen may be up, and he, nine bows and six bandits already were. The three bows nearest the gate come a little later: one bow shoots at a time, so the six who stand there from the start keep the user's arrows as they were; the walk's
 *  three bandits stay, for they are the ones who press him within 4 to 5 s */
const LATE_BOWS: readonly number[] = [3129, 3131, 3127];
/** EVERY SECOND BOW ALONG THE WALK IS LEFT OUT (the captain, 26 Dec: with the seven tides the ordinary player won 6 of 20, and the archers took most of his hearts): from the west end 3088, 3130, 3089, 3126 and 3129 stay, so it is manned
 *  from end to end. Whoever would come back for one of the four stays away too. Their posts stay in BOWS, and the others keep their numbers */
export const OFF_THE_WALK: readonly number[] = [3125, 3128, 3127, 3131];

/** Spring's crowd on the finished level, or null if the garden is not built. */
export function springCrowd(level: Level): GardenCrowd | null {
  if (!level.solids.some((s) => s.tag === doorTag(1))) return null;
  const up = palaceLift(level), ph = new PhysicsWorld(level), floor = P.floor + up, D = doorPlaces().find((q) => q.group === 1)!;
  const door = { inside: { x: (D.inside.x0 + D.inside.x1) / 2, y: floor, z: (D.inside.z0 + D.inside.z1) / 2 }, out: { x: D.face - 4, y: floor, z: D.mid } };
  const on = ([x, z]: P2, top: number): Vec3 => ({ x, y: ph.groundHeight(x, z, top + up + 0.6).y, z });
  const toSeal = (p: Vec3) => Math.atan2((P.mark.x0 + P.mark.x1) / 2 - p.x, (P.mark.z0 + P.mark.z1) / 2 - p.z);
  const posted = (id: number, cls: 'bandit' | 'archer', at: P2, top: number): CrowdMember => { const post = on(at, top); return { id, class: cls, post, yaw: toSeal(post) }; };
  const all: CrowdMember[] = [
      ...BOWS.map((b) => posted(b.id, 'archer', b.at, b.top)),
      ...ON_THE_WALK.map((b) => posted(b.id, 'bandit', b.at, b.top)),
      ...FILES.map(({ id, file: [a, u, b, v] }): CrowdMember => {
        const from = { x: G.x + a, y: floor, z: G.z + u }, out = { x: G.x - 1, y: floor, z: G.z + u }, up2 = UP_THE_STAIRS[id];
        return up2 ? { id, class: 'bandit', yaw: WEST, from, by: [out, on(up2.foot, P.floor), on(up2.head, MID)], post: on(up2.post, MID) } : { id, class: 'bandit', yaw: WEST, from, by: [out], post: { x: G.x - b, y: floor, z: G.z + v } };
      }),
    ];
  // (new numbers: the runner and the heal for a kill know everybody by his own. They wait in the room behind the door and run to the post of the one they stand for)
  const FIRST_NEW = 3132, stays = (_: CrowdMember, i: number): boolean => !OFF_THE_WALK.includes(all[i].id), crowd = all.filter(stays), back = all.map((m, i): CrowdMember => {
    const [a, u] = FILES[i % 4].file; // (four abreast at most, each from a place of his own, straight out before he turns)
    return { ...m, id: FIRST_NEW + i, post: { ...m.post }, from: { x: G.x + a, y: floor, z: G.z + u }, by: [{ x: G.x - 1, y: floor, z: G.z + u }, { x: door.out.x, y: floor, z: G.z + u }] };
  }).filter(stays);
  const bandits = crowd.filter((m) => m.class === 'bandit').map((m) => m.id);
  const storm = STORM_FILES.map(({ id, file: [a, u, b, v] }): CrowdMember => ({ id, class: 'blade', yaw: WEST, from: { x: G.x + a, y: floor, z: G.z + u }, by: [{ x: G.x - 1, y: floor, z: G.z + u }], post: { x: G.x - b, y: floor, z: G.z + v } }));
  const first = FILES.slice(0, 3).map((f) => f.id), follow = FILES.slice(3).map((f) => f.id);
  const late = LATE_BOWS.filter((id) => !OFF_THE_WALK.includes(id)), company = [...BOWS.map((b) => b.id).filter((id) => !LATE_BOWS.includes(id) && !OFF_THE_WALK.includes(id)), ...ON_THE_WALK.map((b) => b.id), ...first, ...follow, ...late]; // (the storm's three are the first tide's: they come with the entrance, before `follow`)
  return {
    mains: [3081, 3098], crowd, bandits, storm, company, late,
    refill: { members: back, for: crowd.map((m) => m.id), from: ['spring-door'] },
    // (`breathSec`, the captain, 27 Dec, as in autumn: a tide falls, then for 3 s nobody new shows a sign or comes, from any source)
    // (THE BUTCHER is there from the first second: the opening ends with his leap (the user, 25 Dec: "his card should show at the end of the shogun to gate opening sequence, it ends with him leaping"))
    tides: { of: SPRING_TIDES.map((t) => [...t.reds, t.fourth]), from: SPRING_TIDES.map((t) => t.from), or: SPRING_TIDES.map((t) => t.or ?? null), opening: 1, entrance: true, lastManSec: 3, breathSec: 3, breathHoldsBows: true, half: { from: SPRING_HALF, allFallen: [3081] } }, bows: [...SPRING_IDS.bows],
    hides: [{ id: 'spring-door', at: { ...door.inside }, exit: { ...door.out }, maxAtOnce: 4, sign: 'door' }],
    maxAlive: 16, batch: 3,
  };
}

/** SUMMER: TAKE THE TOWER, AND BE BESIEGED ON IT (the user: "the summer tower should be defended and then seiged when the enemies are cleared from the tower by enemies hiding in the woods"; "Seige starts after the blue knight
 *  is engaged at the top. Includes 2 more archers, and 2 white ninjas"). `guards`: the two reds beside the knight on the top. `siege`: who comes out of the wood and the bamboo, wherever the runner says (so nobody has a place of
 *  his own behind them), and the two whites, who rise by themselves; the sorcerer comes with them. `refill`: once, as the first of the knight and the sorcerer falls: each for one of the siege (`for`). `top`: feet on the
 *  tower's top; the terraces lie under its corners, so its floor counts. `hold`: the knight and his guards keep the tower until the player's feet are in it (the Mechanics Lead: 40 m* about the tower, in the west only 30: the
 *  ground before summer's door stays outside, or whoever watches the entrance there would wake him). `leaps`: the knight's three, up and down, and no others; he comes in over them, from the foot to `stand`: he stays where he lands on the top, at its edge toward the seal, in sight from there */
/** `terrace`: the platform below the top; the two are the knight's while he holds his tower. `anywhere`: he is engaged wherever a blow falls, and the sorcerer is silent wherever the player is while the knight lives */
export interface SiegeCrowd { mains: number[]; caster: number; guards: CrowdPost[]; /** the six tides (SUMMER_TIDES), and their archers */ tides: { of: number[][]; from: string[]; or: string[]; /** s in which a tide's last man has neither warned nor been hit, and the next comes without waiting for him: less than the 4 s nobody may be left alone (the Mechanics Lead) */ lastManSec: number; breathSec: number; half: { from: number; allFallen: number[] } }; bows: number[]; hides: CrowdHide[]; leaps: { low: Vec3; high: Vec3 }[]; stand: Vec3; top: Box3; terrace: Box3; anywhere: Box3; hold: Box3; /** s after summer has opened the siege comes wherever the player stands: no resting place at the tower's foot (the captain, 25 Dec) */ anywaySec: number; maxAlive: number }
export interface CrowdPost { id: number; from: Vec3; post: Vec3; yaw: number }
const run = (a: number, n: number): number[] => Array.from({ length: n }, (_, i) => a + i);
export const SIEGE_IDS = {
  guards: run(3222, 2), reds: run(3224, 9), whites: run(3236, 2), bows: [3238],
  back: { reds: run(3243, 9), whites: [3253], bows: run(3254, 2) },
} as const;
/** THE SIX HIDING PLACES, on every side of the tower but the south, where it stands too near to the wall. SEARCHED on the built level (25 Dec, for tides of four): level, dry, off the paths, at least three trunks and canes within 4 m, and
 *  room for all four, with a hand's breadth to spare, there and for the first 4 m toward the tower; of those the nearest to where the threes came out. `apart`: m from one to the next beside him, where 1.6 finds no room; `pairs`: two behind
 *  two (southwest: of the whole side the only spot where all four stand dry) */
const SIEGE_HIDES: readonly { id: string; at: P2; sign: 'wood' | 'bamboo'; apart?: number; pairs?: true }[] = [
  { id: 'summer-west', at: [64.5, 845.25], sign: 'bamboo' }, { id: 'summer-southwest', at: [80.75, 835.5], sign: 'bamboo', apart: 1.2, pairs: true }, { id: 'summer-north', at: [82, 858.5], sign: 'bamboo' },
  { id: 'summer-southeast', at: [100.5, 836.5], sign: 'wood', apart: 1.3 }, { id: 'summer-east', at: [105, 843.75], sign: 'wood' }, { id: 'summer-northeast', at: [107.5, 854.5], sign: 'wood', apart: 1.3 },
];

/** SUMMER's SIX TIDES, eight until the user had played them with breaks between (27 Dec: "summer's waves go on for too long"): the last before the knight's fall and the first after it are gone, 3233 to 3235, 3239 to 3242 and 3252 (the user, 25 Dec: "for all of the seasons, there should be recurring tides of ninja enemies"; "when the 3 ninjas appear, they should instantly fan out so they cant be easily soloed - and add a fourth
 *  member that is either a white ninja or an archer"; the table is the Mechanics Lead's, garden-tides.md). Nobody new: 18 of the wood's reds, and the whites and archers who used to come apart from them, as fourths in turn. Each tide
 *  out of another hiding place than the one before, THE ARCHERS' FROM THE SIDES WITH A LINE TO THE TOWER's TOP (measured, the best spot within 12 m: west 20 % of it, north 16, northeast 12; southwest 10, southeast and east 4); one after the other (`Battle.acts[].tides`), and from the fourth on (SUMMER_HALF) only once the knight has fallen */
export const SUMMER_TIDES: readonly { reds: readonly number[]; fourth: number; from: string; or: string }[] = [
  { reds: SIEGE_IDS.reds.slice(0, 3), fourth: SIEGE_IDS.whites[0], from: 'summer-southeast', or: 'summer-north' }, { reds: SIEGE_IDS.reds.slice(3, 6), fourth: SIEGE_IDS.bows[0], from: 'summer-west', or: 'summer-northeast' },
  { reds: SIEGE_IDS.reds.slice(6, 9), fourth: SIEGE_IDS.whites[1], from: 'summer-southwest', or: 'summer-east' },
  { reds: SIEGE_IDS.back.reds.slice(0, 3), fourth: SIEGE_IDS.back.bows[0], from: 'summer-northeast', or: 'summer-west' },
  { reds: SIEGE_IDS.back.reds.slice(3, 6), fourth: SIEGE_IDS.back.whites[0], from: 'summer-southeast', or: 'summer-north' }, { reds: SIEGE_IDS.back.reds.slice(6, 9), fourth: SIEGE_IDS.back.bows[1], from: 'summer-west', or: 'summer-northeast' },
];
/** (`or`: the other place, if he stands within 12 m of her own exit as the sign goes up; in 29 of 40 fights the second tide came out on top of him. As far from her own as there is one, never a neighbour's own or other place, and the archers' again
 *  only from the west, the north or the northeast) */
/** the first tide of the second half, from 0 */
const SUMMER_HALF = 3;

/** SUMMER's FIRST WAVE, THE EIGHT OUT OF ITS GATE (the user, 25 Dec, of the entrance's film with four: "Even more of them", "yes this is it, but have it be 8 ninjas out the gate"). As in autumn's room (AUTUMN_ROOM): `u` beside the
 *  gate's middle line, `back` m behind the room's middle, `through` where he passes the opening, `to` [beside, before the face] where he stops, `after` s from the opening. The four added to the first four are crowd (`fodder`) */
export const SUMMER_ROW: readonly { id: number; u: number; back: number; through: number; to: P2; after: number; fodder?: true }[] = [
  { id: 3092, u: -0.55, back: -0.5, through: -0.55, to: [-1, 6.6], after: 0.55 }, { id: 3093, u: 0.55, back: -0.5, through: 0.55, to: [1, 6.6], after: 0.65 },
  { id: 3279, u: -0.55, back: 0.5, through: -0.55, to: [-2.6, 5.2], after: 0.85, fodder: true }, { id: 3280, u: 0.55, back: 0.5, through: 0.55, to: [2.6, 5.2], after: 0.95, fodder: true },
  { id: 3090, u: -1.65, back: -0.5, through: -1.5, to: [-4, 3.9], after: 1.15 }, { id: 3091, u: 1.65, back: -0.5, through: 1.5, to: [4, 3.9], after: 1.25 },
  { id: 3281, u: -1.65, back: 0.5, through: -1.5, to: [-5.4, 2.7], after: 1.45, fodder: true }, { id: 3282, u: 1.65, back: 0.5, through: 1.5, to: [5.4, 2.7], after: 1.55, fodder: true },
];
/** Summer's crowd on the finished level, or null if the garden is not built. */
export function summerCrowd(level: Level): SiegeCrowd | null {
  if (!level.solids.some((s) => s.tag === doorTag(2))) return null;
  const up = palaceLift(level), ph = new PhysicsWorld(level), I = SIEGE_IDS, [TX, TZ] = P.tower.at, top = P.tower.platforms[2], [cx, cz] = top.at;
  const ground = (x: number, z: number): Vec3 => ({ x, y: ph.groundHeight(x, z, P.floor + up + 1.2).y, z });
  const hides = SIEGE_HIDES.map(({ id, at: [x, z], sign, ...form }): CrowdHide => {
    const d = Math.hypot(TX - x, TZ - z);
    return { id, at: ground(x, z), exit: ground(x + ((TX - x) / d) * 3, z + ((TZ - z) / d) * 3), maxAtOnce: 4, sign, ...form };
  });
  // (where they land beside him in the entrance; a step in from there they stand guard)
  const guards = P.tower.leaps[2].reds.map(([x, z], i): CrowdPost => {
    const d = Math.hypot(cx - x, cz - z), y = top.top + up, post = { x: x + ((cx - x) / d) * 0.8, y, z: z + ((cz - z) / d) * 0.8 };
    return { id: I.guards[i], from: { x, y, z }, post, yaw: Math.atan2((P.mark.x0 + P.mark.x1) / 2 - post.x, (P.mark.z0 + P.mark.z1) / 2 - post.z) };
  });
  /** a platform, for feet on it: its floor counts, a leap over it too, the one below it not */
  const on = (k: 1 | 2): Box3 => { const { at: [x, z], r, top: y } = P.tower.platforms[k]; return { min: { x: x - r, y: y + up - 0.5, z: z - r }, max: { x: x + r, y: y + up + 3, z: z + r } }; };
  const leaps = P.tower.leaps.map(({ from, to }, i) => ({ low: { x: from[0], y: (i ? P.tower.platforms[i - 1].top : P.floor) + up, z: from[1] }, high: { x: to[0], y: P.tower.platforms[i].top + up, z: to[1] } }));
  return {
    mains: [3110, 3105], caster: 3105, guards, hides, anywaySec: 35, maxAlive: 16,
    tides: { of: SUMMER_TIDES.map((t) => [...t.reds, t.fourth]), from: SUMMER_TIDES.map((t) => t.from), or: SUMMER_TIDES.map((t) => t.or), lastManSec: 3, breathSec: 3, half: { from: SUMMER_HALF, allFallen: [3110] } }, bows: [...I.bows, ...I.back.bows],
    leaps,
    stand: { ...leaps[2].high },
    hold: { min: { x: TX - 30, y: P.floor + up - 1, z: TZ - 40 }, max: { x: TX + 40, y: top.top + up + 10, z: TZ + 40 } },
    top: on(2), terrace: on(1),
    // (everywhere he can be in summer, the strip round its ground, the entrance's landing and a leap over the tower's top among it)
    anywhere: { min: { x: P.bounds.x0 - 8, y: P.floor + up - 4, z: P.bounds.z0 - 8 }, max: { x: P.bounds.x1 + 8, y: top.top + up + 20, z: P.bounds.z1 + 20 } },
  };
}

/** AUTUMN: HER WAVE, AND WHO COMES OUT FROM BEHIND IT (the user, 24 Dec: the Sorceress comes from behind the gate, rises and casts a wave of leaves, and her fighters "pour out from behind" it), IN FIVE TIDES (the user, 25 Dec: "for all of
 *  the seasons, there should be recurring tides of ninja enemies"; the rule and the table: the Mechanics Lead's garden-tides.md; seven at first, until he had played it: "the fodder enemies never stop on the autumn fight", the captain 1ff77a40; and then "add one last wave of enemies - I got that win on the first try", 41cd7a42). `reds`: 15 of them, three to a tide, in the tides' order; `whites` and `bows`: the fourths, in turn. SHE STANDS BY
 *  until `ladyAt` reds are down, and only then her three wisps rise. All but the pagoda's four archers are fodder; her wisps are the game's `GardenWisps` */
export const AUTUMN_IDS = {
  reds: [3108, 3109, ...run(3256, 4), ...run(3260, 6), ...run(3359, 3)], whites: [3106, 3107, 3363], bows: run(3339, 2),
  /** at so many fallen reds the Lady, who stands by until then, joins. Set on 25 Dec to make autumn harder (the test players had won twelve of twelve in 37 s); on 28 Dec the user played her new pace and kept the nine */
  ladyAt: 9,
  /** ... or as this tide comes out, whichever is first (the captain: she must not stand by for longer than 20 s; on the wider ground the ninth red fell at 21 to 22 s, the third tide came at about 11.5; with the break after each tide at 17 to 25) */
  ladyWith: 3,
} as const;
/** THE FIVE, each out of another place than the one before. `from`: its own; `or`: its other, if he stands too near to its own or could see them come into being there (`Battle.acts[].tides.or`). The first two come with the entrance, from two
 *  sides: out of the gate behind her wave, and from the shore. The third comes out of the gate again: over the bridge it takes five seconds more, and she would stand by for longer than the captain's 20 s. THE ARCHERS always from the shore, where the lawn lies open before them. MEASURED from 24 places the bench's player really stood in, on the drawn picture (26 Dec): behind the
 *  shore's two maples all four are hidden from 24, behind the two pines beyond the bridge from 24, and 3 s later from 20 and 22 of 22; over the outer wall, the first idea, the maples' crowns hide whoever climbs down */
export const AUTUMN_TIDES: readonly { reds: readonly number[]; fourth: number; from: string; or?: string }[] = ([
  ['autumn-door'], ['autumn-shore'], ['autumn-door', 'autumn-bridge'], ['autumn-maples', 'autumn-shore'], ['autumn-hall', 'autumn-maples'],
] as const).map(([from, or], k) => ({ reds: AUTUMN_IDS.reds.slice(3 * k, 3 * k + 3), fourth: (k % 2 ? AUTUMN_IDS.bows : AUTUMN_IDS.whites)[k >> 1], from, ...(or ? { or } : {}) }));
/** AUTUMN's GHOSTS RISE IN AUTUMN (the captain, 25 Dec): on the lawn before the pagoda, under its maples, out of the fallen leaves; not by the pond, not on winter's snow, not in the pagoda. The first three as her entrance is over, the
 *  fourth is a place more. All within 10 m of the lawn's middle, at least 2 m from every trunk and 8 m from each other, so that they come from several sides. (The pond's shore keeps the plan's `wispsRise` for winter's hides) */
export const AUTUMN_RISE: readonly P2[] = [[17.2, 853.8], [14, 841], [P.pagoda[0] + 9, 849.5], [5.5, 857.5]];
/** ... AND NOWHERE ELSE (the Mechanics Lead c700e691): the lawn east of the pagoda, the strip before it, the maple wood in the west, round the hall there, not in it. One with no place here in his picture waits. Clear of the balcony, of the lake (from z 863) and of winter's ground
 *  (in the west from about z 855) */
export const AUTUMN_GHOST_AREAS: readonly { x0: number; z0: number; x1: number; z1: number }[] = [{ x0: P.pagoda[0] + 10.5, z0: 824.5, x1: 28, z1: 858 }, { x0: P.pagoda[0] - 10.5, z0: 844, x1: P.pagoda[0] + 10.5, z1: 850 }, ...[[-56, 824.5, -49.5, 850], [-39.5, 824.5, P.pagoda[0] - 10.5, 850], [-49.5, 844.5, -39.5, 850]].map(([x0, z0, x1, z1]) => ({ x0, z0, x1, z1 }))];
/** beside the gate's middle line: where each of the first tide stands in the room (`back`: m behind its middle), where he passes the opening, and [beside, before the face] where he stops, clear of the maple to the
 *  east. The two in the middle of the front row run first: they are seen in the first crack */
const AUTUMN_ROOM: readonly { u: number; back: number; through: number; to: P2 }[] = [
  { u: -0.55, back: -0.5, through: -0.55, to: [-1.2, 5.2] }, { u: 0.55, back: -0.5, through: 0.55, to: [1.2, 5.2] }, { u: -1.65, back: -0.5, through: -1.5, to: [-3, 4.4] }, { u: 1.65, back: -0.5, through: 1.5, to: [2.3, 2.6] },
];
export interface AutumnCrowd { /** the first tide's way out of the gate, in the entrance */ row: { id: number; u: number; back: number; through: number; to: P2; after: number }[]; reds: number[]; whites: number[]; bows: number[]; tides: { of: number[][]; from: string[]; or: (string | null)[]; opening: number; entrance: true; lastManSec: number; breathSec: number; endWithMains: true; lastAlways: true }; /** at how many fallen reds she joins */ ladyAt: number; hides: CrowdHide[]; maxAlive: number }
/** Autumn's crowd on the finished level, or null if the garden is not built. */
export function autumnCrowd(level: Level): AutumnCrowd | null {
  if (!level.solids.some((s) => s.tag === doorTag(3))) return null;
  const y = P.floor + palaceLift(level), D = doorPlaces().find((q) => q.group === 3)!, I = AUTUMN_IDS, ph = new PhysicsWorld(level), first = AUTUMN_TIDES[0];
  const ground = (x: number, z: number): Vec3 => ({ x, y: ph.groundHeight(x, z, y + 2).y, z });
  const behind = (near: number, far: number, ...trunks: P2[]): NonNullable<CrowdHide['cover']> => ({ trunks: trunks.map(([x, z]) => ({ x, z })), behind: [near, far] });
  return {
    row: [...first.reds, first.fourth].map((id, i) => ({ id, ...AUTUMN_ROOM[i], after: i < 2 ? 0 : 0.3 })), reds: [...I.reds], whites: [...I.whites], bows: [...I.bows],
    // (`breathSec` and `endWithMains`, the captain, 27 Dec, after the user had played it: a tide falls, then nobody new shows a sign for a while, 5 s at first, 3 since he asked for it "a touch quicker"; and when the Lady is down only the last tide still comes, `lastAlways`. What is on the lawn by then is still to be beaten)
    tides: { of: AUTUMN_TIDES.map((t) => [...t.reds, t.fourth]), from: AUTUMN_TIDES.map((t) => t.from), or: AUTUMN_TIDES.map((t) => t.or ?? null), opening: 2, entrance: true, lastManSec: 6, breathSec: 3, endWithMains: true, lastAlways: true }, ladyAt: I.ladyAt,
    hides: [
      { id: 'autumn-door', at: { x: D.mid, y, z: (D.inside.z0 + D.inside.z1) / 2 }, exit: { x: D.mid, y, z: D.face + 4 }, maxAtOnce: 4, sign: 'door' },
      // (out from behind the two maples on the lake's shore, opposite the gate: two behind each, in his line)
      { id: 'autumn-shore', at: ground(12.9, 864), exit: ground(13, 861), maxAtOnce: 4, sign: 'wood', cover: behind(0.8, 1.7, [10.9, 862.6], [14.8, 863.2]) },
      // (out of the maple hall, when its screens slide apart. If he stands before them, the last tide comes from behind the maples instead: from the west in every fight, the captain)
      { id: MAPLE_HALL.hide, at: ground(-43.7, 836), exit: ground(-36.5, 836), maxAtOnce: 4, sign: 'door' },
      // (behind two maples of the western wood, as by the shore)
      { id: 'autumn-maples', at: ground(-27.6, 848), exit: ground(-23.6, 848), maxAtOnce: 4, sign: 'wood', cover: behind(0.8, 1.7, [-26.2, 845.1], [-26.4, 851]) },
      // (behind the two pines beyond the red bridge, whose crest is too low to hide anybody; round the first of them on its far side, for they are led in straight lines, and over the bridge in the open)
      { id: 'autumn-bridge', at: ground(12.3, 891.5), exit: ground(5, 861), maxAtOnce: 4, sign: 'bridge', cover: behind(0.9, 1.8, [9.2, 889.6], [13, 892.5]), by: [ground(7.5, 892.5), ground(5, 885.5), ground(5, 873)] },
    ],
    // (the opening's two tides, the Lady and the six posted archers. Her wisps are not in it, the runner does not count them: THREE rise once she is free and no more, for nobody of the tides calls one by his fall; by then the opening has fallen, but for whoever is lost)
    maxAlive: 15,
  };
}
