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

  it('bosses and their squads (mutations): an A3 phantom made a blade, the Ronin\'s boss tag removed, an Empress heavy moved out of her group; a sitter on a branch; a kill volume on the path; a fire on water', T, () => {
    const mut = (fn: (l: Level) => void) => {
      const l = structuredClone(level);
      fn(l);
      return validateAscent(l, { order: false });
    };
    const has = (p: string[], re: RegExp) => expect(p.some((q) => re.test(q)), `${re} in:\n${p.join('\n')}`).toBe(true);
    const ronin = level.spawns.enemies.find((e) => e.boss === 'hollowRonin')!;
    const empress = level.spawns.enemies.find((e) => e.boss === 'dragonEmpress')!;
    const ph = level.spawns.enemies.find((e) => e.groupId === ronin.groupId && e.kind === 'ninja')!;
    has(mut((l) => (l.spawns.enemies.find((e) => e.id === ph.id)!.class = 'blade')), /arena A3 .*the boss's group holds .*\(blade\)/);
    has(mut((l) => delete l.spawns.enemies.find((e) => e.id === ronin.id)!.boss), /arena A3 .*the boss spawn is unset/);
    const hv = level.spawns.enemies.find((e) => e.groupId === empress.groupId && e.kind === 'ninja')!;
    has(mut((l) => (l.spawns.enemies.find((e) => e.id === hv.id)!.groupId = 11)), /arena A2 .*1 heavy\(s\) in the boss's group/);
    const sitter = level.spawns.enemies.find((e) => e.rest === 'sit')!;
    has(mut((l) => (l.spawns.enemies.find((e) => e.id === sitter.id)!.pos.y += 4.5)), new RegExp(`enemy ${sitter.id} \\(sitting\\): stands 4\\.\\d`));
    has(mut((l) => l.zones.push({ id: 99201, kind: 'killVolume', box: box3(54, -5, -244, 58, 1.5, -240) })), /path grove: a killVolume zone 99201/);
    has(mut((l) => l.decor.push({ id: 99202, kind: 'campfire', pos: { x: -20, y: 23.7, z: 15.75 }, yaw: 0, scale: 1, seed: 1 })), /decor 99202 \(campfire\).*a fire on water/);
  });
});
