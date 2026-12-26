// The hooks of the next sounds: which event is heard as what, and that a sound without files is listed and plays nothing.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BossId, CharacterView, Checkpoint, EnemySpawn, FireZoneView, Fort, GameEvents, Level, NinjaClass, ProjectileView } from '../core/contract';
import { EventBus } from '../core/events';
import { box3, v3, type Vec3 } from '../core/math';
import { PhysicsWorld } from '../core/physics';
import { makeTestLevel } from '../core/testLevel';
import { FakeContext, camera, fakeBrowser } from './fakeAudio.testkit';
import { createAudio, type GameAudio } from './index';
import { createListener, type Cue, type Listened } from './listen';
import { SOUNDS, SOUND_NAMES, dB, type SoundName } from './sounds';

const ME = 1;
const up = v3(0, 1, 0);
type Tell = GameEvents['enemyTelegraph']['kind'];

function ears(more: Partial<Level> = {}) {
  const l = createListener({ level: { ...makeTestLevel(), ...more }, physics: { raycast: () => null }, playerId: () => ME });
  return <K extends Listened>(type: K, e: GameEvents[K]): Cue | null => {
    const c = l.hear(type, e);
    return c && { ...c };
  };
}

describe('the warnings', () => {
  const spawn = (id: number, more: Partial<EnemySpawn>): EnemySpawn => ({ id, kind: 'ninja', pos: v3(), yaw: 0, groupId: 1, ...more });
  const heard = (who: Partial<EnemySpawn> | null, kind: Tell, duration = 0.5): SoundName | undefined => {
    const level = makeTestLevel();
    level.spawns.enemies = who ? [spawn(500, { class: 'heavy' }), spawn(501, who)] : [];
    return ears({ spawns: level.spawns })('enemyTelegraph', { enemyId: 501, pos: v3(3, 0, 4), kind, duration })?.name;
  };

  // every kind each class announces, and the ONE sound it is announced by: all that the event makes
  type Own = Partial<Record<Tell, SoundName>>;
  const ninjas: Record<NinjaClass, Own> = {
    blade: { slash: 'warn-light', throw: 'warn-light' },
    archer: { shoot: 'bow-draw', slash: 'warn-light' },
    phantom: { leap: 'warn-light' },
    bandit: { slash: 'warn-light' },
    lieutenant: { slash: 'warn-light', sweep: 'warn-light' },
    berserker: { rush: 'warn-light', slam: 'warn-light', slash: 'warn-light' },
    wanderer: { rush: 'ronin-draw', slash: 'ronin-draw', throw: 'warn-light' },
    sorcerer: { fire: 'cast-charge' },
    sorceress: { fire: 'cast-light' }, // her wave: below
    wisp: { rush: 'warn-light' },
    heavy: { slash: 'warn-light', slam: 'warn-heavy', sweep: 'warn-heavy', thrust: 'warn-heavy' },
  };
  const all = (who: Partial<EnemySpawn>, kind: Tell, duration = 0.5): SoundName[] => hearsAll(who).hear('enemyTelegraph', tell(kind, duration)).map((c) => c.name);
  it.each(Object.keys(ninjas) as NinjaClass[])('%s: exactly one', (cls) => {
    for (const [k, name] of Object.entries(ninjas[cls]) as [Tell, SoundName][]) expect(all({ class: cls }, k), k).toEqual([name]);
  });
  const bosses: Record<BossId, Own> = {
    banditKing: { slash: 'warn-light', throw: 'warn-light', rush: 'warn-heavy', slam: 'warn-heavy' },
    dragonEmpress: { fire: 'cast-charge', slash: 'warn-light' },
    hollowRonin: { leap: 'warn-heavy', rush: 'warn-heavy' },
    shogun: { fire: 'cast-charge', slash: 'warn-heavy', rush: 'warn-heavy', leap: 'warn-heavy' },
  };
  it.each(Object.keys(bosses) as BossId[])('%s: exactly one', (boss) => {
    for (const [k, name] of Object.entries(bosses[boss]) as [Tell, SoundName][]) expect(all({ kind: 'shogun', boss }, k), k).toEqual([name]);
  });

  it('whoever announces whatever for however long: never two warnings from one event', () => {
    const kinds = ['slash', 'rush', 'throw', 'shoot', 'slam', 'sweep', 'thrust', 'leap', 'fire'] as Tell[];
    const everybody: Partial<EnemySpawn>[] = [...(Object.keys(ninjas) as NinjaClass[]).map((cls) => ({ class: cls })), ...(Object.keys(bosses) as BossId[]).map((boss) => ({ kind: 'shogun' as const, boss })), { kind: 'shogun' }];
    for (const who of everybody) for (const k of kinds) for (const s of [0.35, 0.72, 0.8, 1, 1.2])
      expect(all(who, k, s).filter((n) => SOUNDS[n].first), `${JSON.stringify(who)} ${k} ${s}`).toHaveLength(1);
  });

  it('only those of the ronin and of the casters end with the announced time, and the next event knows nothing of it', () => {
    const last = (who: Partial<EnemySpawn>, kind: Tell, s: number) => {
      const { hear } = hearsAll(who);
      const [c] = hear('enemyTelegraph', tell(kind, s));
      const after = [hear('jump', { id: ME, pos: v3(), kind: 'ground' })[0], hear('enemyTelegraph', tell('slam', 0.5))[0]].map((n) => n.ends);
      expect(after, `after ${c.name}`).toEqual([undefined, undefined]);
      return [c.name, c.ends, c.after];
    };
    expect(last({ class: 'wanderer' }, 'rush', 0.9)).toEqual(['ronin-draw', 0.9, 0]);
    expect(last({ class: 'wanderer' }, 'slash', 0.5)).toEqual(['ronin-draw', 0.5, 0]);
    expect(last({ class: 'sorcerer' }, 'fire', 1.2)).toEqual(['cast-charge', 1.2, 0]);
    expect(last({ kind: 'shogun', boss: 'dragonEmpress' }, 'fire', 0.8)).toEqual(['cast-charge', 0.8, 0]);
    expect(last({ class: 'sorceress' }, 'fire', 1.2)).toEqual(['cast-light', 1.2, 0]);
    expect(last({ class: 'sorceress' }, 'fire', 1)).toEqual(['petal-swell', 1, 0]);
    expect(last({ class: 'archer' }, 'shoot', 0.9)).toEqual(['bow-draw', undefined, 0]);
    expect(last({ class: 'berserker' }, 'rush', 0.65)).toEqual(['warn-light', undefined, 0]);
    expect(last({ class: 'blade' }, 'slash', 0.42)).toEqual(['warn-light', undefined, 0]);
  });

  it('a spawn without a class is a blade, a shogun without a name the old one', () => {
    expect(heard({}, 'slash')).toBe('warn-light');
    expect(heard({ kind: 'shogun' }, 'thrust')).toBe('warn-heavy');
    expect(heard({ kind: 'shogun' }, 'slam', 0.9), 'his slam: one heart').toBe('warn-light');
    expect(heard({ kind: 'shogun' }, 'slam', 0.72), 'in his last phase: two').toBe('warn-heavy');
    expect(heard({ kind: 'shogun', boss: 'banditKing' }, 'slam', 0.9), 'the King’s: always two').toBe('warn-heavy');
    for (const k of ['sweep', 'slash'] as const) expect(heard({ kind: 'shogun' }, k), k).toBe('warn-light');
  });

  it('the sorceress announces every spell as fire: only her wave, told by its time, swells', () => {
    for (const [s, name] of [[0.7 + 0.3, 'petal-swell'], [0.8, 'cast-light'], [1.2, 'cast-light'], [0.95, 'cast-light']] as const) expect(heard({ class: 'sorceress' }, 'fire', s), `${s} s`).toBe(name);
    expect(heard({ class: 'sorcerer' }, 'fire', 1)).toBe('cast-charge');
  });

  it('one who is not in the list: light, but for the three blows only the heavy samurai has among those who cost two', () => {
    for (const k of ['slash', 'throw', 'shoot', 'leap', 'rush'] as const) expect(heard(null, k), k).toBe('warn-light');
    expect(heard(null, 'fire'), 'and a spell gathers, whoever casts it').toBe('cast-charge');
    for (const k of ['slam', 'sweep', 'thrust'] as const) expect(heard(null, k), k).toBe('warn-heavy');
  });

  it('called off, or "now": silent. The later cuts of a chain are warnings of their own', () => {
    expect(heard({ class: 'sorcerer' }, 'fire', 0)).toBeUndefined();
    expect(heard({ kind: 'shogun', boss: 'dragonEmpress' }, 'fire', 1 / 60)).toBeUndefined();
    expect(heard({ class: 'blade' }, 'slash', NaN)).toBeUndefined();
    expect(heard({ kind: 'shogun', boss: 'shogun' }, 'slash', 0.35)).toBe('warn-heavy');
    expect(heard({ kind: 'shogun', boss: 'dragonEmpress' }, 'slash', 0.35)).toBe('warn-light');
  });

  it('comes from the enemy’s place, in his own name', () => {
    expect(ears()('enemyTelegraph', { enemyId: 900, pos: v3(3, 1, 4), kind: 'slash', duration: 0.4 })).toMatchObject({ x: 3, y: 1, z: 4, owner: 900, own: false, gain: 1, after: 0 });
  });
});

