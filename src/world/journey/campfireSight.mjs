// From the repo root: node src/world/journey/campfireSight.mjs <folder> <port> [runs]
// Headless only. Does the player SEE the warnings that hurt him in the fight at the campfire (campfireFight.ts), in the picture as it is drawn? campfireLive.test.ts asks it with lines past solids;
// blossom is no solid, and the game opens the trees between camera and player, so only the picture can answer. The real game runs with the two players of that test, and in every warning of the
// three the pixels of the one who warns, his portal and his sparks among them, are counted against the pixels he would have with nothing before him.
// The way is that of sakuraWhiteSight.mjs: the game's own loop is stopped as the player steps out of the ink swipe, and this script calls its two hooks, one step and one picture at a time. A
// sample draws the held scene again into a target of its own, so no clock moves. That it changes nothing is proved at the end by one run without any sample, equal to the last bit.
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const [folder, portText, runsText = '20'] = process.argv.slice(2), port = Number(portText), runs = Number(runsText);
if (!folder || ![port, runs].every((n) => Number.isInteger(n) && n > 0)) throw Error('Usage: node src/world/journey/campfireSight.mjs <folder> <port> [runs]');
if (port === 5173) throw Error('Port 5173 is the live server of the user');

// The Mechanics Lead (a555f6a6): half of him, for 0.3 s added up, of the first 0.5 s; and of the warnings that end in a hit not one may miss that.
const HALF = 0.5, NEED = 0.3, WINDOW = 0.5, EPS = 1e-6;
// TWO BARS (the Mechanics Lead 1605f5bc). Under the measure above, a warning that hit is listed by name and he rules on each: these he has accepted.
// TRULY HIDDEN, less than a quarter of him at every sample, whether it hit or not: stays at zero, and nothing is ever accepted there.
// The one below is under the measure only because it counts see-through smoke as a wall: in the picture he is plainly there (1b86cd8d). The measure is NOT changed for it. To see what was
// accepted: SIGHT_ONLY=ordinary:4, then campfire-sight-…-ordinary-4-warning-6-least.png, the moment with the least of him.
const QUARTER = 0.25, ACCEPTED = { 'ordinary 4 warning 6': "the berserker's rush behind the camp fire's smoke: seen for 0.25 s, at least 40 % of him at every sample (1605f5bc, 1b86cd8d)" };
const PLAN = {
  group: 345, berserker: 2511, whites: [2512, 2513], window: WINDOW, every: 0.05, limit: 240,
  // The terms of campfireLive.test.ts, which exports nothing: the way in, the first place on the ring, and how often each player misses a strike.
  lane: [-44.6, -146.4], entry: [-45.2, -141], centre: [-53, -134], miss: { decent: 0.2, ordinary: 0.5 },
  // Ink farther from him than this is what he left behind (the portal he went into), and says nothing of where he warns.
  own: 4,
  // Under this share it is asked what covers him. It lies above the half, so that the warnings nearest to a hidden one get an answer too.
  ask: 0.75,
};
const PLAYERS = Object.keys(PLAN.miss);

// ---------------------------------------------------------------- a test-only Vite transform: nothing of it is in the shipped game
const patched = new Set();
let broken;
const SWITCHES = { '/src/world/journey/campfire.ts': 'CAMPFIRE_ON', '/src/world/campfireGround.ts': 'CAMPFIRE_GROUND_ON', '/src/world/journey/campfireFight.ts': 'CAMPFIRE_FIGHT_ON' };
function hook(src, id) {
  const file = id.split('?')[0], path = file.slice(file.lastIndexOf('/src/'));
  const replace = (anchor, value) => {
    if (src.split(anchor).length !== 2) throw Error(`Campfire sight hook changed: "${anchor}" is not found exactly once in ${file}`);
    src = src.replace(anchor, () => value);
    patched.add(path);
  };
  try {
    const name = SWITCHES[path];
    // (on, whether the journey ships so or not)
    if (name) { if (src.includes(`export const ${name} = { on: true };`)) patched.add(path); else replace(`export const ${name} = { on: false };`, `export const ${name} = { on: true };`); }
    else if (path === '/src/game/main.ts') {
      // The loop stops in the same breath in which the run starts: until then no step reaches the sim, so every run begins at sim time 0 however long the page took to load.
      replace(".then(() => playerSpawn('start'))", `.then(() => {
        playerSpawn('start');
        components.setShurikenMax(3, false); // (as campfireLive.test.ts: the page itself begins with five)
        loop.stop();
        window.sightGame = { sim, level, player, cam, loop, stage, chars, vfx, world, post, input, battles, THREE, entering: () => spawnT > 0,
          on: [sightFire.CAMPFIRE_ON.on, sightGround.CAMPFIRE_GROUND_ON.on, sightFight.CAMPFIRE_FIGHT_ON.on],
          beforeBlow: sightFighter.beforeBlow, fighterBot: sightFighter.fighterBot, senseFor: sightFighter.senseFor, decentBot: sightBench.decentBot, hintFor: sightBench.hintFor,
          guardBreaker: sightGuard.guardBreaker, BERSERKER: sightBerserker.BERSERKER, onGround: sightBattle.onGround, chestOf: sightTargeting.chestOf, scriptedInput: sightInput.scriptedInput,
          yawOf: sightMath.yawOf, Heightfield: sightTerrain.Heightfield };
      })`);
      src += `
import * as sightFire from '../world/journey/campfire';
import * as sightGround from '../world/campfireGround';
import * as sightFight from '../world/journey/campfireFight';
import * as sightFighter from '../mechanics/combat/fighter';
import * as sightBench from '../mechanics/combat/bench';
import * as sightGuard from '../mechanics/wanderer/bench';
import * as sightBerserker from '../mechanics/berserker';
import * as sightBattle from '../mechanics/shared/battle';
import * as sightTargeting from '../mechanics/shared/targeting';
import * as sightInput from '../core/input';
import * as sightMath from '../core/math';
import * as sightTerrain from '../core/terrain';
`;
    } else return;
  } catch (e) {
    broken ??= e;
    throw e;
  }
  return src;
}

