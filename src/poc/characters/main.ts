import { createCanvas, pocOverlay, screenSpace } from '../../core/canvas';
import {
  BODY_SIZE,
  CROUCH_HEIGHT,
  type AnimState,
  type CharacterKind,
  type CharacterView,
  type Facing,
} from '../../core/contract';
import { clamp } from '../../core/math';
import { InkCharacterRenderer } from '../../render/characters';
import { paper, shadow } from './paper';
import './style.css';

const stage = createCanvas(),
  c = stage.ctx;
const cast = new InkCharacterRenderer();
const states: AnimState[] = [
  'idle',
  'walk',
  'run',
  'sprint',
  'jump',
  'doubleJump',
  'fall',
  'land',
  'skid',
  'crouch',
  'sneak',
  'slide',
  'wallSlide',
  'wallRun',
  'wallJump',
  'climb',
  'ledgeHang',
  'mantle',
  'vault',
  'waterSkip',
  'dodge',
  'airDash',
  'swipe',
  'airSwipe',
  'chargeWindup',
  'chargeSpin',
  'throw',
  'assassinate',
  'windup',
  'attack',
  'sweep',
  'slam',
  'thrust',
  'recover',
  'suspicious',
  'alerted',
  'hurt',
  'stagger',
  'dead',
  'assassinated',
];
const bossStates = new Set<AnimState>([
  'idle',
  'walk',
  'windup',
  'attack',
  'sweep',
  'slam',
  'thrust',
  'recover',
  'stagger',
  'hurt',
  'dead',
]);
const label = (s: string) => s.replace(/([A-Z])/g, ' $1').replace(/^./, (x) => x.toUpperCase());
const byId = (id: string) => document.getElementById(id)!;
const select = byId('state') as HTMLSelectElement,
  charge = byId('charge') as HTMLInputElement;
const names = [...byId('names').querySelectorAll('div')];
const help = pocOverlay('Characters & scarf', [
  '← / → · Cycle poses &nbsp; F · Flip &nbsp; Space · Pause',
  'R · Run across &nbsp; J · Jump on the run &nbsp; + / − · Zoom',
  '[ / ] · Charge &nbsp; C · Spin &nbsp; T · Throw &nbsp; S · Swipe combo',
  'V · Toggle ghost &nbsp; G · Toggle hidden &nbsp; X · Hit flash',
]);
help.classList.add('hidden');
for (const s of states) select.add(new Option(label(s), s));
let state: AnimState = 'sprint',
  facing: Facing = 1,
  paused = false,
  run = false,
  zoom = 1;
let hidden = false,
  ghost = false,
  flash = 0,
  elapsed = 0,
  jump = -1,
  clock = 0;
let floor = 0,
  backing: HTMLCanvasElement,
  prev = performance.now();
stage.onResize((w, h) => {
  floor = h * (w <= 660 || h <= 540 ? 0.54 : 0.62);
  backing = paper(w, h, floor, stage.dpr);
});
function controls() {
  select.value = state;
  select.disabled = run;
  byId('pause').textContent = paused ? 'Play' : 'Pause';
  byId('zoom').textContent = `${Math.round(zoom * 100)}%`;
  byId('run').setAttribute('aria-pressed', String(run));
  byId('run').textContent = run ? 'Lineup' : 'Run across';
}
function show(s: AnimState) {
  state = s;
  run = false;
  elapsed = 0;
  controls();
}
function change(d: number) {
  show(states[(states.indexOf(state) + states.length + d) % states.length]);
}
function adjust(amount: number) {
  zoom = clamp(zoom + amount, 0.5, 2);
  controls();
}
const runCycle = 2.6, jumpDuration = 0.8;
function jumpPhase() {
  const cycleStart = Math.floor(elapsed / runCycle) * runCycle;
  // A manual jump replaces the automatic one for every cycle it touches.
  if (jump >= 0 && jump + jumpDuration > cycleStart) return elapsed - jump;
  return elapsed - cycleStart - 0.85;
}
const actions: Record<string, () => void> = {
  ArrowLeft: () => change(-1),
  ArrowRight: () => change(1),
  Space: () => {
    paused = !paused;
    controls();
  },
  KeyF: () => {
    facing = facing === 1 ? -1 : 1;
  },
  KeyR: () => {
    run = !run;
    jump = -1;
    elapsed = 0;
    controls();
  },
  KeyJ: () => {
    const phase = jumpPhase();
    if (run && (phase < 0 || phase >= jumpDuration)) jump = elapsed;
  },
  Equal: () => adjust(0.1),
  Minus: () => adjust(-0.1),
  BracketLeft: () => {
    charge.stepDown();
    show('chargeWindup');
  },
  BracketRight: () => {
    charge.stepUp();
    show('chargeWindup');
  },
  KeyC: () => show('chargeSpin'),
  KeyS: () => show('swipe'),
  KeyT: () => show('throw'),
  KeyV: () => {
    ghost = !ghost;
  },
  KeyG: () => {
    hidden = !hidden;
  },
  KeyX: () => {
    flash = 1;
  },
};
for (const [id, key] of Object.entries({
  prev: 'ArrowLeft',
  next: 'ArrowRight',
  pause: 'Space',
  flip: 'KeyF',
  run: 'KeyR',
  out: 'Minus',
  in: 'Equal',
})) {
  byId(id).onclick = () => {
    actions[key]();
    stage.canvas.focus();
  };
}
byId('help').onclick = () => help.classList.toggle('hidden');
select.onchange = () => {
  show(select.value as AnimState);
  stage.canvas.focus();
};
charge.oninput = () => show('chargeWindup');
window.addEventListener('keydown', (e) => {
  if (
    e.target === select ||
    (e.target === charge && e.code.startsWith('Arrow')) ||
    (e.target instanceof HTMLButtonElement && e.code === 'Space')
  )
    return;
  if (!actions[e.code]) return;
  e.preventDefault();
  if (!e.repeat || e.code.startsWith('Bracket') || ['Minus', 'Equal'].includes(e.code)) actions[e.code]();
});
controls();

