import * as T from 'three';
import type { Level } from '../../core/contract';
import { type Box3, Rng } from '../../core/math';
import type { Heightfield } from '../../core/terrain';
import { HALL_FIRST, hallIsFirst } from '../../world/journey/palace/hallIsFirst';
import { STRETCH_OF } from '../../world/stretchRecord';

// The six paintings from the approved Ash and Gold sheet. Pixel rectangles
// exclude the gutter. Plain timber samples the white chip in the corner.
type Tile = readonly [number, number, number, number];
const cedar: Tile = [1, 1, 1022, 1558], sunset: Tile = [1, 1571, 1010, 472];
const silk: Tile = [1031, 1, 244, 828], crest: Tile = [1282, 1, 733, 733];
const ash: Tile = [1031, 851, 954, 561], pine: Tile = [1031, 1421, 954, 578];
const white: Tile = [2024, 2024, 0, 0];
const ink = '#211d23', soot = '#2c2525', wood = '#774334', umber = '#53312a';
const red = '#74221b', ochre = '#bd7a35';
const cube = new T.BoxGeometry(), sheet = new T.PlaneGeometry(), drum = new T.CylinderGeometry(1, 1, 1, 14);

/** Joined at build time, including the torn edges. No transparent pass. */
class Hall {
  private xyz: number[] = [];
  private rgb: number[] = [];
  private uv: number[] = [];
  private triangles: number[] = [];
  // These finishes replace the snow wash even beyond the cedar roof.
  readonly bare: Box3[] = [];

  constructor(private readonly edge?: Box3) {}

  private stamp(shape: T.BufferGeometry, tile: Tile, colour: string, matrix: T.Matrix4) {
    const { position, normal, uv } = shape.attributes;
    const p = new T.Vector3(), tint = new T.Color(colour);
    const base = this.xyz.length / 3, index = shape.index!;
    for (let i = 0; i < position.count; ++i) {
      p.fromBufferAttribute(position, i).applyMatrix4(matrix);
      this.xyz.push(p.x, p.y, p.z);
      this.uv.push((tile[0] + tile[2] * uv.getX(i)) / 2048, 1 - (tile[1] + tile[3] * (1 - uv.getY(i))) / 2048);
      p.fromBufferAttribute(normal, i).transformDirection(matrix);
      const light = tile === white ? .82 + .29 * p.y - .12 * p.x + .11 * p.z : 1;
      this.rgb.push(tint.r * light, tint.g * light, tint.b * light);
    }
    for (let i = 0; i < index.count; ++i) this.triangles.push(base + index.getX(i));
  }

  box(colour: string, x: number, y: number, z: number, w: number, h: number, d: number, tilt = 0) {
    this.stamp(cube, white, colour, new T.Matrix4().makeRotationX(tilt).scale(new T.Vector3(w, h, d)).setPosition(x, y, z));
  }

  panel(tile: Tile, x: number, y: number, z: number, w: number, h: number, side = false, tint = '#fff') {
    const m = new T.Matrix4().makeRotationY(side ? -Math.PI / 2 : 0);
    this.stamp(sheet, tile, tint, m.scale(new T.Vector3(w, h, 1)).setPosition(x, y + h / 2, z));
  }

  floor(tile: Tile, field: Heightfield, x: number, z: number, w: number, d: number) {
    const edge = tile === cedar ? this.edge : undefined;
    // Keep the paint clear of the ground even along the unrecessed threshold
    // and in the outside ash patch. The ground sampler still owns foot height.
    const plane = new T.PlaneGeometry(w, d, Math.ceil(w), Math.ceil(d)).rotateX(-Math.PI / 2);
    const p = plane.attributes.position;
    for (let i = 0; i < p.count; ++i) {
      const px = x + p.getX(i), pz = z + p.getZ(i);
      // Carry the last level board across the sunken strip, not down the moat slope.
      // Include the row under the landing: the strip begins halfway through a quad.
      const across = edge && px > edge.min.x && px <= edge.max.x && pz >= Math.floor(edge.min.z) && pz <= edge.max.z;
      p.setY(i, field.height(across ? edge.min.x : px, pz));
    }
    this.stamp(plane, tile, '#fff', new T.Matrix4().makeTranslation(x, .012, z));
    plane.computeBoundingBox();
    this.bare.push(plane.boundingBox!.translate(new T.Vector3(x, .012, z)));
    plane.dispose();
  }

