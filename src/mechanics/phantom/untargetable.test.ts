// THE CONTRACT's `CharacterView.untargetable` (a phased-out phantom: combat's lock-on drops / retargets it, pick skips
// it). A phantom's view sets it EXACTLY while it is phased out by the no-free-kills rule — from its first tick (the vanish)
// to the tick its marked return opens — and never during an ordinary attack vanish, a portal step or the pursuit's hold
// on its line. Each phase-out is tracked here from the game's own record, not from the flag's condition: it OPENS on the
// tick the member's phase-out count rises and CLOSES on its own 'teleport' appear (the mark opening) or its death.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn, Level } from '../../core/contract';
import { box3 } from '../../core/math';
import { alertOn, at, flatLevel, setup, setupReal, solid, spawn } from './testkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Per-tick checker: `step()` after each world step; counts ticks where the view's flag ≠ the tracked phase-out. */
function tracker(w: B) {
  const open = new Set<number>();
  const prev = new Map<number, number>();
  const t = { flagged: 0, mismatch: 0, opened: 0, closedByMark: 0, outVanishTicks: 0 };
  w.sim.events.on('teleport', (e: B) => {
    if (e.phase === 'appear' && open.delete(e.actorId)) t.closedByMark++;
  });
  return Object.assign(t, {
    open,
    step() {
      for (const q of w.phantoms as B[]) {
        const n = q.perchOuts ?? 0;
        if (n > (prev.get(q.id) ?? 0)) { open.add(q.id); t.opened++; }
        prev.set(q.id, n);
        if (q.dead) open.delete(q.id);
        const flag = q.view().untargetable === true;
        if (flag) t.flagged++;
        if (flag !== open.has(q.id)) t.mismatch++;
        if (!open.has(q.id) && (q.seq === 'vanish' || q.seq === 'gone')) t.outVanishTicks++;
      }
    },
  });
}

/** Three phantoms on the ground south of a 2 × 2 top of height h; the player held on it (no throws). */
function onTop(h: number) {
  const sp = [spawn(931, at(-2.5, 0, 6), Math.PI, 'phantom', { groupId: 9 }), spawn(932, at(2.5, 0, 6), Math.PI, 'phantom', { groupId: 9 }), spawn(933, at(0, 0, 8), Math.PI, 'phantom', { groupId: 9 })];
  const w = setupReal(sp, { x: 0, y: h + 0.01, z: 0.7 }, flatLevel([solid(box3(-1, 0, -1, 1, h, 1), 'stone', 'rock')])) as B;
  w.player.health.max = 999;
  w.player.health.hp = 999;
  w.run(0.2);
  for (const q of w.phantoms as B[]) alertOn(w, q);
  return w;
}
const holdAt = (w: B, pos: { x: number; y: number; z: number }) => {
  Object.assign(w.player.pos, pos);
  Object.assign(w.player.vel, { x: 0, y: 0, z: 0 });
};

