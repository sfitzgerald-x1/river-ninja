import type { Brush, Ring } from './model';

// All the cloth, the hands and the staff live in one socket mesh.
const robe = 60,
  edge = 61,
  fold = 62,
  eye = 65;
const { sin, cos, PI } = Math;

const charcoal = 35, voidInk = 3, gilt = 21;

function straightHood(b: Brush) {
  b.joint = 'hood';
  // Square sections run from the closed back over the brow, then turn
  // inside the opening. Leave the whole face in shadow behind the lip.
  const brow: Ring = [0, 0, 0.177, 0.145, 0.154];
  const lip: Ring = [0, 0, 0.183, 0.126, 0.132];
  b.loft(charcoal, [
    [0, 0, -0.168, 0.001], [0, 0, -0.15, 0.091, 0.12],
    [0, 0, -0.094, 0.137, 0.14], [0, 0, 0.034, 0.161, 0.158],
    [0, 0, 0.127, 0.154, 0.157], brow,
  ], 24, 0.006, [1, 0, 0], true);
  // Round the crown above the straight temple folds without rounding
  // the cut of the opening.
  b.loft(charcoal, [
    [0, 0.09, 0.006, 0.155, 0.127], [0, 0.135, 0.006, 0.158, 0.128],
    [0, 0.167, 0.006, 0.131, 0.127], [0, 0.187, 0.006, 0.079, 0.092],
    [0, 0.191, 0.006, 0.001],
  ], 18, 0.004);
  b.loft(charcoal, [brow, lip], 24, 0, [1, 0, 0], true);
  // Reverse the winding inside the hood, including the cap behind the eyes.
  b.loft(voidInk, [[0, 0, 0.183, 0.126, -0.132], [0, 0, 0.137, 0.123, -0.13], [0, 0, 0.136, 0.001, -0.001]], 24, 0, [1, 0, 0], true);
  for (const s of [-1, 1]) {
    b.loft(gilt, [
      [0, 0.144, 0.184, 0.005], [s * 0.076, 0.13, 0.184, 0.007],
      [s * 0.114, 0.111, 0.184, 0.007], [s * 0.127, 0.066, 0.184, 0.006],
      [s * 0.13, -0.036, 0.184, 0.005], [s * 0.127, -0.094, 0.184, 0.001],
    ], 7, 0, [0, 0, 1]);
    b.loft(eye, [
      [s * 0.016, -0.004, 0.152, 0.006], [s * 0.027, -0.001, 0.154, 0.01, 0.004],
      [s * 0.064, 0.011, 0.152, 0.012, 0.004], [s * 0.098, 0.033, 0.15, 0.001],
    ], 8, 0, [0, 1, 0]);
    // Heavy cloth runs straight down the temples, then folds onto the shoulders.
    b.loft(charcoal, [
      [s * 0.114, 0.086, 0.007, 0.025, 0.107],
      [s * 0.132, -0.041, 0.002, 0.036, 0.159],
      [s * 0.147, -0.14, -0.023, 0.046, 0.162],
      [s * 0.198, -0.221, -0.056, 0.018, 0.116],
      [s * 0.218, -0.242, -0.082, 0.001],
    ], 12, 0.004);
  }
  b.loft(charcoal, [
    [0, -0.237, -0.085, 0.198, 0.057], [0, -0.168, -0.085, 0.173, 0.116],
    [0, -0.05, -0.085, 0.156, 0.094], [0, 0.092, -0.06, 0.117, 0.074],
  ], 16, 0.004);
  b.joint = 'neck';
  b.oval(voidInk, 0, -0.02, 0, 0.235, 0.168, 0.221, 0.005);
}

// Two nested squares leave a dark centre in the gilt clasp.
function clasp(b: Brush, x: number, y: number, z: number, r: number) {
  b.loft(gilt, [[x, y - r, z, 0.001], [x, y, z, r, 0.018], [x, y + r, z, 0.001]], 8, 0.002);
  b.loft(voidInk, [[x, y - r * 0.64, z + 0.016, 0.001], [x, y, z + 0.016, r * 0.64, 0.008], [x, y + r * 0.64, z + 0.016, 0.001]], 6, 0);
}

