import * as T from 'three';
import { Brush, type Ring } from '../../render/characters/model';

// Three silhouette maquettes, in metres. There is no mannequin under the
// robe: the brush narrows from the obi directly into a floating ink stroke.
export const wisps = ['Foxfire', 'Paper Vow', 'Moon Moth'] as const;
export type Wisp = (typeof wisps)[number];
type Point = [number, number, number];
const [ink, shade, dye, light, bone, fire, eye, seal, brass, ash] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const palettes: Record<Wisp, string[]> = {
  Foxfire: ['101828', '223454', '296da0', '81d8ef', 'fff8e3', '4ae4ff', 'efffff', 'ba4237', 'd6ac6b', 'a5c2ca'],
  'Paper Vow': ['101d29', '233947', '237b82', '85dcda', 'f5edcd', '57ffe5', 'e4fffc', 'a03626', 'e3b46d', 'bacfc6'],
  'Moon Moth': ['14162e', '283051', '485cac', 'acc4ff', 'f2f6ff', '76d6ff', 'f9ffff', '7257ac', 'ddbd80', 'afb8dc'],
};

// Draw each tapered stroke with a stable transverse axis, including the
// radial facets on the mask. The round cap shrinks to a single brush hair.
function stroke(b: Brush, color: number, points: Ring[], line = 0, depth = false) {
  b.loft(color, points, 8, line, depth ? [0, 0, 1] : [0, 1, 0]);
}
function crescent(
  b: Brush,
  color: number,
  x: number,
  y: number,
  z: number,
  r: number,
  a: number,
  sweep: number,
  width: number,
) {
  const path: Ring[] = [];
  for (let i = 0; i <= 32; i++) {
    const t = i / 32,
      u = a + sweep * t;
    path.push([x + Math.cos(u) * r, y + Math.sin(u) * r, z, width * Math.sin(t * Math.PI) ** 0.6 + 0.0001]);
  }
  stroke(b, color, path, 0, true);
}

