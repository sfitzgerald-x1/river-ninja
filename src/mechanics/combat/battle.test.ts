// A HEART BATTLE and the player's aim (shared/battle.ts): whoever stands by, or has an unwon battle's edge between himself and the
// player, turns every blow — so no attack turns to him, no lock takes or keeps him, no prompt offers him, and a plunge already on its
// way ends as a landing. Real Player and kit. (The edge goes by where the PLAYER stands and whose battle it is, not by where the enemy stands.)
import { afterEach, describe, expect, it } from 'vitest';
import type { Action, InputState, Level } from '../../core/contract';
import { box3, type Box3, type Vec3 } from '../../core/math';
import { createPlayer } from '../player';
import { hitCrossesEdge, setBattleWon, setStandsBy, standsBy } from '../shared/battle';
import { deliverHit, makeHit } from '../shared/damage';
import type { PlayerOptions } from '../shared/player';
import { chestOf } from '../shared/targeting';
import { AUTO } from './autoTarget';
import { AT, dummy, makeArena, stepAt, useDepth } from './testing';

const real = (o: PlayerOptions) => createPlayer(o);
type Arena = ReturnType<typeof makeArena>;
const ALL_ON = { whiffCost: true, rhythm: true, riposte: true, footPlant: true, throwAuto: true };
const G = 78;
const HOME = AT(-20, 0);
/** Ground all round him, and ground far from him. */
const HERE = box3(-32, -5, -12, -8, 20, 12), AWAY = box3(-50, -5, -12, -40, 20, 12);

/** `deg` off the look (0 = +z), `r` m from him; `member`: of the battle's group. */
interface Foe { deg: number; r: number; member?: boolean; awareness?: 'alert' | 'unaware' }
const battle = (ground?: Box3[]) => (l: Level): void => { l.battles = [{ groupId: G, gap: 0.4, ...(ground ? { ground } : {}) }]; };
const spot = (f: Foe): Vec3 => AT(HOME.x + Math.sin((f.deg * Math.PI) / 180) * f.r, Math.cos((f.deg * Math.PI) / 180) * f.r);
/** Ids 50, 51, … in order. `up`: he starts that high in the air, falling. */
const build = (foes: Foe[], level?: (l: Level) => void, up = 0): Arena => {
  const w = makeArena(real, AT(HOME.x, HOME.z, up), 0, foes.map((f, k) => dummy(50 + k, spot(f), { hp: 999, awareness: f.awareness ?? 'alert', groupId: f.member === false ? 0 : G })), level);
  if (up) w.step(w.input(), 2);
  else w.settle();
  return w;
};
/** The game's camera: behind him, looking along +z. */
const look = (w: Arena, i: InputState): InputState => {
  const c = chestOf(w.p);
  i.cameraYaw = 0;
  i.aimDir = { x: 0, y: 0, z: 1 };
  i.cameraPos = { x: c.x, y: c.y + 0.6, z: c.z - 4.5 };
  return i;
};
const idle = (w: Arena, n = 1, held: Action[] = []) => { for (let k = 0; k < n; k++) w.step(look(w, w.input(held))); };
const press = (w: Arena, button: Action, wait = 0, held: Action[] = []) => {
  w.step(look(w, w.input(held, [button])));
  idle(w, stepAt(wait), held);
};
const named = (w: Arena, type: string) => w.log.filter((e) => (e[0] as string) === type).map((e) => e[1] as Record<string, unknown>);
const turns = (w: Arena) => named(w, 'attackTurn').map((e) => e.targetId);
const hits = (w: Arena) => w.events('hit').map((e) => (e as { targetId: number }).targetId);
const lockId = (w: Arena) => w.kit.combat.lock.target?.id ?? null;
const prompt = (w: Arena) => w.kit.combat.hud().prompt;
const cues = (w: Arena): string[] => [...(w.kit.combat.hud().affordances ?? [])];
/** Do a battle's rules turn a blow at him now? (the premise of every row) */
const turned = (w: Arena, k = 0) => {
  const ctx = w.sim.context(w.input(), 1 / 60);
  return standsBy(ctx.physics, w.ds[k]) || hitCrossesEdge(ctx, w.ds[k], w.p.id);
};

