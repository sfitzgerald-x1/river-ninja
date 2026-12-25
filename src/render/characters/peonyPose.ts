import * as T from 'three';
import type { AnimState, CharacterView } from '../../core/contract';
import { clamp, damp, smoothstep } from '../../core/math';
import type { Contacts } from './contacts';
import type { Rig } from './pose';
import { fanRadius, fanSocket } from './peony';
import { PeonyCloth } from './peonyCloth';

/** What VFX reads from `scene.userData.sorceressWards`, in world space. */
export interface PeonyWard {
  readonly centre: T.Vector3;
  readonly radius: number;
  /** The pink socket in the middle of the open fan; the name is from an earlier design. */
  readonly mirror: T.Vector3;
  /** Just outside the ivory rim, in launch order from her head outward. */
  readonly lights: readonly [T.Vector3, T.Vector3, T.Vector3];
}

// Three throws, then her arms sink and she hangs open. The trial also
// supplies the opening explicitly so it can end early on a slip or descent.
type DuelView = CharacterView & { stage?: 'perch' | 'descent' | 'duel'; openLeft?: number };
const throws = 3,
  throwGap = 0.6,
  openSeconds = 1.9;
const lightAngle = 1.02,
  lightReach = fanRadius + 0.105;
// Pointed toes need the room; the published height is still her feet.
const hoverLift = 0.07;

/** One snap of the wrist, over well before the next light leaves. */
const snap = (age: number) => (age < 0 ? 0 : smoothstep(0, 0.07, age) * (1 - smoothstep(0.1, 0.36, age)));

// Clips that solve their own hands and feet, or lay her on the ground.
function clipped(a: AnimState) {
  return a === 'finished' || a === 'assassinated' || a === 'sit' || a === 'standUp';
}
function limpIn(a: AnimState) {
  return clipped(a) || a === 'dead' || a === 'knockdown' || a === 'launched' || a === 'getUp';
}
function walking(a: AnimState) {
  return a === 'walk' || a === 'run' || a === 'sprint' || a === 'skid';
}

/** The Lady rides the shell's path. Only the pose is keyed here. */
class AutumnEntrance {
  weight = 0;
  glide = 0;
  gather = 0;
  spread = 0;

  private lastTime?: number;

  sample(v: CharacterView & { autumnEntranceS?: number }, cloth: PeonyCloth) {
    const t = v.autumnEntranceS;
    this.weight = 0;
    if (v.sorceressSeason !== 'autumn' || t === undefined || !(t >= 0 && t < 3.6) ||
        v.grounded || v.hp <= 0 || v.anim !== 'idle' || v.castPhase) {
      this.lastTime = undefined;
      return;
    }
    // Rebuild the hanging silk with zero spring velocity once per replay, not on held frames.
    if (this.lastTime === undefined || t < this.lastTime) cloth.reset();
    this.lastTime = t;
    this.weight = 1 - smoothstep(2.72, 3.6, t);
    this.glide = smoothstep(0.3, 0.68, t) * (1 - smoothstep(1.4, 1.88, t));
    this.gather = smoothstep(1.4, 1.98, t);
    this.spread = smoothstep(1.98, 2.3, t);
  }

  wrist(w: T.Vector3, to: T.Vector3, side: number) {
    if (!this.weight) return;
    const { glide, gather, spread } = this;
    const x = 0.38 + 0.08 * glide;
    const z = 0.1 - 0.32 * glide;
    // Stagger the hands as they meet, then lead the wave with both palms.
    to.set(
      side * (x + (0.15 - x) * gather + 0.55 * spread),
      0.99 - 0.04 * side + 0.34 * gather + 0.14 * spread,
      z + (0.4 - z) * gather - 0.23 * spread,
    );
    w.lerp(to, this.weight);
  }
}

