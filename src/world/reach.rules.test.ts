// THE REACH RULES READ THE SHARED TABLE (the lead's ruling on the long-jump audit, 37eafabe):
//  - THE MIRROR: `reachHop` (the containment flood's hop, per kit) equals the motor's air table in
//    src/mechanics/shared/motorReach.ts — ≤ 2 m higher within the table's reach at + 2 m, lower within its reach at − 2 m,
//    without Phase and with it; the kick chain's budget (7.5 m within 14 m) stays the captain's named constant.
//  - THE TWINS: the build rules sized to `BUILD_REACH` (22 m) keep their radius (no ground moves); each is judged on the
//    built level at the kit's reach by `buildRuleTwins`, and every place it fails is a NAMED EXPECTED FINDING below — by
//    layout, seed, rule and place — for the movement coder to try and the lead to rule. A new finding, or one gone, fails.
//  Default: seed 1, both layouts; the long form (`JOURNEY_LONG=1`): the 12 seeds, both layouts.
import { describe, expect, it } from 'vitest';
import { airReach, airReachPhase } from '../mechanics/shared/motorReach';
import { buildAscent, RELIEF_OF } from './ascent/build';
import { buildJourney } from './ascent/journey';
import { longForm } from './journey/mode';
import { buildRuleTwins, CONTAIN, KIT_BASE, KIT_PHASE, reachHop, type ReachFinding } from './relief';
import { jz } from './stretch';

/** the named expected findings, by `<layout> <seed>` (generated from the long form; each line as `fmt` prints it) */
const EXPECTED = (Object.values(import.meta.glob('./reach.rules.findings.json', { eager: true, import: 'default' }))[0] ?? {}) as Record<string, string[]>;

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1];
const RUNUPS = [0, 2, 4, 8, 14];
const base = (rise: number) => Math.max(...RUNUPS.map((ru) => airReach(ru, rise, 'solid', 'max')));
const phase = (rise: number) => Math.max(base(rise), airReachPhase(rise, 'solid', 'max'));

describe('the reach rules read the shared table', () => {
  it('reachHop mirrors motorReach per kit', () => {
    const b = reachHop(KIT_BASE);
    const p = reachHop(KIT_PHASE);
    expect(b.levelH).toBeCloseTo(Math.max(CONTAIN.reachH, base(CONTAIN.levelRise)), 2);
    expect(b.dropH).toBeCloseTo(Math.max(CONTAIN.reachH, base(-2)), 2);
    expect(p.levelH).toBeCloseTo(Math.max(CONTAIN.reachH, phase(CONTAIN.levelRise)), 2);
    expect(p.dropH).toBeCloseTo(Math.max(CONTAIN.reachH, phase(-2)), 2);
    // (the twins' radii: the level reach and the perch's drop, per kit)
    expect(KIT_BASE.airAny(0, 'solid')).toBeCloseTo(base(0), 2);
    expect(KIT_PHASE.airAny(0, 'solid')).toBeCloseTo(phase(0), 2);
    console.log(`REACH HOP base: level ${b.levelH.toFixed(2)} m, drop ${b.dropH.toFixed(2)} m; phase: level ${p.levelH.toFixed(2)} m, drop ${p.dropH.toFixed(2)} m; twins: level ${base(0).toFixed(2)} / ${phase(0).toFixed(2)} m`);
  });
});

const fmt = (f: ReachFinding) =>
  `${f.rule} [${f.kit}] launch (${f.launch.x.toFixed(1)}, ${f.launch.y.toFixed(1)}, ${f.launch.z.toFixed(1)}) → target (${f.target.x.toFixed(1)}, ${f.target.y.toFixed(1)}, ${f.target.z.toFixed(1)}) ${f.dist.toFixed(1)} m${f.beyondBuild ? '' : ' (within the build radius)'}${f.id !== undefined ? ` #${f.id}` : ''}; launch reached: ${f.launchReach}${f.plausible ? '; PLAUSIBLE by the table' : ''}`;

describe("the build rules' twins at the kit's reach", () => {
  for (const kind of ['today', 'journey'] as const)
    for (const seed of SEEDS)
      it(`${kind} seed ${seed}`, { timeout: 2_400_000 }, () => {
        const level = kind === 'today' ? buildAscent(seed) : buildJourney(seed);
        const info = RELIEF_OF.get(level)!;
        expect(info, 'the build record').toBeTruthy();
        const found = buildRuleTwins(level, info.layout, info, kind === 'journey' ? (z) => jz(z, level) : undefined);
        const lines = found.map(fmt).sort();
        const by = (r: string) => found.filter((f) => f.rule === r).length;
        const beyond = found.filter((f) => f.beyondBuild);
        console.log(`TWINS ${kind} seed ${seed}: ${beyond.length} findings beyond the build radius (planting ${beyond.filter((f) => f.rule === 'planting').length}, tight valley ${beyond.filter((f) => f.rule === 'tight valley line').length}; by the launch: foot ${beyond.filter((f) => f.launchReach === 'foot').length}, chain ${beyond.filter((f) => f.launchReach === 'chain').length}, phase ${beyond.filter((f) => f.launchReach === 'phase').length}, none ${beyond.filter((f) => f.launchReach === 'none').length}); within it ${found.length - beyond.length}; plausible by the table ${beyond.filter((f) => f.plausible).length} (reached on foot ${beyond.filter((f) => f.plausible && f.launchReach === 'foot').length}); buttress / up-gap ${by('buttress top') + by('up-gap wall')} (raised vertices ${info.cliffRaised?.length ?? 'none: roughenCliffs is not called'})`);
        for (const l of lines) console.log(`FINDING ${kind} ${seed}: ${l}`);
        // (the named expected findings: a new one, or one gone, fails — the movement coder tries them, the lead rules)
        expect(lines).toEqual(EXPECTED[`${kind} ${seed}`] ?? []);
      });
});
