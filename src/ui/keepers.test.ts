import * as T from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { GameEvents, HudView, ScreenProjector } from '../core/contract';
import { EventBus } from '../core/events';
import { v3 } from '../core/math';
import { PALETTE as P } from '../core/palette';
import { AWAY_LINE, GATE_LINE, SEAL_LINE } from './gates';
import { InkHud } from './index';
import { bearing, gateLine, KeeperMarks, OPEN_LINE, HER_SWORD_HINT, HINT_TIME, SWORD_HINT } from './keepers';

const W = 1280, H = 720;
type Keepers = NonNullable<HudView['keepers']>;
const keepers = (o: Partial<Keepers> = {}): Keepers => ({ gateId: 1, total: 3, fallen: 0, living: [], open: false, ...o });
/** The game's own projector (src/core/three.ts) behind a player at `me`, looking along `yaw`. */
function view(yaw = 0, pitch = -0.25, me = v3(10, 2, -5)) {
  const cam = new T.PerspectiveCamera(60, W / H, 0.1, 400), v = new T.Vector3(), eye = v3(me.x - Math.sin(yaw) * 5, me.y + 1.6 - Math.sin(pitch) * 5, me.z - Math.cos(yaw) * 5);
  cam.position.set(eye.x, eye.y, eye.z); cam.lookAt(me.x, me.y + 1.5, me.z); cam.updateMatrixWorld(true);
  const project: ScreenProjector = p => { v.set(p.x, p.y, p.z).project(cam); return { x: ((v.x + 1) / 2) * W, y: ((1 - v.y) / 2) * H, visible: v.z > -1 && v.z < 1 && Math.abs(v.x) <= 1.2 && Math.abs(v.y) <= 1.2 }; };
  /** A point `ahead` metres on and `side` metres to the right of the player, as the camera sees it. */
  const at = (ahead: number, side: number, up = 1.8) => v3(me.x + Math.sin(yaw) * ahead - Math.cos(yaw) * side, me.y + up, me.z + Math.cos(yaw) * ahead + Math.sin(yaw) * side);
  return { project, at, me };
}
/** The real HUD: its words, and where each red disc and each red point is drawn on the screen. */
function rig(key = 'test.keepers') {
  const rigged = { measured: 0 };
  const hud = new InkHud(key), bus = new EventBus<GameEvents>(); hud.attach(bus);
  const show = (k: Keepers | null | undefined, eye = view(), dt = 0.3, o: Partial<HudView> = {}, w = W, h = H) => {
    const rows: { t: string; x: number; y: number; end: number; size: number }[] = [], words: string[] = [], discs: { x: number; y: number; r: number }[] = [], tips: { x: number; y: number; own: number }[] = []; const reds: { from: number; long: number; y: number }[] = []; let m = new DOMMatrixLike(), stack: DOMMatrixLike[] = [], fill = '', path: { x: number; y: number }[] = [], arc: { x: number; y: number; r: number } | undefined;
    let arrows = 0, glows = 0;
    const own: Record<string, unknown> = { closePath: () => { if (fill === '#205751') arrows++; }, createRadialGradient: () => ({ addColorStop(_: number, color: string) { if (color === '#a6ffdc') glows++; } }), save: () => stack.push(m.copy()), restore: () => { m = stack.pop() ?? m; }, translate: (x: number, y: number) => m.move(x, y), scale: (x: number, y: number) => m.grow(x, y), rotate: (a: number) => m.turn(a), transform: () => {}, beginPath: () => { path = []; arc = undefined; },
      moveTo: (x: number, y: number) => path.push(m.at(x, y)), lineTo: (x: number, y: number) => path.push(m.at(x, y)), arc: (x: number, y: number, r: number) => { arc = { ...m.at(x, y), r: r * Math.hypot(m.a, m.b) }; },
      fill: () => { if (fill !== P.scarfRed) return; if (arc) discs.push(arc); else if (path.length === 3) tips.push({ ...path[1], own: discs.length }); else if (path.length > 20) { const xs = path.map(q => q.x), ys = path.map(q => q.y); reds.push({ from: xs[0], long: Math.max(...xs) - Math.min(...xs), y: (Math.max(...ys) + Math.min(...ys)) / 2 }); } }, fillText: (t: string, x = 0, y = 0) => { words.push(t); const a = m.at(x, y), b = m.at(x + 10.6 * t.length, y); rows.push({ t, x: a.x, y: a.y, end: b.x, size: 23 * Math.hypot(m.a, m.b) }); }, measureText: (t: string) => { if (/gate|Defeat|^\d+ left/.test(t)) rigged.measured++; return { width: 10.6 * t.length }; } };
    const c = new Proxy(own, { get: (t, q) => (q in t ? t[q as string] : /^create/.test(String(q)) ? () => ({ addColorStop() {} }) : () => {}), set: (_t, q, x) => { if (q === 'fillStyle') fill = x; return true; } }) as unknown as CanvasRenderingContext2D;
    const v = { hp: 4, maxHp: 4, shuriken: 3, shurikenMax: 5, charge: 0, boss: null, hidden: false, prompt: null, paused: false, dead: false, lockOn: null, player: { id: 1, kind: 'player', pos: eye.me, vel: v3(), anim: 'idle', hp: 4, grounded: true }, ...(k === undefined ? {} : { keepers: k }), ...o } as unknown as HudView;
    hud.update(dt, v); hud.draw(c, w, h, 0, eye.project);
    // (each pointed seal: its tip, then its own disc)
    const said = rows.filter(q => /well|drink/.test(q.t)); return { arrows, glows, reds, phase: rows.filter(q => q.t.includes('Phase')), /** how far the red stroke under the well's line has been pulled (px) */ stroke: Math.max(0, ...reds.filter(q => said.length && q.y > said.at(-1)!.y && q.y < said.at(-1)!.y + 26 && q.from > said[0].x - 12 && q.from < said[0].x + 160).map(q => q.long)), rows: rows.filter(q => /gate|Defeat|^\d+ left|well|drink|hunts|guard|guard\b|guard\.|sword/.test(q.t)), words, line: words.find(t => /gate/i.test(t)), marks: tips.map(t => { const d = discs[t.own]; return { x: d.x, y: d.y, r: d.r, angle: Math.atan2(t.y - d.y, t.x - d.x) }; }) };
  };
  return { show, bus, hud, rigged };
}
describe('return to the seal', () => {
  it('points through a wall in frame, ignores brief sight changes and resets on departure', () => {
    const { show } = rig(), eye = view(), pos = eye.at(14, 0, 0);
    const tick = (hidden: boolean, dt: number, arrows: number) => {
      const battleReturn = { pos, hidden };
      expect(show(null, eye, dt, { battleReturn })).toMatchObject({ arrows, glows: 1 - arrows });
    };
    tick(true, 0, 1); tick(false, .25, 1); tick(true, .25, 1);
    tick(false, .25, 1); tick(false, .25, 0);
    tick(true, .25, 0); tick(true, .25, 1);
    show(null, eye, 0); tick(false, 0, 0);
  });
  it('holds the line without a clock, swaps bearing for light, then clears immediately', () => {
    const { show, bus } = rig(), eye = view();
    const back = (ahead: number) => ({ battleReturn: { pos: eye.at(ahead, 0, 0) } } as Partial<HudView>);
    bus.emit('battleReset', {} as GameEvents['battleReset']);
    const off = show(null, eye, .35, back(-15));
    expect(off.words).toContain(SEAL_LINE); expect(off.words).not.toContain('The battle starts over');
    expect(off.arrows).toBe(1); expect(off.glows).toBe(0);
    const on = show(null, eye, 8, back(14));
    expect(on.words).toContain(SEAL_LINE); expect(on.arrows).toBe(0); expect(on.glows).toBe(1);
    const clear = show(null, eye, 0);
    expect(clear.words).not.toContain(SEAL_LINE); expect(clear.arrows + clear.glows).toBe(0);
    expect(on.reds).toHaveLength(clear.reds.length);
  });
});
class DOMMatrixLike { a = 1; b = 0; c = 0; d = 1; e = 0; f = 0;
  copy() { return Object.assign(new DOMMatrixLike(), this); } at(x: number, y: number) { return { x: this.a * x + this.c * y + this.e, y: this.b * x + this.d * y + this.f }; }
  move(x: number, y: number) { const p = this.at(x, y); this.e = p.x; this.f = p.y; } grow(x: number, y: number) { this.a *= x; this.b *= x; this.c *= y; this.d *= y; }
  turn(t: number) { const { a, b, c, d } = this, k = Math.cos(t), s = Math.sin(t); this.a = a * k + c * s; this.b = b * k + d * s; this.c = c * k - a * s; this.d = d * k - b * s; } }
