import { it } from 'vitest';
import { rig } from './testkit';
const f = (v: {x:number,y:number,z:number}) => `(${v.x.toFixed(2)},${v.y.toFixed(2)},${v.z.toFixed(2)})`;
it('rock', () => {
  const r = rig({ x: 0.4, y: 0, z: 19 });
  console.log('start', f(r.p.pos), r.sim.physics.terrainHeight(0.4,20.2));
  r.step({ down: ['forward', 'jump'], pressed: ['jump'], move: { x: 0, y: 0.4 } });
  for (let i=0;i<60;i++){ r.step({ down: ['forward', 'jump'], move: { x: 0, y: 0.4 } }); const b=(r.p.body as any); console.log(i, r.p.motor.mode, f(r.p.pos), f(r.p.vel), 'top', (r.p.pos.y+r.p.motor.height).toFixed(2), b.walls.map((w:any)=>`${w.normal.x},${w.normal.z}:${w.solid?.tag}`).join(' ')); if (r.p.motor.grounded && i>5) break; }
});
it('leap', () => {
  const r = rig({ x: 0, y: 0, z: 78 });
  r.until(() => r.p.motor.mode === 'climb', { down: ['forward'], move: { x: 0, y: 0.3 } }, 120);
  console.log('climb at', f(r.p.pos));
  r.until(() => r.p.pos.y > 3.3, { move: { x: 0, y: 1 } }, 200);
  console.log('y', f(r.p.pos), r.p.motor.mode);
  r.run(2);
  r.step({ down: ['jump'], pressed: ['jump'] });
  for (let i=0;i<20;i++){ r.step({}); console.log(i, r.p.motor.mode, f(r.p.pos), f(r.p.vel), (r.p.pos.y+r.p.motor.height).toFixed(2)); }
});
