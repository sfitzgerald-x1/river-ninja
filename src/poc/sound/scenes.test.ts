// THE PROOF THAT EACH BUTTON OF THE SOUND PAGE SHOWS WHAT IT SAYS (journey, seed 1, the real player and enemies, no renderer): every
// scene's place is found on the level, and its script makes the simulation emit the very events its sounds need.
import { beforeAll, describe, expect, it } from 'vitest';
import { SOUNDS, type Heard, type SoundName } from '../../audio';
import { DRAWN_AS_STONE, createFooting } from '../../audio/ground';
import { LASTING, Places } from '../../audio/lasting';
import { LISTENED, SLAM_IN_RAGE, WAVE_WARNS, createListener, type Listened } from '../../audio/listen';
import { Rustle } from '../../audio/rustle';
import { CALLS, STRETCHES, Seasons } from '../../audio/seasons';
import { hides } from './hides';
import { memberIds } from '../../core/barredGates';
import { FIXED_DT, type Action, type GameEvents, type HudView, type SolidMaterial } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { angleDiff, yawOf, type Vec3 } from '../../core/math';
import { snowAt } from '../../core/snow';
import { components } from '../../game/registry';
import { denseDepth } from '../../mechanics/shared/growth';
import { SHOGUN } from '../../mechanics/shared/tuning';
import { SORCERESS } from '../../mechanics/sorceress/spells';
import { buildJourney } from '../../world';
import type { Ground } from './places';
import { PARTS, SCENES, SceneStage, emptyLevel, type Scene } from './scenes';

const T = 600_000;
interface Seen { round: number; k: number; type: string; what: string; impact?: number; far?: number }
/** What one sees of one round of a scene without any event. */
interface Watch {
  /** steps in Berserk, and in Phase */
  berserk: number;
  phased: number;
  /** steps he sneaks, and runs on the water */
  sneaks: number;
  skims: number;
  /** how often it rustles */
  rustles: number;
  /** m/s, on each step he moves in dense growth */
  growth: number[];
  /** m/s */
  fastest: number;
  /** the breath's charge at its fullest */
  charge: number;
  /** where he stood at the start, at the end and when the page would go on */
  start: Vec3;
  end: Vec3;
  later: Vec3;
  /** gates that were solid at the start, and at the end */
  gates: [number, number];
  /** the boss as he enters a phase: m from the player, and radians off the way the scene looks */
  boss: { far: number; aside: number } | null;
}

let stage: SceneStage;
let seen: Watch;
/** one for each round of the scene played last */
let watches: Watch[] = [];
/** what the sound engine's own ear made of that scene */
let heard = new Set<SoundName>();
beforeAll(() => {
  const level = buildJourney(1);
  stage = new SceneStage(level); // (the page's order: the stage keeps the list of enemies for the gates)
  emptyLevel(level);
}, T);

/** What a star stuck in: the solid just behind the point of its impact. */
function struck(e: GameEvents['projectileImpact']): SolidMaterial | 'terrain' | 'nothing' {
  const on = (d: number): Vec3 => ({ x: e.pos.x + e.normal.x * d, y: e.pos.y + e.normal.y * d, z: e.pos.z + e.normal.z * d });
  const hit = stage.sim.physics.raycast(on(0.3), on(-0.4));
  return hit ? (hit.solid?.material ?? 'terrain') : 'nothing';
}

const flat = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.z - b.z);
const solidGates = (): number => stage.sim.physics.dynamicSolids().filter((s) => s.tag === 'gate').length;

