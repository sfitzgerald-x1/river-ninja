import { KnightSkirt } from './knightSkirt';
import * as T from 'three';
import { towerTime } from './towerEntrance';
import type {
  CharacterKind,
  CharacterView,
  CharacterRenderer,
  GameEvents,
  GroundSampler,
  ProjectileView,
} from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import type { EventBus } from '../../core/events';
import { clamp, smoothstep } from '../../core/math';
import { forestScarf } from '../ink/forest';
import { lightHem } from '../look/wash';
import { Brush, joints, model, type Costume } from './model';
import { WaistPanels } from './waistPanels';
import { butcher } from './brute';
import { Pelt } from './pelt';
import { Hide } from './hide';
import { arrowGeometry, drawingBow } from './bow';
import { unravel } from './unravel';
import { brushTexture, paint, StrokeWeight, washes } from './paint';
import { Rig } from './pose';
import { wearsJacket } from './rivals';
import { masterPointZ } from './dimensions';
import { acquireLibrary, releaseLibrary, type Library } from './library';
import { Scarf } from './scarf';
import { Traces } from './traces';
import { ToeInk } from './toes';
import { WeaponTip } from './weaponTip';
import { FootPlants, type SnowContact } from './snowContacts';
import { WandererLight } from './wandererLight';
import { snowShadow } from './gardenInk';
import { spectralPaint, vapor } from './paperVow';
import type { PeonyWard } from './peonyPose';
import { cowlPaint, emptyCowl } from './emptyCowl';

/** Horizontal metres from the player. At 300 m a ninja is only ~5 px tall at 1080p. */
export const CHARACTER_DRAW_DISTANCE = 300;
// Wake before the first visible metre: 15 m is 1.2 s at a full sprint.
const restDistance = CHARACTER_DRAW_DISTANCE + 15;
const fadeStart = CHARACTER_DRAW_DISTANCE - 30;
const coverSeconds = 0.15;
// A boss line is under a pixel here at 1080p. Start beyond the 58 m the
// player can stand from the Shogun in his opening scene: that camera is
// at his feet, but this renderer only knows the player's range.
const bossLineNear = 70;
const bossLineFar = 90;
const glowRelease = 0.15;
const hiddenFade = 0.48;
// A tell can precede target acquisition, and the release can outlive the tell.
const attackPoses = new Set<CharacterView['anim']>([
  'windup',
  'chargeWindup',
  'bowDraw',
  'bowRelease',
  'throw',
  'attack',
  'rush',
  'leapStrike',
  'shove',
]);
/** The game's camera, known from the first figure drawn with it (`cinematic`: only main.ts writes that). It is set before `sync`. */
let eye: T.PerspectiveCamera | undefined;
const learnEye = (_: T.WebGLRenderer, __: T.Scene, camera: T.Camera) => {
  if ('cinematic' in camera.userData) eye = camera as T.PerspectiveCamera;
};
const unseenHold = 12;
function hasAttackCue(v: CharacterView) {
  return !!(v.aim || v.telegraph || v.telegraphCommitted || v.attackPhase || v.feint || v.charge);
}

type WarmVariant = { name: string; apply(): void; restore(): void };

// Borrowed by the spark pass only for the current sync. A rush needs both
// real blade corners at once, unlike an alternating swipe trail.
class CleaverTips {
  readonly left = new T.Vector3();
  readonly right = new T.Vector3();
  time = 0;

  sample(actor: ActorInk, time: number) {
    const { sword, offhand } = actor.rig.parts;
    const { quaternion, position } = actor.root;
    if (!this.left.setFromMatrixColumn(offhand.matrixWorld, 2).lengthSq() ||
        !this.right.setFromMatrixColumn(sword.matrixWorld, 2).lengthSq()) return false;
    const king = actor.variant === 'banditKing';
    const y = king ? 0.259 : 0.312, z = king ? 1.035 : 1.031;
    this.left.set(0, y, z).applyMatrix4(offhand.matrixWorld).applyQuaternion(quaternion).add(position);
    this.right.set(0, y, z).applyMatrix4(sword.matrixWorld).applyQuaternion(quaternion).add(position);
    this.time = time;
    return true;
  }
}

