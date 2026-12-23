import type { TerrainData } from '../../core/contract';
import { BANDIT_MOAT, hasBanditMoat } from '../../world/banditMoat';

/** Paint the actual triangles, never a second cliff skin. Both ends of
 * each steep cell use the existing scarp channel; the shader rejects the
 * horizontal triangles on the crest and the neighbouring walkable banks. */
export function moatBanks(t:TerrainData, mask?:Uint8Array) {
  const {cols,rows,originX,originZ,cellSize:c}=t;
  if(originX> -28 || originZ> -140 || originX+c*(cols-1)< -28 || originZ+c*(rows-1)< -140 || !hasBanditMoat(t)) return;
  const paint=mask??new Uint8Array(cols*rows);
  for(const [west,south,east,north] of [...BANDIT_MOAT.steep,...BANDIT_MOAT.hillRock]) {
    const x0=Math.max(0,Math.ceil((west-originX)/c)), x1=Math.min(cols-1,Math.floor((east-originX)/c));
    const z0=Math.max(0,Math.ceil((south-originZ)/c)), z1=Math.min(rows-1,Math.floor((north-originZ)/c));
    for(let j=z0;j<=z1;j++) for(let i=x0;i<=x1;i++) paint[j*cols+i]=255;
  }
  return paint;
}
