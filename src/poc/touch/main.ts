import { ThirdPersonCamera } from '../../core/camera';
import { pocOverlay } from '../../core/canvas';
import { ABILITY_ORDER, ACTIONS, type AbilityView } from '../../core/contract';
import { Input } from '../../core/input';
import { Loop } from '../../core/loop';
import { Sim } from '../../core/sim';
import { makeTestLevel } from '../../core/testLevel';
import { createStage } from '../../core/three';
import { createCombatKit } from '../../mechanics/combat';
import { createNinja } from '../../mechanics/enemies';
import { createHeavy } from '../../mechanics/heavy';
import { createPlayer } from '../../mechanics/player';
import { buildHudView } from '../../mechanics/shared/enemy';
import { InkCharacterRenderer } from '../../render/characters';
import { InkWorldRenderer } from '../../render/world';
import { createTouchControls } from '../../ui/touch';
import './style.css';

// A quiet stretch of the test river. ?target adds a sentry facing away for the context action.
const stage = createStage();
const level = makeTestLevel();
level.backdrop.fog = 0.026;
level.backdrop.sunDir = { x: 0, y: 0.26, z: 1 };
// Remove the elevated test range together with its grass, checkpoint and fort.
level.solids = level.solids.filter(s => s.box.min.z < 70);
level.zones = level.zones.filter(z => z.box.min.z < 70);
level.decor = level.decor.filter(d => d.pos.z < 70);
level.forts = [];
level.spawns.player = { x: -1, y: 0, z: 34 };
level.checkpoints = [{ id: 1, pos: level.spawns.player }];
level.decor.push(
  { id: 8, kind: 'torii', pos: { x: -1, y: 0, z: 42 }, yaw: 0, scale: 1, seed: 8 },
  { id: 9, kind: 'maple', pos: { x: 2.3, y: 0, z: 41 }, yaw: 1, scale: 0.9, seed: 9 },
  { id: 10, kind: 'pine', pos: { x: -5, y: 0, z: 41 }, yaw: 0, scale: 1.2, seed: 10 },
  { id: 11, kind: 'pine', pos: { x: -4, y: 0, z: 58 }, yaw: 0, scale: 1.3, seed: 11 },
  { id: 12, kind: 'pine', pos: { x: -6, y: 0, z: 60 }, yaw: 1, scale: 0.9, seed: 12 },
  { id: 13, kind: 'maple', pos: { x: 3, y: 0, z: 60 }, yaw: 0, scale: 1, seed: 13 },
);
for (let i = 0; i < 44; i++) {
  const x = -1 + (i % 2 ? 1 : -1) * (2.4 + (i * 3.3) % 11);
  const z = 36 + (i * 2.1) % 7;
  level.decor.push({ id: 14 + i, kind: i % 7 ? 'grass' : 'rock', pos: { x, y: 0, z }, yaw: i, scale: i % 7 ? 1.25 : 0.65, seed: i });
}
const sim = new Sim(level);
const kit = createCombatKit();
const player = createPlayer({ spawn: level.spawns.player, yaw: 0, combat: kit.combat });
sim.add(player);
const params = new URLSearchParams(location.search);
if (params.has('heavy')) {
  sim.add(createHeavy({ id: 901, kind: 'ninja', class: 'heavy', groupId: 1, pos: { x: -2.3, y: 0, z: 38 }, yaw: 0 }, level, kit));
} else if (params.has('target')) {
  sim.add(createNinja({ id: 900, kind: 'ninja', groupId: 1, pos: { x: -1.6, y: 0, z: 35.3 }, yaw: 0 }, level, kit));
}
const camera = new ThirdPersonCamera();
camera.pitch = -0.115;
camera.snap(player.pos, 0);
const input = new Input(stage.canvas);
input.camera = camera;
const touch = createTouchControls(input, stage.canvas);
const world = new InkWorldRenderer();
world.init(level, stage.scene, stage.renderer);
const characters = new InkCharacterRenderer();
characters.init(stage.scene);

