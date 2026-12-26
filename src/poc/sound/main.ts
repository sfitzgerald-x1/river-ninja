// THE SOUNDS, SEEN: a small stage on the real journey. Each button plays a real scene, and the sound engine hears the simulation's
// events as it does in the game. This page never plays a sound itself and has no timer for one.
//   ?scene=<n>&at=<seconds>   starts a scene without a click and holds the picture there (<html data-held> is then set)
//   ?next                     shows the scenes whose sounds are still to be made, and those that wait for his answer; ?scene finds them without it
import { SOUNDS, VERSIONS, createAudio, type GameAudio, type SoundName } from '../../audio';
import { ThirdPersonCamera, cameraPasses, tunnelHeadroom } from '../../core/camera';
import type { CharacterView, GroundSampler, HudView, Solid } from '../../core/contract';
import { Loop } from '../../core/loop';
import { angleDiff, yawOf, type Vec3 } from '../../core/math';
import { createStage } from '../../core/three';
import { loadLevel } from '../../game/prebuiltLevel';
import { components } from '../../game/registry';
import { prepareNav } from '../../mechanics/enemies';
import { fireField } from '../../mechanics/shared/fire';
import { hides } from './hides';
import { frames, warmUp, type WarmExtra, type WarmVariant } from '../../perf/warmup';
import { windStartsAt } from '../../render/vfx/wind';
import type { SnowContact } from '../../render/characters/snowContacts';
import { cemeterySolids } from '../../render/world/cemetery';
import { buildJourney } from '../../world';
import { PARTS, SCENES, SceneStage, emptyLevel } from './scenes';

declare const __PREBUILT_LEVELS__: Record<string, string> | undefined;
const PREBUILT: Record<string, string> = typeof __PREBUILT_LEVELS__ === 'undefined' ? {} : __PREBUILT_LEVELS__;

/** s a scene waits for the sound; s between two scenes of "Play all", and after one whose sound lasts; ms the models may take */
const SOUND_WAIT = 5, BETWEEN = 0.8, LASTS = 2, LOAD_CAP = 15_000;
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const say = (text: string): void => void ($('state').textContent = text);
type Version = GameAudio['heard'][number]['version'];
/** a choice to make: there are versions, they can be heard, and no other sound's choice decides */
const chosen = (n: SoundName): boolean => SOUNDS[n].made && SOUNDS[n].versions > 1 && !SOUNDS[n].like;
const NAMES = (Object.keys(SOUNDS) as SoundName[]).filter(chosen);

let audio: GameAudio | null = null;
let ready = false; // the stage is built
let current = -1;
let all = false;
let rest = 0;
/** performance.now() until which the scene on the stage waits for the sound; null: it runs */
let waitTill: number | null = null;
let loadAsked = false;
let heardBefore = -Infinity;
let holdAt: number | null = null;
/** the seasons are heard in their own scenes only: under all the others they would be in the way */
const NO_SEASON = [0, 0, 0, 0];

// ------------------------------------------------------------------------------------------------ the list (there before the level is)
const missing = new Set<number>();
const showNext = new URLSearchParams(location.search).has('next');
/** only with ?next */
const HIDDEN: ReadonlySet<string> = new Set(['next', 'waits']);
/** "Play all" goes only through what the page shows */
const playable = (n: number): boolean => !missing.has(n) && (showNext || !HIDDEN.has(SCENES[n].part));
const lists = new Map(PARTS.map(({ id, title }) => {
  const section = document.createElement('section'), h = document.createElement('h2'), ol = document.createElement('ol');
  section.hidden = (HIDDEN.has(id) && !showNext) || !SCENES.some((scene) => scene.part === id);
  h.textContent = title;
  section.append(h, ol);
  $('scenes').append(section);
  return [id, ol] as const;
}));
/** a line under a scene's button, with the sound's readable name */
const rowOf = (li: HTMLElement, name: SoundName, more = ''): HTMLElement => {
  const row = document.createElement('div');
  row.className = 'versions';
  const label = document.createElement('span');
  label.textContent = more ? `${SOUNDS[name].says}, ${more}` : SOUNDS[name].says;
  row.append(label);
  li.append(row);
  return row;
};
const rows = SCENES.map(() => new Map<SoundName, HTMLElement>());
const sceneButtons = SCENES.map((scene, n) => {
  const li = document.createElement('li');
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'scene';
  b.textContent = `${n + 1}. ${scene.name}`;
  b.addEventListener('click', () => pick(n));
  li.append(b);
  for (const name of scene.sounds) {
    const { made, like, versions } = SOUNDS[name];
    if (made && like) {
      rows[n].set(name, rowOf(li, name, `goes with: ${SOUNDS[like].says}`));
      continue;
    }
    if (!chosen(name)) continue;
    const row = rowOf(li, name);
    rows[n].set(name, row);
    for (const v of VERSIONS.slice(0, versions)) {
      const c = document.createElement('button');
      c.type = 'button';
      c.disabled = true;
      c.textContent = v.toUpperCase();
      c.dataset.sound = name;
      c.dataset.version = v;
      c.setAttribute('aria-label', `${SOUNDS[name].says}: version ${v.toUpperCase()}`);
      c.addEventListener('click', () => {
        audio?.settings.choose(name, v);
        pick(n);
      });
      row.append(c);
    }
  }
  lists.get(scene.part)!.append(li);
  return b;
});
const versionButtons = [...document.querySelectorAll<HTMLButtonElement>('.versions button')];
const choices = (): string => (audio ? NAMES.map((n) => `${n} ${audio!.settings.pick(n).toUpperCase()}`).join(', ') : '');

