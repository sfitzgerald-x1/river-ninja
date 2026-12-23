// Measuring only, never merged: how far the real player gets with the slope cure, from one start (the falls).
// The settings must be there before the shared search is loaded: it reads them once, at its start.
import { env } from './valleyKit';

Object.assign(env, {
  FS: '1',
  PHASE: '1',
  RUNS: '8',
  STEP: '3',
  LOOSEX: '6',
  ROUNDS: '10',
  TMAX: '3000',
  X0: '-130',
  AREA: '-140,30',
  LOOSE: '-130,-55,-140,30',
  START: '-72,-46',
  HIGH: '-90,45,-118,10',
  GOALS: 'the fall lip:-90,-32;above the fall:-100,-30',
});
await import('./reachGrow.test');
