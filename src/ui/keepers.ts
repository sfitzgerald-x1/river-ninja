// The gatekeepers of a barred gate (`HudView.keepers`; the user: "There needs to be some sort of target on the keeper once you
// reach the gate, and some sort of indication to the player on the screen that the keeper must fall"). Drawn from that field alone:
//  - the line at the top: how many must fall, how many have; then, for as long as the game says so, that the gate is open;
//  - a red seal with a torii over each one still standing, over everything (walls, trees), pointing down at him;
//  - for one out of view, the same seal, smaller, at the screen's edge, pointing the way to him.
import type { GameEvents, HudView, ScreenProjector } from '../core/contract';
import { clamp, type Vec3 } from '../core/math';
import { PALETTE as P } from '../core/palette';
import { streak } from './still';
import { AWAY_LINE, SEAL_LINE, drawBattleAway } from './gates';

type Ctx = CanvasRenderingContext2D;
type Keepers = NonNullable<HudView['keepers']>;
export const OPEN_LINE = 'The gate is open';
/** The line, in the one or two parts it may be broken into on a narrow screen. Every gate that enemies keep shut says what opens it (the user). */
export function gateLine(k: Pick<Keepers, 'total' | 'fallen' | 'open' | 'says'>, touch = false): string[] {
  if (k.open) return [OPEN_LINE];
  const s = k.says;
  if (!s) return [k.total === 1 ? 'Defeat the gatekeeper' : `Defeat the gatekeepers: ${k.fallen} of ${k.total}`];
  switch (s.kind) {
    case 'all': return s.court ? ['Defeat all enemies', 'to open the gate:', `${s.left} left in ${s.court}`] : ['Defeat all enemies', `to open the gate: ${s.left} left`];
    case 'boss': return [`Defeat ${s.name}`, 'to open the gate'];
    // (a well of a battle for a heart, while he stands beside it)
    case 'well': return ['Defeat its guardians', `to open the well: ${s.left} left`];
    case 'wellShut': return ['The well is shut', `while ${s.name} hunts you`];
    case 'wellWaits': return ['The well stays shut', 'until its last guard returns'];
    case 'wellOpen': return [touch ? 'Tap the button to drink' : 'Hold V to drink'];
    case 'wellHunted': return ['You cannot drink', 'while an enemy hunts you'];
    default: return unsaid(s);
  }
}
/** The bandit lieutenant takes no more shurikens until the sword has cut him (`deflect.swordOnly`): the spark is any guard's, so the line says it, for so
 *  long (s), in the place of the gate's if that is there. Read once it has stood for `HINT_READ`: whoever falls before that is told again. */
