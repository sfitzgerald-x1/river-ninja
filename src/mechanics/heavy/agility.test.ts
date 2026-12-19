// HEAVY AGILITY — STEP 1 MEASUREMENTS of today's heavy (MEASURE=1; no assertions): re-facing by state, closing speed,
// what a player standing at 3–5.5 m in his front meets, rolls past and walks round an idle heavy.
import { describe, expect, it } from 'vitest';
import type { Action, InputState } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { distXZ, forwardFromYaw, Rng, yawOf } from '../../core/math';
import type { Player } from '../player';
import { aimed } from './bots';
import { HEAVY, MOVE } from '../shared/tuning';
import type { HeavyActor } from './heavy';
import { alertOn, at, flatLevel, setupReal, spawn } from './testkit';

const ENV: Record<string, string | undefined> = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const DT = FIXED_DT;
const e = (h: HeavyActor) => h as unknown as Any;
const angOff = (h: HeavyActor, q: { x: number; z: number }) => {
  const want = Math.atan2(q.x - h.pos.x, q.z - h.pos.z);
  return Math.abs(Math.atan2(Math.sin(want - h.yaw), Math.cos(want - h.yaw)));
};
const heal = (p: Player) => (p as unknown as { health: { hp: number; max: number } }).health.hp = (p as unknown as { health: { max: number } }).health.max;
const fresh = (playerAt: { x: number; y: number; z: number }) => {
  const w = setupReal([spawn(301, at(0, 0, 0), 0)], playerAt, flatLevel(), yawOf({ x: -playerAt.x, y: 0, z: -playerAt.z }));
  w.step();
  const h = w.heavies[0] as HeavyActor;
  alertOn(w, h as never);
  e(h).flourish = 0;
  return { w, h, p: w.player as unknown as Player };
};