/** The level's list with one enemy in it, 501; or without him. */
const among = (who: Partial<EnemySpawn> | null): Partial<Level> => ({
  spawns: { ...makeTestLevel().spawns, enemies: who ? [{ id: 501, kind: 'ninja', pos: v3(), yaw: 0, groupId: 1, ...who }] : [] },
});
/** All that one event makes, in order, and whose announced sounds it ends. */
function hearsAll(who: Partial<EnemySpawn> | null, more: Partial<Level> = {}) {
  const l = createListener({ level: { ...makeTestLevel(), ...among(who), ...more }, physics: { raycast: () => null }, playerId: () => ME });
  const hear = <K extends Listened>(type: K, e: GameEvents[K]): Cue[] => {
    const list: Cue[] = [], first = l.hear(type, e);
    if (first) list.push({ ...first });
    for (let c = l.next(); c; c = l.next()) list.push({ ...c });
    return list;
  };
  /** A picture with him at this place. */
  const look = (pos: Vec3): void => { l.look({ id: ME, pos, anim: 'idle' } as CharacterView, false); };
  return { hear, over: () => l.over(), look };
}
const tell = (kind: Tell, duration: number, enemyId = 501): GameEvents['enemyTelegraph'] => ({ enemyId, pos: v3(3, 0, 4), kind, duration });
const killed = (targetId: number, dies = true): GameEvents['hit'] => ({ attackerId: ME, targetId, pos: v3(), damage: 1, kind: 'fire', dir: up, killed: dies, heavy: false });

describe('the enemies’ swings', () => {
  const swing = (who: Partial<EnemySpawn> | null) => hearsAll(who).hear('swipe', { ownerId: 501, pos: v3(1, 2, 3), dir: up, planeNormal: up, radius: 2, arc: 2, comboIndex: 0, air: false });
  const ninjas: Record<NinjaClass, SoundName> = {
    blade: 'foe-swing', phantom: 'foe-swing', bandit: 'foe-swing', archer: 'foe-swing', wisp: 'foe-swing',
    wanderer: 'foe-swing-long', lieutenant: 'foe-swing-long', sorcerer: 'foe-swing-long', sorceress: 'foe-swing-long',
    heavy: 'foe-swing-heavy', berserker: 'foe-swing-heavy',
  };
  it.each(Object.keys(ninjas) as NinjaClass[])('%s', (cls) => {
    expect(swing({ class: cls })).toEqual([expect.objectContaining({ name: ninjas[cls], x: 1, owner: 501, own: false })]);
  });
  const bosses: Record<BossId, SoundName> = { banditKing: 'foe-swing-heavy', dragonEmpress: 'foe-swing-long', hollowRonin: 'foe-swing-long', shogun: 'foe-swing-long' };
  it.each(Object.keys(bosses) as BossId[])('%s', (boss) => expect(swing({ kind: 'shogun', boss })[0].name).toBe(bosses[boss]));

  it('the old Shogun, a red without a class, and one who is not in the list', () => {
    expect([{ kind: 'shogun' as const }, {}, null].map((who) => swing(who)[0].name)).toEqual(['foe-swing-long', 'foe-swing', 'foe-swing']);
  });
});

describe('bow and magic', () => {
  const names = (list: Cue[]) => list.map((c) => c.name);
  const throws = (kind: GameEvents['throw']['kind'], ownerId = 501): GameEvents['throw'] => ({ ownerId, projectileId: 70, pos: v3(3, 1, 4), vel: up, ...(kind ? { kind } : {}) });

  it('an archer who draws is heard drawing and nothing else; anybody else’s shot has the general warning', () => {
    const { hear } = hearsAll({ class: 'archer' });
    const draws = hear('enemyTelegraph', tell('shoot', 0.9));
    expect(names(draws)).toEqual(['bow-draw']);
    expect(draws[0]).toMatchObject({ x: 3, z: 4, owner: 501, own: false, after: 0 });
    expect(names(hear('enemyTelegraph', tell('slash', 0.4))), 'his knife').toEqual(['warn-light']);
    expect(names(hearsAll(null).hear('enemyTelegraph', tell('shoot', 0.9)))).toEqual(['warn-light']);
  });

  it('what leaves the hand', () => {
    const { hear } = hearsAll({ class: 'archer' });
    expect(names(hear('throw', throws('arrow')))).toEqual(['bow-release']);
    expect(names(hear('throw', throws('light')))).toEqual(['light-throw']);
    expect(names(hear('throw', throws('fireBolt')))).toEqual(['fireball']);
    expect(hear('throw', throws('fireBolt', ME)), 'his own is the breath').toEqual([]);
  });

  it('a spell gathers until the announced time is over', () => {
    for (const s of [0.8, 1.2]) {
      const [charge, ...rest] = hearsAll({ class: 'sorcerer' }).hear('enemyTelegraph', tell('fire', s));
      expect(charge).toMatchObject({ name: 'cast-charge', owner: 501, after: 0, ends: s });
      expect(rest).toEqual([]);
    }
  });

  it('the petal wave rises and then rolls; her other spells gather with a sound of their own', () => {
    const { hear } = hearsAll({ class: 'sorceress' });
    const wave = hear('enemyTelegraph', tell('fire', 1));
    expect(names(wave)).toEqual(['petal-swell', 'petal-wave']);
    expect(wave[0]).toMatchObject({ after: 0, ends: 1 });
    expect(wave[1]).toMatchObject({ x: 3, z: 4, owner: 501, own: false, after: 1 });
    expect(wave[1].ends).toBeUndefined();
    expect(names(hear('enemyTelegraph', tell('fire', 1.2)))).toEqual(['cast-light']);
  });

  const ground = (kind: GameEvents['groundTell']['kind'], tellId?: number, ownerId = 501): GameEvents['groundTell'] => ({ ownerId, kind, a: v3(5, 0, 6), duration: 3, ...(tellId === undefined ? {} : { tellId }) });
  it('the ring and the rain of fire are heard when that very tell is lit, once', () => {
    const { hear } = hearsAll({ class: 'sorcerer' });
    expect(hear('groundTell', ground('fireRing', 1))).toEqual([]);
    expect(hear('groundTell', ground('fireCage', 2))).toEqual([]);
    expect(hear('groundTell', ground('fireDisc', 3))).toEqual([]);
    expect(hear('groundTellLit', { ownerId: 502, tellId: 1 }), 'another’s').toEqual([]);
    expect(hear('groundTellLit', { ownerId: 501, tellId: 3 }), 'a landing bolt').toEqual([]);
    expect(hear('groundTellLit', { ownerId: 501, tellId: 2 })).toEqual([expect.objectContaining({ name: 'fire-rain', x: 5, z: 6, owner: 501, own: false })]);
    expect(names(hear('groundTellLit', { ownerId: 501, tellId: 1 }))).toEqual(['fire-ring']);
    expect(hear('groundTellLit', { ownerId: 501, tellId: 1 })).toEqual([]);
  });

  it('the rain falls where the cage stands by then, not where it was announced', () => {
    const { hear } = hearsAll({ class: 'sorcerer' });
    hear('groundTell', ground('fireCage', 2));
    hear('groundTellMove', { ownerId: 501, tellId: 2, a: v3(9, 1, 8) });
    expect(hear('groundTellLit', { ownerId: 501, tellId: 2 })[0]).toMatchObject({ x: 9, y: 1, z: 8 });
  });

  it('says whose announced sounds are over: called off, dead, or announced anew', () => {
    const { hear, over } = hearsAll({ class: 'sorcerer' });
    expect(hear('enemyTelegraph', tell('fire', 0))).toEqual([]);
    expect(over()).toBe(501);
    hear('jump', { id: ME, pos: v3(), kind: 'ground' });
    expect(over(), 'only of the last event').toBeNull();
    hear('hit', killed(501)); // (by fire: silent itself)
    expect(over()).toBe(501);
    hear('hit', killed(501, false));
    expect(over(), 'a blow he survives').toBeNull();
    hear('enemyTelegraph', tell('fire', 0.8));
    expect(over()).toBe(501);
  });
});