function mask(b: Brush, style: Wisp) {
  const fox = style === 'Foxfire',
    paper = style === 'Paper Vow';
  // Face origin is just above the knot. A mourning hood overhangs the
  // hollow, the fox has a projecting muzzle, the moth a split ivory brow.
  b.loft(
    paper ? bone : shade,
    [
      [0, -0.24, 0, 0.02],
      [0, -0.15, 0, 0.239, 0.205],
      [0, 0.03, -0.015, 0.254, 0.241],
      [0, 0.17, -0.051, 0.221, 0.221],
      [0, 0.26, -0.1, 0.132, 0.155],
      [0.038, 0.29, -0.17, 0.006],
    ],
    22,
    0.012,
  );
  b.oval(ink, 0, 0, 0.085, 0.216, 0.221, 0.167, 0.006, 20);
  if (!paper) {
    b.loft(
      bone,
      [
        [0, -0.195, 0.217, 0.002],
        [0, -0.146, 0.211, 0.083, 0.064],
        [0, -0.066, 0.18, 0.158, 0.086],
        [0, 0.072, 0.151, 0.204, 0.127],
        [0, 0.145, 0.13, 0.171, 0.102],
        [0, 0.191, 0.121, 0.008],
      ],
      22,
      0.005,
    );
    for (const s of [-1, 1]) {
      if (fox) {
        b.loft(
          ink,
          [
            [s * 0.141, 0.068, 0.065, 0.079],
            [s * 0.19, 0.173, 0.054, 0.096, 0.074],
            [s * 0.235, 0.316, 0.038, 0.051, 0.044],
            [s * 0.252, 0.446, -0.051, 0.001],
          ],
          10,
          0.006,
        );
        b.loft(
          bone,
          [
            [s * 0.13, 0.074, 0.128, 0.047],
            [s * 0.188, 0.167, 0.114, 0.09, 0.043],
            [s * 0.223, 0.278, 0.085, 0.044, 0.035],
            [s * 0.249, 0.375, 0.021, 0.001],
          ],
          9,
          0.003,
        );
        b.loft(
          shade,
          [
            [s * 0.136, 0.105, 0.182, 0.012],
            [s * 0.193, 0.162, 0.155, 0.052, 0.018],
            [s * 0.223, 0.292, 0.107, 0.001],
          ],
          8,
          0,
        );
        b.loft(
          seal,
          [
            [s * 0.165, 0.114, 0.211, 0.002],
            [s * 0.192, 0.158, 0.179, 0.026, 0.009],
            [s * 0.217, 0.248, 0.145, 0.001],
          ],
          8,
          0,
        );
        stroke(b, seal, [
          [s * 0.035, -0.101, 0.285, 0.001],
          [s * 0.124, -0.041, 0.259, 0.014],
          [s * 0.189, -0.014, 0.224, 0.001],
        ]);
        stroke(b, seal, [
          [s * 0.114, -0.102, 0.253, 0.001],
          [s * 0.131, -0.067, 0.252, 0.009],
          [s * 0.17, -0.05, 0.231, 0.001],
        ]);
      } else {
        b.loft(
          shade,
          [
            [s * 0.107, 0.034, 0.196, 0.026],
            [s * 0.17, 0.149, 0.143, 0.074, 0.051],
            [s * 0.208, 0.24, 0.09, 0.034],
            [s * 0.32, 0.324, -0.089, 0.001],
          ],
          10,
          0.005,
        );
        stroke(b, bone, [
          [s * 0.068, 0.121, 0.254, 0.01],
          [s * 0.202, 0.164, 0.214, 0.044],
          [s * 0.328, 0.254, 0.066, 0.002],
        ]);
        stroke(b, ink, [
          [s * 0.09, -0.009, 0.27, 0.02],
          [s * 0.085, -0.087, 0.27, 0.012],
          [s * 0.05, -0.17, 0.252, 0.001],
        ]);
      }
      // Set the cold slit inside a wider pool of solid ink, not on a white cheek.
      stroke(b, ink, [
        [s * 0.019, -0.016, 0.28, 0.001],
        [s * 0.075, -0.01, 0.278, 0.04, 0.015],
        [s * 0.15, 0.028, 0.25, 0.032, 0.014],
        [s * 0.21, 0.092, 0.195, 0.001],
      ]);
      stroke(b, fire, [
        [s * 0.04, -0.016, 0.307, 0.001],
        [s * 0.105, 0.002, 0.292, 0.014, 0.009],
        [s * 0.167, 0.043, 0.263, 0.001],
      ]);
      stroke(b, eye, [
        [s * 0.055, -0.014, 0.314, 0.001],
        [s * 0.097, 0, 0.301, 0.007],
        [s * 0.145, 0.028, 0.281, 0.001],
      ]);
    }
    b.loft(
      ink,
      [
        [0, -0.133, 0.289, 0.001],
        [0, -0.09, 0.285, 0.033, 0.02],
        [0, 0.059, 0.28, 0.001],
      ],
      8,
      0,
    );
    b.loft(
      fox ? seal : dye,
      [
        [0, 0.021, 0.286, 0.001],
        [0, 0.106, 0.265, 0.028, 0.01],
        [0, 0.187, 0.154, 0.001],
      ],
      8,
      0,
    );
    stroke(
      b,
      ink,
      [
        [0.069, 0.18, 0.194, 0.001],
        [0.044, 0.124, 0.251, 0.006],
        [0.079, 0.098, 0.269, 0.005],
        [0.058, 0.047, 0.291, 0.002],
      ],
      0,
      true,
    );
  } else {
    // A bell-shaped shroud with a red seal hanging from its peak.
    for (const s of [-1, 1]) {
      b.loft(
        ash,
        [
          [s * 0.1, 0.204, 0.067, 0.055],
          [s * 0.197, 0.11, 0.076, 0.056, 0.104],
          [s * 0.232, -0.11, 0.06, 0.056, 0.142],
          [s * 0.307, -0.265, 0.022, 0.082, 0.144],
          [s * 0.415, -0.335, -0.136, 0.001],
        ],
        12,
        0.008,
      );
      stroke(b, fire, [
        [s * 0.012, -0.022, 0.26, 0.001],
        [s * 0.082, -0.006, 0.255, 0.024, 0.009],
        [s * 0.187, 0.047, 0.202, 0.001],
      ]);
      stroke(b, eye, [
        [s * 0.017, -0.023, 0.27, 0.001],
        [s * 0.087, -0.003, 0.265, 0.012],
        [s * 0.169, 0.032, 0.224, 0.001],
      ]);
    }
    b.loft(
      bone,
      [
        [0.017, -0.112, 0.297, 0.061, 0.005],
        [-0.003, 0.083, 0.273, 0.066, 0.006],
        [-0.019, 0.248, 0.13, 0.073, 0.008],
      ],
      8,
      0.004,
      [1, 0, 0],
      true,
    );
    b.plate(seal, 0.007, -0.08, 0.299, 0.039, 0.063, 0.004, 1, 0);
    for (let i = 0; i < 5; i++) {
      const y = 0.004 + i * 0.03,
        z = y < 0.085 ? 0.299 - 0.123 * y : 0.288 - 0.86 * (y - 0.085);
      stroke(b, ink, [
        [-0.052 + 0.013 * (i % 3), y, z, 0.002],
        [0.008, y + 0.01, z, 0.007],
        [0.044, y - 0.001, z, 0.001],
      ]);
    }
    stroke(
      b,
      ink,
      [
        [0.018, 0.003, 0.303, 0.001],
        [-0.017, 0.1, 0.241, 0.007],
        [0.014, 0.203, 0.181, 0.001],
      ],
      0,
      true,
    );
  }
}

