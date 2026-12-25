// The gates remember what they have asked about the place of a member who has not moved (`BarredGates.place`). It may never show: the
// same play on the built journey, asked anew on every step and remembered, is the same step by step; and every part of the key,
// changed alone, has him examined again on that very step.
import { describe, expect, it } from 'vitest';
import { components } from '../game/registry';
import type { Player } from '../mechanics/player';
import { deliverHit, makeHit } from '../mechanics/shared/damage';
import { buildJourney } from '../world';
import { worldRewind } from '../world/journey/palace/rewind.testkit';
import { BarredGates, FALLEN_M, LIFT_CLEAR_S, memberIds, OUT_S, type CourtFloor } from './barredGates';
import type { Actor, BarredGate, EnemySpawn, Level, Solid } from './contract';
import { FIXED_DT } from './contract';
import { emptyInput } from './input';
import { box3, type Box3, type Vec3 } from './math';
import { Sim } from './sim';
import { terrainFromFn } from './terrain';

interface InsideGate { def: BarredGate; floor: CourtFloor; ways?: CourtFloor; lost: Map<number, { why: string }>; outsiders: ReadonlySet<number> }
/** The gates from the inside; `remember` is the switch. */
type Inside = { remember: boolean; gates: InsideGate[] };
const inside = (g: BarredGates) => g as unknown as Inside;
const steps = (seconds: number) => Math.round(seconds / FIXED_DT);

// ——— 1. the same play twice ———

/** The storehouse alleys of the palace: gate 6 and the side door 15, six blades. */
const GATE = 6, SIDE = 15;