function mantle(b: Brush) {
  b.joint = 'chest';
  b.loft(
    robe,
    [
      [0, -0.14, 0, 0.156, 0.115],
      [0, -0.01, 0, 0.174, 0.132],
      [0, 0.17, 0, 0.224, 0.155],
      [0, 0.264, 0, 0.272, 0.152],
      [0, 0.334, 0, 0.232, 0.132],
      [0, 0.406, 0, 0.135, 0.123],
      [0, 0.474, 0, 0.105],
    ],
    18,
    0.005,
  );
  // The high wrap closes under the jaw. Turn up both lapels to frame
  // the hood with a continuous stroke of violet.
  b.loft(fold, [[0, 0.294, 0, 0.154], [0, 0.376, 0, 0.219, 0.198],
    [0, 0.442, 0, 0.207, 0.193], [0, 0.463, 0, 0.128]], 20, 0.005);
  for (const s of [-1, 1]) {
    const x = s * 0.379, y = 0.604;
    b.loft(charcoal, [
      [x, y, -0.083, 0.004], [s * 0.276, 0.452, -0.038, 0.074, 0.122],
      [s * 0.259, 0.373, 0.038, 0.085, 0.112],
      [s * 0.139, 0.302, 0.131, 0.087, 0.075], [0, 0.218, 0.158, 0.074, 0.04],
      [-s * 0.119, -0.024, 0.109, 0.013],
    ], 10, 0.004, [0, 1, 0]);
    b.loft(edge, [
      [x, y, -0.073, 0.002], [s * 0.273, 0.484, 0.027, 0.066, 0.062],
      [s * 0.266, 0.425, 0.091, 0.048, 0.055],
      [s * 0.151, 0.347, 0.176, 0.05, 0.044], [0, 0.254, 0.193, 0.038, 0.027],
      [-s * 0.103, 0.048, 0.13, 0.006],
    ], 10, 0, [0, 1, 0]);
    b.loft(gilt, [
      [x, y, -0.073, 0.002], [s * 0.266, 0.39, 0.154, 0.009],
      [s * 0.159, 0.313, 0.216, 0.01], [0, 0.224, 0.212, 0.009],
      [-s * 0.097, 0.022, 0.121, 0.002],
    ], 6, 0, [0, 1, 0]);
  }
  clasp(b, 0, 0.218, 0.22, 0.044);
}

// Open the front around both legs. Each overlapping gore has an ink
// face and a narrower, inset lining. All three layers (including the gold
// piping) bind to the same two guide seams in bindRobe.
function coat(b: Brush) {
  b.joint = 'topString';
  for (let i = 2; i <= 10; i++) {
    const a = (i * PI) / 6, x = sin(a), z = cos(a);
    const front = i === 2 || i === 10;
    const length = front ? 0.51 : 0.685 - 0.042 * cos(3 * a) + 0.018 * sin(4 * a);
    const face: Ring[] = [], lining: Ring[] = [], seam: Ring[] = [];
    for (const [t, width] of [[-0.1, 0.076], [0.07, 0.093], [0.32, 0.107],
      [0.62, 0.122], [0.85, 0.131], [0.96, 0.08], [1, 0.002]]) {
      const y = -length * t, radius = 0.211 - 0.32 * y;
      const u = x * radius, v = z * radius * 0.89;
      // Roll away from the opening; keep a flash of violet at either edge.
      const roll = front ? Math.sign(x) * -0.026 : 0;
      face.push([u, y, v, width, 0.018]);
      // Start under the sash, taper short of the tip and keep matching
      // cross-sections: mismatched diagonals can poke through on a hard bend.
      if (t > 0 && t < 1)
        lining.push([u - x * 0.027 + roll * z, y, v - z * 0.027 - roll * x, width * 0.94, 0.009]);
      if (front || i === 4 || i === 8) {
        const selvedge = -Math.sign(x) * width * 0.9;
        seam.push([u + selvedge * z + 0.016 * x, y, v - selvedge * x + 0.016 * z, t === 1 ? 0.001 : 0.007]);
      }
    }
    b.loft(i % 2 ? fold : robe, face, 6, 0.004, [z, 0, -x], true);
    b.loft(edge, lining, 6, 0, [z, 0, -x], true);
    if (seam.length) b.loft(gilt, seam, 3, 0, [z, 0, -x]);
  }
}

