import { Vector3 } from 'three';
import { ABILITY_ORDER, BOSS_NAMES, BOSS_ORDER, type CharacterView, type FireZoneView, type GameEvents,
  type HudView, type ProjectileView } from '../../core/contract';
import type { EventBus } from '../../core/events';
import { clamp, v3, yawOf } from '../../core/math';

const release = v3(0.86, 1.92, -3.8), landingNormal = v3(0, 1, 0);
const gate = v3(0.86, 0, -3.8), left = v3(-1.96, 0, -1.81), near = v3(1.12, 0, -0.48);
const start = v3(-1.62, 0, 0.78), landing = v3(1.48, 0, -1.59);
const ease = (t: number) => clamp(t, 0, 1);

/** Scripted opportunities, not a second game simulation. */
export class RunStudy {
  private boss = -1;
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
  private playerSkill = -1;
  readonly zones: FireZoneView[] = [];
  constructor(private player: CharacterView, private foe: CharacterView, private hud: HudView, private bus: EventBus<GameEvents>) {}

  enter(index: number) {
    this.boss = index; this.age = 0; this.move = this.action = this.dash = -1;
    this.hud.dead = this.hud.paused = false; this.hud.prompt = null; this.zones.length = 0;
    this.bus.emit('runStart', { at: 0 });
    Object.assign(this.player.pos, start); this.player.presence = 1;
    const f = this.foe;
    Object.assign(f.pos, gate); f.kind = 'shogun'; f.height = index === 0 ? 2.76 : 2.26;
    f.presence = 1; f.anim = 'idle'; f.exposed = false; f.telegraph = undefined; this.face();
    const boss = BOSS_ORDER[index], name = BOSS_NAMES[boss];
    f.boss = boss; f.animProgress = f.animTime = 0;
    this.hud.boss = { id: boss, name, hp: 14, maxHp: 18 };
    this.hud.abilities = ABILITY_ORDER.map((id, i) => ({ id, unlocked: i < index, cooldownMax: [4, 8, 5][i], cooldown: 0 }));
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
    this.bus.emit('runEnd', { result, rank: null });
  }
  key(key: string) {
    if (/^Digit[1-4]$/.test(key)) { this.enter(Number(key[5]) - 1); return; }
    const run = this.hud.run!;
    if (!run) return;
    if (run.state !== 'running') {
      if (key === 'KeyR' || key === 'Space' || key === 'KeyF') this.enter(0);
      return;
    }
    if (key === 'Tab' || key === 'KeyP') { this.hud.paused = !this.hud.paused; return; }
    if (this.hud.paused) return;
    if (key === 'KeyC' || key === 'KeyX') { this.end(key === 'KeyC'); return; }
    if (key === 'KeyB' && this.hud.boss) {
      this.bus.emit('bossDefeated', { enemyId: this.foe.id, fortId: this.boss, boss: this.hud.boss.id });
      this.move = -1; run.kills++; run.bosses++; this.foe.presence = 0; this.foe.exposed = false;
      this.hud.boss = null; this.zones.length = 0;
      if (this.boss === 3) this.end(true);
      else this.hud.prompt = 'Strike the bell';
      return;
    }
    if (key === 'KeyF' && this.hud.prompt) {
      const skill = this.hud.abilities![this.boss]; skill.unlocked = true; this.hud.prompt = null;
      this.bus.emit('abilityUnlocked', { id: skill.id, pos: this.player.pos }); return;
    }
    const i = ['KeyV', 'KeyG', 'KeyZ'].indexOf(key);
    if (i !== -1) {
      const skill = this.hud.abilities![i];
      if (!skill.unlocked || skill.cooldown || this.dash >= 0) return;
      this.playerSkill = i; this.dash = this.age; skill.cooldown = skill.cooldownMax;
      this.dashFrom.copy(this.player.pos); this.dashTo.copy(this.player.pos.x < 0 ? landing : start);
      const dir = this.travel.subVectors(this.dashTo, this.dashFrom).normalize(); this.player.yaw = yawOf(dir);
      this.bus.emit('abilityUsed', { id: skill.id, ownerId: this.player.id, pos: this.player.pos, dir, to: this.dashTo });
      if (i === 2) this.blink(this.player, false);
      return;
    }
    if (key === 'KeyF' && this.hud.boss) {
      if (this.boss === 0) this.move = this.move === 0 ? 3 : 0;
      else this.move = this.boss === 3 ? (this.move + 1) % 3 : this.boss;
      this.action = this.age;
      const f = this.foe;
      Object.assign(f.pos, gate); f.presence = 1; f.exposed = false; this.face();
      f.anim = 'idle'; f.telegraph = undefined;
      if (this.move === 0) this.bus.emit('abilityUsed', { ownerId: f.id, id: 'rush', pos: gate, dir: this.travel.subVectors(near, gate).normalize(), to: near });
      if (this.move === 1) this.bus.emit('enemyTelegraph', { enemyId: f.id, pos: gate, kind: 'fire', duration: 0.95 });
      if (this.move === 2) this.blink(f, false);
      if (this.move === 3) {
        this.target.copy(this.player.pos);
        Object.assign(this.cleaver.vel, this.travel.copy(this.target).sub(release).divideScalar(0.8));
        this.bus.emit('enemyTelegraph', { enemyId: f.id, pos: gate, kind: 'throw', duration: 0.55 });
      }
    }
  }
  private blink(actor: CharacterView, opening: boolean) {
    const foe = actor === this.foe;
    this.bus.emit('teleport', { actorId: actor.id, phase: opening ? 'appear' : 'vanish', from: foe ? gate : this.dashFrom,
      to: foe ? left : this.dashTo, duration: opening ? 0.34 : 0.38 });
  }
  private burn(pos: typeof left, friendly: boolean) {
    const patch: FireZoneView = { id: friendly ? 2 : 1, faction: friendly ? 'player' : 'enemy',
      pos: v3(pos.x, 0, pos.z), duration: 4, radius: 1.76, age: 0 };
    const old = this.zones.findIndex(z => z.id === patch.id);
    if (old >= 0) this.zones.splice(old, 1);
    this.zones.push(patch);
    this.bus.emit('fireZone', { ...patch, ownerId: friendly ? this.player.id : this.foe.id });
  }
  step(dt: number, shots: ProjectileView[]) {
    if (this.hud.run?.state !== 'running' || this.hud.paused) return;
    const previous = this.age - this.action;
    this.age += dt; this.hud.run.time += dt;
    for (const skill of this.hud.abilities!) skill.cooldown = Math.max(0, skill.cooldown - dt);
    for (let i = this.zones.length - 1; i >= 0; i--) {
      const patch = this.zones[i]; patch.age += dt;
      if (patch.age >= patch.duration) { this.zones.splice(i, 1); this.bus.emit('fireZoneEnd', { id: patch.id }); }
    }
    this.player.animTime += dt;
    this.player.anim = 'idle';
    if (this.dash >= 0) {
      const age = this.age - this.dash;
      if (this.playerSkill === 0) {
        this.player.anim = 'sprint';
        Object.assign(this.player.pos, this.pos.copy(this.dashFrom).lerp(this.dashTo, ease(age / 0.23)));
        if (age >= 0.23) this.dash = -1;
      } else if (this.playerSkill === 1) {
        this.player.anim = 'throw'; this.player.animProgress = ease(age / 0.45);
        if (age >= 0.45) { this.burn(this.dashTo, true); this.dash = -1; }
      } else {
        this.player.presence = ease(Math.abs(age - 0.26) / 0.25);
        if (age >= 0.26 && age - dt < 0.26) {
          Object.assign(this.player.pos, this.dashTo); this.blink(this.player, true);
        }
        if (age >= 0.52) this.dash = -1;
      }
    }
    const f = this.foe, t = this.age - this.action;
    f.animTime = t;
    if (this.move === 0) {
      const charge = ease(t / 0.55);
      Object.assign(f.pos, this.pos.copy(gate).lerp(near, charge));
      f.anim = t < 0.55 ? 'sprint' : t < 0.93 ? 'sweep' : 'idle';
      f.animProgress = t < 0.55 ? charge : ease((t - 0.55) / 0.38);
      if (charge === 1) this.face();
    } else if (this.move === 1) {
      f.pos.y = 0.97 * Math.sin(Math.PI * ease(t / 1.4));
      f.telegraph = t < 0.95 ? 'fire' : undefined;
      f.anim = t < 0.95 ? 'windup' : 'idle'; f.animProgress = ease(t / 0.95);
      if (t >= 0.95 && t < 1.6) {
        const ball = this.ball;
        Object.assign(ball.pos, this.pos.copy(gate).setY(2.2).lerp(left, (t - 0.95) / 0.65));
        Object.assign(ball.vel, this.travel.copy(left).sub(gate).setY(-2.2).divideScalar(0.65));
        shots.push(ball);
      }
      if (t >= 1.6 && t - dt < 1.6) this.burn(left, false);
    } else if (this.move === 2) {
      if (t < 0.38) f.presence = 1 - t / 0.38;
      else {
        if (t >= 0.53 && t - dt < 0.53) this.blink(f, true);
        Object.assign(f.pos, left); f.presence = ease((t - 0.53) / 0.34); this.face();
        f.anim = f.presence < 1 ? 'portal' : t < 1.57 ? 'recover' : 'idle';
        f.exposed = t >= 0.87 && t < 0.87 + (this.boss === 3 ? 0.7 : 0.9);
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
