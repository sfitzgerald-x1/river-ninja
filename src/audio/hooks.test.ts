// The hooks of the next sounds: which event is heard as what, and that a sound without files is listed and plays nothing.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BossId, CharacterView, EnemySpawn, Fort, GameEvents, Level, NinjaClass } from '../core/contract';
import { EventBus } from '../core/events';
import { box3, v3 } from '../core/math';
import { PhysicsWorld } from '../core/physics';
import { makeTestLevel } from '../core/testLevel';
import { FakeContext, camera, fakeBrowser } from './fakeAudio.testkit';
import { createAudio, type GameAudio } from './index';
import { createListener, type Cue, type Listened } from './listen';
import { SOUNDS, SOUND_NAMES, type SoundName } from './sounds';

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

  // every kind each class announces
  const ninjas: Record<NinjaClass, { light?: Tell[]; heavy?: Tell[] }> = {
    blade: { light: ['slash', 'throw'] },
    archer: { light: ['shoot', 'slash'] },
    phantom: { light: ['leap'] },
    bandit: { light: ['slash'] },
    lieutenant: { light: ['slash', 'sweep'] },
    berserker: { light: ['rush', 'slam', 'slash'] },
    wanderer: { light: ['rush', 'slash', 'throw'] },
    sorcerer: { light: ['fire'] },
    sorceress: { light: ['fire'] }, // her wave: below
    wisp: { light: ['rush'] },
    heavy: { light: ['slash'], heavy: ['slam', 'sweep', 'thrust'] },
  };
  it.each(Object.keys(ninjas) as NinjaClass[])('%s', (cls) => {
    for (const k of ninjas[cls].light ?? []) expect(heard({ class: cls }, k), k).toBe('warn-light');
    for (const k of ninjas[cls].heavy ?? []) expect(heard({ class: cls }, k), k).toBe('warn-heavy');
  });
  const bosses: Record<BossId, { light: Tell[]; heavy: Tell[] }> = {
    banditKing: { light: ['slash', 'throw'], heavy: ['rush', 'slam'] },
    dragonEmpress: { light: ['fire', 'slash'], heavy: [] },
    hollowRonin: { light: [], heavy: ['leap', 'rush'] },
    shogun: { light: ['fire'], heavy: ['slash', 'rush', 'leap'] },
  };
  it.each(Object.keys(bosses) as BossId[])('%s', (boss) => {
    for (const k of bosses[boss].light) expect(heard({ kind: 'shogun', boss }, k), k).toBe('warn-light');
    for (const k of bosses[boss].heavy) expect(heard({ kind: 'shogun', boss }, k), k).toBe('warn-heavy');
  });

  it('a spawn without a class is a blade, a shogun without a name the old one', () => {
    expect(heard({}, 'slash')).toBe('warn-light');
    expect(heard({ kind: 'shogun' }, 'thrust')).toBe('warn-heavy');
    expect(heard({ kind: 'shogun' }, 'slam', 0.9), 'his slam: one heart').toBe('warn-light');
    expect(heard({ kind: 'shogun' }, 'slam', 0.72), 'in his last phase: two').toBe('warn-heavy');
    expect(heard({ kind: 'shogun', boss: 'banditKing' }, 'slam', 0.9), 'the King’s: always two').toBe('warn-heavy');
    for (const k of ['sweep', 'slash'] as const) expect(heard({ kind: 'shogun' }, k), k).toBe('warn-light');
  });

  it('the sorceress announces every spell as fire: only her wave, told by its time, is heavy', () => {
    for (const [s, name] of [[0.7 + 0.3, 'warn-heavy'], [0.8, 'warn-light'], [1.2, 'warn-light'], [0.95, 'warn-light']] as const) expect(heard({ class: 'sorceress' }, 'fire', s), `${s} s`).toBe(name);
    expect(heard({ class: 'sorcerer' }, 'fire', 1)).toBe('warn-light');
  });

  it('one who is not in the list: light, but for the three blows only the heavy samurai has among those who cost two', () => {
    for (const k of ['slash', 'throw', 'shoot', 'leap', 'rush', 'fire'] as const) expect(heard(null, k), k).toBe('warn-light');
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

  it('a Phase step is told by its teleport alone: from the place he left, and at him once he is there', () => {
    const hear = ears();
    expect(hear('abilityUsed', used('phase', { to: v3(7, 0, 2) }))).toBeNull();
    expect(hear('teleport', step('vanish'))).toMatchObject({ name: 'phase-out', x: 1, own: false, after: 0 });
    expect(hear('teleport', step('appear'))).toMatchObject({ name: 'phase-in', x: 7, own: true, after: 0.1 });
    expect(hear('jump', { id: ME, pos: v3(), kind: 'ground' })?.after, 'the next sound is at once again').toBe(0);
  });

  it('nobody else’s', () => {
    const hear = ears();
    for (const id of ['berserk', 'fire', 'phase'] as const) expect(hear('abilityUsed', used(id, { ownerId: 9 })), id).toBeNull();
    for (const p of ['vanish', 'appear'] as const) expect(hear('teleport', step(p, 9)), p).toBeNull();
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
  const warn = (pos = v3(0, 0, 9)): GameEvents['enemyTelegraph'] => ({ enemyId: 900, pos, kind: 'slash', duration: 0.4 });

  it('twenty-seven are made, the next are not', () => {
    expect(SOUND_NAMES).toHaveLength(27);
    for (const n of Object.keys(SOUNDS) as SoundName[]) expect(SOUNDS[n].made, n).toBe(SOUND_NAMES.includes(n));
  });

  it('is listed as silent and makes no node; one with files is not silent', async () => {
    const { events, audio: a, ctx } = await play();
    const nodes = ctx.nodes.length;
    events.emit('enemyTelegraph', warn());
    expect(a.heard).toHaveLength(1);
    expect(a.heard[0]).toMatchObject({ name: 'warn-light', silent: true });
    expect(ctx.nodes).toHaveLength(nodes);
    events.emit('chargeRelease', { ownerId: ME, pos: v3(), radius: 3, charge: 1 });
    expect(a.heard.at(-1)).toMatchObject({ name: 'sword-swish-heavy', silent: false });
    expect(ctx.sources).toHaveLength(1);
  });

  it('is not listed where it could not be heard', async () => {
    const { events, audio: a } = await play();
    events.emit('enemyTelegraph', warn(v3(0, 0, SOUNDS['warn-light'].reach + 1)));
    expect(a.heard).toHaveLength(0);
  });

  it('a lasting one is listed once as it begins, and `lasting` shows it, without a node', async () => {
    const { audio: a, ctx } = await play();
    const berserk = () => a.heard.filter((h) => h.name === 'berserk-on');
    const me = (on: boolean) => ({ pos: v3(), berserk: on }) as CharacterView;
    const go = (seconds: number, on: boolean) => {
      for (let i = 0; i < seconds * 60; i++) {
        ctx.currentTime += 1 / 60;
        a.frame(camera(), false, me(on));
      }
    };
    go(1, false);
    const settled = ctx.nodes.length;
    expect(a.lasting['berserk-on']).toBe(0);
    expect(berserk()).toHaveLength(0);
    go(1, true);
    expect(a.lasting['berserk-on']).toBe(1);
    expect(berserk()).toHaveLength(1);
    expect(berserk()[0].silent).toBe(true);
    go(1, false);
    expect(a.lasting['berserk-on']).toBe(0);
    expect(ctx.nodes).toHaveLength(settled);
  });
});