// Optional controls preview, not gameplay tuning. Only the dojo synthesizes HUD timers.
const preview: AbilityView[] | undefined = params.has('abilities') ? ABILITY_ORDER.map(id => ({
  id, unlocked: true, cooldown: 0, cooldownMax: id === 'berserk' ? 30 : id === 'phase' ? 10 : 6,
  charges: id === 'fire' ? 3 : id === 'phase' ? 1 : undefined,
  chargesMax: id === 'fire' ? 3 : id === 'phase' ? 1 : undefined,
})) : undefined;
const guide = document.getElementById('guide')!;
const help = pocOverlay('Touch controls', [
  'Left: drag to move. Push to the rim or push twice to sprint.',
  'Right: drag to look, tap to slash or hold and release to spin.',
  'Move to aim a light strike. Tap the sword for Heavy. Light, light, Heavy launches.',
  'Arrows: jump ↑ and dodge →. Tap the numbered star to throw a shuriken.',
  'Closed eye: toggle sneak. Target: lock on. Tap the right side to assassinate when prompted.',
  'Gold seals: Berserk protects for 5 s. Tap Fire for a blast (3 charges).',
  'Phase: push the stick to teleport (½), or stay still for invisibility (1). Preview shows timers only.',
]);
help.querySelector('.hint')!.innerHTML = '<a href="?heavy&abilities">Samurai</a> · <a href="?target">Sentry</a> · <a href="?abilities">Abilities</a> · <a href="?">Reset</a> · <a href="../index.html">All builds</a>';
help.id = 'help';
help.classList.toggle('hidden', touch.active);
const syncGuide = () => guide.setAttribute('aria-expanded', String(!help.classList.contains('hidden')));
syncGuide();
guide.onclick = () => { help.classList.toggle('hidden'); syncGuide(); };
window.addEventListener('keydown', syncGuide);

const move = document.getElementById('move')!, held = document.getElementById('held')!;
const look = document.getElementById('look')!, last = document.getElementById('last')!;
const loop = new Loop({
  step(dt) {
    const state = input.sample(dt);
    sim.step(state, dt);
    if (preview) {
      const [berserk, fire, phase] = preview;
      for (const a of preview) {
        if (a.active) a.active = Math.max(0, a.active - dt);
        if (a.cooldown <= 0) continue;
        a.cooldown = Math.max(0, a.cooldown - dt);
        if (!a.cooldown && a.charges !== undefined && a.chargesMax) {
          a.charges = Math.min(a.chargesMax, a.charges + 1);
          if (a.charges < a.chargesMax) a.cooldown = a.cooldownMax;
        }
      }
      if (state.pressed.ability1 && !berserk.cooldown) {
        berserk.active = 5;
        berserk.cooldown = berserk.cooldownMax;
      }
      if (state.pressed.ability2 && fire.charges) {
        fire.charges--;
        fire.cooldown ||= fire.cooldownMax;
      }
      if (state.pressed.ability3 && phase.charges) {
        if (state.move.x || state.move.y) phase.charges -= 0.5;
        else if (phase.charges === 1) {
          phase.charges = 0;
          phase.active = 5;
        }
        phase.cooldown ||= phase.cooldownMax;
      }
      if (state.pressed.attack || state.pressed.throw || state.pressed.ability2) phase.active = 0;
    }
    const vector = `${state.move.x.toFixed(2)}, ${state.move.y.toFixed(2)}`;
    if (move.textContent !== vector) move.textContent = vector;
    const actions = ACTIONS.filter(a => state.down[a]).join(' + ') || '—';
    if (held.textContent !== actions) held.textContent = actions;
    for (const a of ACTIONS) if (state.pressed[a]) last.textContent = a;
  },
  render(_, dt) {
    const delta = input.takeLook(dt);
    if (delta.x || delta.y) {
      look.textContent = `${Math.round(delta.x)}, ${Math.round(delta.y)}`;
    }
    camera.look(delta.x, delta.y);
    camera.follow(player.pos, dt, sim.physics, { shoulderOffset: 0.25 });
    stage.applyCamera(camera);
    const hud = buildHudView(sim.actors, player);
    if (preview) hud.abilities = preview;
    const views = sim.actors.map(a => a.view());
    hud.player = views[0]; // the dojo adds the player first
    touch.update(hud, views);
    characters.sync(views, dt, sim.time);
    characters.syncProjectiles(sim.projectiles.map(p => p.view()), dt, sim.time);
    world.update(stage.camera, sim.time, dt);
    stage.renderer.render(stage.scene, stage.camera);
  },
});
loop.start();
