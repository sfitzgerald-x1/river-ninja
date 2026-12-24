import type { HudView } from '../core/contract';
import { clamp } from '../core/math';
import { brushName } from './entranceBrush';

type Ctx = CanvasRenderingContext2D;
type Entrance = NonNullable<HudView['bossEntrance']>;
const paper = '#fff5de';
const unit = (v: number) => clamp(v, 0, 1);

type Title = NonNullable<Entrance['title']>;

// Local coordinates: name 0..700, underline at 274, warden's line at 340.
// Keep the leaping keeper's central corridor free, including on ultrawide screens.
function inscription(c: Ctx, width: number, height: number, title: Title, t: number) {
  const x = Math.round(width * (width < height ? 0.025 : 0.045));
  const scale = Math.min(width * (width < height ? 0.36 : 0.32) / 700, height / 995);
  // Leave the high edge of the Butcher's axe below the subtitle on landing.
  const y = Math.round(height * 0.045);
  const write = unit(t / 0.10), dry = unit((t - 0.73) / 0.13);
  c.save();
  c.translate(x, y);
  c.scale(scale, Math.min(scale, height / 1340));
  c.globalAlpha *= unit(write * 3) * unit((1 - dry) * 1.7);
  wash(c, write, dry, !!title.line, title.season === 4);

  // The wet edge leads the ink. As it dries the thin end breaks up first.
  if (write < 1 || dry > 0) {
    const edge = -56 + 850 * write - 850 * dry * dry;
    c.beginPath();
    c.moveTo(-56, -22);
    for (let row = 0; row < 50; row++) {
      c.lineTo(edge - row * 1.4 + 10 * Math.sin(row * 4.1), -22 + row * 8);
    }
    c.lineTo(-56, 370);
    c.clip();
  }
  brushName(c, title.name);
  c.fillStyle = '#fff8e9';
  if (title.line) {
    c.textAlign = 'left';
    c.textBaseline = 'alphabetic';
    c.font = 'italic 52px Georgia, serif';
    c.lineWidth = 4;
    c.strokeStyle = '#10111bc9';
    c.strokeText(title.line, 4, 340, 688);
    c.fillText(title.line, 4, 340, 688);
  }
  c.translate(0, 274);
  c.beginPath();
  c.moveTo(-8, 2);
  c.quadraticCurveTo(16, -8, 698, -9);
  c.quadraticCurveTo(186, -2, -4, 8);
  c.lineTo(9, 2);
  c.quadraticCurveTo(90, -3, 428, -2);
  c.fill();
  for (let i = 1; i <= 16; i++) {
    c.beginPath();
    c.arc((i * i * 7) % 154 - 10, 1 + 12 * Math.sin(32 * i), 0.5 + (i % 4) * 0.62, 0, 2 * Math.PI);
    c.fill();
  }
  if (title.season) ornaments(c, title.season, t);
  c.restore();
}

/** Overlapping washes keep the fine line legible across changes of ground,
 *  especially the bright star on the dark winter gate. */
function wash(c: Ctx, write: number, dry: number, line: boolean, winter: boolean) {
  c.save();
  c.globalAlpha *= 1 - dry * 0.44;
  c.scale(0.38 + 0.62 * unit(write * 1.25), 1);
  function pool(x: number, y: number, rx: number, ry: number, opacity: number) {
    c.save();
    c.translate(x, y);
    c.scale(rx, ry);
    const pigment = c.createRadialGradient(0, 0, 0, 0, 0, 1);
    pigment.addColorStop(0, '#11121b');
    pigment.addColorStop(0.54, '#10111cec');
    pigment.addColorStop(0.78, '#1515218a');
    pigment.addColorStop(1, '#18182200');
    c.globalAlpha *= opacity;
    c.fillStyle = pigment;
    c.fillRect(-1, -1, 2, 2);
    c.restore();
  }
  pool(112, 96, 646, 378, 0.94);
  pool(428, 134, 413, 288, 0.86);
  pool(584, 144, 223, 184, 0.72);
  if (line) {
    pool(225, 295, 543, 202, winter ? 1 : 0.85);
    pool(560, 312, 247, 115, winter ? 1 : 0.86);
  }
  // Uneven tide marks where the wash runs into the paper.
  for (let i = 0; i < 14; i++) {
    const a = i * 0.19 - 1.1;
    pool(94 + 641 * Math.cos(a), 158 + (line ? 284 : 198) * Math.sin(a),
      82 + 47 * Math.sin(6.7 * i), 86 + 24 * Math.cos(5 * i), 0.27);
  }
  c.restore();
}