const apart = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

describe('paper behind the top line', () => {
  function paint(marks: KeeperMarks, away?: HudView['battleAway']) {
    const state = { globalAlpha: .02, fillStyle: '' }, stack: (typeof state)[] = [];
    let paper = 0;
    const ink: [string, number][] = [];
    const c = new Proxy(Object.assign(state, {
      save: () => stack.push({ ...state }),
      restore: () => Object.assign(state, stack.pop()),
      measureText: (t: string) => ({ width: 10 * t.length }),
      // Upper bound on paper opacity where every brush pass overlaps.
      fill: () => { if (state.fillStyle === P.paper) paper += (1 - paper) * state.globalAlpha; },
      fillText: (t: string) => ink.push([t, state.globalAlpha]),
    }), { get: (o, key) => Reflect.get(o, key) ?? (() => {}) }) as unknown as CanvasRenderingContext2D;
    marks.draw(c, W, H, 0, view().project, null, undefined, 1, false, undefined, away);
    expect(state.globalAlpha).toBe(.02);
    return { paper, ink };
  }
  it('outside the garden the line fades as it always has: paper and letters together', () => {
    const marks = new KeeperMarks(), k = keepers(); marks.update(.1, k);
    expect(paint(marks).ink).toEqual([[gateLine(k).join(' '), .5]]);
  });
  it.each(['gate', 'sword'])('in the garden, %s ink leads layered paper at both ends of the fade', kind => {
    const marks = new KeeperMarks(), gate = kind === 'gate' ? keepers() : null; marks.garden = true;
    if (!gate) marks.tellSword();
    const line = gate ? gateLine(gate).join(' ') : SWORD_HINT.join(' ');
    const edge = () => {
      const { ink, paper } = paint(marks);
      expect(ink[0][0]).toBe(line);
      expect(ink[0][1]).toBeGreaterThan(paper);
      expect(ink[0][1]).toBeLessThan(1);
    };
    marks.update(1 / 60, gate); edge();
    marks.update(.2, gate); expect(paint(marks).ink).toEqual([[line, 1]]);
    if (!gate) marks.update(HINT_TIME - .25, null);
    marks.update(.2 - 1 / 60, null); edge();
    marks.update(.02, null); expect(paint(marks)).toEqual({ paper: 0, ink: [] });
  });
  it('leaves no paper for empty or whitespace hint text', () => {
    const marks = new KeeperMarks(), original = [...SWORD_HINT];
    marks.tellSword(); marks.update(.3, null);
    try {
      for (const blank of ['', '   ']) {
        SWORD_HINT.fill(blank);
        expect(paint(marks)).toEqual({ paper: 0, ink: [] });
      }
    } finally { SWORD_HINT.splice(0, SWORD_HINT.length, ...original); }
  });
  it('draws the away warning at full ink even during a keeper fade', () => {
    const marks = new KeeperMarks(); marks.update(.01, keepers());
    expect(paint(marks, { left: 10, of: 10, warning: true }).ink).toEqual([[AWAY_LINE, 1]]);
  });
});

