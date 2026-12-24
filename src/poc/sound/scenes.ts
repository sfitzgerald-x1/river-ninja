// The scenes of the sound page as data (where, who else, which keys on which step), and the stage they play on: one Sim that is put
// back in place before each. The page and the test run the same code. Nothing here knows a sound: the simulation emits its events
// and the engine hears them.
import type { Heard, SoundName } from '../../audio';
import { BarredGates } from '../../core/barredGates';
import type { AbilityId, Action, Actor, EnemySpawn, InputState, Level, NinjaClass, SimContext } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { GateController } from '../../core/gates';
import { emptyInput } from '../../core/input';
import { forwardFromYaw, norm3, sub3, yawOf, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { dropInFlightProjectiles, resumePlayer } from '../../game/resume';
import { forgetSquads } from '../../mechanics/enemies';
import { forgetWhites } from '../../mechanics/phantom';
import { isEnemyActor, type EnemyActor } from '../../mechanics/shared/enemy';
import { fireField } from '../../mechanics/shared/fire';
import { CHEST, PlaceFinder, RUN, WALK, type Place, type PlaceKey } from './places';

/** All numbers are simulation steps (60 a second). */
export interface Act {
  steps: number;
  /** the stick: x right, y forward, as seen along the scene's yaw */
  stick?: { from: number; to: number; x: number; y: number }[];
  keys?: { key: Action; at: number; hold: number }[];
}
/** Counted from the start of the scene. */
export interface Script extends Act {
  /** counted from the step on which the enemy announces his first blow, or a fort's gate stands shut; `steps` above is then only the
   *  longest the scene waits for it */
  then?: Act;
  /** walk up to the enemy whenever he is more than 2 m off; once he has fallen press no more, and end a second later */
  after?: true;
}
export interface Cast {
  id: number;
  class: NinjaClass;
  /** m straight ahead of the player, facing him */
  ahead: number;
  /** … or with his back to him */
  back?: true;
  /** the step on which he knows of the player (as by a blow); without it he has to find out */
  wakes?: number;
}
/** The boss of the place's fort, from his own post. */
export interface Boss {
  wakes: number;
  /** steps after his gate has shut */
  leaves: number;
}
export interface Scene {
  id: string;
  part: Part;
  name: string;
  sounds: SoundName[];
  place: PlaceKey;
  cast?: Cast;
  boss?: Boss;
  /** his for this scene only */
  power?: AbilityId;
  /** the drawn camera stands this far to the side (radians), where he would hide what is to be seen. The scene itself does not know. */
  aside?: number;
  /** falls for as long as the scene is on; without it, it is dry. Only heard, not drawn. */
  weather?: Heard['weather'];
  /** ends standing in a sound that lasts: the page and the test go on for 2 s */
  lasts?: true;
  script(p: Place): Script;
}

const s = (seconds: number): number => Math.round(seconds / FIXED_DT);
/** Straight on for the length of the place, 3 s at most, then half a second of standing. */
const straight = (speed: number) => (p: Place): Script => {
  const to = 10 + Math.min(s(3), Math.floor((p.length - 0.6) / speed / FIXED_DT));
  return { steps: to + s(0.5), stick: [{ from: 10, to, x: 0, y: 1 }] };
};

/** For as long as the place says, one key held or none, then half a second of standing. */
const timed = (key?: Action) => (p: Place): Script => {
  const hold = s(p.takes!);
  return { steps: 10 + hold + s(0.5), stick: [{ from: 10, to: 10 + hold, x: 0, y: 1 }], keys: key && [{ key, at: 10, hold }] };
};

/** Held a little longer than the second it takes to charge (COMBAT.chargeFull), then let go. */
const CHARGED: Script = { steps: 12 + 64 + s(1), keys: [{ key: 'attack', at: 12, hold: 64 }] };

/** Bent low, four seconds, then half a second of standing */
const SNEAKING = (): Script => ({ steps: 10 + s(4.5), stick: [{ from: 10, to: 10 + s(4), x: 0, y: 1 }], keys: [{ key: 'sneak', at: 2, hold: 10 + s(4.5) }] });

/** To the end of the place, and there he stands. */
const walk = (speed: number) => (p: Place): Script => {
  const to = 10 + Math.round(p.length / speed / FIXED_DT);
  return { steps: to + s(0.7), stick: [{ from: 10, to, x: 0, y: speed / RUN }] };
};

/** Where a scene stands on the page: under one of three headings, or below them, for the sounds still to be made. */
export type Part = 'game' | 'next';
export const PARTS: readonly { id: Part; title: string }[] = [
  { id: 'game', title: 'The sounds of the game' },
  { id: 'next', title: 'Next: the picture is ready, the sound is not' },
];

/** In the order of the page: a scene's number is its place in this list. */
export const SCENES: readonly Scene[] = [
  { id: 'stream', part: 'game', name: 'Towards a small stream', sounds: ['stream'], place: 'stream', lasts: true, script: walk(WALK) },
  { id: 'river', part: 'game', name: 'Towards a river', sounds: ['river'], place: 'river', lasts: true, script: walk(WALK) },
  { id: 'waterfall', part: 'game', name: 'Towards a waterfall', sounds: ['waterfall-far', 'waterfall-near'], place: 'waterfall', lasts: true, script: walk(RUN) },
  { id: 'campfire', part: 'game', name: 'Towards a camp fire', sounds: ['campfire'], place: 'campfire', aside: 0.6, lasts: true, script: walk(WALK) },
  { id: 'wind-bamboo', part: 'game', name: 'Wind in the bamboo', sounds: ['wind-bamboo'], place: 'bamboo', lasts: true, script: walk(WALK) },
  { id: 'wind-leaves', part: 'game', name: 'Wind in the leaves', sounds: ['wind-leaves'], place: 'leaves', lasts: true, script: walk(WALK) },
  { id: 'wind-snow', part: 'game', name: 'Wind on a snowy height', sounds: ['wind-snow'], place: 'height', lasts: true, script: walk(WALK) },
  { id: 'brush', part: 'game', name: 'Running through the brush', sounds: ['rustle'], place: 'brush', aside: 0.6, script: straight(RUN) },
  // (Space let go after 6 steps: a full jump comes down at 13.7 m/s, which is no soft landing)
  { id: 'jump', part: 'game', name: 'Jump and a soft landing', sounds: ['jump', 'land-soft'], place: 'level', script: (p) => ({ ...straight(RUN)(p), keys: [{ key: 'jump', at: 55, hold: 6 }] }) },
  { id: 'fall', part: 'game', name: 'A hard landing', sounds: ['land-hard'], place: 'drop', script: (p) => { const to = 20 + Math.ceil(p.length / RUN / FIXED_DT); return { steps: to + s(1), stick: [{ from: 20, to, x: 0, y: 1 }] }; } },
  { id: 'roll', part: 'game', name: 'A roll', sounds: ['roll'], place: 'level', script: () => ({ steps: 150, stick: [{ from: 10, to: 125, x: 0, y: 1 }], keys: [{ key: 'dodge', at: 30, hold: 3 }, { key: 'dodge', at: 80, hold: 3 }] }) },
  { id: 'star-wood', part: 'game', name: 'Shuriken into wood', sounds: ['shuriken-throw', 'shuriken-wood'], place: 'trunk', script: () => ({ steps: 130, keys: [{ key: 'throw', at: 25, hold: 3 }, { key: 'throw', at: 70, hold: 3 }] }) },
  { id: 'star-stone', part: 'game', name: 'Shuriken into stone', sounds: ['shuriken-stone'], place: 'wall', script: () => ({ steps: 130, keys: [{ key: 'throw', at: 25, hold: 3 }, { key: 'throw', at: 70, hold: 3 }] }) },

  { id: 'strike', part: 'game', name: 'The blade strikes', sounds: ['sword-swish', 'hit-body'], place: 'open', aside: 0.6, cast: { id: 9901, class: 'blade', ahead: 3, wakes: 2 },
    script: () => ({ steps: 240, after: true, keys: Array.from({ length: 11 }, (_, i) => ({ key: 'attack' as const, at: 16 + i * 20, hold: 2 })) }) },
  // The press itself is a light cut, and 5 m are out of its reach; the charged blow steps up to 2 m and reaches 3.8 m. The red has his back to him,
  // so that he does not come at him while he charges. The blow does not kill: the scene ends while he reels.
  { id: 'charged', part: 'game', name: 'The charged blow', sounds: ['sword-swish-heavy', 'hit-body-heavy'], place: 'open', aside: 0.6, cast: { id: 9905, class: 'blade', ahead: 5, back: true }, script: () => CHARGED },
  { id: 'swing', part: 'game', name: 'Sword through the air', sounds: ['sword-swish'], place: 'open', script: () => ({ steps: 140, keys: [20, 40, 61].map((at) => ({ key: 'attack' as const, at, hold: 2 })) }) },
  { id: 'charged-air', part: 'game', name: 'The charged stroke in the air', sounds: ['sword-swish-heavy'], place: 'open', script: () => CHARGED },
  { id: 'earth', part: 'game', name: 'Running on earth', sounds: ['step-earth'], place: 'earth', script: straight(RUN) },
  { id: 'wood', part: 'game', name: 'Running over wood', sounds: ['step-wood'], place: 'wood', script: straight(RUN) },
  { id: 'stone', part: 'game', name: 'Running on stone', sounds: ['step-stone'], place: 'stone', script: straight(RUN) },
  { id: 'snow', part: 'game', name: 'Running through snow', sounds: ['step-snow'], place: 'snow', script: straight(RUN) },
  { id: 'dense', part: 'game', name: 'Thick undergrowth', sounds: ['step-earth', 'rustle'], place: 'dense', script: timed() },
  { id: 'sneak', part: 'game', name: 'Sneaking', sounds: ['step-earth'], place: 'earth', script: SNEAKING },
  { id: 'water', part: 'game', name: 'Wading', sounds: ['step-water'], place: 'water', script: timed() },
  { id: 'skim', part: 'game', name: 'Running over water', sounds: ['step-skim'], place: 'skim', script: timed('sprint') },
  // An alert heavy turns every light cut from his front as long as he has begun nothing of his own, and for the 0.4 s after he takes notice he
  // begins nothing (heavy.ts, alertFlourish). He is told on step 8 and the cut is pressed on step 12; then the player steps out of reach.
  { id: 'steel', part: 'game', name: 'Steel on steel', sounds: ['blade-on-blade'], place: 'open', cast: { id: 9902, class: 'heavy', ahead: 2.2, wakes: 8 },
    script: () => ({ steps: 125, keys: [{ key: 'attack', at: 12, hold: 2 }], stick: [{ from: 46, to: 95, x: 0, y: -1 }] }) },


  { id: 'warn-red', part: 'next', name: 'A red ninja announces his blow', sounds: ['warn-light'], place: 'open', aside: 0.6, cast: { id: 9903, class: 'blade', ahead: 3, wakes: 20 },
    script: () => ({ steps: 300, then: { steps: 70, stick: [{ from: 4, to: 40, x: 0, y: -1 }] } }) },
  // (2.6 m: farther than 3 m he would thrust. Overhead or sideways is the toss of his own dice, which his id seeds: 9904 starts overhead)
  { id: 'warn-heavy', part: 'next', name: 'The heavy announces his blow', sounds: ['warn-heavy'], place: 'open', aside: 0.6, cast: { id: 9904, class: 'heavy', ahead: 2.6, wakes: 14 },
    script: () => ({ steps: 300, then: { steps: 110, stick: [{ from: 24, to: 40, x: 0, y: -1 }], keys: [{ key: 'dodge', at: 26, hold: 3 }] } }) },
  { id: 'bar-lift', part: 'next', name: 'The bar lifts', sounds: ['bar-lift'], place: 'bars', script: () => ({ steps: s(3.3) }) },
  // (the boss leaves a second after the gate has shut, before a first blow can reach the player)
  { id: 'gate', part: 'next', name: "The fort's gate", sounds: ['gate-swing', 'gate-shut', 'gate-open'], place: 'fort', boss: { wakes: 20, leaves: 60 }, script: () => ({ steps: 400, then: { steps: 60 + s(1.8) } }) },
  { id: 'berserk', part: 'next', name: 'Berserk', sounds: ['berserk-start', 'berserk-on'], place: 'open', power: 'berserk', lasts: true,
    script: () => ({ steps: 30 + s(4), keys: [{ key: 'ability1', at: 30, hold: 2 }, { key: 'attack', at: 80, hold: 2 }, { key: 'attack', at: 130, hold: 2 }] }) },
  { id: 'phase-step', part: 'next', name: 'Phase, a step', sounds: ['phase-out', 'phase-in'], place: 'level', power: 'phase',
    script: () => ({ steps: 170, stick: [{ from: 20, to: 40, x: 0, y: 1 }, { from: 90, to: 110, x: 0, y: 1 }], keys: [{ key: 'ability3', at: 30, hold: 2 }, { key: 'ability3', at: 100, hold: 2 }] }) },
  { id: 'phase-still', part: 'next', name: 'Phase, standing', sounds: ['phase-still', 'phase-on'], place: 'open', power: 'phase', lasts: true, script: () => ({ steps: 40 + s(4), keys: [{ key: 'ability3', at: 40, hold: 2 }] }) },
  { id: 'breath', part: 'next', name: "Dragon's Breath", sounds: ['breath-out', 'breath-burst'], place: 'blast', power: 'fire', script: () => ({ steps: 25 + s(1.8), keys: [{ key: 'ability2', at: 25, hold: 2 }] }) },
  // (1.75 s for the last level; no 'fire-zone': his fire leaves no burning ground, ABILITY.fire.burn is 0)
  { id: 'breath-held', part: 'next', name: "Dragon's Breath, held", sounds: ['breath-charge', 'breath-out', 'breath-burst'], place: 'blast', power: 'fire', script: () => ({ steps: 20 + s(1.9) + s(2.1), keys: [{ key: 'ability2', at: 20, hold: s(1.9) }] }) },
  // (he stands: his steps would only be in the way)
  { id: 'rain', part: 'next', name: 'Rain', sounds: ['rain'], place: 'open', weather: 'rain', lasts: true, script: () => ({ steps: s(3) }) },
  { id: 'storm', part: 'next', name: 'Storm', sounds: ['storm'], place: 'open', weather: 'storm', lasts: true, script: () => ({ steps: s(3) }) },
];

/** The journey's own enemies and battles leave the level. After the renderers' `init`: they read the camps from the same list. */
export function emptyLevel(level: Level): void {
  level.spawns.enemies = [];
  level.battles = undefined;
}

const retire = (a: Actor, ctx: SimContext): void => (a as Actor & { retire?(ctx: SimContext): void }).retire?.(ctx);

export class SceneStage {
  readonly sim: Sim;
  readonly player: ReturnType<typeof components.createPlayer>;
  readonly finder: PlaceFinder;
  readonly places = new Map<PlaceKey, Place | null>();
  scene: Scene | null = null;
  place: Place | null = null;
  /** steps of the scene done */
  k = 0;
  /** the time of the step now running (hit-stop makes it shorter): the renderers' event clock */
  stepDt = FIXED_DT;
  private script: Script = { steps: 0 };
  private foe: EnemyActor | null = null;
  /** the step on which the enemy was first seen down */
  private fellAt = Infinity;
  /** the step on which the enemy first announced a blow, or the fort's gate stood shut */
  private cue = Infinity;
  /** The game's own gate controllers, each for the one gate it has a scene for. Built once: they never stop listening. */
  gates: GateController | null = null;
  barred: BarredGates | null = null;
  /** what the barred gate's controller complained of */
  readonly faults: string[] = [];
  private slowT = 0;
  private slowScale = 1;

  constructor(readonly level: Level) {
    this.sim = new Sim(level, { activation: true });
    this.player = components.createPlayer(this.sim, level);
    this.finder = new PlaceFinder(level, this.sim.physics);
    // (the page hands his view on to the sound: the scene's weather goes with it)
    const view = this.player.view.bind(this.player);
    this.player.view = () => Object.assign(view(), { weather: this.scene?.weather });
    this.sim.events.on('timeScale', (e) => {
      this.slowScale = e.scale;
      this.slowT = e.duration;
    });
    this.sim.events.on('enemyTelegraph', (e) => {
      if (this.cue === Infinity && e.enemyId === this.scene?.cast?.id) this.cue = this.k;
    });
  }

  placeOf(scene: Scene): Place | null {
    let p = this.places.get(scene.place);
    if (p === undefined) {
      this.places.set(scene.place, (p = this.finder.find(scene.place)));
      if (p) this.control(p);
    }
    return p;
  }

  /** The controllers read time, actors, player and physics from the running simulation, but the level as it was BUILT, with this one gate:
   *  who has to fall for it, or whose fight shuts it, stands in the list that `emptyLevel` takes away. None of those is in the simulation,
   *  which to a barred gate is a court whose keepers have fallen. */
  private control(p: Place): void {
    const { sim, level } = this, enemies = [...this.finder.roster];
    const seen = (part: Partial<Level>): Sim => Object.create(sim, { level: { value: { ...level, spawns: { ...level.spawns, enemies }, ...part } } }) as Sim;
    const note = (m: string): void => void this.faults.push(m);
    if (p.fort && !this.gates) this.gates = new GateController(seen({ forts: [p.fort] }), { swing: true });
    if (p.barred && !this.barred) this.barred = new BarredGates(seen({ barredGates: [p.barred] }), { warn: note, error: note });
    this.clearWay();
  }

  /** No gate is solid outside its own scene, as before there were any controllers here. */
  private clearWay(): void {
    const ph = this.sim.physics;
    if (ph.dynamicSolids().length) ph.setDynamicSolids([]);
  }

  get done(): boolean {
    return this.k >= Math.min(this.script.steps, this.fellAt + s(1), this.cue + (this.script.then?.steps ?? Infinity));
  }
  get seconds(): number {
    return this.k * FIXED_DT;
  }
  /** An enemy still stands at the end: the picture has to stop, or the fight would go on by itself. */
  get foeUp(): boolean {
    return !!this.foe?.alive();
  }

  /** The stage as at this scene's start, whatever was on it. False: this level has no place for it. */
  reset(scene: Scene): boolean {
    const p = this.placeOf(scene);
    if (!p) return false;
    const { sim, player } = this;
    const ctx = sim.context(emptyInput(), FIXED_DT);
    const gone = sim.actors.filter((a) => a !== player);
    for (const a of gone) retire(a, ctx); // (a boss in his fight: his gate opens)
    sim.actors.splice(0, sim.actors.length, player); // (in place: `ctx` holds the same list)
    forgetSquads(sim.physics);
    forgetWhites(sim.physics);
    dropInFlightProjectiles(sim);
    fireField(sim.physics).clear(ctx);
    components.forgetKills(gone.map((a) => a.id));
    if (this.barred && (p.barred || this.barred.openedIds().length)) {
      // (as after a death: it bars again and begins to count anew, and the renderer draws it barred)
      const shut = this.barred.reset([]);
      if (shut.length) sim.events.emit('worldReset', { shut, refilled: [] });
    }
    this.clearWay();
    // (kills in a row make his blade stronger; only a blow he takes ends the row, so here it has to be told)
    const streak = (player as unknown as { combat?: { streak?: { count: number } } }).combat?.streak;
    if (streak) streak.count = 0;
    player.clearAbilities?.(); // (also ends one that still works)
    resumePlayer(player, p.pos, ctx); // (its `playerRespawn` also clears the marks on the ground and in the air)
    (player as unknown as { teleport(pos: Vec3, ctx: SimContext, yaw?: number): void }).teleport(p.pos, ctx, p.yaw);
    if (scene.power) player.grantAbility?.(scene.power);
    if (p.barred) sim.physics.setDynamicSolids([...this.barred!.solids()]);
    if (p.fort) this.gates!.refresh();
    this.slowT = 0;
    this.stepDt = FIXED_DT;
    this.scene = scene;
    this.place = p;
    this.script = scene.script(p);
    this.k = 0;
    this.foe = null;
    this.fellAt = this.cue = Infinity;
    const spawn = scene.cast ? this.spawnOf(scene.cast, p) : scene.boss && this.finder.roster.find((e) => e.id === p.fort?.bossSpawnId);
    this.level.spawns.enemies = spawn ? [spawn] : []; // (the sound asks the list what an enemy is, as in the game)
    if (spawn) {
      components.spawnSome(sim, this.level, [spawn]);
      this.foe = sim.actors.filter(isEnemyActor).find((a) => a.id === spawn.id) ?? null;
    }
    return true;
  }

  private spawnOf(c: Cast, p: Place): EnemySpawn {
    const f = forwardFromYaw(p.yaw);
    const x = p.pos.x + f.x * c.ahead, z = p.pos.z + f.z * c.ahead;
    return { id: c.id, kind: 'ninja', class: c.class, pos: { x, y: this.sim.physics.groundHeight(x, z, p.pos.y + 1).y, z }, yaw: p.yaw + (c.back ? 0 : Math.PI), groupId: c.id };
  }

  /** One step; after the scene's end he stands. `prev` hears where everyone was before it (the picture glides between the two). */
  step(prev?: (id: number, pos: Vec3) => void): void {
    if (prev) for (const a of this.sim.actors) prev(a.id, a.pos);
    const boss = this.scene?.boss;
    if (this.k === (this.scene?.cast ?? boss)?.wakes) this.foe?.notice(this.sim.context(emptyInput(), FIXED_DT), { ...this.player.pos }, 'hit');
    if (boss && this.k === this.cue + boss.leaves) this.dismiss();
    let scale = 1;
    if (this.slowT > 0) {
      this.slowT -= FIXED_DT;
      scale = this.slowScale;
    }
    this.stepDt = FIXED_DT * scale;
    this.sim.step(this.input(), this.stepDt);
    // (after the simulation's step, as in the game)
    const fort = this.place?.fort;
    if (fort) {
      this.gates!.step();
      if (this.cue === Infinity && this.gates!.isClosed(fort.id)) this.cue = this.k;
    }
    if (this.place?.barred) this.barred!.step();
    this.k++;
    if (this.script.after && this.foe && !this.foe.alive()) this.fellAt = Math.min(this.fellAt, this.k);
  }

  /** The enemy is taken out of the simulation as the game takes out a fort's living group after a death: a boss then gives up his fight, and
   *  his gate opens. (Not by a kill: that opens the way onward for good, and no renderer can draw it shut again.) */
  private dismiss(): void {
    const { foe, sim } = this;
    if (!foe) return;
    retire(foe, sim.context(emptyInput(), FIXED_DT));
    sim.actors.splice(sim.actors.indexOf(foe), 1);
    this.foe = null;
  }

  /** The keys of this step. The look is the scene's own, not the drawn camera's: a wide window must not change what happens. */
  private input(): InputState {
    const i = emptyInput(), p = this.place, pos = this.player.pos;
    if (!p) return i;
    const { after, then } = this.script, k = this.k;
    const chase = after && this.foe?.alive() ? this.foe : null;
    const yaw = chase ? yawOf(sub3(chase.pos, pos)) : p.yaw;
    const chest = { x: pos.x, y: pos.y + CHEST, z: pos.z };
    i.cameraYaw = yaw;
    i.aimDir = p.target ? norm3(sub3(p.target, chest)) : forwardFromYaw(yaw);
    i.cameraPitch = Math.asin(i.aimDir.y);
    i.cameraPos = { x: chest.x - i.aimDir.x * 6, y: chest.y - i.aimDir.y * 6, z: chest.z - i.aimDir.z * 6 };
    if (this.done) return i;
    const acts: [Act, number][] = [[this.script, k], ...(then ? [[then, k - this.cue] as [Act, number]] : [])]; // (no cue yet: -Infinity, before every step)
    for (const [{ stick }, t] of acts) for (const m of stick ?? []) if (t >= m.from && t < m.to) i.move = { x: m.x, y: m.y };
    if (chase && k > 10 && Math.hypot(chase.pos.x - pos.x, chase.pos.z - pos.z) > 2) i.move = { x: 0, y: 1 };
    if (i.move.y > 0) i.down.forward = true;
    if (i.move.y < 0) i.down.back = true;
    for (const [{ keys }, t] of acts) for (const { key, at, hold } of keys ?? []) {
      if (at >= this.fellAt) continue;
      if (t >= at && t < at + hold) {
        i.down[key] = true;
        i.held[key] = (t - at + 1) * FIXED_DT;
        i.pressed[key] = t === at;
      } else if (t === at + hold) i.released[key] = true;
    }
    return i;
  }
}