  // Half lanterns set into the wall, not hanging in the combat lane.
  lamp(x: number, z: number) {
    // Different widths alone leave the flat centre facets coincident.
    // Recess the paper and backing inside the existing 45 mm hoops.
    const rim = (colour: string, y: number, r: number, h: number, depth = .045) =>
      this.stamp(drum, white, colour, new T.Matrix4().makeScale(depth, h, r).setPosition(x, y, z));
    rim('#64341b', 73.32, .213, .89, .021);
    rim('#f2ad59', 73.32, .237, .72, .033);
    for (const y of [72.95, 73.69]) rim(ink, y, .248, .117);
    for (let i = 0; i < 6; ++i) rim('#a95224', 73.05 + i * .106, .24, .018);
  }

  endScreen(wall: number, inward: number) {
    const z = (depth: number) => wall + inward * depth;
    this.box('#392a29', -35, 74.1, z(.015), 12, 12.4, .088);
    this.panel(sunset, -35, 70.76, z(.09), 11.45, 5.46);
    for (const y of [68.44, 70.59, 76.35, 79.92]) {
      this.box(ink, -35, y, z(.13), 12, .32, .21);
      this.box(ochre, -35, y, z(.24), 12, .047, .012);
    }
    this.panel(crest, -35, 76.65, z(.12), 2.86, 2.86);
    for (const x of [-40.7, -37.65, -32.32, -29.32]) {
      this.box(red, x, 69.21, z(.126), .3, 2.41, .22);
      this.box(ochre, x, 70.24, z(.13), .315, .12, .23);
    }
  }

  // A shared transom above both south lintels. Only the masonry between
  // the doors carries a hanging; the landing gate needs its entire width.
  entry(z: number) {
    this.box(umber, -35, 77.1, z + .02, 12, 6.1, .09);
    for (const y of [74, 79.92]) {
      this.box(ink, -35, y, z + .13, 12, .32, .21);
      this.box(ochre, -35, y, z + .24, 12, .047, .012);
    }
    for (const x of [-39.76, -35.24, -31.26]) {
      this.box(red, x, 74.1, z + .1, .32, 12.35, .22);
      for (const y of [72.65, 74.24, 79.66]) this.box(ochre, x, y, z + .11, .34, .095, .23);
    }
    this.panel(silk, -33.25, 72.95, z + .245, 1.86, 6.32);
    this.panel(crest, -37.5, 74.72, z + .12, 3.5, 3.5);
    this.panel(crest, -30.1, 74.65, z + .12, 1.8, 1.8);
  }

  screens(x: number, inward: number, first: boolean) {
    const posts = first ? [838.7, 844.58, 850.46] : [838.7, 844.58, 850.46, 859, 865.6];
    for (const z of posts) {
      this.box(red, x, 74.1, z, .34, 12.35, .44);
      for (const y of [68.45, 72.77, 76.96, 79.7]) {
        this.box(ink, x, y, z, .4, .48, .49);
        this.box(ochre, x, y + .15, z, .437, .063, .52);
      }
      this.box(soot, x, 79.11, z, .48, .49, 1.45);
    }
    // Only the original west gallery continues beyond the cross wall.
    const bays = !first && inward > 0 ? [841.6, 847.51, 853.5, 862.4] : [841.6, 847.51];
    if (first) {
      // The old garden door is filled in. Raise its painting above the landing.
      const sill = inward > 0 ? 68.91 : 70.85;
      // Set the frame back from the gate jamb at z=833.
      this.panel(pine, x + inward * .105, sill, 836, 4.94, 3.46, true, '#d7cabe');
      for (const y of [sill - .1, sill + 3.56]) {
        this.box(ink, x, y, 836, .31, .19, 5.24);
        this.box(ochre, x, y, 836, .326, .037, 5.2);
      }
    }
    for (const z of bays) {
      this.panel(pine, x + inward * .105, 68.91, z, 5.4, 3.62, true, z > 851 ? '#958a77' : '#d7cabe');
      for (const y of [68.82, 72.58, 77.32]) {
        this.box(ink, x, y, z, .31, .21, 5.76);
        this.box(ochre, x, y + .052, z, .326, .037, 5.7);
      }
      this.panel(silk, x + inward * .105, 73.04, z - .33, 1.71, 6.14, true);
    }
    for (const z of posts) if (z <= 859) this.lamp(x + inward * .203, z);
  }

