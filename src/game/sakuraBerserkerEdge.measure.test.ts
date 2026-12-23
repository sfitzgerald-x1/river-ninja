// THE BERSERKER'S OWN GROUND AT THE SAKURA GATE (`EnemySpawn.guardBox`), against a player who throws from outside it. The Mechanics Lead's question: at his
// real clearing, can he be worn down with shurikens, or pinned at the edge? Real enemy (alone on the level), real player, seed 1. One line a finding, `BSK EDGE …`.
// AIMED BY HAND AT EVERY DISTANCE: the player looks at the point himself, higher by the shuriken's fall. Within `COMBAT.throwAutoRange` (24 m) the game may
// still correct the throw; that cannot be switched off in play either, so it is left on here.
// THE TOLL GATE IS SHUT: its bar is no solid of the level (`Level.barredGates`; the game's `BarredGates` puts it in), so every world here is given the bars.
// Whether a place can be WALKED to is not asked: each line names what he stands on.
// MEASURE=1 (RUNS=20) npx vitest run <this file>
import { beforeAll, describe, expect, it } from 'vitest';
import type { Action, Actor, InputState, Level, Solid } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { BarredGates } from '../core/barredGates';
import { scriptedInput } from '../core/input';
import { angleDiff, clamp, dist3, distXZ, Rng, yawOf, type Box3, type Vec3 } from '../core/math';
import { bodyBox, type PhysicsWorld } from '../core/physics';
import { Sim } from '../core/sim';
import { BERSERKER, isBerserker } from '../mechanics/berserker';
import { isUnstandableTop, onCapAt } from '../mechanics/shared/kinematics';
import { chestOf } from '../mechanics/shared/targeting';
import { COMBAT } from '../mechanics/shared/tuning';
import { buildJourney } from '../world/ascent/journey';
import { CAVE_GROUND_ON } from '../world/caveGround';
import { SAKURA_MAZE as S, SAKURA_MAZE_ON } from '../world/journey/sakuraMaze';
import { SAKURA_GROUND_ON } from '../world/sakuraGround';
import { components } from './registry';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const RUNS = Number(env.RUNS ?? 20), T = 900_000, ID = 2506;
const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);
const most = (v: number[]) => v.reduce((a, b) => Math.max(a, b), 0);
const pt = (q: Vec3) => `(${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`;

/** m outside the box beyond which he counts as out of reach (berserker.ts, `beyondBox`) */
const REACH = BERSERKER.combo.range;
/** m a shuriken flies at most, 60.8: its speed (playerCombat.ts, the release's `vel`) for its life (combat/shuriken.ts, `flightStep`); both in shared/tuning.ts */
const FLIGHT = COMBAT.shurikenSpeed * COMBAT.shurikenLife;
const ROW = {
  /** the player's body, the steepest ground he stands on (degrees), and the water he no longer stands in (as in sakuraEdge.measure.test.ts) */
  body: { r: 0.35, h: 1.7 }, slope: 45, wade: 0.8,
  /** `cell`: of the grid over the box; `share`: of the box in sight, enough without a line to his post; `ring`: the farthest are taken by rings so wide, the best of each first */
  place: { grid: 1.5, cell: 2, share: 0.1, apart: 4, all: 10, ring: 4 },
  bands: { close: 3, middle: 3, far: 4 }, middle: [10, 20],
  /** m to his post at most, for a far place: from 51 m and more outside his box not one of 208 throws hit him (measured) */
  farthest: 45,
  stand: { secs: 60, ammo: 3, shift: 0.25 },
  /** m from the edge, m he moves, and the longest it may last (s) */
  pin: { edge: 0.6, still: 0.3, secs: 5 },
  over: 0.05,
};
type Band = keyof typeof ROW.bands | 'between';
const BANDS = Object.keys(ROW.bands) as (keyof typeof ROW.bands)[];

type XZ = { x: number; z: number };
const offBox = (q: XZ, b: Box3) => Math.hypot(q.x - clamp(q.x, b.min.x, b.max.x), q.z - clamp(q.z, b.min.z, b.max.z));
/** how deep inside he is (negative: outside) */
const depth = (q: XZ, b: Box3) => Math.min(q.x - b.min.x, b.max.x - q.x, q.z - b.min.z, b.max.z - q.z);

