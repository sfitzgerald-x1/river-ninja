import * as T from 'three';
import { Rng } from '../../core/math';
import { MAPLE_HALL as hall } from '../../world/journey/palace/mapleHallData';

const { screens, stair, front } = hall;
const centre = (screens.z0 + screens.z1) / 2;
const span = centre - screens.z0;
export const scroll = { width: 2 * (centre - stair.z0) - .24, height: 2.08, bottom: .42, z: centre };

/** The upper half of the sheet: gold ground, hill washes, a little broken
 * light on water and two maple boughs reaching across the moon. */
function landscape(c: CanvasRenderingContext2D) {
  const r = new Rng(3987);
  const g = c.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#80533c'); g.addColorStop(.19, '#cda274');
  g.addColorStop(.6, '#ebc78c'); g.addColorStop(1, '#a7683b');
  c.fillStyle = g; c.fillRect(0, 0, 1024, 256);
  function dab(x: number, y: number, w: number, h: number, color: string, tilt = 0) {
    c.fillStyle = color; c.beginPath(); c.ellipse(x, y, w, h, tilt, 0, 2 * Math.PI); c.fill();
  }
  dab(504, 101, 76, 70, '#ffebad');
  for (const [i, color] of ['#b89162', '#927653', '#6c5f47', '#493c31'].entries()) {
    c.fillStyle = color; c.beginPath(); c.moveTo(0, 256);
    for (let x = 0; x <= 1024; x += 2) {
      c.lineTo(x, 148 + 28*i + 26*Math.cos(x*.0135+i) + 13*Math.cos(x*.045-2*i) + 6*Math.cos(x*.105-i) + r.next()*7);
    }
    c.lineTo(1024, 256); c.fill();
  }
  for (let i = 0; i < 58; i++) dab(r.next()*1024, r.range(166, 256), r.range(18, 136), r.range(.6, 3), '#ffdaa260');
  const leaves = ['#992615', '#73231b', '#bd4521', '#bc5219'];
  function twig(x: number, y: number, len: number, angle: number, level: number) {
    const a = x + len*Math.cos(angle), b = y + len*Math.sin(angle);
    c.strokeStyle = '#3d2a1e'; c.lineCap = 'round'; c.lineWidth = .63 * level**1.8;
    c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo((a+x)/2, (b+y)/2+r.next()*16, a, b); c.stroke();
    if (level > 1) {
      for (const s of [-1, 1]) twig(a, b, len*r.range(.66, .76), angle+s*r.range(.12, .74), level-1);
    } else {
      for (let i = 0; i < 15; i++) dab(a+r.range(-29, 29), b+r.range(-13, 13), r.range(1, 7), r.range(1, 3), leaves[i%4], r.next()*Math.PI);
    }
  }
  twig(-7, 116, 174, -.26, 5); twig(1031, 214, 179, Math.PI+.5, 5);
  for (let i = 0; i < 2600; i++) {
    c.fillStyle = r.chance(.5) ? '#ffdda332' : '#682b1529';
    c.fillRect(r.next()*1024, r.next()*256, r.range(.5, 4), 1);
  }
}

/** Lower half: one opaque paper pattern repeated on both sliding leaves.
 * No scene sample, lights or shadow lookup, even with a fighter at the seam. */
function sheets() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024; canvas.height = 512;
  const c = canvas.getContext('2d')!;
  landscape(c);
  c.translate(0, 256);
  const light = c.createLinearGradient(0, 0, 0, 256);
  light.addColorStop(0, '#e99043'); light.addColorStop(.2, '#ffda93');
  light.addColorStop(.56, '#ffe8ad'); light.addColorStop(.85, '#ffdb93'); light.addColorStop(1, '#efa454');
  c.fillStyle = light; c.fillRect(0, 0, 1024, 256);
  const r = new Rng(61973);
  c.fillStyle = '#b46a2019';
  for (let i = 0; i < 3000; i++) c.fillRect(r.next()*512, r.next()*256, r.range(2, 10), 1);
  // A deep frame with thin latticework at the head and foot, and a flush brass pull.
  c.fillStyle = '#9a602d';
  for (const x of [80, 430]) c.fillRect(x, 0, 3, 256);
  for (const y of [27, 47, 209, 229]) c.fillRect(0, y, 512, 2);
  for (let x = 16; x < 512; x += 32) for (const y of [0, 230]) c.fillRect(x, y, 3, 27);
  c.fillStyle = '#442c25';
  for (const x of [0, 502]) c.fillRect(x, 0, 10, 256);
  for (const y of [0, 248]) c.fillRect(0, y, 512, 8);
  c.fillRect(24, 132, 12, 21); c.fillStyle = '#d38236'; c.fillRect(27, 135, 6, 15);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  return map;
}

/** A single unlit draw for the mural and all four screens. Only the eight
 * leading vertices move; they slide on a second track over the fixed leaves. */
export function maplePaper(floor: number) {
  const xyz: number[] = [], uv: number[] = [], index: number[] = [];
  function panel(x: number, y: number, z: number, width: number, height: number, side: number, movable = false) {
    const i = xyz.length / 3, a = z + width/2, b = z - width/2;
    xyz.push(x,y,a, x,y,b, x,y+height,b, x,y+height,a);
    index.push(i,i+1,i+2, i,i+2,i+3);
    if (!side) uv.push(.003,.506, .997,.506, .997,.994, .003,.994);
    else {
      const start = movable ? .002 : .13, end = movable ? .498 : .37;
      const u = side > 0 ? end : start, v = side > 0 ? start : end;
      uv.push(u,.004, v,.004, v,.496, u,.496);
    }
  }
  const sill = floor + hall.boards, height = hall.deck - hall.slab - hall.boards - .14;
  for (const s of [-1, 1]) panel(front-.038, sill+.055, centre+s*span/2, span+.003, height, s, true);
  const pocket = (hall.post.z[2] - centre) - span;
  for (const s of [-1, 1]) panel(front-.16, sill+.055, centre+s*(span+pocket/2), pocket+.015, height, s);
  panel(stair.x1+stair.divider+.026, sill+scroll.bottom, scroll.z, scroll.width, scroll.height, 0);
  const geometry = new T.BufferGeometry();
  const pos = new T.Float32BufferAttribute(xyz, 3).setUsage(T.DynamicDrawUsage);
  geometry.setAttribute('position', pos); geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeBoundingBox();
  geometry.boundingBox!.min.z = hall.z0; geometry.boundingBox!.max.z = hall.z1;
  geometry.boundingSphere = geometry.boundingBox!.getBoundingSphere(new T.Sphere());
  const map = sheets();
  const material = new T.MeshBasicMaterial({map, side: T.DoubleSide});
  material.addEventListener('dispose', () => map.dispose());
  const mesh = new T.Mesh(geometry, material);
  mesh.name = 'Maple hall · paper and moon';
  let opening = false, t = 0;
  function slide(next: number) {
    if (next === t) return;
    t = next;
    // One second, with a body-wide opening on either side by 0.3 s.
    const travel = span * (1 - (1-t)**2);
    for (let i = 0; i < 8; i++) pos.setZ(i, xyz[3*i+2] + (i < 4 ? -travel : travel));
    pos.needsUpdate = true;
  }
  return {
    mesh,
    setOpen(open: boolean) { opening = open; if (!open) slide(0); },
    update(dt: number) { if (opening && t < 1 && dt > 0) slide(t + dt >= 1 - 1e-8 ? 1 : t + dt); },
  };
}