/** Poses the shared UAL rig as the Peony Fan and carries her cloth and anchors. */
export class Peony {
  readonly cloth = new PeonyCloth();
  readonly ward: PeonyWard = {
    centre: new T.Vector3(),
    radius: 1.25,
    mirror: new T.Vector3(),
    lights: [new T.Vector3(), new T.Vector3(), new T.Vector3()],
  };
  /** Out of drawing range: keep neither pose nor cloth. */
  resting = false;
  /** Died in the air: Death01 joins at its landed frame. */
  fell = false;
  /** 0..1 in the pink socket. */
  power = 0;
  clock = 0;

  private fresh = true;
  private high = 0;
  private draw = 0;
  private push = 0;
  private open = 0;
  private hurt = 0;
  private reel = 0;
  private flight = 0;
  private sink = 0;
  private limp = 0;
  private pulse = 0;
  private readonly entrance = new AutumnEntrance();
  private travelPitch = 0;
  private get pitch() {
    const { weight, glide, gather, spread } = this.entrance;
    if (!weight) return this.travelPitch;
    return (1 - weight) * this.travelPitch + weight * (0.11 + 0.14 * glide - 0.17 * gather + 0.08 * spread);
  }
  private bank = 0;
  private spin = 0;
  private openLeft = 0;
  private releaseAge = 0;
  private releasing = false;
  private drewWard = false;
  private burstLeft = 0;

  private readonly goal = new T.Vector3();
  private readonly to = new T.Vector3();
  private readonly elbow = new T.Vector3();
  private readonly dir = new T.Vector3();
  private readonly pole = new T.Vector3();
  private readonly x = new T.Vector3();
  private readonly y = new T.Vector3();
  private readonly scale = new T.Vector3();
  private readonly turn = new T.Matrix4();
  private readonly angles = new T.Euler();
  private readonly rotation = new T.Quaternion();
  private readonly flat = new T.Quaternion();

  presence(v: CharacterView) {
    if (v.hidden || (v.anim === 'dead' && v.animTime > 3)) return 0;
    // A 0.35 s slip changes sides between ticks 10 and 11 at 60 Hz.
    // Its nearest sampled presence is 1/21, not zero.
    const presence = v.presence ?? 1;
    return presence <= 0.05 ? 0 : Math.min(1, presence);
  }

  /** The next pose starts from its targets, with still cloth. */
  reset() {
    this.fresh = true;
    this.releasing = this.drewWard = false;
    this.burstLeft = this.openLeft = this.spin = 0;
    this.cloth.reset();
  }

  /** The body clip under her. Undefined leaves the shared choice alone. */
  floats(v: CharacterView) {
    const a = v.anim;
    if (clipped(a) || a === 'knockdown' || a === 'launched' || a === 'getUp') return false;
    return !v.grounded || !(walking(a) || a === 'dead');
  }

  private ease(from: number, target: number, rate: number, dt: number) {
    return this.fresh ? target : damp(from, target, rate, dt);
  }