afterEach(() => { AUTO.on = true; });

/** Why 50 may not be aimed at, and how that ends. `mates`: are the two who may be hit members? */
interface Why { name: string; member: boolean; mates: boolean; level: (l: Level) => void; on: (w: Arena) => void; off: (w: Arena) => void }
const won = (w: Arena) => setBattleWon(w.sim.physics, G, true), unwon = (w: Arena) => setBattleWon(w.sim.physics, G, false);
const WHY: Why[] = [
  { name: 'he stands by', member: true, mates: true, level: battle(), on: (w) => setStandsBy(w.sim.physics, 50, true), off: (w) => setStandsBy(w.sim.physics, 50, false) },
  { name: 'he is no member, the player is on the ground', member: false, mates: true, level: battle([HERE]), on: unwon, off: won },
  { name: 'he is a member off his ground, and so is the player', member: true, mates: false, level: battle([AWAY]), on: unwon, off: won },
];

describe.each(WHY)('one who may not be struck, nearer than two who may: $name', ({ member, mates, level, on, off }) => {
  useDepth(ALL_ON);
  const round = (barred: boolean) => {
    const w = build([{ deg: 120, r: 1.9, member }, { deg: 240, r: 2.6, member: mates }, { deg: 0, r: 3.4, member: mates }], level);
    (barred ? on : off)(w);
    expect([0, 1, 2].map((k) => turned(w, k))).toEqual([barred, false, false]);
    w.clear();
    return w;
  };
  const ahead = (barred: boolean) => {
    const w = build([{ deg: 0, r: 3, member }, { deg: 25, r: 5, member: mates }, { deg: -30, r: 6, member: mates }], level);
    (barred ? on : off)(w);
    expect([0, 1, 2].map((k) => turned(w, k))).toEqual([barred, false, false]);
    idle(w);
    w.clear();
    return w;
  };

  it.each(['attack', 'heavy'] as const)('%s turns to the nearest of the others, and `attackTurn` names that one', (button) => {
    const w = round(true);
    press(w, button, 0.6);
    expect(turns(w)).toEqual([51]);
    expect(hits(w)[0]).toBe(51);
    expect(hits(w)).not.toContain(50);
    const free = round(false); // (the control: he is the nearest)
    press(free, button, 0.6);
    expect(turns(free)).toEqual([50]);
    expect(hits(free)[0]).toBe(50);
  });
  it('Q takes another; Q again does not switch to him', () => {
    const w = ahead(true);
    press(w, 'lock');
    expect(lockId(w)).toBe(51);
    expect(cues(w)).not.toContain('switchTarget');
    press(w, 'lock');
    expect(lockId(w)).toBeNull();
    const free = ahead(false);
    press(free, 'lock');
    expect(lockId(free)).toBe(50);
  });
  it('the locked one falls: the lock goes to another, not to him', () => {
    const w = ahead(true);
    press(w, 'lock');
    expect(lockId(w)).toBe(51);
    w.ds[1].health.damage(9999);
    idle(w);
    expect(lockId(w)).toBe(52);
    expect(named(w, 'lockOn').map((e) => e.targetId)).toEqual([51, 52]);
  });
});

describe.each(WHY)('he is the only one there: $name', ({ member, level, on, off }) => {
  useDepth(ALL_ON);
  const one = (deg: number, r: number, barred: boolean) => {
    const w = build([{ deg, r, member }], level);
    (barred ? on : off)(w);
    expect(turned(w)).toBe(barred);
    idle(w);
    w.clear();
    return w;
  };
  const sway = (w: Arena) => Math.abs(w.events('swipe')[0].dir.x);

  it.each([true, false])('the attack goes where the camera looks (AUTO TARGET on: %s)', (auto) => {
    AUTO.on = auto;
    const w = one(25, 2.5, true);
    press(w, 'attack', 0.05);
    expect(sway(w)).toBeLessThan(1e-6);
    expect(turns(w)).toEqual([]);
    const free = one(25, 2.5, false);
    press(free, 'attack', 0.05);
    expect(sway(free)).toBeGreaterThan(0.3);
  });
  it('Q takes nobody and no cue offers it; once allowed, both', () => {
    const w = one(0, 3, true);
    expect(cues(w)).not.toContain('lockOn');
    press(w, 'lock');
    expect(lockId(w)).toBeNull();
    off(w);
    idle(w);
    expect(cues(w)).toContain('lockOn');
    press(w, 'lock');
    expect(lockId(w)).toBe(50);
  });
});

