import { Rng, type Vec3 } from '../../core/math';

import type { Card } from './entranceWind';

const colors = [0x792b19, 0xa3230e, 0xdc3210, 0xe7500d, 0xff7810, 0xffad1a, 0xf4b442];

export function autumnWind(point: Vec3, duration: number, card: Card): void {
  const rng = new Rng(245);
  for (let i = 0; i < 2600; i++) {
    const wake = i >= 2300, curl = i >= 2100 && !wake;
    const side = rng.range(-1, 1), edge = side ** 2;
    // Only the upper tufts share a spin phase, so their peaks travel
    // sideways while the dense middle stays filled through a full turn.
    const ridge = 1.96 - .95 * edge ** 2 + .18 * Math.sin(8 * side) + .1 * Math.cos(15 * side);
    const height = wake ? rng.range(.22, .63) : curl ? ridge + rng.range(-.23, .13) : rng.range(.12, ridge);
    const angle = curl ? 10 * side + rng.range(-.85, .85) : rng.range(-Math.PI, Math.PI);
    const size = wake ? rng.range(.11, .31) : rng.range(.22, .49);
    // Slower leaves peel off behind the shoulders as the front bows into the garden.
    const delay = wake ? duration * rng.range(0, .18) : 0;
    const life = (duration - delay) * rng.range(wake ? .62 : .86, 1);
    card(3, point.x + side * rng.range(2.55, 3), point.y + height, point.z + rng.range(-.5, .5), delay,
      side * (wake ? rng.range(3, 7) : rng.range(2.6, 3.4)), wake ? rng.range(-.25, .1) : rng.range(-.18, .25),
      wake ? rng.range(3, 6) : rng.range(8.6, 10.6) - 2.3 * edge, life, rng.pick(colors), 1, size, size, angle);
  }
}
