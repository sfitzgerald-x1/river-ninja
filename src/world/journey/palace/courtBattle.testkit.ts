// For the tests of the court's fights: the journey with the court, its ground and its battle, whatever the switches ship as.
import type { Level } from '../../../core/contract';
import { buildJourney } from '../../ascent/journey';
import { TEMPLE_COURT_GROUND_ON } from '../../palaceGround';
import { placeCourtBattle } from './courtBattle';
import { TEMPLE_COURT_ON } from './templeCourt';

/** `battle: false`: the court with its eight as three ordinary groups (the control) */
export function courtLevel(seed = 1, battle = true): Level {
  const shipped = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on];
  TEMPLE_COURT_ON.on = TEMPLE_COURT_GROUND_ON.on = true;
  let level: Level;
  try { level = buildJourney(seed); } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on] = shipped; }
  if (battle) placeCourtBattle(level);
  return level;
}
