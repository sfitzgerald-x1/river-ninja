// @ts-nocheck
// COUNTER-CHECK, never to be merged: kingWade without `fromHere` (he walks a remembered way from its beginning, as today). The case "as the ground was, a player south of his fort" has to be red.
import { BanditKing } from './king';
import './kingWade.test';
BanditKing.prototype.fromHere = function (_c, way) { return way.map((q) => ({ ...q })); };
console.log('[mut] no fromHere');