/** Every line beside a well, and its words. */
const WELL: [NonNullable<Keepers['says']>, string][] = [
  [{ kind: 'well', left: 2 }, 'Defeat its guardians to open the well: 2 left'], [{ kind: 'wellShut', name: 'the Dragon Empress' }, 'The well is shut while the Dragon Empress hunts you'],
  [{ kind: 'wellWaits' }, 'The well stays shut until its last guard returns'], [{ kind: 'wellOpen', drinking: 0 }, 'Hold V to drink'], [{ kind: 'wellHunted' }, 'You cannot drink while an enemy hunts you'],
];
describe('beside the well of a battle for a heart', () => {
  const well = (says: Keepers['says']) => keepers({ gateId: 7, total: 6, fallen: 4, says });
  it('each of its lines, whole, and never the gatekeepers\'', () => {
    for (const [says, words] of WELL) { expect(gateLine(well(says)).join(' ')).toBe(words); const { show } = rig(), r = show(well(says)); expect(r.rows.map(q => q.t).join(' ')).toBe(words); expect(r.marks).toHaveLength(0); expect(r.words.join(' ')).not.toContain('gatekeeper'); }
  });
  it('there is no V on a phone', () => {
    expect(gateLine(well({ kind: 'wellOpen', drinking: 0 }), true).join(' ')).toBe('Tap the button to drink'); vi.stubGlobal('document', { querySelectorAll: () => [], createElement: () => ({ getContext: () => null }) });
    try { const { show } = rig(), words = show(well({ kind: 'wellOpen', drinking: 0 }), view(), 0.3, { touchControls: true } as Partial<HudView>, 390, 844).words.join(' '); expect(words).toContain('Tap the button to drink'); expect(words).not.toContain('Hold V'); } finally { vi.unstubAllGlobals(); }
  });
  it('from one to the next: hunted, then open again, then gone', () => {
    const { show } = rig(); expect(show(well({ kind: 'wellOpen', drinking: 0.6 })).rows.map(q => q.t)).toEqual(['Hold V to drink']); expect(show(well({ kind: 'wellHunted' }), view(), 1 / 60).rows.map(q => q.t).join(' ')).toBe('You cannot drink while an enemy hunts you'); expect(show(well({ kind: 'wellOpen', drinking: 0 }), view(), 1 / 60).rows.map(q => q.t)).toEqual(['Hold V to drink']); expect(show(null).rows).toHaveLength(0);
  });
  it('the red stroke under it fills while he drinks, up to the whole line, and is empty as soon as that is broken off', () => {
    const { show } = rig(), pulled = (drinking: number) => show(well({ kind: 'wellOpen', drinking }), view(), 1 / 60).stroke; show(well({ kind: 'wellOpen', drinking: 0 })); expect(pulled(0)).toBe(0); const all = pulled(1); expect(all).toBeGreaterThan(100);
    let was = 0; for (let k = 1; k <= 10; k++) { const n = pulled(k / 10); expect(n).toBeGreaterThan(was); expect(n / all).toBeCloseTo(k / 10, 1); was = n; } expect(pulled(0)).toBe(0);
  });
  it('drinking does not lay the line out anew on every frame', () => { const { show, rigged } = rig(); show(well({ kind: 'wellOpen', drinking: 0 })); const n = rigged.measured; for (let i = 0; i <= 60; i++) show(well({ kind: 'wellOpen', drinking: i / 60 }), view(), 1 / 60); expect(rigged.measured).toBe(n); });
});