export function conjurer(b: Brush) {
  straightHood(b);
  mantle(b);
  coat(b);
  b.joint = 'hips';
  b.oval(fold, 0, -0.049, 0, 0.189, 0.135, 0.152, 0.002);
  for (let i = 0; i < 2; i++) {
    const path: Ring[] = [];
    for (let j = 0; j <= 24; j++) {
      const a = (j * PI) / 12;
      path.push([0.165 * sin(a), 0.048 + 0.047 * i + 0.015 * sin(a * 2 + i), 0.139 * cos(a), 0.041, 0.027]);
    }
    b.loft(i ? charcoal : fold, path, 8, 0.003, [0, 1, 0]);
  }
  clasp(b, 0, 0.064, 0.174, 0.061);
  for (const side of ['R', 'L'] as const) {
    b.joint = `thigh${side}`;
    b.loft(
      fold,
      [
        [0, -0.055, 0, 0.091],
        [0, 0.154, 0, 0.112],
        [0.008, 0.275, 0.008, 0.129, 0.123],
        [0, 0.352, 0, 0.092],
        [0, 0.414, 0, 0.054],
      ],
      13,
      0.004,
    );
    b.joint = `shin${side}`;
    b.loft(
      fold,
      [
        [0, -0.053, 0, 0.068],
        [0, 0.06, 0, 0.082],
        [0, 0.196, 0, 0.065],
        [0, 0.387, 0, 0.044],
        [0, 0.428, 0, 0.04],
      ],
      12,
      0.004,
    );
    b.joint = `boot${side}`;
    b.loft(
      fold,
      [
        [0, -0.053, 0, 0.014],
        [0, -0.014, 0, 0.062],
        [0, 0.067, 0, 0.069, 0.055],
        [0, 0.147, -0.029, 0.065, 0.044],
        [0, 0.211, -0.051, 0.036, 0.031],
        [0, 0.224, -0.053, 0.003],
      ],
      10,
      0.006,
    );
    b.joint = `upper${side}`;
    b.loft(
      robe,
      [
        [0, -0.09, 0, 0.028],
        [0, -0.024, 0, 0.116],
        [0, 0.062, 0, 0.134],
        [0, 0.153, 0, 0.114],
        [0, 0.251, 0, 0.082],
        [0, 0.346, 0, 0.057],
      ],
      12,
      0.004,
    );
    b.joint = `arm${side}`;
    // End the loose sleeve above the wrist. Bind the hand to the same
    // palm and grip as before; the wraps end at the solved wrist (z=.29).
    b.loft(robe, [
      [0, 0, -0.066, 0.066], [0, -0.012, 0.011, 0.089],
      [0, -0.027, 0.084, 0.098, 0.105], [0, -0.037, 0.135, 0.089, 0.104],
      [0, 0, 0.152, 0.063],
    ], 14, 0.004);
    b.loft(fold, [[0, 0, 0.083, 0.068], [0, 0, 0.25, 0.051], [0, 0, 0.315, 0.044]], 12, 0.003);
    for (let i = 0; i < 4; i++) {
      const z = 0.16 + i * 0.035, r = 0.068 - i * 0.004;
      b.loft(i === 3 ? gilt : i % 2 ? fold : charcoal,
        [[0.005, 0, z - 0.016, r], [0, 0, z, r + 0.003], [-0.003, 0, z + 0.012, r]], 10, 0.001);
    }
  }
  b.joint = 'sword';
  b.oval(fold, 0, 0, 0.042, 0.056, 0.034, 0.078, 0.002, 10);
  b.loft(charcoal, [[0.041, 0, 0.024, 0.023], [0.066, 0.024, 0.066, 0.019], [0.056, 0.053, 0.092, 0.008]], 7, 0.002);
  for (let i = -1.5; i <= 1.5; i++) {
    const len = 0.173 - 0.013 * Math.abs(i);
    b.loft(
      robe,
      [
        [i * 0.018, 0, 0.057, 0.014],
        [i * 0.022, 0.009, len - 0.048, 0.013],
        [i * 0.026, 0.041, len - 0.015, 0.009],
        [i * 0.025, 0.053, len, 0.002],
      ],
      6,
      0.001,
    );
  }
  b.joint = 'offhand';
  b.oval(fold, 0, 0, 0, 0.061, 0.072, 0.059, 0.003, 9);
  b.loft(charcoal, [[0.047, 0.031, 0, 0.02], [0.044, 0.05, 0.04, 0.019], [0.011, 0.021, 0.064, 0.012]], 7, 0.002);
  for (let i = -1; i <= 2; i++) b.oval(robe, 0, 0.027 * i - 0.016, 0.043, 0.051, 0.016, 0.022, 0.001, 7);
  oathStaff(b);
}

