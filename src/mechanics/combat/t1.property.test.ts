// T1 — THROW TARGETING (user, verbatim: "shuriken and fireball should auto lock on the enemy in your line of sight with
// some margin of error, if no good candidate is found, it should then auto lock on the nearest valid enemy instead"):
// the shared two-tier pickThrowTarget wired for BOTH weapons through the real Player and kit — tier 1 the enemy on the
// aim ray (with a margin), tier 2 the nearest valid enemy on screen; the lock-on wins; bodyless and occluded enemies
// are never picked; Fire picks within ITS range (26 m), the shuriken within throwAutoRange (20 m); the mark is exactly
// who is hit.
import { describe, expect, it } from 'vitest';
import type { Action, InputState } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { Rng } from '../../core/math';
import { createPlayer } from '../player';
import type { PlayerOptions } from '../shared/player';
import { chestOf } from '../shared/targeting';
import { AT, dummy, makeArena, wall } from './testing';

const real = (o: PlayerOptions) => createPlayer(o);
/** T1.4: a dummy that walks at a constant velocity (it publishes `vel`, so the throw leads it). */
/** T1.4: a LOW body (the shuriken's drop case). */
type Arena = ReturnType<typeof makeArena>;
type Weapon = 'shuriken' | 'fire';
const R = 'ability2' as Action;
const ALERT = { hp: 999, awareness: 'alert' as const };

const arena = (dummies: Parameters<typeof makeArena>[3] = [], level?: Parameters<typeof makeArena>[4]) => {
  const w = makeArena(real, AT(-20, 0), 0, dummies, level);
  w.settle();
  w.kit.combat.grantAbility!('fire');
  w.clear();
  return w;
};
/** The camera behind the chest looking along `yaw` (level). */
const view = (w: Arena, yaw = 0, pressed: string[] = []): InputState => {
  const i = w.input([], pressed as never);
  const c = chestOf(w.p);
  const d = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
  i.cameraPos = { x: c.x - d.x * 3, y: c.y + 0.4, z: c.z - d.z * 3 };
  i.aimDir = d;
  i.cameraYaw = yaw;
  return i;
};
const mark = (w: Arena): Vec3 | null => (w.kit.combat.hud() as { throwTarget?: Vec3 | null }).throwTarget ?? null;
/** The id of the dummy (or actor) whose chest the mark names, or null. */
const marked = (w: Arena, extra: { id: number; chest: Vec3 }[] = [], which: 'throw' | 'fire' = 'throw'): number | null => {
  const m = which === 'throw' ? mark(w) : ((w.kit.combat.hud() as { fireTarget?: Vec3 | null }).fireTarget ?? null);
  if (!m) return null;
  // (the nearest chest within 0.25 m: the HUD is computed in the player's update, before a walking / just-placed body
  // moves on that step)
  let best: number | null = null;
  let bd = 0.25;
  for (const c of [...w.ds.map((d) => ({ id: d.id, chest: chestOf(d) })), ...extra]) {
    const dd = Math.hypot(c.chest.x - m.x, c.chest.y - m.y, c.chest.z - m.z);
    if (dd < bd) {
      bd = dd;
      best = c.id;
    }
  }
  return best ?? -1;
};
/** Arm the weapon: the shuriken (ammo in hand) or Fire (no shuriken: its mark shows). */
const arm = (w: Arena, weapon: Weapon) => {
  if (weapon === 'fire') (w.kit.combat as unknown as { ammo: number }).ammo = 0;
};
/** Press the weapon's key along `yaw` and let the projectile land; returns the id of the DIRECT hit (or null). */
/** The FIRST BODY a projectile of `weapon` contacted: the shuriken's hit, or Fire's DIRECT (non-splash) hit. */
const directContact = (w: Arena, weapon: Weapon): number | null => {
  if (weapon === 'shuriken') {
    const h = w.events('hit').find((x) => x.kind === 'shuriken');
    return h ? (h.targetId as number) : null;
  }
  const d = w.ds.find((x) => x.log.some((h) => h.kind === 'fire' && !(h as { splash?: boolean }).splash));
  return d ? d.id : null;
};

// (split for CI wall time: vitest runs files in parallel; same tests, same bodies)