describe('the cries', () => {
  const names = (list: Cue[]) => list.map((c) => c.name);
  const berserk = (ownerId: number): GameEvents['abilityUsed'] => ({ ownerId, id: 'berserk', pos: v3(1, 0, 2), dir: up });

  it('his own, with the beginning of Berserk, both at his body; nobody else’s, and no other power has one', () => {
    const { hear } = hearsAll({ class: 'archer' });
    const both = hear('abilityUsed', berserk(ME));
    expect(names(both)).toEqual(['berserk-start', 'cry-player']);
    for (const c of both) expect(c, c.name).toMatchObject({ x: 1, z: 2, owner: ME, own: true, after: 0 });
    expect(hearsAll({ class: 'sorceress' }).hear('enemyTelegraph', tell('fire', 1))[1], 'another event’s second sound is not at his body').toMatchObject({ name: 'petal-wave', own: false });
    expect(names(hear('enemyTelegraph', tell('shoot', 0.9))), 'and the next event has one of its own only').toEqual(['bow-draw']);
    expect(hear('abilityUsed', berserk(501))).toEqual([]);
    expect(names(hear('abilityUsed', { ...berserk(ME), id: 'fire' }))).toEqual(['breath-out']);
    expect(names(hear('abilityUsed', { ...berserk(ME), id: 'phase' }))).toEqual(['phase-still']);
  });

  const KING: Partial<EnemySpawn> = { kind: 'shogun', boss: 'banditKing', pos: v3(20, 1, 30) };
  const phase = (p: 1 | 2 | 3, boss: BossId | undefined = 'banditKing', enemyId = 501): GameEvents['bossPhase'] => ({ enemyId, fortId: 1, phase: p, ...(boss ? { boss } : {}) });
  const blow = (targetId: number, pos: Vec3): GameEvents['hit'] => ({ ...killed(targetId, false), pos });

  it('the Bandit King’s, as he enters his second phase and his third', () => {
    const { hear } = hearsAll(KING);
    expect(hear('bossPhase', phase(1)), 'the fight begins').toEqual([]);
    for (const p of [2, 3] as const) expect(hear('bossPhase', phase(p)), `${p}`).toEqual([expect.objectContaining({ name: 'cry-king', owner: 501, own: false, after: 0 })]);
  });

  it('another boss’s phase is silent', () => {
    for (const boss of ['dragonEmpress', 'hollowRonin', 'shogun'] as const) for (const p of [1, 2, 3] as const) expect(hearsAll({ ...KING, boss }).hear('bossPhase', phase(p, boss)), `${boss} ${p}`).toEqual([]);
    expect(hearsAll({ kind: 'shogun' }).hear('bossPhase', { enemyId: 501, fortId: 1, phase: 2 }), 'the old Shogun').toEqual([]);
  });

  it('it comes from where he last was: the last blow he took or announced, not another’s', () => {
    const { hear } = hearsAll(KING);
    const from = () => { const { x, y, z } = hear('bossPhase', phase(2))[0]; return [x, y, z]; };
    expect(from(), 'nothing seen of him: his post').toEqual([20, 1, 30]);
    hear('enemyTelegraph', { ...tell('slash', 0.5), pos: v3(12, 1, 13) });
    expect(from()).toEqual([12, 1, 13]);
    hear('hit', blow(501, v3(7, 2, 8)));
    expect(from()).toEqual([7, 2, 8]);
    hear('enemyTelegraph', { ...tell('slash', 0), pos: v3(5, 1, 6) });
    expect(from(), 'also of a warning called off').toEqual([5, 1, 6]);
    hear('hit', blow(777, v3(90, 0, 90)));
    hear('enemyTelegraph', { ...tell('slash', 0.5, 777), pos: v3(91, 0, 91) });
    expect(from()).toEqual([5, 1, 6]);
  });

  it('a King nobody knows the place of is silent', () => {
    expect(hearsAll(null).hear('bossPhase', phase(2))).toEqual([]);
  });
});

describe('the roars', () => {
  const man = (id: number, cls: NinjaClass, groupId = 1): EnemySpawn => ({ id, kind: 'ninja', class: cls, pos: v3(), yaw: 0, groupId });
  const alert = (enemyId = 501, level: GameEvents['awareness']['level'] = 'alert'): GameEvents['awareness'] => ({ enemyId, pos: v3(3, 0, 4), level });
  const names = (list: Cue[]) => list.map((c) => c.name);
  const among = (...enemies: EnemySpawn[]) => hearsAll(null, { spawns: { ...makeTestLevel().spawns, enemies } }).hear;

  it('a berserker’s and a knight’s, from where he stands, as he goes for the player; nobody else has one', () => {
    for (const [cls, name] of [['berserker', 'berserker-roar'], ['heavy', 'heavy-roar']] as const)
      expect(among(man(501, cls))('awareness', alert()), cls).toEqual([expect.objectContaining({ name, x: 3, z: 4, owner: 501, own: false, gain: 1, after: 0 })]);
    for (const cls of ['blade', 'archer', 'phantom', 'bandit', 'lieutenant', 'wanderer', 'sorcerer', 'sorceress', 'wisp'] as const) expect(among(man(501, cls))('awareness', alert()), cls).toEqual([]);
    for (const who of [null, { kind: 'shogun' }, { kind: 'shogun', boss: 'banditKing' }] as (Partial<EnemySpawn> | null)[]) expect(hearsAll(who).hear('awareness', alert()), JSON.stringify(who)).toEqual([]);
  });

  it('nobody shouts where the page asks for quiet, and he does as soon as it does not', () => {
    let quiet = true;
    const l = createListener({ level: { ...makeTestLevel(), spawns: { ...makeTestLevel().spawns, enemies: [man(501, 'heavy')] } }, physics: { raycast: () => null }, playerId: () => ME, quiet: () => quiet });
    expect(l.hear('awareness', alert())).toBeNull();
    quiet = false;
    expect(l.hear('awareness', alert())?.name).toBe('heavy-roar');
  });

  it('not while he only suspects something, nor as he gives up; and that does not use up his roar', () => {
    const hear = among(man(501, 'berserker'));
    for (const level of ['suspicious', 'unaware'] as const) expect(hear('awareness', alert(501, level)), level).toEqual([]);
    expect(names(hear('awareness', alert()))).toEqual(['berserker-roar']);
  });

  it('once each, however often he loses and finds the player', () => {
    const hear = among(man(501, 'heavy'), man(502, 'heavy'));
    expect(names(hear('awareness', alert()))).toEqual(['heavy-roar']);
    hear('awareness', alert(501, 'unaware'));
    expect(hear('awareness', alert())).toEqual([]);
    expect(names(hear('awareness', alert(502))), 'the other one still has his').toEqual(['heavy-roar']);
  });

  it('again after his own group’s battle has been set back, not after another’s; and everybody after the player has died', () => {
    const hear = among(man(501, 'heavy', 1), man(502, 'berserker', 2));
    const roar = () => [501, 502].flatMap((id) => names(hear('awareness', alert(id))));
    expect(roar()).toEqual(['heavy-roar', 'berserker-roar']);
    expect(roar()).toEqual([]);
    expect(hear('battleReset', { groupId: 1, posts: [] })).toEqual([]);
    expect(roar()).toEqual(['heavy-roar']);
    hear('battleReset', { groupId: 2, posts: [] });
    expect(roar()).toEqual(['berserker-roar']);
    hear('battleReset', { groupId: 7, posts: [] });
    expect(roar()).toEqual([]);
    expect(hear('playerRespawn', { pos: v3() })).toEqual([]);
    expect(roar()).toEqual(['heavy-roar', 'berserker-roar']);
  });

  it('his death is told apart from a warning that is replaced or called off', () => {
    const l = createListener({ level: { ...makeTestLevel(), spawns: { ...makeTestLevel().spawns, enemies: [man(501, 'berserker')] } }, physics: { raycast: () => null }, playerId: () => ME });
    const after = <K extends Listened>(type: K, e: GameEvents[K]) => { l.hear(type, e); return [l.over(), l.dies()]; };
    expect(after('enemyTelegraph', tell('rush', 0.65))).toEqual([501, false]);
    expect(after('hit', killed(501, false))).toEqual([null, false]);
    expect(after('hit', killed(501))).toEqual([501, true]);
    expect(after('enemyTelegraph', tell('rush', 0)), 'only of the last event').toEqual([501, false]);
  });
});