function soul(b: Brush, x: number, y: number, z: number, r: number) {
  const p = (u: number, v: number, w: number, d: number): Ring => [x + u * r, y + v * r, z + w * r, d * r];
  b.loft(
    dye,
    [
      p(0, -1, 0, 0.02),
      p(0, -0.42, 0, 0.86),
      p(0, 0.38, 0, 1),
      p(0.34, 1, 0, 0.62),
      p(1.07, 1.67, 0, 0.26),
      p(1.17, 2.63, 0, 0.001),
    ],
    14,
    0.004,
  );
  b.loft(
    fire,
    [
      p(0, -0.87, 0.48, 0.001),
      p(-0.06, -0.21, 0.52, 0.74),
      p(0.04, 0.52, 0.49, 0.65),
      p(0.8, 1.33, 0.39, 0.21),
      p(1, 1.82, 0.31, 0.001),
    ],
    12,
    0,
  );
  b.oval(eye, x - r * 0.15, y - r * 0.1, z + r, r * 0.42, r * 0.52, r * 0.25, 0);
  stroke(b, light, [p(-0.59, -0.48, 0.2, 0.03), p(-1.1, 0.22, 0.3, 0.14), p(-0.75, 1.57, 0.2, 0.001)], 0, true);
}

function mantle(b: Brush, silk: Brush, style: Wisp) {
  const fox = style === 'Foxfire',
    paper = style === 'Paper Vow';
  b.loft(
    shade,
    [
      [0, 0.655, 0, 0.11, 0.077],
      [0, 0.832, 0, 0.16, 0.142],
      [0, 1.02, 0, 0.209, 0.159],
      [0, 1.157, 0, 0.31, 0.171],
      [0, 1.26, 0, 0.093, 0.109],
    ],
    18,
    0.012,
  );
  for (const s of [-1, 1]) {
    stroke(
      b,
      light,
      [
        [s * 0.204, 1.187, 0.11, 0.025],
        [s * 0.067, 1.05, 0.17, 0.022],
        [s * -0.102, 0.838, 0.12, 0.011],
      ],
      0.003,
    );
    b.loft(
      ink,
      [
        [s * 0.204, 1.219, 0, 0.06],
        [s * 0.281, 1.159, 0.01, 0.131, 0.17],
        [s * 0.34, 1.049, 0, 0.129, 0.161],
        [s * 0.417, 0.98, -0.068, 0.003],
      ],
      12,
      0.008,
    );
    if (!fox && !paper) {
      // Broken moon behind the head. The torn wings are separate from the
      // sleeves so the blade can come forward without moving the silhouette.
      crescent(b, dye, 0, 1.491, -0.32, 0.456, s === 1 ? -0.52 : 2.07, 1.59, 0.035);
      crescent(b, fire, 0, 1.491, -0.32, 0.456, s === 1 ? -0.55 : 2.04, 1.62, 0.015);
      for (let j = 0; j < 4; j++) {
        const y = 1.825 - j * 0.252,
          w = 0.884 - j * 0.074;
        stroke(
          b,
          j % 2 ? dye : shade,
          [
            [s * 0.123, 1.15, -0.09, 0.082],
            [s * 0.439, 1.287 - j * 0.107, -0.22, 0.124, 0.045],
            [s * (w - 0.126), y - 0.159, -0.362, 0.091, 0.027],
            [s * w, y, -0.673, 0.002],
          ],
          0.005,
        );
        stroke(b, light, [
          [s * 0.177, 1.128, -0.035, 0.006],
          [s * 0.451, 1.288 - j * 0.108, -0.16, 0.021],
          [s * (w - 0.122), y - 0.158, -0.312, 0.01],
          [s * w, y, -0.673, 0.001],
        ]);
        b.oval(bone, s * (w - 0.174), y - 0.153, -0.266, 0.025, 0.044, 0.016, 0);
      }
    }
  }
  // Wide obi and three folds of the funeral cowl.
  b.plate(ink, 0, 0.792, 0, 0.211, 0.139, 0.169, 0.914, 0.007);
  b.plate(dye, 0, 0.822, 0, 0.218, 0.054, 0.179, 0.981, 0.002);
  b.oval(brass, 0, 0.849, 0.178, 0.047, 0.047, 0.012, 0.004);
  b.oval(ink, 0, 0.849, 0.191, 0.021, 0.021, 0.007, 0);
  for (let i = 0; i < 3; i++) {
    const y = 1.174 + i * 0.052;
    stroke(
      b,
      [shade, paper ? bone : dye, ink][i],
      [
        [-0.313, y + 0.051, -0.069, 0.022],
        [-0.252, y, 0.095, 0.074],
        [-0.037, y - 0.031, 0.175, 0.077],
        [0.196, y + 0.029, 0.139, 0.079],
        [0.313, y + 0.105, -0.057, 0.014],
      ],
      0.006,
    );
  }
  if (paper) {
    for (let j = 0; j < 15; j++) {
      const u = j / 7 - 1;
      b.oval(
        j % 4 === 3 ? brass : ink,
        u * 0.261,
        0.952 + u * u * 0.262,
        0.219 - u * u * 0.03,
        0.029,
        0.032,
        0.027,
        0.003,
        8,
      );
    }
    b.oval(brass, 0, 0.916, 0.253, 0.05, 0.058, 0.039, 0.004);
    stroke(b, ink, [
      [-0.045, 0.91, 0.281, 0.004],
      [0, 0.91, 0.294, 0.007],
      [0.045, 0.91, 0.281, 0.004],
    ]);
  }
  // Frayed strips of cloth fork behind the shoulders. The white edge is
  // only on one fold; the others are laid as transparent washes.
  for (let i = 0; i < 5; i++) {
    const h = i * 0.084,
      s = paper && i % 2 ? -1 : 1,
      w = paper ? 0.57 : fox ? 1.02 : 0.61;
    const start: Ring = [0.104 * s, 1.275, -0.084, 0.055];
    const path: Ring[] = [
      start,
      [s * 0.323, 1.32 - h * 0.4, -0.249, 0.066, 0.052],
      [s * 0.528, 1.25 - h, -0.47, 0.067, 0.021],
      [s * (w - 0.08), 1.422 - h * 1.65 - (paper ? 0.52 : 0), -0.63, 0.041, 0.015],
      [s * (w + 0.125 - 0.07 * (i % 3)), 1.32 - h * 1.55 - (paper ? 0.69 : 0), -0.775, 0.001],
    ];
    stroke(b, i % 2 ? shade : paper ? bone : dye, path, 0.004);
    stroke(
      silk,
      i % 2 ? fire : light,
      path.map(([x, y, z, r], j) => [x * 1.12, y - 0.054, z + 0.012, r * 0.52, 0.016 * j]),
      0,
    );
  }
}