/** Plays a scene to its end and half a second on (2 s where a sound lasts); everything a sound could come from, in order. */
function play(scene: Scene): Seen[] {
  expect(stage.reset(scene), `${scene.name}: a place on the level`).toBe(true);
  const me = stage.player.id, foe = scene.cast?.id, list: Seen[] = [];
  // (between two rounds the stage is cleared, which is no part of either: `over`, and yet not done)
  const add = (type: string, what = '', impact?: number, far?: number): void => { if (!stage.over || stage.done) list.push({ round: stage.round, k: stage.k, type, what, impact, far }); };
  const spot = (): Vec3 => ({ ...stage.player.pos });
  const begin = (): void => void watches.push((seen = { berserk: 0, phased: 0, sneaks: 0, skims: 0, rustles: 0, growth: [], fastest: 0, charge: 0, start: spot(), end: spot(), later: spot(), gates: [solidGates(), 0], boss: null }));
  heard = new Set();
  watches = [];
  begin();
  stage.onRound = begin;
  const marks = new Map<number, string>();
  const plants = new Rustle(stage.level, (p) => hides({ level: stage.level, physics: stage.sim.physics }, p));
  const ear = createListener({ level: stage.level, physics: stage.sim.physics, playerId: () => me, seen: (id) => stage.sim.actors.find((a) => a.id === id)?.view() });
  const told = (name: SoundName): void => {
    heard.add(name);
    add('cue', name);
    if (name.endsWith('-roar') || name.startsWith('heavy-step-')) add('foe sound', name);
  };
  const hear = <K extends Listened>(type: K): (() => void) => stage.sim.events.on(type, (e) => {
    for (let c = ear.hear(type, e); c; c = ear.next()) told(c.name);
  });
  // (what lasts is no event: the engine works it out from the frame, as here)
  const places = scene.sounds.some((n) => (LASTING as readonly SoundName[]).includes(n)) ? new Places(stage.level, stage.sim.physics) : null;
  const step = (): void => {
    ear.look(stage.player.view(), false); // (as in every frame: a shrine's `heal` names no place)
    stage.step();
    for (let c = ear.strike(); c; c = ear.strike()) told(c.name);
    if (places) {
      const { x, y, z } = stage.player.pos;
      places.ask([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y + 2, z, 1], stage.sim.time, { ...stage.player.view(), fireCharge: (stage.player.hud() as Partial<HudView>).fireCharge });
      for (const n of LASTING) if (places.loud[n] > 0) heard.add(n);
    }
    for (const q of stage.sim.projectiles) if (ear.pass(q.view(), stage.player.view())) { heard.add('arrow-pass'); add('passes'); }
    if (plants.step(stage.player.pos)) seen.rustles++;
    const v = stage.player.view();
    if (v.berserk) seen.berserk++;
    if (v.phased) seen.phased++;
    if (v.anim === 'sneak') seen.sneaks++;
    if (v.anim === 'waterSkim') seen.skims++;
    const speed = Math.hypot(stage.player.vel.x, stage.player.vel.z);
    seen.fastest = Math.max(seen.fastest, speed);
    if (speed > 2 && denseDepth({ level: stage.level, physics: stage.sim.physics }, stage.player.pos) > 0) seen.growth.push(speed);
    if (v.anim === 'cast') seen.charge = Math.max(seen.charge, v.charge);
    seen.later = spot();
    seen.gates[1] = solidGates();
  };
  const ev = stage.sim.events;
  const off = [
    ...LISTENED.map((type) => hear(type)),
    ev.on('swipe', (e) => { if (e.ownerId === foe) add('foe swings'); }),
    ev.on('throw', (e) => { if (e.ownerId === foe) add('foe looses', e.kind ?? 'shuriken'); }),
    ev.on('groundTell', (e) => { if (e.ownerId === foe && e.tellId !== undefined) marks.set(e.tellId, e.kind); }),
    ev.on('groundTellLit', (e) => { if (e.ownerId === foe) add('lit', marks.get(e.tellId)); }),
    ev.on('awareness', (e) => { if (e.enemyId === foe && e.level === 'alert') add('noticed'); }),
    ev.on('footstep', (e) => { if (e.id === foe) add('foe steps'); }),
    ev.on('shake', (e) => add('shake', e.trauma.toFixed(2))),
    ev.on('enemyTelegraph', (e) => { if (e.enemyId === foe) add('told', e.duration.toFixed(1)); }),
    ev.on('footstep', (e) => { if (e.id === me) add('footstep', ground(e.surface, e.pos)); }),
    ev.on('jump', (e) => { if (e.id === me) add('jump', e.kind); }),
    ev.on('land', (e) => { if (e.id === me) add('land', '', e.impact); }),
    ev.on('dodge', (e) => { if (e.id === me) add('dodge', e.air ? 'air' : 'ground'); }),
    ev.on('swipe', (e) => { if (e.ownerId === me) add('swipe'); }),
    ev.on('hit', (e) => { if (e.attackerId === me) add('hit', `${e.targetId === foe ? 'foe' : 'other'}${e.killed ? ' killed' : ''}`); else if (e.targetId === me) add('hurt'); }),
    ev.on('hit', (e) => { if (e.attackerId === me) add('blow', `${e.kind}${e.heavy ? ' heavy' : ''}`); }),
    ev.on('chargeRelease', (e) => { if (e.ownerId === me) add('release', e.charge >= 0.99 ? 'full' : 'part'); }),
    ev.on('deflect', (e) => { if (e.attackerId === me) add('deflect', e.guard ? 'guard' : e.by === 'parry' ? 'parry' : 'plain'); }),
    ev.on('throw', (e) => { if (e.ownerId === me) add('throw'); }),
    ev.on('projectileImpact', (e) => add('impact', e.onEntity ? 'body' : struck(e))),
    ev.on('playerDied', () => add('died')),
    ev.on('enemyTelegraph', (e) => add('warned', `${e.enemyId === foe ? 'foe' : 'other'} ${e.kind}`)),
    ev.on('barredGate', (e) => add('bar', e.restored ? 'restored' : e.gateId === stage.place!.barred?.id ? 'lifts' : 'other')),
    ev.on('gate', (e) => add('gate', e.fortId !== stage.place!.fort?.id ? 'other' : e.seal ? 'seal' : e.closeIn !== undefined ? 'swings' : e.closed ? 'shut' : 'opens')),
    ev.on('abilityUsed', (e) => { if (e.ownerId === me) add('power', `${e.id}${e.to ? ' step' : ''}`, undefined, e.to && flat(e.pos, e.to)); }),
    ev.on('teleport', (e) => { if (e.actorId === me) add('teleport', e.phase); }),
    ev.on('projectileImpact', (e) => { if (e.level) add('burst', `level ${e.level}`, undefined, flat(e.pos, stage.player.pos)); }),
    ev.on('fireZone', () => add('burning ground')),
    ev.on('heal', (e) => add('healed', e.source)),
    ev.on('bossPhase', (e) => {
      const him = stage.sim.actors.find((a) => a.id === e.enemyId)!.pos, me = stage.player.pos;
      seen.boss = { far: flat(me, him), aside: Math.abs(angleDiff(stage.place!.yaw, yawOf({ x: him.x - me.x, y: 0, z: him.z - me.z }))) };
      add('phase', `${e.boss} ${e.phase}`);
    }),
  ];
  try {
    while (!stage.done) {
      step();
      seen.end = spot();
    }
    if (!stage.foeUp) for (let i = 0; i < (scene.lasts ? 120 : 30); i++) step(); // (as on the page: with an enemy up the picture stops)
  } finally {
    stage.onRound = null;
    for (const f of off) f();
  }
  return list;
}
/** The motor says 'terrain' for earth, paving and snow alike: the place tells them apart, as the engine has to. */
function ground(surface: GameEvents['footstep']['surface'], pos: Vec3): Ground {
  if (surface === 'wood') return createFooting(stage.level)('wood', pos.x, pos.y, pos.z) as Ground;
  if (surface === 'water' || surface === 'grass') return surface;
  if (surface === 'bamboo') return 'wood';
  return surface === 'terrain' || surface === 'earth' ? stage.finder.groundAt(pos) : 'stone';
}
/** They come from his feet and the plants as drawn, not from an event: nothing is drawn here. */
const OF_HIS_FEET: ReadonlySet<SoundName> = new Set(['sneak-earth', 'sneak-wood', 'sneak-stone', 'sneak-snow', 'rustle', 'rustle-sneak']);
const count = (l: Seen[], type: string, what?: string): number => l.filter((e) => e.type === type && (what === undefined || e.what === what)).length;
const steps = (g: Ground) => (l: Seen[]): void => {
  expect(count(l, 'footstep', g), `footsteps on ${g}`).toBeGreaterThanOrEqual(6);
  expect(count(l, 'footstep'), 'and on nothing else').toBe(count(l, 'footstep', g));
};
const what = (l: Seen[], type: string): string[] => l.filter((e) => e.type === type).map((e) => e.what);
/** The warning is his, it is of the right kind, and it does not hit. */
const warned = (kinds: string[]) => (l: Seen[]): void => {
  expect(what(l, 'warned').length, 'he announces a blow').toBeGreaterThanOrEqual(1);
  expect(kinds.map((k) => `foe ${k}`), 'the first one').toContain(what(l, 'warned')[0]);
  expect(count(l, 'hurt'), 'the player is out of its reach').toBe(0);
};
/** … and then he strikes, and misses. */
const swung = (kind: string) => (l: Seen[]): void => {
  warned([kind])(l);
  expect(count(l, 'foe swings')).toBeGreaterThanOrEqual(1);
};
/** He begins with this kind of warning, takes nothing back, and does not hit. */
const casts = (kind: string) => (l: Seen[]): void => {
  warned([kind])(l);
  expect(what(l, 'told'), 'none called off').not.toContain('0.0');
};
/** From `from` m to `to` m (each at least and at most), and there he stays for the 2 s. */
const nears = (from: [number, number], to: [number, number]): void => {
  const goal = stage.place!.goal!, a = flat(seen.start, goal), b = flat(seen.end, goal);
  expect(a, 'm at the start').toBeGreaterThanOrEqual(from[0]);
  expect(a, 'm at the start').toBeLessThanOrEqual(from[1]);
  expect(b, 'm at the end').toBeGreaterThanOrEqual(to[0]);
  expect(b, 'm at the end').toBeLessThanOrEqual(to[1]);
  expect(flat(seen.end, seen.later), 'he stands').toBeLessThan(0.1);
};
const dry = (l: Seen[]): void => expect(count(l, 'footstep', 'water'), 'dry feet').toBe(0);
/** m from `p` to the line from a to b on the map (Vec2.y holds z). */
const toLine = (p: Vec3, a: { x: number; y: number }, b: { x: number; y: number }): number => {
  const dx = b.x - a.x, dz = b.y - a.y, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.y) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(p.x - a.x - dx * t, p.z - a.y - dz * t);
};
/** What stands within 24 m. */
const around = (p: Vec3): { canes: number; trees: number } => {
  const near = stage.level.decor.filter((d) => flat(d.pos, p) <= 24);
  return { canes: near.filter((d) => d.kind === 'bamboo').length, trees: near.filter((d) => d.kind === 'blossom' || d.kind === 'maple' || d.kind === 'pine').length };
};
/** A few steps in the open, and there he stands. */
const strolls = (l: Seen[]): void => {
  dry(l);
  expect(flat(seen.start, seen.end), 'm he walks').toBeGreaterThan(3.5);
  expect(flat(seen.start, seen.end), 'm he walks').toBeLessThan(9);
  expect(flat(seen.end, seen.later), 'he stands').toBeLessThan(0.1);
};
/** He is in this season alone, under the open sky, long enough for two of its calls at least. */
const lives = (n: number) => (l: Seen[]): void => {
  strolls(l);
  const s = new Seasons(stage.level.paths, undefined, stage.level.solids);
  for (const p of [seen.start, seen.end]) {
    expect([...s.weights(p.x, p.z)]).toEqual(STRETCHES.map((_, i) => (i === n ? 1 : 0)));
    expect(stage.sim.physics.lineOfSight({ ...p, y: p.y + 1.5 }, { ...p, y: p.y + 13.5 }), 'no roof over him').toBe(true);
  }
  expect(stage.seconds, 's').toBeGreaterThanOrEqual(CALLS.find((c) => c.stretch === n)!.gap[1] + 1);
};
/** The weather goes with his view to the sound, in this scene only; he stands on dry land under the open sky. */
const pours = (weather: Heard['weather']) => (l: Seen[]): void => {
  const p = seen.end;
  dry(l);
  expect((stage.player.view() as Heard).weather).toBe(weather);
  expect(flat(seen.start, seen.later), 'where he stands').toBeLessThan(0.1);
  expect(stage.sim.physics.waterAt(p.x, p.z), 'no water under him').toBeNull();
  expect(stage.sim.physics.lineOfSight({ ...p, y: p.y + 1.5 }, { ...p, y: p.y + 13.5 }), 'no roof over him').toBe(true);
  expect(stage.reset(SCENES.find((s) => s.id === 'earth')!)).toBe(true);
  expect((stage.player.view() as Heard).weather, 'dry in the next scene').toBeUndefined();
};
const landings = (l: Seen[]): number[] => l.filter((e) => e.type === 'land').map((e) => e.impact!);

