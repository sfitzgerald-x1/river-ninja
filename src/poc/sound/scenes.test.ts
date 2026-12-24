// THE PROOF THAT EACH BUTTON OF THE SOUND PAGE SHOWS WHAT IT SAYS (journey, seed 1, the real player and enemies, no renderer): every
// scene's place is found on the level, and its script makes the simulation emit the very events its sounds need.
import { beforeAll, describe, expect, it } from 'vitest';
import { DRAWN_AS_STONE, createFooting } from '../../audio/ground';
import type { GameEvents, SolidMaterial } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { buildJourney } from '../../world';
import type { Ground } from './places';
import { SCENES, SceneStage, emptyLevel, type Scene } from './scenes';

const T = 600_000;
interface Seen { k: number; type: string; what: string; impact?: number }

let stage: SceneStage;
beforeAll(() => {
  const level = buildJourney(1);
  emptyLevel(level);
  stage = new SceneStage(level);
}, T);

/** What a star stuck in: the solid just behind the point of its impact. */
function struck(e: GameEvents['projectileImpact']): SolidMaterial | 'terrain' | 'nothing' {
  const on = (d: number): Vec3 => ({ x: e.pos.x + e.normal.x * d, y: e.pos.y + e.normal.y * d, z: e.pos.z + e.normal.z * d });
  const hit = stage.sim.physics.raycast(on(0.3), on(-0.4));
  return hit ? (hit.solid?.material ?? 'terrain') : 'nothing';
}

/** Plays a scene to its end and half a second on; everything a sound could come from, in order. */
function play(scene: Scene): Seen[] {
  expect(stage.reset(scene), `${scene.name}: a place on the level`).toBe(true);
  const me = stage.player.id, foe = scene.cast?.id, seen: Seen[] = [];
  const add = (type: string, what = '', impact?: number): void => { seen.push({ k: stage.k, type, what, impact }); };
  const ev = stage.sim.events;
  const off = [
    ev.on('footstep', (e) => { if (e.id === me) add('footstep', ground(e.surface, e.pos)); }),
    ev.on('jump', (e) => { if (e.id === me) add('jump', e.kind); }),
    ev.on('land', (e) => { if (e.id === me) add('land', '', e.impact); }),
    ev.on('dodge', (e) => { if (e.id === me) add('dodge', e.air ? 'air' : 'ground'); }),
    ev.on('swipe', (e) => { if (e.ownerId === me) add('swipe'); }),
    ev.on('hit', (e) => { if (e.attackerId === me) add('hit', `${e.targetId === foe ? 'foe' : 'other'}${e.killed ? ' killed' : ''}`); else if (e.targetId === me) add('hurt'); }),
    ev.on('deflect', (e) => { if (e.attackerId === me) add('deflect', e.guard ? 'guard' : e.by === 'parry' ? 'parry' : 'plain'); }),
    ev.on('throw', (e) => { if (e.ownerId === me) add('throw'); }),
    ev.on('projectileImpact', (e) => add('impact', e.onEntity ? 'body' : struck(e))),
    ev.on('playerDied', () => add('died')),
  ];
  try {
    while (!stage.done) stage.step();
    if (!stage.foeUp) for (let i = 0; i < 30; i++) stage.step(); // (as on the page: with an enemy up the picture stops)
  } finally {
    for (const f of off) f();
  }
  return seen;
}
/** The motor says 'terrain' for earth, paving and snow alike: the place tells them apart, as the engine has to. */
function ground(surface: GameEvents['footstep']['surface'], pos: Vec3): Ground {
  if (surface === 'wood') return createFooting(stage.level)('wood', pos.x, pos.y, pos.z) as Ground;
  if (surface === 'water' || surface === 'grass') return surface;
  if (surface === 'bamboo') return 'wood';
  return surface === 'terrain' || surface === 'earth' ? stage.finder.groundAt(pos) : 'stone';
}
const count = (l: Seen[], type: string, what?: string): number => l.filter((e) => e.type === type && (what === undefined || e.what === what)).length;
const steps = (g: Ground) => (l: Seen[]): void => {
  expect(count(l, 'footstep', g), `footsteps on ${g}`).toBeGreaterThanOrEqual(6);
  expect(count(l, 'footstep'), 'and on nothing else').toBe(count(l, 'footstep', g));
};
const landings = (l: Seen[]): number[] => l.filter((e) => e.type === 'land').map((e) => e.impact!);