import { HEAVY_V2 } from './heavy';
if (ENV.PIVOTCD) (HEAVY_V2.pivot as unknown as { cooldown: number }).cooldown = Number(ENV.PIVOTCD);
if (ENV.TURN) (HEAVY_V2 as unknown as { turnRate: number }).turnRate = Number(ENV.TURN);
if (ENV.PIVOTTURN) (HEAVY_V2.pivot as unknown as { turnRate: number }).turnRate = Number(ENV.PIVOTTURN);
if (ENV.PIVOTOFF) (HEAVY_V2.pivot as unknown as { offDeg: number }).offDeg = Number(ENV.PIVOTOFF);
describe.skipIf(!ENV.MEASURE)('HEAVY AGILITY — step 1 (today)', () => {
  it('re-facing a player 90° / 180° off his front, by state (time until the player is inside ± 55° / ± 10°)', () => {
    const rows: string[] = [];
    for (const state of ['idle', 'walking', 'tell (sweep)', 'tell (cleave)', 'recovery (sweep)'])
      for (const off of [90, 180]) {
        const r = state === 'walking' ? 8 : 3;
        const a = (off * Math.PI) / 180;
        const P = { x: Math.sin(a) * r, y: 0, z: Math.cos(a) * r };
        const { w, h, p } = fresh(at(0, 0, 3)); // start: player straight ahead
        e(h).cooldown = state.startsWith('tell') || state.startsWith('recovery') ? 0 : 99; // idle / walking: no attack in the window
        if (state.startsWith('tell')) h.debugStartAttack(state.includes('cleave') ? 'cleave' : 'sweep', w.ctx());
        if (state.startsWith('recovery')) {
          h.debugStartAttack('sweep', w.ctx());
          for (let i = 0; i < 200 && h.debug().action !== 'recover'; i++) w.step();
          e(h).cooldown = 99;
        }
        p.pos.x = P.x;
        p.pos.z = P.z;
        let in55 = -1;
        let in10 = -1;
        for (let i = 0; i < 600 && in10 < 0; i++) {
          w.step(aimed(p, h, []));
          heal(p);
          const t = (i + 1) * DT;
          const d = angOff(h, p.pos);
          if (in55 < 0 && d <= (55 * Math.PI) / 180) in55 = t;
          if (in10 < 0 && d <= (10 * Math.PI) / 180) in10 = t;
        }
        rows.push(`${state.padEnd(17)} ${off}°: inside ±55° after ${in55 < 0 ? '>10' : in55.toFixed(2)} s, ±10° after ${in10 < 0 ? '>10' : in10.toFixed(2)} s`);
      }
    console.log('AGIL re-face\n  ' + rows.join('\n  '));
  });

  it('walk speed and closing from 6 m and 10 m (player standing still in his front)', () => {
    const rows: string[] = [];
    for (const d0 of [6, 10]) {
      const { w, h, p } = fresh(at(0, 0, d0));
      let first = -1;
      let firstKind = '';
      let vmax = 0;
      w.sim.events.on('enemyTelegraph', (ev) => {
        if (first < 0 && ev.enemyId === h.id) {
          first = w.sim.time;
          firstKind = ev.kind;
        }
      });
      const t0 = w.sim.time;
      for (let i = 0; i < 600 && first < 0; i++) {
        w.step(aimed(p, h, []));
        heal(p);
        vmax = Math.max(vmax, Math.hypot(h.view().vel.x, h.view().vel.z));
      }
      rows.push(`from ${d0} m: first attack '${firstKind}' after ${first < 0 ? '>10' : (first - t0).toFixed(2)} s at ${distXZ(h.pos, p.pos).toFixed(2)} m; peak walk speed ${vmax.toFixed(2)} m/s`);
    }
    console.log('AGIL closing\n  ' + rows.join('\n  '));
  });

  it('a player STANDING at 3–5.5 m in his front for 30 s: never dodging, and sidestepping each tell', () => {
    const rows: string[] = [];
    for (const dodge of [false, true, 'still'] as const)
      for (const d of [2.8, 3.0, 3.2, 3.4, 3.6, 4.0, 4.5, 5.0, 5.5]) {
        const { w, h, p } = fresh(at(0, 0, d));
        const tells: { t: number; kind: string }[] = [];
        let pips = 0;
        let side = 0;
        w.sim.events.on('enemyTelegraph', (ev) => {
          if (ev.enemyId === h.id) tells.push({ t: w.sim.time, kind: ev.kind });
        });
        w.sim.events.on('playerDamaged', (ev) => void (pips += ev.amount));
        const t0 = w.sim.time;
        let still = 0;
        let n = 0;
        for (let i = 0; i < Math.round(30 / DT); i++) {
          const last = tells[tells.length - 1];
          let keys: Action[] = [];
          if (dodge === 'still') {
            // a player who simply STANDS where he is (never moves, never dodges)
            w.step(aimed(p, h, []));
            heal(p);
            n++;
            if (Math.hypot(h.view().vel.x, h.view().vel.z) < 0.05 && h.debug().action === 'none') still++;
            continue;
          }
          // sidestep at the tell (0.25 s reaction), then walk back to the same spot in his front
          if (dodge && last && w.sim.time - last.t >= 0.25 && w.sim.time - last.t < 0.85) {
            side = side || 1;
            keys = [side > 0 ? 'right' : 'left'];
          } else {
            if (dodge && side) side = -side; // alternate sides
            const want = { x: h.pos.x + forwardFromYaw(h.yaw).x * d, z: h.pos.z + forwardFromYaw(h.yaw).z * d };
            const dd = Math.hypot(want.x - p.pos.x, want.z - p.pos.z);
            if (dd > 0.4) {
              const toYaw = Math.atan2(want.x - p.pos.x, want.z - p.pos.z);
              const cam = Math.atan2(h.pos.x - p.pos.x, h.pos.z - p.pos.z);
              const rel = toYaw - cam;
              const f = Math.cos(rel);
              const r = Math.sin(rel);
              if (f > 0.4) keys.push('forward');
              else if (f < -0.4) keys.push('back');
              if (r > 0.4) keys.push('right');
              else if (r < -0.4) keys.push('left');
            }
          }
          w.step(aimed(p, h, keys));
          heal(p);
          n++;
          if (Math.hypot(h.view().vel.x, h.view().vel.z) < 0.05 && h.debug().action === 'none') still++;
        }
        const per: Record<string, number> = {};
        for (const t of tells) per[t.kind] = (per[t.kind] ?? 0) + 1;
        rows.push(`${dodge === 'still' ? 'still   ' : dodge ? 'sidestep' : 'keep d  '} at ${d.toFixed(1)} m: first attack after ${tells.length ? (tells[0].t - t0).toFixed(2) : '>30'} s · attacks a min ${(tells.length * 2).toFixed(0)} ${JSON.stringify(per)} · pips taken ${pips} · he stood idle ${((still / n) * 100).toFixed(0)} %`);
      }
    console.log('AGIL mid-range\n  ' + rows.join('\n  '));
  });

  it('BACKING STRAIGHT AWAY from the tell\'s first tick (walk / run / sprint): does each attack hit, and at what distance?', () => {
    const rows: string[] = [];
    for (const [atk, d0] of [['sweep', 2.5], ['cleave', 2.5], ['thrust', 4.5]] as const)
      for (const pace of ['walk', 'run', 'sprint'] as const) {
        const { w, h, p } = fresh(at(0, 0, d0));
        e(h).cooldown = 99;
        let hitAt = -1;
        w.sim.events.on('playerDamaged', () => {
          if (hitAt < 0) hitAt = distXZ(p.pos, h.pos);
        });
        expect(h.debugStartAttack(atk, w.ctx())).toBe(true);
        let maxD = 0;
        for (let i = 0; i < Math.round(2.5 / DT); i++) {
          const input = aimed(p, h, pace === 'sprint' ? ['back', 'sprint'] : ['back']);
          if (pace === 'walk') input.move = { x: 0, y: -0.45 };
          w.step(input);
          heal(p);
          if (h.debug().action !== 'recover' && h.debug().action !== 'none') maxD = distXZ(p.pos, h.pos);
        }
        rows.push(`${atk.padEnd(6)} from ${d0} m, backing at ${pace.padEnd(6)}: ${hitAt < 0 ? `MISSED (he ends ${maxD.toFixed(2)} m away when the swing is over)` : `HIT at ${hitAt.toFixed(2)} m`}`);
      }
    console.log('AGIL back-away\n  ' + rows.join('\n  '));
  });

  it('ROLL THROUGH THE SWEEP from both sides (average bot: 0.25 ± 0.04 s to notice, 20 % of tells missed; the roll timed to the i-frames)', () => {
    const rng = new Rng(0x7011);
    const LEAD = Math.ceil(MOVE.dodgeIFrameStart / DT) + 1;
    const rows: string[] = [];
    for (const side of [-1, 1] as const) {
      let hits = 0;
      for (let k = 0; k < 40; k++) {
        const { w, h, p } = fresh(at(0, 0, rng.range(1.7, 2.3)));
        e(h).cooldown = 99;
        const miss = rng.next() < 0.2;
        const react = 0.25 + rng.range(-0.04, 0.04);
        let pips = 0;
        w.sim.events.on('playerDamaged', (ev) => void (pips += ev.amount));
        expect(h.debugStartAttack('sweep', w.ctx())).toBe(true);
        const t0 = w.sim.time;
        let rolled = false;
        for (let i = 0; i < 120 && h.debug().action !== 'recover'; i++) {
          const left = HEAVY.sweep.telegraph - (w.sim.time - t0);
          let input = aimed(p, h, []);
          if (!miss && !rolled && w.sim.time - t0 >= react && left <= LEAD * DT) {
            rolled = true;
            input = aimed(p, h, ['forward', side > 0 ? 'right' : 'left'], ['dodge']);
          } else if (rolled && p.motor.mode === 'dodge') input = aimed(p, h, ['forward', side > 0 ? 'right' : 'left']);
          w.step(input);
        }
        if (pips > 0) hits++;
      }
      rows.push(`rolling toward ${side > 0 ? '+X (WITH the blade: it travels −81° → +80°)' : '−X (AGAINST it: into where it starts)'}: hit in ${hits} of 40`);
    }
    console.log('AGIL roll-through\n  ' + rows.join('\n  '));
  });

  it('THE THRUST\'s sidestep margin: a sidestep at the tell (0.25 s), the closest the capsule comes to his body', () => {
    const rows: string[] = [];
    for (const d0 of [3.6, 4.5, 5.5]) {
      const { w, h, p } = fresh(at(0, 0, d0));
      e(h).cooldown = 99;
      expect(h.debugStartAttack('thrust', w.ctx())).toBe(true);
      const t0 = w.sim.time;
      let margin = Infinity;
      let pips = 0;
      w.sim.events.on('playerDamaged', (ev) => void (pips += ev.amount));
      for (let i = 0; i < 120 && h.debug().action !== 'recover'; i++) {
        const t = w.sim.time - t0;
        w.step(aimed(p, h, t >= 0.25 && t < 0.85 ? ['right'] : []));
        if (h.debug().action === 'active') {
          const l = h.lineFor('thrust');
          const ax = l.a.x;
          const az = l.a.z;
          const bx = l.b.x - ax;
          const bz = l.b.z - az;
          const L2 = bx * bx + bz * bz || 1;
          const s = Math.max(0, Math.min(1, ((p.pos.x - ax) * bx + (p.pos.z - az) * bz) / L2));
          const dd = Math.hypot(p.pos.x - (ax + bx * s), p.pos.z - (az + bz * s));
          margin = Math.min(margin, dd - l.radius - 0.35);
        }
      }
      rows.push(`from ${d0} m: closest the blade's capsule came to his body ${margin.toFixed(2)} m (${pips ? 'HIT' : 'cleared'})`);
    }
    console.log('AGIL thrust-sidestep\n  ' + rows.join('\n  '));
  });

  it('ROLL PAST from his front while he is not attacking, and WALK ROUND him: a flank / back hit before he re-faces? (40 tries each)', () => {
    const rng = new Rng(0x5eed);
    const rows: string[] = [];
    for (const how of ['roll past', 'walk round', 'run round', 'sprint round'] as const) {
      let ok = 0;
      const times: number[] = [];
      for (let k = 0; k < 40; k++) {
        const d0 = rng.range(2.4, 3.4);
        const side = rng.next() < 0.5 ? 1 : -1;
        const passOff = rng.range(1.0, 1.3);
        const { w, h, p } = fresh(at(0, 0, d0));
        e(h).cooldown = 99; // he is not attacking (the measurement is his re-facing)
        let landed = -1;
        let deflected = false;
        w.sim.events.on('hit', (ev) => {
          if (landed < 0 && ev.attackerId === p.id && ev.targetId === h.id) landed = w.sim.time;
        });
        w.sim.events.on('deflect', (ev) => {
          if (ev.attackerId === p.id && ev.targetId === h.id) deflected = true;
        });
        const t0 = w.sim.time;
        let n = 0;
        for (let i = 0; i < Math.round(4 / DT) && landed < 0 && !deflected; i++) {
          n++;
          let input: InputState;
          const behind = angOff(h, p.pos) > (56 * Math.PI) / 180; // just outside his ± 55° front
          const close = distXZ(p.pos, h.pos) < 1.9;
          // analog stick toward a world point, relative to a camera that faces him
          const stickTo = (q: { x: number; z: number }, mag: number, down: Action[] = [], pressed: Action[] = []): InputState => {
            const i = aimed(p, h, down, pressed);
            const cam = Math.atan2(h.pos.x - p.pos.x, h.pos.z - p.pos.z);
            const rel = Math.atan2(q.x - p.pos.x, q.z - p.pos.z) - cam;
            i.move = { x: Math.sin(rel) * mag, y: Math.cos(rel) * mag };
            return i;
          };
          // his back, on the side the player went: 1.3 m behind him
          const back = () => {
            const f = forwardFromYaw(h.yaw);
            return { x: h.pos.x - f.x * 1.3 + -f.z * side * 0.4, z: h.pos.z - f.z * 1.3 + f.x * side * 0.4 };
          };
          if (how === 'roll past') {
            // ONE roll aimed to pass close beside him (1.0–1.3 m off his centre line, ending behind him), then to his
            // back and swing the moment he is off his front
            const f0 = { x: 0, z: 1 }; // he starts facing +Z (the player)
            const pass = { x: side * passOff, z: -1.6 };
            void f0;
            if (n === 1) input = stickTo(pass, 1, [], ['dodge']);
            // the swing pressed in the roll's last frames (buffered) the moment he is off his front: a roll → slash
            else if (p.motor.mode === 'dodge') input = stickTo(pass, 1, [], close && angOff(h, p.pos) > (50 * Math.PI) / 180 && n % 4 === 0 ? ['attack'] : []);
            else if (behind && close) input = n % 9 === 0 ? aimed(p, h, [], ['attack']) : aimed(p, h, []);
            else input = stickTo(back(), 1);
          } else {
            // circle him at ≈ 1.6 m, facing him; swing the moment he is off his front
            const r = distXZ(p.pos, h.pos);
            const mag = how === 'walk round' ? 0.45 : 1;
            const i = aimed(p, h, [], behind && r < 1.9 && n % 9 === 0 ? ['attack'] : []);
            const radial = r > 1.8 ? 0.35 : r < 1.4 ? -0.35 : 0;
            i.move = { x: side * mag, y: radial * mag };
            if (how === 'sprint round') i.down.sprint = true;
            input = i;
          }
          w.step(input);
          heal(p);
          if (ENV.RDBG && k === 0 && how === (ENV.RDBG === '1' ? 'roll past' : ENV.RDBG) && n % 3 === 0) console.log(`RD t ${(w.sim.time - t0).toFixed(2)} P(${p.pos.x.toFixed(2)},${p.pos.z.toFixed(2)}) ${p.motor.mode} d ${distXZ(p.pos, h.pos).toFixed(2)} off ${(angOff(h, p.pos) * 57.3).toFixed(0)} hyaw ${(h.yaw * 57.3).toFixed(0)} fw ${(h.view() as { footwork?: string }).footwork ?? '-'} cd ${(h as unknown as { pivotCd: number }).pivotCd.toFixed(2)} rb ${(h as unknown as { readBroken(c: unknown): boolean }).readBroken(w.ctx())} move ${input.move.x.toFixed(2)},${input.move.y.toFixed(2)}`);
        }
        if (landed >= 0 && !deflected) {
          ok++;
          times.push(landed - t0);
        }
      }
      times.sort((a, b) => a - b);
      rows.push(`${how.padEnd(10)}: a flank / back hit landed (none deflected first) in ${ok} of 40 · median time to it ${times.length ? times[times.length >> 1].toFixed(2) : '–'} s`);
    }
    console.log('AGIL around\n  ' + rows.join('\n  '));
    expect(true).toBe(true);
  }, 600000);
});

describe('agility measurements smoke', () => {
  it('a fresh alerted heavy faces the player in front', () => {
    const { h, p } = fresh(at(0, 0, 3));
    expect(angOff(h, p.pos)).toBeLessThan(0.2);
    expect(scriptedInput([]).move).toEqual({ x: 0, y: 0 });
  });
});
