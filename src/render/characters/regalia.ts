import type { Brush, Ring } from './model';
import { hanfu } from './hanfu';
import { campCord, mantle } from './brute';

// Keep the same batched socket palette as the hooded cast. The boundary
// between two fabrics gets a broken outline; embroidery has none.
const ink = 0,
  red = 1,
  gold = 2,
  black = 3,
  paper = 4,
  steel = 5;
const bronze = 11,
  ash = 12,
  flame = 15,
  garnet = 16,
  bone = 25,
  spectre = 26,
  spirit = 27;
const { sin, cos, PI } = Math;
const sides = [-1, 1];

export function cleaver(b: Brush) {
  b.loft(
    ink,
    [
      [0, 0, -0.27, 0.034],
      [0, 0, 0.215, 0.041],
    ],
    10,
  );
  for (let i = 0; i < 6; i++) b.oval(i % 2 ? bronze : ash, 0, 0, -0.235 + 0.069 * i, 0.043, 0.044, 0.018, 0, 7);
  b.oval(bronze, 0, 0, 0.167, 0.073, 0.094, 0.033);
  // Squared, forward-weighted spine; the cutting sweep hooks back at the tip.
  const blade: Ring[] = [
    [0, -0.027, 0.16, 0.02, 0.018],
    [0, 0.046, 0.221, 0.097, 0.036],
    [0, 0.059, 0.252, 0.139, 0.033],
    [0, 0.071, 0.662, 0.174, 0.036],
    [0, 0.108, 0.864, 0.192, 0.038],
    [0, 0.142, 0.982, 0.159, 0.035],
    [0, 0.21, 1.042, 0.083, 0.022],
    [0, 0.29, 1.101, 0.002],
  ];
  b.loft(ash, blade, 8, 0.009, [0, 1, 0]);
  b.loft(
    steel,
    [
      [0, 0.18, 0.246, 0.005],
      [0, 0.219, 0.322, 0.026, 0.019],
      [0, 0.24, 0.642, 0.034, 0.021],
      [0, 0.285, 0.849, 0.043, 0.021],
      [0, 0.297, 1.004, 0.024, 0.015],
      [0, 0.292, 1.106, 0.001],
    ],
    6,
    0.003,
    [0, 1, 0],
  );
  for (const side of sides) {
    b.loft(
      bronze,
      [
        [side * 0.029, -0.014, 0.196, 0.009],
        [side * 0.03, -0.042, 0.74, 0.012],
        [side * 0.027, -0.02, 0.904, 0.004],
      ],
      5,
      0,
      [0, 1, 0],
    );
    b.oval(black, side * 0.034, 0.038, 0.82, 0.006, 0.038, 0.036, 0);
    for (let i = 0; i < 3; i++) b.oval(bronze, side * 0.033, 0.028, 0.321 + i * 0.084, 0.007, 0.012, 0.012, 0, 6);
  }
}

function banditSkirt(b: Brush) {
  const k = 0.74;
  b.joint = 'hips';
  for (let i = 0; i < 13; i++) {
    const a = (i * 2 * PI) / 13;
    const x = 0.24 * cos(a) * k,
      z = 0.198 * sin(a) * k;
    b.loft(
      i % 3 === 1 ? bronze : ink,
      [
        [x * 0.78, 0.093, z * 0.78, 0.058, 0.021],
        [x, -0.016, z, 0.073, 0.039],
        [x * 1.32, -0.142 * k, z * 1.26, 0.081, 0.028],
        [x * 1.5, -(0.228 + 0.103 * sin(i * 4.3)) * k, z * 1.4 - 0.075, 0.008],
      ],
      6,
      0.005,
      [-sin(a), 0, cos(a)],
    );
  }
}