describe('the knight’s blow from above', () => {
  /** A knight 501 and a second one 502, drawn as `drawn` says; nobody else is. */
  function watched() {
    const drawn = new Map<number, Pick<CharacterView, 'pos' | 'anim'>>();
    const enemies = ([[501, 'heavy'], [502, 'heavy'], [503, 'berserker']] as const).map(([id, cls]): EnemySpawn => ({ id, kind: 'ninja', class: cls, pos: v3(), yaw: 0, groupId: 1 }));
    const l = createListener({ level: { ...makeTestLevel(), spawns: { ...makeTestLevel().spawns, enemies } }, physics: { raycast: () => null }, playerId: () => ME, seen: (id) => drawn.get(id) });
    const frame = (): Cue[] => { const list: Cue[] = []; for (let c = l.strike(); c; c = l.strike()) list.push({ ...c }); return list; };
    const draw = (anim: CharacterView['anim'], id = 501): Cue[] => { drawn.set(id, { pos: v3(id - 498, 0, 4), anim }); return frame(); };
    return { l, drawn, frame, draw };
  }

  it('is heard in the frame in which he is seen to strike, once, its thud with the blade', () => {
    const { l, draw } = watched();
    expect(draw('slam'), 'nothing was announced').toEqual([]);
    l.hear('enemyTelegraph', tell('slam', 0.8));
    expect(l.next(), 'nothing goes with the warning').toBeNull();
    for (let i = 0; i < 48; i++) expect(draw('windup'), `frame ${i}`).toEqual([]);
    expect(draw('slam')).toEqual([expect.objectContaining({ name: 'foe-overhead', x: 3, z: 4, owner: 501, own: false, his: false, falls: 0.08, after: 0 })]);
    for (const anim of ['slam', 'recover', 'windup', 'slam'] as const) expect(draw(anim), anim).toEqual([]);
    expect(l.hear('jump', { id: ME, pos: v3(), kind: 'ground' })!.falls, 'the next sound knows nothing of it').toBeUndefined();
  });

  it('is silent for good when he is stopped, dies, is gone, calls it off or announces another', () => {
    const ends: [string, (w: ReturnType<typeof watched>) => Cue[]][] = [
      ['stopped', (w) => w.draw('stagger')],
      ['back to nothing', (w) => w.draw('idle')],
      ['dead', (w) => w.draw('dead')],
      ['killed as he strikes', (w) => { w.l.hear('hit', killed(501)); return w.draw('slam'); }],
      ['gone', (w) => { w.drawn.delete(501); return w.frame(); }],
      ['called off', (w) => { w.l.hear('enemyTelegraph', tell('slam', 0)); return []; }],
      ['another blow', (w) => { w.l.hear('enemyTelegraph', tell('sweep', 0.7)); return []; }],
    ];
    for (const [name, end] of ends) {
      const w = watched();
      w.l.hear('enemyTelegraph', tell('slam', 0.8));
      expect(w.draw('windup'), name).toEqual([]);
      expect([...end(w), ...w.draw('windup'), ...w.draw('slam')], name).toEqual([]);
    }
  });

  it('is his alone: no other blow of his has it, and nobody else’s slam', () => {
    for (const [kind, id] of [['sweep', 501], ['thrust', 501], ['slash', 501], ['slam', 503], ['slam', 777]] as const) {
      const { l, draw } = watched();
      l.hear('enemyTelegraph', tell(kind, 0.8, id));
      expect([...draw('windup', id), ...draw('slam', id)], `${kind} ${id}`).toEqual([]);
    }
  });

  it('two at once are two', () => {
    const { l, drawn, frame, draw } = watched();
    for (const id of [501, 502]) l.hear('enemyTelegraph', tell('slam', 0.8, id));
    for (const id of [501, 502]) drawn.set(id, { pos: v3(id, 0, 0), anim: 'windup' });
    expect(frame()).toEqual([]);
    expect(draw('slam', 502).map((c) => c.owner)).toEqual([502]);
    expect(draw('slam').map((c) => c.owner)).toEqual([501]);
  });
});

/** Two shrines, and a plain checkpoint between them. */
const SHRINES: Checkpoint[] = [{ id: 1, pos: v3(0, 0, 0), shrine: true }, { id: 2, pos: v3(14, 0, 0) }, { id: 3, pos: v3(20, 1, 0), shrine: true }];
describe('a shrine', () => {
  const heal = (source: GameEvents['heal']['source'] = 'shrine'): GameEvents['heal'] => ({ amount: 1, source });

  it('is heard at its place when he reaches it; a plain checkpoint, which nobody sees, is silent', () => {
    const { hear } = hearsAll(null, { checkpoints: SHRINES });
    expect(hear('checkpoint', { id: 3, pos: v3(20, 1, 0) })).toEqual([expect.objectContaining({ name: 'shrine', x: 20, y: 1, z: 0, own: false, after: 0 })]);
    expect(hear('checkpoint', { id: 2, pos: v3(14, 0, 0) })).toEqual([]);
    expect(hear('checkpoint', { id: 77, pos: v3() })).toEqual([]);
  });

  it('is heard when it heals him, from the shrine nearest to him', () => {
    const { hear, look } = hearsAll(null, { checkpoints: SHRINES });
    expect(hear('heal', heal()), 'before the first picture nobody knows where he is').toEqual([]);
    look(v3(13, 0, 1));
    expect(hear('heal', heal())).toEqual([expect.objectContaining({ name: 'shrine', x: 20, y: 1, z: 0, own: false })]);
    look(v3(2, 0, 1));
    expect(hear('heal', heal())[0].x).toBe(0);
  });

  it('nothing else that heals him is a shrine', () => {
    const { hear, look } = hearsAll(null, { checkpoints: SHRINES });
    look(v3());
    for (const s of ['finisher', 'boss', 'assassination', 'well'] as const) expect(hear('heal', heal(s)), s).toEqual([]);
  });

  it('a level without shrines has no place for it', () => {
    const { hear, look } = hearsAll(null, { checkpoints: [SHRINES[1]] });
    look(v3());
    expect(hear('heal', heal())).toEqual([]);
  });
});

describe('an arrow flies past', () => {
  const him = { pos: v3(0, 10, 0) };
  const arrow = (z: number, side: number, more: Partial<ProjectileView> = {}): ProjectileView => ({ id: 7, kind: 'arrow', owner: 'enemy', pos: v3(side, 11.08, z), vel: v3(0, 0, -34), spin: 0, stuck: false, ...more });
  const listener = () => createListener({ level: makeTestLevel(), physics: { raycast: () => null }, playerId: () => ME });
  /** From 12 m before him to `to` m, `by` m a picture. */
  const fly = (side: number, o: { to?: number; by?: number; more?: Partial<ProjectileView>; l?: ReturnType<typeof listener> } = {}) => {
    const l = o.l ?? listener(), list: (Cue & { seen: number })[] = [];
    for (let z = 12; z >= (o.to ?? -12); z -= o.by ?? 0.57) {
      const c = l.pass(arrow(z, side, o.more), him);
      if (c) list.push({ ...c, seen: z });
    }
    return list;
  };

  it('at 1 m: once, as it begins to go away, from where it was nearest', () => {
    const list = fly(1);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ name: 'arrow-pass', x: 1, owner: 7, own: false });
    expect(list[0].z).toBeCloseTo(0);
    expect(list[0].seen).toBeLessThan(0);
    expect(list[0].seen).toBeGreaterThan(-0.6);
  });

  it('also with few pictures a second, when none shows it near him', () => {
    expect(fly(1, { by: 8 })).toHaveLength(1);
    expect(fly(5, { by: 8 })).toHaveLength(0);
  });

  it('3 m is near enough, 5 m is not', () => {
    expect(fly(2.9)).toHaveLength(1);
    expect(fly(3.1)).toHaveLength(0);
    expect(fly(5)).toHaveLength(0);
  });

  it('each arrow for itself', () => {
    const l = listener();
    expect([7, 8, 7].map((id) => fly(1, { l, more: { id } }).length)).toEqual([1, 1, 0]);
  });

  it('one that flies past him and sticks behind him before the next picture is heard; one that has stuck since before is not', () => {
    const l = listener();
    expect([l.pass(arrow(5, 1), him), l.pass(arrow(-4, 1, { stuck: true }), him)?.name, l.pass(arrow(-4, 1, { stuck: true }), him)]).toEqual([null, 'arrow-pass', null]);
    for (const at of [4, 0, -4]) expect(l.pass(arrow(at, 1, { id: 9, stuck: true }), him), `${at}`).toBeNull();
  });

  it('silent: one that hits him or sticks before him, his own, and what is no arrow', () => {
    expect(fly(0, { to: 0.4 })).toHaveLength(0);
    const l = listener();
    fly(1, { l, to: 2 });
    for (let i = 0; i < 5; i++) expect(l.pass(arrow(1.8, 1, { stuck: true }), { pos: v3(0, 10, -i) }), 'and he walks away from it').toBeNull();
    expect(fly(1, { more: { owner: 'player' } })).toHaveLength(0);
    for (const kind of ['shuriken', 'fireBolt', 'light'] as const) expect(fly(1, { more: { kind } }), kind).toHaveLength(0);
  });

  it('one that stands still between two steps of the simulation has not passed, though he is drawn moving away', () => {
    const l = listener();
    fly(1, { l, to: 2 });
    const at = arrow(1.5, 1);
    expect(l.pass(at, him)).toBeNull();
    expect(l.pass(at, { pos: v3(0, 10, -0.1) })).toBeNull();
    expect(l.pass(arrow(-0.5, 1), him)?.name).toBe('arrow-pass');
  });
});

