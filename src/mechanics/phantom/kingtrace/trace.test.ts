// ONE TRACED FIGHT for the Mechanics Lead (2026-12-23 14:53), test-only, never merged to main: at the Bandit King's fort, from the start 18 m from the
// archers (reach40.kit.ts: run 3 on map seed 3), what is the skilled player doing in the second before each blow, was its warning in his picture, for how
// long, and had he begun an answer; and the average player from the same start. It listens in on the fight (Sim.step), and changes nothing in it.
import { expect, it } from 'vitest';
import { ThirdPersonCamera } from '../../../core/camera';
import type { InputState } from '../../../core/contract';
import { Sim } from '../../../core/sim';
import { encounter, restore, use, type Player } from '../../archer/reach40.kit';

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const UNTIL = Number(env.KING_UNTIL ?? 9); // s of the fight that are told in full
const SEED = 3, PLAY = 3, GROUP = 2;
const HALF = (Math.atan(Math.tan((new ThirdPersonCamera().fov * Math.PI) / 360) * (16 / 9)) * 180) / Math.PI; // deg, half the picture's width

interface Warn { t: number; id: number; kind: string; duration: number; away: number; angle: number; pose: string }
interface Row { t: number; pose: string; keys: string; hearts: number; foes: { id: number; pose: string; done: number; away: number; angle: number }[] }

function watch(who: Player): void {
  const say = (m: string) => console.log(`[king] ${who}: ${m}`);
  const warns: Warn[] = [], rows: Row[] = [], hits: { t: number; by: number; kind: string; damage: number; hearts: number }[] = [], rolls: number[] = [];
  let sim: B = null, player: B = null, looks = 0, t0 = 0;
  const angleTo = (p: B): number => {
    const want = Math.atan2(p.x - player.pos.x, p.z - player.pos.z);
    return Math.abs(((((want - looks) * 180) / Math.PI + 540) % 360) - 180);
  };
  const away = (p: B): number => Math.hypot(p.x - player.pos.x, p.z - player.pos.z);
  const foeOf = (id: number): B => sim.actors.find((a: B) => a.id === id);
  const shipped = Sim.prototype.step;
  Sim.prototype.step = function (this: Sim, i: InputState, dt: number) {
    const s = this as B;
    if (sim !== s) {
      sim = s;
      player = s.actors.find((a: B) => a.faction === 'player') ?? s.context(i, dt).player;
      s.events.on('playerRespawn', () => { t0 = s.time; });
      s.events.on('enemyTelegraph', (e: B) => { const f = foeOf(e.enemyId); if (f && e.duration > 0) warns.push({ t: s.time, id: e.enemyId, kind: e.kind, duration: e.duration, away: away(f.pos), angle: angleTo(f.pos), pose: player.view().anim }); });
      s.events.on('dodge', (e: B) => { if (e.id === player.id) rolls.push(s.time); });
      s.events.on('hit', (e: B) => { if (e.targetId === player.id && e.damage > 0) hits.push({ t: s.time, by: e.attackerId, kind: e.kind, damage: e.damage, hearts: player.hp() }); });
    }
    looks = i.cameraYaw;
    if (s.time < UNTIL + 1) {
      const keys = [...Object.entries(i.pressed), ...Object.entries(i.down).map(([k, v]) => [`${k}~`, v] as const)].filter(([, v]) => v).map(([k]) => k);
      rows.push({ t: s.time, pose: player.view().anim, keys: keys.join(' ') || '-', hearts: player.hp(),
        foes: s.actors.filter((a: B) => a.faction === 'enemy' && a.alive() && away(a.pos) < 14).map((a: B) => ({ id: a.id, pose: a.view().anim, done: a.view().animProgress ?? 0, away: away(a.pos), angle: angleTo(a.pos) })) });
    }
    return shipped.call(this, i, dt);
  };
  const r = (() => { try { return encounter(SEED, GROUP, PLAY, false, who); } finally { Sim.prototype.step = shipped; } })();
  say(`run ${PLAY}, map ${SEED}: ${r.died ? 'DIED' : 'lived'} after ${r.steps.length} steps, blows on him ${hits.length}, hearts lost ${hits.reduce((a, h) => a + h.damage, 0)} | he was set down at ${t0.toFixed(2)} s | the picture is ${HALF.toFixed(0)} deg to either side`);
  for (const w of warns.filter((q) => q.t < UNTIL)) {
    const roll = rolls.find((t) => t >= w.t && t <= w.t + w.duration + 0.5);
    say(`WARNING ${w.t.toFixed(2)} s, ${w.kind} of #${w.id}, ${w.duration.toFixed(2)} s long, from ${w.away.toFixed(1)} m, ${w.angle.toFixed(0)} deg off his look (${w.angle <= HALF ? 'in the picture' : 'OUTSIDE the picture'}), he was in '${w.pose}' | ${roll === undefined ? 'NO ROLL' : `rolled ${(roll - w.t).toFixed(2)} s after it began`}`);
  }
  for (const h of hits.filter((q) => q.t < UNTIL)) {
    const w = [...warns].reverse().find((q) => q.id === h.by && q.t <= h.t);
    say(`HIT ${h.t.toFixed(2)} s: ${h.kind} for ${h.damage} by #${h.by}, hearts now ${h.hearts} | its last warning ${w ? `${(h.t - w.t).toFixed(2)} s before (${w.kind})` : 'NONE'}`);
    const last = rows.filter((q) => q.t >= h.t - 1 && q.t <= h.t);
    for (let k = 0; k < last.length; k += 6) {
      const q = last[k]!;
      say(`   ${(q.t - h.t).toFixed(2)} s: pose ${q.pose}, keys ${q.keys} | ${q.foes.sort((a, b) => a.away - b.away).slice(0, 4).map((f) => `#${f.id} ${f.pose} ${(f.done * 100).toFixed(0)} %, ${f.away.toFixed(1)} m, ${f.angle.toFixed(0)} deg`).join(' ; ')}`);
    }
  }
}

it.runIf((env.PATHS ?? '').includes('kingtrace') || env.ROWS === '1')('the King\'s fort, one fight told', () => {
  use('old');
  try { for (const who of ['skilled', 'decent'] as const) watch(who); } finally { restore(); }
  expect(true).toBe(true);
}, 3_600_000);