function play(built: Level, remember: boolean) {
  const L = structuredClone(built);
  const sim = new Sim(L, { activation: true });
  const log: string[] = [];
  const player = components.createPlayer(sim, L) as unknown as Player;
  const gates = new BarredGates(sim, { warn: (m) => log.push(`warning ${m}`), error: (m) => log.push(`fault ${m}`) });
  inside(gates).remember = remember;
  const counted = new Set(L.barredGates!.flatMap((g) => [...memberIds(L, g)]));
  const spawns = L.spawns.enemies.filter((e) => counted.has(e.id));
  components.spawnSome(sim, L, spawns);
  const world = worldRewind({ sim, level: L, player, gates, spawns, runSpawn: { pos: { ...L.spawns.player }, yaw: L.spawns.playerYaw } });

  const def = L.barredGates!.find((g) => g.id === GATE)!, court = def.court, bar = def.bar[0];
  const ids = [...memberIds(L, def)];
  const by = (id: number) => sim.actors.find((a) => a.id === id)!;
  const post = (id: number): Vec3 => ({ ...L.spawns.enemies.find((e) => e.id === id)!.pos });
  let attacks = 0;
  sim.events.on('enemyTelegraph', (e) => void (ids.includes(e.enemyId) && attacks++));
  sim.events.onAny((type, e) => log.push(`${String(type)} ${JSON.stringify(e)}`));

  /** `isFree` as the gates ask it, not the bodies */
  let asked = 0, judging = false;
  const free = sim.physics.isFree.bind(sim.physics);
  sim.physics.isFree = (b) => {
    if (judging) asked++;
    return free(b);
  };
  let mortal = false;
  const tick = (pin?: () => void) => {
    const ctx = sim.step(emptyInput(), FIXED_DT);
    if (!mortal) player.restore?.(ctx);
    pin?.();
    judging = true;
    gates.step();
    judging = false;
    log.push(`${sim.time.toFixed(4)} ${gates.facts().map((g) => `${g.def.id}${g.open ? 'o' : ''}${g.shut ? 's' : ''}:${g.holders?.map((a) => a.id).join() ?? '-'}/${[...g.outsiders].join()}`).join(' ')}`);
  };
  const run = (seconds: number, pin?: (n: number) => void, until?: () => boolean) => {
    for (let n = 0; n < steps(seconds) && !until?.(); n++) tick(pin && (() => pin(n)));
  };
  const put = (id: number, p: Vec3) => {
    Object.assign(by(id).pos, p);
    Object.assign(by(id).vel, { x: 0, y: 0, z: 0 });
  };
  const outside = (id: number) => gates.facts().find((g) => g.def.id === GATE)!.outsiders.has(id);

  // he is far away and everybody stands
  run(1);

  // one is set down inside a storehouse, one beneath the floor, one is pushed against the north wall and into it, one stands before the
  // gate's bar; and that bar goes for a second
  const [, leaves, atBar, stuck, fallen, pushed] = ids;
  const house = L.solids.find((s) => s.tag === 'granary' && s.box.min.x > court.min.x && s.box.max.x < court.max.x && s.box.min.z > court.min.z && s.box.max.z < court.max.z)!.box;
  const inHouse = { x: (house.min.x + house.max.x) / 2, y: post(stuck).y, z: (house.min.z + house.max.z) / 2 };
  const f = post(fallen), beneath = { ...f, y: sim.physics.terrainHeight(f.x, f.z) - FALLEN_M - 1 };
  const w = post(pushed);
  const before = { x: bar.max.x + 0.6, y: 0, z: (bar.min.z + bar.max.z) / 2 };
  before.y = sim.physics.groundHeight(before.x, before.z, bar.min.y + 1).y + 0.01;
  const barred: boolean[] = [];
  const all = [...sim.physics.dynamicSolids()];
  run(OUT_S + 1.5, (n) => {
    if (n === steps(3)) sim.physics.setDynamicSolids(all.filter((s) => !def.bar.includes(s.box)));
    if (n === steps(4)) sim.physics.setDynamicSolids(all);
    if (n === steps(2.5) || n === steps(3.5) || n === steps(4.5)) barred.push(outside(atBar)); // (as the step before left it)
    put(stuck, inHouse);
    put(fallen, beneath);
    put(pushed, { ...w, z: court.max.z - 0.5 + Math.min(n * 0.004, 0.48) });
    put(atBar, before);
  });
  for (const id of [stuck, fallen, pushed, atBar]) put(id, post(id));

  // he walks in at the alleys' east end and up to the first of them; one of them leaves over the west wall and comes back; they fight
  const from = { x: court.max.x + 3, z: court.min.z + 2.5 }, to = { x: post(ids[0]).x + 0.5, z: from.z }, out = post(leaves);
  let left = false, came = false;
  run(18, (n) => {
    const x = Math.max(from.x - n * 0.07, to.x);
    if (n * 0.07 <= from.x - to.x) {
      Object.assign(player.pos, { x, y: sim.physics.groundHeight(x, from.z, post(ids[0]).y + 1).y, z: from.z });
      Object.assign(player.vel, { x: 0, y: 0, z: 0 });
    }
    const p = player.pos;
    came ||= p.x < court.max.x && p.x > court.min.x && p.z < court.max.z && p.z > court.min.z;
    if (n <= steps(14)) put(leaves, { ...out, x: Math.max(out.x - 0.05 * Math.max(0, Math.min(n, steps(14) - n)), court.min.x - 6) });
    left ||= by(leaves).pos.x < court.min.x - 3;
  });

  // they fall one by one, until the gate opens
  const living = () => ids.filter((id) => (sim.actors.find((a) => a.id === id)?.hp() ?? 0) > 0);
  run(40, (n) => {
    const id = living()[0];
    if (n % 30 === 0 && id !== undefined) deliverHit(sim.context(emptyInput(), FIXED_DT), by(id), makeHit(player as unknown as Actor, by(id), { kind: 'swipe', damage: 999, knockback: 0, heavy: true }));
  }, () => !living().length);
  run(LIFT_CLEAR_S + 0.5);
  const opened = gates.openedIds();

  // he dies, and the world goes back to the start
  mortal = true;
  run(5, () => {
    if (player.alive()) player.receiveHit({ attackerId: 0, kind: 'hazard', damage: 999, knockback: { x: 0, y: 2, z: 0 }, pos: { ...player.pos }, heavy: true }, sim.context(emptyInput(), FIXED_DT));
  }, () => !player.alive());
  const died = !player.alive();
  run(2.2);
  const { back } = world.rewind(null);
  mortal = false;
  run(3);
  return { log, asked, barred, attacks, came, left, opened, died, back: ids.filter((id) => back.includes(id)).length, shutAgain: gates.openedIds(), members: ids.length };
}