const sneaking = (on: Ground) => (l: Seen[]): void => {
  expect(count(l, 'footstep', on), `footsteps on ${on}`).toBeGreaterThanOrEqual(5);
  expect(count(l, 'footstep'), 'and on nothing else').toBe(count(l, 'footstep', on));
  expect(seen.sneaks, 'steps he sneaks: 3 s and more').toBeGreaterThanOrEqual(200);
  expect(seen.fastest, 'm/s').toBeLessThan(3);
};

/** He roars as he takes notice, once; then he comes, over this ground alone; and he has announced nothing by the end. The player stands. */
const comesOver = (on: 'earth' | 'stone' | 'wood') => (l: Seen[]): void => {
  const [roar, ...treads] = what(l, 'foe sound');
  expect(roar, 'first of all').toBe('heavy-roar');
  expect(treads.length, 'steps of his').toBeGreaterThanOrEqual(4);
  expect(treads.every((n) => n === `heavy-step-${on}`), treads.join(', ')).toBe(true);
  const at = l.filter((e) => e.type === 'foe steps').map((e) => e.k);
  expect(at.length, 'and none on another ground').toBe(treads.length);
  // (0.38 s apart. Nearer together: heavy.ts says his steps by now, and the stage does too)
  at.slice(1).forEach((k, i) => expect(k - at[i], `simulation steps to his step ${i + 2}`).toBeGreaterThanOrEqual(20));
  expect(stage.k - at[at.length - 1], 'and the last one is heard out').toBeGreaterThanOrEqual(22);
  expect(stage.place!.length, 'm he comes from').toBeGreaterThanOrEqual(8);
  expect(what(l, 'warned')).toEqual([]);
  expect(count(l, 'hurt')).toBe(0);
  expect(flat(seen.start, seen.end), 'the player stands').toBeLessThan(0.1);
};

