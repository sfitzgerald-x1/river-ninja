// The real player code and the real figure side by side: his steps are heard when his feet come down, not by a clock.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Scene } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FIXED_DT, type Action, type Level } from '../../core/contract';
import { createListener, type FootDown } from '../../audio/listen';
import { emptyInput } from '../../core/input';
import { box3, v3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { terrainFromFn } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { components } from '../../game/registry';
import { isEnemyActor } from '../../mechanics/shared/enemy';
import { InkCharacterRenderer } from '../../render/characters';

beforeAll(async () => {
  const fs = await import('node:' + 'fs/promises');
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(async (url) => {
    const bytes: Uint8Array = await fs.readFile('public' + url);
    return new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '');
  });
});
afterAll(() => vi.restoreAllMocks());

const plain = (more: Partial<Level> = {}): Level => ({
  ...makeTestLevel(), solids: [], zones: [], rivers: [], decor: [], paths: [], forts: [], falls: [],
  terrain: terrainFromFn(-60, -60, 4, 91, 91, () => 0), spawns: { ...makeTestLevel().spawns, player: v3(100, 0, 0), playerYaw: 0, enemies: [] }, ...more,
});
const wet: Partial<Level> = { rivers: [{ points: [{ x: 100, y: -50 }, { x: 100, y: 290 }], widths: [60, 60], surfaceY: [0.5, 0.5], flow: 0 }] };
const thick: Partial<Level> = { zones: [{ id: 1, kind: 'thicket', dense: true, box: box3(60, -2, -50, 140, 12, 290) }] };

const CASES: [string, Partial<Level>, number, Action[]][] = [
  ['walk', {}, 0.4, []],
  ['run', {}, 1, []],
  ['sprint', {}, 1, ['dodge']],
  ['sneak', {}, 1, ['sneak']],
  ['wade', wet, 1, []],
  ['wade slowly', wet, 0.4, []],
  ['thick growth', thick, 1, []],
  ['thick growth, sneaking', thick, 1, ['sneak']],
  ['charged sword', {}, 1, ['attack']],
];

/** Steps a second between 3 s and 8 s of moving: by the simulation's event, by his feet as drawn, and as the sound plays them. */
interface Pace { event: number; feet: number; heard: number; speed: number; anim: string }

async function pace(more: Partial<Level>, stick: number, keys: Action[]): Promise<Pace> {
  const level = plain(more), sim = new Sim(level), player = components.createPlayer(sim, level);
  const renderer = new InkCharacterRenderer(), scene = new Scene();
  renderer.init(scene);
  renderer.attach(sim.events, () => sim.time);
  await renderer.ready;
  const contacts = scene.userData.snowContacts as Map<number, readonly FootDown[]>;
  const ears = createListener({ level, physics: sim.physics, playerId: () => player.id });
  const n = { event: 0, feet: 0, heard: 0 }, anims = new Set<string>();
  const counts = (): boolean => sim.time > 3 && sim.time <= 8;
  sim.events.on('footstep', (e) => {
    if (e.id !== player.id || !counts()) return;
    n.event++;
    if (ears.hear('footstep', e)) n.heard++;
  });
  let from = 0;
  for (let k = 0; k < 480; k++) {
    const i = emptyInput();
    i.move = { x: 0, y: stick };
    i.aimDir = v3(0, 0, 1);
    for (const key of keys) {
      i.down[key] = true;
      i.held[key] = (k + 1) * FIXED_DT;
      i.pressed[key] = k === 0;
    }
    sim.step(i, FIXED_DT);
    const v = player.view();
    renderer.sync([v], FIXED_DT, sim.time);
    ears.look(v, true);
    const down = contacts.get(player.id) ?? [];
    if (counts()) for (const foot of down) if (!foot.landing) {
      n.feet++;
      if (ears.tread(v)) n.heard++;
    }
    if (k === 180) from = v.pos.z;
    if (k > 180) anims.add(v.motorAnim ?? v.anim);
  }
  renderer.dispose();
  return { event: n.event / 5, feet: n.feet / 5, heard: n.heard / 5, speed: (player.view().pos.z - from) / (299 / 60), anim: [...anims].join('+') };
}

