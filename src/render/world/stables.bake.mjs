// Rebuild from the repository root: node src/render/world/stables.bake.mjs
// Own ink marks only. Bake offline rather than issuing tens of thousands of
// canvas operations during level load. Geometry UVs are in stables.ts.
import { chromium } from 'playwright';
import { writeFile } from 'node:fs/promises';
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  const url = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 2048;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(2000, 2000, 48, 48);
    function swatch(x, y, w, h, fn) {
      ctx.save();
      ctx.translate(x, y);
      ctx.beginPath();
      ctx.rect(0, 0, w, h);
      ctx.clip();
      fn(ctx, w, h);
      ctx.restore();
    }
    const pi = Math.PI,
      tau = 2 * pi;
    let seed = 4;
    const r = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) | 0) >>> 0) / 4294967296;
    function circle(c, x, y, rad, fill) {
      c.fillStyle = fill;
      c.beginPath();
      c.arc(x, y, rad, 0, tau);
      c.fill();
    }
    function jag(c, col, pts) {
      c.fillStyle = col;
      c.beginPath();
      pts.forEach((p) => c.lineTo(p[0], p[1]));
      c.closePath();
      c.fill();
    }
    function line(c, color, w, pts) {
      c.beginPath();
      c.lineWidth = w;
      c.strokeStyle = color;
      pts.forEach((p) => c.lineTo(...p));
      c.stroke();
    }
    function crest(c, x, y, s, col) {
      c.save();
      c.translate(x, y);
      c.scale(s, s);
      c.fillStyle = col;
      for (let j = 0; j < 16; j++) {
        c.rotate(tau / 16);
        c.beginPath();
        c.ellipse(0, 0.56, 0.174, 0.44, 0, 0, tau);
        c.fill();
      }
      circle(c, 0, 0, 0.22, col);
      c.restore();
    }
    function tooth(c, w, h, n = 38000) {
      for (let j = 0; j < n; j++) {
        c.fillStyle = r() > 0.45 ? '#ffffdd14' : '#100d1a1c';
        c.fillRect(r() * w, r() * h, 1 + r() * 4, 1 + r() * 3);
      }
    }
    const colours = ['#594236', '#433327', '#846046', '#b49867', '#c1a074', '#be8940', '#9b6339'];

    swatch(1550, 2, 232, 418, (c, w, h) => {
      const g = c.createLinearGradient(0, 0, w, 0);
      for (const [t, col] of [
        [0, '#521f19'],
        [0.18, '#92381e'],
        [0.37, '#782419'],
        [0.7, '#ad4427'],
        [0.87, '#812d20'],
        [1, '#61281c'],
      ])
        g.addColorStop(t, col);
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#d4a064';
      c.fillRect(0, 30, w, 5);
      c.fillRect(0, h - 36, w, 8);
      crest(c, w * 0.5, h * 0.41, w * 0.36, '#f8d489');
      for (let x = 0; x < w; x += 2) c.clearRect(x, h - 3 - r() * 10, 3, 16);
      tooth(c, w, h, 7000);
    });
    swatch(1550, 428, 482, 306, (c, w, h) => {
      c.fillStyle = '#956638';
      c.fillRect(0, 0, w, h);
      for (let i = 0; i < 3500; i++) {
        const x = r() * w,
          y = r() * h;
        line(c, ['#bc883e', '#e1b65e', '#976434', '#f8d782', '#78462b'][~~(r() * 5)], 0.6 + r() * 3.3, [
          [x, y],
          [x + r() * 62 - 23, y - 12 - r() * 76],
        ]);
      }
      for (let y of [h * 0.25, h * 0.76]) {
        line(c, '#6b4526', 14, [
          [0, y],
          [w * 0.5, y + 5],
          [w, y],
        ]);
        line(c, '#e5b873', 4, [
          [0, y - 2],
          [w * 0.5, y + 3],
          [w, y - 2],
        ]);
      }
      tooth(c, w, h, 9000);
    });
    swatch(1550, 746, 482, 384, (c, w, h) => {
      const g = c.createRadialGradient(0.5 * w, h * 0.79, 6, 0.5 * w, h * 0.72, w * 0.56);
      for (const [t, k] of [
        [0, '#fff7ac'],
        [0.29, '#ffad29'],
        [0.55, '#cd4514'],
        [0.82, '#541d15'],
        [1, '#171119'],
      ])
        g.addColorStop(t, k);
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
      for (let j = 0; j < 60; j++) {
        let x = w * (0.1 + r() * 0.8),
          y = h * (0.81 + r() * 0.12),
          k = (0.15 + r() * 0.85) * h * (0.87 - Math.abs(x / w - 0.5));
        jag(c, ['#fff1a9', '#ff6d15', '#ffae14', '#fffbc2'][~~(r() * 4)], [
          [x - 36, y],
          [x - 9, y - 0.48 * k],
          [x + 11, y - k],
          [x + 19, y - k * 0.5],
          [x + 46, y],
        ]);
      }
      for (let j = 0; j < 200; j++) {
        let x = r() * w;
        circle(c, x, h * (0.87 + r() * 0.19), 5 + r() * 23, ['#461b16', '#ff8427', '#e12810', '#ffc734'][~~(r() * 4)]);
      }
      tooth(c, w, h, 3500);
    });
    swatch(1550, 1140, 476, 512, (c, w, h) => {
      function stroke(col, th, pts) {
        c.beginPath();
        c.moveTo(...pts[0]);
        pts.slice(1).forEach((p) => c.bezierCurveTo(...p));
        c.strokeStyle = col;
        c.lineWidth = th;
        c.stroke();
      }
      for (let k = 0; k < 3; k++) {
        const x = 90 + k * 140;
        for (let i = 0; i < 3; i++) {
          let l = h * (0.77 - 0.18 * k) + i * 16;
          let path = [
            [x, 36],
            [x - 61, 76, x - 116, l - 2, x, l],
            [x + 74, l + 4, x + 54, 98, x, 36],
          ];
          stroke('#150f14', 23, path);
          stroke(k === 2 ? '#c89352' : '#8a4a2a', 12, path);
          stroke('#deb776', 3, path);
        }
        for (let q of [0, 1]) {
          c.beginPath();
          c.arc(x + q * 32 - 18, h * (0.84 - 0.18 * k), 26, 0, tau);
          c.strokeStyle = '#c39964';
          c.lineWidth = 7;
          c.stroke();
        }
        circle(c, x, 40, 16, '#130f13');
        circle(c, x, 39, 11, '#896239');
      }
    });
    swatch(0, 0, 1536, 1920, (c, w, h) => {
      // Let the gate road cross x=0. The old west margin ran through
      // the middle of the approach; a thresholded gradient cut it square.
      const px = w / 54;
      c.save();
      c.scale(px, 32);
      c.translate(6, -677);
      const road = [
        [0, 683],
        [3, 688],
        [8, 694],
        [15, 700],
        [20, 704],
        [23, 709],
        [26, 714],
        [26, 724],
        [26, 736],
      ];
      const tracks = [
        road,
        [
          [20, 704],
          [27, 706],
          [34, 709],
          [37, 716],
        ],
        [
          [13, 699],
          [9, 705],
          [5, 710],
        ],
        [
          [24, 707],
          [26, 714],
          [33, 716],
          [38, 714],
        ],
        [
          [22, 705],
          [27, 710],
          [37, 711],
          [37, 716],
        ],
        [
          [23, 709],
          [21, 716],
          [18, 719],
        ],
        [
          [27, 715],
          [33, 719],
          [37, 722],
          [39, 726],
        ],
      ];
      for (let i = 0; i < 1000; i++) {
        const x = 20 + r() * 16,
          z = 700 + r() * 22;
        if (Math.hypot((x - 28) / 9, (z - 711) / 12) > 0.99) continue;
        smear(x, z, 0.5 + r(), 0.26 + r(), ['#b6a792', '#d7cfc0', '#ada198', '#ccbaa5', '#b8a897'][~~(r() * 5)], r() * pi);
      }
      const edge = (p, k) => {
        let t = k * (p.length - 1),
          a = p[~~t],
          d = p[~~t + 1],
          u = t % 1;
        return [a[0] + u * (d[0] - a[0]), a[1] + u * (d[1] - a[1])];
      };
      function smear(x, z, rx, rz, k, a = 0) {
        c.beginPath();
        c.ellipse(x, z, rx, rz, a, 0, tau);
        c.fillStyle = k;
        c.fill();
      }
      const snow = ['#d6d2cb', '#c6c2b9', '#d2c9ba', '#e0d6c6', '#b7aaa0', '#c9c1af'];
      c.globalAlpha = 0.39;
      for (let k = 0; k < 3; k++)
        for (const [j, p] of tracks.entries())
          for (let i = 0; i < (j === 0 ? 1900 : 420); i++) {
            const [x, z] = edge(p, r()),
              s = (j === 0 ? 3.5 : 2.7) * (1 - k * 0.25),
              a = r() * tau,
              q = s * Math.pow(r(), 0.65);
            const col =
              k === 0
                ? snow[~~(r() * snow.length)]
                : k === 1
                  ? ['#a89a87', '#72604c', '#a89277', '#726152', '#7b6859'][~~(r() * 5)]
                  : ['#584738', '#705441', '#917458', '#635040', '#a18768'][~~(r() * 5)];
            smear(x + q * Math.cos(a), z + q * Math.sin(a), 0.23 + r() * 0.58, 0.1 + r() * 0.42, col, r() * 2.8);
          }
      c.globalAlpha = 0.46;
      for (let i = 0; i < 12500; i++) {
        const [x, z] = edge(tracks[r() < 0.48 ? 0 : 1 + ~~(r() * 6)], r()),
          a = r() * tau,
          q = Math.pow(r(), 0.7) * 3.75;
        let col = q > 1.64 && r() > 0.41 ? snow[~~(r() * 6)] : colours[~~(r() * 7)];
        smear(x + Math.cos(a) * q, z + Math.sin(a) * q, 0.02 + r() * 0.157, 0.019 + r() * 0.062, col, r() * pi);
      }
      c.globalAlpha = 0.62;
      // Hooves fan out from the paddock gate and bunch at the rail.
      for (let i = 0; i < 1400; i++) {
        const a = r() * tau, radius = r() ** .72, gate = i % 3 !== 0;
        const x = (gate ? 2 : -.4) + Math.cos(a) * radius * (gate ? 5.6 : 2.1);
        const z = (gate ? 708 : 710) + Math.sin(a) * radius * (gate ? 2.6 : 9.4) + .41 * Math.sin(x);
        smear(x, z, .07 + r() * .34, .046 + r() * .17, r() > .68 ? '#958672' : '#c1b5a5', r() * pi);
      }
      c.globalAlpha = 0.9;
      for (let side of [-1, 1])
        for (let j = 0; j < 3; j++)
          line(
            c,
            j ? '#ae977365' : '#4333268c',
            j ? 0.046 : 0.153,
            road.map(([x, z]) => [x + side * (0.85 + 0.054 * j) + 0.07 * r(), z]),
          );
      for (let i = 0; i < 2400; i++) {
        const [x, z] = edge(tracks[~~(r() * tracks.length)], r()),
          a = r() * tau,
          l = 0.16 + r() * 0.44;
        let u = x + (r() - 0.5) * 5.7,
          v = z + (r() - 0.5) * 5;
        line(c, ['#e4bf70', '#f3d88d', '#c68e4f', '#5c4528'][~~(4 * r())], 0.015 + r() * 0.029, [
          [u, v],
          [u + Math.cos(a) * l, v + Math.sin(a) * l],
        ]);
      }
      // A few broken strides; prints vanish where the traffic churns up straw.
      for (const [start, end, off] of [
        [0.17, 0.43, -1.27],
        [0.34, 0.59, 1.35],
        [0.53, 0.94, -0.9],
      ]) {
        let stride = 0;
        for (let t = start; t < end; t += 0.013 + r() * 0.011) {
          const [x, z] = edge(road, t),
            [xx, zz] = edge(road, t + 0.006);
          if (r() < 0.21) continue;
          c.save();
          c.translate(x + off + 0.41 * Math.sin(20 * t) + (stride++ % 2 ? 0.21 : -0.21) + 0.17 * (r() - 0.5), z);
          c.rotate(-Math.atan2(xx - x, zz - z) + 0.6 * (r() - 0.5));
          c.globalAlpha = (0.47 + r() * 0.4) * (1 - 0.74 * Math.exp(-(((z - 711) / 6) ** 2)));
          for (const [dy, col] of [
            [-0.025, '#d9bf95'],
            [0.015, '#342821'],
          ]) {
            c.beginPath();
            c.ellipse(0, dy, 0.122, 0.156, 0, -0.65, pi + 0.65);
            c.strokeStyle = col;
            c.lineWidth = 0.055;
            c.stroke();
          }
          c.restore();
        }
      }
      c.globalCompositeOperation = 'destination-out';
      c.globalAlpha = 1;
      // Punch overlapping snow pockets into the cart ruts. Erode the sides
      // first, leaving the centre churned several strides farther out. A
      // broad dab and its chips share a centre, not a row of noisy pixels.
      for (const exit of [false, true]) {
        for (let i = 0; i < 1700; i++) {
          const t = r(), z = exit ? 736 - 13 * t : 681 + 15 * t;
          const u = r() * 10 - 5, x = u + (exit ? 26 : .69 * (z - 683));
          const wear = t - .065 * Math.abs(u) + .07 * Math.sin(2 * x + z);
          if (r() < wear) continue;
          const s = .04 + Math.max(0, .78 - wear) * (.21 + r() * .46);
          smear(x, z, s, s * 1.43, '#000', exit ? .24 : -.54);
          for (let j = 0; j < 6; j++)
            smear(x + (r() - .5) * s * 3, z + (r() - .5) * s * 4, .02 + s * r() * .34, .04 + r() * s * .5, '#000', r());
        }
      }
      // Broken straws survive out on the snow well beyond the last mud.
      c.globalCompositeOperation = 'source-over';
      for (let i = 0; i < 360; i++) {
        const exit = i % 2, t = Math.sqrt(r()), z = exit ? 734 - t * 9 : 682 + t * 12;
        const x = (exit ? 26 : .69 * (z - 683)) + (r() - .5) * (3 + 3 * t);
        const a = r() * pi, len = .07 + .25 * r();
        line(c, r() < .42 ? '#a8855d' : '#d8b87e', .025 + .018 * r(), [[x,z],[x+len*Math.cos(a),z+len*Math.sin(a)]]);
      }
      c.restore();
      // A transparent gutter protects the neighbouring atlas swatches even
      // at oblique mip levels. The apron is already clear inside it.
      c.clearRect(0, 0, w, 24);
      c.clearRect(0, h - 64, w, 64);
      c.clearRect(0, 0, 24, h);
      c.clearRect(w - 24, 0, 24, h);
      // Resume the original atlas stream before the tiled roof swatch.
      seed = -991536788;
      c.globalCompositeOperation = 'source-atop';
      tooth(c, w, h, 33000);
      c.globalCompositeOperation = 'source-over';
    });
    // Tile washes continuous across adjacent courses. The drift hangs over
    // the risers in places, leaving pools of exposed slate between patches.
    swatch(1550, 1664, 482, 320, (c, w, h) => {
      c.fillStyle = '#465361';
      c.fillRect(0, 0, w, h);
      for (let z = 0; z < h; z += 9) {
        c.fillStyle = '#778595';
        c.fillRect(0, z, w, 3);
        c.fillStyle = '#333f4c';
        c.fillRect(0, z + 3, w, 2);
      }
      // A wind-scoured edge, two wide snowfields and a few remnants of
      // the drift on exposed tiles. Leave the ridge behind the archer pale.
      for (const [x, y, rx, ry] of [
        [37, 39, 99, 71],
        [160, 43, 68, 44],
        [67, 97, 74, 32],
        [445, 26, 55, 38],
        [333, 113, 92, 69],
        [406, 158, 81, 49],
        [236, 168, 99, 75],
        [154, 237, 122, 49],
        [63, 270, 69, 69],
        [242, 299, 98, 39],
        [452, 299, 32, 17],
        [472, 261, 18, 10],
        [12, 198, 25, 11],
        [41, 172, 13, 9],
        [278, 15, 20, 11],
      ]) {
        for (let j = 0; j < 52; j++) {
          const a = r() * tau,
            t = r();
          c.fillStyle = j < 14 ? '#b7c4cb' : ['#e6eaea', '#f3f3ef', '#e7ecef'][~~(r() * 3)];
          c.beginPath();
          c.ellipse(
            x + t * rx * Math.cos(a),
            y + t * ry * Math.sin(a),
            rx * (0.16 + r() * 0.5),
            ry * (0.14 + r() * 0.56),
            -0.29,
            0,
            tau,
          );
          c.fill();
        }
      }
      tooth(c, w, h, 4500);
    });
    // The world uses a cutout, not blended transparency. Remove the noisy,
    // invisible alpha tail off the yard before lossless alpha compression.
    const pixels = ctx.getImageData(0, 0, 1536, 1920);
    for (let i = 3; i < pixels.data.length; i += 4) pixels.data[i] = pixels.data[i] >= 107 ? 255 : 0;
    ctx.putImageData(pixels, 0, 0);
    return canvas.toDataURL('image/webp', 0.76);
  });
  if (!url.startsWith('data:image/webp;base64,')) throw Error('WebP encoding unavailable');
  const bytes = Buffer.from(url.split(',')[1], 'base64');
  await writeFile(new URL('./stables.webp', import.meta.url), bytes);
  console.log('stables.webp', bytes.length, 'bytes');
} finally {
  await browser.close();
}