/** Beside each sound that lasts: how strong it is now. Which ones last only the engine knows. */
const meters: { name: string; fill: HTMLElement; shown: number }[] = [];
function addMeters(lasting: Readonly<Record<string, number>>): void {
  SCENES.forEach((scene, n) => {
    for (const name of scene.sounds) {
      if (!(name in lasting)) continue;
      const row = rows[n].get(name) ?? rowOf(sceneButtons[n].parentElement!, name);
      const meter = document.createElement('div'), fill = document.createElement('i');
      meter.className = 'meter';
      meter.setAttribute('aria-hidden', 'true');
      meter.append(fill);
      row.firstElementChild!.after(meter);
      meters.push({ name, fill, shown: 0 });
    }
  });
}
function showLasting(lasting: Readonly<Record<string, number>>): void {
  for (const m of meters) {
    const v = Math.round(Math.min(1, Math.max(0, lasting[m.name])) * 100) / 100;
    if (v === m.shown) continue;
    m.shown = v;
    m.fill.style.transform = `scaleX(${v})`;
  }
}

/** How loud each sound is to the ear: a table under the scenes, or none if the file is not there. */
const loudness: { name: SoundName; version: Version; tr: HTMLElement }[] = [];
async function showLoudness(): Promise<void> {
  let file: unknown;
  try {
    const r = await fetch(new URL('../sfx/loudness.json', location.href)); // (the page lies in pages/, in a build too)
    if (!r.ok) return;
    file = await r.json(); // (the dev server answers a missing file with a page, which is no JSON)
  } catch {
    return;
  }
  const list = Object.entries((file ?? {}) as Record<string, { db?: unknown } | null>).flatMap(([key, v]) => {
    const [name, version] = key.split('/') as [SoundName, Version], db = v?.db;
    return Object.hasOwn(SOUNDS, name) && VERSIONS.includes(version) && typeof db === 'number' && Number.isFinite(db) ? [{ name, version, db }] : [];
  }).sort((a, b) => b.db - a.db);
  if (!list.length) return;
  for (const { name, version, db } of list) {
    const tr = document.createElement('tr'), bar = document.createElement('i');
    for (const text of [SOUNDS[name].says, version.toUpperCase(), db.toFixed(1)]) {
      const td = document.createElement('td');
      td.textContent = text;
      tr.append(td);
    }
    // (as the ear has it: half as long is half as loud)
    bar.style.width = `${100 * 2 ** ((db - list[0].db) / 10)}%`;
    const td = document.createElement('td');
    td.setAttribute('aria-hidden', 'true');
    td.append(bar);
    tr.append(td);
    $('loudness').querySelector('tbody')!.append(tr);
    loudness.push({ name, version, tr });
  }
  $('loudness').hidden = false;
  showSettings();
}

function showSettings(): void {
  if (!audio) return;
  const s = audio.settings;
  for (const b of versionButtons) b.setAttribute('aria-pressed', String(s.pick(b.dataset.sound as SoundName) === b.dataset.version));
  for (const { name, version, tr } of loudness) tr.classList.toggle('chosen', s.pick(name) === version);
  $<HTMLInputElement>('volume').value = String(s.volume);
  $('mute').setAttribute('aria-pressed', String(s.muted));
  $('mute').textContent = s.muted ? 'Sound on' : 'Mute';
  $('choices').textContent = choices();
}

