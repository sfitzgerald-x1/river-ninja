import { describe, expect, it } from 'vitest';
import type { GameEvents, HitKind, Level, LevelPath, SolidMaterial, SurfaceKind } from '../core/contract';
import { v3 } from '../core/math';
import { PhysicsWorld } from '../core/physics';
import { makeTestLevel } from '../core/testLevel';
import { StonePaths } from './ground';
import { FIGHT, NOISE, createListener, type Cue, type Listened } from './listen';
import { CIRCLE, SOUNDS, dB, type SoundName } from './sounds';

const ME = 1;
const FOE = 7;
const up = v3(0, 1, 0);

type Ray = ReturnType<PhysicsWorld['raycast']>;
/** What the short ray at an impact meets: a material, bare terrain, or nothing. */
const ray = (hit: SolidMaterial | 'terrain' | null) => ({
  raycast: () => (hit === null ? null : { t: 0.5, point: v3(), normal: up, solid: hit === 'terrain' ? null : { id: 1, material: hit } }) as Ray,
});

function ears(o: { level?: Partial<Level>; hit?: SolidMaterial | 'terrain' | null; snowOn?: (x: number, y: number, z: number) => boolean; all?: boolean } = {}) {
  const l = createListener({ level: { ...makeTestLevel(), ...o.level }, physics: ray(o.hit ?? null), playerId: () => ME, snowOn: o.snowOn, all: o.all });
  return <K extends Listened>(type: K, e: GameEvents[K]): Cue | null => {
    const c = l.hear(type, e);
    return c && { ...c };
  };
}
const snowy = { backdrop: { ...makeTestLevel().backdrop, snow: { line: 100, full: 200 } } } as Partial<Level>;
const paved: Partial<Level> = {
  paths: [
    { id: 's', surface: 'stone', width: 4, points: [v3(0, 0, 0), v3(40, 0, 0)] },
    { id: 'e', surface: 'earth', width: 4, points: [v3(0, 0, 20), v3(40, 0, 20)] },
  ],
};
const step = (surface: SurfaceKind, pos = v3(), id = ME, run = true): GameEvents['footstep'] => ({ id, pos, run, surface });
const hit = (kind: HitKind, more: Partial<GameEvents['hit']> = {}): GameEvents['hit'] => ({ attackerId: ME, targetId: FOE, pos: v3(), damage: 1, kind, dir: up, killed: false, heavy: false, ...more });
const turned = (more: Partial<GameEvents['deflect']>): GameEvents['deflect'] => ({ attackerId: ME, targetId: FOE, pos: v3(), ...more });
const swipe = (more: Partial<GameEvents['swipe']> = {}): GameEvents['swipe'] => ({ ownerId: ME, pos: v3(), dir: v3(0, 0, 1), planeNormal: up, radius: 2, arc: 2, comboIndex: 0, air: false, ...more });
const thrown = (projectileId: number, kind?: GameEvents['throw']['kind']): GameEvents['throw'] => ({ ownerId: ME, projectileId, pos: v3(), vel: v3(0, 0, 30), ...(kind ? { kind } : {}) });
const lands = (projectileId: number, onEntity = false): GameEvents['projectileImpact'] => ({ projectileId, pos: v3(5, 1, 5), normal: up, onEntity });

