// The sorcerer's fire (user, 2026-12-22): he flies for the whole fight and casts smaller versions of two of the Dragon
// Empress's spells; a shuriken that strikes him breaks the cast and throws him about in the air. The user chose the ochre
// robe with BLACK fire rimmed in violet; the other three robes stay for the asking (Characters publishes the one worn).
// Black fire has to be seen in the forest's shade: the violet goes round every part of it. It is never the player's Dragon's
// Breath or the Empress's (orange, red, gold), nor the Hollow Ronin's pale blue; and what marks WHERE FIRE HURTS on the
// ground stays the red every player knows: only the flames themselves are his.
import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import type { Vec3 } from '../../core/math';

/** `spark`: its loose flecks, a colour that shows on dark ground (black ones would not). `small`: the small flames that say where it will
 *  burn: paler still, so that they stand out against their own light on the ground. */
export interface Flame { edge: T.Color; body: T.Color; heart: T.Color; spark: T.Color; small: T.Color }
export type SorcererPalette = 'plum' | 'teal' | 'mulberry' | 'ochre';
const flame = (edge: string, body: string, heart: string, spark = body): Flame => ({ edge: new T.Color(edge), body: new T.Color(body), heart: new T.Color(heart), spark: new T.Color(spark), small: new T.Color(spark).lerp(new T.Color(heart), 0.45) });
/** By robe: azure (as the user drew it), violet, jade, and black ink with a violet rim. */
export const FLAMES: Record<SorcererPalette, Flame> = {
  plum: flame('#1b4fc4', '#3b93ff', '#fff9e3'), teal: flame('#4b178c', '#a94bff', '#fff0ff'),
  mulberry: flame('#0b5747', '#22b583', '#efffe4'), ochre: flame('#7a35ee', '#15121c', '#fff9e3', '#9a5cff'),
};
/** What Characters publishes on the scene: the robe worn, and each living, drawn sorcerer's open palm by actor id. */
type Shared = { sorcererPalette?: SorcererPalette; sorcererPalms?: ReadonlyMap<number, Readonly<Vec3>>; sorcererTips?: ReadonlyMap<number, Readonly<Vec3>> };
export const flameOf = (scene?: T.Scene) => FLAMES[(scene?.userData as Shared | undefined)?.sorcererPalette ?? 'ochre'] ?? FLAMES.ochre;

export const isSorcerer = (v?: CharacterView) => (v?.ninjaClass as string | undefined) === 'sorcerer';
/** The flame's centre over his palm (m). */
export const PALM_LIFT = 0.12;
/** His palm: Characters' own point, or (before a pose is published) held out at his right side. Into `out`. */
export function palmOf(scene: T.Scene | undefined, v: CharacterView, out: T.Vector3) {
  const p = (scene?.userData as Shared | undefined)?.sorcererPalms?.get(v.id);
  if (p) out.set(p.x, p.y, p.z);
  else { const s = Math.sin(v.yaw), c = Math.cos(v.yaw); out.set(v.pos.x - 0.42 * c + 0.3 * s, v.pos.y + v.height * 0.72, v.pos.z + 0.42 * s + 0.3 * c); }
  out.y += PALM_LIFT;
  return out;
}
/** A light blow while he charges only sets the charge back (`hurt`, his `castPhase` still 'charge'): he hangs on, and his fire with him. */
const holdsOn = (v: CharacterView) => v.anim === 'hurt' && v.castPhase === 'charge';
/** Struck out of his cast and thrown about in the air. */
export const isTumbling = (v: CharacterView) => v.hp > 0 && !v.grounded && !holdsOn(v) && (v.anim === 'hurt' || v.anim === 'stagger');
/** How long a shuriken throws him about (s): the pace of the ink that whirls off him. */
export const TUMBLE = 0.55;
/** How big his hand's flame is, 0..1: a low pilot light as he flies, growing through the charge, flung with the release;
 *  out while he is struck, and gone with him. */
export function handFlame(v: CharacterView) {
  if (v.hp <= 0 || v.presence === 0 || v.exposed || (v.anim === 'hurt' && !holdsOn(v)) || v.anim === 'stagger' || v.anim === 'dead') return 0;
  const t = Math.min(1, Math.max(0, v.castT ?? 0));
  return v.castPhase === 'charge' ? 0.35 + 0.65 * t : v.castPhase === 'release' ? 1 - 0.75 * t : 0.25;
}
/** The middle of his staff's open crook (Characters' own point, each frame); none while he does not hold it, or no staff is drawn. */
export const crookOf = (scene: T.Scene | undefined, v: CharacterView) => (scene?.userData as Shared | undefined)?.sorcererTips?.get(v.id);
/** The light in the crook while he charges his staff (the user: "charge his staff"): `glow` 0..1 grows with the charge, stands still and falls back
 *  with it; `now`: the spell is about to come (his `telegraph`). Null: no light (not charging, struck out of it, gone). */
export function staffLight(v: CharacterView): { glow: number; now: boolean } | null {
  if (v.castPhase !== 'charge' || v.hp <= 0 || v.hidden || v.presence === 0 || isTumbling(v)) return null;
  return { glow: Math.min(1, Math.max(0, v.castT ?? 0)), now: v.telegraph === 'fire' };
}

const css = new WeakMap<Flame, { edge: string; spark: string; heart: string }>();
/** A robe's colours for the layer over the picture, written out once. */
export const cssOf = (f: Flame) => { let c = css.get(f); if (!c) css.set(f, c = { edge: `#${f.edge.getHexString()}`, spark: `#${f.spark.getHexString()}`, heart: `#${f.heart.getHexString()}` }); return c; };
/** His charge as seen from afar, on the layer over the picture: where in the world, how large (px of a picture 720 high) and its colours. */
export interface ChargeLight { x: number; y: number; z: number; size: number; full: number; edge: string; glow: string; heart: string }
/** Its size, px across: a spark as he begins, half again as wide as his staff's crook (0.45 m) when it is full, and at any distance at least so
 *  large that the full one is plain. Calm, half and full must be told apart at a glance from where he fights, 8 to 13 m off. */
export const chargeSize = (glow: number, depth: number) => Math.min(54, Math.max(14, 420 / depth)) * (0.18 + 0.82 * glow ** 1.1);
function disc(c: CanvasRenderingContext2D, x: number, y: number, r: number) { c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill(); }
/** A ball of his light: a breath of its colour round it, its edge and a pale heart that opens as it fills. */
export function paintCharge(c: CanvasRenderingContext2D, x: number, y: number, size: number, q: { full: number; edge: string; glow: string; heart: string }) {
  const r = size / 2; c.save();
  c.fillStyle = q.glow; for (let i = 3; i > 0; i--) { c.globalAlpha = 0.14 + 0.12 * q.full; disc(c, x, y, r * (1 + (0.2 + 0.14 * q.full) * i)); }
  c.globalAlpha = 1; c.fillStyle = q.edge; disc(c, x, y, r); c.fillStyle = q.heart; disc(c, x, y, r * (0.36 + 0.34 * q.full)); c.restore();
}