describe('what the engine does with it', () => {
  let audio: GameAudio | null = null;
  afterEach(() => {
    audio?.dispose();
    audio = null;
    vi.unstubAllGlobals();
  });
  async function play(who: Partial<EnemySpawn>, more: Partial<Level> = {}, seen?: (id: number) => Pick<CharacterView, 'pos' | 'anim'> | undefined) {
    fakeBrowser((n, v) => vi.stubGlobal(n, v), SOUND_NAMES);
    const level = { ...makeTestLevel(), ...among(who), ...more };
    const events = new EventBus<GameEvents>();
    const a = (audio = createAudio({ events, level, physics: new PhysicsWorld(level), playerId: () => ME, seen }));
    a.frame(camera(), false);
    a.load();
    window.dispatchEvent(new Event('click'));
    await vi.waitFor(() => expect(a.ready).toBe(true));
    const ctx = FakeContext.all[0];
    ctx.currentTime = 10;
    const played = () => a.heard.filter((h) => !h.silent).map((h) => h.name);
    return { events, ctx, a, names: played, src: (name: SoundName, nth = 0) => ctx.sources[played().flatMap((n, i) => (n === name ? [i] : []))[nth]] };
  }
  /** Faded to nothing, not cut, and over within 0.05 s of `now`. */
  const faded = (s: ReturnType<Awaited<ReturnType<typeof play>>['src']>, now: number) => {
    const last = s.to!.gain.calls.at(-1)!;
    expect(last).toMatchObject({ how: 'ramp', to: 0 });
    expect(last.at - now).toBeGreaterThan(0.02);
    expect(s.stopAt).toBeGreaterThanOrEqual(last.at);
    expect(s.stopAt - now).toBeLessThanOrEqual(0.05);
  };

  it('plays all sounds of one event, the gathering so that it ends in time (the test’s takes are 3 s long)', async () => {
    const { events, names, src } = await play({ class: 'sorcerer' });
    events.emit('enemyTelegraph', tell('fire', 0.8));
    expect(names()).toEqual(['cast-charge']);
    const s = src('cast-charge');
    expect(s.when).toBe(0);
    expect((3 - s.offset) / s.playbackRate.value).toBeCloseTo(0.8);
    expect(s.to!.gain.calls.slice(-2).map((c) => [c.how, c.to > 0]), 'from the middle of a take: with a fade').toEqual([['set', false], ['ramp', true]]);
  });

  it('and the next sound begins at its beginning', async () => {
    const { events, src } = await play({ class: 'wanderer' });
    events.emit('enemyTelegraph', tell('rush', 0.9));
    expect((3 - src('ronin-draw').offset) / src('ronin-draw').playbackRate.value).toBeCloseTo(0.9);
    events.emit('throw', { ownerId: 501, projectileId: 70, pos: v3(3, 1, 4), vel: up, kind: 'arrow' });
    expect(src('bow-release').offset).toBeLessThan(0.01);
  });

  it('a gathering shorter than the announced time begins later', async () => {
    const { events, src } = await play({ class: 'sorcerer' });
    events.emit('enemyTelegraph', tell('fire', 4));
    const s = src('cast-charge');
    expect(s.offset).toBeLessThan(0.01);
    expect(s.when - 10 + 3 / s.playbackRate.value).toBeCloseTo(4);
  });

  it('three bolts in one step are one sound', async () => {
    const { events, names } = await play({ class: 'sorcerer' });
    for (let i = 0; i < 3; i++) events.emit('throw', { ownerId: 501, projectileId: 70 + i, pos: v3(3, 1, 4), vel: up, kind: 'fireBolt' });
    expect(names()).toEqual(['fireball']);
  });

  const ends: [string, (e: EventBus<GameEvents>) => void][] = [
    ['called off', (e) => e.emit('enemyTelegraph', tell('fire', 0))],
    ['his death', (e) => e.emit('hit', killed(501))],
  ];
  it.each(ends)('%s: the bow falls silent, another’s warning does not', async (_, end) => {
    const { events, ctx, src } = await play({ class: 'archer' });
    events.emit('enemyTelegraph', tell('fire', 0.9, 777));
    events.emit('enemyTelegraph', tell('shoot', 0.9));
    ctx.currentTime = 10.3;
    end(events);
    faded(src('bow-draw'), 10.3);
    expect(src('cast-charge').stopped).toBe(false);
  });
  it.each(ends)('%s: the gathering, too, but not another enemy’s', async (_, end) => {
    const { events, ctx, src } = await play({ class: 'sorcerer' });
    events.emit('enemyTelegraph', tell('fire', 1.2, 777));
    ctx.currentTime = 10.1;
    events.emit('enemyTelegraph', tell('fire', 1.2));
    ctx.currentTime = 10.3;
    end(events);
    const [theirs, his] = [src('cast-charge'), src('cast-charge', 1)];
    faded(his, 10.3);
    expect(theirs.stopped).toBe(false);
  });
  it.each(ends)('%s: one gathering that stands for two enemies goes on for the other, and falls silent with him', async (_, end) => {
    const { events, names, ctx, src } = await play({ class: 'sorcerer' });
    events.emit('enemyTelegraph', tell('fire', 1.2));
    events.emit('enemyTelegraph', tell('fire', 1.2, 777));
    expect(names()).toEqual(['cast-charge']);
    ctx.currentTime = 10.3;
    end(events);
    expect(src('cast-charge').stopped).toBe(false);
    ctx.currentTime = 10.6;
    events.emit('enemyTelegraph', tell('fire', 0, 777));
    faded(src('cast-charge'), 10.6);
  });
  it('… and if the other one is called off first, it is over with the first', async () => {
    const { events, ctx, src } = await play({ class: 'sorcerer' });
    events.emit('enemyTelegraph', tell('fire', 1.2));
    events.emit('enemyTelegraph', tell('fire', 1.2, 777));
    ctx.currentTime = 10.3;
    events.emit('enemyTelegraph', tell('fire', 0, 777));
    expect(src('cast-charge').stopped).toBe(false);
    events.emit('enemyTelegraph', tell('fire', 0));
    faded(src('cast-charge'), 10.3);
  });
  it.each(ends)('%s: the petal wave that has not begun never does; one that rolls rolls on', async (_, end) => {
    for (const [at, rolls] of [[10.5, false], [11.2, true]] as const) {
      const { events, ctx, src } = await play({ class: 'sorceress' });
      events.emit('enemyTelegraph', tell('fire', 1));
      expect(src('petal-wave').when).toBeCloseTo(11);
      ctx.currentTime = at;
      end(events);
      const wave = src('petal-wave');
      expect(wave.stopped, `${at}`).toBe(!rolls);
      if (rolls) continue;
      expect(wave.stopAt).toBeLessThan(wave.when);
      faded(src('petal-swell'), at);
    }
  });

  it('a new warning takes the place of the old one, even in the same moment', async () => {
    for (const at of [10.01, 10.5]) {
      const { events, ctx, src } = await play({ class: 'sorcerer' });
      events.emit('enemyTelegraph', tell('fire', 1.2));
      ctx.currentTime = at;
      events.emit('enemyTelegraph', tell('fire', 0.9));
      const [old, anew] = [src('cast-charge'), src('cast-charge', 1)];
      faded(old, at);
      expect(anew.stopped).toBe(false);
      expect((3 - anew.offset) / anew.playbackRate.value).toBeCloseTo(0.9);
    }
  });

  it('a berserker’s own rush turns his roar down and does not end it, nor does calling it off; his death does', async () => {
    const { events, names, ctx, src } = await play({ class: 'berserker' });
    events.emit('awareness', { enemyId: 501, pos: v3(3, 0, 4), level: 'alert' });
    ctx.currentTime = 11;
    events.emit('enemyTelegraph', tell('rush', 0.65));
    expect(names()).toEqual(['berserker-roar', 'warn-light']);
    const roar = src('berserker-roar');
    expect(roar.to!.gain.calls.at(-1)).toMatchObject({ how: 'target', at: 11 });
    ctx.currentTime = 11.2;
    events.emit('enemyTelegraph', tell('rush', 0));
    expect(roar.stopped).toBe(false);
    ctx.currentTime = 11.4;
    events.emit('hit', killed(501));
    faded(roar, 11.4);
  });

  it('the knight’s blow from above begins inside its take, so that the thud comes 0.08 s after he is seen to strike; never while paused', async () => {
    let anim: CharacterView['anim'] = 'windup';
    const { events, a, names, ctx, src } = await play({ class: 'heavy' }, {}, (id) => (id === 501 ? { pos: v3(3, 0, 4), anim } : undefined));
    events.emit('enemyTelegraph', tell('slam', 0.8));
    a.frame(camera(), false);
    ctx.currentTime = 10.8;
    anim = 'slam';
    a.frame(camera(), true);
    expect(names(), 'paused').toEqual(['warn-heavy']);
    a.frame(camera(), false);
    expect(names()).toEqual(['warn-heavy', 'foe-overhead']);
    const s = src('foe-overhead');
    expect([s.when, s.playbackRate.value]).toEqual([0, 1]);
    expect(s.offset).toBeCloseTo(SOUNDS['foe-overhead'].thud! - 0.08);
  });

  // WHAT WAS HEARD AS AN ANIMAL: a generated sound right after a man's voice
  it.each([['berserker', 'berserker-roar'], ['heavy', 'heavy-roar']] as const)('%s: for 2 s after his shout nothing generated is heard from him but steps, jumps and landings', async (cls, shout) => {
    const at = v3(3, 0, 4), dir = v3(0, 0, 1), id = 501;
    const blade = { ownerId: id, pos: at, dir, planeNormal: up, radius: 2, arc: 1, comboIndex: 0, air: false } as GameEvents['swipe'];
    const blow = (heavy: boolean): GameEvents['hit'] => ({ attackerId: id, targetId: ME, pos: at, damage: 1, kind: 'enemySlash', dir, killed: false, heavy });
    let anim: CharacterView['anim'] = 'windup';
    /** All he can say, and what else is heard of him. */
    const his: ((e: EventBus<GameEvents>, a: GameAudio) => void)[] = [
      (e) => e.emit('footstep', { id, pos: at, run: true, surface: 'terrain' }),
      (_, a) => a.frame(camera(), false, undefined, undefined, undefined, undefined, new Map([[id, [{ landing: false }]]])),
      (e) => e.emit('jump', { id, pos: at, kind: 'ground' }),
      (e) => e.emit('land', { id, pos: at, impact: 8 }),
      (e) => e.emit('land', { id, pos: at, impact: 14 }),
      (e) => e.emit('dodge', { id, pos: at, dir, air: false } as GameEvents['dodge']),
      ...(['slash', 'rush', 'slam', 'sweep', 'thrust'] as const).map((kind) => (e: EventBus<GameEvents>) => e.emit('enemyTelegraph', tell(kind, 0.6))),
      (e, a) => { anim = 'windup'; e.emit('enemyTelegraph', tell('slam', 0.8)); a.frame(camera(), false); anim = 'slam'; a.frame(camera(), false); },
      (e) => e.emit('swipe', blade),
      (e) => e.emit('hit', blow(false)),
      (e) => e.emit('hit', blow(true)),
      (e) => e.emit('deflect', { attackerId: id, targetId: ME, pos: at, dir, kind: 'enemySlash', guard: true } as unknown as GameEvents['deflect']),
    ];
    const heard = new Set<SoundName>();
    for (const say of his) for (const after of [0.01, 1, 1.99]) {
      const { events, a, ctx, names } = await play({ class: cls }, {}, (n) => (n === id ? { pos: at, anim } : undefined));
      events.emit('awareness', { enemyId: id, pos: at, level: 'alert' });
      expect(names()).toEqual([shout]);
      ctx.currentTime = 10 + after;
      say(events, a);
      for (const n of names().slice(1)) heard.add(n);
      a.dispose();
    }
    expect([...heard].filter((n) => SOUNDS[n].openai && !/^(step-|land-|jump$|hit-body)/.test(n))).toEqual([]);
    for (const n of ['warn-light', 'foe-swing-heavy', 'jump', 'land-soft', 'land-hard', cls === 'heavy' ? 'heavy-step-earth' : 'step-earth'] as const) expect([...heard], 'and the rest is').toContain(n);
  });

  it.each(['battleReset', 'playerRespawn'] as const)('%s: a shout that sounds or waits ends with the fight', async (type) => {
    const { events, ctx, names } = await play({ class: 'berserker' });
    events.emit('awareness', { enemyId: 501, pos: v3(3, 0, 4), level: 'alert' });
    expect(names()).toEqual(['berserker-roar']);
    const shout = ctx.sources.at(-1)!;
    if (type === 'battleReset') events.emit('battleReset', { groupId: 1 } as never);
    else events.emit('playerRespawn', { pos: v3() } as never);
    expect(shout.stopped).toBe(true);
  });

  it('one group starts over: only its own shouts are taken back, and the next one keeps its distance from the last that was heard', async () => {
    const enemies = [1, 2, 3].map((g): EnemySpawn => ({ id: 500 + g, kind: 'ninja', class: 'berserker', pos: v3(g, 0, 4), yaw: 0, groupId: g }));
    const { events, ctx } = await play({}, { spawns: { ...makeTestLevel().spawns, enemies } });
    const alert = (enemyId: number) => events.emit('awareness', { enemyId, pos: v3(3, 0, 4), level: 'alert' });
    alert(501); // at 10 s
    ctx.currentTime = 10.2;
    events.emit('battleReset', { groupId: 3, posts: [] });
    alert(502);
    const [first, second] = ctx.sources;
    expect(first.stopped, 'group 3 has nothing to do with it').toBe(false);
    expect(second.when, '1.5 s after the first').toBeCloseTo(11.5);
    ctx.currentTime = 10.4;
    events.emit('battleReset', { groupId: 2, posts: [] });
    expect([first.stopped, second.stopped], 'group 2: its own, which still waited').toEqual([false, true]);
    alert(503);
    expect(ctx.sources[2].when, 'the place is free again, the distance stays').toBeCloseTo(11.5);
    events.emit('battleReset', { groupId: 1, posts: [] });
    expect([first.stopped, ctx.sources[2].stopped], 'group 1: its own, which sounds').toEqual([true, false]);
  });

  it('the Hollow Ronin’s feint, told portal by portal, is heard as one: all three, also right after a ghost has risen near by', async () => {
    const { events, ctx, a, names } = await play({ class: 'wisp' });
    events.emit('groundTell', { ownerId: 501, kind: 'wispRise', a: v3(1, 0, 3), radius: 1, duration: 1.2, startTime: 0, tellId: 8 } as never);
    ctx.currentTime = 10.1;
    const portal = (portalId: number, actorId = 700) => events.emit('teleport', { actorId, phase: 'appear', from: v3(), to: v3(portalId * 4 - 4, 0, 5), duration: 0.6, portalId });
    for (const k of [0, 1, 2]) portal(k);
    a.frame(camera(), false);
    expect(names()).toEqual(['phase-in', 'phase-in', 'phase-in', 'phase-in']);
    expect(new Set(ctx.sources.slice(1).map((s) => s.to!.gain.value)).size).toBe(1);
    ctx.currentTime = 15;
    portal(0);
    portal(0, 701); // (another one's, in the same step: not part of it)
    a.frame(camera(), false);
    expect(names()).toHaveLength(6);
  });

  describe('one who is about to appear', () => {
    const appears = async () => {
      const it = await play({ class: 'phantom' });
      it.events.emit('teleport', { actorId: 501, phase: 'appear', from: v3(), to: v3(2, 0, 4), duration: 0.5 });
      return it;
    };
    const kill = (targetId: number): GameEvents['hit'] => ({ attackerId: ME, targetId, pos: v3(), damage: 9, kind: 'swipe', dir: up, killed: true, heavy: false });
    it.each([
      ['dies', 'hit', kill(501), false], ['is called back', 'teleportCancelled', { actorId: 501, pos: v3(), reason: 'hit' }, false],
      ['begins his fight anew', 'battleReset', { groupId: 1, posts: [] }, false], ['has lost him to a new start', 'playerRespawn', { pos: v3() }, false],
      ['sees another one die', 'hit', kill(777), true], ['sees another one called back', 'teleportCancelled', { actorId: 777, pos: v3(), reason: 'hit' }, true],
      ['sees another group begin anew', 'battleReset', { groupId: 99, posts: [] }, true],
    ] as const)('and %s in the same step', async (_, type, e, heard) => {
      const { events, a, names } = await appears();
      events.emit(type, e as never);
      a.frame(camera(), false);
      expect(names().includes('phase-in')).toBe(heard);
    });
    it.each([
      ['is hit', 'hit', { ...kill(501), killed: false }], ['dies', 'hit', kill(501)], ['is called back', 'teleportCancelled', { actorId: 501, pos: v3(), reason: 'hit' }], ['begins his fight anew', 'battleReset', { groupId: 1, posts: [] }],
    ] as const)('but who vanishes and %s in the same step is gone all the same: that is heard at once', async (_, type, e) => {
      const { events, names } = await play({ class: 'phantom' });
      events.emit('teleport', { actorId: 501, phase: 'vanish', from: v3(), to: v3(2, 0, 4), duration: 0.35 });
      expect(names()).toEqual(['phase-out']);
      events.emit(type, e as never);
      expect(names().filter((n) => n === 'phase-out')).toHaveLength(1);
    });
    it('waits while the game stands still', async () => {
      const { a, names } = await appears();
      a.frame(camera(), true);
      expect(names()).toEqual([]);
      a.frame(camera(), false);
      expect(names()).toEqual(['phase-in']);
    });
  });

  it('within two seconds after his shout his blow on the player is heard all the same, and nothing else generated of him; after them, from another one, or if he never shouted, that is too', async () => {
    const strike: GameEvents['hit'] = { attackerId: 501, targetId: ME, pos: v3(), damage: 1, kind: 'enemySlash', dir: up, killed: false, heavy: false };
    const alert: GameEvents['awareness'] = { enemyId: 501, pos: v3(3, 0, 4), level: 'alert' };
    const { events, ctx, names } = await play({ class: 'berserker' });
    events.emit('awareness', alert);
    events.emit('hit', strike);
    expect(names(), 'he must hear that he was hit').toEqual(['berserker-roar', 'hit-body']);
    events.emit('enemyTelegraph', tell('fire', 0.5, 501)); // ('cast-charge' is generated)
    expect(names()).toEqual(['berserker-roar', 'hit-body']);
    events.emit('enemyTelegraph', tell('fire', 0.5, 777));
    expect(names()).toEqual(['berserker-roar', 'hit-body', 'cast-charge']);
    ctx.currentTime = 12.01;
    events.emit('enemyTelegraph', tell('fire', 0.5, 501));
    expect(names()).toEqual(['berserker-roar', 'hit-body', 'cast-charge', 'cast-charge']);
    const next = await play({ class: 'berserker' });
    next.events.emit('enemyTelegraph', tell('slash', 0.5, 777));
    next.events.emit('awareness', alert); // (it gives way to the warning)
    next.events.emit('enemyTelegraph', tell('fire', 0.5, 501));
    expect(next.names()).toEqual(['warn-light', 'cast-charge']);
  });

  it('his star and an enemy’s that strike stone in the same moment are two sounds, and so are his blow and one that he takes', async () => {
    const { events, names } = await play({});
    const strikes = (attackerId: number, targetId: number): GameEvents['hit'] => ({ attackerId, targetId, pos: v3(), damage: 1, kind: attackerId === ME ? 'swipe' : 'enemySlash', dir: up, killed: false, heavy: false });
    events.emit('hit', strikes(ME, 501));
    events.emit('hit', strikes(501, ME));
    expect(names()).toEqual(['hit-body', 'hit-body']);
    for (const ownerId of [ME, 501]) events.emit('throw', { ownerId, projectileId: 70 + ownerId, pos: v3(0, 1, 2), vel: up });
    for (const ownerId of [ME, 501]) events.emit('projectileImpact', { projectileId: 70 + ownerId, pos: v3(3, 20, 3), normal: up, onEntity: false }); // (in the empty air: that counts as stone)
    expect(names().slice(2)).toEqual(['shuriken-throw', 'shuriken-throw', 'shuriken-stone', 'shuriken-stone']);
  });

  it.skipIf(!SOUNDS.shrine.made)('a shrine that is reached and heals in the same moment is one sound', async () => {
    const { events, a, names } = await play({}, { checkpoints: SHRINES });
    a.frame(camera(), false, { id: ME, pos: v3(1, 0, 1), anim: 'idle' } as CharacterView);
    events.emit('heal', { amount: 1, source: 'shrine' });
    events.emit('checkpoint', { id: 1, pos: v3() });
    expect(names()).toEqual(['shrine']);
  });

  it('an arrow is heard passing from the projectiles of the frame, also in a frame without his feet; paused, it is not', async () => {
    const me = { id: ME, pos: v3(), anim: 'idle' } as CharacterView;
    for (const paused of [false, true]) {
      const { a, names } = await play({ class: 'archer' });
      for (const z of [6, 3, 1, -1, -3]) a.frame(camera(), paused, me, [], undefined, [{ id: 9, kind: 'arrow', owner: 'enemy', pos: v3(1, 1.08, z), vel: v3(0, 0, -34), spin: 0, stuck: false }]);
      expect(names(), `${paused}`).toEqual(paused ? [] : ['arrow-pass']);
    }
  });
});

