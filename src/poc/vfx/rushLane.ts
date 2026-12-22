// The rush lane's VISIBLE MASK, measured from the pixels: pages/vfx.html?lane=check. Real ground meshes in pure green, the lane over
// them as InkVfx draws it, seen from straight above at 1 cm a pixel. <body data-mask>: per case, `bare` = pixels inside the
// published rectangle still showing green, `spill` = pixels outside it that are not green (its own edge pixels left out).
import * as T from 'three';
import type { CharacterView, GameEvents } from '../../core/contract';
import { EventBus } from '../../core/events';
import { v3 } from '../../core/math';
import { InkVfx } from '../../render/vfx';
type Case = { name: string; len: number; half: number; strips?: [number, number, number, number, number][]; slope?: (u: number) => number };
// strips: [from u, to u, from v, to v, height]
const cases: Case[] = [
  { name: 'ronin, flat', len: 13, half: 1.2 }, { name: 'berserker, flat', len: 11.74, half: 0.87 },
  { name: 'a 0.3 m plank between rows', len: 13, half: 1.2, strips: [[5.02, 5.27, -3, 3, 0.3], [8.31, 8.49, -3, 3, 0.3]] },
  { name: 'a 0.3 m plank 6 cm wide', len: 13, half: 1.2, strips: [[5.02, 5.08, -3, 3, 0.3]] }, { name: 'a sill 10 cm wide and a kerb along it', len: 11.74, half: 0.87, strips: [[7.03, 7.13, -3, 3, 0.2], [-2, 20, 0.52, 0.62, 0.15]] },
  { name: 'steps up and a trail edge', len: 11.74, half: 0.87, strips: [[4, 20, -3, 3, 0.25], [5.1, 20, -3, 3, 0.5], [6.2, 20, -3, 3, 0.75], [-2, 4, 0.31, 3, 0.28]] },
  { name: 'a crease into a slope', len: 13, half: 1.2, slope: u => 0.45 * Math.max(0, u - 4.13) },
  { name: 'narrow', len: 4, half: 0.2 }, { name: 'short', len: 0.5, half: 1.2 }, { name: 'tiny', len: 0.12, half: 0.06 },
];
const PX = 100, renderer = new T.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true }), out: Record<string, unknown> = {};
for (const lit of [false, true]) for (const c of cases) {
  const scene = new T.Scene(), green = new T.MeshBasicMaterial({ color: new T.Color(0, 1, 0) }), M = 0.6, w = Math.round((c.len + 2 * M) * PX), h = Math.round(2 * (c.half + M) * PX);
  const high = (u: number, v: number) => { let y = c.slope?.(u) ?? 0; for (const [u0, u1, v0, v1, t] of c.strips ?? []) if (u >= u0 && u <= u1 && v >= v0 && v <= v1) y = Math.max(y, t); return y; };
  if (c.slope) { const g = new T.PlaneGeometry(c.len + 4, 8, Math.round((c.len + 4) * 20), 1).rotateX(-Math.PI / 2).translate(c.len / 2, 0, 0), p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, c.slope(p.getX(i))); scene.add(new T.Mesh(g, green)); }
  else { const m = new T.Mesh(new T.BoxGeometry(c.len + 4, 1, 8), green); m.position.set(c.len / 2, -0.5, 0); scene.add(m); }
  for (const [u0, u1, v0, v1, t] of c.strips ?? []) { const m = new T.Mesh(new T.BoxGeometry(u1 - u0, t, v1 - v0), green); m.position.set((u0 + u1) / 2, t / 2, (v0 + v1) / 2); scene.add(m); }
  const eye = new T.PerspectiveCamera(2 * Math.atan((c.half + M) / 60) * 180 / Math.PI, w / h, 1, 200); eye.position.set(c.len / 2, 60, 0); eye.up.set(0, 0, -1); eye.lookAt(c.len / 2, 0, 0); eye.updateMatrixWorld();
  const bus = new EventBus<GameEvents>(), vfx = new InkVfx(); vfx.attach(bus); vfx.init(scene, eye); vfx.setGroundSampler((x, z) => ({ y: high(x, z), normal: v3(0, 1, 0) }));
  vfx.setPhysics({ querySolids: () => (c.strips ?? []).map(([u0, u1, v0, v1, t]) => ({ box: { min: v3(u0, 0, v0), max: v3(u1, t, v1) } })) } as never);
  const him = { id: 7, kind: 'ninja', pos: v3(-30, 0, 0), vel: v3(), yaw: 0, anim: 'rush', telegraph: 'rush', height: 1.8, hp: 3, maxHp: 3 } as unknown as CharacterView;
  bus.emit('groundTell', { ownerId: 7, kind: 'rushLane', a: v3(0, 0, 0), b: v3(c.len, 0, 0), halfWidth: c.half, duration: 1, dangerStart: 0.4, startTime: 0, tellId: 1, litEvent: true });
  if (lit) bus.emit('groundTellLit', { ownerId: 7, tellId: 1 });
  for (let i = 1; i <= 20; i++) vfx.update(1 / 60, [him], i / 60);
  renderer.setSize(w, h, false); renderer.render(scene, eye); const gl = renderer.getContext(), px = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
  let bare = 0, spill = 0, of = 0;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    // Where this pixel meets the ground: from above, straight down but for the lens (60 m up), which the height corrects.
    let u = (i + 0.5) / PX - M, v = c.half + M - (j + 0.5) / PX; for (let k = 0; k < 3; k++) { const s = (60 - high(u, v)) / 60; u = c.len / 2 + ((i + 0.5) / PX - M - c.len / 2) * s; v = (c.half + M - (j + 0.5) / PX) * s; }
    const e = Math.min(u, c.len - u, c.half - Math.abs(v)), k = (j * w + i) * 4, isGreen = px[k + 1] > 235 && px[k] < 40 && px[k + 2] < 40, still = px[k + 1] > 200 && px[k] < 60;
    if (e > 0.015) { of++; if (still) bare++; } else if (e < -0.03 && !isGreen) spill++;
  }
  out[`${lit ? 'lit' : 'warning'}: ${c.name}`] = { bare, spill, of }; vfx.dispose();
}
document.body.dataset.mask = JSON.stringify(out); document.body.dataset.done = '1';