  /** Read the view once, before the spine moves and the wrists are solved. */
  prepare(v: DuelView, dt: number, parts: Rig['parts']) {
    const a = v.anim;
    if (a === 'knockdown' || a === 'launched' || a === 'getUp') {
      // These still hold the last frame. Fold them away until advance, or the
      // ground fit would lift her by the length of her own coat, then drop her.
      parts.bow.matrixWorld.makeScale(0, 0, 0);
      parts.arrow.matrixWorld.makeScale(0, 0, 0);
      parts.topString.matrixWorld.makeScale(0, 0, 0);
      parts.bottomString.matrixWorld.makeScale(0, 0, 0);
    }
    if (dt > 0.25) this.fresh = true;
    const limp = limpIn(a);
    const phase = limp || a === 'stagger' ? undefined : v.castPhase;
    const t = clamp(v.castT ?? 0, 0, 1),
      p = clamp(v.animProgress, 0, 1);
    const charging = phase === 'charge',
      releasing = phase === 'release',
      burst = v.castPattern === 'burst';
    this.clock += dt;

    // Unlike lights, the burst has no release phase in the view: the draw
    // ends on the same tick as the ward breaks. Don't push on a cancelled draw.
    const fired = this.drewWard && !v.castPhase && v.ward === 'down' && !limp && a !== 'stagger';
    this.drewWard = burst && charging && t > 0.9;
    if (fired) this.burstLeft = 0.2;
    else this.burstLeft = phase || limp ? 0 : Math.max(0, this.burstLeft - dt);
    if (releasing) this.releaseAge = this.releasing ? this.releaseAge + dt : v.animTime;
    if (phase || limp || v.grounded || v.invulnerable) this.openLeft = 0;
    else if (v.stage !== undefined || v.openLeft !== undefined) this.openLeft = v.openLeft ?? 0;
    else if (fired) this.openLeft = openSeconds;
    // The opening starts at throw three, 0.35 s before the cast clip ends.
    else if (this.releasing) this.openLeft = openSeconds - Math.max(0, this.releaseAge - (throws - 1) * throwGap);
    else this.openLeft = Math.max(0, this.openLeft - dt);
    this.releasing = releasing;

    // A shuriken takes progress off the charge. She flinches, but the fan
    // stays as high as it had got.
    let high = 0;
    if (!burst && charging) high = Math.max(this.fresh ? 0 : this.high, smoothstep(0, 0.7, t));
    else if (!burst && releasing) high = 1;
    this.high = this.ease(this.high, high, high >= this.high ? 18 : 6, dt);
    const draw = burst && charging ? smoothstep(0, 0.55, t) : 0;
    this.draw = this.ease(this.draw, draw, draw >= this.draw ? 18 : 28, dt);
    const push = burst && releasing ? smoothstep(0, 0.14, t) * (1 - smoothstep(0.72, 1, t)) : this.burstLeft > 0 ? 1 : 0;
    this.push = this.ease(this.push, push, push >= this.push ? 32 : 9, dt);
    this.open = this.ease(this.open, this.openLeft > 0 ? 1 : 0, 6, dt);
    this.pulse = 0;
    if (releasing && !burst) for (let i = 0; i < throws; i++) this.pulse += snap(this.releaseAge - i * throwGap);

    const flinch = a === 'hurt' ? smoothstep(0, 0.2, p) * (1 - smoothstep(0.45, 1, p)) : 0;
    this.hurt = this.ease(this.hurt, flinch, 30, dt);
    const reel = a === 'stagger' ? smoothstep(0, 0.12, p) * (1 - smoothstep(0.72, 1, p)) : 0;
    this.reel = this.ease(this.reel, reel, 26, dt);
    this.flight = this.ease(this.flight, v.grounded ? 0 : 1, 7, dt);
    this.sink = this.ease(this.sink, v.grounded || limp ? 0 : clamp(-v.vel.y / 8, 0, 1), 6, dt);
    // Those clips solve four limbs themselves, so hand over at once.
    this.limp = clipped(a) ? 1 : this.ease(this.limp, limp ? 1 : 0, 12, dt);
    if (Math.abs(this.limp - (limp ? 1 : 0)) < 0.01) this.limp = limp ? 1 : 0;
    this.power = this.ease(this.power, v.ward === 'drawn' ? 1 : releasing ? 0.8 : 0.6 * Math.max(this.high, this.draw), 10, dt);

    const sin = Math.sin(v.yaw),
      cos = Math.cos(v.yaw);
    const forward = v.vel.x * sin + v.vel.z * cos,
      side = v.vel.x * cos - v.vel.z * sin;
    this.entrance.sample(v, this.cloth);
    this.travelPitch = this.ease(this.travelPitch, clamp(forward * 0.034, -0.24, 0.24), 7, dt);
    this.bank = this.ease(this.bank, clamp(-side * 0.042, -0.28, 0.28), 7, dt);
    this.fresh = false;
  }

