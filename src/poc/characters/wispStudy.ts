import * as T from 'three';
import type { WorldRenderer } from '../../core/contract';
import { createStage } from '../../core/three';
import { pocOverlay } from '../../core/canvas';
import { InkCharacterRenderer } from '../../render/characters';
import { InkPost } from '../../render/ink';
import { paper, shadows } from './paper';
import { charge, frames, replay, spirit } from './wisp';

// All figures, including the Wisp, go through the real game renderer.
const params = new URLSearchParams(location.search);
const court = params.has('court');
let angle = params.has('side') ? 1 : params.has('rear') ? 2 : 0;
let step = Number(params.get('step')) || 0;
if (!frames[step]) step = 0;
let paused = params.has('still'),
  mist = params.has('mist'),
  spin = 0,
  clock = 1.76;
let playingSince: number | undefined;
document.querySelectorAll('header,footer').forEach((o) => o.remove());
const stage = createStage(),
  { scene, camera, renderer } = stage;
const post = new InkPost(),
  cast = new InkCharacterRenderer();
cast.init(scene);
const shade = shadows(scene);
for (let i = 0; i < 2; i++) {
  const s = shade[0].clone();
  scene.add(s);
  shade.push(s);
}
const origin = new T.Vector3();
let world: WorldRenderer | undefined,
  density = 0;
const help = pocOverlay('Paper Vow · charge', [
  'R · lineup / side / behind player',
  'Space · next pose',
  'X · replay charge',
  'Q / E · turn lineup',
  'C · paper / cemetery',
  'F · dense cemetery mist',
  'Tab · freeze motion',
]);
if (paused) help.classList.add('hidden');
const phantom = spirit(1),
  ronin = spirit(2),
  player = spirit(3);
phantom.ninjaClass = 'phantom';
ronin.kind = 'shogun';
ronin.boss = 'hollowRonin';
ronin.ninjaClass = undefined;
ronin.height = 1.85;
player.kind = 'player';
player.ninjaClass = undefined;
const wisps = [spirit(4), spirit(5), spirit(6)];
const lineup = [phantom, ...wisps, ronin];
const group = court ? lineup.slice(1) : lineup;
const duel = [player, wisps[0]];
const slots = court ? [0, -3.58, -1.31, 0.69, 3.57] : [-4.53, -2.38, -0.23, 1.91, 4.23];
const depths = court ? [0, 0.12, 0.13, 0.51, 0.08] : [0, 0, 0, 0, 0];
const dir = court ? -1 : 1,
  base = court ? Math.PI : 0;