describe('the gatekeepers', () => {
  it('the line says who must fall and counts at once; one alone is not counted; the open gate is said, without marks; then it goes', () => {
    const { show } = rig(), e = view(), living = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i + 5, pos: e.at(8 + i * 3, i - 1) }));
    expect(show(keepers({ living: living(3) })).line).toBe('Defeat the gatekeepers: 0 of 3'); const one = show(keepers({ fallen: 1, living: living(2) }), e, 1 / 60); expect(one.line).toBe('Defeat the gatekeepers: 1 of 3'); expect(one.marks).toHaveLength(2);
    expect(show(keepers({ total: 1, living: living(1) })).line).toBe('Defeat the gatekeeper');
    const open = show(keepers({ fallen: 3, open: true }), e, 1 / 60); expect(open.line).toBe(OPEN_LINE); expect(open.marks).toHaveLength(0);
    expect(show(null).line).toBeUndefined();
  });
  it('a gate with keepers says it is open once, in their line; one without still says "The way is open"', () => {
    const lift = { gateId: 1, pos: v3(0, 3, 0), liftIn: 1.2 }, a = rig(), e = view(); a.show(keepers({ fallen: 2, living: [{ id: 5, pos: e.at(8, 0) }] }), e); a.bus.emit('barredGate', lift);
    for (let i = 0; i < 40; i++) { const { words } = a.show(keepers({ fallen: 3, open: true }), e, 0.1); expect(words).toContain(OPEN_LINE); expect(words).not.toContain(GATE_LINE); } expect(a.show(null, e).words).not.toContain(GATE_LINE);
    const b = rig(); b.bus.emit('barredGate', lift); expect(b.show(null, e).words).toContain(GATE_LINE);
  });
  const court = (left: number, living: Keepers['living'] = []) => keepers({ total: 12, fallen: 12 - left, living, says: { kind: 'all', left } }), boss = (name: string) => keepers({ gateId: -3, total: 1, says: { kind: 'boss', name } });
  it('a court: how many are left, counted at once; only the very last one gets a seal, and only when the game names him; then the gate is open', () => {
    const { show } = rig(), e = view(), him = [{ id: 9, pos: e.at(9, 1) }]; let r = show(court(12), e); expect(r.words).toContain('Defeat all enemies to open the gate: 12 left'); expect(r.marks).toHaveLength(0);
    r = show(court(1), e, 1 / 60); expect(r.words).toContain('Defeat all enemies to open the gate: 1 left'); expect(r.marks).toHaveLength(0); // (still hidden: no mark gives him away)
    r = show(court(1, him), e, 1 / 60); expect(r.marks).toHaveLength(1); r = show({ ...court(0), open: true }, e, 1 / 60); expect(r.words).toContain(OPEN_LINE); expect(r.words.join()).not.toContain('Defeat'); expect(r.marks).toHaveLength(0);
  });
  it('a boss: his own name, no seal', () => { const { show } = rig(), r = show(boss('the Bandit King')); expect(r.words).toContain('Defeat the Bandit King to open the gate'); expect(r.marks).toHaveLength(0); });
  it('every line fits every screen: clear of his health, the clock and touch’s buttons, and large enough to read', () => {
    const el = (left: number, top: number, s = 48) => ({ getBoundingClientRect: () => ({ left, top, width: s, height: s, right: left + s, bottom: top + s }) });
    // (as touch lies there: the action buttons at the lower right; the menu buttons beside the clock when the phone lies on its side, else below it)
    const screens: [number, number, ReturnType<typeof el>[] | null, ReturnType<typeof el>[]][] = [[1280, 720, null, []], [1920, 1080, null, []], [844, 390, [el(650, 148), el(704, 186)], [el(580, 4), el(630, 4)]], [740, 360, [el(546, 118), el(600, 156)], [el(476, 4), el(526, 4)]], [568, 320, [el(385, 137), el(440, 137)], [el(304, 4), el(354, 4)]], [390, 844, [el(196, 639), el(250, 639)], [el(283, 90), el(333, 90)]], [360, 640, [el(170, 440), el(225, 440)], [el(253, 90), el(303, 90)]]];
    screens.push([320, 568, [el(136, 338), el(136, 393), el(190, 386, 57), el(248, 441, 61)], [el(208, 90), el(263, 90), el(262, 130, 21)]]);
    try {
      for (const [w, h, buttons, menu] of screens) for (const k of [undefined, court(50), court(7), boss('the Dragon Empress'), boss('the Bandit King'), keepers({ total: 3 })]) {
        vi.stubGlobal('document', { querySelectorAll: (q: string) => (q.includes('pause') ? menu : buttons ?? []) });
        const r = rig();
        if (!k) r.bus.emit('hint', { id: 3, stage: 2 });
        const frame = r.show(k, view(), 0.3, { touchControls: !!buttons } as Partial<HudView>, w, h);
        const player = !k && w < h ? [el(w / 4, h * 0.48, w / 3)] : [];
        const rows = k ? frame.rows : frame.phase, at = `${w}x${h} "${rows.map(q => q.t).join(' / ')}"`; expect(rows.length, at).toBeGreaterThan(0); expect(rows.length, at).toBeLessThan(3);
        const top = Math.min(1.3, Math.max(0.78, Math.min(h / 660, w / 480)));
        for (const q of rows) {
          const x0 = k ? q.x - 38 * q.size / 23 : q.x, up = q.y - q.size, down = q.y + 0.4 * q.size; expect(x0, at).toBeGreaterThanOrEqual(0); expect(q.end, at).toBeLessThanOrEqual(w); expect(q.size, at).toBeGreaterThan(k?.says ? 12.4 : 10);
          if (up < 100 * top) { expect(x0, at).toBeGreaterThanOrEqual(17 + 262 * top - 1); expect(q.end, at).toBeLessThanOrEqual(w - (17 + 262 * top) + 1); }
          for (const b of [...menu, ...player, ...(buttons ?? [])]) { const c = b.getBoundingClientRect(); expect(q.end > c.left && x0 < c.right && down > c.top && up < c.bottom, `${at} on a button at ${c.left},${c.top}`).toBe(false); }
        }
      }
    } finally { vi.unstubAllGlobals(); }
  });
  it('frame by frame, as the card comes and as it goes (Sol, 390 × 844): the line lies under it for as long as any of it shows, then glides back; on a phone on its side it stands above it throughout', () => {
    const el = (left: number, top: number, q = 48) => ({ getBoundingClientRect: () => ({ left, top, width: q, height: q, right: left + q, bottom: top + q }) });
    try {
      for (const [w, h] of [[390, 844], [360, 640], [844, 390]] as const) {
        const up = w < h; vi.stubGlobal('document', { querySelectorAll: (q: string) => (q.includes('pause') ? (up ? [el(w - 107, 90), el(w - 57, 90)] : [el(580, 4), el(630, 4)]) : up ? [el(w - 194, h - 205), el(w - 140, h - 205)] : [el(650, 148), el(704, 186)]), createElement: () => ({ getContext: () => null }) });
        const o = { touchControls: true } as Partial<HudView>, k = keepers({ total: 3 }), { show, hud } = rig(), card = (hud as unknown as { card: { force(id: string): void; out: number; standing(w: number, h: number): { there: number; foot: number } } }).card;
        const alone = show(k, view(), 0.5, o, w, h).rows.map(q => q.y); card.force('phase'); let drawn = 0, full = false;
        for (let f = 0; f < 90; f++) {
          if (f === 40) card.out = 0; const rows = show(k, view(), 1 / 60, o, w, h).rows, { there, foot } = card.standing(w, h); if (there <= 0) continue;
          // (on its side the card's top is at 70, and it comes in from 14 above that: src/ui/powercard.ts)
          drawn++; full ||= there === 1; for (const q of rows) { const at = `${w}x${h}, frame ${f}, ${there.toFixed(2)} of the card there`; if (up) expect(q.y - q.size, at).toBeGreaterThanOrEqual(foot - 1); else expect(q.y + 0.4 * q.size, at).toBeLessThan(70 - 14); }
        }
        expect(full).toBe(true); expect(drawn).toBeGreaterThan(50); expect(card.standing(w, h).there).toBe(0); expect(show(k, view(), 1 / 60, o, w, h).rows.map(q => q.y)).toEqual(alone);
      }
    } finally { vi.unstubAllGlobals(); }
  });
  it('on the smallest phones the whole block fits, all its rows, with the new power\'s card and without: on the screen, clear of every button (Sol on the gate line)', () => {
    const el = (left: number, top: number, q = 48, u = q) => ({ getBoundingClientRect: () => ({ left, top, width: q, height: u, right: left + q, bottom: top + u }) });
    // (the menu buttons where touch.css puts them on each: down the left side, or at the top; the word "Menu" hangs out under the pause button)
    const screens: [number, number, ReturnType<typeof el>[], ReturnType<typeof el>[]][] = [[390, 400, [el(196, 250), el(250, 196), el(304, 250), el(250, 304)], [el(6, 130), el(6, 170, 48, 18), el(6, 196)]], [360, 360, [el(170, 212), el(225, 160), el(280, 212), el(225, 264)], [el(6, 130), el(6, 170, 48, 18), el(6, 196)]], [568, 260, [el(385, 100), el(440, 60), el(500, 100), el(440, 150)], [el(328, 4), el(273, 4)]]];
    const lines: [string, Keepers][] = [['named', keepers({ total: 12, fallen: 0, living: [], says: { kind: 'all', left: 12, court: 'the drill yard' } })], ['court', court(12)], ['boss', boss('the Dragon Empress')], ['keepers', keepers({ total: 3 })], ['open', { ...court(0), open: true }], ...WELL.map(([says]) => [says.kind, keepers({ gateId: 7, total: 6, says })] as [string, Keepers])]; let named = 0, drawn = 0;
    try {
      for (const [w, h, buttons, menu] of screens) for (const [name, k] of lines) for (const card of [false, true]) {
        vi.stubGlobal('document', { querySelectorAll: (q: string) => (q.includes('pause') ? menu : buttons), createElement: () => ({ getContext: () => null }) });
        const o = { touchControls: true } as Partial<HudView>, r = rig(), hud = r.hud as unknown as { card: { force(id: string): void; standing(w: number, h: number): { there: number; foot: number } } }; r.show(k, view(), 0.3, o, w, h); if (card) { hud.card.force('phase'); for (let f = 0; f < 30; f++) r.show(k, view(), 1 / 60, o, w, h); }
        const rows = r.show(k, view(), 1 / 60, o, w, h).rows, at = `${w}x${h} ${name}${card ? ' with the card' : ''}`, words = rows.map(q => q.t).join(' '); if (!card) expect(rows.length, at).toBeGreaterThan(0); if (!rows.length) continue; drawn++;
        if (name === 'named') { if (words.includes('drill yard')) named++; expect(words, at).toContain('Defeat all enemies to open the gate: 12 left'); }
        for (const q of rows) {
          const x0 = q.x - 38 * q.size / 23, up = q.y - q.size, down = q.y + 0.4 * q.size; expect(x0, at).toBeGreaterThanOrEqual(0); expect(q.end, at).toBeLessThanOrEqual(w); expect(up, at).toBeGreaterThanOrEqual(0); expect(down, at).toBeLessThanOrEqual(h); expect(q.size, at).toBeGreaterThan(9.5);
          if (card && up > 60) expect(up, at).toBeGreaterThanOrEqual(hud.card.standing(w, h).foot - 1);
          for (const b of [...menu, ...buttons]) { const e = b.getBoundingClientRect(); expect(q.end > e.left && x0 < e.right && down > e.top && up < e.bottom, `${at}: "${q.t}" on a button at ${e.left},${e.top}`).toBe(false); }
        }
      }
    } finally { vi.unstubAllGlobals(); }
    expect(drawn).toBeGreaterThan(15); console.log(`the smallest phones: ${drawn} of ${6 * lines.length} drawn, the court's name said in ${named} of 6`);
  });
  it('its text is measured once, not on every frame: again only when the line, the screen or the scale changes', () => {
    const { show, rigged } = rig(); show(court(12)); const first = rigged.measured; expect(first).toBeGreaterThan(0); for (let i = 0; i < 60; i++) show(court(12), view(), 1 / 60); expect(rigged.measured).toBe(first);
    show(court(11), view(), 1 / 60); const second = rigged.measured; expect(second).toBeGreaterThan(first); for (let i = 0; i < 60; i++) show(court(11), view(), 1 / 60); expect(rigged.measured).toBe(second);
    show(court(11), view(), 1 / 60, {}, 900, 600); expect(rigged.measured).toBeGreaterThan(second);
  });
  it('a court with a name: said on every screen, clear of the buttons, in letters no smaller than the same line has without it (on the row under his health)', () => {
    const el = (left: number, top: number, q = 48) => ({ getBoundingClientRect: () => ({ left, top, width: q, height: q, right: left + q, bottom: top + q }) }), named = (left: number, name: string) => keepers({ total: 12, fallen: 12 - left, living: [], says: { kind: 'all', left, court: name } });
    const screens: [number, number, ReturnType<typeof el>[] | null, ReturnType<typeof el>[]][] = [[1280, 720, null, []], [1920, 1080, null, []], [844, 390, [el(650, 148), el(704, 186)], [el(580, 4), el(630, 4)]], [740, 360, [el(546, 118), el(600, 156)], [el(476, 4), el(526, 4)]], [568, 320, [el(385, 137), el(440, 137)], [el(304, 4), el(354, 4)]], [390, 844, [el(196, 639), el(250, 639)], [el(283, 90), el(333, 90)]], [360, 640, [el(170, 440), el(225, 440)], [el(253, 90), el(303, 90)]]];
    try {
      for (const [w, h, buttons, menu] of screens) for (const [left, name] of [[2, 'the garden'], [12, 'the drill yard']] as const) {
        vi.stubGlobal('document', { querySelectorAll: (q: string) => (q.includes('pause') ? menu : buttons ?? []), createElement: () => ({ getContext: () => null }) });
        const o = (buttons ? { touchControls: true } : {}) as Partial<HudView>, at = `${w}x${h}, ${name}`, plain = rig().show(court(left), view(), 0.3, o, w, h).rows, rows = rig().show(named(left, name), view(), 0.3, o, w, h).rows;
        expect(rows.map(q => q.t).join(' '), at).toBe(`Defeat all enemies to open the gate: ${left} left in ${name}`); expect(rows.length, at).toBeLessThanOrEqual(3);
        if (w > 1000) { expect(rows, at).toHaveLength(1); expect(rows[0].y, at).toBeLessThan(70); expect(rows[0].size, at).toBeGreaterThan(0.83 * plain[0].size); } else if (h > w) expect(rows.length, at).toBeGreaterThan(1);
        if (rows[0].y > 60) for (const q of rows) expect(q.size, at).toBeGreaterThanOrEqual(plain[0].size - 0.01);
        for (const q of rows) {
          const x0 = q.x - 38 * q.size / 23, up = q.y - q.size, down = q.y + 0.4 * q.size; expect(x0, at).toBeGreaterThanOrEqual(0); expect(q.end, at).toBeLessThanOrEqual(w); expect(q.size, at).toBeGreaterThan(12);
          for (const b of [...menu, ...(buttons ?? [])]) { const c = b.getBoundingClientRect(); expect(q.end > c.left && x0 < c.right && down > c.top && up < c.bottom, `${at} on a button at ${c.left},${c.top}`).toBe(false); }
        }
      }
    } finally { vi.unstubAllGlobals(); }
  });
  it('a power won right before a shut gate (Sol): the line stands clear of its card on every screen, and is back in its place as the card goes', () => {
    const el = (left: number, top: number, s = 48) => ({ getBoundingClientRect: () => ({ left, top, width: s, height: s, right: left + s, bottom: top + s }) }); let shared = 0;
    const screens: [number, number, ReturnType<typeof el>[] | null, ReturnType<typeof el>[]][] = [[1280, 720, null, []], [1920, 1080, null, []], [844, 390, [el(650, 148), el(704, 186)], [el(580, 4), el(630, 4)]], [740, 360, [el(546, 118), el(600, 156)], [el(476, 4), el(526, 4)]], [568, 320, [el(385, 137), el(440, 137)], [el(304, 4), el(354, 4)]], [390, 844, [el(196, 639), el(250, 639)], [el(283, 90), el(333, 90)]], [360, 640, [el(170, 440), el(225, 440)], [el(253, 90), el(303, 90)]]];
    try {
      for (const [w, h, buttons, menu] of screens) for (const k of [court(12), boss('the Dragon Empress'), keepers({ total: 3 })]) {
        vi.stubGlobal('document', { querySelectorAll: (q: string) => (q.includes('pause') ? menu : buttons ?? []), createElement: () => ({ getContext: () => null }) });
        const o = (buttons ? { touchControls: true } : {}) as Partial<HudView>, { show, hud } = rig(), card = (hud as unknown as { card: { force(id: string): void; close(): void; standing(w: number, h: number): { there: number; foot: number } } }).card, at = `${w}x${h}`;
        const alone = show(k, view(), 0.3, o, w, h).rows.map(q => q.y); card.force('phase'); let rows = show(k, view(), 0.6, o, w, h).rows; const { there, foot } = card.standing(w, h), top = w < h ? Math.max(190, h * 0.2) : Math.max(70, h * 0.14); expect(there, at).toBe(1);
        for (const q of rows) {
          const up = q.y - q.size, down = q.y + 0.4 * q.size; expect(up >= foot - 1 || down <= top + 1, `${at} "${q.t}" ${up.toFixed(0)}..${down.toFixed(0)} on the card ${top.toFixed(0)}..${foot.toFixed(0)}`).toBe(true); expect(down, at).toBeLessThan(h);
          const x0 = q.x - 38 * q.size / 23; for (const b of [...menu, ...(buttons ?? [])]) { const c = b.getBoundingClientRect(); expect(q.end > c.left && x0 < c.right && down > c.top && up < c.bottom, `${at} on a button`).toBe(false); }
        }
        if (Math.abs(rows[0].y - alone[0]) > 1) shared++; card.close(); show(k, view(), 0.5, o, w, h); show(k, view(), 0.5, o, w, h); rows = show(k, view(), 0.5, o, w, h).rows; expect(rows.map(q => q.y), at).toEqual(alone);
      }
    } finally { vi.unstubAllGlobals(); }
    expect(shared).toBeGreaterThan(5); // (it did have to move: on the phones)
  });
  it('without the field, or with null, nothing at all is drawn', () => {
    const { show } = rig(); for (const k of [undefined, null]) { const r = show(k); expect(r.line).toBeUndefined(); expect(r.marks).toHaveLength(0); }
  });
  it('gone from the view, the marks go at once and the line fades; a new run starts clean', () => {
    const { show, bus } = rig(), e = view(), k = keepers({ living: [{ id: 5, pos: e.at(8, 0) }] }); show(k, e); const after = show(null, e, 0.05); expect(after.marks).toHaveLength(0); expect(after.line).toBeDefined(); expect(show(null, e, 0.3).line).toBeUndefined();
    show(k, e); bus.emit('runStart', undefined as never); expect(show(null, e, 0).line).toBeUndefined();
  });
  it('from any side, each has one mark: over his head if he is in view, else at the edge, pointing the true way to him', () => {
    const { show } = rig(); let over = 0, edge = 0, seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let n = 0; n < 400; n++) {
      const e = view(rnd() * 6.283, -0.7 + rnd() * 0.9), ahead = (rnd() - 0.5) * 80, side = (rnd() - 0.5) * 80; if (Math.hypot(ahead, side) < 3) continue;
      const pos = e.at(ahead, side, 1.8 + (rnd() - 0.5) * 8), p = e.project(pos), { marks } = show(keepers({ total: 1, living: [{ id: 5, pos }] }), e); expect(marks).toHaveLength(1); const [m] = marks;
      expect(m.x).toBeGreaterThanOrEqual(0); expect(m.x).toBeLessThanOrEqual(W); expect(m.y).toBeGreaterThanOrEqual(0); expect(m.y).toBeLessThanOrEqual(H);
      if (p.visible && p.x >= 0 && p.x <= W && p.y >= 0 && p.y <= H) { over++; expect(m.x).toBeCloseTo(Math.min(W - 18, Math.max(18, p.x)), 3); if (p.x > 18 && p.x < W - 18) expect(m.angle).toBeCloseTo(Math.PI / 2, 5); expect(m.r).toBeCloseTo(13, 5); if (p.y > 80) expect(m.y).toBeLessThan(p.y - 20); }
      else { edge++; expect(m.r).toBeCloseTo(9, 5); expect(apart(m.angle, Math.atan2(-ahead, side))).toBeLessThan(0.02); expect(Math.min(m.x, W - m.x, H - m.y), 'at the edge').toBeLessThanOrEqual(ahead > 0 ? 640 : 113); // (112 px: in the rounded corners)
        if (ahead > 0) expect(Math.min(m.x, W - m.x, m.y)).toBeLessThan(165); expect(m.x < 190 && m.y < 128, 'off his health and powers').toBe(false); expect(m.x > W - 200 && m.y < 78, 'off the clock').toBe(false); }
    }
    expect(over).toBeGreaterThan(40); expect(edge).toBeGreaterThan(150);
  });
  it('three keepers in line show three seals that do not cover each other, over their heads and at the edge', () => {
    const { show } = rig(), e = view(); for (const [from, r] of [[8, 13], [-12, 9]] as const) for (const side of [0, 0.15]) {
      const { marks } = show(keepers({ living: [0, 1, 2].map(i => ({ id: i + 5, pos: e.at(from + Math.sign(from) * i * 0.6, side * i) })) }), e); expect(marks).toHaveLength(3);
      for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) expect(Math.hypot(marks[i].x - marks[j].x, marks[i].y - marks[j].y)).toBeGreaterThan(2 * r + 6);
      for (const m of marks) expect(m.x > 0 && m.x < W && m.y > 0 && m.y < H).toBe(true);
    }
  });
  it('four keepers in line, all round him: four whole seals on the screen, none over another', () => {
    const { show } = rig(); for (let a = 0; a < 6.28; a += 0.02) {
      const e = view(0.4), { marks } = show(keepers({ total: 4, living: [0, 1, 2, 3].map(i => ({ id: i + 5, pos: e.at(-Math.sin(a) * 60 - i, Math.cos(a) * 60) })) }), e); expect(marks).toHaveLength(4);
      for (const m of marks) expect(m.x > m.r && m.x < W - m.r && m.y > m.r && m.y < H - m.r, `on the screen at ${a.toFixed(2)}`).toBe(true);
      for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) expect(Math.hypot(marks[i].x - marks[j].x, marks[i].y - marks[j].y), `apart at ${a.toFixed(2)}`).toBeGreaterThan(marks[i].r + marks[j].r + 4);
    }
  });
  it('while the "!" shows over one who has just noticed him, his seal hangs above it, near and far, standing or sitting; then it settles back', () => {
    const { show, bus } = rig(); for (const ahead of [3, 8, 25, 60]) for (const height of [1.8, 1.55]) {
      const e = view(0.7, -0.15), feet = e.at(ahead, 0.5, 0), k = keepers({ total: 1, living: [{ id: 5, pos: v3(feet.x, feet.y + height, feet.z) }] }); const rest = show(k, e, 0.01).marks[0].y;
      bus.emit('awareness', { enemyId: 5, pos: feet, level: 'alert' });
      // (the VFX draws it 16 px above 1.96 m over his feet, up to 16 px high at scale 1.7)
      const top = e.project(v3(feet.x, feet.y + 1.96, feet.z)).y - 16 - 16 * 1.7;
      for (let t = 0; t < 1.3; t += 0.05) { const [m] = show(k, e, t ? 0.05 : 0).marks; if (m.y > 34) expect(m.y + 13 * 1.85, `${ahead} m, ${t.toFixed(2)} s`).toBeLessThan(top); }
      for (let i = 0; i < 8; i++) show(k, e, 0.05); expect(show(k, e, 0.01).marks[0].y).toBeCloseTo(rest, 3);
    }
  });
  it('on touch, no arrow lies on an action button, from any side; the line clears the menu buttons', () => {
    // (the action buttons and the menu buttons as they lie at this size: right of 1000 and below 330; beside the clock)
    const at = (left: number, top: number, wide: number, high: number) => ({ getBoundingClientRect: () => ({ left, top, width: wide, height: high, right: left + wide, bottom: top + high }) });
    vi.stubGlobal('document', { querySelectorAll: (q: string) => (q.includes('pause') ? [at(1010, 4, 48, 48), at(960, 4, 48, 48)] : [at(1000, 330, 60, 60), at(1180, 620, 60, 60)]) });
    try {
      const { show } = rig(); let near = 0; for (let a = 0; a < 6.28; a += 0.05) {
        const e = view(0.4), { marks } = show(keepers({ living: [0, 1, 2].map(i => ({ id: i + 5, pos: e.at(-Math.sin(a) * 60 - i, Math.cos(a) * 60) })) }), e, 0.3, { touchControls: true } as Partial<HudView>); expect(marks).toHaveLength(3);
        for (const m of marks) { if (m.r > 10) continue; expect(m.x + m.r > 1000 && m.y + m.r > 330, `at ${a.toFixed(2)}`).toBe(false); if (Math.abs(m.x - 976) < 1 || Math.abs(m.y - 306) < 1) near++; }
        for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) expect(Math.hypot(marks[i].x - marks[j].x, marks[i].y - marks[j].y), `apart at ${a.toFixed(2)}`).toBeGreaterThan(marks[i].r + marks[j].r + 4);
      }
      expect(near).toBeGreaterThan(20); // (it did have to stop short of them)
    } finally { vi.unstubAllGlobals(); }
  });
  it('the way to one behind the camera is down the screen, not mirrored', () => {
    const e = view(1.1); expect(apart(bearing(e.project, e.me, e.at(-30, 0)), Math.PI / 2)).toBeLessThan(0.01); expect(apart(bearing(e.project, e.me, e.at(-30, 30)), Math.PI / 4)).toBeLessThan(0.01); expect(apart(bearing(e.project, e.me, e.at(0, 20)), 0)).toBeLessThan(0.01);
  });
});

