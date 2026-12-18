// DIAGNOSTIC (DIAG=1; skipped otherwise): the REAL player's auto-aimed shurikens (E) at the REAL levitating Empress held in
// her charge, at a FIXED point d m ahead, the player standing or strafing (holding 'left') — for every throw: the target
// point it was aimed at, its closest approach to her bounds, the auto-pick's view of her (its id, her chest, distance,
// line of sight) and what her receiver answered. (For the combat coder.)
// FINDING: the 0 / 20 "strafing at 16 m" row came from the fixture — 16 m from z −1 puts her at z 15, ON the court's
// north wall, so her chest point lies on the wall face, lineOfSight(chest) is false and the auto-pick rejects her; the
// throw then flies along the press-time crosshair line, released 0.1 s later from a strafing chest ≈ 0.6–1 m to the side,
// and passes beside her into the wall. Held away from the wall (from z −9) every strafing throw at 16 m hits.
import { describe, expect, it, vi } from 'vitest';
import { FIXED_DT as dt, type HitInfo } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { court } from './testkit';
import { chestOf } from '../shared/targeting';
import { COMBAT } from '../shared/tuning';

vi.setConfig({ testTimeout: 600_000 });
const DIAG = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.DIAG === '1';
type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type V = { x: number; y: number; z: number };
const f2 = (v: V) => `(${v.x.toFixed(2)}, ${v.y.toFixed(2)}, ${v.z.toFixed(2)})`;
/** Distance from a point to a box (0 inside) and the offset of the point from the box's centre. */
function toBox(p: V, b: { min: V; max: V }) {
  const c = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const q = { x: c(p.x, b.min.x, b.max.x), y: c(p.y, b.min.y, b.max.y), z: c(p.z, b.min.z, b.max.z) };
  return Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
}

