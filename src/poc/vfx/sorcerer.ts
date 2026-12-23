// The sorcerer's effects on open ground, for captures: pages/vfx.html?sorcerer=<plum|teal|mulberry|ochre>
// Left to right: flying, at the end of his charge, a bolt just thrown over a patch that burns, and struck out of his cast by a shuriken. Bodies are
// greybox stand-ins in the robe's colour (Characters draws the real one). Sets <body data-done> once the frame is on screen.
import * as T from 'three';
import type { CharacterView, GameEvents, ProjectileView } from '../../core/contract';
import { EventBus } from '../../core/events';
import { v3 } from '../../core/math';
import { createStage } from '../../core/three';
import { InkVfx } from '../../render/vfx';
import type { SorcererPalette } from '../../render/vfx/sorcerer';

const robe = (new URLSearchParams(location.search).get('sorcerer') || 'ochre') as SorcererPalette;
const robes = { plum: '#4a2458', teal: '#0f4a52', mulberry: '#5e1f3c', ochre: '#a8762c' };
const stage = createStage(), { scene, camera, renderer } = stage;
scene.background = new T.Color('#c9cfd2');
scene.add(new T.HemisphereLight('#ffffff', '#8a8a92', 2.2));
const floor = new T.Mesh(new T.PlaneGeometry(60, 40), new T.MeshLambertMaterial({ color: '#a7a9a6' })); floor.rotation.x = -Math.PI / 2; scene.add(floor);
const wall = new T.Mesh(new T.PlaneGeometry(60, 12), new T.MeshLambertMaterial({ color: '#3f4650' })); wall.position.set(0, 6, -7); scene.add(wall);

const bus = new EventBus<GameEvents>(), vfx = new InkVfx(); vfx.attach(bus); vfx.init(scene, camera);
vfx.setGroundSampler(() => ({ y: 0, normal: v3(0, 1, 0) }) as never);
const him = (id: number, x: number, up: number, extra: Record<string, unknown>) => ({ id, kind: 'ninja', ninjaClass: 'sorcerer', pos: v3(x, up, 0), vel: v3(0, 0, 0), yaw: 0,
  anim: 'levitate', grounded: up === 0, height: 1.75, hp: 3, maxHp: 3, awareness: 'alert', ...extra }) as unknown as CharacterView;
const all = [
  him(11, -4.6, 0.7, {}), him(12, -1.6, 1.6, { castPhase: 'charge', castT: 1, telegraph: 'fire' }),
  him(13, 1.5, 1.6, { castPhase: 'release', castT: 0.6 }), him(14, 4.7, 1.4, { castPhase: 'charge', castT: 0.7 }),
];
const palms = new Map<number, { x: number; y: number; z: number }>();
for (const v of all) {
  const body = new T.Mesh(new T.CapsuleGeometry(0.3, 1.05, 6, 14), new T.MeshLambertMaterial({ color: robes[robe] })); body.position.set(v.pos.x, v.pos.y + 0.87, 0); scene.add(body);
  const palm = { x: v.pos.x - 0.55, y: v.pos.y + 1.2, z: 0.25 }; palms.set(v.id, palm);
  const arm = new T.Mesh(new T.CapsuleGeometry(0.07, 0.4, 4, 8), body.material); arm.position.set(v.pos.x - 0.36, palm.y - 0.02, 0.15); arm.rotation.z = Math.PI / 2; scene.add(arm);
}
Object.assign(scene.userData, { sorcererPalette: robe, sorcererPalms: palms });
const player = { id: 1, kind: 'player', pos: v3(0, 0, 9), vel: v3(0, 0, 0), yaw: Math.PI, anim: 'idle', grounded: true, height: 1.7, hp: 4, maxHp: 4 } as CharacterView;
camera.position.set(0, 2.7, 9.2); camera.lookAt(0, 1.35, 0); camera.updateMatrixWorld();

let time = 0;
const bolt = { id: 90, kind: 'fireBolt', owner: 'enemy', pos: v3(1.5, 1.9, 1.4), vel: v3(-4, -1, 6) } as unknown as ProjectileView;
const step = () => { time += 1 / 60; vfx.update(1 / 60, [player, ...all], time, time > 0.4 ? [bolt] : [], undefined); };
step();
bus.emit('fireZone', { id: 70, ownerId: 13, faction: 'enemy', pos: v3(2.4, 0, 1.6), radius: 0.75, duration: 2.5, hurtHeight: 0.6 } as GameEvents['fireZone']);
for (let i = 0; i < 60; i++) {
  if (i === 24) bus.emit('throw', { ownerId: 13, projectileId: 90, pos: bolt.pos, vel: bolt.vel, kind: 'fireBolt' });
  if (i === 44) Object.assign(all[3], { anim: 'hurt', castPhase: undefined });
  step();
}
renderer.render(scene, camera); document.body.dataset.done = '1';
