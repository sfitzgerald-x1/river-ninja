// The sound of the game. It only listens: it reads events, the camera and the level, and changes none of them.
import type { GameEvents, Level } from '../core/contract';
import type { EventBus } from '../core/events';
import type { PhysicsWorld } from '../core/physics';
import { Engine } from './engine';
import { LISTENED, createListener, type Listened } from './listen';
import { createSettings, type SoundSettings } from './settings';
import type { SoundName } from './sounds';

export { SOUNDS, type SoundName } from './sounds';
export type { SoundSettings } from './settings';

export interface GameAudio {
  /** Fetch the files: once, after the first picture. */
  load(): void;
  /** every drawn frame. `m`: the camera's matrixWorld.elements (right = 0..2, position = 12..14) */
  frame(m: ArrayLike<number>, paused: boolean): void;
  readonly settings: SoundSettings;
  /** true once the files are decoded and the context runs */
  readonly ready: boolean;
  /** The last sounds really started, newest last, 16 at most. `at`: performance.now() in ms. The array and its entries are reused: copy what you keep. */
  readonly heard: readonly { name: SoundName; version: 'a' | 'b'; at: number }[];
  dispose(): void;
}

export function createAudio(o: {
  events: EventBus<GameEvents>;
  level: Level;
  physics: PhysicsWorld;
  playerId: () => number;
  /** also the sounds the game does not use yet (the page) */
  all?: boolean;
}): GameAudio {
  const settings = createSettings();
  const engine = new Engine(settings);
  const listener = createListener(o);
  /** Nothing that goes wrong with the sound may reach the game (the event bus rethrows). */
  const safely = (fn: () => void): void => {
    try {
      fn();
    } catch (e) {
      engine.complain(e);
    }
  };
  const listen = <K extends Listened>(type: K): (() => void) =>
    o.events.on(type, (e) => {
      try {
        const cue = listener.hear(type, e);
        if (cue) engine.play(cue);
      } catch (err) {
        engine.complain(err);
      }
    });
  const offs = LISTENED.map((type) => listen(type));
  safely(() => engine.arm());

  return {
    settings,
    heard: engine.heard,
    get ready() {
      return engine.ready;
    },
    load: () => safely(() => engine.load()),
    frame(m, paused) {
      try {
        engine.frame(m, paused);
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
