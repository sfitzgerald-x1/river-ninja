// Signs that read at a distance (the user: archers shoot up to 40 m, the sorcerer's magic reaches 60 m). Out there the figure alone is too
// small to warn, so a small light at the weapon keeps a least size on the SCREEN: a glint on the bow from the first step of the draw until
// the arrow leaves. Near by it is not drawn at all: there the attack's own glint shows, as it always did, and this takes over from it.
import type { CharacterView } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { PALETTE as P } from '../../core/palette';

/** From here (m, eye depth) the sign begins to take over from the near glint, and here it has. */
export const NEAR = 14, FAR = 22;
/** The length of its long stroke as a part of the picture's height: as it opens, and when the aim no longer moves (24 and 40 px of 720). */
export const OPEN = 24 / 720, PEAK = 40 / 720;
/** The height that part is of, CSS px: a low picture (a phone on its side) counts as 720, and on an upright one it is a little larger. */
export const signHeight = (w: number, h: number) => Math.max(h, 720) * (w < h ? 1.15 : 1);
/** The part of the draw at which the archer's aim is fixed (src/mechanics/archer: 0.25 s before the arrow leaves). */
export const LOCK = 0.72;
/** 0 near by, 1 at a distance. */
export function farness(depth: number) { const t = Math.min(1, Math.max(0, (depth - NEAR) / (FAR - NEAR))); return t * t * (3 - 2 * t); }
/** Metres across at `depth` for a part `share` of the picture's height; `zoom` = the projection's vertical scale. */
export const across = (share: number, depth: number, zoom: number) => share * 2 * depth / zoom;
/** The sign goes by her published state alone: this is what tests and the coders may read. */
export const drawsBow = (v: CharacterView) => v.kind !== 'player' && v.ninjaClass === 'archer' && v.telegraph === 'shoot' && v.hp > 0 && !v.hidden && v.presence !== 0;
/** Her bow's grip, held out along her aim. */
export function bowOf<P extends Vec3>(v: CharacterView, out: P): P {
  const a = v.aim, x = a?.x ?? Math.sin(v.yaw), y = a?.y ?? 0, z = a?.z ?? Math.cos(v.yaw);
  out.x = v.pos.x + x * 0.62; out.y = v.pos.y + v.height * 0.8 + y * 0.62; out.z = v.pos.z + z * 0.62; return out;
}
/** Its size on the screen through the draw (`t` 0..1): there at once, growing until the aim is fixed. */
export const swell = (t: number) => OPEN + (PEAK - OPEN) * Math.min(1, Math.max(0, t) / LOCK);

/** The moment she no longer follows him, the one to roll at: not a larger sign but two quick flashes, 0..1, in the last 0.25 s. */
export function flashes(t: number) { const p = (t - LOCK) / (1 - LOCK), x = p < 0.45 ? p / 0.32 : (p - 0.45) / 0.32; return p < 0 || x > 1 ? 0 : 1 - x * x; }

type Ctx = CanvasRenderingContext2D;
/** One sign of this frame: where in the world, its size (a part of the picture's height), its colour and its bright heart. */
export interface FarSign { bow?: boolean; x: number; y: number; z: number; share: number; color: string; heart: string; flash?: number }
const rough = (i: number, seed: number) => { const q = Math.sin((i + 1) * 12.9898 + seed * 78.233) * 43758.5453; return q - Math.floor(q); };
const half = (u: number, i: number, wide: number, seed: number) => 0.5 * wide * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.8)), 1.25) * (0.72 + 0.5 * rough(i, seed));
/** One brushed stroke through (0, 0) along x, `len` long and `wide` at its thickest: it swells off its middle and its edge is uneven, always the
 *  same way (it must not crawl from frame to frame). */
function brush(c: Ctx, len: number, wide: number, seed: number) {
  const n = 12;
  c.beginPath(); c.moveTo(-len / 2, 0);
  for (let i = 1; i < n; i++) c.lineTo((i / n - 0.5) * len, -half(i / n, i, wide, seed));
  c.lineTo(len / 2, 0); for (let i = n - 1; i > 0; i--) c.lineTo((i / n - 0.5) * len, half(i / n, i + 40, wide, seed)); c.closePath(); c.fill();
}
/** Both strokes of a sign, side by side and never across: a thick cross reads as a thrown shuriken, a thin one as a sword. */
function strokes(c: Ctx, size: number, wide: number, flash: number, k: number, more: number) {
  brush(c, size * (1 + 0.15 * flash) * k, wide + more, 1);
  c.save(); c.translate(0.17 * size, 0.15 * size); c.rotate(-0.1); brush(c, size * (0.44 + 0.2 * flash) * k, 0.7 * wide + more, 2); c.restore();
}
/** Light on steel, painted on the layer over the picture, as the marks at its edge are: there no plant between can cover it, nor the ink lines that
 *  the finished picture gets. One long slanted stroke and a short one beside it, `size` px long, beside the point (`x`, `y`) and not on it, so that
 *  whoever holds the weapon stays in view. `color` is only a breath round it, and ink lies under one side: so it stands on snow too. */
export function paintSign(c: Ctx, x: number, y: number, size: number, color: string, heart: string, flash = 0, bow = false) {
  const wide = Math.max(2.2, size * (0.085 + 0.05 * flash));
  c.save(); c.translate(x + 0.36 * size, y - 0.3 * size); c.rotate(-0.98);
  c.fillStyle = color; for (let i = 3; i > 0; i--) { c.globalAlpha = 0.17 + 0.2 * flash; strokes(c, size, wide, flash, 1 + 0.06 * i, size * (0.075 + 0.05 * flash) * i); }
  if (bow) {
    // Blossom washes out the red halo. Give both strokes an unbroken ink edge and a red inner rim.
    c.globalAlpha = 1; c.fillStyle = P.ink; strokes(c, size, wide, flash, 1.18, size * 0.17);
    c.fillStyle = color; strokes(c, size, wide, flash, 1.09, size * 0.072);
  } else {
    c.save(); c.translate(-0.015 * size, 0.045 * size); c.globalAlpha = 0.85; c.fillStyle = P.ink; strokes(c, size, wide, flash, 1, size * 0.015); c.restore();
  }
  c.globalAlpha = 1; c.fillStyle = heart; strokes(c, size, wide, flash, 1, 0); c.restore();
}