describe('footsteps', () => {
  it('each surface has its sound', () => {
    const want: Record<SurfaceKind, string> = {
      water: 'step-water', wood: 'step-wood', bamboo: 'step-wood', vine: 'step-wood', stone: 'step-stone', rock: 'step-stone', roof: 'step-stone', plaster: 'step-stone',
      terrain: 'step-earth', earth: 'step-earth', grass: 'step-earth',
    };
    const hear = ears();
    for (const s of Object.keys(want) as SurfaceKind[]) expect(hear('footstep', step(s))?.name, s).toBe(want[s]);
  });

  it('snow from 0.35 on, only on open ground', () => {
    const hear = ears({ level: snowy });
    expect(hear('footstep', step('terrain', v3(0, 134, 0)))?.name).toBe('step-earth');
    for (const s of ['terrain', 'earth', 'grass'] as const) expect(hear('footstep', step(s, v3(0, 136, 0)))?.name).toBe('step-snow');
    expect(hear('footstep', step('wood', v3(0, 180, 0)))?.name).toBe('step-wood');
  });

  it('a stone path painted on the terrain sounds of stone, an earth path does not', () => {
    const hear = ears({ level: paved });
    expect(hear('footstep', step('terrain', v3(20, 0, 1.9)))?.name).toBe('step-stone');
    expect(hear('footstep', step('terrain', v3(20, 0, 2.1)))?.name).toBe('step-earth');
    expect(hear('footstep', step('terrain', v3(20, 0, 20)))?.name).toBe('step-earth');
    expect(hear('footstep', step('wood', v3(20, 0, 0)))?.name).toBe('step-wood');
  });

  it('a wooden deck that is drawn in stone slabs sounds of stone; other planks, and what lies far over or under it, do not', () => {
    const bridge = { ...paved, paths: [{ id: 'stream-bridge', surface: 'boards' as const, width: 4, points: [v3(0, 10, 0), v3(12, 10, 0)] }] };
    const hear = ears({ level: bridge });
    expect(hear('footstep', step('wood', v3(6, 10, 1)))?.name).toBe('step-stone');
    expect(hear('footstep', step('wood', v3(6, 10, 3)))?.name).toBe('step-wood');
    expect(hear('footstep', step('wood', v3(6, 14, 0)))?.name).toBe('step-wood');
  });

  it('a built floor sounds of snow only where the picture has snow on it; the ground keeps its own rule', () => {
    const hear = ears({ level: paved, snowOn: (x) => x > 5 });
    for (const s of ['wood', 'stone', 'rock', 'roof'] as const) expect(hear('footstep', step(s, v3(9, 0, 9)))?.name, s).toBe('step-snow');
    expect(hear('footstep', step('wood', v3(1, 180, 9)))?.name).toBe('step-wood');
    expect(hear('footstep', step('stone', v3(1, 180, 9)))?.name).toBe('step-stone');
    expect(hear('footstep', step('bamboo', v3(9, 0, 9)))?.name).toBe('step-wood');
    expect(hear('footstep', step('terrain', v3(20, 0, 20)))?.name).toBe('step-earth');
  });

  it('told by the event: walking is 4 dB softer, another’s step 3 dB', () => {
    const hear = ears();
    expect(hear('footstep', step('wood'))).toMatchObject({ gain: 1, own: true, owner: ME });
    expect(hear('footstep', step('wood', v3(), ME, false))?.gain).toBeCloseTo(dB(-4));
    expect(hear('footstep', step('wood', v3(), FOE))?.gain).toBeCloseTo(dB(-3));
    expect(hear('footstep', step('wood', v3(), FOE, false))).toMatchObject({ own: false, owner: FOE });
  });

  it('the path grid answers as a plain search does, also across cells and below zero', () => {
    const path: LevelPath = { id: 'p', surface: 'stone', width: 3, points: [v3(-30, 0, -25), v3(-3, 0, 4), v3(-3, 0, 4), v3(22, 0, -9)] };
    const grid = new StonePaths([path]);
    const near = (x: number, z: number): number => {
      let best = Infinity;
      for (let i = 1; i < path.points.length; i++) {
        const [a, b] = [path.points[i - 1], path.points[i]];
        const l2 = (b.x - a.x) ** 2 + (b.z - a.z) ** 2;
        const t = l2 ? Math.min(1, Math.max(0, ((x - a.x) * (b.x - a.x) + (z - a.z) * (b.z - a.z)) / l2)) : 0;
        best = Math.min(best, Math.hypot(x - a.x - (b.x - a.x) * t, z - a.z - (b.z - a.z) * t));
      }
      return best;
    };
    let on = 0;
    for (let x = -40.3; x < 40; x += 0.7)
      for (let z = -40.3; z < 40; z += 0.7) {
        expect(grid.at(x, z), `${x}, ${z}`).toBe(near(x, z) <= 1.5);
        if (grid.at(x, z)) on++;
      }
    expect(on).toBeGreaterThan(100);
    expect(new StonePaths(undefined).at(0, 0)).toBe(false);
  });
});

