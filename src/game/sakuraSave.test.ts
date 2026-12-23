// A RUN SAVED BEFORE THE SAKURA MAZE, on the map with the maze (review of e0403db7): the Fort shrine stands behind the toll gate now, so his old
// place must never put him there with every keeper unfought, nor leave the gate open for him. Its number is new (`SAKURA_MAZE.shrineIds`), and the
// old one leads to the Sakura shrine, before the maze. Loaded as the page loads it (main.ts): `carryOver`, `applySaveToLevel`, `resumeAt`.
import { describe, expect, it } from 'vitest';
import type { Level } from '../core/contract';
import { BarredGates } from '../core/barredGates';
import { PhysicsWorld } from '../core/physics';
import { Sim } from '../core/sim';
import { buildJourney } from '../world/ascent/journey';
import { SAKURA_MAZE as S, SAKURA_MAZE_ON } from '../world/journey/sakuraMaze';
import { SAKURA_GROUND_ON } from '../world/sakuraGround';
import { carryOver, MAP_EDITIONS, type MapEdition } from './mapEdition';
import { components } from './registry';
import { resumeAt, resumePoint, resumePointsOf, routeFacts } from './resume';
import { applySaveToLevel, levelShape, type RunSave } from './runSave';
import { retiredShrineProblems } from './shrineBarriers';

const build = (maze: boolean): Level => {
  const was = [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on];
  SAKURA_MAZE_ON.on = SAKURA_GROUND_ON.on = maze;
  try { return buildJourney(1); } finally { [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on] = was; }
};
const KEEPERS = [S.heavy.id, S.camps.lieutenant.ids[0], S.camps.berserker.ids[0]];
/** the maze's entry in the map's editions, as it goes in with the switches */
const MAZE: MapEdition = { edition: MAP_EDITIONS.length + 1, news: 'the maze', changed: { groups: [340, 341, 342, 343], ids: [[S.heavy.id, S.heavy.id]] } };