class ActorInk {
  root = new T.Group();
  rig: Rig;
  readonly weapon?: WeaponTip;
  readonly cleavers?: CleaverTips;
  plants?: FootPlants;
  empressCut?: number;
  readonly scarf?: Scarf;
  private readonly traces?: Traces;
  private toes?: ToeInk;
  private edge?: WandererLight;
  private snowPool?: ReturnType<typeof snowShadow>;
  private pelt?: Pelt;
  private readonly hide?: Hide;
  hearth?: T.Vector4;
  private omen?: T.Vector3;
  private wash;
  hitAt = -Infinity;
  private ribbons?: ReturnType<typeof unravel>;
  private neck = new T.Vector3();
  private ghost = 0;
  private spawnThrough = -Infinity;
  private recoveringCover = false;
  private previousPresence = 0;
  private readonly waist?: WaistPanels;
  private blinking = false;
  private kingRush = false;
  private coats: T.ShaderMaterial[];
  private skirt?: KnightSkirt;
  private costumeLine: T.Mesh;
  private bodyLine?: T.SkinnedMesh;
  private troopStroke?: StrokeWeight;
  private troopCoverage?: StrokeWeight;
  private readonly bossStroke?: StrokeWeight;
  private readonly bossCoverage?: StrokeWeight;
  private bossLine = 1;
  private glowHold = 0;
  seen = 0;
  private pending = 0;
  private clothDebt = 0;
  private outOfSight = false;
  private resting = false;
  private distant = false;
  private unengaged = false;
  private unseen = false;
  private lastAnim?: CharacterView['anim'];
  private lastYaw = 0;
  private coverage = 1;
  private tucked = false;
  private rootShown = true;
  private scarfShown = true;
  // Behind a hill he is posed as ever, only not drawn. What showed before is put
  // back ahead of the next pose, for not every pose decides it anew.
  tuck() {
    this.tucked = true;
    this.rootShown = this.root.visible;
    this.root.visible = false;
    if (!this.scarf) return;
    this.scarfShown = this.scarf.mesh.visible;
    this.scarf.mesh.visible = false;
  }
  private untuck() {
    if (!this.tucked) return;
    this.tucked = false;
    this.root.visible = this.rootShown;
    if (this.scarf) this.scarf.mesh.visible = this.scarfShown;
  }
  // Use horizontal player range so a camera orbit or collision pull-in
  // cannot toggle a whole squad. Nested phases stay aligned across bands.
  cadence(v: CharacterView, player: CharacterView | undefined, outside = false) {
    this.untuck();
    const d2 = player ? (v.pos.x - player.pos.x) ** 2 + (v.pos.z - player.pos.z) ** 2 : 0;
    // A searching enemy (including the blind master) can have no target.
    // Both sides of a lock need a live pose, even before the first tell.
    this.unengaged =
      v.awareness === 'unaware' && v.targetId == null && player?.targetId !== v.id && !hasAttackCue(v);
    const canFade =
      d2 > fadeStart ** 2 &&
      this.unengaged &&
      (this.kind === 'shogun' ? v.anim === 'idle' : !attackPoses.has(v.anim));
    this.coverage = canFade ? 1 - smoothstep(fadeStart ** 2, CHARACTER_DRAW_DISTANCE ** 2, d2) : 1;
    this.outOfSight = canFade && d2 > restDistance ** 2;
    if (this.bossStroke) this.bossLine = 1 - smoothstep(bossLineNear ** 2, bossLineFar ** 2, d2);
    // Nobody sees him move: outside the view a pose lasts three pictures, until the picture that shows him again.
    this.unseen = outside && this.kind === 'ninja' && d2 > unseenHold ** 2 && v.hp > 0 && player?.targetId !== v.id && !hasAttackCue(v);
    if (this.kind !== 'ninja') return d2 > 90 * 90 ? 4 : d2 > 45 * 45 ? 2 : 1;
    this.distant = d2 > 45 * 45;
    // Contract each hull onto its fill before skipping it, even on held
    // poses. Weapons, cloth and trails follow the longer costume taper.
    const detail = 1 - smoothstep(30 * 30, 42 * 42, d2);
    if (this.rig.sorcerer) {
      // This rig has its own pose path before the regular scarf cadence.
      if (player?.targetId === v.id || v.castPhase || v.anim === 'cast' || v.anim === 'dead') this.coverage = 1;
      this.rig.sorcerer.resting = this.coverage === 0 && d2 > (CHARACTER_DRAW_DISTANCE + 15) ** 2;
    }
    if (this.rig.peony) {
      // The same rule for the gatekeeper: never fade out of a fight.
      if (player?.targetId === v.id || v.castPhase || v.anim === 'cast' || v.anim === 'dead') this.coverage = 1;
      this.rig.peony.resting = this.coverage === 0 && d2 > restDistance ** 2;
    }
    this.wash.lineWeight.value = detail;
    this.costumeLine.visible = detail > 0;
    if (this.troopStroke) this.troopStroke.value = 1 - smoothstep(18 * 18, 25 * 25, d2);
    if (this.bodyLine) this.bodyLine.visible = (this.troopStroke?.value ?? detail) > 0;
    return this.distant ? 4 : this.unseen ? 3 : d2 > 35 * 35 ? 2 : 1;
  }
  // After sync, so the glow and coverage are this frame's. The hull paints
  // the halo of a charging attack: hold it at any range, then ease it out
  // so that a cancelled charge cannot snap the line off.
  trimBossLines(dt: number) {
    if (!this.bossStroke) return;
    this.glowHold = Math.max(this.wash.charge.value, this.glowHold - dt / glowRelease, 0);
    const weight = Math.max(this.bossLine, Math.min(1, this.glowHold));
    this.bossStroke.value = weight;
    this.bossCoverage!.value = this.wash.fade.value * weight;
    this.costumeLine.visible = weight > 0;
    if (this.bodyLine) this.bodyLine.visible = weight > 0;
  }
  // Only quiet, grounded poses are eligible for holds. Return true only
  // for a fresh, foot-bearing pose: held or floating rigs must not stamp.
  sync(v: CharacterView, dt: number, time: number, offBeat: boolean) {
    this.wash.impact.sample(time - this.hitAt, v.hitFlash);
    // Per actor, not on the shared shape. Reset even on holds and paused ID reuse.
    const leader = v.gardenLeader;
    // The phantom keeps the jacket dye through both halves of a blink. Snow silk takes precedence.
    const troop = this.kind === 'ninja' && wearsJacket(this.variant) && !v.snowAssassin;
    const season = troop && !leader ? v.gardenSeason : undefined;
    this.wash.gardenDye.value =
      season === 'spring' ? -1 : season === 'summer' ? -2 : season === 'autumn' ? -3 : season === 'winter' ? -4 :
      this.variant === 'berserker' && leader === 'spring' ? 1 :
      this.variant === 'heavy' && leader === 'summer' ? 2 :
      this.variant === 'wanderer' && leader === 'winter' ? 3 :
      this.variant === 'wanderer' && leader === 'winterAsh' ? 4 : 0;
    const winter = this.wash.gardenDye.value >= 3;
    if (winter && !this.snowPool) {
      this.snowPool = snowShadow(this.wash.brush.value);
      this.root.add(this.snowPool);
    }
    if (this.snowPool) {
      this.snowPool.visible = winter && v.grounded && v.hp > 0 && !v.shadow;
      this.snowPool.material.uniforms.coverage.value = this.coverage * (v.presence ?? 1);
    }
    const wisp = this.rig.wisp;
    if (wisp) {
      // The ground mark stays fixed. Translate the entire spirit, including
      // its sword and veil, out of it. Death releases the pose upwards.
      const presence = wisp.presence(v);
      this.root.visible = presence > 0 && this.coverage > 0;
      this.wash.fade.value = this.coverage;
      this.wash.presence.value = presence;
      this.root.position.copy(v.pos);
      this.root.position.y += wisp.elevation;
      this.root.rotation.y = v.yaw;
      this.rig.pose(v, dt, dt, time);
      this.wash.charge.value = wisp.charge;
      this.wash.updraft.value.set(wisp.slip, time);
      return;
    }
    if (this.rig.sorcerer) {
      this.root.visible = this.coverage > 0 && (v.anim !== 'dead' || v.animTime <= 3);
      this.wash.fade.value = this.coverage;
      this.root.position.copy(v.pos);
      // Settle through the 15 m wake band before the first ink appears.
      if (this.rig.sorcerer.resting || (v.anim === 'dead' && v.animTime > 3)) this.rig.sorcerer.robe.reset();
      else this.rig.pose(v, dt, dt, time);
      this.wash.charge.value = this.rig.sorcerer.ember;
      this.root.rotation.y = this.rig.yaw;
      return;
    }
    const peony = this.rig.peony;
    if (peony) {
      this.coats[0].uniforms.autumn.value = v.sorceressSeason === 'autumn';
      const presence = peony.presence(v);
      this.root.visible = presence > 0 && this.coverage > 0;
      this.wash.presence.value = presence;
      this.wash.portal.value.copy(v.pos).y += 1.1;
      this.wash.fade.value = this.coverage;
      this.root.position.copy(v.pos);
      // Slipped away, she keeps no pose: the next one starts where she lands.
      if (presence > 0 && !peony.resting) {
        this.rig.pose(v, dt, dt, time);
        this.root.rotation.y = this.rig.yaw;
      } else peony.reset();
      this.wash.charge.value = peony.power;
      return;
    }
    if (!this.scarf) return;
    // Spawn identity, not awareness: keep the same dye through spring,
    // dissolve and recovery. Refresh even on a held pose if an ID is reused.
    if (this.variant === 'phantom') {
      const snow = v.snowAssassin && v.summonedBy === undefined;
      this.wash.snowAssassin.value = snow ? 1 : 0;
      // Vanishing uses the same clip, but only an attacking arrival announces
      // a leap. Resolve its upper body by 40% of the tell (0.2 s); keep the
      // original presence for visibility, feet, and all gameplay cues.
      const p = v.presence ?? 1;
      this.wash.snowArrival.value =
        snow && v.anim === 'portal' && v.telegraph === 'leap' && p > 0 && p < 1 ? (1 - p) * smoothstep(0, 0.4, p) : 0;
    }
    this.pending += dt;
    const quiet =
      towerTime(v) === undefined &&
      (v.anim === 'idle' || v.anim === 'walk' || v.anim === 'sit' || v.anim === 'drill' || (this.outOfSight && v.anim === 'crouch')) &&
      v.grounded &&
      this.unengaged &&
      !v.exposed &&
      !v.enragedT &&
      !v.phased;
    const fullyPresent = (v.presence ?? 1) === 1 && this.previousPresence === 1;
    // Always pose once for warm-up. Forget the held clip and elapsed time
    // while resting so even an off-beat teleport gets a fresh pose at once.
    if (this.outOfSight && quiet && fullyPresent) {
      this.root.visible = this.scarf.mesh.visible = false;
      this.resting = true;
      this.lastAnim = undefined;
      this.pending = this.clothDebt = 0;
      return;
    }
    if (this.resting) {
      // A short unseen walk can still be within the old planted toe's reach.
      // Drop that world-space constraint, not the clip's stride clock.
      this.rig.releaseFootLocks();
      this.resting = false;
    }
    // A held pose can translate, but a turn needs the live neck socket
    // and scarf history. Even straight movement can drag planted feet.
    const straight = v.yaw === this.lastYaw;
    const planted = this.kind === 'shogun' || this.variant === 'heavy' || this.variant === 'berserker' || this.variant === 'lieutenant';
    if (
      dt > 0 &&
      offBeat &&
      (this.unseen ||
        (quiet &&
          this.lastAnim === v.anim &&
          (!this.omen || !!v.armourCracked === this.rig.guard!.cracked) &&
          straight &&
          (!planted || this.root.position.equals(v.pos)))) &&
      this.pending + this.clothDebt + dt <= (this.unseen || this.distant ? 0.22 : 0.067) &&
      fullyPresent &&
      this.root.position.distanceToSquared(v.pos) <= 0.36
    ) {
      // The scarf is a scene sibling, unlike the pelt. Translate the drawn
      // spline with its knot but retain its simulated world-space history.
      if (this.visibility(v, true, 1)) this.scarf.mesh.position.sub(this.root.position).add(v.pos);
      this.root.position.copy(v.pos);
      this.wash.updraft.value.y = time;
      return;
    }
    this.scarf.still = !this.wash.lineWeight.value && quiet && straight && (v.presence ?? 1) === 1;
    this.lastAnim = quiet ? v.anim : undefined;
    this.lastYaw = v.yaw;
    // Pose and effects consume all elapsed time once. Only cloth carries
    // substep debt; a paused redraw spends neither clock.
    const elapsed = dt > 0 ? this.pending : 0;
    this.pending -= elapsed;
    this.clothDebt += elapsed;
    const clothDt = dt > 0 ? Math.min(0.067, this.clothDebt) : 0;
    this.clothDebt -= clothDt;
    // Only distant quiet ninjas may drop old cloth substeps. Otherwise a
    // slow frame leaves enough debt to defeat the next four-frame cadence.
    if (this.unseen || (this.distant && quiet)) this.clothDebt = Math.min(this.clothDebt, FIXED_DT);
    this.update(v, elapsed, time, clothDt);
    return true;
  }
  constructor(
    readonly kind: CharacterKind,
    readonly variant: Costume | undefined,
    lib: Library,
    bindMesh: T.BufferGeometry,
    g: T.BufferGeometry,
    brush: T.Texture,
    readonly armoured: boolean,
    veil?: T.BufferGeometry,
    readonly guardian = false,
  ) {
    this.rig = new Rig(lib, kind, variant, g);
    if (variant === 'heavy' && armoured) this.skirt = new KnightSkirt();
    this.wash = washes(brush);
    this.coats = veil
      ? (['body', 'line', 'veil'] as const).map((pass) => guardian
        ? cowlPaint(this.wash, this.rig.matrices, pass, this.rig.wisp!.cowl)
        : spectralPaint(this.wash, this.rig.matrices, pass))
      : [false, true].map((hull) => paint(this.wash, this.rig.matrices, hull));
    this.root.name = kind;
    if (kind === 'shogun') {
      // Leave wash.lineWeight alone: scarf rest and run trails read it too.
      this.bossStroke = this.coats[1].uniforms.lineWeight = new StrokeWeight();
      this.bossCoverage = this.coats[1].uniforms.fade = new StrokeWeight();
    }
    if (!this.rig.sorcerer && !this.rig.peony) this.weapon = new WeaponTip();
    if (variant === 'berserker' || variant === 'banditKing') this.cleavers = new CleaverTips();
    if (variant === 'shogun' && armoured) this.waist = new WaistPanels(g, joints);
    this.costumeLine = new T.Mesh(g, this.coats[1]);
    const coat = new T.Mesh(g, this.coats[0]);
    coat.onBeforeRender = learnEye;
    this.root.add(coat, this.costumeLine);
    if (this.rig.sorcerer) {
      for (const m of this.coats) {
        m.defines.SORCERER = 1;
        m.uniforms.pleat = { value: this.rig.sorcerer.robe.offsets };
        m.uniforms.staffPlane = { value: this.rig.sorcerer.robe.staffPlane };
      }
      return;
    }
    if (this.rig.peony) {
      this.coats[0].uniforms.autumn = { value: false };
      for (const m of this.coats) {
        m.defines.PEONY = 1;
        m.uniforms.drape = { value: this.rig.peony.cloth.offsets };
      }
      return;
    }
    if (veil) {
      // No base skin, boots or red ninja scarf under the spectral shroud.
      this.root.add(new T.Mesh(veil, this.coats[2]));
      return;
    }
    if (variant === 'lieutenant') this.hide = new Hide(g);
    if (variant === 'banditKing') {
      this.pelt = new Pelt();
      const fur = paint(this.wash, this.rig.matrices, false);
      fur.defines.PELT = 1;
      fur.uniforms.bases = { value: this.pelt.bases };
      fur.uniforms.axes = { value: this.pelt.axes };
      this.coats.push(fur);
      this.root.add(new T.Mesh(this.pelt.geometry, fur));
    }
    const skin = this.rig.body;
    skin.geometry = bindMesh;
    // A hull shared with the rigid costume flips Three's skinning program
    // key on every draw. Keep the uniforms shared but the materials separate.
    const outline = paint(this.wash, this.rig.matrices, true);
    // Only the crowd's skinned hull gets a separate range. Keep specialists
    // (including the blinking assassin) on the full costume stroke.
    if (kind === 'ninja' && (variant === 'blade' || variant === 'archer' || variant === 'bandit')) {
      this.troopStroke = new StrokeWeight();
      outline.uniforms.lineWeight = this.troopStroke;
      this.troopCoverage = new StrokeWeight();
      outline.uniforms.fade = this.troopCoverage;
    }
    if (this.bossStroke) {
      outline.uniforms.lineWeight = this.bossStroke;
      outline.uniforms.fade = this.bossCoverage!;
    }
    this.coats.push(outline);
    const line = new T.SkinnedMesh(skin.geometry, outline);
    this.bodyLine = line;
    line.bindMode = T.DetachedBindMode;
    line.bind(skin.skeleton, skin.bindMatrix);
    line.boundingSphere = skin.boundingSphere;
    const red = kind === 'ninja' && variant !== 'heavy' && variant !== 'bandit' && variant !== 'berserker' && variant !== 'lieutenant';
    const skinInk = paint(this.wash, this.rig.matrices, false, red);
    skinInk.defines.BASE_SKIN = 1;
    skin.material = skinInk;
    this.coats.push(skinInk);
    if (kind === 'player' || (kind === 'ninja' && wearsJacket(variant))) {
      for (const coat of this.coats) {
        coat.defines.PLAYER_INK = 1;
        if (kind === 'ninja') coat.defines.RIVAL = variant === 'archer' ? 2 : 1;
      }
      this.coats[0].uniforms.stride = this.coats[1].uniforms.stride = { value: 0 };
    }
    if (variant === 'bandit') {
      const hearth = { value: (this.hearth = new T.Vector4(0, 0, 0, 0)) };
      for (const mat of [skinInk, this.coats[0]]) {
        mat.defines.HEARTH = 1;
        mat.uniforms.hearth = hearth;
      }
    }
    // The hanfu and travelling kimono include their own hands and shoes.
    // Keep the UAL skeleton live without drawing the underlying mannequin.
    if (variant === 'wanderer') {
      this.coats[0].defines.WANDERER = 1;
      this.edge = new WandererLight();
      this.root.add(this.edge.mesh);
    } else if (variant !== 'dragonEmpress') this.root.add(skin, line);
    this.scarf = new Scarf(
      this.wash,
      kind === 'player' || variant === 'dragonEmpress',
      kind === 'shogun',
      !!this.rig.guard,
    );
    lightHem(this.scarf.mesh.material, kind === 'player');
    if (variant === 'shogun' && armoured) {
      const omen = { value: (this.omen = new T.Vector3()) };
      const fractureTime = { value: -1 };
      this.coats[0].uniforms.fractureTime = this.coats[1].uniforms.fractureTime = fractureTime;
      for (const m of [this.coats[0], this.coats[1], this.scarf.mesh.material]) {
        m.defines.TEMPLE = 1;
        m.uniforms.omen = omen;
      }
    }
    this.traces = new Traces(brush, red && variant !== 'wanderer');
    this.root.add(this.traces.mesh);
    if (kind !== 'shogun') {
      this.toes = new ToeInk();
      this.root.add(this.toes.mesh);
    }
    if (kind === 'player' || variant === 'phantom' || variant === 'hollowRonin' || variant === 'shogun') {
      this.ribbons = unravel(this.wash);
      this.root.add(this.ribbons);
    }
  }
  mount(scene: T.Scene) {
    scene.add(this.root);
    // Ronin haori tails live in the socket batch and unravel with the spirit.
    if (this.scarf && this.variant !== 'hollowRonin') scene.add(this.scarf.mesh);
  }
  detach() {
    this.root.removeFromParent();
    this.scarf?.mesh.removeFromParent();
  }
  // Only called off scene. Keep mesh, buffer and material identity; no
  // events, borrowed world contacts or animation history cross this boundary.
  renew(lib: Library) {
    this.rig = new Rig(lib, this.kind, this.variant, this.costumeLine.geometry, this.rig);
    for (const coat of this.coats) {
      const u = coat.uniforms;
      u.sockets.value = this.rig.matrices;
      if (u.cowl) u.cowl.value = this.rig.wisp!.cowl;
      if (u.pleat) {
        u.pleat.value = this.rig.sorcerer!.robe.offsets;
        u.staffPlane.value = this.rig.sorcerer!.robe.staffPlane;
      }
      if (u.drape) u.drape.value = this.rig.peony!.cloth.offsets;
      if (u.fractureTime) u.fractureTime.value = -1;
      if (u.stride) u.stride.value = 0;
    }
    this.root.position.setScalar(0);
    this.root.quaternion.identity();
    this.root.visible = true;
    this.plants = this.empressCut = this.lastAnim = undefined;
    this.hitAt = this.spawnThrough = -Infinity;
    this.ghost = this.previousPresence = this.glowHold = this.pending = this.clothDebt = this.lastYaw = 0;
    this.recoveringCover = this.blinking = this.kingRush = this.resting = this.tucked = false;
    const w = this.wash;
    w.fade.value = w.presence.value = w.lineWeight.value = 1;
    w.stealth.value = w.ghost.value = w.charge.value = w.tension.value = w.fury.value = w.secondHalf.value = 0;
    this.omen?.setScalar(0);
    if (this.kind === 'player') this.phasePass(false);
    this.scarf?.reset();
    this.traces?.reset();
    this.toes?.reset();
    this.edge?.reset();
    this.pelt?.reset();
    this.waist?.reset();
    this.hide?.reset();
    if (this.skirt) this.skirt = new KnightSkirt();
  }
  private phasePass(translucent: boolean) {
    if (!this.scarf || this.coats[0].transparent === translucent) return;
    for (let i = 0; i <= this.coats.length; i++) {
      const m = this.coats[i] ?? this.scarf.mesh.material;
      m.transparent = translucent;
      m.depthWrite = !translucent;
      m.needsUpdate = true;
    }
  }
  // Warm the same five materials and program keys as held Phase. Do not
  // advance the veil clock, move the player or simulate a second frame.
  phaseVariant(): WarmVariant {
    let oldGhost = 0;
    let oldPass = false;
    return {
      name: 'player: held Phase (translucent coats)',
      apply: () => {
        oldGhost = this.wash.ghost.value;
        oldPass = this.coats[0].transparent;
        this.wash.ghost.value = 1;
        this.phasePass(true);
      },
      restore: () => {
        this.phasePass(oldPass);
        this.wash.ghost.value = oldGhost;
      },
    };
  }
  private wearsScarf() {
    return this.variant !== 'wanderer' &&
      this.variant !== 'hollowRonin' &&
      this.variant !== 'dragonEmpress' &&
      this.variant !== 'heavy' &&
      this.variant !== 'banditKing' &&
      this.variant !== 'berserker' &&
      this.variant !== 'lieutenant' &&
      this.variant !== 'bandit';
  }
  // A retired figure can have been entirely hidden. Expose even its
  // held-back passes here, except for cloth this costume never draws.
  expose() {
    this.costumeLine.visible = true;
    if (this.bodyLine) this.bodyLine.visible = true;
    if (this.scarf) this.scarf.mesh.visible = this.wearsScarf();
    if (this.traces) this.traces.mesh.visible = true;
    if (this.toes) this.toes.mesh.visible = true;
    if (this.ribbons) this.ribbons.visible = true;
  }
  // Update coverage even between sparse poses. Keep simulating the cloth
  // out of sight, so it has the same history when the player returns.
  private visibility(v: CharacterView, present: boolean, silk: number, dt = 0) {
    const scarf = silk > 0 && this.wearsScarf();
    this.root.visible = present && this.coverage > 0;
    if (this.scarf) this.scarf.mesh.visible = this.root.visible && scarf;
    // Finisher protection covers the entire cut, not a dodge or a hit flash.
    const fallen = this.kind === 'player' && v.anim === 'dead';
    // The portal already cuts away the arriving white ninja. A second
    // stipple would turn his white hood black under the depth outlines.
    const stipple = v.invulnerable && !v.berserk && !this.wash.snowArrival.value;
    const solid = fallen || v.anim === 'finisher' ? 1 : v.hidden ? hiddenFade : stipple ? 0.66 : 1;
    const fade = this.coverage * (solid + (1 - solid) * this.wash.ghost.value);
    // Phase already crossfades each layer's alpha. Don't punch a second set
    // of holes in it on the way to cover. If we came from stippled ink
    // (spawn, Berserk or a dodge), restore those pixels at the wash rate.
    // Both uncovered and washed ink end opaque. If we leave cover before
    // that recovery finishes, keep filling pixels even as the dye reverses.
    const recover = (v.hidden && this.wash.stealth.value > 0) || (this.recoveringCover && fade === 1);
    this.wash.fade.value = recover ? Math.min(1, this.wash.fade.value + (1 - hiddenFade) * dt / coverSeconds) : fade;
    this.recoveringCover = recover && this.wash.fade.value < 1;
    // Even a zero-width hull can cover samples in the skin's dry breaks.
    // Dissolve those last flecks with the existing ordered coverage mask.
    if (this.troopCoverage) this.troopCoverage.value = this.wash.fade.value * this.troopStroke!.value;
    return scarf;
  }
  private update(v: CharacterView, dt: number, time: number, clothDt: number) {
    if (!this.scarf || !this.traces) return;
    // Held Phase reports 0.25 to gameplay, not a quarter-assembled body.
    const heldPhase = this.kind === 'player' && v.phased;
    const fallen = this.kind === 'player' && v.anim === 'dead';
    const ability = this.rig.abilities;
    const departing = ability?.launching;
    const imprint = ability?.blink(v, time) ?? 0;
    if (departing && !ability.launching) this.scarf.detach();
    const origin = ability?.launching ? ability.from : v.pos;
    const presence = fallen || heldPhase ? 1 : imprint || clamp(v.presence ?? 1, 0, 1);
    // Complete the body during the opening stroke. The last stroke of red
    // is the scarf, which continues to unfurl as the entrance closes.
    // The run study keeps the underlying idle/throw pose on a directional
    // Phase. A falling ramp distinguishes it from a spawn starting at zero.
    if (presence === 1) this.blinking = false;
    else if (presence > 0 && presence < this.previousPresence && v.anim !== 'shadowStep') this.blinking = true;
    // The half-health flag arrives on the outgoing, still-solid Ronin.
    // Change dyes under cover of the portal, not when the flag first rises.
    // A rising sample also covers a display that skipped the hidden frames.
    if (this.rig.ronin) {
      if (!v.secondHalf) this.wash.secondHalf.value = 0;
      else if (presence === 0 || presence > this.previousPresence) this.wash.secondHalf.value = 1;
    }
    this.previousPresence = presence;
    const entering = this.kind === 'player' && presence < 1 && !imprint && v.anim !== 'shadowStep' && !this.blinking;
    this.wash.presence.value = entering ? Math.min(1, presence / 0.8) : presence;
    const silk = entering ? smoothstep(0.62, 1, presence) : 1;
    this.scarf.mesh.material.uniforms.unfurl.value = silk;
    if (this.ribbons) {
      this.ribbons.visible = !entering && presence > 0 && presence < 1;
      this.ribbons.material.uniforms.fade.value = this.coverage;
    }
    // A held Phase is not a portal: keep the silhouette, cloth and held
    // weapon registered. Only the directional blink peels the rig apart.
    if (this.kind === 'player') {
      this.ghost = entering || v.anim === 'dead' ? 0 : heldPhase ? 1 : Math.max(0, this.ghost - dt / 0.2);
      this.wash.ghost.value = smoothstep(0, 1, this.ghost);
      // Spawn reports Hidden for the whole first fully present sim step.
      // Several render frames can sample that same step on bare ground.
      // A missed zero can make the first respawn sample look like a blink
      // to the portal effect. Arm on partial presence, not its direction.
      if (presence < 1 && !imprint && v.anim !== 'shadowStep') this.spawnThrough = Infinity;
      else if (this.spawnThrough === Infinity) this.spawnThrough = time;
      const cover =
        time !== this.spawnThrough && !heldPhase && presence === 1 && !v.berserk &&
        !fallen && v.anim !== 'finisher' && v.anim !== 'shadowStep';
      if (!cover) this.recoveringCover = false;
      const ink = this.wash.stealth;
      ink.value = cover ? clamp(ink.value + (v.hidden ? dt : -dt) / coverSeconds, 0, 1) : 0;
      // Depth stipple becomes a field of black edges under the ink pass.
      // Keep depth testing against scenery, but let the paper show through
      // without writing any ghost fragments into the contour depth buffer.
      this.phasePass(this.ghost > 0);
    }
    this.wash.phantom.value = this.variant === 'phantom' ? 1 : 0;
    // Keep the ordinary phantom's clip and sockets. The dye changes in
    // place, including on a recycled ninja ID and throughout both ramps.
    const echo = this.variant === 'phantom' && v.summonedBy !== undefined;
    this.wash.echo.value = echo ? 1 : 0;
    this.wash.spectral.value = this.variant === 'hollowRonin' && !v.exposed ? 1 : 0;
    const floating = this.variant === 'dragonEmpress';
    this.wash.updraft.value.set(0, time);
    const stride = this.coats[0].uniforms.stride;
    if (stride) {
      const speed2 = v.vel.x * v.vel.x + v.vel.z * v.vel.z;
      const moving = v.anim === 'run' || (this.kind === 'ninja' && v.anim === 'sprint');
      stride.value = moving ? smoothstep(9, 49, speed2) : 0;
    }
    if (this.variant === 'banditKing') {
      // Recovery has no attack tag. Keep the rush through its own recovery
      // only: other attacks still show rage even as the King catches breath.
      if (v.anim !== 'recover') this.kingRush = v.anim === 'rush';
      const open = v.anim === 'stagger' || (v.anim === 'recover' && this.kingRush);
      this.wash.fury.value = !open && (v.hp < 0.33 * v.maxHp || this.kingRush || v.telegraph === 'rush') ? 1 : 0;
    }
    this.wash.portal.value.set(origin.x, origin.y + 1.05, origin.z);
    const present = fallen || (presence > 0 && !(v.anim === 'dead' && v.animTime > 3));
    const scarf = this.visibility(v, present, silk, dt);
    if (!present) return;
    this.rig.pose(v, dt, clothDt, time);
    this.skirt?.update(this.rig.parts, dt, this.rig.heavy?.stomp);
    if (this.rig.starCatch !== undefined && !this.edge) {
      this.edge = new WandererLight();
      this.edge.mesh.name = 'star-catch';
      this.root.add(this.edge.mesh);
    }
    this.edge?.update(v, this.rig, dt, this.coverage * presence);
    if (floating) this.wash.updraft.value.x = this.rig.silks!.wind;
    this.pelt?.update(this.rig, v, dt, time, clothDt);
    this.waist?.update(this.rig.parts, dt);
    this.root.position.copy(origin);
    this.root.rotation.y = this.rig.yaw;
    this.hide?.update(this.rig.parts, dt);
    this.wash.charge.value =
      v.anim === 'chargeWindup'
        ? v.charge
        : this.rig.guard && (v.anim === 'cast' || v.telegraph === 'fire')
          ? v.anim === 'cast'
            ? 1 - smoothstep(0.54, 1, v.animProgress)
            : smoothstep(0.08, 0.83, Math.max(v.charge, v.animProgress))
          : 0;
    if (this.omen) {
      // A rush is not rage. Drain neither timer here: a break clears the
      // effects on its first frame, including from mid-flight or mid-cut.
      const alive = v.anim !== 'dead';
      const rage = alive && (v.enragedT ?? 0) > 0;
      this.coats[0].uniforms.fractureTime.value = this.rig.guard!.fractureTime;
      this.omen.set(time, alive ? 0.8 + 0.2 * this.rig.guard!.breath : 0, rage ? 1 : 0);
      if (v.castPhase) {
        const t = v.castT ?? 0;
        this.wash.charge.value =
          v.castPhase === 'rise'
            ? 0.4 * t
            : v.castPhase === 'charge'
              ? 0.4 + 0.6 * t
              : v.castPhase === 'land'
                ? 1 - t
                : 1;
      }
    }
    // Pick out the raised edge for the entire tell. A cancelled echo
    // loses its signal before the last brushstrokes have dissolved.
    if (echo && v.anim === 'windup' && presence === 1) this.wash.charge.value = 0.55 + 0.45 * v.animProgress;
    this.wash.tension.value = this.variant === 'archer' && drawingBow(v) ? smoothstep(0.65, 0.83, v.animProgress) : 0;
    this.neck
      .set(0, 0, this.kind === 'shogun' && (!this.variant || this.variant === 'shogun') ? -0.52 : -0.24)
      .applyMatrix4(this.rig.parts.neck.matrixWorld)
      .applyQuaternion(this.root.quaternion)
      .add(this.root.position);
    if (scarf) {
      this.scarf.turnLag = this.rig.guard?.active ? this.rig.guard.cloth : 0;
      const plane = fallen && v.grounded ? this.rig.fall?.plane : undefined;
      if (plane) this.neck.addScaledVector(plane.normal, Math.max(0, 0.11 - plane.distanceToPoint(this.neck)));
      this.scarf.update(v, this.neck, this.rig.yaw, clothDt, time, plane, ability?.roarAge);
    }
    this.traces.update(v, this.rig, this.root, time, this.wash.lineWeight);
    if (this.coverage < 1) this.traces.mesh.material.uniforms.strength.value *= this.coverage;
    this.toes?.update(v, this.rig, this.root, time, this.wash.lineWeight);
    if (presence < 1 || this.ghost > 0.5) {
      this.traces.mesh.visible = false;
      if (this.toes) this.toes.mesh.visible = false;
    }
  }
  dispose() {
    this.root.removeFromParent();
    this.rig.dispose();
    this.pelt?.geometry.dispose();
    this.snowPool?.geometry.dispose();
    this.snowPool?.material.dispose();
    this.scarf?.dispose();
    this.traces?.dispose();
    this.edge?.dispose();
    this.toes?.dispose();
    this.ribbons?.geometry.dispose();
    this.ribbons?.material.dispose();
    this.coats.forEach((m) => m.dispose());
  }
}