// ---------------------------------------------------------------- in the page: one run
// `plain`: nothing is sampled, photographed or listened in on. `bare`: the cherries carry no blossom. `board`: while a sample is taken, a board stands half way between the camera and him.
// `upTo`: the run ends with this warning. `photos`: at these moments of it (seconds after it began) the run waits for a photograph.
function setUp({ plan, who, seed, plain, bare, board, upTo, photos }) {
  const game = window.sightGame, { sim, level, player, cam, loop, stage, chars, vfx, world, post, input, battles, THREE: T, BERSERKER } = game;
  const { renderer, camera, scene } = stage, DT = 1 / 60, three = [plan.berserker, ...plan.whites], [cx, cz] = plan.centre;
  if (!game.on.every(Boolean)) throw Error(`The switches of the campfire are wrong: ${game.on}`);
  const foe = (id) => sim.actors.filter((a) => a.id === id).pop(); // (after a reset another actor has the number)
  const battle = level.battles?.find((b) => b.groupId === plan.group);
  if (!battle?.ground || !three.every(foe)) throw Error('The fight at the campfire is not on this level');
  // These are private to their classes. A rename must stop the script, not turn into a reading of nothing.
  const batches = [vfx?.stamps, vfx?.ribbons, vfx?.decals, vfx?.cutDecals, vfx?.drops], swipes = vfx?.enemySwipes, crownRows = world.grove?.forest?.batches;
  const gone = Object.entries({
    batches: batches.every((b) => b?.mesh?.isInstancedMesh && typeof b.add === 'function' && b.capacity > 0),
    swipes: swipes?.mesh?.isMesh && swipes.data?.stride > 0 && typeof swipes.cursor === 'number' && typeof swipes.draw === 'function' && typeof swipes.begin === 'function',
    ink: ['particle', 'drawStroke', 'portalBurst', 'cleavers'].every((k) => typeof vfx?.[k] === 'function') && Array.isArray(vfx.flecks), marks: Array.isArray(vfx?.offscreen?.tells),
    actors: chars.actors instanceof Map && chars.stars instanceof Map, root: world.root, sight: world.sight?.pass, forest: world.forest?.meshes?.length, crowns: crownRows?.length,
    undergrowth: world.grove?.meshes, stems: world.stems?.meshes, petals: world.leaves?.mesh, fire: world.hearth?.mesh, hooks: loop.hooks, post,
    well: world.root?.children.some((o) => o.name === 'Drinking well'), tree: world.root?.children.some((o) => o.name === 'Campfire cherry'),
  }).filter(([, there]) => !there).map(([name]) => name);
  if (gone.length) throw Error(`Private fields or meshes this script reads have gone, or the forest did not load: ${gone.join(', ')}`);
  if (sim.time !== 0 || !game.entering()) throw Error(`The run did not begin at sim time 0 with his entrance, but at ${sim.time}`);
  const kit = player.hud(), terms = [player.hp(), kit.shuriken, (kit.abilities ?? []).filter((a) => a.unlocked).length];
  if (terms.join() !== '4,3,0') throw Error(`Four hearts, three shurikens and no power were asked for, he has ${terms}`);
  // While the page loaded, the camera glided by the real length of the frames, and the whites choose their places by the camera. It is set down afresh, or no two calls would play the same run.
  cam.snap(player.pos, level.spawns.playerYaw);
  // The veil fades by the clock on the wall, and the steps may be faster than that: it must not lie over a photograph.
  document.getElementById('boot-veil')?.remove();
  // His hand is on the mouse, as the bench's players turn. Without this the game turns the camera by itself as he runs, and asks the clock on the wall about it (followYaw in main.ts).
  input.locked = () => true;
  input.lastLookAt = Infinity;

  // --- the player: `fight` of campfireLive.test.ts, word for word where it can be
  const land = new game.Heightfield(level.terrain), rest = cam.pitch, onRing = (p) => game.onGround(battle.ground, p.x, p.z);
  const living = () => three.map(foe).filter((a) => a && a.hp() > 0);
  const eye = { view: () => ({ pos: { ...cam.position }, forward: cam.forward(), yaw: cam.yaw, fov: camera.fov, aspect: camera.aspect }) };
  const cut = game.beforeBlow(0.15, 'in'), aside = game.beforeBlow(0.15, 'left');
  const read = (k) => {
    if (k.id !== plan.berserker) return cut(k);
    const v = foe(k.id).view();
    if (v.telegraph === 'slash') return cut(k);
    if (v.telegraph !== 'rush' && v.anim !== 'rush') return aside(k);
    const d = Math.max(0, Math.hypot(k.enemy.pos.x - k.him.pos.x, k.enemy.pos.z - k.him.pos.z) - 0.9);
    return { at: Math.max(k.shownAt + 0.25, Math.max(k.t, k.shownAt + BERSERKER.rush.telegraph) + d / BERSERKER.rush.speed - 0.15 + (k.u * 2 - 1) * 0.04), way: 'left' };
  };
  const late = (k) => { const n = read(k); return n && { ...n, at: Math.max(k.shownAt + 0.25, n.at + 0.15 - 0.4 * k.u) }; };
  const bot = game.fighterBot({
    eye, seed, physics: sim.physics, notice: who === 'decent' ? read : late, miss: plan.miss[who], view: (id) => { const a = foe(id); return a && a.hp() > 0 ? a.view() : null; },
    swords: game.guardBreaker(game.decentBot(game.hintFor())), windupWithin: 12,
    blowAt: ({ view: v, shownAt, duration, distance }) => shownAt + duration
      + (v.telegraph === 'slam' ? BERSERKER.chop.flight : v.telegraph === 'rush' ? Math.max(0, distance - 0.9) / BERSERKER.rush.speed : 0),
  });
  const look = ([x, z]) => {
    const from = game.chestOf(player), d = { x: x - from.x, y: land.height(x, z) + 1 - from.y, z: z - from.z }, i = game.scriptedInput(['forward'], [], [], game.yawOf(d));
    i.cameraPitch = Math.asin(Math.max(-1, Math.min(1, d.y / (Math.hypot(d.x, d.y, d.z) || 1))));
    return i;
  };
  const lag = seed % 4, queue = [];
  let news = [];
  sim.events.onAny((type, p) => void news.push({ type, p, time: sim.time }));
  function decide() {
    const events = news, p = player.pos;
    news = [];
    let act = bot.decide(game.senseFor(sim, player, living(), events));
    if (!onRing(p) && !act?.pressed.dodge) {
      const r = 9 / Math.hypot(p.x - cx, p.z - cz);
      act = look(p.z < cz - 8 && p.x > cx + 5 ? plan.entry : [cx + (p.x - cx) * r, cz + (p.z - cz) * r]);
    }
    queue.push(act);
    return queue.length > lag ? queue.shift() : null;
  }
  // His hands act through the game's own input, so its whole step is played. The camera is turned first: the whites choose their places by the camera in this input.
  const keys = input.sample.bind(input);
  input.sample = (dt) => {
    const act = game.entering() ? null : decide();
    if (act) {
      cam.yaw = act.cameraYaw;
      cam.pitch = Math.max(cam.minPitch, Math.min(cam.maxPitch, rest + act.cameraPitch));
    }
    const { down, pressed, released, held, move } = act ?? game.scriptedInput([], [], [], cam.yaw);
    return Object.assign(keys(dt), { down, pressed, released, held, move, moved: !!(move.x || move.y) });
  };

  // --- whose ink is it? All effects share five batches of instances and one of cuts. The owner is noted as the game draws them; nothing it computes is changed (the plain run does without).
  const NOBODY = -1, owners = new Map(), flecks = new WeakMap(), cuts = [];
  let hand = NOBODY, blades = false;
  const during = (name, owner) => {
    const own = vfx[name].bind(vfx);
    vfx[name] = (...a) => {
      const was = hand;
      hand = owner(...a);
      try { return own(...a); } finally { hand = was; }
    };
  };
  /** The sparks of dragged cleavers are thrown without a name; they start at the tips of the one who drags them. */
  const dragger = (p) => {
    let best = NOBODY, least = 1.5;
    for (const [id, { left, right }] of scene.userData.cleaverTips ?? []) {
      // (and in the middle between them, where the two clash)
      for (const q of [left, right, new T.Vector3().lerpVectors(left, right, 0.5)]) {
        const d = Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
        if (d < least) [best, least] = [id, d];
      }
    }
    return best;
  };
  if (!plain) {
    during('drawStroke', (s) => s.id);
    during('portalBurst', (s) => s.id);
    const cleavers = vfx.cleavers.bind(vfx), particle = vfx.particle.bind(vfx);
    vfx.cleavers = (...a) => { blades = true; try { return cleavers(...a); } finally { blades = false; } };
    vfx.particle = (pos, ...a) => {
      const f = particle(pos, ...a);
      flecks.set(f, blades ? dragger(pos) : hand);
      return f;
    };
    for (const b of batches) {
      const add = b.add.bind(b), own = new Int32Array(b.capacity).fill(NOBODY);
      owners.set(b, own);
      b.add = (...a) => {
        const i = add(...a);
        if (i >= 0) own[i] = hand;
        return i;
      };
    }
    const begin = swipes.begin.bind(swipes), draw = swipes.draw.bind(swipes);
    swipes.begin = (...a) => { cuts.length = 0; return begin(...a); };
    swipes.draw = (s, ...a) => {
      const from = swipes.cursor;
      draw(s, ...a);
      if (swipes.cursor > from) cuts.push({ id: s.id, from: from / swipes.data.stride, to: swipes.cursor / swipes.data.stride });
    };
  }

  // --- painting: he is drawn once in black and once in white, and where the two pictures differ, there he is. So his colour and the ground's do not matter, and what is half transparent counts
  // by how much of it is left. Holes, fades and depth stay the game's own.
  const tint = { value: 0 }, alone = { value: 0 }, painted = new Map();
  const MAIN = /void\s+main\s*\(\s*(?:void)?\s*\)/;
  /** `mixed`: a batch shared by many, in which only the instances marked `sightHis` are his. */
  function paint(base, mixed) {
    if (painted.has(base)) return painted.get(base);
    const wrap = (shader, head, tail) => {
      if (shader.split(MAIN).length !== 2) throw Error(`A shader of his has no single main: ${base.type} ${base.name}`);
      return `${head}\n${shader.replace(MAIN, 'void sightMain()')}\nvoid main() { sightMain(); ${tail} }`;
    };
    const change = (s) => {
      if (mixed) s.vertexShader = wrap(s.vertexShader, 'attribute float sightHis; varying float vSightHis;', 'vSightHis = sightHis;');
      s.fragmentShader = wrap(s.fragmentShader, `uniform float sightTint, sightAlone;${mixed ? ' varying float vSightHis;' : ''}`,
        mixed ? 'if (vSightHis > .5) gl_FragColor.rgb = vec3(sightTint); else if (sightAlone > .5) discard;' : 'gl_FragColor.rgb = vec3(sightTint);');
    };
    const copy = base.clone();
    if (base.isShaderMaterial) {
      // (the clone's uniforms are copies; the game goes on writing to the old ones)
      copy.uniforms = { ...base.uniforms, sightTint: tint, sightAlone: alone };
      change(copy);
    } else {
      copy.onBeforeCompile = (s, r) => {
        base.onBeforeCompile(s, r);
        Object.assign(s.uniforms, { sightTint: tint, sightAlone: alone });
        change(s);
      };
      copy.customProgramCacheKey = () => `campfire-sight|${base.customProgramCacheKey()}`;
    }
    painted.set(base, copy);
    return copy;
  }
  const flags = new Map();
  function flag(mesh, size, instanced) {
    let a = flags.get(mesh);
    if (!a) {
      a = instanced ? new T.InstancedBufferAttribute(new Float32Array(size), 1) : new T.BufferAttribute(new Float32Array(size), 1);
      mesh.geometry.setAttribute('sightHis', a);
      flags.set(mesh, a);
    }
    a.array.fill(0);
    a.needsUpdate = true;
    return a.array;
  }
  /** Marks his instances in the shared batches; how many there are. */
  function mark(id, pos) {
    const key = (x, y, z) => `${x},${y},${z}`, r = Math.fround, his = new Set();
    for (const f of vfx.flecks) if (f.life && flecks.get(f) === id) his.add(key(r(f.pos.x), r(f.pos.y), r(f.pos.z)));
    let n = 0;
    for (const b of batches) {
      const to = flag(b.mesh, b.capacity, true), m = b.mesh.instanceMatrix.array, own = owners.get(b);
      if (!b.mesh.visible) continue;
      for (let i = 0; i < b.mesh.count; i++) {
        const x = m[16 * i + 12], y = m[16 * i + 13], z = m[16 * i + 14];
        // A fleck is drawn outside of every stroke, exactly at its own place: that says whose it is.
        if (own[i] !== id && !(own[i] === NOBODY && his.has(key(x, y, z)))) continue;
        if (Math.hypot(x - pos.x, y - pos.y, z - pos.z) > plan.own) continue;
        to[i] = 1;
        n++;
      }
    }
    const to = flag(swipes.mesh, swipes.data.count, false);
    if (swipes.mesh.visible) for (const c of cuts) if (c.id === id) { to.fill(1, c.from, c.to); n++; }
    return n;
  }

  // --- the counting
  const width = Math.round(stage.width * stage.dpr), height = Math.round(stage.height * stage.dpr), target = new T.WebGLRenderTarget(width, height);
  const black = new Uint8Array(width * height * 4), white = new Uint8Array(width * height * 4), chest = new T.Vector3(), corner = new T.Vector3();
  function shoot(lens, into) {
    // The ink post leaves out the leaves it melts before the player and washes them in faintly afterwards (sight.ts, pass 1). Without the same pass they would stand here as solid as wood.
    const { pass, active } = world.sight, before = { target: renderer.getRenderTarget(), pass: pass.value, shadows: renderer.shadowMap.autoUpdate };
    try {
      pass.value = active ? 1 : 0;
      renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(target);
      renderer.render(scene, lens);
      renderer.readRenderTargetPixels(target, 0, 0, width, height, into);
    } finally {
      pass.value = before.pass;
      renderer.shadowMap.autoUpdate = before.shadows;
      renderer.setRenderTarget(before.target);
    }
  }
  /** How many pixels he has, and whether one of them lies at the picture's edge. A quarter of full strength is the least that counts: less is a breath of ink nobody reads. */
  function count(lens = camera) {
    tint.value = 0;
    shoot(lens, black);
    tint.value = 1;
    shoot(lens, white);
    let n = 0, edge = false;
    for (let i = 1, p = 0; i < black.length; i += 4, p++) {
      if (white[i] - black[i] < 64) continue;
      n++;
      const x = p % width;
      if (x === 0 || x === width - 1 || p < width || p >= width * (height - 1)) edge = true;
    }
    return { n, edge };
  }
  function without(things, fn) {
    const hidden = things.filter((o) => o?.visible);
    for (const o of hidden) o.visible = false;
    try { return fn(); } finally { for (const o of hidden) o.visible = true; }
  }
  /** The game's camera with a picture `wide` times as wide and high, ending `far` metres away. Built and not cloned, for a clone would take the camera's userData through JSON. */
  function lensOf(wide, far = camera.far) {
    const lens = new T.PerspectiveCamera(2 * Math.atan(wide * Math.tan((camera.fov * Math.PI) / 360)) * (180 / Math.PI), camera.aspect, camera.near, far);
    lens.position.copy(camera.position);
    lens.quaternion.copy(camera.quaternion);
    lens.layers.mask = camera.layers.mask;
    lens.updateMatrixWorld();
    return lens;
  }

  // --- what may cover him
  const cherry = /^(CherryBlossom|sakura-trail|sakura-wall)_/, woods = world.forest.meshes.filter((m) => !m.name.endsWith('-shadow')), under = world.grove.meshes;
  const blossom = [...woods.filter((m) => cherry.test(m.name) && m.material.alphaTest > 0), ...under.filter((m) => m.name.startsWith('blossom-'))];
  if (!blossom.some((m) => cherry.test(m.name))) throw Error('No cherry blossom found on this level');
  const bodies = (a) => (a ? [a.root, a.scarf?.mesh] : []), named = (name) => world.root.children.filter((o) => o.name === name);
  // The ground is drawn in tiles without a name (tiles.ts), and they alone share one set of points; the other plants once more by their kind, for a cure has to know which.
  const tiles = new Map();
  for (const o of world.root.children) if (o.isMesh && !o.name) tiles.set(o.geometry.attributes.position, [...(tiles.get(o.geometry.attributes.position) ?? []), o]);
  const floor = [...tiles.values()].sort((a, b) => b.length - a.length)[0];
  if (!(floor?.length > 1)) throw Error('The ground was not found');
  const plants = {};
  for (const m of [...woods.filter((q) => q.material.alphaTest > 0 && !blossom.includes(q)), ...under.filter((q) => !blossom.includes(q))]) (plants[`plants: ${m.name.replace(/[-_ ]?\d.*$/, '')}`] ??= []).push(m);
  /** By name, what to leave out of the picture; read afresh each time, for actors come and go. */
  const groups = (id) => ({
    blossom,
    trunk: [...named('Campfire cherry'), ...world.stems.meshes.filter((m) => /^(bark|hardwood)-/.test(m.name)), ...woods.filter((m) => !(m.material.alphaTest > 0))],
    fire: [world.hearth.mesh], well: named('Drinking well'), 'falling petals': [world.leaves.mesh, vfx.pollen?.mesh, vfx.snow?.mesh],
    'other plants': [...woods.filter((m) => m.material.alphaTest > 0 && !blossom.includes(m)), ...under.filter((m) => !blossom.includes(m)),
      ...world.stems.meshes.filter((m) => /^canes-/.test(m.name))],
    'the ground': floor, ...plants,
    'the ground and the plants': [...floor, ...Object.values(plants).flat()],
    'the player': bodies(chars.actors.get(player.id)), 'somebody else': [...chars.actors].filter(([n]) => n !== id && n !== player.id).flatMap(([, a]) => bodies(a)),
  });
  // A crown is the ellipsoid inside the box of one graft's leaves: the box itself has corners full of air.
  const crowns = crownRows.flatMap(({ rows, near }) => near.meshes.filter((m) => cherry.test(m.name) && m.material.alphaTest > 0).flatMap((m) => {
    const box = new T.Box3().setFromBufferAttribute(m.geometry.attributes.position), centre = box.getCenter(new T.Vector3()), half = box.getSize(new T.Vector3()).multiplyScalar(0.5);
    return rows.map((row) => ({ inverse: row.matrix.clone().invert(), centre, half }));
  }));
  if (!crowns.length) throw Error('No cherry crown found on this level');
  const inCrown = () => crowns.some(({ inverse, centre, half }) => corner.copy(camera.position).applyMatrix4(inverse).sub(centre).divide(half).lengthSq() <= 1);
  /** The share of the whole picture that blossom nearer than 2 m covers: nothing but the blossom before a black ground and before a white one; where both agree, there it is. */
  function blossomNear() {
    const lens = lensOf(1, 2), ground = scene.background;
    const rest = [...scene.children.filter((o) => o !== world.root && !o.isLight), ...world.root.children.filter((o) => !o.isLight && !blossom.includes(o))];
    return without(rest, () => {
      try {
        scene.background = new T.Color(0, 0, 0);
        shoot(lens, black);
        scene.background = new T.Color(1, 1, 1);
        shoot(lens, white);
      } finally {
        scene.background = ground;
      }
      let n = 0;
      for (let i = 1; i < black.length; i += 4) if (white[i] - black[i] < 128) n++;
      return n / (width * height);
    });
  }

  // --- one sample
  let plank = null;
  const state = () => [sim.time, player.pos.x, player.pos.y, player.pos.z, ...three.flatMap((id) => { const p = foe(id)?.pos; return p ? [p.x, p.y, p.z] : [0, 0, 0]; }),
    cam.position.x, cam.position.y, cam.position.z, cam.yaw, cam.pitch, player.hp()];
  const stride = state().length;
  /** Has the game drawn anything of him yet, or of his portal? Both are what the picture just drawn was made of: his root is hidden while he is nowhere, and his ink is in the batches. */
  const drawn = (id) => !!chars.actors.get(id)?.root.visible || mark(id, foe(id).pos) > 0;
  function sample(id) {
    // The library takes the ids of new materials from Math.random, and the dice of the page must not notice that.
    const dice = Math.random, before = state().join(), him = foe(id).pos, actor = chars.actors.get(id), own = new Map();
    Math.random = () => 0.5;
    try {
      mark(id, him);
      // The marks ask the same question of the same point (offscreen.ts): is his chest in the picture?
      chest.set(him.x, him.y + 1.2, him.z).project(camera);
      const inside = chest.z < 1 && Math.abs(chest.x) <= 1 && Math.abs(chest.y) <= 1;
      const arrow = !inside && vfx.offscreen.shown > 0 && vfx.offscreen.tells.some((t) => t.live && t.id === id && t.alpha > 0 && Number.isFinite(t.at));
      const inks = [...batches.map((b) => b.mesh), swipes.mesh], mine = new Set([...bodies(actor), ...inks]);
      const recolour = (o, mixed) => {
        if (!o.material || own.has(o)) return;
        own.set(o, o.material);
        o.material = Array.isArray(o.material) ? o.material.map((m) => paint(m, mixed)) : paint(o.material, mixed);
      };
      for (const o of bodies(actor)) o?.traverse((q) => recolour(q, false));
      for (const o of inks) recolour(o, true);
      // The lights stay: without them every lit material of the world would be set up anew for the next picture.
      const others = [...scene.children.filter((o) => o !== world.root && !o.isLight && !mine.has(o)), ...world.root.children.filter((o) => !o.isLight)];
      const only = (lens) => {
        alone.value = 1;
        try { return without(others, () => count(lens)); } finally { alone.value = 0; }
      };
      const total = only(camera);
      // Cut off by the edge, he would count as whole. So then he is measured in a picture twice as wide and high, in which each of his pixels is a quarter of the size.
      const whole = total.n && !total.edge ? total.n : Math.max(total.n, 4 * only(lensOf(2)).n);
      if (board) {
        plank ??= new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ color: 0, side: T.DoubleSide }));
        // Half way, so it hides what is up to `own` metres round him if it is that wide and high itself, and then some.
        plank.scale.setScalar(2 * plan.own);
        plank.position.set(him.x, him.y + 1, him.z).lerp(camera.position, 0.5);
        plank.lookAt(camera.position);
        scene.add(plank);
      }
      const see = () => (total.n ? count().n : 0), visible = without(bare ? blossom : [], see), over = vfx.offscreen.shown > 0 && vfx.offscreen.tells.some((t) => t.id === id && t.live && t.over && t.held + 1e-8 >= 0.1 && t.ended < 0), chevron = chevrons.get(id)?.time === sim.time ? chevrons.get(id).shown : +over, out = { inside, arrow, chevron, visible, total: total.n, whole };
      // (soft ink on the very limit of what counts may fall on either side of it)
      if (visible > total.n * 1.1 + 50) throw Error(`More of him is seen than there is: ${JSON.stringify(out)}`);
      if (!plank && !bare && total.n && visible < plan.ask * whole) {
        out.left = Object.fromEntries(Object.entries(groups(id)).map(([name, things]) => [name, without(things, see)]));
        // (the ink of others is in the same batches as his)
        const inkOnly = scene.children.filter((o) => o !== world.root && !o.isLight && !mine.has(o) && !o.isGroup && ![...chars.actors.values()].some((a) => a.scarf?.mesh === o));
        alone.value = 1;
        try { out.left['ink of others'] = without(inkOnly, see); } finally { alone.value = 0; }
        out.crown = inCrown();
        out.near = blossomNear();
      }
      return out;
    } finally {
      for (const [o, base] of own) o.material = base;
      if (plank) scene.remove(plank);
      Math.random = dice;
      if (state().join() !== before) throw Error('The world moved while it was held');
    }
  }

  // --- the mark over an attacker whom something covers (hiddenBlades.ts). The graphics card decides whether it is drawn, so it is drawn once more, his alone, into a small picture of its own. Without that mark in the game nothing is asked, and every such sample says 0
  const chevrons = new Map(), sign = scene.userData.hiddenBlades;
  if (!plain && sign) {
    // (the library takes ids from Math.random, and the dice of the page must not notice that)
    const dice = Math.random;
    Math.random = () => 0.5;
    const small = new T.WebGLRenderTarget(320, 180), px = new Uint8Array(320 * 180 * 4), colour = new T.Color();
    Math.random = dice;
    const draw = sign.draw.bind(sign);
    sign.draw = (r, depth, lens) => {
      draw(r, depth, lens);
      const g = sign.mesh.geometry, n = g.instanceCount;
      if (!n || !depth) return;
      const parts = ['body', 'grip', 'tip', 'history'].map((k) => g.attributes[k]).filter(Boolean), keep = parts.map((a) => a.array.slice()), target = r.getRenderTarget(), alpha = r.getClearAlpha();
      r.getClearColor(colour);
      for (let row = 0; row < n; row++) {
        const [x, , z] = keep[0].subarray(4 * row), away = (id) => (foe(id) ? Math.hypot(foe(id).pos.x - x, foe(id).pos.z - z) : Infinity);
        const id = [...three].sort((a, b) => away(a) - away(b))[0];
        if (away(id) > 0.6) continue;
        parts.forEach((a, k) => a.array.set(keep[k].subarray(row * a.itemSize, (row + 1) * a.itemSize), 0));
        g.instanceCount = 1;
        r.setRenderTarget(small);
        r.setClearColor(0x00ff00, 1);
        r.clear();
        draw(r, depth, lens);
        r.readRenderTargetPixels(small, 0, 0, 320, 180, px);
        let shown = 0;
        for (let i = 0; i < px.length; i += 4) if (px[i] > 8 || px[i + 1] < 247 || px[i + 2] > 8) shown++;
        chevrons.set(id, { shown, time: sim.time });
      }
      parts.forEach((a, k) => a.array.set(keep[k]));
      g.instanceCount = n;
      r.setRenderTarget(target);
      r.setClearColor(colour, alpha);
    };
  }

  // --- the warnings
  const warnings = [], unwarned = [], begins = [], r2 = (p) => [p.x, p.z];
  let open = [], over = false;
  sim.events.on('enemyTelegraph', (e) => { if (three.includes(e.enemyId) && e.duration > 0) begins.push({ id: e.enemyId, kind: e.kind, duration: e.duration }); });
  sim.events.on('teleportCancelled', (e) => { for (const w of open) if (w.id === e.actorId) w.off ??= `called off (${e.reason})`; });
  sim.events.on('hit', (e) => {
    if (e.targetId !== player.id || !(e.damage > 0)) return;
    // (as campfireLive.test.ts: the last warning of his before the hit is the one it came from)
    const w = warnings.filter((q) => q.id === e.attackerId && q.time >= sim.time - 8).pop();
    if (w) w.hit = true;
    else unwarned.push(`${e.attackerId} ${e.kind} at ${sim.time.toFixed(2)} s`);
  });
  const shut = (w, at, end) => { w.length = at; w.end = end; open = open.filter((q) => q !== w); };
  /** Each white's course, step for step: [id, from, to, what he does, is he there (0, part, 1), is his chest in the picture] */
  const course = [];
  function watch() {
    for (const id of plan.whites) {
      const a = foe(id), v = a?.view();
      if (!v || a.hp() <= 0) continue;
      chest.set(v.pos.x, v.pos.y + 1.2, v.pos.z).project(camera);
      const there = (v.presence ?? 1) <= 0 ? 0 : (v.presence ?? 1) >= 1 ? 1 : 0.5, seen = chest.z < 1 && Math.abs(chest.x) <= 1 && Math.abs(chest.y) <= 1;
      const last = course.filter((c) => c[0] === id).pop();
      if (last && last[3] === v.anim && last[4] === there && last[5] === seen) last[2] = sim.time;
      else course.push([id, sim.time, sim.time, v.anim, there, seen, r2(v.pos)]);
    }
  }
  function follow() {
    if (!plain) watch();
    for (const b of begins.splice(0)) {
      for (const w of open) if (w.id === b.id) shut(w, sim.time - w.time, 'he warned again');
      const w = { ...b, time: sim.time, player: r2(player.pos), him: r2(foe(b.id).pos), hit: false, shown: null, next: 0, samples: [] };
      warnings.push(w);
      open.push(w);
    }
    for (const w of [...open]) {
      const at = sim.time - w.time, a = foe(w.id), off = w.off ?? (!player.alive() ? 'the player died' : !a || a.hp() <= 0 ? 'he fell' : a.view().telegraph === undefined ? 'broken off' : null);
      if (!plain && !off && w.shown === null && drawn(w.id)) w.shown = w.next = at;
      const limit = w.shown === null ? w.duration : Math.min(w.duration, w.shown + plan.window);
      if (!plain && w.shown !== null && !off && at >= w.next - 1e-6 && at <= limit + 1e-6) {
        w.samples.push({ at, ...sample(w.id) });
        w.next += plan.every;
      }
      if (off || at >= limit - 1e-6) shut(w, Math.min(at, limit), at >= limit - 1e-6 ? 'whole' : off);
    }
  }

  // --- one step and one picture at a time
  const trace = [], breathe = () => new Promise((done) => setTimeout(done));
  const won = () => battles.list().find((b) => b.groupId === plan.group)?.state === 'won';
  /** The same picture once more on the canvas, for the photograph: a pure redraw, no hook and no clock. */
  const present = () => new Promise((done) => requestAnimationFrame(() => {
    post.render(renderer, scene, camera, sim.time);
    requestAnimationFrame(() => done());
  }));
  function step() {
    loop.hooks.step(DT);
    loop.hooks.render(1, DT);
    trace.push(...state());
    follow();
    // After his death the game would put him back at a save point: the fight is over there and then.
    over = !player.alive() || won() || sim.time >= plan.limit || (upTo > 0 && warnings.length >= upTo && !open.includes(warnings[upTo - 1]) && !photos.length);
  }
  window.sightRun = {
    /** Runs on to the next photograph (its number), or to the end (null). */
    async go() {
      for (let n = 1; !over; n++) {
        step();
        if (n % 20 === 0) await breathe();
        const w = photos.length ? warnings[upTo - 1] : null;
        if (!w || sim.time - w.time < photos[0].at - 1e-6) continue;
        await present();
        return photos.shift().name;
      }
      for (const w of [...open]) shut(w, sim.time - w.time, 'the fight was over');
      return null;
    },
    result: () => ({ who, seed, warnings: warnings.map(({ next, off, ...w }) => w), course, unwarned, trace, wide: stride, won: won() && player.alive(), died: !player.alive(), time: sim.time }),
  };
}

