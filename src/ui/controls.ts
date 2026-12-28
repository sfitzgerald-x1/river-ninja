import { ABILITY_ORDER, type AbilityView, type HudView } from '../core/contract';
import { clamp, smoothstep } from '../core/math';
import { PALETTE as P } from '../core/palette';
import { crescent, streak } from './still';
import type { ControlCue, CueQueue } from './cues';
import { earnedFrom, powers } from './run';
import { drawSecrets, secretsBand } from './secrets';

type Ctx = CanvasRenderingContext2D;
type Label = readonly [key: string, verb: string];
const labels: Record<ControlCue, Label> = {
  look: ['Click', 'Look around'], releaseMouse: ['Esc', 'Menu · frees the mouse'],
  move: ['W A S D', 'Move'], jump: ['Space', 'Jump'], doubleJump: ['Space', 'Jump again'],
  sprint: ['Shift', 'Dodge · hold to sprint'], dodge: ['Shift', 'Tap to dodge'], sneak: ['C', 'Toggle sneak'],
  slide: ['C', 'Slide while running'], climb: ['Space', 'Jump onto the wall to climb'],
  wallRun: ['Shift', 'Hold to sprint along the wall'], wallJump: ['Space', 'Kick up and away'],
  ledge: ['S + Space', 'Jump away'], mantle: ['Space', 'Pull up'], waterRun: ['Shift', 'Hold to sprint across water'],
  swim: ['W A S D', 'Swim'], attack: ['Left click', 'Strike'], charge: ['Left click', 'Hold to charge'],
  heavy: ['Right click', 'Heavy'], launcher: ['Left, Left, Right', 'Launcher'],
  throw: ['E', 'Throw shuriken (auto-aims)'], lockOn: ['Q', 'Lock on'], switchTarget: ['Q', 'Aim at another foe to switch'],
  assassinate: ['Left click', 'Assassinate'], plunge: ['Left click', 'Plunge attack'], dropAttack: ['Left click', 'Dive strike'],
  backstab: ['Left click', 'Backstab'], cutArrow: ['Left click', 'Cut it down'],
  sprintAttack: ['Shift + Left click', 'Rush slash'], slideAttack: ['C + Left click', 'Leg sweep'],
  finish: ['Left click', 'Finish'], fireCharge: ['Hold R', 'Charge Dragon’s Breath'],
  ...powers,
};
function lesson(id: ControlCue, v: HudView): Label {
  if (id === 'climb' && v.player && !v.player.grounded) return ['W', 'Hold toward the wall'];
  if (id === 'wallJump' && v.player?.anim === 'climb') return ['S + Space', 'Jump away'];
  if (id === 'charge' && v.charge) return [labels.charge[0], 'Release to spin'];
  return labels[id];
}
const serif = '"Iowan Old Style", Georgia, serif';
const face = `bold 17px ${serif}`;
export const keyWidth = (text: string) => Math.max(32, text.length * 9.6 + 17);

/** A slightly skewed, open-corner ink key with one dry lower edge. */
export function keycap(c: Ctx, key: string) {
  const w = keyWidth(key);
  c.save(); c.lineJoin = 'round'; c.lineWidth = 3.5; c.strokeStyle = P.paper; c.fillStyle = P.ink;
  c.beginPath(); c.moveTo(2, -13); c.lineTo(w - 2, -14); c.lineTo(w, -10); c.lineTo(w - 1, 12);
  c.lineTo(0, 13); c.lineTo(-1, 9); c.closePath(); c.stroke(); c.fill();
  c.font = face; c.fillStyle = P.eyeWhite; c.textAlign = 'center'; c.fillText(key, w / 2, 5.5, w - 6);
  c.translate(-2, 15); streak(c, w + 6, 2.6, P.ink, 238); c.restore();
}

