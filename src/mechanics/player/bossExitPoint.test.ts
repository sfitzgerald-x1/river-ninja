// A MINI-BOSS's EXIT (`Checkpoint.bossExit`) IS NO CHECKPOINT TO THE PLAYER: only that boss's fall reaches it, never his feet. The Empress's
// lies on her own court: taken for a plain one, it would become his hazard-return anchor in the middle of her fight. Each row has a
// TWIN, the same checkpoint without `bossExit`, which does take over: so the row really tests the line in `checkpoints()`.
import { describe, expect, it } from 'vitest';
import type { Checkpoint, Level } from '../../core/contract';
import { flatLevel } from './kickkit';
import { rig } from './testkit';

const at = (x: number, z = 0) => ({ x, y: 0, z });
const lvl = (cps: Checkpoint[]) => (l: Level) => { flatLevel([])(l); l.checkpoints = cps; };
const ids = (r: ReturnType<typeof rig>) => r.events('checkpoint').map((e) => (e as { id: number }).id);
const anchors = (r: ReturnType<typeof rig>) => {
  const m = r.p.body as unknown as { checkpoint?: { x: number; y: number; z: number } };
  return { respawn: { ...r.p.respawnPoint }, motor: m.checkpoint ? { ...m.checkpoint } : m.checkpoint };
};
const exit: Checkpoint = { id: 92, pos: at(0), bossExit: 2, name: "The Dragon Empress's fall", yaw: 0 };
const { bossExit: _exit, ...twin } = exit;

describe("a mini-boss's exit is not reached by coming near", () => {
  const stand = (cp: Checkpoint) => {
    const r = rig(at(-20), { settle: 0, level: lvl([cp]) });
    const before = anchors(r);
    r.p.teleport(at(0), r.sim.context({} as never, 1 / 60));
    r.run(300, {});
    return { r, before };
  };
  it('he stands on it for 5 s: his respawn point and return anchor stay, no event; its twin takes over, one event', () => {
    const a = stand(exit);
    expect(ids(a.r)).toEqual([]);
    expect(anchors(a.r)).toEqual(a.before);
    const b = stand(twin);
    expect(ids(b.r)).toEqual([92]);
    expect(anchors(b.r)).toEqual({ respawn: at(0), motor: at(0) });
  });
  const pass = (cp: Checkpoint) => {
    const r = rig(at(-6), { settle: 0, yaw: Math.PI / 2, level: lvl([cp]) });
    const before = anchors(r);
    r.run(150, { yaw: Math.PI / 2, down: ['forward'] });
    return { r, before };
  };
  it('he runs past it: the same; its twin takes over, one event', () => {
    const a = pass(exit);
    expect(a.r.p.pos.x, 'he really went past').toBeGreaterThan(4);
    expect(ids(a.r)).toEqual([]);
    expect(anchors(a.r)).toEqual(a.before);
    const b = pass(twin);
    expect(ids(b.r)).toEqual([92]);
    expect(anchors(b.r).respawn).toEqual(at(0));
  });
});