describe('moves', () => {
  it('a roll over the ground is heard, an air dash never', () => {
    const e = { id: ME, pos: v3(), dir: up, air: false };
    expect(ears()('dodge', e)).toMatchObject({ name: 'roll', own: true, gain: 1 });
    expect(ears()('dodge', { ...e, air: true })).toBeNull();
  });

  it('jumps: the second and the wall jump a little higher', () => {
    const hear = ears();
    for (const [kind, speed] of [['ground', 1], ['ledge', 1], ['double', 1.12], ['wall', 1.12]] as const) expect(hear('jump', { id: ME, pos: v3(), kind })).toMatchObject({ name: 'jump', speed });
  });

  it('landings by their speed', () => {
    const hear = ears();
    const land = (impact: number) => hear('land', { id: ME, pos: v3(), impact });
    for (const v of [0, -3, 4.9, NaN]) expect(land(v), `${v}`).toBeNull();
    expect(land(5)?.name).toBe('land-soft');
    expect(land(13)).toMatchObject({ name: 'land-soft', gain: 1 });
    expect(land(9)!.gain).toBeGreaterThan(land(6)!.gain);
    expect(land(13.1)?.name).toBe('land-hard');
  });
});

describe('blades', () => {
  it('swipes', () => {
    const hear = ears();
    expect(hear('swipe', swipe())).toMatchObject({ name: 'sword-swish', speed: 1, gain: dB(FIGHT), own: true });
    expect(hear('swipe', swipe({ air: true }))?.speed).toBe(1.06);
    for (const style of ['heavy', 'wide', 'launcher'] as const) expect(hear('swipe', swipe({ style }))).toMatchObject({ name: 'sword-swish-heavy', speed: 1, gain: dB(FIGHT) });
    for (const style of ['thrust', 'back'] as const) expect(hear('swipe', swipe({ style }))).toMatchObject({ name: 'sword-swish', speed: 1, gain: dB(FIGHT) });
    expect(hear('swipe', swipe({ ownerId: FOE }))?.own).toBe(false);
  });

  it('Dragon’s Breath in his circle: its blast beside the swish, the stronger the more charges, and no fireball leaves him', () => {
    const l = createListener({ level: makeTestLevel(), physics: ray(null), playerId: () => ME }), e = { ownerId: ME, pos: v3(1, 2, 3), radius: 3, charge: 1 };
    const both = (fireLevel?: 1 | 2 | 3) => { const c = { ...l.hear('chargeRelease', { ...e, fireLevel })! }, more = l.next(); return [c, more && { ...more }] as const; };
    const [one, three] = [both(1), both(3)];
    for (const [c, more] of [one, three]) {
      expect(c).toMatchObject({ name: 'sword-swish-heavy', gain: dB(FIGHT) });
      expect(more).toMatchObject({ name: CIRCLE.blast, own: true, owner: ME, x: 1, after: 0 });
    }
    expect(three[1]!.gain / one[1]!.gain).toBeCloseTo(dB(4));
    expect(three[1]!.speed).toBeLessThan(one[1]!.speed);
    expect(both()[1], 'without fire').toBeNull();
    const cast = { ownerId: ME, id: 'fire', pos: v3(), dir: up, level: 2 } as const;
    expect(l.hear('abilityUsed', cast)?.name).toBe('breath-out');
    expect(l.hear('abilityUsed', { ...cast, circle: true })).toBeNull();
  });

  it('the release of a charge is a heavy swish, his own or another’s', () => {
    const hear = ears();
    const e = { ownerId: ME, pos: v3(1, 2, 3), radius: 3, charge: 1 };
    expect(hear('chargeRelease', e)).toMatchObject({ name: 'sword-swish-heavy', x: 1, own: true, owner: ME, gain: dB(FIGHT), speed: 1 });
    expect(hear('chargeRelease', { ...e, ownerId: FOE })?.own).toBe(false);
  });

  it('every blade and body that hits is heard; fire and hazards are not', () => {
    const hear = ears({ all: true });
    const loud: HitKind[] = ['swipe', 'spin', 'shuriken', 'enemySlash', 'enemyShuriken', 'enemyArrow', 'drop', 'shogunHeavy', 'rush', 'enemyRush', 'sprintSlash', 'legSweep', 'heavy', 'launcher', 'finisher'];
    for (const k of loud) expect(hear('hit', hit(k)), k).toMatchObject({ name: k === 'spin' ? 'hit-body-heavy' : 'hit-body', gain: dB(FIGHT), speed: 1 });
    for (const k of ['fire', 'enemyFire', 'hazard'] as const) expect(hear('hit', hit(k, { killed: true })), k).toBeNull();
    for (const more of [{ heavy: true }, { heavy: true, killed: true }]) expect(hear('hit', hit('swipe', more))).toMatchObject({ name: 'hit-body-heavy', gain: dB(FIGHT), speed: 1 });
    expect(hear('hit', hit('swipe', { killed: true })), 'a light blow that kills').toMatchObject({ name: 'hit-body', gain: dB(2 + FIGHT), speed: 1 });
  });

  it('the noise of a fight is 3 dB softer, his own and the enemies’; what tells him something is not: a warning, a shout, a warp, a blow that lands on him', () => {
    expect(FIGHT).toBe(-3);
    for (const n of Object.keys(SOUNDS) as SoundName[]) if (SOUNDS[n].first || SOUNDS[n].roar || /^(phase|cry|step|sneak|rustle|wind|waterfall|heavy-step|cast|breath|fire|petal)/.test(n)) expect(NOISE.has(n), n).toBe(false);
    for (const n of NOISE) expect(SOUNDS[n].made, n).toBe(true);
    const hear = ears(), onHim = (kind: HitKind, more = {}) => hear('hit', hit(kind, { attackerId: FOE, targetId: ME, ...more }));
    for (const kind of ['enemySlash', 'enemyShuriken', 'enemyArrow', 'shogunHeavy'] as const) expect(onHim(kind), kind).toMatchObject({ gain: 1 });
    expect(onHim('shogunHeavy', { heavy: true })).toMatchObject({ name: 'hit-body-heavy', gain: 1 });
    expect(hear('hit', hit('swipe'))).toMatchObject({ name: 'hit-body', gain: dB(FIGHT) });
    expect(hear('swipe', swipe({ ownerId: FOE }))?.gain).toBe(dB(FIGHT));
  });

  it('a kill from behind is quiet, though it is sent as heavy; an enemy’s swing is heard by his weapon, not by the player’s styles', () => {
    const hear = ears();
    expect(hear('hit', hit('assassination', { heavy: true, killed: true }))).toMatchObject({ name: 'hit-body', gain: dB(-5 + FIGHT), speed: 1 });
    const enemies = [{ id: 70, class: 'heavy' as const }, { id: 71, boss: 'shogun' as const, kind: 'shogun' as const }, { id: 72, class: 'blade' as const }].map((e) => ({ kind: 'ninja' as const, pos: v3(), yaw: 0, groupId: 1, ...e }));
    const among = ears({ level: { spawns: { ...makeTestLevel().spawns, enemies } } });
    for (const style of [undefined, 'heavy'] as const) expect([70, 71, 72].map((ownerId) => among('swipe', swipe({ ownerId, style }))?.name)).toEqual(['foe-swing-heavy', 'foe-swing-long', 'foe-swing']);
  });

  it('a hit on him or by his sword is close, his star is heard from where it strikes', () => {
    const hear = ears();
    expect(hear('hit', hit('swipe'))?.own).toBe(true);
    expect(hear('hit', hit('enemySlash', { attackerId: FOE, targetId: ME }))?.own).toBe(true);
    expect(hear('hit', hit('shuriken'))?.own).toBe(false);
  });

  it('steel rings on a guard, on armour (which says guard) and on a star cut in the air', () => {
    const hear = ears();
    const sword = { name: 'blade-on-blade', gain: dB(FIGHT), speed: 1 };
    const star = { name: 'blade-on-blade', gain: dB(-5 + FIGHT), speed: 1.25 };
    expect(hear('deflect', turned({ kind: 'swipe', guard: true }))).toMatchObject(sword);
    expect(hear('deflect', turned({ kind: 'swipe', by: 'parry' }))).toMatchObject(sword);
    expect(hear('deflect', turned({ kind: 'swipe', by: 'guard' }))).toMatchObject(sword);
    for (const kind of ['shuriken', 'enemyShuriken', 'enemyArrow'] as const) expect(hear('deflect', turned({ kind, guard: true })), kind).toMatchObject(star);
    expect(hear('deflect', turned({ kind: 'shuriken', guard: true, by: 'guard' }))).toMatchObject(star);
    expect(hear('deflect', turned({ kind: 'shuriken', guard: true, by: 'parry' }))).toMatchObject(star);
    expect(hear('deflect', turned({}))).toMatchObject(star);
  });

  it('a blow that met nothing is silent, also where the event says guard', () => {
    const hear = ears({ all: true });
    expect(hear('deflect', turned({ kind: 'swipe' }))).toBeNull();
    expect(hear('deflect', turned({ kind: 'enemySlash', targetId: ME }))).toBeNull();
    // (Sol: Berserk takes no harm from a star and says no guard)
    for (const kind of ['shuriken', 'enemyShuriken', 'enemyArrow'] as const) expect(hear('deflect', turned({ kind, targetId: ME })), kind).toBeNull();
    for (const by of ['roll', 'step', 'duck', 'vanish', 'drift'] as const) expect(hear('deflect', turned({ kind: 'shuriken', guard: true, by })), by).toBeNull();
    for (const kind of ['fire', 'enemyFire', 'hazard'] as const) expect(hear('deflect', turned({ kind, guard: true })), kind).toBeNull();
  });
});