  /** Bend the real spine, so both shoulders are where the arms begin. */
  torso(spine: T.Object3D, head: T.Object3D) {
    const { high, draw, push, open, hurt, reel, flight, pulse, sink } = this;
    const k = 1 - this.limp;
    const breath = Math.sin(this.clock * 1.7);
    const lean = k * (0.03 * flight + 0.13 * draw - 0.17 * push - 0.05 * high - 0.06 * open - 0.2 * hurt - 0.4 * reel + 0.07 * sink + 0.012 * breath);
    const bank = k * (0.05 * flight + 0.05 * high);
    const twist = k * (0.1 * draw - 0.09 * high - 0.13 * pulse - 0.1 * hurt);
    spine.rotateX(lean).rotateY(twist).rotateZ(bank);
    head.rotateX(-0.75 * lean + 0.09 * flight * k).rotateY(-0.8 * twist).rotateZ(-0.8 * bank);
  }

  advance(r: Rig, v: CharacterView, c: Contacts, dt: number) {
    const { hips, hood, topString } = r.parts;
    const dead = v.anim === 'dead';
    // The clip's own gait and falls keep the feet when she is on the ground.
    const air = this.flight * (1 - this.limp);
    if (air > 0.001 && (!v.grounded || !walking(v.anim))) {
      this.leg(r.parts.footL.parent!, 1, air, c);
      this.leg(r.parts.footR.parent!, -1, air, c);
    }
    this.fanArm(r, v, c);
    this.palmArm(r, c);

    const seat = this.goal.setFromMatrixPosition(hips.matrixWorld);
    if (this.limp > 0.5 && v.grounded) {
      // Lying down, the coat settles round her instead of standing up.
      topString.matrixWorld.copy(hips.matrixWorld).scale(this.scale.set(1, 0.82, 0.45));
    } else {
      const e = hips.matrixWorld.elements;
      topString.matrixWorld.makeRotationY(Math.atan2(-e[2], e[0])).setPosition(seat);
    }

    // Bank about the belt. The motor owns every metre of travel and height.
    if (!dead) this.fell = false;
    else if (!v.grounded) this.fell = true;
    const tumble = dead && !v.grounded ? smoothstep(0, 0.62, v.animTime) : 0;
    if (!tumble && this.reel < 0.01 && this.hurt < 0.01) this.spin = 0;
    else if (!this.spin) this.spin = Math.abs(this.bank) > 0.015 ? Math.sign(this.bank) : v.id % 2 ? 1 : -1;
    const pitch = this.flight * (this.pitch - 0.26 * this.reel) - 0.22 * tumble;
    const roll = this.flight * (this.bank + this.spin * (0.44 * this.reel + 0.09 * this.hurt)) + this.spin * 2.7 * tumble;
    if (!dead) {
      this.turn.makeRotationFromEuler(this.angles.set(-0.75 * pitch, 0, -0.6 * roll, 'XYZ'));
      hood.matrixWorld.multiply(this.turn);
    }
    this.turn.makeRotationFromEuler(this.angles.set(pitch, 0, roll, 'XYZ'));
    this.to.copy(seat).applyMatrix4(this.turn);
    seat.sub(this.to).y += hoverLift * this.flight;
    this.turn.setPosition(seat);
    for (const m of r.matrices) m.premultiply(this.turn);
    const { weight, glide, gather, spread } = this.entrance;
    // The shell can seek the path with zero velocity. Give only the silk a headwind.
    const speed = weight ? 6 * glide : 0;
    const velocity = speed ? this.to.set(speed * Math.sin(v.yaw), v.vel.y, speed * Math.cos(v.yaw)) : v.vel;
    const gust = weight ? weight * (1.05 * spread - 0.3 * gather) : 0.75 * this.push - 0.3 * this.draw;
    this.cloth.advance(v, r.parts, dt, this.clock, this.flight, gust, velocity);
  }

  /** `s` is +1 on the fan side: that leg hangs long, the other bends behind. */
  private leg(ankle: T.Object3D, s: number, air: number, c: Contacts) {
    const goal = this.goal.setFromMatrixPosition(ankle.matrixWorld);
    const sway = 0.012 * Math.sin(this.clock * 1.9 + s);
    if (s > 0) this.to.set(0.125, 0.09 + sway, 0.05);
    else this.to.set(-0.315, 0.205 + 0.05 * this.draw - 0.05 * this.sink - sway, -0.2);
    // Trail behind a glide; draw the knees up a little under a hard hit.
    this.to.z -= 0.35 * this.pitch;
    this.to.x += 0.25 * this.bank;
    this.to.y += 0.08 * this.reel;
    goal.lerp(this.to, air);
    ankle.getWorldQuaternion(this.rotation);
    this.flat.setFromEuler(this.angles.set(s > 0 ? 2.62 : 2.78, s * 0.2, 0, 'YXZ'));
    this.rotation.slerp(this.flat, air);
    c.solve(ankle, goal, false, this.pole.set(s * 0.22, 0, 1), this.rotation);
  }

