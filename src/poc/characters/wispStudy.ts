import * as T from 'three';
import type { CharacterView, WorldRenderer } from '../../core/contract';
import { createStage } from '../../core/three';
import { pocOverlay } from '../../core/canvas';
import { InkCharacterRenderer } from '../../render/characters';
import { brushTexture } from '../../render/characters/paint';
import { InkPost } from '../../render/ink';
import { paper, shadows } from './paper';
import { maquette, wisps } from './wisp';

// Art study only. Neither the number on the sheet nor the staged poses
// specify a spawn group, weapon reach, timing or other combat rules.
const params = new URLSearchParams(location.search),
  court = params.has('court');
document.querySelectorAll('header,footer').forEach((o) => o.remove());
const stage = createStage(),
  { scene, camera, renderer } = stage;
const post = new InkPost(),
  cast = new InkCharacterRenderer();
cast.init(scene);
const brush = brushTexture();
const choices = wisps.map((style) => [maquette(style, false, brush), maquette(style, true, brush)]);
for (const pair of choices) for (const a of pair) scene.add(a.root);
const shade = shadows(scene);
for (let i = 0; i < 2; i++) {
  const s = shade[0].clone();
  scene.add(s);
  shade.push(s);
}
const origin = new T.Vector3();
let world: WorldRenderer | undefined;
let cut = params.has('cut'),
  paused = params.has('still'),
  clock = 1.76,
  spin = 0;
let mist = params.has('mist'),
  density = 0;
const help = pocOverlay('Wisp · silhouette study', [
  'Space · idle / cut',
  'Q / E · turn models',
  'C · sheet / cemetery',
  'F · dense mist in cemetery',
  'Tab · freeze motion',
]);
if (paused) help.classList.add('hidden');
function reference(boss: boolean): CharacterView {
  return {
    id: boss ? 1 : 2,
    kind: boss ? 'shogun' : 'ninja',
    boss: boss ? 'hollowRonin' : undefined,
    ninjaClass: boss ? undefined : 'phantom',
    pos: new T.Vector3(),
    vel: { x: 0, y: 0, z: 0 },
    yaw: 0,
    anim: 'idle',
    animTime: 0,
    animProgress: 0,
    comboIndex: 0,
    charge: 0,
    grounded: true,
    wallNormal: null,
    climbDir: null,
    height: boss ? 1.85 : 1.7,
    hp: 5,
    maxHp: 5,
    invulnerable: false,
    hitFlash: 0,
    awareness: 'unaware',
    hidden: false,
    aim: null,
    targetId: null,
  };
}
const phantom = reference(false),
  ronin = reference(true);
