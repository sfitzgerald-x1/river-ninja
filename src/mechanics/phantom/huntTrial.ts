// THE HUNT TRIAL (trial-only; `rn/trial-hunt`, never merged): the user plays the hunt's two provisional options.
//   ?hunt=a (or absent) — the provisional defaults: waves 2 / lull 22 s / lullTravel 45 m, HUNT_STAND.after 3 s, the
//                         punish hold on (a hunter stands 1.1 s recovery + 3 s on foot after its cut: fighting back pays)
//   ?hunt=b             — the same with HUNT_STAND.after 0 (it stands its 1.1 s recovery, then may fade)
//   &trip=              — THE CHAIN (HUNT_SNARE) across an off-trail sprinter's line (the Mechanics Lead's ruling 5):
//                         absent or 1 = on, 1 pip a trip (the forest's default, with or without ?hunt=) · 0 = no chain ·
//                         2 = 2 pips, at most one chain every 30 s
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
  const trip = params.get('trip');
  HUNT_SNARE.on = trip !== '0';
  HUNT_SNARE.damage = trip === '2' ? 2 : 1;
  HUNT_SNARE.rearm = trip === '2' ? 30 : 0;
  return { option, startPips: params.has('hunt') ? 6 : null };
}
