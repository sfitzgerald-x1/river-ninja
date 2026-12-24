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
});
