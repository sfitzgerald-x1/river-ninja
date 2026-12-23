import * as T from 'three';
import type { Solid } from '../../core/contract';
import type { Heightfield } from '../../core/terrain';

// The seven brushes of the approved range, baked once rather than repainting
// the cloth, snow and plank grain during level load. Last corner is solid white.
type Tile = readonly [number, number, number, number];
const redSilk: Tile = [1, 1, 246, 790], blueSilk: Tile = [255, 1, 246, 790];
const target: Tile = [511, 1, 484, 484], flower: Tile = [561, 509, 258, 258];
const boards: Tile = [1011, 1, 1022, 558], valance: Tile = [1012, 571, 988, 222];
const tread: Tile = [1, 807, 1958, 1168], plain: Tile = [2024, 2024, 0, 0];
const ink = '#211d23', black = '#16181e', wood = '#774334', umber = '#53312a';
const straw = '#d5a265', ochre = '#bd7a35', red = '#74221b', gold = '#f2bb65';
const box = new T.BoxGeometry(), cylinder = new T.CylinderGeometry(1, 1, 1, 14);
const reed = new T.CylinderGeometry(1, 1, 1, 5), panel = new T.PlaneGeometry();
const halfPi = Math.PI / 2, sides = [-1, 1];
const centre = ({ box: { min, max } }: Solid) => (min.x + max.x) / 2;

/** Everything, including the cloth cutouts, goes into one opaque draw. */
class Range {
  private xyz: number[] = [];
  private uv: number[] = [];
  private rgb: number[] = [];
  private indices: number[] = [];

  private add(shape: T.BufferGeometry, paint: string | Tile, x: number, y: number, z: number,
              w: number, h: number, d: number, rx = 0, ry = 0, rz = 0) {
    const { position, normal, uv } = shape.attributes;
    const base = this.xyz.length / 3, index = shape.index!;
    const rotation = new T.Matrix4().makeRotationFromEuler(new T.Euler(rx, ry, rz, 'YXZ'));
    const transform = rotation.clone().scale(new T.Vector3(w, h, d)).setPosition(x, y, z);
    const tint = typeof paint === 'string' ? new T.Color(paint) : undefined;
    const [u, v, du, dv] = typeof paint === 'string' ? plain : paint;
    const p = new T.Vector3();
    for (let i = 0; i < position.count; ++i) {
      p.fromBufferAttribute(position, i).applyMatrix4(transform);
      this.xyz.push(p.x, p.y, p.z);
      this.uv.push((u + du * uv.getX(i)) / 2048, 1 - (v + dv * (1 - uv.getY(i))) / 2048);
      if (tint) {
        p.fromBufferAttribute(normal, i).applyMatrix4(rotation);
        const light = .82 + .29 * p.y - .12 * p.x + .11 * p.z;
        this.rgb.push(tint.r * light, tint.g * light, tint.b * light);
      } else this.rgb.push(1, 1, 1);
    }
    for (let i = 0; i < index.count; ++i) this.indices.push(base + index.getX(i));
  }

  private silk(tile: Tile, x: number, y: number, z: number, w: number, h: number, angle = 0) {
    this.add(panel, tile, x, y + h / 2, z, w, h, 1, 0, -angle);
  }

  private banner(x: number, y: number, z: number, w: number, h: number, angle = 0, tile = redSilk) {
    this.silk(tile, x, y, z, w, h, angle);
    this.add(box, ink, x, y + h, z, w * 1.32, .14, .14, 0, -angle);
    for (const s of sides) this.add(cylinder, gold, x + s * w * .66 * Math.cos(angle), y + h,
      z + s * w * .66 * Math.sin(angle), .11, .17, .11);
  }

  // Coordinates relative to the westmost practice post. No cloth hangs
  // across a doorway; the lowest hems on the floor side are 2.8 m high.
  standards(x: number, y: number, z: number) {
    for (const dx of [-60, -51, -40, -33, -25.5, -18, -11, -3, 4, 11, 18, 25]) {
      this.banner(x + dx, y + 5.3, z + 9.92, 1.87, 5.93, 0, [-33, -18, -3, 18].includes(dx) ? blueSilk : redSilk);
    }
    for (const dx of [-58, -48, -39, -32, -24, -13, 1, 10, 20]) this.banner(x + dx, y + 5.4, z - 23.3, 1.83, 5.4);
    for (const dz of [-16, -10, -1, 3.2]) this.banner(x + 27.44, y + 2.8, z + dz, 1.78, 6.4, halfPi);
    // Continuous rails, ending at the gatehouse shoulder.
    this.add(box, umber, x - 19.5, y + 5.3, z + 9.92, 91, .22, .16);
    this.add(box, ink, x - 19.5, y + 9.45, z + 9.89, 91, .32, .19);
  }