function setup() {
  stage.onResize((w, h, dpr) => {
    post.setSize(w, h, dpr);
    if (!court) {
      if (scene.background instanceof T.Texture) scene.background.dispose();
      scene.background = paper(w * dpr, h * dpr);
    }
    render();
  });
  addEventListener('keydown', (e) => {
    if (e.code === 'Tab') e.preventDefault();
    if (e.repeat) return;
    if (e.code === 'Tab') paused = !paused;
    if (e.code === 'Space') {
      playingSince = undefined;
      step = (step + 1) % (angle ? frames.length : 3);
    }
    if (e.code === 'KeyR') {
      angle = (angle + 1) % 3;
      step = 0;
      if (!angle) playingSince = undefined;
    }
    if (e.code === 'KeyX') {
      angle ||= 1;
      playingSince = clock;
      paused = false;
    }
    if (e.code === 'KeyF' && court) mist = !mist;
    if (e.code === 'KeyQ') spin -= Math.PI / 8;
    if (e.code === 'KeyE') spin += Math.PI / 8;
    if (e.code === 'KeyC') {
      const u = new URL(location.href);
      for (const [key, on] of [
        ['court', !court],
        ['still', paused],
        ['mist', mist],
        ['side', angle === 1],
        ['rear', angle === 2],
      ] as const) {
        if (on) u.searchParams.set(key, '');
        else u.searchParams.delete(key);
      }
      u.searchParams.set('step', String(step));
      location.href = u.href;
      return;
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
const rows = [
  [1, 2, 4],
  [0, 3, 5],
  [6, 0, 7],
];
function render() {
  const row = rows[step % rows.length];
  if (!angle) {
    const d = court ? 6.75 : 23;
    const halfHeight = court ? Math.max(1.92, 5.58 / camera.aspect) : Math.max(1.8, 5.71 / camera.aspect);
    camera.fov = (2 * Math.atan(halfHeight / d) * 180) / Math.PI;
    camera.position.set(origin.x, origin.y + (court ? 2.32 : 3.41), origin.z + d * dir);
    camera.lookAt(origin.x, origin.y + 1.03, origin.z);
    for (const [i, v] of lineup.entries()) {
      if (v.ninjaClass === 'wisp') charge(v, row[i - 1]);
      else v.animTime = clock;
      v.pos.x = origin.x + dir * slots[i];
      v.pos.y = origin.y;
      v.pos.z = origin.z + dir * depths[i];
      v.yaw = base + spin + (i === 0 ? 0.38 : i === 4 ? -0.48 : court ? -slots[i] * 0.115 : -0.145);
    }
  } else {
    const enemy = wisps[0];
    if (playingSince !== undefined) step = replay(enemy, (clock - playingSince) * 60);
    else charge(enemy, step);
    const z = enemy.pos.z;
    enemy.pos.x = origin.x;
    enemy.pos.y = origin.y;
    enemy.pos.z = origin.z + dir * z;
    enemy.yaw = base;
    player.pos.x = origin.x;
    player.pos.y = origin.y;
    player.pos.z = origin.z + dir * 1.2;
    player.yaw = base + Math.PI;
    player.animTime = clock;
    if (angle === 1) {
      camera.fov = 34;
      camera.position.set(origin.x + dir * 3.94, origin.y + 1.81, enemy.pos.z + 2.78 * dir);
      camera.lookAt(origin.x, origin.y + 1.04, enemy.pos.z + 0.33 * dir);
    } else {
      camera.fov = 41;
      camera.position.set(origin.x + dir * 1.95, origin.y + 1.83, origin.z + dir * 3.92);
      camera.lookAt(origin.x, origin.y + 1.02, origin.z + dir * 0.57);
    }
  }
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  const views = angle ? duel : group;
  for (const [i, s] of shade.entries()) {
    const v = views[i];
    s.visible = !!v;
    if (!v) continue;
    s.position.set(v.pos.x, v.pos.y + 0.018, v.pos.z);
    s.scale.setScalar(v === ronin ? 1.51 : v.ninjaClass === 'wisp' ? 0.72 : 1);
  }
  cast.sync(views, 1 / 60, clock);
  world?.update(camera, clock, 1 / 60, views);
  if (scene.fog instanceof T.FogExp2) scene.fog.density = mist ? 0.072 : density;
  post.render(renderer, scene, camera, clock);
  const c = stage.beginOverlay(),
    w = stage.width,
    h = stage.height;
  if (!court) {
    const scale = Math.min(w / (angle ? 860 : 1680), h / 640);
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
    c.fillText('Paper Vow', 111, 71);
    c.font = '600 13px sans-serif';
    c.fillStyle = '#657078';
    c.letterSpacing = '2px';
    c.fillText(angle ? (angle === 1 ? 'SIDE' : 'PLAYER') : 'HOLLOW RONIN    /    WISP', 291, 69);
    c.textAlign = 'right';
    c.fillStyle = '#943b35';
    c.fillText(
      angle ? frames[step][2].toUpperCase() : ['THE CHARGE', 'THE CUT', 'THE SPIRIT'][step % 3],
      width - 54,
      69,
    );
    c.fillStyle = '#39404b42';
    c.fillRect(52, 98, width - 104, 1);
    c.textAlign = 'center';
    if (!angle)
      for (const [i, name] of ['Phantom', ...row.map((j) => frames[j][2]), 'Hollow Ronin'].entries()) {
        const u = (0.5 + 0.5 * new T.Vector3(slots[i], 0, 0).project(camera).x) * width;
        c.letterSpacing = '2px';
        c.font = 'bold 13px sans-serif';
        c.fillStyle = i % 4 ? '#aa3728' : '#69717a';
        c.fillText(i % 4 ? 'WISP' : 'REFERENCE', u, height - 87);
        c.letterSpacing = '0px';
        c.font = '27px Georgia, serif';
        c.fillStyle = i % 4 ? '#1c2535' : '#535460';
        c.fillText(name, u, height - 51);
      }
    c.restore();
  }
  document.body.dataset.pose = `${angle}:${step}`;
}
async function start() {
  if (court) {
    const [{ InkWorldRenderer }, { buildJourney }] = await Promise.all([
      import('../../render/world'),
      import('../../world/ascent/journey'),
    ]);
    const level = buildJourney(),
      spawn = level.spawns.enemies.find((v) => v.boss === 'hollowRonin')!;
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
