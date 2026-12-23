// THE EDGE OF HIS LEASH (the Mechanics Lead's ruling): with a player past a heavy's 14 m leash but not yet out of his reach (up to
// engageDistance more), he walked toward the leash's edge and stopped 2.1 m short of it. On open ground he then thrust from there
// (3.5 m and more is the thrust's range); where the thrust is refused — down a stair — he stood in plain sight and did nothing
// (the palace's last stair, heavy 3030). He walks up to the edge now. The leash itself is unchanged.
import { describe, expect, it } from 'vitest';
import { scriptedInput } from '../../core/input';
import { HEAVY } from '../shared/tuning';
import { HEAVY_AI } from './heavy';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { alertOn, at, flatLevel, setupReal, solid, spawn } from './testkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const AI = HEAVY_AI as unknown as { leashEdge: number };
/** the real player held at `r` m from the post on bearing `deg`, throwing and casting at him by turns for `seconds` */
/** a landing (z ≤ 0) and a flight of nine steps down to the ground, toward +z: his post is on the landing, the leash's edge on the flight */
const TREAD = 0.6, RISER = 0.3, POST = -11;
function stairs() {
  const s: B[] = [solid(box3(-4, -1, -24, 4, 9 * RISER, 0))];
  for (let k = 1; k < 9; k++) s.push(solid(box3(-4, -1, 0, 4, (9 - k) * RISER, k * TREAD)));
  return flatLevel(s);
}
function siege(r: number, deg: number, seconds: number, old = false, onStair = false) {
  const keep = AI.leashEdge, a = onStair ? 0 : (deg * Math.PI) / 180, L = onStair ? stairs() : flatLevel(), post = onStair ? at(0, 9 * RISER, POST) : at(0, 0, 0);
  const p0 = onStair ? at(0, 0, POST + r) : at(Math.sin(a) * r, 0, Math.cos(a) * r);
  p0.y = new PhysicsWorld(L).groundHeight(p0.x, p0.z, 50).y + 0.002;
  if (old) AI.leashEdge = HEAVY_AI.engageDistance; // (as it was)
  try {
    const w = setupReal([spawn(301, post, a)], p0, L, a + Math.PI) as B, h = w.heavies[0];
    w.player.combat?.grantAbility?.('fire');
    w.run(0.2);
    alertOn(w, h);
    let struck = 0, first = -1, took = 0, quiet = 0, longest = 0, far = 0;
    const t0 = w.sim.time;
    w.sim.events.on('hit', (e: B) => {
      if (e.attackerId === 301 && e.targetId === w.player.id) { struck++; quiet = 0; if (first < 0) first = w.sim.time - t0; }
      if (e.targetId === 301) took++;
    });
    w.sim.events.on('enemyTelegraph', (e: B) => { if (e.enemyId === 301) quiet = 0; });
    let k = 0;
    for (; k < seconds * 60 && h.alive(); k++) {
      Object.assign(w.player.pos, { x: p0.x, z: p0.z });
      w.player.health.hp = w.player.health.max;
      const p = w.player.pos, dx = h.pos.x - p.x, dz = h.pos.z - p.z, l = Math.hypot(dx, dz) || 1, dy = h.pos.y + 1.2 - (p.y + 1.4), m = Math.hypot(l, dy);
      const i = scriptedInput([], k % 45 === 0 ? [k % 90 ? 'ability2' : 'throw'] : [], [], Math.atan2(dx, dz)) as B;
      i.aimDir = { x: dx / m, y: dy / m, z: dz / m };
      i.cameraPos = { x: p.x - (dx / l) * 3, y: p.y + 1.9, z: p.z - (dz / l) * 3 };
      w.step(i);
      quiet += 1 / 60;
      longest = Math.max(longest, quiet);
      far = Math.max(far, Math.hypot(h.pos.x - post.x, h.pos.z - post.z));
    }
    return { struck, first, took, longest, far, lasted: k / 60, gap: Math.hypot(h.pos.x - p0.x, h.pos.z - p0.z) };
  } finally {
    AI.leashEdge = keep;
  }
}

describe('a heavy at the edge of his leash', () => {
  const ring = [14.1, 14.5, 15, 15.5, 16];
  it('a player anywhere in the ring past it, throwing and casting for 60 s, is answered', () => {
    for (const r of ring)
      for (const deg of [0, 60, 135, 250]) {
        const q = siege(r, deg, 60);
        console.log(`[edge] ${r} m, ${deg}°: struck him ${q.struck} times, first after ${q.first.toFixed(1)} s; took ${q.took} hits; longest without a tell or a strike ${q.longest.toFixed(1)} s; at most ${q.far.toFixed(2)} m from his post; lasted ${q.lasted.toFixed(0)} s`);
        expect(q.struck, `${r} m, ${deg}°`).toBeGreaterThan(0);
        expect(q.first).toBeLessThan(10);
        expect(q.far).toBeLessThanOrEqual(HEAVY.guardLeash + HEAVY.thrust.lunge + 0.1);
      }
  }, 300_000);

  it('…on a stair too, where his thrust is refused; stopping 2.1 m short, as before, he never answered there (the control)', () => {
    const now = ring.map((r) => siege(r, 0, 60, false, true)), was = ring.map((r) => siege(r, 0, 60, true, true));
    const say = (rows: typeof now) => rows.map((q, i) => `${ring[i]} m: struck him ${q.struck} times (first ${q.first.toFixed(1)} s), took ${q.took} hits, longest without a tell ${q.longest.toFixed(1)} s, ends ${q.gap.toFixed(1)} m off`).join(' · ');
    console.log(`[edge] on the stair: ${say(now)}`);
    console.log(`[edge] on the stair, as before: ${say(was)}`);
    // (answered, or he cannot be hit: at 16 m he loses sight of a player that far down the stair and walks home, out of his line)
    for (const [i, q] of now.entries()) expect(q.struck > 0 || (q.took <= 3 && q.gap > 10), `${ring[i]} m`).toBe(true);
    expect(was.some((q) => q.struck === 0 && q.took > 10)).toBe(true);
  }, 300_000);

  it('beyond his reach he still lets the player go and walks home', () => {
    const q = siege(HEAVY.guardLeash + HEAVY_AI.engageDistance + 0.5, 60, 30);
    expect(q.struck).toBe(0);
  }, 60_000);
});