describe('a run saved before the sakura maze', () => {
  const old = build(false), { was, fort, to } = S.shrineIds;
  const save = (o: Partial<RunSave> = {}): RunSave => {
    const { pos, yaw } = resumePoint(old, was, { pos: old.spawns.player, yaw: 0 });
    // (at the old Fort shrine, everybody up to it dead, the heavy too)
    return { v: 1, level: 'journey', seed: 1, shape: levelShape(old), shrine: was, shrines: [to, was], pose: { ...pos, yaw }, time: 300, kills: 9, deaths: 1, bosses: 0, beaten: [], rung: [], abilities: [],
      killed: old.spawns.enemies.filter((e) => e.pos.z < pos.z).map((e) => e.id), counted: [], spent: [], savedAt: 0, ...o };
  };
  /** the page's load; `card`: he was asked and went on ("Continue"), or the map has no new edition */
  const load = (s: RunSave, card: boolean) => {
    const level = build(true), route = routeFacts(level, new PhysicsWorld(level));
    const run = card ? carryOver(s, [MAZE], level, route) : s, at = resumeAt(level, run, route), { pos } = resumePoint(level, at, { pos: level.spawns.player, yaw: 0 });
    applySaveToLevel(level, run);
    // (as main.ts does it: everyone alive is in, then `restore()`, which alone opens a gate held by keepers)
    const sim = new Sim(level), gates = new BarredGates(sim, { opened: run.opened ?? [], warn: () => undefined, error: () => undefined });
    components.spawnSome(sim, level, level.spawns.enemies.filter((e) => KEEPERS.includes(e.id)));
    gates.restore();
    return { level, at, pos, open: gates.openedIds(), living: KEEPERS.filter((id) => level.spawns.enemies.some((e) => e.id === id)) };
  };

  it('the two shrines: the old map’s Fort shrine has the number that leads back now, the new one its own', () => {
    const level = build(true), points = resumePointsOf(level);
    expect(resumePointsOf(old).find((c) => c.name === 'Fort shrine')?.id).toBe(was);
    expect(resumePointsOf(old).some((c) => c.id === fort), 'the new number was free').toBe(false);
    expect(points.filter((c) => c.name === 'Fort shrine').map((c) => c.id)).toEqual([fort]);
    expect(points.find((c) => c.id === to)?.name).toBe('Sakura shrine');
    expect(points.find((c) => c.id === to)!.pos.z, 'before the maze').toBeLessThan(S.from);
    expect(retiredShrineProblems(level, resumePointsOf(old).map(({ id, pos }) => ({ id, pos })))).toEqual([]);
  }, 300_000);

  it.each([['asked, he goes on', true], ['without a card', false]] as const)('saved at the old Fort shrine, the King alive (%s): he starts before the maze and the gate is shut', (_, card) => {
    const r = load(save(), card);
    console.log(`OLD SAVE ${card ? 'carried over' : 'without a card'}: at ${r.at}, (${r.pos.x.toFixed(1)}, ${r.pos.z.toFixed(1)}), open gates ${r.open.join(', ') || 'none'}, living keepers ${r.living.join(', ')}`);
    expect(r.at).toBe(to);
    expect(r.open).not.toContain(S.gateId);
    // (the heavy he killed stands again only where the edition says so; without it the two others still hold the gate)
    expect(r.living).toEqual(card ? KEEPERS : KEEPERS.slice(1));
  }, 300_000);

  it('saved there after the King’s fall: past the King, not before the maze', () => {
    const r = load(save({ beaten: [{ fortId: 1, boss: 'banditKing' }], bosses: 1 }), true), exit = resumePointsOf(r.level).find((c) => c.bossExit === 1);
    console.log(`OLD SAVE, the King beaten: at ${r.at}`);
    expect(exit).toBeDefined();
    expect(r.at).toBe(exit!.id);
  }, 300_000);

  // (he beat the King, came to the exit, walked back and saved at the old Fort shrine: the exit is among the reached, and so it used to be passed over: Sol)
  it.each([['asked, he goes on', true], ['without a card', false]] as const)('saved there after the King’s fall, the exit reached before (%s): at the exit too', (_, card) => {
    const exit = resumePointsOf(build(true)).find((c) => c.bossExit === 1)!;
    const won = { beaten: [{ fortId: 1, boss: 'banditKing' }] as RunSave['beaten'], bosses: 1 };
    const r = load(save({ ...won, shrines: [to, was, exit.id] }), card);
    console.log(`OLD SAVE, the King beaten and his exit reached, ${card ? 'carried over' : 'without a card'}: at ${r.at}`);
    expect(r.at).toBe(exit.id);
    // CONTROL: the same list with the King alive leads before the maze
    expect(load(save({ shrines: [to, was, exit.id] }), card).at).toBe(to);
  }, 600_000);

  it('saved with one keeper alive: the gate stays shut, whoever it is and whatever the save says of it', () => {
    const shape = levelShape(build(true));
    for (const alive of KEEPERS) {
      const r = load({ ...save({ shrine: to, shrines: [to], opened: [S.gateId], pose: null, edition: MAZE.edition }), killed: KEEPERS.filter((id) => id !== alive), shape }, false);
      expect(r.living).toEqual([alive]);
      expect(r.open, `${alive} lives`).not.toContain(S.gateId);
    }
  }, 600_000);

  it('saved at the new Fort shrine: there again, the keepers dead and the gate open', () => {
    const level = build(true), r = load({ ...save({ shrine: fort, shrines: [to, fort], opened: [S.gateId], pose: null, edition: MAZE.edition }), killed: KEEPERS, shape: levelShape(level) }, false);
    expect(r.at).toBe(fort);
    expect(r.open).toContain(S.gateId);
    expect(r.living).toEqual([]);
  }, 300_000);
});