function blade(b: Brush, x: number, y: number, z: number, angle: number, length: number) {
  const p = (along: number, across: number, w: number): Ring => [
    x + along * Math.cos(angle) - across * Math.sin(angle),
    y + along * Math.sin(angle) + across * Math.cos(angle),
    z + along * 0.08,
    w,
    0.011,
  ];
  const flat: Point = [-Math.sin(angle), Math.cos(angle), 0];
  b.loft(ink, [p(-0.204, 0, 0.002), p(-0.181, 0, 0.025), p(0.142, 0, 0.022)], 9, 0.003, flat);
  b.loft(brass, [p(0.115, 0, 0.08), p(0.145, 0, 0.072)], 12, 0.005, flat);
  b.loft(
    dye,
    [p(0.144, 0, 0.048), p(0.62 * length, 0.014, 0.049), p(0.883 * length, 0.047, 0.036), p(length, 0.121, 0.001)],
    9,
    0.008,
    flat,
  );
  b.loft(
    fire,
    [
      p(0.147, 0.024, 0.024),
      p(0.623 * length, 0.04, 0.028),
      p(0.88 * length, 0.061, 0.022),
      p(length, 0.121, 0.001),
    ].map(([a, h, c, r]) => [a, h, c + 0.013, r, 0.006]),
    8,
    0,
    flat,
  );
  b.loft(
    eye,
    [
      p(0.15, 0.043, 0.008),
      p(0.62 * length, 0.063, 0.01),
      p(0.883 * length, 0.082, 0.009),
      p(length, 0.121, 0.001),
    ].map(([a, h, c, r]) => [a, h, c + 0.021, r]),
    7,
    0,
    flat,
  );
}