  splinters(field: Heightfield) {
    // Fallen splinters are only a few centimetres deep, scattered along
    // the west edge of the open court, away from the stair and the door.
    const rng = new Rng(508);
    for (let i = 0; i < 78; ++i) {
      const x = rng.range(-40.91, -40.04), z = rng.range(852, 865);
      const m = new T.Matrix4().makeRotationY(rng.next() * Math.PI);
      m.scale(new T.Vector3(rng.range(.05, .153), .057, rng.range(.06, .65)));
      this.stamp(cube, white, i % 4 ? soot : wood, m.setPosition(x, field.height(x, z) + .0285, z));
    }
  }

  // Only these details were painted at absolute palace elevations. The roof,
  // steps, floor and loose splinters already follow lifted solids or terrain.
  wallArt(left: number, right: number, minZ: number, maxZ: number, first: boolean, dy: number) {
    const start = this.xyz.length;
    this.endScreen(first ? maxZ : minZ, first ? -1 : 1);
    this.screens(left, 1, first);
    this.screens(right, -1, first);
    if (first) this.entry(minZ);
    else {
      // Split beams lie along the wall. The flames and moving gate are separate.
      for (const [z, y, tilt, length] of [[860.6, 70.86, .56, 8.1], [861.1, 69.73, -.39, 6.9],
        [854, 73.64, .36, 5.72], [845, 74.7, .41, 4.63]]) {
        this.box(soot, -40.84, y, z, .116, .32, length, tilt);
        this.box(wood, -40.775, y + .06, z, .036, .064, length * .88, tilt);
      }
      for (const x of [-39.08, -30.53]) {
        this.panel(silk, x, 71.5, 865.86, 2.1, 7.05);
        this.box(umber, x, 78.56, 865.85, 2.63, .14, .16);
      }
      for (const x of [-37.33, -31.68]) {
        this.box('#342022', x, 73.64, 865.92, .59, 10.42, .28);
        for (const y of [71.14, 76.26, 77.34]) this.box('#91603c', x, y, 865.91, .62, .19, .31);
      }
      this.box(ink, -34.5, 77.86, 865.91, 6.84, .71, .28);
      this.box(ochre, -34.5, 77.97, 865.81, 6.66, .066, .105);
    }
    for (let i = start + 1; i < this.xyz.length; i += 3) this.xyz[i] += dy;
  }

  finish() {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.xyz, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(this.rgb, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.triangles);
    g.computeBoundingSphere();
    const m = new T.MeshBasicMaterial({ vertexColors: true, alphaTest: .42, side: T.DoubleSide, visible: false });
    const mesh = new T.Mesh(g, m);
    mesh.name = 'Audience hall';
    const ready = new Promise<void>(resolve => {
      const url = new URL('./audienceHall.webp', import.meta.url);
      const atlas = new T.TextureLoader().load(url.href, () => { m.visible = true; resolve(); }, undefined, () => {
        console.warn('Audience hall painting unavailable; retaining the original stonework');
        resolve();
      });
      atlas.colorSpace = T.SRGBColorSpace;
      atlas.anisotropy = 4;
      m.map = atlas;
      m.addEventListener('dispose', () => atlas.dispose());
    });
    return { mesh, ready };
  }
}

