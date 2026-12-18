// Vine STRANDS (user feedback: "one single strand that wanders down … only on sheer surfaces"): a 0.3–0.5 m climbable
// column flush in a 6 m plain wall — the only way up that face. Attach table per lateral offset (printed: the world's
// strand width depends on it), centring, climb + mantle, A / D, wall runs and jumps along the wall past it.
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import type { MotorMode } from '../shared/player';
import { rig, type InputSpec, type Rig } from './testkit';

const flat = (solids: Solid[]) => (l: Level) => {
  l.terrain = terrainFromFn(-60, -60, 2, 61, 61, () => 0);
  l.rivers = [];
  l.zones = [];
  l.solids = solids;
  l.checkpoints = [];
  l.spawns.enemies = [];
  l.forts = [];
  l.decor = [];
};
/** A 6 m plain wall along X (face toward −Z at z 10) with a `w` m vine strand flush in it at x 0. */
const strandWall = (w: number): Solid[] => [
  { id: 1801, box: box3(-12, 0, 10, -w / 2, 6, 11), material: 'stone' },
  { id: 1802, box: box3(w / 2, 0, 10, 12, 6, 11), material: 'stone' },
  { id: 1803, box: box3(-w / 2, 0, 10, w / 2, 6, 11), material: 'vine', climbable: true },
];
const SPEEDS: [string, InputSpec][] = [
  ['walk', { move: { x: 0, y: 0.4 } }],
  ['run', { down: ['forward'] }],
  ['sprint', { down: ['forward', 'sprint'] }],
];
/** Run (or walk) at the wall from `dx`, jump `gap` m before it, hold forward; stop at the first climb or landing. */
function runJump(w: number, dx: number, input: InputSpec, walk: boolean): { r: Rig; modes: MotorMode[] } {
  const r = rig({ x: dx, y: 0, z: walk ? 8 : 3 }, { level: flat(strandWall(w)) });
  const gap = walk ? 0.4 : 1.2;
  let jumped = false;
  const modes: MotorMode[] = [];
  for (let i = 0; i < 200; i++) {
    let spec: InputSpec = input;
    if (!jumped && r.p.motor.grounded && r.p.pos.z >= 10 - 0.35 - gap) {
      spec = { ...input, down: [...(input.down ?? []), 'jump'], pressed: ['jump'] };
      jumped = true;
    } else if (jumped) spec = { ...input, down: [...(input.down ?? []), 'jump'] };
    r.step(spec);
    if (modes.at(-1) !== r.p.motor.mode) modes.push(r.p.motor.mode);
    if (r.p.motor.mode === 'climb') break;
    if (jumped && r.p.motor.grounded) break;
  }
  return { r, modes };
}