function arms(b: Brush, style: Wisp, cut: boolean) {
  for (const s of [-1, 1]) {
    const hand: Point =
      s < 0
        ? cut
          ? [-0.6, 1.237, 0.429]
          : [-0.312, 0.793, 0.329]
        : cut
          ? [0.57, 1.028, -0.074]
          : [0.271, 0.981, 0.308];
    const elbow: Point = [s * (cut ? 0.47 : 0.377), cut ? 1.088 : 0.908, 0.124];
    const [x, y, z] = hand;
    b.loft(
      style === 'Paper Vow' ? ash : shade,
      [
        [s * 0.219, 1.15, 0, 0.117],
        [...elbow, 0.113],
        [x * 0.6 + elbow[0] * 0.4, y * 0.6 + elbow[1] * 0.4 - 0.045, z * 0.6 + 0.05, 0.121],
        [x, y - 0.02, z, 0.064],
      ],
      12,
      0.009,
      [0, 0, 1],
    );
    for (let i = 1; i < 4; i++) {
      const t = i * 0.114;
      b.oval(
        i === 2 ? light : ink,
        x + (elbow[0] - x) * t,
        y + (elbow[1] - y) * t,
        z + 0.047,
        0.079,
        0.037,
        0.052,
        0.003,
        9,
      );
    }
    b.oval(ink, ...hand, 0.079, 0.086, 0.088, 0.005);
    if (s < 0)
      blade(
        b,
        x,
        y,
        z + 0.034,
        cut ? (style === 'Paper Vow' ? 2.47 : style === 'Foxfire' ? 3.32 : 2.94) : 4.1,
        style === 'Moon Moth' ? 0.723 : 0.869,
      );
    else if (style === 'Moon Moth') blade(b, x, y, z + 0.029, cut ? -0.51 : 5.376, 0.552);
    else if (!cut) {
      for (const d of [-1, 1])
        stroke(
          b,
          ink,
          [
            [x, y, z, 0.042],
            [x + d * 0.046, y + 0.116, z, 0.024],
            [x + d * 0.048, y + 0.238, z, 0.009],
          ],
          0.004,
          true,
        );
    }
  }
}

