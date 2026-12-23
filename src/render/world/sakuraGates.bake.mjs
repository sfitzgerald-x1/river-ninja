// Rebuild from the repository root: node src/render/world/sakuraGates.bake.mjs
// Stone, timber and torn pennant painted offline, including the transparent hem.
import { chromium } from 'playwright';
import { writeFile } from 'node:fs/promises';
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  const art = await page.evaluate(() => {
    let seed = 3342;
    function rand() {
      let t = (seed = (seed + 0x6d2b79f5) >>> 0);
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    const R = (a, b) => a + (b - a) * rand(),
      pick = (a) => a[Math.floor(rand() * a.length)];
    const cn = document.createElement('canvas');
    cn.width = cn.height = 2048;
    const c = cn.getContext('2d');
    const dot = (x, y, w, h, a, col) => {
      c.fillStyle = col;
      c.beginPath();
      c.ellipse(x, y, w, h, a, 0, 7);
      c.fill();
    };
    function poly(col, ...pts) {
      c.beginPath();
      pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
      c.closePath();
      c.fillStyle = col;
      c.fill();
    }
    c.fillStyle = '#fff';
    c.fillRect(0, 0, 2048, 2048);
    for (let i = 0; i < 12; i++) {
      const wood = i > 8;
      c.save();
      c.translate((i % 3) * 512, Math.floor(i / 3) * 512);
      c.beginPath();
      c.rect(0, 0, 512, 512);
      c.clip();
      const g = c.createLinearGradient(0, 0, 0, 512);
      g.addColorStop(0, wood ? '#eab17e' : '#fffbeb');
      g.addColorStop(0.15, wood ? '#cf9464' : '#e5e2d8');
      g.addColorStop(0.86, wood ? '#b87d50' : '#c7c8c4');
      g.addColorStop(1, wood ? '#6e4b3d' : '#808580');
      c.fillStyle = g;
      c.fillRect(0, 0, 512, 512);
      for (let j = 0; j < 2700; j++) {
        const x = R(-50, 552),
          y = R(-42, 572),
          h = R(0.4, 5) * R(1, wood ? 1 : 5),
          w = R(6, 90),
          a = wood ? R(-0.025, 0.025) : R(-0.5, 0.36);
        c.globalAlpha = R(0.01, 0.073);
        dot(x, y, w, h, a, pick(['#fff8d4', '#212129', '#434951', '#fffbea']));
      }
      c.globalAlpha = 1;
      if (!wood) {
        for (let j = 0; j < 5; j++) {
          let x = R(0, 512),
            y = R(-200, 0);
          for (let k = 0; k < 10; k++) {
            dot(x, y, R(4, 22), R(50, 194), 0, '#19192709');
            x += R(-8, 8);
            y += R(3, 43);
          }
        }
        for (let j = 0; j < 4; j++) {
          let x = R(0, 512),
            y = j % 2 ? 512 : 0;
          for (let k = 0; k < 9; k++) {
            const u = x + R(-25, 34),
              v = y + (j % 2 ? -1 : 1) * R(2, 42);
            poly('#25232999', [x, y], [x + R(1, 7), y], [u, v], [u - 1, v]);
            x = u;
            y = v;
          }
        }
        if (i % 3 === 1 || i === 6 || i === 8)
          for (let j = 0; j < 32; j++) {
            const x = R(0, 512),
              y = R(0, 92) + (j % 6 === 2 ? 370 : 0);
            for (let k = 0; k < 58; k++)
              dot(
                x + R(-50, 50),
                y + R(-38, 38),
                R(2, 23),
                R(2, 18),
                R(-0.2, 0.2),
                pick(['#38463232', '#88964e45', '#42543054', '#adc4672b']),
              );
          }
      } else
        for (let j = 0; j < 77; j++) {
          let y = R(5, 505),
            x = R(-130, 500);
          poly('#43282357', [x, y], [x + R(40, 170), y + R(1, 6)], [x + R(80, 510), y + R(-4, 4)]);
        }
      for (let j = 0; j < 2700; j++) dot(R(0, 512), R(0, 512), R(0.6, 3.4), R(0.4, 3), 0, j % 2 ? '#fff4cf3c' : '#09141e39');
      c.restore();
    }
    // Bandit pennant: double hatchets cut through a broken sun. Hand-painted bone mask, torn fly.
    c.save();
    c.translate(1536, 0);
    c.clearRect(0, 0, 512, 1560);
    const hem = [
      [15, 12],
      [496, 12],
      [495, 923],
      [462, 888],
      [471, 1046],
      [423, 991],
      [406, 1231],
      [379, 1101],
      [344, 1387],
      [318, 1305],
      [312, 1185],
      [260, 1470],
      [244, 1410],
      [210, 1170],
      [191, 1340],
      [157, 1255],
      [125, 1025],
      [118, 1087],
      [94, 1278],
      [35, 1035],
      [47, 914],
      [17, 847],
    ];
    poly('#342429', ...hem);
    c.clip();
    c.fillStyle = '#ae4123';
    c.fillRect(31, 60, 449, 1450);
    c.fillStyle = '#832921';
    c.fillRect(50, 69, 410, 1450);
    c.fillStyle = '#efad5a';
    for (let x of [40, 466]) c.fillRect(x, 40, 6, 1500);
    c.fillStyle = '#302026';
    c.fillRect(55, 196, 403, 605);
    dot(257, 468, 221, 231, 0, '#aa3721');
    dot(257, 468, 194, 211, 0, '#372326');
    const bone = '#f7cf89';
    for (const sign of [-1, 1]) {
      c.save();
      c.translate(256, 580);
      c.scale(sign, 1);
      c.rotate(0.68);
      c.fillStyle = bone;
      c.fillRect(-11, -303, 22, 530);
      poly(bone, [5, -311], [88, -292], [130, -328], [134, -226], [116, -188], [68, -235], [2, -244]);
      c.restore();
    }
    dot(256, 469, 135, 139, 0, bone);
    poly(bone, [134, 487], [378, 487], [390, 536], [338, 552], [320, 630], [191, 630], [180, 556], [128, 544]);
    for (const sign of [-1, 1]) {
      c.save();
      c.translate(256, 492);
      c.scale(sign, 1);
      poly('#241c23', [18, -12], [110, -57], [95, 16], [48, 32], [25, 20]);
      c.restore();
    }
    poly('#281e22', [256, 520], [229, 565], [283, 565]);
    for (let i = -2; i < 3; i++) poly('#332326', [256 + i * 23, 644], [256 + i * 23 - 7, 577], [264 + i * 23, 644]);
    for (let i = 0; i < 3200; i++) {
      const x = R(0, 512),
        y = R(5, 1460);
      dot(x, y, R(0.4, 4), R(2, 18), 0.04, pick(['#130d1638', '#fff0bb22', '#24151134']));
    }
    for (let i = 0; i < 500; i++) {
      const x = R(0, 512);
      dot(x, R(120, 1450), R(1, 11), R(10, 205), 0.015, '#2016260c');
    }
    c.restore();
    // Spare texture memory on mobile; the art uses normalized coordinates.
    const out = document.createElement('canvas');
    out.width = out.height = 1024;
    out.getContext('2d').drawImage(cn, 0, 0, 1024, 1024);
    return out.toDataURL('image/webp', 0.91);
  });
  if (!art.startsWith('data:image/webp;base64,')) throw Error('WebP encoder unavailable');
  await writeFile('src/render/world/sakuraGates.webp', Buffer.from(art.split(',')[1], 'base64'));
} finally {
  await browser.close();
}