  /** Solve one wrist to `goal`, then lay the forearm socket from the real elbow to the real wrist. */
  private reach(hand: T.Object3D, arm: T.Object3D, s: number, c: Contacts) {
    const w = this.goal;
    if (this.limp < 1) {
      w.lerp(this.to.setFromMatrixPosition(hand.matrixWorld), this.limp);
      c.solve(hand, w, false, this.pole.set(s * (1 + 0.8 * this.draw), -1.1 + 0.4 * this.draw, -0.8 + 0.5 * this.high));
    }
    w.setFromMatrixPosition(hand.matrixWorld);
    const dir = this.dir.subVectors(w, this.elbow.setFromMatrixPosition(arm.matrixWorld));
    const length = dir.length();
    dir.multiplyScalar(1 / (length || 1));
    this.across(dir);
    arm.matrixWorld.makeBasis(this.x, this.y, dir).scale(this.scale.set(1, 1, length / 0.29)).setPosition(this.elbow);
  }

  /** A level x and the y that completes it, for a z along `dir`. */
  private across(dir: T.Vector3) {
    this.x.set(dir.z, 0, -dir.x);
    if (this.x.lengthSq() < 1e-6) this.x.set(1, 0, 0);
    this.x.normalize();
    this.y.crossVectors(dir, this.x).normalize();
  }

  private fanArm(r: Rig, v: CharacterView, c: Contacts) {
    const { handL, armL, offhand, bow, arrow } = r.parts;
    const { high, draw, push, open, hurt, reel, pulse, flight, sink } = this;
    const breath = Math.sin(this.clock * 1.7 + 0.6);
    const w = this.goal.set(0.43 + 0.04 * flight, 1.02 + 0.08 * flight + 0.014 * breath, 0.21);
    w.lerp(this.to.set(0.5, 0.98, 0.12), open);
    w.x += 0.05 * sink;
    w.y += 0.13 * sink;
    w.lerp(this.to.set(0.56, 1.68, 0.14), high);
    w.lerp(this.to.set(0.17, 1.25, 0.36), draw);
    w.lerp(this.to.set(0.6, 1.42, 0.26), push);
    w.lerp(this.to.set(0.54, 1.02, -0.1), reel);
    w.x -= 0.03 * hurt;
    w.y -= 0.1 * hurt + 0.018 * pulse;
    w.z += 0.055 * pulse - 0.08 * hurt;
    this.entrance.wrist(w, this.to, 1);
    this.reach(handL, armL, 1, c);

    // Cant is the lean of the middle rib away from her head.
    let cant = 1.15 - 0.2 * flight;
    cant += (1.75 - cant) * open;
    cant -= 0.12 * sink;
    cant += (0.42 - cant) * high;
    cant += (1.55 - cant) * draw;
    cant += (0.8 - cant) * push;
    cant += (1.9 - cant) * reel;
    cant += 0.2 * hurt - 0.07 * pulse + 0.012 * breath;
    const { weight, gather, spread } = this.entrance;
    if (weight) cant += weight * (1.65 - 0.29 * gather - 0.68 * spread - cant);
    const tip = 0.06 * high + 0.42 * pulse + 0.22 * push - 0.16 * hurt - 0.06 + 0.24 * weight * spread;
    const rotation = this.rotation.setFromEuler(this.angles.set(tip, 0.35 - 0.2 * draw, -cant, 'YXZ'));
    // `goal` holds the solved wrist, `dir` the forearm.
    const grip = this.goal.addScaledVector(this.dir, 0.045);
    if (this.limp && v.grounded) {
      // Dropped with the arm, the open fan lands flat, never on edge.
      const down = this.limp * (1 - smoothstep(0.25, 0.75, grip.y));
      const out = this.y.copy(grip).setY(0);
      if (out.lengthSq() < 1e-6) out.set(1, 0, 0);
      out.normalize();
      this.turn.makeBasis(this.x.set(-out.z, 0, out.x), out, this.dir.set(0, 1, 0));
      rotation.slerp(this.flat.setFromRotationMatrix(this.turn), down);
      grip.y = Math.max(grip.y, 0.05);
    }
    offhand.matrixWorld.makeRotationFromQuaternion(rotation).setPosition(grip);
    bow.matrixWorld.copy(offhand.matrixWorld).setPosition(this.to.set(0, 0.055, 0).applyMatrix4(offhand.matrixWorld));
    // The tassel is tied to the butt of the sticks and hangs from there.
    arrow.matrixWorld.makeTranslation(this.to.set(0, -0.125, 0).applyMatrix4(bow.matrixWorld));
    const fall = Math.min(1, Math.max(0.1, this.to.y / 0.3));
    if (v.grounded && fall < 1) arrow.matrixWorld.scale(this.scale.set(1, fall, 1));
  }

