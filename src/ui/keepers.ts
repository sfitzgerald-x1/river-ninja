// The gatekeepers of a barred gate (`HudView.keepers`; the user: "There needs to be some sort of target on the keeper once you
// reach the gate, and some sort of indication to the player on the screen that the keeper must fall"). Drawn from that field alone:
//  - the line at the top: how many must fall, how many have; then, for as long as the game says so, that the gate is open;
//  - a red seal with a torii over each one still standing, over everything (walls, trees), pointing down at him;
//  - for one out of view, the same seal, smaller, at the screen's edge, pointing the way to him.
import type { GameEvents, HudView, ScreenProjector } from '../core/contract';
import { clamp, type Vec3 } from '../core/math';
import { PALETTE as P } from '../core/palette';
import { streak } from '../render/vfx/brush';

type Ctx = CanvasRenderingContext2D;
type Keepers = NonNullable<HudView['keepers']>;
export const OPEN_LINE = 'The gate is open';
/** The line, in the one or two parts it may be broken into on a narrow screen. Every gate that enemies keep shut says what opens it (the user). */
export function gateLine(k: Pick<Keepers, 'total' | 'fallen' | 'open' | 'says'>): string[] {
  if (k.open) return [OPEN_LINE];
  if (k.says?.kind === 'all') return k.says.court ? ['Defeat all enemies', 'to open the gate:', `${k.says.left} left in ${k.says.court}`] : ['Defeat all enemies', `to open the gate: ${k.says.left} left`];
  if (k.says?.kind === 'boss') return [`Defeat ${k.says.name}`, 'to open the gate'];
  return [k.total === 1 ? 'Defeat the gatekeeper' : `Defeat the gatekeepers: ${k.fallen} of ${k.total}`];
}
/** The longer lines may shrink to this much of their size to keep to one row; with a court's name, the longest of them, to this much. */
const LEAST = 0.72, LEAST_NAMED = 0.84;
const FADE = 0.2, COUNT = 0.55;
/** The "!" or "?" over an enemy who notices him (the VFX's 'mark'): how long it shows, and how far it reaches up the screen from
 *  0.45 m over his head at most (px). His seal hangs above it for that long, then settles back. */
const NOTICE = 1.32, NOTICE_UP = 46, SETTLE = 0.25;
/** Least distance between two seals over heads, and between two at the edge. */
const SEAL = 36, EDGE = 28;
/** One seal: `at` = its x (over a head) or its place round the edge; `hx`, `hy` = where its keeper is (his head; or his bearing). */
interface Seal { at: number; y: number; hx: number; hy: number }
/** One more has fallen since `was`. */
const fewer = (k: Keepers, was: Keepers) => (k.says?.kind === 'all' && was.says?.kind === 'all' ? k.says.left < was.says.left : k.fallen > was.fallen);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** Moves seals that would overlap just far enough apart, both by the same amount. `short`: how much further apart two must be. */
function apart(seals: Seal[], short: (a: Seal, b: Seal) => number, diff: (d: number) => number, keep: (at: number) => number) {
  for (let pass = 0; pass < 40; pass++) {
    let moved = false;
    for (let i = 0; i < seals.length; i++) for (let j = i + 1; j < seals.length; j++) {
      const a = seals[i], b = seals[j], by = short(a, b); if (by <= 1e-4) continue;
      const k = diff(b.at - a.at) < 0 ? -by / 2 : by / 2; a.at = keep(a.at - k); b.at = keep(b.at + k); moved = true;
    }
    if (!moved) return;
  }
}
const type = '"Iowan Old Style", Georgia, serif';

/** Where the camera looks over the ground, from the projection alone: what lies behind the camera projects mirrored, so its own
 *  projection says nothing. Two short steps from the player (always in view) give the camera's right; `ahead` is square to it. */
