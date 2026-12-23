// Measuring only, never merged: how far the real player gets with the slope cure, from one start (the ground before the palace).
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
  START: '28,780',
  GOALS: 'the low strip z 795 to 821:-45,808;the low ground z 833 to 868:-53,848;the low ground z 871 to 933:-65,903;the clifftop south:-49,761;the drill yard:0,805;the audience hall:-35,850',
});
await import('./reachGrow.test');