describe('the gates and those who stand still: the built journey', () => {
  it('the same play, asked anew on every step and remembered: the same gates, holders, outsiders, events and warnings on every step', { timeout: 1_800_000 }, () => {
    const built = buildJourney(1);
    const anew = play(built, false), kept = play(built, true);
    console.log(`[still] ${anew.log.length} lines; isFree asked by the gates: ${anew.asked} anew, ${kept.asked} remembered`);
    const at = Array.from({ length: Math.max(anew.log.length, kept.log.length) }, (_, i) => i).find((i) => anew.log[i] !== kept.log[i]);
    expect(at === undefined ? null : { line: at, anew: anew.log[at], kept: kept.log[at] }).toBeNull();
    // the play holds what it is meant to hold
    expect(anew.members).toBe(6);
    expect(anew.barred, 'the one before the bar is outside the court while it stands').toEqual([true, false, true]);
    for (const why of ['stuck inside a wall', 'fallen out of the world']) expect(anew.log.some((l) => l.startsWith('warning') && l.includes(why)), why).toBe(true);
    expect([anew.came, anew.left, anew.died]).toEqual([true, true, true]);
    expect(anew.attacks, 'attacks of the court on him').toBeGreaterThan(0);
    expect(anew.opened).toEqual(expect.arrayContaining([GATE, SIDE]));
    expect([anew.back, anew.shutAgain.includes(GATE)]).toEqual([6, false]);
    // (and the switch does something)
    expect(kept.asked).toBeLessThan(anew.asked / 2);
  });
});

// ——— 2. who stands still is examined once ———

const COURT = box3(-10, -0.5, -10, 10, 3, 10);
const BAR = box3(-2, 0, 10, 2, 4, 10.5);
const spawn = (id: number, pos: Vec3): EnemySpawn => ({ id, kind: 'ninja', pos, yaw: 0, groupId: 40 });
/** A stone block 3 m high in one corner, and a short beam 1.2 m over the floor in another. */
const SOLIDS: Solid[] = [
  { id: 1, box: box3(5, 0, 5, 9, 3, 9), material: 'stone' },
  { id: 2, box: box3(-7.1, 1.2, -7.1, -6.9, 2, -6.9), material: 'wood' },
];
const GUARD = 101;

interface Body extends Actor { pos: Vec3; low: number; tall: number }
function body(id: number, pos: Vec3, faction: 'player' | 'enemy' = 'enemy'): Body {
  const b = {
    id, faction, kind: faction === 'player' ? 'player' : 'ninja', pos: { ...pos }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, low: 0, tall: 1.7,
    bounds: (): Box3 => box3(b.pos.x - 0.35, b.pos.y + b.low, b.pos.z - 0.35, b.pos.x + 0.35, b.pos.y + b.tall, b.pos.z + 0.35),
    alive: () => true, hp: () => 30, maxHp: () => 30, awareness: () => 'unaware', update: () => undefined,
  };
  return b as unknown as Body;
}

