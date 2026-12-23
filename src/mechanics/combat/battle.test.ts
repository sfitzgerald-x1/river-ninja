// A HEART BATTLE and the player's aim (shared/battle.ts). Whoever has an unwon battle's EDGE between himself and the player turns every
// blow: no attack turns to him, no lock takes or keeps him. Whoever STANDS BY comes last: no attack turns to him while anyone else is in
// reach; alone there, he is meant, and Q takes him as anyone (the Lead, 39ca8838). Neither is offered by a prompt, and a plunge already on
// its way ends as a landing. Real Player and kit. (The edge goes by where the PLAYER stands and whose battle it is, not by where the enemy stands.)
import { afterEach, describe, expect, it } from 'vitest';
import type { Action, EnemySpawn, InputState, Level } from '../../core/contract';
import { box3, type Box3, type Vec3 } from '../../core/math';
import { createPlayer } from '../player';
import { hitCrossesEdge, setBattleWon, setStandsBy, standsBy } from '../shared/battle';
import { deliverHit, makeHit } from '../shared/damage';
import type { PlayerOptions } from '../shared/player';
import { chestOf } from '../shared/targeting';
import { COMBAT } from '../shared/tuning';
import { AUTO, pickAutoTarget, pickConeTarget, type Blow } from './autoTarget';
import { DEPTH } from './depth';
import { diveTarget } from './drop';
import { AT, dummy, makeArena, stepAt, useDepth } from './testing';

const real = (o: PlayerOptions) => createPlayer(o);
type Arena = ReturnType<typeof makeArena>;
const ALL_ON = { whiffCost: true, rhythm: true, riposte: true, footPlant: true, throwAuto: true };
const G = 78;
const HOME = AT(-20, 0);
/** Ground all round him, and ground far from him. */
const HERE = box3(-32, -5, -12, -8, 20, 12), AWAY = box3(-50, -5, -12, -40, 20, 12);

