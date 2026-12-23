// From the repo root: node src/world/journey/sakuraWhiteSight.mjs [port] [runs]
// Headless only. Can the player SEE the white ninja of the hidden shuriken coming, in the picture as it is drawn? The real game runs, a player takes the find and sprints out, and in every warning of
// the white the pixels of his figure that survive in the drawn scene are counted against the pixels he would have with nothing before him (the way of hunterSight.mjs). A line of sight that knows
// only solids cannot answer this: the cherries' blossom is no solid.
// The world is held by never letting it run by itself: the game's own loop is stopped as the player steps out of the ink swipe, and from there this script calls its two hooks, one step and one
// picture at a time. A sample draws the finished picture again into a target of its own and calls neither hook, so no clock moves. That it changes nothing is not taken on trust: the worst run is
// played once more without any sample or photograph, and every step of the two must agree to the last bit.
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { mkdir, rm, writeFile } from 'node:fs/promises';

const port = Number(process.argv[2] ?? 5196), runs = Number(process.argv[3] ?? 20);
if (![port, runs].every((n) => Number.isInteger(n) && n > 0)) throw Error('Usage: node src/world/journey/sakuraWhiteSight.mjs [port] [runs]');

// The Mechanics Lead (32479e64): half of him, or his mark at the picture's edge, for 0.5 s of the warning, in 18 of 20 of the warnings that end in a cut. The player's own body counts as cover.
const BAR = 0.5, SHARE = 0.9, THRESHOLDS = [1 / 3, 1 / 2, 3 / 4], HALF = 1;
const PLAN = {
  white: 2510, find: 701,
  // The places of cap3.strike.mjs: first the one from which he reaches the find, then round the white's post and out along the path to the camp's opening.
  grab: [35.5, -81.2],
  goals: [[37.2, -79], [35.5, -75], [35.5, -72.4], [35.6, -71.4], [36.5, -70], [38.4, -69.2], [40.8, -69.1], [43.2, -68.8], [45.2, -68.5], [46.8, -68.5], [48.6, -69], [48.4, -71.6],
    [49, -74.4], [51.8, -74.6], [54, -77]],
  // The opening counts as reached from 2.5 m, and the maze's trail goes on from beside it, both as in sakuraWhite.measure.test.ts.
  opening: [54, -77], by: 2.5, trailFrom: [54, -79.5],
  // Seconds: the ink swipe holds his keys for 0.85 s, so he sets off after it; a grab or a flight that takes longer than these has failed.
  setsOff: 1, grabLimit: 15, flightLimit: 75,
  // The game's camera does not follow a man who runs towards it (over 1.3 rad off, followYaw in main.ts). There a player turns the mouse, at this many radians a second, until the game takes over.
  letsGo: 1.3, turn: 2 * Math.PI,
  every: 3, photos: [0.2, 0.4, 0.6],
};

// ---------------------------------------------------------------- a test-only Vite transform: nothing of it is in the shipped game
const patched = new Set();
let broken;
function hook(src, id) {
  const file = id.split('?')[0];
  const replace = (anchor, value) => {
    if (src.split(anchor).length !== 2) throw Error(`White sight hook changed: "${anchor}" is not found exactly once in ${file}`);
    src = src.replace(anchor, () => value);
    patched.add(file.slice(file.lastIndexOf('/src/')));
  };
  try {
    if (file.endsWith('/src/world/journey/sakuraMaze.ts')) {
      replace('export const SAKURA_MAZE_ON = { on: false };', 'export const SAKURA_MAZE_ON = { on: true };');
      // (the steps to the tower's roof too: the maze ships with them, and his second strike often falls beside them)
      replace('export const SAKURA_STEPS_ON = { on: false };', 'export const SAKURA_STEPS_ON = { on: true };');
    }
    else if (file.endsWith('/src/world/sakuraGround.ts')) replace('export const SAKURA_GROUND_ON = { on: false };', 'export const SAKURA_GROUND_ON = { on: true };');
    else if (file.endsWith('/src/world/journey/sakuraHidden.ts')) replace('export const SAKURA_HIDDEN_ON = { on: false };', 'export const SAKURA_HIDDEN_ON = { on: true };');
    else if (file.endsWith('/src/game/main.ts')) {
      // The loop stops in the same breath in which the run starts: until then no step reaches the sim, so every run begins at sim time 0 however long the page took to load.
      replace(".then(() => playerSpawn('start'));", `.then(() => {
        playerSpawn('start');
        loop.stop();
        window.sightGame = { sim, level, player, cam, loop, stage, chars, vfx, world, post, THREE, Rng: sightMath.Rng, hiddenWay: sightHidden.hiddenWay, sakuraTrail: sightMaze.sakuraTrail,
          on: { maze: sightMaze.SAKURA_MAZE_ON.on, ground: sightGround.SAKURA_GROUND_ON.on, hidden: sightHidden.SAKURA_HIDDEN_ON.on, steps: sightMaze.SAKURA_STEPS_ON.on } };
      });`);
      src += `
import * as sightMath from '../core/math';
import * as sightHidden from '../world/journey/sakuraHidden';
import * as sightMaze from '../world/journey/sakuraMaze';
import * as sightGround from '../world/sakuraGround';
`;
    } else return;
  } catch (e) {
    broken ??= e;
    throw e;
  }
  return src;
}

