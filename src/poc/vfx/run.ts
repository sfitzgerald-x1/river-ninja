import { Vector3 } from 'three';
import { ABILITY_ORDER, BOSS_NAMES, BOSS_ORDER, type CharacterView, type FireZoneView, type GameEvents,
  type HudView, type ProjectileView } from '../../core/contract';
import type { EventBus } from '../../core/events';
import { clamp, v3, yawOf } from '../../core/math';

const release = v3(0.86, 1.92, -3.8), landingNormal = v3(0, 1, 0);
const gate = v3(0.86, 0, -3.8), left = v3(-1.96, 0, -1.81), near = v3(1.12, 0, -0.48);
const start = v3(-1.62, 0, 0.78);
const exits = [v3(-2.55, 0, -2.64), v3(0, 0, -3.1), v3(2.6, 0, -1.92)];
const ease = (t: number) => clamp(t, 0, 1);

/** Scripted opportunities, not a second game simulation. */
export class RunStudy {
  private boss = -1;
  private phase: 1 | 2 | 3 = 1;
  private real = 0;
  private age = 0;
  private move = -1;
  private pos = new Vector3();
  private travel = new Vector3();
  private ball: ProjectileView = { id: 805, owner: 'enemy', kind: 'fireBolt', pos: v3(), vel: v3(), spin: 0, stuck: false };
  private cleaver: ProjectileView = { id: 806, owner: 'enemy', kind: 'cleaver', pos: v3(), vel: v3(), spin: 0, stuck: false };
  private target = new Vector3();
  private action = -1;
  private dash = -1;
  private dashFrom = new Vector3(); private dashTo = new Vector3();
  private held = new Set<string>();
  private cast = -1;
  private bolt = { id: 900, owner: 'player', kind: 'fireBolt', pos: new Vector3(), vel: new Vector3(), spin: 0, stuck: false } satisfies ProjectileView;
  private castFrom = new Vector3(); private castTo = new Vector3();
  readonly zones: FireZoneView[] = [];
  constructor(private player: CharacterView, private foe: CharacterView, private hud: HudView, private bus: EventBus<GameEvents>) {}

