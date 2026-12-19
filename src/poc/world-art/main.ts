import * as T from 'three';
import { FlyCamera, ThirdPersonCamera } from '../../core/camera';
import { pocOverlay } from '../../core/canvas';
import type { CharacterView, DecorKind, GameEvents } from '../../core/contract';
import { EventBus } from '../../core/events';
import { Rng, dirFromYawPitch } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { GateController } from '../../core/gates';
import { InkVfx } from '../../render/vfx';
import { buildRiverValley } from '../../world';
import { buildAscent } from '../../world/ascent';
import { makeTestLevel } from '../../core/testLevel';
import { createStage } from '../../core/three';
import { InkPost } from '../../render/ink';
import { InkWorldRenderer } from '../../render/world';
import { swatch } from './swatch';
import { ascent, ascentViews } from './ascent';
import { walkStudy } from './walk';
import { snowStudy } from './snow';
import { journeyStudy, villageViews } from './journey';

const emptyViews: readonly never[] = [];
const controller = new AbortController(), { signal } = controller;
const query = new URLSearchParams(location.search), kit = query.get('kit');
const valley = kit || query.get('valley');
const journey=valley==='journey', hall=kit==='gate';
const walk = valley==='walk';
const snow = walk && query.get('stand')==='snow';
const elevation = query.get('height')==='low' ? 27 : query.get('height')==='mid' ? 54 : 63;
const stage = createStage(document.body, signal), level = hall ? buildAscent(1) : journey ? journeyStudy(query.has('winter')) : snow ? snowStudy(elevation) : walk ? walkStudy(query.has('bare'),query.has('round'),query.get('stand')) : kit ? ascent() : valley ? buildRiverValley() : makeTestLevel();
const terrain = new Heightfield(level.terrain);
const world = new InkWorldRenderer(), post = new InkPost(), cam = new FlyCamera();
function dressStudy() {
  const rng = new Rng(916);
  level.backdrop.sunDir = dirFromYawPitch(1.37, .355);
  // Sculpt the margins of the range itself, not a camera-relative set. Leave the
  // traversal course and the crossing in the centre of the valley untouched.
  const data = level.terrain;
  data.paint = [];
  for (let i = 0; i < data.heights.length; i++) {
    const x = data.originX + i % data.cols * data.cellSize, z = data.originZ + Math.floor(i / data.cols) * data.cellSize;
    const edge = Math.abs(x), rim = T.MathUtils.smoothstep(edge, 35, 79);
    const path = Math.abs(x + 27 + Math.sin(z * .24) * 1.4) < 1.6 && z < 39;
    data.paint[i] = edge > 56 ? 2 : path || (edge < 2.4 && z > 29) || (Math.abs(z-50) < 6) ? 4 : 1;
    const saddle = T.MathUtils.smoothstep(Math.abs(z - 51), 4, 30);
    const ridge = 32 + 11 * Math.sin(z * .114 + .073 * x) + 5 * Math.cos(.28 * z - .18 * x) + 1.7 * Math.sin(x + z);
    if (edge > 35) data.heights[i] += rim * saddle * ridge - 2 * Math.max(0, edge - 60);
    if (x < -7 && z < 39) data.heights[i] += (1.35 + 1.2 * Math.sin(x * .24 + z * .18)) * T.MathUtils.smoothstep(-x, 7, 19) * (1 - T.MathUtils.smoothstep(z, 25, 39));
  }
  function place(kind: DecorKind, x: number, z: number, scale = 1, yaw = 0, y = terrain.height(x, z)) {
    level.decor.push({ id: 100 + level.decor.length, kind, pos: { x, y, z }, scale, yaw, seed: rng.int(1, 9999) });
  }
  for (const bank of [-1, 1]) {
    for (let i = 0; i < 160; i++) {
      const x = rng.range(-58, 58), z = 50 + bank * rng.range(5.5, 9);
      if (Math.abs(x + 1) < 2.5) continue;
      place(rng.pick(['grass', 'reeds', 'rock', 'grass']), x, z, rng.range(.31, 1.21));
    }
    for (let i = 0; i < 34; i++) {
      const x = rng.range(-53, 54), z = 50 + bank * rng.range(10, 24);
      if (Math.abs(x) > 12) {
        // Keep the crossing clear by moving trees away from the camera approach.
        const away = Math.hypot(x + 12, z - 40) < 8;
        place(i % 5 ? 'pine' : 'bamboo', away ? x - 19 : x, z, rng.range(.5, 1.85));
      }
    }
    for (let i = 0; i < 75; i++) {
      const x = bank * rng.range(43, 72), z = rng.range(-28, 230);
      place(i % 5 ? 'pine' : 'mist', x, z, rng.range(.65, 2.1));
    }
    for (let i = 0; i < 16; i++) place('bamboo', bank * rng.range(11, 26), rng.range(118, 150), rng.range(.7, 1.54));
    for (const z of [43, 57]) place('lantern', -1 + bank * 1.38, z, .89);
    for (const z of [148, 157, 182]) place('banner', bank * 6, z, 1.17);
    place('pagoda', bank * 29, 180, 1.31);
    place('stoneLantern', bank * 4, 148);
  }
  place('pagoda', 28, 70, 1.01);
  place('house', 19, 62, .88);
  place('torii', -1, 57, 1.19);
  place('pine', -9, 58, 1.21);
  place('pine', 5, 42, .95);
  place('pine', -23, 44.3, 1.03, 0);
  for (let i = 0; i < 22; i++) {
    place('grass', rng.range(-14, -6), rng.range(43, 44.8), rng.range(.5, 1.52));
    place('grass', rng.range(1, 12), rng.range(55, 57), rng.range(.5, 1.36));
  }
  for (const x of [-10, 10]) {
    place('pine', x, 137, 1.1);
    place('rock', x + 1.1, 136, 1.42);
    place('mist', x, 141, 1.24);
  }
  place('blossom', 11, 130, 1.18);
  for (let j = 0; j < 18; j++) place('pine', rng.range(-30, 30), rng.range(81, 84), rng.range(.46, 1.13), 0, 12);
  // A path through the western grove. The same trunks can be inspected from both sides.
  for (let i = 0; i < 470; i++) {
    const z = rng.range(-8, 37), x = rng.range(-43, -13);
    if (Math.abs(x + 27 + Math.sin(z * .24) * 1.4) < 2.6) continue;
    const kind = i % 9 === 0 ? 'pine' : i % 17 === 0 ? 'bamboo' : 'grass';
    place(kind, x, z, rng.range(.67, 1.42), rng.range(0, 6.28));
    if (kind === 'grass' && i % 6 === 0) level.decor.at(-1)!.tag = 'bush';
  }
  place('pine', -27, 20, 1.34, 1.05);
  for (let i = 0; i < 220; i++) {
    const x = rng.pick([-1, 1]) * rng.range(33, 61), z = rng.range(-24, 171);
    if (Math.abs(z - 50) > 6) place('pine', x, z, rng.range(.41, 1.19), rng.range(0, 6.28));
  }
  for (let i = 0; i < 900; i++) {
    const x = rng.range(-35, 41), z = rng.range(-8, 77);
    if (Math.abs(z - 50) < 7 || Math.abs(x + 27 + Math.sin(z * .24) * 1.4) < 2 || Math.abs(x) < 2.8) continue;
    place('grass', x, z, rng.range(.39, .95), rng.range(0, 6.28));
    if (i % 7 === 0) level.decor.at(-1)!.tag = 'bush';
  }
}

