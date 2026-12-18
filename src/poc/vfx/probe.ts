// GPU pixel probes for ground tells (headless). pages/vfx.html?probe=<ring|ringOff|flat|slope|water>
// renders one 768 × 768 frame into a render target and writes its findings to <body data-probe>:
//  ring / ringOff: a 3.2 m Empress ring, 160 rays with only ray 2 blocked, seen from straight above:
//    `dark` = painted pixels strictly inside the dark sector (ringOff disables the clip to compare).
//  flat / slope / water: her charge mark at full charge, seen from 20 m behind her, over an opaque,
//    depth-writing ground (flat, a 15 % grade) or a depth-writing water slab 15 cm above the bed:
//    `mark` = crimson / scarlet pixels.
import * as T from 'three';
import type { CharacterView, GameEvents, Level } from '../../core/contract';
import { EventBus } from '../../core/events';
import { v3 } from '../../core/math';
import { InkVfx } from '../../render/vfx';
import { Batch } from '../../render/vfx/ink';

const mode = new URLSearchParams(location.search).get('probe') ?? 'ring';
const size = 768, renderer = new T.WebGLRenderer({ antialias: false });
renderer.setSize(size, size); document.body.append(renderer.domElement);
const target = new T.WebGLRenderTarget(size, size);
const scene = new T.Scene(); scene.background = new T.Color('#ffffff');
const camera = new T.PerspectiveCamera(40, 1, 0.1, 200);
const bus = new EventBus<GameEvents>(), vfx = new InkVfx();
if (mode === 'ringOff') {
  const plain = Batch.prototype.addClipped;
  Batch.prototype.addClipped = function (m, color, alpha, tile) { return plain.call(this, m, color, alpha, tile, 0, 0, 0, 0); };
}
vfx.attach(bus); vfx.init(scene, camera);
const centre = v3(0, 0, 0);

function read() {
  renderer.setRenderTarget(target); renderer.render(scene, camera); renderer.setRenderTarget(null);
  const px = new Uint8Array(size * size * 4);
  renderer.readRenderTargetPixels(target, 0, 0, size, size, px);
  renderer.render(scene, camera);
  return px;
}

if (mode === 'ring' || mode === 'ringOff') {
  camera.position.set(0, 9, 0); camera.up.set(0, 0, -1); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
  vfx.update(0, [], 0);
  bus.emit('groundTell', { ownerId: 2, kind: 'fireRing', radius: 3.2, halfWidth: 0.8, a: centre, duration: 1.6, startTime: 0,
    reach: Array.from({ length: 160 }, (_, i) => (i === 2 ? 0.5 : 3.2)) });
  vfx.update(0.016, [], 0.016);
  const px = read(), step = Math.PI * 2 / 160;
  let dark = 0, painted = 0;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4;
    if (px[i] > 245 && px[i + 1] > 245 && px[i + 2] > 245) continue;
    painted++;
    // Render-target rows run bottom-up: screen right is +X, screen up is −Z.
    const wx = x + 0.5 - size / 2, wz = -(y + 0.5 - size / 2);
    const angle = (Math.atan2(wz, wx) + Math.PI * 2) % (Math.PI * 2);
    if (angle > step && angle < 3 * step) dark++;
  }
  document.body.dataset.probe = JSON.stringify({ mode, painted, dark });
} else {
  // The ground: a big opaque, depth-writing plane (flat or a 15 % grade along +X).
  const grade = mode === 'slope' ? 0.15 : 0;
  const ground = new T.Mesh(new T.PlaneGeometry(80, 80).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: '#d8d2c4' }));
  ground.geometry.applyMatrix4(new T.Matrix4().set(1, 0, 0, 0, grade, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1));
  scene.add(ground);
  const normal = new T.Vector3(-grade, 1, 0).normalize();
  vfx.setGroundSampler((x) => ({ y: grade * x, normal }));
  if (mode === 'water') {
    // A depth-writing water slab 15 cm above the bed, covering her whole mark.
    const water = new T.Mesh(new T.PlaneGeometry(14, 14).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: '#7f9fb8' }));
    water.position.y = 0.15; scene.add(water);
    vfx.setLevel({ backdrop: {} as Level['backdrop'], rivers: [{ points: [{ x: -7, y: 0 }, { x: 7, y: 0 }], widths: [14, 14], surfaceY: [0.15, 0.15], flow: 0 }] });
  }
  camera.position.set(0, 9, 18); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
  bus.emit('bossEngaged', { enemyId: 2, boss: 'dragonEmpress', name: 'The Dragon Empress', fortId: 2 });
  const empress = {
    id: 2, kind: 'shogun', boss: 'dragonEmpress', anim: 'levitate', animProgress: 0, charge: 1, telegraph: 'fire',
    pos: v3(0, 2.5, 0), yaw: 0, hp: 9, height: 1.8,
  } as CharacterView;
  vfx.update(0.016, [empress], 1);
  const px = read();
  let mark = 0;
  for (let i = 0; i < px.length; i += 4) if (px[i] > 120 && px[i] > px[i + 1] * 1.8 && px[i] > px[i + 2] * 1.8) mark++;
  document.body.dataset.probe = JSON.stringify({ mode, mark });
}
