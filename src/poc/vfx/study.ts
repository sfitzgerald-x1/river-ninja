import { Rng, clamp } from '../../core/math';
import { PALETTE as P } from '../../core/palette';
import type { CharacterView } from '../../core/contract';
import * as T from 'three';
import { crescent, streak } from '../../render/vfx/brush';

const tau = Math.PI * 2;

/** Painted sky for the sandbox only; the cast and effects occupy a real 3D stage. */
function paintStudy(w: number, h: number, floorY: number) {
  const sheet = document.createElement('canvas');
  sheet.width = w; sheet.height = h;
  const c = sheet.getContext('2d')!;
  const rand = new Rng(72);
  const noise = Float32Array.from({ length: 256 * 256 }, () => rand.range(-1, 1));
  function cloud(x: number, y: number) {
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const i = (x0 + y0 * 256) & 65535;
    const u = x - x0, v = y - y0;
    return (noise[i] * (1 - u) + noise[(i + 1) & 65535] * u) * (1 - v)
      + (noise[(i + 256) & 65535] * (1 - u) + noise[(i + 257) & 65535] * u) * v;
  }
  const img = c.createImageData(w, h);
  const horizon = floorY / h;
  for (let i = 0; i < w; i++) {
    const x = i / w;
    const hill = 0.044 * cloud(x * 11, 5) + 0.019 * cloud(x * 31, 13) + 0.006 * cloud(x * 79, 18);
    const back = horizon - 0.16 - 0.53 * Math.abs(0.5 - x) + hill;
    const middle = horizon - 0.011 - 0.73 * Math.abs(0.55 - x) - hill * 1.58;
    const front = horizon + 0.25 - 1.18 * Math.abs(0.48 - x) + hill * 2;
    for (let j = 0; j < h; j++) {
      const y = j / h;
      const f = rand.next() - 0.5;
      const m = cloud(i * 0.03, j * 0.03) + cloud(i * 0.115, j * 0.115) * 0.63 + cloud(i * 0.43, j * 0.43) * 0.36;
      const edge = y + (m * 0.48 + f * 0.3) * 0.012;
      let opacity = edge > front ? 0.71 : edge > middle ? 0.43 : edge > back ? 0.18 : 0;
      const d = edge - (edge > front ? front : edge > middle ? middle : back);
      const wash = 0.78 + 0.24 * m + 0.27 * cloud(i / 95, j / 95) + (d < 0.004 ? 0.27 : 0);
      opacity *= wash * clamp((horizon - edge) * 5 + m * 0.12, 0, 1) * (0.82 - 0.16 * Math.sin(7 * d));
      const grain = m * 2.55 + f * 11;
      const sun = Math.hypot((i - 0.301 * w) / h, y - 0.219) + (m + f) * 0.0019;
      const red = sun < 0.061 ? clamp(0.8 + m * 0.08 - (y - 0.2) * 5, 0, 1) : 0;
      const k = (j * w + i) * 4;
      img.data[k] = 250 + grain - opacity * 194;
      img.data[k + 1] = 246 + grain - opacity * 152 - red * 139;
      img.data[k + 2] = 237 + grain - opacity * 97 - red * 203;
      img.data[k + 3] = 255;
    }
  }
  c.putImageData(img, 0, 0);
  c.fillStyle = P.washDeep;
  for (let i = 0; i < 8; i++) {
    const x = w * (0.13 + i * 0.018), y = h * (0.26 - i * 0.005 + rand.range(-0.041, 0.041));
    const d = rand.range(3, 10) * h / 720;
    c.beginPath(); c.moveTo(x - d, y - d * 0.54); c.quadraticCurveTo(x, y - d * 0.24, x, y);
    c.quadraticCurveTo(x + d * 0.3, y - d * 0.6, x + d, y - d * 0.69);
    c.lineTo(x, y + d * 0.22); c.fill();
  }
  return texture(sheet);
}

function texture(sheet: HTMLCanvasElement) {
  const map = new T.CanvasTexture(sheet); map.colorSpace = T.SRGBColorSpace;
  return map;
}

