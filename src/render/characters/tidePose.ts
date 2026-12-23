import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import { angleDiff, clamp, smoothstep } from '../../core/math';
import type { Contacts } from './contacts';
import type { Rig } from './pose';
import { Robe } from './robe';
import { mirrorHeight } from './tide';

/** Same fields as the incoming caster contracts; use CharacterView alone
 * once core includes both classes and their spell patterns. */
export interface TideView extends Omit<CharacterView, 'ninjaClass' | 'castPattern'> {
  ninjaClass?: CharacterView['ninjaClass'] | 'sorceress';
  castPattern?: CharacterView['castPattern'] | 'lights' | 'ring' | 'burst';
  ward?: 'up' | 'drawn' | 'down';
  wardLeft?: number;
}

const up = new T.Vector3(0, 1, 0);
export class TideMirror {
  readonly robe = new Robe();
  // Hand mirror only: inward sweep, remaining fracture. VFX owns the ward.
  readonly glass = new T.Vector2();
  readonly ward = {
    centre: new T.Vector3(), radius: 1.25, mirror: new T.Vector3(),
    lights: [new T.Vector3(), new T.Vector3(), new T.Vector3()],
  };
  private readonly target = new T.Vector3();
  private readonly elbow = new T.Vector3();
  private readonly dir = new T.Vector3();
  private readonly axis = new T.Vector3();
  private readonly normal = new T.Vector3();
  private readonly scale = new T.Vector3();
  private clock = 0;
  private readonly rotation = new T.Matrix4();
  private lastYaw?: number;
  private trail = 0;
  private lift = 0;
  private cross = 0;
  private spread = 0;
  private ring = 0;
  private slip = 0;
  private flinch = 0;
  private cuffLag = 0;
  private broken = 0;
  private fall = 0;
  lean = 0;
  gaze = 0;

  presence(v: CharacterView) {
    if (v.hidden) return 0;
    const gone = v.anim === 'dead' ? smoothstep(.64, 1.28, v.animTime) : 0;
    return (v.presence ?? 1) * (1 - gone);
  }

  // Drive both the torso and the two wrist solves from one sample. The root
  // stays at the simulated hover height; all the warning lift is in the arm.
  prepare(v: TideView, dt: number) {
    const { castPattern: spell, ward } = v;
    const t = clamp(v.castT ?? 0, 0, 1);
    const release = v.castPhase === 'release';
    const charging = v.castPhase === 'charge';
    const burst = spell === 'burst';
    const p = release ? 1 - smoothstep(.6, 1, t) : charging ? t : 0;
    const drawn = ward === 'drawn';
    // Sweep the silvering in from the rim as the arm rises. A hit can
    // rewind castT; the reflection should not run backwards on that hit.
    this.glass.x = drawn ? Math.min(1, this.glass.x + dt / .32) : 0;
    this.glass.y = ward === 'down' ? smoothstep(0, 3, v.wardLeft ?? 3) : 0;
    const hit = v.animProgress;
    const recoil = smoothstep(0, .26, hit) * (1 - smoothstep(.4, 1, hit));
    this.flinch = v.anim === 'hurt' ? recoil : 0;
    // As the wrists snap back the long hems stay forward, then swing past
    // vertical on the return. Sample the hit clock, not the rewound spell.
    this.cuffLag = v.anim === 'hurt' ? .32 * recoil - .37 * smoothstep(.3,.72,hit) * (1-smoothstep(.72,1,hit)) : 0;
    this.broken = v.anim === 'stagger' ? recoil : 0;
    this.fall = v.anim === 'dead' ? smoothstep(0,.64,v.animTime) : 0;
    this.slip = 1 - (v.presence ?? 1);
    this.cross = burst ? (charging ? smoothstep(0,.28,t) : release ? 1-smoothstep(0,.18,t) : 0) : 0;
    this.spread = burst && release ? smoothstep(0,.18,t) * (1-smoothstep(.57,1,t)) : 0;
    this.ring = spell === 'ring' ? smoothstep(.14,.86,p) : 0;
    const full = burst ? 0 : .56 * smoothstep(0,.65,p) + (drawn ? .44 * smoothstep(0,.25,p) : 0);
    // A light hit can move progress backwards, including across the warning.
    // Ease the base grip across that edge independently of the short dip.
    this.lift += (full - this.lift) * (this.lastYaw === undefined ? 1 : 1-Math.exp(-24 * dt));
    this.lean = .11*this.cross - .14*this.spread - .31*this.flinch - .24*this.broken + .34*this.slip + .82*this.fall;
    this.gaze = -.56*this.lean - .24*this.flinch + .56*this.fall;
  }

