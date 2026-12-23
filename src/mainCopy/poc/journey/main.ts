// POC: THE JOURNEY — leg 2's structures (DRAFT for the lead's rulings) on the terrain coder's leg 2 ground: the forest gate,
// the pond camp, the ford's stepping stones and its ambush, the hamlet (six houses, the barn, the mill, the well, the brook
// bridge, the shrine at its gate), the road north, the washed-out cliff road (placeholder gap), the spur stair, its shrine
// and the court bridge. Drawn by the real ink renderer (World Art's journey kit draws the hamlet's tags).
// ?view=hamlet-eye | hamlet-above | ford | cliff | pond | spur  ·  ?seed=N  ·  ?grey=1  ·  ?face=0 (no runnable face)  ·  ?hud=0
// Keys: 1–6 the views · WASD + mouse fly (Shift fast, Space / C up / down) · G greybox · H hide this panel.
import * as THREE from 'three';
import { FlyCamera } from '../../core/camera';
import { pocOverlay } from '../../core/canvas';
import type { CharacterView } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { GreyboxCharacters, GreyboxWorld } from '../../core/greybox';
import { emptyInput, Input } from '../../core/input';
import { Sim } from '../../core/sim';
import { createStage } from '../../core/three';
import { createNinja } from '../../mechanics/enemies';
import { createArcher } from '../../mechanics/archer';
import { createHeavy } from '../../mechanics/heavy';
import { createPhantom } from '../../mechanics/phantom';
import { createPlayer } from '../../mechanics/player';
import { createCombatKit } from '../../mechanics/combat';
import { byClass, spawnEnemies } from '../../mechanics/shared/enemy';
import { InkCharacterRenderer } from '../../render/characters';
import { InkPost } from '../../render/ink';
import { InkWorldRenderer } from '../../render/world';
import { composeLeg2, composeLeg3, composeLeg4 } from '../../world/journey';
import { setFinishedMode } from '../../world/journey/mode';
import { chainArc, chainAt, chainOf } from '../../world/shrines';

const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') ?? 1) || 1;
const stage = createStage();
const t0 = performance.now();
const leg = params.get('leg') === '4' ? 4 : params.get('leg') === '3' ? 3 : 2;
// (?finished=1: the leg as it stands in the finished level, every assembly pass run: what the game shows)
if (params.get('finished') === '1') setFinishedMode(true, seed);
const C = leg === 4 ? composeLeg4(seed) : leg === 3 ? composeLeg3(seed) : composeLeg2(seed, params.get('face') === '0' ? { gap: { length: 13.5, face: false } } : {});
const buildMs = performance.now() - t0;
const level = C.level;

