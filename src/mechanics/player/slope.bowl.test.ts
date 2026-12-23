// Measuring only, never merged: how far the real player gets with the slope cure, from one start (the bowl in the east).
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
  LOOSE: '-95,140,745,985',
  BARS: '',
  START: '119,809',
  GOALS: 'the drill yard, behind gate 1:0,805;the garden:-20,868;the terrace:-27,885;the forecourt:0,920;the ridge north of the ward:71,901;the cliff top east:135,809;the cliff top south:118,780',
});
await import('./reachGrow.test');
