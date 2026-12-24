// Continuing an old save onto the summer edition (Sol's review on rn/summer-switch-on):
//  - a run saved at the retired Hamlet shrine (id 8) resumes at the Bandit King's exit (id 91), before gate 23, with gate 23 closed;
//  - a run saved at a later shrine (Spur shrine, id 10) keeps its shrine (10) and its position past the village.
import { describe, expect, it } from 'vitest';
import { BarredGates } from '../core/barredGates';
import type { Level } from '../core/contract';
import { PhysicsWorld } from '../core/physics';
import { Sim } from '../core/sim';
import { buildJourney } from '../world';
import { MAP_EDITIONS, carryOver, currentEdition, unseenEditions } from './mapEdition';
import { components } from './registry';
import { resolveResumePose, resumePoint } from './resume';
import { applySaveToLevel, type RunSave } from './runSave';

const T = { timeout: 300_000 };
const BUILT: Level = buildJourney(1);
const PH = new PhysicsWorld(BUILT);
const boss1 = [{ fortId: 1, boss: 'banditKing' }] as RunSave['beaten'];

const makeSave = (shrine: number, shrines: number[]): RunSave => ({
  v: 1,
  level: 'journey',
  seed: 1,
  edition: currentEdition(MAP_EDITIONS) - 1,
  shrine,
  shrines,
  pose: null,
  time: 300,
  kills: 15,
  deaths: 1,
  bosses: 1,
  beaten: boss1,
  rung: [],
  abilities: ['berserk'],
  killed: [2010],
  counted: [2010],
  spent: [],
  savedAt: 0,
}) as RunSave;

describe('continuing an edition 6 save onto the summer edition', () => {
  it('last shrine 8 (retired Hamlet shrine): resumes at 91 (Bandit King exit), gate 23 closed, enemy 2010 respawns without double kill credit', T, () => {
    const L = structuredClone(BUILT);
    const s0 = makeSave(8, [1, 31, 8]);
    const s = carryOver(s0, unseenEditions(s0, MAP_EDITIONS), L, { standable: () => true, pastBoss: () => false });
    expect(s.edition).toBe(currentEdition(MAP_EDITIONS));
    expect(s.shrine).toBe(91);
    expect(s.killed).not.toContain(2010);
    expect(s.counted).toContain(2010);
    const pt = resumePoint(L, s.shrine, { pos: { ...L.spawns.player }, yaw: 0 });
    expect(L.checkpoints.find((c) => c.id === 91)!.pos).toEqual(pt.pos);
    const pose = resolveResumePose(PH, pt, s.pose, L.spawns.player);
    expect(Math.hypot(pose.pos.x - pt.pos.x, pose.pos.z - pt.pos.z)).toBeLessThan(2);
    applySaveToLevel(L, s);
    const sim = new Sim(L, { activation: true });
    const barred = new BarredGates(sim, { opened: s.opened ?? [], warn: () => {}, error: () => {} });
    components.createPlayer(sim, L);
    components.spawnEnemies(sim, L);
    barred.restore();
    expect(barred.openedIds()).not.toContain(23);
    expect(sim.actors.some((a) => a.id === 2010 && a.hp() > 0)).toBe(true);
  });

  it('last shrine 10 (Spur shrine, past the village): keeps shrine 10 and resumes there', T, () => {
    const L = structuredClone(BUILT);
    const s0 = makeSave(10, [1, 31, 8, 10]);
    const s = carryOver(s0, unseenEditions(s0, MAP_EDITIONS), L, { standable: () => true, pastBoss: () => false });
    expect(s.edition).toBe(currentEdition(MAP_EDITIONS));
    expect(s.shrine).toBe(10);
    const pt = resumePoint(L, 10, { pos: { ...L.spawns.player }, yaw: 0 });
    expect(L.checkpoints.find((c) => c.id === 10)!.pos).toEqual(pt.pos);
    const pose = resolveResumePose(PH, pt, s.pose, L.spawns.player);
    expect(Math.hypot(pose.pos.x - pt.pos.x, pose.pos.z - pt.pos.z)).toBeLessThan(2);
  });
});
