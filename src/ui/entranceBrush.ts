// A hand-drawn alphabet. Each pen lift (|) starts another set of x,y,pressure samples
// in 100-unit capitals. The first number is the advance before letter spacing.
const alphabet: Record<string, [number, string]> = {
  A: [72, '-2,103,1 12,79,11 29,32,13 36,0,5|31,1,17 39,20,21 49,64,17 61,90,21 71,100,2|0,75,11 25,67,10 64,58,3'],
  B: [62, '3,2,7 9,17,21 8,77,16 10,103,9|-5,14,4 25,2,12 51,5,13 54,23,14 37,42,13 7,57,6|7,54,8 38,46,14 55,57,18 51,79,16 26,94,10 4,98,6'],
  C: [68, '61,24,1 58,8,16 42,4,15 17,22,14 7,58,18 15,88,20 38,94,14 56,82,10 68,64,1'],
  D: [68, '2,3,10 9,16,21 8,66,16 12,97,8|-8,14,1 16,3,10 45,12,19 62,40,20 50,74,16 21,93,10 0,100,2'],
  E: [60, '5,4,10 9,20,19 7,81,17 10,96,10|-5,13,12 20,7,13 48,1,10 59,-1,1|4,56,11 30,49,11 49,45,2|0,95,16 18,92,16 49,86,10 64,84,1'],
  F: [59, '2,3,6 10,17,22 8,73,18 10,104,4|-6,13,12 17,8,14 64,-1,2|2,56,11 28,50,12 52,44,1'],
  G: [70, '61,19,1 51,4,16 31,9,13 12,34,14 8,75,21 23,96,13 54,81,11|25,65,5 47,57,14 61,53,12 59,75,18 64,102,4'],
  H: [68, '0,1,6 8,20,20 7,62,19 9,102,5|49,1,15 54,15,21 54,64,15 60,105,4|-3,60,7 22,51,14 68,39,3'],
  I: [25, '0,0,11 10,17,21 9,72,15 14,104,3'],
  J: [52, '8,7,2 39,2,12 57,-2,1|36,6,7 41,23,18 36,82,19 15,94,11 -3,79,1'],
  K: [66, '2,3,10 9,20,21 6,76,15 11,101,5|60,-1,10 39,22,16 4,60,6|24,41,4 37,68,20 66,101,2'],
  L: [57, '4,-3,10 10,16,20 6,70,18 12,96,12|-2,95,6 15,91,18 43,88,10 62,82,1'],
  M: [88, '-2,100,6 6,59,16 6,4,12|4,-1,7 15,17,19 30,65,16 39,87,5|35,86,6 46,50,10 62,15,12 70,0,5|67,2,16 69,37,19 71,76,17 83,103,2'],
  N: [73, '6,102,2 8,78,17 7,13,12|-2,-4,6 11,13,18 45,73,16 61,99,5|51,-4,6 60,17,15 59,81,11 61,101,2'],
  O: [71, '40,1,4 16,18,13 6,58,17 17,90,17 37,95,11 57,72,12 61,33,19 46,7,17 27,7,8 19,15,1'],
  P: [61, '1,1,7 9,17,20 8,75,16 12,104,2|-4,15,4 29,4,14 52,11,17 52,30,15 34,48,12 6,58,2'],
  Q: [76, '40,1,4 16,18,13 6,58,17 17,90,17 37,95,11 57,72,12 61,33,19 46,7,17 27,7,8 19,15,1|34,65,3 47,74,14 61,96,13 77,106,1'],
  R: [66, '3,3,9 9,21,20 8,71,17 12,104,5|-6,15,3 23,4,12 51,9,17 51,29,14 30,48,12 7,57,1|18,52,5 30,61,18 52,91,14 76,105,1'],
  S: [61, '53,23,1 55,9,15 40,3,13 17,13,10 9,28,14 23,43,18 47,58,19 52,74,17 34,93,12 10,96,12 -1,86,9 0,77,1'],
  T: [66, '-8,12,7 8,11,15 55,2,11 73,0,1|25,7,8 32,26,21 31,76,16 37,104,2'],
  U: [70, '0,-2,5 10,17,20 7,75,16 22,95,17 47,82,12 58,50,10|51,2,16 58,23,17 55,74,14 65,102,3'],
  V: [69, '-3,-2,7 6,20,21 19,79,17 27,103,4|28,95,8 46,54,11 62,17,15 64,-4,2'],
  W: [103, '-4,-1,9 5,19,21 13,74,15 22,101,5|20,95,7 34,52,11 45,19,8|41,17,10 51,40,17 59,79,16 69,98,5|66,100,6 79,64,11 94,14,17 92,-2,2'],
  X: [72, '-1,1,4 10,15,20 50,79,14 74,103,2|64,1,6 56,18,16 13,84,12 -5,104,2'],
  Y: [67, '-3,0,9 9,24,19 32,58,11|62,-4,8 56,17,16 31,57,12 31,81,19 36,102,3'],
  Z: [69, '-4,14,4 24,5,14 60,1,10|61,1,4 46,30,20 10,88,14 2,99,4|4,97,12 35,91,17 72,87,1'],
};

