import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { box3 } from '../../core/math';
import { GREAT_TREES } from './build';
import { ascentOf } from './memo';
import { validateAscent } from './validate';

const T = { timeout: 900_000 };
const level = ascentOf(1);
// (split from ascent.test.ts so vitest can run its heavy validations in parallel: CI wall time)

describe('the ascent (buildAscent)', () => {
  it('what rests stays on the ground (mutations): the camp fire up on the sakura\'s trunk; a lantern on a boulder; a sitter on a crate', T, () => {
    const mut = (fn: (l: Level) => void) => {
      const l = structuredClone(level);
      fn(l);
      return validateAscent(l, { order: false });
    };
    const has = (p: string[], re: RegExp) => expect(p.some((q) => re.test(q)), `${re} in:\n${p.join('\n')}`).toBe(true);
    const fire = level.decor.find((d) => d.kind === 'campfire' && d.tag !== 'brazier')!;
    const trunk = level.solids.find((sd) => sd.tag === 'trunk' && Math.hypot((sd.box.min.x + sd.box.max.x) / 2 - GREAT_TREES.sakura.x, (sd.box.min.z + sd.box.max.z) / 2 - GREAT_TREES.sakura.z) < 0.1)!;
    has(mut((l) => Object.assign(l.decor.find((d) => d.id === fire.id)!.pos, { x: GREAT_TREES.sakura.x, z: GREAT_TREES.sakura.z, y: trunk.box.max.y })), new RegExp(`decor ${fire.id} \\(campfire\\).*rests on solid ${trunk.id} \\(trunk\\)`));
    const rock = level.solids.find((sd) => sd.material === 'rock' && sd.box.max.y - sd.box.min.y > 1 && sd.box.max.x - sd.box.min.x > 1.5)!;
    const lantern = level.decor.find((d) => d.kind === 'stoneLantern')!;
    has(mut((l) => Object.assign(l.decor.find((d) => d.id === lantern.id)!.pos, { x: (rock.box.min.x + rock.box.max.x) / 2, z: (rock.box.min.z + rock.box.max.z) / 2, y: rock.box.max.y })), new RegExp(`decor ${lantern.id} \\(stoneLantern.*rests on solid ${rock.id}`));
    const sitter = level.spawns.enemies.find((e) => e.rest === 'sit')!;
    has(
      mut((l) => {
        l.solids.push({ id: 99300, box: box3(sitter.pos.x - 0.5, sitter.pos.y, sitter.pos.z - 0.5, sitter.pos.x + 0.5, sitter.pos.y + 0.8, sitter.pos.z + 0.5), material: 'wood', tag: 'crate', group: 1310 });
        l.spawns.enemies.find((e) => e.id === sitter.id)!.pos.y += 0.8;
      }),
      new RegExp(`enemy ${sitter.id} \\(sitting\\): stands`),
    );
  });
});
