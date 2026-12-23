// Real game death, for end-screen captures. ?death&after=<seconds after runEnd>.
// Capture once <body data-ended> is set (SwiftShader takes about a minute), e.g. with Playwright's waitForFunction,
// or SHOT_BASE=http://127.0.0.1:5181/ node scripts/shot.mjs 'pages/vfx.html?death&after=1' shots/fallen-1s.png --size 1280x720 --wait 90000
// The game's RAF loop is replayed at a fixed 60 Hz, so captures don't depend on the machine's speed.
import { Mesh, ShaderMaterial, type Scene } from 'three';
import type { Actor } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { InkCharacterRenderer } from '../../render/characters';

const after = Number(new URLSearchParams(location.search).get('after') ?? 0);
let scene: Scene;
const chars = new class extends InkCharacterRenderer {
  override init(world: Scene) { scene = world; super.init(world); }
}();
// Simulate and animate every frame, but rasterize only the captured one (SwiftShader is slow).
let expose = false;
const post = components.createPost()!;
components.createPost = () => ({
  setSize: post.setSize.bind(post),
  render: (...args) => { if (expose) post.render(...args); },
  dispose: () => post.dispose(),
});
let sim: Sim | undefined, player: Actor | undefined;
const makePlayer = components.createPlayer;
components.createPlayer = (s, level) => { sim = s; return player = makePlayer(s, level); };
components.createCharacterRenderer = () => chars;
// The live game's Click / look lesson would cover the bottom right; it is not part of the death screen.
const makeHud = components.createHud;
components.createHud = () => {
  const hud = makeHud()!;
  const update = hud.update.bind(hud);
  hud.update = (dt, view) => update(dt, { ...view, mouseLocked: undefined, affordances: [] });
  return hud;
};

async function capture() {
  const native = window.requestAnimationFrame, cancel = window.cancelAnimationFrame;
  const pending = new Map<number, FrameRequestCallback>();
  let id = 0, now = performance.now();
  window.requestAnimationFrame = fn => { pending.set(++id, fn); return id; };
  window.cancelAnimationFrame = handle => { pending.delete(handle); };
  const frame = () => { now += 1000 / 60; for (const [h, tick] of [...pending]) if (pending.delete(h)) tick(now); };
  try {
    await import('../../game/main');
    await chars.ready;
    await new Promise(resolve => setTimeout(resolve)); // the game's own playerSpawn('start') follows chars.ready
    // As for the share card: the full-resolution ground and the instanced forest load separately.
    const ground = scene.getObjectsByProperty('isMesh', true).find(m =>
      m instanceof Mesh && m.material instanceof ShaderMaterial && m.material.uniforms.rawContact);
    if (!(ground instanceof Mesh)) throw Error('Death fixture could not find the terrain');
    const deadline = performance.now() + 15000;
    while (ground.material.uniforms.rawContact.value ||
      !scene.getObjectsByProperty('isInstancedMesh', true).some(m => m.name.endsWith('-mid'))) {
      if (performance.now() > deadline) throw Error('Death fixture could not load the valley');
      await new Promise(resolve => native.call(window, resolve));
    }
    // Step out of the spawn swipe and settle.
    for (let i = 0; i < 90; i++) frame();
    let ended = -1;
    sim!.events.on('runEnd', () => { ended = 0; });
    const foe = sim!.actors.find(a => a !== player)!;
    const { x, y, z } = player!.pos;
    player!.receiveHit({ attackerId: foe.id, kind: 'shogunHeavy', damage: 99, heavy: true,
      knockback: { x: -1.2, y: 2.4, z: -3 }, pos: { x, y: y + 1.2, z: z + 0.4 } }, sim!.context(emptyInput(), 1 / 60));
    // A beat before runEnd (the captain's death beat) or none at all; then `after` seconds of the end screen.
    // At least one frame after runEnd: `after=0` is the first end-screen frame.
    const last = Math.max(after, 1 / 60) - 1e-6;
    for (let i = 0; i < 600 && (ended < 0 || ended < last); i++) {
      expose = after === 0 || (ended >= 0 && ended + 1 / 60 >= last);
      frame();
      if (ended >= 0) ended += 1 / 60;
    }
    // Copy both layers in the same task as the last frame, before WebGL drops its back buffer.
    const plate = document.createElement('canvas'), game = document.querySelector<HTMLCanvasElement>('#game')!;
    plate.width = game.width; plate.height = game.height;
    plate.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;z-index:11';
    const c = plate.getContext('2d')!;
    c.drawImage(game, 0, 0); c.drawImage(document.querySelector<HTMLCanvasElement>('#overlay')!, 0, 0, plate.width, plate.height);
    document.body.append(plate);
    document.body.dataset.ended = ended < 0 ? 'never' : ended.toFixed(3);
  } finally {
    window.requestAnimationFrame = native; window.cancelAnimationFrame = cancel;
  }
}
void capture();