const group = court ? [ronin] : [phantom, ronin];
const slots = court ? [0, -3.23, -1.1, 1.03, 3.33] : [-4.53, -2.38, -0.23, 1.91, 4.23];
// The court is viewed from the south entrance, the paper sheet from +Z.
const direction = court ? -1 : 1;
const depths = court ? [0, -0.27, 0.51, 0.19, 0.08] : [0, 0, 0, 0, 0];
const labels = ['Phantom', ...wisps, 'Hollow Ronin'];
const captions = ['REFERENCE', 'A', 'B', 'C', 'REFERENCE'];
function setup() {
  stage.onResize((w, h, dpr) => {
    post.setSize(w, h, dpr);
    if (!court) {
      if (scene.background instanceof T.Texture) scene.background.dispose();
      scene.background = paper(w * dpr, h * dpr);
    }
    const d = court ? 6.75 : 23;
    const halfHeight = court ? Math.max(1.92, 5.58 / camera.aspect) : Math.max(1.8, 5.71 / camera.aspect);
    camera.fov = (2 * Math.atan(halfHeight / d) * 180) / Math.PI;
    camera.position.copy(origin).add(new T.Vector3(0, court ? 2.32 : 3.41, d * direction));
    camera.lookAt(origin.x, origin.y + (court ? 1.03 : 0.993), origin.z);
    camera.updateProjectionMatrix();
    render();
  });
  addEventListener('keydown', (e) => {
    if (e.code === 'Tab') e.preventDefault();
    if (e.repeat) return;
    if (e.code === 'Tab') paused = !paused;
    if (e.code === 'Space') cut = !cut;
    if (e.code === 'KeyF' && court) mist = !mist;
    if (e.code === 'KeyQ') spin -= Math.PI / 8;
    if (e.code === 'KeyE') spin += Math.PI / 8;
    if (e.code === 'KeyC') {
      const u = new URL(location.href);
      for (const [key, on] of [
        ['court', !court],
        ['cut', cut],
        ['still', paused],
        ['mist', mist],
      ] as const) {
        if (on) u.searchParams.set(key, '');
        else u.searchParams.delete(key);
      }
      location.href = u.href;
    }
    render();
  });
  let then = performance.now();
  function frame(now: number) {
    if (!paused) {
      clock += Math.min(0.06, (now - then) * 0.001);
      render();
    }
    then = now;
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
function render() {
  const z = (i: number) => origin.z + direction * depths[i];
  const x = (i: number) => origin.x + direction * (slots[i] + (cut && i > 0 && i < 4 ? 0.168 : 0));
  const yaw = spin + (court ? Math.PI : 0);
  for (const v of group) {
    const i = v === phantom ? 0 : 4;
    v.pos.x = x(i);
    v.pos.y = origin.y;
    v.pos.z = z(i);
    v.yaw = yaw + (v === phantom ? (cut ? 1.12 : 0.38) : -0.48);
    v.anim = cut ? 'attack' : 'idle';
    v.animProgress = cut ? 0.34 : 0;
    v.animTime = cut ? 0.14 : clock;
  }
  cast.sync(group, 1 / 60, clock);
  for (const [j, pair] of choices.entries()) {
    const i = j + 1;
    for (const [k, a] of pair.entries()) {
      a.root.visible = k === Number(cut);
      a.root.position.set(x(i), origin.y, z(i));
      a.root.rotation.y = yaw + (court ? -slots[i] * 0.115 : -0.157) + (cut ? 0.192 : 0);
      a.pose(clock + j * 0.67);
    }
  }
  for (const [i, s] of shade.entries()) {
    s.visible = !court || i !== 0;
    s.position.set(x(i), origin.y + 0.018, z(i));
    s.scale.setScalar(i === 4 ? 1.51 : i === 0 ? 1 : 0.79);
  }
  camera.updateMatrixWorld();
  world?.update(camera, clock, 1 / 60, group);
  // Optional readability stress test, not the level's default fog.
  if (scene.fog instanceof T.FogExp2) scene.fog.density = mist ? 0.072 : density;
  post.render(renderer, scene, camera, clock);
  const c = stage.beginOverlay(),
    w = stage.width,
    h = stage.height;
  if (!court) {
    const scale = Math.min(w / 1680, h / 640);
    c.save();
    c.scale(scale, scale);
    const width = w / scale,
      height = h / scale;
    c.fillStyle = '#ab392d';
    c.fillRect(52, 39, 43, 43);
    c.fillStyle = '#fff4df';
    c.font = '30px Georgia, serif';
    c.fillText('川', 58, 71);
    c.fillStyle = '#202738';
    c.font = '32px Georgia, serif';
    c.fillText('Wisp', 111, 71);
    c.font = '600 13px sans-serif';
    c.fillStyle = '#657078';
    c.letterSpacing = '2px';
    c.fillText('HOLLOW RONIN    /    SPIRIT STUDIES', 206, 69);
    c.textAlign = 'right';
    c.fillStyle = '#943b35';
    c.fillText(cut ? '02    /    STRIKE' : '01    /    IDLE', width - 54, 69);
    c.fillStyle = '#39404b42';
    c.fillRect(52, 98, width - 104, 1);
    c.textAlign = 'center';
    for (const [i, name] of labels.entries()) {
      const u = (0.5 + 0.5 * new T.Vector3(slots[i], 0, 0).project(camera).x) * width;
      c.letterSpacing = '2px';
      c.font = 'bold 13px sans-serif';
      c.fillStyle = i % 4 ? '#aa3728' : '#69717a';
      c.fillText(captions[i], u, height - 87);
      c.letterSpacing = '0px';
      c.font = '27px Georgia, serif';
      c.fillStyle = i % 4 ? '#1c2535' : '#535460';
      c.fillText(name, u, height - 51);
    }
    c.restore();
  }
  document.body.dataset.pose = cut ? 'cut' : 'idle';
}
async function start() {
  if (court) {
    const [{ InkWorldRenderer }, { buildJourney }] = await Promise.all([
      import('../../render/world'),
      import('../../world/ascent/journey'),
    ]);
    const level = buildJourney(),
      spawn = level.spawns.enemies.find((v) => v.boss === 'hollowRonin')!;
    // Open strip between the two rows of graves.
    origin.copy(spawn.pos);
    origin.x += 1.5;
    origin.z -= 12.74;
    const valley = new InkWorldRenderer();
    world = valley;
    valley.init(level, scene, renderer);
    await valley.ready;
    if (scene.fog instanceof T.FogExp2) density = scene.fog.density;
  }
  await cast.ready;
  setup();
}
void start();