describe('the player just outside the ground of an unwon battle, a member inside', () => {
  useDepth(ALL_ON);
  const BEHIND = box3(-32, -5, -12, -8, 20, -0.6), AHEAD = box3(-32, -5, -0.6, -8, 20, 12);
  it('no attack turns to him; won, it does', () => {
    for (const isWon of [false, true]) {
      const w = build([{ deg: 180, r: 2.5 }], battle([BEHIND]));
      setBattleWon(w.sim.physics, G, isWon);
      expect(turned(w)).toBe(!isWon);
      w.clear();
      press(w, 'attack', 0.6);
      expect(turns(w)).toEqual(isWon ? [50] : []);
      expect(hits(w)).toEqual(isWon ? [50] : []);
      if (!isWon) expect(w.events('swipe')[0].dir.z).toBeGreaterThan(0.999);
    }
  });
  it('he steps off the ground: the lock lets go and cannot be taken again until the battle is won', () => {
    const w = build([{ deg: 0, r: 3 }], battle([AHEAD]));
    press(w, 'lock', 0.1);
    expect(lockId(w)).toBe(50);
    w.clear();
    w.p.pos.z = -1.5;
    idle(w);
    expect(lockId(w)).toBeNull();
    expect(named(w, 'lockOn')).toEqual([{ targetId: null }]);
    expect(w.kit.combat.hud().lockOn).toBeNull();
    press(w, 'lock');
    expect(lockId(w)).toBeNull();
    setBattleWon(w.sim.physics, G, true);
    press(w, 'lock', 0.1);
    expect(lockId(w)).toBe(50);
  });
});

describe('the locked one begins to stand by', () => {
  const locked = () => {
    const w = build([{ deg: 0, r: 3 }, { deg: 25, r: 5 }], battle());
    press(w, 'lock');
    expect(lockId(w)).toBe(50);
    w.clear();
    return w;
  };
  it('the lock lets go, and takes nobody else by itself', () => {
    const w = locked();
    setStandsBy(w.sim.physics, 50, true);
    idle(w);
    expect(lockId(w)).toBeNull();
    expect(named(w, 'lockOn')).toEqual([{ targetId: null }]);
  });
  it('also while the player is in hitstun', () => {
    const w = locked();
    deliverHit(w.sim.context(look(w, w.input()), 1 / 60), w.p, makeHit({ id: 999, pos: AT(-20, 1) }, w.p, { kind: 'enemySlash', damage: 1, knockback: 1 }));
    idle(w);
    expect(w.p.motor.mode).toBe('hurt');
    expect(lockId(w)).toBe(50);
    setStandsBy(w.sim.physics, 50, true);
    idle(w);
    expect(w.p.motor.mode).toBe('hurt');
    expect(lockId(w)).toBeNull();
  });
});

it('a level without battles: a leftover mark changes nothing', () => {
  const w = build([{ deg: 0, r: 3 }]);
  setStandsBy(w.sim.physics, 50, true);
  w.clear();
  press(w, 'lock');
  expect(lockId(w)).toBe(50);
  press(w, 'attack', 0.6);
  expect(hits(w)).toEqual([50]);
});

