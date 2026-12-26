// The sound of the game. It only listens: it reads events, the camera and the level, and changes none of them.
import type { FireZoneView, GameEvents, Level, ProjectileView } from '../core/contract';
import type { EventBus } from '../core/events';
import type { Vec3 } from '../core/math';
import type { PhysicsWorld } from '../core/physics';
import { Engine } from './engine';
import type { SnowOn, Winter } from './ground';
import { Places, type Heard } from './lasting';
import { LISTENED, createListener, type Cue, type FootDown, type Listened, type Seen } from './listen';
import { Seasons } from './seasons';
import { createSettings, type SoundSettings } from './settings';
import type { LastingName, SoundName, Version } from './sounds';

export type { Heard } from './lasting';
export type { FootDown } from './listen';
export { SOUNDS, VERSIONS, type LastingName, type SoundName, type Version } from './sounds';
export type { SoundSettings } from './settings';

export interface GameAudio {
  /** Fetch the files: once, after the first picture. */
  load(): void;
  /** every drawn frame. `m`: the camera's matrixWorld.elements (right = 0..2, position = 12..14). `me`: the player's view (any
   *  CharacterView; with the HUD's `fireCharge` on it the held charge is heard too), `fires`: the burning ground, both as the game
   *  draws them this frame. `feet`: which of his feet touched down in this frame; null or an empty list: none. Once it is given, his
   *  steps come from it; left out, from his `footstep` events. `flying`: the projectiles
   *  the game draws this frame; left out, no arrow is heard flying past him. `boots`: the feet of everybody that touched down in this
   *  frame, by actor; a knight's steps come from them (needs `seen`), nobody else's. */
  frame(m: ArrayLike<number>, paused: boolean, me?: Heard, fires?: readonly FireZoneView[], feet?: readonly FootDown[] | null, flying?: readonly ProjectileView[], boots?: ReadonlyMap<number, readonly FootDown[]>): void;
  /** the temple garden's sounds are there */
  readonly garden: boolean;
  readonly settings: SoundSettings;
  /** true once the files are decoded and the context runs */
  readonly ready: boolean;
  /** The last sounds started, newest last, 16 at most; of a lasting sound, when it begins to be heard. `silent`: it has no files yet, so
   *  nothing was played. `at`: performance.now() in ms. The array and its entries are reused: copy what you keep. */
  readonly heard: readonly { name: SoundName; version: Version; at: number; silent: boolean }[];
  /** How loud each lasting sound is now, 0..1 before the volume. One object; `frame` keeps it up to date while `ready`. */
  readonly lasting: Readonly<Record<LastingName, number>>;
  dispose(): void;
}

