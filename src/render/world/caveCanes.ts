import { Rng } from '../../core/math';

/** A deep thicket on D5's snow apron. Scatter over the whole patch, including
 * the tracks. The same root, lean and spring as the wood do the revealing. */
export function screenD5(roots: Float32Array) {
  const rng = new Rng(704);
  // Leave the cave interior bare and include the wood's own fringe in
  // the spacing check, so that no two stems share a foot at the join.
  const attempts = 400;
  const patch: number[] = [];
  const all = new Float32Array(roots.length + 4 * attempts);
  let p = 0;
  for (let i = 0; i < roots.length; i += 4) {
    const x = roots[i], z = roots[i + 2];
    if (z > 655 && Math.abs(x + 37) < 4.9) continue;
    if (x > -45 && x < -29 && z > 652 && z < 657) patch.push(x, z);
    all[p++] = x;
    all[p++] = roots[i + 1];
    all[p++] = z;
    all[p++] = roots[i + 3];
  }
  // Keep the irregular trail verge. Stop short of the overhanging rock.
  scatter: for (let i = 0; i < attempts; i++) {
    const x = rng.range(-44, -29.5);
    const edge = Math.max(652.97 + 0.45 * Math.sin(x * 1.8), 654.52 - Math.abs(x + 31) * 0.22);
    const z = rng.range(edge, 656.05);
    // Leave snow between the feet, even for the broadest pair of shafts.
    for (let j = 0; j < patch.length; j += 2) {
      if ((x - patch[j]) ** 2 + (z - patch[j + 1]) ** 2 < 0.34 ** 2) continue scatter;
    }
    patch.push(x, z);
    all[p++] = x;
    all[p++] = 66.5;
    all[p++] = z;
    all[p++] = rng.next();
  }
  return all.subarray(0, p);
}