function throwingStar() {
  const star = new T.Shape();
  for (let i = 0; i < 4; i++) {
    const a = (Math.PI / 2) * i,
      x = Math.cos(a),
      y = Math.sin(a);
    if (!i) star.moveTo(0.171, 0);
    else star.lineTo(0.171 * x, 0.171 * y);
    star.lineTo(0.051 * x - 0.034 * y, 0.051 * y + 0.034 * x);
    star.lineTo(0.041 * x - 0.078 * y, 0.041 * y + 0.078 * x);
  }
  star.closePath();
  star.holes.push(new T.Path().absarc(0, 0, 0.022, 0, 2 * Math.PI, true));
  return new T.ExtrudeGeometry(star, { depth: 0.014, bevelEnabled: false });
}

// One entry per *additional* figure expected, never an actor id. An
// untagged shogun is the legacy guard, not the named temple master.
export interface UpcomingCharacter {
  kind: CharacterKind;
  variant?: Costume;
  armoured?: boolean;
  guardian?: boolean;
}
function costumeOf(key: UpcomingCharacter) {
  return key.variant ?? (key.kind === 'ninja' ? 'blade' : undefined);
}
function matches(a: UpcomingCharacter, b: UpcomingCharacter) {
  return a.kind === b.kind && costumeOf(a) === costumeOf(b) &&
    !!a.armoured === !!b.armoured && !!a.guardian === !!b.guardian;
}
interface Slot extends UpcomingCharacter {
  actor?: ActorInk;
  used?: boolean;
  uploaded?: T.WebGLRenderer;
}
function newSlot(key: UpcomingCharacter): Slot {
  return { kind: key.kind, variant: costumeOf(key), armoured: key.armoured, guardian: key.guardian };
}
function preparedFor(slot: Slot, renderer?: T.WebGLRenderer) {
  return slot.actor && !slot.used && (!renderer || slot.uploaded === renderer);
}