/** The frames for the captain (camera position → look-at point). */
const VIEWS: Record<string, { name: string; from: [number, number, number]; at: [number, number, number] }> = {
  'hamlet-eye': { name: 'the hamlet from the road, eye height (the shrine at the gate)', from: [16.8, 25.1, 85.0], at: [31.6, 25.0, 108.5] },
  'hamlet-above': { name: 'the hamlet from above (yard, paddies, mill brook)', from: [-14, 62, 62], at: [26, 23.5, 104] },
  ford: { name: 'the ford, its stepping stones and the ambush stretch', from: [-1, 31, 29], at: [-15, 20.5, 44] },
  'gap-flags': { name: "the washed-out bridge's flag line, post to post (from the south stub)", from: [-29, 26.6, 153.5], at: [-30, 25.4, 172] },
  'switchback-bench': { name: "leg 3: the top switchback's bench before the slot gorge (the lesson's two rock faces stood here)", from: [34.5, 60.5, 426.5], at: [24.5, 52.2, 434.2] },
  cliff: { name: 'the washed-out cliff road (placeholder gap), the spur beyond', from: [-26.6, 26.3, 151.5], at: [-34.5, 24.0, 170] },
  pond: { name: 'the pond camp by the falls', from: [-50, 27, -64], at: [-80, 26, -40] },
  spur: { name: 'the spur stair, its shrine and the court bridge', from: [-40, 35, 170], at: [-24, 29.5, 196] },
  'court-bridge': { name: "the court bridge over the river, A2's gate beyond", from: [-11, 35, 190], at: [-25, 29.5, 213] },
  // leg 3 (?leg=3)
  gates: { name: 'leg 3: the thousand gates, eye height in the tunnel', from: [21.4, 39.9, 284.5], at: [26.6, 41.0, 299] },
  'waystation-road': { name: 'leg 3: the waystation from the road (the shrine, the torii)', from: [43.2, 44.8, 356.5], at: [50, 45, 380] },
  'waystation-above': { name: 'leg 3: the waystation from above', from: [48, 76, 343], at: [48, 43.5, 380] },
  switchbacks: { name: 'leg 3: the switchbacks from below, the lower slab and the landing', from: [33, 45.9, 399.5], at: [35, 48.6, 412] },
  // (the game's chase camera: 6.5 m behind the player's head (feet + 1.4), pitched −0.35 to look down the slot)
  gorge: { name: 'leg 3: the slot gorge from the entry deck at chase-camera height, the pit below', from: [14, 54.6, 425.9], at: [14, 42.1, 460.2] },
  'gorge-above': { name: 'leg 3: the slot gorge from above the far deck, down the slot (the pit\'s depth)', from: [14, 72, 489], at: [14, 44, 452] },
  // leg 4 (?leg=4)
  'snow-road': { name: 'leg 4: the snow road from the great stair', from: [20, 70.2, 566], at: [4, 67.5, 600] },
  // the assassin forest (?leg=4; `&spring=F2`: an ambush mid-spring — a player on F2's trigger, 1.5 s stepped)
  'forest-start': { name: 'leg 4: the assassin forest from the road at its start (eye height)', from: [20, 69.8, 562.8], at: [-6, 69, 571] },
  'forest-clearing': { name: 'leg 4: the assassin forest — the clearing', from: [-7, 69.2, 590], at: [6, 67.5, 601] },
  'forest-ambush': { name: 'leg 4: the assassin forest — an ambush springing (F2)', from: [-3, 69.6, 595], at: [10, 67.8, 605] },
  'village-road': { name: 'leg 4: the village from the road past the torii (the watchtower beyond)', from: [2, 65.8, 646], at: [40, 66, 664] },
  'village-above': { name: 'leg 4: the village from above, the watchtower on the lower terrace', from: [-14, 94, 622], at: [32, 63, 662] },
  landing: { name: "leg 4: the climb's landing looking up at the forecourt and the temple hill", from: [24, 66.8, 696], at: [36, 76, 760] },
  sanmon: { name: 'leg 4: the sanmon and the forecourt', from: [25, 68.2, 709], at: [36, 71, 735] },
  gorge4: { name: 'leg 4: the slot gorge from the entry deck (chase-camera height)', from: [55, 81.6, 759.9], at: [55, 71.7, 794] },
  'gorge4-above': { name: 'leg 4: the slot gorge from above the far deck', from: [55, 104, 838], at: [55, 70, 792] },
  // the user's own viewpoint (his screenshot: in the garden's open snow, the Shogun's hall on its stone-faced hill to the
  // left, the pagoda on the right) — now over the frozen lake to the island's snow-covered sakura
  lake: { name: 'leg 4: the frozen lake in the temple garden — the island sakura, the hall left, the pagoda right', from: [20, 71, 741], at: [-6, 70, 783] },
  'far-walk': { name: "leg 4: the far deck's road west to the Shogun's doorway (arena 4 is the world coder's: not in this preview)", from: [57, 79.8, 820.5], at: [26, 79, 820] },
  'far-deck': { name: 'leg 3: the far deck, its shrine and the slot\'s exit, from the terrace', from: [30, 57.5, 487], at: [14, 51.5, 473] },
};
const viewKeys = Object.keys(VIEWS);
// each forest ambush seen from the player's height on the road 7 m before its trigger, looking at its hides
// (`view=ambush-F1` …; with `&spring=F1` the same frame as it springs)
{
  const ch = chainOf(C.structures.checks.road);
  for (const q of C.structures.squads.filter((m) => m.members[0]?.ambush)) {
    const at = q.members[0].ambush!.at;
    const back = chainAt(ch, Math.max(0, chainArc(ch, at.x, at.z).s - 7));
    const hx = q.members.reduce((a, m) => a + m.pos.x, 0) / q.members.length;
    const hz = q.members.reduce((a, m) => a + m.pos.z, 0) / q.members.length;
    const gy = new Sim(level).physics.groundHeight(back.x, back.z).y;
    VIEWS[`ambush-${q.key}`] = { name: `leg 4: the assassin forest — ambush ${q.key} (from the road, player height)`, from: [back.x, gy + 1.8, back.z], at: [(at.x + hx) / 2, gy + 1.2, (at.z + hz) / 2] };
  }
}
let view = params.get('view') && VIEWS[params.get('view')!] ? params.get('view')! : leg === 4 ? 'snow-road' : leg === 3 ? 'gates' : 'hamlet-eye';