// ---------------------------------------------------------------- outside: the runs and what they say
const two = (v) => v.toFixed(2), place = (p) => `(${p.map((v) => v.toFixed(1)).join(', ')})`, nameOf = (id) => (id === PLAN.berserker ? 'berserker' : `white ${id}`);
const share = (s) => (s.whole ? s.visible / s.whole : 0);
/** Of one sample: is he seen, is it the picture's edge that takes him away, or does something stand before him? */
const kindOf = (s) => (share(s) >= HALF ? 'seen' : !s.inside || (s.total && s.visible / s.total >= HALF) ? 'out' : 'covered');
function judge(w, who, seed, nth) {
  // A sample stands for the time until the next one, and the last for what is left: the parts add up to what was looked at.
  w.samples.forEach((s, i) => { s.secs = Math.max(0, (w.samples[i + 1]?.at ?? w.length) - s.at); });
  const secs = { seen: 0, out: 0, covered: 0 };
  for (const s of w.samples) secs[kindOf(s)] += s.secs;
  const looked = w.samples.reduce((n, s) => n + s.secs, 0);
  // Not seen, and not by the edge alone: even if all his time outside the picture had been seen, it would not have been enough.
  // A warning shorter than the window cannot be held to 0.3 s: it is seen if he was for half of it or more (the Mechanics Lead 8ea33c95).
  const need = Math.min(NEED, w.duration / 2);
  let verdict = 'hidden';
  if (secs.seen >= need - EPS) verdict = 'seen';
  else if (w.shown !== null && secs.seen + secs.out >= need - EPS) verdict = 'out';
  // Broken off before there was time enough to be seen: it says nothing, unless it hurt him.
  else if (!w.hit && looked < need - EPS && (w.shown !== null || w.end !== 'whole')) verdict = 'short';
  // Hidden, but the mark over him showed for as long as he would have had to be seen: named by itself, not counted as hidden (the Captain, 24 December).
  const marked = w.samples.reduce((n, s) => n + (kindOf(s) !== 'seen' && s.chevron > 0 ? s.secs : 0), 0);
  if (verdict === 'hidden' && secs.seen + marked >= need - EPS) verdict = 'marked';
  const covers = {};
  for (const s of w.samples) {
    if (!s.left) continue;
    for (const [name, n] of Object.entries(s.left)) covers[name] = (covers[name] ?? 0) + (s.secs * Math.max(0, n - s.visible)) / s.whole;
    covers['the edge of the picture'] = (covers['the edge of the picture'] ?? 0) + s.secs * Math.max(0, 1 - s.total / s.whole);
  }
  const asked = w.samples.reduce((n, s) => n + (s.left ? s.secs : 0), 0);
  // (as shares of him over the time it was asked)
  for (const name of Object.keys(covers)) covers[name] = asked ? covers[name] / asked : 0;
  const mean = looked ? w.samples.reduce((n, s) => n + s.secs * share(s), 0) / looked : 0;
  return Object.assign(w, { who, seed, nth, secs, looked, marked, verdict, covers, asked, mean, inBlossom: w.samples.some((s) => s.crown || s.near > 0.5) });
}
const coverText = (w) => {
  if (w.shown === null) return 'nothing of him was ever drawn';
  if (!w.asked) return 'nothing covers a quarter of him';
  const list = Object.entries(w.covers).filter(([, v]) => v >= 0.05).sort((a, b) => b[1] - a[1]);
  return list.length ? list.map(([name, v]) => `${name} ${Math.round(100 * v)} %`).join(', ') : 'no single one of the groups (a wall, the ground, or several one behind another)';
};
const row = (w) => [
  `SIGHT ${w.who} ${w.seed}, warning ${w.nth}`, `${nameOf(w.id)} ${w.kind} at ${two(w.time)} s`, `player ${place(w.player)}, he ${place(w.him)}`,
  `seen ${two(w.secs.seen)} s of ${two(w.looked)}, outside ${two(w.secs.out)}, marked ${two(w.marked)}, ${Math.round(100 * w.mean)} % of him on average`, w.hit ? 'HIT' : 'no hit',
  w.verdict.toUpperCase(), `${w.end}${w.shown > EPS ? `, first drawn after ${two(w.shown)} s` : ''}`, `covered by: ${coverText(w)}${w.inBlossom ? '; CAMERA IN BLOSSOM' : ''}`,
].join(' | ');
/** The first step at which two runs part; `prefix`: the second one was ended early. */
const difference = (a, b, prefix = false) => {
  const long = Math.min(a.trace.length, b.trace.length);
  for (let i = 0; i < long; i++) if (a.trace[i] !== b.trace[i]) return `they part at step ${Math.floor(i / a.wide) + 1}`;
  return b.trace.length === a.trace.length || (prefix && b.trace.length < a.trace.length) ? null : `one takes ${a.trace.length / a.wide} steps, the other ${b.trace.length / b.wide}`;
};
const pixels = (w) => w.samples.reduce((n, s) => n + s.visible, 0);