describe('his steps', () => {
  const by = new Map<string, Pace>();
  it.each(CASES)('%s: as many are heard as his feet make', async (name, more, stick, keys) => {
    const p = await pace(more, stick, keys);
    by.set(name, p);
    console.log(`STEPS ${name}: ${p.speed.toFixed(1)} m/s, ${p.anim}; event ${p.event.toFixed(1)} a second, feet ${p.feet.toFixed(1)}, heard ${p.heard.toFixed(1)}`);
    expect(p.feet, 'he moves').toBeGreaterThan(1);
    expect(p.heard).toBe(p.feet);
  });

  // (the user: "when foot steps are slowed (water or thick foliage) that the step sound slows the same rate")
  it('what slows him slows them: in water, in thick growth and with the charged sword', () => {
    const run = by.get('run')!;
    for (const name of ['wade', 'thick growth']) {
      const p = by.get(name)!;
      expect(p.speed / run.speed, `${name}: he is slower`).toBeLessThan(0.7);
      expect(p.heard / run.heard, name).toBeLessThan(0.7);
    }
    expect(by.get('charged sword')!.heard, 'charged sword').toBeLessThan(by.get('walk')!.heard * 0.8);
  });

  it('a knight who walks up is heard with every boot he sets down, and with nothing else: he says no step himself', async () => {
    const level = plain({ spawns: { ...plain().spawns, enemies: [{ id: 501, kind: 'ninja', class: 'heavy', pos: v3(100, 0, 14), yaw: Math.PI, groupId: 1 }] } });
    const sim = new Sim(level), player = components.createPlayer(sim, level), renderer = new InkCharacterRenderer(), scene = new Scene();
    components.spawnSome(sim, level, level.spawns.enemies);
    renderer.init(scene);
    renderer.attach(sim.events, () => sim.time);
    await renderer.ready;
    const knight = sim.actors.filter(isEnemyActor).find((a) => a.id === 501)!, contacts = scene.userData.snowContacts as Map<number, readonly FootDown[]>;
    const ears = createListener({ level, physics: sim.physics, playerId: () => player.id, seen: (id) => sim.actors.find((a) => a.id === id)?.view() });
    let said = 0;
    sim.events.on('footstep', (e) => { if (e.id === 501) said++; });
    const at: number[] = [], drawn: number[] = [], names = new Set<string | undefined>(), from = knight.pos.z;
    for (let k = 0; k < 240; k++) {
      if (k === 10) knight.notice(sim.context(emptyInput(), FIXED_DT), { ...player.pos }, 'hit');
      sim.step(emptyInput(), FIXED_DT);
      renderer.sync(sim.actors.map((a) => a.view()), FIXED_DT, sim.time);
      for (const [i, foot] of (contacts.get(501) ?? []).entries()) {
        if (i > 0 && foot.landing) continue; // (both feet after a leap: one step, as in `createAudio`)
        const step = ears.stamp(501, foot);
        if (foot.landing && !step) drawn.push(k); // (the renderer lets him touch down as it draws him for the first time)
        else {
          names.add(step?.name);
          at.push(k);
        }
      }
    }
    renderer.dispose();
    console.log(`STEPS of a knight: ${at.length} over ${(from - knight.pos.z).toFixed(1)} m, on steps ${at.join(' ')}`);
    expect(from - knight.pos.z, 'm he walks').toBeGreaterThan(3);
    expect(at.length).toBeGreaterThanOrEqual(5);
    expect([...names]).toEqual(['heavy-step-earth']);
    expect(drawn.length, 'silent once').toBe(1);
    expect(drawn[0], '… and that as he appears: in one of the first pictures').toBeLessThanOrEqual(2);
    expect(said, 'heavy.ts says his steps now: he would be heard twice').toBe(0);
  });

  it('over a stream every step he makes on the water is heard, however few pictures are drawn; the wading ones come from his feet', () => {
    const deep = (z: number): number => (Math.abs(z - 60) <= 8 ? -0.7 : 0);
    const stream: Partial<Level> = { terrain: terrainFromFn(-60, -60, 4, 91, 91, (_, z) => deep(z)), rivers: [{ points: [{ x: 60, y: 60 }, { x: 140, y: 60 }], widths: [18, 18], surfaceY: [-0.1, -0.1], flow: 0 }] };
    let on = 0, waded = 0;
    for (let every = 1; every <= 8; every++) for (let start = 0; start < 4; start++) {
      const level = plain({ ...stream, spawns: { ...plain().spawns, player: v3(100, 0, start * 0.6) } });
      const sim = new Sim(level), player = components.createPlayer(sim, level);
      const skimming = (): boolean => (player.view().motorAnim ?? player.view().anim) === 'waterSkim';
      const ears = createListener({ level, physics: sim.physics, playerId: () => player.id, overWater: skimming });
      ears.look(player.view(), true);
      sim.events.on('footstep', (e) => {
        if (e.id !== player.id || e.surface !== 'water') return;
        const skims = skimming(), cue = ears.hear('footstep', e);
        expect(cue?.name ?? null, `every ${every}, start ${start}, z ${e.pos.z.toFixed(2)}, y ${e.pos.y.toFixed(2)}`).toBe(skims ? 'step-skim' : null);
        if (skims) on++;
        else waded++;
      });
      for (let k = 0; k < 480 && player.view().pos.z < 75; k++) {
        const i = emptyInput();
        i.move = { x: 0, y: 1 };
        i.aimDir = v3(0, 0, 1);
        i.down.dodge = true;
        i.held.dodge = (k + 1) * FIXED_DT;
        i.pressed.dodge = k === 0;
        sim.step(i, FIXED_DT);
        if (k % every === 0) ears.look(player.view(), true);
      }
      expect(player.view().pos.z, 'he gets across').toBeGreaterThanOrEqual(75);
    }
    console.log(`STEPS over a stream, 32 crossings: ${on} on the water, ${waded} in it`);
    expect(on).toBeGreaterThan(100);
  });
});
