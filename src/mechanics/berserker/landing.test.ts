// THE BERSERKER's scripted landings (#470 gate B, the shape of player/capArrive.test.ts): the chop leap and the spring-back
// hop, with a slide-off top put under the landing after he took off, and each with its unflagged twin; and something solid
// shutting in his way in flight.
import { describe, expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { onCap } from '../shared/kinematics';
import { BERSERKER as B } from './index';
import { alert, at, setup, solid, spawn, type World } from './testkit';

const R = B.radius;
const H = B.height;
let nid = 7600;
/** A 0.08 m chip whose top is 0.5 mm over `p`, just off its middle. */
const chip = (p: Vec3, flagged: boolean): Solid => ({ id: nid++, box: box3(p.x + 0.16, p.y - 0.01, p.z + 0.11, p.x + 0.24, p.y + 0.0005, p.z + 0.19), material: 'stone', ...(flagged ? { slideTop: true } : {}) }) as Solid;
type Priv = { leapTo: Vec3 | null; spring(ctx: unknown, at: Vec3): boolean };
const priv = (b: unknown) => b as Priv;

/** He is one step into the leap or the hop; `hold` keeps the player where asked, unkillable. */
function airborne(kind: 'chop' | 'hop') {
  const w = setup([spawn(701, at(0, 0, kind === 'chop' ? 6 : 1.5))], at(0, 0, 0));
  const b = w.berserkers()[0];
  const hold = (w0: World, p: Vec3) => {
    w0.player.health.hp = w0.player.health.max;
    Object.assign(w0.player.pos, p);
    Object.assign(w0.player.vel, at(0, 0, 0));
  };
  w.step();
  alert(w, b);
  if (kind === 'chop') {
    expect(b.debugStart(w.ctx(), 'chop')).toBe(true);
    for (let i = 0; i < 120 && b.debug().action !== 'leap'; i++) {
      hold(w, at(0, 0, 0));
      w.step();
    }
  } else expect(priv(b).spring(w.ctx(), { ...w.player.pos })).toBe(true);
  hold(w, at(0, 0, 0));
  w.step();
  expect(b.debug().action).toBe(kind === 'chop' ? 'leap' : 'hop');
  const to = { ...priv(b).leapTo! };
  const n = w.log.length;
  const since = (type: string) => w.log.slice(n).filter((e) => e.type === type);
  return { w, b, to, hold, since };
}

describe('the chop leap and the hop onto a slide-off top', () => {
  for (const flagged of [true, false]) {
    it(`the chop${flagged ? ': no `land`, no strike, its warning called off once, then his recovery; never at rest on the top' : ' (twin): lands and strikes'}`, () => {
      const { w, b, to, hold, since } = airborne('chop');
      const tellId = w.events('groundTell').at(-1)!.p.tellId;
      w.sim.physics.addSolid(chip(to, flagged));
      const actions: string[] = [];
      for (let i = 0; i < 150; i++) {
        hold(w, at(to.x + B.chop.radius, 0, to.z)); // (inside the ring)
        w.step();
        actions.push(b.debug().action);
        if (actions.includes('recover') && b.debug().action !== 'recover') break; // (his next choice is his own)
      }
      const tells = (type: string) => since(type).filter((e) => e.p.tellId === tellId).length;
      const hits = since('hit').filter((e) => e.p.targetId === w.player.id).length;
      expect(actions.find((a) => a !== 'leap')).toBe('recover');
      if (flagged) {
        expect(since('land')).toEqual([]);
        expect(hits).toBe(0);
        expect([tells('groundTellCancel'), tells('groundTellLit'), tells('groundTellEnd')]).toEqual([1, 0, 0]);
        expect(onCap(w.sim.physics, b.pos, R, H)).toBe(false);
      } else {
        expect(since('land').length).toBe(1);
        expect(hits).toBe(1);
        expect([tells('groundTellCancel'), tells('groundTellLit'), tells('groundTellEnd')]).toEqual([0, 1, 1]);
      }
    });

    it(`the spring-back hop${flagged ? ': no `land`, no warning, never at rest on the top' : ' (twin): lands'}`, () => {
      const { w, b, to, hold, since } = airborne('hop');
      w.sim.physics.addSolid(chip(to, flagged));
      for (let i = 0; i < 40 && since('land').length === 0; i++) {
        hold(w, at(0, 0, 0));
        w.step();
        expect(b.debug().action === 'hop' ? since('groundTell') : []).toEqual([]);
      }
      if (flagged) {
        expect(since('land')).toEqual([]);
        for (let i = 0; i < 60; i++) {
          hold(w, at(0, 0, 0));
          w.step();
        }
        expect(onCap(w.sim.physics, b.pos, R, H)).toBe(false);
      } else {
        expect(since('land').length).toBe(1);
        // his landing is its own pose at his full height, not the getting up from a seat (which puts the cleavers away)
        expect(b.view().anim).toBe('land');
        expect(b.view().height).toBe(H);
        expect(distXZ(since('land')[0].p.pos as Vec3, to)).toBeLessThan(0.01);
      }
    });
  }
});

it('something solid shut in his way after he took off: he is never inside it, drops short, and the chop is called off', () => {
  for (const kind of ['chop', 'hop'] as const) {
    const { w, b, to, hold, since } = airborne(kind);
    const from = { ...b.pos };
    const z = (from.z + to.z) / 2;
    w.sim.physics.addSolid(solid(-6, 0, z - 0.2, 6, 6, z + 0.2)); // (the test world throws if he is ever inside a solid)
    for (let i = 0; i < 60; i++) {
      hold(w, kind === 'chop' ? at(to.x, 0, to.z) : at(0, 0, 0));
      w.step();
    }
    expect(Math.sign(b.pos.z - z), kind).toBe(Math.sign(from.z - z));
    expect(b.pos.y).toBeLessThan(0.05);
    expect(since('hit').filter((e) => e.p.targetId === w.player.id)).toEqual([]);
    if (kind === 'chop') expect([since('groundTellCancel').length, since('groundTellLit').length]).toEqual([1, 0]);
  }
});