export function banditClothes(b: Brush, skirt = banditSkirt) {
  const k = 0.74;
  skirt(b);
  b.joint = 'hips';
  b.plate(ink, 0, 0.003, 0, 0.261 * k, 0.103, 0.222 * k, 1);
  campCord(b);
  b.joint = 'chest';
  b.oval(ink, 0, 0.162, 0, 0.298 * k, 0.301, 0.218 * k);
  for (let i = 0; i < 2; i++)
    b.plate(bronze, 0, -0.028 + 0.116 * i, 0, (0.3 + 0.018 * i) * k, 0.127, 0.252 * k, 0.94, 0.006);
  for (const s of sides) {
    b.loft(
      ink,
      [
        [s * 0.185 * k, 0.46, 0, 0.122 * k],
        [s * 0.218 * k, 0.244, 0.111 * k, 0.112 * k],
        [s * 0.162 * k, -0.055, 0.197 * k, 0.071 * k],
      ],
      10,
    );
  }
}

export function bandit(b: Brush) {
  banditClothes(b);
  mantle(b);
  b.joint = 'hood';
  b.oval(ink, 0, 0.031, 0, 0.403, 0.407, 0.41);
  b.oval(black, 0, 0.009, 0.244, 0.356, 0.323, 0.213);
  b.plate(ash, 0, 0.133, 0, 0.425, 0.131, 0.453, 0.97);
  // A tied, dry-brushed mane; the henchmen have a short ragged headwrap.
  b.oval(ink, 0, 0.332, -0.108, 0.236, 0.155, 0.246);
  for (const s of sides) {
    b.loft(
      bronze,
      [
        [s * 0.31, 0.143, 0.244, 0.074],
        [s * 0.328, -0.062, 0.241, 0.088],
        [s * 0.231, -0.318, 0.259, 0.094],
        [s * 0.015, -0.377, 0.356, 0.042],
      ],
      8,
    );
    b.loft(
      paper,
      [
        [s * 0.035, 0.043, 0.463, 0.001],
        [s * 0.128, 0.056, 0.453, 0.036, 0.017],
        [s * 0.241, 0.094, 0.402, 0.025, 0.009],
        [s * 0.302, 0.102, 0.365, 0.001],
      ],
      8,
      0,
      [0, 1, 0],
    );
    b.loft(
      ash,
      [
        [s * 0.284, 0.321, -0.056, 0.072],
        [s * 0.478, 0.138, -0.127, 0.113],
        [s * 0.514, -0.102, -0.251, 0.091],
        [s * 0.596, -0.319, -0.49, 0.001],
      ],
      7,
    );
  }
  banditWraps(b);
  campProps(b);
  b.joint = 'sword';
  cleaver(b);
}

export function banditWraps(b: Brush) {
  const k = 0.74;
  for (const side of ['L', 'R'] as const) {
    b.joint = `upper${side}`;
    b.oval(ink, 0, 0.121, 0, 0.135 * k, 0.205, 0.143 * k);
    b.joint = `arm${side}`;
    for (let i = 0; i < 4; i++)
      b.plate(
        i === 0 || i === 3 ? bronze : ink,
        0,
        0.047 + 0.067 * i,
        0,
        (0.114 - 0.01 * i) * k,
        0.067,
        (0.118 - 0.01 * i) * k,
        0.95,
        0.005,
      );
    b.joint = `thigh${side}`;
    b.oval(ink, 0, 0.161, 0, 0.157 * k, 0.25, 0.161 * k);
    b.joint = `shin${side}`;
    for (let i = 0; i < 3; i++)
      b.plate(i === 0 ? bronze : ash, 0, 0.108 + 0.065 * i, 0, 0.081, 0.057, 0.085, 0.87, 0.004);
  }
}

function campProps(b: Brush) {
  // A footed drinking bowl with rolled brass lip, and a pale whetstone.
  b.joint = 'bow';
  b.loft(
    ink,
    [
      [0, -0.05, 0, 0.035],
      [0, -0.027, 0, 0.062],
      [0, 0.04, 0, 0.097],
    ],
    10,
    0.005,
  );
  b.loft(
    bronze,
    [
      [0, 0.034, 0, 0.096],
      [0, 0.052, 0, 0.099],
      [0, 0.053, 0, 0.083],
    ],
    10,
    0.003,
  );
  b.loft(
    black,
    [
      [0, 0.052, 0, 0.084],
      [0, 0.03, 0, 0.001],
    ],
    10,
    0,
  );
  b.joint = 'arrow';
  b.loft(
    steel,
    [
      [0, 0, -0.08, 0.046, 0.03],
      [0, 0, 0.08, 0.046, 0.03],
    ],
    8,
    0.004,
    [1, 0, 0],
    true,
  );
}