describe.runIf(env.MEASURE === '1')("the sakura maze: the edge of the berserker's ground", () => {
  let level: Level, physics: PhysicsWorld, bars: Solid[];
  /** a world with the gates shut */
  const world = (l: Level) => { const sim = new Sim(l); sim.physics.setDynamicSolids(bars.slice()); return sim; };
  beforeAll(() => {
    const was = [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on, CAVE_GROUND_ON.on];
    try {
      SAKURA_MAZE_ON.on = SAKURA_GROUND_ON.on = true;
      CAVE_GROUND_ON.on = false;
      level = buildJourney(1);
    } finally { [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on, CAVE_GROUND_ON.on] = was; }
    bars = [...new BarredGates(new Sim(level), { warn: () => undefined, error: () => undefined }).solids()];
    physics = world(level).physics;
  }, 300_000);

  const him = () => {
    const e = level.spawns.enemies.find((q) => q.id === ID);
    if (!e || e.class !== 'berserker') throw new Error(`no berserker ${ID} on the level`);
    if (!e.guardBox) throw new Error(`the berserker ${ID} has no guardBox on the level`);
    if (!level.barredGates?.some((g) => g.id === S.gateId)) throw new Error('no toll gate on the level');
    return { post: e.pos, box: e.guardBox };
  };

  // ---------------------------------------------------------------- where he can stand (as in sakuraEdge.measure.test.ts)
  const feet = (x: number, z: number, r = ROW.body.r) => Math.max(physics.terrainHeight(x, z), ...[-0.9, 0.9].flatMap((a) => [-0.9, 0.9].map((b) => physics.terrainHeight(x + a * r, z + b * r))));
  const holds = (x: number, y: number, z: number) => {
    const { r, h } = ROW.body, w = physics.waterAt(x, z), body = bodyBox({ pos: { x, y: y + 0.002, z }, radius: r, height: h });
    return !(w && w.surfaceY - y > ROW.wade) && physics.isFree(body) && !physics.inZone(body, 'deepWater') && !physics.inZone(body, 'killVolume') && !onCapAt(physics, x, y, z, r, h);
  };
  const ground = (x: number, z: number): Vec3 | null => { const y = feet(x, z); return physics.terrain.slopeDeg(x, z) < ROW.slope && holds(x, y, z) ? { x, y, z } : null; };

  // ---------------------------------------------------------------- 1: the places
  interface Place extends Vec3 { piece: string; band: Band; /** m to his post, m to the box */ d: number; off: number; /** of the box in sight; his post too */ share: number; post: boolean }
  let known: { list: Place[]; text: string[] } | null = null;
  const places = () => {
    if (known) return known;
    const { post, box: b } = him(), { grid, cell, share, apart, ring } = ROW.place, all: Place[] = [], cells: Vec3[] = [], text: string[] = [];
    for (let x = b.min.x + cell / 2; x < b.max.x; x += cell) for (let z = b.min.z + cell / 2; z < b.max.z; z += cell) { const q = ground(x, z); if (q) cells.push({ ...q, y: q.y + 1 }); }
    if (!cells.length) throw new Error('no floor in his box');
    const mark = { ...post, y: post.y + BERSERKER.height * 0.6 };
    const bandOf = (d: number, off: number, atPost: boolean): Band => (off <= REACH + grid ? 'close' : d > COMBAT.throwAutoRange && d <= ROW.farthest && atPost ? 'far' : d >= ROW.middle[0] && d <= ROW.middle[1] && atPost ? 'middle' : 'between');
    const add = (q: Vec3, piece: string) => {
      const from = { x: q.x, y: q.y + ROW.body.h * 0.6, z: q.z }, sees = (c: Vec3) => dist3(from, c) <= FLIGHT && physics.lineOfSight(from, c);
      const part = cells.filter(sees).length / cells.length, atPost = sees(mark), d = distXZ(q, post), off = offBox(q, b);
      if (atPost || part >= share) all.push({ ...q, piece, band: bandOf(d, off, atPost), d, off, share: part, post: atPost });
    };
    const L = level.bounds;
    for (let x = Math.max(L.min.x, b.min.x - FLIGHT); x <= Math.min(L.max.x, b.max.x + FLIGHT); x += grid) for (let z = Math.max(L.min.z, b.min.z - FLIGHT); z <= Math.min(L.max.z, b.max.z + FLIGHT); z += grid) {
      const off = offBox({ x, z }, b);
      if (off <= REACH || off > FLIGHT) continue;
      const g = ground(x, z);
      if (g) add(g, 'ground');
      for (const s of physics.querySolids({ min: { x: x - 0.01, y: -1e4, z: z - 0.01 }, max: { x: x + 0.01, y: 1e4, z: z + 0.01 } })) {
        const y = s.box.max.y;
        if (!isUnstandableTop(s) && y >= feet(x, z) && holds(x, y, z)) add({ x, y, z }, `${s.id} ${s.tag ?? s.material}`);
      }
    }
    // the nearest to the box, the best in sight, the farthest: each by steps, and within a step the one that sees the most of the box
    const orders = {
      close: (p: Place, q: Place) => Math.floor((p.off - REACH) / grid) - Math.floor((q.off - REACH) / grid) || q.share - p.share,
      middle: (p: Place, q: Place) => q.share - p.share,
      far: (p: Place, q: Place) => Math.floor(q.d / ring) - Math.floor(p.d / ring) || q.share - p.share,
    };
    const list: Place[] = [], take = (pool: Place[], order: (p: Place, q: Place) => number, n: number) => {
      const had = list.length;
      for (const q of pool.sort(order)) if (list.length - had < n && list.every((p) => distXZ(p, q) >= apart)) list.push(q);
      return n - (list.length - had);
    };
    const short = BANDS.map((k) => ({ k, n: take(all.filter((q) => q.band === k), orders[k], ROW.bands[k]) })).filter((q) => q.n > 0);
    for (const { k, n } of short) {
      const left = take([...all], orders[k], n);
      text.push(`TOO FEW ${k} places: ${ROW.bands[k] - n} of ${ROW.bands[k]} | filled up from the others: ${n - left}${left ? `, still missing ${left}` : ''}`);
    }
    const fort = all.filter((q) => q.x < (S.toll.x0 + S.toll.x1) / 2).length;
    text.unshift(`box ${(b.max.x - b.min.x).toFixed(1)} x ${(b.max.z - b.min.z).toFixed(1)} m, post ${pt(post)}, ${cells.length} floor cells | ${all.length} places with a line, out of his reach (${REACH} m), within ${FLIGHT.toFixed(1)} m: ${[...BANDS, 'between'].map((k) => `${k} ${all.filter((q) => q.band === k).length}`).join(', ')} | the maze's side ${all.length - fort}, the fort's side ${fort}`);
    return (known = { list, text });
  };
  const tell = (q: Place) => `place ${places().list.indexOf(q) + 1} (${q.band}) ${pt(q)} ${q.piece}`;

  // ---------------------------------------------------------------- 2: the stand
  /** his input with the crosshair on `q` */
  const aim = (p: Actor, q: Vec3, pressed: Action[] = []): InputState => {
    const f = chestOf(p), d = { x: q.x - f.x, y: q.y - f.y, z: q.z - f.z }, l = Math.hypot(d.x, d.y, d.z) || 1, u = { x: d.x / l, y: d.y / l, z: d.z / l };
    const i = scriptedInput([], pressed, [], yawOf(u));
    i.cameraPos = { x: f.x - u.x * 0.5, y: f.y - u.y * 0.5, z: f.z - u.z * 0.5 }; i.aimDir = u; i.cameraPitch = Math.asin(clamp(u.y, -1, 1));
    return i;
  };
  /** where to aim at him: the first of nine points on him with a free line, higher by the fall on the way there. None: no line */
  const bestMark = (p: Actor, m: Actor, ph: PhysicsWorld): Vec3 | null => {
    const from = chestOf(p), b = m.bounds(), h = b.max.y - b.min.y, c = chestOf(m), d = Math.max(distXZ(m.pos, p.pos), 0.01), sx = (m.pos.z - p.pos.z) / d, sz = -(m.pos.x - p.pos.x) / d;
    for (const k of [0.6, 0.9, 0.2]) for (const s of [0, 0.25, -0.25]) {
      const q = { x: c.x + sx * s, y: b.min.y + h * k, z: c.z + sz * s };
      if (!ph.lineOfSight(from, q)) continue;
      const t = Math.max(0, dist3(from, q) / COMBAT.shurikenSpeed - COMBAT.shurikenFlatTime);
      return { ...q, y: q.y + (COMBAT.shurikenGravity * t * t) / 2 };
    }
    return null;
  };

  /** One minute there: he never walks, and throws whenever he has a shuriken and a line. `l`: the level, or its copy without the box */
  const stand = (l: Level, pl: Place, seed: number) => {
    const rng = new Rng(seed * 7919 + 17), { post, box: b } = him(), sim = world(l), { secs, shift } = ROW.stand;
    let at: Vec3 = pl;
    for (let k = 0; k < 8 && at === pl; k++) {
      const x = pl.x + rng.range(-shift, shift), z = pl.z + rng.range(-shift, shift), y = pl.piece === 'ground' ? feet(x, z) : pl.y;
      // (still out of his reach, and still on the same top)
      if (offBox({ x, z }, b) > REACH && holds(x, y, z) && (pl.piece === 'ground' || Math.abs(physics.groundHeight(x, z, y + 0.1).y - y) < 0.05)) at = { x, y, z };
    }
    const p = components.createPlayer(sim, { ...l, spawns: { ...l.spawns, player: { ...at, y: at.y + 0.01 }, playerYaw: Math.atan2(post.x - at.x, post.z - at.z) } });
    components.spawnSome(sim, l, l.spawns.enemies.filter((e) => e.id === ID));
    const m = sim.actors.find((a) => a.id === ID);
    if (!m || !isBerserker(m)) throw new Error(`the berserker ${ID} was not spawned`);
    /** attacks he has begun (the second swing of his combo has a warning of its own and is none) */
    const begun = () => m.stats.rush + m.stats.chop + m.stats.combo;
    const r = { pl, seed, throws: 0, hits: 0, turned: 0, lost: 0, between: 0, attacks: 0, hearts: 0, sight: 0, pin: 0, pinAt: '', over: -Infinity, drift: 0, near: Infinity, fell: null as number | null, died: null as number | null };
    let since = 0, next = rng.range(0.1, 1.2), look: Vec3 = { ...post, y: post.y + 1 }, hp = m.hp(), hearts = p.hp(), still: Vec3[] = [], doing = new Map<string, number>(), turned = 0;
    sim.events.on('throw', (e) => { if (e.ownerId === p.id) r.throws++; });
    sim.events.on('hit', (e) => { if (e.attackerId === p.id && e.targetId === ID && e.damage > 0) { r.hits++; since += e.damage; r.between = Math.max(r.between, since); } });
    sim.events.on('deflect', (e) => { if (e.attackerId === p.id && e.targetId === ID && e.guard) r.turned++; });
    // (his tell begins an attack: there his `edgeLoss` starts anew)
    sim.events.on('enemyTelegraph', (e) => { if (e.enemyId === ID && begun() > r.attacks) { r.attacks = begun(); since = 0; } });
    while (sim.time < secs && p.alive() && m.alive()) {
      const mark = sim.time >= next && p.hud().shuriken > 0 ? bestMark(p, m, sim.physics) : null;
      if (mark) { next = sim.time + COMBAT.throwCooldown + 0.02; look = mark; } else if (sim.time > 0) look = chestOf(m);
      sim.step(aim(p, look, mark ? ['throw'] : []), FIXED_DT);
      r.lost += Math.max(0, hp - m.hp());
      r.hearts += Math.max(0, hearts - p.hp());
      [hp, hearts] = [m.hp(), p.hp()];
      r.drift = Math.max(r.drift, distXZ(p.pos, at));
      r.near = Math.min(r.near, offBox(p.pos, b));
      r.over = Math.max(r.over, -depth(m.pos, b));
      const seen = m.alive() && !!bestMark(p, m, sim.physics);
      if (seen) r.sight += FIXED_DT;
      // THE PIN: the longest time in which no two of his places lie `still` or more apart, all the rest without a break
      if (!seen || m.awareness() !== 'alert' || Math.abs(depth(m.pos, b)) > ROW.pin.edge) { still = []; doing = new Map(); turned = 0; continue; }
      let from = still.length;
      while (from > 0 && distXZ(still[from - 1], m.pos) < ROW.pin.still) from--;
      if (from) still = still.slice(from);
      still.push({ ...m.pos });
      const act = `${m.debug().action}/${m.view().anim}`, off = (Math.abs(angleDiff(m.yaw, Math.atan2(p.pos.x - m.pos.x, p.pos.z - m.pos.z))) * 180) / Math.PI;
      doing.set(act, (doing.get(act) ?? 0) + FIXED_DT);
      turned = Math.max(turned, off);
      if (still.length * FIXED_DT > r.pin) { r.pin = still.length * FIXED_DT; r.pinAt = `${pt(m.pos)} until ${sim.time.toFixed(1)} s, doing ${[...doing].map(([a, t]) => `${a} ${t.toFixed(1)} s`).join(', ')}, turned from him by ${turned.toFixed(0)} degrees at most`; }
    }
    if (!m.alive()) r.fell = sim.time;
    if (!p.alive()) r.died = sim.time;
    return r;
  };
  type Stand = ReturnType<typeof stand>;
  const stands = (l: Level) => {
    const { list } = places(), kit = COMBAT as { shurikenMax: number }, had = kit.shurikenMax;
    if (!list.length) throw new Error('no place to throw from');
    kit.shurikenMax = ROW.stand.ammo;
    try { return Array.from({ length: RUNS }, (_, n) => stand(l, list[n % list.length], 1001 + n)); } finally { kit.shurikenMax = had; }
  };
  const totals = (r: Stand[]) => `${r.length} stands | throws ${sum(r.map((q) => q.throws))}, hits ${sum(r.map((q) => q.hits))}, turned ${sum(r.map((q) => q.turned))} | health lost: ${sum(r.map((q) => q.lost)).toFixed(0)}, in one stand ${most(r.map((q) => q.lost)).toFixed(1)} at most, between two attacks ${most(r.map((q) => q.between)).toFixed(1)} at most | attacks he began ${sum(r.map((q) => q.attacks))}, hearts the player lost ${sum(r.map((q) => q.hearts))} | in sight ${sum(r.map((q) => q.sight)).toFixed(0)} s | longest pin ${most(r.map((q) => q.pin)).toFixed(1)} s | over the edge ${most(r.map((q) => q.over)).toFixed(2)} m at most | he fell in ${r.filter((q) => q.fell !== null).length}, the player in ${r.filter((q) => q.died !== null).length}`;
  const log = (name: string, r: Stand[]) => {
    for (const q of r) console.log(`BSK EDGE ${name} ${tell(q.pl)}, seed ${q.seed} | throws ${q.throws}, hits ${q.hits}, turned ${q.turned} | health lost ${q.lost.toFixed(1)}, between two attacks ${q.between.toFixed(1)} at most | attacks he began ${q.attacks}, hearts the player lost ${q.hearts} | in sight ${q.sight.toFixed(1)} s | longest pin ${q.pin.toFixed(1)} s${q.pinAt && ` at ${q.pinAt}`} | over the edge ${Math.max(0, q.over).toFixed(2)} m | the player moved ${q.drift.toFixed(2)} m, ${q.near.toFixed(1)} m off the box at least${q.fell === null ? '' : ` | HE FELL at ${q.fell.toFixed(1)} s`}${q.died === null ? '' : ` | the player fell at ${q.died.toFixed(1)} s`}`);
    console.log(`BSK EDGE ${name} all | ${totals(r)}`);
  };

  // ---------------------------------------------------------------- the row
  it('1: the places to throw from', () => {
    const { list, text } = places();
    for (const q of text) console.log(`BSK EDGE places | ${q}`);
    for (const q of list) console.log(`BSK EDGE ${tell(q)} | ${q.d.toFixed(1)} m to his post${q.post ? '' : ' (no line to it)'}, ${q.off.toFixed(1)} m to the box | ${Math.round(q.share * 100)} % of the box in sight`);
    expect(list.length, 'too few places to throw from').toBeGreaterThanOrEqual(ROW.place.all);
  }, T);

  it('2: the stand: not worn down, not pinned, never over the edge', () => {
    const r = stands(level), bad = (ok: (q: Stand) => boolean, say: (q: Stand) => string) => r.filter((q) => !ok(q)).map((q) => `${tell(q.pl)}, seed ${q.seed}: ${say(q)}`);
    log('stand', r);
    // (a band without a place of its own is named in row 1)
    for (const k of BANDS) { const l = r.filter((q) => q.pl.band === k); if (l.length) expect.soft(sum(l.map((q) => q.hits)), `no ${k} stand ever hit him: this shows nothing (${l.map((q) => `${tell(q.pl)}, seed ${q.seed}`).join('; ')})`).toBeGreaterThan(0); }
    const worn = bad((q) => q.lost <= BERSERKER.edge.maxLoss + 1e-6, (q) => `${q.lost.toFixed(1)} health, more than ${BERSERKER.edge.maxLoss}`);
    const fell = bad((q) => q.fell === null, (q) => `he fell at ${q.fell!.toFixed(1)} s`);
    const pinned = bad((q) => q.pin <= ROW.pin.secs + 1e-6, (q) => `pinned for ${q.pin.toFixed(1)} s at ${q.pinAt}`);
    const over = bad((q) => q.over <= ROW.over, (q) => `${q.over.toFixed(2)} m over the edge`);
    for (const l of [worn, fell, pinned, over]) expect.soft(l, l.join('; ')).toEqual([]);
  }, T);

  it('4: the player steps in: he fights at once', () => {
    // (six seconds of the stand, as he comes to the edge and goes back; then the player is a step inside, and stands there)
    const { box: b } = him(), bad: string[] = [], waits: number[] = [];
    for (const [k, pl] of places().list.filter((q) => q.band !== 'far').entries()) for (const after of [2.5, 4.5, 8, 20]) {
      const sim = world(level), e = level.spawns.enemies.find((q) => q.id === ID)!;
      const p = components.createPlayer(sim, { ...level, spawns: { ...level.spawns, player: { ...pl, y: pl.y + 0.01 }, playerYaw: Math.atan2(e.pos.x - pl.x, e.pos.z - pl.z) } });
      components.spawnSome(sim, level, [e]);
      const m = sim.actors.find((a) => a.id === ID);
      if (!m || !isBerserker(m)) throw new Error(`the berserker ${ID} was not spawned`);
      let next = 0.2;
      for (; sim.time < after; ) {
        const mark = sim.time >= next && p.hud().shuriken > 0 ? bestMark(p, m, sim.physics) : null;
        if (mark) next = sim.time + COMBAT.throwCooldown + 0.02;
        sim.step(aim(p, mark ?? chestOf(m), mark ? ['throw'] : []), FIXED_DT);
      }
      if (m.awareness() !== 'alert') { console.log(`BSK EDGE step in ${tell(pl)} after ${after} s | he had not noticed him: not asked`); continue; }
      // the nearest floor 1.5 to 3 m inside
      const q = [1.5, 2, 2.5, 3].flatMap((d) => [0, 1, -1, 2, -2].map((o) => { const x = clamp(pl.x, b.min.x + d, b.max.x - d), z = clamp(pl.z, b.min.z + d, b.max.z - d); return Math.abs(pl.x - x) > Math.abs(pl.z - z) ? ground(x, clamp(z + o, b.min.z + d, b.max.z - d)) : ground(clamp(x + o, b.min.x + d, b.max.x - d), z); })).find((v) => !!v);
      if (!q) { bad.push(`${tell(pl)}: no floor inside`); continue; }
      const begun = () => m.stats.rush + m.stats.chop + m.stats.combo, had = begun(), t0 = sim.time, from = { ...m.pos };
      let moved = -1, struck = -1;
      for (; sim.time < t0 + 10 && struck < 0; ) {
        Object.assign(p.pos, { x: q.x, y: q.y + 0.002, z: q.z });
        sim.step(aim(p, chestOf(m)), FIXED_DT);
        if (moved < 0 && distXZ(m.pos, from) > 0.3) moved = sim.time - t0;
        if (begun() > had) struck = sim.time - t0;
      }
      waits.push(struck < 0 ? Infinity : struck);
      console.log(`BSK EDGE step in ${tell(pl)} after ${after} s | he was at ${pt(from)}, ${depth(from, b).toFixed(1)} m inside, ${distXZ(from, q).toFixed(1)} m from the player's new place ${pt(q)} | moves after ${moved < 0 ? 'NEVER' : `${moved.toFixed(2)} s`}, begins an attack after ${struck < 0 ? 'NEVER' : `${struck.toFixed(2)} s`}`);
      if (struck < 0) bad.push(`${tell(pl)} after ${after} s: no attack in 10 s (place ${k + 1})`);
    }
    console.log(`BSK EDGE step in all | ${waits.length} asked, the longest until an attack ${most(waits).toFixed(2)} s`);
    expect(waits.length).toBeGreaterThan(0);
    expect(bad).toEqual([]);
  }, T);

  it('3: the control: the same stands without his ground (nothing is asked of it)', () => {
    him(); // (the level itself must have the box)
    const enemies = level.spawns.enemies.map((e) => { if (e.id !== ID) return e; const { guardBox: _, ...free } = e; return free; });
    log('CONTROL, no guardBox,', stands({ ...level, spawns: { ...level.spawns, enemies } }));
  }, T);
});