export function audienceHall(level: Level, field: Heightfield, ground: T.BufferGeometry) {
  const roof = level.drawn?.find(d => d.kind === 'roof' && d.tag === 'palace-hall-roof');
  if (!roof) return;
  const firstHall = hallIsFirst(level);
  const { min } = roof.box;
  // The authored eave stops at 851. Close the last metre to the partition
  // with the same ceiling, boards and snow cover, without changing Level.drawn.
  const max = firstHall ? { ...roof.box.max, z: HALL_FIRST.hall[3] } : roof.box.max;
  const x = (min.x + max.x) / 2, z = (min.z + max.z) / 2;
  const w = max.x - min.x, d = max.z - min.z;
  // At the foot of the walls the bilinear surface bends. The coarser snow
  // triangles can cut through the boards there by up to ground.ts's 49 mm
  // tolerance. Recess the underpaint, never the boards or the heightfield.
  // Only touch the original row-major posts: their neighbours lie inside
  // the supporting walls or under the roof. Stop a cell short of open snow.
  const { cellSize, cols, originX, originZ } = field.data;
  const p = ground.attributes.position;
  const first = Math.ceil((min.x - originX) / cellSize);
  const last = Math.floor((max.x - originX) / cellSize);
  for (let j = Math.ceil((min.z - originZ) / cellSize); originZ + (j + 1) * cellSize <= max.z; ++j) {
    for (let i = first; i <= last; ++i) {
      const k = j * cols + i;
      p.setY(k, p.getY(k) - .05);
    }
  }
  const art = new Hall(level.solids.find(s => s.tag === 'hall-edge')?.box);
  art.box(soot, x, min.y + .57, z, w, .46, d);
  for (let i = 0; i < 10; ++i) art.box(umber, x, min.y + .18, min.z + .27 + i * 1.91, w, .36, .29);
  art.floor(cedar, field, x, z, w, d);
  if (!firstHall) art.floor(ash, field, -34.72, 861.13, 11.16, 5.76);
  for (const s of level.solids) {
    const { min: a, max: b } = s.box;
    const cx = (a.x + b.x) / 2, cz = (a.z + b.z) / 2;
    if (cx < min.x || cx > max.x || cz < min.z) continue;
    const dry = cz < max.z && (s.tag === 'walk-stair' || s.tag === 'walk-deck');
    const burned = !firstHall && s.tag === 'walk-stair' && cz >= 864 && cz < 870;
    if (!dry && !burned) continue;
    // Wrap the stone coping instead of duplicating its top and four edges:
    // 12 mm above the tread, 10 mm beyond its 4/6 cm overhangs.
    const width = b.x - a.x, depth = b.z - a.z;
    art.bare.push(s.box);
    const colour = dry ? wood : cz > 865 ? '#16181e' : soot;
    // Forms turns its coping with the longer side of each solid. The first
    // few burnt steps are deeper than wide, unlike the rest of that flight.
    const wide = width >= depth;
    art.box(colour, cx, b.y - .016, cz, width + (wide ? .10 : .14), .056, depth + (wide ? .14 : .10));
    art.box(soot, cx, b.y - .15, dry ? b.z : a.z, width, .30, .056);
    if (dry) art.box(ochre, cx, b.y - .025, b.z + .033, width, .036, .011);
  }
  // The shipped level restores the stretch record, not the build-only lift map.
  art.wallArt(min.x, max.x, min.z, max.z, firstHall, STRETCH_OF.get(level)?.lift?.dy ?? 0);
  if (!firstHall) art.splinters(field);
  // RoofMask blends four neighbouring half-metre samples. Start the fade
  // outside the eave, so even the last centimetre of cedar stays sheltered.
  const cover = new T.Box3(new T.Vector3().copy(min), new T.Vector3().copy(max));
  cover.expandByVector(new T.Vector3(.25, 0, .25));
  return { ...art.finish(), cover, bare: art.bare };
}
