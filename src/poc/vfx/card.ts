// Original valley share frame, at 1200×630, DPR 1. With Vite on 5181:
// SHOT_BASE=http://127.0.0.1:5181/ node scripts/shot.mjs 'pages/vfx.html?card' shots/share-card.png --size 1200x630
import { Mesh, ShaderMaterial, type Scene } from 'three';
import type { HudView } from '../../core/contract';
import { components } from '../../game/registry';
import { InkCharacterRenderer } from '../../render/characters';
import { InkHud } from '../../ui';

// Only the fixture imports this module. Leave the live game's HUD defaults alone.
class CardHud extends InkHud {
  override update(dt: number, hud: HudView) {
    super.update(dt, { ...hud, mouseLocked: undefined, affordances: [], run: undefined });
  }
}

let scene: Scene, expose = false;
const chars = new class extends InkCharacterRenderer {
  override init(world: Scene) { scene = world; super.init(world); }
}();
const post = components.createPost()!;
components.createCharacterRenderer = () => chars;
components.createHud = () => new CardHud();
components.createPost = () => ({
  setSize: post.setSize.bind(post),
  render(renderer, world, camera, t) {
    // Advance the entire game, but rasterize only the final frame.
    if (expose) post.render(renderer, world, camera, t);
  },
  dispose: () => post.dispose(),
});

function resolvePlate() {
  // Composite the game's two untouched layers before WebGL releases its back buffer.
  const game = document.querySelector<HTMLCanvasElement>('#game')!;
  const overlay = document.querySelector<HTMLCanvasElement>('#overlay')!;
  const plate = document.createElement('canvas');
  plate.width = game.width; plate.height = game.height;
  const c = plate.getContext('2d')!;
  c.drawImage(game, 0, 0);
  c.drawImage(overlay, 0, 0);
  // Round each channel by at most one level to keep the PNG below 1 MB.
  const image = c.getImageData(0, 0, plate.width, plate.height);
  for (let i = 0; i < image.data.length; i++) image.data[i] = Math.round(image.data[i] / 3) * 3;
  c.putImageData(image, 0, 0);
  document.body.replaceChildren(plate);
  document.body.dataset.card = 'ready';
}

async function capture() {
  // Replay the draft's slow headless cadence, not the capturing machine's wall
  // time. Loop caps deltas at 100 ms; the initial partial frame fixes the
  // interpolation phase. The five W frames and five settling frames reproduce
  // the chase camera, scarf motion and footfall without substituting any poses.
  const native = window.requestAnimationFrame;
  const cancel = window.cancelAnimationFrame;
  const pending = new Map<number, FrameRequestCallback>();
  let id = 0;
  window.requestAnimationFrame = fn => { pending.set(++id, fn); return id; };
  window.cancelAnimationFrame = handle => { pending.delete(handle); };
  try {
    await import('../../game/main');
    await chars.ready;
    // Forest instances and the terrain worker's full-resolution path texture
    // arrive independently. Don't capture the temporary low-res ground preview.
    const ground = scene.getObjectsByProperty('isMesh', true).find(m =>
      m instanceof Mesh && m.material instanceof ShaderMaterial && m.material.uniforms.rawContact);
    if (!(ground instanceof Mesh)) throw Error('Share fixture could not find the terrain');
    const deadline = performance.now() + 15000;
    while (ground.material.uniforms.rawContact.value ||
      !scene.getObjectsByProperty('isInstancedMesh', true).some(m => m.name.endsWith('-mid'))) {
      if (performance.now() > deadline) throw Error('Share fixture could not load the valley');
      await new Promise(resolve => native.call(window, resolve));
    }
    const start = performance.now() + 200;
    for (let frame = 1; frame <= 54; frame++) {
      if (frame === 45) window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }));
      if (frame === 50) window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' }));
      expose = frame === 54;
      const timestamp = start + frame * 100 - (frame > 1 ? 6.1 : 0);
      for (const [handle, tick] of [...pending]) if (pending.delete(handle)) tick(timestamp);
    }
    resolvePlate();
  } finally {
    window.requestAnimationFrame = native;
    window.cancelAnimationFrame = cancel;
  }
}
void capture();