// The two robes share the same construction, but a different cut: long,
// divided and flame-shaped for the Empress; short and frayed for the Ronin.
function robe(b: Brush, fire: boolean) {
  const silk = fire ? garnet : ink,
    outer = fire ? red : black,
    edge = fire ? flame : ash;
  b.joint = 'chest';
  b.loft(
    silk,
    [
      [0, -0.09, 0, 0.168, 0.135],
      [0, 0.07, 0, 0.155, 0.128],
      [0, 0.268, 0, 0.206, 0.172],
      [0, 0.376, 0, 0.238, 0.154],
      [0, 0.45, 0, 0.106, 0.118],
    ],
    16,
  );
  for (const s of sides) {
    b.loft(
      outer,
      [
        [0.151 * s, 0.427, 0, 0.103, 0.139],
        [0.127 * s, 0.346, 0.091, 0.107, 0.114],
        [0.07 * s, 0.251, 0.154, 0.076, 0.075],
        [-0.06 * s, 0.102, 0.141, 0.067, 0.039],
        [-0.113 * s, -0.024, 0.113, 0.044, 0.022],
      ],
      10,
    );
    b.loft(
      edge,
      [
        [0.105 * s, 0.456, 0.138, 0.009],
        [0.13 * s, 0.363, 0.2, 0.013],
        [0.049 * s, 0.248, 0.226, 0.012],
        [-0.12 * s, 0.018, 0.139, 0.008],
      ],
      7,
      0,
    );
    b.joint = s > 0 ? 'upperL' : 'upperR';
    b.oval(outer, 0, 0.147, 0, 0.112, 0.228, 0.129);
    b.joint = s > 0 ? 'armL' : 'armR';
    b.loft(
      silk,
      [
        [0, -0.04, 0, 0.075],
        [0, 0.03, 0, 0.104],
        [0, 0.244, 0, fire ? 0.176 : 0.111, fire ? 0.179 : 0.125],
        [0, 0.261, 0, 0.058],
      ],
      14,
    );
    b.plate(edge, 0, 0.23, 0, fire ? 0.174 : 0.11, 0.018, fire ? 0.18 : 0.128, 1, 0.002);
    b.joint = s > 0 ? 'thighL' : 'thighR';
    b.loft(
      silk,
      [
        [0, -0.05, 0, 0.112],
        [0, 0.095, 0, 0.147],
        [0, 0.351, 0, 0.164, 0.178],
        [0, 0.437, 0, 0.086],
      ],
      12,
    );
    b.joint = 'chest';
  }
  b.joint = 'hips';
  for (let i = 0; i < 14; i++) {
    const a = (i * PI) / 7,
      x = cos(a),
      z = sin(a),
      torn = 0.5 + 0.5 * sin(7.31 * i);
    if (!fire) {
      // Short box pleats, torn across the grain rather than pointed tails.
      const length = 0.23 + 0.176 * torn - 0.032 * z;
      b.loft(
        i % 3 === 0 ? 37 : 38,
        [
          [0.142 * x, 0.075, 0.1 * z, 0.047, 0.061],
          [0.211 * x, -0.069, 0.162 * z, 0.079, 0.064],
          [0.298 * x, -0.49 * length, 0.219 * z - 0.07, 0.099, 0.04],
          [0.348 * x, -0.79 * length, 0.281 * z - 0.151, 0.098, 0.031],
          [0.36 * x, -length, 0.294 * z - 0.158, 0.077, 0.021],
          [0.343 * x, -length - 0.012, 0.281 * z - 0.168, 0.053, 0.01],
        ],
        8,
        0.004,
        [-z, 0, x],
      );
      continue;
    }
    const l = 0.622 + 0.104 * torn - 0.133 * z;
    const r = 0.447;
    b.loft(
      i % 3 === 0 ? outer : silk,
      [
        [0.142 * x, 0.075, 0.1 * z, 0.042, 0.069],
        [0.211 * x, -0.07, 0.162 * z, 0.079, 0.064],
        [0.298 * x, -0.45 * l, 0.219 * z - 0.086, 0.099, 0.04],
        [x * r * 0.89, -0.79 * l, z * 0.288 - 0.218, 0.114, 0.032],
        [x * r, -l, z * 0.36 - 0.36, 0.007, 0.014],
      ],
      8,
      0.004,
      [-z, 0, x],
    );
    if (i % 2 === 0)
      b.loft(
        edge,
        [
          [0.276 * x, -l * 0.41, 0.262 * z - 0.079, 0.001],
          [x * r * 0.89, -l * 0.73, z * 0.32 - 0.19, 0.012],
          [x * r, -l, z * 0.36 - 0.36, 0.001],
        ],
        5,
        0,
      );
  }
  b.plate(black, 0, -0.026, 0, 0.212, 0.156, 0.174, 0.92);
  for (let i = 0; i < 2; i++) b.plate(fire ? gold : ash, 0, -0.017 + i * 0.097, 0, 0.21, 0.024, 0.176, 0.99, 0.002);
  b.oval(edge, 0, 0.044, 0.176, 0.057, 0.049, 0.022, 0.004);
}

