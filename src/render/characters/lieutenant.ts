import type { Brush } from './model';
import { banditClothes, banditWraps, cleaver } from './regalia';

const bone = 25, smoke = 13, ash = 12, charcoal = 35, ink = 0, black = 3, paper = 4;

// Leave bone on the high ridges, with a darker undercoat at the nape.
// The two lengths overlap at the roots but break into separate locks.
function mantle(b: Brush) {
  b.joint = 'bow'; // free carrier for the turn-lagged mane
  b.oval(charcoal, 0, 0.368, -0.052, 0.258, 0.104, 0.184, 0.003);
  for (const count of [25, 18]) {
    const short = count === 18;
    for (let i = 0; i < count; i++) {
      const a = (i + (short ? 0.37 : 0)) * 2 * Math.PI / count;
      const x = Math.cos(a), z = Math.sin(a), curl = 0.032 * Math.sin(31 * a + i);
      const y = 0.47 - 0.074 * z + (short ? 0.046 : 0) + 0.017 * Math.sin(i * 11);
      const drop = (short ? 0.243 : 0.357) + 0.068 * Math.cos(i * 17) - 0.079 * z;
      const spread = (short ? 0.345 : 0.406) + 0.04 * Math.sin(i * 13);
      const dye = z < -0.35 ? (i % 3 ? ash : smoke) : i % 4 === 0 ? ash : short && i % 3 ? bone : smoke;
      b.loft(dye, [
        [x * 0.098, y - 0.037, z * 0.108, 0.012],
        [x * 0.19, y, z * 0.17, 0.061, 0.036],
        [x * 0.28, y - drop * 0.31, z * 0.233, 0.062, 0.033],
        [x * spread * 0.89 + curl * z, y - drop * 0.67, z * 0.253 - curl * x - 0.015, 0.033, 0.017],
        [x * spread + curl * z, y - drop, z * 0.249 - curl * x - 0.049, 0.001],
      ], 7, 0.003, [-z, 0, x]);
      // Broken dry-brush marks along the nap, not decals on the surface.
      if (!short && i % 3 === 1) continue;
      b.loft(i % 3 ? charcoal : ink, [
        [x * 0.238, y - drop * 0.1, z * 0.205, 0.002],
        [x * 0.313, y - drop * 0.36, z * 0.269, 0.011, 0.009],
        [x * (spread * 0.9 + 0.024) + curl * z, y - drop * 0.69, z * 0.269 - curl * x - 0.013, 0.006],
        [x * spread + curl * z, y - drop * 0.93, z * 0.259 - curl * x - 0.028, 0.001],
      ], 5, 0, [-z, 0, x]);
    }
  }
}

function face(b: Brush) {
  b.oval(ink, 0, 0.014, 0, 0.382, 0.394, 0.41);
  b.oval(black, 0, -0.032, 0.251, 0.325, 0.32, 0.225);
  // A narrow jaw, with two crossed folds over the lower half of the face.
  b.loft(charcoal, [
    [0, -0.426, 0.24, 0.05, 0.054], [0, -0.338, 0.261, 0.199, 0.151],
    [0, -0.21, 0.285, 0.287, 0.19], [0, -0.113, 0.313, 0.265, 0.18],
    [0, -0.054, 0.411, 0.037, 0.097],
  ], 12, 0.005);
  for (const s of [-1, 1]) {
    const h = s * 0.037;
    b.loft(s > 0 ? ink : ash, [
      [-0.265, -0.21 - h, 0.318, 0.005], [-0.137, -0.211 - h, 0.451, 0.046, 0.02],
      [0.048, -0.211 + h, 0.47, 0.036, 0.016], [0.257, -0.193 + 2 * h, 0.361, 0.002],
    ], 7, 0.002, [0, 1, 0]);
    b.loft(charcoal, [
      [s * 0.016, 0.027, 0.495, 0.021], [s * 0.134, 0.063, 0.476, 0.049, 0.042],
      [s * 0.296, 0.111, 0.365, 0.012],
    ], 8, 0.004, [0, 1, 0]);
    b.loft(paper, [
      [s * 0.042, -0.026, 0.491, 0.004], [s * 0.131, -0.012, 0.478, 0.035, 0.019],
      [s * 0.216, 0.025, 0.439, 0.025, 0.013], [s * 0.254, 0.05, 0.403, 0.001],
    ], 8, 0, [0, 1, 0]);
  }
}