export const SWORD_HINT = ['His guard turns your shurikens.', 'Use your sword.'];
/** The same of a sorceress (the user: it says "his" when it should say "her"). */
export const HER_SWORD_HINT = ['Her shield turns your shurikens.', 'Use your sword.'];
export const HINT_TIME = 5, HINT_READ = 2;
const NO_GATE: Keepers = { gateId: -1, total: 0, fallen: 0, living: [], open: false };
/** A kind without its text does not pass the type check; should one come all the same, nothing is said rather than something wrong. */
const unsaid = (_: never): string[] => [];
/** Beside a well, not at a gate. */
const atWell = (k: Keepers) => !!k.says && k.says.kind !== 'all' && k.says.kind !== 'boss';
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
const fewer = (k: Keepers, was: Keepers) => (k.says?.kind === 'all' && was.says?.kind === 'all' || k.says?.kind === 'well' && was.says?.kind === 'well' ? k.says.left < was.says.left : k.fallen > was.fallen);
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
interface Taken { left: number; top: number; bar: number; menuBottom: number; /** every button, and the word under the pause button: left, top, right, bottom */ all: number[][] }
export function taken(): Taken {
  const t: Taken = { left: Infinity, top: Infinity, bar: Infinity, menuBottom: 110, all: [] }; if (typeof document === 'undefined') return t;
  for (const [what, menu] of [['.rn-touch button', false], ['.rn-touch-pause, .rn-touch-pause span, .rn-touch-fullscreen', true]] as const) for (const el of document.querySelectorAll(what)) {
    const b = el.getBoundingClientRect(); if (!b.width) continue; t.all.push([b.left - 4, b.top - 4, b.right + 4, b.bottom + 4]);
    if (menu) t.menuBottom = Math.max(t.menuBottom, b.bottom + 4);
    if (!menu) { t.left = Math.min(t.left, b.left); t.top = Math.min(t.top, b.top); } else if (b.top < 40) t.bar = Math.min(t.bar, b.left);
  }
  return t;
}
const FREE: Taken = { left: Infinity, top: Infinity, bar: Infinity, menuBottom: 110, all: [] };
/** How far along the way from the middle of the screen to (dx, dy) one can go before the corner right of `l` and below `t` (0..1). */
function reach(dx: number, dy: number, l: number, t: number) {
  if ((l > 0 && dx <= 0) || (t > 0 && dy <= 0)) return 1; const k = Math.max(l > 0 ? l / dx : 0, t > 0 ? t / dy : 0);
  return k < 1 && dx * k >= l - 1e-6 && dy * k >= t - 1e-6 ? k : 1;
}

/** The line as it is laid out: its rows, the width of the longest and of the whole block, its scale and its place (`x` = its middle, `y` = that of
 *  its first row). `up`: in the top row, between his health and the clock. */
interface Block { rows: string[]; wide: number; all: number; fit: number; x: number; y: number; up: boolean }
/** The letters never get smaller than this (of 23 px); what does not fit even so is not drawn. */
const SMALLEST = 0.42;
/** What is free of `rects` between the heights `t` and `b`: the widest stretch across the screen. */
export function gap(w: number, t: number, b: number, rects: readonly number[][]): [number, number] {
  let best: [number, number] = [0, 0], from = 0;
  for (const r of rects.filter(q => q[1] < b && q[3] > t).sort((p, q) => p[0] - q[0])) { if (r[0] - from > best[1] - best[0]) best = [from, r[0]]; from = Math.max(from, r[2]); }
  return w - from > best[1] - best[0] ? [from, w] : best;
}

