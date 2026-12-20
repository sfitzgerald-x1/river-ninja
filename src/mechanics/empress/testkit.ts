// Test helpers for the Dragon Empress specs (imported by *.test.ts and the POC only — never by game code).
import type { GameEvents, InputState, Level, Action } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { GateController } from '../../core/gates';
import type { Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { createCombatKit } from '../combat';
import { createNinja } from '../enemies';
import { createHeavy } from '../heavy';
import { createPlayer, type Player } from '../player';
import { byClass, type EnemyActor } from '../shared/enemy';
import type { PlayerActor } from '../shared/player';
import { StubPlayer } from '../shared/testing/stubs';
import { empressCourt, type CourtOptions } from './court';
import { createDragonEmpress, EmpressActor } from './empress';

export interface Logged {
  type: keyof GameEvents;
  p: Record<string, unknown>;
  time: number;
}

export const ninjaFactory = byClass({ blade: createNinja, heavy: createHeavy });

/** The court with the real player (or a stub) at `playerAt`; the Empress (+ heavies) from the level's spawns. */
export function court(o: CourtOptions & { playerAt?: Vec3; playerYaw?: number; stub?: boolean; level?: Level; gates?: boolean | 'swing' } = {}) {
  const level = o.level ?? empressCourt(o);
  const sim = new Sim(level);
  // (a real level's arena: the game's gate controller — its gate and wards shut on engage, as in the game)
  // ('swing': the game's own gate path — the leaves swing shut behind him, as in src/game/main.ts)
  const gates = o.gates ? new GateController(sim, o.gates === 'swing' ? { swing: true } : {}) : null;
  const log: Logged[] = [];
  sim.events.onAny((type, p) => log.push({ type, p: p as Record<string, unknown>, time: sim.time }));
  const kit = createCombatKit();
  const at = o.playerAt ?? level.spawns.player;
  const player: PlayerActor = o.stub ? new StubPlayer({ spawn: at, yaw: o.playerYaw ?? 0, combat: kit.combat }) : createPlayer({ spawn: at, yaw: o.playerYaw ?? 0, combat: kit.combat });
  sim.add(player);
  const enemies: EnemyActor[] = level.spawns.enemies.map((s) => (s.kind === 'shogun' ? createDragonEmpress(s, level, { shuriken: kit.shuriken }) : ninjaFactory(s, level, { shuriken: kit.shuriken })));
  for (const e of enemies) sim.add(e);
  const empress = enemies.find((e): e is EmpressActor => e instanceof EmpressActor)!;
  const heavies = enemies.filter((e) => !(e instanceof EmpressActor));
  let cameraYaw = o.playerYaw ?? 0;
  /** Inputs carry their own camera yaw (`input()` uses the court's camera, set with setCamera; bots aim their own). */
  const step = (input: InputState = scriptedInput([], [], [], cameraYaw)) => {
    sim.step(input, FIXED_DT);
    gates?.step();
  };
  const DEFAULT = emptyInput();
  const run = (seconds: number, input: InputState | ((t: number) => InputState) = DEFAULT, each?: () => boolean | void) => {
    const n = Math.round(seconds / FIXED_DT);
    for (let i = 0; i < n; i++) {
      step(typeof input === 'function' ? input(sim.time) : input === DEFAULT ? scriptedInput([], [], [], cameraYaw) : input);
      if (each?.() === true) return;
    }
  };
  const ctx = () => sim.context(emptyInput(), FIXED_DT);
  const events = (type: keyof GameEvents, filter: (p: Record<string, unknown>) => boolean = () => true) => log.filter((e) => e.type === type && filter(e.p));
  const input = (down: Action[] = [], pressed: Action[] = [], released: Action[] = []) => scriptedInput(down, pressed, released, cameraYaw);
  const engage = () => empress.notice(ctx(), { ...player.pos }, 'hit');
  return { sim, level, log, kit, player, real: player as unknown as Player, empress, heavies, enemies, step, run, ctx, events, input, engage, setCamera: (y: number) => (cameraYaw = y) };
}
export type Court = ReturnType<typeof court>;