export function bearing(project: ScreenProjector, from: Vec3, to: Vec3): number {
  const o = project(from), ox = o.x, oy = o.y, x = project({ x: from.x + 0.02, y: from.y, z: from.z }), ax = x.x - ox, ay = x.y - oy, z = project({ x: from.x, y: from.y, z: from.z + 0.02 }), bx = z.x - ox, by = z.y - oy;
  const n = Math.hypot(ax, bx) || 1, rx = ax / n, rz = bx / n; let fx = -rz, fz = rx; if (fx * ay + fz * by > 0) { fx = -fx; fz = -fz; } // (ahead runs up the screen)
  const dx = to.x - from.x, dz = to.z - from.z; return Math.atan2(-(dx * fx + dz * fz), dx * rx + dz * rz); // (as on the screen: 0 right, π/2 down = behind him)
}

/** Touch: what its buttons take of the screen, as they really lie there (any phone, notch and all). The action buttons fill the
 *  corner right of `left` and below `top`; `bar` = the left edge of the menu buttons beside the clock. */
interface Taken { left: number; top: number; bar: number }
function taken(): Taken {
  const t: Taken = { left: Infinity, top: Infinity, bar: Infinity }; if (typeof document === 'undefined') return t;
  for (const [what, menu] of [['.rn-touch button', false], ['.rn-touch-pause, .rn-touch-fullscreen', true]] as const) for (const el of document.querySelectorAll(what)) {
    const b = el.getBoundingClientRect(); if (!b.width) continue;
    if (!menu) { t.left = Math.min(t.left, b.left); t.top = Math.min(t.top, b.top); } else if (b.top < 40) t.bar = Math.min(t.bar, b.left);
  }
  return t;
}
const FREE: Taken = { left: Infinity, top: Infinity, bar: Infinity };
/** How far along the way from the middle of the screen to (dx, dy) one can go before the corner right of `l` and below `t` (0..1). */
function reach(dx: number, dy: number, l: number, t: number) {
  if ((l > 0 && dx <= 0) || (t > 0 && dy <= 0)) return 1; const k = Math.max(l > 0 ? l / dx : 0, t > 0 ? t / dy : 0);
  return k < 1 && dx * k >= l - 1e-6 && dy * k >= t - 1e-6 ? k : 1;
}

