import type { Brush, Ring } from './model';

// Keep the knot, head ties, waist and both steels in the ordinary socket batch.
// bow and arrow are free on this rig: pivots at the bronze ferrule and temples.
const ink = 0, black = 8, paper = 4, brass = 24, leather = 11, cord = 21;
const mahogany = 66, russet = 67, blaze = 68, oxhide = 69;
const { sin, cos, PI } = Math;
const tau = 2 * PI;
const sides = [-1, 1];

function crown(b: Brush) {
  b.joint = 'hood';
  b.oval(black, 0, 0.01, 0.055, 0.318, 0.332, 0.345, 0.009, 20);
  b.oval(mahogany, 0, 0.164, -0.037, 0.347, 0.349, 0.36, 0.005, 18);
  for (const s of sides) {
    b.loft(mahogany, [
      [s * 0.245, 0.246, 0.077, 0.103], [s * 0.305, 0.047, 0.115, 0.061, 0.129],
      [s * 0.272, -0.104, 0.185, 0.044, 0.091], [s * 0.197, -0.2, 0.25, 0.001],
    ], 7, 0.005);
    const eye: Ring[] = [];
    for (let i = 0; i <= 8; i++) {
      const t = i / 8, x = 0.046 + 0.185 * t;
      eye.push([s * x, -0.063 + 0.09 * t ** 1.6, 0.06 + 0.351 * Math.sqrt(1 - (x / 0.32) ** 2),
        0.002 + 0.035 * sin(t * PI) ** 0.73, 0.013]);
    }
    b.loft(paper, eye, 7, 0, [0, 1, 0]);
    // The rush opens a second hot rim and paper core around the normal eye.
    // Both fold back into the hood on the spare string pivot, no extra draw.
    b.joint = 'topString';
    b.loft(blaze, [
      [s * 0.023, -0.06, 0.413, 0.005], [s * 0.139, -0.031, 0.394, 0.09, 0.034],
      [s * 0.245, 0.02, 0.298, 0.055, 0.04], [s * 0.397, 0.088, 0.201, 0.001],
    ], 6, 0, [0, 1, 0]);
    b.loft(paper, [
      [s * 0.032, -0.068, 0.446, 0.004], [s * 0.158, -0.025, 0.42, 0.05, 0.027],
      [s * 0.254, 0.03, 0.329, 0.03, 0.021], [s * 0.322, 0.056, 0.259, 0.001],
    ], 6, 0, [0, 1, 0]);
    b.joint = 'hood';
  }
  // Broad folded headband with one edge drawn diagonally across the brow.
  for (let i = 0; i < 2; i++) {
    const wrap: Ring[] = [];
    for (let j = 0; j <= 26; j++) {
      const t = tau * j / 26;
      wrap.push([0.351 * sin(t), 0.117 + 0.062 * i + (i ? 0.037 : -0.038) * sin(t) - 0.021 * cos(t),
        0.401 * cos(t) - 0.024, 0.061, 0.033]);
    }
    b.loft(blaze, wrap, 7, i ? 0.002 : 0.006, [0, 1, 0]);
  }
  b.oval(blaze, 0.26, 0.164, -0.26, 0.101, 0.102, 0.095, 0.006, 7);
  b.joint = 'arrow';
  for (const s of sides) b.loft(blaze, [
    [0, 0, 0, 0.022], [0.137, s * 0.082, -0.116, 0.059, 0.033],
    [0.232, 0.04 + s * 0.13, -0.358, 0.089, 0.025],
    [0.337, 0.08 + s * 0.113, -0.564, 0.047, 0.022],
    [0.44, 0.028 + s * 0.072, -0.773 - s * 0.079, 0.002],
  ], 6, 0.004, [0, 1, 0]);
  b.joint = 'bow';
  // Curved, overlapping scythes of hair. Give each lock a different break
  // in side view and spread them in X so the crest reads head-on too.
  for (let i = 0; i < 11; i++) {
    const a = tau * i / 11, x = 0.47 * cos(a), y = 0.29 * sin(a);
    const end = 1.42 + 0.32 * sin(4 * a + 0.6);
    b.loft(i % 3 ? mahogany : russet, [
      [0, 0.032, -0.026, 0.049], [0.23 * x, 0.299, -0.19 + y * 0.32, 0.125],
      [0.59 * x, 0.462 + y * 0.48, -0.451, 0.151, 0.174],
      [0.83 * x, 0.53 + y, -0.793, 0.143, 0.148],
      [x, 0.445 + y * 1.24, -end * 0.79, 0.099, 0.083],
      [x * 1.19, 0.26 + y * 1.38, -end * 0.94, 0.041],
      [x * (1.17 + 0.21 * sin(i)), 0.105 + y * 1.42 + 0.19 * cos(3 * a), -end, 0.001],
    ], 7, 0.006);
  }
  b.loft(brass, [[0, -0.055, 0.04, 0.129], [0, -0.042, 0.036, 0.167], [0, 0.076, -0.049, 0.171], [0, 0.099, -0.061, 0.14]], 14, 0.008);
}

