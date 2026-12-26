// The scenes of the sound page as data (where, who else, which keys on which step), and the stage they play on: one Sim that is put
// back in place before each. The page and the test run the same code. Nothing here knows a sound: the simulation emits its events
// and the engine hears them.
import type { Heard, SoundName } from '../../audio';
import { BarredGates } from '../../core/barredGates';
import type { AbilityId, Action, Actor, EnemySpawn, InputState, Level, NinjaClass, SimContext } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { GateController } from '../../core/gates';
import { emptyInput } from '../../core/input';
import { forwardFromYaw, norm3, sub3, yawOf, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { ShrineTracker, dropInFlightProjectiles, healAtShrine, resumePlayer } from '../../game/resume';
import { forgetSquads } from '../../mechanics/enemies';
import { forgetWhites } from '../../mechanics/phantom';
import { isEnemyActor, type EnemyActor } from '../../mechanics/shared/enemy';
import { fireField } from '../../mechanics/shared/fire';
import { CHEST, PlaceFinder, RUN, WALK, type Place, type PlaceKey } from './places';

/** All numbers are simulation steps (60 a second). */
export interface Act {
  steps: number;
  /** the stick: x right, y forward, as seen along the scene's yaw */
  stick?: { from: number; to: number; x: number; y: number }[];
  keys?: { key: Action; at: number; hold: number }[];
}
/** Counted from the start of the scene. */
export interface Script extends Act {
  /** counted from the step on which the enemy announces his first blow, a fort's gate stands shut or the hurt boss enters his next phase;
   *  `steps` above is then only the longest the scene waits for it */
  then?: Act;
  /** … or from the step on which the knight sets his foot down for the so many-th time, if he announces nothing before */
  treads?: number;
  /** walk up to the enemy whenever he is more than 2 m off; once he has fallen press no more, and end a second later */
  after?: true;
  /** he looks at the enemy all the time: the stick is meant from there, though the enemy walks round him */
  faces?: true;
}
export interface Cast {
  id: number;
  class: NinjaClass;
  /** m straight ahead of the player, facing him; a place that names his spot (`Place.foe`) goes before it */
  ahead: number;
  /** … or with his back to him */
  back?: true;
  /** the step on which he knows of the player (as by a blow); without it he has to find out */
  wakes?: number;
  /** so many steps the fight counts as old when he takes notice: the clock of the simulation goes on by them, for one who keeps a spell for later */
  fights?: number;
}
/** The boss of the place, from his own post. */
export interface Boss {
  wakes: number;
  /** steps after his gate has shut */
  leaves?: number;
  /** the step on which his health falls to this share of it, by the hook the Bandit King's own tests use (`debugSetHpFrac`); what he makes of it
   *  is his own */
  hurt?: { at: number; to: number };
}
export interface Scene {
  id: string;
  part: Part;
  name: string;
  sounds: SoundName[];
  place: PlaceKey;
  cast?: Cast;
  boss?: Boss;
  /** the steps on which the one it casts is lifted so many m off the ground, once he has stood on it; the fall is his own. (In the game a knight falls only
   *  in his leaps on summer's tower in the temple garden, and this level has no garden) */
  drops?: { at: number; from: number }[];
  /** his for this scene only */
  power?: AbilityId;
  /** the drawn camera stands this far to the side (radians), where he would hide what is to be seen. The scene itself does not know. */
  aside?: number;
  /** falls for as long as the scene is on; without it, it is dry. Only heard, not drawn. */
  weather?: Heard['weather'];
  /** ends standing in a sound that lasts: the page and the test go on for 2 s */
  lasts?: true;
  /** It is played so many times in a row, each from its beginning and without a pause (1 if left out): only so one hears that no two are alike. */
  rounds?: number;
  script(p: Place): Script;
}

const s = (seconds: number): number => Math.round(seconds / FIXED_DT);
/** Straight on for the length of the place, 3 s at most, then half a second of standing. */
const straight = (speed: number) => (p: Place): Script => {
  const to = 10 + Math.min(s(3), Math.floor((p.length - 0.6) / speed / FIXED_DT));
  return { steps: to + s(0.5), stick: [{ from: 10, to, x: 0, y: 1 }] };
};

/** For as long as the place says, one key held or none, then half a second of standing. */
const timed = (key?: Action) => (p: Place): Script => {
  const hold = s(p.takes!);
  return { steps: 10 + hold + s(0.5), stick: [{ from: 10, to: 10 + hold, x: 0, y: 1 }], keys: key && [{ key, at: 10, hold }] };
};

/** Held a little longer than the second it takes to charge (COMBAT.chargeFull), then let go. */
const CHARGED: Script = { steps: 12 + 64 + s(1), keys: [{ key: 'attack', at: 12, hold: 64 }] };

/** Bent low, four seconds, then half a second of standing */
const SNEAKING = (): Script => ({ steps: 10 + s(4.5), stick: [{ from: 10, to: 10 + s(4), x: 0, y: 1 }], keys: [{ key: 'sneak', at: 2, hold: 10 + s(4.5) }] });

/** To the end of the place, and there he stands. */
const walk = (speed: number) => (p: Place): Script => {
  const to = 10 + Math.round(p.length / speed / FIXED_DT);
  return { steps: to + s(0.7), stick: [{ from: 10, to, x: 0, y: speed / RUN }] };
};

/** To the end of the place, and there he stands and listens for so many seconds: two of the season's birds call meanwhile. */
const listens = (seconds: number) => (p: Place): Script => ({ ...walk(WALK)(p), steps: s(seconds) });

/** m a knight walks from one step to the next, at the most: 3.2 m/s (HEAVY.walkSpeed) while the player is beyond his leash, 3.6 (HEAVY_V2.walkSpeed) within it, up to 8 % more
 *  by his id, for the 23 simulation steps between two of his. */
const TREAD = 23, PACE = { far: 1.33, near: 1.49 };
/** He walks up from where the place puts him, and the player stands. It ends when a step has been heard out and the next would fall: as long as he is on this
 *  ground, and before he is near enough to announce a blow. */
const comes = (ground: 'earth' | 'stone' | 'wood', name: string, id: number): Scene => ({
  id: `knight-${ground}`, part: 'game', name, sounds: [`heavy-step-${ground}`], place: `knight-${ground}`, rounds: 3, aside: 0.35, cast: { id, class: 'heavy', ahead: 17.5, wakes: 14 },
  script: (p) => ({ steps: 400, treads: p.length > 16.5 ? Math.floor(p.on! / PACE.far) : Math.floor(Math.min(p.on!, p.length - 7) / PACE.near), then: { steps: TREAD } }),
});

/** He stands with his back to the player and falls from the two heights of his leaps in the garden: 1.2 m, onto a higher platform, and 4.7 m, onto a lower one. */
const lands = (ground: 'earth' | 'stone' | 'wood', name: string, id: number): Scene => ({
  id: `lands-${ground}`, part: 'game', name, sounds: [`heavy-step-${ground}`], place: ground === 'earth' ? 'open' : ground === 'stone' ? 'stone-clear' : ground, rounds: 3, aside: 0.35, cast: { id, class: 'heavy', ahead: ground === 'stone' ? 6 : 5, back: true }, // (free of the next stone of the bridge's arch, which would push him aside)
  drops: [{ at: 40, from: 1.2 }, { at: 140, from: 4.7 }], script: () => ({ steps: 230 }),
});

/** Where a scene stands on the page: under one of three headings, or below them, where only ?next shows it: the sounds still to be made, and those
 *  he has been asked about and has not answered yet. */
export type Part = 'new' | 'kept' | 'game' | 'next' | 'waits';
export const PARTS: readonly { id: Part; title: string }[] = [
  { id: 'new', title: 'New: please choose, or say what to change' },
  { id: 'kept', title: 'Kept: you liked these' },
  { id: 'game', title: 'The sounds of the game' },
  { id: 'next', title: 'Next: the picture is ready, the sound is not' },
  { id: 'waits', title: 'Waits for his answer' },
];

/** Out of the sorcerer's sight he throws one star, on step 5: struck from hiding, a sorcerer begins his first spell 2 s after it (SORCERER.shaken), and
 *  by what the player has done meanwhile he chooses it. No dice: who has stood still gets the ring, who has kept moving on one patch the cage. */
const STAR_FIRST = { key: 'throw' as const, at: 5, hold: 3 };

/** In the order of the page: a scene's number is its place in this list. An enemy's scene ends as soon as his blow has been heard: its last sound,
 *  at its slowest (6 %), is over by then, for with an enemy up the picture and the sound stop there. */
export const SCENES: readonly Scene[] = [
  { id: 'bar-lift', part: 'game', name: 'The bar lifts', sounds: ['bar-lift'], place: 'bars', rounds: 3, script: () => ({ steps: s(3.3) }) },
  // (the boss leaves a second after the gate has shut, before a first blow can reach the player)
  { id: 'gate', part: 'game', name: "The fort's gate", sounds: ['gate-swing', 'gate-shut', 'gate-open'], place: 'fort', rounds: 3, boss: { wakes: 20, leaves: 60 }, script: () => ({ steps: 400, then: { steps: 60 + s(1.8) } }) },
  // (he comes with one heart less: what the game says at a shrine is that it heals him)
  { id: 'shrine', part: 'game', name: 'He reaches a shrine', sounds: ['shrine'], place: 'shrine', rounds: 5, aside: 0.6, script: (p) => ({ ...walk(WALK)(p), steps: walk(WALK)(p).steps + s(1.2) }) },
  { id: 'berserk', part: 'game', name: 'Berserk', sounds: ['berserk-start', 'cry-player', 'berserk-on'], place: 'open', rounds: 3, power: 'berserk', lasts: true,
    script: () => ({ steps: 30 + s(4), keys: [{ key: 'ability1', at: 30, hold: 2 }, { key: 'attack', at: 80, hold: 2 }, { key: 'attack', at: 130, hold: 2 }] }) },
  // His court is his: he takes notice at once, and is hurt before his first blow. The player runs aside while that one comes, and the picture stops
  // when the cry (1.45 s) is over.
  { id: 'cry-king', part: 'game', name: 'The Bandit King cries out', sounds: ['cry-king'], place: 'court', rounds: 3, aside: 0.35, boss: { wakes: 1, hurt: { at: 20, to: 0.6 } },
    script: () => ({ steps: 120, then: { steps: 95, stick: [{ from: 36, to: 80, x: 1, y: 0 }] } }) },
  { id: 'phase-step', part: 'game', name: 'Phase, a step', sounds: ['phase-out', 'phase-in'], place: 'level', rounds: 5, power: 'phase',
    script: () => ({ steps: 170, stick: [{ from: 20, to: 40, x: 0, y: 1 }, { from: 90, to: 110, x: 0, y: 1 }], keys: [{ key: 'ability3', at: 30, hold: 2 }, { key: 'ability3', at: 100, hold: 2 }] }) },
  { id: 'phase-still', part: 'game', name: 'Phase, standing', sounds: ['phase-still', 'phase-on'], place: 'open', power: 'phase', lasts: true, script: () => ({ steps: 40 + s(4), keys: [{ key: 'ability3', at: 40, hold: 2 }] }) },
  // (1.75 s for the last level; no 'breath-out', which has a scene of its own, and no 'fire-zone': his fire leaves no burning ground, ABILITY.fire.burn is 0)
  { id: 'breath-held', part: 'game', name: "Dragon's Breath, held", sounds: ['breath-charge', 'breath-charge-2', 'breath-charge-3', 'breath-burst'], place: 'blast', power: 'fire', script: () => ({ steps: 20 + s(2.6) + s(2.1), keys: [{ key: 'ability2', at: 20, hold: s(2.6) }] }) },
  { id: 'stream', part: 'game', name: 'Towards a small stream', sounds: ['stream'], place: 'stream', lasts: true, script: walk(WALK) },
  { id: 'river', part: 'game', name: 'Towards a river', sounds: ['river'], place: 'river', lasts: true, script: walk(WALK) },
  { id: 'waterfall', part: 'game', name: 'Towards a waterfall', sounds: ['waterfall-far', 'waterfall-near'], place: 'waterfall', lasts: true, script: walk(RUN) },
  { id: 'campfire', part: 'game', name: 'Towards a camp fire', sounds: ['campfire'], place: 'campfire', aside: 0.6, lasts: true, script: walk(WALK) },
  { id: 'wind-bamboo', part: 'game', name: 'Wind in the bamboo', sounds: ['wind-bamboo'], place: 'bamboo', lasts: true, script: walk(WALK) },
  { id: 'wind-leaves', part: 'game', name: 'Wind in the leaves', sounds: ['wind-leaves'], place: 'leaves', lasts: true, script: walk(WALK) },
  // (with its single calls: they come by chance, so the scene does not promise them)
  { id: 'spring', part: 'game', name: 'Spring', sounds: ['season-spring'], place: 'spring', lasts: true, script: listens(10) },
  { id: 'summer', part: 'game', name: 'Summer, in the forest', sounds: ['season-summer'], place: 'summer', lasts: true, script: listens(32) },
  { id: 'village', part: 'game', name: 'Summer, in the village', sounds: ['season-summer'], place: 'village', lasts: true, script: listens(16) },
  { id: 'autumn', part: 'game', name: 'Autumn', sounds: ['call-autumn'], place: 'autumn', script: listens(26) },
  // From 6 m he comes with the drawn blade: 0.5 s after the warning his line is fixed, 0.9 s after it he runs along it. The player leaves it in between.
  { id: 'foe-long', part: 'game', name: 'A ronin’s long blade', sounds: ['ronin-draw', 'foe-swing-long'], place: 'open', rounds: 5, aside: 0.6, cast: { id: 9906, class: 'wanderer', ahead: 6, wakes: 20 },
    script: () => ({ steps: 480, faces: true, then: { steps: 98, stick: [{ from: 33, to: 54, x: 1, y: 0 }] } }) },
  // (the red one's cut falls 0.42 s after the warning)
  { id: 'foe-short', part: 'game', name: 'A red ninja strikes', sounds: ['warn-light', 'foe-swing'], place: 'open', rounds: 5, aside: 0.6, cast: { id: 9903, class: 'blade', ahead: 3, wakes: 20 },
    script: () => ({ steps: 300, then: { steps: 50, stick: [{ from: 6, to: 40, x: 0, y: -1 }] } }) },
  // (a white one is gone as soon as he has seen him, and stands somewhere else 0.8 s later: there he announces his leap, 0.8 s before it cuts)
  { id: 'foe-white', part: 'game', name: 'A white ninja leaps at him', sounds: ['phase-out', 'phase-in', 'warn-light', 'foe-swing'], place: 'open', rounds: 5, aside: 0.6, cast: { id: 9921, class: 'phantom', ahead: 7, wakes: 20 },
    script: () => ({ steps: 400, then: { steps: 74, stick: [{ from: 34, to: 62, x: 1, y: 0 }], keys: [{ key: 'dodge', at: 38, hold: 3 }] } }) },
  // (2.6 m: farther than 3 m he would thrust. Overhead or sideways is the toss of his own dice, which his id seeds: 9904 starts overhead, 0.8 s after the warning)
  { id: 'foe-above', part: 'game', name: 'The knight strikes from above', sounds: ['warn-heavy', 'foe-overhead'], place: 'open', rounds: 5, aside: 0.6, cast: { id: 9904, class: 'heavy', ahead: 2.6, wakes: 14 },
    script: () => ({ steps: 300, then: { steps: 78, stick: [{ from: 24, to: 40, x: 0, y: -1 }], keys: [{ key: 'dodge', at: 26, hold: 3 }] } }) },
  // (9914's dice begin with the sweep, 0.7 s after the warning)
  { id: 'foe-heavy', part: 'game', name: 'The knight strikes wide', sounds: ['warn-heavy', 'foe-swing-heavy'], place: 'open', rounds: 5, aside: 0.6, cast: { id: 9914, class: 'heavy', ahead: 2.6, wakes: 14 },
    script: () => ({ steps: 300, then: { steps: 78, stick: [{ from: 24, to: 40, x: 0, y: -1 }], keys: [{ key: 'dodge', at: 26, hold: 3 }] } }) },
  lands('earth', 'The knight lands on earth', 9922),
  lands('stone', 'The knight lands on stone', 9923),
  lands('wood', 'The knight lands on wood', 9924),
  // (14 m is as far as a knight sees one he does not know of: HEAVY.visionRange. The shout is over before he is near enough to announce anything. From afar that is always the
  // thrust, which reaches 7 m: 0.6 s of warning, in which he hardly turns any more, a lunge of 0.2 s and the cut. The player leaves its line in between, and the swing is heard out)
  { id: 'voice-knight', part: 'game', name: 'The knight comes at you', sounds: ['heavy-roar', 'heavy-step-earth', 'warn-heavy', 'foe-swing-heavy'], place: 'charge', cast: { id: 9918, class: 'heavy', ahead: 14, wakes: 14 },
    script: () => ({ steps: 400, then: { steps: 100, stick: [{ from: 20, to: 44, x: 1, y: 0 }] } }) },
  // (18 m: he runs at 7.8 m/s until his rush reaches the player, at 11 m, and only then announces it, some 1.4 s after he took notice: a warning turns a roar down, so it is
  // heard first. His first attack is always the rush (berserker.ts, choose: "THE LESSON"). He turns onto the player for the whole 0.65 s of the warning and fixes his line only
  // as he starts: the player leaves it then, and he needs 0.7 s to get there)
  { id: 'voice-berserker', part: 'game', name: 'A berserker comes at you', sounds: ['berserker-roar', 'warn-light'], place: 'charge', rounds: 3, cast: { id: 9913, class: 'berserker', ahead: 18, wakes: 20 },
    script: () => ({ steps: 300, then: { steps: 85, stick: [{ from: 36, to: 54, x: 1, y: 0 }] } }) },
  comes('earth', 'The knight comes over earth', 9915),
  comes('stone', 'The knight comes over stone', 9916),
  comes('wood', 'The knight comes over wood', 9917),
  // No archer draws at one who has just come before he has moved 3 m (shared/arrival.ts), so he runs up first, to 16 m. The draw takes 0.9 s, for its
  // last 0.25 s her aim is fixed: only then he steps aside, and a metre and a half is enough.
  { id: 'bow', part: 'game', name: 'An archer shoots, the arrow passes', sounds: ['bow-draw', 'bow-release', 'arrow-pass'], place: 'range', rounds: 5, aside: 0.35, cast: { id: 9907, class: 'archer', ahead: 20, wakes: 34 },
    script: () => ({ steps: 400, stick: [{ from: 4, to: 34, x: 0, y: 1 }], then: { steps: 115, stick: [{ from: 42, to: 54, x: 1, y: 0 }] } }) },
  // (who has not yet stood still for a second when his first charge begins gets the bolts: nine, in three threes 0.65 s from one to the next, the first 1.7 s
  // after the warning. They turn after him and need 0.7 s to get there: a step aside for each three, as it comes near)
  { id: 'fan', part: 'game', name: 'The sorcerer’s bolts of fire', sounds: ['cast-charge', 'fireball'], place: 'duel', rounds: 5, aside: 0.35, cast: { id: 9908, class: 'sorcerer', ahead: 10, wakes: 10 },
    script: () => ({ steps: 300, then: { steps: 245, stick: [130, 169, 208].map((from) => ({ from, to: from + 18, x: 1, y: 0 })) } }) },
  // (her three leave 1.2 s after the warning, 0.6 s apart, each for where he stands then: a step aside for each, always the same way, for they come back)
  { id: 'lights', part: 'game', name: 'The sorceress’s lights', sounds: ['cast-light', 'light-throw'], place: 'duel', rounds: 5, aside: 0.35, cast: { id: 9911, class: 'sorceress', ahead: 12, wakes: 10 },
    script: () => ({ steps: 300, then: { steps: 182, stick: [88, 125, 165].map((from) => ({ from, to: from + 14, x: 1, y: 0 })) } }) },
  // She keeps it for a fight that is 8 s old (SORCERESS.wave.first): this one counts as 7.5 s old when it begins, and what she then does is all her own.
  { id: 'wave', part: 'game', name: 'The petal wave', sounds: ['petal-swell', 'petal-wave'], place: 'wave', rounds: 5, aside: 0.35, cast: { id: 9912, class: 'sorceress', ahead: 14, wakes: 10, fights: s(7.5) },
    script: () => ({ steps: 300, then: { steps: 190, stick: [{ from: 20, to: 120, x: 0, y: -1 }] } }) },
  { id: 'breath', part: 'game', name: "Dragon's Breath", sounds: ['breath-out'], place: 'blast', rounds: 5, power: 'fire', script: () => ({ steps: 25 + s(1.8), keys: [{ key: 'ability2', at: 25, hold: 2 }] }) },
  { id: 'sneak', part: 'game', name: 'Sneaking on earth', sounds: ['sneak-earth'], place: 'earth', script: SNEAKING },
  { id: 'sneak-wood', part: 'game', name: 'Sneaking over wood', sounds: ['sneak-wood'], place: 'wood', script: SNEAKING },
  { id: 'sneak-stone', part: 'game', name: 'Sneaking on stone', sounds: ['sneak-stone'], place: 'stone', script: SNEAKING },
  { id: 'sneak-snow', part: 'game', name: 'Sneaking through snow', sounds: ['sneak-snow'], place: 'snow', script: SNEAKING },
  { id: 'brush-sneak', part: 'game', name: 'Sneaking through the brush', sounds: ['rustle-sneak', 'sneak-earth'], place: 'brush', aside: 0.6, script: SNEAKING },

  // (it lights 1.2 s after the warning, where he stood as it began; he is out by then and sees it close)
  { id: 'fire-ring', part: 'game', name: 'The sorcerer’s ring of fire', sounds: ['fire-ring'], place: 'duel', rounds: 5, aside: 0.35, cast: { id: 9909, class: 'sorcerer', ahead: 10, back: true },
    script: () => ({ steps: 400, keys: [STAR_FIRST], then: { steps: 108, stick: [{ from: 34, to: 62, x: 1, y: 0 }] } }) },
  // To and fro across his line of sight, never toward him, until he casts; then he stands, and the circle that went along with him rises round him. (Over
  // before the bolts that follow come down: that costs the slowest take a tenth of a second of its fading end)
  { id: 'fire-rain', part: 'game', name: 'The sorcerer’s cage of fire', sounds: ['fire-rain'], place: 'cage', rounds: 5, aside: 0.35, cast: { id: 9910, class: 'sorcerer', ahead: 10, back: true },
    script: () => ({
      steps: 400, keys: [STAR_FIRST],
      stick: [30, 50, 90, 130, 170, 210, 250].map((from, i, l) => ({ from, to: l[i + 1] ?? 290, x: i % 2 ? -0.6 : 0.6, y: 0 })),
      then: { steps: 150, stick: [{ from: 0, to: 150, x: 0, y: 0 }] },
    }) },

  { id: 'brush', part: 'game', name: 'Running through the brush', sounds: ['rustle'], place: 'brush', aside: 0.6, script: straight(RUN) },
  // (Space let go after 6 steps: a full jump comes down at 13.7 m/s, which is no soft landing)
  { id: 'jump', part: 'game', name: 'Jump and a soft landing', sounds: ['jump', 'land-soft'], place: 'level', script: (p) => ({ ...straight(RUN)(p), keys: [{ key: 'jump', at: 55, hold: 6 }] }) },
  { id: 'fall', part: 'game', name: 'A hard landing', sounds: ['land-hard'], place: 'drop', script: (p) => { const to = 20 + Math.ceil(p.length / RUN / FIXED_DT); return { steps: to + s(1), stick: [{ from: 20, to, x: 0, y: 1 }] }; } },
  { id: 'roll', part: 'game', name: 'A roll', sounds: ['roll'], place: 'level', script: () => ({ steps: 150, stick: [{ from: 10, to: 125, x: 0, y: 1 }], keys: [{ key: 'dodge', at: 30, hold: 3 }, { key: 'dodge', at: 80, hold: 3 }] }) },
  { id: 'star-wood', part: 'game', name: 'Shuriken into wood', sounds: ['shuriken-throw', 'shuriken-wood'], place: 'trunk', script: () => ({ steps: 130, keys: [{ key: 'throw', at: 25, hold: 3 }, { key: 'throw', at: 70, hold: 3 }] }) },
  { id: 'star-stone', part: 'game', name: 'Shuriken into stone', sounds: ['shuriken-stone'], place: 'wall', script: () => ({ steps: 130, keys: [{ key: 'throw', at: 25, hold: 3 }, { key: 'throw', at: 70, hold: 3 }] }) },
  { id: 'strike', part: 'game', name: 'The blade strikes', sounds: ['sword-swish', 'hit-body'], place: 'open', aside: 0.6, cast: { id: 9901, class: 'blade', ahead: 3, wakes: 2 },
    script: () => ({ steps: 240, after: true, keys: Array.from({ length: 11 }, (_, i) => ({ key: 'attack' as const, at: 16 + i * 20, hold: 2 })) }) },
  // The press itself is a light cut, and 5 m are out of its reach; the charged blow steps up to 2 m and reaches 3.8 m. The red has his back to him,
  // so that he does not come at him while he charges. The blow does not kill: the scene ends while he reels.
  { id: 'charged', part: 'game', name: 'The charged blow', sounds: ['sword-swish-heavy', 'hit-body-heavy'], place: 'open', aside: 0.6, cast: { id: 9905, class: 'blade', ahead: 5, back: true }, script: () => CHARGED },
  { id: 'swing', part: 'game', name: 'Sword through the air', sounds: ['sword-swish'], place: 'open', script: () => ({ steps: 140, keys: [20, 40, 61].map((at) => ({ key: 'attack' as const, at, hold: 2 })) }) },
  { id: 'charged-air', part: 'game', name: 'The charged stroke in the air', sounds: ['sword-swish-heavy'], place: 'open', script: () => CHARGED },
  { id: 'earth', part: 'game', name: 'Running on earth', sounds: ['step-earth'], place: 'earth', script: straight(RUN) },
  { id: 'wood', part: 'game', name: 'Running over wood', sounds: ['step-wood'], place: 'wood', script: straight(RUN) },
  { id: 'stone', part: 'game', name: 'Running on stone', sounds: ['step-stone'], place: 'stone', script: straight(RUN) },
  { id: 'snow', part: 'game', name: 'Running through snow', sounds: ['step-snow'], place: 'snow', script: straight(RUN) },
  { id: 'dense', part: 'game', name: 'Thick undergrowth', sounds: ['step-earth', 'rustle'], place: 'dense', script: timed() },
  { id: 'water', part: 'game', name: 'Wading', sounds: ['step-water'], place: 'water', script: timed() },
  { id: 'skim', part: 'game', name: 'Running over water', sounds: ['step-skim'], place: 'skim', script: timed('sprint') },
  // An alert heavy turns every light cut from his front as long as he has begun nothing of his own, and for the 0.4 s after he takes notice he
  // begins nothing (heavy.ts, alertFlourish). He is told on step 8 and the cut is pressed on step 12; then the player steps out of reach.
  { id: 'steel', part: 'game', name: 'Steel on steel', sounds: ['blade-on-blade'], place: 'open', cast: { id: 9902, class: 'heavy', ahead: 2.2, wakes: 8 },
    script: () => ({ steps: 125, keys: [{ key: 'attack', at: 12, hold: 2 }], stick: [{ from: 46, to: 95, x: 0, y: -1 }] }) },

  // (he stands: his steps would only be in the way)
  { id: 'rain', part: 'next', name: 'Rain', sounds: ['rain'], place: 'open', weather: 'rain', lasts: true, script: () => ({ steps: s(3) }) },
  { id: 'storm', part: 'next', name: 'Storm', sounds: ['storm'], place: 'open', weather: 'storm', lasts: true, script: () => ({ steps: s(3) }) },
];

/** The journey's own enemies and battles leave the level. After the renderers' `init`: they read the camps from the same list. */
export function emptyLevel(level: Level): void {
  level.spawns.enemies = [];
  level.battles = undefined;
}

const retire = (a: Actor, ctx: SimContext): void => (a as Actor & { retire?(ctx: SimContext): void }).retire?.(ctx);

export class SceneStage {
  readonly sim: Sim;
  readonly player: ReturnType<typeof components.createPlayer>;
  readonly finder: PlaceFinder;
  readonly places = new Map<PlaceKey, Place | null>();
  scene: Scene | null = null;
  place: Place | null = null;
  /** steps done in this round of the scene */
  k = 0;
  /** which round it is, from 1 */
  round = 1;
  /** Each time a round after the first has been set up, before its first step. */
  onRound: (() => void) | null = null;
  /** steps of the rounds before this one */
  private gone = 0;
  /** the time of the step now running (hit-stop makes it shorter): the renderers' event clock */
  stepDt = FIXED_DT;
  private script: Script = { steps: 0 };
  private foe: EnemyActor | null = null;
  /** the step on which the enemy was first seen down */
  private fellAt = Infinity;
  /** the step on which the enemy first announced a blow or the knight had come so many steps, the fort's gate stood shut, or the hurt boss entered his next phase */
  private cue = Infinity;
  /** THE KNIGHT'S STEPS. heavy.ts says no `footstep`: they come from his boots as they are drawn, as in the game. Where nothing is drawn (the tests) the
   *  stage says them for him, every 0.38 s. */
  private treads = 0;
  private treadIn = 0;
  private drawn = false;
  /** The game's own gate controllers, each for the one gate it has a scene for. Built once: they never stop listening. */
  gates: GateController | null = null;
  barred: BarredGates | null = null;
  /** what the barred gate's controller complained of */
  readonly faults: string[] = [];
  /** the game's own memory of the shrines he has reached: a fresh one for each time the scene is played */
  private shrines: ShrineTracker | null = null;
  private slowT = 0;
  private slowScale = 1;

  constructor(readonly level: Level) {
    this.sim = new Sim(level, { activation: true });
    this.player = components.createPlayer(this.sim, level);
    this.finder = new PlaceFinder(level, this.sim.physics);
    // (the page hands his view on to the sound: the scene's weather goes with it)
    const view = this.player.view.bind(this.player);
    this.player.view = () => Object.assign(view(), { weather: this.scene?.weather });
    this.sim.events.on('timeScale', (e) => {
      this.slowScale = e.scale;
      this.slowT = e.duration;
    });
    this.sim.events.on('enemyTelegraph', (e) => {
      if (this.cue === Infinity && e.enemyId === this.scene?.cast?.id) this.cue = this.k;
    });
    this.sim.events.on('footstep', (e) => {
      if (e.id === this.scene?.cast?.id) this.trod();
    });
    this.sim.events.on('bossPhase', (e) => {
      if (this.cue === Infinity && this.scene?.boss?.hurt && e.enemyId === this.foe?.id && e.phase > 1) this.cue = this.k;
    });
  }

  placeOf(scene: Scene): Place | null {
    let p = this.places.get(scene.place);
    if (p === undefined) {
      this.places.set(scene.place, (p = this.finder.find(scene.place)));
      if (p) this.control(p);
    }
    return p;
  }

  /** The controllers read time, actors, player and physics from the running simulation, but the level as it was BUILT, with this one gate:
   *  who has to fall for it, or whose fight shuts it, stands in the list that `emptyLevel` takes away. None of those is in the simulation,
   *  which to a barred gate is a court whose keepers have fallen. */
  private control(p: Place): void {
    const { sim, level } = this, enemies = [...this.finder.roster];
    const seen = (part: Partial<Level>): Sim => Object.create(sim, { level: { value: { ...level, spawns: { ...level.spawns, enemies }, ...part } } }) as Sim;
    const note = (m: string): void => void this.faults.push(m);
    if (p.fort && !this.gates) this.gates = new GateController(seen({ forts: [p.fort] }), { swing: true });
    if (p.barred && !this.barred) this.barred = new BarredGates(seen({ barredGates: [p.barred] }), { warn: note, error: note });
    this.clearWay();
  }

  /** No gate is solid outside its own scene, as before there were any controllers here. */
  private clearWay(): void {
    const ph = this.sim.physics;
    if (ph.dynamicSolids().length) ph.setDynamicSolids([]);
  }

  /** This round has been played. */
  get over(): boolean {
    return this.k >= Math.min(this.script.steps, this.fellAt + s(1), this.cue + (this.script.then?.steps ?? Infinity));
  }
  /** The scene has: its last round is over. */
  get done(): boolean {
    return this.round >= (this.scene?.rounds ?? 1) && this.over;
  }
  /** since the scene's start, over all its rounds */
  get seconds(): number {
    return (this.gone + this.k) * FIXED_DT;
  }
  /** An enemy still stands at the end: the picture has to stop, or the fight would go on by itself. */
  get foeUp(): boolean {
    return !!this.foe?.alive();
  }

  /** The stage as at this scene's start, whatever was on it. False: this level has no place for it. */
  reset(scene: Scene): boolean {
    if (!this.begin(scene)) return false;
    this.round = 1;
    this.gone = 0;
    return true;
  }

  /** The next round, at once: the stage as at its start once more. */
  private again(scene: Scene): void {
    this.gone += this.k;
    this.begin(scene);
    this.round++;
    this.onRound?.();
  }

  private begin(scene: Scene): boolean {
    const p = this.placeOf(scene);
    if (!p) return false;
    const { sim, player } = this;
    const ctx = sim.context(emptyInput(), FIXED_DT);
    const gone = sim.actors.filter((a) => a !== player);
    for (const a of gone) retire(a, ctx); // (a boss in his fight: his gate opens)
    sim.actors.splice(0, sim.actors.length, player); // (in place: `ctx` holds the same list)
    forgetSquads(sim.physics);
    forgetWhites(sim.physics);
    dropInFlightProjectiles(sim);
    fireField(sim.physics).clear(ctx);
    components.forgetKills(gone.map((a) => a.id));
    if (this.barred && (p.barred || this.barred.openedIds().length)) {
      // (as after a death: it bars again and begins to count anew, and the renderer draws it barred)
      const shut = this.barred.reset([]);
      if (shut.length) sim.events.emit('worldReset', { shut, refilled: [] });
    }
    this.clearWay();
    // (kills in a row make his blade stronger; only a blow he takes ends the row, so here it has to be told)
    const streak = (player as unknown as { combat?: { streak?: { count: number } } }).combat?.streak;
    if (streak) streak.count = 0;
    player.clearAbilities?.(); // (also ends one that still works)
    resumePlayer(player, p.pos, ctx); // (its `playerRespawn` also clears the marks on the ground and in the air)
    (player as unknown as { teleport(pos: Vec3, ctx: SimContext, yaw?: number): void }).teleport(p.pos, ctx, p.yaw);
    if (scene.power) player.grantAbility?.(scene.power);
    if (p.barred) sim.physics.setDynamicSolids([...this.barred!.solids()]);
    if (p.fort) this.gates!.refresh();
    this.shrines = p.shrine ? new ShrineTracker([p.shrine], sim.physics) : null;
    if (p.shrine) player.keepHearts?.(player.maxHp() - 1);
    this.slowT = 0;
    this.stepDt = FIXED_DT;
    this.scene = scene;
    this.place = p;
    this.script = scene.script(p);
    this.k = 0;
    this.treads = this.treadIn = 0;
    this.foe = null;
    this.fellAt = this.cue = Infinity;
    const spawn = scene.cast ? this.spawnOf(scene.cast, p) : scene.boss && (p.boss ?? this.finder.roster.find((e) => e.id === p.fort?.bossSpawnId));
    this.level.spawns.enemies = spawn ? [spawn] : []; // (the sound asks the list what an enemy is, as in the game)
    if (spawn) {
      components.spawnSome(sim, this.level, [spawn]);
      this.foe = sim.actors.filter(isEnemyActor).find((a) => a.id === spawn.id) ?? null;
    }
    return true;
  }

  private spawnOf(c: Cast, p: Place): EnemySpawn {
    const f = forwardFromYaw(p.yaw);
    const x = p.pos.x + f.x * c.ahead, z = p.pos.z + f.z * c.ahead;
    return { id: c.id, kind: 'ninja', class: c.class, pos: p.foe ? { ...p.foe } : { x, y: this.sim.physics.groundHeight(x, z, p.pos.y + 1).y, z }, yaw: p.yaw + (c.back ? 0 : Math.PI), groupId: c.id };
  }

  /** One step; after the scene's end he stands. `prev` hears where everyone was before it (the picture glides between the two). */
  step(prev?: (id: number, pos: Vec3) => void): void {
    if (this.scene && this.over && !this.done) this.again(this.scene);
    if (prev) for (const a of this.sim.actors) prev(a.id, a.pos);
    const boss = this.scene?.boss;
    if (this.k === (this.scene?.cast ?? boss)?.wakes) this.foe?.notice(this.sim.context(emptyInput(), FIXED_DT), { ...this.player.pos }, 'hit');
    if (boss?.leaves !== undefined && this.k === this.cue + boss.leaves) this.dismiss();
    if (boss?.hurt && this.k === boss.hurt.at) (this.foe as (EnemyActor & { debugSetHpFrac?(share: number): void }) | null)?.debugSetHpFrac?.(boss.hurt.to);
    const lift = this.scene?.drops?.find((d) => d.at === this.k), up = this.foe?.view().grounded === false;
    if (lift && this.foe) this.foe.pos.y += lift.from;
    let scale = 1;
    if (this.slowT > 0) {
      this.slowT -= FIXED_DT;
      scale = this.slowScale;
    }
    this.stepDt = FIXED_DT * scale;
    this.sim.step(this.input(), this.stepDt);
    const cast = this.scene?.cast;
    if (cast?.fights && this.k === cast.wakes) this.sim.time += cast.fights * FIXED_DT;
    if (cast?.class === 'heavy' && !this.drawn) this.treadFor(this.foe);
    if (this.scene?.drops && !this.drawn && up && this.foe?.view().grounded && this.k > this.scene.drops[0].at) this.told(this.foe);
    // (after the simulation's step, as in the game)
    const fort = this.place?.fort;
    if (fort) {
      this.gates!.step();
      if (this.cue === Infinity && this.gates!.isClosed(fort.id)) this.cue = this.k;
    }
    if (this.place?.barred) this.barred!.step();
    // (as main.ts, stepShrines: the first reach of a shrine heals him, and that is said)
    const { player } = this;
    if (this.shrines?.step({ pos: player.pos, alive: player.alive(), grounded: player.view().grounded }, false)) healAtShrine(player, this.sim.events);
    this.k++;
    if (this.script.after && this.foe && !this.foe.alive()) this.fellAt = Math.min(this.fellAt, this.k);
  }

  private trod(): void {
    if (++this.treads === this.script.treads && this.cue === Infinity) this.cue = this.k;
  }
  /** In every picture: which boots of the scene's knight came down in it. The engine hears them by itself; here they are counted. (Not a landing: he is
   *  drawn with one as he is put on the stage) */
  bootDown(contacts: ReadonlyMap<number, readonly { landing: boolean }[]>): void {
    this.drawn = true;
    if (this.scene?.cast?.class === 'heavy' && contacts.get(this.scene.cast.id)?.some((c) => !c.landing)) this.trod();
  }
  private treadFor(knight: EnemyActor | null): void {
    if (!knight?.alive() || !knight.view().grounded || Math.hypot(knight.vel.x, knight.vel.z) <= 1 || (this.treadIn -= this.stepDt) > 0) return;
    this.treadIn = 0.38;
    this.told(knight);
  }
  private told(knight: EnemyActor): void {
    const { x, y, z } = knight.pos;
    this.sim.events.emit('footstep', { id: knight.id, pos: { x, y, z }, run: false, surface: this.sim.physics.groundHeight(x, z, y + 0.3).solid?.material ?? 'terrain' });
  }

  /** The enemy is taken out of the simulation as the game takes out a fort's living group after a death: a boss then gives up his fight, and
   *  his gate opens. (Not by a kill: that opens the way onward for good, and no renderer can draw it shut again.) */
  private dismiss(): void {
    const { foe, sim } = this;
    if (!foe) return;
    retire(foe, sim.context(emptyInput(), FIXED_DT));
    sim.actors.splice(sim.actors.indexOf(foe), 1);
    this.foe = null;
  }

  /** The keys of this step. The look is the scene's own, not the drawn camera's: a wide window must not change what happens. */
  private input(): InputState {
    const i = emptyInput(), p = this.place, pos = this.player.pos;
    if (!p) return i;
    const { after, faces, then } = this.script, k = this.k;
    const chase = after && this.foe?.alive() ? this.foe : null;
    const eyed = chase ?? (faces ? this.foe : null);
    const yaw = eyed ? yawOf(sub3(eyed.pos, pos)) : p.yaw;
    const chest = { x: pos.x, y: pos.y + CHEST, z: pos.z };
    i.cameraYaw = yaw;
    i.aimDir = p.target ? norm3(sub3(p.target, chest)) : forwardFromYaw(yaw);
    i.cameraPitch = Math.asin(i.aimDir.y);
    i.cameraPos = { x: chest.x - i.aimDir.x * 6, y: chest.y - i.aimDir.y * 6, z: chest.z - i.aimDir.z * 6 };
    if (this.over) return i;
    const acts: [Act, number][] = [[this.script, k], ...(then ? [[then, k - this.cue] as [Act, number]] : [])]; // (no cue yet: -Infinity, before every step)
    for (const [{ stick }, t] of acts) for (const m of stick ?? []) if (t >= m.from && t < m.to) i.move = { x: m.x, y: m.y };
    if (chase && k > 10 && Math.hypot(chase.pos.x - pos.x, chase.pos.z - pos.z) > 2) i.move = { x: 0, y: 1 };
    if (i.move.y > 0) i.down.forward = true;
    if (i.move.y < 0) i.down.back = true;
    for (const [{ keys }, t] of acts) for (const { key, at, hold } of keys ?? []) {
      if (at >= this.fellAt) continue;
      if (t >= at && t < at + hold) {
        i.down[key] = true;
        i.held[key] = (t - at + 1) * FIXED_DT;
        i.pressed[key] = t === at;
      } else if (t === at + hold) i.released[key] = true;
    }
    return i;
  }
}