const NEEDS: Record<string, (l: Seen[]) => void> = {
  earth: steps('earth'),
  wood: (l) => expect(count(l, 'footstep', 'wood'), 'footsteps on wood').toBeGreaterThanOrEqual(6),
  stone: steps('stone'),
  snow: steps('snow'),
  water: steps('water'),
  jump: (l) => {
    expect(count(l, 'jump', 'ground')).toBe(1);
    expect(landings(l)).toHaveLength(1);
    expect(landings(l)[0]).toBeGreaterThanOrEqual(5);
    expect(landings(l)[0]).toBeLessThanOrEqual(13);
  },
  fall: (l) => {
    expect(landings(l)).toHaveLength(1);
    expect(landings(l)[0]).toBeGreaterThan(13);
    expect(count(l, 'swipe'), 'no dive attack').toBe(0);
  },
  roll: (l) => expect(count(l, 'dodge', 'ground')).toBe(2),
  swing: (l) => {
    expect(count(l, 'swipe')).toBe(3);
    expect(count(l, 'hit')).toBe(0);
  },
  strike: (l) => {
    expect(count(l, 'swipe')).toBeGreaterThanOrEqual(2);
    expect(count(l, 'hit', 'foe'), 'cuts that do not kill').toBeGreaterThanOrEqual(1);
    expect(count(l, 'hit', 'foe killed'), 'and the one that does').toBe(1);
  },
  steel: (l) => {
    expect(count(l, 'deflect', 'guard') + count(l, 'deflect', 'parry')).toBeGreaterThanOrEqual(1);
    expect(count(l, 'hurt'), 'he is out of reach again in time').toBe(0);
    expect(count(l, 'footstep', 'water'), 'no splash in it').toBe(0);
  },
  'star-wood': (l) => {
    expect(count(l, 'throw')).toBe(2);
    expect(count(l, 'impact', 'wood')).toBe(2);
  },
  'star-stone': (l) => {
    expect(count(l, 'throw')).toBe(2);
    expect(count(l, 'impact', 'stone') + count(l, 'impact', 'rock')).toBe(2);
  },
};

describe('the scenes of the sound page', () => {
  // (the engine knows these bridges by name: a renamed one, or one that is stone in the level by now, shows here)
  it('the bridges drawn in stone slabs stand on the journey, their decks are wood there, and he hears stone', () => {
    const level = stage.level, footing = createFooting(level);
    for (const id of DRAWN_AS_STONE) {
      const p = level.paths!.find((q) => q.id === id);
      expect(p, id).toBeDefined();
      const a = p!.points[0], b = p!.points[p!.points.length - 1], x = (a.x + b.x) / 2, z = (a.z + b.z) / 2, y = (a.y + b.y) / 2;
      const deck = stage.sim.physics.groundHeight(x, z, y + 0.5);
      expect(deck.solid?.material, `${id}: its deck`).toBe('wood');
      expect([footing('wood', x, deck.y, z), footing('wood', x, deck.y + 5, z)], id).toEqual(['stone', 'wood']);
    }
  });

  for (const [n, scene] of SCENES.entries())
    it(`${n + 1}. ${scene.name}`, () => {
      const first = play(scene), p = stage.place!;
      const tally = new Map<string, number>();
      for (const e of first) { const t = `${e.type}${e.what && ` ${e.what}`}${e.impact === undefined ? '' : ` ${e.impact.toFixed(1)} m/s`}`; tally.set(t, (tally.get(t) ?? 0) + 1); }
      console.log(`SOUND SCENE ${n + 1} ${scene.name}: ${p.where} at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)}) yaw ${p.yaw.toFixed(2)}, ${p.length.toFixed(1)} m${p.fall ? `, falls ${p.fall.toFixed(1)} m` : ''}; ${stage.seconds.toFixed(1)} s; ${[...tally].map(([t, c]) => `${c}x ${t}`).join(', ')}`);
      expect(count(first, 'died')).toBe(0);
      NEEDS[scene.id](first);
      // A and B are compared on the same picture: after another scene in between, the same events on the same steps
      const other = SCENES[(n + 1) % SCENES.length];
      if (stage.placeOf(other)) play(other);
      const again = play(scene);
      expect(again.map((e) => `${e.k} ${e.type} ${e.what}`)).toEqual(first.map((e) => `${e.k} ${e.type} ${e.what}`));
    }, T);
});
