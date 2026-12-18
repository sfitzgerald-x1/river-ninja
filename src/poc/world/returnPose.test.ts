// The world's validator mirrors the motor's return-pose numbers (src/world stays core-only). Equal to shared's
// RETURN_POSE wherever it exists; when RETURN_POSE reaches main this becomes a plain import — TODO(1A-2): delete the
// `if` and import { RETURN_POSE } directly.
import { describe, expect, it } from 'vitest';
import * as tuning from '../../mechanics/shared/tuning';
import { RETURN_POSE_MIRROR } from '../../world/metrics';

describe('the return pose (the motor ↔ the world validator)', () => {
  it('RETURN_POSE_MIRROR equals shared RETURN_POSE on every number the validator reads (PENDING until RETURN_POSE is on main)', () => {
    const shared = (tuning as Record<string, unknown>).RETURN_POSE as Record<string, unknown> | undefined;
    if (!shared) {
      console.log('return pose: shared RETURN_POSE not on this tree yet — mirror unchecked (PENDING)');
      return;
    }
    for (const [k, v] of Object.entries(RETURN_POSE_MIRROR)) expect(shared[k], k).toBe(v);
  });
});