export function aimProbe(d: number, strafe: boolean, throws = 5, startZ = -1) {
  const w = court({ heavies: false, playerAt: { x: 0, y: 0, z: startZ } });
  w.empress.force = 'fan';
  w.step();
  w.engage();
  const E = w.empress as unknown as Any;
  for (let i = 0; i < 900 && E.debug().act !== 'charge'; i++) {
    w.step();
    (w.player as Any).health.heal(5);
  }
  expect(E.debug().act).toBe('charge');
  const fixed = { x: w.player.pos.x, z: w.player.pos.z + d };
  const answers: { t: number; kind: string; result: string }[] = [];
  const orig = (w.empress as Any).receiveHit.bind(w.empress);
  (w.empress as Any).receiveHit = (hit: HitInfo, c: unknown) => {
    const r = orig(hit, c);
    if (hit.attackerId === w.player.id) answers.push({ t: w.sim.time, kind: hit.kind, result: JSON.stringify(r) });
    return r;
  };
  const deflects: string[] = [];
  w.sim.events.on('deflect' as never, (e: Any) => deflects.push(`${w.sim.time.toFixed(3)} ${JSON.stringify(e)}`));
  const shots: { id: number; t: number; from: V; vel: V; herChest: V; herVel: V; playerVel: V; hudTarget: V | null; dist: number; closest: number; closestAt: V | null; end: string }[] = [];
  const why: string[] = [];
  w.sim.events.on('throw', (e: Any) => {
    if (e.ownerId !== w.player.id) return;
    {
      // the auto-target's view of her at the release: the pick's own conditions
      const kit = w.kit.combat as Any;
      const origin = e.pos as V;
      const chest = chestOf(w.empress);
      const dist = Math.hypot(chest.x - origin.x, chest.y - origin.y, chest.z - origin.z);
      const los = w.sim.physics.lineOfSight(origin, chest);
      why.push(`auto=${kit.autoAim?.target ? kit.autoAim.target.id : 'none'} chest ${f2(chest)} dist ${dist.toFixed(2)} (range ${COMBAT.throwAutoRange}) los ${los} aware ${(w.empress as Any).awareness?.()}`);
    }
    const b = w.empress.bounds();
    shots.push({
      id: e.projectileId,
      t: w.sim.time,
      from: e.pos,
      vel: e.vel,
      herChest: { x: (b.min.x + b.max.x) / 2, y: b.min.y + 0.72 * (b.max.y - b.min.y), z: (b.min.z + b.max.z) / 2 },
      herVel: { ...(E.vel ?? { x: 0, y: 0, z: 0 }) },
      playerVel: { ...w.player.vel },
      hudTarget: (w.player.hud() as Any).throwTarget ?? null,
      dist: Math.hypot(e.pos.x - (b.min.x + b.max.x) / 2, e.pos.z - (b.min.z + b.max.z) / 2),
      closest: Infinity,
      closestAt: null,
      end: 'flying',
    });
  });
  w.sim.events.on('projectileImpact', (e: Any) => {
    const s = shots.find((x) => x.id === e.projectileId);
    if (s) s.end = `impact ${f2(e.pos)}${e.onEntity ? ' on an entity' : ''}`;
  });
  let n = 0;
  let last = -999;
  for (let i = 0; i < 60 * 12 && (n < throws || shots.some((s) => s.end === 'flying')); i++) {
    if (E.debug().act !== 'charge') break;
    E.actT = Math.min(E.actT, 0.2);
    E.shurikenHits = 0;
    E.pos.x = fixed.x;
    E.pos.z = fixed.z;
    const p = w.player.pos;
    const q = { x: E.pos.x, y: E.pos.y + 0.9, z: E.pos.z };
    const yaw = Math.atan2(q.x - p.x, q.z - p.z);
    const press = n < throws && i - last >= 27 && i >= 26 ? ['throw'] : [];
    if (press.length) {
      last = i;
      n++;
    }
    const input = scriptedInput(strafe && n <= throws ? ['left'] : [], press as never[], [], yaw);
    input.cameraPos = { ...p, y: p.y + 1.1 };
    const v = { x: q.x - p.x, y: q.y - input.cameraPos.y, z: q.z - p.z };
    const l = Math.hypot(v.x, v.y, v.z) || 1;
    input.aimDir = { x: v.x / l, y: v.y / l, z: v.z / l };
    w.step(input);
    (w.player as Any).health.heal(5);
    const b = w.empress.bounds();
    for (const s of shots) {
      const pr = w.sim.projectiles.find((x) => x.id === s.id);
      if (!pr || !pr.alive()) {
        if (s.end === 'flying') s.end = 'gone (no impact event)';
        continue;
      }
      const pos = pr.view().pos;
      const dd = toBox(pos, b);
      if (dd < s.closest) {
        s.closest = dd;
        s.closestAt = { x: pos.x - (b.min.x + b.max.x) / 2, y: pos.y - b.min.y, z: pos.z - (b.min.z + b.max.z) / 2 };
      }
    }
  }
  return { shots, answers, deflects, why, her: { pos: { ...w.empress.pos }, bounds: w.empress.bounds(), act: E.debug().act } };
}

describe.skipIf(!DIAG)('DIAG: auto-aimed shurikens at the levitating Empress', () => {
  for (const [d, strafe, z0] of [[16, true, -1], [16, false, -1], [12, true, -1], [16, true, -9], [16, false, -9], [20, true, -9]] as const)
    it(`${d} m ${strafe ? 'strafing' : 'standing'} from z ${z0} (her at z ${z0 + d})`, () => {
      const r = aimProbe(d, strafe, 5, z0);
      const lines = r.shots.map(
        (s, k) =>
          `#${k + 1} t ${s.t.toFixed(2)} from ${f2(s.from)} dir ${f2({ x: s.vel.x / 24, y: s.vel.y / 24, z: s.vel.z / 24 })} |v| ${Math.hypot(s.vel.x, s.vel.y, s.vel.z).toFixed(1)} · her chest ${f2(s.herChest)} her vel ${f2(s.herVel)} · player vel ${f2(s.playerVel)} · hud target ${s.hudTarget ? f2(s.hudTarget) : 'none'} · dist ${s.dist.toFixed(1)} m · closest ${s.closest.toFixed(2)} m at ${s.closestAt ? f2(s.closestAt) : '—'} (rel. to her centre-bottom) · ${s.end}`,
      );
      console.log(`DIAG ${d} m ${strafe ? 'strafing' : 'standing'} (her at z ${z0 + d}): her ${f2(r.her.pos)} box ${f2(r.her.bounds.min)}–${f2(r.her.bounds.max)} (${r.her.act})\n  ${lines.join('\n  ')}\n  why: ${JSON.stringify(r.why)}\n  receiver: ${JSON.stringify(r.answers)}\n  deflects: ${JSON.stringify(r.deflects)}`);
      void dt;
    });
});
