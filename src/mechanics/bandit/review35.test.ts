// THE PERCH LEAP RISES AT MOST KING_AI.leapMaxRise (3.5 m) above his feet (the lead's ruling): a player on a 6 m ledge
// wide enough for his footprint is out of his reach — no leap, the player's thrown weapons do nothing to him, he throws
// cleavers; with a walkable ramp up to it he comes up on foot.
import { describe, expect, it, vi } from 'vitest';
const process = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process;
import { type Actor } from '../../core/contract';
import { box3 } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { kingSpawn } from './arena';
import { ascentFort } from './ascent';
import { KING_AI } from './king';
import { at, flatLevel, setupReal } from './kingkit';

vi.setConfig({ testTimeout: 120_000 });

const opts = { autoRespawn: false, check: false, henchmen: false };
const spawn = { ...kingSpawn(), pos: at(0, 0, 0), yaw: 0 };
const court = { ...ascentFort(), gate: undefined, courtyard: box3(-4, -2, -5, 4, 12, 4) };
// a 6 m ledge of terrain (x −4…4, z 20…28: 8 × 8 m, his footprint fits anywhere on it; the player 1 m in from its
// south edge, where a cleaver lane from the ground exists); optionally a 5 m wide ramp up its east side from x 40 (1 : 6)
const ledge = (ramp: boolean) => (x: number, z: number) => {
  if (Math.abs(x) <= 4 && z >= 20 && z <= 28) return 6;
  if (ramp && x > 4 && x <= 40 && Math.abs(z - 24) <= 2.5) return (6 * (40 - x)) / 36;
  return 0;
};

function run(ramp: boolean, secs: number) {
  const w = setupReal([spawn], at(0, 6.001, 21), { ...flatLevel([], [], ledge(ramp)), forts: [court] }, 0, opts);
  const k = w.king();
  w.step();
  k.notice(w.ctx(), w.player.pos, 'hit');
  const hp0 = k.hp();
  let leaps = 0;
  let last = '';
  let besideAt: number | null = null;
  let leapFrom = 0;
  let highestLeap = 0;
  const n = Math.round(secs * 60);
  for (let i = 0; i < n; i++) {
    w.player.health.hp = w.player.health.max;
    // the percher throws a shuriken at him every second
    if (i % 60 === 30) deliverHit(w.ctx(), k as Actor, { ...makeHit(w.player, k, { kind: 'shuriken', damage: 8, poiseDamage: 0, knockback: 0 }), thrown: true });
    w.step();
    const st = k.currentState();
    if (st === 'leap' && last !== 'leap') {
      leaps++;
      leapFrom = k.pos.y;
    }
    if (st !== 'leap' && last === 'leap') highestLeap = Math.max(highestLeap, k.pos.y - leapFrom);
    last = st;
    if (process.env.DBG35 && i % 120 === 0) console.log(`  ${ramp ? 'ramp' : 'ledge'} t ${(i / 60).toFixed(0)} king ${k.pos.x.toFixed(1)},${k.pos.y.toFixed(1)},${k.pos.z.toFixed(1)} ${st} unreach ${k.cannotReach()}`);
    if (besideAt === null && k.pos.y > 5.5 && Math.hypot(k.pos.x - w.player.pos.x, k.pos.z - w.player.pos.z) <= 4) besideAt = i / 60;
  }
  const cleavers = w.events('throw', (e) => e.ownerId === k.id).length;
  return { damage: hp0 - k.hp(), leaps, highestLeap, cleavers, besideAt, unreachable: k.cannotReach() };
}

describe('the perch leap rises at most leapMaxRise', () => {
  it('a percher on a 6 m ledge wide enough for his footprint: 0 leaps, 0 damage to him, cleavers thrown', () => {
    expect(KING_AI.leapMaxRise).toBe(3.5);
    const r = run(false, 30);
    console.log(`[review35] 6 m ledge, no way up: ${r.leaps} leaps, ${r.damage} damage from 30 shurikens, ${r.cleavers} cleavers thrown, out of reach ${r.unreachable}`);
    expect(r.leaps).toBe(0);
    expect(r.damage).toBe(0);
    expect(r.cleavers).toBeGreaterThan(0);
    expect(r.unreachable).toBe(true);
  });

  it('the same ledge with a walkable ramp: he comes up it on foot and stands beside the percher', () => {
    const r = run(true, 60);
    console.log(`[review35] 6 m ledge with a ramp: beside the player after ${r.besideAt?.toFixed(2) ?? '–'} s; ${r.leaps} leaps on the way (highest rise ${r.highestLeap.toFixed(2)} m)`);
    expect(r.besideAt).not.toBeNull();
    expect(r.highestLeap).toBeLessThanOrEqual(KING_AI.leapMaxRise + 0.01);
  });
});