export function empress(b: Brush) {
  hanfu(b);
  b.joint = 'hood';
  b.oval(black, 0, 0, 0, 0.338, 0.343, 0.324);
  b.oval(ink, 0, 0.19, -0.103, 0.355, 0.273, 0.374);
  b.oval(ink, 0, 0.357, -0.285, 0.257, 0.229, 0.255);
  for (const s of sides) {
    b.loft(
      paper,
      [
        [s * 0.036, -0.051, 0.331, 0.002],
        [s * 0.135, -0.021, 0.308, 0.031, 0.014],
        [s * 0.252, 0.057, 0.225, 0.001],
      ],
      7,
      0,
      [0, 1, 0],
    );
    b.loft(
      gold,
      [
        [0, 0.208, 0.308, 0.017],
        [s * 0.17, 0.228, 0.271, 0.015],
        [s * 0.285, 0.19, 0.178, 0.012],
        [s * 0.369, 0.181, 0.081, 0.018],
        [s * 0.384, 0.217, 0.049, 0.002],
      ],
      7,
      0.001,
    );
    b.loft(
      gold,
      [
        [s * 0.361, 0.17, 0.074, 0.009],
        [s * 0.374, 0.074, 0.101, 0.009],
        [s * 0.383, -0.038, 0.122, 0.028],
        [s * 0.387, -0.081, 0.123, 0.002],
      ],
      8,
      0.001,
    );
    const ribbon: Ring[] = [];
    for (let i = 0; i <= 20; i++) {
      const t = i / 20;
      ribbon.push([
        s * (0.19 + 0.231 * t + 0.044 * sin(t * PI * 2)) + 0.383 * t - 0.115 * sin(t * PI * 2),
        0.236 + 0.604 * t + 0.041 * sin(6 * t),
        0.03 - 0.164 * t + 0.094 * sin(6.28 * t),
        0.033 * (1 - t ** 3) + 0.001,
        0.075 * (1 - t ** 3) + 0.001,
      ]);
    }
    b.loft(red, ribbon, 8, 0.001, [0, 1, 0]);
    const wisp: Ring[] = [];
    for (let j = 0; j <= 20; j++) {
      const t = j / 20;
      wisp.push([
        s * (0.136 + 0.356 * sin(t * 2.4)) - 0.057 * sin(7 * t),
        0.226 - 0.562 * t + 0.073 * sin(6 * t),
        0.29 - 0.182 * t - 0.232 * sin(t * PI),
        0.028 * (1 - t ** 3) + 0.001,
      ]);
    }
    b.loft(34, wisp, 7, 0.001, [0, 1, 0]);
  }
  for (let j = -1; j <= 1; j++)
    b.loft(
      j ? gold : flame,
      [
        [0, 0.189, 0.329, 0.002],
        [j * 0.049, 0.26, 0.314, 0.036, 0.021],
        [j * 0.094, 0.302, 0.291, 0.039, 0.019],
        [j * 0.147, 0.443 - 0.11 * Math.abs(j), 0.239, 0.001],
      ],
      8,
      0.003,
    );
}