/** The guard at `at` and a second man who holds the gate, the player far off. `free`, `floor`: how often the guard has been asked about. */
function rig(at: Vec3, o: { remember?: boolean; keepers?: boolean } = {}) {
  const lv = {
    terrain: terrainFromFn(-100, -100, 2, 101, 101, () => 0), solids: [...SOLIDS], zones: [], rivers: [], decor: [], checkpoints: [], forts: [],
    bounds: box3(-100, -20, -100, 100, 60, 100),
    spawns: { player: { x: 0, y: 0, z: -80 }, playerYaw: 0, enemies: [spawn(GUARD, at), spawn(102, { x: 0, y: 0, z: 0 })] },
    barredGates: [{ id: 7, bar: [BAR], court: COURT, groups: [40], ...(o.keepers ? { keepers: true } : {}) }],
  } as unknown as Level;
  const sim = new Sim(lv);
  const gates = new BarredGates(sim, { warn: () => undefined, error: () => undefined });
  const g = inside(gates).gates[0], ph = sim.physics;
  inside(gates).remember = o.remember ?? true;
  const guard = body(GUARD, at);
  for (const a of [body(1, lv.spawns.player, 'player'), guard, body(102, { x: 0, y: 0, z: 0 })]) sim.add(a);
  const n = { free: 0, floor: 0 };
  const free = ph.isFree.bind(ph), floor = g.floor;
  ph.isFree = (b) => {
    if (Math.abs((b.min.x + b.max.x) / 2 - guard.pos.x) < 1e-6 && Math.abs((b.min.z + b.max.z) / 2 - guard.pos.z) < 1e-6) n.free++;
    return free(b);
  };
  g.floor = (p) => {
    if (p === guard.pos) n.floor++;
    return floor(p);
  };
  const run = (count: number) => {
    for (let i = 0; i < count; i++) {
      sim.step(emptyInput(), FIXED_DT);
      gates.step();
    }
  };
  /** what the last step found wrong with him (its clock has only begun), and whether it saw him outside the court */
  const why = () => g.lost.get(GUARD)?.why ?? null;
  return { sim, ph, g, guard, n, run, why, out: () => g.outsiders.has(GUARD) };
}
type Rig = ReturnType<typeof rig>;
const round = (p: Vec3): Solid => ({ id: 50, box: box3(p.x - 0.5, p.y, p.z - 0.5, p.x + 0.5, p.y + 2, p.z + 0.5), material: 'stone' });
const FAR: Solid = { id: 51, box: box3(80, 0, 80, 81, 1, 81), material: 'stone' };
const HAIR = 1e-9;

