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
  for (let i = -5; i <= 5; i++) {
    const f = i / 5,
      path: Ring[] = [];
    for (let j = 0; j <= 24; j++) {
      const t = j / 24,
        w = (0.043 + 0.067 * sin(PI * t)) * (1 - t ** 4) + 0.001;
      path.push([
        f * (0.097 + 0.56 * t) + 0.16 * t * sin(6 * t + i * 0.48),
        -0.069 - 0.573 * sin(1.97 * t) + 0.105 * t * sin(8 * t + i * 0.61),
        -0.041 - t * (1.23 + 0.27 * cos(i * 2.2)) + 0.14 * t * t * sin(6 * t + i * 0.44),
        w,
        0.44 * w,
      ]);
    }
    b.loft(train, path, 7, 0.002, [0, 1, 0]);
  }
  b.joint = 'sash';
  for (let i = -6; i <= 6; i++) {
    const f = i / 6,
      path: Ring[] = [],
      layer = i < -2 ? -1 : i > 2 ? 1 : 0;
    for (let j = 0; j <= 32; j++) {
      const t = j / 32,
        w = (0.123 - 0.072 * Math.abs(f)) * (1 - t ** 4) + 0.001;
      const curl = Math.max(0, (t - 0.68) / 0.32);
      const drift = 0.153 * sin(8.3 * t + 0.8 * layer) * sin(PI * t * 0.98);
      const fall = i < -2 ? 0.61 : i > 2 ? 0.34 : 0.44;
      path.push([
        f * (0.081 + 0.39 * t) + 0.18 * t + 0.13 * t * sin(6 * t + i * 0.41) - 0.25 * curl ** 2,
        0.016 -
          fall * t -
          drift +
          0.204 * f * sin(PI * t) +
          0.074 * sin(PI * t * 3 + i * 0.63) +
          (0.136 + 0.137 * cos(i * 2.02)) * sin(PI * curl) -
          0.207 * curl ** 2,
        -0.027 - t * (2.16 + 0.22 * layer + 0.07 * cos(i * 2.12)) + 0.461 * curl ** 3,
        w,
        w * 0.63,
      ]);
    }
    b.loft(i === -1 || i === 4 ? 34 : hair, path, 8, 0.002, [0, 1, 0]);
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
          [i * 0.028, 0.047, 0.208 - 0.019 * Math.abs(i), 0.001],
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
        [0, -0.118, 0.93, 0.166, 0.142],
        [0, -0.114, 0.98, 0.145, 0.152],
      ],
      14,
      0.003,
    );
    b.loft(
      gold,
      [
        [0, -0.11, 0.927, 0.17, 0.149],
        [0, -0.114, 0.985, 0.158, 0.157],
        [0, -0.114, 0.98, 0.143, 0.139],
      ],
      14,
      0,
    );
    b.loft(
      silk,
      [
        [0, -0.114, 0.971, 0.139, 0.134],
        [0, -0.114, 0.972, 0.001],
      ],
      14,
      0,
    );
    b.joint = s < 0 ? 'upperR' : 'upperL';
    for (let i = -3; i <= 3; i++) {
      const f = i / 3,
        path: Ring[] = [];
      for (let j = 0; j <= 22; j++) {
        const t = j / 22,
          w = (0.066 + 0.076 * sin(PI * t)) * (1 - t ** 3) + 0.001;
        const bend = 0.59 * t * t - 0.163 * sin(4.9 * t) + 0.107 * f;
        path.push([
          s * (bend - 0.107) + 0.15 * t,
          -0.086 - t * (0.793 + 0.136 * sin(i * 3.73)) + 0.052 * sin(6 * t),
          0.092 * f - (0.441 + 0.12 * f) * t * t,
          w,
          0.58 * w,
        ]);
      }
      b.loft(cuff, path, 7, 0.002, [1, 0, 0]);
    }

    b.joint = s < 0 ? 'bootR' : 'bootL';
    b.oval(ink, 0, 0.018, -0.027, 0.047, 0.029, 0.093, 0.001);
  }
}
