// A boss ward's corner with the ward up, for captures: pages/vfx.html?wardCorner=<sw|se>&after=<s>
// The journey (HEAD 2: the Ronin's court live, his ring and its wall caps), the real world renderer and ink post,
// and the Ronin's ward raised by its gate event; the camera inside the court on that corner.
import type { GameEvents } from '../../core/contract';
import { EventBus } from '../../core/events';
import { createStage } from '../../core/three';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { InkVfx } from '../../render/vfx';
import { InkWorldRenderer } from '../../render/world';
import { InkPost } from '../../render/ink/post';

const q = new URLSearchParams(location.search);
const corner = q.get('wardCorner') === 'se' ? 'se' : 'sw', after = Number(q.get('after') ?? 1.6);
const level = buildJourney(1);
const fort = level.forts.find(f => f.id === 3)!;
const stage = createStage();
const { scene, camera, renderer } = stage;
const bus = new EventBus<GameEvents>(), world = new InkWorldRenderer(), vfx = new InkVfx(), post = new InkPost();
world.init(level, scene, renderer, bus);
vfx.attach(bus); vfx.init(scene, camera);
const physics = new PhysicsWorld(level);
vfx.setLevel?.(level); vfx.setPhysics?.(physics);
post.setSize(stage.width, stage.height, Math.min(2, devicePixelRatio));
// The court's floor and its ring corners (the ward's centre lines).
const F = Math.min(...(fort.wards ?? []).map(b => b.min.y));
const target = corner === 'sw' ? { x: 29.8, z: 488.8 } : { x: 62.2, z: 488.8 };
camera.position.set(corner === 'sw' ? 41 : 51, F + 4.2, 499); camera.lookAt(target.x, F + 6, target.z); camera.updateMatrixWorld();

let time = 0;
const step = (dt: number) => { time += dt; world.update(camera, time, dt, []); vfx.update(dt, [], time); };
for (let i = 0; i < 20; i++) step(1 / 60);
bus.emit('gate', { fortId: fort.id, closed: false, closeIn: 0.8 });
for (let i = 0; i < Math.round(after * 60); i++) step(1 / 60);
post.render(renderer, scene, camera, time);
document.body.dataset.done = '1';
