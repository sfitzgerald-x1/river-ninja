// P-SHRINE: `Checkpoint.shrine` entries are resume points for the game shell, not checkpoints — the legacy loop never
// heals at them, never emits their id and never makes one a respawn / hazard-return pose; and a plain checkpoint's
// event fires on a CHANGE of the nearest one in range (two plain ones in range used to alternate every tick).
import { describe, expect, it } from 'vitest';
import type { Checkpoint, Level } from '../../core/contract';
import { flatLevel } from './kickkit';
import { rig } from './testkit';

const at = (x: number, z = 0) => ({ x, y: 0, z });
const lvl = (cps: Checkpoint[]) => (l: Level) => {
  flatLevel([])(l);
  l.checkpoints = cps;
};
const ids = (r: ReturnType<typeof rig>) => r.events('checkpoint').map((e) => (e as { id: number }).id);
/** Damage him to `hp` (and reset the regen clock: regen would heal a pip after PLAYER.regenDelay without a hit). */
const hurt = (r: ReturnType<typeof rig>, hp: number) => {
  const h = (r.p as unknown as { health: { hp: number; sinceHit: number } }).health;
  h.hp = hp;
  h.sinceHit = 0;
};

describe('P-SHRINE: shrines are out of the legacy checkpoint loop', () => {
  it('a plain checkpoint and a shrine 2.8 m apart, standing between them for 5 s: the plain id once, never the shrine', () => {
    const r = rig(at(1.4), { settle: 0, level: lvl([{ id: 8, pos: at(0) }, { id: 12, pos: at(2.8), shrine: true, name: 'Temple shrine' }]) });
    r.run(300, {});
    expect(ids(r)).toEqual([8]);
  });
  it('a damaged player standing at a shrine (no plain checkpoint in range) is not healed; the respawn / return anchors keep the spawn', () => {
    const spawn = at(-20);
    const r = rig(spawn, { settle: 0, level: lvl([{ id: 12, pos: at(0), shrine: true }]) });
    const anchor0 = { ...r.p.respawnPoint };
    const m = r.p.body as unknown as { checkpoint?: { x: number; y: number; z: number } };
    const motorAnchor0 = m.checkpoint ? { ...m.checkpoint } : m.checkpoint;
    r.p.teleport(at(0), r.sim.context({} as never, 1 / 60));
    hurt(r, 4);
    r.run(300, {});
    expect(r.p.hp()).toBe(4);
    expect(ids(r)).toEqual([]);
    expect(r.p.respawnPoint).toEqual(anchor0);
    expect(m.checkpoint).toEqual(motorAnchor0);
  });
  it('a damaged player at a PLAIN checkpoint is healed to full, as before (the legacy loop otherwise unchanged)', () => {
    const r = rig(at(0), { settle: 0, level: lvl([{ id: 8, pos: at(0) }]) });
    hurt(r, 2);
    r.run(2, {});
    expect(r.p.hp()).toBe(r.p.maxHp());
    expect(ids(r)).toEqual([8]);
  });
  it('two PLAIN checkpoints 2.8 m apart, standing between them (nearer the first) for 5 s: one event, the nearer id', () => {
    const r = rig(at(1.3), { settle: 0, level: lvl([{ id: 8, pos: at(0) }, { id: 9, pos: at(2.8) }]) });
    r.run(300, {});
    expect(ids(r)).toEqual([8]);
  });
  it('walking from one plain checkpoint to the next: each id once, in order', () => {
    const r = rig(at(-1), { settle: 0, yaw: Math.PI / 2, level: lvl([{ id: 8, pos: at(0) }, { id: 9, pos: at(2.8) }, { id: 10, pos: at(12) }, { id: 11, pos: at(13, 30), shrine: true }]) });
    r.run(150, { yaw: Math.PI / 2, down: ['forward'] });
    expect(ids(r)).toEqual([8, 9, 10]);
  });
});