/** He roars once, in the step in which he takes notice, and for 0.9 s and more no warning turns him down. */
const roars = (name: SoundName) => (l: Seen[]): void => {
  expect(what(l, 'foe sound').filter((n) => n.endsWith('-roar'))).toEqual([name]);
  expect(count(l, 'noticed'), 'he takes notice, once').toBe(1);
  const roar = l.find((e) => e.type === 'foe sound' && e.what === name)!.k;
  expect(Math.abs(roar - l.find((e) => e.type === 'noticed')!.k), 'simulation steps from his notice to his roar').toBeLessThanOrEqual(1);
  for (const w of l) if (w.type === 'warned') expect(w.k - roar, 'simulation steps the roar has for itself').toBeGreaterThanOrEqual(54);
  expect(count(l, 'hurt'), 'the player loses no heart').toBe(0);
};

const NEEDS: Record<string, (l: Seen[]) => void> = {
  'knight-earth': comesOver('earth'),
  'knight-stone': comesOver('stone'),
  'knight-wood': comesOver('wood'),
  earth: steps('earth'),
  wood: (l) => expect(count(l, 'footstep', 'wood'), 'footsteps on wood').toBeGreaterThanOrEqual(6),
  stone: steps('stone'),
  snow: steps('snow'),
  water: (l) => {
    const on = what(l, 'footstep'), into = on.indexOf('water');
    expect(into, 'steps on the dry bank first').toBeGreaterThanOrEqual(1);
    expect(on.slice(into).every((g) => g === 'water'), 'then only in the water').toBe(true);
    expect(on.length - into, 'steps in the water').toBeGreaterThanOrEqual(6);
    expect(stage.seconds).toBeGreaterThanOrEqual(3);
    expect(seen.skims, 'he wades, he does not run over it').toBe(0);
    expect(seen.fastest, 'm/s on the bank').toBeGreaterThan(8);
  },
  dense: (l) => {
    expect(count(l, 'footstep', 'earth') + count(l, 'footstep', 'grass'), 'footsteps on earth').toBeGreaterThanOrEqual(10);
    expect(count(l, 'footstep'), 'and on nothing else').toBe(count(l, 'footstep', 'earth') + count(l, 'footstep', 'grass'));
    expect(seen.fastest, 'm/s before it').toBeGreaterThan(8);
    expect(seen.growth.length, 'steps in the growth: 3 s').toBeGreaterThanOrEqual(180);
    expect([...seen.growth].sort((a, b) => a - b)[seen.growth.length >> 1], 'm/s in it, the median: it slows him').toBeLessThan(6.5);
  },
  sneak: sneaking('earth'),
  'sneak-wood': sneaking('wood'),
  'sneak-stone': sneaking('stone'),
  'sneak-snow': sneaking('snow'),
  'brush-sneak': (l) => {
    dry(l);
    expect(seen.rustles, 'rustles on his way').toBeGreaterThanOrEqual(3);
    expect(seen.sneaks).toBeGreaterThanOrEqual(200);
    expect(seen.fastest, 'm/s').toBeLessThan(3);
  },
  brush: (l) => {
    dry(l);
    expect(seen.rustles, 'rustles on his way').toBeGreaterThanOrEqual(6);
    expect(seen.growth, 'no thick growth: he is not slowed').toEqual([]);
    expect(seen.fastest, 'm/s').toBeGreaterThan(8);
  },
  skim: (l) => {
    const on = what(l, 'footstep'), into = on.indexOf('water'), out = on.lastIndexOf('water');
    expect(into, 'steps on the way in').toBeGreaterThanOrEqual(1);
    expect(out - into + 1, 'steps on the water').toBeGreaterThanOrEqual(3);
    expect(on.slice(into, out + 1).every((g) => g === 'water'), 'all in one run').toBe(true);
    expect(seen.skims, 'simulation steps he runs on it').toBeGreaterThanOrEqual(30);
    expect(stage.sim.physics.waterAt(seen.end.x, seen.end.z), 'he reaches the other bank').toBeNull();
  },
  charged: (l) => {
    expect(what(l, 'release')).toEqual(['full']);
    expect(what(l, 'blow'), 'the light cut before it misses').toEqual(['spin heavy']);
    expect(count(l, 'hit', 'foe')).toBe(1);
    expect(count(l, 'hurt'), 'he does not strike back in time').toBe(0);
  },
  'charged-air': (l) => {
    expect(what(l, 'release')).toEqual(['full']);
    expect(count(l, 'blow')).toBe(0);
  },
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
  'foe-short': swung('slash'),
  'foe-long': swung('rush'),
  'foe-heavy': swung('sweep'),
  'foe-white': swung('leap'),
  bow: (l) => {
    casts('shoot')(l);
    expect(what(l, 'foe looses')).toEqual(['arrow']);
    expect(count(l, 'passes'), 'it flies past him').toBe(1);
  },
  fan: (l) => {
    casts('fire')(l);
    const at = l.filter((e) => e.type === 'foe looses').map((e) => e.k * FIXED_DT);
    expect(what(l, 'foe looses'), 'all nine').toEqual(Array.from({ length: 9 }, () => 'fireBolt'));
    // (so near one another the engine takes them for a volley, and each three for a new one: `volley` in sounds.ts)
    at.slice(1).forEach((s, i) => (i % 3 === 2 ? expect(s - at[i], `s to ball ${i + 2}`).toBeGreaterThan(0.3) : expect(s - at[i], `s to ball ${i + 2}`).toBeLessThan(0.2)));
  },
  'fire-ring': (l) => {
    casts('fire')(l);
    expect(what(l, 'lit')).toEqual(['fireRing']);
    expect(count(l, 'foe looses'), 'his first spell').toBe(0);
  },
  'fire-rain': (l) => {
    casts('fire')(l);
    expect(what(l, 'lit')[0]).toBe('fireCage');
    expect(l.find((e) => e.type === 'lit')!.k, 'before any bolt').toBeLessThan(l.find((e) => e.type === 'foe looses')?.k ?? Infinity);
  },
  lights: (l) => {
    casts('fire')(l);
    expect(what(l, 'foe looses')).toEqual(['light', 'light', 'light']);
  },
  wave: (l) => {
    casts('fire')(l);
    expect(what(l, 'told'), 'the wave, and nothing else').toEqual([WAVE_WARNS.toFixed(1)]);
    expect(count(l, 'foe looses')).toBe(0);
    expect(stage.k * FIXED_DT, 's: time for it to roll').toBeGreaterThan(3);
  },
  // ('slash' from a heavy is his shove, no heavy blow)
  'foe-above': (l) => {
    warned(['slam'])(l);
    expect(count(l, 'dodge', 'ground'), 'he rolls').toBe(1);
    // (the ground shakes in the step in which the blade comes down)
    const at = (type: string, name: string): number[] => l.filter((e) => e.type === type && e.what === name).map((e) => e.k), [swing, ...more] = at('cue', 'foe-overhead');
    expect(more, 'heard once').toEqual([]);
    expect(Math.abs(swing - at('shake', '0.25')[0]), 'simulation steps from the blow to its sound').toBeLessThanOrEqual(1);
  },
  'bar-lift': (l) => {
    expect(what(l, 'bar')).toEqual(['lifts']);
    expect(seen.gates[0], 'barred at the start').toBeGreaterThan(0);
    expect(seen.gates[1], 'free at the end').toBe(0);
    expect(memberIds({ forts: stage.level.forts, spawns: { ...stage.level.spawns, enemies: [...stage.finder.roster] } }, stage.place!.barred!).size, 'it has keepers to fall').toBeGreaterThan(0);
    expect(stage.faults, 'the controller finds no fault').toEqual([]);
  },
  gate: (l) => {
    expect(what(l, 'gate')).toEqual(['swings', 'shut', 'opens']);
    expect(seen.gates, 'open before and after').toEqual([0, 0]);
    expect(count(l, 'hurt'), 'nobody has struck him').toBe(0);
  },
  shrine: (l) => {
    expect(stage.place!.shrine?.shrine, 'a resume shrine, no plain checkpoint').toBe(true);
    nears([11, 13], [1.8, 3.9]);
    dry(l);
    expect(what(l, 'healed'), 'the game says so once, however long he stands there').toEqual(['shrine']);
    expect(count(l, 'hurt')).toBe(0);
  },
  'voice-berserker': (l) => {
    roars('berserker-roar')(l);
    warned(['rush'])(l);
    expect(what(l, 'warned'), 'the rush, and nothing after it').toEqual(['foe rush']);
    expect(what(l, 'foe sound')).toEqual(['berserker-roar']);
  },
  // He walks up, announces his thrust and strikes, all heard, and the player is out of its line; the swing is heard out.
  'lands-earth': (l) => expect(what(l, 'foe sound'), 'two falls, and nothing as he is put on the stage').toEqual(['heavy-step-earth', 'heavy-step-earth']),
  'lands-stone': (l) => expect(what(l, 'foe sound'), 'two falls, and nothing as he is put on the stage').toEqual(['heavy-step-stone', 'heavy-step-stone']),
  'lands-wood': (l) => expect(what(l, 'foe sound'), 'two falls, and nothing as he is put on the stage').toEqual(['heavy-step-wood', 'heavy-step-wood']),
  'voice-knight': (l) => {
    roars('heavy-roar')(l);
    swung('thrust')(l);
    const at = (type: string, name: string): number[] => l.filter((e) => e.type === type && e.what === name).map((e) => e.k);
    const [warning] = at('cue', 'warn-heavy'), [swing] = at('cue', 'foe-swing-heavy');
    expect(at('foe sound', 'heavy-step-earth').filter((k) => k < warning).length, 'steps of his before it').toBeGreaterThanOrEqual(4);
    expect(swing - warning, 'simulation steps from the warning to the swing').toBeGreaterThanOrEqual(36);
    expect(stage.k - swing, 'and to the end').toBeGreaterThanOrEqual(40);
    expect(what(l, 'warned'), 'one blow').toEqual(['foe thrust']);
  },
  // (whether one of the henchmen reaches him is not what the scene promises)
  'cry-king': (l) => {
    expect(what(l, 'phase')).toEqual(['banditKing 2']);
    expect(seen.boss!.far, 'm: he is near').toBeLessThan(12);
    expect(seen.boss!.far, 'm: and not upon him').toBeGreaterThan(3.5);
    expect(seen.boss!.aside, 'radians: before him, in the picture').toBeLessThan(0.5);
    expect(stage.k - l.find((e) => e.type === 'phase')!.k, 'steps: the picture goes on until the cry is over').toBeGreaterThanOrEqual(1.45 * 60);
  },
  berserk: (l) => {
    expect(what(l, 'power')).toEqual(['berserk']);
    expect(count(l, 'swipe')).toBe(2);
    expect(count(l, 'hit')).toBe(0);
    expect(seen.berserk, 'steps in it').toBeGreaterThanOrEqual(230);
  },
  'phase-step': (l) => {
    expect(what(l, 'power')).toEqual(['phase step', 'phase step']);
    for (const e of l) if (e.type === 'power') expect(e.far, 'm in one step').toBeGreaterThan(4);
    expect(what(l, 'teleport')).toEqual(['vanish', 'appear', 'vanish', 'appear']);
  },
  'phase-still': (l) => {
    expect(what(l, 'power')).toEqual(['phase']);
    expect(seen.phased, 'steps in it, the 2 s after the scene too').toBeGreaterThanOrEqual(350);
    expect(flat(seen.start, seen.later), 'where he stands').toBeLessThan(0.1);
  },
  breath: (l) => {
    expect(what(l, 'power')).toEqual(['fire']);
    expect(what(l, 'burst')).toEqual(['level 1']);
  },
  'breath-held': (l) => {
    expect(seen.charge, 'charged to the last level').toBeGreaterThanOrEqual(0.99);
    expect(what(l, 'power')).toEqual(['fire']);
    expect(what(l, 'burst')).toEqual(['level 3']);
    const far = l.find((e) => e.type === 'burst')!.far!;
    expect(far, 'm to the burst').toBeGreaterThanOrEqual(9.5);
    expect(far, 'm to the burst').toBeLessThanOrEqual(14);
    expect(count(l, 'burning ground'), "his fire leaves burning ground now: give this scene 'fire-zone' too").toBe(0);
  },
  stream: (l) => {
    nears([17, 19], [0.5, 2.5]);
    dry(l);
    const { goal } = stage.place!, { rivers, falls } = stage.level;
    // (the bank is half a width from the middle: at most 2.1 m, and the quarter metre it is found by)
    const beside = rivers.filter((r) => r.flow > 0 && r.points.some((a, i) => i + 1 < r.points.length && r.widths[i] <= 4.2 && toLine(goal!, a, r.points[i + 1]) < 2.5));
    expect(beside.length, 'narrow water that flows').toBeGreaterThan(0);
    for (const f of falls ?? []) expect(flat(f.foot, goal!), 'm to a waterfall').toBeGreaterThanOrEqual(60);
  },
  river: (l) => {
    nears([24, 26], [0.5, 2.5]);
    dry(l);
  },
  waterfall: (l) => {
    nears([42, 51], [13.5, 17]);
    dry(l);
    const p = stage.place!, d = { x: p.goal!.x - seen.end.x, y: 0, z: p.goal!.z - seen.end.z };
    expect(Math.abs(angleDiff(p.yaw, yawOf(d))), 'the fall is before him').toBeLessThan(0.8);
    expect(stage.seconds).toBeLessThanOrEqual(6 + 2);
  },
  campfire: (l) => {
    nears([13, 15], [1.3, 2.7]);
    dry(l);
  },
  'wind-bamboo': (l) => {
    strolls(l);
    for (const p of [seen.start, seen.end]) {
      const { canes, trees } = around(p);
      expect(canes, 'canes').toBeGreaterThanOrEqual(10);
      expect(canes, 'more than trees').toBeGreaterThan(trees);
    }
  },
  'wind-leaves': (l) => {
    strolls(l);
    for (const p of [seen.start, seen.end]) {
      const { canes, trees } = around(p);
      expect(trees, 'trees').toBeGreaterThanOrEqual(6);
      expect(trees, 'more than canes').toBeGreaterThan(canes);
      expect(snowAt(stage.level, p.y), 'below the snow line').toBe(0);
    }
  },
  spring: lives(0),
  summer: lives(1),
  village: lives(2),
  autumn: lives(3),
  rain: pours('rain'),
  storm: pours('storm'),
};

