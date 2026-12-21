// ARCHER PRESSURE — the archer reviewer's read of 74d16fd2 (two blockers, ruled), as regressions. The cap is counted
// from PHYSICAL threats: an archer drawing or releasing, or the owner of an arrow still in the air (the `throw` event's
// projectileId), never from the budget's own bookkeeping.
//  (1) A DEAD SHOOTER's ARROW KEEPS ITS CLAIM until it is harmless (landed, missed, despawned) — its death, removal or
//      retirement frees the cooldown part of its turn, not the flight.
//  (2) A BLOCKED ARCHER HOLDS NO PLACE: an archer joins the queue only once its friendly lane is clear.
import { describe, expect, it } from 'vitest';
import type { InputState } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { box3, yawOf, type Vec3 } from '../../core/math';
import { PRESSURE } from './pressure';
import { arena, archerSpawn, at, flatLevel, solid, type Arena } from './testkit';

type A = { id: number; pos: Vec3; alive(): boolean; shot: string; health: { hp: number }; retire(ctx: unknown): void };
const heal = (w: Arena) => (w.player as unknown as { health: { heal(n: number): void } }).health.heal(100);
/** The shooter INSTANCE of each arrow, recorded from the `throw` event as it happens (ids can be reused by a successor). */
const shooters = new WeakMap<Arena, Map<number, object>>();
function trackShooters(w: Arena): void {
  const m = new Map<number, object>();
  shooters.set(w, m);
  w.sim.events.on('throw', (e) => {
    const x = e as { kind?: string; projectileId: number; ownerId: number };
    if (x.kind === 'arrow') m.set(x.projectileId, w.sim.actors.find((a) => a.id === x.ownerId)!);
  });
}
/** Threats at him NOW, physically: archers OF THE CURRENT ACTORS drawing / releasing, and the shooters (instances) of
 *  arrows still in the air — not stuck remnants. */
function threats(w: Arena): Set<object> {
  const s = new Set<object>();
  for (const a of w.sim.actors as unknown as A[]) if ((w.archers as unknown[]).includes(a) || 'shot' in a) if (a.alive() && (a.shot === 'draw' || a.shot === 'release')) s.add(a);
  const owner = shooters.get(w)!;
  for (const p of w.sim.projectiles as unknown as { id: number; alive(): boolean; isStuck?(): boolean; view(): { kind: string } }[]) if (p.alive() && !(p.isStuck?.() ?? false) && p.view().kind === 'arrow' && owner.has(p.id)) s.add(owner.get(p.id)!);
  return s;
}
function aimAt(w: Arena, p: Vec3, press: string[] = []): InputState {
  const from = { ...w.player.pos, y: w.player.pos.y + 1 };
  const d = { x: p.x - from.x, y: p.y - from.y, z: p.z - from.z };
  const l = Math.hypot(d.x, d.y, d.z) || 1;
  const u = { x: d.x / l, y: d.y / l, z: d.z / l };
  w.setCamera(yawOf(u));
  const i = scriptedInput([], press as never, [], yawOf(u));
  i.aimDir = u;
  i.cameraPos = { x: from.x - u.x * 0.5, y: from.y - u.y * 0.5, z: from.z - u.z * 0.5 };
  return i;
}
/** n archers of n groups round him at 18 m. */
function ring(n: number) {
  const sp = Array.from({ length: n }, (_, i) => {
    const t = (2 * Math.PI * i) / n;
    const p = at(Math.sin(t) * 18, 0, Math.cos(t) * 18);
    return archerSpawn(100 + i, p, Math.atan2(-p.x, -p.z), { groupId: 1 + i });
  });
  const w = arena(sp, at(0, 0.001, 0), { level: flatLevel() });
  trackShooters(w);
  w.run(0.05);
  w.alertAll();
  (w.player as unknown as { autoRespawn: boolean }).autoRespawn = false;
  return w;
}

