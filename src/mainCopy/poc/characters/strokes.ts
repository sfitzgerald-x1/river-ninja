import type { AnimState, CharacterView, NinjaClass } from '../../core/contract';
import { clamp } from '../../core/math';

// Half-speed, one shot per second of simulation. Mirror the shared stroke
// durations without importing mechanics into the character viewer.
const cuts: [AnimState, number, number, number][] = [
  ['heavyAttack', 0.8, 1.6, 0.23],
  ['launcher', 0.62, 1.2, 0.15],
  ['lunge', 0.38, 2.4, 0.13],
  ['backSlash', 0.36, -2.2, 0.34],
  ['wideSlash', 0.46, 0.8, 0.16],
];
const lights: NinjaClass[] = ['blade', 'archer', 'phantom', 'bandit'];
export function strokes(v: CharacterView, time: number) {
  const t = (time * 0.5) % 7;
  const index = Math.floor(t);
  const s = t - index - 0.12;
  v.yaw = 0;
  v.aim = null;
  v.grounded = true;
  v.pos.x = v.pos.y = v.pos.z = v.vel.x = v.vel.y = v.vel.z = 0;
  v.anim = 'idle';
  v.animProgress = 0;
  v.plantAt = undefined;
  v.animTime = Math.max(0, s);
  if (index < cuts.length) {
    const [anim, duration, travel, end] = cuts[index];
    const start = anim === 'backSlash' ? 0.14 : 0;
    const u = clamp((s - start) / (end - start), 0, 1);
    const side = anim === 'wideSlash';
    const d = travel * u * (2 - u);
    const speed = u > 0 ? (2 * travel * (1 - u)) / (end - start) : 0;
    if (side) {
      v.pos.x = d;
      v.vel.x = speed;
    } else {
      v.pos.z = d;
      v.vel.z = speed;
    }
    if (s >= 0 && s < duration) {
      v.anim = anim;
      v.animProgress = s / duration;
      v.plantAt = end / duration;
    }
    return;
  }
  v.kind = 'ninja';
  v.ninjaClass = lights[Math.floor(time / 14) % lights.length];
  // Repeated impulses alter the body's trajectory, not the clip clock.
  let age = t - 5.14;
  if (age < 0) return;
  let y = 0,
    speed = 9.5;
  for (let hit = 0; hit < 3; hit++) {
    const gap = hit === 0 ? 0.31 : 0.18;
    if (age < gap) break;
    y += (speed - 16 * gap) * gap;
    speed = 5 * 0.6 ** hit;
    age -= gap;
  }
  const flight = (speed + Math.sqrt(speed * speed + 64 * y)) / 32;
  if (age < flight) {
    v.anim = 'launched';
    v.grounded = false;
    v.animTime = t - 5.14;
    v.animProgress = v.animTime / (v.animTime + flight - age);
    v.pos.y = y + (speed - 16 * age) * age;
    v.vel.y = speed - 32 * age;
  } else if (age - flight < 0.4) {
    v.anim = 'getUp';
    v.animTime = age - flight;
    v.animProgress = v.animTime / 0.4;
  }
}