  reset() {
    this.lastYaw = undefined;
    this.glass.set(0, 0);
    this.trail = 0;
    this.robe.reset();
  }

  publish(r: Rig, root: T.Group) {
    const { centre, mirror, lights } = this.ward;
    centre.copy(root.position).y += 1.1;
    mirror.set(0, mirrorHeight, .042).applyMatrix4(r.parts.bow.matrixWorld)
      .multiply(root.scale).applyQuaternion(root.quaternion).add(root.position);
    for (let i = 0; i < 3; i++) {
      const a = -1.58 + .66*i;
      lights[i].set(Math.sin(a), Math.cos(a), .12).normalize().multiplyScalar(this.ward.radius)
        .applyQuaternion(root.quaternion).add(centre);
    }
    return this.ward;
  }

  advance(r: Rig, v: CharacterView, c: Contacts, dt: number) {
    const { hips, hood, topString, bow } = r.parts;
    this.clock += dt;
    if (dt > 0) {
      const turn = this.lastYaw === undefined || dt > .12 ? 0 : angleDiff(this.lastYaw, v.yaw);
      this.trail = clamp(this.trail * Math.exp(-8*dt) + turn, -.65, .65);
      this.lastYaw = v.yaw;
    }
    const pulse = Math.sin(3.7 * this.clock + v.id);
    const seat = this.target.setFromMatrixPosition(hips.matrixWorld);
    topString.matrixWorld.makeScale(1, Math.max(.65, seat.y / .8), 1).setPosition(.014*pulse,seat.y,seat.z*.2);
    const { lift, cross, spread, ring, slip, flinch, broken, fall } = this;
    for (const s of [-1,1]) {
      const left = s > 0;
      const { handL, handR, armL, armR, sword, offhand, bottomString, arrow } = r.parts;
      const hand = left ? handL : handR, arm = left ? armL : armR;
      const w = this.target;
      if (left) w.set(.53 - .17*lift, 1.14 + .88*lift, .24 - .125*lift);
      else w.set(-.53 - .09*lift + .24*ring, 1.29 + .13*lift + .38*ring, .33 - .14*ring);
      w.y += .02*pulse;
      w.lerp(this.normal.set(-s*.18, left ? 1.33 : 1.22, left ? .43 : .28), cross);
      w.lerp(this.normal.set(s*.86, 1.51, .13), spread);
      // The empty hand braces close to the cheek. Only a stagger drops
      // both hands below her waist and leaves the chest open.
      if (flinch) w.lerp(this.normal.set(left ? .68 : -.32, left ? 1.66 : 1.47, left ? -.18 : .26), flinch);
      w.lerp(this.normal.set(s*.31, .99, -.33), slip);
      w.lerp(this.normal.set(s*.59, .82, -.12), broken);
      w.lerp(this.normal.set(s*.27, .62, .49), fall);
      c.solve(hand,w,false,this.elbow.set(s,-1.1,-.8));
      w.setFromMatrixPosition(hand.matrixWorld);
      const dir = this.dir.subVectors(w,this.elbow.setFromMatrixPosition(arm.matrixWorld));
      const length = dir.length();
      dir.normalize();
      const x = this.axis.crossVectors(up,dir).normalize();
      arm.matrixWorld.makeBasis(x,this.normal.crossVectors(dir,x),dir)
        .scale(this.scale.set(1,1,length/.29)).setPosition(this.elbow);
      // Each heavy cuff follows its own side of a turn. The transition is
      // around the wrist; the silver hem has the longest lever.
      (left ? arrow : bottomString).matrixWorld.makeRotationX(-s * .45 * this.trail - this.cuffLag).setPosition(w);
      if (left) {
        // Cant outwards, never through her eyes. The folded close-burst
        // brings the mirror across the body; a break turns it face down.
        const cant = -.22*lift + 1.36*cross - .94*spread - 1.82*broken - 1.26*fall;
        offhand.matrixWorld.makeRotationZ(cant + (-1.18-cant)*flinch)
          .multiply(this.rotation.makeRotationX(.85*fall - .69*flinch)).setPosition(w);
        bow.matrixWorld.copy(offhand.matrixWorld);
      } else sword.matrixWorld.makeRotationY(-.83 + 1.77*cross).setPosition(w);
    }
    hood.matrixWorld.multiply(this.rotation.makeRotationX(.16));
    this.robe.advance(v, dt, this.clock, .65, .55*lift + spread + .63*slip, .52*lift);
  }
}
