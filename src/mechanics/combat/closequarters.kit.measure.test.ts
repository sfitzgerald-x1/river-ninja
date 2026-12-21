// CLOSE QUARTERS — THE PLAYER's KIT IN A BOX (the Mechanics Lead's fixture study, part 1): what of his kit still works
// against walls. Real Player and kit; training dummies as targets; the arena's flat range with walls added. Each probe
// is measured against the same probe in the open. Reported, not gated (MEASURE=1); the smoke test runs by default.
import { describe, expect, it } from 'vitest';
import type { Action, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3 } from '../../core/math';
import { createPlayer } from '../player';
import type { PlayerOptions } from '../shared/player';
import { chestOf } from '../shared/targeting';
import { ABILITY, MOVE } from '../shared/tuning';
import { AT, dummy, makeArena, stepAt } from './testing';

const ENV = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const real = (o: PlayerOptions) => createPlayer(o);
type Arena = ReturnType<typeof makeArena>;
let sid = 60_000;
const wall = (x0: number, z0: number, x1: number, z1: number, h = 6) => (l: Level) => l.solids.push({ id: sid++, box: box3(x0, 0, z0, x1, h, z1), material: 'stone' });
const both = (...fs: ((l: Level) => void)[]) => (l: Level) => fs.forEach((f) => f(l));
const arena = (dummies: Parameters<typeof makeArena>[3] = [], level?: (l: Level) => void) => {
  const w = makeArena(real, AT(-20, 0), 0, dummies, level);
  w.settle();
  for (const id of ['berserk', 'fire', 'phase'] as const) w.kit.combat.grantAbility!(id);
  w.clear();
  return w;
};
/** The camera behind him looking +z (yaw 0) — the arena's default view. */
const look = (w: Arena, down: string[] = [], pressed: string[] = []) => {
  const i = w.input(down as Action[], pressed as Action[]);
  const c = chestOf(w.p);
  i.cameraPos = { x: c.x, y: c.y + 0.4, z: c.z - 3 };
  i.aimDir = { x: 0, y: 0, z: 1 };
  i.cameraYaw = 0;
  return i;
};
const hits = (w: Arena, id: number) => w.events('hit').filter((e) => e.targetId === id && (e.damage as number) > 0);

/** A roll pressed with the stick `dir` (from standing): its travel and how many ticks of it were invulnerable. */
function roll(w: Arena, dir: string) {
  const p0 = { ...w.p.pos };
  w.step(look(w, [dir], ['dodge']));
  let inv = 0;
  let n = 1;
  for (; n < stepAt(MOVE.dodgeTime) + 4; n++) {
    if ((w.m as unknown as { dodgeInvulnerable: boolean }).dodgeInvulnerable) inv++;
    w.step(look(w, [dir]));
  }
  return { travel: Math.hypot(w.p.pos.x - p0.x, w.p.pos.z - p0.z), invTicks: inv };
}