/** The gate line's way back up once the power card has gone (s). */
const RISE = 0.18;
export class KeeperMarks {
  /** The garden is being played (its first entrance has been announced): the line's paper then fades behind its letters.
   *  False = the fade every other gate has always had. */
  garden = false;
  /** This view's clock, and when each enemy last noticed him. */
  private clock = 0; private notices = new Map<number, number>();
  private room = FREE; private measured = -Infinity; private size = '';
  /** The last ones seen: they fade out, they do not blink off. */
  private last?: Keepers; private alpha = 0; private count = Infinity;
  /** 1 while the power card is drawn (the line stands under it), then back up to its own place in RISE s. */
  private low = 0; private touch = false;
  /** s since the sword's hint was called for; and whether the line shows it (also as it fades). */
  private hintAge = Infinity; private hint = false; private her = false;
  tellSword(her = false) { if (this.hintAge >= HINT_TIME) { this.hintAge = 0; this.count = 0; this.her = her; } }
  /** It has stood long enough to be read. */
  get swordRead() { return this.hint && this.hintAge >= HINT_READ; }
  /** Measured once: each text's width, and the layouts, until the line, the screen, the scale or the buttons change. */
  private widths = new Map<string, number>(); private blocks = new Map<string, Block | null>(); private laid = '';
  /** Where the line goes, whole: all of its rows on the screen, clear of the buttons (and under `foot`, the power card's, while that is there). If it
   *  does not fit in letters as large as it has without the court's name, that name goes first; only then do the letters get smaller. */
  private lay(c: Ctx, k: Keepers | undefined, w: number, h: number, top: number, foot?: number, target?: Vec3): Block | null {
    const parts = !k ? [target ? SEAL_LINE : AWAY_LINE] : this.hint ? (this.her ? HER_SWORD_HINT : SWORD_HINT) : gateLine(k, this.touch);
    if (!parts.length || parts.some(t => !t.trim())) return null;
    const screen = `${w}x${h}*${top}/${this.room.all.join()}/${this.room.bar}`, id = `${parts.join('|')}@${foot ?? ''}`;
    if (screen !== this.laid || this.blocks.size > 12) { this.laid = screen; this.blocks.clear(); this.widths.clear(); }
    const kept = this.blocks.get(id); if (kept !== undefined) return kept;
    const measure = (t: string) => { let n = this.widths.get(t); if (n === undefined) this.widths.set(t, n = c.measureText(t)?.width ?? 11 * t.length); return n; };
    const size = (rows: string[]) => { const wide = Math.max(...rows.map(measure)); return { rows, wide, all: wide + 38 }; };
    // In the top row between his health and the clock (on touch, the menu buttons), if it need not shrink below `least` of its size for that.
    const above = (t: string[], least: number): Block | null => {
      const b = size([t.join(' ')]), from = 17 + 262 * top, to = Math.min(w - from, this.room.bar - 8), full = Math.min(top, (w - 24) / (b.all * 1.25)), strip = (to - from) / b.all;
      return strip > full * least ? { ...b, fit: Math.min(full, strip), x: (from + to) / 2, y: 40 * top, up: true } : null;
    };
    // Else beneath them: the largest letters with which the whole block has room, as high up as it goes.
    const start = Math.max(214 * top, foot === undefined ? 0 : foot + 30 * top);
    const below = (rows: string[]): Block | null => {
      const b = size(rows), more = rows.length - 1;
      for (let fit = top; fit >= SMALLEST; fit *= 0.98) {
        if (b.all * 1.25 * fit + 24 > w) continue;
        for (const y of [start, ...this.room.all.map(r => r[3] + 18 * fit).filter(q => q > start).sort((p, q) => p - q)]) {
          const t = y - 17 * fit, e = y + (24 + 27 * more) * fit; if (e > h - 4) break;
          const [l, r] = gap(w, t, e, this.room.all); if (r - l >= b.all * fit + 12) return { ...b, fit, x: (l + r) / 2, y, up: false };
        }
      }
      return null;
    };
    const plain = (t: string[]) => { const row = below([t.join(' ')]); if (t.length < 2 || (row && row.fit >= top * LEAST)) return row; const broken = below(t); return !row || (broken && broken.fit > row.fit) ? broken : row; };
    let b: Block | null;
    if (!this.hint && k?.says?.kind === 'all' && parts.length > 2) {
      b = above(parts, LEAST_NAMED);
      if (!b) {
        const bare = gateLine({ ...k, says: { kind: 'all', left: k.says.left } }), least = plain(bare)?.fit ?? Infinity;
        for (const t of [[parts.join(' ')], [`${parts[0]} ${parts[1]}`, parts[2]], parts]) { const q = below(t); if (q && q.fit >= least - 1e-6) { b = q; break; } }
        b ??= above(bare, LEAST) ?? plain(bare);
      }
    } else b = above(parts, parts.length > 1 ? LEAST : 1) ?? plain(parts);
    this.blocks.set(id, b); return b;
  }
  private sealHidden?: boolean;
  private changedFor = 0;
  clear() { this.sealHidden = undefined; this.changedFor = 0; this.notices.clear(); this.last = undefined; this.alpha = 0; this.count = Infinity; this.low = 0; this.hintAge = Infinity; this.hint = false; }
  notice(e: GameEvents['awareness']) { if (e.level === 'unaware') this.notices.delete(e.enemyId); else this.notices.set(e.enemyId, this.clock); }
  update(dt: number, gate: Keepers | null | undefined, target?: { pos: Vec3; hidden?: boolean } | null) {
    // Seed each restart immediately; require two sight intervals before changing modes.
    const hidden = target ? !!target.hidden : undefined;
    if (hidden === undefined || this.sealHidden === undefined || hidden === this.sealHidden) {
      this.sealHidden = hidden; this.changedFor = 0;
    } else if ((this.changedFor += Math.max(0, dt)) >= .5) {
      this.sealHidden = hidden; this.changedFor = 0;
    }
    const d = Math.max(0, dt); this.hintAge += d; const told = this.hintAge < HINT_TIME, k = gate ?? (told ? NO_GATE : null); if (told) this.hint = true; else if (gate) this.hint = false; this.clock += d; this.count += d; this.low = Math.max(0, this.low - d / RISE);
    if (k) {
      if (this.last?.gateId === k.gateId && (fewer(k, this.last) || (k.open && !this.last.open))) this.count = 0;
      this.last = { ...k };
    }
    this.alpha = clamp(this.alpha + (k ? d : -d) / FADE, 0, 1); if (!k && !this.alpha) { this.last = undefined; this.hint = false; }
  }
  /** A paper-and-jade bearing, never a red danger mark. Once the stone is visible, light the stone itself. */
  private sealGuide(c: Ctx, w: number, h: number, time: number, project: ScreenProjector, player: Vec3 | undefined, seal: Vec3, s: number) {
    const { x, y, visible } = project(seal);
    if (!this.sealHidden && visible && x >= 0 && x <= w && y >= 0 && y <= h) {
      const above = project({ ...seal, y: seal.y + 1 });
      const radius = clamp(Math.hypot(above.x - x, above.y - y) * 1.65, 24 * s, 140 * s);
      c.save(); c.translate(x, y); c.scale(radius, radius * .46);
      const light = c.createRadialGradient(0, 0, 0, 0, 0, 1);
      light.addColorStop(0, '#fffbd2'); light.addColorStop(.42, '#a6ffdc'); light.addColorStop(1, 'rgba(99,226,186,0)');
      c.globalAlpha = .48 + .12 * Math.sin(time * 3); c.fillStyle = light; c.fillRect(-1, -1, 2, 2);
      c.restore(); return;
    }
    if (!player) return;
    const a = bearing(project, player, seal), u = Math.cos(a), v = Math.sin(a);
    let r = Math.min((w / 2 - 32 * s) / Math.abs(u), (h / 2 - 98 * s) / Math.abs(v));
    // Retract along the same bearing until clear of the actual button rectangles.
    const pad = 21 * s;
    const retract = (l: number, t: number, right: number, bottom: number) => {
      const x1 = (l - pad - w / 2) / (u || 1e-9), x2 = (right + pad - w / 2) / (u || 1e-9);
      const y1 = (t - pad - h / 2) / (v || 1e-9), y2 = (bottom + pad - h / 2) / (v || 1e-9);
      const near = Math.max(Math.min(x1, x2), Math.min(y1, y2));
      if (near > 0 && near <= Math.min(Math.max(x1, x2), Math.max(y1, y2))) r = Math.min(r, near);
    };
    for (const [l, t, right, bottom] of this.room.all) retract(l, t, right, bottom);
    // The moving thumb and knob cannot use the cached button rectangles.
    if (this.touch && typeof document !== 'undefined') {
      for (const el of document.querySelectorAll('.rn-touch .stick.live, .rn-touch .stick.live .knob')) {
        const b = el.getBoundingClientRect();
        if (b.width) retract(b.left - 4, b.top - 4, b.right + 4, b.bottom + 4);
      }
    }
    c.save(); c.translate(w / 2 + u * r, h / 2 + v * r); c.scale(s, s); c.rotate(a);
    c.globalAlpha = .95; c.lineJoin = 'round'; c.strokeStyle = P.paper; c.lineWidth = 3;
    c.fillStyle = '#205751'; c.beginPath(); c.moveTo(17, 0); c.lineTo(-10, -10); c.lineTo(-5, 0); c.lineTo(-10, 10); c.closePath(); c.stroke(); c.fill();
    c.restore();
  }
  /** `now`: this frame's field; the marks stand on it alone (never on one that has gone). `top`: the HUD's own scale. `card`: the new
   *  power's card, how far it is there and where its foot is: the line's lower row would lie on it, so it stands under it meanwhile. */
  draw(c: Ctx, w: number, h: number, time: number, project: ScreenProjector, now: Keepers | null | undefined, player: Vec3 | undefined, top: number, touch = false, card?: { there: number; foot: number }, away?: HudView['battleAway'], target?: Vec3) {
    this.touch = touch; if (!touch) this.room = FREE; else if ((target || away || now || this.last) && (this.size !== `${w}x${h}` || Math.abs(time - this.measured) > 1)) { this.room = taken(); this.measured = time; this.size = `${w}x${h}`; }
    const room = this.room;
    const s = clamp(h / 720, 0.8, 1.35);
    if (target) this.sealGuide(c, w, h, time, project, player, target, s);
    else if (now && !now.open) {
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
    const k = target || away ? undefined : this.last; if (!target && !away && (!k || this.alpha <= 0)) return;
    c.save(); c.font = `italic bold 23px ${type}`; c.textAlign = 'left';
    // Under the power card for as long as any of it shows (not drawn if there is no room there), then it glides back to its own place.
    const rest = this.lay(c, k, w, h, top, undefined, target), under = this.low > 0 && card && !rest?.up ? this.lay(c, k, w, h, top, card.foot, target) : null, there = !!card && card.there > 0 && !rest?.up, b = there ? under : rest; if (!b) { c.restore(); return; }
    const g = !there && under && under.rows.join() === b.rows.join() ? this.low * this.low * (3 - 2 * this.low) : 0, to = (at: number, from?: number) => at + ((from ?? at) - at) * g;
    const { rows, wide, all } = b, fit = to(b.fit, under?.fit), more = rows.length - 1;
    if (!k) {
      c.translate(to(b.x, under?.x), to(b.y, under?.y)); c.scale(fit, fit);
      drawBattleAway(c, target ? null : away ?? null, wide);
      c.restore(); return;
    }
    c.translate(to(b.x, under?.x), to(b.y, under?.y) - (1 - this.alpha) * 6); c.scale(fit, fit); c.translate(-all / 2, 0); c.globalAlpha = this.alpha;
    // (a brush's ends run dry: the words lie on its full middle)
    // The paper builds up over twelve overlapping passes. In the garden the outlined letters appear first and fade last.
    c.save(); c.translate(-0.15 * all - 26, 13 * more); c.globalAlpha = this.garden ? 0.9 * this.alpha ** 3 : this.alpha * 0.9; streak(c, 1.3 * all + 52, 42 + 34 * more, P.paper, 611); c.restore();
    c.save(); c.translate(12, 13 * more); if (this.hint) blade(c, 12); else seal(c, 12, k.open || k.says?.kind === 'wellOpen', atWell(k)); c.restore();
    if (this.garden) c.globalAlpha = 1 - (1 - this.alpha) ** 3;
    c.lineJoin = 'round'; c.strokeStyle = P.paper; c.lineWidth = 4; c.fillStyle = P.ink; rows.forEach((t, i) => { c.strokeText(t, 38, 8 + 27 * i); c.fillText(t, 38, 8 + 27 * i); });
    c.globalAlpha = this.alpha;
    // One more has fallen: a red stroke is pulled under the line, then stays thin.
    const beat = 1 - Math.min(1, this.count / COUNT); c.translate(34, 21 + 27 * more);
    if (!this.hint && k.says?.kind === 'wellOpen') { // The stroke is his drinking: it fills while he drinks, and is empty as soon as that is broken off.
      c.save(); c.globalAlpha = 0.35 * this.alpha; streak(c, wide + 8, 3.4, P.ink, 213); c.restore(); const full = clamp(k.says.drinking, 0, 1); if (full > 0) streak(c, (wide + 8) * full, 7.5, P.scarfRed, 213); c.restore(); return;
    }
    streak(c, (wide + 8) * (beat > 0 ? 1 - beat ** 3 : 1), 3.4 + 5 * beat, P.scarfRed, 213); c.restore();
  }
}
/** A red seal in ink on a pale ring (so it stands on blossom, leaves, snow and dark stone alike), with a torii, or a drop of water for a well; `open`: only its outline is left. */
function seal(c: Ctx, r: number, open = false, well = false) {
  const disc = (q: number, color: string) => { c.fillStyle = color; c.beginPath(); c.arc(0, 0, q, 0, Math.PI * 2); c.fill(); };
  disc(r + 4, P.eyeWhite); disc(r + 2.2, P.ink); disc(r, open ? P.eyeWhite : P.scarfRed);
  c.strokeStyle = open ? P.ink : P.eyeWhite; c.lineCap = 'round'; c.lineWidth = Math.max(1.5, r * 0.17); const u = r / 13; c.beginPath();
  if (well) { c.moveTo(0, -8.6 * u); c.bezierCurveTo(1.6 * u, -4.4 * u, 5.6 * u, -1.2 * u, 5.6 * u, 2.4 * u); c.bezierCurveTo(5.6 * u, 9.4 * u, -5.6 * u, 9.4 * u, -5.6 * u, 2.4 * u); c.bezierCurveTo(-5.6 * u, -1.2 * u, -1.6 * u, -4.4 * u, 0, -8.6 * u); c.closePath(); c.fillStyle = open ? P.ink : P.eyeWhite; c.fill(); return; }
  c.moveTo(-7.6 * u, -5.4 * u); c.quadraticCurveTo(0, -3.9 * u, 7.6 * u, -5.4 * u); c.moveTo(-5.6 * u, -1.2 * u); c.lineTo(5.6 * u, -1.2 * u); // its two beams and two posts
  c.moveTo(-3.9 * u, -4.4 * u); c.lineTo(-4.6 * u, 7 * u); c.moveTo(3.9 * u, -4.4 * u); c.lineTo(4.6 * u, 7 * u); c.stroke();
}
/** The same seal with a sword in it. */
function blade(c: Ctx, r: number) {
  const disc = (q: number, color: string) => { c.fillStyle = color; c.beginPath(); c.arc(0, 0, q, 0, Math.PI * 2); c.fill(); }, u = r / 13; disc(r + 4, P.eyeWhite); disc(r + 2.2, P.ink); disc(r, P.scarfRed);
  c.strokeStyle = P.eyeWhite; c.lineCap = 'round'; c.lineWidth = Math.max(1.5, r * 0.19); c.beginPath(); c.moveTo(6.6 * u, -7 * u); c.lineTo(-6.4 * u, 6.8 * u); c.moveTo(-5.6 * u, 1.2 * u); c.lineTo(-0.8 * u, 5.8 * u); c.stroke();
}
/** The seal with its point: at `angle` (screen: 0 right, π/2 down). */
function pointed(c: Ctx, r: number, angle: number) {
  const tip = (grow: number, color: string) => { c.fillStyle = color; c.beginPath(); c.moveTo(r * 0.55 - grow, -r * 0.72 - grow); c.lineTo(r * 1.85 + grow * 1.5, 0); c.lineTo(r * 0.55 - grow, r * 0.72 + grow); c.closePath(); c.fill(); };
  c.save(); c.rotate(angle); tip(4, P.eyeWhite); tip(2.2, P.ink); tip(0, P.scarfRed); c.restore(); seal(c, r);
}