describe('the gates and those who stand still: a small court', () => {
  const open = { x: 4, y: 0, z: 0 };

  it('60 steps on one spot: asked about once; with the memory off, on every step', () => {
    const r = rig(open);
    r.run(60);
    expect(r.n).toEqual({ free: 1, floor: 1 });
    const anew = rig(open, { remember: false });
    anew.run(60);
    expect(anew.n).toEqual({ free: 60, floor: 60 });
  });

  const hairs: [string, (r: Rig) => void][] = [
    ['x', (r) => void (r.guard.pos.x += HAIR)],
    ['y', (r) => void (r.guard.pos.y += HAIR)],
    ['z', (r) => void (r.guard.pos.z += HAIR)],
    ['his feet', (r) => void (r.guard.low += HAIR)],
    ['his head', (r) => void (r.guard.tall += HAIR)],
    ['a new list of moving solids', (r) => r.ph.setDynamicSolids([...r.ph.dynamicSolids(), FAR])],
    ['one more solid', (r) => r.ph.addSolid(FAR)],
  ];
  it.each(hairs)('changed by a hair (%s): asked about once more, on the next step', (_what, change) => {
    const r = rig(open);
    r.run(10);
    change(r);
    r.run(1);
    expect(r.n).toEqual({ free: 2, floor: 2 });
    r.run(59);
    expect(r.n).toEqual({ free: 2, floor: 2 });
  });

  // each part of the key alone turns the answer, on the very next step
  const STUCK = 'stuck inside a wall', OFF = 'off the reachable floor';
  const under = { x: -7, y: 0, z: -7 };
  const turns: { what: string; at: Vec3; change: (r: Rig) => void; was: string | null; is: string | null }[] = [
    { what: 'x: into the block', at: { x: 3, y: 0, z: 7 }, change: (r) => void (r.guard.pos.x = 7), was: null, is: STUCK },
    { what: 'z: into the block', at: { x: 7, y: 0, z: 3 }, change: (r) => void (r.guard.pos.z = 7), was: null, is: STUCK },
    // (his body box stays where it was, so that y alone differs: on top of the block, then level with the floor beside it)
    { what: 'y: off the block, his body box unmoved', at: { x: 4.8, y: 3, z: 7 }, change: (r) => { r.guard.pos.y = 0; r.guard.low += 3; r.guard.tall += 3; }, was: OFF, is: null },
    { what: 'his feet drawn up: his middle in the beam', at: under, change: (r) => void (r.guard.low = 1), was: null, is: STUCK },
    { what: 'his head up: his middle in the beam', at: under, change: (r) => void (r.guard.tall = 3), was: null, is: STUCK },
    { what: 'a moving solid round him', at: open, change: (r) => r.ph.setDynamicSolids([...r.ph.dynamicSolids(), round(r.guard.pos)]), was: null, is: STUCK },
    { what: 'a new solid round him', at: open, change: (r) => r.ph.addSolid(round(r.guard.pos)), was: null, is: STUCK },
  ];
  it.each(turns)('the answer turns with $what', ({ at, change, was, is }) => {
    const r = rig(at);
    r.run(5);
    expect(r.why()).toBe(was);
    change(r);
    r.run(1);
    expect(r.why()).toBe(is);
  });

  // (the captain: a guard who is lifted, thrown or falls has moved) Each path is one position a step; it ends at rest.
  const arc = (from: Vec3, to: Vec3, up: number, count: number): Vec3[] =>
    Array.from({ length: count + 1 }, (_, i) => ({ x: from.x + ((to.x - from.x) * i) / count, y: from.y + ((to.y - from.y) * i) / count + 4 * up * (i / count) * (1 - i / count), z: from.z + ((to.z - from.z) * i) / count }));
  const flights: [string, Vec3[]][] = [
    ['lifted straight up and set down', arc(open, open, 2.5, 40)],
    ['thrown by a blow, into the block and on to its top', arc({ x: 3, y: 0, z: 7 }, { x: 7, y: 3, z: 7 }, 1, 40)],
    ['thrown over the edge of the court', arc({ x: 0, y: 0, z: -8 }, { x: 0, y: 0, z: -14 }, 1.5, 40)],
    ['falls off the block', arc({ x: 4.6, y: 3, z: 7 }, { x: 4.6, y: 0, z: 7 }, 0, 25)],
    ['plunges through the floor', arc(open, { ...open, y: -30 }, 0, 60)],
  ];
  it.each(flights)('%s: asked about on each step of it, the same answers as anew, and at rest no more', (_what, path) => {
    const kept = rig(path[0]), anew = rig(path[0], { remember: false }), seen = new Set<string | null>();
    for (const r of [kept, anew]) r.run(5);
    const before = kept.n.free;
    path.slice(1).forEach((at, i) => {
      for (const r of [kept, anew]) {
        Object.assign(r.guard.pos, at);
        r.run(1);
      }
      expect([kept.why(), kept.out()], `step ${i}`).toEqual([anew.why(), anew.out()]);
      seen.add(`${kept.why()} ${kept.out()}`);
    });
    expect(kept.n.free - before, 'examined while he moved').toBeGreaterThan(5);
    expect(seen.size, 'something changed on the way').toBeGreaterThan(_what.startsWith('lifted') ? 0 : 1);
    const rest = { ...kept.n };
    for (const r of [kept, anew]) r.run(60);
    expect(kept.n).toEqual(rest);
    expect([kept.why(), kept.out()]).toEqual([anew.why(), anew.out()]);
  });

  it('before the bar: outside the court while it stands, in it on the step after it has gone, outside again with it back', () => {
    const r = rig({ x: 0, y: 0, z: 11.5 });
    const bars = [...r.ph.dynamicSolids()];
    r.run(5);
    expect(r.out()).toBe(true);
    r.ph.setDynamicSolids([]);
    r.run(1);
    expect(r.out()).toBe(false);
    r.ph.setDynamicSolids(bars);
    r.run(1);
    expect(r.out()).toBe(true);
  });

  it('the ways on foot are made for one off the floor, on the first step and never for others; dropped, they are made again on the next', () => {
    const r = rig(open);
    r.run(20);
    expect(r.g.ways).toBeUndefined();
    const top = rig({ x: 7, y: 3, z: 7 });
    expect(top.g.ways).toBeUndefined();
    top.run(1);
    const first = top.g.ways;
    expect(first).toBeDefined();
    top.run(20);
    expect(top.g.ways).toBe(first);
    top.g.ways = undefined; // (as when a way in turns)
    top.run(1);
    expect(top.g.ways).toBeDefined();
    expect(top.g.ways).not.toBe(first);
  });

  it('a keeper on his post: asked about once, and again when a solid comes down on him', () => {
    const r = rig(open, { keepers: true });
    r.run(60);
    expect(r.n).toEqual({ free: 1, floor: 0 });
    r.ph.setDynamicSolids([...r.ph.dynamicSolids(), round(r.guard.pos)]);
    r.run(1);
    expect([r.n.free, r.why()]).toEqual([2, STUCK]);
  });
});