describe('vine strands', () => {
  it('attach table: a run-and-jump attaches whenever the body overlaps the strand (offset ≤ 0.4 m), misses cleanly at 0.6 m', () => {
    const lines: string[] = [];
    for (const w of [0.3, 0.4, 0.5]) {
      const cells: string[] = [];
      for (const dx of [0, 0.2, -0.2, 0.4, -0.4, 0.6, -0.6]) {
        let ok = 0;
        for (const [name, input] of SPEEDS) {
          const { r, modes } = runJump(w, dx, input, name === 'walk');
          const climbed = r.p.motor.mode === 'climb';
          if (climbed) {
            ok++;
            expect(r.p.pos.x, 'centred on the strand').toBeCloseTo(0, 2);
            expect(modes[modes.length - 2]).toBe('air'); // entered from the air
          }
          if (Math.abs(dx) <= 0.4) expect(climbed, `${w} m strand, offset ${dx}, ${name}: ${modes.join('>')}`).toBe(true);
          else {
            expect(climbed, `${w} m strand, offset ${dx}, ${name}`).toBe(false);
            expect(modes.some((m) => m === 'wallSlide' || m === 'wallRun')).toBe(true); // a clean miss: the plain wall's rules
          }
        }
        cells.push(`${dx >= 0 ? '+' : ''}${dx}: ${ok}/3`);
      }
      lines.push(`${w} m strand — ${cells.join(', ')}`);
    }
    console.info(`vine strand attach table (walk / run / sprint):\n  ${lines.join('\n  ')}`);
  });
  it('within 30° of the wall normal: a jump at 25° off the normal attaches too', () => {
    const yaw = (25 * Math.PI) / 180;
    const r = rig({ x: -Math.sin(yaw) * 7, y: 0, z: 10 - 0.35 - Math.cos(yaw) * 7 }, { yaw, level: flat(strandWall(0.4)) });
    let jumped = false;
    for (let i = 0; i < 200 && r.p.motor.mode !== 'climb'; i++) {
      const near = 10 - 0.35 - r.p.pos.z < 1.2;
      r.step(!jumped && near && r.p.motor.grounded ? ((jumped = true), { down: ['forward', 'jump'], pressed: ['jump'], yaw }) : { down: jumped ? ['forward', 'jump'] : ['forward'], yaw });
    }
    expect(r.p.motor.mode).toBe('climb');
  });
  it('W climbs, the top mantles; A / D do nothing sideways (no crawling onto the sheer wall, no flicker); A / D + Space wall-jumps off', () => {
    const { r } = runJump(0.4, 0.2, { down: ['forward'] }, false);
    expect(r.p.motor.mode).toBe('climb');
    for (const sx of [1, -1]) {
      const x0 = r.p.pos.x;
      for (let i = 0; i < 30; i++) {
        r.step({ move: { x: sx, y: 0 } });
        expect(r.p.motor.mode).toBe('climb');
      }
      expect(Math.abs(r.p.pos.x - x0)).toBeLessThan(0.01);
    }
    // A + Space: off the strand with a wall jump
    const climbing = { ...r.p.pos };
    r.step({ move: { x: -1, y: 0 }, down: ['jump'], pressed: ['jump'] });
    expect(r.p.motor.mode).toBe('air');
    expect(r.events('jump').at(-1)?.kind).toBe('wall');
    expect(r.p.vel.z).toBeLessThan(-1); // pushed off the wall
    void climbing;
    // a fresh climb, then the top
    const t = runJump(0.4, 0, { down: ['forward'] }, false).r;
    const seen: MotorMode[] = [];
    const n = t.until(() => t.p.motor.grounded && t.p.pos.y > 5.95, () => {
      if (seen.at(-1) !== t.p.motor.mode) seen.push(t.p.motor.mode);
      return { move: { x: 0, y: 1 } };
    }, 300);
    expect(seen).toContain('mantle');
    expect(n, `topped out (at ${JSON.stringify(t.p.pos)} in ${t.p.motor.mode})`).toBeGreaterThan(0);
  });
  it('a sprinting wall run along the plain wall passes over the strand without snagging or turning into a climb', () => {
    const r = rig({ x: -10, y: 0, z: 5 }, { yaw: Math.PI / 2, level: flat(strandWall(0.4)) });
    const yaw = Math.PI / 2 - 0.5; // camera: forward = +X, the stick angled into the wall (+Z)
    const seen = new Set<MotorMode>();
    let ranPast = false;
    for (let i = 0; i < 200; i++) {
      r.step({ down: ['forward', 'sprint'], yaw: i < 5 ? Math.PI / 2 : yaw });
      seen.add(r.p.motor.mode);
      if (r.p.motor.mode === 'wallRun' && r.p.pos.x > 1) ranPast = true;
      if (r.p.pos.x > 4) break;
    }
    expect(seen.has('wallRun')).toBe(true);
    expect(seen.has('climb')).toBe(false);
    expect(ranPast, 'the run carried past the strand').toBe(true);
  });
  it('a jump along the wall (glancing) past the strand does not grab it', () => {
    const r = rig({ x: -6, y: 0, z: 9.3 }, { yaw: Math.PI / 2, level: flat(strandWall(0.4)) });
    const yaw = Math.PI / 2 - 0.25; // along the wall, slightly into it
    let jumped = false;
    const seen = new Set<MotorMode>();
    for (let i = 0; i < 120; i++) {
      const press = !jumped && r.p.pos.x > -3 && r.p.motor.grounded;
      if (press) jumped = true;
      r.step(press ? { down: ['forward', 'jump'], pressed: ['jump'], yaw } : { down: jumped ? ['forward', 'jump'] : ['forward'], yaw });
      seen.add(r.p.motor.mode);
      if (r.p.pos.x > 3) break;
    }
    expect(seen.has('climb')).toBe(false);
    expect(r.p.pos.x).toBeGreaterThan(2);
  });
});