describe('gates', () => {
  const pos = v3(5, 2, 9);
  const shut = (state: 'shutting' | 'shut' | 'open', restored?: boolean): GameEvents['barredGateShut'] => ({ gateId: 3, pos, state, ...(restored ? { restored } : {}) });

  it('a bar lifts, but not on a restored snapshot', () => {
    expect(ears()('barredGate', { gateId: 3, pos, liftIn: 1.2 })).toMatchObject({ name: 'bar-lift', x: 5, y: 2, z: 9, own: false });
    expect(ears()('barredGate', { gateId: 3, pos, liftIn: 1.2, restored: true })).toBeNull();
  });

  it('it shuts behind him when it is solid, and lifts again if he is let out', () => {
    const hear = ears();
    expect(hear('barredGateShut', shut('shutting'))).toBeNull();
    expect(hear('barredGateShut', shut('shut'))).toMatchObject({ name: 'bar-shut', x: 5 });
    expect(hear('barredGateShut', shut('open'))?.name).toBe('bar-lift');
    expect(hear('barredGateShut', shut('open'))).toBeNull();
  });

  it('silent: a swing that eased back, and what a death puts back', () => {
    const hear = ears();
    hear('barredGateShut', shut('shutting'));
    expect(hear('barredGateShut', shut('open'))).toBeNull();
    hear('barredGateShut', shut('shut'));
    expect(hear('barredGateShut', shut('open', true))).toBeNull();
    expect(hear('barredGateShut', shut('open'))).toBeNull();
  });

  const forts = (gate = true): Partial<Level> => ({ forts: [{ ...makeTestLevel().forts[0], ...(gate ? { gate: box3(-3, 0, 150, 3, 4, 152) } : {}) } as Fort] });
  it('a fort’s gate swings, is shut and opens, each at the gate', () => {
    const hear = ears(forts());
    const at = { x: 0, y: 2, z: 151, own: false };
    expect(hear('gate', { fortId: 1, closed: false, closeIn: 0.9 })).toMatchObject({ name: 'gate-swing', ...at });
    expect(hear('gate', { fortId: 1, closed: true })).toMatchObject({ name: 'gate-shut', ...at });
    expect(hear('gate', { fortId: 1, closed: false })).toMatchObject({ name: 'gate-open', ...at });
  });

  it('one that swings back opens; one that stood open does not, nor does the seal', () => {
    const hear = ears(forts());
    expect(hear('gate', { fortId: 1, closed: false })).toBeNull();
    hear('gate', { fortId: 1, closed: false, closeIn: 0.9 });
    expect(hear('gate', { fortId: 1, closed: false })?.name).toBe('gate-open');
    expect(hear('gate', { fortId: 1, closed: false, seal: true })).toBeNull();
  });

  it('a fort without a gate, or an unknown one, has no place to sound from', () => {
    expect(ears(forts(false))('gate', { fortId: 1, closed: true })).toBeNull();
    expect(ears(forts())('gate', { fortId: 77, closed: true })).toBeNull();
  });
});