function caption(c: Ctx, [key, verb]: Label, x: number, y: number, scale: number, opacity: number) {
  if (opacity <= 0) return;
  c.save(); c.translate(x, y + (1 - opacity) * 6); c.scale(scale, scale); c.globalAlpha = opacity;
  c.font = `italic bold 24px ${serif}`;
  const w = keyWidth(key), len = Math.min(292, c.measureText(verb)?.width ?? 160);
  c.translate(-(w + len + 12) / 2, 0);
  c.save(); c.translate(-24, 6); c.globalAlpha *= 0.83; streak(c, len + w + 88, 33, P.paper, 902); c.restore();
  keycap(c, key); c.translate(w + 12, 0);
  c.lineJoin = 'round'; c.strokeStyle = P.paper; c.lineWidth = 4; c.textAlign = 'left';
  c.strokeText(verb, 0, 7, len); c.fillStyle = P.ink; c.fillText(verb, 0, 7, len);
  c.translate(-6, 13); streak(c, (len + 22) * opacity, 3.6, P.scarfRed, 127); c.restore();
}

function mouseHint(c: Ctx, width: number, height: number, scale: number, q: CueQueue) {
  if (q.locked === undefined) return;
  const small = q.locked && q.lockAge > 4;
  const fade = small ? smoothstep(4, 4.3, q.lockAge) : 1 - (q.locked ? smoothstep(3.7, 4, q.lockAge) : 0);
  c.save(); c.translate(width - (small ? 53 : 128) * scale, height - 33 * scale);
  c.scale(scale, scale); c.globalAlpha = fade;
  if (small) {
    c.translate(-31, 0); c.scale(0.78, 0.78);
    c.lineWidth = 7; c.strokeStyle = P.paper; c.beginPath(); c.arc(10, -4, 6, Math.PI, 2 * Math.PI); c.stroke();
    c.strokeStyle = P.ink; c.lineWidth = 3; c.stroke();
    c.fillStyle = P.paper; c.fillRect(-2, -6, 24, 19); c.fillStyle = P.ink; c.fillRect(0, -4, 20, 15);
    c.fillStyle = P.paper; c.fillRect(9, 0, 2, 7); c.translate(27, 0); keycap(c, 'Esc');
  } else caption(c, q.locked ? labels.releaseMouse : labels.look, 0, 0, 0.85, fade);
  c.restore();
}

export function drawCues(c: Ctx, w: number, h: number, q: CueQueue, v: HudView) {
  const scale = Math.min(clamp(h / 720, 0.82, 1.28), w / 438);
  const lift = v.boss ? 123 : w / scale < 880 ? 83 : 55;
  const backstab = v.affordances?.includes('backstab');
  const intro = !backstab && !v.boss && !v.prompt && !q.current && q.locked === false && q.lockAge < 2.4;
  if (intro) {
    const alpha = smoothstep(0, 0.2, q.lockAge) * (1 - smoothstep(2.1, 2.4, q.lockAge));
    caption(c, labels.look, w / 2, h - lift * scale, scale, alpha);
    caption(c, ['Tab', 'Controls'], w - 108 * scale, h - 33 * scale, 0.8 * scale, alpha);
    return;
  }
  const narrowBoss = v.boss && w / scale < 1040;
  const y = h - lift * scale - (narrowBoss ? 46 : 0);
  // The opportunity stays actionable even after the matching lesson retires.
  // Finish is combat's own cue alone: a prompt string that says Finish, or an enemy's finishable flag, never shows it.
  const finish = !!v.affordances?.includes('finish');
  const verb = v.prompt?.replace(/^\[?(?:(?:Left\s+)?Click|E|F(?:\s*\/\s*Click)?)\b\]?\s*[—:\-]?\s*/i, '');
  // A drop can also offer a generic plunge. Only the live backstab cue changes Attack.
  if (backstab) {
    caption(c, labels.backstab, w / 2, y, scale * 0.91, 1);
  } else if (v.prompt && verb !== undefined && !/^(finish|backstab)\b/i.test(verb)) {
    const action: Label = [labels.assassinate[0], verb];
    caption(c, action, w / 2, y, scale * 0.91, 1);
  } else if (finish) {
    // Combat's own prompt (its 'finish' cue, never the enemy's view flag): shown every time, like Assassinate.
    caption(c, labels.finish, w / 2, y, scale * 0.91, 1);
  } else if (q.current) caption(c, lesson(q.current, v), w / 2, y, scale, q.alpha);
  mouseHint(c, w, narrowBoss ? h - 89 : h, scale, q);
}

