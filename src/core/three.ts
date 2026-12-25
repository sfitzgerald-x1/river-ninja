// Three.js stage: WebGL canvas + 2D overlay canvas (HUD) + scene + camera, sized to the window. Owned by the captain.
import * as THREE from 'three';
import type { ScreenProjector } from './contract';
import type { CameraRig } from './camera';
import type { Vec3 } from './math';

export interface Stage {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  /** The WebGL canvas (input target). */
  canvas: HTMLCanvasElement;
  /** 2D overlay for HUD / screen-space VFX, CSS-pixel transform already applied each frame by `beginOverlay`. */
  overlay: HTMLCanvasElement;
  ctx2d: CanvasRenderingContext2D;
  width: number;
  height: number;
  dpr: number;
  onResize(fn: (w: number, h: number, dpr: number) => void): void;
  /** Copy a rig into the THREE camera. */
  applyCamera(rig: CameraRig): void;
  project: ScreenProjector;
  /** Clear the overlay and set the CSS-pixel transform. */
  beginOverlay(): CanvasRenderingContext2D;
}

/** Pass `signal` to remove the canvases and the resize listener on teardown (HMR). Renderer disposal stays with the caller.
 *  `antialias: false` drops the canvas's MSAA buffers: only for a page that always draws its scene off-screen (InkPost). */
export function createStage(parent: HTMLElement = document.body, signal?: AbortSignal, antialias = true): Stage {
  const canvas = document.createElement('canvas');
  canvas.id = 'game';
  canvas.tabIndex = 0;
  parent.appendChild(canvas);
  const overlay = document.createElement('canvas');
  overlay.id = 'overlay';
  parent.appendChild(overlay);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 4000);
  const ctx2d = overlay.getContext('2d')!;
  const listeners: ((w: number, h: number, dpr: number) => void)[] = [];
  const stage: Stage = {
    renderer,
    scene,
    camera,
    canvas,
    overlay,
    ctx2d,
    width: 0,
    height: 0,
    dpr: 1,
    onResize(fn) {
      listeners.push(fn);
      fn(stage.width, stage.height, stage.dpr);
    },
    applyCamera(rig) {
      const sh = rig.shake ?? { x: 0, y: 0, z: 0 };
      camera.position.set(rig.position.x + sh.x, rig.position.y + sh.y, rig.position.z + sh.z);
      camera.lookAt(rig.target.x + sh.x, rig.target.y + sh.y, rig.target.z + sh.z);
      if (camera.fov !== rig.fov) {
        camera.fov = rig.fov;
        camera.updateProjectionMatrix();
      }
    },
    project: (() => {
      const v = new THREE.Vector3();
      return (p: Vec3) => {
        v.set(p.x, p.y, p.z).project(camera);
        const visible = v.z > -1 && v.z < 1 && Math.abs(v.x) <= 1.2 && Math.abs(v.y) <= 1.2;
        return { x: ((v.x + 1) / 2) * stage.width, y: ((1 - v.y) / 2) * stage.height, visible };
      };
    })(),
    beginOverlay() {
      ctx2d.setTransform(1, 0, 0, 1, 0, 0);
      ctx2d.clearRect(0, 0, overlay.width, overlay.height);
      ctx2d.setTransform(stage.dpr, 0, 0, stage.dpr, 0, 0);
      return ctx2d;
    },
  };
  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    overlay.width = Math.round(w * dpr);
    overlay.height = Math.round(h * dpr);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    stage.width = w;
    stage.height = h;
    stage.dpr = dpr;
    for (const fn of listeners) fn(w, h, dpr);
  };
  window.addEventListener('resize', resize, { signal });
  signal?.addEventListener('abort', () => { canvas.remove(); overlay.remove(); }, { once: true });
  resize();
  canvas.focus();
  return stage;
}
