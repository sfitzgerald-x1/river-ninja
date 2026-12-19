// THE BLIND MASTER — the review's three blockers (f7da559), on any Phase duration (the main kit's 5 s or the 15 s one):
//  1. from the tick the player is phased EVERY read of the player's pose that decides anything goes through ONE accessor
//     (`seenPlayer`) and gets the snapshot frozen at the loss — committed casts, the shadow step, chain strides,
//     `guardBolts`; physical contact reads `bodyOf`. Pinned by source and by twins that Phase in opposite directions.
//  2. he refreshes visibility BEFORE his bolts land: a patch lighting on the tick the player reappears floods from the
//     real pose (the reviewer's earlier / simultaneous reveal pair, and the hidden control).
//  3. a ring's aims never survive a cancellation or the encounter: after a death and respawn his next ordinary cast fires
//     `fire.bolts`.
import { describe, expect, it } from 'vitest';
import type { InputState, Level } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { GateController } from '../../../core/gates';
import { emptyInput, scriptedInput } from '../../../core/input';
import { distXZ } from '../../../core/math';
import { Sim } from '../../../core/sim';
import { createCombatKit } from '../../combat';
import { createPlayer, type Player } from '../../player';
import { aimedAt } from '../../ronin/bots';
import { deliverHit, makeHit } from '../../shared/damage';
import { fireField } from '../../shared/fire';
import { fireLeavesPath } from '../../shared/firepath';
import { yawToward } from '../../shared/targeting';
import { SHOGUN_MASTER as M } from '../../shared/tuning';
import { createShogunMaster } from './index';
import type { ShogunMaster } from './master';
import { at, masterSpawn, templeHall } from './testkit';

type V = { x: number; y: number; z: number };
type Ctx = ReturnType<Sim['context']>;
type Priv = {
  huntAims: V[] | null;
  lastKnown: V | null;
  lost: boolean;
  stepDist: number;
  lastPlayerDamage: number;
  bolts: unknown[];
  wish: { x: number; z: number };
  wantYaw: number;
  seenReads: { live: number; frozen: number };
  launchBolt(c: Ctx, from: V, aim: V): void;
  cancelAttack(c: Ctx): void;
  guardBolts(c: Ctx): void;
};

function world(playerAt: V) {
  const level: Level = templeHall();
  const sim = new Sim(level);
  const gates = new GateController(sim);
  const kit = createCombatKit();
  const player = createPlayer({ spawn: playerAt, yaw: 0, combat: kit.combat, autoRespawn: false }) as Player;
  sim.add(player);
  (player as unknown as { combat: { grantAbility(id: string): void } }).combat.grantAbility('phase');
  const master = createShogunMaster(masterSpawn(), level, { shuriken: kit.shuriken }) as ShogunMaster;
  sim.add(master);
  const log: { type: string; t: number; p: Record<string, unknown> }[] = [];
  sim.events.onAny((type, p) => log.push({ type: type as string, t: sim.time, p: p as Record<string, unknown> }));
  const step = (i: InputState = emptyInput()) => {
    sim.step(i, FIXED_DT);
    gates.step();
  };
  const ctx = () => sim.context(emptyInput(), FIXED_DT);
  return { sim, gates, player, master, b: master as unknown as Priv, log, step, ctx };
}
type W = ReturnType<typeof world>;
const invisible = (w: W) => !!w.player.stealth().phased;
const still = (w: W): InputState => scriptedInput([], [], [], yawToward(w.player.pos, w.master.pos));
const walk = (yaw: number): InputState => scriptedInput(['forward'], [], [], yaw);
const phase = (w: W): InputState => aimedAt(w.player, w.master, [], ['ability3']);
const reveal = (w: W): InputState => aimedAt(w.player, w.master, [], ['attack']);
const r4 = (x: number) => +x.toFixed(4);
const xyz = (v: V | null | undefined) => (v ? [r4(v.x), r4(v.y), r4(v.z)] : null);
function goInvisible(w: W): void {
  w.master.notice(w.ctx(), { ...w.player.pos }, 'boss');
  for (let k = 0; k < 6; k++) w.step(still(w));
  w.step(phase(w));
  for (let k = 0; k < 3 && !invisible(w); k++) w.step(still(w));
  expect(invisible(w)).toBe(true);
}
const mine = (w: W, from: number) =>
  w.log
    .slice(from)
    .filter((e) => ['enemyTelegraph', 'teleport', 'teleportCancelled', 'throw', 'swipe', 'fireZone'].includes(e.type) && (e.p.enemyId ?? e.p.actorId ?? e.p.ownerId) === w.master.id)
    .map((e) => [e.type, JSON.stringify(e.p, (_k, v) => (typeof v === 'number' ? r4(v) : v))]);