// One ink key per desktop binding. The short blue phrase shares its baseline.
type Binding = readonly [key: string, action: string, detail: string];
const movement: Binding[] = [
  ['W A S D', 'Move', 'Climb or swim'], ['Space', 'Jump', 'Press again in air'],
  ['Shift', 'Dodge', 'Hold to sprint across water or along walls'],
  ['Ctrl / C', 'Sneak', 'Hold Ctrl or toggle C · slide at speed'],
];
const combat: Binding[] = [
  ['Left click', 'Strike', 'Hold and release to spin'], ['Right click', 'Heavy strike', 'Pierce armour and guard'],
  ['E', 'Throw a shuriken', 'Auto-aim'], ['Q / Middle', 'Lock or release', 'Aim at another foe and press again'],
];
const camera: Binding[] = [
  ['Mouse', 'Click to capture', 'Move to look · wheel to zoom'],
  ['V', 'Drink at the open wellspring', 'Hold V'], ['Tab / P', 'Pause or resume', 'Esc also frees the mouse'],
];
const powerDetails = {
  berserk: 'Invincible · double attack speed for 5 s', fire: 'Blast foes back · hold to charge',
  phase: 'Move to phase jump · stand still to vanish',
};
const desktopPowers: Binding[] = ABILITY_ORDER.map(id => [...powers[id], powerDetails[id]]);
/** A touch screen's buttons name themselves, so its sheet lists no movement: only the powers, in ABILITY_ORDER like
 *  the end of the list above, so locked hints align on either input. */
const touchPowers: Label[] = [
  ['Tap seal', 'Berserk · invincible for 5 s'], ['Tap seal', 'Dragon’s Breath · blast foes back'],
  ['Tap seal', 'Phase · move: phase jump · still: vanish'],
];
/** Open ground never strikes. The Attack button names the contextual move when one is ready. */
const touchTips: Label[] = [
  ['Open ground', 'Drag to turn the camera'], ['Tap Attack', 'Quick strike · chain on a gold glint'],
  ['Hold Attack', 'Release for a heavy strike'], ['Full ring', 'Release to spin'],
  ['When shown', 'Tap Silent kill, Plunge or Finish'], ['Star', 'Throw a shuriken · auto-aims'],
];
/** Under the powers on either sheet: what a boss gives is news, not a control. */
const BOSS_NOTE = 'Beat a mini-boss to win his power and full hearts';
const lockedRows = ABILITY_ORDER.map(id => `${powers[id][1]} · ${earnedFrom[id]}`);


/** A small padlock in ink beside a power not yet won. */
function lock(c: Ctx) {
  c.save(); c.strokeStyle = P.enemyRedDark; c.fillStyle = P.enemyRedDark; c.lineWidth = 2.2; c.lineCap = 'round';
  c.beginPath(); c.arc(0, -4, 4.6, Math.PI, 0); c.stroke();
  c.fillRect(-6.5, -4, 13, 10);
  c.fillStyle = P.paper; c.fillRect(-1, -1, 2, 4);
  c.restore();
}
/** Nonnegative indices address the powers in ABILITY_ORDER. */
function lockedPower(abilities: readonly AbilityView[] | undefined, index: number): boolean {
  if (index < 0 || !abilities) return false;
  for (const a of abilities) if (a.id === ABILITY_ORDER[index]) return !a.unlocked;
  return false;
}
/** With `abilities`, rows of powers not yet won are greyed, padlocked, and say how to earn them. */
function column(c: Ctx, title: string, rows: Label[], x: number, y: number, span: number, abilities?: readonly AbilityView[]) {
  c.save(); c.translate(x, y); c.textAlign = 'left';
  c.font = `italic bold 27px ${serif}`; c.fillStyle = P.enemyRedDark; c.fillText(title, 0, 0);
  c.translate(-10, 10); streak(c, 392, 3.4, P.ink, 188); c.translate(10, 24);
  const spacing = span / rows.length;
  for (let i = 0; i < rows.length; i++) {
    const power = i - (rows.length - ABILITY_ORDER.length);
    const shut = lockedPower(abilities, power), [key, verb] = rows[i];
    c.save(); if (shut) c.globalAlpha *= 0.38;
    c.save(); c.scale(Math.min(0.83, 121 / keyWidth(key)), 0.83); keycap(c, key); c.restore();
    c.restore();
    c.font = shut ? `italic 16px ${serif}` : `18px ${serif}`; c.fillStyle = shut ? P.washDeep : P.ink;
    if (shut) { c.save(); c.translate(146, 0); lock(c); c.restore(); }
    c.fillText(shut ? lockedRows[power] : verb, shut ? 160 : 137, 6, shut ? 270 : 293); c.translate(0, spacing);
  }
  c.restore();
}
function note(c: Ctx, text: string, x: number, y: number) {
  c.save(); c.font = `italic 16px ${serif}`; c.fillStyle = P.washDeep; c.textAlign = 'left'; c.fillText(text, x, y, 402); c.restore();
}

