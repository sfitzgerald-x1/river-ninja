// THE SORCERESS GUARDS THE FORTRESS GATE (the user's new plan, 2026-12-23): of the four gatekeepers (gatekeepers.ts) the sorcerer goes, and
// she hovers right before the gate, behind the ronin and the two reds, with two pieces of cover near her.
//
// A LATE STEP OF ITS OWN: the yard is built as it always was, then this takes out and puts in. So no id of anything else can move, and with the
// switch off the level is the same to the last record. Every change is in the stretch's `replaced` list (by 'the sorceress').
// NOTHING OF `SORCERESS` GOES INTO THE LEVEL ITSELF, only copies: a later step may move a level's boxes in place, and a shared one would move
// with every build of the same process.
import type { Level } from '../../core/contract';
import { box3, yawOf } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import type { PostStretchJob } from '../ascent/journey';
import { NORTH_LIFT } from '../northLift';
import type { StretchRecord } from '../stretch';
import { GATEKEEPERS, GATEKEEPERS_ON } from './gatekeepers';
import { STABLES } from './stables';

/** She stands in the sorcerer's place. OFF until the game can make her; it does nothing while `GATEKEEPERS_ON` is off */
export const SORCERESS_ON = { on: false };
const BY = 'the sorceress';
const POSTS = GATEKEEPERS.posts;

export const SORCERESS = {
  /** an id nobody had: the sorcerer's own is given to nobody (saves name the fallen) */
  id: 2259,
  /** right before the gate (its leaves stand at z 750), behind the other three */
  at: [30, 738],
  /** m over the ground, for the sight rows only: her real height is her class's */
  hangs: 3,
  /** she joins once the ronin has fallen, or both reds: whichever half of the three he beats first */
  joinsWhenFallen: [[POSTS.ronin.id], [POSTS.red1.id, POSTS.red2.id]],
  /** ... or when he comes this close to her post (m): he can't walk past her to the gate */
  joinsWithin: 4,
  /** the hay stack (1.6 m) that makes room for the bamboo: too low to hide him from somebody who hangs in the air */
  hay: { x0: 30, x1: 32.5, z0: 729.5, z1: 731 },
  /** HER COVER: one piece south of her, where the hay stood, and one to the west across the road. `h`: m over the highest ground under it, higher
   *  than a line from her to his head behind it. The shorter side is 1.5 m, the most a top that sheds may have (slideTop.ts) */
  covers: [
    { tag: 'stable-bamboo', material: 'wood', x0: 30, x1: 32.5, z0: 729.5, z1: 731, h: 3.2 },
    { tag: 'stable-lantern-house', material: 'stone', x0: 18, x1: 19.5, z0: 738, z1: 741, h: 2.6 },
  ],
  /** m each is let into the lowest ground under it: no gap on the slope */
  buried: 0.4,
  /** m between the places its ground is measured at, edges included */
  sample: 0.25,
} as const;

const only = <T>(what: string, found: readonly T[]): T => {
  if (found.length !== 1) throw new Error(`${BY}: ${found.length} of ${what} on this level (exactly one)`);
  return found[0];
};

/** (without the lifted valley there is no yard and nobody in it: `newValley.ts`) */
export const sorceressYardAfterStretch: PostStretchJob = (level, _parts, stretch) => {
  if (SORCERESS_ON.on && GATEKEEPERS_ON.on && NORTH_LIFT.on && stretch?.cuts.length) addSorceress(level, stretch);
};

function addSorceress(level: Level, stretch: StretchRecord): void {
  const S = SORCERESS;
  const replaced = (stretch.replaced ??= []);
  const hf = new Heightfield(level.terrain);
  const enemies = level.spawns.enemies;

  const sorcerer = only(`the sorcerer #${POSTS.sorcerer.id}`, enemies.filter((e) => e.id === POSTS.sorcerer.id));
  const ronin = only(`the ronin #${POSTS.ronin.id}`, enemies.filter((e) => e.id === POSTS.ronin.id));
  if (!ronin.ground?.length) throw new Error(`${BY}: the ronin has no ground to share with her`);
  if (enemies.some((e) => e.id === S.id)) throw new Error(`${BY}: id ${S.id} is taken`);
  const H = S.hay;
  const [tag, x0, z0, x1, z1] = only('the hay stack in STABLES.props', STABLES.props.filter((p) => p[0] === 'stable-hay' && p[1] === H.x0 && p[2] === H.z0 && p[3] === H.x1 && p[4] === H.z1));
  const hay = only('the hay stack', level.solids.filter(({ tag: t, box: { min, max } }) => t === tag && min.x === x0 && min.z === z0 && max.x === x1 && max.z === z1));

  // (counted before anything goes out, and over the ids earlier steps retired: none is ever used again)
  let id = 0;
  for (const s of level.solids) id = Math.max(id, s.id);
  for (const q of replaced) if (q.kind === 'solid') id = Math.max(id, Number(q.id));

  // OUT
  level.spawns.enemies = enemies.filter((e) => e !== sorcerer);
  replaced.push({ kind: 'enemy', id: sorcerer.id, by: BY, removed: true });
  level.solids = level.solids.filter((s) => s !== hay);
  replaced.push({ kind: 'solid', id: hay.id, by: BY, removed: true });

  // IN: THE SORCERESS, facing the road as the others do, on the ronin's ground. `joinsWhenFallen` and `joinsWithin` are all the level says about
  // when she joins: being struck needs no data, and what she does then is fight code
  const [x, z] = S.at, [fx, fz] = GATEKEEPERS.comesIn[0];
  level.spawns.enemies.push({
    id: S.id, leg: 4, kind: 'ninja', class: 'sorceress', groupId: GATEKEEPERS.group,
    pos: { x, y: hf.height(x, z), z },
    yaw: yawOf({ x: fx - x, y: 0, z: fz - z }),
    ground: ronin.ground.map((b) => ({ min: { ...b.min }, max: { ...b.max } })),
    joinsWhenFallen: S.joinsWhenFallen.map((ids) => [...ids]),
    joinsWithin: S.joinsWithin,
  });
  replaced.push({ kind: 'enemy', id: S.id, by: BY, added: true });

  // IN: HER COVER
  for (const c of S.covers) {
    let low = Infinity, high = -Infinity;
    const nx = Math.ceil((c.x1 - c.x0) / S.sample), nz = Math.ceil((c.z1 - c.z0) / S.sample);
    for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) {
      const y = hf.height(c.x0 + ((c.x1 - c.x0) * i) / nx, c.z0 + ((c.z1 - c.z0) * j) / nz);
      low = Math.min(low, y);
      high = Math.max(high, y);
    }
    level.solids.push({ id: ++id, leg: 4, box: box3(c.x0, low - S.buried, c.z0, c.x1, high + c.h, c.z1), material: c.material, tag: c.tag, climbable: false, slideTop: true });
    replaced.push({ kind: 'solid', id, by: BY, added: true });
  }
}
