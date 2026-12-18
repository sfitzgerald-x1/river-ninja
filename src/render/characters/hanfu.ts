import type { Brush, Ring } from './model';

// The animated skeleton drives this costume, but it is the costume itself
// which defines the silhouette. All lengths here are in actor-local metres.
const ink = 3,
  red = 1,
  gold = 2,
  silk = 16,
  hair = 30,
  train = 31,
  cuff = 32,
  sash = 33;
const { sin, cos, PI } = Math;
export function hanfu(b: Brush) {
  b.joint = 'chest';
  b.loft(
    ink,
    [
      [0, 0.23, 0, 0.049],
      [0, 0.36, 0, 0.039],
      [0, 0.53, 0.014, 0.058],
    ],
    12,
    0.002,
  );
  b.loft(
    silk,
    [
      [0, -0.105, 0, 0.118, 0.086],
      [0, 0.033, 0, 0.094, 0.077],
      [0, 0.168, 0, 0.141, 0.112],
      [0, 0.249, 0, 0.163, 0.085],
      [0, 0.3, 0, 0.054, 0.054],
    ],
    18,
    0.003,
  );
  for (const s of [-1, 1]) {
    b.loft(
      red,
      [
        [0.056 * s, 0.315, 0.016, 0.033],
        [0.106 * s, 0.253, 0.051, 0.063],
        [0.063 * s, 0.191, 0.099, 0.053, 0.031],
        [-0.065 * s, 0.059, 0.076, 0.031],
      ],
      9,
      0.002,
    );
    b.loft(
      gold,
      [
        [0.044 * s, 0.328, 0.015, 0.005],
        [0.077 * s, 0.273, 0.096, 0.008],
        [0.033 * s, 0.194, 0.132, 0.008],
        [-0.088 * s, 0.062, 0.09, 0.005],
      ],
      6,
      0,
    );
  }
  b.plate(gold, 0, -0.007, 0, 0.123, 0.083, 0.104, 0.966, 0.001);
  b.oval(gold, 0, 0.021, 0.105, 0.036, 0.032, 0.021, 0.001);
  b.joint = 'hips';
  // Ink underskirt uninterrupted from the sash to the instep.
  b.loft(
    ink,
    [
      [0, 0.092, 0, 0.103, 0.09],
      [0, -0.059, 0, 0.152, 0.121],
      [0, -0.34, -0.047, 0.207, 0.175],
      [0, -0.565, -0.106, 0.246, 0.213],
      [0, -0.804, -0.11, 0.285, 0.237],
      [0, -0.825, -0.125, 0.017],
    ],
    22,
    0.003,
  );
  for (let i = 0; i < 18; i++) {
    const a = (i * PI) / 9,
      x = cos(a),
      z = sin(a);
    const path: Ring[] = [];
    for (let j = 0; j <= 18; j++) {
      const t = j / 18,
        w = (0.036 + 0.087 * sin(2.07 * t)) * (1 - 0.9 * t ** 9);
      const bend = t * t * (0.093 + 0.119 * cos(2 * i));
      path.push([
        x * (0.111 + 0.187 * t) + 0.144 * sin(t * 5.7) * t + bend,
        -t * (0.825 - 0.044 * z - 0.044 * cos(i * 4)),
        z * (0.085 + 0.162 * t) - 0.152 * t * t - bend,
        w,
        0.022 * (1 - 0.9 * t ** 7),
      ]);
    }
    b.loft(i === 4 || i === 5 ? ink : i % 3 ? silk : red, path, 7, 0.002, [-z, 0, x]);
  }
  // Flame tips, the narrow tails of the knot and the locks use the same
  // centreline sampling but different gravity, widths and brush pressure.
  for (let i = -2; i <= 2; i++) {
    const f = i / 2,
      path: Ring[] = [];
    for (let j = 0; j <= 24; j++) {
      const t = j / 24,
        w = (0.083 + 0.093 * sin(PI * t)) * (1 - t ** 2) + 0.001;
      path.push([
        f * (0.097 + 0.53 * t) + 0.18 * t * sin(6 * t + i * 0.48),
        -0.069 - 0.485 * sin(2.15 * t) + 0.175 * t * sin(8 * t + i * 1.2),
        -0.041 - t * (1.25 + 0.34 * cos(i * 2.2)) - 0.114 * t * t * sin(6 * t + i * 0.44),
        w,
        0.44 * w,
      ]);
    }
    b.loft(train, path, 7, 0.002, [0, 1, 0]);
  }
  b.joint = 'sash';
  // Separate brush bundles and flyaways. Depth is strictly monotone:
  // tips keep moving with the stroke instead of doubling back into hooks.
  for (let i = -3; i <= 3; i++) {
    const f = i / 3,
      phase = 1.73 * i;
    for (let stroke = 0; stroke < 3; stroke++) {
      const path: Ring[] = [],
        fly = stroke === 1;
      const length = 1.94 + 0.37 * sin(2.4 * i) + (fly ? 0.16 : 0);
      for (let j = 0; j <= 32; j++) {
        const t = j / 32,
          taper = (1 - t * t) ** 1.38;
        const w = (0.064 + 0.049 * sin(PI * t)) * taper;
        const y =
          0.03 -
          (0.267 + 0.169 * f) * t +
          0.173 * sin(t * 8.3 + 0.39 * i) * sin(PI * t * 0.9) +
          0.104 * t * sin(phase + 6 * t);
        const strokeWidth = stroke === 0 ? w : fly ? 0.023 * taper : 0.008 * taper;
        path.push([
          f * (0.076 + 0.355 * t) + 0.145 * t * sin(5.3 * t + i * 0.54) + (fly ? 0.13 * t * sin(phase + t * 6) : 0),
          y + (stroke === 2 ? w * 0.954 : fly ? 0.172 * t * cos(phase + 4 * t) : 0),
          -0.046 - length * t,
          strokeWidth + 0.0005,
          stroke === 2 ? w * 0.166 + 0.0005 : strokeWidth * 0.68 + 0.0005,
        ]);
      }
      b.loft(stroke === 2 ? 34 : hair, path, stroke === 0 ? 8 : 5, 0.0004, [0, 1, 0]);
    }
  }
  for (const s of [-1, 1]) {
    b.joint = 'hips';
    const tail: Ring[] = [];
    for (let j = 0; j <= 23; j++) {
      const t = j / 23;
      tail.push([
        s * (0.025 + 0.89 * t + 0.044 * sin(7 * t)),
        -0.29 * t - 0.083 * sin(8 * t) * t - 0.066 * sin(t * PI),
        0.121 + 0.078 * sin(7 * t) - 0.874 * t * t,
        0.03 * (1 - t ** 5) + 0.001,
        0.008,
      ]);
    }
    b.loft(sash, tail, 7, 0, [0, 1, 0]);
    b.joint = s < 0 ? 'sword' : 'offhand';
    b.oval(ink, 0, 0.016, 0.049, 0.044, 0.017, 0.073, 0.001);
    for (let i = -2; i <= 2; i++)
      b.loft(
        ink,
        [
          [i * 0.017, 0.016, 0.065, 0.012],
          [i * 0.021, 0.024, 0.139 - 0.007 * Math.abs(i), 0.009],
          [i * 0.03, 0.049 + 0.01 * i, 0.208 - 0.023 * Math.abs(i), 0.001],
        ],
        6,
        0.001,
      );
    // Forearm and sleeve mouth. Thin silk folds cover the hand only to
    // the wrist. Guide the gold hem along the opening, not around a fist.
    b.loft(
      ink,
      [
        [0, 0.012, -0.158, 0.039],
        [0, 0.011, -0.051, 0.029],
        [0, 0.016, 0.07, 0.024],
      ],
      9,
      0.001,
    );
    b.joint = s < 0 ? 'armR' : 'armL';
    b.loft(
      red,
      [
        [0, 0, 0, 0.066],
        [0, -0.021, 0.38, 0.077],
        [0, -0.062, 0.69, 0.113],
        [0, -0.093, 0.9, 0.122, 0.099],
        [0, -0.098, 0.94, 0.102, 0.101],
      ],
      14,
      0.003,
    );
    b.loft(
      gold,
      [
        [0, -0.093, 0.91, 0.121, 0.109],
        [0, -0.098, 0.949, 0.115, 0.107],
      ],
      14,
      0,
    );
    b.loft(
      silk,
      [
        [0, -0.098, 0.954, 0.109, 0.099],
        [0, -0.098, 0.956, 0.001],
      ],
      14,
      0,
    );
    b.joint = s < 0 ? 'upperR' : 'upperL';
    for (let i = -1; i <= 1; i++) {
      const f = i,
        path: Ring[] = [];
      for (let j = 0; j <= 22; j++) {
        const t = j / 22,
          w = (0.087 + 0.15 * sin(PI * t)) * (1 - t ** 2) + 0.001;
        const bend = 0.31 * t * t - 0.114 * sin(5.8 * t) + 0.097 * f;
        path.push([
          s * (bend - 0.107) + 0.15 * t,
          -0.068 - (s < 0 ? 0.808 : 0.574) * sin(t * 2.16) + 0.159 * t * sin(7 * t + f * 1.76),
          0.081 * f - (0.684 + 0.25 * f) * t * t,
          w,
          0.58 * w,
        ]);
      }
      b.loft(cuff, path, 7, 0.002, [1, 0, 0]);
    }

    b.joint = s < 0 ? 'bootR' : 'bootL';
    // The gathered skirt clears the slippers on landing. Carry the same
    // stroke up into its lining so the instep never floats below the hem.
    b.loft(
      ink,
      [
        [0, -0.01, -0.027, 0.003],
        [0, -0.006, -0.027, 0.036, 0.076],
        [0, 0.017, -0.027, 0.047, 0.093],
        [0, 0.035, -0.039, 0.046, 0.066],
        [0, 0.054, -0.053, 0.031, 0.037],
        [0, 0.15, -0.062, 0.036],
        [0, 0.32, -0.072, 0.047],
        [0, 0.42, -0.076, 0.054],
        [0, 0.43, -0.076, 0.002],
      ],
      12,
      0.001,
    );
  }
}