type Ctx = CanvasRenderingContext2D;

/** Keep “OF …” with the noun it introduces. A supplied line break always wins. */
export function nameRows(name: string): string[] {
  const words = name.trim().toUpperCase();
  const split = words.includes('\n') ? words.indexOf('\n') : words.indexOf(' OF ');
  const at = split >= 0 ? split : words.lastIndexOf(' ');
  return at > 0 ? [words.slice(0, at), words.slice(at + 1)] : [words];
}

// Draw the wet core between the two edges, then drag individual hairs a little
// farther out. A few dark strands run out of pigment towards the end of a stroke.
function stroke(c: Ctx, path: string) {
  const points = path.split(' ').map(p => p.split(',').map(Number));
  const edge = (i: number, offset: number) => {
    const [x, y, pressure] = points[i];
    const a = points[Math.max(0, i - 1)], b = points[Math.min(i + 1, points.length - 1)];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const d = pressure * offset / Math.hypot(dx, dy);
    return { x: x - dy * d, y: y + dx * d };
  };
  const last = points.length - 1;
  function strand(offset: number, first: number, end: number) {
    const step = first < end ? 1 : -1;
    const start = edge(first, offset);
    c.lineTo(start.x, start.y);
    for (let i = first + step; i !== end; i += step) {
      const a = edge(i, offset), b = edge(i + step, offset);
      c.quadraticCurveTo(a.x, a.y, (a.x + b.x) / 2, (a.y + b.y) / 2);
    }
    const tip = edge(end, offset);
    c.lineTo(tip.x, tip.y);
  }
  c.beginPath();
  strand(0.76, 0, last);
  strand(-0.76, last, 0);
  c.fill();
  c.strokeStyle = '#fff8e9c9';
  c.lineWidth = 1.65;
  for (const offset of [-1.02, -0.88, 0.86, 0.97]) {
    c.beginPath(); strand(offset, 0, last); c.stroke();
  }
  c.strokeStyle = '#24181b68';
  c.lineWidth = 1;
  for (const offset of [-0.59, -0.33, 0.51]) {
    c.beginPath(); strand(offset, Math.floor(last / 2), last); c.stroke();
  }
}

function row(c: Ctx, text: string, x: number, y: number, width: number, height: number) {
  const letters = [...text];
  const advance = (ch: string) => ch === ' ' ? 66 : alphabet[ch][0] + 20;
  const total = letters.reduce((sum, ch) => sum + advance(ch), 0);
  c.save();
  c.translate(x, y);
  c.scale(Math.min(width / total, height / 85), height / 100);
  for (const [i, ch] of letters.entries()) {
    if (ch !== ' ') {
      c.save();
      const initial = !i || letters[i - 1] === ' ';
      c.translate(21, (initial ? -8 : 1) + 2.8 * Math.sin(i * 2));
      c.transform(1, 0, -0.21 + 0.05 * Math.sin(i), initial ? 1.08 : 0.96, 0, 0);
      for (const path of alphabet[ch][1].split('|')) stroke(c, path);
      c.restore();
    }
    c.translate(advance(ch), 0);
  }
  c.restore();
}

// Keep only the current inscription. Replaying a frame is one blit, not a
// rebuild of all the strokes; the live reveal clip and flecks stay in the HUD.
let last: { name: string; image: HTMLCanvasElement } | undefined;
export function brushName(c: Ctx, name: string) {
  if (last?.name !== name) {
    const image = document.createElement('canvas');
    image.width = 1440; image.height = 544;
    const pen = image.getContext('2d')!;
    pen.scale(2, 2);
    pen.translate(12, 47);
    pen.rotate(-0.06);
    pen.fillStyle = '#fff8e9';
    const rows = nameRows(name);
    if (rows.some(text => /[^A-Z ]/.test(text))) {
      pen.font = 'bold italic 112px serif';
      pen.fillText(name, 0, 154, 670);
    } else if (rows.length === 2) {
      row(pen, rows[0], 0, 0, 585, 74);
      row(pen, rows[1], 20, 99, 655, 112);
    } else {
      row(pen, rows[0], 0, 41, 670, 157);
    }
    last = { name, image };
  }
  c.drawImage(last.image, -12, 0, 720, 272);
}
