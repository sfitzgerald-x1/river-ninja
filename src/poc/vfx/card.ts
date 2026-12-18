// Run link still. With Vite on 5181, from the repo root:
// SHOT_BASE=http://127.0.0.1:5181/ node scripts/shot.mjs 'pages/vfx.html?card' shots/share-card.png --size 1200x630
import * as T from 'three';
import { type CharacterView, type GameEvents, FIXED_DT } from '../../core/contract';
import { EventBus } from '../../core/events';
import { forwardFromYaw, v3 } from '../../core/math';
import { createStage } from '../../core/three';
import { InkWorldRenderer } from '../../render/world';
import { InkCharacterRenderer } from '../../render/characters';
import { InkPost } from '../../render/ink';
import { InkVfx } from '../../render/vfx';
import { buildRiverValley } from '../../world';
import { lettering } from './lettering';

const width = 1200, height = 630, scale = 2;
const level = buildRiverValley();
const { x, y, z } = level.spawns.player;
const street = z - .4;
const player: CharacterView = {
  id: 1, kind: 'player', pos: v3(x + 1.4, y, street - .26), vel: v3(), yaw: -1.37,
  anim: 'sprint', animTime: 0, animProgress: 0, charge: 0, comboIndex: 0,
  grounded: true, wallNormal: null, climbDir: null, height: 1.7, hp: 5, maxHp: 5, hitFlash: 0,
  invulnerable: false, awareness: 'alert', hidden: false, aim: null, targetId: null,
};
const enemy: CharacterView = {
  ...player, id: 2, kind: 'ninja', pos: v3(x - 1.1, y, street + .36), vel: v3(), yaw: 1.35, anim: 'idle',
};

async function capture() {
  const stage = createStage();
  const { camera, scene, renderer } = stage;
  const events = new EventBus<GameEvents>();
  const world = new InkWorldRenderer(), chars = new InkCharacterRenderer();
  const post = new InkPost(), vfx = new InkVfx();
  // Clear foreground grass and the pine directly behind the defender for this shot only.
  const distance = (px: number, pz: number) => Math.hypot(px - x, pz - street);
  const behindEnemy = (px: number, pz: number) => px < x && distance(px, pz) < 16;
  world.init({ ...level,
    decor: level.decor.filter(({ kind, pos }) => !(kind === 'grass' && distance(pos.x, pos.z) < 9) &&
      !(kind === 'pine' && behindEnemy(pos.x, pos.z))),
    solids: level.solids.filter(({ tag, box: { min, max } }) => tag !== 'trunk' ||
      !behindEnemy((min.x + max.x) / 2, (min.z + max.z) / 2)),
  }, scene, renderer, events);
  chars.init(scene);
  vfx.attach(events); vfx.init(scene, camera);
  renderer.setPixelRatio(scale); renderer.setSize(width, height, false);
  camera.position.set(x + .54, y + 2.12, street - 4.18);
  camera.lookAt(x - .43, y + 1.59, street);
  camera.aspect = width / height; camera.fov = 53;
  camera.updateProjectionMatrix(); camera.updateMatrixWorld();
  post.setSize(width, height, scale);
  await chars.ready;
  // The forest loads independently of the characters. Wait for the named LOD batches.
  const deadline = performance.now() + 15000;
  while (!scene.getObjectsByProperty('isInstancedMesh', true).some(m => m.name.endsWith('-mid'))) {
    if (performance.now() > deadline) throw Error('Share fixture could not load forest');
    await new Promise(requestAnimationFrame);
  }
  const endX = player.pos.x, endZ = player.pos.z, cast = [player, enemy];
  const dir = forwardFromYaw(player.yaw), cut = forwardFromYaw(-1.16), time = 5.32;
  // Run up to the cut, giving the red scarf and the clips a real motion history.
  for (let i = -42; i <= 0; i++) {
    const t = i * FIXED_DT, speed = 6.3;
    player.pos.x = endX + speed * t * dir.x; player.pos.z = endZ + speed * t * dir.z;
    player.vel = v3(speed * dir.x, 0, speed * dir.z);
    player.anim = i < -11 ? 'sprint' : 'swipe';
    player.animTime = (i < -11 ? i + 42 : i + 11) * FIXED_DT;
    player.animProgress = i < -11 ? 0 : .275 * (i + 11) / 11;
    if (i >= -5) {
      enemy.anim = 'hurt'; enemy.animTime = (i + 5) * FIXED_DT;
      enemy.animProgress = .225 * (i + 5) / 5;
      enemy.vel = v3(-3, 0, .8);
      enemy.pos.x -= .044; enemy.pos.y += .022; enemy.grounded = false;
    }
    if (i === -16) events.emit('swipe', {
      ownerId: 1, pos: v3(endX, y + 1.02, endZ), dir: cut,
      planeNormal: new T.Vector3(0, 1, 0).applyAxisAngle(cut, -.51),
      radius: 2.54, arc: 2.15, comboIndex: 0, air: false, style: 'heavy',
    });
    if (i === -3) events.emit('hit', { kind: 'swipe', pos: v3(enemy.pos.x + .15, y + 1.12, enemy.pos.z),
      dir, attackerId: 1, targetId: 2, damage: 1, killed: false, heavy: false });
    chars.sync(cast, FIXED_DT, time + t); vfx.update(FIXED_DT, cast, time + t);
  }
  world.update(camera, time, FIXED_DT, cast);
  post.render(renderer, scene, camera, time);
  // Resolve the supersampled plate before WebGL releases its back buffer. Keep the
  // still independent of future stage resizes and preserve the 2:1 safe area.
  const plate = document.createElement('canvas');
  plate.width = width; plate.height = height;
  const c = plate.getContext('2d')!;
  c.drawImage(stage.canvas, 0, 0, width, height);
  lettering(c);
  // Snap paper grain to 86 levels/channel so lossless PNG stays below 1 MB.
  const image = c.getImageData(0, 0, width, height);
  for (let i = 0; i < image.data.length; i++) image.data[i] = Math.round(image.data[i] / 3) * 3;
  c.putImageData(image, 0, 0);
  document.body.replaceChildren(plate);
  document.body.dataset.card = 'ready';
}
void capture();
