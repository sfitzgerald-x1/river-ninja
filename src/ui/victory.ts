import type { RunView } from '../core/contract';
import { PALETTE as P } from '../core/palette';
import { summit } from './crest';
import { crescent, streak } from './still';
import { clearTime, clock, deathsLabel, shortDate } from './runFormat';

const serif = '"Iowan Old Style", Georgia, serif',
  pen = '"Kaiti SC", Baskerville, Georgia, serif';

/** One score column, plus a shared baseline for the two HTML actions. */
export function victoryLayout(w: number, h: number, run: RunView, touch: boolean) {
  // Only unusually shallow windows need fewer rows to keep the hero legible.
  const limit = Math.min(5, Math.max(0, Math.floor((h - (touch ? 244 : 269)) / 14)));
  const rows = Math.min(limit, run.leaderboard?.length ?? 0);
  const extra = !!(run.leaderboard && run.result && (run.rank == null || run.rank > rows));
  const n = rows + Number(extra),
    short = h < 500;
  const button = touch ? 48 : 50,
    keys = touch ? 0 : 23;
  const available = h - button - keys - (short ? 16 : 50);
  const scale = Math.min(1.48, w / 375, available / (short ? 450 : 565 + n * 27));
  const pitch = Math.max(14, (short ? 24 : 27) * scale);
  const header = n ? Math.max(36, 70 * scale) : 0;
  const table = header + pitch * n + (extra ? pitch * 0.34 : 0);
  const gap = Math.max(7, scale * (short ? 14 : 34));
  const hero = Math.min(403 * scale, available - table - gap);
  const top = (h - hero - table - gap - button - keys) / 2;
  const controls = top + hero + table + gap;
  return { rows, extra, n, pitch, header, top, hero, controls, button, short, scale };
}

export const VICTORY_IN = 1.78;
const progress = (age: number, start: number, end: number) => {
  const t = Math.max(0, Math.min(1, (age - start) / (end - start)));
  return t * t * (3 - 2 * t);
};
export const actionOpacity = (age: number) => progress(age, 1.46, VICTORY_IN);