describe('the lieutenant takes only the sword now (`deflect.swordOnly`)', () => {
  const text = SWORD_HINT.join(' '), spark = (o: Partial<GameEvents['deflect']> = {}): GameEvents['deflect'] => ({ attackerId: 1, targetId: 9, pos: v3(), guard: true, kind: 'shuriken', swordOnly: true, ...o });
  const saves = () => { const kept = new Map<string, string>(); vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) }); };
  const says = (r: { words: string[] }) => r.words.join(' ').includes(SWORD_HINT[1]);
  /** The HUD once the garden's first entrance has been announced and is over. */
  const inGarden = (key: string) => { const r = rig(key); r.bus.emit('bossEntrance', { id: 'spring', keeperId: 9, camPos: v3(), lookAt: v3(), duration: 2 }); r.show(null); return r; };
  it('without an entrance keeps the frame clock, and the line through the death beat', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
    try {
      const { bus, show } = rig('no garden'); show(null); bus.emit('deflect', spark());
      expect(says(show(null, view(), .25))).toBe(true);
      now.mockReturnValue(9999); expect(says(show(null, view(), .001))).toBe(true);
      bus.emit('playerDied', { pos: v3() }); expect(says(show(null, view(), 0))).toBe(true);
    } finally { now.mockRestore(); }
  });
  it('says "her" of a sorceress, and "his" of everybody else', () => {
    const hers = { sorceresses: [{ id: 9 }] } as unknown as Partial<HudView>;
    for (const [id, line] of [[9, HER_SWORD_HINT[0]], [8, SWORD_HINT[0]]] as const) {
      const { bus, show } = rig(`whose ${id}`); show(null, view(), 0, hers); bus.emit('deflect', spark({ targetId: id }));
      expect(show(null, view(), .25, hers).words.join(' ')).toContain(line);
    }
  });
  it('in the garden expires on the wall clock even with zero or slowed steps', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
    try {
      const { bus, show } = inGarden('wall'); show(null); bus.emit('deflect', spark());
      now.mockReturnValue(1250); expect(says(show(null, view(), 0))).toBe(true);
      now.mockReturnValue(6350); expect(says(show(null, view(), .001))).toBe(false);
      expect(show(keepers()).line).toBeDefined();
      now.mockReturnValue(6600); expect(show(null, view(), 0).line).toBeUndefined();
    } finally { now.mockRestore(); }
  });
  it.each(['bossEntrance', 'playerDied', 'playerRespawn', 'runStart'] as const)('in the garden drops the hint immediately on %s', event => {
    const { bus, show } = inGarden(event); show(null); bus.emit('deflect', spark());
    expect(says(show(null))).toBe(true);
    bus.emit(event as keyof GameEvents, { pos: v3(), at: 0, id: 'spring' } as never);
    expect(says(show(null, view(), 0))).toBe(false);
  });
  it('in the garden does not redraw a stale gate or return warning during the death beat', () => {
    const { bus, show } = inGarden('fall'), gate = keepers(), away = { battleAway: { left: 3, of: 10 } };
    expect(show(gate, view(), .2, away).words).toContain(AWAY_LINE);
    bus.emit('playerDied', { pos: v3() });
    expect(show(gate, view(), 0, away).words).not.toContain(AWAY_LINE);
    expect(show(gate).line).toBeUndefined();
    bus.emit('playerRespawn', { pos: v3() }); expect(show(null).line).toBeUndefined();
  });
  it('says so in these very words, for some seconds, and goes; once in a save, and again in another', () => {
    expect(text).toBe('His guard turns your shurikens. Use your sword.'); saves(); const { show, bus } = rig('a'); expect(says(show(null))).toBe(false);
    bus.emit('deflect', spark()); let n = 0; for (let t = 0; t < HINT_TIME + 2; t += 0.1) { const r = show(null, view(), 0.1); if (says(r)) { n++; expect(r.words.join(' ')).toContain(text); } } expect(n * 0.1).toBeGreaterThan(HINT_TIME - 0.3); expect(n * 0.1).toBeLessThan(HINT_TIME + 0.5);
    bus.emit('deflect', spark()); expect(says(show(null))).toBe(false); const again = rig('a'); again.show(null); again.bus.emit('deflect', spark()); expect(says(again.show(null)), 'the same save, loaded again').toBe(false);
    const other = rig('b'); other.show(null); other.bus.emit('deflect', spark()); expect(says(other.show(null))).toBe(true); vi.unstubAllGlobals();
  });
  it('not for an ordinary guard, nor for somebody else\'s throw; and whoever falls before he could read it is told again', () => {
    saves(); const { show, bus } = rig('c'); show(null); bus.emit('deflect', spark({ swordOnly: undefined })); expect(says(show(null))).toBe(false); bus.emit('deflect', spark({ attackerId: 4 })); expect(says(show(null))).toBe(false);
    bus.emit('deflect', spark()); expect(says(show(null))).toBe(true); bus.emit('playerRespawn', { pos: v3() } as unknown as GameEvents['playerRespawn']); expect(says(show(null))).toBe(false); bus.emit('deflect', spark()); expect(says(show(null))).toBe(true); vi.unstubAllGlobals();
  });
  it('in the place of the gate\'s line, which then comes back; the seals over the keepers stay', () => {
    saves(); const { show, bus } = rig('d'), eye = view(), k = keepers({ living: [{ id: 9, pos: eye.at(8, 0) }] as Keepers['living'] }); expect(show(k, eye).line).toBeDefined(); bus.emit('deflect', spark());
    const r = show(k, eye); expect(says(r)).toBe(true); expect(r.line).toBeUndefined(); expect(r.marks).toHaveLength(1); for (let t = 0; t < HINT_TIME; t += 0.25) show(k, eye, 0.25); const after = show(k, eye); expect(says(after)).toBe(false); expect(after.line).toBe('Defeat the gatekeepers: 0 of 3'); vi.unstubAllGlobals();
  });
  it('whole on every screen, down to a phone 320 px wide, and large enough to read', () => {
    for (const [w, h] of [[1280, 720], [1920, 1080], [844, 390], [568, 320], [390, 844], [360, 640], [320, 568]]) { saves(); const { show, bus } = rig(`${w}x${h}`); show(null, view(), 0.3, {}, w, h); bus.emit('deflect', spark()); show(null, view(), 0.3, {}, w, h);
      const r = show(null, view(), 0.3, {}, w, h), rows = r.rows.filter(q => /guard|sword/.test(q.t)); expect(rows.length, `${w}x${h}`).toBeGreaterThan(0); for (const q of rows) { expect(q.x).toBeGreaterThan(0); expect(q.end).toBeLessThan(w); expect(q.y).toBeLessThan(h); expect(q.size, `${w}x${h}`).toBeGreaterThan(12); } vi.unstubAllGlobals(); }
  });
});
