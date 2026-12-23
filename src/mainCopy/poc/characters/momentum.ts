import type { CharacterView, NinjaClass } from '../../core/contract';

const lights: NinjaClass[] = ['blade', 'archer', 'phantom', 'bandit'];

// Motion study at half speed. Keep the actual distances and mechanical
// progress, including the sprint's fourth-power brake and the slide coast.
export function momentum(v: CharacterView, t: number) {
  const cycle = Math.floor(t / 12);
  const s = (t % 12) * 0.5;
  let z = 0;
  v.yaw = 0;
  v.grounded = true;
  v.aim = null;
  v.pos.x = v.pos.y = v.vel.x = v.vel.y = v.vel.z = 0;
  v.anim = 'idle';
  v.animTime = s;
  v.animProgress = 0;
  if (s < 1.4) {
    const u = Math.min(1, Math.max(0, (s - 0.5) / 0.16));
    z = 12.5 * Math.min(0.5, s) + (2.8 * (5 * u - u ** 5)) / 4;
    if (s < 0.5) {
      v.anim = 'sprint';
      v.vel.z = 12.5;
    } else if (s < 1.12) {
      v.anim = 'sprintAttack';
      v.animTime = s - 0.5;
      v.animProgress = v.animTime / 0.62;
      v.plantAt = 0.16 / 0.62;
      v.vel.z = (2.8 / 0.16) * 1.25 * (1 - u ** 4);
    }
  } else if (s < 2.8) {
    const u = Math.min(1, Math.max(0, (s - 1.9) / 0.072));
    z = 11 * Math.min(0.5, s - 1.4) + 0.396 * u * (2 - u);
    if (s < 1.9) {
      v.anim = 'slide';
      v.height = 0.85;
      v.vel.z = 11;
    } else if (s < 2.53) {
      v.anim = 'slideAttack';
      v.animTime = s - 1.9;
      v.animProgress = v.animTime / 0.63;
      v.plantAt = 0.072 / 0.63;
      v.vel.z = 11 * (1 - u);
    }
  } else if (s < 5.1) {
    v.kind = 'ninja';
    v.ninjaClass = s < 4.2 ? lights[cycle % lights.length] : 'heavy';
    if (s >= 3 && s < 3.7) {
      v.anim = 'knockdown';
      v.animTime = s - 3;
      v.animProgress = v.animTime / 0.7;
    } else if (s >= 3.7 && s < 4.1) {
      v.anim = 'getUp';
      v.animTime = s - 3.7;
      v.animProgress = v.animTime / 0.4;
    } else if (s >= 4.35 && s < 4.95) {
      v.anim = 'stagger';
      v.animTime = s - 4.35;
      v.animProgress = v.animTime / 0.6;
    }
  } else if (s >= 5.3) {
    v.berserk = true;
    if (s < 5.8) {
      v.anim = 'berserk';
      v.animTime = s - 5.3;
      v.animProgress = v.animTime / 0.5;
    }
  }
  v.pos.z = z;
}