const COLUMN = 535;
function heading(c: Ctx, name: string, x: number, y: number, width = COLUMN) {
  c.save(); c.translate(x, y); c.font = `italic bold 26px ${serif}`; c.fillStyle = P.enemyRedDark;
  c.fillText(name, 0, 0); c.translate(0, 9); streak(c, width, 3, P.ink, 188); c.restore();
}
function bindings(c: Ctx, name: string, rows: Binding[], x: number, y: number, abilities?: readonly AbilityView[]) {
  const skills = rows === desktopPowers;
  heading(c, name, x, y);
  if (skills) note(c, 'Defeat a mini-boss for a power and full hearts.', x + 109, y - 2);
  rows.forEach(([key, action, detail], i) => {
    const shut = skills && lockedPower(abilities, i), baseline = y + 38 + 36 * i;
    c.save(); c.translate(x, baseline); c.scale(.89, .89);
    if (shut) c.globalAlpha *= .38;
    keycap(c, key); c.restore();
    if (shut) {
      c.save(); c.translate(x + 60, baseline); lock(c); c.restore();
      c.font = `italic 18px ${serif}`; c.fillStyle = P.washDeep;
      c.fillText(lockedRows[i], x + 79, baseline + 6, COLUMN - 79);
      return;
    }
    const start = skills ? 58 : 126;
    c.font = `bold 18px ${serif}`; c.fillStyle = P.ink;
    c.fillText(action, x + start, baseline + 6);
    const next = skills ? 215 : start + (c.measureText(action)?.width ?? 140) + 10;
    c.font = `16.5px ${serif}`; c.fillStyle = P.washDeep;
    c.fillText(detail, x + next, baseline + 6, COLUMN - next);
  });
}
function desktopSheet(c: Ctx, width: number, tall: boolean, title: number, second: number, abilities?: readonly AbilityView[]) {
  c.save(); c.textAlign = 'left';
  // Only the reference narrows in small windows. Keep the title, buttons and secrets anchored.
  c.scale(Math.min(1, width / (tall ? 580 : 1180)), 1);
  const left = tall ? -COLUMN / 2 : -566, right = tall ? left : 29;
  bindings(c, 'Movement', movement, left, title);
  bindings(c, 'Powers', desktopPowers, left, title + 199, abilities);
  bindings(c, 'Combat', combat, right, second);
  bindings(c, 'Camera & actions', camera, right, second + 199);
  const x = tall ? left : -351, y = second + 361, w = tall ? COLUMN : 702;
  heading(c, 'Techniques', x, y, w);
  c.font = `bold 18px ${serif}`; c.fillStyle = P.ink;
  c.fillText('Launcher', x, y + 40); c.fillText('Chaining', x, y + 71);
  c.font = `17px ${serif}`; c.fillStyle = P.washDeep;
  c.fillText('Left, left, right · launch a light foe into the air.', x + 116, y + 40, w - 116);
  c.fillText('Strike again on the gold glint. Time a swing to cut arrows or bolts.', x + 116, y + 71, w - 116);
  c.restore();
}

