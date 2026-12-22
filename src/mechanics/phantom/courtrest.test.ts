// HE RESTS UP ON A WALL OR A ROOF OF THE GARDEN WHERE ITS WHITES CANNOT REACH HIM (the combat coder's rests, on the built palace): they lose
// him, give up their search and stand about unaware. He is still in their court: no heart comes back, and their gate stays shut.
import { describe, expect, it } from 'vitest';
import { BarredGates } from '../../core/barredGates';
import { ThirdPersonCamera } from '../../core/camera';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { buildJourney } from '../../world/ascent/journey';
import { deliverHit, makeHit } from '../shared/damage';
import { regenSuppressed } from '../shared/engagement';
import { box3 } from '../../core/math';
import { at, setupReal, solid } from './testkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const L = buildJourney(1), WHITES = L.spawns.enemies.filter((e) => e.groupId === 507);

function rest(q: B, yaw: number, awake = true) {
  const w = setupReal(WHITES, { ...q, y: q.y + 0.02 }, L, yaw) as B, p = w.player, cam = new ThirdPersonCamera();
  const gates = new BarredGates(w.sim, { warn: () => undefined, error: () => undefined });
  if (!awake) for (const h of w.phantoms) h.courtAwake = () => false;
  Object.assign(p.health, { max: 999, hp: 500 });
  cam.yaw = yaw;
  cam.snap(p.pos, yaw);
  let hp = 500, back = 0, cuts = 0, unaware = 0;
  w.sim.events.on('hit', (e: B) => e.targetId === p.id && e.damage > 0 && cuts++);
  const step = () => {
    const i = scriptedInput([], [], [], yaw);
    cam.yaw = yaw;
    cam.follow(p.pos, FIXED_DT, w.sim.physics);
    Object.assign(i, { cameraPos: { ...cam.position }, cameraPitch: cam.pitch, aimDir: cam.forward() });
    w.step(i);
    gates.step();
  };
  for (let k = 0; k < 6; k++) step();
  w.phantoms[0].notice(w.ctx(), { ...p.pos }, 'group');
  for (let k = 0; k < 215 * 60; k++) {
    step();
    if (Math.hypot(p.pos.x - q.x, p.pos.z - q.z) > 0.5 || Math.abs(p.pos.y - q.y) > 0.8) (Object.assign(p.pos, q, { y: q.y + 0.02 }), Object.assign(p.vel, at(0, 0, 0)));
    back += Math.max(0, p.health.hp - hp);
    hp = p.health.hp;
    if (w.phantoms.every((h: B) => h.awareness() === 'unaware')) unaware += FIXED_DT;
  }
  return { back, cuts, unaware, open: gates.isOpen(4) };
}

describe('a rest in the garden is no way out of its court', () => {
  it('215 s on W4 and on the pagoda’s roof: no heart back, gate 4 shut; without the rule one does come back on W4', { timeout: 600_000 }, () => {
    const W4 = at(-1.8, 70.5, 835.3), out: string[] = [];
    const rows = [[W4, 0], [W4, 1], [W4, 2], [W4, 3], [at(-25.3, 72.8, 846.8), 0], [at(-24.8, 72.8, 847.8), 2], [at(-23.3, 72.8, 848.8), 2], [at(-22.8, 72.8, 846.8), 0]] as const;
    for (const [q, f] of rows) {
      const r = rest(q, (f * Math.PI) / 2);
      out.push(`(${q.x}, ${q.z}) ${f * 90}°: ${r.back} back, ${r.cuts} cuts, both unaware ${r.unaware.toFixed(0)} s`);
      expect([q.x, f, r.back, r.open]).toEqual([q.x, f, 0, false]);
    }
    const old = rest(W4, Math.PI, false);
    console.log(`[rest] ${out.join(' · ')} | without the rule, W4 180°: ${old.back} back, both unaware ${old.unaware.toFixed(0)} s`);
    expect(old.back).toBeGreaterThan(0);
  });

  /** both up in their court and made unaware there, he on W4 (his hearts are held) */
  const lost = (es = WHITES) => {
    const w = setupReal(es, at(-1.8, 70.52, 835.3), L, Math.PI) as B;
    Object.assign(w.player.health, { max: 999, hp: 500, invuln: 1e9 });
    w.step();
    w.phantoms[0].notice(w.ctx(), { ...w.player.pos }, 'group');
    for (let k = 0; k < 600 && !w.phantoms.every((h: B) => h.alive() && h.seq === 'none' && h.awareness() !== 'unaware'); k++) w.step();
    for (const h of w.phantoms) (h.becomeUnaware(w.ctx()), Object.assign(h.pos, h.post));
    return w;
  };
  const held = (w: B) => regenSuppressed(w.ctx(), w.player);

  it('he walks out: they let him go, and a heart comes back 15 + 60 s later; both dead: nothing holds it at once', { timeout: 120_000 }, () => {
    const w = lost();
    expect([held(w), w.phantoms.map((h: B) => h.awareness())]).toEqual([true, ['unaware', 'unaware']]);
    const t0 = w.sim.time;
    let heart = -1, free = -1;
    for (let k = 0; k < 90 * 60 && heart < 0; k++) {
      Object.assign(w.player.pos, at(0, 70.501, 829)); // (south of its box, which ends at z 833)
      Object.assign(w.player.vel, at(0, 0, 0));
      w.step();
      if (free < 0 && !held(w)) free = w.sim.time - t0;
      if (w.player.health.hp > 500) heart = w.sim.time - t0;
    }
    console.log(`[rest] out of the court: let go after ${free.toFixed(2)} s, a heart after ${heart.toFixed(2)} s`);
    expect(free).toBeLessThanOrEqual(1.1);
    expect(heart - free).toBeGreaterThan(74.9);
    expect(heart - free).toBeLessThan(75.2);
    const d = lost();
    for (const h of d.phantoms) deliverHit(d.ctx(), h, makeHit(d.player, h, { kind: 'shuriken', damage: 999, knockback: 0 }));
    expect(d.phantoms.map((h: B) => h.hp())).toEqual([0, 0]);
    d.step();
    expect(held(d)).toBe(false);
  });

  it('one its gate gives up on does not hold them: outside the court, under the ground, inside a wall; nor does a white that has no court', () => {
    const w = lost([WHITES[0]]), h = w.phantoms[0], post = { ...h.post }, box = WHITES[0].ambush!.leash!;
    const here = (q: B) => (Object.assign(h.pos, q), held(w));
    expect(here(post)).toBe(true);
    expect(here({ ...post, x: box.max.x + 0.5 })).toBe(false);
    expect(here({ ...post, y: w.sim.physics.terrainHeight(post.x, post.z) - 3.1 })).toBe(false);
    w.sim.physics.setDynamicSolids([solid(box3(post.x - 1, post.y - 1, post.z - 1, post.x + 1, post.y + 3, post.z + 1))]);
    expect(here(post)).toBe(false);
    w.sim.physics.setDynamicSolids([]);
    expect(here(post)).toBe(true);
    const road = lost([{ ...WHITES[0], ambush: { ...WHITES[0].ambush!, leash: undefined, armAfter: undefined } } as B]);
    expect([road.phantoms[0].awareness(), held(road)]).toEqual(['unaware', false]);
  });
});