export function createAudio(o: {
  events: EventBus<GameEvents>;
  level: Level;
  physics: PhysicsWorld;
  playerId: () => number;
  /** does he run over water at this moment (his view is in 'waterSkim')? Asked only when he steps on water */
  overWater?: () => boolean;
  /** the renderer's answer (WorldRenderer.snowOnSurface): steps on built floors sound of the snow one sees there */
  snowOn?: SnowOn;
  /** how much of its height's snow lies at a place (the renderer's `gardenWeight` for winter): 1 if left out */
  winter?: Winter;
  /** would he be hidden if he crouched with his feet here? There, and only there, it rustles */
  hides?: (pos: Vec3) => boolean;
  /** an actor as he is drawn in this frame, asked only within `frame`: a knight's blow from above and his steps are told by nothing else */
  seen?: Seen;
  /** is he so near the temple garden that its sounds should be there soon? Asked in every frame until it says yes; without it, or while it says no, their file is not fetched */
  garden?: () => boolean;
  /** nobody shouts as the fight begins (asked each time): on the page, a scene about something else */
  quiet?: () => boolean;
  /** the shares of spring, summer, autumn and winter (their squares add up to 1) where the game knows better than the level's legs: in the temple garden; null elsewhere */
  season?: (x: number, z: number) => readonly number[] | null;
  /** also the sounds the game does not use yet (the page) */
  all?: boolean;
  /** open the sound device in a task of its own right after this one, not inside this call (the game's boot) */
  openLater?: boolean;
  /** of the engine's dice (the tests); left out, every engine has its own */
  seed?: number;
}): GameAudio {
  const settings = createSettings();
  const engine = new Engine(settings, new Places(o.level, o.physics, new Seasons(o.level.paths, o.season, o.level.solids)), o.seed);
  const listener = createListener(o);
  /** Nothing that goes wrong with the sound may reach the game (the event bus rethrows). */
  const safely = (fn: () => void): void => {
    try {
      fn();
    } catch (e) {
      engine.complain(e);
    }
  };
  let near = false;
  const portals: Cue[] = [];
  const arrive = (): void => {
    if (portals.length) engine.arrive(portals.splice(0));
  };
  /** The one who is about to appear does not: he is dead, called back, or his fight begins anew. (Of nobody else is this asked) */
  const callsOff = <K extends Listened>(type: K, e: GameEvents[K], over: number | null): boolean => {
    const { owner } = portals[0];
    if (type === 'playerRespawn') return true;
    if (type === 'teleportCancelled') return (e as GameEvents['teleportCancelled']).actorId === owner;
    if (type === 'battleReset') return o.level.spawns.enemies.some((s) => s.id === owner && s.groupId === (e as GameEvents['battleReset']).groupId);
    return over === owner && listener.dies();
  };
  const listen = <K extends Listened>(type: K): (() => void) =>
    o.events.on(type, (e) => {
      try {
        const cue = listener.hear(type, e);
        const over = listener.over();
        if (over !== null) engine.hush(over, listener.dies());
        // an enemy who appears may do so in several places, told one by one: they are heard once it is known how many (the first looks like any other)
        if (portals.length && callsOff(type, e, over)) portals.length = 0;
        const portal = type === 'teleport' ? (e as GameEvents['teleport']).portalId ?? 0 : 0;
        const appears = type === 'teleport' && (e as GameEvents['teleport']).phase === 'appear' && cue !== null && !cue.his; // (who vanishes is gone at once: that is heard, whatever comes of him)
        if (!(appears && portal > 0 && portals[0]?.owner === cue.owner)) arrive();
        if (appears) {
          portals.push({ ...cue });
          return;
        }
        if (type === 'playerRespawn' || type === 'battleReset') engine.scatter();
        if (type === 'playerRespawn') engine.forget('all');
        if (type === 'battleReset') for (const s of o.level.spawns.enemies) if (s.groupId === (e as GameEvents['battleReset']).groupId) engine.forget(s.id);
        if (cue) engine.play(cue);
        for (let more = listener.next(); more; more = listener.next()) engine.play(more);
      } catch (err) {
        engine.complain(err);
      }
    });
  const stamp = (feet: readonly FootDown[], id: number): void => {
    for (let i = 0; i < feet.length; i++) {
      const cue = i > 0 && feet[i].landing ? null : listener.stamp(id, feet[i]); // (both feet after a fall: one step)
      if (cue) engine.play(cue);
    }
  };
  const offs = LISTENED.map((type) => listen(type));
  safely(() => engine.arm(o.openLater));

  return {
    settings,
    heard: engine.heard,
    lasting: engine.lasting,
    get ready() {
      return engine.ready;
    },
    get garden() { return engine.garden; },
    load: () => safely(() => engine.load()),
    frame(m, paused, me, fires, feet, flying, boots) {
      try {
        engine.frame(m, paused, me, fires);
      } catch (e) {
        engine.complain(e);
      }
      try {
        // (feet without a view: nobody can tell what they stand on, so his events go on)
        if (!paused) arrive(); // (the game stands still: who appears goes on doing so after it)
        listener.look(me, me !== undefined && feet !== undefined);
        if (paused) return;
        if (!near && o.garden?.()) {
          near = true;
          engine.nearGarden();
        }
        for (let blow = listener.strike(); blow; blow = listener.strike()) engine.play(blow);
        boots?.forEach(stamp);
        if (!me) return;
        const leaves = listener.brush(me);
        if (leaves) engine.play(leaves);
        if (flying) for (let i = 0; i < flying.length; i++) {
          const past = listener.pass(flying[i], me);
          if (past) engine.play(past);
        }
        if (!feet) return;
        for (let i = 0; i < feet.length; i++) {
          const cue = feet[i].landing ? null : listener.tread(me);
          if (cue) engine.play(cue);
        }
      } catch (e) {
        engine.complain(e);
      }
    },
    dispose() {
      for (const off of offs) off();
      safely(() => engine.dispose());
    },
  };
}