// The touch sheet under its title: New run, the powers, the combat tips, the secrets. Sheet units, from the lists' top.
const POWERS = 206; // a heading, three rows 50 apart, and the line about bosses
const TIP_STEP = 47, TIPS = 20 + 34 + TIP_STEP * (touchTips.length - 1) + 14; // a heading and its rows
const SECTION = 48; // between the powers and the tips where one follows the other
const CLEAR = 22; // CSS px kept clear between New run and the list beside it
const RESUME_FOOT = 54, APART = 32; // the touch layer's resume button ends 54 px down (touch.css); New run keeps 32 px off it
/** The touch sheet's lists. With no movement rows they are few, so they get a scale of their own (`k`), as large as
 *  the room allows, and start below the title's ink circle; the title, and so the room beside it, keep the sheet's
 *  scale. Upright: New run first, under the title's row where it is seen at once, then the lists in one column.
 *  On its side: the powers on the left with New run under them, the tips on the right. The secrets' band (`band`
 *  units, 0 without one) follows the lists, across the page. Whatever the screen, everything is on it: the lists shrink
 *  before anything leaves the page. CSS px, except `k`. */
function touchLists(w: number, h: number, tall: boolean, scale: number, top: number, footer: number, band: number) {
  // .rn-newrun in style.css: its type is clamp(15px, min(1.5625vw, 2.083333vh), 30px), its height 2.6 of that, 44 at least
  const pill = Math.max(44, 2.6 * clamp(Math.min(w / 64, h / 48), 15, 30));
  // The bottom corners hold Sound and Controls. On narrow screens the resume cue sits above both.
  const from = Math.max(h / 2 + scale * (top + 76), 60) + 8;
  const to = Math.min(h / 2 + scale * (footer - 52), h - (w < 550 || tall ? 86 : 60));
  if (tall) {
    const pillTop = Math.max(from, RESUME_FOOT + APART), under = pillTop + pill + CLEAR;
    const room = to - under, lists = POWERS + SECTION + TIPS, units = lists + (band ? 28 + band : 0);
    const k = Math.max(0.2, Math.min(w / 480, 1.55, room / units));
    const y = under + Math.max(0, room - k * units) * 0.15; // room to spare: the lists stay near New run, most of it at the foot
    return { k, y, x: -211, tipsX: -211, tipsY: y + k * (POWERS + SECTION + 20), secretsY: y + k * (lists + 28),
      newRunX: w / 2, newRunY: pillTop + pill / 2 };
  }
  const room = to - from, extra = CLEAR + pill; // New run's strip under the powers
  const k = Math.max(0.2, Math.min(w / 960, 1.55, room / (TIPS + band), (room - extra) / (POWERS + band)));
  const columns = Math.max(k * TIPS, k * POWERS + extra);
  const y = from + Math.max(0, room - columns - k * band) * 0.4; // room to spare: a little above the middle
  return { k, y, x: -445, tipsX: 18, tipsY: y + k * 22, secretsY: y + columns,
    newRunX: w / 2 + k * (-445 + 201), newRunY: y + k * POWERS + CLEAR + pill / 2 };
}

/** The pause sheet's geometry, shared with the New run pill (game/main.ts). Sheet units from the screen centre, except
 *  `centerY`, `newRunX` and `newRunY` in CSS px: the sheet's centre, and the pill's. With keys the pill sits midway
 *  between the last key and the footer (wide) or second title (tall); if the pill plus a row of clearance either side
 *  can't fit there, the sheet shrinks to leave it a strip along the bottom. Secrets, if any, open a band of their own
 *  at `secretsY`, between the last key and the pill: one line (`inline`) on short landscape screens. On touch the
 *  lists are laid out by touchLists, and the band follows them. */