describe('his powers', () => {
  const used = (id: 'berserk' | 'fire' | 'phase', more: Partial<GameEvents['abilityUsed']> = {}): GameEvents['abilityUsed'] => ({ ownerId: ME, id, pos: v3(1, 0, 2), dir: up, ...more });
  const step = (phase: 'vanish' | 'appear', actorId = ME): GameEvents['teleport'] => ({ actorId, phase, from: v3(1, 0, 2), to: v3(7, 0, 2), duration: 0.1 });

  it('begin at his body', () => {
    const hear = ears();
    expect(hear('abilityUsed', used('berserk'))).toMatchObject({ name: 'berserk-start', own: true });
    expect(hear('abilityUsed', used('fire'))).toMatchObject({ name: 'breath-out', own: true });
    expect(hear('abilityUsed', used('phase'))).toMatchObject({ name: 'phase-still', own: true });
  });

  it('the breath leaves him with more force for each charge, and deeper', () => {
    const hear = ears();
    const [one, two, three] = ([1, 2, 3] as const).map((level) => { const c = hear('abilityUsed', used('fire', { level }))!; return { gain: c.gain, speed: c.speed }; });
    expect(three.gain).toBeCloseTo(1);
    expect(three.gain / two.gain).toBeCloseTo(dB(2));
    expect(two.gain / one.gain).toBeCloseTo(dB(2));
    expect([one.speed > two.speed, two.speed > three.speed]).toEqual([true, true]);
  });

  it('a Phase step is told by its teleport alone: from the place he left, and at him once he is there', () => {
    const hear = ears();
    expect(hear('abilityUsed', used('phase', { to: v3(7, 0, 2) }))).toBeNull();
    const gone = { ...hear('teleport', step('vanish'))! };
    expect(gone).toMatchObject({ name: 'phase-out', x: 1, own: false, after: 0 });
    const there = { ...hear('teleport', step('appear'))! };
    expect(there).toMatchObject({ name: 'phase-in', x: 7, own: true, after: 0.1 });
    // (at the level of its file the user's own step was 1 to 4 dB above what is round him)
    for (const c of [gone, there]) expect(20 * Math.log10(c.gain)).toBeCloseTo(6);
    expect(hear('jump', { id: ME, pos: v3(), kind: 'ground' })?.after, 'the next sound is at once again').toBe(0);
  });

  it('nobody else’s', () => {
    const hear = ears();
    for (const id of ['berserk', 'fire', 'phase'] as const) expect(hear('abilityUsed', used(id, { ownerId: 9 })), id).toBeNull();
  });

  it.each(['phantom', 'sorcerer', 'sorceress', 'wisp'] as const)('%s: whoever warps is heard with the player’s own sound at both ends, where he vanishes and where he appears, and at once', (cls) => {
    const { hear } = hearsAll({ class: cls });
    const gone = hear('teleport', step('vanish', 501));
    expect(gone).toHaveLength(1);
    expect(gone[0]).toMatchObject({ name: 'phase-out', x: 1, z: 2, owner: 501, own: false, his: false, after: 0 });
    expect(hear('teleport', { ...step('vanish', 501), duration: 0 }), 'gone and there in the same moment').toHaveLength(1);
    const there = hear('teleport', step('appear', 501));
    expect(there).toHaveLength(1);
    expect(there[0]).toMatchObject({ name: 'phase-in', x: 7, z: 2, owner: 501, own: false, after: 0 });
    // (under it, the user heard no warp: it begins with his warning. And no more than a little over it, "slightly" louder than it was with its wood: a warning is steel, and is heard above 2 kHz)
    for (const [n, c] of [['phase-out', gone[0]], ['phase-in', there[0]]] as const) {
      const over = SOUNDS[n].level + 20 * Math.log10(c.gain) - SOUNDS['warn-light'].level;
      expect(over, n).toBeGreaterThanOrEqual(4);
      expect(over, n).toBeLessThanOrEqual(5);
      expect(c.gain, 'his own is softer').toBeGreaterThan(dB(6));
    }
  });

  it('a ghost that rises has it too, where its mark is; no other mark on the ground', () => {
    const { hear } = hearsAll({ class: 'wisp' });
    const mark = (kind: string): GameEvents['groundTell'] => ({ ownerId: 501, kind, a: v3(4, 0, 5), radius: 1, duration: 1.2, startTime: 0, tellId: 8, danger: false } as never);
    expect(hear('groundTell', mark('wispRise'))).toMatchObject([{ name: 'phase-in', x: 4, z: 5, owner: 501, own: false }]);
    expect(hear('groundTell', mark('lane'))).toEqual([]);
  });

  it('the burst, on a wall and on a body, louder with its level; a bolt without a level is silent', () => {
    const hear = ears();
    const burst = (level: 1 | 2 | 3 | undefined, onEntity = false) => hear('projectileImpact', { projectileId: 40, pos: v3(9, 1, 0), normal: up, onEntity, ...(level ? { level } : {}) });
    expect(burst(1)).toMatchObject({ name: 'breath-burst', x: 9, own: false });
    expect(burst(3, true)?.name).toBe('breath-burst');
    expect(burst(3)!.gain).toBeGreaterThan(burst(2)!.gain);
    expect(burst(2)!.gain).toBeGreaterThan(burst(1)!.gain);
    expect(burst(undefined)).toBeNull();
    expect(burst(undefined, true)).toBeNull();
  });
});