const failures = [];
const server = await createServer({ server: { host: '127.0.0.1', port, strictPort: true, hmr: false }, plugins: [{ name: 'campfire-sight', enforce: 'pre', transform: hook }], logLevel: 'error' });
let browser;

async function play(who, seed, { plain = false, bare = false, board = false, upTo = 0, photos = [] } = {}) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } }), errors = [];
  const check = () => { if (broken ?? errors[0]) throw broken ?? errors[0]; };
  page.on('pageerror', (e) => errors.push(e));
  page.on('console', (m) => { if (m.type() === 'error') console.log(`  the page, ${who} ${seed}: ${m.text().slice(0, 300)}`); });
  try {
    await page.addInitScript((n) => {
      Math.random = () => (n = (Math.imul(1664525, n) + 1013904223) >>> 0) / 4294967296;
    }, seed);
    const angle = seed * 2.399963, x = PLAN.lane[0] + 0.4 * Math.sin(angle), z = PLAN.lane[1] + 0.4 * Math.cos(angle), yaw = (Math.atan2(PLAN.centre[0] - x, PLAN.centre[1] - z) * 180) / Math.PI;
    // (`swing=0`: the players of campfireLive.test.ts have no camera that turns by itself to the one they strike at)
    await page.goto(`http://127.0.0.1:${port}/game.html?debug&seed=1&swing=0&at=${x},${z}&yaw=${yaw}`, { waitUntil: 'commit', timeout: 300000 });
    for (const end = Date.now() + 300000; !(await page.evaluate(() => !!window.sightGame)); await page.waitForTimeout(250)) {
      check();
      if (Date.now() > end) throw Error('The game did not start in 300 s');
    }
    check();
    if (patched.size !== 4) throw Error(`The hook reached only ${[...patched].join(', ')}`);
    await page.evaluate(setUp, { plan: PLAN, who, seed, plain, bare, board, upTo, photos });
    for (let name; (name = await page.evaluate(() => window.sightRun.go())); check()) await writeFile(join(folder, name), await page.screenshot({ timeout: 120000 }));
    check();
    const r = await page.evaluate(() => window.sightRun.result());
    if (!plain) r.warnings.forEach((w, i) => judge(w, who, seed, i + 1));
    return r;
  } finally {
    await page.close();
  }
}

