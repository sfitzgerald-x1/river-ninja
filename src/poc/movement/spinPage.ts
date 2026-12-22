// THE AIR SPIN DEMO (pages/movement.html?demo=spin): flat ground, a height pole marked every metre, three earth banks, a live
// readout of his feet, and a switch between today's rule and two proposals. The switch exists on this page only (spinDemo.ts).
// &rule=today|spin|both picks the first rule; &auto=1 plays its best sequence once; &freeze=1 stops at the top of that jump.
// ?demo=spin&picture=1: three real players side by side, each frozen at the top of its own scripted jump.
import * as T from 'three';
import { ThirdPersonCamera } from '../../core/camera';
import { pocOverlay } from '../../core/canvas';
import type { CharacterView, InputState } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { GreyboxWorld } from '../../core/greybox';
import { emptyInput, Input } from '../../core/input';
import { Loop } from '../../core/loop';
import type { Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { createStage } from '../../core/three';
import { createPlayer } from '../../mechanics/player';
import { InkCharacterRenderer } from '../../render/characters';
import { InkVfx } from '../../render/vfx';
import { AirPeak, BANK, BANKS, BEST, PICTURE, RULES, scriptInput, scriptStart, spinKit, spinLevel, type SpinRule } from './spinDemo';

const params = new URLSearchParams(location.search);
const picture = params.get('picture') === '1';
const stage = createStage();
const level = spinLevel(!picture);
const ground = new GreyboxWorld();
ground.init(level, stage.scene, stage.renderer);
const chars = new InkCharacterRenderer();
chars.init(stage.scene);
const INK = '#17150f';
const RED = '#b3261b';

/** A height pole: a band a metre, dark and light in turn. Drawn only: nothing stands there for him to touch. */
function pole(x: number, z: number, top = 8): void {
  for (let y = 0; y < top; y++) {
    const m = new T.Mesh(new T.CylinderGeometry(0.07, 0.07, 1, 12), new T.MeshLambertMaterial({ color: y % 2 ? 0xf4efe2 : 0x2b2822 }));
    m.position.set(x, y + 0.5, z);
    stage.scene.add(m);
  }
}
const label = (ctx: CanvasRenderingContext2D, text: string, x: number, y: number, font: string, color = INK, align: CanvasTextAlign = 'left') => {
  ctx.font = font;
  ctx.textAlign = align;
  ctx.lineWidth = 5;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(244,239,226,0.95)';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
};
function poleMarks(ctx: CanvasRenderingContext2D, x: number, z: number, size: number, gap = 0.75): void {
  for (let y = 0; y <= 8; y++) {
    const p = stage.project({ x, y, z });
    if (p.visible) label(ctx, `${y} m`, p.x + size * gap, p.y + size * 0.35, `600 ${size}px system-ui, sans-serif`);
  }
}
/** A marked height: a bar across the pole, its label on the side away from the metre numbers. */
function poleLine(ctx: CanvasRenderingContext2D, x: number, z: number, y: number, text: string, color: string): void {
  const p = stage.project({ x, y, z });
  if (!p.visible) return;
  ctx.strokeStyle = color;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(p.x - 26, p.y);
  ctx.lineTo(p.x + 10, p.y);
  ctx.stroke();
  label(ctx, text, p.x - 32, p.y + 5, '700 16px system-ui, sans-serif', color, 'right');
}
const modelsReady = (): boolean => {
  let found = false;
  stage.scene.traverse((o) => { if ((o as T.SkinnedMesh).isSkinnedMesh) found = true; });
  return found;
};

function playable(): void {
  let rule: SpinRule = 'today';
  const kit = spinKit(() => rule);
  const sim = new Sim(level);
  const player = createPlayer({ spawn: { ...level.spawns.player }, yaw: 0, combat: kit.combat });
  sim.add(player);
  const cam = new ThirdPersonCamera();
  const input = new Input(stage.canvas);
  input.camera = cam;
  cam.snap(player.pos, 0);
  const vfx = new InkVfx();
  vfx.attach(sim.events);
  vfx.init(stage.scene, stage.camera);
  const at = { x: 1.3, z: 0 }; // level with the start: further off, perspective would set his feet against the wrong mark
  pole(at.x, at.z);

  const help = pocOverlay('Air spin: how high should it lift him?', [
    'First <b>click the view</b> once: that click only captures the mouse.',
    '<b>Rule A, two spins.</b> Stand still. Hold the <b>left mouse button</b> about half a second, press and hold <b>Space</b>, let go of the mouse just as you leave the ground; about 0.6 s later press <b>Space</b> again and hold it.',
    'For the full height, press the mouse again with that second <b>Space</b>, hold about 0.35 s and let go.',
    'To land on a bank: start 1 to 2 m from it and hold <b>W</b> once you are in the air.',
    'The red arrow on the pole is the height of your feet; the marks are 3.8 m (plain double jump) and 6.4 m (two spins, rule A).',
    '<b>1 / 2 / 3</b>: switch to rule A / B / C',
    '<b>R</b>: back to the start',
    '<b>V</b>: watch the best sequence found for the active rule',
    '<b>W A S D</b> move, mouse looks, as in the game',
  ]);
  // both panels sit in the lower corners: the pole's marks and the banks' heights are in the upper half of the view
  help.style.top = 'auto';
  help.style.bottom = '12px';
  const panel = document.createElement('div');
  panel.style.cssText = `position:fixed;left:12px;bottom:12px;width:330px;padding:12px 16px;background:rgba(244,239,226,.94);color:${INK};font:14px/1.4 system-ui,sans-serif;border:1px solid rgba(23,21,15,.25);border-radius:6px;z-index:10;user-select:none`;
  panel.innerHTML = `
    <div id="active" style="font-size:18px;font-weight:700"></div>
    <div style="margin-top:6px">Highest this jump</div>
    <div id="peak" style="font-size:36px;line-height:1.1;font-weight:700;color:${RED}">0.00 m</div>
    <div style="margin:4px 0 10px">Your best under this rule: <b id="best">0.00 m</b><br>Feet now: <b id="now">0.0 m</b></div>
    <div id="rules"></div>
    <div style="margin-top:8px"><b>Keys for this rule's best height:</b> <span id="keys"></span></div>`;
  document.body.appendChild(panel);
  const el = (id: string) => panel.querySelector<HTMLElement>(`#${id}`)!;
  const air = new AirPeak();
  let auto = NaN;
  let autoWaiting = params.get('auto') === '1';
  const freeze = params.get('freeze') === '1';
  let reset = false;
  const setRule = (r: SpinRule) => {
    rule = r;
    air.clear();
    el('active').textContent = `Rule ${RULES.find((q) => q.id === r)!.name} is on`;
    el('keys').textContent = RULES.find((q) => q.id === r)!.keys;
    el('rules').innerHTML = RULES.map((q, i) => `<button data-r="${q.id}" tabindex="-1" style="display:block;width:100%;text-align:left;margin:4px 0;padding:6px 10px;font:inherit;cursor:pointer;border-radius:4px;border:1px solid rgba(23,21,15,.35);background:${q.id === r ? INK : 'transparent'};color:${q.id === r ? '#f4efe2' : INK}"><b>${q.name}</b> (key ${i + 1}) &nbsp;${q.label}. <b>Best found: ${q.best.toFixed(2)} m</b></button>`).join('');
  };
  el('rules').addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-r]'); if (b) setRule(b.dataset.r as SpinRule); });
  setRule(RULES.find((r) => r.id === params.get('rule'))?.id ?? 'today');
  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    const n = ['Digit1', 'Digit2', 'Digit3'].indexOf(e.code);
    if (n >= 0) setRule(RULES[n].id);
    if (e.code === 'KeyR') reset = true;
    if (e.code === 'KeyV' && Number.isNaN(auto) && player.motor.grounded) auto = scriptStart(BEST[rule]);
  });

  let prev: Vec3 = { ...player.pos };
  let script = BEST[rule];
  const loop = new Loop({
    step() {
      let i: InputState = input.sample();
      if (reset) {
        reset = false;
        auto = NaN;
        player.respawn({ ...level.spawns.player }, sim.context(emptyInput(), FIXED_DT));
        cam.snap(player.pos, 0);
      }
      if (autoWaiting && modelsReady()) {
        autoWaiting = false;
        auto = scriptStart(BEST[rule]) - 30;
      }
      if (!Number.isNaN(auto)) {
        if (auto <= 0) script = BEST[rule];
        i = scriptInput(script, auto, player, cam.yaw);
        if (++auto > 20 && player.motor.grounded) auto = NaN;
      }
      prev = { ...player.pos };
      sim.step(i, FIXED_DT);
      air.step(player.pos.y, player.motor.grounded);
      if (freeze && auto > script.double + 5 && player.vel.y <= 0 && !loop.paused) {
        loop.paused = true;
        console.log(`frozen at the top: ${air.peak.toFixed(2)}`);
      }
    },
    render(alpha, dt) {
      const look = input.takeLook(dt);
      cam.look(look.x, look.y);
      cam.zoom(input.takeWheel());
      const v = player.view();
      v.pos = { x: prev.x + (v.pos.x - prev.x) * alpha, y: prev.y + (v.pos.y - prev.y) * alpha, z: prev.z + (v.pos.z - prev.z) * alpha };
      cam.shake = vfx.shakeOffset();
      cam.follow(v.pos, dt, sim.physics);
      stage.applyCamera(cam);
      const views: CharacterView[] = [v];
      chars.sync(views, dt, sim.time);
      chars.syncProjectiles(sim.projectiles.map((p) => p.view()), dt, sim.time);
      vfx.update(dt, views, sim.time);
      stage.renderer.render(stage.scene, stage.camera);
      const ctx = stage.beginOverlay();
      vfx.drawScreen(ctx, stage.width, stage.height, sim.time, stage.project);
      poleMarks(ctx, at.x, at.z, 15, 1.9);
      poleLine(ctx, at.x, at.z, 3.8, '3.8 m', INK);
      poleLine(ctx, at.x, at.z, 6.4, '6.4 m', RED);
      // his feet's height on the pole, right from wherever he is
      const feet = stage.project({ x: at.x, y: Math.max(0, v.pos.y), z: at.z });
      if (feet.visible) {
        ctx.fillStyle = RED;
        ctx.beginPath();
        ctx.moveTo(feet.x + 5, feet.y);
        ctx.lineTo(feet.x + 24, feet.y - 9);
        ctx.lineTo(feet.x + 24, feet.y + 9);
        ctx.fill();
      }
      for (const b of BANKS) {
        const p = stage.project({ x: b.x, y: b.h + 0.7, z: BANK.z0 });
        if (p.visible) label(ctx, `${b.h} m`, p.x, p.y, '700 24px system-ui, sans-serif', INK, 'center');
      }
      el('now').textContent = `${Math.max(0, v.pos.y).toFixed(1)} m`;
      el('peak').textContent = `${air.peak.toFixed(2)} m`;
      el('best').textContent = `${air.best.toFixed(2)} m`;
    },
  });
  loop.start();
}