// Smooth the curling vapor but leave the ragged cloth ends sharp.
function curl(rings: Ring[]): Ring[] {
  const curve = new T.CatmullRomCurve3(rings.map(([x, y, z]) => new T.Vector3(x, y, z)));
  return curve.getPoints(4 * (rings.length - 1)).map(({ x, y, z }, i) => {
    const j = Math.floor(i / 4),
      a = rings[j],
      b = rings[j + 1] ?? a,
      t = i / 4 - j;
    return [x, y, z, T.MathUtils.lerp(a[3], b[3], t), T.MathUtils.lerp(a[4] ?? a[3], b[4] ?? b[3], t)];
  });
}

function tail(b: Brush, silk: Brush, style: Wisp) {
  const fox = style === 'Foxfire',
    paper = style === 'Paper Vow';
  const strands = fox ? 3 : paper ? 1 : 2;
  for (let i = 0; i < strands; i++) {
    const s = i === 1 ? -1 : 1,
      h = i * 0.078,
      w = fox ? 0.72 : paper ? 0.641 : 0.584;
    const path: Ring[] = [
      [0, 0.859, 0, 0.18, 0.134],
      [s * 0.035, 0.684, -0.05, 0.227, 0.163],
      [s * (0.143 + h), 0.495, -0.162, 0.193, 0.112],
      [s * (w - 0.251), 0.289 + h, -0.25, 0.142, 0.09],
      [s * w, 0.226 + h * 1.57, -0.335, 0.091, 0.063],
      [s * (w + 0.2), 0.368 + h * 1.7, -0.41, 0.046],
      [s * (w + 0.163), 0.567 + h * 1.55, -0.54, 0.002],
    ];
    silk.loft(dye, curl(path), 12, 0, [1, -0.58, 0]);
    for (let j = 0; j < 6; j++) {
      const q = j * 0.054 - 0.12;
      stroke(
        silk,
        [ink, dye, light, eye, light, fire][j],
        curl(
          path.map(
            ([x, y, z, r], k) =>
              [
                x + s * (q + 0.046 * Math.sin(k + j)),
                y + k * q * 0.29,
                z + 0.081 + j * 0.016,
                r * (j === 0 ? 0.54 : 0.25),
                r * 0.17,
              ] as Ring,
          ),
        ),
        0,
        true,
      );
    }
    if (i === 2) continue; // the third fox streamer shares the first one's hem
    for (let k = 0; k < 4; k++) {
      const q = k * 0.081 - 0.119;
      b.loft(
        k % 2 ? shade : ink,
        [
          [q, 0.815, 0.065, 0.091],
          [q + s * 0.027, 0.688, 0.082, 0.081],
          [q + s * 0.115, 0.538 + 0.03 * k, 0.029, 0.057],
          [q + s * 0.226, 0.326 + 0.06 * k, -0.123, 0.001],
        ],
        8,
        0.005,
      );
    }
  }
  if (paper)
    for (const s of [-1, 1])
      for (let j = 0; j < 3; j++) {
        const x = 0.194 + j * 0.04;
        b.loft(
          j % 2 ? ash : bone,
          [
            [s * 0.16, 0.888, 0, 0.061],
            [s * x, 0.663, -0.001, 0.062],
            [s * (x + j * 0.06), 0.551 - j * 0.058, 0.026, 0.06],
            [s * (x + j * 0.071), 0.207 + j * 0.064, -0.019, 0.001],
          ],
          8,
          0.004,
        );
      }
}

