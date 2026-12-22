// Scripted players for the sorcerer's fights (test-only), on the shared bench (combat/bench.ts). They follow the plan's
// bench standard (§11.17): a TELL (the ring's mark, a fan leaving his hand, him rising) is answered after a reaction time
// and sometimes missed, one roll per occurrence; what FOLLOWS a cast he recognised (the drop) is anticipated with a small
// error. They read only views and events, and move the game's own camera: it stays on the man they fight.
import type { CharacterView, InputState } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Rng, Vec3 } from '../../core/math';
import { distXZ, wrapAngle } from '../../core/math';
import { decentBot, hintFor, skilledBot, type BotMaker, type BotSense } from '../combat/bench';
import { SORCERER } from './spells';

export type Tier = 'decent' | 'skilled';
export interface SorcererBotOptions {
  /** throws one shuriken at him as he rises (when he has one), else only ever uses the sword */
  throws?: boolean;
}
const TIERS: Record<Tier, { tell(r: Rng): { react: number; miss: boolean }; late(r: Rng): number }> = {
  decent: { tell: (r) => ({ react: 0.25 + (r.next() * 2 - 1) * 0.04, miss: r.next() < 0.2 }), late: (r) => r.next() * 0.08 },
  skilled: { tell: (r) => ({ react: FIXED_DT + Math.floor(r.next() * 4) * FIXED_DT, miss: false }), late: (r) => Math.floor(r.next() * 4) * FIXED_DT },
};

/** The keys that move him along world yaw `yaw` while the camera stays on `look`. */
export function strafe(s: BotSense, look: Vec3, yaw: number, extra: string[] = [], pressed: string[] = []): InputState {
  const cam = Math.atan2(look.x - s.me.pos.x, look.z - s.me.pos.z);
  const a = wrapAngle(yaw - cam); // (positive = to his left: yaw turns from +Z toward +X, and right is −X at yaw 0)
  const keys: string[] = [];
  if (Math.cos(a) > 0.38) keys.push('forward');
  if (Math.cos(a) < -0.38) keys.push('back');
  if (Math.sin(a) > 0.38) keys.push('left');
  if (Math.sin(a) < -0.38) keys.push('right');
  return s.aim(look, [...keys, ...extra], pressed);
}
const isHim = (v: CharacterView) => v.ninjaClass === 'sorcerer';
const yawFrom = (a: Vec3, b: Vec3) => Math.atan2(b.x - a.x, b.z - a.z);

export const sorcererBot =
  (tier: Tier, o: SorcererBotOptions = {}): BotMaker =>
  (rng) => {
    const T = TIERS[tier];
    const swords = decentBot(hintFor())(rng);
    const melee = (tier === 'skilled' ? skilledBot : decentBot)(hintFor())(rng);
    let ring: { at: Vec3; from: number; until: number } | null = null;
    let fan: { from: number; until: number; side: 1 | -1; rolled: boolean } | null = null;
    const zones = new Map<number, { pos: Vec3; r: number; from: number }>();
    const rise = new Map<number, { throwAt: number; thrown: boolean }>();
    const open = new Map<number, number>(); // his id → when the bot goes in
    return (s) => {
      for (const e of s.events) {
        const p = e.p as Record<string, never>;
        if (e.type === 'groundTell' && p.kind === 'fireRing') {
          const r = T.tell(rng);
          ring = r.miss ? null : { at: p.a, from: e.time + r.react, until: e.time + (p.duration as number) };
        } else if (e.type === 'groundTellCancel') ring = null;
        else if (e.type === 'throw' && p.kind === 'fireBolt' && (!fan || e.time > fan.until)) {
          const r = T.tell(rng);
          fan = { from: r.miss ? Infinity : e.time + r.react, until: e.time + 1.2, side: rng.next() < 0.5 ? 1 : -1, rolled: false };
        } else if (e.type === 'fireZone') zones.set(p.id, { pos: p.pos, r: p.radius, from: e.time + T.tell(rng).react });
        else if (e.type === 'fireZoneEnd') zones.delete(p.id);
      }
      const me = s.me.pos;
      const him = s.enemies.filter(isHim).sort((a, b) => s.dist(a) - s.dist(b))[0];
      const others = s.enemies.filter((v) => !isHim(v));
      const near = others.reduce<CharacterView | null>((b, v) => (!b || s.dist(v) < s.dist(b) ? v : b), null);
      const look = him ? s.chest(him) : near ? s.chest(near) : null;
      if (!look) return emptyInput();
      // 1. out of the marked ring, and off burning ground
      if (ring && s.t > ring.until) ring = null;
      const under = ring && s.t >= ring.from && distXZ(me, ring.at) < SORCERER.ring.outer + 0.3 ? ring.at : ([...zones.values()].find((z) => s.t >= z.from && distXZ(me, z.pos) < z.r + 0.2)?.pos ?? null);
      if (under) return strafe(s, look, distXZ(me, under) > 0.1 ? yawFrom(under, me) : yawFrom(me, look) + Math.PI / 2);
      // 2. a bolt about to arrive: one roll aside
      if (fan && !fan.rolled && s.t >= fan.from && s.projectiles.some((p) => p.kind === 'fireBolt' && distXZ(p.pos, me) < 0.22 * SORCERER.fan.speed && Math.abs(wrapAngle(yawFrom(p.pos, me) - Math.atan2(p.vel.x, p.vel.z))) < 0.35)) {
        fan.rolled = true;
        return strafe(s, look, yawFrom(me, look) + (fan.side * Math.PI) / 2, [], ['dodge']);
      }
      // 3. steel within reach comes first
      if (near && s.dist(near) < (him?.exposed && s.dist(him) < 6 ? 2.2 : 4.5)) return melee({ ...s, enemies: others });
      if (!him) return melee(s);
      // 4. him: in the air, one shuriken (if this player throws); on the ground, run him down
      const up = him.castPhase === 'rise' || him.castPhase === 'charge';
      if (up && !rise.has(him.id)) {
        const r = T.tell(rng);
        rise.set(him.id, { throwAt: r.miss ? Infinity : s.t + r.react, thrown: false });
      } else if (!up) rise.delete(him.id);
      const u = rise.get(him.id);
      if (u && o.throws && !u.thrown && s.ammo > 0 && s.t >= u.throwAt && s.dist(him) < 20) {
        u.thrown = true;
        return s.aim(s.chest(him), [], ['throw']);
      }
      if (up) return s.dist(him) > 6 ? s.aim(s.chest(him), ['forward']) : s.aim(s.chest(him)); // (close in, and wait for the drop)
      if (him.exposed && !open.has(him.id)) open.set(him.id, s.t + T.late(rng));
      else if (!him.exposed) open.delete(him.id);
      if (him.exposed && s.t < (open.get(him.id) ?? 0)) return s.aim(s.chest(him));
      if (s.dist(him) > 2.6) return s.aim(s.chest(him), ['forward', ...(s.dist(him) > 4 ? ['sprint'] : [])]);
      return swords({ ...s, enemies: [him] });
    };
  };

/** A player who pays him no heed: he stands, camera on him, or walks round in a circle. */
export const ignoringBot =
  (walk: boolean): BotMaker =>
  () =>
  (s) => {
    const him = s.enemies.find(isHim);
    if (!him) return emptyInput();
    return walk ? s.aim(s.chest(him), ['left']) : s.aim(s.chest(him));
  };
