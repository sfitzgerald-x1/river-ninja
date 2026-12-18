import type { Brush, Ring } from './model';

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
  fur = 13,
  hot = 14,
  flame = 15,
  garnet = 16,
  bone = 25,
  spectre = 26,
  spirit = 27;
const { sin, cos, PI } = Math;
const sides = [-1, 1];

// Sow uneven, overlapping tufts around the collar rather than a smooth torus.
function pelt(b: Brush, king: boolean) {
  b.joint = 'chest';
  const count = king ? 38 : 16;
  const k = king ? 1 : 0.71;
  b.oval(fur, king ? 0 : 0.102, 0.368, -0.052, 0.41 * k, 0.156 * k, 0.289 * k);
  for (let i = 0; i < count; i++) {
    const angle = ((i + 0.137 * sin(31 * i)) * 2 * PI) / count;
    const l = (0.86 + 0.16 * sin(i * 9.12) + 0.15 * cos(i * 4.7)) * k;
    const x = 0.34 * cos(angle) * k + (king ? 0 : 0.106),
      z = 0.248 * sin(angle) * k;
    const y = 0.42 + 0.039 * cos(3 * angle) - 0.055 * sin(angle) + 0.024 * sin(13 * i);
    b.loft(
      i % 4 === 0 ? ash : fur,
      [
        [x * 0.62, y + 0.041, z * 0.67, 0.016],
        [x * 0.92, y + 0.019, z, 0.086 * k, 0.077 * k],
        [x * 1.13, y - 0.073 * l, z * 1.25, 0.067 * k, 0.041 * k],
        [x * 1.28 + 0.022 * cos(i), y - 0.19 * l, z * 1.39 - 0.045, 0.032 * k, 0.023 * k],
        [x * (1.23 + 0.29 * l), y - (z > 0 ? 0.29 : 0.37) * l, z * 1.56 - 0.093, 0.001],
      ],
      7,
      0.004,
      [-sin(angle), 0, cos(angle)],
    );
  }
}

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