export function rehearsal(scene: T.Scene) {
  scene.background = paintStudy(1600, 900, 391);
  const sheet = document.createElement('canvas'); sheet.width = sheet.height = 1536;
  const c = sheet.getContext('2d')!, rand = new Rng(2303);
  c.translate(768, 768);
  const wash = c.createRadialGradient(0, 0, 250, 0, 0, 760);
  wash.addColorStop(0, '#f3eddf'); wash.addColorStop(0.53, '#f2eee4'); wash.addColorStop(1, '#faf6ed00');
  c.fillStyle = wash; c.fillRect(-768, -768, 1536, 1536);
  for (let i = 0; i < 800; i++) {
    c.save(); c.translate(rand.range(-630, 630), rand.range(-680, 680)); c.rotate(rand.range(-0.19, 0.1));
    c.globalAlpha = rand.range(0.012, 0.068);
    streak(c, rand.range(30, 300), rand.range(1, 12), i % 3 ? '#fffefa' : P.wash, i); c.restore();
  }
  c.globalAlpha = 0.23; crescent(c, 465, 1.1, tau, 20, P.washDeep, 183);
  c.globalAlpha = 0.16; crescent(c, 438, 3.5, tau, 8, P.washDeep, 812);
  // Tufts of brush grass beyond the scuffed training circle, on crossed planes for the orbit.
  const reeds = document.createElement('canvas'); reeds.width = 384; reeds.height = 256;
  const brush = reeds.getContext('2d')!;
  for (let j = 0; j < 115; j++) {
    const x = rand.range(98, 286), y = rand.range(226, 255), dx = (x - 192) * 0.65 + rand.range(-67, 67);
    const h = rand.range(34, 218) * (1 - Math.abs(dx) / 181);
    brush.beginPath(); brush.moveTo(x, y);
    brush.quadraticCurveTo(x + dx * 0.3, y - h * 0.88, x + dx, y - h);
    brush.quadraticCurveTo(x + dx * 0.33 + rand.range(4, 15), y - h * 0.86, x + 4, y);
    brush.fillStyle = rand.chance(0.33) ? P.wash : P.washDeep; brush.fill();
  }
  const grass = new T.InstancedMesh(new T.PlaneGeometry(1.5, 1).translate(0, 0.5, 0),
    new T.MeshBasicMaterial({ map: texture(reeds), alphaTest: 0.22, side: T.DoubleSide }), 32);
  scene.add(grass);
  const root = new T.Object3D();
  for (let i = 0; i < 16; i++) {
    c.rotate(tau / 16);
    const a = (i + 1) * tau / 16, x = 5.27 * Math.cos(a), z = 5.27 * Math.sin(a);
    const h = rand.range(0.28, 0.95);
    root.position.set(x, 0, z); root.scale.set(rand.range(0.81, 1.5), h, 1);
    root.rotation.y = rand.next() * tau; root.updateMatrix(); grass.setMatrixAt(i * 2, root.matrix);
    root.rotation.y += Math.PI / 2; root.updateMatrix(); grass.setMatrixAt(i * 2 + 1, root.matrix);
    c.save(); c.translate(540, 0); c.globalAlpha = 0.17;
    for (let j = 0; j < 8; j++) {
      c.rotate(rand.range(-1, 1)); streak(c, rand.range(21, 61), rand.range(5, 17), P.washDeep, i + j);
    }
    c.restore();
  }
  const grain = c.getImageData(0, 0, 1536, 1536);
  for (let i = 0; i < grain.data.length; i += 4) {
    const m = rand.range(-9, 9);
    grain.data[i] += m; grain.data[i + 1] += m; grain.data[i + 2] += m;
  }
  c.putImageData(grain, 0, 0);
  const map = texture(sheet); map.anisotropy = 4;
  const plane = new T.Mesh(new T.PlaneGeometry(15, 15), new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false }));
  plane.rotation.x = -Math.PI / 2; plane.renderOrder = -5; scene.add(plane);
}


// Ink cutouts for scale and contrast. The integrated game uses the character renderer.
const legs = new Path2D('M-7 -20Q-13 -11 -22 -4Q-22 -6 -30 2L-20 0Q-13 -3 -8 -6Q-11 -3 -14 -2Q-6 -4 1 -13L11 -11Q6 -7 8 1L20 0Q17 -3 13 -3Q15 -7 18 -11Q20 -16 6 -21Z');
const jacket = new Path2D('M-14 -13Q-10 -17 -9 -24Q-16 -23 -20 -19C-28 -14 -29 -23 -23 -22L-14 -30Q-8 -35 8 -30L14 -23L20 -26C21 -33 30 -28 25 -24Q18 -19 12 -18L6 -23Q4 -19 8 -15Q-5 -17 -14 -13Z');
const hood = new Path2D('M-10 -37Q-8 -42 -4 -43L-14 -42Q-9 -51 0 -50C10 -54 19 -48 17 -39Q14 -29 5 -30Q-4 -29 -8 -40Z');
const fold = new Path2D('M-11 -43Q4 -55 15 -46Q10 -48 1 -45L8 -48Q-3 -45 -6 -42ZM-10 -19L0 -28L-6 -20L-3 -21L-9 -17ZM-6 -31Q-13 -30 -18 -25L-5 -30Z');
const visor = new Path2D('M-1 -32Q1 -40 17 -42Q18 -35 11 -31L4 -30Z');
const eye = new Path2D('M6 -39Q10 -36 15 -36Q9 -32 6 -39Z');