export function victory(
  c: CanvasRenderingContext2D,
  w: number,
  h: number,
  run: RunView,
  best: number,
  touch: boolean,
  age = Infinity,
) {
  const score = run.result ?? run,
    deaths = score.deaths ?? run.deaths ?? 0;
  const { rows, extra, n, pitch, header, top, hero, scale } = victoryLayout(w, h, run, touch);
  const width = Math.min(w - 30, Math.max(355, scale * 490));
  c.save();
  c.fillStyle = P.paper;
  c.globalAlpha = 0.89;
  c.fillRect(0, 0, w, h);
  const veil = c.createLinearGradient(0, 0, w, 0);
  for (const pos of [0, 0.38, 0.62, 1]) veil.addColorStop(pos, pos === 0 || pos === 1 ? P.paper + '00' : P.paper + 'd9');
  c.globalAlpha = 1;
  c.fillStyle = veil;
  c.fillRect(0, 0, w, h);
  c.translate(w / 2, 0);
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  // A few clusters of petals on the margins; no animated noise in the score column.
  for (let i = 0; i < 28; i++) {
    const x = (i % 2 ? 1 : -1) * w * (0.22 + (0.29 * ((i * 47) % 29)) / 29),
      y = (h * ((i * 37) % 31)) / 31;
    if (Math.abs(x) < width / 2 + 16 && y > top + hero * 0.42) continue;
    c.save();
    const fall = 1 - progress(age, 0, VICTORY_IN);
    c.translate(x + fall * 8 * Math.sin(i), y - fall * (20 + i));
    c.rotate(i * 2.4 - fall);
    const r = 3 + (4 * (i % 5)) / 4;
    c.globalAlpha = 0.12 + (0.16 * (i % 4)) / 3;
    c.fillStyle = P.scarfRed;
    c.beginPath();
    c.moveTo(0, r);
    c.quadraticCurveTo(-r, -0.4 * r, -0.26 * r, -r);
    c.lineTo(0, -0.65 * r);
    c.lineTo(0.25 * r, -r);
    c.quadraticCurveTo(0.9 * r, 0, 0, r);
    c.fill();
    c.restore();
  }
  const line = (x: number, y: number, len: number, weight: number, colour: string, alpha = 1) => {
    c.save();
    c.globalAlpha *= alpha;
    c.translate(x, y);
    streak(c, len, weight, colour, 730);
    c.restore();
  };
  const text = (
    s: string,
    x: number,
    y: number,
    size: number,
    style = 'bold',
    colour: string = P.ink,
    max = width,
    face = serif,
  ) => {
    c.fillStyle = colour;
    c.font = `${style} ${size}px ${face}`;
    c.fillText(s, x, y, max);
  };
  const at = (p: number) => top + hero * p;
  c.save();
  c.translate(0, at(0.177));
  c.scale(hero * 0.0021, hero * 0.0021);
  // Replace the sun with the complete crest behind a moving edge. The disc is never painted twice.
  const gate = progress(age, 0.33, 0.84),
    edge = -205 + 410 * gate;
  if (gate < 1) {
    c.save();
    c.beginPath();
    c.rect(edge, -115, 410, 230);
    c.clip();
    const sun = progress(age, 0, 0.46);
    c.rotate(-0.24);
    c.beginPath();
    c.rect(-100, -110, 200 * sun, 220);
    c.clip();
    c.rotate(0.24);
    c.globalAlpha = 0.87;
    c.fillStyle = P.scarfRed;
    c.beginPath();
    c.arc(0, -8, 61, 0, 7);
    c.fill();
    crescent(c, 77, -2.8, 5.72, 12, P.scarfRed, 302);
    c.restore();
  }
  if (gate > 0) {
    if (gate < 1) {
      c.beginPath();
      c.rect(-205, -115, edge + 205, 230);
      c.clip();
    }
    summit(c, 0, 0, 1, true);
  }
  c.restore();
  c.save();
  c.beginPath();
  c.rect(-hero * 0.36, top, 0.72 * hero * progress(age, 0.58, 1.07), hero);
  c.clip();
  text('Victory', 0, at(0.447), hero * 0.187, 'italic bold', P.ink, width, pen);
  line(-hero * 0.29, at(0.556), hero * 0.58, hero * 0.008, P.scarfRed);
  c.restore();
  c.globalAlpha = progress(age, 0.92, 1.28);
  text(clock(score.time, true), 0, at(0.66), hero * 0.126);
  const stats =
    `${score.kills} ${score.kills === 1 ? 'kill' : 'kills'}   ·   ${score.bosses}/4 bosses${w > 510 ? ' defeated' : ''}` +
    (best >= 3 ? `   ·   best streak ${best}` : '');
  text(stats, 0, at(0.787), Math.max(12, hero * 0.048));
  const note = deaths ? deathsLabel(deaths) : 'No deaths';
  const size = Math.max(12, hero * 0.053);
  text(note, 0, at(0.888), size, 'italic bold', P.enemyRedDark, width, pen);
  for (const side of [-1, 1]) line((side < 0 ? -4.35 : 3) * size, at(0.888), 1.35 * size, 2, P.scarfRed);
  c.globalAlpha = progress(age, 1.14, 1.45);
  if (n && run.leaderboard) {
    const y = at(1),
      col = [-0.443, -0.144, 0.062, 0.226, 0.412].map((k) => k * width);
    const title = Math.max(15, header * 0.355);
    text('Your clears', 0, y + header * 0.215, title, 'italic bold', P.ink, width, pen);
    for (const s of [-1, 1]) line((s < 0 ? -0.48 : 0.21) * width, y + header * 0.215, width * 0.27, 1.5, P.ink, 0.35);
    ['#', 'Time', 'Kills', 'Deaths', 'Date'].forEach((v, k) =>
      text(v, col[k], y + header * 0.705, Math.max(11, pitch * 0.55), 'italic', '#58514b'),
    );
    line(-width / 2, y + header * 0.965, width, 1.5, P.ink, 0.7);
    for (let i = 0; i < n; i++) {
      c.globalAlpha = progress(age, 1.24 + i * 0.048, 1.54 + i * 0.048);
      const below = extra && i === rows,
        mine = below || run.rank === i + 1;
      const entry = below ? run.result! : run.leaderboard[i];
      const mid = y + header + pitch * (i + 0.53 + (below ? 0.34 : 0));
      if (below) line(-width * 0.48, mid - 0.66 * pitch, width * 0.96, 1.25, P.ink, 0.35);
      if (mine) {
        line(-width * 0.51, mid, width * 1.02, pitch * 0.85, P.scarfRed, 0.2);
        line(-width * 0.495, mid, width * 0.97, pitch * 0.52, P.scarfRed, 0.085);
      }
      const cells = [
        below ? String(run.rank ?? 'this run') : String(i + 1),
        clearTime(entry.time),
        String(entry.kills),
        String(entry.deaths ?? 0),
        shortDate(entry.at),
      ];
      cells.forEach((v, k) =>
        text(
          v,
          col[k],
          mid,
          Math.max(11, pitch * 0.675),
          mine ? 'bold' : 'normal',
          mine ? P.enemyRedDark : P.ink,
          width * [0.125, 0.202, 0.14, 0.15, 0.17][k],
        ),
      );
      if (mine && run.rank === 1) {
        const tag = Math.max(11, pitch * 0.54);
        text('New best', -width * 0.338, mid, tag, 'bold italic', P.enemyRedDark, width * 0.14, pen);
      }
    }
  }
  c.restore();
  return actionOpacity(age);
}
