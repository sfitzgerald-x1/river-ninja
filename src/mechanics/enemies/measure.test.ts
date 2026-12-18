// Play-measurements of the ninjas against the REAL player + combat kit (v2 item 2). Opt-in: MEASURE=1 npx vitest run
// src/mechanics/enemies/measure.test.ts — prints numbers, asserts nothing beyond "it ran".
import { describe, expect, it } from 'vitest';
import type { InputState } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { dist3, distXZ, norm3, sub3, yawOf } from '../../core/math';
import { chestOf } from '../shared/targeting';
import { NINJA } from '../shared/tuning';
import { squadFor } from './index';
import { at, setupReal, spawn } from './testkit';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const on = env.MEASURE === '1';
const PI = Math.PI;
type W = ReturnType<typeof setupReal>;

/** Input that aims the camera from the player's chest at `target` (shuriken aim + soft target + move frame). */
function aimAt(w: W, target: Vec3, down: string[] = [], pressed: string[] = []): InputState {
  const from = chestOf(w.player);
  const d = norm3(sub3(target, from));
  const i = scriptedInput(down as never, pressed as never, [], yawOf(d));
  i.cameraPos = { x: from.x - d.x * 0.5, y: from.y - d.y * 0.5, z: from.z - d.z * 0.5 };
  i.aimDir = d;
  i.cameraPitch = Math.asin(Math.max(-1, Math.min(1, d.y)));
  return i;
}

const squad4 = (cx: number, cz: number, g = 10) => [
  spawn(960, at(cx, 0, cz + 3), PI, { groupId: g }),
  spawn(961, at(cx + 3, 0, cz), -PI / 2, { groupId: g }),
  spawn(962, at(cx - 3, 0, cz), PI / 2, { groupId: g }),
  spawn(963, at(cx, 0, cz - 3), 0, { groupId: g }),
];

const fmt = (t: number) => (t < 0 ? 'never' : t.toFixed(2));

/** A 4-squad on a ring of `radius` around (−10, 10) facing in; the player at the centre shifted by `offset` along x. */
function goodPlay(radius: number, offset: number) {
  const cx = -10;
  const cz = 10;
  const w = setupReal(
    [
      spawn(960, at(cx, 0, cz + radius), PI, { groupId: 10 }),
      spawn(961, at(cx + radius, 0, cz), -PI / 2, { groupId: 10 }),
      spawn(962, at(cx - radius, 0, cz), PI / 2, { groupId: 10 }),
      spawn(963, at(cx, 0, cz - radius), 0, { groupId: 10 }),
    ],
    at(cx + offset, 0, cz),
  );
  w.run(0.2);
  const alertAt = w.sim.time;
  for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
  let swingAt = -1;
  const rolledFor = new Set<number>();
  let clear = -1;
  w.run(60, () => {
    const t = w.sim.time;
    const alive = w.ninjas.filter((n) => n.alive());
    if (!alive.length) {
      if (clear < 0) clear = t - alertAt;
      return emptyInput();
    }
    for (const n of alive) {
      const d = n.debug();
      if (d.action === 'windup' && n.view().animProgress > 0.86 && distXZ(n.pos, w.player.pos) < 3.2 && !rolledFor.has(n.id * 1000 + Math.floor(t))) {
        rolledFor.add(n.id * 1000 + Math.floor(t));
        return aimAt(w, chestOf(n), ['forward'], ['dodge']);
      }
    }
    const prey = alive
      .filter((n) => ['recover', 'hurt', 'stagger', 'throwRelease', 'none'].includes(n.debug().action) && distXZ(n.pos, w.player.pos) < 3)
      .sort((a, b) => distXZ(a.pos, w.player.pos) - distXZ(b.pos, w.player.pos))[0];
    if (prey && t - swingAt > 0.12) {
      swingAt = t;
      return aimAt(w, chestOf(prey), [], ['attack']);
    }
    const tgt = alive.sort((a, b) => distXZ(a.pos, w.player.pos) - distXZ(b.pos, w.player.pos))[0];
    return distXZ(tgt.pos, w.player.pos) > 2.5 ? aimAt(w, chestOf(tgt), ['forward']) : aimAt(w, chestOf(tgt));
  });
  return {
    clear,
    dmg: w.events('playerDamaged').reduce((s, e) => s + (e.p.amount as number), 0),
    deaths: w.events('playerDied').length,
    perfect: w.events('perfectDodge').length,
    slashes: w.events('swipe', (p) => p.ownerId !== w.player.id).length,
    throws: w.events('throw', (p) => p.ownerId !== w.player.id).length,
  };
}