describe('close quarters: the kit in a box', () => {
  it('smoke: a roll in the open travels about 3.8 m', () => {
    const r = roll(arena(), 'right');
    expect(r.travel).toBeGreaterThan(3);
  });

  it.runIf(ENV.MEASURE === '1')('the kit against walls (reported)', { timeout: 600_000 }, () => {
    const out: string[] = [];
    // ROLL: sideways in the open; sideways into a wall 1.0 m away (a 3 m corridor's half-width minus his body); along
    // a 3 m corridor
    {
      const open = roll(arena(), 'right');
      const into = roll(arena([], wall(-22, -30, -21.5, 30)), 'right'); // ('right' at camera yaw 0 is −x: the wall 1.5 m on that side)
      const along = roll(arena([], both(wall(-21.8, -30, -21.5, 30), wall(-18.5, -30, -18.2, 30))), 'forward');
      out.push(`ROLL open ${open.travel.toFixed(2)} m, i-frame ticks ${open.invTicks} | into a wall 1.5 m to the side: ${into.travel.toFixed(2)} m, i-frame ticks ${into.invTicks} | along a 3 m corridor: ${along.travel.toFixed(2)} m, i-frame ticks ${along.invTicks}`);
    }
    // SWIPE: a dummy 1.6 m ahead; with a 0.3 m wall between at 0.8 m; with walls 1.0 m to both sides (a 2 m slot)
    {
      const one = (level?: (l: Level) => void) => {
        const w = arena([dummy(50, AT(-20, 1.6), { hp: 999, awareness: 'alert' })], level);
        w.step(look(w, [], ['attack']));
        w.step(look(w), 30);
        return hits(w, 50).length;
      };
      out.push(`SWIPE at 1.6 m: open ${one()} hit | a wall between ${one(wall(-21, 0.8, -19, 1.1))} hit | in a 2 m slot ${one(both(wall(-21.3, -5, -21, 5), wall(-19, -5, -18.7, 5)))} hit`);
    }
    // CHARGE (circular spin, 1 s held): dummies 2.5 m away on four sides; then a wall between him and the east one
    {
      const one = (level?: (l: Level) => void) => {
        const w = arena(
          [dummy(50, AT(-20, 2.5), { hp: 999, awareness: 'alert' }), dummy(51, AT(-17.5, 0), { hp: 999, awareness: 'alert' }), dummy(52, AT(-20, -2.5), { hp: 999, awareness: 'alert' }), dummy(53, AT(-22.5, 0), { hp: 999, awareness: 'alert' })],
          level,
        );
        w.step(look(w, ['attack'], ['attack']));
        w.step(look(w, ['attack']), stepAt(1.0));
        w.step(w.input([], [], ['attack' as Action]));
        w.step(look(w), 40);
        return [50, 51, 52, 53].map((id) => (hits(w, id).length ? 1 : 0)).join('');
      };
      out.push(`CHARGE 1 s, dummies N/E/S/W at 2.5 m (1 = hit): open ${one()} | a wall at 1.2 m east between him and E: ${one(wall(-18.8, -3, -18.5, 3))} | in a 3 m corridor (walls at 1.5 m E/W — E/W dummies beyond them): ${one(both(wall(-21.8, -30, -21.5, 30), wall(-18.5, -30, -18.2, 30)))}`);
    }
    // SHURIKEN down a 3 m corridor with a LOCK: a dummy 12 m along it; one round a corner (an L: the corridor turns east at
    // z 8, the dummy 4 m round it)
    {
      const throwAt = (target: { x: number; z: number }, level?: (l: Level) => void) => {
        const w = arena([dummy(50, AT(target.x, target.z), { hp: 999, awareness: 'alert' })], level);
        w.step(look(w), 2);
        w.step(look(w, [], ['lock']));
        const locked = (w.kit.combat as unknown as { lock: { target: { id: number } | null } }).lock.target?.id === 50;
        w.step(look(w, [], ['throw']));
        w.step(look(w), 90);
        return `${locked ? 'locked' : 'no lock'}, ${hits(w, 50).length ? 'hit' : 'missed'}`;
      };
      const C = both(wall(-21.8, -30, -21.5, 30), wall(-18.5, -30, -18.2, 30));
      const L = both(wall(-21.8, -5, -21.5, 11.5), wall(-18.5, -5, -18.2, 8), wall(-21.5, 11.2, -10, 11.5), wall(-18.2, 8, -10, 8.3));
      out.push(`SHURIKEN 12 m down a 3 m corridor: ${throwAt({ x: -20, z: 12 })} (open) / ${throwAt({ x: -20, z: 12 }, C)} | round an L corner (4 m east of the turn): ${throwAt({ x: -15, z: 9.8 }, L)}`);
    }
    // FIRE (a level-1 tap) at a dummy 3 m ahead: its push in the open; with a wall 0.8 m behind it (pinned?) — its travel
    // and how long it stays down
    {
      const one = (level?: (l: Level) => void) => {
        const w = arena([dummy(50, AT(-20, 3), { hp: 999, awareness: 'alert' })], level);
        const d = w.ds[0];
        const z0 = d.pos.z;
        w.step(look(w), 2);
        w.step(look(w, [], ['ability2']));
        w.step(look(w), 120);
        return `pushed ${(d.pos.z - z0).toFixed(2)} m, hits ${hits(w, 50).length}`;
      };
      out.push(`FIRE level 1 at 3 m: open ${one()} | a wall 0.8 m behind it ${one(wall(-22, 3.8, -18, 4.1))}`);
    }
    // BERSERK: no spatial rule (5 s invincible, attack rate × 2) — the same in any space
    out.push(`BERSERK: ${ABILITY.berserk.duration} s invincible, attacks × 2 — no geometry in its rule`);
    console.log('CQKIT\n' + out.join('\n'));
    void FIXED_DT;
    void emptyInput;
  });
});