try {
  await mkdir(folder, { recursive: true });
  // Pictures of an earlier call beside the numbers of this one would mislead.
  for (const name of await readdir(folder)) if (/^campfire-sight-\d+-.*\.png$/.test(name)) await rm(join(folder, name));
  await server.listen();
  browser = await chromium.launch({ headless: true, args: process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] : [] });

  const all = [], fights = [], played = new Map();
  // SIGHT_ONLY="decent:4,ordinary:12": these fights alone, to try a cure on them
  const chosen = process.env.SIGHT_ONLY?.split(',');
  for (const who of PLAYERS) for (let seed = 1; seed <= runs; seed++) {
    if (chosen && !chosen.includes(`${who}:${seed}`)) continue;
    const r = await play(who, seed);
    played.set(`${who} ${seed}`, r);
    all.push(...r.warnings);
    // (SIGHT_COURSE=1: from 4 s before each of his warnings to its end)
    if (process.env.SIGHT_COURSE) for (const w of r.warnings.filter((q) => PLAN.whites.includes(q.id) && q.hit)) {
      console.log(`  COURSE ${who} ${seed}, white ${w.id}, ${w.kind} at ${two(w.time)} s, player ${place(w.player)}:`);
      for (const [id, a, b, anim, there, seen, at] of r.course) if (id === w.id && b >= w.time - 4 && a <= w.time + w.duration) console.log(`    ${two(a)}-${two(b)} ${anim}, ${there ? (there < 1 ? 'coming or going' : 'there') : 'not there'}, ${seen ? 'IN the picture' : 'outside it'}, ${place(at)}`);
    }
    const fate = r.won ? 'won' : r.died ? 'died' : 'not over', of = (v) => r.warnings.filter((w) => w.verdict === v).length;
    fights.push({ who, seed, fate, time: r.time, unwarned: r.unwarned });
    console.log(`${who} ${seed}: ${fate} after ${two(r.time)} s, ${r.warnings.length} warnings, ${r.warnings.filter((w) => w.hit).length} that hit, hidden ${of('hidden')}, out ${of('out')}, `
      + `broken off too soon to say ${of('short')}${r.unwarned.length ? `; HIT WITHOUT A WARNING: ${r.unwarned.join(', ')}` : ''}`);
  }
  await writeFile(join(folder, 'campfire-sight.json'), `${JSON.stringify({ bar: { half: HALF, need: NEED, window: WINDOW, shorter: 'half of it' }, runs, fights, warnings: all }, null, 1)}\n`);

  const hidden = all.filter((w) => w.verdict === 'hidden'), out = all.filter((w) => w.verdict === 'out'), hits = all.filter((w) => w.hit);
  // The worst: hidden and hurt him, then hidden, then the shortest seen.
  const rank = (w) => (w.verdict !== 'hidden' ? 2 : w.hit ? 0 : 1), worse = (a, b) => rank(a) - rank(b) || a.secs.seen - b.secs.seen || a.mean - b.mean;
  const order = all.filter((w) => w.verdict === 'hidden' || w.verdict === 'seen').sort(worse), worst = order.filter((w) => w.samples.length).slice(0, 5);
  console.log(`\nHidden warnings: ${hidden.length}`);
  for (const w of order.filter((q) => q.verdict === 'hidden')) console.log(`  ${row(w)}`);
  console.log('The ten nearest to hidden:');
  for (const w of order.filter((q) => q.verdict === 'seen').slice(0, 10)) console.log(`  ${row(w)}`);
  const signed = all.filter((w) => w.verdict === 'marked');
  console.log(`Hidden, but under the mark, not counted as hidden: ${signed.length}; the mark showed in ${all.reduce((n, w) => n + w.samples.filter((s) => s.chevron > 0).length, 0)} samples of ${all.reduce((n, w) => n + w.samples.length, 0)}`);
  for (const w of signed) console.log(`  ${row(w)}`);
  console.log(`Out of the picture (the game shows an arrow at the edge for that), not counted as hidden: ${out.length}`);
  for (const w of out) console.log(`  ${row(w)} | the arrow showed in ${w.samples.filter((s) => s.arrow).length} of ${w.samples.filter((s) => !s.inside).length} samples outside`);

  // --- the worst five again: photographed, without the blossom, behind a board
  if (worst.length) console.log('\nThe worst five again:');
  let boarded = 0;
  for (const [i, w] of worst.entries()) {
    const first = played.get(`${w.who} ${w.seed}`), sorted = [...w.samples].sort((a, b) => share(a) - share(b));
    const name = (part) => `campfire-sight-${i + 1}-${w.who}-${w.seed}-warning-${w.nth}-${part}.png`;
    const photos = [{ at: sorted[0].at, name: name('least') }, { at: sorted.at(-1).at, name: name('most') }].sort((a, b) => a.at - b.at);
    const again = async (what, options) => {
      const r = await play(w.who, w.seed, { upTo: w.nth, ...options }), parted = difference(first, r, true), twin = r.warnings[w.nth - 1];
      if (parted || !twin) failures.push(`${what}: not the same run as ${w.who} ${w.seed} (${parted ?? 'the warning is missing'})`);
      return parted ? null : twin;
    };
    console.log(`  ${row(w)}`);
    if (await again('the photographs', { photos })) console.log(`    pictures ${photos.map((p) => p.name).join(', ')}`);
    const bare = await again('the control without blossom', { bare: true });
    if (bare) {
      console.log(`    CONTROL without any blossom: seen ${two(w.secs.seen)} s -> ${two(bare.secs.seen)} s, ${pixels(w)} -> ${pixels(bare)} px`);
      // (a hundredth is room for the edges of fading ink)
      if (pixels(bare) < 0.99 * pixels(w)) failures.push(`taking the blossom away took pixels of him away (${w.who} ${w.seed}, warning ${w.nth})`);
    }
    const shut = await again('the control with the board', { board: true });
    if (shut) {
      console.log(`    CONTROL with a board before him: ${pixels(w)} -> ${pixels(shut)} px`);
      if (pixels(shut)) failures.push(`a board does not hide him (${w.who} ${w.seed}, warning ${w.nth}: ${pixels(shut)} px), so this measures something else`);
      else if (pixels(w)) boarded++;
    }
  }
  if (worst.length && !boarded) failures.push('in none of the worst five was there a pixel for the board to hide, so that control shows nothing');

  // --- one run with nothing sampled and nobody listening in: the holding must have changed nothing
  const probe = played.get(worst.length ? `${worst[0].who} ${worst[0].seed}` : `${PLAYERS[0]} 1`), plain = await play(probe.who, probe.seed, { plain: true }), parted = difference(probe, plain);
  console.log(`\n${probe.who} ${probe.seed} without any sampling: ${parted ?? `the same in all ${probe.trace.length / probe.wide} steps`}`);
  if (parted) failures.push(`holding the world changed the run ${probe.who} ${probe.seed} (${parted})`);

  const blind = fights.flatMap((f) => f.unwarned.map((u) => `${f.who} ${f.seed}: ${u}`));
  if (blind.length) console.log(`Hits with no warning in the 8 s before, not judged here (campfireLive.test.ts, row 5): ${blind.join('; ')}`);

  // --- what it comes to
  const least = (list) => (list.length ? `${two(Math.min(...list.map((w) => w.secs.seen)))} s` : '-'), judged = (list) => list.filter((w) => w.verdict === 'seen' || w.verdict === 'hidden');
  const table = [['player', 'ended in a hit', 'warnings', 'hidden', 'shortest visible time', 'camera in blossom', 'out of the picture', 'too short to say']];
  for (const who of [...PLAYERS, 'both']) for (const hit of [true, false]) {
    const list = all.filter((w) => (who === 'both' || w.who === who) && w.hit === hit), of = (v) => list.filter((w) => w.verdict === v);
    table.push([who, hit ? 'yes' : 'no', list.length, of('hidden').length, least(judged(list)), of('hidden').filter((w) => w.inBlossom).length, of('out').length, of('short').length].map(String));
  }
  const wide = table[0].map((_, c) => Math.max(...table.map((line) => line[c].length)));
  console.log('');
  for (const line of table) console.log(line.map((v, c) => v.padEnd(wide[c])).join(' | '));

  const name = (w) => `${w.who} ${w.seed} warning ${w.nth}`, parts = (w) => w.samples.map((s) => (100 * share(s)).toFixed(1)).join(' ');
  // (the closest case is printed even when everything passes: "0 hidden" says nothing about how near it was)
  const near = judged(hits).sort((a, b) => a.secs.seen - b.secs.seen || a.mean - b.mean)[0];
  if (near) console.log(`CLOSEST HIT: ${name(near)}, ${nameOf(near.id)}'s ${near.kind}: seen for ${two(near.secs.seen)} s, ${near.verdict}; percent of him at each sample: ${parts(near)}`);
  const buried = all.filter((w) => (w.verdict === 'hidden' || w.verdict === 'marked') && w.samples.every((s) => share(s) < QUARTER));
  console.log(`TRULY HIDDEN (under a quarter of him at every sample): ${buried.length} of ${all.length}${buried.map((w) => `; ${name(w)}${w.hit ? ', a hit' : ''}: ${parts(w)}`).join('')}`);
  if (buried.length) failures.push(`${buried.length} truly hidden: ${buried.map(name).join(', ')}`);
  const under = hits.filter((w) => w.verdict === 'hidden');
  for (const w of under) console.log(`UNDER THE MEASURE: ${name(w)}: ${two(w.secs.seen)} s; ${parts(w)}; ${ACCEPTED[name(w)] ? `accepted: ${ACCEPTED[name(w)]}` : 'NOT ACCEPTED'}`);
  const bad = under.filter((w) => !ACCEPTED[name(w)]);
  if (!all.length) failures.push('no warning at all was seen, so this shows nothing');
  else if (!hits.length) failures.push('no warning ended in a hit, so the bar was not tested');
  else if (!all.some(pixels)) failures.push('not one pixel of anybody was counted, so this measures nothing');
  if (bad.length) failures.push(`${bad.length} of the ${hits.length} warnings that ended in a hit were hidden, and not accepted by name: ${bad.map(name).join(', ')}`);
  if (failures.length) {
    console.log(`FAILED: ${failures.join('; ')}.`);
    process.exitCode = 1;
  } else console.log(`OK: of the ${hits.length} warnings that ended in a hit ${under.length} under the measure, each accepted by name; none of the ${all.length} truly hidden.`);
} catch (e) {
  console.log(`FAILED: the script itself broke off: ${e?.stack ?? e}`);
  process.exitCode = 1;
} finally {
  await browser?.close();
  await server.close();
}