describe('a plunge already on its way', () => {
  useDepth(ALL_ON);
  const plunge = (member: boolean, level: (l: Level) => void) => {
    const w = build([{ deg: 0, r: 1.5, member, awareness: 'unaware' }], level, 6);
    expect(turned(w)).toBe(false);
    expect(prompt(w)).toBe('Assassinate');
    w.clear();
    press(w, 'attack');
    expect(w.kit.combat.phase()).toBe('plunge');
    return w;
  };
  const land = (w: Arena) => {
    const phases = new Set<string>();
    for (let k = 0; k < 60; k++) {
      idle(w);
      phases.add(w.kit.combat.phase());
    }
    return phases;
  };
  const landed = (w: Arena, phases: Set<string>) => {
    expect([...phases]).not.toContain('assassinate');
    expect(w.kit.combat.phase()).toBe('idle');
    expect(w.events('assassinate')).toHaveLength(0);
    expect(w.events('hit')).toHaveLength(0);
    expect(w.ds[0].hp()).toBe(999);
    expect(w.p.motor.grounded).toBe(true);
  };
  it('nothing changes: it kills', () => {
    const w = plunge(true, battle());
    expect([...land(w)]).toContain('assassinate');
    expect(w.events('assassinate')).toHaveLength(1);
    expect(w.ds[0].hp()).toBeLessThan(999);
  });
  it('he begins to stand by: an ordinary landing', () => {
    const w = plunge(true, battle());
    idle(w, 2);
    expect(w.kit.combat.phase()).toBe('plunge');
    setStandsBy(w.sim.physics, 50, true);
    landed(w, land(w));
  });
  it('it carries the player over the edge, onto the ground of a battle the other has no part in: an ordinary landing', () => {
    const w = plunge(false, battle([box3(-32, -5, 0.3, -8, 20, 12)])); // (off the ground at the press, he may still strike one who is no member)
    const phases = land(w);
    expect(w.p.pos.z).toBeGreaterThan(0.3);
    expect(turned(w)).toBe(true);
    landed(w, phases);
  });
});

describe.each(WHY.filter((y) => y.member))('the prompts: $name', ({ level, on, off }) => {
  useDepth(ALL_ON);
  it('Assassinate from behind: not shown and not done; once allowed, both', () => {
    const w = build([{ deg: 0, r: 1.8, awareness: 'unaware' }], level);
    on(w);
    idle(w, 10, ['sneak']);
    expect(w.p.motor.sneaking).toBe(true);
    expect(prompt(w)).toBeNull();
    expect(cues(w)).not.toContain('assassinate');
    off(w);
    idle(w, 1, ['sneak']);
    expect(prompt(w)).toBe('Assassinate');
    on(w);
    idle(w, 1, ['sneak']);
    expect(prompt(w)).toBeNull();
    press(w, 'attack', 0, ['sneak']);
    expect(w.events('assassinate')).toHaveLength(0);
  });
  it('Assassinate from above: the same', () => {
    const w = build([{ deg: 0, r: 1.5, awareness: 'unaware' }], level, 6);
    on(w);
    idle(w);
    expect(turned(w)).toBe(true);
    expect(prompt(w)).toBeNull();
    expect(cues(w)).not.toContain('plunge');
    off(w);
    idle(w);
    expect(prompt(w)).toBe('Assassinate');
    press(w, 'attack');
    expect(w.kit.combat.phase()).toBe('plunge');
  });
  it('Finish: the same', () => {
    const open = () => {
      const w = build([{ deg: 0, r: 1.6 }], level);
      on(w);
      // (finishable by his own flag, opened by a heavy stroke: the finisher needs both)
      Object.assign(w.ds[0], { finishable: true });
      w.sim.events.emit('hit', { attackerId: w.p.id, targetId: 50, pos: { ...w.ds[0].pos }, damage: 0, kind: 'heavy', dir: { x: 0, y: 0, z: 1 }, killed: false, heavy: true });
      idle(w, 2);
      expect(turned(w)).toBe(true);
      expect(prompt(w)).toBeNull();
      expect(cues(w)).not.toContain('finish');
      w.clear();
      return w;
    };
    const pressed = open();
    press(pressed, 'attack', 0.3);
    expect(named(pressed, 'finisher')).toHaveLength(0);
    expect(named(pressed, 'deflect').map((e) => e.kind)).not.toContain('finisher');
    expect(pressed.ds[0].hp()).toBe(999);
    const allowed = open();
    off(allowed);
    idle(allowed);
    expect(prompt(allowed)).toBe('Finish');
  });
});