describe('CharacterView.untargetable: exactly while phased out', () => {
  it('a perch phase-out (4 m top) and its marked return when he steps down: the flag on every tick of the phase-out, off on every other', () => {
    const w = onTop(4);
    const tr = tracker(w);
    for (let i = 0; i < 25 * 60; i++) {
      w.step();
      holdAt(w, i < 12 * 60 ? { x: 0, y: 4.01, z: 0.7 } : { x: 0, y: 0.01, z: 4 }); // (he steps down at 12 s)
      tr.step();
    }
    console.log(`[untargetable] perch: phase-outs ${tr.opened}, returns by mark ${tr.closedByMark}, flagged member-ticks ${tr.flagged}, flag ≠ phase-out ${tr.mismatch}`);
    expect(tr.opened).toBeGreaterThan(0);
    expect(tr.closedByMark).toBeGreaterThan(0); // (its return: the ordinary marked arrival — targetable from its mark)
    expect(tr.flagged).toBeGreaterThan(0);
    expect(tr.mismatch).toBe(0);
  });

  it('an ordinary attack vanish (flat ground): never flagged', () => {
    const w = setup([spawn(941, at(0, 0, 7), Math.PI)], at(0, 0, 0), flatLevel(), 0) as B;
    w.run(0.05);
    alertOn(w, w.phantoms[0]);
    const tr = tracker(w);
    for (let i = 0; i < 15 * 60; i++) {
      w.player.health.hp = w.player.health.max;
      w.step();
      tr.step();
    }
    console.log(`[untargetable] attack vanish: vanish / gone member-ticks ${tr.outVanishTicks}, flagged ${tr.flagged}, phase-outs ${tr.opened}`);
    expect(tr.outVanishTicks).toBeGreaterThan(0); // (it did vanish to attack)
    expect(tr.opened).toBe(0);
    expect(tr.flagged).toBe(0);
    expect(tr.mismatch).toBe(0);
  });

  it('the pursuit\u2019s hold on its line: visible holding members are not flagged; a member phased out from the hold is, tick for tick', () => {
    const ROAD = { id: 'road', points: [at(0, 0, -58), at(0, 0, 58)], width: 4, surface: 'earth' as const, main: true };
    const road = at(0, 0, -30);
    const sp: EnemySpawn[] = [[101, -6, -26], [102, 6, -26], [103, 0, -21]].map(([id, x, z]) =>
      spawn(id, at(x, 0, z), Math.PI, 'phantom', { groupId: 1, ambush: { at: road, radius: 5, pursue: true, pursuePath: 'road' } as B }));
    const lvl: Level = { ...flatLevel([solid(box3(8.4, 0, -26.6, 9.6, 12, -25.4))]), paths: [ROAD] };
    const w = setup(sp, at(0, 0, -56), { ...lvl, spawns: { ...lvl.spawns, enemies: sp } }, 0) as B;
    w.run(0.3);
    const put = (x: number, z: number, y = 0) => { Object.assign(w.player.pos, { x, y, z }); w.player.health.hp = w.player.health.max; };
    for (let i = 0; i < 60; i++) { put(0, -32); w.step(); } // (springs the trigger)
    const tr = tracker(w);
    let visibleHolding = 0, visibleHoldingFlagged = 0;
    for (let i = 0; i < 8 * 60; i++) {
      put(9, -26, 12); // (on the 12 m pillar 9 m off the road)
      w.step();
      tr.step();
      for (const q of w.phantoms as B[]) if (!q.dead && q.pursueHold && q.seq === 'none') { visibleHolding++; if (q.view().untargetable === true) visibleHoldingFlagged++; }
    }
    console.log(`[untargetable] pursuit hold: visible holding member-ticks ${visibleHolding} (flagged ${visibleHoldingFlagged}), phase-outs ${tr.opened}, flagged ${tr.flagged}, flag ≠ phase-out ${tr.mismatch}`);
    expect(visibleHolding).toBeGreaterThan(0);
    expect(visibleHoldingFlagged).toBe(0);
    expect(tr.mismatch).toBe(0);
  });

  it('a death while phased out: the flag does not outlive the actor (its dead view is never flagged)', () => {
    const w = onTop(4);
    const tr = tracker(w);
    let victim: B = null, deadTicks = 0, deadFlagged = 0;
    for (let i = 0; i < 12 * 60; i++) {
      w.step();
      holdAt(w, { x: 0, y: 4.01, z: 0.7 });
      tr.step();
      if (!victim) {
        const q = (w.phantoms as B[]).find((x) => !x.dead && tr.open.has(x.id) && x.seq === 'gone');
        if (q) { victim = q; q.die(w.ctx(), false); }
      } else { deadTicks++; if (victim.view().untargetable === true) deadFlagged++; }
    }
    console.log(`[untargetable] death while phased out: victim #${victim?.id} dead ticks ${deadTicks}, flagged ${deadFlagged}, flag ≠ phase-out ${tr.mismatch}`);
    expect(victim).not.toBeNull();
    expect(deadTicks).toBeGreaterThan(0);
    expect(deadFlagged).toBe(0);
    expect(tr.mismatch).toBe(0);
  });

  it('a reset (his death) while members are phased out: none stays flagged after the tick it aborts home', () => {
    const w = onTop(4);
    const tr = tracker(w);
    let flaggedAtDeath = 0;
    for (let i = 0; i < 8 * 60; i++) {
      w.step();
      holdAt(w, { x: 0, y: 4.01, z: 0.7 });
      tr.step();
    }
    flaggedAtDeath = (w.phantoms as B[]).filter((q) => q.view().untargetable === true).length;
    w.player.health.hp = 0; // (his death: the reset)
    let flaggedAfter = 0;
    for (let i = 0; i < 3 * 60; i++) {
      w.step();
      if (i >= 1) flaggedAfter += (w.phantoms as B[]).filter((q) => q.view().untargetable === true).length;
    }
    console.log(`[untargetable] reset: flagged at his death ${flaggedAtDeath}, flagged member-ticks after ${flaggedAfter}, flag ≠ phase-out before ${tr.mismatch}`);
    expect(flaggedAtDeath).toBeGreaterThan(0);
    expect(flaggedAfter).toBe(0);
    expect(tr.mismatch).toBe(0);
  });
});
