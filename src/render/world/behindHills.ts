import * as T from 'three';
import type { TerrainData } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { Heightfield } from '../../core/terrain';

/** m: nearer than this (to the piece's sphere) it is always drawn: its shadow falls into the picture (the sun's map reaches 68 m). */
const NEAR = 150;
/**
 * A piece is asked for roughly first: few points, wide margins, and an answer that holds for longer; only if that does not hide it, finely.
 * `stray`: m he may move before the answer has to be asked again; until it is, the piece is drawn. `top`: m between the points asked along a piece's top.
 */
const PASSES = [{ stray: 4, top: 6 }, { stray: 1.5, top: 2 }] as const;
/** m he may move before a piece that was in view is asked for again: drawing it is never wrong */
const SEEN = 4;
/** m: one cell of the ground's lowest heights, */
const CELL = 2;
/** and how far round the cell they count: a line of sight goes at most so far beside the one asked (`stray` at the eye, half a square of `top` at the far end). */
const beside = (q: (typeof PASSES)[number]): number => Math.max(q.stray, (q.top * Math.SQRT2) / 2) + 0.01;
/** m a piece is taken to be higher than its box: some are lifted a little on the graphics chip (snow, cloth in the wind) */
const ABOVE = 1;
/** m, and wider on every side: branches sway */
const ASIDE = 0.5;
/** m the drawn ground may lie under the level's own (ground.ts sets it down a little under caps and paving) */
const SUNK = 0.1;
/** m the lens has to be over the ground, there and that far round it. From below the ground is not drawn, and what is right before the lens is cut away. */
const CLEAR = 0.5;
/** places along the lines of sight looked at in one picture, at most: the time it may take, whatever he does */
const SAMPLES = 6000;

/** `at`: the place it was, or is being, asked for, and `holds`: m round it; `tops`: the points of its top, `open`: the one last seen past the
 *  hills (asked first, and mostly enough), both for each pass; `pass`, `step`: how far the asking has come;
 *  `hill`: how far along the line of sight (0 to 1) the ground last stood in the way. */
interface Column { box: T.Box3; sphere: T.Sphere; tops: Float32Array[]; y: number; at: T.Vector3; holds: number; hidden: boolean; pass: number; step: number; done: boolean; open: number[]; hill: number }
interface Piece extends Column { mesh: T.Mesh }
/** One figure, where he stood when he was asked for. */
interface Stand extends Column { feet: Vec3 }
/** m: a figure nearer to the lens than this is always drawn, */
const FIGURE_NEAR = 60;
/** and he is asked for anew after a step this long (it is within the box) */
const STEP = 0.5;

/**
 * WHAT A HILL HIDES IS NOT DRAWN. Whole villages stand behind the hills round the first forest, and were drawn in full on every
 * picture. If the top of a column over the ground is behind a hill, so is all of the column; so a piece is hidden when every point
 * of its box's top is.
 *
 * It errs only to one side: in doubt a piece is drawn. A hill counts with the LOWEST ground of the cells round the line of sight;
 * the box is taken as flat-topped at its highest point; every answer holds for all places within a few metres (`stray`) of the one it was asked
 * for, and ends with it. So nothing pops in: a piece is drawn again before he can see it.
 */
export class BehindHills {
  private readonly pieces: Piece[] = [];
  private readonly low: Float32Array[];
  private readonly nx: number;
  private readonly nz: number;
  private next = 0;
  private readonly field: Heightfield;
  /** places looked at in the last picture, never more than `budget` */
  spent = 0;
  budget = SAMPLES;

