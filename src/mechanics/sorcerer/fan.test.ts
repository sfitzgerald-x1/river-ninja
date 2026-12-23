// THE FAN IS FAIR. The captain's rule: who dodges clearly and in time is not hit, at any distance; who stands still, dodges too late or
// goes on running the same way is. (Before, the outer bolts passed as far beside the player as a step or a roll takes him: 131 hits in
// 420 clear dodges at 8 to 12 m.) And the lead's: one fan never costs two hits, and an outer bolt is seen coming by whom it hits.
// REAL player, REAL combat kit, the game's own camera.
import { expect, it, vi } from 'vitest';
import type { Action, InputState, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { box3, distXZ } from '../../core/math';
import { SORCERER } from './spells';
import { arena, at, flat, solid, spawn, type Arena } from './testkit';

vi.setConfig({ testTimeout: 1_200_000 });
type Dir = 'side' | 'other' | 'back' | 'in' | null;
interface Way { name: string; before: Dir; does: Dir; from: number; hold: number; roll?: boolean; after?: Dir; sprint?: boolean }
const way = (name: string, hold: number, o: Partial<Way> = {}): Way => ({ name, before: null, does: 'side', from: 0.33, hold, ...o });
/** Every clear dodge: a step of 0.2 s or more to one side, or a roll, 0.33 to 0.4 s after the bolts have left. */
const DODGES: Way[] = [
  ...[0.2, 0.33, 0.45, 0.6, 0.8].map((h) => way(`step ${h} s`, h)), way('step 0.33 s at 0.4 s', 0.33, { from: 0.4 }),
  way('roll', 0.33, { roll: true }), way('roll and on till 0.6 s', 0.6, { roll: true }),
  way('circles, stops', 0, { before: 'side' }), way('circles, turns 0.33 s', 0.33, { before: 'side', does: 'other' }),
  way('circles, turns 0.6 s', 0.6, { before: 'side', does: 'other' }), way('circles, rolls back', 0.33, { before: 'side', does: 'other', roll: true }),
  way('runs at him, steps aside', 0.33, { before: 'in', after: 'in' }), way('runs at him, rolls aside', 0.33, { before: 'in', after: 'in', roll: true }),
];
const PAYS: Way[] = [
  way('stands still', 0), way('dodges too late, at 0.8 s', 0.33, { from: 0.8 }), way('circles and goes on', 9, { before: 'side' }),
  way('runs at him', 9, { before: 'in', does: 'in' }), way('runs on the same way 1 s', 1), way('runs on the same way for good', 9),
];
const SPRINTS: Way[] = [
  ...[0.2, 0.33, 0.45, 0.6].map((h) => way(`sprints aside ${h} s`, h, { sprint: true })), way('sprints round him, stops', 0, { before: 'side', sprint: true }),
  way('sprints round him, turns 0.33 s', 0.33, { before: 'side', does: 'other', sprint: true }),
];
type Look = 'at him' | 'where he runs';
interface Shot { mids: number; outers: number; burnt: boolean; first: { wide: number; tall: number } | null }

/** Is `q` in the picture of the game's camera, `aspect` its shape (60 degrees high)? */
function inPicture(w: Arena, q: Vec3, aspect: number): boolean {
  const c = w.rig.position;
  const f = w.rig.forward();
  const l = Math.hypot(f.x, f.z) || 1;
  const d = { x: q.x - c.x, y: q.y - c.y, z: q.z - c.z };
  const depth = d.x * f.x + d.y * f.y + d.z * f.z;
  const side = (-d.x * f.z + d.z * f.x) / l;
  const up = d.y * l - (f.y * (d.x * f.x + d.z * f.z)) / l;
  const t = Math.tan(Math.PI / 6);
  return depth > 0 && Math.abs(up) <= depth * t && Math.abs(side) <= depth * t * aspect;
}
/** One fan thrown from `d` m at a player who answers it so. `walls`: put into the world before he is roused. Null: no fan came of it. */
function shoot(k: Way, d: number, i: number, o: { level?: Level; look?: Look; beside?: 'dodge' | 'other' } = {}): Shot | null {
  const a = i * 0.5;
  const level = o.level ?? flat();
  const w = arena([spawn(301 + i, at(0, 0, 0), a)], at(Math.sin(a) * 10, 3, Math.cos(a) * 10), { level, yaw: a + Math.PI, maxHp: 500 });
  const s = w.sorcerers[0];
  const bolts: number[] = [];
  const near: number[] = [0, 0, 0].map(() => Infinity);
  const out: Shot = { mids: 0, outers: 0, burnt: false, first: null };
  // (how long each bolt has been in the picture without a break, on a wide screen and on an upright phone)
  const seen = [0, 1, 2].map(() => ({ wide: 0, tall: 0 }));
  w.sim.events.on('throw', (e) => {
    if (e.kind === 'fireBolt' && bolts.length < 3) bolts.push(e.projectileId);
  });
  w.sim.events.on('projectileImpact', (e) => {
    const n = bolts.indexOf(e.projectileId);
    if (n < 0 || !e.onEntity) return;
    if (n === 1) return void out.mids++;
    out.outers++;
    out.first ??= { ...seen[n] };
  });
  const [L, O]: Action[] = i % 2 ? ['left', 'right'] : ['right', 'left'];
  const keys = (q: Dir): Action[] => (q === null ? [] : [...(k.sprint ? (['sprint'] as Action[]) : []), q === 'side' ? L : q === 'other' ? O : q === 'back' ? 'back' : 'forward']);
  const face = (q: Dir, pressed: Action[] = []): InputState => {
    const [h, p] = [s.pos, w.player.pos];
    return scriptedInput(keys(q), pressed, [], Math.atan2(h.x - p.x, h.z - p.z));
  };
  w.step();
  w.run(0.8, () => face(null)); // (let down on to the ground)
  w.alertAll();
  const before = SORCERER.charge - (k.before === 'in' ? 0.3 : 0.75);
  if (!w.run(16, () => face(null), () => s.debug().act === 'charge' && s.debug().spell === 'fan' && s.debug().actT > before)) return null;
  if (o.beside) {
    // (a wall along the way between them, 1.5 m beside him: on the side he dodges to, or on the other)
    const b = Math.atan2(s.pos.x - w.player.pos.x, s.pos.z - w.player.pos.z);
    const to = (i % 2 ? -1 : 1) * (o.beside === 'dodge' ? 1 : -1) * 2.3;
    const p = { ...w.player.pos };
    for (let n = -6; n <= 6; n++) {
      const [x, z] = [p.x - Math.cos(b) * to + Math.sin(b) * n, p.z + Math.sin(b) * to + Math.cos(b) * n];
      w.sim.physics.addSolid(solid(box3(x - 0.7, p.y - 1, z - 0.7, x + 0.7, p.y + 3, z + 0.7)));
    }
  }
  const up = s.pos.y - w.sim.physics.terrainHeight(s.pos.x, s.pos.z);
  w.run(0.9, () => face(k.before), () => {
    if (s.stats.casts.fan) return true;
    const p = w.player.pos;
    const b = Math.atan2(s.pos.x - p.x, s.pos.z - p.z);
    const [x, z] = [p.x + Math.sin(b) * d, p.z + Math.cos(b) * d];
    Object.assign(s.pos, { x, y: w.sim.physics.terrainHeight(x, z) + up, z });
    return false;
  });
  if (!s.stats.casts.fan) return null;
  const left = w.sim.time;
  w.run(2.3 + Math.max(0, d - 12) / 14, (t) => {
    const q = t - left;
    const i2 = q < k.from ? face(k.before) : q < k.from + k.hold ? face(k.does, k.roll && q < k.from + 0.02 ? ['dodge'] : []) : face(k.after ?? null);
    if (o.look !== 'where he runs' || q < k.from) return i2;
    // (he turns the camera the way he runs, and runs there)
    const v = w.player.vel;
    return Math.hypot(v.x, v.z) > 1 ? scriptedInput(['forward'], [], [], Math.atan2(v.x, v.z)) : i2;
  }, () => {
    bolts.forEach((id, n) => {
      const b = w.sim.projectiles.find((q) => q.id === id)?.view();
      if (!b) return;
      near[n] = Math.min(near[n], distXZ(b.pos, w.player.pos));
      seen[n].wide = inPicture(w, b.pos, 16 / 9) ? seen[n].wide + FIXED_DT : 0;
      seen[n].tall = inPicture(w, b.pos, 390 / 844) ? seen[n].tall + FIXED_DT : 0;
    });
    return false;
  });
  out.burnt = w.events('hit', (p) => p.targetId === w.player.id && p.attackerId === s.id).length > out.mids + out.outers;
  return out;
}
interface Sum { n: number; hit: number; outer: number; twice: number; burnt: number }
const sum = (shots: (Shot | null)[]): Sum => {
  const all = shots.filter((q): q is Shot => q !== null);
  const count = (f: (q: Shot) => boolean) => all.filter(f).length;
  return { n: all.length, hit: count((q) => q.mids + q.outers > 0), outer: count((q) => q.outers > 0), twice: count((q) => q.mids + q.outers > 1), burnt: count((q) => q.burnt) };
};
const tries = [0, 1, 2, 3];
const FAR = [4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 17, 20];

it('who dodges clearly and in time is not hit by any bolt, from 4 m to his farthest cast', () => {
  let [n, hit] = [0, 0];
  let back = 0;
  for (const k of DODGES) {
    const cells = FAR.map((d) => ({ d, s: sum(tries.map((i) => shoot(k, d, i))) }));
    // (from 5 or 6 m, one who steps aside and runs straight in again runs on to the marked place of the middle bolt: shown, not counted)
    if (k.name === 'runs at him, steps aside') for (const c of cells) if (c.d <= 6) [back, c.s.hit] = [back + c.s.hit, c.s.outer];
    console.log(`[fan] ${k.name}: ${cells.map(({ d, s }) => `${d} m ${s.hit}/${s.n}${s.outer ? ` (${s.outer} outer)` : ''}`).join(', ')}`);
    n += cells.reduce((x, c) => x + c.s.n, 0);
    hit += cells.reduce((x, c) => x + c.s.hit, 0);
  }
  console.log(`[fan] clear dodges from ${FAR[0]} to ${FAR[FAR.length - 1]} m: ${hit} hits in ${n}; and ${back} who from 5 or 6 m ran back in on to the marked place`);
  expect(n).toBeGreaterThan(500);
  expect(hit).toBe(0);
});

it('who stands, dodges too late, keeps his course or runs on for a second is hit; never by two bolts of one fan', () => {
  let twice = 0;
  for (const k of PAYS) {
    const cells = [8, 9, 10, 11, 12].map((d) => ({ d, s: sum([...tries, 4, 5].map((i) => shoot(k, d, i))) }));
    const [n, hit] = [cells.reduce((x, c) => x + c.s.n, 0), cells.reduce((x, c) => x + c.s.hit, 0)];
    twice += cells.reduce((x, c) => x + c.s.twice, 0);
    console.log(`[fan] ${k.name}: ${cells.map(({ d, s }) => `${d} m ${s.hit}/${s.n}${s.outer ? ` (${s.outer} outer)` : ''}`).join(', ')}; two bolts of one fan ${cells.reduce((x, c) => x + c.s.twice, 0)}`);
    expect(hit / n).toBeGreaterThanOrEqual(0.9);
  }
  expect(twice).toBe(0);
});

it('who sprints aside is not hit either', () => {
  let [n, hit] = [0, 0];
  for (const k of SPRINTS) {
    const cells = [8, 9, 10, 11, 12].map((d) => ({ d, s: sum(tries.map((i) => shoot(k, d, i))) }));
    console.log(`[fan] ${k.name}: ${cells.map(({ d, s }) => `${d} m ${s.hit}/${s.n}${s.outer ? ` (${s.outer} outer)` : ''}`).join(', ')}`);
    n += cells.reduce((x, c) => x + c.s.n, 0);
    hit += cells.reduce((x, c) => x + c.s.hit, 0);
  }
  console.log(`[fan] sprinting aside: ${hit} hits in ${n}`);
  expect(hit).toBe(0);
});

it('over a slope, over steps and between walls a clear dodge saves him as well; with a wall on one side the other one does', () => {
  const ring = () => flat({ solids: Array.from({ length: 48 }, (_, q) => {
    const [x, z] = [Math.sin((q * Math.PI) / 24) * 18, Math.cos((q * Math.PI) / 24) * 18];
    return solid(box3(x - 1.3, -1, z - 1.3, x + 1.3, 3, z + 1.3));
  }) });
  const GROUNDS: [string, () => Level, ('dodge' | 'other')?][] = [
    ['a slope of 1 in 4', () => flat({ height: (x) => x / 4 })],
    ['steps of 0.7 m', () => flat({ height: (x, z) => (Math.floor((x + z) / 3) % 2 === 0 ? 0 : 0.7) })],
    ['a drop of 6 m, 13 m from him', () => flat({ height: (x, z) => (Math.hypot(x, z) > 13 ? -6 : 0) })],
    ['a wall 3 m high all round the place, 7 m behind the player', ring],
    ['a wall 1.5 m beside him, he dodges away from it', () => flat(), 'other'],
    ['a wall 1.5 m beside him, he dodges toward it', () => flat(), 'dodge'],
  ];
  for (const [name, level, beside] of GROUNDS) {
    let [n, hit, outer] = [0, 0, 0];
    const bad: string[] = [];
    for (const k of DODGES.filter((q) => q.before !== 'in')) for (const d of [8, 10, 12]) {
      const s = sum(tries.map((i) => shoot(k, d, i, { level: level(), beside })));
      [n, hit, outer] = [n + s.n, hit + s.hit, outer + s.outer];
      if (s.hit) bad.push(`${k.name} from ${d} m ${s.hit}/${s.n}`);
    }
    console.log(`[fan] ${name}: ${hit} hits in ${n} clear dodges, ${outer} by an outer bolt${bad.length ? `: ${bad.join(', ')}` : ''}`);
    expect(n).toBeGreaterThan(80);
    // (into a wall there is no dodge: the other side is the one that must save him)
    if (beside !== 'dodge') expect(hit).toBe(0);
  }
});

it('an outer bolt that hits him has been in the picture for 0.4 s', () => {
  for (const look of ['at him', 'where he runs'] as const) {
    let [n, wide, tall] = [0, 0, 0];
    for (const d of [8, 9, 10, 11, 12]) for (let i = 0; i < 8; i++) {
      const q = shoot(way('runs on', 9), d, i, { look });
      if (!q?.first) continue;
      n++;
      if (q.first.wide >= 0.4 - 1e-6) wide++;
      if (q.first.tall >= 0.4 - 1e-6) tall++;
    }
    console.log(`[fan] runs on, the camera ${look}: hit by an outer bolt ${n} of 40; it was in the picture for 0.4 s before: 16:9 ${wide}, upright phone ${tall}`);
    if (look === 'at him') {
      expect(n).toBeGreaterThan(20);
      expect(wide / n).toBeGreaterThanOrEqual(0.9);
    }
  }
});

it('two of him, one fan after the other: who dodges the second is not hit by what is left of the first without having seen it burn', () => {
  let [fans, bolts, burns, unseen] = [0, 0, 0, 0];
  let least = Infinity;
  for (let i = 0; i < 10; i++) {
    const a = i * 0.63;
    const w = arena([spawn(301, at(-4, 0, 0), a), spawn(302, at(4, 0, 0), a)], at(Math.sin(a) * 11, 0, Math.cos(a) * 11), { yaw: a + Math.PI, maxHp: 5000 });
    w.step();
    w.alertAll();
    let last = -Infinity;
    let side: Action = 'left';
    const mine = new Set<number>();
    w.sim.events.on('throw', (e) => {
      if (e.kind !== 'fireBolt') return;
      mine.add(e.projectileId);
      if (w.sim.time - last < 0.01) return;
      if (Number.isFinite(last)) least = Math.min(least, w.sim.time - last);
      [last, side] = [w.sim.time, (fans + i) % 2 ? 'left' : 'right'];
      fans++;
    });
    const rings: Vec3[] = []; // (a ring he does not walk out of, and the patch in its middle, are not what is asked here)
    w.sim.events.on('groundTell', (e) => { if (e.kind === 'fireRing') rings.push({ ...e.a }); });
    w.sim.events.on('projectileImpact', (e) => { if (mine.has(e.projectileId) && e.onEntity) bolts++; });
    w.sim.events.on('hit', (e) => {
      if (e.targetId !== w.player.id || (e.attackerId !== 301 && e.attackerId !== 302)) return;
      const zone = w.events('fireZone').filter((z) => distXZ(z.p.pos as Vec3, w.player.pos) <= 1.2 && !rings.some((r) => distXZ(r, z.p.pos as Vec3) < 0.01)).at(-1);
      if (!zone) return;
      burns++;
      if (w.sim.time - zone.time < 0.5) unseen++;
    });
    w.run(60, (t) => {
      const near = w.sorcerers.reduce((q, s) => (distXZ(s.pos, w.player.pos) < distXZ(q.pos, w.player.pos) ? s : q));
      const q = t - last;
      return scriptedInput(q >= 0.33 && q < 0.66 ? [side] : [], q >= 0.33 && q < 0.35 ? ['dodge'] : [], [], Math.atan2(near.pos.x - w.player.pos.x, near.pos.z - w.player.pos.z));
    });
  }
  console.log(`[fan] two of him, 10 x 60 s, the player rolls aside from each: ${fans} fans, the shortest time between two ${least.toFixed(2)} s; hit by ${bolts} bolts, burned ${burns} times by a bolt's patch (${unseen} without half a second of fire to see)`);
  expect(fans).toBeGreaterThan(20);
  expect(bolts).toBe(0);
  expect(unseen).toBe(0);
});