/** One frame of his decisions: state, body, aim, wish, what he knows, his ring. */
const frame = (w: W) => {
  const d = w.master.debug();
  return JSON.stringify([d.state, r4(d.stateT), d.lostPlayer, xyz(w.master.pos), r4(w.master.view().yaw), r4(w.b.wantYaw), r4(w.b.wish.x), r4(w.b.wish.z), xyz(w.b.lastKnown), w.b.huntAims?.map(xyz) ?? null]);
};

describe('the blind master: the review of f7da559', () => {
  it('ONE accessor: outside `seenPlayer` / `bodyOf` / `refreshLost` / `perceive` / `target`, master.ts reads the player only for identity and liveness', () => {
    const src = Object.values(import.meta.glob('./master.ts', { query: '?raw', import: 'default', eager: true }))[0] as string;
    const allowed = new Set(['seenPlayer', 'bodyOf', 'refreshLost', 'perceive', 'target']);
    const ref = /\b(?:ctx|lastCtx|c)\??\.player\b/;
    const bad: string[] = [];
    let fn = '';
    src.split('\n').forEach((l, i) => {
      const m = /^ {2}(?:(?:private|static|readonly|protected|public) )*([A-Za-z_]\w*)\s*\(/.exec(l);
      if (m && /\{\s*$/.test(l)) fn = m[1];
      if (!ref.test(l) || /^\s*(\/\/|\*|\/\*)/.test(l) || allowed.has(fn)) return;
      const rest = l
        .replace(/\b(?:ctx|lastCtx|c)\??\.player(?:\?\.|\.)(?:id\b|alive\(\))/g, '')
        .replace(/(?:===|!==) ?(?:ctx|c)\.player\b|!!?(?:ctx|c)\.player\b|\b(?:ctx|c)\.player &&/g, '');
      if (ref.test(rest)) bad.push(`${i + 1} [${fn}] ${l.trim()}`);
    });
    expect(bad).toEqual([]);
  });

  for (const mode of ['natural', 'fire', 'chain', 'step'] as const)
    it(`twins that Phase in OPPOSITE directions get the same master while hidden (${mode}${mode === 'natural' ? '' : ' committed before the Phase'})`, () => {
      const cell = (dir: number) => {
        const w = world(at(0.2, 0, -4.6));
        w.master.notice(w.ctx(), { ...w.player.pos }, 'boss');
        for (let i = 0; i < 5; i++) w.step(still(w));
        if (mode !== 'natural') expect(w.master.debugStartAttack(mode, w.ctx())).toBe(true);
        w.step(phase(w));
        expect(invisible(w)).toBe(true);
        const hp0 = w.player.hp();
        const rows: string[] = [];
        for (let i = 0; i < 280 && invisible(w) && w.player.hp() === hp0; i++) {
          const j = w.log.length;
          w.step(i < 120 ? walk((dir * Math.PI) / 2) : emptyInput());
          if (!invisible(w) || w.player.hp() !== hp0) break; // (a hit or the reveal: physical contact may differ from here)
          rows.push(frame(w) + JSON.stringify(mine(w, j)));
        }
        return { rows, frozen: w.b.seenReads.frozen, apart: distXZ(w.player.pos, at(0.2, 0, -4.6)) };
      };
      const a = cell(-1);
      const b = cell(1);
      const n = Math.min(a.rows.length, b.rows.length);
      const first = a.rows.slice(0, n).findIndex((r, i) => r !== b.rows[i]);
      console.log(`[blind] ${mode}: ${n} hidden frames compared, first difference ${first}, frozen reads ${a.frozen}/${b.frozen}, each twin ${a.apart.toFixed(1)} m from the start`);
      expect(n).toBeGreaterThan(30);
      expect(first).toBe(-1);
      expect(a.frozen).toBeGreaterThan(0);
    }, 120_000);

  it('a chain already planted takes the SAME stride toward an invisible runner, whichever way he runs (close start)', () => {
    const strides: number[] = [];
    for (const away of [false, true]) {
      const w = world(at(0, 0, 2.6));
      w.master.notice(w.ctx(), { ...w.player.pos }, 'boss');
      for (let i = 0; i < 5; i++) w.step(still(w));
      expect(w.master.debugStartAttack('chain', w.ctx())).toBe(true);
      w.step(phase(w));
      expect(invisible(w)).toBe(true);
      const mark = w.log.length;
      let hiddenBefore = false;
      for (let i = 0; i < 90 && !w.log.slice(mark).some((e) => e.type === 'swipe' && e.p.ownerId === w.master.id); i++) {
        hiddenBefore = invisible(w);
        w.step(walk(away ? Math.PI : 0));
      }
      expect(hiddenBefore).toBe(true); // hidden on the tick his first cut chose its stride (a cut that then LANDS is contact)
      strides.push(w.b.stepDist);
    }
    console.log(`[blind] chain stride toward / away: ${strides.map((s) => s.toFixed(3)).join(' / ')} m`);
    expect(strides[0]).toBe(strides[1]);
  }, 120_000);

  it('`guardBolts` decides by what he knows: a live bolt near the hidden player fizzles (or not) the same on either side', () => {
    const alive: boolean[] = [];
    for (const sign of [1, -1]) {
      const w = world(at(0, 0, -5));
      goInvisible(w);
      for (let i = 0; i < 43; i++) w.step(walk((sign * Math.PI) / 2));
      for (let i = 0; i < 6; i++) w.step();
      expect(invisible(w)).toBe(true);
      w.b.lastPlayerDamage = w.sim.time; // the damage-spacing gate held shut: isolates the cancel decision
      w.b.launchBolt(w.ctx(), at(6.6, 1.1, -5), at(7.05, 1.1, -5));
      const bolt = w.sim.projectiles[0];
      // the DECISION alone, before any physics: (a bolt that then reaches the hidden body is cut at CONTACT by the gate —
      // physical, on either build)
      w.b.guardBolts(w.ctx());
      alive.push(bolt.alive());
    }
    expect(alive[0]).toBe(alive[1]);
  }, 120_000);

  for (const variant of ['earlier', 'simultaneous', 'hidden'] as const)
    it(`a patch landing ${variant === 'hidden' ? 'while the player stays hidden lights (floods from the last known point)' : `with the reveal ${variant === 'earlier' ? 'a tick before' : 'ON THE SAME TICK'} is refused (floods from the real pose)`}`, () => {
      const w = world(at(0, 0, -5));
      goInvisible(w);
      for (let i = 0; i < 98; i++) w.step(walk(Math.PI / 2));
      for (let i = 0; i < 6; i++) w.step(emptyInput());
      expect(w.b.lost).toBe(true);
      const center = at(w.player.pos.x + 1.4, 0, w.player.pos.z);
      const opts = { rect: w.master.arenaRect(), candidate: { pos: center, radius: M.fire.patchRadius } };
      expect(fireLeavesPath(w.ctx(), w.b.lastKnown!, w.master.pos, opts)).toBe(true);
      expect(fireLeavesPath(w.ctx(), w.player.pos, w.master.pos, opts)).toBe(false);
      if (variant === 'earlier') {
        w.step(reveal(w));
        expect(invisible(w)).toBe(false);
      }
      w.b.launchBolt(w.ctx(), at(center.x, 0.24, center.z), at(center.x, -0.15, center.z));
      w.step(emptyInput());
      w.step(variant === 'simultaneous' ? reveal(w) : emptyInput());
      const lit = fireField(w.sim.physics).views().some((v) => distXZ(v.pos, center) < 0.05);
      console.log(`[blind] reveal ${variant}: patch ${lit ? 'LIT' : 'refused'}, player hidden ${invisible(w)}`);
      expect(lit).toBe(variant === 'hidden');
    }, 120_000);

  it('a ring\'s aims never outlive the encounter: after a real death and respawn his next ordinary cast fires `fire.bolts`; a cancelled ring drops them', () => {
    const w = world(at(0, 0, -5));
    goInvisible(w);
    let ring = false;
    for (let i = 0; i < 500 && invisible(w); i++) {
      w.step(i < 105 ? walk(Math.PI / 2) : emptyInput());
      if (w.b.huntAims?.length && w.master.debug().state === 'cast') {
        ring = true;
        break;
      }
    }
    expect(ring).toBe(true);
    // a cancellation drops them (a twin world would be needed for both; the private cancel is the same path a stagger takes)
    const aims = w.b.huntAims!.length;
    expect(aims).toBeGreaterThan(M.fire.bolts);
    deliverHit(w.ctx(), w.player, makeHit(w.master, w.player, { kind: 'enemySlash', damage: 100, knockback: 0 }));
    expect(w.player.alive()).toBe(false);
    w.step();
    w.player.respawn(at(0, 0, -24), w.ctx());
    for (let i = 0; i < 210; i++) w.step();
    expect(w.b.huntAims).toBe(null);
    w.player.respawn(at(0, 0, -5), w.ctx());
    w.master.notice(w.ctx(), { ...w.player.pos }, 'boss');
    w.step();
    const j = w.log.length;
    expect(w.master.debugStartAttack('fire', w.ctx())).toBe(true);
    for (let i = 0; i < 185; i++) w.step();
    const throws = w.log.slice(j).filter((e) => e.type === 'throw' && e.p.ownerId === w.master.id).length;
    console.log(`[blind] ring of ${aims} → death → respawn → next ordinary cast: ${throws} bolts (fire.bolts ${M.fire.bolts})`);
    expect(throws).toBe(M.fire.bolts);
    // and a cancelled ring
    w.b.huntAims = [at(0, 0, 0), at(1, 0, 0), at(2, 0, 0), at(3, 0, 0)];
    w.b.cancelAttack(w.ctx());
    expect(w.b.huntAims).toBe(null);
  }, 120_000);
});