// ---------------------------------------------------------------- in the page: one run
// `plain`: nothing is sampled or photographed. `bare`: the cherries carry no blossom. `board`: while a sample is taken, a board stands half way between the camera and him.
function setUp({ plan, run, plain, bare, board }) {
  const { sim, level, player, cam, loop, stage, chars, vfx, world, post, THREE: T, Rng, hiddenWay, sakuraTrail, on } = window.sightGame;
  const { renderer, camera, scene } = stage, DT = 1 / 60;
  if (!on.maze || !on.ground || !on.hidden || !on.steps) throw Error(`The switches of the maze are wrong: ${JSON.stringify(on)}`);
  const white = sim.actors.find((a) => a.id === plan.white);
  if (!white || !level.finds?.some((f) => f.id === plan.find)) throw Error('The white or his shuriken is not on this level');
  // These are private to their classes. A rename must stop the script, not turn into a reading of nothing.
  if (typeof white.seq !== 'string' || !Array.isArray(vfx?.offscreen?.tells) || !(chars.actors instanceof Map) || !world.root || !world.sight?.pass || !world.forest?.meshes || !loop.hooks) {
    throw Error('A private field this script reads has gone (seq, offscreen.tells, actors, root, sight, forest or hooks), or the forest did not load');
  }
  if (sim.time !== 0) throw Error(`The run did not begin at sim time 0 but at ${sim.time}`);
  // While the page loaded, the camera glided by the real length of the frames, and the white chooses his place by the camera. It is set down afresh, or no two calls would play the same run.
  cam.snap(player.pos, level.spawns.playerYaw);
  // The veil fades by the clock on the wall, and the steps may be faster than that: it must not lie over a photograph.
  document.getElementById('boot-veil')?.remove();

  if (bare) {
    // The material is hidden and not the mesh, because the forest sets every mesh's own `visible` again in each frame.
    const blossom = new Set(world.forest.meshes.filter((m) => /^(CherryBlossom|sakura-trail|sakura-wall)_/.test(m.name) && m.material.alphaTest > 0).map((m) => m.material));
    if (!blossom.size) throw Error('No cherry blossom found to hide');
    for (const m of blossom) m.visible = false;
  }

  // --- the player: the pause and the line of his own of sakuraWhite.measure.test.ts, by the run's number
  const rng = new Rng(run * 7919 + 17), pause = rng.range(0, 0.5), dx = rng.range(-0.4, 0.4), dz = rng.range(-0.4, 0.4);
  const flat = (p, x, z) => Math.hypot(p[0] - x, p[1] - z);
  const trail = sakuraTrail(), from = trail.reduce((b, p, i) => (flat(p, ...plan.trailFrom) < flat(trail[b], ...plan.trailFrom) ? i : b), 0);
  // The trail behind the opening is there so that he runs on while a warning that began before it is still open.
  const line = [...plan.goals, ...trail.slice(from, from + 40)].map(([x, z]) => [x + dx + rng.range(-0.2, 0.2), z + dz + rng.range(-0.2, 0.2)]);
  let k = 0, takenAt = null, through = false, died = false, heading = null;
  const turned = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
  function aim() {
    heading = null;
    const p = player.pos;
    if (sim.time < plan.setsOff || (takenAt !== null && sim.time < takenAt + pause)) return;
    // A blow may throw him past a place, so one that is nearer to the next has passed it too.
    if (takenAt !== null) while (k < line.length - 1 && (flat(line[k], p.x, p.z) < 1.2 || flat(line[k + 1], p.x, p.z) < flat(line[k], p.x, p.z))) k++;
    const goal = takenAt === null ? plan.grab : line[k];
    heading = Math.atan2(goal[0] - p.x, goal[1] - p.z);
    const off = turned(heading, cam.yaw);
    if (Math.abs(off) > plan.letsGo) cam.yaw += Math.sign(off) * plan.turn * DT;
  }
  const simStep = sim.step.bind(sim);
  sim.step = (input, dt) => {
    if (heading !== null) {
      // The white chooses his place by the camera in this input, so its yaw stays the true one and the stick is turned instead.
      const a = turned(heading, input.cameraYaw);
      input.move = { x: -Math.sin(a), y: Math.cos(a) };
      input.down.sprint = takenAt !== null;
    }
    return simStep(input, dt);
  };

  // --- the warnings
  const way = hiddenWay(), warnings = [];
  const wayD = (x, z) => way.reduce((least, b, i) => {
    if (!i) return least;
    const a = way[i - 1], ex = b[0] - a[0], ez = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez || 1)));
    return Math.min(least, Math.hypot(x - a[0] - ex * t, z - a[1] - ez * t));
  }, Infinity);
  let open = null, begins = null, ends = null;
  sim.events.on('maxShurikenUp', (e) => { if (e.gained) takenAt ??= sim.time; });
  sim.events.on('enemyTelegraph', (e) => {
    if (e.enemyId !== plan.white || takenAt === null || through) return;
    if (open) ends ??= 'another warning began';
    begins = { at: [e.pos.x, e.pos.z], way: wayD(e.pos.x, e.pos.z), gap: Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z), samples: [], steps: 0, photos: 0 };
  });
  // Every cut of his is published as a `swipe`, whether it lands on somebody or not.
  sim.events.on('swipe', (e) => { if (open && e.ownerId === plan.white) ends = 'cut'; });
  sim.events.on('teleportCancelled', (e) => { if (open && e.actorId === plan.white) ends ??= `called off (${e.reason})`; });
  sim.events.on('playerDied', () => { died = true; });

  // --- the counting
  const width = Math.round(stage.width * stage.dpr), height = Math.round(stage.height * stage.dpr);
  const target = new T.WebGLRenderTarget(width, height), pixels = new Uint8Array(width * height * 4), chest = new T.Vector3();
  function count() {
    // The ink post leaves out the leaves it melts before the player and washes them in faintly afterwards (sight.ts, pass 1). Without the same pass they would stand here as solid as wood.
    const { pass, active } = world.sight, before = { target: renderer.getRenderTarget(), pass: pass.value, shadows: renderer.shadowMap.autoUpdate };
    try {
      pass.value = active ? 1 : 0;
      renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels);
    } finally {
      pass.value = before.pass;
      renderer.shadowMap.autoUpdate = before.shadows;
      renderer.setRenderTarget(before.target);
    }
    let n = 0;
    for (let i = 0; i < pixels.length; i += 4) if (pixels[i] > 248 && pixels[i + 1] < 6 && pixels[i + 2] > 248) n++;
    return n;
  }
  function without(things, fn) {
    const hidden = things.filter((o) => o?.visible);
    for (const o of hidden) o.visible = false;
    try { return fn(); } finally { for (const o of hidden) o.visible = true; }
  }
  // Skinning, the portal's own holes and the depth stay as they are: only the colour of the fragments of his figure that survive is replaced.
  const masks = new Map();
  function figure() {
    const actor = chars.actors.get(plan.white), nothing = { visible: 0, noPlayer: 0, noEffects: 0, total: 0 };
    if (!actor) throw Error('The white has no drawn figure');
    if (!actor.root.visible) return nothing;
    const coat = actor.root.children.filter((o) => actor.coats.includes(o.material)), rest = actor.root.children.filter((o) => !coat.includes(o));
    if (!coat.length) throw Error('No coat meshes on the white');
    const own = new Map(coat.map((o) => [o, o.material]));
    try {
      for (const [o, base] of own) {
        if (!masks.has(base)) {
          const mask = base.clone();
          mask.uniforms = base.uniforms;
          mask.fragmentShader = base.fragmentShader.replace('#include <fog_fragment>', 'gl_FragColor=vec4(1.,0.,1.,1.);');
          if (mask.fragmentShader === base.fragmentShader) throw Error('Coat shader changed');
          masks.set(base, mask);
        }
        o.material = masks.get(base);
      }
      const total = without([...scene.children.filter((o) => o !== actor.root), ...rest], count);
      if (!total) return nothing;
      const him = chars.actors.get(player.id), solid = new Set([world.root, ...chars.stars.values()]);
      if (!him) throw Error('The player has no drawn figure');
      for (const a of chars.actors.values()) solid.add(a.root).add(a.scarf?.mesh);
      const effects = [...scene.children.filter((o) => !solid.has(o)), ...rest, actor.scarf?.mesh];
      const out = { visible: count(), noPlayer: without([him.root, him.scarf?.mesh], count), noEffects: without(effects, count), total };
      if (Math.max(out.visible, out.noPlayer, out.noEffects) > total) throw Error(`Invalid coat mask: ${JSON.stringify(out)}`);
      return out;
    } finally {
      for (const [o, base] of own) o.material = base;
    }
  }
  let plank = null;
  const state = () => [sim.time, player.pos.x, player.pos.y, player.pos.z, white.pos.x, white.pos.y, white.pos.z, cam.position.x, cam.position.y, cam.position.z];
  function sample() {
    // The library takes the ids of new materials from Math.random, and the dice of the page must not notice that.
    const dice = Math.random, before = state().join();
    Math.random = () => 0.5;
    try {
      // The marks ask the same question of the same point (offscreen.ts): is his chest in the picture?
      chest.set(white.pos.x, white.pos.y + 1.2, white.pos.z).project(camera);
      const inside = chest.z < 1 && Math.abs(chest.x) <= 1 && Math.abs(chest.y) <= 1;
      const mark = !inside && vfx.offscreen.shown > 0 && vfx.offscreen.tells.some((t) => t.live && t.id === plan.white && t.alpha > 0 && Number.isFinite(t.at));
      if (board) {
        plank ??= new T.Mesh(new T.PlaneGeometry(6, 6), new T.MeshBasicMaterial({ color: 0, side: T.DoubleSide }));
        plank.position.set(white.pos.x, white.pos.y + 1, white.pos.z).lerp(camera.position, 0.5);
        plank.lookAt(camera.position);
        scene.add(plank);
      }
      return { inside, mark, ...figure() };
    } finally {
      if (plank) scene.remove(plank);
      Math.random = dice;
      if (state().join() !== before) throw Error('The world moved while it was held');
    }
  }

  // --- one step and one picture at a time
  const trace = [];
  const breathe = () => new Promise((done) => setTimeout(done));
  /** The same picture once more on the canvas, for the photograph: a pure redraw, no hook and no clock. */
  const present = () => new Promise((done) => requestAnimationFrame(() => {
    post.render(renderer, scene, camera, sim.time);
    requestAnimationFrame(() => done());
  }));
  function step() {
    aim();
    loop.hooks.step(DT);
    loop.hooks.render(1, DT);
    trace.push(...state());
    // Some strikes end with no event at all (over a hazard, or broken off in the leap): then only his own sequence says so.
    if (open && !ends && white.seq !== 'tell' && white.seq !== 'leap') ends = 'broken off without an event';
    if (open && !ends && died) ends = 'the player died';
    if (open && ends) {
      Object.assign(open, { end: ends, length: sim.time - open.start });
      open = null;
    }
    ends = null;
    if (begins) {
      open = Object.assign(begins, { start: sim.time });
      warnings.push(open);
      begins = null;
    } else if (open) open.steps++;
    if (takenAt !== null && flat(plan.opening, player.pos.x, player.pos.z) < plan.by) through = true;
    if (open && !plain && open.steps % plan.every === 0) open.samples.push({ at: sim.time - open.start, ...sample() });
  }
  const over = () => {
    if (takenAt === null && sim.time > plan.grabLimit) throw Error(`Run ${run}: he did not reach the shuriken in ${plan.grabLimit} s, he is at ${player.pos.x.toFixed(1)}, ${player.pos.z.toFixed(1)}`);
    return !open && (through || died || (takenAt !== null && sim.time > takenAt + plan.flightLimit));
  };
  window.sightRun = {
    /** Runs on to the next photograph (its warning and its number), or to the end (null). */
    async go() {
      for (let n = 1; !over(); n++) {
        step();
        if (n % 20 === 0) await breathe();
        if (!open || plain || open.photos >= plan.photos.length || sim.time - open.start < plan.photos[open.photos] - 1e-6) continue;
        await present();
        return { warning: warnings.length - 1, photo: open.photos++ };
      }
      return null;
    },
    result: () => ({ run, pause, warnings, trace, through, died, time: sim.time, at: [player.pos.x, player.pos.z] }),
  };
}

