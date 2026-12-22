// THE FORECOURT'S WHITE HE HAS FOUND (the combat coder's nine places; the Mechanics Lead's row): 514's three stand in view until their
// court's reds are dead. A hidden ambusher he comes within 2 m of is FOUND and stays passive while he is within 3 m (contract, `ambush`). In
// play he kills the last red himself: that hit makes the found one join at once, and nobody stands in his line unstruck.
import { describe, expect, it } from 'vitest';
import { ThirdPersonCamera } from '../../core/camera';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { buildJourney } from '../../world/ascent/journey';
import { deliverHit, makeHit } from '../shared/damage';
import { clearPath } from '../shared/hitbox';
import { at, setupReal } from './testkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const L = buildJourney(1), BOTH = L.spawns.enemies.filter((e) => e.groupId === 513 || e.groupId === 514);
const POSTS = BOTH.filter((e) => e.groupId === 514);
/** THE LEAD's LIMIT, per white: in any stretch over UP s in which it begins no strike, at most LINE s in his clear line */
const UP = 9, LINE = 2.5;

/** he stands at `q` beside white `i`, the reds alive; the first dies by his hand, then the last (`his`: by his hand too), then `seconds` */
function forecourt(i: number, q: { x: number; z: number }, yaw: number, his: boolean, seconds: number) {
  const stand = at(q.x, 78.02, q.z), w = setupReal(BOTH, stand, L, yaw) as B, p = w.player, cam = new ThirdPersonCamera();
  const reds = w.enemies.filter((e: B) => e.groupId === 513), whites = w.phantoms as B[], found = whites.find((h) => h.id === POSTS[i].id)!;
  cam.yaw = yaw;
  cam.snap(p.pos, yaw);
  const step = () => {
    p.health.max = p.health.hp = 1e6;
    if (Math.hypot(p.pos.x - q.x, p.pos.z - q.z) > 0.3) (Object.assign(p.pos, stand), Object.assign(p.vel, at(0, 0, 0))); // (a blow's push)
    const inp = scriptedInput([], [], [], yaw);
    cam.yaw = yaw;
    cam.follow(p.pos, FIXED_DT, w.sim.physics);
    Object.assign(inp, { cameraPos: { ...cam.position }, cameraPitch: cam.pitch, aimDir: cam.forward() });
    w.step(inp);
  };
  const kill = (r: B) => deliverHit(w.ctx(), r, makeHit(p, r, { kind: 'swipe', damage: 9999, knockback: 0 }));
  for (let k = 0; k < 60; k++) step();
  kill(reds[0]);
  for (let k = 0; k < 30; k++) step();
  const before = { reds: reds.filter((r: B) => r.hp() > 0).length, found: found.found as boolean, asleep: whites.every((h) => h.awareness() === 'unaware') };
  if (his) kill(reds[1]);
  else reds[1].retire(w.ctx());
  const t0 = w.sim.time, gap = whites.map(() => ({ t: 0, line: 0 }));
  let joined = -1, cut = -1, worst = 0;
  const judge = (g: { t: number; line: number }) => { if (g.t > UP) worst = Math.max(worst, g.line); };
  w.sim.events.on('enemyTelegraph', (e: B) => {
    const k = whites.findIndex((h) => h.id === e.enemyId);
    if (k >= 0) (judge(gap[k]), (gap[k] = { t: 0, line: 0 }));
  });
  w.sim.events.on('hit', (e: B) => { if (cut < 0 && e.targetId === p.id && e.damage > 0 && whites.some((h) => h.id === e.attackerId)) cut = w.sim.time - t0; });
  for (let k = 0; k < seconds * 60; k++) {
    step();
    if (joined < 0 && found.awareness() !== 'unaware') joined = w.sim.time - t0;
    whites.forEach((h, n) => {
      gap[n].t += FIXED_DT;
      if (h.alive() && !h.view().untargetable && clearPath(w.ctx(), { x: p.pos.x, y: p.pos.y + 0.9, z: p.pos.z }, h.bounds())) gap[n].line += FIXED_DT;
    });
  }
  gap.forEach(judge);
  return { before, joined, cut, worst };
}

describe('the forecourt: the last red dies with him beside a white he has found', () => {
  it('20 times by his own hand: it joins at once, and no white stands in his line unstruck', { timeout: 900_000 }, () => {
    const out: string[] = [], bad: string[] = [];
    for (let n = 0; n < 20; n++) {
      const i = n % 3, r = [0.8, 1.3, 1.8][Math.floor(n / 3) % 3], a = Math.PI * (0.5 + (n % 7) / 6); // (beside it or before it: the shut gate is behind)
      const q = { x: POSTS[i].pos.x + Math.sin(a) * r, z: POSTS[i].pos.z + Math.cos(a) * r }, f = forecourt(i, q, (n * Math.PI) / 10, true, 25);
      const row = `${n}: ${r} m from ${POSTS[i].id}, facing ${n * 18}: joined ${f.joined.toFixed(2)} s, first cut ${f.cut.toFixed(1)} s, longest in line without a strike ${f.worst.toFixed(1)} s`;
      expect(f.before, row).toEqual({ reds: 1, found: true, asleep: true });
      out.push(row);
      if (f.joined < 0 || f.joined > 0.1 || f.worst > LINE + 1e-6 || f.cut < 0) bad.push(row);
    }
    console.log(out.map((s) => `[found] ${s}`).join('\n'));
    expect(bad).toEqual([]);
  });

  it('(the control) the last red gone without a hit of his: the found one stays passive beside him, as the contract says', { timeout: 300_000 }, () => {
    const f = forecourt(2, { x: 4.25, z: 932.75 }, (Math.PI * 36) / 180, false, 20);
    console.log(`[found] control: joined ${f.joined}, in line without a strike ${f.worst.toFixed(1)} s`);
    expect(f.before.found).toBe(true);
    expect(f.joined).toBe(-1);
    expect(f.worst).toBeGreaterThan(LINE);
  });
});
