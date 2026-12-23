import type { HudView } from '../core/contract';
import { PALETTE as P } from '../core/palette';
import { streak } from '../render/vfx/brush';

type Ctx = CanvasRenderingContext2D;
type Secrets = HudView['secrets'];
type Kind = NonNullable<Secrets>[number]['kind'];
const serif = '"Iowan Old Style", Georgia, serif';
/** `em`: room for the label, in font sizes. */
const kinds: Record<Kind, { label: string; em: number; color: string; path(c: Ctx, r: number): void }> = {
  wellspring: { label: 'Wellsprings', em: 5.4, color: P.washDeep, path: drop },
  shuriken: { label: 'Hidden shurikens', em: 8.1, color: P.enemyRed, path: star },
};

const shown = (secrets: Secrets) => secrets?.filter(s => s.total > 0) ?? [];

/** Height of the section in sheet units: a heading and a row per kind, or one line when `inline`. 0 = no section. */
export function secretsBand(secrets: Secrets, inline: boolean) {
  const rows = shown(secrets).length;
  return rows && (inline ? 60 : 50 + 29 * rows);
}

function drop(c: Ctx, r: number) {
  c.moveTo(0, -1.3 * r); c.bezierCurveTo(0.35 * r, -0.6 * r, 0.9 * r, -0.2 * r, 0.9 * r, 0.3 * r);
  c.bezierCurveTo(0.9 * r, 1.4 * r, -0.9 * r, 1.4 * r, -0.9 * r, 0.3 * r);
  c.bezierCurveTo(-0.9 * r, -0.2 * r, -0.35 * r, -0.6 * r, 0, -1.3 * r);
}
/** A four-pointed throwing star. */
function star(c: Ctx, r: number) {
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4, d = r * (i % 2 ? 0.46 : 1.25);
    c.lineTo(Math.sin(a) * d, -Math.cos(a) * d);
  }
}

/** The section, centred on x = 0 with its band starting at `y`. Filled marks are found, hollow ones still missing. */
export function drawSecrets(c: Ctx, secrets: Secrets, y: number, inline: boolean) {
  const rows = shown(secrets);
  if (!rows.length) return;
  const size = inline ? 27 : 22, gap = size * 0.55, between = 48;
  const counts = rows.map(s => `${s.found} / ${s.total}`);
  const countW = Math.max(...counts.map(s => s.length)) * 0.48 * size;
  // Stacked rows share the widest label, so counts and marks align; inline groups each take their own.
  const ems = rows.map(s => kinds[s.kind].em), labels = ems.map(em => (inline ? em : Math.max(...ems)) * size);
  const fixed = labels.map(w => w + countW + 2 * gap), totals = rows.map(s => s.total);
  const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
  const text = inline ? sum(fixed) + between * (rows.length - 1) : fixed[0];
  const marks = inline ? sum(totals) : Math.max(...totals);
  const pitch = Math.min(size * 1.1, ((inline ? 890 : 424) - text) / marks), r = pitch * 0.38;

  c.save(); c.translate(0, y); c.lineJoin = 'round';
  if (!inline) {
    c.font = `italic bold 27px ${serif}`; c.fillStyle = P.enemyRedDark; c.textAlign = 'center';
    c.fillText('Secrets found', 0, 36);
    c.save(); c.translate(-90, 44); streak(c, 180, 2.4, P.ink, 188); c.restore();
  }
  c.translate(-(text + pitch * marks) / 2, inline ? 42 : 69); // the first baseline
  rows.forEach((s, i) => {
    const { label, color, path } = kinds[s.kind];
    c.font = `${size}px ${serif}`; c.fillStyle = P.ink;
    c.textAlign = 'left'; c.fillText(label, 0, 0, labels[i]);
    c.textAlign = 'right'; c.fillText(counts[i], labels[i] + gap + countW, 0, countW);
    c.save(); c.translate(fixed[i] + pitch / 2, -size * 0.32);
    c.strokeStyle = P.ink; c.lineWidth = r * 0.22;
    for (let k = 0; k < s.total; k++) {
      c.beginPath(); path(c, r); c.closePath();
      if (k < s.found) { c.fillStyle = color; c.fill(); }
      c.stroke(); c.translate(pitch, 0);
    }
    c.restore();
    if (inline) c.translate(fixed[i] + pitch * s.total + between, 0); else c.translate(0, 29);
  });
  c.restore();
}