/** The gate line's way back up once the power card has gone (s). */
const RISE = 0.18;
export class KeeperMarks {
  /** This view's clock, and when each enemy last noticed him. */
  private clock = 0; private notices = new Map<number, number>();
  private room = FREE; private measured = -Infinity; private size = '';
  /** The last ones seen: they fade out, they do not blink off. */
  private last?: Keepers; private alpha = 0; private count = Infinity;
  /** 1 while the power card is drawn (the line stands under it), then back up to its own place in RISE s. */
  private low = 0;
  clear() { this.notices.clear(); this.last = undefined; this.alpha = 0; this.count = Infinity; this.low = 0; }
  notice(e: GameEvents['awareness']) { if (e.level === 'unaware') this.notices.delete(e.enemyId); else this.notices.set(e.enemyId, this.clock); }
  update(dt: number, k: Keepers | null | undefined) {
    const d = Math.max(0, dt); this.clock += d; this.count += d; this.low = Math.max(0, this.low - d / RISE);
    if (k) {
      if (this.last?.gateId === k.gateId && (fewer(k, this.last) || (k.open && !this.last.open))) this.count = 0;
      this.last = { ...k };
    }
    this.alpha = clamp(this.alpha + (k ? d : -d) / FADE, 0, 1); if (!k && !this.alpha) this.last = undefined;
  }
  /** `now`: this frame's field; the marks stand on it alone (never on one that has gone). `top`: the HUD's own scale. `card`: the new
   *  power's card, how far it is there and where its foot is: the line's lower row would lie on it, so it stands under it meanwhile. */
  draw(c: Ctx, w: number, h: number, time: number, project: ScreenProjector, now: Keepers | null | undefined, player: Vec3 | undefined, top: number, touch = false, card?: { there: number; foot: number }) {
    if (!touch) this.room = FREE; else if ((now || this.last) && (this.size !== `${w}x${h}` || Math.abs(time - this.measured) > 1)) { this.room = taken(); this.measured = time; this.size = `${w}x${h}`; }
    const room = this.room;
    const s = clamp(h / 720, 0.8, 1.35);
    if (now && !now.open) {
      const over: Seal[] = [], edge: Seal[] = [];
      for (const { id, pos } of now.living) {
        const head = project(pos), hx = head.x, hy = head.y;
        if (head.visible && hx >= 0 && hx <= w && hy >= 0 && hy <= h) {
          // Clear of his head near by; and above the "!" while he has just noticed him, which matters more.
          let y = Math.min(project({ x: pos.x, y: pos.y + 0.75, z: pos.z }).y, hy - 14 * s) - 16 * s + Math.sin(time * 3 + id) * 1.6 * s;
          const since = this.clock - (this.notices.get(id) ?? -Infinity);
          if (since < NOTICE + SETTLE) { const high = project({ x: pos.x, y: pos.y + 0.45, z: pos.z }).y - NOTICE_UP - 28 * s; if (high < y) y += (high - y) * clamp((NOTICE + SETTLE - since) / SETTLE, 0, 1); }
          over.push({ at: hx, y: Math.max(34 * s, y), hx, hy });
        } else if (player) { const a = bearing(project, player, pos); edge.push({ at: a, y: 0, hx: a, hy: 0 }); }
      }
      // Keepers in line with each other: their seals stand side by side, so that three never look like two.
      const inside = (x: number) => clamp(x, 18 * s, w - 18 * s); for (const m of over) m.at = inside(m.at);
      apart(over, (a, b) => Math.sqrt(Math.max(0, (SEAL * s) ** 2 - (a.y - b.y) ** 2)) - Math.abs(b.at - a.at), d => d, inside);
      for (const m of over) { c.save(); c.translate(m.at, m.y); c.scale(s, s); pointed(c, 13, m.at === m.hx ? Math.PI / 2 : Math.atan2(Math.max(1, m.hy - m.y), m.hx - m.at)); c.restore(); }
      // At the screen's edge, where the eye looks for them: nearly its whole rectangle, above the captions at the foot; its upper
      // corners rounder, clear of his health and the clock. On touch, drawn in to stop short of the buttons.
      const rx = w / 2 - 30 * s, clear = 24 * s;
      const place = (a: number) => { const u = Math.cos(a), v = Math.sin(a), n = v < 0 ? 3 : 8, q = (Math.abs(u) ** n + Math.abs(v) ** n) ** (-1 / n), x = u * q * rx, y = v * q * (h / 2 - (v < 0 ? 92 : 100) * s), k = reach(x, y, room.left - clear - w / 2, room.top - clear - h / 2); return { x: w / 2 + x * k, y: h / 2 + y * k }; };
      // (by their true distance on the screen: the way round the buttons has a corner)
      const speed = (a: number) => { const p = place(a - 0.004), q = place(a + 0.004); return Math.max(60, Math.hypot(q.x - p.x, q.y - p.y) / 0.008); };
      apart(edge, (a, b) => { const p = place(a.at), q = place(b.at), d = Math.hypot(q.x - p.x, q.y - p.y); return d < EDGE * s - 0.05 ? (EDGE * s - d) / Math.min(speed(a.at), speed(b.at)) : 0; }, wrap, a => a);
      for (const m of edge) { const p = place(m.at); c.save(); c.translate(p.x, p.y); c.scale(s, s); pointed(c, 9, m.hx); c.restore(); }
    }
    if (card && card.there > 0) this.low = 1; // (for as long as any of it shows, however faint)
    const k = this.last; if (!k || this.alpha <= 0) return;
    const parts = gateLine(k), long = parts.length > 1, size = 23; c.save(); c.font = `italic bold ${size}px ${type}`; c.textAlign = 'left';
    const measure = (t: string) => c.measureText(t)?.width ?? 11 * t.length; let rows = [parts.join(' ')], wide = measure(rows[0]), all = wide + 38;
    // At the top between his health and the clock (on touch, the menu buttons); if it does not fit there, on a row of its own
    // beneath them, left of touch's action buttons. The longer lines shrink a little first; there, they may break.
    const from = 17 + 262 * top, to = Math.min(w - from, room.bar - 8), full = Math.min(top, (w - 24) / (all * 1.25)), strip = (to - from) / all;
    const first = strip > full * (parts.length > 2 ? LEAST_NAMED : long ? LEAST : 1), row = 214 * top, y = first ? 40 * top : row + Math.max(0, (card?.foot ?? 0) + 30 * top - row) * this.low * this.low * (3 - 2 * this.low);
    const end = first || room.top > y + 30 * top ? w : Math.min(w, room.left - 6), fits = (n: number) => Math.min(top, (end - 24) / (n * 1.25));
    if (long && !first) {
      const size = (t: string[]) => fits(Math.max(...t.map(measure)) + 38), broken = (t: string[]) => (size([t.join(' ')]) < top * LEAST ? t : [t.join(' ')]);
      // A court's name takes a row more rather than smaller letters than the same line has without it.
      if (k.says?.kind === 'all' && parts.length > 2) { const least = size(broken(gateLine({ ...k, says: { kind: 'all', left: k.says.left } }))) - 1e-6; rows = [rows, [`${parts[0]} ${parts[1]}`, parts[2]], parts].find(t => size(t) >= least) ?? parts; }
      else rows = broken(parts);
      wide = Math.max(...rows.map(measure)); all = wide + 38;
    }
    const fit = first ? Math.min(full, strip) : fits(all), more = rows.length - 1;
    c.translate(first ? (from + to) / 2 : end / 2, y - (1 - this.alpha) * 6); c.scale(fit, fit); c.translate(-all / 2, 0); c.globalAlpha = this.alpha;
    c.save(); c.translate(-0.15 * all - 26, 13 * more); c.globalAlpha = this.alpha * 0.9; streak(c, 1.3 * all + 52, 42 + 34 * more, P.paper, 611); c.restore(); // (a brush's ends run dry: the words lie on its full middle)
    c.save(); c.translate(12, 13 * more); seal(c, 12, k.open); c.restore();
    c.lineJoin = 'round'; c.strokeStyle = P.paper; c.lineWidth = 4; c.fillStyle = P.ink; rows.forEach((t, i) => { c.strokeText(t, 38, 8 + 27 * i); c.fillText(t, 38, 8 + 27 * i); });
    // One more has fallen: a red stroke is pulled under the line, then stays thin.
    const beat = 1 - Math.min(1, this.count / COUNT); c.translate(34, 21 + 27 * more); streak(c, (wide + 8) * (beat > 0 ? 1 - beat ** 3 : 1), 3.4 + 5 * beat, P.scarfRed, 213); c.restore();
  }
}
/** A red seal in ink on a pale ring (so it stands on blossom, leaves, snow and dark stone alike), with a torii; `open`: only its outline is left. */
function seal(c: Ctx, r: number, open = false) {
  const disc = (q: number, color: string) => { c.fillStyle = color; c.beginPath(); c.arc(0, 0, q, 0, Math.PI * 2); c.fill(); };
  disc(r + 4, P.eyeWhite); disc(r + 2.2, P.ink); disc(r, open ? P.eyeWhite : P.scarfRed);
  c.strokeStyle = open ? P.ink : P.eyeWhite; c.lineCap = 'round'; c.lineWidth = Math.max(1.5, r * 0.17); const u = r / 13; c.beginPath();
  c.moveTo(-7.6 * u, -5.4 * u); c.quadraticCurveTo(0, -3.9 * u, 7.6 * u, -5.4 * u); c.moveTo(-5.6 * u, -1.2 * u); c.lineTo(5.6 * u, -1.2 * u); // its two beams and two posts
  c.moveTo(-3.9 * u, -4.4 * u); c.lineTo(-4.6 * u, 7 * u); c.moveTo(3.9 * u, -4.4 * u); c.lineTo(4.6 * u, 7 * u); c.stroke();
}
/** The seal with its point: at `angle` (screen: 0 right, π/2 down). */
function pointed(c: Ctx, r: number, angle: number) {
  const tip = (grow: number, color: string) => { c.fillStyle = color; c.beginPath(); c.moveTo(r * 0.55 - grow, -r * 0.72 - grow); c.lineTo(r * 1.85 + grow * 1.5, 0); c.lineTo(r * 0.55 - grow, r * 0.72 + grow); c.closePath(); c.fill(); };
  c.save(); c.rotate(angle); tip(4, P.eyeWhite); tip(2.2, P.ink); tip(0, P.scarfRed); c.restore(); seal(c, r);
}