export function ronin(b: Brush) {
  robe(b, false);
  b.joint = 'hood';
  b.oval(black, 0, 0.012, 0, 0.345, 0.341, 0.347);
  b.loft(
    paper,
    [
      [-0.05, -0.081, 0.36, 0.002],
      [0.067, -0.075, 0.351, 0.025, 0.014],
      [0.173, -0.046, 0.313, 0.029, 0.015],
      [0.289, 0.041, 0.21, 0.001],
    ],
    8,
    0,
    [0, 1, 0],
  );
  // Shorten and split individual reeds, leaving actual holes at the rim.
  b.loft(
    36,
    [
      [0, 0.159, 0, 0.01],
      [0, 0.178, 0, 0.61],
      [0, 0.534, 0, 0.093],
      [0, 0.551, 0, 0.001],
    ],
    32,
    0.005,
  );
  for (let i = 0; i < 58; i++) {
    const a = (2 * PI * i) / 58,
      x = cos(a),
      z = sin(a),
      torn = i % 9 === 2 || i % 13 === 6;
    const l = torn ? 0.693 : 0.956 + 0.052 * sin(i * 21.1);
    const shaft: Ring[] = [
      [x * 0.041, 0.553, z * 0.041, 0.018],
      [x * 0.38, 0.356, z * 0.38, 0.032, 0.023],
      [x * 0.565, 0.24, z * 0.565, 0.046, 0.023],
    ];
    if (i % 11 === 3 || i % 13 === 0) shaft.push([x * 0.726, 0.168, z * 0.726, 0.006, 0.008]);
    shaft.push(
      [x * l * 0.94, 0.565 - l * 0.51, z * l * 0.94, 0.066, 0.021],
      [x * l, 0.54 - l * 0.53 + 0.03 * cos(i * 6.9), z * l, 0.044, 0.013],
      [x * l * 1.045, 0.533 - l * 0.562 - 0.061 * sin(i * 4), z * l * 1.034, 0.001],
    );
    b.loft(i % 5 === 0 ? 36 : 35, shaft, 6, 0.002, [-z, 0, x]);
  }
  for (let i = -3; i <= 3; i++)
    b.loft(
      ink,
      [
        [0, 0.52, 0, 0.049],
        [0.036, 0.682, 0.01 * i, 0.045],
        [0.113, 0.752 + 0.012 * i, -0.042, 0.023],
        [0.208, 0.732 + 0.023 * i, -0.046, 0.001],
      ],
      6,
      0.002,
      [0, 1, 0],
    );
  // The spare bow socket follows the chest with a delayed shoulder hinge.
  b.joint = 'bow';
  for (let i = 0; i < 21; i++) {
    const a = PI * (0.32 + i * 0.09),
      x = cos(a),
      z = sin(a),
      j = 0.5 + 0.5 * cos(13.927 * i);
    b.loft(
      i % 4 ? bone : ink,
      [
        [x * 0.133, 0.438, z * 0.158, 0.045],
        [x * 0.334, 0.374, z * 0.277, 0.09, 0.067],
        [x * 0.456, 0.309, z * 0.36 - 0.063, 0.078, 0.038],
        [x * (0.415 + j * 0.08), 0.16 - j * 0.071, z * 0.35 - 0.129, 0.071, 0.02],
        [x * 0.483, 0.099 - j * 0.194, z * 0.361 - 0.201, 0.046, 0.016],
        [x * 0.456, 0.074 - j * 0.226, z * 0.378 - 0.23, 0.031, 0.009],
      ],
      7,
      0.004,
      [-z, 0, x],
    );
  }
  b.joint = 'sash';
  for (let i = -4; i <= 4; i++) {
    const x = i * 0.064,
      h = 0.068 * cos(i * 4.3),
      length = 1.24 + 0.49 * sin(i * 1.9);
    const path: Ring[] = [];
    for (let j = 0; j <= 12; j++) {
      const t = j / 12,
        w = (0.062 + 0.03 * cos(i * 3)) * (1 - t ** 2) + 0.001;
      path.push([
        x * (1 + 1.65 * t) + 0.22 * t,
        0.345 + h + t * (0.11 * sin(8 * t + i) + 0.044 * i - 0.071),
        -0.07 - length * t,
        w,
        0.42 * w,
      ]);
    }
    b.loft(spectre, path, 5, 0.002, [0, 1, 0]);
  }
  for (const s of sides) {
    b.joint = s < 0 ? 'thighR' : 'thighL';
    // Broken hakama pleats flare around each bent knee, not a rigid skirt.
    for (let i = 0; i < 10; i++) {
      const x = cos((PI * i) / 5),
        z = sin((PI * i) / 5);
      b.loft(
        i % 3 ? 37 : 38,
        [
          [0.102 * x, 0.035, 0.092 * z, 0.034],
          [0.165 * x, 0.22, 0.15 * z, 0.064, 0.041],
          [0.198 * x, 0.392, 0.178 * z, 0.071, 0.033],
          [0.192 * x, 0.458 + 0.046 * sin(i * 11), 0.19 * z, 0.058, 0.025],
          [0.176 * x, 0.488 + 0.054 * sin(i * 11), 0.181 * z, 0.039, 0.018],
        ],
        6,
        0.004,
        [-z, 0, x],
      );
    }
    b.joint = s < 0 ? 'shinR' : 'shinL';
    for (let i = 0; i < 5; i++)
      b.plate(i % 2 ? ink : ash, 0, 0.147 + 0.047 * i, 0, 0.084 - 0.007 * i, 0.045, 0.089 - 0.007 * i, 0.94, 0.002);
    b.joint = s < 0 ? 'upperR' : 'upperL';
    for (let i = 0; i < 9; i++) {
      const x = 0.104 * sin((PI * i * 2) / 9),
        z = 0.114 * cos((PI * i * 2) / 9);
      b.loft(
        38,
        [
          [x, 0.07, z, 0.037],
          [1.34 * x, 0.196, 1.37 * z, 0.062],
          [x * 1.56, 0.291, z * 1.73, 0.043],
          [x * 1.68, 0.35 + 0.045 * sin(i * 4), z * 1.86, 0.034],
          [x * 1.64, 0.39 + 0.045 * sin(i * 4), z * 1.78, 0.019],
        ],
        6,
        0.002,
      );
    }
  }
  b.joint = 'hips';
  b.loft(
    black,
    [
      [0.225, 0.013, 0.403, 0.028],
      [0.229, 0.01, 0.161, 0.036],
      [0.254, -0.017, -0.163, 0.044],
      [0.368, -0.118, -0.844, 0.035],
      [0.392, -0.116, -0.937, 0.014],
    ],
    10,
    0.005,
  );
  b.oval(ash, 0.228, 0.013, 0.155, 0.071, 0.077, 0.017);
  for (let i = 0; i < 5; i++) b.oval(ash, 0.224, 0.015, 0.21 + 0.047 * i, 0.033, 0.032, 0.01, 0, 7);
  // All three hitodama share a single actor-local palette entry. The
  // vertex shader uses their dye IDs as independent phase offsets.
  b.joint = 'offhand';
  for (let i = 0; i < 3; i++) {
    const x = [-0.64, 0.53, 0.77][i],
      y = [1.18, 1.55, 0.84][i],
      z = [-0.21, -0.5, -0.36][i],
      k = i === 1 ? 1 : 0.71;
    const stroke: Ring[] = [];
    for (let j = 0; j <= 13; j++) {
      const u = j / 13,
        r = 0.079 * k * (1 - u) ** 2 * Math.min(1, Math.sqrt(7 * u)) + 0.0008;
      stroke.push([x + 0.214 * u * u + 0.04 * u * sin(9 * u), y + k * (0.367 * u - 0.075), z - 0.271 * u * u, r]);
    }
    b.loft(spirit + i, stroke, 6, 0);
  }
}
