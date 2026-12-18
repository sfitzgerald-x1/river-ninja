// The world's validator mirrors the motor's return-pose numbers (src/world stays core-only): equal to shared's
// RETURN_POSE on every number the validator reads.
import { describe, expect, it } from 'vitest';
import { RETURN_POSE } from '../../mechanics/shared/tuning';
import { RETURN_POSE_MIRROR } from '../../world/metrics';

describe('the return pose (the motor ↔ the world validator)', () => {
  it('RETURN_POSE_MIRROR equals shared RETURN_POSE on every number the validator reads', () => {
    for (const [k, v] of Object.entries(RETURN_POSE_MIRROR)) expect(RETURN_POSE[k as keyof typeof RETURN_POSE], k).toBe(v);
  });
});