function mantle(b: Brush) {
  b.joint = 'chest';
  // Pair of shadow planes over the mannequin's pecs, then the leather sling.
  for (const s of sides) b.oval(ink, s * 0.092, 0.275, 0.098, 0.112, 0.082, 0.074, 0.003, 9);
  b.loft(leather, [
    [-0.174, -0.068, 0.083, 0.046, 0.017], [-0.096, 0.036, 0.15, 0.049, 0.023],
    [0.041, 0.188, 0.182, 0.046, 0.021], [0.132, 0.294, 0.19, 0.046, 0.021],
    [0.181, 0.394, 0.075, 0.048, 0.022], [0.191, 0.393, -0.112, 0.052, 0.022],
    [0.08, 0.221, -0.175, 0.046, 0.019], [-0.157, -0.04, -0.119, 0.04, 0.019],
  ], 8, 0.005, [0.75, -0.61, 0], true);
  b.oval(mahogany, 0.228, 0.338, -0.012, 0.181, 0.137, 0.203, 0.006);
  for (let i = 0; i < 27; i++) {
    const a = i * 2.4, x = cos(a), z = sin(a), tier = i % 3;
    const y = 0.459 - 0.037 * tier;
    b.loft(i % 5 === 1 ? 20 : i % 4 ? 23 : russet, [
      [0.159, y - 0.019, 0.038 * z, 0.032],
      [0.231 + 0.095 * x, y + 0.021, 0.114 * z, 0.083, 0.049],
      [0.255 + 0.14 * x, y - 0.034, 0.177 * z, 0.067, 0.042],
      [0.272 + 0.169 * x, y - 0.106, 0.205 * z, 0.04, 0.023],
      [0.318 + 0.188 * x, y - 0.181 - 0.049 * sin(i * 5), 0.218 * z - 0.035, 0.001],
    ], 6, 0.003, [-z, 0, x]);
  }
  b.oval(brass, 0.118, 0.285, 0.225, 0.072, 0.072, 0.031, 0.006);
  b.oval(leather, 0.118, 0.285, 0.239, 0.057, 0.057, 0.027, 0);
}

