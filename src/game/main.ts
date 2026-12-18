// Integrated game entry. Owned by the captain. Wires every merged component together:
//   world (Level) + mechanics (player, enemies, boss) + renderers (world, characters, VFX, HUD).
// Components that have not landed yet fall back to stubs (see ./registry.ts), so this page always runs.
import { Camera } from '../core/camera';
import { createCanvas, pocOverlay, screenSpace } from '../core/canvas';
import type { CharacterView, GameEvents, ProjectileView } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { Input } from '../core/input';
import { Loop } from '../core/loop';
import { Sim } from '../core/sim';
import { buildHudView, spawnEnemies } from '../mechanics/shared';
import { InkCharacterRenderer } from '../render/characters';
import { InkVfx } from '../render/vfx';
import { InkHud } from '../ui';
import { components } from './registry';

const c = createCanvas();
const level = components.buildLevel();
const sim = new Sim(level);
const cam = new Camera();
cam.bounds = level.bounds;
cam.zoomMul = 1.35; // characters read better a little closer than the full 720-unit view
c.onResize((w, h) => cam.resize(w, h));
const input = new Input(window, c.canvas);
input.screenToWorld = (p) => cam.screenToWorld(p);

// --- mechanics ---------------------------------------------------------------------------------
const player = components.createPlayer(level.spawns.player);
sim.add(player); // player first: enemies see this step's player state
spawnEnemies(level, components.enemyFactories, { shuriken: components.shuriken }, (a) => sim.add(a));
cam.snapTo(player.pos);

// --- renderers ---------------------------------------------------------------------------------
const world = components.createWorldRenderer();
world.init(level);
const chars = new InkCharacterRenderer();
const vfx = new InkVfx();
const hud = new InkHud();
vfx.attach(sim.events);
hud.attach(sim.events);

// hit-stop / slow-mo requests from mechanics
let slowT = 0;
let slowScale = 1;
sim.events.on('timeScale', (e: GameEvents['timeScale']) => {
  slowScale = e.scale;
  slowT = e.duration;
});

let paused = false;
let debug = false;
const prevPos = new Map<number, { x: number; y: number }>();

const overlay = pocOverlay('River Ninja — integrated build', [
  ...components.status(),
  'Move: A/D · Jump: Space · Dodge: Shift · Sneak: C (hold)',
  'Sword: J / left click (hold to charge spin) · Shuriken: K / right click',
  'Pause: Esc/P · Debug: F1',
]);
// keep the HUD (top-left) clear
overlay.style.left = 'auto';
overlay.style.right = '12px';

const loop = new Loop({
  step(dt) {
    const i = input.sample(dt);
    if (i.pressed.pause) paused = !paused;
    if (i.pressed.debug) debug = !debug;
    if (paused) return;
    let scale = 1;
    if (slowT > 0) {
      slowT -= dt;
      scale = slowScale;
    }
    for (const a of sim.actors) prevPos.set(a.id, { x: a.pos.x, y: a.pos.y });
    sim.step(i, FIXED_DT * scale);
  },
  render(alpha, frameDt) {
    const { ctx, dpr } = c;
    const t = sim.time;
    // interpolated views
    const views: CharacterView[] = sim.actors.map((a) => {
      const v = a.view();
      const p = prevPos.get(a.id);
      if (p && !paused) v.pos = { x: p.x + (v.pos.x - p.x) * alpha, y: p.y + (v.pos.y - p.y) * alpha };
      return v;
    });
    const pv = views.find((v) => v.id === player.id);
    if (pv) cam.follow(pv.pos, pv.vel, frameDt);
    const shake = vfx.shakeOffset();
    cam.shake = { x: shake.x, y: shake.y };

    chars.update(views, paused ? 0 : frameDt);
    vfx.update(paused ? 0 : frameDt, views);
    hud.update(frameDt, buildHudView(sim.actors, sim.player, paused));

    screenSpace(ctx, dpr);
    world.drawBackground(ctx, cam, t);
    cam.apply(ctx, dpr);
    world.drawWorld(ctx, cam, t);
    vfx.drawUnder(ctx, t);
    // enemies behind the player
    for (const v of views) if (v.id !== player.id) chars.draw(ctx, v, t);
    if (pv) chars.draw(ctx, pv, t);
    const projs: ProjectileView[] = sim.projectiles.map((p) => p.view());
    for (const p of projs) chars.drawProjectile(ctx, p, t);
    vfx.drawOver(ctx, t);
    world.drawForeground(ctx, cam, t);
    if (debug) components.drawDebug(ctx, level, cam.view(), views);
    screenSpace(ctx, dpr);
    world.drawPost(ctx, cam, t);
    vfx.drawScreen(ctx, c.width, c.height, t);
    hud.draw(ctx, c.width, c.height, t);
  },
});
loop.start();