function view(kind: CharacterKind, id: number, direction: Facing): CharacterView {
  const anim = run ? 'sprint' : kind === 'shogun' && !bossStates.has(state) ? 'idle' : state;
  const vx = anim === 'sprint' || anim === 'waterSkip' ? 410 : anim === 'run' ? 290 : anim === 'walk' ? 72 : 0;
  const low = ['crouch', 'sneak', 'slide'].includes(anim);
  const t = elapsed * (run ? 0.42 : 0.385),
    u = t % 0.83,
    progress = Math.min(1, u / 0.68);
  // Hold the fully extended keys a little longer in the slow-motion study.
  const rate = anim === 'sprint' ? 3.05 : 2.5;
  const stride = t - (0.79 * Math.sin(t * rate * 4 * Math.PI)) / (4 * Math.PI * rate);
  return {
    id,
    kind,
    facing: direction,
    pos: { x: 0, y: 0 },
    vel: { x: vx * direction, y: anim === 'fall' ? 250 : 0 },
    anim,
    animTime: anim === 'sprint' || anim === 'run' ? stride : t,
    animProgress: progress,
    comboIndex: Math.floor(t / 0.83) % 3,
    charge: +charge.value / 100,
    grounded: ![
      'jump',
      'doubleJump',
      'fall',
      'wallRun',
      'wallSlide',
      'climb',
      'airDash',
      'airSwipe',
      'wallJump',
      'ledgeHang',
    ].includes(anim),
    wallSide: anim.startsWith('wall') ? direction : 0,
    height: low ? CROUCH_HEIGHT : BODY_SIZE[kind].h,
    hp: anim === 'dead' || anim === 'assassinated' ? 0 : 5,
    maxHp: 5,
    invulnerable: ghost || anim === 'dodge',
    hitFlash: flash,
    awareness: 'unaware',
    hidden,
    aim: anim === 'throw' ? { x: direction * Math.cos(0.68 * Math.sin(t)), y: -Math.sin(0.68 * Math.sin(t)) } : null,
  };
}
function render(v: CharacterView, x: number, s: number, row: number) {
  const boss = v.kind === 'shogun';
  shadow(c, x, floor, s * (boss ? 58 : 23));
  c.save();
  c.translate(x - v.pos.x * s, floor);
  c.scale(s, s);
  cast.draw(c, v, clock);
  if (v.aim && v.animProgress > 0.4) {
    const reach = (v.animProgress - 0.4) * 54 + 23;
    const y = v.aim.y * reach - 24,
      stuck = y >= -1;
    cast.drawProjectile(
      c,
      {
        id: v.id + 3,
        kind: 'shuriken',
        owner: v.kind === 'player' ? 'player' : 'enemy',
        pos: { x: v.aim.x * reach, y: Math.min(-1, y) },
        vel: v.aim,
        rotation: stuck ? 0.4 : clock * 18,
        stuck,
      },
      clock,
    );
  }
  c.restore();
  const el = names[row];
  const labelX = stage.width < 510 ? [0.17, 0.48, 0.82][facing === 1 ? row : 2 - row] * stage.width : x;
  el.style.left = `${run ? stage.width * 0.5 : labelX}px`;
  const text = run ? 'Run across  ·  J to jump' : label(v.anim) + (v.anim === 'swipe' ? ` 0${v.comboIndex + 1}` : '');
  if (el.firstElementChild!.textContent !== text) el.firstElementChild!.textContent = text;
}
function frame(now: number) {
  const dt = paused ? 0 : clamp((now - prev) / 1000, 0, 0.05);
  prev = now;
  elapsed += dt;
  clock += dt;
  flash = Math.max(0, flash - dt * 3);
  const w = stage.width,
    h = stage.height;
  screenSpace(c, stage.dpr);
  c.drawImage(backing, 0, 0, w, h);
  names[1].hidden = names[2].hidden = run;
  if (run) {
    const s = Math.min(w / 185, h / 128) * zoom,
      u = (elapsed / runCycle) % 2;
    const v = view('player', 1, (u < 1 ? facing : -facing) as Facing);
    const x = w * (0.5 + facing * (0.5 - Math.abs(u - 1)) * 0.7);
    const phase = jumpPhase();
    v.pos.x = x / s;
    // Play the sprint in slow motion, but keep the full-speed velocity for cloth drag.
    v.vel.x = v.facing * 410;
    if (phase > 0 && phase < jumpDuration) {
      v.pos.y = -100 * phase * (jumpDuration - phase);
      v.vel.y = 200 * phase - 100 * jumpDuration;
      v.grounded = false;
      v.anim = phase < jumpDuration / 2 ? 'jump' : 'fall';
    }
    cast.update([v], dt);
    render(v, x, s, 0);
  } else {
    const lineup = [
      view('player', 1, facing),
      view('ninja', 2, -facing as Facing),
      view('shogun', 3, -facing as Facing),
    ];
    const centers = facing === 1 ? [0.234, 0.433, 0.816] : [0.766, 0.567, 0.184];
    const s = Math.min(w / 344, h / 159) * zoom;
    cast.update(lineup, dt);
    lineup.forEach((v, i) => render(v, w * centers[i], s * (i === 2 ? 0.55 : 1), i));
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
