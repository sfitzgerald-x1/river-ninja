// WHERE HE COMES BACK once a mini-boss has fallen (the user: "each mini-boss's fall is a save"; `Checkpoint.bossExit`, the game shell's
// contract): one resume point per beaten boss, measured on the built level (shrine-table.md) and accepted by the captain and the lead,
// 2026-12-22. An exit gives no shelter, so nobody who can still be alive then has a clear line to it within 24 m (36 m for one who
// sees farther than 16 m).
//  - THE KING's lies on HIS side of the opened seal, 4 m to the side of the doorway's line, the open gate in sight and the wall between him and
//    the five behind it (past the seal they stand 2 m from the first free spot);
//  - THE EMPRESS's lies on her own court;
//  - THE RONIN's lies past his seal, where the snow road is level again.
//  The first two rest on ONE RULE of the game: at every comeback, death or reload, everyone tied to a beaten fort is gone (without it her two
//  heavies would stand 7 and 14 m from him). src/game/bossCourt.test.ts fails if it is ever dropped.
// THE IDS are fixed and never used again; no other checkpoint's id moves (saves name them). So this runs AFTER every job that gives a
// checkpoint the next free number: it is registered LAST (leg4.ts). All three stand south of the stretch's first cut: the same places with
// and without the longer valley, so the stretch's record names none of them.
import type { Checkpoint, Level } from '../../core/contract';
import { PhysicsWorld } from '../../core/physics';
import { chainOfLevel } from '../ascent/closure';
import type { PostStretchJob } from '../ascent/journey';
import { FEET_LIFT } from '../metrics';
import { chainArc, chainOf } from '../shrines';

export const BOSS_EXITS_ON = { on: true };
export const BOSS_EXITS = [
  { id: 91, fort: 1, name: "The Bandit King's fall", at: [-42, -114.5], floor: 6, yaw: 0.29 },
  { id: 92, fort: 2, name: "The Dragon Empress's fall", at: [-11, 246], floor: 30, yaw: 0.73 },
  { id: 93, fort: 3, name: "The Hollow Ronin's fall", at: [21.1, 562.4], floor: 68, yaw: -1.18 },
] as const;
const BY = "the bosses' exits";

export const bossExitsAfterStretch: PostStretchJob = (level) => {
  if (!BOSS_EXITS_ON.on) return;
  const ph = new PhysicsWorld(level);
  const line = chainOf(chainOfLevel(level));
  const arc = (p: { x: number; z: number }) => chainArc(line, p.x, p.z).s;
  for (const e of BOSS_EXITS) {
    // (an arena not built stands as a closed shell: nobody falls there)
    const f = level.forts.find((q) => q.id === e.fort);
    if (!f || !level.spawns.enemies.some((q) => q.id === f.bossSpawnId)) continue;
    if (level.checkpoints.some((c) => c.id === e.id)) throw new Error(`${BY}: id ${e.id} is taken`);
    const [x, z] = e.at;
    const pos = { x, y: Math.round((ph.groundHeight(x, z, e.floor + 1.5).y + FEET_LIFT) * 1000) / 1000, z };
    const c: Checkpoint = { id: e.id, bossExit: e.fort, name: e.name, pos, yaw: e.yaw };
    // (where it comes on the route: before the first one that lies further along the walked line)
    const s = arc(pos);
    const i = level.checkpoints.findIndex((q) => arc(q.pos) > s);
    level.checkpoints.splice(i < 0 ? level.checkpoints.length : i, 0, c);
  }
};
export const exitsOf = (level: Pick<Level, 'checkpoints'>): Checkpoint[] => level.checkpoints.filter((c) => c.bossExit !== undefined);