function oathStaff(b: Brush) {
  // Keep the bands and inlay in antique gold. Only the iron inside the
  // three prongs takes the violet light around the flame socket.
  const ink = 0, iron = 12, antique = 21, ember = 90;
  b.joint = 'bow';
  // The grips slide along local Y. Keep the lower span straight and the
  // iron shoe at -1.13, the same ground stop used by the planted wrist.
  b.loft(ink, [
    [0, -1.13, 0, 0.002], [0, -1.066, 0, 0.033], [0, -0.99, 0, 0.024],
    [0, 0.323, 0, 0.026], [0.004, 0.38, 0, 0.039], [0.021, 0.462, 0, 0.054],
    [0.03, 0.5, 0, 0.009],
  ], 8, 0.004);
  for (const [y, r, x] of [
    [-1.034, 0.036, 0], [-0.91, 0.032, 0],
    [0.21, 0.032, 0], [0.292, 0.034, 0], [0.386, 0.048, 0.006],
  ]) {
    b.loft(antique, [
      [x, y - 0.017, 0, 0.022], [x, y - 0.012, 0, r],
      [x, y + 0.009, 0, r], [x, y + 0.013, 0, 0.022],
    ], 8, 0.001);
  }
  // The long blade sweeps back, leaving a hollow centred on the live
  // flame socket (0.03, 0.62, 0). Two forward barbs frame it from below.
  b.loft(ember, [
    [0.013, 0.419, 0, 0.033], [0.03, 0.505, -0.058, 0.059, 0.025],
    [0.03, 0.633, -0.092, 0.043, 0.019], [0.03, 0.704, -0.082, 0.053, 0.023],
    [0.03, 0.828, -0.047, 0.001],
  ], 4, 0.005);
  b.loft(antique, [
    [0.03, 0.674, -0.065, 0.002], [0.03, 0.704, -0.059, 0.015, 0.006],
    [0.03, 0.761, -0.055, 0.001],
  ], 4, 0);
  for (const s of [-1, 1]) {
    b.loft(ink, [
      [0.018, 0.434, 0, 0.031], [0.03 + s * 0.087, 0.494, 0.012, 0.039, 0.048],
      [0.03 + s * 0.117, 0.562, 0.021, 0.025, 0.034],
      [0.03 + s * 0.116, 0.623, 0.025, 0.023, 0.02],
      [0.03 + s * 0.146, 0.716, 0.038, 0.001],
    ], 6, 0.004, [0, 0, 1]);
    b.loft(ember, [
      [0.03, 0.443, 0.031, 0.003], [0.03 + s * 0.069, 0.503, 0.04, 0.018, 0.014],
      [0.03 + s * 0.105, 0.569, 0.041, 0.011, 0.009],
      [0.03 + s * 0.137, 0.69, 0.041, 0.001],
    ], 4, 0);
  }
  // A short oath seal, well above the top hand.
  b.loft(ink, [[0.034, 0.45, 0, 0.008], [0.095, 0.407, 0, 0.006], [0.117, 0.326, 0, 0.006]], 5, 0.001);
  b.loft(iron, [
    [0.117, 0.349, 0, 0.002], [0.117, 0.345, 0, 0.028, 0.007],
    [0.127, 0.249, 0.013, 0.032, 0.006],
    [0.119, 0.165, 0.031, 0.002],
  ], 4, 0.003);
  b.loft(antique, [
    [0.102, 0.34, 0.005, 0.004], [0.141, 0.277, 0.014, 0.009],
    [0.112, 0.25, 0.017, 0.005], [0.12, 0.19, 0.027, 0.001],
  ], 4, 0);
}
