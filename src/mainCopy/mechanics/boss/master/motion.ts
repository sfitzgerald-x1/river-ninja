// Test-only: "is he robotic?" — motion statistics of the Shogun master over a fight against the decent bot.
import { SHOGUN_MASTER as M } from '../../shared/tuning';
import { masterFight } from './bots';

export interface MotionStats {
  seconds: number;
  /** s the fight actually lasted (≤ `seconds`: a fight that ends sooner is shorter) */
  fightSeconds: number;
  /** direction changes per 60 s of FIGHT time (`dirChanges` normalised by `fightSeconds`) */
  dirChangesPerMin: number;
  yawRateStd: number; // rad/s
  speedStd: number; // m/s
  fracZero: number; // share of moving-state frames at exactly zero speed
  fracMax: number; // … at exactly a commanded maximum (run or circling speed)
  dirChanges: number; // heading changes > 30° between 0.25 s samples while moving
  predErrMedian: number; // m: constant-velocity prediction 0.5 s ahead
  predErrP90: number;
}

const q = (xs: number[], f: number) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(f * s.length))];
};
const std = (xs: number[]) => {
  if (!xs.length) return NaN;
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) * (b - m), 0) / xs.length);
};

/** Free-movement states only (idle / return): attacks have their own fixed profiles. */
export function motionStats(seed = 0, seconds = 60): MotionStats {
  const yawRates: number[] = [];
  const speeds: number[] = [];
  const samples: { t: number; x: number; z: number; vx: number; vz: number }[] = [];
  let lastYaw: number | null = null;
  let zero = 0;
  let max = 0;
  let n = 0;
  let lastHeading: number | null = null;
  let lastSampleT = -1;
  let dirChanges = 0;
  let lastT = 0;
  masterFight('decent', seed, {
    maxTime: seconds,
    onStep: (m, _p, t) => {
      lastT = t;
      const st = m.debug().state;
      const free = st === 'idle';
      const dt = 1 / 60;
      if (lastYaw !== null && free) {
        let d = m.yaw - lastYaw;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        yawRates.push(d / dt);
      }
      lastYaw = m.yaw;
      if (!free) return;
      const sp = Math.hypot(m.vel.x, m.vel.z);
      speeds.push(sp);
      n++;
      if (sp < 1e-6) zero++;
      if (Math.abs(sp - M.runSpeed) < 1e-3 || Math.abs(sp - 3.2) < 1e-3) max++;
      samples.push({ t, x: m.pos.x, z: m.pos.z, vx: m.vel.x, vz: m.vel.z });
      if (t - lastSampleT >= 0.25 - 1e-9) {
        lastSampleT = t;
        if (sp > 0.5) {
          const h = Math.atan2(m.vel.x, m.vel.z);
          if (lastHeading !== null) {
            let d = Math.abs(h - lastHeading);
            if (d > Math.PI) d = Math.PI * 2 - d;
            if (d > Math.PI / 6) dirChanges++;
          }
          lastHeading = h;
        }
      }
    },
  });
  // constant-velocity predictor 0.5 s ahead, over consecutive free samples
  const errs: number[] = [];
  let j = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = samples[i];
    while (j < samples.length && samples[j].t < a.t + 0.5 - 1e-6) j++;
    if (j >= samples.length) break;
    const b = samples[j];
    if (Math.abs(b.t - a.t - 0.5) > 0.02) continue; // not contiguous free movement
    errs.push(Math.hypot(a.x + a.vx * 0.5 - b.x, a.z + a.vz * 0.5 - b.z));
  }
  const fightSeconds = Math.max(lastT, 1e-6);
  return { seconds, fightSeconds, dirChangesPerMin: (dirChanges / fightSeconds) * 60, yawRateStd: std(yawRates), speedStd: std(speeds), fracZero: n ? zero / n : NaN, fracMax: n ? max / n : NaN, dirChanges, predErrMedian: q(errs, 0.5), predErrP90: q(errs, 0.9) };
}