  private palmArm(r: Rig, c: Contacts) {
    const { handR, armR, sword, bottomString } = r.parts;
    const { high, draw, push, open, hurt, reel, flight, sink } = this;
    const breath = Math.sin(this.clock * 1.7 - 0.5);
    const w = this.goal.set(-0.44 - 0.12 * flight, 1.06 + 0.18 * flight + 0.016 * breath, 0.17);
    w.lerp(this.to.set(-0.46, 0.98, 0.06), open);
    w.y += 0.14 * sink;
    w.lerp(this.to.set(-0.6, 1.3, 0.08), high);
    w.lerp(this.to.set(-0.16, 1.31, 0.35), draw);
    w.lerp(this.to.set(-0.56, 1.42, 0.2), push);
    w.lerp(this.to.set(-0.53, 1.02, -0.14), reel);
    w.y -= 0.07 * hurt;
    w.z += 0.08 * hurt;
    this.entrance.wrist(w, this.to, -1);
    this.reach(handR, armR, -1, c);

    const forearm = this.dir;
    // The sleeve hangs from the elbow however the forearm is pitched. Bias
    // its heading outward, so it swings round the body and not through it.
    const heading = this.y.set(forearm.x - 0.25, 0, forearm.z);
    if (heading.lengthSq() < 1e-4) heading.set(-1, 0, 0);
    heading.normalize();
    const hang = clamp(this.elbow.y / 0.68, 0.12, 1);
    bottomString.matrixWorld
      .makeBasis(this.x.set(heading.z, 0, -heading.x), T.Object3D.DEFAULT_UP, heading)
      .scale(this.scale.set(1, hang, 1))
      .setPosition(this.elbow);
    // Turn the wrist back a little and open the palm upward.
    forearm.y += 0.32 * (1 - this.limp) * (1 - open);
    forearm.normalize();
    this.across(forearm);
    sword.matrixWorld.makeBasis(this.x, this.y, forearm).setPosition(this.goal);
  }

  /** Refresh the anchors from the pose just drawn. Reuses the same vectors for life. */
  publish(r: Rig, root: T.Object3D): PeonyWard {
    const { centre, mirror, lights } = this.ward;
    const fan = r.parts.bow.matrixWorld;
    centre.copy(root.position).y += 1.1;
    mirror.set(0, fanSocket, 0).applyMatrix4(fan).applyQuaternion(root.quaternion).add(root.position);
    for (let i = 0; i < 3; i++) {
      const a = (i - 1) * lightAngle;
      lights[i]
        .set(lightReach * Math.sin(a), lightReach * Math.cos(a), 0)
        .applyMatrix4(fan)
        .applyQuaternion(root.quaternion)
        .add(root.position);
    }
    return this.ward;
  }
}
