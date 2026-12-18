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
  private plants = [new T.Vector3(), new T.Vector3()];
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
  travel = 0;
  sheathed = 0;
  spent = 0;
  open = 0;

  stance(v: CharacterView, scene: T.Object3D, spine: T.Object3D, dt: number, clothDt: number) {
    const a = v.anim,
      p = v.animProgress;
    this.sheathed = 0;
    this.clock += dt;
    this.step(v, dt);
    const tell = a === 'portal' && v.telegraph === 'leap';
    const dissolve = 1 - (v.presence ?? 1);
    let load = 0;
    if (a === 'windup') load = smoothstep(0, v.exposed ? 0.54 : 0.36, p);
    else if (tell) load = 1;
    else if (a === 'portal') {
      // Don't straighten out of an interrupted windup before fading away.
      load = Math.max(smoothstep(0, 0.85, dissolve), p <= 0.43 ? this.lastLoad : 0);
    } else if (a === 'thrust' || a === 'attack') load = 1 - smoothstep(0, 0.83, p);
    else if (a === 'recover') load = this.lastLoad * (1 - smoothstep(0.24, 0.83, p));
    if (a !== 'recover') {
      this.lastLoad = load;
      this.travel = a === 'thrust' ? p : 0;
    }

    // An evade often goes directly into a counter, *not* recover. Show the
    // open shoulder there too. Never anticipate the step-strike's tick-zero hit.
    const answering = a === 'windup' || a === 'idle' || a === 'walk';
    // Fan the arms while still transparent so the opening is already clear
    // on the first solid frame, even if he goes straight into a counter.
    // A step vanish has the same animation but fades out for its full
    // duration. Only the evade has a second, increasing presence ramp.
    const returning = a === 'portal' && !tell ? smoothstep(0, 0.88, p - dissolve) : 0;
    this.unguarded += ((v.exposed && answering ? 1 : 0) - this.unguarded) * (1 - Math.exp(-32 * dt));
    this.unguarded = Math.max(this.unguarded, returning);
    this.open = answering ? this.unguarded * (a === 'windup' ? 1 - smoothstep(0.16, 0.5, p) : 1) : returning;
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
      scene.position.x += 0.049 * sway + 0.098 * bow;
      // Gather over the rear foot, then drive the shoulder through the
      // last metre. Carry the actual stop into recovery, even at a grave.
      const drive = -0.048 * smoothstep(0.4, 0.64, this.travel) + 0.134 * smoothstep(0.65, 0.95, this.travel);
      scene.position.z +=
        0.024 * breath + 0.014 * this.spent + drive * (a === 'recover' ? 1 - smoothstep(0, 0.18, p) : 1);
    }
    spine.rotateX(0.39 + 0.09 * load + 0.061 * breath + 0.116 * this.spent - 0.12 * this.open);
    spine.rotateZ(0.052 * sway - 0.32 * bow);
    this.roll = 0.193 + 0.035 * Math.sin(1.94 * this.clock) + 0.046 * sway - 0.84 * bow;
    this.nod = -0.105 + 0.074 * load + 0.12 * breath + 0.23 * this.spent - 0.49 * this.open;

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

  foot(v: CharacterView, side: number, ball: T.Vector3) {
    // On the support half, the -phase term cancels actor travel exactly.
    const phase = (this.stride + (side < 0 ? 0.5 : 0)) % 1;
    const pass = smoothstep(0, 0.5, phase);
    const step = smoothstep(side === this.first ? 0 : 0.5, side === this.first ? 0.5 : 1, this.brake);
    const lift = 0.093 * Math.sin(Math.PI * pass) * (1 - step) + 0.061 * Math.sin(Math.PI * step);
    const z = -0.112 + 0.928 * (pass - phase);
    ball.set(side * 0.564, 0.014 + lift, z + (0.12 - side * 0.232 - z) * step);

    // The phase cancels forward travel but not steering. Pin each passing
    // foot in world XZ until it lifts, then ease back to the swing arc.
    const plant = this.plants[side < 0 ? 0 : 1];
    if (!this.walking || lift >= 0.035) {
      plant.y = 0;
      return;
    }
    const c = Math.cos(v.yaw),
      s = Math.sin(v.yaw);
    if (!plant.y) {
      if (lift < 0.0001) plant.set(v.pos.x + c * ball.x + s * ball.z, 1, v.pos.z + c * ball.z - s * ball.x);
      return;
    }
    const dx = plant.x - v.pos.x,
      dz = plant.z - v.pos.z;
    const x = dx * c - dz * s,
      targetZ = dz * c + dx * s;
    if (Math.hypot(ball.x - x, ball.z - targetZ) > 0.23) {
      plant.y = 0;
      return;
    }
    const lock = 1 - smoothstep(0.0001, 0.035, lift);
    ball.x += (x - ball.x) * lock;
    ball.z += (targetZ - ball.z) * lock;
  }

  dress(r: Rig) {
    const { hood, chest, bow, sash, offhand, sword, arrow } = r.parts;
    // The unused arrow socket carries the grip. Reveal just the projecting
    // length of steel about its ferrule, with no change to the grip scale.
    arrow.matrixWorld.copy(sword.matrixWorld);
    if (this.sheathed > 0) {
      const edge = 1 - this.sheathed;
      sword.matrixWorld.multiply(this.turn.makeTranslation(0, 0, 0.154 * this.sheathed));
      sword.matrixWorld.scale(this.scale.set(Math.min(1, 6 * edge), edge, edge));
    }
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