describe('a sound without files', () => {
  let audio: GameAudio | null = null;
  afterEach(() => {
    audio?.dispose();
    audio = null;
    vi.unstubAllGlobals();
  });
  async function play() {
    fakeBrowser((n, v) => vi.stubGlobal(n, v), SOUND_NAMES);
    const level = makeTestLevel();
    const events = new EventBus<GameEvents>();
    const a = (audio = createAudio({ events, level, physics: new PhysicsWorld(level), playerId: () => ME }));
    a.frame(camera(), false);
    a.load();
    window.dispatchEvent(new Event('click'));
    await vi.waitFor(() => expect(a.ready).toBe(true));
    return { events, audio: a, ctx: FakeContext.all[0] };
  }
  const bar = (pos = v3(0, 0, 9)): GameEvents['barredGateShut'] => ({ gateId: 3, pos, state: 'shut' });

  it('the real recordings: one version each, at their own speed, and none of them generated', () => {
    const real = (Object.keys(SOUNDS) as SoundName[]).filter((n) => SOUNDS[n].real);
    expect(Object.fromEntries(real.map((n) => [n, SOUNDS[n].takes]))).toEqual({
      'warn-light': 5, 'warn-heavy': 3, 'foe-swing': 4, 'foe-swing-long': 4, 'foe-swing-heavy': 4, 'foe-overhead': 4,
      'heavy-step-earth': 4, 'heavy-step-stone': 5, 'heavy-step-wood': 5, 'berserker-roar': 1, 'heavy-roar': 1,
    });
    for (const n of real) expect([SOUNDS[n].made, SOUNDS[n].openai, SOUNDS[n].vary, SOUNDS[n].versions], n).toEqual([true, undefined, 0, 1]);
  });

  it('eighty-four are made, three of them of spring, three of summer and five of autumn, the next are not', () => {
    expect(SOUND_NAMES).toHaveLength(84);
    expect(SOUND_NAMES.filter((n) => SOUNDS[n].file).sort()).toEqual(['call-autumn', 'call-cricket', 'call-cuckoo', 'call-geese', 'call-jay', 'call-leaves', 'call-owl', 'call-spring', 'call-summer', 'season-spring', 'season-summer']);
    for (const n of Object.keys(SOUNDS) as SoundName[]) expect(SOUNDS[n].made, n).toBe(SOUND_NAMES.includes(n));
  });

  it('is listed as silent and makes no node; one with files is not silent', async () => {
    const { events, audio: a, ctx } = await play();
    const nodes = ctx.nodes.length;
    events.emit('barredGateShut', bar());
    expect(a.heard).toHaveLength(1);
    expect(a.heard[0]).toMatchObject({ name: 'bar-shut', silent: true });
    expect(ctx.nodes).toHaveLength(nodes);
    events.emit('chargeRelease', { ownerId: ME, pos: v3(), radius: 3, charge: 1 });
    expect(a.heard.at(-1)).toMatchObject({ name: 'sword-swish-heavy', silent: false });
    expect(ctx.sources).toHaveLength(1);
  });

  it('is not listed where it could not be heard', async () => {
    const { events, audio: a } = await play();
    events.emit('barredGateShut', bar(v3(0, 0, SOUNDS['bar-shut'].reach + 1)));
    expect(a.heard).toHaveLength(0);
  });

  it('a lasting one is listed once as it begins, and `lasting` shows it, without a node', async () => {
    const { audio: a, ctx } = await play();
    const burning = () => a.heard.filter((h) => h.name === 'fire-zone');
    const fire: FireZoneView = { id: 1, pos: v3(), radius: 1, age: 1, duration: 9, faction: 'enemy' };
    const go = (seconds: number, on: boolean) => {
      for (let i = 0; i < seconds * 60; i++) {
        ctx.currentTime += 1 / 60;
        a.frame(camera(), false, { pos: v3() } as CharacterView, on ? [fire] : []);
      }
    };
    go(1, false);
    const settled = ctx.nodes.length; // (the wind in the leaves has begun)
    expect(a.lasting['fire-zone']).toBe(0);
    expect(burning()).toHaveLength(0);
    go(1.5, true);
    expect(a.lasting['fire-zone']).toBe(1);
    expect(burning()).toHaveLength(1);
    expect(burning()[0].silent).toBe(true);
    go(3, false);
    expect(a.lasting['fire-zone']).toBe(0);
    expect(ctx.nodes).toHaveLength(settled);
  });
});