function cutout(kind: CharacterView['kind']) {
  const sheet = document.createElement('canvas'); sheet.width = 768; sheet.height = 384;
  const c = sheet.getContext('2d')!;
  const player = kind === 'player', gold = kind === 'shogun';
  const ink = player ? '#101012' : gold ? P.goldDark : P.enemyRed;
  c.translate(480, 370); c.scale(6, 6);
  c.fillStyle = player || gold ? P.ink : P.enemyRedDark; c.fill(legs);
  c.fillStyle = ink; c.fill(jacket); c.fill(hood);
  c.fillStyle = player ? '#303036' : gold ? '#f4cb51' : '#ee3825'; c.fill(fold);
  c.save(); c.translate(-22, -42); c.rotate(-0.37); streak(c, 23, 1.9, ink, 32); c.restore();
  c.fillStyle = ink;
  for (let i = 0; i < 14; i++) {
    c.beginPath(); c.arc(-11 - i * 1.5, -26 - 7 * Math.sin(4.9 * i), 0.12 + (i % 5) * 0.11, 0, tau); c.fill();
  }
  c.fillStyle = player || gold ? '#060607' : P.enemyRedDark; c.fill(visor);
  c.fillStyle = P.eyeWhite; c.fill(eye);
  const wind = -2;
  c.fillStyle = player ? P.scarfRed : P.ink;
  c.beginPath(); c.moveTo(10, -31);
  c.bezierCurveTo(-14, -26, -9, -45 + wind, -33, -39);
  c.bezierCurveTo(-49, -35, -51, -49 - wind, -73, -39 - wind);
  c.bezierCurveTo(-56, -54 - wind, -47, -44, -34, -44);
  c.bezierCurveTo(-9, -52 + wind, -10, -32, 10, -31); c.fill();
  c.save(); c.translate(-78, -38 - wind); c.rotate(-0.13); streak(c, 34, 2.9, c.fillStyle, 109); c.restore();
  c.fillStyle = player ? P.enemyRedDark : '#030307';
  c.beginPath(); c.moveTo(9, -31); c.bezierCurveTo(-14, -25, -9, -45 + wind, -33, -39);
  c.bezierCurveTo(-12, -50 + wind, -13, -26, 9, -31); c.fill();
  if (gold) {
    c.fillStyle = P.gold; c.beginPath(); c.moveTo(-12, -60); c.quadraticCurveTo(4, -32, 25, -60);
    c.bezierCurveTo(17, -35, -7, -35, -12, -60); c.fill();
    c.fillRect(-9, -22, 18, 3);
  }
  return texture(sheet);
}

export function standIns(scene: T.Scene, cast: CharacterView[]) {
  const maps = { player: cutout('player'), ninja: cutout('ninja'), shogun: cutout('shogun') };
  const geo = new T.PlaneGeometry(2, 1).translate(-0.25, 0.46, 0);
  const shadow = new T.CircleGeometry(1, 38).rotateX(-Math.PI / 2);
  const figures = cast.map(a => {
    const body = new T.Mesh(geo, new T.MeshBasicMaterial({ map: maps[a.kind], alphaTest: 0.32, side: T.DoubleSide, transparent: true }));
    const foot = new T.Mesh(shadow, new T.MeshBasicMaterial({ color: P.ink, transparent: true, depthWrite: false }));
    foot.renderOrder = -3; scene.add(body, foot); return { body, foot };
  });
  return (time: number, yaw: number) => {
    for (let i = 0; i < cast.length; i++) {
      const a = cast[i], { body, foot } = figures[i];
      const h = a.height * (a.kind === 'shogun' ? 1.06 : 1.23);
      const face = (Math.cos(yaw - 0.3) > 0) === (i === 0) ? 1 : -1;
      body.rotation.set(0, yaw, -face * (a.hitFlash * -0.17 + (a.anim === 'swipe' ? 0.17 : 0)));
      body.position.copy(a.pos); body.material.map = maps[a.kind];
      body.material.opacity = a.hidden ? 0.58 : 1 - 0.4 * a.hitFlash;
      body.scale.set(h * face * 0.75, h * ((a.anim === 'dodge' ? 0.73 : 1) + 0.013 * Math.sin(time * 4 + a.id)), 1);
      foot.position.set(a.pos.x, 0.01, a.pos.z); foot.rotation.y = yaw;
      foot.scale.set(h * 0.32, 1, h * 0.11); foot.material.opacity = 0.24 / (1 + a.pos.y);
    }
  };
}
