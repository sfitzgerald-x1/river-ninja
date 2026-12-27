import { beforeAll, expect, it } from 'vitest';
import { FIXED_DT, type EnemySpawn, type Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { distXZ } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { GameEye } from '../combat/fighter';
import { HEAVY, MOVE } from '../shared/tuning';
import { HEAVY_ATTACKS } from './heavy';
import { at, setup, setupReal } from './testkit';

let level: Level, knight: EnemySpawn;
beforeAll(() => {
  const journey = buildJourney(1);
  const guards = journey.spawns.enemies.filter(e => e.id === 2438);
  expect(guards).toHaveLength(1);
  knight = guards[0];
  // Keep the actual heightfield, roof, stone and approach; no need to index the whole valley for every roll.
  level = { ...journey, solids: journey.solids.filter(s => s.box.max.x >= -61 && s.box.min.x <= -28 && s.box.max.z >= 644 && s.box.min.z <= 680) };
}, 180000);

it('winter cave: the guard shows himself at the bend, follows to the mouth and goes back to the stone', () => {
  const w = setup([knight], at(-37, 66.5, 658), level);
  const h = w.heavies[0], p = w.player;
  expect(h.maxHp()).toBe(HEAVY.hp);
  w.run(1);
  expect(w.events('awareness', e => e.level === 'alert')).toHaveLength(0);
  p.pos = at(-39, 66.5, 666);
  w.step();
  const alert = w.events('awareness', e => e.level === 'alert')[0];
  expect(alert).toBeDefined(); // the knight's alert sounds heavy-roar
  expect(w.sim.physics.lineOfSight(at(-39, 68, 666), at(h.pos.x, 68, h.pos.z))).toBe(true);
  const range = distXZ(h.pos, p.pos);
  expect(range).toBeGreaterThan(8);
  let closest = Infinity;
  const lead = (x: number, z: number, seconds: number, until: number) => {
    for (let n = 0; n < seconds * 60; n++) {
      p.pos = at(x, 66.5, z);
      w.step();
      closest = Math.min(closest, h.pos.z);
      if (distXZ(h.pos, p.pos) <= until) break;
    }
  };
  lead(-37, 666, 10, 3.5);
  lead(-37, 656, 12, 2.5);
  lead(-37, 643, 25, 0);
  const back = distXZ(h.pos, knight.pos);
  console.log(`[cave] alert=${range.toFixed(2)}m nearest z=${closest.toFixed(2)} home=${back.toFixed(2)}m`);
  expect(closest).toBeLessThan(662);
  expect(closest).toBeGreaterThanOrEqual(knight.guardBox!.min.z);
  expect(back).toBeLessThan(0.6);
}, 60000);

it('winter cave: four grounded rolls answer every stroke under the 4.3 m wide, 3.8 m high lintel', () => {
  const landed: string[] = [], failures: string[] = [];
  let rolls = 0, marked = 0, lens = Infinity;
  for (const kind of ['cleave', 'sweep', 'thrust', 'shove'] as const) {
    const def = HEAVY_ATTACKS[kind];
    for (const dir of [null, 'left', 'right', 'forward', 'back'] as const) {
      const feet = at(-37, 66.5, 659);
      const gap = kind === 'thrust' ? 5 : kind === 'shove' ? 1.8 : 2.2;
      const w = setupReal([{ ...knight, pos: at(-37, 66.5, 659 + gap), yaw: Math.PI }], feet, level);
      const h = w.heavies[0], p = w.player;
      const eye = new GameEye(w.sim.physics, p);
      w.step();
      expect(h.debugStartAttack(kind, w.ctx())).toBe(true);
      const press = Math.round(def.telegraph / FIXED_DT) - Math.ceil(MOVE.dodgeIFrameStart / FIXED_DT) - 1;
      let rolled = false;
      for (let n = 0; n < Math.ceil((def.telegraph + def.active + 0.3) / FIXED_DT); n++) {
        // Look along the wall on the first frame. The rock pulls the camera in; the HUD must take over.
        const input = eye.see(dir && n === press ? scriptedInput([dir], ['dodge']) : scriptedInput([], [], [], n === 0 ? Math.PI / 2 : 0));
        input.aspect = 16 / 9;
        input.fovY = eye.cam.fov * Math.PI / 180;
        if (n === press) expect(p.view().grounded).toBe(true);
        w.step(input);
        if (n === 0) {
          lens = Math.min(lens, distXZ(p.pos, input.cameraPos));
          if (h.view().telegraph && h.view().signHidden) marked++;
        }
        if (p.view().anim === 'dodge') rolled = true;
        if (h.pos.y + 2 > 70.3 || !w.sim.physics.isFree(bodyBox({pos: at(h.pos.x, h.pos.y + 0.02, h.pos.z), height: 2, radius: 0.5}))) failures.push(`${kind}/${dir}: body`);
      }
      const hit = w.events('hit', e => e.attackerId === h.id && e.targetId === p.id).length > 0;
      if (!dir && hit) landed.push(kind);
      if (dir && rolled) rolls++;
      if (dir && hit) failures.push(`${kind}/${dir}`);
      expect(h.view().signHidden).not.toBe(true);
    }
  }
  console.log(`[cave] controls=${landed} rolls=${rolls} failures=${failures.slice(0, 8)} hidden marks=${marked}/20 lens=${lens.toFixed(2)}m`);
  expect(landed).toHaveLength(4);
  expect(failures).toEqual([]);
  expect(rolls).toBe(16);
  expect(marked).toBe(20);
  expect(lens).toBeLessThan(2.2);
}, 90000);