  // Shallow wall version of the shrine's stone lantern: amber paper behind
  // ink bars, a brass lozenge, and a snow-capped shade. No post in the lane.
  lantern(x: number, y: number, z: number) {
    this.add(box, ink, x, y, z + .01, .66, .96, .06);
    this.add(box, '#ffcc79', x, y, z + .12, .58, .74, .18);
    for (const s of sides) {
      this.add(box, black, x + s * .29, y, z + .208, .045, .81, .04);
      this.add(box, ink, x, y + s * .39, z + .13, .72, .08, .24);
      this.add(box, gold, x, y + s * .32, z + .216, .56, .035, .02);
    }
    this.add(box, umber, x, y, z + .219, .18, .18, .03, 0, 0, Math.PI / 4);
    this.add(cylinder, gold, x, y, z + .237, .06, .02, .06, halfPi);
    this.add(box, '#49525e', x, y + .46, z + .11, .87, .09, .28, .19);
    this.add(box, '#ccd5e6', x, y + .525, z + .11, .87, .05, .28, .19);
  }

  ground(field: Heightfield, x: number, z: number) {
    const floor = new T.PlaneGeometry(22, 14.45, 44, 29).rotateX(halfPi);
    const p = floor.attributes.position;
    for (let i = 0; i < p.count; ++i) p.setY(i, field.height(x + p.getX(i), z + p.getZ(i)) + .012);
    this.add(floor, tread, x, 0, z, 1, 1, 1);
    floor.dispose();
  }

  post(x: number, y: number, z: number, bullseye: boolean) {
    // Headless bundles, flat-ended crossbars, no faces, armour or scarves.
    this.add(cylinder, umber, x, y - 1.555, z, .252, .49, .252);
    this.add(cylinder, ink, x, y - 1.4, z, .265, .13, .265);
    this.add(cylinder, straw, x, y - .66, z, .245, 1.30, .245);
    this.add(cylinder, ochre, x, y - .36, z, .277, .69, .277);
    const shades = [straw, '#d6b970', '#b68b48', ochre];
    for (let j = 0; j < 27; ++j) {
      const a = j * 2 * Math.PI / 27;
      this.add(reed, shades[j % 4], x + .254 * Math.sin(a), y - .64, z + .254 * Math.cos(a),
        .029, 1.25 + .07 * Math.sin(j * 17 + x), .029);
    }
    for (const k of [.135, .223, .53, .78, 1.11, 1.19]) {
      this.add(cylinder, k === .53 ? red : '#765433', x, y - k, z, .287, k === .53 ? .11 : .046, .287);
    }
    if (bullseye) {
      // A shallow rim, the face just ahead of the lashings, two snapped shafts.
      this.add(cylinder, umber, x, y - .45, z - .23, .337, .128, .337, halfPi);
      this.silk(target, x, y - .795, z - .298, .69, .69);
      for (const s of sides) {
        this.add(reed, ink, x + s * .086, y - .45, z - .347, .014, .09, .014, halfPi, .18);
        this.add(box, '#ebe3c9', x + s * .086, y - .44, z - .37, .023, .055, .045, 0, 0, .25);
      }
    } else {
      this.add(box, wood, x, y - .44, z, .76, .13, .14, 0, 0, -.078);
      for (const s of sides) {
        this.add(cylinder, straw, x + s * .292, y - .44 - .023 * s, z, .111, .19, .111, 0, 0, halfPi - .078);
        this.add(cylinder, red, x + s * .341, y - .44 - .027 * s, z, .114, .054, .114, 0, 0, halfPi - .078);
      }
      this.silk(flower, x - .015, y - .68, z - .29, .26, .26);
    }
  }

  rack(x: number, y: number, z: number) {
    for (const s of sides) this.add(box, black, x + .92 * s, y - .68, z, .135, 1.58, .58);
    for (let i = 0; i < 6; ++i) {
      const k = x - .705 + i * .282;
      this.add(reed, wood, k, y - .76, z - .35, .035, 1.35, .035, 0, 0, -.068);
      this.add(box, red, k + .04, y - .18, z - .35, .098, .25, .076, 0, 0, -.068);
      this.add(box, gold, k + .05, y - .055, z - .35, .15, .04, .12);
      this.add(cylinder, '#424651', k + .06, y + .07, z - .326, .049, .275, .049, 0, 0, -.06);
      this.add(box, '#dbe0dc', k + .055, y + .085, z - .368, .072, .246, .027, 0, 0, -.04);
    }
    for (const k of [.34, .95]) this.add(box, ink, x, y - k, z - .397, 2.1, .116, .118);
  }