// ---------------------------------------------------------------- outside: the runs and what they say
// His own scarf, flash and light are him and hide nothing (the Mechanics Lead 6ae1fa6f): what covers him is the wood and the player's body. `strict` counts them as cover, printed beside it.
const seen = (s, share = THRESHOLDS[HALF]) => s.mark || (s.inside && s.total > 0 && s.noEffects / s.total >= share);
const strict = (s) => s.mark || (s.inside && s.total > 0 && s.visible / s.total >= THRESHOLDS[HALF]);
const secs = (w, is) => w.samples.reduce((sum, s) => sum + (is(s) ? s.secs : 0), 0);
const two = (v) => v.toFixed(2);
const median = (v) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] ?? 0;
function judge(w, run, nth) {
  // A sample stands for the time until the next one, and the last for what is left, so the parts add up to the warning's own length.
  w.samples.forEach((s, i) => { s.secs = (w.samples[i + 1]?.at ?? w.length) - s.at; });
  let stretch = 0, longest = 0;
  for (const s of w.samples) longest = Math.max(longest, (stretch = seen(s) ? 0 : stretch + s.secs));
  const share = THRESHOLDS[HALF], behind = (s) => !seen(s) && s.inside && s.total > 0;
  return Object.assign(w, {
    run, nth, longest, seconds: THRESHOLDS.map((t) => secs(w, (s) => seen(s, t))),
    last: w.samples.filter((s) => s.at + s.secs > w.length - 0.2 + 1e-6).every((s) => seen(s)),
    byPlayer: secs(w, (s) => behind(s) && s.noPlayer / s.total >= share), byEffects: secs(w, (s) => seen(s) && !strict(s)),
    marked: secs(w, (s) => s.mark), unmarked: secs(w, (s) => !s.inside && !s.mark), undrawn: secs(w, (s) => s.inside && !s.total), pixels: median(w.samples.map((s) => s.visible)),
  });
}
const row = (w) => [
  `SIGHT run ${w.run}`, `warning ${w.nth}`, `opened at (${w.at.map((v) => v.toFixed(1)).join(', ')})`, `${w.way.toFixed(1)} m from the middle of the path`, `${w.gap.toFixed(1)} m from the player`,
  `visible ${two(w.seconds[HALF])} s of ${two(w.length)} (a third ${two(w.seconds[0])}, three quarters ${two(w.seconds[2])}; by a mark ${two(w.marked)})`, `longest hidden ${two(w.longest)} s`,
  `last 0.2 s before the cut ${w.end !== 'cut' ? 'no cut' : w.last ? 'visible' : 'NOT visible'}`, w.end,
  `hidden by the player ${two(w.byPlayer)}, behind his own scarf and light, not counted as hidden, ${two(w.byEffects)}, outside with no mark ${two(w.unmarked)}, not drawn yet ${two(w.undrawn)}`,
  `${w.pixels} px at the median`,
].join(' | ');
const difference = (a, b) => {
  const i = a.trace.findIndex((v, n) => v !== b.trace[n]);
  if (i >= 0) return `they part at step ${Math.floor(i / 10) + 1}`;
  return a.trace.length === b.trace.length ? null : `one takes ${a.trace.length / 10} steps, the other ${b.trace.length / 10}`;
};

