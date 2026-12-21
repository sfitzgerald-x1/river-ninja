// THE HUNT TRIAL (trial-only; `rn/trial-hunt`, never merged): the user plays the hunt's two provisional options.
//   ?hunt=a (or absent) — the provisional defaults: waves 2 / lull 22 s / lullTravel 45 m, HUNT_STAND.after 3 s, the
//                         punish hold on (a hunter stands 1.1 s recovery + 3 s on foot after its cut: fighting back pays)
//   ?hunt=b             — the same with HUNT_STAND.after 0 (it stands its 1.1 s recovery, then may fade)
//   &trip=1             — THE SNARE on (HUNT_SNARE): a sprinter off the trails may be tripped by a chain (drawn for now
//                         as a low line of fire that never burns); absent / 0 = off
// The game shell makes ONE call, before the level's actors are made: `applyHuntTrial(params)`. It sets the hunt's mutable
// tunables (the bench's own) and answers the heart pips a player arriving at the forest has (6: the rows the user is
// comparing were taken at 6), or null when this is no trial start.
import { HUNT_PUNISH, HUNT_SNARE, HUNT_STAND, HUNT_WAVES } from './hunt';

export type HuntTrialOption = 'a' | 'b';
export interface HuntTrial {
  option: HuntTrialOption;
  /** heart pips to start with (null: the game's own) */
  startPips: number | null;
}

/** The trial's settings from the page's URL. Always sets the option's tunables (absent = a); `startPips` is 6 when the
 *  URL asks for the trial (`hunt=` present), else null. */
export function applyHuntTrial(params: URLSearchParams): HuntTrial {
  const option: HuntTrialOption = params.get('hunt') === 'b' ? 'b' : 'a';
  HUNT_WAVES.wave = 2;
  HUNT_WAVES.lull = 22;
  HUNT_WAVES.lullTravel = 45;
  HUNT_PUNISH.on = true;
  HUNT_STAND.after = option === 'b' ? 0 : 3;
  HUNT_SNARE.on = params.get('trip') === '1';
  return { option, startPips: params.has('hunt') ? 6 : null };
}