describe('thrown blades', () => {
  it('stars and kunai are heard leaving the hand, a cleaver and his own bolt of fire are not', () => {
    const hear = ears();
    expect(hear('throw', thrown(1))?.name).toBe('shuriken-throw');
    expect(hear('throw', thrown(2, 'shuriken'))?.name).toBe('shuriken-throw');
    expect(hear('throw', thrown(3, 'kunai'))?.name).toBe('shuriken-throw');
    for (const kind of ['fireBolt', 'cleaver'] as const) expect(hear('throw', thrown(4, kind)), kind).toBeNull();
  });

  it('a star that strikes snowy stone or wood rings on it: only steps sound of the snow on built floors', () => {
    for (const [m, name] of [['stone', 'shuriken-stone'], ['roof', 'shuriken-stone'], ['wood', 'shuriken-wood']] as const) {
      const hear = ears({ hit: m, snowOn: () => true });
      hear('throw', thrown(1));
      expect(hear('projectileImpact', lands(1))?.name, m).toBe(name);
      expect(hear('footstep', step(m))?.name, m).toBe('step-snow');
    }
  });

  it('the impact sounds of what it struck', () => {
    const at = (material: SolidMaterial | 'terrain' | null, level: Partial<Level> = {}) => {
      const hear = ears({ hit: material, level });
      hear('throw', thrown(1));
      return hear('projectileImpact', lands(1));
    };
    for (const m of ['wood', 'bamboo', 'vine'] as const) expect(at(m)?.name, m).toBe('shuriken-wood');
    for (const m of ['stone', 'rock', 'roof', 'plaster'] as const) expect(at(m)?.name, m).toBe('shuriken-stone');
    expect(at('terrain')).toMatchObject({ name: 'step-earth', gain: dB(4 + FIGHT), own: false });
    expect(at('terrain', { backdrop: { ...makeTestLevel().backdrop, snow: { line: -20, full: -10 } } })).toMatchObject({ name: 'step-snow', gain: dB(4 + FIGHT) });
    expect(at('earth')?.name).toBe('step-earth');
    expect(at(null)?.name).toBe('shuriken-stone');
  });

  it('silent: an arrow’s impact, an unknown one, one on a body, one long forgotten', () => {
    const hear = ears({ hit: 'wood' });
    hear('throw', thrown(1, 'arrow'));
    expect(hear('projectileImpact', lands(1))).toBeNull();
    expect(hear('projectileImpact', lands(99))).toBeNull();
    hear('throw', thrown(2));
    expect(hear('projectileImpact', lands(2, true))).toBeNull();
    expect(hear('projectileImpact', lands(2))?.name).toBe('shuriken-wood');
    for (let i = 0; i < 64; i++) hear('throw', thrown(100 + i));
    expect(hear('projectileImpact', lands(2))).toBeNull();
    expect(hear('projectileImpact', lands(100))?.name).toBe('shuriken-wood');
  });

  it('asks the real world: a crate, a stone wall, the meadow', () => {
    const level = makeTestLevel();
    const physics = new PhysicsWorld(level);
    const l = createListener({ level, physics, playerId: () => ME });
    const at = (pos: ReturnType<typeof v3>, normal: ReturnType<typeof v3>) => {
      l.hear('throw', thrown(5));
      return l.hear('projectileImpact', { projectileId: 5, pos, normal, onEntity: false })?.name;
    };
    expect(at(v3(10, 1.5, 26.5), v3(0, 0, -1))).toBe('shuriken-wood');
    expect(at(v3(4, 0.5, 19.75), v3(0, 0, -1))).toBe('shuriken-stone');
    expect(at(v3(-30, physics.terrain.height(-30, 0), 0), up)).toBe('step-earth');
  });
});