function wolf(b: Brush) {
  b.joint = 'hood';
  face(b);
  b.oval(smoke, 0, 0.314, -0.092, 0.402, 0.284, 0.44);
  for (const s of [-1, 1]) {
    b.loft(bone, [
      [s * 0.177, 0.302, 0.035, 0.136, 0.101],
      [s * 0.307, 0.466, -0.109, 0.148, 0.087],
      [s * 0.407, 0.571, -0.283, 0.091, 0.057],
      [s * 0.52, 0.685, -0.529, 0.002],
    ], 9, 0.009);
    b.loft(ink, [
      [s * 0.238, 0.44, 0.049, 0.029],
      [s * 0.363, 0.558, -0.145, 0.09, 0.033],
      [s * 0.503, 0.67, -0.455, 0.002],
    ], 7, 0);
    for (let i = 0; i < 7; i++) {
      const z = 0.315 - 0.098 * i;
      b.loft(i > 4 ? ash : i % 2 ? smoke : bone, [
        [s * 0.216, 0.372, z * 0.51, 0.077],
        [s * 0.344, 0.28, z, 0.123, 0.076],
        [s * (0.379 + 0.043 * Math.sin(i * 2)), -0.028, z + 0.026, 0.094, 0.052],
        [s * (0.422 + 0.084 * Math.sin(i)), -0.321 - 0.15 * Math.cos(i * 8), z - 0.052, 0.001],
      ], 7, 0.003, [0, 0, 1]);
    }
    // The hide's empty sockets sit above the brow, not over the eyes.
    b.oval(bone, s * 0.186, 0.35, 0.263, 0.207, 0.179, 0.188, 0.004);
    b.loft(ink, [
      [s * 0.083, 0.283, 0.482, 0.007], [s * 0.195, 0.341, 0.444, 0.064, 0.034],
      [s * 0.313, 0.404, 0.377, 0.027], [s * 0.363, 0.45, 0.301, 0.001],
    ], 8, 0.004, [0, 1, 0]);
    // Incisors inside, longer canines at the corners, clear of his eyes.
    for (let i = 0; i < 3; i++) {
      const x = s * (0.03 + 0.063 * i), z = 0.715 - 0.041 * i;
      b.loft(paper, [
        [x, 0.255, z, 0.029], [x, 0.192, z + 0.01, 0.032],
        [x * 1.06, i === 2 ? 0.098 : 0.151, z - 0.012, 0.002],
      ], 6, 0.002);
    }
  }
  b.loft(smoke, [
    [0, 0.455, 0.068, 0.212, 0.125], [0, 0.394, 0.335, 0.14, 0.147],
    [0, 0.319, 0.543, 0.147, 0.117], [0, 0.296, 0.669, 0.19, 0.093],
    [0, 0.286, 0.793, 0.113, 0.075],
  ], 12, 0.004);
  b.loft(black, [
    [0, 0.222, 0.778, 0.038, 0.036], [0, 0.282, 0.794, 0.134, 0.07],
    [0, 0.351, 0.774, 0.14, 0.066], [0, 0.368, 0.747, 0.051, 0.034],
  ], 10, 0.003);
}

// Front-facing hides run down the outer thighs, under shorter brown
// leather flaps. Only the rear has a ragged, overlapping hem.
function hide(b: Brush) {
  for (const s of [-1, 1]) {
    b.joint = s > 0 ? 'topString' : 'bottomString';
    b.loft(ink, [
      [s * .157, .067, .141, .054, .016],
      [s * .157, -.014, .169, .075, .022],
      [s * .146, -.100, .161, .062, .020],
      [s * .123, -.158, .142, .012, .006],
    ], 6, .004, [.93, 0, -s * .37]);
    b.loft(11, [
      [s * .220, .064, .132, .035, .018],
      [s * .266, .048, .133, .061, .024],
      [s * .288, .006, .139, .041, .019],
      [s * .302, -.037, .118, .020, .012],
    ], 6, .004, [.96, 0, -s * .28]);
    // The belt backing stays under the tab as the hide rolls forward.
    b.joint = 'hips';
    b.loft(11, [
      [s * .199, .069, .040, .068, .035],
      [s * .234, .022, .041, .115, .048],
      [s * .254, -.035, .031, .114, .044],
      [s * .251, -.072, .009, .056, .016],
    ], 6, .004, [.25, 0, -s * .97]);
    b.joint = s > 0 ? 'arrow' : 'offhand';
    for (let j = 0; j < 3; j++) {
      const x = s * (.032 + j * .066), z = -.207 + .014 * j;
      b.loft(j === 1 ? black : ink, [
        [x, .076, z, .034, .012], [x, -.012, z - .021, .046, .014],
        [x + .012 * s, -.104, z - .041, .039, .012],
        [x + s * .015, -.203 + .036 * j, z - .048, .003],
      ], 6, .004);
    }
  }
}

export function lieutenant(b: Brush) {
  banditClothes(b, hide);
  banditWraps(b);
  mantle(b);
  wolf(b);
  b.joint = 'sword';
  cleaver(b);
}
