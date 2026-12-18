import { describe, expect, it } from 'vitest';
import type { CharacterView } from '../../core/contract';
import { neckOffset, ninjaPose } from './pose';
import { Scarf } from './scarf';

function runner(): CharacterView {
  return {
    id: 1,
    kind: 'player',
    pos: { x: 0, y: 45 },
    vel: { x: 410, y: 0 },
    facing: 1,
    anim: 'sprint',
    animTime: 0,
    animProgress: 0,
    comboIndex: 0,
    charge: 0,
    grounded: true,
    wallSide: 0,
    height: 46,
    hp: 3,
    maxHp: 3,
    invulnerable: false,
    hitFlash: 0,
    awareness: 'unaware',
    hidden: false,
    aim: null,
  };
}
function advance(s: Scarf, v: CharacterView, dt: number) {
  v.pos.x += v.vel.x * dt;
  v.animTime += dt;
  const neck = neckOffset(ninjaPose(v), v.facing);
  s.advance(v, neck, dt);
  expect(s.points[0]).toEqual([v.pos.x + neck[0], v.pos.y + neck[1]]);
  return v.pos.x + neck[0] - s.points.at(-1)![0];
}

describe('low-body poses', () => {
  it.each(['idle', 'throw', 'hurt', 'sneak', 'crouch', 'slide', 'swipe'] as const)(
    'keeps the hood and scarf on the lowered neck during %s without moving the feet', (anim) => {
      const v = runner();
      v.anim = anim;
      v.aim = { x: 0, y: -1 };
      v.height = 30;
      v.vel.x = 0;
      const scarf = new Scarf();
      for (let i = 0; i <= 10; i++) {
        v.animTime = i / 10;
        v.animProgress = i / 10;
        const pose = ninjaPose(v);
        const neck = neckOffset(pose, v.facing);
        expect(neck[1] - 19).toBeGreaterThanOrEqual(-v.height);
        expect(pose.nearArm[3] - 2).toBeGreaterThanOrEqual(-v.height);
        expect(Math.max(pose.nearLeg[3], pose.farLeg[3])).toBe(-1);
        scarf.advance(v, neck, 1 / 60);
        expect(scarf.points[0]).toEqual([v.pos.x + pose.neck[0], v.pos.y + pose.neck[1]]);
      }
    },
  );
});

describe('scarf secondary motion', () => {
  it.each([30, 60, 144])('streams at %i Hz and settles behind the new facing', (fps) => {
    const v = runner(),
      s = new Scarf();
    for (let i = 0; i < fps; i++) advance(s, v, 1 / fps);
    const reach = advance(s, v, 1 / fps);
    expect(reach).toBeGreaterThan(60);
    expect(reach).toBeLessThan(105);
    v.facing = -1;
    v.vel.x = 0;
    v.anim = 'idle';
    for (let i = 0; i < fps; i++) advance(s, v, 1 / fps);
    expect(advance(s, v, 1 / fps)).toBeLessThan(-25);
    expect(s.points.every(([x, y]) => x - v.pos.x < 55 && y < v.pos.y)).toBe(true);
  });
  it('resets on teleport and freezes during a pause', () => {
    const v = runner(),
      s = new Scarf();
    advance(s, v, 0.016);
    v.pos.x = -5000;
    expect(advance(s, v, 0.016)).toBeCloseTo(72, -1);
    const old = structuredClone(s.points);
    advance(s, v, 0);
    expect(s.points).toEqual(old);
  });
  it('mirrors the neck in a rotating dodge', () => {
    const v = runner();
    v.anim = 'dodge';
    v.animProgress = 0.25;
    const q = ninjaPose(v);
    expect(neckOffset(q, 1)[0]).toBeCloseTo(-(q.neck[1] - q.pivot));
    expect(neckOffset(q, -1)[0]).toBeCloseTo(-neckOffset(q, 1)[0]);
  });
});