const sim = new Sim(level);
const kit = createCombatKit();
// (every class by its own module, as the game's registry: phantoms hide in the forest's thickets until sprung)
const factory = byClass({ blade: createNinja, archer: createArcher, heavy: createHeavy, phantom: createPhantom });
spawnEnemies({ ...level, spawns: { ...level.spawns, enemies: level.spawns.enemies.filter((e) => e.leg === leg && e.id >= 2000) } }, { ninja: factory }, { shuriken: kit.shuriken }, (a) => sim.add(a));
sim.player = null;
// ?spring=F2: a player stands on that ambush's trigger and 1.5 s pass — the frame shows the ambush mid-spring
const spring = params.get('spring');
const sq = spring ? C.structures.squads.find((q) => q.key === spring) : undefined;
if (sq?.members[0]?.ambush) {
  const at = sq.members[0].ambush.at;
  const pl = createPlayer({ spawn: { x: at.x, y: sim.physics.groundHeight(at.x, at.z).y, z: at.z }, yaw: Math.PI });
  sim.add(pl);
  for (let k = 0; k < Math.round(1.5 / FIXED_DT); k++) sim.step(emptyInput(), FIXED_DT);
} else for (let k = 0; k < 10; k++) sim.step(emptyInput(), FIXED_DT);

const ink = stage.scene;
const grey = new THREE.Scene();
const inkWorld = new InkWorldRenderer();
inkWorld.init(level, ink, stage.renderer);
const greyWorld = new GreyboxWorld();
greyWorld.init(level, grey, stage.renderer);
const inkChars = new InkCharacterRenderer();
inkChars.init(ink);
const greyChars = new GreyboxCharacters();
greyChars.init(grey);
const post = new InkPost();
stage.onResize((w, h, dpr) => post.setSize(w, h, dpr));
let greybox = params.get('grey') === '1';

const fly = new FlyCamera();
function setView(k: string): void {
  view = k;
  const v = VIEWS[k];
  const [x, y, z] = v.from;
  const dx = v.at[0] - x;
  const dy = v.at[1] - y;
  const dz = v.at[2] - z;
  fly.position = { x, y, z };
  fly.yaw = Math.atan2(dx, dz);
  fly.pitch = Math.atan2(dy, Math.hypot(dx, dz));
  fly.fly({ x: 0, y: 0 }, 0, 0);
}
setView(view);

const { before, after } = C.counts;
const panel = pocOverlay(`River Ninja · The journey, leg ${leg}`, [
  `seed ${seed} · built in ${buildMs.toFixed(0)} ms (relief + water + planting + structures)`,
  `leg ${leg}: solids ${before.solids} → ${after.solids} (+${C.structures.solids.length} structures, −${C.applied.removed.trunks} trunks) · zones ${before.zones} → ${after.zones} · decor ${before.decor} → ${after.decor}`,
  `squads: ${C.structures.squads.map((s) => `${s.key} ${s.members.map((m) => m.class ?? 'blade').join('+')}`).join(' · ')}`,
  `shrines: ${C.structures.checks.shrines.map((s) => s.name).join(', ')}`,
  `<b>1–6</b> views: ${viewKeys.map((k, i) => `${i + 1} ${k}`).join(' · ')}`,
  '<b>WASD</b> + mouse: fly (Shift fast, Space / C up / down) · <b>G</b> greybox',
  `<span id="jv">${VIEWS[view].name}</span>`,
]);
const label = panel.querySelector('#jv') as HTMLElement;
if (params.get('hud') === '0') panel.classList.add('hidden');

const input = new Input(stage.canvas);
window.addEventListener('keydown', (e) => {
  const n = Number(e.key);
  if (n >= 1 && n <= viewKeys.length) {
    setView(viewKeys[n - 1]);
    label.textContent = VIEWS[view].name;
  }
  if (e.code === 'KeyG') greybox = !greybox;
});

let last = performance.now();
let acc = 0;
const frame = (now: number) => {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  acc += dt;
  while (acc >= FIXED_DT) {
    sim.step(emptyInput(), FIXED_DT);
    acc -= FIXED_DT;
  }
  const i = input.sample(dt);
  const look = input.takeLook(dt);
  fly.look(look.x, look.y);
  const up = (i.down.jump ? 1 : 0) - (i.down.sneak ? 1 : 0);
  fly.fly(i.move, up, dt, i.down.dodge || i.down.sprint);
  stage.applyCamera(fly);
  const views: CharacterView[] = sim.actors.map((a) => a.view());
  const t = sim.time;
  if (greybox) {
    greyChars.sync(views);
    greyWorld.update();
    stage.renderer.render(grey, stage.camera);
  } else {
    inkChars.sync(views, dt, t);
    inkWorld.update(stage.camera, t, dt);
    post.render(stage.renderer, ink, stage.camera, t);
  }
  stage.beginOverlay();
  requestAnimationFrame(frame);
};
requestAnimationFrame(frame);