describe.skipIf(!on)('measurements (real player)', () => {
  it('perch kill zone: a 4-squad below a NON-climbable 5 m wall, the player throwing shurikens from its top', () => {
    // wall-run wall x 32…34, z 70…100, 5 m, stone (not climbable); the squad stands east of it
    const w = setupReal(squad4(40, 85), at(33, 5, 85));
    w.run(0.2);
    for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
    let next = 0;
    let t = 0;
    let clearedAt = -1;
    w.run(90, () => {
      t = w.sim.time;
      const alive = w.ninjas.filter((n) => n.alive());
      if (!alive.length) {
        if (clearedAt < 0) clearedAt = t;
        return emptyInput();
      }
      const tgt = alive.sort((a, b) => dist3(a.pos, w.player.pos) - dist3(b.pos, w.player.pos))[0];
      const fire = t >= next && w.player.hud().shuriken > 0;
      if (fire) next = t + 0.3;
      return aimAt(w, chestOf(tgt), [], fire ? ['throw'] : []);
    });
    const dmg = w.events('playerDamaged').reduce((s, e) => s + (e.p.amount as number), 0);
    const kills = w.ninjas.filter((n) => !n.alive()).length;
    const landed = w.events('hit', (p) => p.attackerId === w.player.id && p.kind === 'shuriken').length;
    console.log('[perch] cleared after', clearedAt.toFixed(1), 's · ninjas killed', kills, '/ 4 · player shuriken hits', landed, '· player damage', dmg, '· player throws', w.events('throw', (p) => p.ownerId === w.player.id).length, '· ninja throws', w.events('throw', (p) => p.ownerId !== w.player.id).length, '· deaths', w.events('playerDied').length);
    expect(true).toBe(true);
  });

  it('escape upward: the player on the plateau edge above the cliff pair, then walks out of sight', () => {
    const w = setupReal([spawn(970, at(10, 0, 73), 0, { groupId: 11 }), spawn(971, at(15, 0, 72), 0, { groupId: 11 })], at(12, 12, 85), undefined, PI);
    w.run(0.2);
    const alertAt = w.sim.time;
    for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
    let topAt = -1;
    let firstThrow = -1;
    w.run(8, emptyInput(), () => {
      // completion = the climber standing (grounded) on the plateau
      if (topAt < 0 && w.ninjas.some((n) => n.pos.y > 11.9 && n.view().grounded)) topAt = w.sim.time - alertAt;
      if (firstThrow < 0 && w.events('throw').length) firstThrow = w.events('throw')[0].time - alertAt;
    });
    const dmg = w.events('playerDamaged').length;
    console.log('[escape-up] climber standing on top', topAt.toFixed(2), 's after the alert · first throw', firstThrow.toFixed(2), 's · player hits taken', dmg);
    const t0 = w.sim.time;
    w.sim.player = null;
    let searchAt = -1;
    let unawareAt = -1;
    w.run(30, emptyInput(), () => {
      if (searchAt < 0 && w.ninjas.every((n) => !n.alive() || n.awareness() !== 'alert')) searchAt = w.sim.time - t0;
      if (unawareAt < 0 && w.ninjas.every((n) => !n.alive() || n.awareness() === 'unaware')) unawareAt = w.sim.time - t0;
    });
    console.log('[escape-up] after the player vanishes: all searching after', searchAt.toFixed(2), 's · all unaware after', unawareAt.toFixed(2), 's');
    expect(true).toBe(true);
  });

  it('a "good play" bot vs the 4-squad (reference fight + layout sweep)', () => {
    const rows: string[] = [];
    const ref = goodPlay(3, 0);
    console.log(`[good-play] reference (radius 3, offset 0): cleared ${fmt(ref.clear)} s after the alert · damage ${ref.dmg} · deaths ${ref.deaths} · perfect dodges ${ref.perfect} · ninja slashes ${ref.slashes} · ninja throws ${ref.throws}`);
    const clears: number[] = [];
    const dmgs: number[] = [];
    for (let r = 3; r <= 5 + 1e-9; r += 0.5)
      for (const off of [-0.6, 0, 0.6]) {
        const m = goodPlay(r, off);
        if (m.clear >= 0) clears.push(m.clear);
        dmgs.push(m.dmg);
        rows.push(`r=${r.toFixed(1)} off=${off >= 0 ? '+' : ''}${off.toFixed(1)}: clear ${fmt(m.clear)} s, dmg ${m.dmg}, deaths ${m.deaths}`);
      }
    console.log('[sweep]\n' + rows.join('\n'));
    const med = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
    console.log(`[sweep] cleared ${clears.length}/${rows.length} · median clear ${fmt(med(clears) ?? -1)} s · min ${fmt(Math.min(...clears))} · max ${fmt(Math.max(...clears))} · median damage ${med(dmgs)} · max damage ${Math.max(...dmgs)}`);
    expect(true).toBe(true);
  });

  it('sprint escape: the player sprints straight away from the alerted squad', () => {
    const w = setupReal(squad4(-10, 10), at(-10, 0, 14));
    w.run(0.2);
    for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
    w.run(1.5);
    const sq = squadFor(w.sim.physics, 10);
    const t0 = w.sim.time;
    const gaps: string[] = [];
    let maxTok = 0;
    let searchAt = -1;
    w.run(12, scriptedInput(['forward', 'sprint'], [], [], 0), () => {
      const t = w.sim.time - t0;
      maxTok = Math.max(maxTok, sq.melee.size + sq.throwers.size);
      if (Math.abs(t % 2) < 1 / 60) gaps.push(`${t.toFixed(0)}s:${Math.min(...w.ninjas.filter((n) => n.alive()).map((n) => distXZ(n.pos, w.player.pos))).toFixed(1)}m`);
      if (searchAt < 0 && w.ninjas.every((n) => n.awareness() !== 'alert')) searchAt = t;
    });
    console.log('[sprint] nearest-ninja gap', gaps.join(' '), '· all searching after', searchAt.toFixed(1), 's · ninja throws', w.events('throw', (p) => p.ownerId !== w.player.id).length, '· hits taken', w.events('playerDamaged').length, '· max tokens', maxTok, '· player speed', Math.hypot(w.player.vel.x, w.player.vel.z).toFixed(1));
    expect(true).toBe(true);
  });

  it('noise radii vs vision: hearing distances on the test range', () => {
    console.log('[noise] hearing radius (m): walk 3 · run 7 · sprint 10 · land 8 (falls > ~2 m) · slide / wall-run / dodge 7 · attack 7 — vision', NINJA.visionRange, 'm (24 alert)');
    expect(true).toBe(true);
  });
});
