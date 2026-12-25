// DENSE GROWTH, the player's half of its stealth (user: "you can use stealth effectively in it"): what he publishes in it.
// How far off he is seen goes by his gait, a run and a roll begun inside are heard further, an attack reveals him as in a
// thicket, and the HUD calls him hidden only while he sneaks. Outside it nothing changes.
import { describe, expect, it } from 'vitest';
import type { Action, Level, Zone } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { FIXED_DT } from '../../core/contract';
import { box3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { terrainFromFn } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { createCombatKit } from '../combat';
import { at, flatLevel, setupReal, spawn, zone } from '../enemies/testkit';
import { STEALTH, STEEP } from '../shared/tuning';
import { createPlayer } from './index';

type Kind = 'dense' | 'thicket' | 'open';
/** `edit` shapes the level BEFORE the simulation is built from it (its physics copies the ground and the zones then). */
function world(kind: Kind, edit: (L: Level) => void = () => {}, spawn: { x: number; y: number; z: number } = { x: 0, y: 0, z: 0 }) {
  const L: Level = makeTestLevel();
  L.solids.length = 0;
  L.spawns.enemies = [];
  const Q = L as unknown as Record<string, unknown>;
  for (const k of ['zones', 'rivers', 'forts', 'decor', 'checkpoints']) Q[k] = [];
  Q.terrain = terrainFromFn(-60, -60, 5, 25, 25, () => 0);
  if (kind !== 'open') Q.zones = [{ id: 1, kind: 'thicket', box: box3(-20, -1, -20, 20, 8, 40), ...(kind === 'dense' ? { dense: true } : {}) } as Zone];
  edit(L);
  const kit = createCombatKit(), sim = new Sim(L), p = createPlayer({ spawn, yaw: 0, combat: kit.combat });
  sim.add(p);
  const step = (down: Action[], n: number, pressed: Action[] = [], walk = false): void => {
    for (let i = 0; i < n; i++) {
      const inp = scriptedInput(down, i === 0 ? pressed : [], [], 0);
      if (walk) inp.move = { x: 0, y: 0.4 };
      sim.step(inp, FIXED_DT);
    }
  };
  step([], 90); // (the spawn-in)
  return { p, step, sim, kit };
}
const D = STEALTH.dense;

describe('dense growth: what the player publishes', () => {
  it('hidden at every gait, seen from as far as that gait gives away; a run is heard at 12 m', () => {
    const w = world('dense');
    expect(w.p.stealth()).toMatchObject({ hidden: true, hiddenRange: D.seenWalk, noiseRadius: 0 }); // (standing)
    w.step(['forward', 'sneak'], 90);
    expect(w.p.stealth()).toMatchObject({ sneaking: true, hidden: true, hiddenRange: D.seenSneak, noiseRadius: 0 });
    w.step(['forward'], 90, [], true);
    expect(w.p.stealth()).toMatchObject({ sneaking: false, hidden: true, hiddenRange: D.seenWalk, noiseRadius: STEALTH.noiseWalk });
    w.step(['forward'], 90);
    expect(w.p.stealth()).toMatchObject({ hidden: true, hiddenRange: D.seenRun, noiseRadius: D.noiseRun });
    w.step(['forward', 'sprint'], 90);
    expect(w.p.stealth()).toMatchObject({ hidden: true, hiddenRange: D.seenRun, noiseRadius: D.noiseRun });
  });
  it('a standing or alerted roll begun inside dense growth is seen and heard as a run; an unalerted crouched stealth roll stays quiet and seen as a sneak', () => {
    const roll = (kind: Kind, keys: Action[], alerted = false) => {
      const w = world(kind);
      if (alerted) w.p.body.enemiesAlerted = true;
      w.step(keys, 60);
      if (alerted) w.p.body.enemiesAlerted = true;
      w.step(keys, 6, ['dodge']);
      return w.p.stealth();
    };
    // Standing roll in dense growth: still seen and heard as a run (12 m)
    expect(roll('dense', ['forward'])).toMatchObject({ sneaking: false, hiddenRange: D.seenRun, noiseRadius: D.noiseRun });
    const openStand = roll('open', ['forward']);
    expect(openStand.noiseRadius).toBe(STEALTH.noiseRun);
    expect(openStand.hiddenRange).toBeUndefined();
    // Unalerted crouched stealth roll (user, 25 Dec): stays quiet (0 m) and seen as a sneak (2.5 m)
    expect(roll('dense', ['forward', 'sneak'])).toMatchObject({ sneaking: true, hiddenRange: D.seenSneak, noiseRadius: STEALTH.noiseSneak });
    const openStealth = roll('open', ['forward', 'sneak']);
    expect(openStealth.noiseRadius).toBe(STEALTH.noiseSneak);
    expect(openStealth.sneaking).toBe(true);
  });
  it('a waiting ambush 9 m off misses him sneaking and misses an unalerted crouched stealth roll, and springs on a standing roll', () => {
    const run = (mode: 'sneak' | 'stealthRoll' | 'standRoll'): number => {
      const L = flatLevel([], [{ ...zone('thicket', box3(-30, -1, -30, 30, 8, 30)), dense: true } as Zone]);
      const w = setupReal([spawn(3101, at(0, 0, 0), 0, { groupId: 31, ambush: { at: at(0, 0, 4), radius: 9 } })], at(8.2, 0, 3.6), L, 0);
      for (let i = 0; i < 60; i++) w.step(scriptedInput(['sneak']));
      expect(w.events('ambush').length, 'before roll').toBe(0);
      if (mode === 'standRoll') {
        w.step(scriptedInput(['forward'])); // stand up before rolling
        for (let i = 0; i < 30; i++) w.step(scriptedInput(['forward'], i === 0 ? ['dodge'] : []));
      } else {
        for (let i = 0; i < 30; i++) w.step(scriptedInput(['forward', 'sneak'], mode === 'stealthRoll' && i === 0 ? ['dodge'] : []));
      }
      return w.events('ambush').length;
    };
    expect(run('sneak')).toBe(0);
    expect(run('stealthRoll')).toBe(0);
    expect(run('standRoll')).toBe(1);
  });
  it('a slide into it is heard as a run there, and so is braking out of it, until he creeps', () => {
    const w = world('dense');
    w.p.body.reset({ x: 0, y: 0, z: -28 }, w.sim.physics, 0);
    w.step(['forward', 'sprint'], 28);
    let slid = 0, braked = 0;
    for (let k = 0; k < 150; k++) {
      w.step(['forward', 'sneak'], 1, k === 0 ? ['sneak'] : []);
      const m = w.p.body, sp = Math.hypot(w.p.vel.x, w.p.vel.z);
      if (w.p.pos.z < -19.5) continue; // (still outside)
      if (m.mode === 'slide') { slid++; expect(w.p.stealth().noiseRadius, `slide, tick ${k}`).toBe(D.noiseRun); }
      else if (m.mode === 'ground' && m.crouched && !m.sneaking && sp > 3.1) { braked++; expect(w.p.stealth().noiseRadius, `braking, tick ${k}`).toBe(D.noiseRun); }
    }
    expect(slid, 'he slid in it').toBeGreaterThan(5);
    console.log(`DENSE slide: ${slid} ticks sliding inside, ${braked} braking`);
    expect(w.p.stealth()).toMatchObject({ sneaking: true, noiseRadius: 0 });
  });
  it('a slide down ground too steep to stand on is heard as a run there too, and as ever outside it', () => {
    const heard = (dense: boolean) => {
      const w = world(dense ? 'dense' : 'thicket', (L) => {
        L.terrain = terrainFromFn(-60, -60, 0.5, 241, 241, (_x, z) => Math.max(0, 25 - z) * 1.7); // (60 degrees, down along +z)
        L.zones = [{ id: 1, kind: 'thicket', box: box3(-20, -1, -20, 20, 90, 40), ...(dense ? { dense: true } : {}) } as Zone];
      }, { x: 0, y: 0, z: 32 }); // (he spawns on the flat at its foot)
      expect(w.sim.physics.terrainHeight(0, 5), 'the ground he is on is the slope').toBeCloseTo(34, 1);
      w.p.body.reset({ x: 0, y: 25 * 1.7 + 0.1, z: 0 }, w.sim.physics, 0);
      const out = new Set<number>();
      let n = 0;
      for (let k = 0; k < 120; k++) { w.step([], 1); if (w.p.body.steepSliding && w.p.body.mode === 'air' && Math.hypot(w.p.vel.x, w.p.vel.z) > STEEP.noiseSpeed + 0.5 && w.p.pos.z < 22) { n++; out.add(w.p.stealth().noiseRadius); } }
      expect(n, 'he slid down it').toBeGreaterThan(10);
      return [...out];
    };
    expect(heard(true)).toEqual([D.noiseRun]);
    expect(heard(false)).toEqual([STEALTH.noiseRun]);
  });
  it('AT A NARROW EDGE of a hunt, over an ordinary thicket: no better hidden beside a sliver of the growth than in it', () => {
    // (the growth is a sliver 0.2 m wide: his body spans it, and none of its corners is in it)
    const at4 = (x: number, keys: Action[]) => {
      const w = world('thicket', (L) => { L.hunts = [{ id: 1, bounds: [{ x: -0.1, z: -20 }, { x: 0.1, z: -20 }, { x: 0.1, z: 40 }, { x: -0.1, z: 40 }], trails: [], denseOffTrail: true } as unknown as NonNullable<Level['hunts']>[number]]; });
      w.p.body.reset({ x, y: 0, z: 0 }, w.sim.physics, 0);
      w.step(keys, 60);
      expect(w.p.pos.x).toBeCloseTo(x, 2);
      const s = w.p.stealth();
      return { hidden: s.hidden, hiddenRange: s.hiddenRange, sneaking: s.sneaking };
    };
    for (const keys of [['forward', 'sneak'], ['forward']] as Action[][]) {
      const inIt = at4(0, keys);
      expect(inIt.hiddenRange).toBe(keys.length > 1 ? D.seenSneak : D.seenRun);
      for (const x of [0.2, 0.3, -0.3, 0.42]) expect(at4(x, keys), `${keys.join(' + ')}, feet ${x} m from its middle`).toEqual(inIt);
      expect(at4(0.5, keys).hiddenRange, 'clear of it: the ordinary thicket again').toBeUndefined();
    }
  });
  it('an attack gives him away for thicketRevealTime, then he is hidden again', () => {
    const w = world('dense');
    w.step(['sneak'], 30);
    w.step(['sneak'], 1, ['attack']);
    w.step(['sneak'], 3);
    expect(w.p.stealth().hidden).toBe(false);
    expect(w.p.stealth().hiddenRange).toBeUndefined();
    w.step(['sneak'], Math.ceil((STEALTH.thicketRevealTime + 1) / FIXED_DT));
    expect(w.p.stealth()).toMatchObject({ hidden: true, hiddenRange: D.seenSneak });
  });
  it('AT THE EDGE, feet 10 cm outside: judged as inside it, at every gait; clear of it, as on open ground', () => {
    const at3 = (x: number, keys: Action[], walk = false) => {
      const w = world('dense');
      w.p.body.reset({ x, y: 0, z: 0 }, w.sim.physics, 0);
      w.step(keys, 60, [], walk);
      expect(w.p.pos.x, 'he keeps to his line').toBeCloseTo(x, 2);
      const s = w.p.stealth();
      return { hidden: s.hidden, hiddenRange: s.hiddenRange, noiseRadius: s.noiseRadius, sneaking: s.sneaking };
    };
    for (const [keys, walk, seen, noise] of [[['forward', 'sneak'], false, D.seenSneak, 0], [['forward'], true, D.seenWalk, STEALTH.noiseWalk], [['forward'], false, D.seenRun, D.noiseRun]] as [Action[], boolean, number, number][]) {
      expect(at3(20.1, keys, walk), `${keys.join(' + ')} at the edge`).toMatchObject({ hidden: true, hiddenRange: seen, noiseRadius: noise });
      expect(at3(20.1, keys, walk)).toEqual(at3(19.9, keys, walk));
      expect(at3(20.5, keys, walk).hidden, 'clear of it').toBe(false);
    }
  });
  it('SNEAKING is creeping on foot: not in still Phase, a Phase step, Berserk, or an attack still playing out, the sneak key held through it all', () => {
    const through = (press: Action, move: boolean, ticks: number, lead: (w: ReturnType<typeof world>) => void = () => {}) => {
      const w = world('dense');
      for (const a of ['phase', 'berserk'] as const) w.kit.combat.grantAbility!(a);
      const keys: Action[] = move ? ['forward', 'sneak'] : ['sneak'];
      w.step(keys, 60);
      expect(w.p.stealth().sneaking).toBe(true);
      lead(w);
      let on = 0;
      for (let k = 0; k < ticks; k++) {
        w.step(keys, 1, k === 0 ? [press] : []);
        const v = w.p.view() as { phased?: boolean; berserk?: boolean; presence?: number }, d = w.p.currentDirective();
        if (v.phased || v.berserk || v.presence === 0 || (d.anim && !d.quiet)) { on++; expect(w.p.stealth().sneaking, `${press}, tick ${k}`).toBe(false); expect(w.p.stealth().hiddenRange ?? 99).toBeGreaterThan(D.seenSneak); }
      }
      expect(on, `${press} was seen at work`).toBeGreaterThan(2);
      return w;
    };
    through('ability3', false, 60); // still Phase
    through('ability3', true, 20); // the 3.3 m step
    through('ability1', true, 60); // Berserk
    const w = through('attack', true, 40);
    w.step(['forward', 'sneak'], 120);
    expect(w.p.stealth()).toMatchObject({ sneaking: true, hidden: true, hiddenRange: D.seenSneak }); // (and once it is over he creeps again)
    through('attack', true, 60, (q) => { q.step(['forward', 'jump', 'sneak'], 1, ['jump']); q.step(['forward', 'sneak'], 14); }); // an air swipe, its recovery on the ground
  });
  it('the HUD says hidden only while he sneaks', () => {
    const w = world('dense');
    w.step(['forward'], 60);
    expect(w.p.hud().hidden).toBe(false);
    w.step(['forward', 'sneak'], 90);
    expect(w.p.hud().hidden).toBe(true);
  });
  it('an ordinary thicket and open ground publish no range of their own, and the HUD reads as before', () => {
    const t = world('thicket');
    t.step(['forward'], 60);
    expect(t.p.stealth()).toMatchObject({ hidden: true, noiseRadius: STEALTH.noiseThicketRun });
    expect('hiddenRange' in t.p.stealth()).toBe(false);
    expect(t.p.hud().hidden).toBe(true);
    const o = world('open');
    o.step(['forward'], 60);
    expect(o.p.stealth()).toEqual({ sneaking: false, hidden: false, noiseRadius: STEALTH.noiseRun });
  });
});