  platform(x: number, y: number, z: number, w: number, d: number) {
    // The stone coping stays as the atlas fallback. Separate the boards in
    // world space, like the snow print, well below the combat warnings.
    this.add(panel, boards, x, y + .012, z, w, d, 1, halfPi);
    for (const s of sides) {
      const edge = z + s * d / 2, end = x + s * w / 2;
      this.add(box, black, x, y - .48, edge, w, .94, .19);
      this.silk(valance, x, y - .86, edge + .1 * s, 4.1, .8);
      for (let dx = -5; dx <= 5; ++dx) this.add(cylinder, ochre, x + dx, y - .18, edge + .1 * s, .04, .04, .04, halfPi);
      this.add(box, ink, end, y - .46, z, .18, .9, d);
      this.silk(valance, end + .1 * s, y - .9, z, 5, .82, halfPi);
    }
  }

  stable(x: number, y: number, z: number, next?: number) {
    this.add(box, red, x, y - 1.73, z, .49, 3.54, .48);
    for (const u of [y - 3.2, y - .4]) this.add(box, ink, x, u, z, .55, .27, .55);
    if (next !== undefined) this.silk(valance, x + .24, y - 1.19, (z + next) / 2, next - z - .36, 1.09, halfPi);
  }

  geometry() {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.xyz, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(this.rgb, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.indices);
    g.computeBoundingSphere();
    return g;
  }
}

const depth = ({ box: { min, max } }: Solid) => (min.z + max.z) / 2;

export function drillYard(solids: readonly Solid[], field: Heightfield) {
  const posts = solids.filter(s => s.tag === 'drill-post').sort((a, b) => centre(a) - centre(b));
  if (!posts.length) return;
  const x = centre(posts[0]), z = depth(posts[0]);
  const range = new Range();
  // The long face from the stair to the Sanmon. Anchor to the actual walk,
  // not the camera or a terrain mesh, and keep clear of the corner and stair.
  const wall = solids.find(s => s.tag === 'walk-deck' && s.box.max.x < x &&
    Math.abs(s.box.max.z - (z - 20)) < .05 && s.box.max.x - s.box.min.x > 16);
  const lamps = wall && new T.Vector4(wall.box.max.x - 7, wall.box.max.y - 1, wall.box.max.z, 5);
  if (lamps) for (const side of sides) range.lantern(lamps.x + side * lamps.w, lamps.y, lamps.z);
  range.standards(x, field.height(x, z), z);
  range.ground(field, x + 9, z - 2.775);
  posts.forEach((s, i) => range.post(centre(s), s.box.max.y, depth(s), i % 2 === 0));
  const stable = solids.filter(s => s.tag === 'stable-post').sort((a, b) => depth(a) - depth(b));
  stable.forEach((s, i) => range.stable(centre(s), s.box.max.y, depth(s), stable[i + 1] && depth(stable[i + 1])));
  for (const s of solids) {
    const { min, max } = s.box;
    if (s.tag === 'weapon-rack') range.rack(centre(s), max.y, depth(s));
    if (s.tag === 'dais' && Math.abs(depth(s) - z) < 12 && Math.abs(centre(s) - x) < 32) {
      range.platform(centre(s), max.y, depth(s), max.x - min.x, max.z - min.z);
    }
  }
  const material = new T.MeshBasicMaterial({ vertexColors: true, alphaTest: .42, side: T.DoubleSide, visible: false });
  const mesh = new T.Mesh(range.geometry(), material);
  mesh.name = 'Drill yard';
  const ready = new Promise<void>(resolve => {
    const url = new URL('./drillYard.webp', import.meta.url);
    const atlas = new T.TextureLoader().load(url.href, () => { material.visible = true; resolve(); }, undefined, () => {
      if (lamps) lamps.w = 0; // No light pools if the fittings never appear.
      console.warn('Drill yard atlas unavailable; keeping the original posts and dais');
      resolve();
    });
    atlas.colorSpace = T.SRGBColorSpace;
    atlas.anisotropy = 4;
    material.map = atlas;
    material.addEventListener('dispose', () => atlas.dispose());
  });
  return { mesh, ready, lamps };
}
