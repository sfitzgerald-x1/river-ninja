import { describe, expect, it } from 'vitest';
import { WaveTrack } from './sakuraWave';
import type { PetalWaveView } from '../../core/contract';

const wave = (): PetalWaveView => ({
  phase: 'roll',
  from: { x: 4, y: 0, z: 8 }, yaw: 0, t: 2, dist: 5, width: 12, height: 2.8, thick: 1.5, lead: 2,
  strips: [-.75, -.25, .25, .75].map(u => ({ u, at: u * 6, floor: 3 + u, live: true })),
});

describe('the crescent follows the live wave, not the caster', () => {
  it('keeps the fallen leaves after the autumn caster vanishes, then resets to blossom', () => {
    const track = new WaveTrack();
    track.sample(wave(), 0, true);
    expect(track.sample(undefined, .6)?.autumn).toBe(true);
    expect(track.sample(wave(), .1)?.autumn).toBe(false);
  });
  it('puts both tips ahead and the body behind the front, including on a rotated slope', () => {
    const track = new WaveTrack(), w = wave();
    const a = track.sample(w, 0)!;
    expect(a.strips[0]).toMatchObject({ x: -.5, y: 3.75, z: 13.375, broken: -1 });
    expect(a.strips[1].z).toBe(12.375);
    expect(a.strips[3].z).toBe(a.strips[0].z);
    w.yaw = Math.PI / 2; w.dist = .2;
    const b = track.sample(w, 0)!;
    expect(b.depth).toBe(.2);
    expect(b.strips[0].x).toBeCloseTo(5.225);
    expect(b.strips[0].z).toBeCloseTo(12.5);
  });
  it('shows all 18 metres at knee height early in the short warning, then tracks the real rise', () => {
    const track = new WaveTrack(), w = wave();
    w.phase = 'swell'; w.width = 18; w.lead = 3; w.t = .12; w.dist = 0; w.height = .085;
    const cue = track.sample(w, 0)!;
    expect(cue.width).toBe(18); expect(cue.arc.lead).toBe(3);
    expect(cue.height).toBeGreaterThan(.45); expect(cue.height).toBeLessThanOrEqual(.5);
    w.phase = 'rise'; w.height = .62; w.t = .72;
    expect(track.sample(w, 0)!.height).toBe(.62);
  });
  it('leaves a broken strip at the wall, freezes on pause, retires the carpet and resets', () => {
    const track = new WaveTrack(), w = wave();
    const tip = track.sample(w, 0)!.strips[0];
    w.strips[3].live = false; w.dist += 1; w.t += .1;
    track.sample(w, .1); track.sample(w, 0);
    expect(tip).toMatchObject({ z: 13.375, broken: 0 });
    expect(track.sample(undefined, .1)!.strips[1].broken).toBeCloseTo(.1);
    expect(track.sample(undefined, 1.5)).toBeNull();
    expect(track.sample(wave(), 0)!.strips[0].broken).toBe(-1);
    track.clear(); expect(track.sample(undefined, .01)).toBeNull();
  });
});
