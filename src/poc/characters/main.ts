import * as T from 'three';
import { pocOverlay } from '../../core/canvas';
import { BODY_SIZE, CROUCH_HEIGHT, type AnimState, type CharacterKind, type CharacterView } from '../../core/contract';
import { clamp, forwardFromYaw, rightFromYaw, smoothstep, yawOf } from '../../core/math';
import { createStage } from '../../core/three';
import { InkPost } from '../../render/ink';
import { InkCharacterRenderer } from '../../render/characters';
import { contactWall, paper, shadows } from './paper';
import { ascent, titles, studyHeight } from './ascent';
import { momentum } from './momentum';
import { strokes } from './strokes';
import './style.css';

const stage = createStage(),
  { scene, camera, canvas, renderer } = stage;
const post = new InkPost();
let composite = true;
const cast = new InkCharacterRenderer();
cast.init(scene);
const shade = shadows(scene);
const wall = contactWall(scene);
const ramp = new T.Mesh(
  new T.BoxGeometry(12, 0.1, 3.8).translate(0, -0.05, 0),
  new T.MeshBasicMaterial({ color: 0xc8c4b6 }),
);
scene.add(ramp);
let grade = 0;
const floorSample = { y: 0, normal: new T.Vector3() };
cast.setGroundSampler((x) => {
  floorSample.y = grade * x;
  floorSample.normal.set(-grade, 1, 0).normalize();
  return floorSample;
});
// ?contact: compare the costumes at exact body contact, independent of zoom.
const fitting = new URLSearchParams(location.search).has('contact');
const gap = BODY_SIZE.player.radius + BODY_SIZE.shogun.radius;
const rings = fitting
  ? (['player', 'shogun'] as const).map((kind) => {
      const r = BODY_SIZE[kind].radius;
      const ring = new T.Mesh(
        new T.RingGeometry(r - 0.012, r, 80),
        new T.MeshBasicMaterial({ color: kind === 'player' ? 0x9d281f : 0x755528 }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(kind === 'player' ? -gap / 2 : gap / 2, 0.012, 0);
      scene.add(ring);
      return ring;
    })
  : [];
scene.add(new T.HemisphereLight(0xfff6e7, 0x8c929e, 1.75));
const sun = new T.DirectionalLight(0xfff4dc, 1.65);
sun.position.set(-0.7, 1, 0.1);
scene.add(sun);
const help = pocOverlay('Motion controls', [
  'Drag to orbit · Wheel zoom · 1–3 focus · F turn',
  'Q / E pose · R circle · Space jump · Z / X charge · Tab pause',
  'G climb · J wall kick + dive · B archer · W snow / phantom · D fall',
  'H heavy · I ink entry · K camp · L momentum · M strokes',
  '4–7 bosses · 8 bandit · 9 abilities · T turntable · U slow charge',
]);
help.querySelector('.hint')!.innerHTML = 'V: ink post · C: toggle guide　·　<a href="../index.html">All builds</a>';
stage.onResize((w, h, dpr) => {
  post.setSize(w, h, dpr);
  if (scene.background instanceof T.Texture) scene.background.dispose();
  scene.background = paper(w * dpr, h * dpr);
});
const states: AnimState[] = [
  'idle',
  'walk',
  'run',
  'sprint',
  'skid',
  'jump',
  'doubleJump',
  'fall',
  'land',
  'crouch',
  'sneak',
  'slide',
  'wallRun',
  'wallRunUp',
  'wallSlide',
  'wallCling',
  'wallJump',
  'dropAttack',
  'dropLand',
  'climb',
  'ledgeHang',
  'mantle',
  'vault',
  'waterSkim',
  'swim',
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
const display = (a: string) => a[0].toUpperCase() + a.slice(1).replace(/[A-Z]/g, (s) => ' ' + s.toLowerCase());
const select = document.querySelector('select')!,
  charge = document.querySelector('input')!;
const runButton = document.querySelector('#run')!,
  pauseButton = document.querySelector('#play')!;
const labels: Partial<Record<AnimState, string>> = {
  swipe: 'Sword combo',
  chargeSpin: 'Heavy strike',
  airSwipe: 'Aerial strike',
  dodge: 'Roll',
  alerted: 'Alert / roar',
};
for (const a of states) select.add(new Option(labels[a] ?? display(a), a));
let running = false,
  paused = false,
  focus = -1,
  flip = 0,
  orbit = 0,
  pitch = 0.159,
  zoom = 1,
  time = 0,
  start = 0,
  jump = -1;
let study = '';
let glanceRange = false;
let snowAssassin = false;
let role = 0,
  turn = false;
function showcase(n: number, rotating = false) {
  // Restarting the study must also reset the one-shot sword salute.
  if (n === 3) cast.sync([], 0, time);
  change(0);
  role = n;
  turn = rotating;
  study = 'ascent';
  focus = n === 5 ? 0 : n === 4 ? 1 : 2;
  flip = orbit = 0;
  zoom = 1;
  pitch = 0.114;
}
function momentumStudy(mode: 'momentum' | 'strokes' = 'momentum') {
  change(0);
  study = mode;
  focus = 0;
  orbit = -1.09;
  flip = 0;
  zoom = 1;
  pitch = 0.105;
}
function deathStudy() {
  change(0);
  study = 'death';
  focus = 0;
  orbit = 0.19;
  pitch = 0.17;
  zoom = 0.89;
}
function holdStudy() {
  change(0);
  study = 'hold';
  focus = 0;
  orbit = 1.16;
  flip = 0;
  zoom = 1;
}
function change(i: number) {
  study = '';
  select.selectedIndex = (i + states.length) % states.length;
  running = false;
  start = time;
  runButton.textContent = 'Run　R';
}
function phantomStudy(snow: boolean) {
  change(states.indexOf('idle'));
  study = 'phantom';
  snowAssassin = snow;
  focus = 1;
  zoom = 1;
  orbit = 0;
}
function run() {
  study = '';
  running = !running;
  jump = -1;
  start = time;
  orbit = 0;
  zoom = 1;
  runButton.textContent = running ? 'Lineup　R' : 'Run　R';
}
function pause() {
  paused = !paused;
  pauseButton.textContent = paused ? 'Play　Tab' : 'Pause　Tab';
}
function adjust(n: number) {
  charge.valueAsNumber += n;
  change(states.indexOf('chargeWindup'));
}
select.onchange = () => change(select.selectedIndex);
charge.oninput = () => adjust(0);
runButton.addEventListener('click', run);
pauseButton.addEventListener('click', pause);
document.querySelector('#next')!.addEventListener('click', () => change(select.selectedIndex + 1));
document.querySelector('#prev')!.addEventListener('click', () => change(select.selectedIndex - 1));
window.addEventListener('keydown', (e) => {
  if (e.repeat && !['KeyX', 'KeyZ'].includes(e.code)) return;
  switch (e.code) {
    case 'Digit4':
    case 'Digit5':
    case 'Digit6':
    case 'Digit7':
    case 'Digit8':
    case 'Digit9':
      showcase(Number(e.code.slice(-1)) - 4);
      break;
    case 'KeyT':
      showcase(role, study !== 'ascent' || !turn);
      break;
    case 'KeyD':
      deathStudy();
      break;
    case 'KeyM':
      momentumStudy('strokes');
      break;
    case 'KeyL':
      momentumStudy();
      break;
    case 'KeyU':
      holdStudy();
      break;
    case 'KeyJ':
      change(0);
      study = 'kick';
      focus = 0;
      orbit = 1.18;
      zoom = 1;
      break;
    case 'KeyH':
    case 'KeyI':
    case 'KeyK':
      change(0);
      study = e.code === 'KeyH' ? 'heavy' : e.code === 'KeyI' ? 'spawn' : 'camp';
      focus = study === 'spawn' ? 0 : 1;
      orbit = 0;
      zoom = 1;
      break;
    case 'KeyP':
    case 'KeyW':
      // Compare the same portal or strike, even when paused with Tab.
      if (study === 'phantom' && e.code === 'KeyW') snowAssassin = !snowAssassin;
      else phantomStudy(e.code === 'KeyW');
      break;
    case 'KeyG':
    case 'KeyB':
      change(states.indexOf(e.code === 'KeyG' ? 'climb' : 'idle'));
      study = e.code === 'KeyG' ? 'climb' : 'archer';
      focus = study === 'climb' ? 0 : 1;
      zoom = 1;
      orbit = study === 'climb' ? -0.42 : 0;
      break;
    case 'KeyV':
      composite = !composite;
      break;
    case 'KeyC':
      help.classList.toggle('hidden');
      break;
    case 'KeyQ':
      change(select.selectedIndex - 1);
      break;
    case 'KeyE':
      change(select.selectedIndex + 1);
      break;
    case 'KeyF':
      flip = Math.PI - flip;
      break;
    case 'KeyR':
      run();
      break;
    case 'Space':
      if (running && time - jump >= 0.85) jump = time;
      break;
    case 'KeyZ':
      adjust(-5);
      break;
    case 'KeyX':
      adjust(5);
      break;
    case 'Tab':
      pause();
      break;
    case 'Digit1':
    case 'Digit2':
    case 'Digit3': {
      study = '';
      const n = Number(e.code.slice(-1)) - 1;
      focus = focus === n ? -1 : n;
      orbit = 0;
      zoom = 1;
      if (running) run();
      break;
    }
    default:
      return;
  }
  e.preventDefault();
});
canvas.onpointerdown = (e) => canvas.setPointerCapture(e.pointerId);
canvas.onpointermove = (e) => {
  if (!canvas.hasPointerCapture(e.pointerId)) return;
  orbit -= e.movementX * 0.009;
  pitch = clamp(pitch + e.movementY * 0.006, -0.3, 1.24);
};
canvas.onwheel = (e) => {
  zoom = clamp(zoom * Math.exp(e.deltaY * 0.001), 0.37, 2.3);
  e.preventDefault();
};

function view(kind: CharacterKind, i: number): CharacterView {
  const b = kind === 'shogun',
    t = time - start;
  const atContact = fitting && !running && focus < 0;
  let anim = atContact && !b ? 'idle' : states[select.selectedIndex];
  if (
    b &&
    ![
      'walk',
      'run',
      'alerted',
      'windup',
      'attack',
      'slam',
      'sweep',
      'thrust',
      'recover',
      'hurt',
      'stagger',
      'dead',
      'idle',
    ].includes(anim)
  )
    anim = 'idle';
  const sprintSpeed = kind === 'ninja' ? 7.5 : 12.5;
  const theta = t * (sprintSpeed / 7) * (flip ? -1 : 1),
    phase = time - jump;
  if (running) anim = phase < 0.85 ? (phase < 0.425 ? 'jump' : 'fall') : 'sprint';
  const yaw =
    study === 'heavy'
      ? 0.71 + flip
      : study === 'camp'
        ? -0.45 + flip
        : study === 'archer'
          ? 1.21 + flip
          : study === 'phantom'
            ? 0.8 + flip
            : (running
                ? theta + Math.PI / 2
                : atContact
                  ? b
                    ? -Math.PI / 2
                    : Math.PI / 2
                  : [0.609, -0.39, -0.221][i]) + flip;
  const f = forwardFromYaw(yaw),
    r = rightFromYaw(yaw);
  const speed =
    anim === 'walk'
      ? 2
      : anim === 'sneak'
        ? 1.35
        : anim === 'run'
          ? kind === 'ninja'
            ? 7.5
            : 8.5
          : running || ['waterSkim', 'wallRun', 'sprint'].includes(anim)
            ? sprintSpeed
            : 0;
  const pos = running
    ? { x: 7 * Math.sin(theta), y: Math.max(0, 7 * phase * (0.85 - phase)), z: 7 * Math.cos(theta) }
    : { x: atContact ? (b ? gap / 2 : -gap / 2) : [-2.55, -0.523, 2.212][i], y: 0, z: 0 };
  const low = ['crouch', 'slide', 'sneak'].includes(anim);
  const at = t % (b ? 1.85 : 1.19);
  const wallNormal =
    anim === 'wallRun'
      ? r
      : ['wallRunUp', 'wallSlide', 'wallCling', 'wallJump', 'climb', 'ledgeHang'].includes(anim)
        ? { x: -f.x, y: 0, z: -f.z }
        : null;
  const tells = b ? (['sweep', 'slam', 'thrust', 'slash'] as const) : (['slash', 'throw'] as const);
  if (anim === 'airSwipe') pos.y = 0.43 + 0.15 * Math.sin(Math.min(at / 1.02, 1) * Math.PI);
  const v: CharacterView = {
    id: i + 1,
    kind,
    pos,
    vel: { x: f.x * speed, y: running && phase < 0.85 ? 7 * (0.85 - 2 * phase) : 0, z: f.z * speed },
    yaw,
    anim,
    telegraph:
      anim === 'windup' && kind !== 'player' ? tells[Math.floor(t / (b ? 1.85 : 1.19)) % tells.length] : undefined,
    animTime: anim === 'dead' ? at : t,
    animProgress: Math.min(1, at / (b && anim !== 'alerted' ? 1.56 : 1.02)),
    comboIndex: Math.floor(t / 1.19) % 3,
    charge: charge.valueAsNumber / 100,
    grounded:
      pos.y === 0 &&
      !['jump', 'doubleJump', 'fall', 'climb', 'wallRun', 'wallRunUp', 'wallCling', 'wallJump', 'dropAttack'].includes(
        anim,
      ),
    wallNormal,
    climbDir: { x: 0.35, y: 0.93 },
    height: low ? CROUCH_HEIGHT : BODY_SIZE[kind].height,
    hp: 5,
    maxHp: 5,
    invulnerable: anim === 'dodge',
    hitFlash: anim === 'hurt' ? Math.max(0, 1 - at * 6) : 0,
    awareness: 'unaware',
    hidden: false,
    aim: f,
    targetId: null,
  };
  if (study === 'glance' && kind === 'ninja') {
    // Synthetic, already eased sight bearing, just like the mechanics view.
    // Keep real forward displacement so the feet and scarf are exercised.
    const s = t % 4.5, jog = t % 9 >= 4.5;
    const degrees = 60 * smoothstep(0.3, 0.85, s) + 30 * smoothstep(1.45, 1.8, s)
      - 150 * smoothstep(2.4, 3.25, s) + 60 * smoothstep(3.75, 4.25, s);
    v.anim = jog ? 'run' : 'walk';
    v.animTime = s;
    v.awareness = 'alert';
    v.targetId = 1;
    v.aim = null;
    v.lookYaw = yaw + degrees * Math.PI / 180;
    const distance = Math.floor(t / 9) * 42.75 + (jog ? 9 + s * 7.5 : s * 2);
    v.pos.x = distance * f.x;
    v.pos.z = distance * f.z;
    v.vel.x = f.x * (jog ? 7.5 : 2);
    v.vel.z = f.z * (jog ? 7.5 : 2);
  }
  if (study === 'death') {
    // Front/back, then repeat on the incline. Keep the first 0.6 s at
    // 0.4x, matching the game's hit beat, then let the dead pose hold.
    const phase = (t % 3) - 0.55;
    const sign = Math.floor(t / 3) % 2 ? 1 : -1;
    grade = t % 12 >= 6 ? Math.tan(Math.PI / 9) : 0;
    const age = Math.max(0, phase - Math.min(phase, 0.6) * 0.6);
    const drift = Math.min(0.18, age);
    v.yaw = Math.PI / 2;
    v.pos.x = sign * (4.5 * drift - 12.5 * drift * drift);
    v.pos.y = v.pos.x * grade;
    if (phase >= 0) {
      v.hp = 0;
      v.anim = 'dead';
      v.animTime = age;
      v.vel.x = sign * (4.5 - 25 * drift);
      v.hitFlash = Math.max(0, 1 - age * 12);
    }
    return v;
  }
  if (anim === 'climb') {
    const u = t % 4;
    const rise = Math.min(1.5, u) - clamp(u - 2, 0, 1.5);
    const direction = u < 1.5 ? 1 : u >= 2 && u < 3.5 ? -1 : 0;
    v.pos.y = rise * 1.42;
    v.vel.y = direction * 1.42;
    v.climbDir = { x: 0, y: direction };
  }
  if (study === 'kick') {
    // Half speed: alternate the quick hit recovery and the longer miss.
    const u = (t * 0.5) % 2;
    const recovery = Math.floor(t / 4) % 2 ? 0.55 : 0.25;
    const leg = clamp(u - 0.35, 0, 0.4);
    const dive = clamp((u - 0.75) / 0.36, 0, 1);
    const phases = [
      ['wallCling', 0.35],
      ['wallJump', 0.75],
      ['dropAttack', 1.11],
      ['dropLand', 1.11 + recovery],
      ['idle', 2],
    ] as const;
    let from = 0;
    for (const [action, until] of phases) {
      if (u < until) {
        v.anim = action;
        v.animTime = u - from;
        v.animProgress = v.animTime / (until - from);
        break;
      }
      from = until;
    }
    v.wallNormal = u < 0.35 ? { x: 0, y: 0, z: 1 } : null;
    v.yaw = u < 0.35 ? Math.PI : 0;
    v.grounded = u >= 1.11;
    v.pos.y = (1.2 + 8 * leg - 10 * leg * leg) * (1 - dive);
    v.pos.z = 5 * leg + dive * 0.45;
    v.vel.z = v.anim === 'wallJump' ? 5 : v.anim === 'dropAttack' ? 1.25 : 0;
    v.vel.y = v.anim === 'wallJump' ? 8 - 20 * leg : v.anim === 'dropAttack' ? -2.8 / 0.36 : 0;
  } else if (study === 'heavy') {
    v.ninjaClass = 'heavy';
    v.height = 2.05;
    // Slow the strikes in this in-place study to show the two-hand grip.
    const cycle = t % 18;
    const k = (['slam', 'sweep', 'thrust', 'slash'] as const)[Math.floor(cycle / 3.6)];
    const u = cycle % 3.6;
    if (cycle >= 14.4) {
      v.anim = u < 1.6 ? 'walk' : u < 2 ? 'alerted' : 'stagger';
      v.animTime = u < 1.6 ? u : u < 2 ? u - 1.6 : u - 2;
      v.animProgress = v.animTime / (v.anim === 'alerted' ? 0.4 : 1.6);
      if (v.anim === 'walk') v.vel = { x: 3.2 * f.x, y: 0, z: 3.2 * f.z };
    } else {
      v.anim = u < 0.85 ? 'idle' : u < 1.85 ? 'windup' : u < 2.32 ? (k === 'slash' ? 'shove' : k) : 'recover';
      v.telegraph = v.anim === 'windup' ? k : undefined;
      v.animTime = u < 0.85 ? u : u < 1.85 ? u - 0.85 : u < 2.32 ? u - 1.85 : u - 2.32;
      v.animProgress = v.animTime / (u < 0.85 ? 0.85 : u < 1.85 ? 1 : u < 2.32 ? 0.47 : 1.28);
      v.comboIndex = 0;
    }
  } else if (study === 'spawn') {
    v.presence = clamp(((t % 2.35) - 0.23) / 1.15, 0, 1);
  } else if (study === 'camp') {
    const u = t % 4;
    v.anim = u < 2.45 ? 'sit' : u < 3.15 ? 'standUp' : 'alerted';
    v.animTime = u < 2.45 ? u : u < 3.15 ? u - 2.45 : u - 3.15;
    v.animProgress = v.animTime / (u < 2.45 ? 2.45 : u < 3.15 ? 0.7 : 0.85);
  } else if (study === 'archer') {
    const u = t % 2;
    const aim = [0, 0.38, -0.36][Math.floor(t / 2) % 3];
    v.ninjaClass = 'archer';
    v.comboIndex = 0;
    v.anim = u < 1.15 ? 'bowDraw' : u < 1.54 ? 'bowRelease' : 'recover';
    v.animTime = u < 1.15 ? u : u < 1.54 ? u - 1.15 : u - 1.54;
    v.animProgress = v.animTime / (u < 1.15 ? 1.15 : u < 1.54 ? 0.39 : 0.46);
    v.aim = { x: f.x * Math.cos(aim), y: Math.sin(aim), z: f.z * Math.cos(aim) };
  } else if (study === 'phantom') {
    const u = t % 3;
    v.ninjaClass = 'phantom';
    v.snowAssassin = snowAssassin;
    v.presence = 1 - clamp((u - 0.42) / 0.64, 0, 1) + clamp((u - 1.27) / 0.64, 0, 1);
    v.anim = u < 1.27 ? 'idle' : u < 2.17 ? 'portal' : u < 2.48 ? 'leapStrike' : 'recover';
    v.animTime = u < 1.27 ? u : u < 2.17 ? u - 1.27 : u < 2.48 ? u - 2.17 : u - 2.48;
    v.animProgress = v.animTime / (u < 1.27 ? 1.27 : u < 2.17 ? 0.9 : u < 2.48 ? 0.31 : 0.52);
  }
  if (study === 'ascent') ascent(v, role, t, turn, flip);
  if (study === 'hold') {
    const cycle = t % 4,
      spin = cycle >= 3.2;
    v.yaw = flip;
    v.aim = forwardFromYaw(v.yaw);
    v.anim = spin ? 'chargeSpin' : 'chargeWindup';
    v.animTime = spin ? cycle - 3.2 : cycle;
    v.charge = Math.min(1, cycle / 0.7);
    v.animProgress = spin ? Math.min(1, v.animTime / 0.55) : v.charge;
    const walk = 1.15 * v.aim.z;
    v.vel.z = spin ? 0 : walk;
    v.pos.x = 0;
    v.pos.z = Math.min(cycle, 3.2) * walk;
    v.plantAt = spin ? 0.18 : undefined;
    if (spin) v.pos.z += v.aim.z * 0.63 * (1 - (1 - Math.min(1, v.animTime / 0.1)) ** 2);
  }
  if (study === 'momentum') momentum(v, t);
  if (study === 'strokes') strokes(v, t);
  return v;
}
const kinds: CharacterKind[] = ['player', 'ninja', 'shogun'];
const names = ['River Ninja', 'Red Ninja', 'Shogun'];
const lineup = [0, 1, 2],
  pair = [0, 2],
  solo = lineup.map((i) => [i]);
const target = new T.Vector3();
let previous = 0;
function frame(now: number) {
  const dt = paused ? 0 : clamp((now - previous) * 0.001, 0, 0.067);
  previous = now;
  time += dt;
  const paired = fitting && !running && focus < 0;
  const indices = running ? solo[0] : paired ? pair : focus >= 0 ? solo[focus] : lineup;
  grade = 0;
  const views = indices.map((i) => view(kinds[i], i));
  ramp.visible = study === 'death';
  ramp.rotation.z = Math.atan(grade);
  const selected = indices.length === 1 ? views[0] : undefined;
  for (const ring of rings) ring.visible = paired;
  const contact =
    study !== 'kick' &&
    selected &&
    ['wallRun', 'wallRunUp', 'wallSlide', 'wallCling', 'climb'].includes(selected.anim) &&
    selected.wallNormal;
  wall.visible = !!contact || study === 'kick';
  if (study === 'kick') {
    wall.position.set(views[0].pos.x, 1.94, -BODY_SIZE.player.radius);
    wall.rotation.y = 0;
  } else if (contact) {
    wall.position.copy(selected.pos).addScaledVector(contact, -BODY_SIZE[selected.kind].radius);
    wall.position.y = selected?.anim === 'climb' ? 1.94 : 0.83;
    wall.rotation.y = yawOf(contact);
  }
  for (const s of shade) s.visible = false;
  for (const v of views) {
    const s = shade[v.id - 1];
    s.visible = !contact && (v.presence ?? 1) === 1 && (study !== 'kick' || v.pos.y < 0.4);
    s.position.set(v.pos.x, 0, v.pos.z);
  }
  if (study === 'momentum' || study === 'strokes') cast.sync(views, dt / 2, time / 2);
  else cast.sync(views, dt, time);
  const release = (v: CharacterView) => (v.boss === 'banditKing' ? 0 : v.kind === 'player' ? 0.1 / 0.45 : 0);
  const stars = views
    .filter((v) => v.anim === 'bowRelease' || (v.anim === 'throw' && v.animProgress >= release(v)))
    .map((v) => {
      const archer = v.anim === 'bowRelease';
      const f = archer ? v.aim! : forwardFromYaw(v.yaw),
        d =
          v.boss === 'banditKing'
            ? 0.9 + v.animTime * 15
            : archer
              ? 0.91 + v.animTime * 12
              : 0.74 + (v.animProgress - release(v)) * 4;
      return {
        id: v.id,
        kind: v.boss === 'banditKing' ? ('cleaver' as const) : archer ? ('arrow' as const) : ('shuriken' as const),
        owner: v.kind === 'player' ? ('player' as const) : ('enemy' as const),
        pos: {
          x: v.pos.x + d * f.x,
          y: v.boss === 'banditKing' ? 2 : archer ? 1.32 + d * f.y : 1,
          z: v.pos.z + d * f.z,
        },
        vel: f,
        spin: archer || v.boss === 'banditKing' ? 0 : time * 23,
        stuck: v.animProgress === 1,
      };
    });
  cast.syncProjectiles(stars, dt, time);
  const b = selected?.kind === 'shogun';
  target.set(
    selected?.pos.x ?? 0,
    running
      ? 1.08 + views[0].pos.y * 0.52
      : selected
        ? (study === 'heavy' ? 1.55 : b ? 1.32 : 0.796) + (selected.anim === 'climb' ? selected.pos.y : 0)
        : 1.241,
    selected?.pos.z ?? 0,
  );
  const side = Math.floor((time - start) / 3) % 2 ? 1 : -1;
  if (ramp.visible) {
    const down = views[0].anim === 'dead' ? smoothstep(0.22, 1, views[0].animTime) : 0;
    target.x += side * down * 0.59;
    target.y = target.x * grade + 0.8 - 0.4 * down;
    shade[0].position.set(target.x, target.x * grade + 0.006, 0);
    shade[0].scale.x = 0.82 + down * 0.92;
  } else shade[0].scale.x = 1;
  if (study === 'kick') target.y = 1.06 + views[0].pos.y * 0.92;
  if (study === 'strokes') target.y = 1.23 + views[0].pos.y * 0.65;
  const exhibit = study === 'ascent';
  // Frame the overhead cut without zooming in and out between patterns.
  const fireStudy = exhibit && role === 3 && !turn;
  if (exhibit) target.y = (fireStudy ? 0.63 : 0.49) * studyHeight[role] + views[0].pos.y;
  const glance = study === 'glance';
  if (glance) target.y = 0.9;
  camera.fov = glance && glanceRange ? 60 : 33;
  camera.updateProjectionMatrix();
  const distance =
    (glance ? (glanceRange ? 10 : 4.2) : exhibit
      ? studyHeight[role] * (fireStudy ? 3.67 : 2.92)
      : running
        ? 5.97
        : selected
          ? study === 'heavy'
            ? 8.53
            : study === 'kick'
              ? 7.44
              : b
                ? 8.27
                : 5.42
          : paired
            ? 7.38
            : 8.78) *
    zoom *
    Math.max(1, (study === 'spawn' ? 1.5 : selected || paired ? 1.04 : 1.72) / camera.aspect);
  const angle =
    orbit +
    (study === 'ascent' && turn && selected?.boss === 'shogun' ? (-time * Math.PI) / 3 : 0) +
    (running
      ? views[0].yaw - flip - 2.205
      : contact
        ? wall.rotation.y + (selected.anim === 'wallRun' ? 0.68 : 1.18)
        : 0);
  camera.position.setFromSphericalCoords(distance, Math.PI / 2 - pitch, angle).add(target);
  camera.lookAt(target);
  shade.forEach((s) => s.rotation.set(0, ramp.visible ? 0 : angle, ramp.rotation.z));
  if (composite) post.render(renderer, scene, camera, time);
  else renderer.render(scene, camera);
  const c = stage.beginOverlay();
  c.textAlign = 'center';
  if (ramp.visible) {
    c.font = '17px Georgia';
    c.fillStyle = '#312828';
    c.fillText(
      `${side > 0 ? 'Back hit' : 'Front hit'}   /   ${grade ? '20° grade' : 'Flat'}`,
      stage.width / 2,
      stage.height * 0.84,
    );
  }
  if (paired) {
    c.fillStyle = '#201e21';
    c.font = '20px Georgia';
    c.fillText(
      `Body contact   /   ${gap.toFixed(2)} m   ·   Shogun ${display(views[1].anim).toLowerCase()}`,
      stage.width / 2,
      stage.height * 0.865,
    );
  }
  views.forEach((v, i) => {
    if (glance) {
      c.font = '16px Georgia';
      c.fillStyle = '#782019';
      c.fillText(`${v.anim === 'walk' ? 'Walk' : 'Jog'}   /   ${Math.round((v.lookYaw! - v.yaw) * 180 / Math.PI)}°`, stage.width / 2, stage.height * 0.875);
      return;
    }
    if (paired || running || (selected && zoom < 0.93)) return;
    const p = stage.project(v.pos);
    const x = selected ? stage.width * 0.5 : p.x,
      y = stage.height * (v.boss === 'hollowRonin' ? 0.86 : selected ? 0.825 : 0.797);
    if (
      !selected &&
      (!p.visible || y > stage.height * 0.85 || Math.abs(Math.sin(orbit)) > 0.78 || zoom < 0.9 || p.y > y - 28)
    )
      return;
    c.fillStyle = '#201e21';
    c.font = `${stage.width < 740 ? 16 : 24}px Georgia`;
    c.fillText(
      exhibit
        ? v.secondHalf && (v.presence ?? 1) === 1 && v.anim !== 'portal'
          ? 'The Hollow Ronin · Second half'
          : titles[role]
        : study === 'heavy'
          ? 'Gate Samurai'
          : v.snowAssassin
            ? 'Snow Assassin'
            : v.ninjaClass
              ? display(v.ninjaClass)
              : names[indices[i]],
      x,
      y,
    );
    c.fillStyle = '#ab2316';
    c.font = '11px system-ui';
    c.letterSpacing = '2px';
    const action = exhibit
      ? turn
        ? 'Turntable'
        : v.phased
          ? 'Phase · invisible'
          : v.berserk
            ? `Berserk · ${v.anim}`
            : v.kind === 'player' && v.anim === 'shadowStep'
              ? 'Phase · blink'
              : v.exposed
                ? 'Exposed'
                : v.castPattern
                  ? `Ink Fire · ${v.castPattern} · ${v.castPhase}`
                  : v.anim === 'levitate'
                    ? 'Ink Fire · charge'
                    : v.anim === 'cast'
                      ? 'Ink Fire · release'
                      : v.telegraph
                        ? `Windup · ${display(v.telegraph)}`
                        : display(v.anim)
      : study === 'spawn'
        ? 'Ink entry'
        : study === 'heavy' && v.telegraph
          ? `Windup · ${v.telegraph === 'slash' ? 'shove' : v.telegraph}`
          : study === 'kick' && v.anim === 'dropLand'
            ? `Drop land · ${Math.floor((time - start) / 4) % 2 ? 'miss' : 'hit'}`
            : (v.presence ?? 1) < 1
              ? v.anim === 'idle'
                ? 'Vanish'
                : 'Appear'
              : v.ninjaClass === 'archer' && v.anim === 'bowDraw'
                ? v.animProgress < 0.48
                  ? 'Draw'
                  : 'Aim'
                : v.anim === 'swipe'
                  ? `Sword · ${v.comboIndex + 1} / 3`
                  : v.anim === 'alerted' && b
                    ? 'Phase roar'
                    : display(v.anim);
    c.fillText(action.toUpperCase(), x, y + 24);
    c.letterSpacing = '0px';
  });
  requestAnimationFrame(frame);
}
// Reproducible plates: ?study=5&tick=98 or ?study=U&tick=145. Replay
// the cloth and plant clocks too, rather than seeking the skeleton alone.
function openStudy() {
  const query = new URLSearchParams(location.search);
  const key = query.get('study');
  if (key === 'glance') {
    change(states.indexOf('walk'));
    study = 'glance';
    focus = 1;
    glanceRange = query.has('range');
    orbit = glanceRange ? 0.92 : 0.42;
    pitch = glanceRange ? 0.18 : 0.07;
  } else if (key?.toUpperCase() === 'D') deathStudy();
  else if (key?.toUpperCase() === 'M') momentumStudy('strokes');
  else if (key?.toUpperCase() === 'L') momentumStudy();
  else if (key?.toUpperCase() === 'U') holdStudy();
  else if (key?.toUpperCase() === 'W') phantomStudy(true);
  else if (key && /^[4-9]$/.test(key)) showcase(Number(key) - 4, query.has('turn'));
  else return;
  const tick = Number(query.get('tick'));
  if (!query.has('tick') || !Number.isInteger(tick) || tick < 0 || tick > 900) return;
  for (let i = 0; i <= tick; i++) {
    time = i / 60;
    const rate = study === 'momentum' || study === 'strokes' ? 0.5 : 1;
    cast.sync([view(kinds[focus], focus)], rate / 60, time * rate);
  }
  pause();
}
cast.ready
  ?.then(() => {
    openStudy();
    requestAnimationFrame(frame);
  })
  .catch((error) => {
    help.textContent = 'Could not load the UAL character models. Reload to try again.';
    console.error(error);
  });