/** `deg` off the look (0 = +z), `r` m from him; `member`: of the battle's group; `cls`: spawn class (default 'blade', BATTLE_READY). */
interface Foe { deg: number; r: number; member?: boolean; awareness?: 'alert' | 'unaware'; cls?: EnemySpawn['class'] }
const battle = (ground?: Box3[]) => (l: Level): void => { l.battles = [{ groupId: G, gap: 0.4, ...(ground ? { ground } : {}) }]; };
const spot = (f: Foe): Vec3 => AT(HOME.x + Math.sin((f.deg * Math.PI) / 180) * f.r, Math.cos((f.deg * Math.PI) / 180) * f.r);
/** Ids 50, 51, … in order. `up`: he starts that high in the air, falling. */
const build = (foes: Foe[], level?: (l: Level) => void, up = 0): Arena => {
  // #599 keepsToEdge looks up outsiders in level.spawns.enemies before the first hit/turned call (cached in KEEPS);
  // default spawns are BATTLE_READY ordinary reds ('blade') unless `f.cls` overrides it.
  const known = (l: Level): void => {
    level?.(l);
    l.spawns.enemies.unshift(...foes.map((f, k) => ({ id: 50 + k, kind: 'ninja' as const, ...(f.cls ? { class: f.cls } : {}), pos: spot(f), yaw: 0, groupId: f.member === false ? 0 : G })));
  };
  const w = makeArena(real, AT(HOME.x, HOME.z, up), 0, foes.map((f, k) => dummy(50 + k, spot(f), { hp: 999, awareness: f.awareness ?? 'alert', groupId: f.member === false ? 0 : G })), known);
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

/** Why a blow at 50 is turned, and how that ends. `mates`: are the two who may be hit members? */
interface Why { name: string; member: boolean; mates: boolean; level: (l: Level) => void; on: (w: Arena) => void; off: (w: Arena) => void }
const won = (w: Arena) => setBattleWon(w.sim.physics, G, true), unwon = (w: Arena) => setBattleWon(w.sim.physics, G, false);
const STANDS: Why = { name: 'he stands by', member: true, mates: true, level: battle(), on: (w) => setStandsBy(w.sim.physics, 50, true), off: (w) => setStandsBy(w.sim.physics, 50, false) };
const EDGE: Why[] = [
  { name: 'he is no member, the player is on the ground', member: false, mates: true, level: battle([HERE]), on: unwon, off: won },
  { name: 'he is a member off his ground, and so is the player', member: true, mates: false, level: battle([AWAY]), on: unwon, off: won },
];
const WHY: Why[] = [STANDS, ...EDGE];

/** 50 and two others, all round the player. */
const round = ({ member, mates, level, on, off }: Why, barred: boolean): Arena => {
  const w = build([{ deg: 120, r: 1.9, member }, { deg: 240, r: 2.6, member: mates }, { deg: 0, r: 3.4, member: mates }], level);
  (barred ? on : off)(w);
  expect([0, 1, 2].map((k) => turned(w, k))).toEqual([barred, false, false]);
  w.clear();
  return w;
};
/** 50 where he looks, two others beside. */
const ahead = ({ member, mates, level, on, off }: Why, barred: boolean): Arena => {
  const w = build([{ deg: 0, r: 3, member }, { deg: 25, r: 5, member: mates }, { deg: -30, r: 6, member: mates }], level);
  (barred ? on : off)(w);
  expect([0, 1, 2].map((k) => turned(w, k))).toEqual([barred, false, false]);
  idle(w);
  w.clear();
  return w;
};
/** 50 alone. */
const alone = ({ member, level, on, off }: Why, deg: number, r: number, barred: boolean): Arena => {
  const w = build([{ deg, r, member }], level);
  (barred ? on : off)(w);
  expect(turned(w)).toBe(barred);
  idle(w);
  w.clear();
  return w;
};
const sway = (w: Arena) => Math.abs(w.events('swipe')[0].dir.x);

describe.each(WHY)('one who turns blows, nearer than two who do not: $name', (why) => {
  useDepth(ALL_ON);
  it.each(['attack', 'heavy'] as const)('%s turns to the nearest of the others, and `attackTurn` names that one', (button) => {
    const w = round(why, true);
    press(w, button, 0.6);
    expect(turns(w)).toEqual([51]);
    expect(hits(w)[0]).toBe(51);
    expect(hits(w)).not.toContain(50);
    const free = round(why, false); // (the control: he is the nearest)
    press(free, button, 0.6);
    expect(turns(free)).toEqual([50]);
    expect(hits(free)[0]).toBe(50);
  });
});

describe.each(EDGE)('Q, with him where the player looks and two others beside: $name', (why) => {
  useDepth(ALL_ON);
  it('Q takes another; Q again does not switch to him', () => {
    const w = ahead(why, true);
    press(w, 'lock');
    expect(lockId(w)).toBe(51);
    expect(cues(w)).not.toContain('switchTarget');
    press(w, 'lock');
    expect(lockId(w)).toBeNull();
    const free = ahead(why, false);
    press(free, 'lock');
    expect(lockId(free)).toBe(50);
  });
  it('the locked one falls: the lock goes to another, not to him', () => {
    const w = ahead(why, true);
    press(w, 'lock');
    expect(lockId(w)).toBe(51);
    w.ds[1].health.damage(9999);
    idle(w);
    expect(lockId(w)).toBe(52);
    expect(named(w, 'lockOn').map((e) => e.targetId)).toEqual([51, 52]);
  });
});

describe.each(EDGE)('he is the only one there: $name', (why) => {
  useDepth(ALL_ON);
  it.each([true, false])('the attack goes where the camera looks (AUTO TARGET on: %s)', (auto) => {
    AUTO.on = auto;
    const w = alone(why, 25, 2.5, true);
    press(w, 'attack', 0.05);
    expect(sway(w)).toBeLessThan(1e-6);
    expect(turns(w)).toEqual([]);
    const free = alone(why, 25, 2.5, false);
    press(free, 'attack', 0.05);
    expect(sway(free)).toBeGreaterThan(0.3);
  });
  it('Q takes nobody and no cue offers it; once allowed, both', () => {
    const w = alone(why, 0, 3, true);
    expect(cues(w)).not.toContain('lockOn');
    press(w, 'lock');
    expect(lockId(w)).toBeNull();
    why.off(w);
    idle(w);
    expect(cues(w)).toContain('lockOn');
    press(w, 'lock');
    expect(lockId(w)).toBe(50);
  });
});

describe('one who stands by comes last', () => {
  useDepth(ALL_ON);
  it('two others in reach, he nearer than both: none of 20 swings turns to him', () => {
    const at = (k: number): Foe[] => [{ deg: 18 * k, r: 1.9 }, { deg: 18 * k + 120, r: 2.6 }, { deg: 18 * k + 240, r: 2.8 }];
    const w = build(at(0), battle());
    STANDS.on(w);
    for (let k = 0; k < 20; k++) {
      // (everyone back to his place, which goes round the player from swing to swing: the blows push them away)
      Object.assign(w.p.pos, { x: HOME.x, z: HOME.z });
      at(k).forEach((f, j) => {
        const to = spot(f);
        Object.assign(w.ds[j].pos, { x: to.x, z: to.z });
        w.ds[j].vel = { x: 0, y: 0, z: 0 };
      });
      expect([0, 1, 2].map((j) => turned(w, j)), `swing ${k}`).toEqual([true, false, false]);
      w.clear();
      press(w, 'attack', 0.7);
      const swipes = w.events('swipe');
      expect(swipes, `swing ${k}`).toHaveLength(1);
      const along = at(k).map((f) => swipes[0].dir.x * Math.sin((f.deg * Math.PI) / 180) + swipes[0].dir.z * Math.cos((f.deg * Math.PI) / 180));
      expect(Math.max(along[1], along[2]), `swing ${k}`).toBeGreaterThan(0.99);
      expect(along[0], `swing ${k}`).toBeLessThan(0);
      expect(turns(w), `swing ${k}`).not.toContain(50);
    }
  });
  it.each([true, false])('alone in reach, beside the look: the swing turns to him (AUTO TARGET on: %s)', (auto) => {
    AUTO.on = auto;
    const w = alone(STANDS, 25, 2.5, true);
    press(w, 'attack', 0.05);
    expect(sway(w)).toBeGreaterThan(0.3);
  });
  it('alone in reach, behind the player: the swing turns to him, `attackTurn` says so, and he turns the blow', () => {
    const w = alone(STANDS, 180, 2.5, true);
    press(w, 'attack', 0.6);
    expect(turns(w)).toEqual([50]);
    expect(w.events('swipe')[0].dir.z).toBeLessThan(-0.999);
    expect(named(w, 'deflect').map((e) => e.targetId)).toContain(50);
    expect(hits(w)).toEqual([]);
    expect(w.ds[0].hp()).toBe(999);
  });
  it('the picks themselves: in reach, in the cone, and as the target of the running combo', () => {
    const blow: Blow = { radius: COMBAT.swipes[0].radius, halfHeight: COMBAT.swipes[0].halfHeight, lunge: COMBAT.swipeLungeMax[0], skip: COMBAT.stepSkipGap };
    const picks = (r: number, waits: boolean) => {
      const w = build([{ deg: 0, r: 2 }, { deg: 20, r }], battle());
      (waits ? STANDS.on : STANDS.off)(w);
      const ctx = w.sim.context(look(w, w.input()), 1 / 60), him = w.ds[0];
      return [pickAutoTarget(ctx, w.p, blow, 0, null), pickAutoTarget(ctx, w.p, blow, 0, him), pickConeTarget(ctx, w.p, { x: 0, y: 0, z: 1 }, blow, null), pickConeTarget(ctx, w.p, { x: 0, y: 0, z: 1 }, blow, him)].map((a) => a?.id ?? null);
    };
    expect(picks(3, true)).toEqual([51, 51, 51, 51]);
    expect(picks(3, false)).toEqual([50, 50, 50, 50]);
    expect(picks(6, true)).toEqual([50, 50, 50, 50]); // (the other is out of reach)
  });
});

describe('Q on one who stands by: the player\'s choice', () => {
  useDepth(ALL_ON);
  it('it is offered, takes him and holds him; Q again lets go', () => {
    const w = ahead(STANDS, true);
    expect(cues(w)).toContain('lockOn');
    press(w, 'lock');
    expect(lockId(w)).toBe(50);
    idle(w, 60);
    expect(turned(w)).toBe(true);
    expect(lockId(w)).toBe(50);
    expect(named(w, 'lockOn')).toEqual([{ targetId: 50 }]);
    press(w, 'lock');
    expect(lockId(w)).toBeNull();
  });
  it('locked, the swing goes at him although another is nearer', () => {
    const w = build([{ deg: 0, r: 2.5 }, { deg: 120, r: 1.9 }], battle());
    STANDS.on(w);
    press(w, 'lock', 0.1);
    expect(lockId(w)).toBe(50);
    w.clear();
    press(w, 'attack', 0.05);
    expect(w.events('swipe')[0].dir.z).toBeGreaterThan(0.999);
    expect(turns(w)).toEqual([]);
  });
  it('auto-retarget on kill prefers active enemies (20 of 20), and moves to the waiting ronin only when nobody else is left', () => {
    // 20 layouts: locked red (50) at 0°, r = 4.5 m (3.81° from camera: always locks first), waiting ronin (51) at ±6°..±14°,
    // r = 3.2 m (5.1°..7.3°: nearer screen centre and closer than 52), other active red (52) farther & wider off-centre
    for (let k = 0; k < 20; k++) {
      const roninDeg = (k % 2 === 0 ? 1 : -1) * (6 + (k % 5) * 2);
      const redDeg = (k % 2 === 0 ? -1 : 1) * (25 + (k % 5) * 15);
      const w = build([{ deg: 0, r: 4.5 }, { deg: roninDeg, r: 3.2 }, { deg: redDeg, r: 5.5 + (k % 4) }], battle());
      setStandsBy(w.sim.physics, 51, true);
      press(w, 'lock', 0.05);
      expect(lockId(w), `layout ${k} initial lock`).toBe(50);
      deliverHit(w.sim.context(look(w, w.input()), 1 / 60), w.ds[0], makeHit(w.p, w.ds[0], { kind: 'swipe', damage: 9999, knockback: 0 }));
      idle(w);
      expect(lockId(w), `layout ${k}: should retarget active red 52, not waiter 51`).toBe(52);
    }
    // only the waiting ronin left in lockRetargetRange: auto-retarget moves to him
    const alone = build([{ deg: 0, r: 4.5 }, { deg: 8, r: 3.2 }], battle());
    setStandsBy(alone.sim.physics, 51, true);
    press(alone, 'lock', 0.05);
    expect(lockId(alone)).toBe(50);
    deliverHit(alone.sim.context(look(alone, alone.input()), 1 / 60), alone.ds[0], makeHit(alone.p, alone.ds[0], { kind: 'swipe', damage: 9999, knockback: 0 }));
    idle(alone);
    expect(lockId(alone)).toBe(51);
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

describe.each(WHY)('it begins while he is locked: $name', (why) => {
  const holds = why === STANDS; // (the lock on one who stands by is the player's; the edge ends any)
  const locked = () => {
    const w = build([{ deg: 0, r: 3, member: why.member }, { deg: 25, r: 5, member: why.mates }], why.level);
    why.off(w);
    press(w, 'lock');
    expect(lockId(w)).toBe(50);
    w.clear();
    return w;
  };
  const begins = (w: Arena) => {
    why.on(w);
    expect(turned(w)).toBe(true);
    idle(w);
    expect(lockId(w)).toBe(holds ? 50 : null);
  };
  it(holds ? 'the lock holds' : 'the lock lets go, and takes nobody else by itself', () => {
    const w = locked();
    begins(w);
    expect(named(w, 'lockOn')).toEqual(holds ? [] : [{ targetId: null }]);
  });
  it('the same while the player is in hitstun', () => {
    const w = locked();
    deliverHit(w.sim.context(look(w, w.input()), 1 / 60), w.p, makeHit({ id: 999, pos: AT(-20, 1) }, w.p, { kind: 'enemySlash', damage: 1, knockback: 1 }));
    idle(w);
    expect(w.p.motor.mode).toBe('hurt');
    expect(lockId(w)).toBe(50);
    begins(w);
    expect(w.p.motor.mode).toBe('hurt');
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

describe('drop attack landing assist (drop.ts): battle edge and standsBy', () => {
  useDepth(ALL_ON);
  const AHEAD = box3(-32, -5, 0.5, -8, 20, 12);
  const diveFrom = (w: Arena, lock: typeof w.ds[number] | null = null) => {
    const feet = { x: w.p.pos.x, y: 8, z: w.p.pos.z };
    const below = { x: feet.x, y: 0, z: feet.z };
    return diveTarget(w.sim.context(look(w, w.input()), 1 / 60), w.p, feet, below, lock);
  };

  it('across an unwon battle edge: never steers onto a protected enemy (even locked); steers once won', () => {
    // player at z = 0 (outside AHEAD), battle member 50 at z = 1.5 (inside AHEAD)
    const w = build([{ deg: 0, r: 1.5 }], battle([AHEAD]));
    expect(turned(w)).toBe(true);
    expect(diveFrom(w).target).toBeNull();
    expect(diveFrom(w, w.ds[0]).target).toBeNull();
    setBattleWon(w.sim.physics, G, true);
    expect(diveFrom(w).target?.id).toBe(50);
  });

  it('above a battle ground: prefers an active enemy over a nearer waiting (standsBy) ronin', () => {
    // both within DROP.aimRadius: waiting ronin 50 closer (1.0 m), active red 51 slightly farther (2.0 m)
    const w = build([{ deg: 0, r: 1.0 }, { deg: 0, r: 2.0 }], battle());
    setStandsBy(w.sim.physics, 50, true);
    expect(diveFrom(w).target?.id).toBe(51);
    // manual lock on the waiting ronin still honours the player's choice
    expect(diveFrom(w, w.ds[0]).target?.id).toBe(50);
  });

  it('waiting ronin alone below: steers to him as to anyone', () => {
    const w = build([{ deg: 0, r: 1.5 }], battle());
    setStandsBy(w.sim.physics, 50, true);
    expect(diveFrom(w).target?.id).toBe(50);
  });
});

describe('Sol #602 fixes: shuriken across battle edge, AUTO-off old cone, and riposte fallback', () => {
  useDepth(ALL_ON);

  it('shuriken auto-aim and HUD mark never aim across an unwon battle edge (both passes); works once won', () => {
    // Sol repro: player inside battle ground (HERE), non-member outsider 5 m away, 18° to the side
    const w = build([{ deg: 18, r: 5.0, member: false }], battle([HERE]));
    idle(w, 2);
    expect(turned(w)).toBe(true);
    expect(w.kit.combat.hud().throwTarget, 'no HUD throw mark on outsider across edge').toBeNull();
    w.clear();
    press(w, 'throw', 0.35);
    const p = w.sim.projectiles[0];
    expect(p).toBeDefined();
    // aimed straight along camera (+z), NOT steered 18° right toward outsider
    expect(Math.abs(p.view().vel.x)).toBeLessThan(0.5);
    expect(hits(w)).toEqual([]);
    // pass 2 (first-contact promotion): outsider across edge standing in front of an active battle member is never promoted
    const w2 = build([{ deg: 0, r: 4.0, member: false }, { deg: 0, r: 8.0, member: true }], battle([HERE]));
    idle(w2, 2);
    expect(w2.kit.combat.hud().throwTarget, 'pass 2 must not promote outsider across edge').toBeNull();
    // once battle is won, outsider is marked and E steers to him
    setBattleWon(w.sim.physics, G, true);
    idle(w, 40); // let throw cooldown clear
    expect(w.kit.combat.hud().throwTarget).not.toBeNull();
    w.clear();
    press(w, 'throw', 0.35);
    expect(hits(w)).toContain(50);
  });

  it('mid-wind-up throw crossing into a battle ground stops bending toward the outsider and flies straight along the look', () => {
    const AHEAD = box3(-32, -5, 0.5, -8, 20, 12);
    // starts outside AHEAD (z = 0), outsider at 18°, 5 m: picked and marked at press
    const w = build([{ deg: 18, r: 5.0, member: false }], battle([AHEAD]));
    idle(w, 2);
    expect(turned(w)).toBe(false);
    expect(w.kit.combat.hud().throwTarget).not.toBeNull();
    w.clear();
    // press E, then step into AHEAD on tick 2 during throwStartup (before release at 0.1 s)
    w.step(look(w, w.input([], ['throw'])));
    w.p.pos.z = 1.0;
    expect(turned(w)).toBe(true);
    idle(w, stepAt(0.25));
    const p = w.sim.projectiles[0];
    expect(p).toBeDefined();
    expect(Math.abs(p.view().vel.x), 'must throw straight along +z, not bend toward protected outsider').toBeLessThan(0.5);
    expect(hits(w)).toEqual([]);
  });

  it('26 m manual-lock wind-up crossing into a battle ground drops the lock and throws straight along the look (not the old locked direction)', () => {
    const AHEAD = box3(-32, -5, 0.5, -8, 20, 12);
    // outsider at 26 m (beyond 24 m throwAutoRange, inside 28 m lockRange), 15° off-centre
    const w = build([{ deg: 15, r: 26, member: false }], battle([AHEAD]));
    idle(w, 2);
    press(w, 'lock', 0.05);
    expect(lockId(w), 'manual Q lock succeeds at 26 m outside AHEAD').toBe(50);
    w.clear();
    // press E while locked at 26 m, then step into AHEAD on tick 2 during wind-up (clearing the lock by battle edge)
    w.step(look(w, w.input([], ['throw'])));
    w.p.pos.z = 1.0;
    idle(w, stepAt(0.25));
    expect(lockId(w), 'battle edge cleared the lock').toBeNull();
    const p = w.sim.projectiles[0];
    expect(p).toBeDefined();
    expect(Math.abs(p.view().vel.x), 'must throw straight along +z, not keep old 15° locked direction').toBeLessThan(0.5);
    expect(hits(w)).toEqual([]);
  });

  it('Sol repro: E on locked 26 m outsider, cross edge and Q-lock an allowed member before release — throws along bare crosshair, not new lock', () => {
    const AHEAD = box3(-32, -5, 0.5, -8, 20, 12);
    // outsider 50 at 26 m / 15°; allowed battle member 51 inside AHEAD at 8 m / -27° (would bend >17 m/s sideways if asked at release)
    const w = build([{ deg: 15, r: 26, member: false }, { deg: -27, r: 8, member: true }], battle([AHEAD]));
    idle(w, 2);
    press(w, 'lock', 0.05);
    expect(lockId(w), 'outside AHEAD: Q locks outsider 50 (member 51 is across the edge)').toBe(50);
    w.clear();
    // press E while locked on outsider 50, then step into AHEAD on tick 2 (edge clears lock 50)
    w.step(look(w, w.input([], ['throw'])));
    w.p.pos.z = 1.0;
    w.step(look(w, w.input()));
    expect(lockId(w), 'edge cleared lock 50 before release').toBeNull();
    // press Q onto allowed member 51 STILL during throwStartup (before release at 0.1 s = 6 ticks)
    w.step(look(w, w.input([], ['lock'])));
    expect(lockId(w), 'Q locked allowed member 51 before release').toBe(51);
    expect(w.sim.projectiles, 'still in wind-up before release').toHaveLength(0);
    idle(w, stepAt(0.25));
    const p = w.sim.projectiles[0];
    expect(p).toBeDefined();
    expect(Math.abs(p.view().vel.x), 'must aim with bare crosshair (+z), not bend toward new lock 51').toBeLessThan(0.5);
    expect(hits(w)).toEqual([]);
  });

  it('Sol case 1: valid 26 m archer lock is NOT thrown away when auto-aim had noted a protected blade outsider', () => {
    const AHEAD = box3(-32, -5, 0.5, -8, 20, 12);
    // 50 = non-BATTLE_READY archer outsider at 26 m / +8.3° (~5.5 m/s sideways); 51 = BATTLE_READY blade outsider at 5 m / -15°
    // Unlocked: autoAim notes 51 (50 is beyond 24 m throwAutoRange). Pressing Q locks 50 (7.2° from camera < 51's 8.7°).
    const w = build([{ deg: 8.3, r: 26, member: false, cls: 'archer' }, { deg: -15, r: 5, member: false }], battle([AHEAD]));
    idle(w, 2);
    expect(w.kit.combat.autoAim.target?.id, 'auto-aim noted blade outsider 51 before Q').toBe(51);
    press(w, 'lock', 0.05);
    expect(lockId(w), 'Q locked eligible archer 50').toBe(50);
    w.clear();
    // press E while locked on archer 50, then cross into AHEAD (blade 51 becomes edge-protected, archer 50 stays allowed)
    w.step(look(w, w.input([], ['throw'])));
    w.p.pos.z = 1.0;
    expect(turned(w, 0), 'archer 50 stays allowed').toBe(false);
    expect(turned(w, 1), 'blade 51 is now protected by the edge').toBe(true);
    idle(w, stepAt(0.25));
    expect(lockId(w), 'lock stays on archer 50').toBe(50);
    const p = w.sim.projectiles[0];
    expect(p).toBeDefined();
    expect(p.view().vel.x, 'must still throw at locked archer 50 (~5.5 m/s sideways), not straight').toBeGreaterThan(4.5);
  });

  it('Sol case 2: with throwAuto off, a soft-cone throw aimed at a 12 m outsider stops following him when crossing the edge during wind-up', () => {
    const AHEAD = box3(-32, -5, 0.5, -8, 20, 12);
    const prev = DEPTH.throwAuto;
    DEPTH.throwAuto = false;
    try {
      // control without crossing: soft cone picks 12 m / 3° outsider (~1.99 m/s sideways)
      const open = build([{ deg: 3, r: 12, member: false }], battle([AHEAD]));
      idle(open, 2);
      open.clear();
      press(open, 'throw', 0.25);
      expect(open.sim.projectiles[0].view().vel.x, 'control: soft cone aims ~1.99 m/s right at 12 m / 3° outsider').toBeGreaterThan(1.5);

      // crossing into AHEAD during wind-up: target becomes protected -> must follow bare crosshair (+z)
      const w = build([{ deg: 3, r: 12, member: false }], battle([AHEAD]));
      idle(w, 2);
      w.clear();
      w.step(look(w, w.input([], ['throw'])));
      w.p.pos.z = 1.0;
      expect(turned(w, 0), 'blade outsider 50 is now edge-protected').toBe(true);
      idle(w, stepAt(0.25));
      const p = w.sim.projectiles[0];
      expect(p).toBeDefined();
      expect(Math.abs(p.view().vel.x), 'must follow bare crosshair (+z), not keep 1.99 m/s soft-cone bend').toBeLessThan(0.5);
      expect(hits(w)).toEqual([]);
    } finally {
      DEPTH.throwAuto = prev;
    }
  });

  it('mid-dive crossing into a battle ground stops tracking the protected outsider and goes down where it was heading', () => {
    const AHEAD = box3(-32, -5, 0.5, -8, 20, 12);
    // start 8 m up outside AHEAD (z = 0), non-member outsider at (HOME.x, 0, 1.5)
    const w = build([{ deg: 0, r: 1.5, member: false }], battle([AHEAD]), 8);
    expect(turned(w)).toBe(false);
    // start drop attack (acquires outsider as dive target)
    w.step(look(w, w.input([], ['heavy'])));
    expect(w.kit.combat.phase()).toBe('drop');
    // let hang finish into dive, then cross into AHEAD (outsider is now across edge) and move outsider 2 m right
    idle(w, stepAt(0.2));
    w.p.pos.z = 1.0;
    expect(turned(w)).toBe(true);
    w.ds[0].pos.x = HOME.x + 2.0;
    idle(w, stepAt(0.8));
    // player must NOT be pulled 0.48 m right toward the moved protected outsider
    expect(Math.abs(w.p.pos.x - HOME.x), 'dive must stop tracking protected outsider').toBeLessThan(0.1);
  });

  it('with AUTO off, the old soft cone picks an active enemy over a waiting (standsBy) one; falls back when alone', () => {
    AUTO.on = false;
    // waiting ronin (50) straight ahead & close (0°, 2.0 m), active red (51) 20° right & farther (2.5 m): active wins
    const w = build([{ deg: 0, r: 2.0 }, { deg: 20, r: 2.5 }], battle());
    setStandsBy(w.sim.physics, 50, true);
    w.clear();
    press(w, 'attack', 0.3);
    expect(w.events('swipe')[0].dir.x, 'AUTO off: turns to active red at +20°, not closer waiter at 0°').toBeGreaterThan(0.25);
    // waiting ronin alone at 20° right: old cone picks him
    const alone = build([{ deg: 20, r: 2.5 }], battle());
    setStandsBy(alone.sim.physics, 50, true);
    alone.clear();
    press(alone, 'attack', 0.3);
    expect(alone.events('swipe')[0].dir.x, 'AUTO off: alone, picks the waiting ronin').toBeGreaterThan(0.25);
  });

  it('dodge riposte (AUTO off so only riposteTarget decides) prefers an active enemy over a nearer waiting ronin, and uses the waiter fallback when alone', () => {
    AUTO.on = false;
    const riposteIn = (specs: { deg: number; r: number; member?: boolean }[], waiterIndex: number) => {
      // measure exact roll landing point first on an empty battle arena
      const probe = build([], battle([HERE]));
      const attacker = { id: 999, pos: AT(-20, 12) };
      probe.step(look(probe, probe.input(['forward'], ['dodge'])));
      idle(probe, 3);
      deliverHit(probe.sim.context(look(probe, probe.input()), 1 / 60), probe.p, makeHit(attacker, probe.p, { kind: 'enemySlash', damage: 1, knockback: 1 }));
      idle(probe, 2);
      probe.clear();
      press(probe, 'attack', 0.35);
      expect(probe.events('swipe').length).toBeGreaterThan(0);
      const from = probe.events('swipe')[0].pos;
      // real battle with enemies placed relative to the exact roll landing spot
      const placed = specs.map((s, i) => {
        const rad = (s.deg * Math.PI) / 180;
        const pos = { x: from.x + Math.sin(rad) * s.r, y: 0, z: from.z + Math.cos(rad) * s.r };
        return { id: 50 + i, pos, groupId: s.member === false ? 0 : G };
      });
      const w = makeArena(real, HOME, 0, placed.map((p) => dummy(p.id, p.pos, { hp: 999, awareness: 'alert', groupId: p.groupId })), (l) => {
        battle([HERE])(l);
        l.spawns.enemies.unshift(...placed.map((p) => ({ id: p.id, kind: 'ninja' as const, pos: p.pos, yaw: 0, groupId: p.groupId })));
      });
      for (const d of w.ds) d.update = () => {};
      w.settle();
      setStandsBy(w.sim.physics, 50 + waiterIndex, true);
      w.step(look(w, w.input(['forward'], ['dodge'])));
      idle(w, 3);
      deliverHit(w.sim.context(look(w, w.input()), 1 / 60), w.p, makeHit(attacker, w.p, { kind: 'enemySlash', damage: 1, knockback: 1 }));
      expect(w.events('perfectDodge')).toHaveLength(1);
      idle(w, 2);
      w.clear();
      press(w, 'attack', 0.35);
      const swipe = w.events('swipe')[0] as unknown as { dir: Vec3; rhythm?: string };
      expect(swipe.rhythm).toBe('riposte');
      return swipe.dir;
    };
    // nearer waiting ronin (+25°, 2.4 m) vs farther active red (-25°, 3.4 m): riposte picks active red (-25°)
    expect(riposteIn([{ deg: 25, r: 2.4 }, { deg: -25, r: 3.4 }], 0).x).toBeLessThan(-0.25);
    // waiting ronin alone (+25°, 2.8 m): forces the waiter fallback in riposteTarget
    expect(riposteIn([{ deg: 25, r: 2.8 }], 0).x).toBeGreaterThan(0.25);
  });

  it('#599 outsider without a battle part (archer): not protected across the edge — can be hit, locked, and thrown at', () => {
    // Melee hit across the edge (player inside HERE, non-BATTLE_READY archer outsider 2.5 m ahead)
    const melee = build([{ deg: 0, r: 2.5, member: false, cls: 'archer' }], battle([HERE]));
    idle(melee, 2);
    expect(turned(melee), 'archer outsider is not BATTLE_READY → edge does not turn hits').toBe(false);
    melee.clear();
    press(melee, 'attack', 0.4);
    expect(hits(melee)).toContain(50);

    // Lock-on (Q) and shuriken throw across the edge (archer outsider 5 m away, 18° off-centre)
    const ranged = build([{ deg: 18, r: 5.0, member: false, cls: 'archer' }], battle([HERE]));
    idle(ranged, 2);
    expect(turned(ranged)).toBe(false);
    expect(ranged.kit.combat.hud().throwTarget, 'HUD marks non-BATTLE_READY outsider').not.toBeNull();
    // Free auto-aim throw hits him
    ranged.clear();
    press(ranged, 'throw', 0.35);
    expect(hits(ranged)).toContain(50);
    // Manual lock (Q) acquires and holds him
    idle(ranged, 40);
    press(ranged, 'lock', 0.05);
    expect(lockId(ranged)).toBe(50);
    idle(ranged, 10);
    expect(lockId(ranged)).toBe(50);
  });
});
