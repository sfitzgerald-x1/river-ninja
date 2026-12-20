import { FIXED_DT, type CharacterView } from '../../core/contract';
import { WISP } from '../../mechanics/wisp';
import { wispContact } from '../../render/characters/wisp';

// A reproducible view-only charge: hover 8.4 m out, 7.2 m in 27 ticks,
// then plant. No mechanics are run in the character proof page.
export const frames = [
  ['idle', 0, 'Hover'],
  ['windup', 0.91, 'Windup'],
  ['rush', 0.64, 'Carry'],
  ['attack', wispContact, 'Contact'],
  ['attack', 0.45, 'Slice'],
  ['recover', 0.11, 'Recover'],
  ['rise', 0.58, 'Rise'],
  ['dissolve', 0.5, 'Dissolve'],
] as const;
export function spirit(id: number): CharacterView {
  return {
    id,
    kind: 'ninja',
    ninjaClass: 'wisp',
    pos: { x: 0, y: 0, z: 0 },
    vel: { x: 0, y: 0, z: 0 },
    yaw: 0,
    anim: 'idle',
    animTime: 0,
    animProgress: 0,
    comboIndex: 0,
    charge: 0,
    grounded: true,
    wallNormal: null,
    climbDir: null,
    height: 1.7,
    hp: 1,
    maxHp: 1,
    invulnerable: false,
    hitFlash: 0,
    awareness: 'alert',
    hidden: false,
    aim: null,
    targetId: null,
  };
}
const ticks = {
  idle: 60,
  windup: Math.round(WISP.charge.windup / FIXED_DT),
  rush: 27,
  attack: WISP.charge.cutTicks,
  recover: Math.round(WISP.charge.recover / FIXED_DT),
  rise: Math.round(WISP.rise.time / FIXED_DT),
  dissolve: Math.round(WISP.dissolve / FIXED_DT),
};
const distance = ticks.rush * FIXED_DT * WISP.charge.speed;
export function charge(v: CharacterView, i: number, p: number = frames[i][1]) {
  const [anim] = frames[i];
  v.anim = anim;
  v.animProgress = p;
  v.animTime = (p * ticks[anim]) / 60;
  v.telegraph = anim === 'windup' ? 'rush' : undefined;
  v.presence = anim === 'rise' ? p : anim === 'dissolve' ? 1 - p : 1;
  v.vel.z = anim === 'rush' ? WISP.charge.speed : 0;
  v.pos.z = anim === 'rush' ? -distance * (1 - p) : anim === 'idle' || anim === 'windup' || anim === 'rise' ? -distance : 0;
}

const phases = [6, 0, 1, 2, 3, 5, 7];
const period = phases.reduce((sum, i) => sum + ticks[frames[i][0]], 0);
export function replay(v: CharacterView, tick: number) {
  let t = tick % period;
  for (const i of phases) {
    const duration = ticks[frames[i][0]];
    if (t < duration) {
      charge(v, i, t / duration);
      return i === 3 && v.animProgress > wispContact ? 4 : i;
    }
    t -= duration;
  }
  return 0;
}