if (!valley) dressStudy();
// Preview isolated seasonal placements without changing the integrated level.
const campView=valley==='clearing' || valley==='hearth' || valley==='approach';
if (campView && !level.decor.some(d=>d.kind==='campfire')) {
  const x=-54,z=-253;
  const inside=(px:number,pz:number) => Math.hypot(px-x,pz-z)<16;
  level.decor=level.decor.filter(d=>!inside(d.pos.x,d.pos.z) && (d.kind!=='house'|| Math.hypot(d.pos.x-x,d.pos.z-z)>52));
  level.solids=level.solids.filter(s=>Math.hypot(s.box.min.x-x,s.box.min.z-z)>47 ||
    (s.tag==='trunk' && !inside(s.box.min.x,s.box.min.z)));
  const y=terrain.height(x,z), radius=.72;
  const rng = new Rng(9124);
  // Frame the glade with a broken screen of canes, away from the path.
  for(let i=0;i<50;i++) {
    const a=rng.range(-.16,2.76), radius=rng.range(10,18);
    if(a>.96 && a<1.48) continue;
    const bx=x+radius*Math.cos(a),bz=z+radius*Math.sin(a);
    level.decor.push({id:831000+i,kind:'bamboo',scale:rng.range(.8,1.51),yaw:a,seed:i,
      pos:{x:bx,y:terrain.height(bx,bz),z:bz}});
  }
  level.decor.push({id:830001,seed:310,kind:'blossom',scale:2,yaw:.32,pos:{x,y,z}},
    {id:830002,seed:182,kind:'campfire',scale:1.12,yaw:0,pos:{x:x+3,y:terrain.height(x+3,z-4),z:z-4}});
  level.solids.push({id:830003,tag:'trunk',material:'wood',shape:'cylinder',climbable:true,
    box:{min:{x:x-radius,y:y-.35,z:z-radius},max:{x:x+radius,y:y+11.18,z:z+radius}}});
}
const fire=level.decor.find(d=>d.kind==='campfire');
if (valley === 'autumn') {
  const trees = [[-49,-264,.84],[-60,-259,1.14],[-51,-254,.91],[-62,-264,.78],[-48,-261,1.22],[-59,-253,.94]];
  trees.forEach(([x,z,scale], i) => level.decor.push({
    id: 800000+i, kind: 'maple', scale, pos: { x,y:terrain.height(x,z),z }, yaw: i*1.7, seed: i === 5 ? 428 : 422+i,
  }));
}
// Repeatable chase-distance run across three clumps of the authored bench
// grove. Strip only the old collision fixtures until World drops them.
const sprint = valley === 'sprint';
if (sprint) level.solids = level.solids.filter(s => s.material !== 'bamboo' || s.tag !== 'trunk');
const runner: CharacterView = {
  id:1,kind:'player',pos:{x:129.05,y:20,z:25},vel:{x:0,y:0,z:6.5},yaw:0,anim:'sprint',animTime:0,
  animProgress:0,comboIndex:0,charge:0,grounded:true,wallNormal:null,climbDir:null,height:1.7,
  hp:100,maxHp:100,invulnerable:false,hitFlash:0,awareness:'unaware',hidden:false,aim:null,targetId:null,
};
const runners = [runner];
let bend = !query.has('rigid');
const fixtureGrove=query.get('fixture')==='1';
if (fixtureGrove && (valley === 'thicket' || valley === 'canopy' || valley === 'path')) {
  // Isolated World spacing study. Scatter around a winding aisle, leaving
  // a small glade and at least 1.3 m centre-to-centre in the surrounding stand.
  const inside = (x:number,z:number) => x>38 && x<65 && z>-13 && z<24;
  level.solids = level.solids.filter(s => s.tag!=='trunk' || !inside((s.box.min.x+s.box.max.x)/2,(s.box.min.z+s.box.max.z)/2));
  level.decor = level.decor.filter(d => !inside(d.pos.x,d.pos.z) || d.kind==='grass');
  const rng = new Rng(8782), planted: {x:number;z:number}[] = [];
  for(let i=0; i<980; i++) {
    const x=rng.range(39,64), z=rng.range(-12,23);
    if (Math.abs(x-52-1.5*Math.sin(z*.22)) < 1.32 || Math.hypot(x-50,z-9)<3.4) continue;
    if (level.solids.some(s => s.tag!=='trunk' && x>s.box.min.x-.2 && x<s.box.max.x+.2 && z>s.box.min.z-.2 && z<s.box.max.z+.2)) continue;
    if (planted.some(p => Math.hypot(x-p.x,z-p.z)<1.33)) continue;
    const y=terrain.height(x,z), h=rng.range(6,12), radius=rng.range(.06,.125);
    const id=810000+i;
    level.solids.push({ id, tag:'trunk', material:'bamboo', shape:'cylinder', box:{
      min:{x:x-radius,y:y-.6,z:z-radius}, max:{x:x+radius,y:y+.85*h,z:z+radius},
    }});
    level.decor.push({ id, seed:id, kind:'bamboo', pos:{x,y,z}, scale:h/8, yaw:rng.range(0,6.28) });
    planted.push({x,z});
  }
  level.zones=level.zones.filter(z => z.kind!=='grass' || z.box.min.x>64 || z.box.max.x<39 || z.box.min.z>23 || z.box.max.z< -12);
  level.zones.push({id:800018,kind:'thicket',box:{min:{x:39,y:0,z:-12},max:{x:64,y:12,z:23}}});
}
// A thin solid plus the existing wider interaction zone should paint just
// one strand. Inspect the crease and silhouette at climbing distance.
const vine = level.solids.find(s => s.material === 'vine');
const ivyZone = vine ?? level.zones.find(z => z.kind === 'climb' && z.tag === 'vine');
if ((valley === 'ivy' || valley==='vine-route') && !vine && ivyZone) {
  const { min, max } = ivyZone.box;
  level.solids.push({ id: 800019, material: 'vine', climbable: true,
    box: { min: { ...min, x: max.x-.18 }, max: { ...max } } });
}
// Optional fixture for pre-gate valley revisions, where entrance 0 is the throat.
if (valley && query.has('door')) for (const fort of level.forts) fort.gate ??= fort.entrances[0];
const sim = kit && !hall ? new Sim(level) : undefined;
const doors = sim && new GateController(sim);
const vfx = sim && new InkVfx();
const events=walk ? new EventBus<GameEvents>() : sim?.events;
world.init(level, stage.scene, stage.renderer, events);
if (sim && vfx) {
  sim.events.on('gate', ({fortId, closed, seal}) => seal ? world.setSealOpen(fortId) : world.setGateClosed(fortId, closed));
  vfx.init(stage.scene, stage.camera); vfx.attach(sim.events);
}
let claimed = false, collected = false;
stage.onResize((w, h, dpr) => post.setSize(w, h, dpr));
const overlay = pocOverlay('River Ninja · Ink valley', [
  'WASD fly · mouse look · Shift fast · Space / C rise / fall',
  ...(journey?['1 lane · 2 aerial · 3 tea · 4 wheel · 5 ravine · 6 tower · 7 paddies · &winter for snow'] : snow ? [`Snow line 47–61 m · pass ${elevation} m · 1 / 2 / 3 low, mid, high`, 'R trail · 4 eaves · 5 crowns'] :
    hall ? ['A4 · inside the great hall · Tab swing shut / abort / reopen · R reset camera'] :
    walk ? ['R approach · 1 court · 2 / 3 smoke at 60 / 90 m · 4 deck and stairs · 5 gate · 6 rocks · 7 cliffs · 8 cluster · B ambush · &bare for unpainted', 'Add &stand=cedar, pine, bamboo, blossom, summer, maple or winter · T shows trunks'] : sprint ? ['Bench grove sprint · B toggle rigid / bending · R replay'] : kit ? ['G / V previous / next landmark · Q summit · R reset · K spend cache', 'Tab entrance · F defeat boss · B ring bell · reload to reseal'] : valley ? ['Q aerial · G/V previous/next region · F fort · R reset · hold B to animate · Tab doors'] : [
    'Q vista · G / V walk grove from either end · R reset · F fort',
    'Z close-up · 1/2 chase in grove / on path · hold B to animate',
    'Add ?valley=village for the 600 m valley tour',
  ]),
  'T collision boxes · E ink post · X hide guide',
], 'right', signal);
const edges = new T.Group(), unit = new T.BoxGeometry();
const cube = new T.EdgesGeometry(unit), lines = new T.LineBasicMaterial({ color: '#bc2d18', depthTest: false, transparent: true, opacity: .84 });
unit.dispose();
const boxes = level.solids.map(s => s.box);
for (const fort of level.forts) if (fort.gate) boxes.push(fort.gate);
const sealStart = boxes.length;
for (const fort of level.forts) if (fort.seal) boxes.push(...fort.seal);
for (const { min, max } of boxes) {
  const box = new T.LineSegments(cube, lines);
  box.position.addVectors(min, max).multiplyScalar(.5);
  box.scale.subVectors(max, min); box.renderOrder = 20; edges.add(box);
}
edges.visible = false; stage.scene.add(edges);
const keys = new Set<string>();
let closed = false, latchAt=Infinity;
const hallGate=hall ? level.forts.find(f=>f.id===4) : undefined;
let ink = true, walking = false, preview = false;
let sample: Awaited<ReturnType<typeof swatch>> | undefined;
let loading = false;
const poses = [
  { x: -.8, y: .35, z: 48, yaw: -.68 },
  { x: -28, y: terrain.height(-28, 9), z: 9, yaw: .43 },
  { x: 0, y: terrain.height(0, 36.3), z: 36.3, yaw: .33 },
];
let pose = poses[0];
function showSample(view: number) {
  pose = poses[view];
  if (view) {
    const chase = new ThirdPersonCamera();
    chase.yaw = view === 1 ? -.03 : -.19;
    chase.follow(pose, 0, null);
    const { x, y, z } = chase.position;
    frame(x, y, z, chase.yaw, chase.pitch, chase.fov);
  } else frame(-3.79, 1.56, 46.46, 1.075, -.084, 35);
  void loadRig();
}
async function loadRig() {
  preview = true;
  if (!sprint) overlay.classList.add('hidden');
  if (sample || loading) return;
  loading = true;
  try {
    const result = await swatch();
    if (signal.aborted) { result.dispose(); return; }
    sample = result;
    stage.scene.add(result.rig);
  } finally { loading = false; }
}
function frame(x: number, y: number, z: number, yaw: number, pitch: number, fov: number) {
  walking = preview = false;
  cam.position = { x, y, z }; cam.yaw = yaw; cam.pitch = pitch; cam.fov = fov;
}
// Gameplay-scale route inspection: the real, unmodified Level and chase rig.
const stops: Record<string, [number, number, number, number]> = {
  spawn: [-55, -268, 0, -.25], cherry: [-53.63, -272.975, .7854, .064],
  village: [-59, -248, -.4, -.16],
  river: [32, -225, .58, -.21], bridge: [-12, -5, 1.32, -.2],
  terraces: [-78, -136, .14, -.14], trunks: [-90, -42, 0, .075],
  bamboo: [45, -5, 1.3, .015], canes: [52, 2, 0, .085],
  fort: [120, 72, .10, -.015], gate: [122, 85, 0, .02],
  gorge: [9, 175, -.32, .08], falls: [6.5, 195, -.25, .26], plateau: [8, 237, -2.85, -.15],
};
const physics = sim?.physics ?? (valley ? new PhysicsWorld(level) : null);
let stop = 0;
function visit(name: string) {
  if (!kit || !['route','cloth','jump','cache'].includes(name)) overlay.classList.add('hidden');
  if (kit) {
    const names=Object.keys(ascentViews);
    stop=names.indexOf(name);
    if(stop<0) stop=names.indexOf('temple');
    const [x,dy,z,yaw,pitch,fov]=ascentViews[names[stop]];
    const deck=name==='crossing' ? level.solids.find(s=>s.tag==='bridge') : undefined;
    return frame(x,(deck?.box.max.y ?? terrain.height(x,z))+dy,z,yaw,pitch,fov);
  }
  if (fire) {
    const {x,y,z}=fire.pos;
    if(name==='clearing') return frame(x-4.2,y+1.6,z-16.3,.14,.316,69);
    if(name==='hearth') return frame(x+.52,y+1.21,z-3.35,-.22,.016,64);
    if(name==='approach') return frame(x-15.3,y+2.1,z-21,.56,.214,54);
  }
  if (name === 'autumn') return frame(-54, terrain.height(-54,-272)+1.83, -272, .04, .214, 68);
  if (name==='hillside') return frame(166.32,terrain.height(166.32,-246.36)+1.7,-246.36,.7,-.93,75);
  if (name==='rock93') return frame(-64.7,terrain.height(-64.7,-68)+1.76,-68,.74,-.217,62);
  if (!fixtureGrove && ['thicket','canopy','path'].includes(name)) {
    const zone=level.zones.find(z => z.kind==='thicket' && z.box.min.x<43 && z.box.max.x>42 && z.box.min.z<42 && z.box.max.z>40);
    const grove=level.zones.find(z=>z.kind==='thicket')?.box;
    const x=zone?42.6:grove?(grove.min.x+grove.max.x)*.5:52;
    const z=zone?41:grove?(grove.min.z+grove.max.z)*.5:2;
    return frame(x,terrain.height(x,z)+1.68,z,.18,name==='canopy'?.71:.06,69);
  }
  if (name === 'thicket') name = 'canes';
  if (name === 'canopy') return frame(52,terrain.height(52,2)+1.55,2,.36,.67,73);
  if (name === 'path') return frame(51,terrain.height(51,-6)+1.61,-6,.26,.08,69);
  if (name === 'vault') return frame(-18.1,terrain.height(-18.1,166)+1.66,166,.51,-.12,63);
  if ((name === 'ivy' || name==='vine-route') && ivyZone) {
    const { min, max } = ivyZone.box;
    const alongX = max.x-min.x > max.z-min.z;
    const x=(min.x+max.x)/2, y=(min.y+max.y)/2, z=(min.z+max.z)/2;
    const blocked = level.solids.some(s => s.material!=='vine' && s.box.min.y<y && s.box.max.y>y &&
      (alongX ? s.box.min.x<x && s.box.max.x>x && Math.abs(s.box.max.z-min.z)<.2 :
        s.box.min.z<z && s.box.max.z>z && Math.abs(s.box.max.x-min.x)<.2));
    const back = (blocked ? 1 : -1)*(name==='ivy'?1.63:6.5);
    return frame(x+(alongX ? 0 : back),y,z+(alongX ? back : 0),alongX ? (blocked ? Math.PI : 0) : (blocked ? -1.57 : 1.57),.19,66);
  }
  if (name === 'vines') return frame(56.1, 7.23, 38, 1.36, .46, 66);
  if (name === 'clump') {
    const clump = level.solids.filter(s => s.tag === 'trunk' && s.material === 'bamboo')
      .sort((a,b) => (b.box.max.x-b.box.min.x) - (a.box.max.x-a.box.min.x))[0];
    if (clump) {
      const { min, max } = clump.box;
      return frame((min.x+max.x)/2-2.35, min.y+2.8, (min.z+max.z)/2-2.35, Math.PI/4, -.29, 63);
    }
  }
  if (name === 'boulders') return frame(-81.4, terrain.height(-81.4,-94)+2.8, -94, -.735, -.287, 58);
  if (name === 'stepping') return frame(-5.9, 2.93, -128.3, 1.16, -.215, 61);
  if (name === 'overview') return frame(0, 560, -560, 0, -.751, 50);
  if (name === 'vista') return frame(-47, 65, -53, .83, -.43, 65);
  stop = Math.max(0, Object.keys(stops).indexOf(name));
  const [x, z, yaw, pitch] = Object.values(stops)[stop];
  pose = { x, y: physics!.groundHeight(x, z).y, z, yaw };
  const chase = new ThirdPersonCamera();
  chase.yaw = yaw; chase.pitch = pitch; chase.follow(pose, 0, physics);
  const eye = chase.position;
  frame(eye.x, eye.y, eye.z, yaw, pitch, chase.fov);
  void loadRig();
}
function walkView(z:number,pitch:number) {
  frame(0,terrain.height(0,z)+1.62,z,0,pitch,63);
}
function hamletView(i:number) {
  const [x,h,z,yaw,pitch,fov]=villageViews[i];
  frame(x,terrain.height(0,0)+h,z,yaw,pitch,fov);
}
function reset() {
  if(hall) return frame(.7,74.15,255.65,-3.073,.064,58);
  if(journey) return hamletView(T.MathUtils.clamp(Math.trunc(Number(query.get('view'))||1)-1,0,villageViews.length-1));
  if (snow) return frame(.3,elevation+2.55,0,-.026,.04,62);
  if (walk) return walkView(0,-.135);
  if (sprint) {
    runner.animTime = 0;
    frame(127.64,22.15,21.6,.36,-.26,59);
    void loadRig(); return;
  }
  if (valley) return visit(valley);
  frame(-10.7, 3.32, 40.9, 1.012, .016, 61); overlay.classList.remove('hidden');
}
reset();
window.addEventListener('keydown', e => {
  keys.add(e.code);
  if (e.repeat) return;
  if(hallGate&&e.code==='Tab') {
    e.preventDefault();
    if(closed||latchAt!==Infinity) {
      world.setGateClosed(hallGate.id,false);
      closed=false;latchAt=Infinity;
    } else {
      const swing=hallGate.gateCloseTime??.9;
      world.setGateClosing(hallGate.id,swing,last/1000);
      latchAt=last/1000+swing;
    }
    return;
  }
  if(journey&&/^Digit[1-7]$/.test(e.code)) return hamletView(Number(e.code.slice(-1))-1);
  if (snow) {
    if (['Digit1','Digit2','Digit3'].includes(e.code)) {
      query.set('height',['low','mid','high'][Number(e.code.slice(-1))-1]);
      location.search=query.toString(); return;
    }
    if (e.code==='Digit4') return frame(3.7,elevation+8,3,-.23,-.35,61);
    if (e.code==='Digit5') return frame(0,elevation+12,0,.83,-.45,62);
    if (!['KeyT','KeyE','KeyO','KeyR','KeyX'].includes(e.code)) return;
  } else if (walk) {
    if (e.code==='KeyB') {
      const x=3.55,z=8;
      events?.emit('ambush',{groupId:1,pos:{x,y:terrain.height(x,z),z},duration:.6});
      return;
    }
    if (e.code==='Digit1') return walkView(58,-.19);
    if (e.code==='Digit2') return walkView(15,.055);
    if (e.code==='Digit3') return walkView(-15,.055);
    if (e.code==='Digit4') return frame(-5.8,7.4,101.2,.54,-.63,63);
    if (e.code==='Digit5') return frame(0,1.62,-9,Math.PI,.271,64);
    if (e.code==='Digit6') return frame(-2.7,3.23,66,-.51,-.08,64);
    if (e.code==='Digit7') return frame(0,1.62,-8,-2.12,.32,70);
    if (e.code==='Digit8') return frame(-3.8,4.3,67.3,-.66,-.62,54);
    if (!['KeyT','KeyE','KeyO','KeyR','KeyX'].includes(e.code)) return;
  }
  if (sprint && e.code === 'KeyB') { bend = !bend; return; }
  if (sprint && !['KeyT','KeyE','KeyO','KeyR','KeyX'].includes(e.code)) return;
  if (valley && !sprint && !journey && !hall) {
    const names = Object.keys(kit ? ascentViews : stops);
    if (sim && doors) {
      const { id: fortId, bossSpawnId: enemyId, name, shrine } = level.forts[0];
      if (e.code === 'KeyK') {
        const pip=level.pickups?.[0];
        if (pip && !collected) { collected=true; sim.events.emit('pickup', pip); }
        return;
      }
      if (e.code === 'KeyF') {
        if (doors.isSealed(fortId)) sim.events.emit('bossDefeated', { fortId, enemyId, boss:'banditKing' });
        closed = false;
        return;
      }
      if (e.code === 'KeyB') {
        if (shrine && !doors.isSealed(fortId) && !claimed) {
          sim.events.emit('abilityUnlocked', { id:'berserk', pos:shrine }); claimed = true;
        }
        return;
      }
      if (e.code === 'Tab') {
        e.preventDefault();
        if (!doors.isSealed(fortId)) return;
        if (closed) sim.events.emit('bossDisengaged', { fortId, enemyId });
        else sim.events.emit('bossEngaged', { fortId, enemyId, name });
        doors.step(); closed = doors.isClosed(fortId);
        return;
      }
    }
    switch (e.code) {
      case 'Tab':
        e.preventDefault(); closed = !closed;
        for (const fort of level.forts) world.setGateClosed(fort.id, closed);
        return;
      case 'KeyQ': case 'KeyP': return visit(kit?'summit':'vista');
      case 'KeyF': return visit('fort');
      case 'KeyV': return visit(names[(stop + 1) % names.length]);
      case 'KeyG': return visit(names[(stop + names.length - 1) % names.length]);
      case 'KeyZ': case 'Digit1': case 'Digit2': return;
    }
  }
  switch (e.code) {
    case 'KeyZ': void showSample(0); break;
    case 'Digit1': void showSample(1); break;
    case 'Digit2': void showSample(2); break;
    case 'KeyT': edges.visible = !edges.visible; break;
    case 'KeyE': case 'KeyO': ink = !ink; break;
    case 'KeyQ': case 'KeyP': frame(-27, 14, 43, 1.395, -.098, 65); overlay.classList.add('hidden'); break;
    case 'KeyG': frame(-26, 2, 9, -.05, .18, 70); walking = true; break;
    case 'KeyV': frame(-24.6, 2, 24.8, 3.63, .23, 70); walking = true; break;
    case 'KeyR': reset(); break;
    case 'KeyX': overlay.classList.toggle('hidden'); break;
    case 'KeyF': frame(-5.1, 3.1, 119.5, .18, .06, 54); break;
  }
}, { signal });
window.addEventListener('keyup', e => keys.delete(e.code), { signal });
window.addEventListener('blur', () => keys.clear(), { signal });
stage.canvas.addEventListener('click', () => { void stage.canvas.requestPointerLock()?.catch(() => {}); }, { signal });
window.addEventListener('mousemove', e => {
  if (document.pointerLockElement === stage.canvas || e.buttons === 1) cam.look(e.movementX, e.movementY);
}, { signal });
const axis = (a: string, b: string) => Number(keys.has(a)) - Number(keys.has(b));
const stats = query.has('stats'), intervals: number[] = [];
if (stats) stage.renderer.info.autoReset = false;
let last = performance.now();
stage.renderer.setAnimationLoop(t => {
  const elapsed = t - last, dt = T.MathUtils.clamp(elapsed / 1000, 0, .08); last = t;
  if(hallGate&&t/1000>=latchAt) {
    world.setGateClosed(hallGate.id,true);
    closed=true;latchAt=Infinity;
  }
  if (stats) stage.renderer.info.reset();
  const vertical = axis('Space', 'KeyC');
  if (vertical) walking = false;
  cam.fly({ x: axis('KeyD', 'KeyA'), y: axis('KeyW', 'KeyS') }, vertical, walking ? dt * .36 : dt, keys.has('ShiftLeft'));
  if (walking) cam.position.y = terrain.height(cam.position.x, cam.position.z) + 1.62;
  if (sample) {
    sample.rig.visible = preview;
    if (sprint && preview) {
      runner.animTime = (runner.animTime + dt) % 2.6;
      const p = runner.pos;
      p.z = 25 + runner.animTime * runner.vel.z;
      p.y = terrain.height(p.x,p.z);
      sample.rig.position.copy(p); sample.rig.rotation.y = 0;
      sample.advance(dt);
      const eyeZ = p.z - 3.4, eyeY = p.y + 2.15;
      cam.target.z += eyeZ - cam.position.z; cam.target.y += eyeY - cam.position.y;
      cam.position.z = eyeZ; cam.position.y = eyeY;
    } else if (preview) {
      sample.rig.position.copy(pose);
      sample.rig.rotation.y = pose.yaw;
      if (keys.has('KeyB')) sample.advance(dt * .5);
    }
  }
  stage.applyCamera(cam);
  // Suppress distant, through-mountain boxes in the much larger real valley.
  if (edges.visible) edges.children.forEach((box, i) => {
    if (i >= level.solids.length && !(i >= sealStart ? doors?.isSealed(level.forts[0].id) : closed)) { box.visible = false; return; }
    if (!valley) return;
    const { min, max } = boxes[i];
    const { x, y, z } = cam.position;
    box.visible = x >= min.x - 34 && x <= max.x + 34 && y >= min.y - 34 && y <= max.y + 34 && z >= min.z - 34 && z <= max.z + 34;
  });
  world.update(stage.camera, t / 1000, dt, sprint && bend && preview && sample ? runners : emptyViews);
  vfx?.update(dt, emptyViews, t / 1000);
  if (ink) post.render(stage.renderer, stage.scene, stage.camera, t / 1000);
  else stage.renderer.render(stage.scene, stage.camera);
  if (stats) {
    if (elapsed > 0 && (!preview || sample)) intervals.push(elapsed);
    if (intervals.length > 12) intervals.shift();
    const { calls, triangles } = stage.renderer.info.render, ctx = stage.beginOverlay();
    const mean = intervals.reduce((sum, n) => sum + n, 0) / Math.max(1, intervals.length);
    ctx.fillStyle = '#18181b'; ctx.fillRect(12, 12, 510, 30);
    ctx.fillStyle = '#fff'; ctx.font = '15px monospace';
    ctx.fillText(`${calls} calls · ${triangles} tris · ${mean.toFixed(1)} ms (${intervals.length} frames)`, 20, 33);
  }
});

if (import.meta.hot) {
  import.meta.hot.accept();
  import.meta.hot.dispose(() => {
    stage.renderer.setAnimationLoop(null);
    if (document.pointerLockElement === stage.canvas) document.exitPointerLock();
    controller.abort();
    sample?.dispose(); vfx?.dispose(); sim?.events.clear();
    edges.removeFromParent(); cube.dispose(); lines.dispose();
    world.dispose(); post.dispose(); stage.renderer.dispose();
  });
}
