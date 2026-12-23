// THE CAMERA A BENCH's PLAYER STANDS BEHIND, and a line that says which (the Lead's order of 2026-12-22: in every result's first line, with
// the commit). Since main #521 the game's camera looks past slim tree trunks (`cameraPasses`, as `game/main.ts` hands it to `follow`); left
// alone a bench's camera stops at them. PC_LENS=1: every ThirdPersonCamera of the run is the game's. PC_HEAD: the head, from the runner.
import * as Camera from '../../core/camera';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const ENV = ((globalThis as B).process?.env ?? {}) as Record<string, string | undefined>;
const passes = (Camera as B).cameraPasses as ((s: unknown) => boolean) | undefined;

if (ENV.PC_LENS === '1') {
  if (!passes) throw new Error('PC_LENS: this head has no cameraPasses');
  const P = Camera.ThirdPersonCamera.prototype as B, follow = P.follow;
  P.follow = function (this: B, at: B, dt: number, ph: B, o?: B) { return follow.call(this, at, dt, ph, { ...o, passes }); };
}
export const CAMERA_LINE = `camera: ${ENV.PC_LENS === '1' ? "the game's, looking past slim trunks" : passes ? "the bench's old one, stopping at slim trunks" : "the game's of this head (before #521)"}, head ${ENV.PC_HEAD ?? 'not given'}`;