  enter(index: number) {
    this.boss = index; this.phase = 1; this.age = 0; this.move = this.action = this.dash = this.cast = -1;
    this.player.phased = this.player.hidden = this.player.berserk = this.hud.hidden = false;
    this.hud.dead = this.hud.paused = false; this.hud.prompt = null; this.zones.length = 0;
    this.bus.emit('runStart', { at: 0 });
    Object.assign(this.player.pos, start); this.player.presence = 1;
    const f = this.foe;
    Object.assign(f.pos, gate); f.kind = 'shogun'; f.height = index === 0 ? 2.76 : 2.26;
    f.presence = 1; f.anim = 'idle'; f.exposed = false; f.telegraph = undefined; this.face();
    const boss = BOSS_ORDER[index], name = BOSS_NAMES[boss];
    f.boss = boss; f.animProgress = f.animTime = 0;
    this.hud.boss = { id: boss, name, hp: 14, maxHp: 18 };
    this.hud.abilities = ABILITY_ORDER.map((id, i) => ({ id, unlocked: i < index, cooldownMax: [30, 7, 10][i], cooldown: 0,
      charges: [undefined, 3, 1][i], chargesMax: [undefined, 3, 1][i] }));
    this.hud.run = { state: 'running', kills: 4 + 6 * index, time: 24 + 71 * index, bosses: index };
    this.bus.emit('bossEngaged', { enemyId: f.id, fortId: index, name, boss });
  }
  private face() {
    this.travel.subVectors(this.foe.pos, this.player.pos);
    this.player.yaw = yawOf(this.travel); this.foe.yaw = this.player.yaw + Math.PI;
  }
  private end(won: boolean) {
    const run = this.hud.run!;
    const result = { time: run.time, kills: run.kills, bosses: won ? 4 : run.bosses, at: 0, completed: won };
    this.hud.dead = !won;
    this.hud.run = { ...result, state: won ? 'won' : 'dead', result };
    this.zones.length = 0;
    this.reveal();
    this.player.berserk = false;
    this.hud.abilities![0].active = 0;
    this.bus.emit('runEnd', { result, rank: null });
  }
  up(key: string) { this.held.delete(key); }
  releaseDirections() { this.held.clear(); }
  private reveal() {
    this.hud.abilities![2].active = 0;
    this.player.phased = this.player.hidden = this.hud.hidden = false;
  }
  key(key: string, yaw = 0) {
    if (/^Key[WASD]$/.test(key)) { this.held.add(key); return; }
    if (/^Digit[1-4]$/.test(key)) { this.enter(Number(key[5]) - 1); return; }
    const run = this.hud.run!;
    if (!run) return;
    if (run.state !== 'running') {
      if (key === 'KeyR' || key === 'Space' || key === 'Mouse0') this.enter(0);
      return;
    }
    if (key === 'Tab' || key === 'KeyP') { this.hud.paused = !this.hud.paused; return; }
    if (this.hud.paused) return;
    if (key === 'KeyC' || key === 'KeyK') { this.end(key === 'KeyC'); return; }
    if (key === 'KeyQ' && this.hud.boss && this.phase < 3) {
      this.phase = this.phase === 1 ? 2 : 3;
      this.hud.boss.hp = this.phase === 2 ? 10 : 5;
      this.bus.emit('bossPhase', { enemyId: this.foe.id, fortId: this.boss, phase: this.phase, boss: this.foe.boss });
      return;
    }
    if (key === 'KeyB' && this.hud.boss) {
      this.bus.emit('bossDefeated', { enemyId: this.foe.id, fortId: this.boss, boss: this.hud.boss.id });
      this.move = -1; run.kills++; run.bosses++; this.foe.presence = 0; this.foe.exposed = false;
      this.hud.boss = null; this.zones.length = 0;
      if (this.boss === 3) this.end(true);
      else this.hud.prompt = 'Strike the bell';
      return;
    }
    if (key === 'Mouse0') this.reveal();
    if (key === 'Mouse0' && this.hud.prompt) {
      const skill = this.hud.abilities![this.boss]; skill.unlocked = true; this.hud.prompt = null;
      this.bus.emit('abilityUnlocked', { id: skill.id, pos: gate }); return;
    }
    const i = ['KeyX', 'KeyR', 'KeyF'].indexOf(key);
    if (i !== -1) {
      const skill = this.hud.abilities![i];
      if (!skill.unlocked || skill.active || this.dash >= 0) return;
      const dir = this.travel.subVectors(this.foe.pos, this.player.pos).normalize();
      if (skill.id === 'berserk') {
        if (skill.cooldown) return;
        skill.active = 5; this.player.berserk = true;
      } else if (skill.id === 'fire') {
        if (!skill.charges || this.cast >= 0) return;
        this.reveal(); skill.charges--; skill.cooldown ||= skill.cooldownMax;
        this.cast = this.age; this.castFrom.copy(this.player.pos).setY(1.13); this.castTo.copy(this.foe.pos).setY(1.13);
        this.bolt.id++; this.bolt.vel.copy(dir).multiplyScalar(24); this.player.yaw = yawOf(dir);
      } else {
        const x = Number(this.held.has('KeyD')) - Number(this.held.has('KeyA'));
        const z = Number(this.held.has('KeyS')) - Number(this.held.has('KeyW'));
        if (!skill.charges) return;
        if (x || z) {
          dir.set(x, 0, z).normalize().applyAxisAngle(landingNormal, yaw);
          this.dashFrom.copy(this.player.pos); this.dashTo.copy(this.dashFrom).addScaledVector(dir, 3.6);
          this.dashTo.x = clamp(this.dashTo.x, -2.9, 2.9); this.dashTo.z = clamp(this.dashTo.z, -4.2, 1.2);
          if (this.dashTo.distanceTo(this.dashFrom) < 0.5) return;
          skill.charges -= 0.5; this.dash = this.age; this.player.yaw = yawOf(dir);
        } else {
          if (skill.charges < 1) return;
          skill.charges = 0; skill.active = 5; this.player.phased = this.player.hidden = this.hud.hidden = true;
        }
        skill.cooldown = skill.cooldownMax;
      }
      this.bus.emit('abilityUsed', { id: skill.id, ownerId: this.player.id, pos: this.player.pos, dir, to: this.dash >= 0 ? this.dashTo : undefined });
      if (this.dash >= 0) this.blink(this.player, false);
      return;
    }
    if (key === 'Mouse0' && this.hud.boss) {
      if (this.boss === 0) this.move = this.move === 0 ? 3 : 0;
      else this.move = this.boss === 3 ? (this.move + 1) % 3 : this.boss;
      this.action = this.age;
      const f = this.foe;
      Object.assign(f.pos, gate); f.presence = 1; f.exposed = false; this.face();
      f.anim = 'idle'; f.telegraph = undefined;
      if (this.move === 0) this.bus.emit('enemyTelegraph', { enemyId: f.id, pos: gate, kind: 'rush', duration: 0.7 });
      if (this.move === 1) this.bus.emit('enemyTelegraph', { enemyId: f.id, pos: gate, kind: 'fire', duration: 0.95 });
      if (this.move === 2) {
        if (this.boss === 2) this.real = (this.real + 1) % exits.length;
        this.blink(f, false);
      }
      if (this.move === 3) {
        this.target.copy(this.player.pos);
        Object.assign(this.cleaver.vel, this.travel.copy(this.target).sub(release).divideScalar(0.8));
        this.bus.emit('enemyTelegraph', { enemyId: f.id, pos: gate, kind: 'throw', duration: 0.55 });
      }
    }
  }
  private blink(actor: CharacterView, opening: boolean) {
    const foe = actor === this.foe;
    if (foe && this.boss === 2 && opening) {
      exits.forEach((to, portalId) => this.bus.emit('teleport', {
        actorId: actor.id, portalId, phase: 'appear', from: gate, to, duration: 0.6,
      }));
      return;
    }
    this.bus.emit('teleport', { actorId: actor.id, phase: opening ? 'appear' : 'vanish', from: foe ? gate : this.dashFrom,
      to: foe ? left : this.dashTo, duration: !foe ? 0.1 : opening ? 0.34 : 0.38 });
  }
  private burn(pos: typeof left) {
    const patch: FireZoneView = { id: 1, faction: 'enemy',
      pos: v3(pos.x, 0, pos.z), duration: 4, radius: 1.76, age: 0 };
    const old = this.zones.findIndex(z => z.id === patch.id);
    if (old >= 0) this.zones.splice(old, 1);
    this.zones.push(patch);
    this.bus.emit('fireZone', { ...patch, ownerId: this.foe.id });
  }
  step(dt: number, shots: ProjectileView[]) {
    if (this.hud.run?.state !== 'running' || this.hud.paused) return;
    const previous = this.age - this.action;
    this.age += dt; this.hud.run.time += dt;
    for (const skill of this.hud.abilities!) {
      if (skill.active) {
        skill.active = Math.max(0, skill.active - dt);
        if (skill.id === 'berserk') {
          if (!skill.active) { this.player.berserk = false; skill.cooldown = skill.cooldownMax; }
          continue;
        }
        if (!skill.active) this.reveal();
      }
      if (skill.cooldown <= 0) continue;
      skill.cooldown = Math.max(0, skill.cooldown - dt);
      if (!skill.cooldown && skill.chargesMax) {
        skill.charges = skill.id === 'phase' ? 1 : (skill.charges ?? 0) + 1;
        if (skill.charges < skill.chargesMax) skill.cooldown = skill.cooldownMax;
      }
    }
    for (let i = this.zones.length - 1; i >= 0; i--) {
      const patch = this.zones[i]; patch.age += dt;
      if (patch.age >= patch.duration) { this.zones.splice(i, 1); this.bus.emit('fireZoneEnd', { id: patch.id }); }
    }
    this.player.animTime += dt;
    this.player.anim = 'idle';
    if (this.cast >= 0) {
      const age = this.age - this.cast, flight = age - 0.15, travel = this.castFrom.distanceTo(this.castTo) / 24;
      const bolt = this.bolt;
      this.player.anim = 'cast'; this.player.animTime = age; this.player.animProgress = ease(age / 0.45);
      if (flight >= 0 && flight - dt < 0) this.bus.emit('throw', {
        ownerId: this.player.id, projectileId: bolt.id, kind: bolt.kind, pos: this.castFrom, vel: bolt.vel,
      });
      if (flight >= 0 && flight < travel) {
        bolt.pos.copy(this.castFrom).addScaledVector(bolt.vel, flight); shots.push(bolt);
      } else if (flight >= travel && flight - dt < travel) {
        this.bus.emit('projectileImpact', { projectileId: bolt.id, pos: this.castTo, normal: landingNormal, onEntity: !!this.hud.boss });
      }
      if (age >= 0.5) this.cast = -1;
    }
    if (this.dash >= 0) {
      const age = this.age - this.dash;
      this.player.presence = ease(Math.abs(age - 0.1) / 0.1);
      if (age >= 0.1 && age - dt < 0.1) {
        Object.assign(this.player.pos, this.dashTo); this.blink(this.player, true);
      }
      if (age >= 0.2) this.dash = -1;
    }
    const f = this.foe, t = this.age - this.action;
    f.animTime = t;
    if (this.move === 0) {
      const charge = ease((t - 0.7) / 0.55);
      Object.assign(f.pos, this.pos.copy(gate).lerp(near, charge));
      f.telegraph = t < 0.7 ? 'rush' : undefined;
      f.anim = t < 0.7 ? 'windup' : t < 1.25 ? 'rush' : t < 1.63 ? 'sweep' : 'idle';
      f.animProgress = t < 0.7 ? t / 0.7 : t < 1.25 ? charge : ease((t - 1.25) / 0.38);
      if (charge === 1) this.face();
    } else if (this.move === 1) {
      f.pos.y = 0.97 * Math.sin(Math.PI * ease(t / 1.4));
      f.telegraph = t < 0.95 ? 'fire' : undefined;
      f.anim = t < 0.95 ? 'windup' : 'idle'; f.animProgress = ease(t / 0.95);
      if (t >= 0.95 && t < 1.6) {
        const ball = this.ball;
        Object.assign(ball.pos, this.pos.copy(gate).setY(2.2).lerp(left, (t - 0.95) / 0.65));
        Object.assign(ball.vel, this.travel.copy(left).sub(gate).setY(-2.2).divideScalar(0.65));
        // VFX classifies a fire bolt by its thrower, as in the game.
        if (previous < 0.95) this.bus.emit('throw', { ownerId: f.id, projectileId: ball.id, pos: ball.pos, vel: ball.vel, kind: 'fireBolt' });
        shots.push(ball);
      }
      if (t >= 1.6 && t - dt < 1.6) this.burn(left);
    } else if (this.move === 2) {
      if (t < 0.38) f.presence = 1 - t / 0.38;
      else {
        if (t >= 0.53 && t - dt < 0.53) this.blink(f, true);
        const feint = this.boss === 2, reveal = feint ? 0.99 : 0.53;
        if (feint && t >= reveal && previous < reveal) {
          exits.forEach((pos, portalId) => {
            if (portalId !== this.real) this.bus.emit('teleportCancelled', { actorId: f.id, pos, portalId, reason: 'feint' });
          });
        }
        const landed = feint ? 1.13 : 0.87;
        f.presence = ease((t - reveal) / (landed - reveal));
        if (t >= reveal) { Object.assign(f.pos, feint ? exits[this.real] : left); this.face(); }
        f.exposed = t >= landed && t < landed + (feint ? 0.9 : 0.7);
        f.anim = f.presence < 1 ? 'portal' : f.exposed ? 'recover' : 'idle';
      }
    } else if (this.move === 3) {
      const flight = t - 0.55, blade = this.cleaver;
      f.telegraph = flight < 0 ? 'throw' : undefined;
      f.anim = flight < 0 ? 'windup' : flight < 0.38 ? 'throw' : 'idle';
      f.animProgress = flight < 0 ? ease(t / 0.55) : ease(flight / 0.38);
      if (flight < 0) return;
      if (previous < 0.55) {
        this.bus.emit('throw', { ownerId: f.id, projectileId: blade.id, kind: blade.kind, pos: release, vel: blade.vel });
      }
      if (flight < 0.8) {
        Object.assign(blade.pos, this.pos.copy(release).addScaledVector(blade.vel, flight));
        blade.spin = flight * 17; shots.push(blade);
      } else if (previous - 0.55 < 0.8) {
        this.bus.emit('projectileImpact', { projectileId: blade.id, pos: this.target, normal: landingNormal, onEntity: false });
      }
    }
  }
}