export function pauseLayout(w: number, h: number, touch: boolean, secrets?: HudView['secrets']) {
  const tall = w / h < 0.97, inline = !tall && h < 540, band = secretsBand(secrets, inline);
  if (touch) {
    const scale = Math.min(w / (tall ? 480 : 960), h / (tall ? 1270 : 750), 1.55), top = tall ? -575 : -317, footer = 20 - top;
    const lists = touchLists(w, h, tall, scale, top, footer, band);
    return { tall, scale, top, title: top + 65, second: top + 65, footer, span: 0, centerY: h / 2, noteY: 0,
      newRunX: lists.newRunX, newRunY: lists.newRunY, secretsY: 0, band, inline };
  }
  // Before a band of secrets the line about bosses takes a row of its own under the first list.
  const more = band && band + 27;
  const fit = (height: number) => Math.min(w / (tall ? 480 : 960), height / ((tall ? 1270 : 750) + more), 1.55);
  const top = (tall ? -575 : -317) - more / 2, title = top + 65, second = tall ? top + 649 + more : title, footer = 20 - top;
  const size = fit(h), span = tall ? 430 : 440; // the height of a column's rows
  // Preserve the original reserved area for the reference, independently of the number of keys.
  const clearance = span / 17;
  const end = title + 34 + span - clearance, noteY = end + 33;
  const secretsY = band ? noteY + 8 : end + 14, above = secretsY + band;
  const below = tall ? second - 21 : footer - 15;
  // The pill's smallest height in CSS px (.rn-newrun in style.css); where its type grows, the gap has room to spare.
  const pill = 39;
  const squeezed = size * (below - above - 2 * clearance) < pill + 2; // 2px for rounding
  const strip = squeezed ? Math.min(60, h / 2) : 0; // at most half, so the scale stays positive
  const scale = fit(h - strip), centerY = (h - strip) / 2;
  // (In one column, with no band, that line lies in the pill's gap: the pill is centred in what is left under it.)
  const newRunY = squeezed ? h - strip / 2 : centerY + scale * ((tall && !band ? noteY + 5 : above) + below) / 2;
  return { tall, scale, top, title, second, footer, span, centerY, noteY, newRunX: w / 2, newRunY, secretsY, band, inline };
}
export function pauseSheet(c: Ctx, w: number, h: number, reset: boolean, abilities?: readonly AbilityView[], touch = false,
  secrets?: HudView['secrets']) {
  c.save(); c.globalAlpha = 0.94; c.fillStyle = P.paper; c.fillRect(0, 0, w, h);
  const { tall, scale, top, title, second, footer, centerY, band, secretsY, inline } = pauseLayout(w, h, touch, secrets);
  c.translate(w / 2, centerY); c.scale(scale, scale);
  c.save(); c.translate(0, top); c.globalAlpha = 0.18; crescent(c, 59, -1, 6.2, 20, P.scarfRed, 18); c.restore();
  c.globalAlpha = 1; c.fillStyle = P.ink; c.textAlign = 'center'; c.font = `italic bold 56px ${serif}`;
  c.fillText('Paused', 0, top + 16);
  if (touch) {
    const lists = touchLists(w, h, tall, scale, top, footer, band);
    c.save(); c.scale(1 / scale, 1 / scale); c.translate(0, -centerY); // CSS px from the page's top, x from its middle
    c.save(); c.translate(0, lists.y); c.scale(lists.k, lists.k);
    column(c, 'Powers', touchPowers, lists.x, 22, 150, abilities);
    note(c, BOSS_NOTE, lists.x, 200);
    c.restore();
    c.save(); c.translate(0, lists.tipsY); c.scale(lists.k, lists.k);
    column(c, 'Combat tips', touchTips, lists.tipsX, 0, TIP_STEP * touchTips.length);
    c.restore();
    c.translate(0, lists.secretsY); c.scale(lists.k, lists.k);
    drawSecrets(c, secrets, 0, inline);
    c.restore();
  } else {
    desktopSheet(c, w / scale, tall, title, second, abilities);
    drawSecrets(c, secrets, secretsY, inline);
  }
  c.translate(0, footer); c.font = `italic bold 19px ${serif}`;
  if (touch) {
    const cueY = w < 550 || tall ? Math.min(0, (h / 2 - 64) / scale - footer) : 0;
    c.fillStyle = P.ink; c.fillText('Tap the play button at top right to resume', 0, cueY, 424);
  } else {
    // Each pair is centred and fits the 480-unit portrait sheet.
    c.fillStyle = P.enemyRedDark;
    c.fillText(reset ? 'The hints will show again' : 'Z  ·  Show the control hints again', -78, 0, reset ? 215 : 300);
    c.fillStyle = P.ink; c.fillText('Esc  ·  Resume', reset ? 120 : 163, 0, 130);
  }
  c.restore();
}
