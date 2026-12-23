// Measuring only, never merged: how far the real player gets with the slope cure, from one start (the garden, middle).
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
  X0: '-95',
  AREA: '740,985',
  OPEN: 'Shogun:door',
  BARS: '1,2,3',
  START: '-20,868',
  LOOSE: '-5,45,820,985',
  GOALS: 'the forecourt:0,920;the low ground north-west:-65,903;the ridge north of the ward:71,901',
});
await import('./reachGrow.test');