export function bandit(b: Brush, king: boolean) {
  const k = king ? 1 : 0.74;
  b.joint = 'hips';
  for (let i = 0; i < 13; i++) {
    const a = (i * 2 * PI) / 13;
    const x = 0.24 * cos(a) * k,
      z = 0.198 * sin(a) * k;
    b.loft(
      i % 3 === 1 ? bronze : ash,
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
  b.plate(ink, 0, 0.003, 0, 0.261 * k, 0.103, 0.222 * k, 1);
  b.oval(bronze, 0, 0.051, 0.213 * k, 0.074 * k, 0.067 * k, 0.023);
  b.joint = 'chest';
  b.oval(ash, 0, 0.162, 0, 0.298 * k, 0.301, 0.218 * k);
  for (let i = 0; i < 4; i++)
    b.plate(bronze, 0, -0.038 + 0.062 * i, 0, (0.28 + 0.008 * i) * k, 0.064, 0.228 * k, 0.94, 0.006);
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
    for (let i = 0; i < 4; i++)
      b.oval(bronze, s * (0.187 + 0.012 * i) * k, 0.016 + i * 0.068, 0.222 * k, 0.019, 0.018, 0.014, 0, 6);
  }
  pelt(b, king);
  if (king)
    for (let i = -3; i <= 3; i++) {
      const x = i * 0.057,
        y = 0.196 + 0.012 * i * i;
      b.oval(bronze, x, y, 0.313, 0.038, 0.037, 0.029, 0.004, 8);
      b.loft(
        paper,
        [
          [x, y, 0.321, 0.021],
          [x * 0.9, y - 0.044, 0.332, 0.019],
          [x * 0.82, y - 0.103 + (i % 2) * 0.017, 0.327, 0.001],
        ],
        6,
        0.003,
      );
    }
  b.joint = 'hood';
  b.oval(ink, 0, 0.031, 0, 0.403, 0.407, 0.41);
  b.oval(black, 0, 0.009, 0.244, 0.356, 0.323, 0.213);
  b.plate(king ? bronze : ash, 0, 0.133, 0, 0.425, 0.131, 0.453, 0.97);
  // A tied, dry-brushed mane; the henchmen have a short ragged headwrap.
  b.oval(ink, 0, 0.332, -0.108, 0.236, 0.155, 0.246);
  if (king) {
    b.plate(bronze, 0, 0.396, -0.154, 0.142, 0.128, 0.119, 0.83);
    for (let i = -3; i <= 3; i++) {
      const x = i * 0.077;
      b.loft(
        ink,
        [
          [0, 0.469, -0.162, 0.06],
          [x * 0.52, 0.59, -0.25, 0.112],
          [x, 0.62 - 0.018 * i * i, -0.49, 0.104],
          [x * 1.22, 0.52 - 0.022 * i * i, -0.76, 0.084],
          [x * 1.34, 0.213 - 0.032 * i * i, -0.919, 0.001],
        ],
        7,
      );
    }
  }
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
      king ? hot : paper,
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
    if (king)
      b.loft(
        paper,
        [
          [s * 0.186, -0.204, 0.417, 0.054],
          [s * 0.207, -0.126, 0.474, 0.039],
          [s * 0.23, -0.032, 0.503, 0.001],
        ],
        7,
        0.004,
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
  for (const side of ['L', 'R'] as const) {
    b.joint = `upper${side}`;
    b.oval(ash, 0, 0.121, 0, 0.135 * k, 0.205, 0.143 * k);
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
    b.oval(ash, 0, 0.161, 0, 0.157 * k, 0.25, 0.161 * k);
    b.joint = `shin${side}`;
    for (let i = 0; i < 3; i++)
      b.plate(i === 0 ? bronze : ash, 0, 0.108 + 0.065 * i, 0, 0.081, 0.057, 0.085, 0.87, 0.004);
  }
  b.joint = 'sword';
  cleaver(b);
  if (king) {
    b.joint = 'offhand';
    cleaver(b);
  }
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
  robe(b, true);
  b.joint = 'hood';
  b.oval(ink, 0, 0.062, 0, 0.374, 0.401, 0.348);
  b.oval(black, 0, 0.055, 0.223, 0.288, 0.314, 0.165);
  b.oval(ink, 0, 0.445, -0.213, 0.23, 0.233, 0.241);
  b.plate(gold, 0, 0.359, -0.213, 0.252, 0.057, 0.221, 0.96);
  for (const s of sides) {
    b.loft(
      ink,
      [
        [s * 0.27, 0.235, 0, 0.126],
        [s * 0.344, 0.119, 0.11, 0.104],
        [s * 0.313, -0.271, 0.146, 0.073],
        [s * 0.338, -0.596, 0.081, 0.007],
      ],
      9,
    );
    b.loft(
      flame,
      [
        [s * 0.029, 0.07, 0.394, 0.002],
        [s * 0.135, 0.077, 0.377, 0.017],
        [s * 0.252, 0.113, 0.314, 0.001],
      ],
      7,
      0,
      [0, 1, 0],
    );
    // Branched, back-swept dragon antlers and gold temple chains.
    b.loft(
      gold,
      [
        [s * 0.044, 0.196, 0.34, 0.026],
        [s * 0.259, 0.244, 0.269, 0.066],
        [s * 0.416, 0.367, 0.07, 0.054],
        [s * 0.55, 0.566, -0.088, 0.042],
        [s * 0.541, 0.819, -0.158, 0.002],
      ],
      9,
      0.005,
    );
    b.loft(
      gold,
      [
        [s * 0.46, 0.432, 0.023, 0.032],
        [s * 0.642, 0.471, -0.08, 0.026],
        [s * 0.763, 0.611, -0.192, 0.001],
      ],
      7,
      0.004,
    );
    b.loft(
      flame,
      [
        [s * 0.326, 0.214, 0.211, 0.046],
        [s * 0.446, 0.048, 0.192, 0.018],
        [s * 0.469, -0.318, 0.157, 0.015],
      ],
      7,
      0.001,
    );
    b.oval(gold, s * 0.469, -0.34, 0.157, 0.045, 0.057, 0.043, 0.003);
    b.loft(
      red,
      [
        [s * 0.469, -0.38, 0.157, 0.047],
        [s * 0.47, -0.537, 0.135, 0.077],
        [s * 0.489, -0.65, 0.071, 0.001],
      ],
      7,
      0.003,
    );
  }
  for (let j = -1; j <= 1; j++)
    b.loft(
      j ? gold : flame,
      [
        [0, 0.121, 0.4, 0.002],
        [j * 0.057, 0.307, 0.384, 0.059, 0.035],
        [j * 0.139, 0.474, 0.26, 0.054, 0.029],
        [j * 0.197, 0.757 - 0.19 * Math.abs(j), 0.124, 0.001],
      ],
      8,
      0.003,
    );
  // Twin war fans. Mirror the grip transforms, not the winding of the ribs.
  for (const joint of ['sword', 'offhand'] as const) {
    b.joint = joint;
    warFan(b);
  }
}

function warFan(b: Brush) {
  for (let i = 0; i <= 12; i++) {
    const a = (i - 6) * 0.148,
      x = sin(a),
      z = cos(a),
      l = i % 2 ? 0.876 : 0.9;
    b.loft(
      i % 2 ? red : garnet,
      [
        [x * 0.319, 0, z * 0.319, 0.026, 0.013],
        [x * 0.59, 0, z * 0.59, 0.052, 0.022],
        [x * l, 0, z * l, 0.079, 0.016],
      ],
      6,
      0.001,
      [z, 0, -x],
    );
    b.loft(
      i % 3 ? flame : gold,
      [
        [0, -0.01, -0.064, 0.014],
        [x * 0.34, -0.014, z * 0.34, 0.009],
        [x * l, -0.017, z * l, 0.008],
      ],
      6,
      0,
    );
    b.oval(flame, x * l, 0, z * l, 0.036, 0.019, 0.039, 0, 7);
  }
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
  // Bone fabric over a torn black kimono.
  b.joint = 'chest';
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
    for (let j = 0; j <= 16; j++) {
      const t = j / 16,
        w = (0.062 + 0.03 * cos(i * 3)) * (1 - t ** 2) + 0.001;
      path.push([
        x * (1 + 1.65 * t) + 0.22 * t,
        0.345 + h + t * (0.11 * sin(8 * t + i) + 0.044 * i - 0.071),
        -0.07 - length * t,
        w,
        0.42 * w,
      ]);
    }
    b.loft(spectre, path, 7, 0.002, [0, 1, 0]);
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
    for (let j = 0; j <= 22; j++) {
      const u = j / 22,
        r = 0.079 * k * (1 - u) ** 2 * Math.min(1, Math.sqrt(7 * u)) + 0.0008;
      stroke.push([x + 0.214 * u * u + 0.04 * u * sin(9 * u), y + k * (0.367 * u - 0.075), z - 0.271 * u * u, r]);
    }
    b.loft(spirit + i, stroke, 9, 0);
  }
}