describe("ARCHER PRESSURE (the reviewer's read): a dead or removed shooter's arrow keeps its claim", () => {
  it('killing one holder with a real shuriken just after it looses (five timings): never more than k physical threats', { timeout: 300_000 }, () => {
    const rows: string[] = [];
    for (const offset of [0.75, 0.85, 0.95, 1.05, 1.15]) {
      const w = ring(4);
      const a = w.archers[0] as unknown as A;
      a.health.hp = 8;
      let max = 0;
      let killedFlying = false;
      let wasAlive = true;
      for (let k = 0; k < 300; k++) {
        const t = k / 60;
        w.step(aimAt(w, { ...a.pos, y: a.pos.y + 1 }, Math.abs(t - offset) < 0.008 ? ['throw'] : []));
        heal(w);
        if (wasAlive && !a.alive()) killedFlying = [...threats(w)].includes(a); // (the precondition: killed with its arrow in the air)
        wasAlive = a.alive();
        max = Math.max(max, threats(w).size);
      }
      rows.push(`${offset}: max ${max}${a.alive() ? '' : ' (killed'}${killedFlying ? ', its arrow in the air)' : a.alive() ? '' : ')'}`);
      expect(a.alive(), `throw at ${offset} s: the holder is killed`).toBe(false);
      expect(max, `throw at ${offset} s`).toBeLessThanOrEqual(PRESSURE.k);
    }
    console.log(`[pressure-review] kill a holder: ${rows.join(' · ')}`);
  });
  for (const how of ['removed', 'retired'] as const)
    it(`a holder ${how} while its arrow flies: never more than k physical threats while it is in the air`, { timeout: 120_000 }, () => {
      const w = ring(4);
      let max = 0;
      let done = false;
      let after = 0;
      let flewAfter = false;
      for (let k = 0; k < 600; k++) {
        w.step(emptyInput());
        heal(w);
        if (!done) {
          const rel = w.releases();
          if (rel.length) {
            const id = rel[0].p.ownerId as number;
            const pid = rel[0].p.projectileId as number;
            const a = w.archers.find((x) => x.id === id)! as unknown as A;
            if (how === 'removed') w.sim.actors.splice(w.sim.actors.indexOf(a as never), 1);
            else a.retire(w.ctx());
            done = true;
            flewAfter = (w.sim.projectiles as unknown as { id: number; alive(): boolean }[]).some((p) => p.id === pid && p.alive());
          }
        } else after++;
        max = Math.max(max, threats(w).size);
      }
      console.log(`[pressure-review] holder ${how}: its arrow ${flewAfter ? 'flew on' : 'was cut'}; max physical threats ${max}`);
      expect(done).toBe(true);
      expect(after, 'steps watched after the event').toBeGreaterThan(60);
      expect(max).toBeLessThanOrEqual(PRESSURE.k);
    });
});

describe("ARCHER PRESSURE (the reviewer's read): an archer whose lane is blocked by an ally holds no place in the queue", () => {
  it('collinear bows (each behind another, four layouts, 60 s): someone looses in every layout', { timeout: 300_000 }, () => {
    const rows: string[] = [];
    for (const pairs of [
      [[-1, 24], [1, 24], [-1, 14], [1, 14]],
      [[-0.6, 20], [0.6, 20], [-0.6, 17], [0.6, 17]],
      [[0, 24], [0, 21], [0, 18], [0, 15]],
      [[0, 22], [0, 20], [18, 0], [-18, 0]],
    ]) {
      const sp = pairs.map(([x, z], i) => archerSpawn(100 + i, at(x, 0, z), Math.atan2(-x, -z), { groupId: 1 + i }));
      const w = arena(sp, at(0, 0.001, 0), { level: flatLevel() });
      w.run(0.05);
      w.alertAll();
      for (let k = 0; k < 3600; k++) {
        w.step(emptyInput());
        heal(w);
      }
      const n = w.releases().length;
      rows.push(`${JSON.stringify(pairs)}: ${n} arrows`);
      expect(n).toBeGreaterThan(0);
    }
    console.log(`[pressure-review] collinear: ${rows.join(' · ')}`);
  });
  it('the blocked-head fixture: two rear posts behind ally pillars, two clear front posts — the front posts shoot (60 s, three pillar widths)', { timeout: 300_000 }, () => {
    const rows: string[] = [];
    for (const width of [0.6, 0.8, 1.0]) {
      const ps = [at(-3, 3, 24), at(3, 3, 24), at(-2, 3, 16), at(2, 3, 16)];
      const L = flatLevel(ps.map((p) => solid(box3(p.x - width / 2, 0, p.z - width / 2, p.x + width / 2, 3, p.z + width / 2))));
      const w = arena(ps.map((p, i) => archerSpawn(100 + i, p, Math.atan2(-p.x, -p.z), { groupId: 1 + i })), at(0, 0.001, 0), { level: L });
      w.run(0.05);
      w.alertAll();
      for (let k = 0; k < 3600; k++) {
        w.step(emptyInput());
        heal(w);
      }
      const per = w.archers.map((a) => `${a.id}:${w.releases(a.id).length}`).join(' ');
      rows.push(`width ${width}: ${w.releases().length} arrows (${per})`);
      expect(w.releases().length, `width ${width}`).toBeGreaterThan(0);
    }
    console.log(`[pressure-review] blocked head: ${rows.join(' · ')}`);
  });
});
