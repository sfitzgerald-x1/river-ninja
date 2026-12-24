// Scripted players for the sorcerer's fights (test-only), on the shared bench (combat/bench.ts). They follow the plan's
// bench standard (§11.17): a TELL (the ring's mark, a fan leaving his hand) is answered after a reaction time and sometimes
// missed, one roll per occurrence. They read only views and events, move the game's own camera (with an aim error), and the
// game's own auto-target decides whom a shuriken flies at.
import type { CharacterView, InputState } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Rng, Vec3 } from '../../core/math';
import { distXZ, wrapAngle } from '../../core/math';
import { decentBot, hintFor, skilledBot, type BotMaker, type BotSense } from '../combat/bench';
import { CAGE_HALF, SORCERER } from './spells';

export type Tier = 'decent' | 'skilled';
export interface SorcererBotOptions {
  /** 'him': throws at him whenever nobody is on top of him; 'reds': the men on the ground first; 'never': does not throw */
  first: 'him' | 'reds' | 'never';
  /** he sneaks up while nobody has noticed him, and throws from 16 m */
  sneak?: boolean;
  /** he runs under him, jumps twice and swipes: always, never throwing; or only while his hand is empty */
  sword?: 'only' | 'empty';
  /** he stops this far from the sorcerer's post (where he was first seen to stand) and only throws */
  standOff?: number;
  /** the share of his throws that go wide of everybody */
  wide?: number;
  /** a player who never throws and answers a fan by turning round instead of rolling; between fans he circles */
  circle?: 'steady' | 'turns';
  /** s from a fan's leaving to his answer, never missed (else his tier's own) */
  react?: number;
  /** s between throws, whatever he holds (one per refill: COMBAT.shurikenRegen) */
  every?: number;
  /** he is never still: he strafes, and turns every 0.9 to 1.5 s (who stands to throw gets rings, not the cage) */
  roams?: boolean;
  /** fixed 460f1a6c schedule player: rolls at most once per fan and stays at the bandits (schedule.test.ts only) */
  fixedSchedule?: boolean;
  /** counted over all fights: seconds alive with him alive, and of those with an empty hand */
  hand?: { total: number; empty: number; longest: number };
}
const TIERS: Record<Tier, { tell(r: Rng): { react: number; miss: boolean }; gap(r: Rng): number; aimDeg: number }> = {
  // gap: from one throw to the next; aimDeg: the camera's error at each throw (one standard draw, ±)
  decent: { tell: (r) => ({ react: 0.25 + (r.next() * 2 - 1) * 0.04, miss: r.next() < 0.2 }), gap: (r) => 0.7 + r.next() * 0.5, aimDeg: 5 },
  skilled: { tell: (r) => ({ react: FIXED_DT + Math.floor(r.next() * 4) * FIXED_DT, miss: false }), gap: (r) => 0.4 + r.next() * 0.2, aimDeg: 2 },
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
/** m a roll carries him, and m he keeps from a cage's fire */
const ROLL = 3.8;
const KEEPS = 2;
const isHim = (v: CharacterView) => v.ninjaClass === 'sorcerer';
const yawFrom = (a: Vec3, b: Vec3) => Math.atan2(b.x - a.x, b.z - a.z);

export const sorcererBot =
  (tier: Tier, o: SorcererBotOptions): BotMaker =>
  (rng) => {
    const T = TIERS[tier];
    const melee = (tier === 'skilled' ? skilledBot : decentBot)(hintFor())(rng);
    let ring: { tell: number; at: Vec3; from: number; until: number } | null = null;
    let cage: { tell: number; at: Vec3; from: number; until: number } | null = null;
    let roam: { side: 1 | -1; until: number } = { side: 1, until: 0 };
    let fan: { from: number; until: number; side: 1 | -1; rolled: boolean } | null = null;
    const zones = new Map<number, { pos: Vec3; r: number; from: number }>();
    let throwAt = -1;
    let post: Vec3 | null = null;
    let up = -1; // (steps since his jump)
    let way: 1 | -1 = 1;
    let turnAt = Infinity;
    let dry = 0;
    return (s) => {
      for (const e of s.events) {
        const p = e.p as Record<string, never>;
        if (e.type === 'groundTell' && p.kind === 'fireRing') {
          const r = T.tell(rng);
          ring = r.miss ? null : { tell: p.tellId, at: p.a, from: e.time + r.react, until: e.time + (p.duration as number) };
        } else if (e.type === 'groundTell' && p.kind === 'fireCage') {
          // (it stands for seconds: whoever misses its warning sees it as it rises)
          const r = T.tell(rng);
          cage = { tell: p.tellId, at: p.a, from: e.time + r.react + (r.miss ? (p.dangerStart as number) : 0), until: e.time + (p.duration as number) };
        } else if (e.type === 'groundTellMove') {
          if (cage?.tell === p.tellId) cage.at = p.a;
        } else if (e.type === 'groundTellCancel') {
          if (ring?.tell === p.tellId) ring = null; // (not when a bolt's landing place is called off)
          if (cage?.tell === p.tellId) cage = null;
        } else if (e.type === 'groundTellEnd') {
          if (cage?.tell === p.tellId) cage = null;
        }
        else if (e.type === 'throw' && p.kind === 'fireBolt' && (!fan || e.time > fan.until)) {
          const r = T.tell(rng);
          fan = { from: o.react !== undefined ? e.time + o.react : r.miss ? Infinity : e.time + r.react, until: e.time + 1.5, side: rng.next() < 0.5 ? 1 : -1, rolled: false };
        } else if (e.type === 'fireZone') zones.set(p.id, { pos: p.pos, r: p.radius, from: e.time + T.tell(rng).react });
        else if (e.type === 'fireZoneEnd') zones.delete(p.id);
      }
      const me = s.me.pos;
      const him = s.enemies.find(isHim);
      const others = s.enemies.filter((v) => !isHim(v));
      const near = others.reduce<CharacterView | null>((b, v) => (!b || s.dist(v) < s.dist(b) ? v : b), null);
      if (him && o.hand) {
        dry = s.ammo === 0 ? dry + FIXED_DT : 0;
        o.hand.total += FIXED_DT;
        if (s.ammo === 0) o.hand.empty += FIXED_DT;
        o.hand.longest = Math.max(o.hand.longest, dry);
      }
      const look = him ? s.chest(him) : near ? s.chest(near) : null;
      if (!look) return emptyInput();
      if (o.circle) {
        // (he keeps one direction; 'turns': he reverses, a reaction after each fan has left)
        if (o.circle === 'turns' && s.events.some((e) => e.type === 'throw' && e.p.kind === 'fireBolt')) turnAt = Math.min(turnAt, fan ? fan.from : Infinity);
        if (s.t >= turnAt) {
          way = -way as 1 | -1;
          turnAt = Infinity;
        }
        return strafe(s, look, yawFrom(me, look) + (way * Math.PI) / 2);
      }
      if (o.sneak && him && s.enemies.every((v) => v.awareness === 'unaware') && s.dist(him) > 16) return s.aim(look, ['forward', 'sneak']);
      if (him) post ??= { ...him.pos };
      if (him && (o.sword === 'only' || (o.sword === 'empty' && (s.ammo === 0 || up >= 0) && !(near && s.dist(near) < 4.5) && !ring && !fan))) {
        if (up < 0 && s.me.grounded && s.dist(him) < 5) up = 0;
        else if (up >= 0) up++;
        if (up > 25 && s.me.grounded) up = -1;
        // (up on the first jump, up again near its top, and a swipe whenever one is ready near the top of the second)
        return s.aim(look, up >= 0 ? ['forward', 'jump'] : ['forward', 'sprint'], up === 0 || up === 20 ? ['jump'] : up > 28 && up % 9 === 0 ? ['attack'] : []);
      }
      if (o.standOff && post && distXZ(me, post) > o.standOff) return s.aim(look, ['forward']);
      // 1. out of the marked ring, and off burning ground
      if (ring && s.t > ring.until) ring = null;
      const under = ring && s.t >= ring.from && distXZ(me, ring.at) < SORCERER.ring.outer + 0.3 ? ring.at : ([...zones.values()].find((z) => s.t >= z.from && distXZ(me, z.pos) < z.r + 0.2)?.pos ?? null);
      if (under) return strafe(s, look, distXZ(me, under) > 0.1 ? yawFrom(under, me) : yawFrom(me, look) + Math.PI / 2);
      // 1b. a sky-rain ground cue about to land under him: step out of its 1.2 m patch
      const rainHit = o.fixedSchedule ? undefined : (him?.rainMarks ?? []).find((m) => m.left < 0.9 && distXZ(me, m) < m.radius + 0.5);
      if (rainHit) return strafe(s, look, distXZ(me, rainHit) > 0.05 ? yawFrom(rainHit, me) : yawFrom(me, look) + Math.PI / 2, ['sprint']);
      // 2. a bolt about to arrive (9-ball normal attack or 6-ball cage): roll aside
      const rollOk = o.fixedSchedule ? !fan?.rolled : true;
      if (fan && rollOk && s.t >= fan.from && s.projectiles.some((p) => p.kind === 'fireBolt' && p.vel.y <= 0.5 && distXZ(p.pos, me) < (o.fixedSchedule ? 0.22 : 0.28) * SORCERER.fan.speed && (Math.hypot(p.vel.x, p.vel.z) < 0.5 ? p.pos.y - me.y < 5 : Math.abs(wrapAngle(yawFrom(p.pos, me) - Math.atan2(p.vel.x, p.vel.z))) < (o.fixedSchedule ? 0.35 : 0.45)))) {
        fan.rolled = true;
        // (in a cage: to the other side, if this one would end in the fire)
        const c = cage;
        const ends = (side: number) => {
          const yaw = yawFrom(me, look) + (side * Math.PI) / 2;
          return c ? distXZ({ x: me.x + Math.sin(yaw) * ROLL, y: me.y, z: me.z + Math.cos(yaw) * ROLL }, c.at) : 0;
        };
        const side = c && distXZ(me, c.at) < SORCERER.cage.radius && ends(fan.side) > SORCERER.cage.radius - CAGE_HALF - 0.3 && ends(-fan.side) < ends(fan.side) ? -fan.side : fan.side;
        return strafe(s, look, yawFrom(me, look) + (side * Math.PI) / 2, [], ['dodge']);
      }
      // 2b. the cage: he stays inside, KEEPS m from its fire; one who is outside keeps clear of it
      if (cage && s.t > cage.until) cage = null;
      if (cage && s.t >= cage.from) {
        const d = distXZ(me, cage.at);
        const rim = SORCERER.cage.radius;
        if (d < rim && d > rim - CAGE_HALF - KEEPS) return strafe(s, look, yawFrom(me, cage.at));
        if (d >= rim && d < rim + CAGE_HALF + 1) return strafe(s, look, yawFrom(cage.at, me));
      }
      // 3. the men on the ground: those on top of him, or all of them when this player takes them first
      if (near && (!him || o.first === 'reds' || s.dist(near) < 4.5)) return melee({ ...s, enemies: others });
      if (!him) return emptyInput();
      // 4. him: throw mid-cast only (outside a cast he warps before any throw lands), at a person's pace, with a person's aim
      const midCast = o.fixedSchedule || (!!him && (him.telegraph === 'fire' || him.castPhase === 'charge' || him.castPhase === 'release'));
      if (o.first !== 'never' && midCast && s.ammo > 0 && s.t >= throwAt && s.dist(him) < (o.standOff ? 24 : 22)) {
        throwAt = s.t + (o.every ?? T.gap(rng));
        const off = o.wide && rng.next() < o.wide ? Math.PI / 3 : ((rng.next() * 2 - 1) * T.aimDeg * Math.PI) / 180;
        const c = Math.cos(off);
        const n = Math.sin(off);
        const dx = look.x - me.x;
        const dz = look.z - me.z;
        return s.aim({ x: me.x + dx * c + dz * n, y: look.y + ((rng.next() * 2 - 1) * T.aimDeg * Math.PI * s.dist(him)) / 180, z: me.z + dz * c - dx * n }, [], ['throw']);
      }
      if (o.roams && !cage && s.dist(him) < 14) {
        if (s.t >= roam.until) roam = { side: roam.side === 1 ? -1 : 1, until: s.t + 0.9 + 0.6 * rng.next() };
        return strafe(s, look, yawFrom(me, look) + (roam.side * Math.PI) / 2);
      }
      return s.dist(him) > (o.roams ? 14 : 20) && !o.standOff ? s.aim(look, ['forward']) : s.aim(look);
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
