import type { Actor, EnemySpawn, GameEvents, InputState, Level, SimContext } from '../../../core/contract';
import { FIXED_DT as DT } from '../../../core/contract';
import { GateController } from '../../../core/gates';
import { emptyInput, scriptedInput } from '../../../core/input';
import { box3, type Vec3 } from '../../../core/math';
import { Sim } from '../../../core/sim';
import { terrainFromFn } from '../../../core/terrain';
import { createShogun, createShogunMaster, type Shogun, type ShogunMaster } from '..';
import { at, masterSpawn, templeHall } from '../master/testkit';
import { makeCourtyardLevel } from '../testing';
import { createCombatKit } from '../../combat';
import { createHeavy, type HeavyActor } from '../../heavy';
import { createPhantom, type PhantomActor } from '../../phantom';
import { createPlayer, type Player } from '../../player';
import { createHollowRonin, type HollowRonin } from '../../ronin';
import { graveyard, roninSpawns } from '../../ronin/testkit';
import { deliverHit, makeHit } from '../../shared/damage';

export { at, DT, emptyInput, scriptedInput };
export type Kind = 'master' | 'ronin' | 'legacy';
export type Body = ShogunMaster | HollowRonin | Shogun | HeavyActor | PhantomActor;
export type Boss = ShogunMaster | HollowRonin | Shogun;
export type Entry<K extends keyof GameEvents = keyof GameEvents> = { type: K; p: GameEvents[K]; frame: number };
export const start = at(0, 0, -6);
export const far = at(0, 0, -150);
export function rig(kind: Kind, where: Vec3 = start, add = true, activation = false) {
  const level: Level = kind === 'master' ? templeHall() : kind === 'ronin' ? graveyard() : makeCourtyardLevel();
  level.bounds = box3(-180,-15,-180,180,35,180);
  level.terrain = terrainFromFn(-180,-180,2,181,181,() => 0);
  const spawns = kind === 'master' ? [masterSpawn()] : kind === 'ronin' ? roninSpawns(2) : level.spawns.enemies.slice();
  if (kind === 'ronin') {
    // Open the south entrance in the stone wall so the gate is the only thing that seals it.
    level.solids = level.solids.filter(s => s.box.max.z !== -16 || s.box.min.z !== -17);
    level.forts = [{ id: 3, name: 'Reviewer court', bounds: box3(-17,0,-17,17,8,17), courtyard: box3(-16,0,-16,16,7,16), entrances: [], bossSpawnId: spawns[0].id, gate: box3(-3,0,-17,3,4,-16) }];
    for (const s of spawns) s.fortId = 3;
  } else if (kind === 'legacy') level.forts[0].gate = box3(-3,0,-16.5,3,4,-15);
  if (kind === 'master') spawns.push({ id: 981, kind: 'ninja', class: 'heavy', pos: at(-7,0,5), yaw: Math.PI, groupId: spawns[0].groupId, fortId: 7 });
  const sim = new Sim(level, { activation });
  const gate = new GateController(sim);
  const kit = createCombatKit();
  const deps = { shuriken: kit.shuriken };
  const player = createPlayer({ spawn: where, yaw: 0, combat: kit.combat, autoRespawn: false }) as Player;
  sim.add(player);
  const make = (s: EnemySpawn) => (s.kind === 'shogun' ? (kind === 'master' ? createShogunMaster : kind === 'ronin' ? createHollowRonin : createShogun) : s.class === 'heavy' ? createHeavy : createPhantom)({ ...s, pos: { ...s.pos } }, level, deps) as Body;
  const fresh = () => spawns.map(make);
  let group = fresh();
  if (add) group.forEach(a => sim.add(a));
  let frame = 0;
  const log: Entry[] = [];
  sim.events.onAny((type, p) => log.push({ type, p: structuredClone(p), frame }));
  const ctx = () => sim.context(emptyInput(), DT);
  const step = (input = emptyInput()) => { sim.step(input, DT); gate.step(); frame++; };
  const run = (n: number, input?: (i: number) => InputState) => { for (let i=0;i<n;i++) step(input?.(i)); };
  const until = (cond: () => boolean,n=600) => { for(let i=0;i<n && !cond();i++) step(); return cond(); };
  const remove = (actors: readonly Actor[]) => { sim.actors = sim.actors.filter(a => !actors.includes(a)); };
  const addFresh = () => { group = fresh(); group.forEach(a=>sim.add(a)); return group; };
  const teleport = (p: Vec3, yaw=0) => player.teleport(p, ctx(), yaw);
  const damage = (who: Actor, n: number, kind: GameEvents['hit']['kind']='swipe') => deliverHit(ctx(),who,makeHit(player,who,{kind,damage:n,poiseDamage:0,knockback:0}));
  const killPlayer = () => {
    // Clear only test-arranged mercy so we can place the real lethal hit on the exact requested frame.
    (player as unknown as { health: { invuln: number } }).health.invuln = 0;
    return deliverHit(ctx(),player,{attackerId: 9090,kind:'hazard',damage:999,knockback:at(0,0,0),pos:{...player.pos},heavy:false});
  };
  const events = <K extends keyof GameEvents>(type: K) => log.filter(e=>e.type===type) as Entry<K>[];
  return { sim, gate, level, spawns, kit, deps, player, get group(){ return group; }, get boss(){ return group[0] as Boss; }, get frame(){ return frame; }, fort: level.forts[0].id, fresh, make, addFresh, log, ctx, step, run, until, teleport, remove, damage, killPlayer, events };
}
export type Rig = ReturnType<typeof rig>;
export function markRetired(a: Body, ctx: SimContext) { (a as Actor).retire?.(ctx); }
export const debugOf=(a: Body) => 'debugInfo' in a ? a.debugInfo() : a.debug();
export function snapshot(w: Rig) {
  return { gate: w.gate.isClosed(w.fort), player: w.player.view(), actors: w.group.map(a=>({ view:a.view(), debug:debugOf(a), hp:a.hp() })), projectiles:w.sim.projectiles.map(p=>p.view()) };
}