function pigment(style: Wisp, brush: T.Texture, wash: boolean, hull: boolean, clock: { value: number }) {
  return new T.ShaderMaterial({
    transparent: wash,
    depthWrite: !wash,
    side: hull ? T.BackSide : T.FrontSide,
    fog: true,
    uniforms: {
      ...T.UniformsUtils.clone(T.UniformsLib.fog),
      clock,
      brush: { value: brush },
      palette: { value: palettes[style].map((hex) => new T.Color('#' + hex).convertLinearToSRGB()) },
    },
    defines: { ...(hull ? { HULL: 1 } : {}), ...(wash ? { WASH: 1 } : {}) },
    vertexShader: `
      #include <fog_pars_vertex>
      uniform float clock;
      attribute vec3 swatch;
      varying vec3 n,rest; varying float code;
      varying vec2 st;
      void main(){
        n=normalMatrix*normal; rest=position; st=uv; code=swatch.y;
        vec3 p=position;
        float wind=smoothstep(.14,.75,-p.z);
        p.y+=wind*.072*sin(4.1*p.x+clock*2.77+p.y);
        p.x+=wind*.044*cos(clock*2.2+4.*p.z);
        #ifdef WASH
          p.x+=.037*sin(clock*2.65+10.*p.y)*(1.-smoothstep(.1,.82,p.y));
          p.y+=.045*sin(clock*3.+6.*p.x)*(1.-smoothstep(.1,.88,p.y));
        #endif
        #ifdef HULL
          p+=normal*swatch.z*(1.+.28*sin(position.x*87.+position.y*49.));
        #endif
        vec4 mvPosition=modelViewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      #include <fog_pars_fragment>
      varying vec3 n,rest; varying float code; varying vec2 st;
      uniform vec3 palette[10]; uniform sampler2D brush;
      void main(){
        vec4 mark=texture2D(brush,vec2(rest.x*.92+rest.y*.23+rest.z*.38,rest.y*.54),-1.25);
        float tooth=mark.r-.49;
        vec3 c=palette[int(code+.5)];
        float a=1.;
        #ifdef HULL
          c=vec3(.035,.054,.105)+.06*tooth;
        #else
          float k=dot(normalize(n),normalize(vec3(-.46,.78,.36)))+.31*tooth;
          float shadow=smoothstep(.04,.15,k);
          if(abs(code-5.5)>.6){
            c*=.65+.27*shadow+.11*k+.12*tooth;
            c+=.046*mark.b*shadow+.047*step(.78,k);
            c+=vec3(.027,.084,.116)*smoothstep(.56,.96,1.-abs(normalize(n).z));
          }
          #ifdef WASH
            a=.29+.56*smoothstep(.06,.93,rest.y)+.29*tooth;
            a*=1.-.67*smoothstep(.65,1.,st.y);
            if(mark.b>.91 && st.y>.58)discard;
          #endif
        #endif
        gl_FragColor=sRGBTransferEOTF(vec4(clamp(c,0.,1.),a));
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
}

export function maquette(style: Wisp, cut: boolean, brush: T.Texture) {
  const body = new Brush(),
    silk = new Brush(),
    face = new Brush(),
    clock = { value: 0 };
  mantle(body, silk, style);
  mask(face, style);
  arms(body, style, cut);
  tail(body, silk, style);
  soul(body, style === 'Paper Vow' ? -0.428 : 0.428, 1.592, 0.094, 0.086);
  const root = new T.Group(),
    puppet = new T.Group();
  root.add(puppet);
  const inked = pigment(style, brush, false, false, clock),
    line = pigment(style, brush, false, true, clock);
  function pair(b: Brush) {
    const g = b.geometry(),
      part = new T.Group();
    part.add(new T.Mesh(g, inked), new T.Mesh(g, line));
    puppet.add(part);
    return part;
  }
  pair(body);
  const head = pair(face);
  head.scale.setScalar(0.85);
  head.position.set(0, 1.481, 0.046);
  head.rotation.x = 0.097;
  puppet.add(new T.Mesh(silk.geometry(), pigment(style, brush, true, false, clock)));
  root.scale.set(0.74, 0.81, 0.77);
  puppet.rotation.z = cut ? (style === 'Foxfire' ? 0.408 : style === 'Paper Vow' ? 0.132 : 0.284) : -0.045;
  puppet.position.x = cut ? 0.292 : 0;
  return {
    root,
    pose(t: number) {
      clock.value = t;
      puppet.position.y = 0.156 + 0.058 * Math.sin(t * 2.68) + (cut ? -0.031 : 0);
      head.rotation.z = 0.068 * Math.cos(2.1 * t);
    },
  };
}