function drawPicture(): void {
  // (the camera looks along +Z, so the screen's left is +X)
  const cols = PICTURE.map((c, i) => {
    const sim = new Sim(spinLevel());
    const player = createPlayer({ spawn: { x: 0, y: 0, z: 0 }, yaw: Math.PI, combat: spinKit(() => 'today').combat });
    sim.add(player);
    // a dry run finds the tick of the highest point; the drawn run then stops there
    const jump = () => { player.respawn({ x: 0, y: 0, z: 0 }, sim.context(emptyInput(), FIXED_DT)); };
    jump();
    let top = 0, topAt = 0;
    for (let t = scriptStart(c.script); t < 150; t++) {
      sim.step(scriptInput(c.script, t, player, Math.PI), FIXED_DT);
      if (player.pos.y > top) { top = player.pos.y; topAt = t; }
    }
    jump();
    return { ...c, sim, player, top, topAt, t: scriptStart(c.script), x: 6 - 6 * i, path: [] as number[] };
  });
  for (const c of cols) pole(c.x + 1.25, 0);
  const eye = { x: 0, y: 2.35, z: -27 };
  stage.camera.fov = 28.5;
  let settle = 0;
  // (several steps a frame: a headless renderer draws about one frame a second)
  const STEPS = 5;
  const frame = () => {
    const ready = modelsReady();
    let running = false;
    if (ready) for (let n = 0; n < STEPS; n++) for (const c of cols) if (c.t <= c.topAt) {
      c.sim.step(scriptInput(c.script, c.t, c.player, Math.PI), FIXED_DT);
      c.t++;
      c.path.push(c.player.pos.y);
      running = true;
    }
    if (ready && !running) settle++;
    stage.camera.position.set(eye.x, eye.y, eye.z);
    stage.camera.lookAt(0, eye.y, 0);
    stage.camera.updateProjectionMatrix();
    const views = cols.map((c, i) => {
      const v = c.player.view();
      v.id = 101 + i;
      v.pos = { x: v.pos.x + c.x, y: v.pos.y, z: v.pos.z };
      return v;
    });
    chars.sync(views, FIXED_DT, performance.now() / 1000);
    stage.renderer.render(stage.scene, stage.camera);
    const ctx = stage.beginOverlay();
    const W = stage.width, H = stage.height;
    const line = (y: number, text: string, color: string) => {
      const a = stage.project({ x: 9.4, y, z: 0 }), b = stage.project({ x: -9.4, y, z: 0 });
      ctx.save();
      ctx.setLineDash([10, 8]);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.restore();
      label(ctx, text, W - 16, a.y - 8, '600 18px system-ui, sans-serif', color, 'right');
    };
    line(3.8, '3.8 m', INK);
    line(6.4, '6.4 m', RED);
    for (const c of cols) {
      poleMarks(ctx, c.x + 1.25, 0, 14);
      ctx.fillStyle = 'rgba(23,21,15,.28)';
      for (let k = Math.max(0, -scriptStart(c.script)); k < c.path.length; k += 3) { const p = stage.project({ x: c.x, y: c.path[k], z: 0 }); ctx.beginPath(); ctx.arc(p.x, p.y, 3, 0, 7); ctx.fill(); }
      const f = stage.project({ x: c.x, y: c.player.pos.y, z: 0 });
      ctx.strokeStyle = RED;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(f.x - 48, f.y);
      ctx.lineTo(f.x + 48, f.y);
      ctx.stroke();
    }
    const panelY = stage.project({ x: 0, y: 0, z: 0 }).y + 34;
    ctx.fillStyle = 'rgba(244,239,226,.97)';
    ctx.fillRect(0, panelY, W, H - panelY);
    for (const c of cols) {
      const x = stage.project({ x: c.x, y: 0, z: 0 }).x;
      const left = x - 205;
      ctx.fillStyle = INK;
      ctx.textAlign = 'left';
      ctx.font = '700 23px system-ui, sans-serif';
      ctx.fillText(c.title, left, panelY + 36);
      ctx.fillStyle = RED;
      ctx.font = '700 32px system-ui, sans-serif';
      ctx.fillText(`Feet at ${c.top.toFixed(2)} m`, left, panelY + 74);
      ctx.fillStyle = INK;
      ctx.font = '17px system-ui, sans-serif';
      c.keys.forEach((k, n) => ctx.fillText(`${n + 1}. ${k}`, left, panelY + 106 + n * 25));
    }
    label(ctx, 'How high the sword spin lifts him, as the game is today', 24, 40, '700 26px system-ui, sans-serif');
    if (settle === 4) console.log(`picture ready: ${cols.map((c) => c.player.pos.y.toFixed(2)).join(', ')}`);
    requestAnimationFrame(frame);
  };
  frame();
}

if (picture) drawPicture();
else playable();
