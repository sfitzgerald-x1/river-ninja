import { Color, MathUtils } from 'three';

const lichen = new Color('#878858');

/** Paint the main stem of a hand-grown tree in place, without adding a
 * texture or changing the mesh. u follows a fibre up the trunk (radians),
 * h is height above the soil (metres). Keep knots and moss off the limbs. */
export function barkWash(rgb:number[], bark:Color, u:number, h:number, light:number) {
  const knot=2-2*Math.cos(u+.79)+.38*(h-1.98)**2;
  const groove=.51*Math.cos(8*u+.38*h)+.34*Math.sin(13*u-.4*h)+.15*Math.sin(21*u+1.3*h);
  const split=Math.sin(37*u+.46*Math.sin(6*u+h)+.18*h);
  const ridge=Math.sin(19*u+.67*Math.sin(h+u*8));
  const grain=.89+.53*groove+.4*ridge+.48*split+.2*Math.cos(7*u+3*h);
  const scar=1.5*Math.sin(36*knot)*Math.exp(-6*knot)-.63*Math.exp(-12*knot);
  const tone=Math.max(.045,grain+scar)*light;
  const moss=.55*MathUtils.smoothstep(groove-.77*h+.23*Math.sin(91*u),-.4,.45);
  const wet=tone*moss, dry=tone-wet;
  rgb.push(bark.r*dry+lichen.r*wet,bark.g*dry+lichen.g*wet,bark.b*dry+lichen.b*wet);
  return groove;
}
