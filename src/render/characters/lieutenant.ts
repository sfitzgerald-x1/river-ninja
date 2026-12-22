import type { Brush } from './model';
import { banditClothes, banditWraps, cleaver } from './regalia';

const bone = 25, smoke = 13, ink = 0, black = 3, paper = 4;

// A second, shorter pass over the collar breaks up its silhouette. The
// bone wash already splits the ends of a stroke and moves the loose tips.
function mantle(b: Brush) {
  b.joint = 'bow'; // free carrier for the turn-lagged mane
  b.oval(smoke, 0, 0.389, -0.052, 0.298, 0.102, 0.181, 0.003);
  for (const count of [29, 23]) {
    const short = count === 23;
    for (let i = 0; i < count; i++) {
      const a = (i + (short ? 0.37 : 0)) * 2 * Math.PI / count;
      const x = Math.cos(a), z = Math.sin(a), curl = 0.032 * Math.sin(31 * a + i);
      const y = 0.465 - 0.077 * z + (short ? 0.047 : 0) + 0.013 * Math.sin(i * 11);
      const drop = (short ? 0.189 : 0.295) + 0.044 * Math.cos(i * 17) - 0.054 * z;
      const spread = short ? 0.34 : 0.396;
      b.loft(!short && i % 5 === 0 ? smoke : bone, [
        [x * 0.098, y - 0.037, z * 0.108, 0.012],
        [x * 0.205, y, z * 0.191, 0.062, 0.044],
        [x * 0.291, y - drop * 0.26, z * 0.244, 0.063, 0.034],
        [x * spread * 0.92 + curl * z, y - drop * 0.68, z * 0.255 - curl * x - 0.019, 0.031, 0.018],
        [x * spread + curl * z, y - drop, z * 0.248 - curl * x - 0.054, 0.001],
      ], 7, 0.002, [-z, 0, x]);
    }
  }
}

function wolf(b: Brush) {
  b.joint = 'hood';
  b.oval(ink, 0, 0.014, 0, 0.403, 0.407, 0.41);
  b.oval(black, 0, -0.022, 0.245, 0.365, 0.324, 0.218);
  b.oval(bone, 0, 0.25, -0.082, 0.444, 0.298, 0.431);
  for (const s of [-1, 1]) {
    b.loft(bone, [
      [s * 0.197, 0.279, -0.079, 0.148, 0.097],
      [s * 0.289, 0.443, -0.138, 0.144, 0.079],
      [s * 0.38, 0.598, -0.194, 0.076, 0.052],
      [s * 0.451, 0.734, -0.24, 0.001],
    ], 9, 0.009);
    b.loft(ink, [
      [s * 0.242, 0.409, -0.048, 0.025],
      [s * 0.314, 0.487, -0.055, 0.079, 0.024],
      [s * 0.422, 0.649, -0.143, 0.002],
    ], 7, 0);
    for (let i = 0; i < 7; i++) {
      const z = 0.315 - 0.098 * i;
      b.loft(i === 5 ? smoke : bone, [
        [s * 0.216, 0.322, z * 0.51, 0.077],
        [s * 0.34, 0.239, z, 0.126, 0.084],
        [s * (0.419 + 0.036 * Math.sin(i * 2)), 0.013, z - 0.024, 0.104, 0.053],
        [s * (0.5 + 0.036 * Math.cos(i)), -0.184 - 0.13 * Math.sin(i * 8), z - 0.156, 0.001],
      ], 7, 0.003, [0, 0, 1]);
    }
    // The hide's empty sockets sit above the brow, not over the eyes.
    b.oval(bone, s * 0.19, 0.283, 0.272, 0.212, 0.153, 0.171, 0.004);
    b.loft(ink, [
      [s * 0.073, 0.213, 0.432, 0.006], [s * 0.187, 0.257, 0.433, 0.047, 0.023],
      [s * 0.313, 0.322, 0.392, 0.001],
    ], 8, 0.004, [0, 1, 0]);
    b.loft(paper, [
      [s * 0.028, 0.004, 0.47, 0.001], [s * 0.117, 0.018, 0.46, 0.032, 0.016],
      [s * 0.236, 0.057, 0.412, 0.025, 0.012], [s * 0.298, 0.093, 0.37, 0.001],
    ], 8, 0, [0, 1, 0]);
  }
  b.loft(bone, [
    [0, 0.373, 0.193, 0.212, 0.125], [0, 0.286, 0.413, 0.119, 0.109],
    [0, 0.192, 0.547, 0.156, 0.082], [0, 0.17, 0.624, 0.077, 0.045],
  ], 12, 0.004);
  b.oval(black, 0, 0.191, 0.614, 0.102, 0.06, 0.058, 0.002);
}

export function lieutenant(b: Brush) {
  banditClothes(b);
  banditWraps(b);
  mantle(b);
  wolf(b);
  b.joint = 'sword';
  cleaver(b);
}