/** Where an enemy strikes, shoots or casts, what of it is his blow and no warning of one. */
const BLOW: Record<string, [type: string, what?: string]> = {
  'foe-long': ['foe swings'],
  bow: ['foe looses', 'arrow'],
  fan: ['foe looses', 'fireBolt'],
  lights: ['foe looses', 'light'],
  wave: ['told', WAVE_WARNS.toFixed(1)], // (it says no more than that; the scene goes on until it has rolled, see NEEDS)
  'foe-short': ['foe swings'],
  'foe-white': ['foe swings'],
  'foe-above': ['shake', '0.25'], // (his overhead blow says no `swipe`: the ground shakes)
  'foe-heavy': ['foe swings'],
  'fire-ring': ['lit', 'fireRing'],
  'fire-rain': ['lit', 'fireCage'],
  'voice-berserker': ['lit', 'rushLane'], // (he runs)
  'voice-knight': ['foe swings'],
};
/** Their sounds come from his feet as drawn or from what he strikes; the rows of NEEDS and `hooks.test.ts` see to them, and nobody asks here for a cue. */
const UNASKED: ReadonlySet<string> = new Set(['brush', 'jump', 'fall', 'roll', 'star-wood', 'star-stone', 'strike', 'charged', 'swing', 'charged-air', 'earth', 'wood', 'stone', 'snow', 'dense', 'water', 'skim', 'steel']);

