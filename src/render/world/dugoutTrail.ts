import type { Level } from '../../core/contract';
import type { SnowLine } from './furrow';

/** A hint, never a route in Level.paths. The candles belong only to the live
 * dugout. Stop just inside the first canes; don't trace the way to the room. */
export function dugoutTrail(decor:Level['decor']):SnowLine|undefined {
  if (!decor.some(d=>d.kind==='routeMarker' && d.tag==='dugout-candle')) return;
  return {
    id:'forest-trail-buried', faint:true, surface:'earth', width:1.85,
    points:[[-37,650],[-37.8,651.3],[-38.5,652.6],[-38.8,653.1]].map(([x,z])=>({x,y:0,z})),
  };
}
