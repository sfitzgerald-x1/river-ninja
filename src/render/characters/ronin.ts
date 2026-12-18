import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import { smoothstep } from '../../core/math';
import type { Rig } from './pose';

// One motion around the planted feet. The kasa follows the weight, the
// shawl follows the shoulders, and the three hitodama settle last.
export class Ronin {
  private clock = 0;
  private root = new T.Vector3();
  private stride = 0;
  private walking = false;
  private placed = false;
  private brake = 1;
  private first = 1;
  private lastLoad = 0;
  private rest = 0;
  private unguarded = 0;
  private mantle = 0;
  private tails = 0;
  private spirits = 0;
  private roll = 0;
  private nod = 0;
  private turn = new T.Matrix4();
  private point = new T.Vector3();
  private scale = new T.Vector3();
  spent = 0;
  open = 0;

  stance(v: CharacterView, scene: T.Object3D, spine: T.Object3D, dt: number, clothDt: number) {
    const a = v.anim,
      p = v.animProgress;
    this.clock += dt;
    this.step(v, dt);
    const tell = a === 'portal' && v.telegraph === 'leap';
    const dissolve = 1 - (v.presence ?? 1);
    let load = 0;
    if (a === 'windup') load = smoothstep(0, 0.54, p);
    else if (tell) load = 1;
    else if (a === 'portal') {
      // Don't straighten out of an interrupted windup before fading away.
      load = Math.max(smoothstep(0, 0.85, dissolve), p <= 0.43 ? this.lastLoad : 0);
    } else if (a === 'thrust' || a === 'attack') load = 1 - smoothstep(0, 0.83, p);
    else if (a === 'recover') load = this.lastLoad * (1 - smoothstep(0.24, 0.83, p));
    if (a !== 'recover') this.lastLoad = load;

    // An evade often goes directly into a counter, *not* recover. Show the
    // open shoulder there too. Never anticipate the step-strike's tick-zero hit.
    const answering = a === 'windup' || a === 'idle' || a === 'walk';
    this.unguarded += ((v.exposed && answering ? 1 : 0) - this.unguarded) * (1 - Math.exp(-16 * dt));
    this.open = !answering ? 0 : this.unguarded * (a === 'windup' ? 1 - smoothstep(0.19, 0.5, p) : 1);
    this.spent =
      v.exposed && (a === 'recover' || a === 'attack') ? smoothstep(0, 0.21, p) * (1 - smoothstep(0.44, 0.91, p)) : 0;
    const bow = this.spent + this.open;
    this.rest += ((a === 'idle' ? 1 : 0) - this.rest) * (1 - Math.exp(-15 * dt));
    const rest = this.rest * (1 - load);
    const phase = this.clock * 2.12;
    const breath = rest * (0.5 - 0.5 * Math.cos(phase));
    const sway = rest * Math.sin(phase - 0.42);
    if (v.grounded) {
      scene.position.y -= 0.336 + 0.082 * load + 0.046 * breath + 0.041 * this.spent * (1 - load);
      scene.position.x += 0.049 * sway + 0.055 * bow;
      scene.position.z += 0.024 * breath + 0.014 * this.spent;
    }
    spine.rotateX(0.39 + 0.09 * load + 0.061 * breath + 0.116 * this.spent - 0.12 * this.open);
    spine.rotateZ(0.052 * sway - 0.16 * bow);
    this.roll = 0.193 + 0.035 * Math.sin(1.94 * this.clock) + 0.046 * sway - 0.33 * bow;
    this.nod = -0.105 + 0.074 * load + 0.12 * breath + 0.227 * this.spent - 0.24 * this.open;

    // Velocity would turn a portal jump into an unbounded impulse. Drive
    // the cloth with the published dissolve instead, in the new bearing.
    const current = a === 'portal' ? dissolve : a === 'thrust' ? 0.89 : 0;
    this.mantle += (current - this.mantle) * (1 - Math.exp(-18 * clothDt));
    this.tails += (this.mantle - this.tails) * (1 - Math.exp(-10 * clothDt));
    this.spirits += (this.tails - this.spirits) * (1 - Math.exp(-7 * clothDt));
  }

  // His short approach is a pair of passing steps in the same
  // wide guard. Measure travel, including the coast into a tell. Neither
  // the instantaneous relocation nor the supernatural dash is a stride.
  private step(v: CharacterView, dt: number) {
    const dx = v.pos.x - this.root.x,
      dz = v.pos.z - this.root.z;
    this.root.copy(v.pos);
    const along = dx * Math.sin(v.yaw) + dz * Math.cos(v.yaw);
    const walk = v.anim === 'walk';
    const coast = this.walking && (v.anim === 'idle' || v.anim === 'windup');
    if (this.placed && (walk || coast) && Math.abs(along) < 0.6) {
      if (Math.abs(along) > 0.0001) {
        this.stride = (1 + this.stride + along / 0.928) % 1;
        this.first = this.stride < 0.5 ? 1 : -1;
        this.brake = 0;
      } else if (coast && Math.hypot(v.vel.x, v.vel.z) < 0.1) this.brake = Math.min(1, this.brake + dt / 0.2);
    } else this.brake = 1;
    if (this.brake === 1) this.stride = 0;
    this.placed = true;
    this.walking = walk || this.brake < 1;
  }

  foot(side: number, ball: T.Vector3) {
    // On the support half, the -phase term cancels actor travel exactly.
    const phase = (this.stride + (side < 0 ? 0.5 : 0)) % 1;
    const pass = smoothstep(0, 0.5, phase);
    const step = smoothstep(side === this.first ? 0 : 0.5, side === this.first ? 0.5 : 1, this.brake);
    const lift = 0.093 * Math.sin(Math.PI * pass) * (1 - step) + 0.061 * Math.sin(Math.PI * step);
    const z = -0.112 + 0.928 * (pass - phase);
    ball.set(side * 0.564, 0.014 + lift, z + (0.12 - side * 0.232 - z) * step);
  }

  dress(r: Rig) {
    const { hood, chest, bow, sash, offhand } = r.parts;
    this.point.setFromMatrixPosition(hood.matrixWorld);
    // Keep the face over the capsule even in the deep recovery bow.
    this.point.z *= 0.603 - 0.14 * this.spent;
    this.point.y += 0.053;
    hood.matrixWorld
      .makeRotationZ(this.roll)
      .multiply(this.turn.makeRotationX(this.nod))
      .scale(this.scale.set(0.65, 0.54, 0.65))
      .setPosition(this.point);

    // The Ronin has no bow. Reuse its palette slot to hinge the bone-white
    // shawl at the nape, not the waist, leaving the kimono on the chest.
    bow.matrixWorld
      .copy(chest.matrixWorld)
      .multiply(this.turn.makeTranslation(0, 0.37, 0))
      .multiply(this.turn.makeRotationX(0.62 * this.mantle))
      .multiply(this.turn.makeTranslation(0, -0.37, 0));
    const stream = this.tails;
    sash.matrixWorld
      .makeRotationY(0.104 * Math.sin(this.clock * 2.2) + 0.31 * stream)
      .multiply(this.turn.makeRotationX(0.42 * stream - 0.127 * this.spent))
      .setPosition(this.point.setFromMatrixPosition(chest.matrixWorld));
    offhand.matrixWorld.makeTranslation(-0.16 * this.spirits, 0.27 * this.spirits, -0.79 * this.spirits);
  }
}