const failures = [];
const server = await createServer({ server: { host: '127.0.0.1', port, strictPort: true, hmr: false }, plugins: [{ name: 'white-sight', enforce: 'pre', transform: hook }], logLevel: 'error' });
let browser;

async function play(run, { plain = false, bare = false, board = false } = {}) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } }), errors = [];
  const check = () => { if (broken ?? errors[0]) throw broken ?? errors[0]; };
  page.on('pageerror', (e) => errors.push(e));
  page.on('console', (m) => { if (m.type() === 'error') console.log(`  the page, run ${run}: ${m.text().slice(0, 300)}`); });
  try {
    await page.addInitScript((seed) => {
      Math.random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
    }, run);
    await page.goto(`http://127.0.0.1:${port}/game.html?debug&at=36.8,-80.4&yaw=-150`, { waitUntil: 'commit', timeout: 300000 });
    for (const end = Date.now() + 300000; !(await page.evaluate(() => !!window.sightGame)); await page.waitForTimeout(250)) {
      check();
      if (Date.now() > end) throw Error('The game did not start in 300 s');
    }
    check();
    if (patched.size !== 4) throw Error(`The hook reached only ${[...patched].join(', ')}`);
    await page.evaluate(setUp, { plan: PLAN, run, plain, bare, board });
    const photos = [];
    for (let stop; (stop = await page.evaluate(() => window.sightRun.go())); check()) (photos[stop.warning] ??= [])[stop.photo] = await page.screenshot({ timeout: 120000 });
    check();
    const r = await page.evaluate(() => window.sightRun.result());
    if (!plain) r.warnings.forEach((w, i) => judge(w, run, i + 1));
    return { ...r, photos };
  } finally {
    await page.close();
  }
}

