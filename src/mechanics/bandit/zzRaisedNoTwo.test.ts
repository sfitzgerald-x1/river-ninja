// @ts-nocheck
// COUNTER-CHECK, never to be merged: raisedPath's rows without the second question (today's two maps alone). Red have to be: up from four places, the three heights, two together, pacing, he comes
// down again, home. Green stay: under is not on, the watchtower.
import { BanditActor } from './bandit';
import './raisedPath.test';
BanditActor.prototype.askTwo = () => false;
console.log('[mut] no second map');
