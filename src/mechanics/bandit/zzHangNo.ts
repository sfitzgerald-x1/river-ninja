// @ts-nocheck
import { BANDIT_KING } from '../shared/tuning';
import { supportedAt } from './common';
import { BanditKing, KING_H, KING_R } from './king';
export const K = (what) => { const P = BanditKing.prototype, own = P.treads;
  P.treads = what === 'no rule' ? function (c, f, x, z) { return supportedAt(c.physics, f, x, z, KING_R, KING_H, BANDIT_KING.walkMaxDrop); } : function (c, f, x, z, h) { return h || own.call(this, c, f, x, z, h); };
  console.log(`[mut] ${what}`); };
