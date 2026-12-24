// The scenes of the sound page as data (where, who else, which keys on which step), and the stage they play on: one Sim that is put
// back in place before each. The page and the test run the same code. Nothing here knows a sound: the simulation emits its events
// and the engine hears them.
import type { SoundName } from '../../audio';
import type { Action, Actor, EnemySpawn, InputState, Level, NinjaClass, SimContext } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { forwardFromYaw, norm3, sub3, yawOf, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { dropInFlightProjectiles, resumePlayer } from '../../game/resume';
import { forgetSquads } from '../../mechanics/enemies';
import { forgetWhites } from '../../mechanics/phantom';
import { isEnemyActor, type EnemyActor } from '../../mechanics/shared/enemy';
import { fireField } from '../../mechanics/shared/fire';
import { CHEST, PlaceFinder, RUN, WADE, type Place, type PlaceKey } from './places';

/** All numbers are simulation steps (60 a second), counted from the start of the scene. */
export interface Script {
  steps: number;
  /** the stick: x right, y forward, as seen along the scene's yaw */
  stick?: { from: number; to: number; x: number; y: number }[];
  keys?: { key: Action; at: number; hold: number }[];
  /** walk up to the enemy whenever he is more than 2 m off; once he has fallen press no more, and end a second later */
  after?: true;
}
export interface Cast {
  id: number;
  class: NinjaClass;
  /** m straight ahead of the player, facing him */
  ahead: number;
  /** the step on which he knows of the player (as by a blow) */
  wakes: number;
}
export interface Scene {
  id: string;
  name: string;
  sounds: SoundName[];
  place: PlaceKey;
  cast?: Cast;
  script(p: Place): Script;
}

const s = (seconds: number): number => Math.round(seconds / FIXED_DT);
/** Straight on for the length of the place, 3 s at most, then half a second of standing. */
const straight = (speed: number) => (p: Place): Script => {
  const to = 10 + Math.min(s(3), Math.floor((p.length - 0.6) / speed / FIXED_DT));
  return { steps: to + s(0.5), stick: [{ from: 10, to, x: 0, y: 1 }] };
};

export const SCENES: readonly Scene[] = [
  { id: 'earth', name: 'Running on earth', sounds: ['step-earth'], place: 'earth', script: straight(RUN) },
  { id: 'wood', name: 'Running over wood', sounds: ['step-wood'], place: 'wood', script: straight(RUN) },
  { id: 'stone', name: 'Running on stone', sounds: ['step-stone'], place: 'stone', script: straight(RUN) },
  { id: 'snow', name: 'Running in snow', sounds: ['step-snow'], place: 'snow', script: straight(RUN) },
  { id: 'water', name: 'Wading', sounds: ['step-water'], place: 'water', script: straight(WADE) },
  // (Space let go after 6 steps: a full jump comes down at 13.7 m/s, which is no soft landing)
  { id: 'jump', name: 'Jump and a soft landing', sounds: ['jump', 'land-soft'], place: 'level', script: (p) => ({ ...straight(RUN)(p), keys: [{ key: 'jump', at: 55, hold: 6 }] }) },
  { id: 'fall', name: 'A hard landing', sounds: ['land-hard'], place: 'drop', script: (p) => { const to = 20 + Math.ceil(p.length / RUN / FIXED_DT); return { steps: to + s(1), stick: [{ from: 20, to, x: 0, y: 1 }] }; } },
  { id: 'roll', name: 'A roll', sounds: ['roll'], place: 'level', script: () => ({ steps: 150, stick: [{ from: 10, to: 125, x: 0, y: 1 }], keys: [{ key: 'dodge', at: 30, hold: 3 }, { key: 'dodge', at: 80, hold: 3 }] }) },
  { id: 'swing', name: 'Sword through the air', sounds: ['sword-swish'], place: 'open', script: () => ({ steps: 140, keys: [20, 40, 61].map((at) => ({ key: 'attack' as const, at, hold: 2 })) }) },
  { id: 'strike', name: 'The blade strikes', sounds: ['sword-swish', 'hit-body'], place: 'open', cast: { id: 9901, class: 'blade', ahead: 3, wakes: 2 },
    script: () => ({ steps: 240, after: true, keys: Array.from({ length: 11 }, (_, i) => ({ key: 'attack' as const, at: 16 + i * 20, hold: 2 })) }) },
  // An alert heavy turns every light cut from his front as long as he has begun nothing of his own, and for the 0.4 s after he takes notice he
  // begins nothing (heavy.ts, alertFlourish). He is told on step 8 and the cut is pressed on step 12; then the player steps out of reach.
  { id: 'steel', name: 'Steel on steel', sounds: ['blade-on-blade'], place: 'open', cast: { id: 9902, class: 'heavy', ahead: 2.2, wakes: 8 },
    script: () => ({ steps: 125, keys: [{ key: 'attack', at: 12, hold: 2 }], stick: [{ from: 46, to: 95, x: 0, y: -1 }] }) },
  { id: 'star-wood', name: 'Shuriken into wood', sounds: ['shuriken-throw', 'shuriken-wood'], place: 'trunk', script: () => ({ steps: 130, keys: [{ key: 'throw', at: 25, hold: 3 }, { key: 'throw', at: 70, hold: 3 }] }) },
  { id: 'star-stone', name: 'Shuriken into stone', sounds: ['shuriken-throw', 'shuriken-stone'], place: 'wall', script: () => ({ steps: 130, keys: [{ key: 'throw', at: 25, hold: 3 }, { key: 'throw', at: 70, hold: 3 }] }) },
];

/** The journey's own enemies and battles leave the level. After the renderers' `init`: they read the camps from the same list. */
export function emptyLevel(level: Level): void {
  level.spawns.enemies = [];
  level.battles = undefined;
}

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
  private slowT = 0;
  private slowScale = 1;

  constructor(readonly level: Level) {
    this.sim = new Sim(level, { activation: true });
    this.player = components.createPlayer(this.sim, level);
    this.finder = new PlaceFinder(level, this.sim.physics);
    this.sim.events.on('timeScale', (e) => {
      this.slowScale = e.scale;
      this.slowT = e.duration;
    });
  }

  placeOf(scene: Scene): Place | null {
    let p = this.places.get(scene.place);
    if (p === undefined) this.places.set(scene.place, (p = this.finder.find(scene.place)));
    return p;
  }

  get done(): boolean {
    return this.k >= Math.min(this.script.steps, this.fellAt + s(1));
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
    for (const a of gone) (a as Actor & { retire?(ctx: SimContext): void }).retire?.(ctx);
    sim.actors.splice(0, sim.actors.length, player); // (in place: `ctx` holds the same list)
    forgetSquads(sim.physics);
    forgetWhites(sim.physics);
    dropInFlightProjectiles(sim);
    fireField(sim.physics).clear(ctx);
    components.forgetKills(gone.map((a) => a.id));
    // (kills in a row make his blade stronger; only a blow he takes ends the row, so here it has to be told)
    const streak = (player as unknown as { combat?: { streak?: { count: number } } }).combat?.streak;
    if (streak) streak.count = 0;
    resumePlayer(player, p.pos, ctx); // (its `playerRespawn` also clears the marks on the ground and in the air)
    (player as unknown as { teleport(pos: Vec3, ctx: SimContext, yaw?: number): void }).teleport(p.pos, ctx, p.yaw);
    this.slowT = 0;
    this.stepDt = FIXED_DT;
    this.scene = scene;
    this.place = p;
    this.script = scene.script(p);
    this.k = 0;
    this.foe = null;
    this.fellAt = Infinity;
    if (scene.cast) {
      components.spawnSome(sim, this.level, [this.spawnOf(scene.cast, p)]);
      this.foe = sim.actors.filter(isEnemyActor).find((a) => a.id === scene.cast!.id) ?? null;
    }
    return true;
  }

  private spawnOf(c: Cast, p: Place): EnemySpawn {
    const f = forwardFromYaw(p.yaw);
    const x = p.pos.x + f.x * c.ahead, z = p.pos.z + f.z * c.ahead;
    return { id: c.id, kind: 'ninja', class: c.class, pos: { x, y: this.sim.physics.groundHeight(x, z, p.pos.y + 1).y, z }, yaw: p.yaw + Math.PI, groupId: c.id };
  }

  /** One step; after the scene's end he stands. `prev` hears where everyone was before it (the picture glides between the two). */
  step(prev?: (id: number, pos: Vec3) => void): void {
    if (prev) for (const a of this.sim.actors) prev(a.id, a.pos);
    if (this.scene?.cast && this.k === this.scene.cast.wakes) this.foe?.notice(this.sim.context(emptyInput(), FIXED_DT), { ...this.player.pos }, 'hit');
    let scale = 1;
    if (this.slowT > 0) {
      this.slowT -= FIXED_DT;
      scale = this.slowScale;
    }
    this.stepDt = FIXED_DT * scale;
    this.sim.step(this.input(), this.stepDt);
    this.k++;
    if (this.script.after && this.foe && !this.foe.alive()) this.fellAt = Math.min(this.fellAt, this.k);
  }

  /** The keys of this step. The look is the scene's own, not the drawn camera's: a wide window must not change what happens. */
  private input(): InputState {
    const i = emptyInput(), p = this.place, pos = this.player.pos;
    if (!p) return i;
    const { stick, keys, after } = this.script, k = this.k;
    const chase = after && this.foe?.alive() ? this.foe : null;
    const yaw = chase ? yawOf(sub3(chase.pos, pos)) : p.yaw;
    const chest = { x: pos.x, y: pos.y + CHEST, z: pos.z };
    i.cameraYaw = yaw;
    i.aimDir = p.target ? norm3(sub3(p.target, chest)) : forwardFromYaw(yaw);
    i.cameraPitch = Math.asin(i.aimDir.y);
    i.cameraPos = { x: chest.x - i.aimDir.x * 6, y: chest.y - i.aimDir.y * 6, z: chest.z - i.aimDir.z * 6 };
    if (this.done) return i;
    for (const m of stick ?? []) if (k >= m.from && k < m.to) i.move = { x: m.x, y: m.y };
    if (chase && k > 10 && Math.hypot(chase.pos.x - pos.x, chase.pos.z - pos.z) > 2) i.move = { x: 0, y: 1 };
    if (i.move.y > 0) i.down.forward = true;
    if (i.move.y < 0) i.down.back = true;
    for (const { key, at, hold } of keys ?? []) {
      if (at >= this.fellAt) continue;
      if (k >= at && k < at + hold) {
        i.down[key] = true;
        i.held[key] = (k - at + 1) * FIXED_DT;
        i.pressed[key] = k === at;
      } else if (k === at + hold) i.released[key] = true;
    }
    return i;
  }
}
