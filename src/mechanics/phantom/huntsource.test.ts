// THE GLADE's TRUCE RIDES ON THE THING THROWN (the Mechanics Lead's ruling on the boss reviewer's re-check of b8e43637),
// END TO END: the real player releases a REAL projectile through his own input (a throw; Ink Fire, `ability2`) with his
// centre inside the glade, then walks out before it lands. The combat coder's stamp (rn/combat-hit-source 79dc8979) puts
// the projectile's id on every hit it makes (`sourceId`: its direct hit and its burst / splash); the controller recorded
// that id at the release; the hunter refuses the hit — no damage, no wake. No prediction anywhere. The control: the same
// release made OUTSIDE the glade hurts and wakes as ever. (The reviewer's harness: its release on step 12, his aim flat.)
import { describe, expect, it } from 'vitest';
import { scriptedInput } from '../../core/input';
import { box3 } from '../../core/math';
import { at, GLADE, huntField, huntWorldReal } from './huntkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const BACKSTOP = 120_000;
const EDGE = GLADE.pos.z + GLADE.radius;

function play(initial: number, post: number, opts: { kind?: 'throw' | 'fire'; leave?: boolean; enter?: boolean; slowExit?: boolean; exitPad?: number; x?: number; burst?: boolean; activation?: boolean } = {}) {
  const f = huntField({ spacing: 0, nest: false, pair: false, lone: [at(opts.x ?? 0, 0, post)] });
  // (the wall splash: a rock just behind the post's line, the bolt bursting on it beside the hunter)
  if (opts.burst) (f.level.solids as B[]).push({ id: 99, material: 'rock', box: box3(-0.24, 0, post - 0.2, 0.24, 2, post + 0.2) });
  const w = huntWorldReal(f.level, at(0, 0, initial), 0, { activation: opts.activation ?? true }) as B;
  const p = w.player as B, h = w.hunters[0] as B;
  p.health.hp = p.health.max = 120;
  if (opts.kind === 'fire') p.combat.grantAbility('fire');
  const hp0 = h.hp();
  let releases = 0, releasedInGlade = false, srcIds: number[] = [];
  const keep = h.receiveHit.bind(h);
  h.receiveHit = (e: B, c: B) => {
    if (typeof e.sourceId === 'number') srcIds.push(e.sourceId);
    return keep(e, c);
  };
  w.sim.events.on('throw', (e: B) => {
    if (e.ownerId !== p.id) return;
    releases++;
    releasedInGlade = Math.hypot(p.pos.x - GLADE.pos.x, p.pos.z - GLADE.pos.z) <= GLADE.radius;
  });
  const aim = (actions: B[] = [], down: B[] = []) => {
    const i = scriptedInput(down, actions, [], 0);
    i.cameraPos = at(p.pos.x, p.pos.y + 1.02, p.pos.z);
    i.aimDir = at(0, 0, 1);
    return i;
  };
  for (let k = 0; k < 145; k++) {
    if (k === 12) w.step(aim([opts.kind === 'fire' ? 'ability2' : 'throw']));
    else if (releases && opts.leave && p.pos.z < EDGE + (opts.exitPad ?? 0.6)) w.step(aim([], opts.slowExit ? ['forward', 'sneak'] : ['forward']));
    // (the reviewer's re-check: released OUTSIDE, then he crouch-walks back into the glade before it lands)
    else if (releases && opts.enter && p.pos.z > EDGE - 0.24) {
      const i = scriptedInput(['forward', 'sneak'], [], [], Math.PI);
      w.step(i);
    }
    else w.step(aim());
  }
  srcIds = [...new Set(srcIds)];
  return { releases, releasedInGlade, hp0, hp: h.hp(), ambush: w.ev('ambush').length, role: h.huntRole(), out: p.pos.z > EDGE, srcIds, held: (w.ctl() as B)?.gladeSourceCount?.() ?? -1, w };
}

describe('THE TRUCE RIDES ON THE SOURCE, END TO END: a real projectile released inside the glade neither hurts nor wakes, wherever he is when it lands', () => {
  const cases: [string, number, number, Parameters<typeof play>[2], boolean][] = [
    ['the reviewer\'s throw (post at z 82.475, released 0.18 m inside)', EDGE - 0.18, 82.475, { leave: true }, true],
    ['Ink Fire, direct (post at z 75)', EDGE - 0.18, 75, { kind: 'fire', leave: true, slowExit: true, exitPad: 0.2 }, true],
    ['Ink Fire, wall splash (a rock beside the post, the hunter 1.5 m off the line)', EDGE - 0.18, 75, { kind: 'fire', leave: true, slowExit: true, exitPad: 0.2, x: 1.5, burst: true }, true],
    ['the control: the throw released OUTSIDE the glade', EDGE + 0.5, 82.475, {}, false],
    ['the control: Ink Fire released OUTSIDE the glade', EDGE + 0.5, 75, { kind: 'fire' }, false],
  ];
  for (const [name, z0, post, opts, refused] of cases)
    it(`${name}: ${refused ? 'refused, no wake' : 'hurts and wakes'}`, () => {
      const r = play(z0, post, opts);
      console.log(`[source e2e] ${name}: releases ${r.releases} (in the glade ${r.releasedInGlade}), he ${r.out ? 'outside' : 'inside'} at the end; hp ${r.hp0} → ${r.hp}; ambush ${r.ambush}; role ${r.role}; sourceIds on its hits ${r.srcIds.join(',') || '-'}`);
      expect(r.releases).toBeGreaterThan(0);
      expect(r.releasedInGlade).toBe(refused);
      expect(r.srcIds.length).toBeGreaterThan(0); // (it REACHED the hunter, and named its projectile: the refusal is real)
      if (refused) {
        expect(r.out).toBe(true);
        expect(r.hp).toBe(r.hp0);
        expect(r.ambush).toBe(0);
        expect(r.role).toBe('asleep');
      } else {
        expect(r.hp).toBeLessThan(r.hp0);
        expect(r.ambush).toBeGreaterThan(0);
      }
    }, BACKSTOP);
});

describe('THE TRUCE IS THE PROJECTILE\'s ALONE (the reviewer\'s re-check of fb197e4d)', () => {
  for (const activation of [true, false])
    it(`a throw released OUTSIDE the glade (0.22 m out), he then crouch-walks INSIDE before it lands: it hurts and wakes (activation ${activation ? 'on' : 'off'})`, () => {
      const r = play(EDGE + 0.22, 82.475, { enter: true, activation });
      console.log(`[source rim] released outside, he inside at the hit: releases ${r.releases} (in the glade ${r.releasedInGlade}); hp ${r.hp0} → ${r.hp}; ambush ${r.ambush}; he ${r.out ? 'outside' : 'INSIDE'} at the end`);
      expect(r.releasedInGlade).toBe(false);
      expect(r.out).toBe(false);
      expect(r.hp).toBeLessThan(r.hp0);
      expect(r.ambush).toBeGreaterThan(0);
    }, BACKSTOP);
  it('the inside-release ids are pruned: none held once nothing is in flight', () => {
    const r = play(EDGE - 0.18, 82.475, { leave: true });
    const w = r.w as B;
    const heldNow = w.ctl().gladeSourceCount();
    for (let k = 0; k < 4 * 60; k++) w.step(scriptedInput());
    const live = w.sim.projectiles.length, held = w.ctl().gladeSourceCount();
    console.log(`[source prune] held after the hit ${heldNow}; 4 s later: projectiles in flight ${live}, ids held ${held}`);
    expect(live).toBe(0);
    expect(held).toBe(0);
  }, BACKSTOP);
});