// a button that was clicked gives the keys back: Space then repeats the scene instead of pressing it again
$('list').addEventListener('click', (e) => { if (e.detail > 0) (e.target as HTMLElement).closest('button')?.blur(); });
$('volume').addEventListener('input', (e) => { if (audio) audio.settings.volume = Number((e.target as HTMLInputElement).value); });
$('mute').addEventListener('click', () => { if (audio) audio.settings.muted = !audio.settings.muted; });
$('all').addEventListener('click', () => {
  const first = SCENES.findIndex((_, n) => playable(n));
  if (first < 0) return;
  pick(first);
  all = true;
});
$('copy').parentElement!.hidden = !NAMES.length; // (nothing to choose just now)
$('copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(choices());
    say('Copied.');
  } catch {
    say('The browser did not let me copy. The line stands under the button.');
  }
});
$('stage').addEventListener('click', () => { if (current >= 0) pick(current); });
// (no `Input` on this page: no key ever reaches the player)
window.addEventListener('keydown', (e) => {
  if ((e.code !== 'Space' && e.code !== 'KeyR') || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.code === 'Space' && (e.target as HTMLElement).closest?.('button')) return; // (reached with Tab: Space presses it)
  e.preventDefault();
  if (!e.repeat && current >= 0) pick(current);
});

/** By his own hand: a click or a key, which is what lets the browser sound. */
function pick(n: number): void {
  all = false;
  holdAt = null;
  if (audio && !loadAsked) {
    loadAsked = true;
    audio.load();
  }
  if (ready) start(n);
  // (the browser allows sound only in a click that finds the sound engine there: this one came too early)
  else say('The stage is still being built. Pick the scene again in a moment.');
}

let start: (n: number) => void = () => undefined;

// ------------------------------------------------------------------------------------------------ the stage
/** Says what comes next and lets the browser paint it before the work blocks it. */
const stageLine = async (text: string): Promise<void> => {
  say(text);
  await new Promise<void>((done) => {
    const t = setTimeout(done, 300);
    requestAnimationFrame(() => requestAnimationFrame(() => (clearTimeout(t), done())));
  });
};
const bounded = (p: Promise<void> | undefined): Promise<unknown> => (p ? Promise.race([p.catch(() => undefined), new Promise((r) => setTimeout(r, LOAD_CAP))]) : Promise.resolve());

