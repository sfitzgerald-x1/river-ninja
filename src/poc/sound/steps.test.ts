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
import { denseDepth } from '../../mechanics/shared/growth';
import { hides } from './hides';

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
      for (const foot of contacts.get(501) ?? []) {
        const step = ears.stamp(501, foot);
        if (foot.landing && !step) drawn.push(k); // (the renderer lets him touch down as it draws him for the first time)
        else {
          names.add(step?.name);
          at.push(k);
        }
      }
    }
    const walked = from - knight.pos.z;
    // and he falls, by the real physics, as far as in his leaps in the garden
    const landed: number[] = [], drops: number[] = [];
    for (let k = 0; k < 300; k++) {
      if (k === 60 || k === 160) knight.pos.y += k === 60 ? 1.2 : 4.7;
      sim.step(emptyInput(), FIXED_DT);
      renderer.sync(sim.actors.map((a) => a.view()), FIXED_DT, sim.time);
      const down = (contacts.get(501) ?? []).filter((c) => c.landing);
      if (!down.length) continue;
      drops.push(down[0].drop ?? -1);
      const c = ears.stamp(501, down[0]);
      if (c) landed.push(c.gain);
    }
    console.log(`FALLS of a knight: ${drops.map((d) => d.toFixed(2)).join(' ')} m, gains ${landed.map((g) => g.toFixed(2)).join(' ')}`);
    expect(landed, 'two falls, two landings').toHaveLength(2);
    expect(landed[1], 'the higher one is louder').toBeGreaterThan(landed[0] * 1.5);
    renderer.dispose();
    console.log(`STEPS of a knight: ${at.length} over ${walked.toFixed(1)} m, on steps ${at.join(' ')}`);
    expect(walked, 'm he walks').toBeGreaterThan(3);
    expect(at.length).toBeGreaterThanOrEqual(5);
    expect([...names]).toEqual(['heavy-step-earth']);
    expect(drawn.every((k) => k <= 2), 'silent only as he appears, in one of the first pictures').toBe(true);
    expect(said, 'heavy.ts says his steps now: he would be heard twice').toBe(0);
  });

  it('it rustles exactly where he would be hidden if he crouched: not at a fern beside the path, not in a bush that hides nobody, but in a thicket, in tall grass and in dense growth; and never on a path', () => {
    const plant = (tag: string, x: number, z: number, scale = 1) => ({ id: 1, kind: 'grass', tag, pos: v3(x, 0, z), yaw: 0, scale, seed: 1 }) as Level['decor'][number];
    const zone = (id: number, kind: 'grass' | 'thicket', z: number, dense?: true) => ({ id, kind, dense, box: box3(104, -1, z, 110, 2, z + 8) }) as Level['zones'][number];
    const level = plain({
      paths: [{ id: 'trail', points: [v3(100, 0, -20), v3(100, 0, 120)], width: 3, surface: 'earth' }],
      decor: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].flatMap((i) => [plant('fern', 101.2, 5 + i), plant('shrub', 101.9, 5 + i * 2, 1.6), plant('bush', 107, 80 + i, 2.5), ...[20, 40, 60].map((z) => plant('fern', 107, z + i * 0.8)), plant('fern', 100, 100 + i)]),
      zones: [zone(1, 'thicket', 20), zone(2, 'grass', 40), zone(3, 'thicket', 60, true), { id: 4, kind: 'thicket', dense: true, box: box3(96, -1, 100, 104, 2, 110) } as Level['zones'][number], zone(5, 'thicket', 130, true)],
    });
    const sim = new Sim(level), hidden = (p: { x: number; y: number; z: number }) => hides(sim, p);
    const heard = (x: number, from: number, to: number): number => {
      const ears = createListener({ level, physics: sim.physics, playerId: () => 1, hides: hidden, growth: (p: { x: number; y: number; z: number }) => denseDepth(sim, p) } as never);
      let n = 0;
      for (let z = from; z <= to; z += 0.14) if (ears.brush({ pos: v3(x, 0, z), anim: 'run' })) n++;
      return n;
    };
    expect(heard(100.6, 0, 30), 'on the path, ferns and shrubs beside it').toBe(0);
    expect(heard(107, 76, 94), 'big bushes that hide nobody').toBe(0);
    expect(heard(100, 95, 115), 'a zone that hides reaches over the path').toBe(0);
    expect(heard(107, 126, 142), 'bare ground in a zone that hides').toBe(0);
    for (const [what, z] of [['thicket', 20], ['tall grass', 40], ['dense growth', 60]] as const) expect(heard(107, z - 4, z + 12), what).toBeGreaterThanOrEqual(5);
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
