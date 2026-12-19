// SCRATCH: Phase-limit variants, in memory, applied BEFORE the motor module reads them (import this first).
import { ABILITY } from '../shared/tuning';
const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const P = ABILITY.phase as unknown as Record<string, number>;
if (env.PHZ_LOCKOUT) P.stepLockout = Number(env.PHZ_LOCKOUT);
if (env.PHZ_GAP) P.iframeGap = Number(env.PHZ_GAP);
if (env.PHZ_DIST) P.distance = Number(env.PHZ_DIST);
export const PHZ_VARIANT = `lockout ${P.stepLockout} gap ${P.iframeGap} dist ${P.distance}`;