export class InkCharacterRenderer implements CharacterRenderer {
  private scene!: T.Scene;
  private sample?: GroundSampler;
  setGroundSampler(sample: GroundSampler) {
    this.sample = sample;
  }
  private brush = brushTexture();
  private actors = new Map<number, ActorInk>();
  private readonly weaponTips = new Map<number, WeaponTip>();
  private readonly cleaverTips = new Map<number, CleaverTips>();
  private readonly snowContacts = new Map<number, readonly SnowContact[]>();
  private shapes = new Map<string, T.BufferGeometry>();
  private stars = new Map<number, T.Group>();
  // Avoid rebuilding a Set (and destructuring a Map entry per enemy)
  // every frame. A sync stamp also works for repeated paused redraws.
  private stamp = 0;
  private retire = (actor: ActorInk, id: number) => {
    if (actor.seen !== this.stamp) this.discard(actor, id);
  };
  private discard(actor: ActorInk, id: number) {
    const slot = this.reserve.find(s => !s.actor && matches(actor, s));
    if (slot) {
      actor.detach();
      slot.actor = actor;
      slot.used = true;
    } else actor.dispose();
    this.actors.delete(id);
    this.weaponTips.delete(id);
  }
  private reserve: Slot[] = [];
  private stage?: { scene: T.Scene; camera: T.Camera; target: T.WebGLRenderTarget };
  private shape(kind: CharacterKind, variant?: Costume, armoured = false) {
    const key = `${kind}:${variant ?? ''}:${armoured}`;
    const shape = this.shapes.get(key) ?? model(kind, variant, armoured);
    this.shapes.set(key, shape);
    return shape;
  }
  private build({ kind, variant, armoured = false, guardian = false }: UpcomingCharacter) {
    const shape = guardian ? this.cowl(false) : this.shape(kind, variant, armoured);
    const veil = guardian ? this.cowl(true) : variant === 'wisp' ? this.wispVeil() : undefined;
    const actor = new ActorInk(kind, variant, this.library!, this.bindMesh, shape, this.brush, armoured, veil, guardian);
    if (kind === 'player') {
      // The load-time exposure pass draws hidden children. Use the real
      // cleaver geometry and iron program, never a projectile-pool entry.
      const warm = new T.Mesh(this.thrownCleaver(), this.iron);
      warm.name = 'cleaver-warm';
      warm.visible = false;
      actor.root.add(warm);
      // (and the dart with its smear: the first one thrown in a fight brought two materials nothing else has)
      const dart = new T.Group().add(new T.Mesh(this.dart, this.black), new T.Mesh(this.smear, this.wash));
      dart.name = 'dart-warm';
      dart.visible = false;
      actor.root.add(dart);
    }
    return actor;
  }
  /** Loading veil only, after ready: pay the first costume build and GPU
   * upload once per distinct arrival. Use the ordinary reserve so an early
   * wave can take these exact actors, not a second cache of warm-up dummies. */
  warmFirstOfKind(needed: readonly UpcomingCharacter[], renderer: T.WebGLRenderer) {
    if (!this.library) return;
    for (const key of needed) {
      let slot = this.reserve.find(s => matches(s, key));
      if (!slot) {
        slot = newSlot(key);
        this.reserve.push(slot);
      }
      if (preparedFor(slot, renderer)) continue;
      this.prepareSlot(slot, renderer);
      this.holdPrograms(slot.actor!, renderer);
    }
  }
  /** `prepare` may dispose these figures again, and a program goes with the last material that uses it: the next one of its kind
   *  compiled it anew in the middle of a fight. So one copy of each material stays for good, compiled for the game's own picture
   *  (its lights are part of what picks a program) and for `upload`'s scene, which has none. */
  private holdPrograms(actor: ActorInk, renderer: T.WebGLRenderer) {
    const held = new T.Group(), { scene, camera, target } = this.stage!;
    actor.root.traverse((o) => {
      const { geometry, material } = o as T.Mesh;
      if (!(material instanceof T.ShaderMaterial)) return;
      const copy = material.clone();
      copy.uniforms = material.uniforms;
      copy.onBeforeCompile = material.onBeforeCompile;
      copy.customProgramCacheKey = material.customProgramCacheKey;
      // (skinned or not is part of it as well: the archer's body and outline are)
      held.add(o instanceof T.SkinnedMesh ? new T.SkinnedMesh(geometry, copy) : new T.Mesh(geometry, copy));
      this.heldInk.push(copy);
    });
    const previous = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), mip = renderer.getActiveMipmapLevel();
    try {
      renderer.setRenderTarget(target); // (a target as such is part of it too: the post draws into one)
      renderer.compile(held, camera, this.scene);
      renderer.compile(held, camera, scene);
    } finally {
      renderer.setRenderTarget(previous, face, mip);
    }
  }
  private readonly heldInk: T.ShaderMaterial[] = [];
  private prepareSlot(slot: Slot, renderer?: T.WebGLRenderer) {
    if (!slot.actor) slot.actor = this.build(slot);
    else if (slot.used) slot.actor.renew(this.library!);
    slot.used = false;
    slot.actor.rig.prepare();
    if (renderer) this.upload(slot.actor, renderer);
    slot.uploaded = renderer;
  }
  /** After drawing, once per picture until true. Each call prepares at
   * most one spare. Replace the list for a new wave; [] releases the lot.
   * Early arrivals use whatever is ready, then the usual synchronous path. */
  prepare(needed: readonly UpcomingCharacter[], renderer?: T.WebGLRenderer): boolean {
    const old = this.reserve;
    if (old.length !== needed.length || old.some((s, i) => !matches(s, needed[i]))) {
      // Reconcile as a multiset: keep actual figures before empty slots,
      // even when the next wave lists its archers in a different order.
      this.reserve = needed.map(key => {
        const i = old.findIndex(s => s.actor && matches(s, key));
        return i >= 0 ? old.splice(i, 1)[0] : newSlot(key);
      });
      for (const s of old) s.actor?.dispose();
    }
    if (!this.reserve.length) {
      this.stage?.target.dispose();
      this.stage = undefined;
      return true;
    }
    if (!this.library) return false;
    let prepared = false;
    for (const slot of this.reserve) {
      if (preparedFor(slot, renderer)) continue;
      if (prepared) return false;
      this.prepareSlot(slot, renderer);
      prepared = true;
    }
    return true;
  }
  // Three allocates a bone texture and the actor-local ribbon buffers only
  // on a real draw. Use a private one-pixel target, NEVER the gameplay
  // scene (not even an invisible child). No synthetic sync or pose tick.
  private upload(actor: ActorInk, renderer: T.WebGLRenderer) {
    const { scene, camera, target } = this.stage ??= {
      scene: new T.Scene(), camera: new T.OrthographicCamera(-5, 5, 5, -5, -10, 10),
      target: new T.WebGLRenderTarget(1, 1, { depthBuffer: false }),
    };
    scene.fog = this.scene.fog;
    const previous = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), mip = renderer.getActiveMipmapLevel();
    const autoReset = renderer.info.autoReset;
    actor.expose();
    actor.mount(scene);
    try {
      renderer.info.autoReset = false;
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
    } finally {
      actor.detach();
      renderer.info.autoReset = autoReset;
      renderer.setRenderTarget(previous, face, mip);
    }
  }
  private projectileIDs = new Set<number>();
  private star = throwingStar();
  private arrow = arrowGeometry();
  private axe?: T.BufferGeometry;
  private releaseTime = -Infinity;
  private releaseRotation = new T.Quaternion();
  private releaseCenter = new T.Vector3();
  private releaseBasis = new T.Matrix4();
  private localRotation = new T.Quaternion();
  private iron = new T.MeshBasicMaterial({ vertexColors: true });
  private readonly wispWarm: T.ShaderMaterial[] = [];
  private cowl(veil: boolean) {
    const key = veil ? 'cowl-veil' : 'cowl';
    const shape = this.shapes.get(key) ?? emptyCowl(veil);
    this.shapes.set(key, shape);
    return shape;
  }
  private wispVeil() {
    let veil = this.shapes.get('wisp-veil');
    if (!veil) {
      const b = new Brush();
      vapor(b);
      veil = b.geometry();
      this.shapes.set('wisp-veil', veil);
    }
    return veil;
  }
  warmVariants(): WarmVariant[] {
    const variants: WarmVariant[] = [];
    for (const actor of this.actors.values()) {
      if (actor.kind === 'player') variants.push(actor.phaseVariant());
      // No Wisp spawns until the Ronin's second half. Expose its three
      // programs and both buffers at boot, just like the thrown cleaver.
      if (actor.variant === 'hollowRonin' && !this.wispWarm.length) {
        const warm = new T.Group();
        warm.name = 'wisp-warm';
        warm.visible = false;
        const shape = this.shape('ninja', 'wisp');
        const wash = washes(this.brush);
        const matrices = actor.rig.matrices.map(() => new T.Matrix4());
        for (const pass of ['body', 'line', 'veil'] as const) {
          const geometry = pass === 'veil' ? this.wispVeil() : shape;
          const material = spectralPaint(wash, matrices, pass);
          this.wispWarm.push(material);
          warm.add(new T.Mesh(geometry, material));
        }
        actor.root.add(warm);
      }
    }
    return variants;
  }
  private thrownCleaver() {
    if (!this.axe) {
      const b = new Brush();
      butcher(b);
      const g = b.geometry().translate(0, -0.068, -0.54);
      const dyes = g.getAttribute('swatch');
      const colors = new T.BufferAttribute(new Float32Array(dyes.count * 3), 3);
      const c = new T.Color();
      for (let i = 0; i < dyes.count; i++) {
        const k = dyes.getY(i);
        c.setHex(k === 5 ? 0xffe7be : k === 11 ? 0xa86b37 : k === 12 ? 0x48404a : 0x171217);
        colors.setXYZ(i, c.r, c.g, c.b);
      }
      this.axe = g.setAttribute('color', colors);
    }
    return this.axe;
  }
  private dart = new T.OctahedronGeometry(1).scale(0.063, 0.025, 0.204);
  private smear = new T.ConeGeometry(0.073, 0.72, 6).rotateX(-Math.PI * 0.5).translate(0, 0, -0.36);
  private black = new T.MeshBasicMaterial({ color: 0x100e13 });
  private red = new T.MeshBasicMaterial({ color: 0x971111 });
  private wash = new T.MeshBasicMaterial({ color: 0x301c1a, transparent: true, depthWrite: false, opacity: 0.26 });
  private axis = new T.Vector3(0, 0, 1);
  private dir = new T.Vector3();
  private library?: Library;
  private bindMesh = new T.BufferGeometry();
  private generation = 0;
  ready?: Promise<void>;
  // World lamps are attached before character init. Keep references, not a
  // frozen light sample: the shared lamp follows the nearest animated fire.
  private hearths: T.PointLight[] = [];
  private lamps: T.PointLight[] = [];
  private lampPosition = new T.Vector3();
  private light(out: T.Vector4, v: CharacterView) {
    out.w = 0;
    this.nearestLight(this.hearths, out, v);
    if (!out.w) this.nearestLight(this.lamps, out, v);
  }
  private nearestLight(lights: T.PointLight[], out: T.Vector4, v: CharacterView) {
    let nearest = Infinity;
    for (let i = 0; i < lights.length; i++) {
      const lamp = lights[i];
      if (!lamp.visible || lamp.intensity <= 0 || !lamp.parent) continue;
      const { x, y, z } = lamp.getWorldPosition(this.lampPosition);
      const d2 = (x - v.pos.x) ** 2 + (y - v.pos.y - 0.7) ** 2 + (z - v.pos.z) ** 2;
      const radius = lamp.distance || 5;
      if (d2 >= nearest || d2 >= radius * radius) continue;
      nearest = d2;
      out.set(x, y, z, Math.min(1.25, (lamp.intensity * 3.125) / (radius * radius)) * (1 - d2 / (radius * radius)));
    }
  }
  init(scene: T.Scene) {
    this.publishScarf();
    this.scene = scene;
    scene.userData.weaponTips = this.weaponTips;
    scene.userData.cleaverTips = this.cleaverTips;
    scene.userData.snowContacts = this.snowContacts;
    scene.userData.sorceressWards = this.wards;
    this.hearths.length = this.lamps.length = 0;
    scene.traverse((o) => {
      if (o instanceof T.PointLight) (o.name === 'hearth-light' ? this.hearths : this.lamps).push(o);
    });
    const generation = ++this.generation;
    this.ready = acquireLibrary().then((lib) => {
      if (this.generation !== generation) return releaseLibrary(lib);
      if (this.library) releaseLibrary(this.library);
      this.library = lib;
      // Share the immutable CPU attributes, not Three's geometry disposal
      // listeners. Closing a portrait must release its own GL buffers now,
      // even if the gameplay renderer remains alive for the whole session.
      this.bindMesh.setIndex(lib.skin.index);
      for (const key in lib.skin.attributes) this.bindMesh.setAttribute(key, lib.skin.attributes[key]);
    });
  }
  private lastSync = 0;
  private offFire?: () => void;
  private offStep?: () => void;
  private offHit?: () => void;
  private offSwipe?: () => void;
  private offRespawn?: () => void;
  attach(events: EventBus<GameEvents>, eventTime?: () => number) {
    this.offFire?.();
    this.offStep?.();
    this.offHit?.();
    this.offSwipe?.();
    this.offRespawn?.();
    // Unbeaten groups can be replaced between syncs with the same spawn IDs.
    this.offRespawn = events.on('playerRespawn', () => {
      this.cleaverTips.clear();
      this.snowContacts.clear();
      for (const [id, actor] of this.actors) {
        if (actor.variant === 'shogun' && actor.armoured) {
          this.discard(actor, id);
          continue;
        }
        actor.plants?.reset();
        actor.rig.abilities?.breath.reset();
        if (actor.variant !== 'berserker' && actor.variant !== 'lieutenant' &&
            !(actor.variant === 'heavy' && actor.armoured)) continue;
        this.discard(actor, id);
      }
    });
    // The game can give us the exact end of this step, even when scaled.
    // Event-only viewers assume the first fixed tick since their last pose.
    this.offHit = events.on('hit', (e) => {
      const actor = this.actors.get(e.targetId);
      if (actor) actor.hitAt = eventTime?.() ?? this.lastSync + FIXED_DT;
    });
    this.offSwipe = events.on('swipe', (e) => {
      const actor = this.actors.get(e.ownerId);
      if (actor?.variant === 'dragonEmpress') actor.empressCut = e.comboIndex;
      actor?.rig.swipe(e);
    });
    this.offFire = events.on('abilityUsed', (e) =>
      this.actors.get(e.ownerId)?.rig.abilities?.use(e, eventTime?.() ?? this.lastSync + FIXED_DT),
    );
    this.offStep = events.on('teleport', (e) => {
      if (e.phase === 'vanish') this.actors.get(e.actorId)?.rig.abilities?.vanish(e);
    });
    this.offSorcererReset?.();
    this.offSorcererReset = events.on('playerRespawn', () => {
      this.palms.clear();
      this.sorcererTips.clear();
      this.wards.clear();
      for (const [id, actor] of this.actors) {
        if (!actor.rig.sorcerer && !actor.rig.peony) continue;
        this.discard(actor, id);
      }
    });
  }
  // Borrowed by swipe VFX for this sync only. Rig matrices are actor-local
  // even after IK; the scene graph won't update the root until render.
  private readonly masterBlade = {
    id: 0,
    time: 0,
    grip: new T.Vector3(),
    tip: new T.Vector3(),
    inkTip: new T.Vector3(),
  };
  private clearBlade() {
    if (this.scene?.userData.masterBlade === this.masterBlade) this.scene.userData.masterBlade = undefined;
  }
  // World reads after sync. Borrow the live chain; only change the binding
  // when the displayed scarf changes (including the blank beat of a Step).
  private publishedScarf?: Scarf;
  private publishScarf(scarf?: Scarf) {
    if (scarf === this.publishedScarf) return;
    if (scarf) forestScarf.set(this.scene, { points: scarf.points, halfWidth: scarf.mesh.material.uniforms.width.value });
    else if (forestScarf.get(this.scene)?.points === this.publishedScarf?.points) forestScarf.delete(this.scene);
    this.publishedScarf = scarf;
  }
  private offSorcererReset?: () => void;
  private readonly breathPalm = new T.Vector3();
  private readonly palms = new Map<number, T.Vector3>();
  private readonly sorcererTips = new Map<number, T.Vector3>();
  private readonly wards = new Map<number, PeonyWard>();
  private lodFrame = 0;
  private readonly view = new T.Frustum();
  private readonly viewMatrix = new T.Matrix4();
  private readonly body = new T.Sphere(new T.Vector3(), 5.5); // (his scarf too)
  private outside(v: CharacterView) {
    if (!eye) return false;
    this.body.center.set(v.pos.x, v.pos.y + 1, v.pos.z);
    return !this.view.intersectsSphere(this.body);
  }
  sync(views: readonly CharacterView[], dt: number, time: number) {
    this.lastSync = time;
    if (eye) {
      eye.updateMatrixWorld();
      this.view.setFromProjectionMatrix(this.viewMatrix.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse), eye.coordinateSystem, eye.reversedDepth);
    }
    if (this.scene?.userData.breathPalm === this.breathPalm) this.scene.userData.breathPalm = undefined;
    this.palms.clear();
    this.sorcererTips.clear();
    this.wards.clear();
    this.cleaverTips.clear();
    this.snowContacts.clear();
    this.clearBlade();
    if (!this.library) return;
    this.stamp++;
    let swept = false;
    if (dt > 0) this.lodFrame++;
    let player: CharacterView | undefined;
    let scarf: Scarf | undefined;
    for (let i = 0; i < views.length; i++) {
      if (views[i].kind === 'player') {
        player = views[i];
        break;
      }
    }
    for (let i = 0; i < views.length; i++) {
      const v = views[i];
      let actor = this.actors.get(v.id);
      const variant = v.kind === 'shogun' ? v.boss : v.kind === 'ninja' ? (v.ninjaClass ?? 'blade') : undefined;
      const temple = variant === 'shogun' && v.height > 2;
      const armoured = temple || (variant === 'heavy' && v.guard !== undefined);
      // The tomb guardian retains maxHp 3 even on its final life. A summoned
      // Paper Vow has maxHp 1, including when it inherits a recycled actor id.
      const guardian = variant === 'wisp' && v.maxHp === 3;
      if (!actor || actor.kind !== v.kind || actor.variant !== variant || actor.armoured !== armoured || actor.guardian !== guardian) {
        // A whole wave can change between pictures. Only on arrival,
        // free outgoing figures before looking for a matching spare.
        if (!swept && this.reserve.length) {
          for (let j = i; j < views.length; j++) {
            const live = this.actors.get(views[j].id);
            if (live) live.seen = this.stamp;
          }
          this.actors.forEach(this.retire);
          swept = true;
        }
        if (actor) this.discard(actor, v.id);
        const key = { kind: v.kind, variant, armoured, guardian };
        const slot = this.reserve.find(s => s.actor && !s.used && matches(s, key)) ??
          this.reserve.find(s => s.actor && matches(s, key));
        actor = slot?.actor ?? this.build(key);
        if (slot) {
          if (slot.used) actor.renew(this.library); // arrived before the next prepare
          slot.actor = slot.uploaded = undefined;
        }
        actor.mount(this.scene);
        this.actors.set(v.id, actor);
      }
      actor.seen = this.stamp;
      if (actor.hearth) this.light(actor.hearth, v);
      // Aim at the displayed opener, not the standing height restored on
      // the kill tick. The receiver remembers it regardless of sync order.
      if (v.anim === 'finisher') {
        actor.rig.lowCut = false;
        for (let j = 0; j < views.length; j++) {
          const target = views[j];
          if (target.anim !== 'finished') continue;
          actor.rig.lowCut = this.actors.get(target.id)?.rig.downed ?? false;
          break;
        }
      }
      actor.rig.groundSampler = this.sample;
      actor.rig.heavy?.watch(v, player);
      const breath = actor.rig.abilities?.breath;
      if (breath) breath.charge = this.scene.userData.fireCharge;
      const every = actor.cadence(v, player, this.outside(v));
      // Never stagger the members of a practising rank by actor ID. Share
      // the pose solve, and at distance hold at most one frame together.
      const offBeat = v.anim === 'drill' ? every > 1 && this.lodFrame % 2 !== 0 : (this.lodFrame + v.id) % every !== 0;
      const posed = actor.sync(v, dt, time, offBeat);
      if (breath?.charge?.holding && v.anim === 'cast' && v.aim && actor.root.visible && v.hp > 0) {
        // The actual palm, not a nominal shoulder offset. Charge growth is
        // vertical even while the wrist turns over on the way up.
        this.breathPalm.set(0, 0.09, 0).applyMatrix4(actor.rig.parts.handL.matrixWorld)
          .applyQuaternion(actor.root.quaternion).add(actor.root.position);
        const radius = 0.1 + 0.07 * (breath.charge.level - 1);
        this.breathPalm.y += 0.026 + radius;
        this.scene.userData.breathPalm = this.breathPalm;
      }
      actor.trimBossLines(dt);
      if (actor.rig.sorcerer) {
        const data = this.scene.userData;
        data.sorcererPalette = 'ochre';
        data.sorcererPalms = this.palms;
        data.sorcererTips = this.sorcererTips;
        if (actor.root.visible && v.hp > 0 && v.anim !== 'dead' && !v.hidden) {
          const { position, quaternion } = actor.root;
          const { palm, tip } = actor.rig.sorcerer;
          this.palms.set(v.id, palm.applyQuaternion(quaternion).add(position));
          if (actor.rig.sorcerer.staffVisible)
            this.sorcererTips.set(v.id, tip.applyQuaternion(quaternion).add(position));
        }
        continue;
      }
      if (dt > 0) {
        if (!actor.root.visible) actor.plants?.reset();
        else if (posed) {
          // Simulation time is frozen during the rush. Deduplicate the three boot strikes on the shot clock.
          (actor.plants ??= new FootPlants()).sample(v, towerTime(v) ?? time, actor.root, actor.rig, this.snowContacts);
        }
      }
      if (v === player && actor.scarf?.mesh.visible) scarf = actor.scarf;
      if (actor.rig.peony) {
        // Kept while her ward is down: the lights and the mend still need it.
        if (actor.root.visible && v.hp > 0 && v.anim !== 'dead')
          this.wards.set(v.id, actor.rig.peony.publish(actor.rig, actor.root));
        continue;
      }
      if (v.boss === 'shogun' && actor.root.visible) {
        const { quaternion, position } = actor.root;
        const { sword, offhand } = actor.rig.parts;
        const blade = this.masterBlade;
        blade.id = v.id;
        blade.time = time;
        blade.grip.setFromMatrixPosition(sword.matrixWorld).applyQuaternion(quaternion).add(position);
        blade.tip.set(0, 0, masterPointZ).applyMatrix4(sword.matrixWorld).applyQuaternion(quaternion).add(position);
        if (blade.inkTip.setFromMatrixColumn(offhand.matrixWorld, 2).lengthSq() > 0)
          blade.inkTip.set(0, 0, 1).applyMatrix4(offhand.matrixWorld).applyQuaternion(quaternion).add(position);
        else blade.inkTip.copy(blade.tip);
        this.scene.userData.masterBlade = blade;
      }
      if (v.boss === 'banditKing' && v.telegraph === 'throw' && v.animProgress > 0.85) {
        this.releaseTime = time;
        this.releaseCenter
          .set(0, 0.068, 0.54)
          .applyMatrix4(actor.rig.parts.sword.matrixWorld)
          .applyQuaternion(actor.root.quaternion)
          .add(actor.root.position);
        this.releaseRotation
          .setFromRotationMatrix(this.releaseBasis.extractRotation(actor.rig.parts.sword.matrixWorld))
          .premultiply(actor.root.quaternion);
      }
      // The first swipe can still be labelled windup for one tick when the
      // fixed clock falls just short of 0.5 s. Only reset on a fresh tell.
      if (v.anim !== 'attack' && v.anim !== 'recover' && !(v.anim === 'windup' && v.comboIndex === 1))
        actor.empressCut = undefined;
      if ((v.kind !== 'player' || v.anim === 'chargeWindup') && actor.weapon?.sample(v, actor.rig, actor.root, time, actor.empressCut))
        this.weaponTips.set(v.id, actor.weapon);
      else this.weaponTips.delete(v.id);
      if (actor.cleavers && actor.root.visible && !v.hidden && v.hp > 0 &&
          (v.anim === 'rush' || (v.anim === 'windup' && v.telegraph === 'rush')) &&
          actor.cleavers.sample(actor, time)) this.cleaverTips.set(v.id, actor.cleavers);
    }
    // Last, so that lights and marks taken from the poses above stay as they were.
    const behind = this.scene?.userData.behindHill as ((id: number, pos: CharacterView['pos'], eye: T.Vector3) => boolean) | undefined;
    if (behind && eye && !eye.userData.overview)
      for (const v of views) {
        const actor = v.kind === 'player' ? undefined : this.actors.get(v.id);
        if (actor?.root.visible && behind(v.id, v.pos, eye.position)) actor.tuck();
      }
    this.publishScarf(scarf);
    if (this.actors.size > views.length) this.actors.forEach(this.retire);
  }
  syncProjectiles(ps: readonly ProjectileView[], _dt: number, time: number) {
    const seen = this.projectileIDs;
    seen.clear();
    for (const p of ps) {
      if (p.kind === 'fireBolt') continue; // Ink ball and smoke are both VFX-owned.
      if (p.kind === 'light') continue; // So are the Sorceress's lights: never a red star.
      seen.add(p.id);
      let g = this.stars.get(p.id);
      if (!g) {
        g = new T.Group();
        g.add(new T.Mesh(this.star, p.owner === 'enemy' ? this.red : this.black), new T.Mesh(this.smear, this.wash));
        this.stars.set(p.id, g);
        this.scene.add(g);
      }
      g.position.copy(p.pos);
      const arrow = p.kind === 'arrow';
      // Stuck arrows carry a 1 mm/s direction hint, not motion. They can
      // first enter the scene after impact, without a previous flight pose.
      if (this.dir.copy(p.vel).lengthSq() > (p.stuck && arrow ? 0 : 0.001))
        g.quaternion.setFromUnitVectors(this.axis, this.dir.normalize());
      const body = g.children[0] as T.Mesh;
      if (p.kind === 'cleaver') {
        body.geometry = this.thrownCleaver();
        body.material = this.iron;
        // The projectile factory only advances spin for shuriken. Bank the
        // tumbling plane toward the target so even the end-on view shows
        // the broad edge, not a stationary sliver. Use simulation time.
        if (!g.userData.launch && time - this.releaseTime < 0.1 && time >= this.releaseTime) {
          g.userData.launch = this.releaseRotation.clone();
          // The first projectile view has already integrated a tick. Ease
          // out that displacement, not the projectile's subsequent travel.
          g.userData.offset = this.releaseCenter.clone().sub(g.position);
          g.userData.start = time;
          this.releaseTime = -Infinity;
        }
        const age = time - (g.userData.start ?? 0);
        const turn = p.spin || (p.stuck ? 0 : age * 19);
        body.rotation.set(turn, 0.78, 0.35, 'ZYX');
        if (g.userData.launch && age < 0.105 && !p.stuck) {
          g.position.addScaledVector(g.userData.offset, 1 - smoothstep(0, 0.105, age));
          this.localRotation.copy(g.quaternion).invert().multiply(g.userData.launch);
          body.quaternion.slerp(this.localRotation, 1 - smoothstep(0, 0.105, age));
        }
        g.children[1].visible = false;
        continue;
      }
      const dart = p.kind === 'kunai' || arrow;
      body.geometry = arrow ? this.arrow : dart ? this.dart : this.star;
      body.material = p.owner === 'enemy' ? this.red : this.black;
      if (!p.stuck || g.children[1].visible || dart)
        body.rotation.set(dart ? 0 : p.stuck ? 1.28 : 0.38, 0, arrow ? 0 : p.spin, 'ZXY');
      g.children[1].visible = !p.stuck && !arrow;
    }
    for (const [id, g] of this.stars)
      if (!seen.has(id)) {
        g.removeFromParent();
        this.stars.delete(id);
      }
  }
  dispose() {
    this.publishScarf();
    if (this.scene?.userData.breathPalm === this.breathPalm) delete this.scene.userData.breathPalm;
    this.clearBlade();
    this.offFire?.();
    this.offStep?.();
    this.offHit?.();
    this.offSwipe?.();
    this.palms.clear();
    this.sorcererTips.clear();
    this.offSorcererReset?.();
    this.wards.clear();
    if (this.scene?.userData.sorceressWards === this.wards) delete this.scene.userData.sorceressWards;
    if (this.scene?.userData.sorcererTips === this.sorcererTips) delete this.scene.userData.sorcererTips;
    if (this.scene?.userData.sorcererPalms === this.palms) {
      delete this.scene.userData.sorcererPalms;
      delete this.scene.userData.sorcererPalette;
    }
    this.offRespawn?.();
    this.snowContacts.clear();
    if (this.scene?.userData.snowContacts === this.snowContacts) delete this.scene.userData.snowContacts;
    this.cleaverTips.clear();
    if (this.scene?.userData.cleaverTips === this.cleaverTips) delete this.scene.userData.cleaverTips;
    this.weaponTips.clear();
    if (this.scene?.userData.weaponTips === this.weaponTips) delete this.scene.userData.weaponTips;
    this.reserve.forEach(s => s.actor?.dispose());
    this.reserve = [];
    this.stage?.target.dispose();
    this.stage = undefined;
    this.actors.forEach((a) => a.dispose());
    this.actors.clear();
    this.wispWarm.forEach((m) => m.dispose());
    this.wispWarm.length = 0;
    this.heldInk.forEach((m) => m.dispose());
    this.heldInk.length = 0;
    this.bindMesh.dispose();
    this.hearths.length = this.lamps.length = 0;
    this.generation++;
    if (this.library) releaseLibrary(this.library);
    this.library = undefined;
    this.stars.forEach((g) => g.removeFromParent());
    this.stars.clear();
    this.shapes.forEach((g) => g.dispose());
    this.shapes.clear();
    this.axe?.dispose();
    this.axe = undefined;
    this.iron.dispose();
    for (const asset of [this.star, this.dart, this.arrow, this.smear, this.brush, this.black, this.red, this.wash])
      asset.dispose();
  }
}