function breeches(b: Brush) {
  b.joint = 'hips';
  for (let i = 0; i < 17; i++) {
    const x = sin(i * tau / 17), z = cos(i * tau / 17);
    b.loft(i % 3 ? oxhide : russet, [
      [x * 0.153, 0.085, z * 0.153, 0.062, 0.024], [x * 0.189, 0, z * 0.18, 0.067, 0.042],
      [x * 0.233, -0.111, z * 0.211 - 0.024, 0.079, 0.03],
      [x * 0.298, -0.212 - 0.088 * cos(i * 5), z * 0.24 - 0.043, 0.001],
    ], 6, 0.004, [z, 0, -x]);
  }
  for (const s of sides) {
    const strand: Ring[] = [];
    for (let i = 0; i <= 72; i++) {
      const a = tau * i / 72, r = 0.212 + 0.016 * s * sin(11 * a);
      strand.push([r * sin(a), 0.049 + 0.018 * s * cos(11 * a), (r - 0.022) * cos(a), 0.026]);
    }
    b.loft(cord, strand, 6, 0.004, [0, 1, 0]);
    b.loft(cord, [[0.066, 0.082, 0.2, 0.028], [0.026, 0.023, 0.224, 0.036],
      [0.047 - s * 0.032, -0.046, 0.235, 0.024], [0.05 - s * 0.055, -0.14 - s * 0.033, 0.249, 0.041, 0.018]], 7, 0.005);
  }
  for (const hand of ['R', 'L'] as const) {
    b.joint = `upper${hand}`;
    b.oval(ink, 0, 0.033, 0, 0.104, 0.132, 0.104, 0.002, 9);
    b.joint = `thigh${hand}`;
    b.loft(30, [[0, -0.074, 0, 0.061], [0, 0.071, 0, 0.143, 0.15], [0, 0.216, 0, 0.152, 0.151],
      [0, 0.307, 0, 0.115, 0.128], [0, 0.368, 0, 0.079]], 10, 0.006, [1, 0, 0], true);
    for (const calf of [false, true]) {
      b.joint = calf ? `shin${hand}` : `arm${hand}`;
      for (let i = 0; i < 5; i++) {
        const r = (calf ? 0.092 : 0.087) - (i - 1) * 0.007;
        const y = (calf ? 0.073 : 0.029) + 0.057 * i;
        b.loft(cord, [[0, y, 0, r * 0.96], [0.006, y + 0.01, 0, r], [-0.007, y + 0.057, 0, r * 0.95], [0, y + 0.06, 0, r * 0.78]], 9, 0.004);
      }
    }
  }
}

function cleaver(b: Brush) {
  b.loft(ink, [[0, 0, -0.282, 0.008], [0, 0, -0.281, 0.052], [0, 0, 0.23, 0.047]], 9, 0.007);
  for (const z of [-0.262, 0.172]) b.loft(brass, [[0, 0, z - 0.032, 0.057], [0, 0, z + 0.032, 0.058]], 9, 0.004);
  // The eye is a through-hole. Both faces share the same chipped cutting line.
  const bevel: [number, number][] = [[0.206, 0.18], [0.389, 0.224], [0.43, 0.194], [0.444, 0.231],
    [0.694, 0.259], [0.834, 0.253], [0.868, 0.229], [0.878, 0.256], [1.038, 0.239]];
  b.forge(30, [[0.196, -0.099], [1.049, -0.153], ...bevel.slice().reverse()], 0.057, true);
  b.forge(13, [...bevel, [1.031, 0.312], [0.867, 0.332], [0.838, 0.302], [0.831, 0.336], [0.632, 0.345],
    [0.592, 0.309], [0.581, 0.343], [0.314, 0.307], [0.21, 0.266]], 0.049);
}

// A few slivers caught on the moving locks and in the shoulder fur. They
// share those sockets and the body pass; swatch 99 is invisible without spring.
function caughtPetals(b: Brush) {
  for (const [joint, x, y, z, tilt, q] of [
    ['bow', -.29, .76, -.68, .6, .058], ['bow', -.184, .91, -.73, -.25, .047],
    ['bow', .48, .57, -.79, .5, .06], ['bow', -.476, .46, -.95, -.72, .071],
    ['bow', .18, .87, -1.12, -.52, .07], ['bow', .37, .78, -1.21, .1, .054],
    ['hood', -.21, .31, .29, .75, .053],
    ['chest', .231, .418, .182, .6, .028], ['chest', .26, .398, .201, -.5, .021],
    ['chest', .397, .3, .146, .3, .029], ['chest', .355, .386, -.168, -.3, .03],
    ['chest', .245, .338, -.214, .4, .022],
  ] as const) {
    b.joint = joint;
    b.loft(99, [
      [x - q * tilt, y - q, z, .001], [x, y, z, q * .54, q * .18],
      [x + q * tilt * .55, y + q * .6, z - .004, q * .59, q * .146],
      [x + tilt * q, y + q, z - .007, .001],
    ], 5, 0, [1, -tilt, 0]);
  }
}

export function berserker(b: Brush) {
  crown(b);
  caughtPetals(b);
  mantle(b);
  breeches(b);
  b.joint = 'sword';
  cleaver(b);
  b.joint = 'offhand';
  cleaver(b);
}