async function build(): Promise<void> {
  await stageLine('Shaping the valley. This takes a few seconds…');
  const { level } = await loadLevel(new URLSearchParams(), () => buildJourney(1), PREBUILT);
  const show = new SceneStage(level);
  const { sim, player } = show;
  let drawn: readonly CharacterView[] = [];
  audio = createAudio({ seen: (id) => drawn.find((v) => v.id === id), quiet: () => !SCENES[current]?.sounds.some((n) => n.endsWith('-roar')), events: sim.events, level, physics: sim.physics, playerId: () => player.id, hides: (p) => hides(sim, p), overWater: () => (player.view().motorAnim ?? player.view().anim) === 'waterSkim', snowOn: (x, y, z) => world.snowOnSurface?.(x, y, z) ?? false, season: () => (SCENES[current]?.sounds.some((n) => /^(season|call)-/.test(n)) ? null : NO_SEASON), all: true });
  audio.settings.onChange(showSettings);
  showSettings();
  void showLoudness();
  addMeters(audio.lasting);
  for (const b of versionButtons) b.disabled = false;
  for (const id of ['mute', 'volume', 'copy']) $<HTMLButtonElement>(id).disabled = false;

  await stageLine('Looking for a place for each scene…');
  SCENES.forEach((scene, n) => {
    if (show.placeOf(scene)) return;
    missing.add(n);
    sceneButtons[n].disabled = true;
    sceneButtons[n].textContent = `${n + 1}. ${scene.name}: no place found on this level`;
    for (const b of versionButtons) if (sceneButtons[n].parentElement!.contains(b)) b.disabled = true;
  });
  prepareNav(sim.physics);

  await stageLine('Planting the forest…');
  const stage = createStage($('stage'));
  const cam = new ThirdPersonCamera();
  const tilt = cam.pitch, far = cam.distance;
  const graves = cemeterySolids(level.solids);
  const passes = (s: Solid): boolean => cameraPasses(s) && !graves?.has(s);
  const headroom = tunnelHeadroom(level.decor) ?? undefined;
  const clock = (): number => sim.time + show.stepDt;
  windStartsAt(0);
  const world = components.createWorldRenderer();
  world.init(level, stage.scene, stage.renderer, sim.events, clock);
  // (the leaves of a fort's gate, as in the game: main.ts; the barred gates' bars hear their events themselves)
  sim.events.on('gate', ({ fortId, closed, seal, closeIn }) =>
    seal ? world.setSealOpen?.(fortId) : closeIn !== undefined ? world.setGateClosing?.(fortId, closeIn, sim.time) : world.setGateClosed?.(fortId, closed));
  const chars = components.createCharacterRenderer();
  chars.init(stage.scene);
  chars.attach?.(sim.events, clock);
  const vfx = components.createVfx();
  vfx?.attach(sim.events, clock);
  vfx?.init(stage.scene, stage.camera);
  const sampler: GroundSampler = (x, z, nearY) => {
    const g = sim.physics.groundHeight(x, z, nearY + 0.5);
    return { y: g.y, normal: g.solid ? { x: 0, y: 1, z: 0 } : sim.physics.terrain.normal(x, z) };
  };
  vfx?.setGroundSampler?.(sampler);
  vfx?.setLevel?.(level);
  vfx?.setPhysics?.(sim.physics);
  vfx?.setWeatherCover?.(world.weatherCover?.() ?? [], world.snowOnSurface?.bind(world));
  chars.setGroundSampler?.(sampler);
  const post = components.createPost();
  stage.onResize((w, h, dpr) => post?.setSize(w, h, dpr));
  emptyLevel(level);

  const fire = fireField(sim.physics);
  const prevPos = new Map<number, Vec3>();
  /** nothing moves: a scene that waits for the sound, one held for a picture, or one whose enemy still stands at its end */
  const still = (): boolean => !show.scene || waitTill !== null || (holdAt !== null && show.seconds >= holdAt) || (show.done && show.foeUp);

  /** the picture jumps to where he stands now, and glides from nowhere */
  const cut = (): void => {
    prevPos.clear();
    cam.pitch = tilt;
    cam.distance = far;
    cam.snap(player.pos, show.place!.yaw + (show.scene?.aside ?? 0));
  };
  show.onRound = cut;
  const place = (n: number): boolean => {
    if (!show.reset(SCENES[n])) return false;
    cut();
    return true;
  };
  const draw = (alpha: number, frameDt: number): void => {
    const held = still(), t = sim.time, dt = held ? 0 : frameDt;
    const views: CharacterView[] = sim.actors.map((a) => {
      const v = a.view(), p = prevPos.get(a.id);
      if (p && !held) v.pos = { x: p.x + (v.pos.x - p.x) * alpha, y: p.y + (v.pos.y - p.y) * alpha, z: p.z + (v.pos.z - p.z) * alpha };
      return v;
    });
    const pv = views.find((v) => v.id === player.id);
    if (vfx) cam.shake = vfx.shakeOffset();
    if (pv) {
      // (as in the game when nobody touches the mouse: main.ts followYaw)
      const speed = Math.hypot(player.vel.x, player.vel.z), heading = yawOf(player.vel);
      const turn = !held && !SCENES[current]?.aside && speed >= 2 && Math.abs(angleDiff(cam.yaw, heading)) <= 1.3;
      cam.follow(pv.pos, frameDt, sim.physics, { autoYaw: turn ? { yaw: heading, weight: 3.2 * Math.min(1, speed / 8) } : null, passes, headroom });
    }
    stage.applyCamera(cam);
    const flying = sim.projectiles.map((p) => p.view()), fires = fire.views();
    chars.sync(views, dt, t);
    chars.syncProjectiles(flying, dt, t);
    vfx?.update(dt, views, t, flying, fires);
    world.update(stage.camera, t, dt, views, flying);
    if (post) post.render(stage.renderer, stage.scene, stage.camera, t);
    else stage.renderer.render(stage.scene, stage.camera);
    vfx?.drawScreen(stage.beginOverlay(), stage.width, stage.height, t, stage.project);
    // His feet of this frame; null: none came down. The renderer marks no foot while he runs ON the water, so nobody can tell there: his steps
    // are then the simulation's events.
    const contacts = stage.scene.userData.snowContacts as Map<number, readonly SnowContact[]> | undefined;
    const feet = !contacts || (pv?.motorAnim ?? pv?.anim) === 'waterSkim' ? undefined : (contacts.get(player.id) ?? null);
    if (contacts && !held) show.bootDown(contacts);
    drawn = views;
    // (the held charge is the HUD's field: the player's view has none)
    audio!.frame(stage.camera.matrixWorld.elements, held, pv && Object.assign(pv, { fireCharge: (player.hud() as Partial<HudView>).fireCharge }), fires, feet, flying, contacts);
    showLasting(audio!.lasting);
  };

  await stageLine('Grinding the ink…');
  const first = SCENES.findIndex((_, n) => !missing.has(n));
  if (first < 0) throw new Error('no scene has a place on this level');
  await Promise.all([bounded((chars as { ready?: Promise<void> }).ready), bounded((world as { ready?: Promise<void> }).ready)]);
  place(first);
  draw(1, 0);
  // (the first cut must not stutter: every shader is compiled before the first scene)
  try {
    const extra = [world, post].flatMap((x) => (x as { warmExtras?(): WarmExtra[] } | null)?.warmExtras?.() ?? []);
    const variants = [chars, vfx].flatMap((x) => (x as { warmVariants?(): WarmVariant[] } | null)?.warmVariants?.() ?? []);
    await Promise.race([warmUp(stage.renderer, stage.scene, stage.camera, () => draw(1, 0), extra, variants), new Promise((r) => setTimeout(r, LOAD_CAP))]);
  } catch (e) {
    console.warn('GPU warm-up skipped:', e);
  }
  await frames(2);

  start = (n) => {
    if (!place(n)) return;
    draw(1, 0); // (the ear is at the new place before its first step: a slow frame holds many)
    current = n;
    rest = 0;
    sceneButtons.forEach((b, i) => (i === n ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current')));
    $('title').textContent = SCENES[n].name;
    $('heard').textContent = '';
    sounding = -1;
    named.clear();
    heardBefore = audio!.heard.reduce((m, h) => Math.max(m, h.at), -Infinity);
    // (without a click there is no sound to wait for)
    waitTill = !loadAsked || audio!.ready ? null : performance.now() + SOUND_WAIT * 1000;
    say(waitTill === null ? (loadAsked ? '' : 'Silent: the browser allows sound only after a click.') : 'Waiting for the sound…');
  };

  // What has begun in this scene, each once however often it was heard, and after it what lasts now: that may have begun in the scene before.
  // (kept here: `heard` remembers only the last sixteen, and five rounds have more)
  const named = new Set<string>();
  const lasting = Object.keys(audio!.lasting) as (keyof typeof audio.lasting)[];
  let newest = NaN, sounding = -1;
  const showHeard = (): void => {
    const last = audio!.heard.length ? audio!.heard[audio!.heard.length - 1].at : NaN;
    let now = 0;
    for (let i = 0; i < lasting.length; i++) if (audio!.lasting[lasting[i]] >= 0.05) now |= 1 << i;
    if (Object.is(last, newest) && now === sounding) return;
    newest = last;
    sounding = now;
    for (const h of audio!.heard) if (h.at > heardBefore && !(h.name in audio!.lasting) && (showNext || !h.silent)) named.add(h.silent ? `(${h.name})` : SOUNDS[h.name].versions > 1 ? `${h.name} ${h.version.toUpperCase()}` : h.name);
    const on = lasting.filter((n, i) => now & (1 << i) && (showNext || SOUNDS[n].made)).map((n) => (SOUNDS[n].made ? n : `(${n})`));
    $('heard').textContent = [...named, ...on].join(' · ');
  };
  new Loop({
    step() {
      if (current >= 0 && !still()) show.step((id, p) => prevPos.set(id, { x: p.x, y: p.y, z: p.z }));
    },
    render(alpha, frameDt) {
      if (waitTill !== null && (audio!.ready || performance.now() >= waitTill)) {
        say(audio!.ready ? '' : 'The sound was not ready in 5 seconds, so this scene plays silent.');
        waitTill = null;
      }
      draw(alpha, frameDt);
      if (current < 0) return;
      showHeard();
      if (holdAt !== null && show.seconds >= holdAt) document.documentElement.dataset.held = String(holdAt);
      if (!all || !show.done) return;
      rest += frameDt;
      if (rest < (SCENES[current].lasts ? LASTS : BETWEEN)) return;
      const next = SCENES.findIndex((_, n) => n > current && playable(n));
      if (next < 0) all = false;
      else start(next);
    },
  }).start();

  ready = true;
  $<HTMLButtonElement>('all').disabled = false;
  say('Ready. Pick a scene.');
  const q = new URLSearchParams(location.search), wanted = Number(q.get('scene')) - 1;
  if (q.has('scene') && SCENES[wanted] && !missing.has(wanted)) {
    const at = Number(q.get('at'));
    holdAt = q.has('at') && Number.isFinite(at) && at >= 0 ? at : null;
    start(wanted);
  } else if (q.has('scene')) say('That scene is not here.');
}

build().catch((e) => {
  console.error(e);
  say('The stage could not be built. The browser console says why.');
});