  /** `not`: where the drawn ground is shaped on its own (a sloped sill), seen from above: nothing counts as hidden by it.
   *  `same`: the same hills, already looked at, for other pieces: with a budget of their own, neither keeps the other waiting. */
  constructor(private readonly ground: TerrainData, not: readonly T.Box2[] = [], same?: BehindHills) {
    this.field = same?.field ?? new Heightfield(ground);
    const { cols, rows, cellSize, heights } = ground, span = CELL / cellSize;
    this.nx = Math.max(1, Math.ceil((cols - 1) / span));
    this.nz = Math.max(1, Math.ceil((rows - 1) / span));
    this.low = same?.low ?? PASSES.map((pass) => {
      const wide = beside(pass), round = wide / cellSize, low = new Float32Array(this.nx * this.nz);
      // (between its corners the ground is never lower than the lowest of them)
      for (let k = 0; k < this.nz; k++) for (let i = 0; i < this.nx; i++) {
        const c0 = Math.max(0, Math.floor(i * span - round)), c1 = Math.min(cols - 1, Math.ceil((i + 1) * span + round));
        const r0 = Math.max(0, Math.floor(k * span - round)), r1 = Math.min(rows - 1, Math.ceil((k + 1) * span + round));
        let least = Infinity;
        for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) least = Math.min(least, heights[r * cols + c]);
        // (at the rim of the map a line may pass outside, where there is no ground at all)
        const rim = i * span < round || k * span < round || (i + 1) * span + round > cols - 1 || (k + 1) * span + round > rows - 1;
        const x = ground.originX + i * CELL, z = ground.originZ + k * CELL;
        const own = not.some(({ min, max }) => x - wide <= max.x && x + CELL + wide >= min.x && z - wide <= max.y && z + CELL + wide >= min.y);
        low[k * this.nx + i] = rim || own ? -Infinity : least - SUNK;
      }
      return low;
    });
  }

  /** A piece that never moves, its geometry complete. Nobody else may switch its `visible`. */
  add(mesh: T.Mesh): void {
    const g = mesh.geometry;
    mesh.updateWorldMatrix(true, false);
    if (!g.boundingBox) g.computeBoundingBox();
    if (!g.attributes.position?.count) return; // (thrown away before its worker was done)
    const box = g.boundingBox!.clone();
    // (the furrows turn into a coarser shape with distance: both count)
    const coarse = g.attributes.coarse as T.BufferAttribute | undefined, v = new T.Vector3();
    if (coarse) for (let i = 0; i < coarse.count; i++) box.expandByPoint(v.fromBufferAttribute(coarse, i));
    const { min, max } = box.applyMatrix4(mesh.matrixWorld).expandByScalar(ASIDE);
    if (!(max.x >= min.x)) return;
    this.pieces.push({ mesh, ...this.column(box, max.y + ABOVE - ASIDE) });
  }

  private column(box: T.Box3, y: number): Column {
    const { min, max } = box, sphere = box.getBoundingSphere(new T.Sphere());
    const tops = PASSES.map(({ top }) => {
      const nx = Math.max(1, Math.ceil((max.x - min.x) / top)), nz = Math.max(1, Math.ceil((max.z - min.z) / top)), out: number[] = [];
      for (let k = 0; k <= nz; k++) for (let i = 0; i <= nx; i++) out.push(min.x + ((max.x - min.x) * i) / nx, min.z + ((max.z - min.z) * k) / nz);
      return new Float32Array(out);
    });
    return { box, sphere, tops, y, at: new T.Vector3(Infinity, 0, 0), holds: 0, hidden: false, pass: 0, step: 0, done: false, open: PASSES.map(() => 0), hill: 0.5 };
  }

  private readonly stands = new Map<number, Stand>();
  private readonly lens = new T.Vector3(Infinity, 0, 0);
  private blind = false;

  /** Does a hill hide all of whoever stands at `pos`, with his weapon and his scarf? In doubt, and until it is found out: no.
   *  `update` before or after gives each picture its new budget. */
  hides(id: number, pos: Vec3, eye: T.Vector3): boolean {
    if (!this.lens.equals(eye)) this.blind = this.under(this.lens.copy(eye));
    if (this.blind || eye.distanceToSquared(pos) < FIGURE_NEAR ** 2) {
      this.stands.delete(id);
      return false;
    }
    let p = this.stands.get(id);
    if (!p || Math.abs(p.feet.x - pos.x) > STEP || Math.abs(p.feet.y - pos.y) > STEP || Math.abs(p.feet.z - pos.z) > STEP) {
      const box = new T.Box3(new T.Vector3(pos.x - 3, pos.y - 1, pos.z - 3), new T.Vector3(pos.x + 3, pos.y + 4.5, pos.z + 3));
      this.stands.set(id, p = { feet: { x: pos.x, y: pos.y, z: pos.z }, ...this.column(box, box.max.y) });
    }
    if (!(p.at.distanceToSquared(eye) <= p.holds * p.holds)) {
      p.at.x = Infinity;
      p.hidden = p.done = false;
    }
    if (!p.done && this.spent < this.budget) {
      if (p.at.x === Infinity) this.begin(p, eye, 0);
      this.ask(p, eye);
    }
    return p.hidden;
  }

  /** Before each picture. `all`: everything is drawn (the map's view from above). */
  update(eye: T.Vector3, all = false): void {
    // (the turn moves on for the NEXT picture only: in this one everybody is visited once)
    const n = this.pieces.length, first = this.next;
    let full = false;
    all ||= this.under(eye);
    this.spent = 0;
    // In a long valley one ridge can hide the entire projected width of a
    // distant building. Try these cheap proofs first, even on a camera cut.
    // Reserve at least half the existing sample budget for the general test.
    if (!all) for (const p of this.pieces) {
      if (this.spent >= this.budget / 2) break;
      if (p.box.min.z - eye.z < 300 || p.sphere.distanceToPoint(eye) < NEAR ||
          (p.done && p.at.distanceToSquared(eye) <= p.holds * p.holds)) continue;
      if (this.screen(p, eye)) {
        p.at.copy(eye);
        p.holds = 0.5;
        p.done = p.hidden = true;
      }
    }
    for (let i = 0; i < n; i++) {
      const k = (first + i) % n, p = this.pieces[k];
      if (all || p.sphere.distanceToPoint(eye) < NEAR) {
        p.at.x = Infinity;
        p.hidden = p.done = false;
      } else {
        if (!(p.at.distanceToSquared(eye) <= p.holds * p.holds)) {
          p.at.x = Infinity; // (what was found out for the old place is no answer any more, not even if he comes back to it)
          p.hidden = p.done = false;
        }
        if (!p.done && !full) {
          if (p.at.x === Infinity) this.begin(p, eye, 0);
          this.ask(p, eye);
          // (whoever is not through is drawn, and goes on first in the next picture)
          if (!p.done) {
            full = true;
            this.next = k;
          }
        }
      }
      p.mesh.visible = !p.hidden;
    }
  }

  // Every ray to the box crosses each north-facing section between the
  // eye and its near face. At that section the extrema of x and y occur
  // on the corners. Sweep from the right: if a row falls short at a notch,
  // all directions to the right of that cell are already proved hidden.
  // Farther ridges need only cover what is left. At the same fractions a
  // half-metre eye movement stays inside the fine grid's 1.5 m margin.
  private screen(p: Piece, eye: T.Vector3): boolean {
    const { min, max } = p.box, low = this.low[1];
    const l = min.x - eye.x, r = max.x - eye.x;
    const dx = eye.x - this.ground.originX;
    // The unresolved right edge, in x metres per metre forward.
    let edge = Math.max(r / (min.z - eye.z), r / (max.z - eye.z));
    // On shorter rays we can afford twice as many sections per metre.
    // Keep them fixed so a ridge stays in use as he moves.
    const spacing = min.z - eye.z < 360 ? 2 * CELL : 4 * CELL;
    const first = Math.ceil(Math.max(this.ground.originZ, eye.z + 20) / spacing) * spacing;
    for (let z = first; z < min.z; z += spacing) {
      const k = Math.floor((z - this.ground.originZ) / CELL);
      if (k >= this.nz) return false;
      const dz = z - eye.z;
      const a = dz / (min.z - eye.z), b = dz / (max.z - eye.z);
      const left = Math.floor((dx + Math.min(l * a, l * b)) / CELL);
      const right = Math.floor((dx + edge * dz) / CELL);
      if (left < 0 || right >= this.nx) continue;
      const top = eye.y + Math.max(a * (p.y - eye.y), b * (p.y - eye.y)) + 0.5;
      let i = right;
      for (; i >= left; i--) {
        if (this.spent >= this.budget / 2) return false;
        this.spent++;
        if (low[k * this.nx + i] <= top) break;
      }
      if (i < left) return true;
      if (i < right) edge = ((i + 1) * CELL - dx) / dz;
    }
    return false;
  }

  /** Is the lens in the ground, under it, or so close that the ground's face may be cut away? */
  private under({ x, y, z }: T.Vector3): boolean {
    for (let k = -1; k <= 1; k++) for (let i = -1; i <= 1; i++) if (!(y > this.field.height(x + i * CLEAR, z + k * CLEAR) + CLEAR)) return true;
    return false;
  }

  private begin(p: Column, eye: T.Vector3, pass: number): void {
    p.at.copy(eye);
    p.holds = PASSES[pass].stray;
    p.pass = pass;
    p.step = 0;
  }

  /** Go on asking for the place it was begun for (`at`), as far as this picture's budget reaches. */
  private ask(p: Column, eye: T.Vector3): void {
    for (;;) {
      const top = p.tops[p.pass];
      let seen = false;
      for (; p.step <= top.length / 2 && !seen; p.step++) {
        const i = p.step ? 2 * (p.step - 1) : p.open[p.pass], x = top[i], z = top[i + 1], n = Math.ceil(Math.hypot(x - p.at.x, z - p.at.z) / CELL);
        if (this.spent + n > this.budget) {
          if (n > this.budget) p.done = true; // (farther than a whole picture's budget reaches: drawn)
          return;
        }
        seen = !this.blocked(p, x, z, n);
        if (seen) p.open[p.pass] = i;
      }
      if (!seen) {
        p.hidden = p.done = true;
        return;
      }
      if (p.pass === PASSES.length - 1) {
        p.holds = SEEN;
        p.done = true;
        return;
      }
      this.begin(p, eye, p.pass + 1); // (a finer answer holds less far: it is asked for the place he is at now)
    }
  }

  /** Does the ground rise over the line from the eye, wherever within `stray` it is, to this point, and whatever is within half a `top` beside it? */
  private blocked(p: Column, x: number, z: number, n: number): boolean {
    const eye = p.at, dx = x - eye.x, dy = p.y - eye.y, dz = z - eye.z, low = this.low[p.pass], { stray } = PASSES[p.pass];
    // (from where the ground stood in the way of the last line outwards: the next point's line, a step beside it, mostly ends close by)
    const from = Math.min(n - 1, Math.max(1, Math.round(p.hill * n)));
    for (let d = 0; d < n; d++) for (let j = from - d; j <= from + d; j += 2 * d || 1) {
      if (j < 1 || j >= n) continue;
      this.spent++;
      if (this.over(low, stray, eye, dx, dy, dz, j / n)) {
        p.hill = j / n;
        return true;
      }
    }
    return false;
  }

  private over(low: Float32Array, stray: number, eye: T.Vector3, dx: number, dy: number, dz: number, t: number): boolean {
    const i = Math.floor((eye.x + dx * t - this.ground.originX) / CELL), k = Math.floor((eye.z + dz * t - this.ground.originZ) / CELL);
    return i >= 0 && k >= 0 && i < this.nx && k < this.nz && low[k * this.nx + i] > eye.y + dy * t + stray * (1 - t);
  }
}