// Each little mark drifts from the pen stroke on the entrance clock. Pausing,
// skipping or replaying the scene cannot leave particles behind in the HUD.
const flecks = [[-13, 9, 12], [-30, -31, 8], [556, 0, 14], [622, 5, 11], [677, -5, 8]];
function ornaments(c: Ctx, season: NonNullable<Title['season']>, t: number) {
  for (const [i, [x, y, size]] of flecks.entries()) {
    const phase = i * 4 + 5 * t;
    c.save();
    c.translate(x + 10 * Math.sin(phase), y + 8 * t + 4 * Math.sin(phase * 0.7));
    c.rotate(i * 1.9 + t * 1.6);
    c.scale(size, size);
    c.lineWidth = 0.1;
    c.beginPath();
    if (season === 4) {
      for (let arm = 0; arm < 6; arm++) {
        c.moveTo(0, 0); c.lineTo(1, 0);
        c.moveTo(0.8, -0.29); c.lineTo(0.48, 0); c.lineTo(0.8, 0.29);
        c.rotate(Math.PI / 3);
      }
      c.lineWidth = 0.41; c.strokeStyle = '#385278'; c.stroke();
      c.lineWidth = 0.23; c.strokeStyle = '#d6efff'; c.stroke();
    } else {
      if (season === 1) {
        c.moveTo(-1, 0);
        c.bezierCurveTo(-0.35, -0.9, 0.9, -0.73, 0.93, -0.16);
        c.lineTo(0.65, 0); c.lineTo(0.98, 0.04);
        c.bezierCurveTo(0.9, 0.68, -0.3, 0.76, -1, 0);
        c.fillStyle = '#fa9ead'; c.strokeStyle = '#ab455f';
      } else if (season === 2) {
        c.moveTo(-1, 0.3);
        c.quadraticCurveTo(-0.2, -0.58, 1.16, -0.3);
        c.quadraticCurveTo(0.17, 0.6, -1, 0.3);
        c.fillStyle = '#86c97c'; c.strokeStyle = '#2a714d';
      } else {
        for (let j = 0; j < 7; j++) {
          c.lineTo(1, 0); c.lineTo(0.37, 0.2); c.rotate(2 * Math.PI / 7);
        }
        c.closePath();
        c.fillStyle = '#e96932'; c.strokeStyle = '#98361c';
      }
      c.fill(); c.stroke();
    }
    c.restore();
  }
}

/** The inscription belongs to the shot, not to the repeat-view skip cue. */
export function entrance(c: Ctx, width: number, height: number, view: Entrance, touch: boolean) {
  const t = view.progress;
  const title = view.title;
  if (title?.name) {
    const from = title.from ?? 0, to = title.to ?? 1;
    if (t > from && t < to) {
      const local = (t - from) / (to - from);
      if (local < 0.86) inscription(c, width, height, title, local);
    }
  }
  if (!view.skippable || !(t > 0 && t < 0.96)) return;
  const fade = unit(t / 0.12) * unit((0.96 - t) / 0.18);
  const x = width * 0.056;
  c.save();
  c.globalAlpha *= fade * 0.85;
  c.textAlign = 'right';
  c.textBaseline = 'alphabetic';
  c.font = `${clamp(width * 0.015, 12, 16)}px Georgia,serif`;
  c.lineWidth = 3;
  c.strokeStyle = '#15141ac9';
  c.fillStyle = paper;
  const hint = view.skipHint ?? (touch ? 'Tap to skip' : 'Space to skip');
  c.strokeText(hint, width - x, height * 0.94);
  c.fillText(hint, width - x, height * 0.94);
  c.restore();
}
