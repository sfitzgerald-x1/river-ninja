import type { Matrix4 } from 'three';
import type { Brush } from './model';

const { sin, cos, max } = Math;
const cloth = 0, binding = 8, selvedge = 70;

// On the vertical run the toe solve can pull a bent knee beyond the wall.
// Fit only the wrap in actor +Z, tapering the correction to zero at the
// ankle when it clears. The skinned foot and its planted contact stay put.
export function fitShinWrap(matrix: Matrix4, wall: number) {
  const e = matrix.elements;
  const edge = wall - .068 * Math.hypot(e[2], e[10]); // widest binding radius
  const knee = max(0, e[14] + .035 * e[6] - edge);
  const ankle = max(0, e[14] + .402 * e[6] - edge);
  const slope = (ankle - knee) / (.402 - .035);
  e[14] -= knee - .035 * slope;
  e[6] -= slope;
}

function jacket(b: Brush) {
  b.joint = 'chest';
  // The vertex pass follows the neck at the top and the pelvis at the hem.
  const rows = [
    [-.07, .127, .102], [.012, .142, .113], [.097, .143, .116],
    [.21, .166, .13], [.308, .192, .139], [.382, .203, .132],
    [.422, .188, .119], [.462, .133, .105], [.494, .089, .085],
  ];
  b.playerRows(cloth, 20, rows.length, .006, (a, i) => {
    const [y, w, d] = rows[i], x = sin(a), z = cos(a);
    const fold = .009 * sin(4 * a + 5 * y) + .005 * sin(7 * a - 8 * y);
    // Allow room over both shoulder blades without moving the lapels.
    const ease = [0, .007, .018, .033, .036, .027, .024, 0, 0][i] * max(0, -z);
    return [x * (w + fold), y - (i > 5 ? .029 : .009) * x * x, z * (d + fold) + .014 - ease];
  });
  for (const side of [-1, 1]) {
    const over = side === 1;
    b.loft(selvedge, [
      [side * .103, .45, .026, .026, .012],
      [side * .101, .405, .124, .036, .014],
      [side * .048, .326, .166, .034, .014],
      [0, .265, over ? .177 : .158, .032, .011],
      [-side * .091, .155, .13, .027, .01],
      [-side * .145, .043, .061, .015, .007],
    ], 8, 0);
  }
  b.joint = 'hips';
  // Roll the obi over the hem on both sides. The second turn crosses
  // the first at a shallow angle and picks up a thin line of light.
  const obi = [
    [.009, .86], [.018, .99], [.063, 1], [.071, .97],
    [.076, 1.025], [.087, 1.018], [.132, .985], [.139, .85],
  ];
  b.playerRows(71, 16, obi.length, .002, (a, i) => {
    const [y, r] = obi[i];
    const slope = i > 1 && i < 6 ? .021 * sin(a + .6) : -.008 * sin(a);
    return [.179 * r * sin(a), y + slope, .14 * r * cos(a)];
  });
  // Each tail is a loaded stroke splitting into two dry points. The
  // shorter barb breaks away earlier, exposing paper between the tips.
  for (const s of [-1, 1]) {
    b.loft(cloth, [
      [s * .079, .082, -.065, .073, .041],
      [s * .107, .023, -.089, .079, .043],
      [s * .154, -.076, -.14, .072, .029],
      [s * .188, -.151, -.177, .041, .018],
      [s * .199, -.237, -.203, .025, .009],
      [s * .227, -.352 + s * .023, -.24, .001],
    ], 9, .004);
    b.loft(72, [
      [s * .134, -.037, -.119, .033, .014],
      [s * .193, -.093, -.16, .03, .012],
      [s * .237, -.131, -.175, .014, .007],
      [s * .269, -.196 + s * .025, -.204, .0005],
    ], 6, .002);
  }
  // Small tapered spatters share the existing socket batch. The shader
  // collapses them to a point at rest and carries them off in a sprint.
  for (let i = 0; i < 4; i++) {
    b.loft(80 + i, [[0, 0, .022, .001], [0, 0, .009, .011], [0, 0, -.034, .0005]], 5, 0);
  }
}

export function playerCloth(b: Brush) {
  jacket(b);
  for (const side of ['L', 'R'] as const) {
    b.joint = `upper${side}`;
    // One pull from the shoulder into the elbow, not a separate puff.
    const sleeve = [
      [-.049, .041, 0], [-.016, .072, 0], [.021, .078, 0],
      [.094, .07, .018], [.164, .058, .02], [.228, .044, .006], [.26, .032, 0],
    ];
    b.playerRows(cloth, 12, sleeve.length, .005, (a, i) => {
      const [y, r, slope] = sleeve[i];
      const bias = sin(a + (side === 'L' ? .7 : -.7));
      return [r * sin(a), y + slope * bias, r * cos(a)];
    });
    b.joint = `thigh${side}`;
    b.loft(cloth, [
      [0, -.021, 0, .064], [0, .052, 0, .106],
      [0, .14, .004, .105, .114], [0, .218, .01, .09, .096],
      [0, .30, .006, .069, .078], [0, .376, 0, .048],
    ], 12, .005);
    // One sloping strip of overlapping cloth around each limb. Pigment
    // follows the same turn, avoiding a stack of separate outlined cuffs.
    for (const shin of [false, true]) {
      b.joint = shin ? `shin${side}` : `arm${side}`;
      const radii = shin ? [.055, .067, .068, .061, .052, .044, .037, .031]
                         : [.048, .061, .055, .049, .044, .041, .037, .03];
      b.playerRows(binding, 12, radii.length, .003, (a, i) => {
        const r = radii[i];
        return [r * sin(a), .047 + i * (shin ? .049 : .033) + .012 * sin(a), r * cos(a)];
      });
    }
    // Roots stay in the sleeve and calf. Store each bristle along local
    // -Z; the wash pass pulls the tip back in the runner's wake.
    for (const calf of [false, true]) {
      b.joint = calf ? `shin${side}` : `upper${side}`;
      const y = calf ? .154 : .068;
      for (const thin of [false, true]) {
        const width = thin ? .012 : .034, length = thin ? .095 : .078;
        const start = y + (thin ? .018 : 0);
        b.loft(73, [
          [0, start, 0, width], [0, start, -.03, width * .88],
          [0, start, -length * .72, width * .4], [0, start, -length, .0006],
        ], 6, 0);
      }
    }
  }
}
