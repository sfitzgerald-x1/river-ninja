// The leaves of a boss arena's gate while they SHUT, for the camera only. The gate controller (core/gates.ts) makes a gate solid
// only once it is shut. Until then the lens' ray would meet nothing: it would hang outside, and jump in by metres when the
// leaves turn solid. So the lens takes the gate's box as shut from the moment the leaves begin to move, and glides in
// (`FollowOptions.screens`). A gate that opens needs none of it: the lens eases out as it does anywhere else, and a leaf that
// passes between it and the player is drawn see-through. Bodies, sight lines and shots never see these boxes.
import type { Fort, GameEvents } from '../core/contract';
import type { EventBus } from '../core/events';
import type { Box3 } from '../core/math';

export class DoorScreens {
  private readonly shutting: Box3[] = [];

  constructor(events: EventBus<GameEvents>, forts: readonly Fort[]) {
    const gates = new Map<number, Box3>();
    for (const f of forts) if (f.gate) gates.set(f.id, f.gate);
    events.on('gate', ({ fortId, closed, closeIn, seal }) => {
      const box = seal ? undefined : gates.get(fortId); // (a seal is the arena's other door)
      if (!box) return;
      const at = this.shutting.indexOf(box);
      // shut (the ray meets the gate itself from now on), open, or a closing broken off: none; else its leaves begin to shut
      if (closed || closeIn === undefined) { if (at >= 0) this.shutting.splice(at, 1); }
      else if (at < 0) this.shutting.push(box);
    });
  }

  /** The boxes of the gates the lens must take as shut now, though they are not solid yet. Always the same array. */
  screens(): readonly Box3[] {
    return this.shutting;
  }
}