try {
  await server.listen();
  browser = await chromium.launch({ headless: true, args: process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] : [] });
  const names = PLAN.photos.map((t) => `shots/white-sight-${t}.png`);
  await mkdir('shots', { recursive: true });
  // Pictures of an earlier call beside the numbers of this one would mislead.
  for (const name of names) await rm(name, { force: true });

  const all = [], ways = new Map(), traces = new Map();
  let kept = null;
  // The worst is sought among the cuts, for a warning called off after a moment is short and not hidden.
  const worse = (a, b) => (a.end === 'cut') !== (b.end === 'cut') ? (a.end === 'cut' ? -1 : 1) : a.seconds[HALF] - b.seconds[HALF] || b.longest - a.longest;
  for (let run = 1; run <= runs; run++) {
    const r = await play(run), key = r.trace.join();
    if (ways.has(key)) failures.push(`runs ${ways.get(key)} and ${run} are the same run`);
    ways.set(key, run);
    traces.set(run, r.trace);
    if (!r.through && !r.died) failures.push(`run ${run} never reached the camp's opening`);
    for (const w of r.warnings) console.log(row(w));
    const fate = r.died ? 'died' : r.through ? 'through the opening' : 'stuck', at = r.at.map((v) => v.toFixed(1)).join(', ');
    console.log(`  run ${run}: stood ${two(r.pause)} s, ${r.warnings.length} warnings, ${fate} at (${at}) after ${two(r.time)} s`);
    all.push(...r.warnings);
    // Only the run with the worst warning so far keeps its pictures, for twenty runs of them are a lot to hold.
    const low = [...r.warnings].sort(worse)[0];
    if (low && (!kept || worse(low, kept.low) < 0)) kept = { low, r };
  }

  if (!kept) failures.push('no warning at all was seen, so this shows nothing');
  else {
    const { low, r } = kept, cuts = all.filter((w) => w.end === 'cut'), full = (w) => w.seconds[HALF] >= BAR - 1e-6, of = (list) => `${list.filter(full).length} of ${list.length}`;
    const total = (key) => two(all.reduce((s, w) => s + w[key], 0));
    const first = all.filter((w) => w.nth === 1), second = all.filter((w) => w.nth === 2);
    console.log(`\nWarnings in all ${all.length}, of them ended in a cut ${cuts.length}.`);
    console.log(`Visible for ${BAR} s or more: ${of(all)}; the first of a run ${of(first)}; the second ${of(second)}; those that ended in a cut ${of(cuts)}.`);
    const by = (i) => `${all.filter((w) => w.seconds[i] >= BAR - 1e-6).length} of ${all.length}`;
    console.log(`With a third of him as the measure ${by(0)}, with three quarters ${by(2)}.`);
    console.log(`Seconds he was hidden in all ${two(all.reduce((s, w) => s + w.length - w.seconds[HALF], 0))}:`);
    console.log(`  ${total('byPlayer')} would have been visible without the player's body and scarf. Behind his own scarf and light, not counted as hidden: ${total('byEffects')}.`);
    console.log('The worst five:');
    for (const w of [...all].sort(worse).slice(0, 5)) console.log(`  ${row(w)}`);

    const pictures = r.photos[low.nth - 1] ?? [];
    for (const [i, name] of names.entries()) if (pictures[i]) await writeFile(name, pictures[i]);
    console.log(`Pictures of run ${low.run}, warning ${low.nth}: ${names.filter((_, i) => pictures[i]).join(', ') || 'none, it was too short'}`);
    await writeFile('shots/white-sight.json', JSON.stringify({ bar: BAR, thresholds: THRESHOLDS, warnings: all }, null, 2) + '\n');

    // --- the same run with nothing sampled: the holding must have changed nothing
    const plain = await play(low.run, { plain: true }), parted = difference(r, plain);
    const same = `the same in all ${r.trace.length / 10} steps, it ends at (${plain.at.map((v) => v.toFixed(3)).join(', ')}) after ${plain.time.toFixed(3)} s`;
    console.log(`Run ${low.run} without any sampling: ${parted ?? same}`);
    if (parted) failures.push(`holding the world changed run ${low.run} (${parted})`);

    // --- the control: the same run with no blossom on the cherries
    // Behind a solid the blossom changes nothing, so it is sought among the worst cuts, one after another, until one shows a clear rise.
    let rose = false;
    for (const w of [...cuts].sort(worse).slice(0, 5)) {
      const bare = await play(w.run, { bare: true }), other = difference({ trace: traces.get(w.run) }, bare), twin = bare.warnings[w.nth - 1];
      if (other || !twin) { failures.push(`the control is not the same run ${w.run} (${other ?? 'the warning is missing'})`); break; }
      const was = w.seconds[HALF], is = twin.seconds[HALF], ink = (q) => q.samples.reduce((sum, v) => sum + v.visible, 0);
      // Clearly: three samples more, or half of what was hidden where less than that was left to win; and more of him in pixels.
      rose = is - was >= Math.min(0.15, (w.length - was) / 2) - 1e-6 && ink(twin) > ink(w);
      const where = `run ${w.run}, warning ${w.nth} at (${w.at.map((v) => v.toFixed(1)).join(', ')})`;
      console.log(`CONTROL without the blossom, ${where}: visible ${two(was)} s -> ${two(is)} s, ${ink(w)} -> ${ink(twin)} px${rose ? '' : ', so something solid hides him there'}`);
      if (rose) break;
    }
    // Where no blossom hides him any more (so it is since the wood by the fence was thickened and the cherries before the camera open as whole trees), it cannot show that this count sees a screen at all.
    // Then a board does: the same run with one between him and the camera, and not a pixel of him may be left.
    if (!rose && cuts.length) {
      const w = [...cuts].sort(worse)[0], shut = await play(w.run, { board: true }), other = difference({ trace: traces.get(w.run) }, shut), twin = shut.warnings[w.nth - 1];
      if (other || !twin) failures.push(`the control with the board is not the same run ${w.run} (${other ?? 'the warning is missing'})`);
      else {
        const ink = (q) => q.samples.reduce((sum, v) => sum + v.visible, 0);
        console.log(`CONTROL no blossom hides him in the five worst; with a board before him, run ${w.run}, warning ${w.nth}: ${ink(w)} -> ${ink(twin)} px`);
        if (!ink(w) || ink(twin)) failures.push('a board between him and the camera does not hide him, so this measures something else');
      }
    }

    const short = cuts.filter((w) => !full(w));
    if (!cuts.length) failures.push('no warning ended in a cut, so the bar was not tested');
    const enough = cuts.length - short.length >= Math.ceil(SHARE * cuts.length);
    if (!enough) failures.push(`the white ninja was visible for less than ${BAR} s in ${short.length} of the ${cuts.length} warnings that ended in a cut`);
  }
  if (failures.length) {
    console.log(`\nFAILED: ${failures.join('; ')}.`);
    process.exitCode = 1;
  } else console.log(`\nPASSED: at least ${SHARE * 100} % of the warnings that ended in a cut showed the white ninja for at least ${BAR} s.`);
} finally {
  await browser?.close();
  await server.close();
}
