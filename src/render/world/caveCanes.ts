import { Rng } from '../../core/math';

/** A tangled apron in front of a continuous U of tall, almost parallel
 * culms. J13 looks straight down the cliff: carry both ends into the rock.
 * Plant with the existing spring solver, never a solid or a fade plane. */
export function caveCanes() {
  const rng = new Rng(704),
    depth = new Rng(656),
    roots: number[] = [];
  function row(ax: number, az: number, bx: number, bz: number) {
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.112);
    for (let i = 0; i < n; i++) {
      // This seed band gives the culms a small common lean even at the
      // tapered ends. Bury them at different depths to stagger the joints
      // and sprays; otherwise their bands line up like a picket fence.
      roots.push(ax + ((bx - ax) * i) / n, 66.5 - depth.range(0, 0.55), az + ((bz - az) * i) / n, rng.range(0.8908, 0.891));
    }
  }
  row(-41.8, 658.4, -41.8, 655.83);
  row(-41.8, 655.83, -37.35, 656.13);
  row(-37.35, 656.13, -32.26, 656.22);
  row(-32.26, 656.22, -32.26, 658.51);
  const curtain = roots.length;
  for (let i = 0; i < 160; i++) {
    const x = rng.range(-44, -29.5);
    const z = Math.max(652.97 + 0.45 * Math.sin(x * 1.8), 654.52 - Math.abs(x + 31) * 0.22);
    roots.push(x, 66.5, rng.range(z, 655.34), rng.range(0.32, 1));
  }
  return { roots: new Float32Array(roots), curtain };
}

export function screenD5(roots: Float32Array) {
  const { roots: extra } = caveCanes(),
    all = new Float32Array(roots.length + extra.length);
  let p = 0;
  for (let i = 0; i < roots.length; i += 4) {
    if (roots[i + 2] > 655 && Math.abs(roots[i] + 37) < 4.9) continue;
    all.set(roots.subarray(i, i + 4), p);
    p += 4;
  }
  all.set(extra, p);
  return all.subarray(0, p + extra.length);
}