it('the old Shogun announces the slam that costs two hearts for a shorter time than the other: the sound tells them apart by it', () => {
  expect([SHOGUN.slam.damage, SHOGUN.slam.damageEnraged]).toEqual([1, 2]);
  expect(SHOGUN.slam.telegraph).toBeGreaterThan(SLAM_IN_RAGE);
  expect(SHOGUN.slam.telegraph * SHOGUN.enrageTelegraphMul).toBeLessThan(SLAM_IN_RAGE);
});

describe('the scenes of the sound page', () => {
  it('the journey’s seasons change where its legs do, and summer’s forest ends at the village’s gate, not beside its walls', () => {
    const s = new Seasons(stage.level.paths, undefined, stage.level.solids), { borders } = s;
    expect(borders).toHaveLength(3);
    [-46, 246, 526].forEach((z, n) => expect(Math.abs(borders[n] - z), `border ${n + 1}: ${borders[n]}`).toBeLessThanOrEqual(15));
    for (const [x, z] of [[-29, 20], [-44, 93], [-62, 107], [-58, 130]]) expect(s.weights(x, z)[1], `the road through the wood, ${x}, ${z}`).toBeGreaterThan(0.98);
    for (const [x, z] of [[-35, 138], [-22, 110], [11, 87], [36, 124], [-28, 153], [-20, 204], [-20, 215]]) expect(s.weights(x, z)[2], `within, or on the way to the castle, ${x}, ${z}`).toBe(1);
  });

  it('the one on the stage stands in the level’s list, so that a heavy’s swing is heard as a heavy one; an empty stage has an empty list', () => {
    const classes = (id: string) => { stage.reset(SCENES.find((s) => s.id === id)!); return stage.level.spawns.enemies.map((e) => [e.id, e.class]); };
    expect(classes('steel')).toEqual([[9902, 'heavy']]);
    expect(classes('strike')).toEqual([[9901, 'blade']]);
    expect(classes('earth')).toEqual([]);
  });

  it('stand under their headings in the order the user hears them, each once', () => {
    const under = Object.fromEntries(PARTS.map(({ id }) => [id, SCENES.filter((s) => s.part === id).map((s) => s.id)]));
    expect(PARTS.map((p) => p.id)).toEqual(['new', 'kept', 'game', 'next', 'waits']);
    expect(PARTS[1].title).toBe('Kept: you liked these');
    expect(under.new ?? []).toEqual([]);
    expect(under.kept ?? []).toEqual([]);
    expect(under.waits ?? []).toEqual([]);
    expect(under.game ?? []).toEqual(['bar-lift', 'gate', 'shrine', 'berserk', 'cry-king', 'phase-step', 'phase-still', 'breath-held', 'stream', 'river', 'waterfall', 'campfire', 'wind-bamboo', 'wind-leaves', 'spring', 'summer', 'village', 'autumn', 'foe-long', 'foe-short', 'foe-white', 'foe-above', 'foe-heavy', 'lands-earth', 'lands-stone', 'lands-wood', 'voice-knight', 'voice-berserker', 'knight-earth', 'knight-stone', 'knight-wood', 'bow', 'fan', 'lights', 'wave', 'breath', 'sneak', 'sneak-wood', 'sneak-stone', 'sneak-snow', 'brush-sneak', 'fire-ring', 'fire-rain', 'brush', 'jump', 'fall', 'roll', 'star-wood', 'star-stone', 'strike', 'charged', 'swing', 'charged-air', 'earth', 'wood', 'stone', 'snow', 'dense', 'water', 'skim', 'steel']);
    expect(under.next ?? []).toEqual(['rain', 'storm']);
    const there = new Set(SCENES.filter((s) => s.part !== 'next').flatMap((s) => s.sounds));
    for (const n of Object.keys(SOUNDS) as (keyof typeof SOUNDS)[]) if (!n.startsWith('call-') && n !== 'wind-snow') expect(there.has(n), n).toBe(SOUNDS[n].made && !SOUNDS[n].garden); // (a season's calls come by chance, in its scene as in the game; the snow lies in winter, which is silent)
    // (the numbers on the buttons count through the list: it must run as the page does)
    expect(SCENES.map((s) => s.id)).toEqual(PARTS.flatMap(({ id }) => under[id]));
    expect(new Set(SCENES.map((s) => s.id)).size).toBe(SCENES.length);
    for (const s of SCENES) for (const n of s.sounds) expect(SOUNDS[n].made, `${s.name}: ${n}`).toBe(s.part !== 'next');
  });

  it('five rounds where an enemy strikes, shoots or casts and for three of his powers and places, three for the berserker who comes at him, the knight’s three ways and four others, one for the rest', () => {
    const of = (n: number) => SCENES.filter((s) => (s.rounds ?? 1) === n).map((s) => s.id).sort();
    expect(of(5)).toEqual([...Object.keys(BLOW).filter((id) => !id.startsWith('voice-')), 'breath', 'phase-step', 'shrine'].sort());
    expect(of(3)).toEqual(['bar-lift', 'berserk', 'cry-king', 'gate', 'knight-earth', 'knight-stone', 'knight-wood', 'lands-earth', 'lands-stone', 'lands-wood', 'voice-berserker']);
    expect(of(5).length + of(3).length + of(1).length).toBe(SCENES.length);
  });

  it('each scene with a warning of an enemy’s own promises it', () => {
    const sounds = (id: string) => SCENES.find((s) => s.id === id)!.sounds;
    expect(sounds('foe-long')).toEqual(['ronin-draw', 'foe-swing-long']);
    expect(sounds('foe-short')).toEqual(['warn-light', 'foe-swing']);
    expect(sounds('foe-white'), 'and he warps before it').toEqual(['phase-out', 'phase-in', 'warn-light', 'foe-swing']);
    expect(sounds('bow')).toEqual(['bow-draw', 'bow-release', 'arrow-pass']);
    expect(sounds('lights')).toEqual(['cast-light', 'light-throw']);
    expect(sounds('fan')).toEqual(['cast-charge', 'fireball']);
  });

  it('who falls in a scene stands freely where he is put: pushed aside there, he would be drawn, and heard, taking a step', () => {
    const falls = SCENES.filter((s) => s.drops);
    expect(falls).toHaveLength(3);
    for (const scene of falls) {
      expect(stage.reset(scene), scene.id).toBe(true);
      const foe = stage.sim.actors.find((a) => a.id === scene.cast!.id)!, put = { ...foe.pos };
      for (let k = 0; k < 10; k++) stage.step();
      expect(flat(put, foe.pos), `${scene.id}: m he is pushed`).toBeLessThan(0.01);
    }
  });

  it('on no path of the level does it rustle: not in the middle, nor half a metre inside either edge', () => {
    const { level, sim: { physics } } = stage, heard: string[] = [];
    for (const path of level.paths ?? []) for (const side of [0, 1, -1]) {
      const off = side * Math.max(0, path.width / 2 - 0.5), rustle = new Rustle(level, (p) => hides({ level, physics }, p));
      for (let i = 1; i < path.points.length; i++) {
        const a = path.points[i - 1], b = path.points[i], l = Math.hypot(b.x - a.x, b.z - a.z);
        for (let d = 0; d < l; d += 0.14) {
          const x = a.x + ((b.x - a.x) * d + (b.z - a.z) * off) / l, z = a.z + ((b.z - a.z) * d - (b.x - a.x) * off) / l;
          if (rustle.step({ x, y: physics.groundHeight(x, z, a.y + ((b.y - a.y) * d) / l + 0.6).y, z })) heard.push(`${path.id} at ${x.toFixed(1)}, ${z.toFixed(1)}`);
        }
      }
    }
    expect(heard).toEqual([]);
  }, T);

  it('a round follows the one before it on the very next step, from the beginning; done is it only after the last', () => {
    const scene = SCENES.find((s) => s.id === 'breath')!;
    expect(stage.reset(scene)).toBe(true);
    const start = { ...stage.player.pos }, begun: number[] = [], places: number[] = [];
    stage.onRound = () => { begun.push(stage.round); places.push(flat(start, stage.player.pos), stage.k); };
    let n = 0;
    const one = scene.script(stage.place!).steps;
    for (; !stage.done && n < 10_000; n++) stage.step();
    stage.onRound = null;
    expect(begun).toEqual([2, 3, 4, 5]);
    for (const d of places) expect(d).toBeCloseTo(0);
    expect(n, 'steps: five rounds and nothing between them').toBe(5 * one);
    expect(stage.seconds).toBeCloseTo(5 * one * FIXED_DT);
    stage.step();
    expect([stage.round, stage.done], 'after the last one he only stands').toEqual([5, true]);
    stage.reset(scene);
    expect([stage.round, stage.k, stage.seconds, stage.done]).toEqual([1, 0, 0, false]);
  }, T);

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

  it('no gate of the journey shuts behind him, so "bar-shut" has no scene', () => {
    expect((stage.level.barredGates ?? []).filter((g) => g.shutsBehind).map((g) => g.id), 'one does now: give it its scene').toEqual([]);
  });

  // (what lifts the bar in its scene is the game's rule and not the page: with one keeper alive nothing moves)
  it('with one of its keepers alive the bar stays shut', () => {
    const scene = SCENES.find((s) => s.id === 'bar-lift')!, { sim, finder, level } = stage;
    expect(stage.reset(scene)).toBe(true);
    const ids = memberIds({ forts: level.forts, spawns: { ...level.spawns, enemies: [...finder.roster] } }, stage.place!.barred!);
    components.spawnSome(sim, level, [finder.roster.find((e) => ids.has(e.id))!]);
    let lifts = 0;
    const off = sim.events.on('barredGate', () => void lifts++);
    for (let k = 0; k < 180; k++) stage.step();
    off();
    expect([lifts, solidGates() > 0]).toEqual([0, true]);
  }, T);

  it('after a scene with a power or a gate the stage is as before', () => {
    const [plain, ...odd] = ['earth', 'berserk', 'phase-still', 'breath-held', 'gate', 'bar-lift', 'shrine', 'cry-king'].map((id) => SCENES.find((s) => s.id === id)!);
    for (const scene of odd) for (const part of [0.5, 1]) {
      expect(stage.reset(scene), scene.name).toBe(true);
      for (let k = 0; k < 160 || (part === 1 && !stage.done); k++) stage.step(); // (left half way, and at its end)
      expect(stage.reset(plain), plain.name).toBe(true);
      stage.step();
      const { sim, player } = stage, v = player.view();
      expect([!!v.berserk, !!v.phased, v.charge, sim.actors.length, sim.projectiles.length, sim.physics.dynamicSolids().length, player.maxHp() - player.hp()], scene.name).toEqual([false, false, 0, 1, 0, 0, 0]);
      let used = 0;
      const off = sim.events.on('abilityUsed', () => void used++);
      for (const key of ['ability1', 'ability2', 'ability3'] as Action[]) for (let k = 0; k < 20; k++) {
        const i = emptyInput();
        if (k < 2) i.down[key] = true;
        i.pressed[key] = k === 0;
        sim.step(i, FIXED_DT);
      }
      off();
      expect(used, `${scene.name}: no power is left`).toBe(0);
    }
  }, T);

  // WHAT WAS HEARD AS AN ANIMAL: nothing generated begins within 2 s of a shout, but steps, landings and jumps
  for (const scene of SCENES.filter((s) => s.id.startsWith('voice-')))
    it(`${scene.name}: nothing generated is heard after his shout`, () => {
      const l = play(scene);
      for (let round = 1; round <= (scene.rounds ?? 1); round++) {
        const cues = l.filter((e) => e.type === 'cue' && e.round === round), shouts = cues.filter((e) => e.what.endsWith('-roar'));
        expect(shouts, 'shouts').toHaveLength(1);
        const after = cues.filter((e) => e !== shouts[0] && e.k >= shouts[0].k && e.k <= shouts[0].k + 120).map((e) => e.what as SoundName);
        expect(after.length, 'something is heard').toBeGreaterThan(0);
        expect(after.filter((n) => SOUNDS[n].openai && !/^(step-|land-|jump$)/.test(n)), `round ${round}`).toEqual([]);
      }
    }, T);

  for (const [n, scene] of SCENES.entries())
    it(`${n + 1}. ${scene.name}`, () => {
      const first = play(scene), p = stage.place!;
      const tally = new Map<string, number>();
      for (const e of first) if (e.type !== 'cue') { const t = `${e.type}${e.what && ` ${e.what}`}${e.impact === undefined ? '' : ` ${e.impact.toFixed(1)} m/s`}`; tally.set(t, (tally.get(t) ?? 0) + 1); }
      console.log(`SOUND SCENE ${n + 1} ${scene.name}: ${p.where} at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)}) yaw ${p.yaw.toFixed(2)}, ${p.length.toFixed(1)} m${p.fall ? `, falls ${p.fall.toFixed(1)} m` : ''}${p.goal ? `, ${flat(seen.start, p.goal).toFixed(1)} m to ${flat(seen.end, p.goal).toFixed(1)} m from it` : ''}; ${stage.seconds.toFixed(1)} s; ${[...tally].map(([t, c]) => `${c}x ${t}`).join(', ')}`);
      expect(count(first, 'died')).toBe(0);
      // every round shows what the scene promises
      const rounds = scene.rounds ?? 1;
      expect(watches).toHaveLength(rounds);
      watches.forEach((w, i) => {
        seen = w;
        NEEDS[scene.id](first.filter((e) => e.round === i + 1));
      });
      const blow = BLOW[scene.id];
      if (blow) {
        const struck = first.filter((e) => e.type === blow[0] && (blow[1] === undefined || e.what === blow[1]));
        expect(struck.length, 'his blows').toBeGreaterThanOrEqual(rounds);
        expect(new Set(struck.map((e) => e.round)).size, 'one in every round').toBe(rounds);
      }
      // (a season's calls come by chance, and from no event: seasons.test.ts)
      if (scene.part !== 'next' && !UNASKED.has(scene.id)) for (const n of scene.sounds) if (!OF_HIS_FEET.has(n) && !n.startsWith('call-')) expect(heard, 'the sound engine hears it').toContain(n);
      // A and B are compared on the same picture: after another scene in between, the same events on the same steps
      const other = SCENES[(n + 1) % SCENES.length];
      if (stage.placeOf(other)) play(other);
      const again = play(scene);
      const told = (l: Seen[]): string[] => l.map((e) => `${e.round}/${e.k} ${e.type} ${e.what}`);
      expect(told(again)).toEqual(told(first));
    }, T);
});

it("the sorceress's wave is told from her other spells by how long it is announced, and costs more", () => {
  const { wave, burst, lights, charge } = SORCERESS;
  expect(wave.swell + wave.rise).toBeCloseTo(WAVE_WARNS, 9);
  for (const other of [burst.draw, charge]) expect(Math.abs(other - WAVE_WARNS)).toBeGreaterThan(0.1);
  expect(wave.damage).toBeGreaterThanOrEqual(2);
  for (const other of [burst, lights]) expect(other.damage).toBeLessThan(2);
});
