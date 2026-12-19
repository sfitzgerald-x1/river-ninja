import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { box3 } from '../../core/math';
import { classOfSpawn } from './arenas';
import { ascentOf } from './memo';
import { validateAscent } from './validate';

const T = { timeout: 900_000 };
const level = ascentOf(1);
const ofClass = (l: Level, c: string) => l.spawns.enemies.filter((e) => e.kind === 'ninja' && classOfSpawn(e) === c);
// (split from ascent.test.ts so vitest can run its heavy validations in parallel: CI wall time)

describe('the ascent (buildAscent)', () => {
  it('stage 1.1b boundary rules (mutations): an 8 m screen by a deck, a climbable pine by the cut, a deck 10 m from the hard line, a 6 m roof beside a deck, a narrow entrance, a shrine bell by a wall, an archer off level ground', T, () => {
    const mut = (fn: (l: Level) => void) => {
      const l = structuredClone(level);
      fn(l);
      return validateAscent(l, { order: false });
    };
    const has = (p: string[], re: RegExp) => expect(p.some((q) => re.test(q)), `${re} in:\n${p.join('\n')}`).toBe(true);
    // an 8 m timber screen 4 m from A1's central platform: a reachable top far above every deck
    has(mut((l) => l.solids.push({ id: 99101, box: box3(-9.8, 5.4, -146, -8.3, 14, -139), material: 'wood', tag: 'palisade' })), /arena A1: solid 99101 \(palisade\) — a reachable top 8\.0 m/);
    // a climbable pine 6 m from A1's seal on the arena's side
    const s1 = level.forts[0].seal![0];
    has(mut((l) => l.solids.push({ id: 99102, box: box3((s1.min.x + s1.max.x) / 2 - 0.3, s1.min.y - 1, s1.min.z - 6.3, (s1.min.x + s1.max.x) / 2 + 0.3, s1.min.y + 6, s1.min.z - 5.7), material: 'wood', tag: 'trunk', climbable: true, shape: 'cylinder' })), /arena A1: climbable solid 99102 \(trunk\) 5\.7 m from the hard line/);
    // a 4.2 m deck 10 m in front of A1's seal
    has(mut((l) => l.solids.push({ id: 99103, box: box3(-39.2, 5.4, s1.min.z - 12.4, -36.8, s1.min.y + 4.2, s1.min.z - 10), material: 'wood', tag: 'crate', group: 101 })), /arena A1: solid 99103 \(crate\) stands 4\.2 m 10\.0 m from the hard line/);
    // a 6 m roof beside A2's 3 m dais (2 m off it)
    has(mut((l) => l.solids.push({ id: 99104, box: box3(-17.6, 23.4, 12, -14.6, 30, 15), material: 'roof', tag: 'roof' })), /arena A2: solid 99104 \(roof\) — a reachable top 6\.0 m over the floor on the pad/);
    // A1's entrance narrowed to 2 m
    has(
      mut((l) => {
        const g = l.forts[0].gate!;
        g.min.z += 0.6;
        g.max.z -= 0.6;
      }),
      /arena A1 .*the entrance door is 2\.0 × 4\.0 m/,
    );
    has(mut((l) => (l.forts[1].shrine = { x: -4.5, y: 24.02, z: 15 })), /arena A2 .*the shrine bell is within 3 m of solid/);
    const arch = ofClass(level, 'archer').find((e) => e.pos.x < -35 && e.pos.z < -85)!;
    has(
      mut((l) => {
        const a = l.spawns.enemies.find((e) => e.id === arch.id)!;
        a.pos = { ...a.pos, x: -41.0 };
      }),
      new RegExp(`archer ${arch.id}: its post is not a level 2 × 1\\.5 m surface`),
    );
  });
});