describe('T1: two-tier throw targeting through the real Player and kit', () => {
  /** Layout × mode pairs a SHARED rule still lets through (sent to the lead; a new mismatch outside this list fails). */
  const KNOWN_SHARED = new Set<string>([]);
  it('property (T1.2): over 1,000 random layouts with close pairs — E, R with no shurikens, R with shurikens in hand, and E + R on one step: IF a mark is shown, it is the FIRST BODY each projectile contacts (splash on others is allowed; an unmarked throw flies free)', () => {
    const rng = new Rng(20261218);
    let named = 0;
    let unnamed = 0;
    const mismatches: string[] = [];
    const unresolvedCases: string[] = [];
    let known = 0;
    for (let k = 0; k < 1000; k++) {
      for (const mode of ['E', 'R', 'R+ammo', 'E+R'] as const) {
        const r = new Rng(5000 + k); // (the same layout for every mode)
        const n = 1 + Math.floor(r.next() * 3);
        const ds = Array.from({ length: n }, (_, i) => {
          const ang = (r.next() * 2 - 1) * (80 * Math.PI) / 180;
          const dist = 4 + r.next() * 24;
          return dummy(60 + i, AT(-20 + Math.sin(ang) * dist, Math.cos(ang) * dist), ALERT);
        });
        // a CLOSE PAIR (the reviewer's kind): a second body within 1 m of the first one's line, 1–7 m nearer
        if (r.next() < 0.6) {
          const p0 = ds[0].pos;
          const d0 = Math.hypot(p0.x + 20, p0.z);
          const nearer = Math.max(2.5, d0 - (1 + r.next() * 6));
          const ux = (p0.x + 20) / d0;
          const uz = p0.z / d0;
          const lat = (r.next() * 2 - 1) * 1.0;
          ds.push(dummy(70, AT(-20 + ux * nearer - uz * lat, uz * nearer + ux * lat), ALERT));
        }
        const wallRoll = r.next() < 0.3;
        const wz = 3 + r.next() * 8;
        const wx = -20 + (r.next() * 2 - 1) * 6;
        // (never a body standing inside the wall: that layout is an artefact — the projectile meets a body the picker
        // rightly sees as walled in)
        const walled = wallRoll && !ds.some((d) => d.pos.x > wx - 1.9 && d.pos.x < wx + 1.9 && d.pos.z > wz - 0.4 && d.pos.z < wz + 0.8);
        const w = arena(ds, walled ? (l) => l.solids.push(wall(9992, wx - 1.5, 0, wz, wx + 1.5, 3, wz + 0.4) as never) : undefined);
        if (mode === 'R') arm(w, 'fire');
        const yaw = (rng.next() * 2 - 1) * 0.3;
        w.step(view(w, yaw), 2);
        const m = marked(w);
        expect(m).not.toBe(-1);
        w.clear();
        w.step(view(w, yaw, mode === 'E' ? ['throw'] : mode === 'E+R' ? ['throw', R] : [R]));
        w.step(view(w, yaw), 90);
        if (KNOWN_SHARED.has(`${k} ${mode}`)) {
          known++;
          continue;
        }
        // T1.5: PER WEAPON — each weapon's own mark at its press (combat's record of what its preview promised) against
        // what its projectile contacted first; a release the world changed after the press is counted, not a mismatch
        const kc = w.kit.combat as unknown as { pressPredicted: { shuriken: { id: number } | null; fire: { id: number } | null }; aimBrokenAtRelease: number };
        const broken = kc.aimBrokenAtRelease > 0;
        const pairs: [string, number | null, number][] = [];
        if (mode === 'E' || mode === 'E+R') pairs.push(['E', kc.pressPredicted.shuriken?.id ?? null, directContact(w, 'shuriken') ?? -2]);
        if (mode !== 'E') pairs.push(['R', kc.pressPredicted.fire?.id ?? null, directContact(w, 'fire') ?? -2]);
        for (const [wpn, pm, g] of pairs) {
          if (pm === null) {
            unnamed++; // (an UNMARKED throw flies free and may hit what it meets — only a shown mark is a promise)
            continue;
          }
          named++;
          if (g !== pm) (broken ? unresolvedCases : mismatches).push(`layout ${k} · ${mode} · ${wpn}: mark #${pm}, contact #${g} · ${ds.map((d) => `#${d.id}@(${d.pos.x.toFixed(2)},${d.pos.z.toFixed(2)})`).join(' ')}${walled ? ` · wall x ${wx.toFixed(2)} z ${wz.toFixed(2)}` : ''} · yaw ${yaw.toFixed(3)}`);
        }
        void m;
      }
    }
    if (mismatches.length) console.log(['MISMATCHES', ...mismatches].join('\n'));
    console.log(`[T1.5 static property, per weapon] ${named} marked shots, ${unnamed} unmarked, ${known} known shared-rule cases skipped, ${unresolvedCases.length} broken at release (rule 3 c)`);
    if (unresolvedCases.length) console.log(['BROKEN AT RELEASE (rule 3 c)', ...unresolvedCases].join('\n'));
    expect(mismatches).toEqual([]);
    expect(named).toBeGreaterThan(2000);
    expect(unnamed).toBeGreaterThan(0);
  }, 900_000);
});
