import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { loadLibrary, type Library } from './library';

let library: Library;
const durations: Record<string, Record<string, number>> = {};
beforeAll(async () => {
  // Test the actual runtime GLBs; only replace the browser transport.
  const fs = await import('node:' + 'fs/promises');
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(async (url) => {
    const bytes: Uint8Array = await fs.readFile('public' + url);
    const gltf = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '');
    durations[url.split('/').pop()!] = Object.fromEntries(gltf.animations.map(c => [c.name, +c.duration.toFixed(3)]));
    return gltf;
  });
  library = await loadLibrary();
});
afterAll(() => {
  library.dispose();
  vi.restoreAllMocks();
});
import * as T from 'three';
import { BODY_SIZE, CROUCH_HEIGHT, FIXED_DT, type CharacterView, type GameEvents, type ProjectileView } from '../../core/contract';
import { GARDEN_IDS, classOfGroups } from '../../world/journey/palace/gardenGroups';
import { EventBus } from '../../core/events';
import { rightFromYaw } from '../../core/math';
import { CHARACTER_DRAW_DISTANCE, InkCharacterRenderer, type UpcomingCharacter } from './index';
import { Rig } from './pose';
import { masterBlade } from './disciplines';
import { model, joints, shellInk, shellGold, type Joint } from './model';
import { masterPointZ, masterSwordScale } from './dimensions';
import { steel, stroke, iron, laced, templePitch } from './shogun';
import { armourSockets } from './waistPanels';
import { Scarf } from './scarf';
import { windAt } from '../vfx/wind';
import { Pelt } from './pelt';
import { Traces } from './traces';
import { ToeInk } from './toes';
import { brushTexture, orderedFade, washes } from './paint';

function hero(): CharacterView {
  return {
    id: 1,
    kind: 'player',
    pos: { x: 0, y: 0, z: 0 },
    vel: { x: 0, y: 0, z: 0 },
    yaw: 0,
    anim: 'idle',
    animTime: 0,
    animProgress: 0,
    comboIndex: 0,
    charge: 0,
    grounded: true,
    wallNormal: null,
    climbDir: null,
    height: 1.7,
    hp: 5,
    maxHp: 5,
    invulnerable: false,
    hitFlash: 0,
    awareness: 'unaware',
    hidden: false,
    aim: null,
    targetId: null,
  };
}

describe('fast crouch', () => {
  // Movement's four seconds at 60 Hz, dropping the first second. Measure
  // drawn joints relative to the motor, but the supporting toe in world XZ.
  function trace(speed: number, floor = (_z: number) => 0) {
    const r = new Rig(library, 'player'), v = hero();
    v.anim = speed > 5 ? 'run' : 'sneak';
    if (v.anim === 'sneak') v.height = CROUCH_HEIGHT;
    v.vel.z = speed;
    r.groundSampler = (_x, z) => ({ y: floor(z), normal: { x: 0, y: 1, z: 0 } });
    const head: number[] = [], pelvis: number[] = [];
    const toes = ['ball_l', 'ball_r'].map(name => r.scene.getObjectByName(name)!);
    const last = toes.map(() => new T.Vector3()), support = [0, 0], swings = [0, 0];
    let slip = 0, knee = 0, foot = 0, inner = Infinity, clearance = Infinity;
    for (let k = 0; k < 240; k++) {
      v.animTime = k * FIXED_DT;
      v.pos.z = v.animTime * speed;
      v.pos.y = floor(v.pos.z);
      r.pose(v, FIXED_DT);
      if (k < 60) continue;
      head.push(r.parts.hood.matrixWorld.elements[13]);
      pelvis.push(r.parts.hips.matrixWorld.elements[13]);
      // Rear view, including the entire airborne swing. Measure outward
      // from the swaying hips, against this frame's same-side shoulder.
      const center = r.parts.hips.matrixWorld.elements[12];
      for (const [i, toe] of toes.entries()) {
        const side = i ? 'R' : 'L';
        const outward = (joint: T.Object3D) => (joint.matrixWorld.elements[12] - center) * (i ? -1 : 1);
        const shin = outward(r.parts[`shin${side}`]), ankle = outward(r.parts[`boot${side}`]), ball = outward(toe);
        knee = Math.max(knee, shin);
        foot = Math.max(foot, ankle, ball);
        inner = Math.min(inner, shin, ankle, ball);
        clearance = Math.min(clearance, outward(r.parts[`upper${side}`]) - Math.max(shin, ankle, ball));
        const p = new T.Vector3().setFromMatrixPosition(toe.matrixWorld).add(v.pos);
        p.y -= floor(p.z);
        // Both ends of the interval must be loaded. Include heel lift,
        // not just the instant the toe passes through its lowest point.
        const q = last[i];
        if (k > 60 && p.y < 0.035 && q.y < 0.035) {
          support[i]++;
          slip = Math.max(slip, Math.hypot(p.x - q.x, p.z - q.z));
        }
        if (p.y > 0.09 && q.y <= 0.09) swings[i]++;
        q.copy(p);
      }
    }
    r.dispose();
    return { head, pelvis, support, swings, slip, knee, foot, inner, clearance };
  }

  it.each(['flat', 'descent', 'steps', 'downstairs'])('glides low on alternating planted shoes: %s', terrain => {
    const rise = terrain === 'steps' ? 0.16 : terrain === 'downstairs' ? -0.16 : 0;
    const floor = (z: number) => terrain === 'descent' ? -0.16 * z : rise * Math.floor(z / 1.2);
    const { head, pelvis, support, swings, slip, knee, foot, inner, clearance } = trace(4.8, floor);
    expect(knee).toBeLessThan(0.1);
    expect(foot).toBeLessThan(0.09);
    expect(inner).toBeGreaterThan(0); // neither leg crosses the centerline
    expect(clearance).toBeGreaterThan(0.05);
    for (const y of [head, pelvis]) {
      expect(Math.max(...y) - Math.min(...y)).toBeLessThan(0.05);
      expect(Math.max(...y.slice(1).map((h, i) => Math.abs(h - y[i])))).toBeLessThan(0.015);
    }
    expect(Math.max(...head)).toBeLessThan(CROUCH_HEIGHT - 0.18);
    expect(Math.min(...support)).toBeGreaterThan(50);
    expect(Math.min(...swings)).toBeGreaterThanOrEqual(5);
    expect(slip).toBeLessThan(0.001);
    if (terrain === 'flat') expect(slip).toBeLessThanOrEqual(trace(8.5).slip + 1e-6);
  });
});

it('keeps the sorceress’s white eyes clear of the veil from below and tapers the cloth to her chin', () => {
  const g = model('ninja', 'sorceress');
  try {
    const { position, swatch } = g.attributes;
    const eyes = new T.Box3(), veil = new T.Box3(), chin = new T.Box3();
    // From the autumn entrance the camera looks up about 34° at her face.
    let lowerLid = Infinity, hem = -Infinity;
    for (let i = 0; i < position.count; i++) {
      if (swatch.getX(i) !== joints.indexOf('hood')) continue;
      const p = new T.Vector3().fromBufferAttribute(position, i);
      const height = p.y + .67 * p.z;
      if (swatch.getY(i) === 111) {
        eyes.expandByPoint(p);
        lowerLid = Math.min(lowerLid, height);
      } else if (swatch.getY(i) === 122) {
        veil.expandByPoint(p);
        if (p.y < -.14) chin.expandByPoint(p);
        hem = Math.max(hem, height);
      }
    }
    expect(eyes.max.x).toBeCloseTo(.083, 2);
    expect(eyes.min.x).toBeCloseTo(-.083, 2);
    expect(veil.min.y).toBeCloseTo(-.150, 3);
    expect(chin.getSize(new T.Vector3()).x).toBeLessThan(.03);
    expect(lowerLid - hem).toBeGreaterThan(0);
  } finally { g.dispose(); }
});

describe('ahead of the next wave', () => {
  const arrivals: CharacterView[] = [
    hero(),
    ...(['blade', 'archer', 'bandit', 'phantom', 'heavy', 'wanderer', 'lieutenant', 'berserker', 'sorcerer', 'sorceress', 'wisp'] as const)
      .map(ninjaClass => ({ ...hero(), kind: 'ninja' as const, ninjaClass })),
    { ...hero(), kind: 'ninja', ninjaClass: 'wisp', maxHp: 3, hp: 3 },
    { ...hero(), kind: 'ninja', ninjaClass: 'heavy', guard: 'heavy' },
    ...(['dragonEmpress', 'banditKing', 'hollowRonin', 'shogun', undefined] as const)
      .map(boss => ({ ...hero(), kind: 'shogun' as const, boss })),
    { ...hero(), kind: 'shogun', boss: 'shogun', height: 2.4 },
  ];
  for (const v of arrivals) {
    const key: UpcomingCharacter = {
      kind: v.kind, variant: v.ninjaClass ?? v.boss, guardian: v.maxHp === 3,
      armoured: v.guard !== undefined || v.height > 2,
    };
    it(`reuses the actual meshes and starts like new: ${key.variant ?? key.kind} ${key.armoured ? 'armoured' : key.guardian ? 'guardian' : v.boss ? 'boss' : ''}`, async () => {
      const game = new InkCharacterRenderer(), fresh = new InkCharacterRenderer();
      const scene = new T.Scene();
      game.init(scene);
      fresh.init(new T.Scene());
      const events = new EventBus<GameEvents>();
      game.attach(events, () => 1);
      await Promise.all([game.ready, fresh.ready]);
      try {
        expect(game.prepare([key])).toBe(true);
        const built = game['reserve'][0].actor!;
        const skin = built.rig.body, skeleton = skin.skeleton, coats = built['coats'];
        skeleton.computeBoneTexture();
        const texture = skeleton.boneTexture;
        const old: CharacterView = {
          ...v, id: 700, yaw: 2.8, pos: { x: 90, y: 6, z: -40 }, vel: { x: 6, y: -1, z: -5 },
          hp: 1, charge: 1, animProgress: 0.3, animTime: 0.3, invulnerable: true, hitFlash: 1,
          gardenSeason: 'spring', secondHalf: true, armourCracked: true, snowAssassin: true,
        };
        for (const anim of ['run', 'attack', 'chargeWindup', 'dead', 'run'] as const)
          game.sync([{ ...old, anim }], FIXED_DT, 0.95);
        game.sync([{ ...old, anim: 'run', phased: true, presence: 0.7, hidden: true }], FIXED_DT, 1);
        events.emit('hit', { kind: 'swipe', targetId: old.id, attackerId: 2, pos: old.pos, dir: old.vel, damage: 1, killed: false, heavy: false });
        expect(game['actors'].get(old.id)).toBe(built);
        game.sync([], 0, 1);
        expect(scene.children).toHaveLength(0);
        expect(scene.userData.weaponTips.size).toBe(0);
        expect(game.prepare([key])).toBe(true);
        expect(game['reserve'][0].actor).toBe(built);
        const born = { ...v, yaw: -0.3, pos: { x: 2, y: 0, z: 4 } };
        for (const [i, anim] of (['idle', 'run', 'attack'] as const).entries()) {
          const views = [{ ...born, anim, animTime: 0.2, animProgress: 0.27 }];
          for (const r of [game, fresh]) r.sync(views, i ? FIXED_DT : 0, 1 + i * FIXED_DT);
          const a = game['actors'].get(v.id)!, b = fresh['actors'].get(v.id)!;
          expect(a).toBe(built);
          expect(a.rig.body).toBe(skin);
          expect(a.rig.body.skeleton.boneTexture).toBe(texture);
          expect(a['coats']).toBe(coats);
          expect(a.root.visible).toBe(b.root.visible);
          expect(a.root.position).toEqual(b.root.position);
          expect(a.root.quaternion.toArray()).toEqual(b.root.quaternion.toArray());
          expect(a.rig.matrices, anim).toEqual(b.rig.matrices);
          expect(a.rig.body.skeleton.bones.map(b => b.matrixWorld)).toEqual(b.rig.body.skeleton.bones.map(b => b.matrixWorld));
          expect(a.scarf?.mesh.visible).toBe(b.scarf?.mesh.visible);
          expect(a.scarf?.points).toEqual(b.scarf?.points);
          expect(a['toes']?.mesh.visible).toBe(b['toes']?.mesh.visible);
          expect(a['traces']?.mesh.visible).toBe(b['traces']?.mesh.visible);
          for (const [j, coat] of coats.entries()) {
            const other = b['coats'][j];
            expect([coat.transparent, coat.depthWrite]).toEqual([other.transparent, other.depthWrite]);
            for (const name of ['impact', 'fade', 'tension', 'ghost', 'charge', 'fury', 'lineWeight', 'presence', 'stealth', 'secondHalf', 'gardenDye', 'snowAssassin', 'omen', 'fractureTime', 'cowl', 'pleat', 'drape'])
              expect(coat.uniforms[name]?.value, name).toEqual(other.uniforms[name]?.value);
          }
        }
      } finally {
        game.dispose();
        fresh.dispose();
      }
    });
  }

  it('stages away from the live scene, restores the active target on failure and releases parked resources', async () => {
    const game = new InkCharacterRenderer(), scene = new T.Scene();
    game.init(scene);
    await game.ready;
    const wanted = [{ kind: 'ninja' }] as const;
    const previous = new T.WebGLRenderTarget();
    const set = vi.fn(), draw = vi.fn((s: T.Scene) => {
      expect(s).not.toBe(scene);
      expect(s.children).toHaveLength(2); // actor and black scarf
      expect(scene.children).toHaveLength(0);
      expect(game['actors'].size).toBe(0);
    });
    const gpu = {
      info: { autoReset: true }, getRenderTarget: () => previous, getActiveCubeFace: () => 3,
      getActiveMipmapLevel: () => 2, setRenderTarget: set, render: draw,
    } as unknown as T.WebGLRenderer;
    draw.mockImplementationOnce(() => { throw new Error('draw failed'); });
    try {
      expect(() => game.prepare(wanted, gpu)).toThrow('draw failed');
      expect(set).toHaveBeenLastCalledWith(previous, 3, 2);
      expect(gpu.info.autoReset).toBe(true);
      expect(game['stage']!.scene.children).toHaveLength(0);
      expect(game.prepare(wanted, gpu)).toBe(true);
      expect(game.prepare(wanted, gpu)).toBe(true);
      expect(draw).toHaveBeenCalledTimes(2);
      const target = vi.spyOn(game['stage']!.target, 'dispose');
      const actor = game['reserve'][0].actor!;
      const released = vi.spyOn(actor.rig.body.skeleton, 'dispose');
      const scarf = vi.spyOn(actor.scarf!.mesh.geometry, 'dispose');
      game.dispose();
      expect(target).toHaveBeenCalledOnce();
      expect(released).toHaveBeenCalledOnce();
      expect(scarf).toHaveBeenCalledOnce();
    } finally {
      if (game['library']) game.dispose();
      previous.dispose();
    }
  });

  it('warms one of each costume behind the veil, then spends those very spares on the first wave', async () => {
    const game = new InkCharacterRenderer(), scene = new T.Scene();
    game.init(scene);
    const render = vi.fn(), compile = vi.fn();
    const gpu = {
      info: { autoReset: true }, getRenderTarget: () => null, getActiveCubeFace: () => 0,
      getActiveMipmapLevel: () => 0, setRenderTarget: vi.fn(), render, compile,
    } as unknown as T.WebGLRenderer;
    const red = { kind: 'ninja' } as const, bow = { ...red, variant: 'archer' } as const;
    const knight = { ...red, variant: 'heavy' } as const, wisp = { ...red, variant: 'wisp' } as const;
    const kinds = [red, bow, { ...red, variant: 'blade' } as const, knight, { ...knight, armoured: true },
      bow, wisp, { ...wisp, guardian: true }];
    game.warmFirstOfKind(kinds, gpu); // asset load missed its deadline
    expect(game['reserve']).toHaveLength(0);
    await game.ready;
    try {
      const clone = vi.spyOn(game['library']!, 'instance');
      game.warmFirstOfKind(kinds, gpu);
      game.warmFirstOfKind(kinds, gpu);
      expect(game['reserve']).toHaveLength(6);
      expect(clone).toHaveBeenCalledTimes(6);
      expect(render).toHaveBeenCalledTimes(6);
      // their programs outlive them: one copy of each material stays when the first wave disposes who it doesn't need
      expect(compile).toHaveBeenCalledTimes(12);
      const skinned = (call: number) => compile.mock.calls[call][0].children.filter((o: T.Object3D) => o instanceof T.SkinnedMesh);
      expect([skinned(0), skinned(2)].map(o => o.length)).toEqual([2, 2]); // (body and outline: the red one's, the archer's)
      const held = game['heldInk'], gone = vi.fn();
      expect(held.length).toBeGreaterThan(6);
      held.forEach(m => m.addEventListener('dispose', gone));
      expect(scene.children).toHaveLength(0);
      const [blade, archer] = game['reserve'].map(s => s.actor);
      const wave = [bow, red, bow, red];
      expect(game.prepare(wave, gpu)).toBe(false);
      expect(game['reserve']).toHaveLength(4);
      expect(render).toHaveBeenCalledTimes(7);
      expect(game.prepare(wave, gpu)).toBe(true);
      expect(render).toHaveBeenCalledTimes(8);
      expect(gone).not.toHaveBeenCalled();
      game.sync([{ ...hero(), ...red, id: 1 }, { ...hero(), ...red, ninjaClass: 'archer', id: 2 }], 0, 0);
      expect(game['actors'].get(1)).toBe(blade);
      expect(game['actors'].get(2)).toBe(archer);
      expect(clone).toHaveBeenCalledTimes(8);
    } finally { game.dispose(); }
  });

  // THE GUARD: what is built in the middle of a fight costs a long picture. There is no graphics chip here, so it compares what picks a program.
  it('draws nobody and nothing a fight in the garden brings in with a program the loading screen has not built', async () => {
    const game = new InkCharacterRenderer(), scene = new T.Scene(), built = new Set<string>();
    const program = (o: T.Mesh): string => {
      const m = o.material as T.ShaderMaterial;
      return JSON.stringify([o instanceof T.SkinnedMesh, m.type, m.side, m.transparent, m.vertexColors, m.alphaTest > 0, m.defines, m.vertexShader, m.fragmentShader]);
    };
    const meshes = (root: T.Object3D) => {
      const out: T.Mesh[] = [];
      root.traverse(o => { if (o instanceof T.Mesh) out.push(o); });
      return out;
    };
    const gpu = {
      info: { autoReset: true }, getRenderTarget: () => null, getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0, setRenderTarget: vi.fn(), render: vi.fn(),
      compile: (held: T.Object3D) => meshes(held).forEach(o => built.add(program(o))),
    } as unknown as T.WebGLRenderer;
    const classes = [...new Set(GARDEN_IDS.map(classOfGroups))].filter(c => !!c);
    // (a new kind of projectile has to be listed here: the type check asks for it)
    const thrown: Record<ProjectileView['kind'], true> = { shuriken: true, kunai: true, arrow: true, fireBolt: true, cleaver: true, light: true };
    game.init(scene);
    await game.ready;
    try {
      game.sync([hero()], 0, 0);
      game.warmFirstOfKind(classes.map(variant => ({ kind: 'ninja' as const, variant, guardian: variant === 'wisp' })), gpu);
      game.warmFirstOfKind([{ kind: 'ninja', variant: 'wisp' }], gpu);
      meshes(scene).forEach(o => built.add(program(o))); // (the warm-up draws the hidden ones as well)
      game.prepare([], gpu);
      game.sync([hero(), ...classes.map((ninjaClass, i) => ({ ...hero(), kind: 'ninja' as const, ninjaClass, id: 10 + i, awareness: 'alert' as const })),
        // (and the ghost with three hearts, a costume of its own. Winter's leader has one too, his shadow on the snow: he stands in the level while it loads)
        { ...hero(), kind: 'ninja', ninjaClass: 'wisp', id: 60, hp: 3, maxHp: 3 }], FIXED_DT, FIXED_DT);
      const kinds = Object.keys(thrown) as ProjectileView['kind'][];
      game.syncProjectiles((['player', 'enemy'] as const).flatMap((owner, j) => kinds.map((kind, i) => (
        { id: 100 * (j + 1) + i, kind, owner, pos: { x: 0, y: 1, z: 0 }, vel: { x: 0, y: 0, z: 9 }, spin: 0, stuck: false }))), FIXED_DT, FIXED_DT);
      const path = (o: T.Object3D): string => (o.parent && o.parent !== scene ? path(o.parent) + ' > ' : '') + (o.name || o.type);
      expect(meshes(scene).length).toBeGreaterThan(2 * classes.length);
      expect([...new Set(meshes(scene).filter(o => !built.has(program(o))).map(o => `${path(o)}: ${JSON.stringify((o.material as T.ShaderMaterial).defines)}`))]).toEqual([]);
    } finally { game.dispose(); }
  });

  it('prepares one per call, reconciles counts, and never holds an early arrival back', async () => {
    const game = new InkCharacterRenderer(), scene = new T.Scene();
    game.init(scene);
    const red = { kind: 'ninja' } as const, bow = { ...red, variant: 'archer' } as const;
    const wave = [red, bow, red];
    expect(game.prepare(wave)).toBe(false);
    await game.ready;
    try {
      const clone = vi.spyOn(game['library']!, 'instance');
      expect(game.prepare(wave)).toBe(false);
      expect(clone).toHaveBeenCalledTimes(1);
      expect(game.prepare(wave)).toBe(false);
      expect(clone).toHaveBeenCalledTimes(2);
      expect(game.prepare([red, red, bow])).toBe(true);
      expect(game.prepare(wave)).toBe(true);
      expect(clone).toHaveBeenCalledTimes(3);
      expect(scene.children).toHaveLength(0);
      const archer = game['reserve'][1].actor!;
      const dispose = vi.spyOn(archer.rig.body.skeleton, 'dispose');
      game.prepare([red, red]);
      expect(dispose).toHaveBeenCalledOnce();
      const reds = [1, 2, 3].map(id => ({ ...hero(), ...red, id }));
      game.sync(reds, 0, 0);
      expect(game['actors'].size).toBe(3);
      expect(clone).toHaveBeenCalledTimes(4);
      game.sync(reds.map(v => ({ ...v, id: v.id + 10 })), FIXED_DT, 1);
      expect(clone).toHaveBeenCalledTimes(5); // two retirements fit, one overflow
      game.sync([], 0, 1);
      expect(game['reserve'].filter(s => s.actor)).toHaveLength(2);
      expect(game.prepare([])).toBe(true);
      expect(game['reserve']).toHaveLength(0);
      game.sync(reds, 0, 1);
      game.sync([], 0, 1);
      expect(game['reserve']).toHaveLength(0);
      clone.mockRestore();
    } finally {
      game.dispose();
    }
  });
});

it('dyes only matching garden leaders and clears a reused actor on a paused redraw', async () => {
  const renderer = new InkCharacterRenderer();
  renderer.init(new T.Scene());
  await renderer.ready;
  const ninja = { ...hero(), kind: 'ninja' as const };
  const leaders: CharacterView[] = [
    { ...ninja, id: 17, ninjaClass: 'berserker', gardenLeader: 'spring' },
    { ...ninja, id: 18, ninjaClass: 'heavy', guard: 'heavy', gardenLeader: 'summer' },
    { ...ninja, id: 19, ninjaClass: 'wanderer', gardenLeader: 'winter' },
    { ...ninja, id: 20, ninjaClass: 'wanderer', gardenLeader: 'winterAsh' },
  ];
  const ordinary = leaders.map(v => ({ ...v, id: v.id + 10, gardenLeader: undefined }));
  const fill = (v: CharacterView) => renderer['actors'].get(v.id)!['coats'][0];
  const dye = (v: CharacterView) => fill(v).uniforms.gardenDye.value;
  try {
    renderer.sync([...leaders, ...ordinary], FIXED_DT, 1);
    const inks = leaders.map(fill);
    expect(leaders.map(dye)).toEqual([1, 2, 3, 4]);
    expect(ordinary.map(dye)).toEqual([0, 0, 0, 0]);
    const shadow = (v: CharacterView) => renderer['actors'].get(v.id)!['snowPool']?.visible;
    expect(leaders.map(shadow)).toEqual([undefined, undefined, true, true]);
    expect(ordinary.map(shadow)).toEqual([undefined, undefined, undefined, undefined]);
    renderer.sync(leaders.map(v => ({ ...v, grounded: false })), 0, 1);
    expect(leaders.slice(2).map(shadow)).toEqual([false, false]);
    renderer.sync(leaders.map(v => ({ ...v, gardenLeader: undefined })), 0, 1);
    leaders.forEach((v, i) => expect(fill(v)).toBe(inks[i]));
    expect(leaders.slice(2).map(shadow)).toEqual([false, false]);
    expect(leaders.map(dye)).toEqual([0, 0, 0, 0]);
    renderer.sync(leaders.map(v => ({ ...v, gardenLeader: v.ninjaClass === 'heavy' ? 'spring' : 'summer' })), 0, 1);
    expect(leaders.map(dye)).toEqual([0, 0, 0, 0]);
  } finally {
    renderer.dispose();
  }
});

it('shares the garden jacket palette across blades, archers and phantoms without dyeing outsiders or the white assassin', async () => {
  const renderer = new InkCharacterRenderer();
  renderer.init(new T.Scene());
  await renderer.ready;
  const ninja = { ...hero(), kind: 'ninja' as const };
  const troops = (['spring', 'summer', 'autumn', 'winter'] as const).flatMap((gardenSeason, i) => [
    { ...ninja, id: 30 + i * 2, gardenSeason },
    { ...ninja, id: 31 + i * 2, gardenSeason, ninjaClass: 'archer' as const },
    { ...ninja, id: 50 + i, gardenSeason, ninjaClass: 'phantom' as const },
  ]);
  const others = [
    { ...ninja, id: 41 }, { ...ninja, id: 42, ninjaClass: 'archer' as const },
    { ...ninja, id: 43, gardenSeason: 'winter', ninjaClass: 'phantom' as const, snowAssassin: true },
    { ...ninja, id: 44, gardenSeason: 'summer', ninjaClass: 'heavy' as const, gardenLeader: 'summer' as const },
    { ...ninja, id: 45, gardenSeason: 'spring', ninjaClass: 'bandit' as const },
  ] as const;
  const cast = [...troops, ...others];
  const actor = (v: CharacterView) => renderer['actors'].get(v.id)!;
  const dye = (v: CharacterView) => actor(v)['coats'][0].uniforms.gardenDye.value;
  try {
    renderer.sync(cast, FIXED_DT, 1);
    expect(cast.map(dye)).toEqual([-1, -1, -1, -2, -2, -2, -3, -3, -3, -4, -4, -4, 0, 0, 0, 2, 0]);
    const materials = troops.map(v => actor(v)['coats'][0]);
    for (const v of troops) {
      expect(actor(v)['snowPool']).toBeUndefined();
      for (const m of actor(v)['coats']) expect(m.uniforms.gardenDye.value).toBe(dye(v));
    }
    const phantoms = troops.filter(v => v.ninjaClass === 'phantom');
    for (const presence of [.6, 0, .4, 1]) {
      renderer.sync(troops.map(v => v.ninjaClass === 'phantom'
        ? { ...v, anim: 'portal' as const, presence, telegraph: presence === .4 ? 'leap' as const : undefined } : v), 0, 1);
      expect(phantoms.map(dye)).toEqual([-1, -2, -3, -4]);
      for (const v of phantoms) {
        const u = actor(v)['coats'][0].uniforms;
        expect(u.phantom.value).toBe(1);
        expect(u.snowAssassin.value).toBe(0);
        expect(u.snowArrival.value).toBe(0);
      }
    }
    renderer.sync(troops.map(v => ({ ...v, gardenSeason: undefined })), 0, 1);
    troops.forEach((v, i) => {
      expect(dye(v)).toBe(0);
      expect(actor(v)['coats'][0]).toBe(materials[i]);
    });
  } finally {
    renderer.dispose();
  }
});

describe('Red star evasion', () => {
  it('meets the throw across the chest, publishes the edge, then clears on interruption', async () => {
    const scene = new T.Scene(), renderer = new InkCharacterRenderer();
    renderer.init(scene);
    await renderer.ready;
    const v: CharacterView = { ...hero(), kind: 'ninja', anim: 'recoil', yaw: 1.2, awareness: 'alert' };
    const mesh = model('ninja', 'blade');
    const { position, swatch } = mesh.attributes;
    const ridge = new T.Line3();
    for (let i = 0; i < position.count; i++) {
      if (swatch.getX(i) !== joints.indexOf('sword') || swatch.getY(i) !== 4) continue;
      const z = position.getZ(i);
      if (z < 0.53 || z > 0.69) continue;
      const end = z < 0.62 ? ridge.start : ridge.end;
      if (position.getY(i) > end.y) end.fromBufferAttribute(position, i);
    }
    mesh.dispose();
    try {
      for (const i of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
        v.animProgress = i / 21;
        v.starEvade = { n: 0, kind: 'parry', fromYaw: 0, t: v.animProgress };
        renderer.sync([v], FIXED_DT, i / 60);
        const { grip, tip, contact } = scene.userData.weaponTips.get(v.id);
        expect(grip.x).toBeLessThan(-0.16);
        if (i < 3) expect(tip.x).toBeGreaterThan(0.04);
        expect(tip.y).toBeLessThan(1.35);
        expect(contact.z).toBeGreaterThan(0.32);
        const actor = renderer['actors'].get(v.id)!;
        const local = contact.clone().sub(actor.root.position).applyQuaternion(actor.root.quaternion.clone().invert())
          .applyMatrix4(actor.rig.parts.sword.matrixWorld.clone().invert());
        // Intersect the outermost ivory ridge between its two middle mesh rings.
        expect(local.distanceTo(ridge.closestPointToPoint(local, true, new T.Vector3()))).toBeLessThan(0.004);
        if (i < 3) expect(Math.abs(contact.x)).toBeLessThan(0.18);
        if (i >= 6) expect(contact.x).toBeLessThan(-0.13);
        expect(contact.y).toBeGreaterThan(0.96);
        expect(contact.y).toBeLessThan(1.65);
        expect(renderer['actors'].get(v.id)!.root.getObjectByName('star-catch')?.visible).toBe(true);
      }
      v.animProgress = 0.65;
      v.starEvade = { n: 0, kind: 'parry', fromYaw: 0, t: v.animProgress };
      renderer.sync([v], FIXED_DT, 0.23);
      const light = renderer['actors'].get(v.id)!.root.getObjectByName('star-catch')!;
      expect(light.visible).toBe(false);
      v.starEvade.n++;
      renderer.sync([v], FIXED_DT, 0.25);
      expect(light.visible).toBe(true);
      v.starEvade = undefined;
      renderer.sync([v], FIXED_DT, 0.27);
      expect(scene.userData.weaponTips.get(v.id).contact).toBeUndefined();
      expect(renderer['actors'].get(v.id)!.root.getObjectByName('star-catch')?.visible).toBe(false);
    } finally {
      renderer.dispose();
    }
  });

  it.each([23, 28, 30, 37, 44])('brakes a full chase on the incoming shoe after %i running ticks', (ticks) => {
    const rig = new Rig(library, 'ninja');
    const v: CharacterView = { ...hero(), kind: 'ninja', awareness: 'alert', anim: 'run' };
    const point = (joint: T.Object3D) => new T.Vector3().setFromMatrixPosition(joint.matrixWorld).add(v.pos);
    for (let i = 0; i < ticks; i++) {
      v.vel.z = Math.min(7.5, (7 + i) * 40 * FIXED_DT);
      v.animTime = i * FIXED_DT;
      v.pos.z += v.vel.z * FIXED_DT;
      rig.pose(v, FIXED_DT);
    }
    const { footL, footR, hood, sword } = rig.parts;
    const l = point(footL), r = point(footR);
    const support = (Math.min(l.y, r.y) < 0.06 ? l.y < r.y : l.z > r.z) ? footL : footR;
    const last = point(support);
    v.pos.z += v.vel.z * FIXED_DT;
    v.vel.z = 0;
    v.anim = 'recoil';
    let plant = 0, head = 0;
    for (let i = 0; i < 21; i++) {
      v.animTime = i * FIXED_DT;
      v.animProgress = i / 21;
      // The next star restarts the wrist flick while the support is lifted.
      v.starEvade = { n: i < 12 ? 1 : 2, kind: 'parry', fromYaw: 0, t: i < 12 ? v.animProgress : (i - 12) / 9 };
      rig.pose(v, FIXED_DT);
      const shoe = point(support);
      if (i === 0) {
        plant = shoe.z;
        head = point(hood).z;
        if (last.y < 0.035) expect(plant).toBeCloseTo(last.z, 3);
        expect(new T.Vector3(0, -0.122, 1.059).applyMatrix4(sword.matrixWorld).x).toBeGreaterThan(0.04);
      }
      if (i <= 6) {
        expect(shoe.z).toBeCloseTo(plant, 3);
        expect(head - point(hood).z).toBeLessThan(0.1);
      }
      if (i < 11) expect(new T.Vector3(0, -0.122, 1.059).applyMatrix4(sword.matrixWorld).y).toBeLessThan(1.35);
      if (i === 6) expect(shoe.y).toBeLessThan(0.035);
      if (i === 12) expect(shoe.y).toBeGreaterThan(0.08);
      if (i >= 18) {
        expect(point(footL).y).toBeLessThan(0.035);
        expect(point(footR).y).toBeLessThan(0.035);
      }
    }
    rig.dispose();
  });

  it.each([
    { hz: 60, ticks: 28, degrees: 0, drop: 0.22 },
    { hz: 30, ticks: 54, degrees: 135, drop: 0.22 },
    { hz: 30, ticks: 54, degrees: 135, drop: 0 },
    { hz: 60, ticks: 48, degrees: 270, drop: 0 },
    { hz: 60, ticks: 48, degrees: 300, drop: 0 },
    { hz: 30, ticks: 24, degrees: 270, drop: 0 },
    { hz: 30, ticks: 24, degrees: 300, drop: 0 },
  ])('keeps the shoe down at $hz Hz through a $degrees° parry and $drop m drop', ({ hz, ticks, degrees, drop }) => {
    const rig = new Rig(library, 'ninja', 'blade');
    const v: CharacterView = { ...hero(), kind: 'ninja', ninjaClass: 'blade', awareness: 'alert', anim: 'run' };
    rig.groundSampler = (_, z) => ({ y: z < -0.315 ? 0 : -drop, normal: { x: 0, y: 1, z: 0 } });
    v.vel.z = 7.5;
    v.pos.y = drop ? 0.001 : 0;
    for (let i = -ticks; i < 0; i++) {
      v.pos.z = i * 7.5 / hz;
      v.animTime = (ticks + i) / hz;
      rig.pose(v, 1 / hz);
    }
    const toe = degrees < 180 ? rig.parts.footR : rig.parts.footL;
    const shoe = () => new T.Vector3().setFromMatrixPosition(toe.matrixWorld)
      .applyAxisAngle(T.Object3D.DEFAULT_UP, rig.yaw).add(v.pos);
    const plant = shoe();
    if (drop) {
      expect(plant.z).toBeLessThan(-0.315);
      expect(plant.y).toBeLessThan(0.035);
    }
    v.pos.z = v.vel.z = 0;
    v.pos.y -= drop;
    v.anim = 'recoil';
    for (let i = 0; i <= hz * 0.12; i++) {
      v.animTime = i / hz;
      v.animProgress = v.animTime / 0.35;
      v.starEvade = { n: 1, kind: 'parry', fromYaw: degrees * Math.PI / 180, t: v.animProgress };
      rig.pose(v, 1 / hz);
      const at = shoe();
      expect(Math.hypot(at.x - plant.x, at.z - plant.z)).toBeLessThan(0.0005);
      expect(at.y).toBeGreaterThan(0);
      // The left shoe can still be descending on entry at 60 Hz.
      if (plant.y < 0.035 || v.animProgress >= 0.19) expect(at.y).toBeLessThan(0.035);
    }
    rig.dispose();
  });

  it('leaves standing catches alone and drops the braking plant on a hit', () => {
    const rig = new Rig(library, 'ninja');
    const v: CharacterView = { ...hero(), kind: 'ninja', awareness: 'alert' };
    for (const run of [false, true]) {
      v.anim = run ? 'run' : 'idle';
      v.vel.z = run ? 7.5 : 0;
      rig.pose(v, FIXED_DT);
      v.anim = 'recoil';
      v.vel.z = 0;
      v.starEvade = { n: 1, kind: 'parry', fromYaw: 0, t: 0 };
      rig.pose(v, FIXED_DT);
      expect(!!rig['braceFoot']).toBe(run);
      v.anim = 'hurt';
      v.starEvade = undefined;
      rig.pose(v, FIXED_DT);
      expect(rig['braceFoot']).toBeUndefined();
    }
    rig.dispose();
  });

  it('holds both shoe plants as the roll turns back to face the thrower', () => {
    const rig = new Rig(library, 'ninja');
    const v: CharacterView = { ...hero(), kind: 'ninja', anim: 'dodge' };
    const planted = new Map<T.Object3D, T.Vector3>();
    for (let i = 0; i <= 25; i++) {
      const t = i / 25.2, x = 1.05 * (1 - Math.cos(t * Math.PI));
      v.starEvade = { n: 0, kind: 'roll', fromYaw: 0, t };
      v.animProgress = t;
      v.vel.x = (x - v.pos.x) / FIXED_DT;
      v.pos.x = x;
      rig.pose(v, FIXED_DT);
      if (i < 23) continue;
      for (const foot of [rig.parts.footL, rig.parts.footR]) {
        const point = new T.Vector3().setFromMatrixPosition(foot.matrixWorld).applyAxisAngle(T.Object3D.DEFAULT_UP, rig.yaw).add(v.pos);
        if (!planted.has(foot)) planted.set(foot, point);
        expect(point.distanceTo(planted.get(foot)!)).toBeLessThan(0.02);
      }
    }
    rig.dispose();
  });

  it.each([-1, 1])('turns the roll with velocity %i, even on a second star or a shortened step', (side) => {
    const rig = new Rig(library, 'ninja');
    const v: CharacterView = { ...hero(), kind: 'ninja', ninjaClass: 'blade', anim: 'dodge' };
    for (let i = 0; i <= 25; i++) {
      const t = i / 25;
      v.starEvade = { n: i < 12 ? 0 : 1, kind: 'roll', fromYaw: 0, t };
      v.animProgress = t;
      v.vel.x = i === 0 ? -side : i < 11 ? side * 7 : 0;
      rig.pose(v, FIXED_DT);
      if (i === 0 || i === 25) expect(rig.yaw).toBeCloseTo(v.yaw);
      if (i >= 5 && i <= 18) expect(rig.yaw).toBeCloseTo(side * Math.PI / 2);
    }
    v.starEvade = undefined;
    v.animProgress = 0.5;
    v.vel.x = 6;
    rig.pose(v, FIXED_DT);
    expect(rig.yaw).toBe(v.yaw);
    rig.dispose();
  });
});

describe('Paper Vow wisp', () => {
  const spirit = (): CharacterView => ({ ...hero(), kind: 'ninja', ninjaClass: 'wisp', hp: 1, maxHp: 1 });
  const point = (joint: T.Object3D) => new T.Vector3().setFromMatrixPosition(joint.matrixWorld);
  const tip = (rig: Rig) => new T.Vector3(0, -0.059, 1.064).applyMatrix4(rig.parts.sword.matrixWorld);

  it('rises, floats over the ground mark and erases the whole costume without a mannequin, scarf or corpse', async () => {
    const scene = new T.Scene(),
      renderer = new InkCharacterRenderer(),
      v = spirit();
    renderer.init(scene);
    await renderer.ready;
    v.pos = { x: 14, y: 21, z: -9 };
    v.yaw = 1.7;
    let time = 0;
    function sample(anim: CharacterView['anim'], p: number, presence?: number) {
      Object.assign(v, { anim, animProgress: p, presence });
      renderer.sync([v], FIXED_DT, (time += FIXED_DT));
      return renderer['actors'].get(v.id)!;
    }
    try {
      const a = sample('rise', 0);
      expect(a.root.visible).toBe(false);
      expect(a.scarf).toBeUndefined();
      expect(scene.children).toEqual([a.root]);
      expect(a.root.children).toHaveLength(3);
      expect(a.root.children.some((o) => o instanceof T.SkinnedMesh)).toBe(false);
      expect(a['coats'][2].transparent).toBe(true);
      expect(a['coats'][2].depthWrite).toBe(false);
      sample('rise', 0.5, 0.5);
      expect(a.root.visible).toBe(true);
      expect(a.root.position.y).toBeLessThan(v.pos.y);
      expect(scene.userData.weaponTips.size).toBe(0);
      for (const m of a['coats']) expect(m.uniforms.presence.value).toBe(0.5);
      const halfway = a.root.position.y;
      sample('dissolve', 0, 1);
      expect(a.root.position.y).toBe(halfway);
      expect(a['coats'][0].uniforms.presence.value).toBe(0.5);
      sample('dissolve', 0.5, 0.5);
      expect(a['coats'][0].uniforms.presence.value).toBe(0.25);
      let min = Infinity,
        max = -Infinity;
      for (let i = 0; i < 150; i++) {
        sample(i < 75 ? 'idle' : 'walk', 0);
        const hem = new T.Vector3(0, 0.207, 0).applyMatrix4(a.rig.parts.hips.matrixWorld).y;
        min = Math.min(min, hem);
        max = Math.max(max, hem);
      }
      expect(min).toBeGreaterThan(0.4);
      expect(max).toBeLessThan(0.8);
      expect(max - min).toBeGreaterThan(0.08);
      expect(a.root.position.equals(v.pos)).toBe(true);
      for (const phase of ['windup', 'rush', 'attack'] as const) {
        sample(phase, 0.5);
        const blade = tip(a.rig);
        const world = blade.clone().applyQuaternion(a.root.quaternion).add(v.pos);
        expect(scene.userData.weaponTips.get(v.id).tip.distanceTo(world)).toBeLessThan(1e-6);
        v.hp = 0;
        // A projectile can land after updateAnim but before the view is drawn.
        sample(phase, 0.6);
        expect(scene.userData.weaponTips.has(v.id)).toBe(false);
        expect(a.rig.wisp!.charge).toBe(0);
        expect(a.rig.wisp!.slip).toBe(0);
        sample('dissolve', 0.5);
        expect(a.rig.wisp!.charge).toBe(0);
        expect(a.rig.wisp!.slip).toBe(0);
        expect(a.root.position.y).toBeGreaterThan(v.pos.y);
        expect(tip(a.rig).distanceTo(blade)).toBeLessThan(1e-6);
        expect(scene.userData.weaponTips.size).toBe(0);
        for (const m of a['coats']) expect(m.uniforms.presence.value).toBe(0.5);
        expect(sample('dissolve', 1).root.visible).toBe(false);
        expect(sample('dead', 0).root.visible).toBe(false);
        v.hp = 1;
      }
      v.ninjaClass = 'phantom';
      expect(sample('idle', 0).rig.wisp).toBeUndefined();
      expect(a.root.parent).toBeNull();
      renderer.sync([], 0, time);
      expect(scene.children).toHaveLength(0);
    } finally {
      renderer.dispose();
    }
  });

  it('raises the Empty Cowl out of earth light, wears down by life and never changes a summoned wisp', async () => {
    const scene = new T.Scene(), renderer = new InkCharacterRenderer();
    renderer.init(scene);
    await renderer.ready;
    const v = { ...spirit(), maxHp: 3, hp: 3 };
    const small = { ...spirit(), id: 9 };
    function sample(anim: CharacterView['anim'], progress: number) {
      v.anim = anim;
      v.animProgress = progress;
      v.presence = anim === 'rise' ? progress : undefined;
      renderer.sync([v, small], FIXED_DT, 1);
      return renderer['actors'].get(v.id)!;
    }
    try {
      const a = sample('rise', 0);
      const { hood, sash, neck } = a.rig.parts;
      const ink = a.rig.wisp!.cowl;
      const above = (part: T.Object3D) => point(part).y + a.root.position.y;
      expect(a.root.visible).toBe(false);
      const summoned = renderer['actors'].get(small.id)!;
      expect(summoned['coats'][0].uniforms.cowl).toBeUndefined();
      for (const mat of a['coats']) expect(mat.uniforms.cowl.value).toBe(ink);
      expect(a.root.children).toHaveLength(3);
      expect(a['coats'][2].depthWrite).toBe(false);
      sample('rise', 0.1);
      expect(ink.y).toBe(1);
      expect(above(hood) + 0.31).toBeLessThan(0);
      sample('rise', 0.4);
      expect(above(hood)).toBeGreaterThan(0);
      expect(above(sash)).toBeLessThan(0);
      sample('rise', 0.5);
      expect(above(neck)).toBeGreaterThan(0);
      sample('rise', 0.65);
      expect(above(sash)).toBeGreaterThan(0.3);
      const exposed = above(sash);
      sample('dissolve', 0);
      expect(above(sash)).toBe(exposed);
      sample('dissolve', 0.5);
      expect(ink.w).toBe(0.5);
      expect(ink.y).toBe(0);
      expect(sample('dissolve', 1).root.visible).toBe(false);
      let previous = Infinity;
      for (v.hp = 3; v.hp >= 1; v.hp--) {
        expect(sample('idle', 0)).toBe(a);
        expect(ink.x).toBe(3 - v.hp);
        const scale = neck.matrixWorld.elements[0];
        expect(scale).toBeLessThan(previous);
        expect(scale).toBeGreaterThan(0.5);
        previous = scale;
        expect(scene.userData.weaponTips.has(v.id)).toBe(false);
      }
      // Sweep one hover cycle. Only the non-depth-writing smoke, glow and
      // flecks are free to stray beyond the hit body's 15 cm allowance.
      const { position, swatch } = (a.root.children[0] as T.Mesh).geometry.attributes;
      const vertex = new T.Vector3();
      let top = 0, radius = 0;
      v.hp = 3;
      for (let frame = 0; frame < 48; frame++) {
        renderer.sync([v, small], FIXED_DT, 1 + frame / 20);
        for (let i = 0; i < position.count; i++) {
          vertex.fromBufferAttribute(position, i).applyMatrix4(a.rig.matrices[swatch.getX(i)]);
          top = Math.max(top, vertex.y);
          radius = Math.max(radius, Math.hypot(vertex.x, vertex.z));
        }
      }
      expect(top).toBeGreaterThan(BODY_SIZE.ninja.height);
      expect(top).toBeLessThanOrEqual(BODY_SIZE.ninja.height + 0.15);
      expect(radius).toBeLessThanOrEqual(BODY_SIZE.ninja.radius + 0.15);
      Object.assign(v, spirit());
      const recycled = sample('idle', 0);
      expect(a.root.parent).toBeNull();
      expect((recycled.root.children[0] as T.Mesh).geometry).toBe((summoned.root.children[0] as T.Mesh).geometry);
    } finally {
      renderer.dispose();
    }
  });

  it('rakes with hooked talons on all three lives, publishing only the claw crossing the planted wedge', async () => {
    const scene = new T.Scene(), renderer = new InkCharacterRenderer();
    renderer.init(scene);
    await renderer.ready;
    const v = { ...spirit(), hp: 3, maxHp: 3, yaw: 1.17, pos: { x: 103, y: 62, z: 561 } };
    let time = 0;
    try {
      renderer.sync([v], FIXED_DT, time);
      const actor = renderer['actors'].get(v.id)!, { parts } = actor.rig;
      const limbs: { joint: Joint; local: T.Vector3 }[] = [];
      const claw = new T.Vector3(), crook = new T.Vector3();
      // Body and veil; the outline reuses the body mesh.
      for (const child of [actor.root.children[0], actor.root.children[2]]) {
        const { swatch, position } = (child as T.Mesh).geometry.attributes;
        const used = new Set<Joint>();
        for (let i = 0; i < position.count; i++) {
          const joint = joints[swatch.getX(i)];
          used.add(joint);
          if (!['sash', 'arrow', 'armR', 'armL', 'upperR', 'upperL'].includes(joint)) continue;
          const local = new T.Vector3().fromBufferAttribute(position, i);
          // The light along the outer bend can overhang the curved point.
          if (joint === 'arrow' && local.z < 0 && local.y < claw.y) claw.copy(local);
          if (joint === 'arrow' && Math.abs(local.x) < 0.02 && local.z > crook.z) crook.copy(local);
          if (!joint.startsWith('upper') || local.y > 0.45) limbs.push({ joint, local }); // exclude the shoulder seam
        }
        expect(used.has('sword') || used.has('offhand')).toBe(false);
      }
      expect(claw.y).toBeLessThan(-0.28);
      const hood = new T.Matrix4(), chest = new T.Matrix4(), hips = new T.Matrix4();
      const p = new T.Vector3(), q = new T.Vector3();
      let clearance = Infinity;
      for (v.hp = 3; v.hp >= 1; v.hp--) {
        let last = Infinity;
        for (const [anim, ticks] of [['rise', 60], ['idle', 1], ['windup', 30], ['rush', 27], ['attack', 16], ['recover', 72], ['dissolve', 24]] as const) {
          for (let i = 0; i <= ticks; i++) {
            v.anim = anim;
            v.animProgress = i / ticks;
            renderer.sync([v], FIXED_DT, (time += FIXED_DT));
            if (!actor.root.visible) continue;
            hood.copy(parts.hood.matrixWorld).invert();
            chest.copy(parts.chest.matrixWorld).invert();
            hips.copy(parts.hips.matrixWorld).invert();
            // Actual sleeve and claw vertices against the hood and mantle cores, in their own tilted frames.
            for (const { joint, local } of limbs) {
              p.copy(local).applyMatrix4(parts[joint].matrixWorld);
              q.copy(p).applyMatrix4(hood);
              clearance = Math.min(clearance, Math.hypot(q.x / 0.35, q.y / 0.43, q.z / 0.36));
              q.copy(p).applyMatrix4(chest);
              clearance = Math.min(clearance, Math.hypot(q.x / 0.33, (q.y - 1.02) / 0.39, q.z / 0.25));
              q.copy(p).applyMatrix4(hips);
              if (q.y < 1.13) clearance = Math.min(clearance, Math.hypot(q.x / 0.31, q.z / 0.29));
            }
            const tip = p.copy(claw).applyMatrix4(parts.arrow.matrixWorld);
            if ((anim === 'windup' && i >= 18) || anim === 'rush') {
              expect(tip.x).toBeGreaterThan(1);
              expect(tip.y).toBeGreaterThan(1.55);
              expect(actor.rig.wisp!.charge).toBe(1);
              // The knuckle hooks down and towards the player, never a flat wave.
              const arch = q.copy(crook).applyMatrix4(parts.arrow.matrixWorld);
              expect(arch.y - tip.y).toBeGreaterThan(0.24);
              expect(tip.z - arch.z).toBeGreaterThan(0.1);
              expect(point(parts.sash).z).toBeLessThan(0);
            }
            if (anim === 'recover') {
              const wrist = point(parts.arrow);
              expect(wrist.y - tip.y).toBeGreaterThan(0.14);
              if (i >= 67) expect(wrist.distanceTo(tip)).toBeLessThan(0.2);
            }
            const sample = scene.userData.weaponTips.get(v.id);
            if (anim !== 'attack' || i < 3 || i > 7) {
              expect(sample).toBeUndefined();
              continue;
            }
            expect(tip.x).toBeLessThan(last);
            last = tip.x;
            expect(Math.abs(Math.atan2(tip.x, tip.z))).toBeLessThan(Math.PI / 9);
            expect(Math.hypot(tip.x, tip.z)).toBeLessThanOrEqual(1.5);
            expect(Math.abs(tip.y - 1.1 - tip.x * Math.tan(Math.PI / 12))).toBeLessThan(0.02);
            if (i === 4) expect(tip.x).toBeGreaterThan(0.2);
            if (i === 5) {
              expect(Math.abs(tip.x)).toBeLessThan(0.01);
              expect(tip.z).toBeGreaterThan(1.4);
            }
            expect(sample.tip.distanceTo(tip.applyQuaternion(actor.root.quaternion).add(v.pos))).toBeLessThan(0.003);
          }
        }
      }
      expect(clearance).toBeGreaterThan(1);
    } finally {
      renderer.dispose();
    }
  });

  it('trails both palms during the dash and cuts across the target with the middle of the blade on tick five', () => {
    const v = spirit(),
      rig = new Rig(library, 'ninja', 'wisp');
    const { sword, handR, handL, armR, armL, offhand } = rig.parts;
    const edge = () => new T.Vector3().setFromMatrixColumn(sword.matrixWorld, 1);
    const blade = () => new T.Vector3().setFromMatrixColumn(sword.matrixWorld, 2);
    // Check the actual luminous ridge at mid-blade, not only an assumed socket axis.
    const mesh = model('ninja', 'wisp');
    const pos = mesh.getAttribute('position'), swatch = mesh.getAttribute('swatch');
    const ridge: number[] = [];
    for (let i = 0; i < pos.count; i++) {
      if (swatch.getX(i) !== joints.indexOf('sword') || swatch.getY(i) !== 6) continue;
      if (Math.abs(pos.getZ(i) - 0.59) < 0.01) ridge.push(pos.getY(i));
    }
    expect(ridge.length).toBeGreaterThan(0);
    expect(Math.min(...ridge)).toBeGreaterThan(0.03);
    mesh.dispose();
    const lane = new T.Vector3(0, 0, 1);
    let prev = new T.Vector3(),
      prevEdge = new T.Vector3();
    for (const [anim, ticks] of [
      ['idle', 1],
      ['windup', 30],
      ['rush', 27],
      ['attack', 16],
      ['recover', 72],
    ] as const) {
      for (let i = 0; i <= ticks; i++) {
        v.anim = anim;
        v.animProgress = i / ticks;
        v.animTime = i * FIXED_DT;
        rig.pose(v, FIXED_DT);
        expect(sword.matrixWorld.determinant()).toBeCloseTo(1, 6);
        for (const [hand, arm, z] of [
          [handR, armR, 0.068],
          [handL, armL, -0.092],
        ] as const) {
          const socket = new T.Vector3(0, 0, z).applyMatrix4(sword.matrixWorld);
          expect(point(hand).distanceTo(socket)).toBeLessThan(1e-6);
          expect(new T.Vector3(0, 1, 0).applyMatrix4(arm.matrixWorld).distanceTo(socket)).toBeLessThan(1e-6);
        }
        expect(point(offhand).distanceTo(point(handL))).toBeLessThan(1e-6);
        expect(point(handR).distanceTo(point(handL))).toBeCloseTo(0.16, 6);
        const current = tip(rig);
        if (anim === 'windup' && i >= 18) {
          expect(point(handL).y).toBeGreaterThan(1.59);
          expect(rig.wisp!.charge).toBe(1);
          if (i > 18) expect(current.distanceTo(prev)).toBeLessThan(1e-6);
        }
        if (anim === 'rush') {
          expect(edge().dot(lane)).toBeGreaterThan(0.85);
          for (const hand of [handR, handL]) {
            // Include the actual curved tip and both hand offsets, not just the hilt axis.
            expect(current.clone().sub(point(hand)).dot(lane)).toBeLessThan(-0.5);
          }
        }
        if (anim === 'attack') {
          const motion = current.clone().sub(prev);
          if (i > 0 && motion.length() > 0.0001)
            expect(motion.normalize().dot(edge().add(prevEdge).normalize())).toBeGreaterThan(0.99);
          // The 1.8 m wedge is a damage limit, not a cue to extend the point
          // 1.8 m down the lane. The player stands 1.2 m from the stop.
          const steel = new T.Vector3(0, 0.032, 0.46).applyMatrix4(sword.matrixWorld);
          if (i === 4) expect(steel.x).toBeLessThan(-0.1);
          if (i === 5) {
            const visible = current.clone().sub(point(handR)).normalize();
            expect(Math.abs(visible.dot(lane))).toBeLessThan(0.15);
            expect(Math.abs(blade().dot(lane))).toBeLessThan(0.15);
            expect(current.x).toBeLessThan(-0.5);
            expect(steel.distanceTo(new T.Vector3(0, 1.1, 1.2))).toBeLessThan(0.1);
            expect(edge().x).toBeGreaterThan(0.55);
            expect(edge().y).toBeLessThan(-0.75);
          }
          if (i === 6) expect(steel.x).toBeGreaterThan(0.15);
          if (i === 8) expect(current.x).toBeGreaterThan(0.5);
        }
        if (anim === 'recover') {
          expect(current.z).toBeLessThan(1.2);
          expect(current.y).toBeGreaterThan(0.09);
        }
        prev = current;
        prevEdge = edge();
      }
    }
    rig.dispose();
  });

  it('warms the actual Wisp buffers and shader variants under the Ronin without spawning a Wisp', async () => {
    const scene = new T.Scene(), renderer = new InkCharacterRenderer();
    renderer.init(scene);
    await renderer.ready;
    const boss: CharacterView = { ...hero(), id: 9, kind: 'shogun', boss: 'hollowRonin' };
    try {
      renderer.sync([boss], FIXED_DT, 0);
      renderer.warmVariants();
      renderer.warmVariants();
      const warm = scene.getObjectByName('wisp-warm')!;
      expect(warm.visible).toBe(false);
      expect(warm.children).toHaveLength(3);
      expect(scene.getObjectByName('ninja')).toBeUndefined();
      renderer.sync([boss, spirit()], FIXED_DT, 1);
      const live = scene.getObjectByName('ninja')!;
      for (let i = 0; i < 3; i++) {
        const a = warm.children[i] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
        const b = live.children[i] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
        expect(a.geometry).toBe(b.geometry);
        expect(a.material.defines).toEqual(b.material.defines);
        expect(a.material.vertexShader).toBe(b.material.vertexShader);
        expect(a.material.fragmentShader).toBe(b.material.fragmentShader);
        expect(a.material.uniforms.sockets.value).not.toBe(b.material.uniforms.sockets.value);
      }
    } finally {
      renderer.dispose();
    }
  });

  it('does not finish a cut cancelled during the tick-four spacing hold', () => {
    const v = spirit(),
      rig = new Rig(library, 'ninja', 'wisp');
    v.anim = 'attack';
    v.animProgress = 0.25;
    rig.pose(v, FIXED_DT);
    const held = tip(rig);
    for (let i = 0; i < 15; i++) {
      rig.pose(v, FIXED_DT);
      expect(tip(rig).distanceTo(held)).toBeLessThan(1e-6);
    }
    v.anim = 'recover';
    for (let i = 0; i <= 72; i++) {
      v.animProgress = i / 72;
      rig.pose(v, FIXED_DT);
      if (!i) expect(tip(rig).distanceTo(held)).toBeLessThan(1e-6);
      expect(tip(rig).x).toBeLessThan(-0.5);
    }
    rig.dispose();
  });
});

it.each([0.28, 0.2, 0.08])('leads the heavy cut with the bevel after a %s s tell', startup => {
  const rig = new Rig(library, 'player');
  const v = hero();
  const previous = new T.Vector3();
  const end = startup + 0.1;
  let speed = 0, alignment = -1;
  for (let i = -20; i / 60 < end; i++) {
    if (i >= 0) {
      v.anim = 'heavyAttack';
      v.animTime = i / 60;
      v.animProgress = v.animTime / (end + 0.42);
      v.attackPhase = v.animTime < startup ? 'startup' : 'active';
      v.plantAt = 0.4 * end / (end + 0.42);
    }
    rig.pose(v, FIXED_DT);
    const sword = rig.parts.sword.matrixWorld;
    const tip = new T.Vector3(0, -0.122, 1.059).applyMatrix4(sword);
    const step = tip.clone().sub(previous);
    if ((i - 1) / 60 >= startup && step.length() > speed) {
      speed = step.length();
      alignment = step.normalize().dot(new T.Vector3().setFromMatrixColumn(sword, 1).normalize());
    }
    previous.copy(tip);
  }
  rig.dispose();
  expect(alignment).toBeGreaterThan(0.65);
});

describe.each([30, 60, 144])('ability poses at %i Hz', (hz) => {
  const dt = 1 / hz;
  const point = (part: T.Object3D) => new T.Vector3().setFromMatrixPosition(part.matrixWorld);
  const tip = (r: Rig) => new T.Vector3(0, -0.122, 1.059).applyMatrix4(r.parts.sword.matrixWorld);

  it('crosses centre once after the approach and holds both world plants', () => {
    const rig = new Rig(library, 'player');
    const v = hero();
    rig.pose(v, dt);
    v.anim = 'finisher';
    let previous = -1,
      crossings = 0;
    const plants = new Map<string, T.Vector3>();
    for (let frame = 0; frame < hz * 0.6; frame++) {
      const time = frame * dt;
      v.animTime = time;
      v.animProgress = time / 0.6;
      // Worst alignment: the first rendered attack still shows the old
      // position. Combat arrives one fixed tick before the displayed root.
      v.pos.z = (14 / 9) * Math.min(1, time / (8 * FIXED_DT));
      rig.pose(v, dt);
      if (time < 0.14) continue;
      const p = tip(rig);
      if (previous < 0 && p.x >= 0) {
        crossings++;
        expect(time).toBeGreaterThan(0.2);
        expect(time).toBeLessThan(0.28);
        expect(p.z).toBeGreaterThan(1.6);
        expect(p.y).toBeGreaterThan(0.8);
      }
      previous = p.x;
      if (time < 0.24) continue;
      for (const foot of ['footL', 'footR'] as const) {
        const world = point(rig.parts[foot]).add(v.pos);
        expect(world.distanceTo(plants.get(foot) ?? world)).toBeLessThan(0.001);
        plants.set(foot, world);
      }
    }
    expect(crossings).toBe(1);
    rig.dispose();
  });

  it.each(['blade', 'archer', 'bandit', 'heavy'] as const)(
    'releases the %s guard and continues falling across finished → dead',
    (variant) => {
      const rig = new Rig(library, 'ninja', variant);
      const v: CharacterView = {
        ...hero(),
        kind: 'ninja',
        ninjaClass: variant,
        height: variant === 'heavy' ? 2.05 : 1.7,
        hp: 0,
        anim: 'finished',
      };
      let span = 0;
      for (let frame = 0; frame < hz * 0.6; frame++) {
        v.animTime = frame * dt;
        v.animProgress = v.animTime / 3; // corpse clock, not cut progress
        rig.pose(v, dt);
        if (v.animTime > 0.25 && v.animTime < 0.36) {
          span = Math.max(span, point(rig.parts.handL).distanceTo(point(rig.parts.handR)));
          if (variant === 'heavy' || variant === 'bandit') {
            const grip = point(rig.parts.handR);
            expect(tip(rig).distanceTo(grip)).toBeGreaterThan(0.7);
            expect(tip(rig).z).toBeLessThan(grip.z);
          }
        }
      }
      expect(span).toBeGreaterThan(1);
      const head = point(rig.parts.hood);
      rig.pose({ ...v, anim: 'dead', animTime: 0 }, dt);
      expect(point(rig.parts.hood).distanceTo(head)).toBeLessThan(0.19);
      rig.pose({ ...v, anim: 'dead', animTime: 1.6 }, dt);
      expect(point(rig.parts.hood).y).toBeLessThan(0.5);
      rig.dispose();
    },
  );

  it.each([
    ['blade', 'knockdown'],
    ['archer', 'knockdown'],
    ['bandit', 'knockdown'],
    ['blade', 'launched'],
    ['archer', 'stagger'],
    ['heavy', 'stagger'],
  ] as const)('keeps the displayed %s %s through execution entry and falls before dead', (variant, opening) => {
    const rig = new Rig(library, 'ninja', variant);
    const v: CharacterView = {
      ...hero(),
      kind: 'ninja',
      ninjaClass: variant,
      anim: opening,
      height: variant === 'heavy' ? 2.05 : 1.7,
      grounded: opening !== 'launched',
      guard: variant === 'heavy' ? 'open' : undefined,
      guardBroken: variant === 'heavy',
    };
    for (let i = 0; i < 0.45 * hz; i++) {
      v.animTime = i * dt;
      v.animProgress = v.animTime / (opening === 'knockdown' ? 0.675 : 1.5);
      rig.pose(v, dt);
    }
    const head = point(rig.parts.hood);
    const hips = point(rig.parts.hips);
    if (opening === 'knockdown') expect(head.y).toBeLessThan(0.5);
    v.anim = 'finished';
    v.hp = 0;
    for (let i = 1; i < hz * 0.6; i++) {
      v.animTime = i * dt;
      v.animProgress = v.animTime / 3;
      rig.pose(v, dt);
      const current = point(rig.parts.hood);
      if (i === 1) {
        expect(current.distanceTo(head)).toBeLessThan(0.01);
        expect(point(rig.parts.hips).distanceTo(hips)).toBeLessThan(0.01);
      }
      if (opening === 'knockdown') expect(current.y).toBeLessThan(head.y + 0.15);
      if (v.animTime >= 0.52) expect(current.y).toBeLessThan(0.3);
    }
    rig.dispose();
  });

  it('plays the published 2× combo clock once, with fixed toes after every plant deadline', () => {
    const fast = new Rig(library, 'player'),
      normal = new Rig(library, 'player');
    fast.pose(hero(), dt);
    normal.pose(hero(), dt);
    let z = 0;
    for (const [comboIndex, duration, plantAt, distance] of [
      [0, 0.3, 0.187, 0.5],
      [1, 0.4, 0.22, 0.4],
      [2, 0.58, 0.207, 0.8],
    ]) {
      const plants = new Map<string, T.Vector3>();
      let samples = 0;
      for (let frame = 0; frame * 2 * dt < duration; frame++) {
        const t = frame * 2 * dt,
          p = t / duration;
        const v: CharacterView = {
          ...hero(),
          anim: 'swipe',
          comboIndex,
          animTime: t,
          animProgress: p,
          plantAt,
          attackPhase: p < plantAt ? 'startup' : p < 0.65 ? 'active' : 'recovery',
          pos: { x: 0, y: 0, z: z + distance * Math.min(1, p / plantAt) },
        };
        fast.pose({ ...v, attackRate: 2 }, dt);
        normal.pose(v, 2 * dt);
        if (p < plantAt) continue;
        expect(tip(fast).distanceTo(tip(normal))).toBeLessThan(0.001);
        samples++;
        for (const foot of ['footL', 'footR'] as const) {
          const world = point(fast.parts[foot]).add(v.pos);
          expect(world.y).toBeLessThan(0.03);
          expect(world.distanceTo(plants.get(foot) ?? world)).toBeLessThan(0.001);
          plants.set(foot, world);
        }
      }
      expect(samples).toBeGreaterThan(2);
      z += distance;
    }
    fast.dispose();
    normal.dispose();
  });

  it('keeps the jump and double jump through two air steps, including lockout', () => {
    const rig = new Rig(library, 'player'),
      control = new Rig(library, 'player');
    const v: CharacterView = { ...hero(), grounded: false, anim: 'jump', airPhaseLeft: 2, vel: { x: 0, y: 6, z: 8 } };
    for (let frame = 0; frame < hz * 1.1; frame++) {
      const time = frame * dt;
      if (frame === Math.round(0.1 * hz) || frame === Math.round(0.65 * hz)) {
        const from = v.pos,
          to = { ...from, z: from.z + 6 };
        rig.abilities!.use({ ownerId: 1, id: 'phase', pos: from, dir: { x: 0, y: 0, z: 1 }, to }, time);
        rig.abilities!.vanish({ actorId: 1, phase: 'vanish', from, to, duration: 0.1 });
        v.pos = to;
        v.airPhaseLeft = v.airPhaseLeft! - 1;
        v.phaseLock = 0.5;
      }
      v.anim = time < 0.52 ? 'jump' : 'doubleJump';
      v.animTime = time < 0.52 ? time : time - 0.52;
      v.presence = (v.phaseLock ?? 0) > 0.4 ? 0 : 1;
      rig.abilities!.blink(v, time);
      if (v.phaseLock) v.phaseLock = Math.max(0, v.phaseLock - dt);
      if (!v.presence && !rig.abilities!.launching) continue;
      rig.pose(v, dt, dt, time);
      control.pose({ ...v, presence: 1, phaseLock: 0 }, dt, dt, time);
      for (const key of ['hood', 'handR', 'handL', 'footL', 'footR'] as const) {
        expect(point(rig.parts[key]).distanceTo(point(control.parts[key]))).toBeLessThan(0.001);
      }
    }
    expect(v.airPhaseLeft).toBe(0);
    rig.dispose();
    control.dispose();
  });
});

// Read the same rigid joint palette used by the vertex shader.
function samples(r: Rig, g: T.BufferGeometry, measure: (p: T.Vector3, joint: Joint, dye: number) => void) {
  const { position, swatch } = g.attributes;
  const point = new T.Vector3(),
    turn = new T.Matrix4().makeRotationY(r.yaw);
  for (let i = 0; i < position.count; ++i) {
    const j = swatch.getX(i);
    measure(
      point.fromBufferAttribute(position, i).applyMatrix4(r.matrices[j]).applyMatrix4(turn),
      joints[j],
      swatch.getY(i),
    );
  }
}

describe('Archer star evasion', () => {
  const height = (rig: Rig) => rig.parts.hood.matrixWorld.elements[13];
  it('ducks below the star on the first owed move, keeps the bow up and exits on a hit', () => {
    const rig = new Rig(library, 'ninja', 'archer');
    const v: CharacterView = { ...hero(), kind: 'ninja', ninjaClass: 'archer', awareness: 'alert' };
    rig.pose(v, FIXED_DT);
    const up = height(rig);
    const feet = [rig.parts.footL, rig.parts.footR].map(f => new T.Vector3().setFromMatrixPosition(f.matrixWorld));
    for (let i = 0; i <= 12; i++) {
      v.starEvade = { n: 0, t: i / 21, kind: 'duck', fromYaw: 0 };
      rig.pose(v, FIXED_DT);
    }
    expect(height(rig)).toBeLessThan(up - 0.5);
    expect(rig.parts.bow.matrixWorld.elements[13]).toBeGreaterThan(0.3);
    for (const [i, f] of [rig.parts.footL, rig.parts.footR].entries())
      expect(new T.Vector3().setFromMatrixPosition(f.matrixWorld).distanceTo(feet[i])).toBeLessThan(0.04);
    v.starEvade = undefined;
    v.anim = 'hurt';
    rig.pose(v, FIXED_DT);
    expect(height(rig)).toBeGreaterThan(up - 0.2);
    rig.dispose();
  });

  it('leads a retreat with the rear foot and brings it down when a rail stops the step', () => {
    const rig = new Rig(library, 'ninja', 'archer');
    const v: CharacterView = { ...hero(), kind: 'ninja', ninjaClass: 'archer', awareness: 'alert' };
    const { footR, footL } = rig.parts;
    for (let i = 0; i <= 16; i++) {
      v.starEvade = { n: 0, t: i / 30, kind: 'step', fromYaw: 0 };
      v.vel.z = i > 0 && i <= 8 ? -2 : 0;
      v.pos.z += v.vel.z * FIXED_DT;
      rig.pose(v, FIXED_DT);
      if (i === 8) {
        expect(footR.matrixWorld.elements[13]).toBeGreaterThan(0.12);
        expect(footL.matrixWorld.elements[13]).toBeLessThan(0.05);
      }
    }
    for (const foot of [footL, footR]) expect(foot.matrixWorld.elements[13]).toBeLessThan(0.05);
    expect(height(rig)).toBeLessThan(1.4);
    rig.dispose();
  });

  it.each([-1, 1])('carries a running plant through the lateral bound %i', (side) => {
    // Both supports, touchdown and flight, including the worst phases in a 49-start sweep.
    for (const ticks of [20, 22, 25, 27, 48, 53, 55, 63]) {
      const rig = new Rig(library, 'ninja', 'archer');
      const v: CharacterView = { ...hero(), kind: 'ninja', ninjaClass: 'archer', awareness: 'alert', anim: 'run' };
      const feet = [rig.parts.footL, rig.parts.footR];
      const last = [new T.Vector3(), new T.Vector3()];
      const point = new T.Vector3();
      let worst = 0, contacts = 0, peak = 0;
      for (let i = -ticks; i <= 30; i++) {
        v.animTime = (ticks + i) * FIXED_DT;
        v.vel.z = i <= 0 ? 6.5 : 0;
        v.pos.z = Math.min(i, 0) * 6.5 * FIXED_DT;
        if (i >= 0) {
          const x = side * 1.05 * (1 - Math.cos(Math.PI * i / 30));
          v.vel.x = (x - v.pos.x) / FIXED_DT;
          v.pos.x = x;
          v.anim = i === 0 || Math.abs(v.vel.x) > 4 ? 'run' : 'walk';
          v.starEvade = { n: 1, t: i / 30, kind: 'step', fromYaw: 0 };
        }
        rig.pose(v, FIXED_DT);
        if (i < -1) continue;
        for (const [j, foot] of feet.entries()) {
          point.setFromMatrixPosition(foot.matrixWorld).add(v.pos);
          if (i >= 0) {
            const travel = Math.hypot(last[j].x - point.x, last[j].z - point.z);
            peak = Math.max(peak, travel);
            if (Math.max(last[j].y, point.y) < 0.05) {
              contacts++;
              worst = Math.max(worst, travel);
            }
          }
          last[j].copy(point);
        }
      }
      expect(contacts).toBeGreaterThanOrEqual(15);
      expect(worst, `run ${ticks}`).toBeLessThan(0.0005);
      expect(peak, `swing ${ticks}`).toBeLessThan(0.32);
      rig.dispose();
    }
  });

  it.each([-1, 1])('plants through a side step %i even when a star restarts the cue', (side) => {
    const rig = new Rig(library, 'ninja', 'archer');
    const v: CharacterView = { ...hero(), kind: 'ninja', ninjaClass: 'archer', awareness: 'alert' };
    const feet = [rig.parts.footL, rig.parts.footR];
    let planted = 0;
    const previous = [0, 0];
    for (let i = 0; i <= 30; i++) {
      const x = side * 1.05 * (1 - Math.cos(Math.PI * i / 30));
      v.vel.x = (x - v.pos.x) * 60;
      v.pos.x = x;
      v.anim = Math.abs(v.vel.x) > 4 ? 'run' : 'walk';
      v.starEvade = { n: i >= 11 ? 1 : 0, t: i >= 11 ? (i - 11) / 19 : i / 30, kind: 'step', fromYaw: 0 };
      rig.pose(v, FIXED_DT);
      expect(rig.yaw).toBeCloseTo(0);
      if (i >= 9 && i <= 20) expect(height(rig)).toBeLessThan(1.4);
      const xs = feet.map(f => f.matrixWorld.elements[12] + x);
      if (i >= 5 && i <= 24 && xs.some((p, j) => Math.abs(p - previous[j]) < 0.02)) planted++;
      previous.splice(0, 2, ...xs);
    }
    expect(planted).toBeGreaterThanOrEqual(16);
    rig.dispose();
  });
});

describe('3D character renderer', () => {
  it('keeps a protected finishing cut opaque without removing the usual invulnerability fade', async () => {
    const renderer = new InkCharacterRenderer(),
      scene = new T.Scene();
    renderer.init(scene);
    await renderer.ready;
    const v = hero();
    v.invulnerable = true;
    const victim: CharacterView = {
      ...hero(),
      id: 2,
      kind: 'ninja',
      ninjaClass: 'blade',
      anim: 'knockdown',
      animProgress: 0.67,
      animTime: 0.45,
    };
    renderer.sync([v, victim], FIXED_DT, 0);
    const layers: T.ShaderMaterial[] = [];
    scene.getObjectByName('player')!.traverse((o) => {
      if (o instanceof T.Mesh && o.material.uniforms?.fade && o.material.uniforms.ghost) layers.push(o.material);
    });
    expect(layers.length).toBeGreaterThan(0);
    expect(layers[0].uniforms.fade.value).toBeCloseTo(0.66);
    v.anim = 'finisher';
    victim.anim = 'finished';
    for (let i = 0; i < 36; i++) {
      v.animTime = i * FIXED_DT;
      v.animProgress = i / 36;
      victim.animTime = v.animTime + FIXED_DT;
      renderer.sync(i % 2 ? [v, victim] : [victim, v], FIXED_DT, victim.animTime);
      for (const m of layers) expect(m.uniforms.fade.value).toBe(1);
      if (i === 14) {
        const rig = renderer['actors'].get(v.id)!.rig;
        const tip = new T.Vector3(0, -0.122, 1.059).applyMatrix4(rig.parts.sword.matrixWorld);
        expect(tip.z).toBeGreaterThan(1.5);
        expect(tip.y).toBeGreaterThan(0);
        expect(tip.y).toBeLessThan(0.45);
      }
    }
    renderer.dispose();
  });

  it('carries both Berserk links through consecutive startup, contact and recovery samples at 60 Hz', () => {
    const rig = new Rig(library, 'player');
    const v = hero();
    const wrist = new T.Vector3(),
      tip = new T.Vector3();
    const wristStep = new T.Vector3(),
      tipStep = new T.Vector3();
    rig.abilities!.use({ ownerId: v.id, id: 'berserk', pos: v.pos, dir: v.vel }, 0);
    v.berserk = true;
    v.attackRate = 2;
    // The real chain cancels I and II during contact, not after recovery.
    for (let tick = 0; tick <= 48; tick++) {
      if (tick >= 16) {
        v.anim = 'swipe';
        const index = (v.comboIndex = tick < 21 ? 0 : tick < 28 ? 1 : 2);
        const frame = tick - [16, 21, 28][index];
        v.animTime = 2 * frame * FIXED_DT;
        v.animProgress = v.animTime / [0.3, 0.4, 0.58][index];
        if (frame > 9) v.animProgress = 0.51724 + (frame - 9) * 0.04023;
        v.plantAt = [0.187, 0.22, 0.207][index];
        v.attackPhase = frame < [2, 5, 6][index] ? 'startup' : frame < 9 ? 'active' : 'recovery';
      }
      rig.pose(v, FIXED_DT, FIXED_DT, tick * FIXED_DT);
      const hand = new T.Vector3().setFromMatrixPosition(rig.parts.handR.matrixWorld);
      const end = new T.Vector3(0, -0.122, 1.059).applyMatrix4(rig.parts.sword.matrixWorld);
      const handTravel = hand.clone().sub(wrist);
      const tipTravel = end.clone().sub(tip);
      if (v.comboIndex) {
        // A >90° reversal must come through a slow sample (under a
        // quarter of the wrist/blade's full-speed travel at 60 Hz).
        if (handTravel.dot(wristStep) < 0)
          expect(Math.min(handTravel.length(), wristStep.length()), `wrist turn ${tick}`).toBeLessThan(0.055);
        if (tipTravel.dot(tipStep) < 0)
          expect(Math.min(tipTravel.length(), tipStep.length()), `tip turn ${tick}`).toBeLessThan(0.14);
        expect(handTravel.length(), `wrist tick ${tick}`).toBeLessThan(0.33);
        expect(tipTravel.length(), `tip tick ${tick}`).toBeLessThan(0.72);
        if (v.attackPhase === 'active') {
          expect(hand.distanceTo(end)).toBeGreaterThan(0.7);
          expect(tipTravel.length(), `cut tick ${tick}`).toBeGreaterThan(0.3);
        }
      }
      wristStep.copy(handTravel);
      tipStep.copy(tipTravel);
      wrist.copy(hand);
      tip.copy(end);
    }
    rig.dispose();
  });

  it('publishes the rendered master blade in world space only while visible', async () => {
    const renderer = new InkCharacterRenderer(),
      scene = new T.Scene(),
      events = new EventBus<GameEvents>();
    renderer.init(scene);
    await renderer.ready;
    renderer.attach(events);
    const v: CharacterView = {
      ...hero(),
      kind: 'shogun',
      boss: 'shogun',
      height: 2.5,
      pos: { x: 9, y: 4, z: -5 },
      yaw: 1.2,
    };
    try {
      renderer.sync([v], FIXED_DT, 1);
      const blade = scene.userData.masterBlade;
      const { grip, tip, inkTip } = blade;
      expect(inkTip).toEqual(tip);
      events.emit('swipe', {
        ownerId: v.id,
        pos: v.pos,
        dir: { x: Math.sin(v.yaw), y: 0, z: Math.cos(v.yaw) },
        planeNormal: { x: 0, y: 1, z: 0 },
        radius: 2.6,
        arc: 2.44,
        comboIndex: 0,
        air: false,
      });
      renderer.sync(
        [{ ...v, anim: 'attack', telegraph: 'slash', attackPhase: 'active', animProgress: 0.5 }],
        FIXED_DT,
        2,
      );
      expect(scene.userData.masterBlade).toBe(blade);
      expect(blade).toMatchObject({ id: v.id, time: 2 });
      expect(blade.grip).toBe(grip);
      expect(blade.tip).toBe(tip);
      expect(blade.inkTip).toBe(inkTip);
      const root = scene.getObjectByName('shogun')!;
      const sockets = (root.children[0] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>).material.uniforms.sockets.value;
      const world = (joint: Joint, z: number) =>
        root.localToWorld(new T.Vector3(0, 0, z).applyMatrix4(sockets[joints.indexOf(joint)]));
      expect(grip.distanceTo(world('sword', 0))).toBeLessThan(1e-6);
      expect(tip.distanceTo(world('sword', masterPointZ))).toBeLessThan(1e-6);
      expect(inkTip.distanceTo(world('offhand', 1))).toBeLessThan(1e-6);
      expect(Math.hypot(inkTip.x - v.pos.x, inkTip.z - v.pos.z)).toBeCloseTo(2.6, 5);
      renderer.sync([{ ...v, presence: 0 }], FIXED_DT, 3);
      expect(scene.userData.masterBlade).toBeUndefined();
      renderer.sync([v], FIXED_DT, 4);
      expect(inkTip).toEqual(tip);
      renderer.sync([], FIXED_DT, 5);
      expect(scene.userData.masterBlade).toBeUndefined();
      renderer.sync([v], FIXED_DT, 6);
      expect(scene.userData.masterBlade).toBe(blade);
    } finally {
      renderer.dispose();
    }
    expect(scene.userData.masterBlade).toBeUndefined();
  });

  it('shares one UAL load across independent gameplay and power-card lifetimes', async () => {
    const loader = vi.mocked(GLTFLoader.prototype.loadAsync);
    const initial = loader.mock.calls.length;
    const game = new InkCharacterRenderer(),
      card = new InkCharacterRenderer(),
      stale = new InkCharacterRenderer();
    const main = new T.Scene(),
      preview = new T.Scene();
    game.init(main);
    stale.init(new T.Scene());
    stale.dispose();
    card.init(preview);
    await Promise.all([game.ready, stale.ready, card.ready]);
    expect(loader.mock.calls.length - initial).toBe(2); // one body, one moves file
    const view = hero();
    game.sync([view], FIXED_DT, 0);
    card.sync([{ ...view, anim: 'jump', grounded: false }], FIXED_DT, 0);
    const skin = (scene: T.Scene) => scene.getObjectByProperty('isSkinnedMesh', true) as T.SkinnedMesh;
    const a = skin(main),
      b = skin(preview);
    expect(a.skeleton.bones[0]).not.toBe(b.skeleton.bones[0]);
    expect(a.geometry.attributes.position).toBe(b.geometry.attributes.position);
    expect(a.geometry).not.toBe(b.geometry);
    const mainDisposed = vi.fn(),
      previewDisposed = vi.fn();
    a.geometry.addEventListener('dispose', mainDisposed);
    b.geometry.addEventListener('dispose', previewDisposed);
    card.dispose();
    expect(previewDisposed).toHaveBeenCalledOnce();
    expect(mainDisposed).not.toHaveBeenCalled();
    const reopened = new InkCharacterRenderer();
    reopened.init(preview);
    await reopened.ready;
    expect(loader.mock.calls.length - initial).toBe(2);
    game.dispose();
    expect(mainDisposed).toHaveBeenCalledOnce();
    reopened.sync([view], FIXED_DT, FIXED_DT);
    expect(skin(preview).geometry.attributes.position).toBe(a.geometry.attributes.position);
    reopened.dispose();
    const restart = new InkCharacterRenderer();
    restart.init(main);
    await restart.ready;
    expect(loader.mock.calls.length - initial).toBe(4);
    restart.dispose();
  });

  it('staggers character LOD, carries only unposed time and draws attached scarves between poses', async () => {
    const renderer = new InkCharacterRenderer(),
      scene = new T.Scene();
    renderer.init(scene);
    await renderer.ready;
    const me = hero();
    const a: CharacterView = { ...hero(), id: 4, kind: 'ninja' };
    const b: CharacterView = { ...hero(), id: 5, kind: 'ninja' };
    const spy = vi.spyOn(Rig.prototype, 'pose');
    const steps = (id: number) =>
      spy.mock.calls.filter(([v]) => v.id === id).map(([, dt]) => Math.round(dt / FIXED_DT));
    let tick = 0;
    function frame(distance: number) {
      tick++;
      me.pos.x = distance;
      b.pos.z = a.pos.z = tick * 0.07;
      renderer.sync([a, b, me], FIXED_DT, tick * FIXED_DT);
    }
    try {
      frame(91);
      const root = scene.getObjectByName('ninja')!;
      const scarf = scene.children.find((o) => o instanceof T.Mesh)!;
      const offset = scarf.position.clone().sub(root.position);
      frame(91);
      expect(root.position.distanceTo(a.pos)).toBeLessThan(1e-6);
      expect(scarf.position.clone().sub(root.position).distanceTo(offset)).toBeLessThan(1e-6);
      for (let i = 3; i <= 8; i++) frame(91);
      expect(steps(a.id)).toEqual([1, 3, 4]);
      expect(steps(b.id)).toEqual([1, 2, 4]);
      // The nested 4/2/1 schedule now moves to 45/35 m for troops.
      frame(40);
      frame(40);
      frame(40);
      frame(34);
      frame(34);
      expect(steps(a.id)).toEqual([1, 3, 4, 2, 2, 1]);
      expect(steps(b.id)).toEqual([1, 2, 4, 2, 2, 1, 1]);
      expect(steps(me.id)).toEqual(Array(13).fill(1));
      frame(91);
      a.ninjaClass = 'phantom';
      frame(91);
      expect(steps(a.id).at(-1)).toBe(1);
      expect(scene.children).not.toContain(root);
      frame(91);
      a.presence = 0;
      frame(91);
      expect(scene.children.filter((o) => o.name === 'ninja' && !o.visible)).toHaveLength(1);
      a.presence = 1;
      frame(91);
      expect(scene.children.filter((o) => o.name === 'ninja' && o.visible)).toHaveLength(2);
    } finally {
      spy.mockRestore();
      renderer.dispose();
    }
  });
  it('outside his view a fighter beyond 12 m moves his bones in every third picture, in the picture that shows him at once', async () => {
    const renderer = new InkCharacterRenderer(), scene = new T.Scene(), camera = new T.PerspectiveCamera(60, 2, 0.1, 500);
    renderer.init(scene);
    await renderer.ready;
    const me = hero();
    const foe: CharacterView = { ...hero(), id: 4, kind: 'ninja', anim: 'run', awareness: 'alert', targetId: me.id };
    const spy = vi.spyOn(Rig.prototype, 'pose');
    let tick = 0;
    /** Is he posed in this picture? The camera stands at the player and looks along z. */
    const posed = (z: number, look: 1 | -1) => {
      Object.assign(foe.pos, { x: 0, z: z + 0.05 * ++tick });
      camera.position.set(0, 1.5, 0);
      camera.lookAt(0, 1.5, look);
      const before = spy.mock.calls.filter(([v]) => v.id === foe.id).length;
      renderer.sync([foe, me], FIXED_DT, tick * FIXED_DT);
      return spy.mock.calls.filter(([v]) => v.id === foe.id).length > before;
    };
    const share = (z: number, look: 1 | -1) => Array.from({ length: 9 }, () => posed(z, look)).filter(Boolean).length;
    try {
      expect(share(20, -1), 'before anything has been drawn the view is unknown').toBe(9);
      camera.userData.cinematic = false; // (as main.ts marks its camera)
      const coat = scene.getObjectByName('ninja')!.children[0] as T.Mesh;
      coat.onBeforeRender(null!, scene, camera, coat.geometry, coat.material as T.Material, null!);
      expect(share(20, 1), 'in the view').toBe(9);
      expect(share(20, -1), 'behind him').toBe(3);
      expect(posed(20, 1), 'the picture that shows him again').toBe(true);
      expect(share(8, -1), 'close behind him').toBe(9);
      foe.telegraph = 'slash';
      expect(share(20, -1), 'with a warning').toBe(9);
    } finally {
      spy.mockRestore();
      renderer.dispose();
    }
  });
  it('fades troops and sibling scarves through held frames, culling at 300 horizontal metres but resting only past 315 m', async () => {
    const renderer = new InkCharacterRenderer(),
      scene = new T.Scene();
    renderer.init(scene);
    await renderer.ready;
    const me = hero(),
      v: CharacterView = { ...hero(), id: 4, kind: 'ninja' };
    const spy = vi.spyOn(Rig.prototype, 'pose');
    let tick = 0;
    function frame(d: number) {
      me.pos = { x: d * 0.6, y: 500, z: d * 0.8 };
      renderer.sync([v, me], FIXED_DT, ++tick * FIXED_DT);
    }
    try {
      expect(CHARACTER_DRAW_DISTANCE).toBe(300);
      frame(270);
      const root = scene.getObjectByName('ninja')!,
        scarf = scene.children.find((o) => o instanceof T.Mesh) as T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
      const fade = (root.children[0] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>).material.uniforms.fade;
      expect(scarf.material.uniforms.fade).toBe(fade);
      expect(fade.value).toBe(1);
      frame(285);
      expect(fade.value).toBeCloseTo(0.52, 2);
      frame(301); // off-beat: no pose update on this tick
      expect(fade.value).toBe(0);
      expect(root.visible || scarf.visible || scene.userData.weaponTips.has(v.id)).toBe(false);
      expect(spy.mock.calls.filter(([actor]) => actor === v)).toHaveLength(1);
      for (let i = 0; i < 8; i++) frame(316);
      expect(spy.mock.calls.filter(([actor]) => actor === v)).toHaveLength(1);
      expect(root.visible || scarf.visible).toBe(false);
      frame(315); // full pose before the first visible metre
      expect(spy.mock.calls.filter(([actor]) => actor === v)).toHaveLength(2);
      expect(root.visible || scarf.visible).toBe(false);
      expect(scene.getObjectByName('player')!.visible).toBe(true);
      frame(299);
      expect(fade.value).toBeGreaterThan(0);
      expect(fade.value).toBeLessThan(0.005);
      expect(root.visible && scarf.visible).toBe(true);
      frame(300);
      expect(root.visible || scarf.visible).toBe(false);
      renderer.sync([v], FIXED_DT, ++tick * FIXED_DT);
      expect(root.visible && scarf.visible).toBe(true);
      expect(fade.value).toBe(1);
    } finally {
      spy.mockRestore();
      renderer.dispose();
    }
  });
  it('keeps distant archers and other engaged troops visible from the first tell through release', async () => {
    const renderer = new InkCharacterRenderer(),
      scene = new T.Scene();
    renderer.init(scene);
    await renderer.ready;
    const me = hero(),
      archer: CharacterView = { ...hero(), id: 4, kind: 'ninja', ninjaClass: 'archer' };
    me.pos.z = 301;
    let tick = 0;
    const frame = (cue: Partial<CharacterView>) => {
      renderer.sync([{ ...archer, ...cue }, me], FIXED_DT, ++tick * FIXED_DT);
      const { root, scarf } = renderer['actors'].get(archer.id)!;
      const coat = root.children[0] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
      return [root.visible, scarf!.mesh.visible, coat.material.uniforms.fade.value];
    };
    try {
      expect(frame({})).toEqual([false, false, 0]);
      const cues: Partial<CharacterView>[] = [
        { anim: 'bowDraw', telegraph: 'shoot' },
        { telegraph: 'shoot' },
        { anim: 'windup' },
        { anim: 'bowDraw' },
        { anim: 'bowRelease' },
        { ninjaClass: 'blade', anim: 'throw' },
        { ninjaClass: 'heavy', attackPhase: 'startup' },
        { awareness: 'alert', targetId: me.id },
        { awareness: 'searching' },
      ];
      for (const cue of cues) expect(frame(cue)).toEqual([true, cue.ninjaClass !== 'heavy', 1]);
      expect(frame({})).toEqual([false, false, 0]);
    } finally {
      renderer.dispose();
    }
  });
  it('fades phantom dissolve ribbons with the body right up to the 300 m edge', async () => {
    const renderer = new InkCharacterRenderer(),
      scene = new T.Scene();
    renderer.init(scene);
    await renderer.ready;
    const me = hero(),
      v: CharacterView = { ...hero(), id: 4, kind: 'ninja', ninjaClass: 'phantom', anim: 'portal', presence: 0.5 };
    try {
      for (const d of [270, 285, 299.9, 300, 301, 299.9, 270]) {
        me.pos.z = d;
        renderer.sync([v, me], 0, 1);
        const root = scene.getObjectByName('ninja')!;
        const coat = root.children[0] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
        const ribbon = root.children.find(
          (o) => o instanceof T.Mesh && o.material.uniforms?.presence && !o.material.uniforms.sockets,
        ) as T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
        expect(root.visible && ribbon.visible).toBe(d < 300);
        // The old material already carried the uniform, but never read it.
        expect(ribbon.material.fragmentShader).toContain(orderedFade);
        expect(coat.material.fragmentShader).toContain(orderedFade);
        const fade = ribbon.material.uniforms.fade.value;
        expect(fade).toBe(coat.material.uniforms.fade.value);
        if (d === 270) expect(fade).toBe(1);
        if (d === 285) expect(fade).toBeCloseTo(0.52, 2);
        if (d >= 299.9) expect(fade).toBeLessThan(0.00005);
        // Invulnerability may thin the body, but not the nearby portal ink.
        if (d === 270) {
          renderer.sync([{ ...v, invulnerable: true }, me], 0, 1);
          expect(coat.material.uniforms.fade.value).toBeCloseTo(0.66);
          expect(ribbon.material.uniforms.fade.value).toBe(1);
        }
      }
    } finally {
      renderer.dispose();
    }
  });
  it('keeps engaged bosses at full range through lost targets and distant portal arrivals', async () => {
    const renderer = new InkCharacterRenderer(),
      scene = new T.Scene();
    renderer.init(scene);
    await renderer.ready;
    const me = hero();
    let tick = 0;
    try {
      for (const boss of ['shogun', 'hollowRonin', 'banditKing', 'dragonEmpress'] as const) {
        const v: CharacterView = { ...hero(), id: 2, kind: 'shogun', boss, height: boss === 'shogun' ? 2.5 : 1.85 };
        const frame = () => renderer.sync([me, v], FIXED_DT, ++tick * FIXED_DT);
        v.pos.z = 900;
        frame();
        const root = scene.getObjectByName('shogun')!;
        expect(root.visible).toBe(false);
        v.awareness = 'alert';
        frame();
        expect(root.visible).toBe(true);
        v.awareness = 'searching';
        frame();
        expect(root.visible).toBe(true);
        // A jump to a debug section can move the player far from an
        // already-started teleport. Even without a target, keep both ramps.
        v.awareness = 'unaware';
        v.anim = 'shadowStep';
        v.presence = 0;
        frame();
        expect(root.visible).toBe(false);
        v.pos.z = -800;
        v.presence = 0.5;
        frame();
        expect(root.visible).toBe(true);
        expect(root.position.z).toBe(-800);
        const mesh = root.children[0] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
        expect(mesh.material.uniforms.fade.value).toBe(1);
        expect(mesh.material.uniforms.presence.value).toBe(0.5);
      }
    } finally {
      renderer.dispose();
    }
  });
  it('tapers troop skin at 18–25 m independently of the costume at 30–42 m, in both directions', async () => {
    const renderer = new InkCharacterRenderer(),
      scene = new T.Scene();
    renderer.init(scene);
    await renderer.ready;
    const me = hero(),
      v: CharacterView = { ...hero(), kind: 'ninja', id: 4 };
    try {
      let time = 0;
      const ranges = [17, 18, 18.01, 22, 24.99, 25, 28, 30, 36, 41.99, 42, 52];
      for (const distance of [...ranges, ...ranges.reverse()]) {
        me.pos.z = distance;
        renderer.sync([v, me], FIXED_DT, (time += FIXED_DT));
        const root = scene.getObjectByName('ninja')!;
        const [costume, outline, skin, edge] = root.children as T.Mesh<T.BufferGeometry, T.ShaderMaterial>[];
        expect(costume.visible && skin.visible).toBe(true);
        expect(outline.visible).toBe(distance < 42);
        expect(edge.visible).toBe(distance < 25);
        const weight = outline.material.uniforms.lineWeight.value;
        const body = edge.material.uniforms.lineWeight.value;
        expect(edge.material.uniforms.fade.value).toBe(body);
        expect(skin.material.uniforms.fade.value).toBe(1);
        if (distance <= 18) expect(body).toBe(1);
        if (distance === 18.01) expect(body).toBeCloseTo(1, 4);
        if (distance === 22) expect(body).toBeCloseTo(0.45, 2);
        if (distance === 24.99) expect(body).toBeLessThan(0.00001);
        if (distance >= 25) expect(body).toBe(0);
        if (distance <= 30) expect(weight).toBe(1);
        if (distance === 36) expect(weight).toBeCloseTo(0.56, 2);
        if (distance >= 41.99) expect(weight).toBeLessThan(0.00001);
      }
      me.pos.z = 60;
      v.anim = 'sprint';
      v.vel.z = 9;
      for (let i = 0; i < 12; i++) renderer.sync([me, v], FIXED_DT, (time += FIXED_DT));
      const root = scene.getObjectByName('ninja')!;
      expect(root.children.filter((o) => o.visible)).toHaveLength(2);
      v.anim = 'swipe';
      renderer.sync([me, v], FIXED_DT, (time += FIXED_DT));
      expect(root.children.filter((o) => o.visible)).toHaveLength(3); // keep the cut
      renderer.sync([v], 0, time);
      expect(scene.getObjectByName('player')).toBeUndefined();
      expect(scene.getObjectByName('ninja')!.children[1].visible).toBe(true);
      expect(scene.getObjectByName('ninja')!.children[3].visible).toBe(true);
      renderer.sync([], 0, time);
      expect(scene.children).toHaveLength(0);
    } finally {
      renderer.dispose();
    }
  });
  it('sheds only crowd skin lines, even when the same actor ID becomes a stronger enemy', async () => {
    const renderer = new InkCharacterRenderer(), scene = new T.Scene();
    renderer.init(scene);
    await renderer.ready;
    const me = hero(), v: CharacterView = { ...hero(), id: 2, kind: 'ninja' };
    me.pos.z = 26;
    try {
      for (const type of ['archer', 'heavy', 'bandit', 'lieutenant', 'blade', 'phantom', 'wanderer', 'berserker'] as const) {
        v.ninjaClass = type;
        renderer.sync([me, v], FIXED_DT, 1);
        const meshes = scene.getObjectByName('ninja')!.children;
        expect(meshes[1].visible, type).toBe(true);
        const skins = meshes.filter(o => o instanceof T.SkinnedMesh);
        if (type === 'wanderer') expect(skins).toHaveLength(0); // full kimono, no mannequin
        else {
          expect(skins[0].visible, type).toBe(true);
          expect(skins[1].visible, type).toBe(!['archer', 'bandit', 'blade'].includes(type));
        }
        expect(scene.getObjectByName('player')!.children[3].visible).toBe(true);
      }
    } finally {
      renderer.dispose();
    }
  });
  it('tracks a 60 Hz archer turn across 30–50 m without batching facing or the scarf knot', async () => {
    const renderer = new InkCharacterRenderer();
    renderer.init(new T.Scene());
    await renderer.ready;
    const me = hero(),
      v: CharacterView = { ...hero(), kind: 'ninja', id: 4, anim: 'walk', ninjaClass: 'archer' };
    // The last four samples fall just past 45 m, spanning one sparse pose.
    const turn = [85, 77.5, 67, 57.4, 49, 42.5];
    let previous = 85,
      peak = 0,
      previousMain = 85,
      peakMain = 0;
    try {
      for (let tick = 0; tick <= 120; tick++) {
        const distance = 30 + tick / 6;
        const degrees = turn[Math.max(0, Math.min(tick - 90, turn.length - 1))];
        v.animTime = tick * FIXED_DT;
        v.yaw = T.MathUtils.degToRad(degrees);
        v.vel.x = Math.sin(v.yaw);
        v.vel.z = Math.cos(v.yaw);
        v.pos.x += v.vel.x * FIXED_DT;
        v.pos.z += v.vel.z * FIXED_DT;
        me.pos.x = v.pos.x;
        me.pos.z = v.pos.z - distance;
        renderer.sync([me, v], FIXED_DT, v.animTime);
        const a = renderer['actors'].get(v.id)!;
        const facing = T.MathUtils.radToDeg(a.root.rotation.y);
        peak = Math.max(peak, Math.abs(facing - previous));
        previous = facing;
        // ceae7b1 sampled every other frame beyond 45 m.
        if (distance <= 45 || (tick + 1 + v.id) % 2 === 0) {
          peakMain = Math.max(peakMain, Math.abs(degrees - previousMain));
          previousMain = degrees;
        }
        const knot = new T.Vector3(0, 0, -0.24)
          .applyMatrix4(a.rig.parts.neck.matrixWorld)
          .applyAxisAngle(new T.Vector3(0, 1, 0), v.yaw)
          .add(a.root.position);
        expect(a.scarf!.mesh.position.distanceTo(knot), `knot at ${distance} m`).toBeLessThan(1e-6);
        expect(facing, `yaw at ${distance} m`).toBeCloseTo(degrees, 6);
      }
      expect(peakMain).toBeCloseTo(20.1);
      expect(peak).toBeLessThanOrEqual(peakMain);
    } finally {
      renderer.dispose();
    }
  });
  it('holds settled silk on the moving knot, then wakes it without a history kick on a tell', async () => {
    const renderer = new InkCharacterRenderer(),
      scene = new T.Scene();
    renderer.init(scene);
    await renderer.ready;
    const me = hero(),
      v: CharacterView = { ...hero(), kind: 'ninja', id: 4, anim: 'walk', ninjaClass: 'archer' };
    v.pos.z = 55;
    v.vel.x = 1;
    v.yaw = Math.PI / 2;
    const frame = () => {
      v.pos.x += FIXED_DT;
      v.animTime += FIXED_DT;
      renderer.sync([me, v], FIXED_DT, v.animTime);
    };
    try {
      for (let i = 0; i < 48; i++) frame();
      const scarf = renderer['actors'].get(v.id)!.scarf!;
      const attr = scarf.mesh.geometry.getAttribute('position') as T.BufferAttribute;
      const version = attr.version,
        knot = scarf.mesh.position.clone();
      for (let i = 0; i < 120; i++) frame();
      expect(attr.version).toBe(version);
      expect(scarf.mesh.position.x - knot.x).toBeCloseTo(2, 1);
      expect(scarf.mesh.position.distanceTo(scarf.points[0])).toBeLessThan(1e-6);
      const tip = scarf.points.at(-1)!.clone();
      v.telegraph = 'shoot';
      frame();
      expect(attr.version).toBeGreaterThan(version);
      expect(scarf.points.at(-1)!.distanceTo(tip)).toBeLessThan(0.12);
    } finally {
      renderer.dispose();
    }
  });
  it('keeps off-beat danger cues, later contacts and exposure changes at full rate', async () => {
    const renderer = new InkCharacterRenderer(),
      scene = new T.Scene();
    renderer.init(scene);
    await renderer.ready;
    const me = hero();
    me.pos.x = 99;
    const v: CharacterView = { ...hero(), id: 4, kind: 'ninja', ninjaClass: 'archer' };
    const spy = vi.spyOn(Rig.prototype, 'pose');
    let tick = 0;
    const sync = () => renderer.sync([me, v], FIXED_DT, ++tick * FIXED_DT);
    try {
      sync();
      v.telegraph = 'shoot';
      sync();
      v.telegraph = undefined;
      sync();
      expect(spy.mock.calls.filter(([view]) => view === v)).toHaveLength(3);
      for (const anim of ['bowDraw', 'attack', 'thrust', 'knockdown', 'cast'] as const) {
        v.anim = anim;
        v.aim = anim === 'bowDraw' ? { x: 1, y: 0, z: 0 } : null;
        v.animProgress = 0;
        sync();
        if (v.aim) v.aim.y = 0.35;
        v.animProgress = 0.5;
        sync();
        expect(spy.mock.calls.filter(([view]) => view === v)).toHaveLength(tick);
      }
      v.kind = 'shogun';
      v.boss = 'hollowRonin';
      v.anim = 'idle';
      sync();
      const coat = (scene.getObjectByName('shogun')!.children[0] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>)
        .material;
      for (const exposed of [true, false, true, false]) {
        v.exposed = exposed;
        sync();
        expect(coat.uniforms.spectral.value).toBe(exposed ? 0 : 1);
      }
      v.boss = 'banditKing';
      v.height = 2.6;
      sync();
      for (let i = 0; i < 6; i++) {
        v.pos.z += 0.05;
        sync();
      }
      expect(spy.mock.calls.filter(([view]) => view === v)).toHaveLength(tick);
    } finally {
      spy.mockRestore();
      renderer.dispose();
    }
  });
  it('shares a brief sim-timed impact across player and enemy layers, including held poses, without flashing the hull white', async () => {
    const renderer = new InkCharacterRenderer();
    renderer.init(new T.Scene());
    await renderer.ready;
    const me = hero();
    const enemies: CharacterView[] = [];
    for (const ninjaClass of ['blade', 'archer', 'phantom', 'heavy', 'bandit', 'wisp'] as const)
      enemies.push({ ...hero(), kind: 'ninja', ninjaClass, id: enemies.length + 2 });
    for (const boss of ['banditKing', 'hollowRonin', 'dragonEmpress', 'shogun'] as const)
      enemies.push({ ...hero(), kind: 'shogun', boss, height: BODY_SIZE.shogun.height, id: enemies.length + 2 });
    me.pos.z = -100;
    const views = [me, ...enemies];
    try {
      renderer.sync(views, FIXED_DT, 0);
      const layers = views.map(({ id }) => {
        const actor = renderer['actors'].get(id)!;
        return actor.scarf ? [...actor['coats'], actor.scarf.mesh.material] : [...actor['coats']];
      });
      expect(layers[views.findIndex((v) => v.boss === 'banditKing')].some((mat) => mat.defines.PELT)).toBe(true);
      let time = 0;
      function sample(tick: number, elapsed: number, expected: number) {
        for (const v of views) v.hitFlash = Math.max(0, 1 - (tick * FIXED_DT) / 0.18);
        renderer.sync(views, elapsed, (time += elapsed));
        for (const [i, v] of views.entries()) {
          const actor = renderer['actors'].get(v.id)!;
          const impact = layers[i][0].uniforms.impact;
          expect(impact.value).toBeCloseTo(expected, 3);
          for (const [j, mat] of layers[i].entries()) {
            expect(actor['coats'][j] ?? actor.scarf?.mesh.material).toBe(mat);
            expect(mat.uniforms.impact).toBe(impact);
            expect(mat.uniforms.flash).toBeUndefined();
          }
        }
      }
      sample(0, FIXED_DT, 1);
      sample(1, FIXED_DT, 1);
      sample(2, FIXED_DT, 0.9376);
      sample(5, 3 * FIXED_DT, 0.2843); // skip two renders
      sample(5, 0, 0.2843); // pause
      sample(8, 3 * FIXED_DT, 0);
      sample(0, FIXED_DT, 1); // another hit before the old timer would expire
    } finally {
      renderer.dispose();
    }
  });
  it('samples hit time synchronously on the latest hit even when the far pose is held', async () => {
    const renderer = new InkCharacterRenderer();
    renderer.init(new T.Scene());
    await renderer.ready;
    const me = hero();
    const enemy: CharacterView = { ...hero(), id: 2, kind: 'ninja', pos: { x: 0, y: 0, z: 46 } };
    const views = [me, enemy];
    const events = new EventBus<GameEvents>();
    let stepEnd = 1;
    renderer.attach(events, () => stepEnd);
    try {
      renderer.sync(views, FIXED_DT, stepEnd);
      const actor = renderer['actors'].get(enemy.id)!;
      const impact = actor['coats'][0].uniforms.impact;
      const hit: GameEvents['hit'] = {
        kind: 'swipe',
        attackerId: me.id,
        targetId: enemy.id,
        pos: enemy.pos,
        dir: me.vel,
        damage: 1,
        killed: false,
        heavy: false,
      };
      events.emit('hit', hit);
      stepEnd += 3 * FIXED_DT;
      events.emit('hit', hit);
      events.emit('hit', { ...hit, attackerId: enemy.id, targetId: me.id, kind: 'enemySlash' });
      stepEnd += 2 * FIXED_DT;
      renderer.sync(views, 5 * FIXED_DT, stepEnd);
      expect(impact.value).toBeCloseTo(0.9376, 3);
      expect(renderer['actors'].get(me.id)!['coats'][0].uniforms.impact.value).toBe(impact.value);
      const pose = vi.spyOn(actor.rig, 'pose');
      stepEnd += FIXED_DT;
      events.emit('hit', hit);
      renderer.sync(views, FIXED_DT, stepEnd);
      expect(pose).not.toHaveBeenCalled();
      expect(impact.value).toBe(1);
      pose.mockRestore();
    } finally {
      renderer.dispose();
    }
  });
  it('freezes a hitch remainder on pause but refreshes ink, then spends it on resume', async () => {
    const renderer = new InkCharacterRenderer(),
      scene = new T.Scene();
    renderer.init(scene);
    await renderer.ready;
    const me = hero();
    const spy = vi.spyOn(Scarf.prototype, 'update');
    const poses = vi.spyOn(Rig.prototype, 'pose');
    try {
      renderer.sync([me], 0.1, 0.1);
      const scarf = spy.mock.instances[0] as unknown as Scarf;
      const positions = scarf.mesh.geometry.attributes.position.array;
      const before = positions.slice();
      me.hitFlash = 0.75;
      renderer.sync([me], 0, 0.1);
      renderer.sync([me], 0, 0.1);
      expect(positions).toEqual(before);
      const coat = (scene.getObjectByName('player')!.children[0] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>)
        .material;
      expect(coat.uniforms.impact.value).toBeCloseTo(0.823, 2);
      renderer.sync([me], FIXED_DT, 0.1 + FIXED_DT);
      const deltas = spy.mock.calls.map((call) => call[3]);
      expect(deltas.slice(0, 3)).toEqual([0.067, 0, 0]);
      expect(deltas[3]).toBeCloseTo(0.033 + FIXED_DT, 9);
      expect(positions).not.toEqual(before);
      expect(poses.mock.calls.map(([, dt]) => dt)).toEqual([0.1, 0, 0, FIXED_DT]);
      expect(poses.mock.calls.map(([, , step]) => step)).toEqual(deltas);
    } finally {
      poses.mockRestore();
      spy.mockRestore();
      renderer.dispose();
    }
  });
  it('keeps Empress breathing and wrist sway on elapsed time but defers sleeve springs across a pause', async () => {
    const renderer = new InkCharacterRenderer();
    renderer.init(new T.Scene());
    await renderer.ready;
    const v: CharacterView = { ...hero(), kind: 'shogun', boss: 'dragonEmpress', anim: 'cast', grounded: false };
    const spy = vi.spyOn(Rig.prototype, 'pose');
    try {
      let elapsed = 0;
      for (const dt of [0.1, 0, FIXED_DT]) {
        renderer.sync([v], dt, (elapsed += dt));
        const rig = spy.mock.instances[0] as unknown as Rig;
        expect(rig.parts.hips.matrixWorld.elements[13]).toBeCloseTo(0.878 + 0.008 * Math.sin(2.7 * elapsed), 8);
        expect(rig.silks!.wave).toBeCloseTo(0.035 * Math.sin(3 * elapsed), 8);
        const springTime = elapsed === 0.1 ? 0.067 : elapsed;
        expect(rig.silks!.wind).toBeCloseTo(1 - Math.exp(-7 * springTime), 8);
      }
    } finally {
      spy.mockRestore();
      renderer.dispose();
    }
  });
  it('updates King fury and bristle immediately while only the fur links carry hitch debt', async () => {
    const renderer = new InkCharacterRenderer(),
      scene = new T.Scene();
    renderer.init(scene);
    await renderer.ready;
    const v: CharacterView = { ...hero(), kind: 'shogun', boss: 'banditKing', height: 2.6, hp: 1, maxHp: 10 };
    const spy = vi.spyOn(Pelt.prototype, 'update');
    try {
      let elapsed = 0;
      for (const dt of [0.1, 0, FIXED_DT]) {
        renderer.sync([v], dt, (elapsed += dt));
        const pelt = spy.mock.instances[0] as unknown as Pelt;
        const coat = scene.getObjectByName('shogun')!.children[0] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
        expect(coat.material.uniforms.fury.value).toBe(1);
        expect(pelt['bristle']).toBeCloseTo(1 - Math.exp(-6 * elapsed), 8);
        expect(spy.mock.calls.at(-1)![4]).toBeCloseTo(dt === 0.1 ? 0.067 : dt === 0 ? 0 : 0.033 + dt, 9);
      }
    } finally {
      spy.mockRestore();
      renderer.dispose();
    }
  });
  it('retains scarf time across two skipped frames and a 50 ms hitch', async () => {
    const renderer = new InkCharacterRenderer();
    renderer.init(new T.Scene());
    await renderer.ready;
    const v: CharacterView = { ...hero(), kind: 'ninja', id: 4 },
      me = hero();
    me.pos.x = 99;
    const spy = vi.spyOn(Scarf.prototype, 'update');
    let t = 0;
    try {
      for (const dt of [FIXED_DT, FIXED_DT, FIXED_DT, 0.05]) renderer.sync([me, v], dt, (t += dt));
      me.pos.x = 0;
      renderer.sync([me, v], FIXED_DT, (t += FIXED_DT));
      const deltas = spy.mock.calls.filter(([a]) => a === v).map((call) => call[3]);
      expect(deltas).toHaveLength(3);
      expect(Math.max(...deltas)).toBeLessThanOrEqual(0.067);
      expect(deltas.reduce((a, b) => a + b, 0)).toBeCloseTo(t, 9);
    } finally {
      spy.mockRestore();
      renderer.dispose();
    }
  });
  it.each(['shogun', 'banditKing', 'heavy'] as const)('holds %s footwork and guard on a paused redraw', (variant) => {
    const v: CharacterView = {
      ...hero(),
      ...(variant === 'heavy'
        ? { kind: 'ninja' as const, ninjaClass: variant, height: 2.05, guard: 'heavy' as const }
        : { kind: 'shogun' as const, boss: variant, height: 2.5, stance: 'guard' as const }),
      awareness: 'alert',
      lookYaw: 1.5,
    };
    const rig = new Rig(library, v.kind, variant);
    for (let i = 0; i < 30; i++) {
      v.yaw += 0.04;
      v.animTime += FIXED_DT;
      rig.pose(v, FIXED_DT);
    }
    const held = rig.matrices.map((m) => m.clone());
    for (let i = 0; i < 3; i++) {
      rig.pose({ ...v }, 0);
      expect(rig.matrices.every((m, j) => m.equals(held[j]))).toBe(true);
    }
    // A changed view still needs posing. The heavy turns at a capped
    // rate even on a new heading, so give him a frame to turn.
    const before = rig.yaw;
    v.yaw += 0.3;
    rig.pose(v, variant === 'heavy' ? FIXED_DT : 0);
    expect(rig.yaw).not.toBe(before);
    rig.dispose();
  });

  it.each(['banditKing', 'dragonEmpress', 'hollowRonin'] as const)(
    'keeps %s LOD integration bounded across distance bands',
    async (boss) => {
      const renderer = new InkCharacterRenderer(),
        scene = new T.Scene();
      renderer.init(scene);
      await renderer.ready;
      const me = hero();
      const v: CharacterView = { ...hero(), kind: 'shogun', boss, id: 8, height: boss === 'banditKing' ? 2.6 : 1.8 };
      if (boss === 'dragonEmpress') {
        v.anim = 'levitate';
        v.pos.y = 2;
        v.grounded = false;
      }
      const spy = vi.spyOn(Rig.prototype, 'pose');
      let time = 0;
      try {
        for (let i = 0; i < 72; i++) {
          const dt = i < 36 ? FIXED_DT : 2 * FIXED_DT;
          time += dt;
          me.pos.x = [44, 46, 89, 91, 95, 87, 46, 43, 40][Math.floor(i / 4) % 9];
          v.animTime = time;
          v.yaw += dt * 0.6;
          v.pos.z += dt * 0.25;
          renderer.sync([me, v], dt, time);
          const root = scene.getObjectByName('shogun')!;
          expect(root.position.distanceTo(v.pos)).toBeLessThan(1e-6);
          const mat = (root.children[0] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>).material;
          expect(mat.uniforms.updraft.value.y).toBe(time);
          expect(mat.uniforms.sockets.value.every((m: T.Matrix4) => m.elements.every(Number.isFinite))).toBe(true);
          if (boss === 'banditKing') {
            const fur = (root.children[2] as T.Mesh).geometry.attributes.position.array;
            expect(fur.every((x) => Math.abs(x) < 4)).toBe(true);
          }
        }
        const steps = spy.mock.calls.filter(([view]) => view === v).map(([, dt]) => dt);
        expect(steps).toHaveLength(72);
        expect(Math.max(...steps)).toBeCloseTo(2 * FIXED_DT);
        expect(steps.reduce((a, b) => a + b, 0)).toBeCloseTo(time);
      } finally {
        spy.mockRestore();
        renderer.dispose();
      }
    },
  );
  it('tapers a single katana into a matching ink ring and leaves space for knees and elbows', () => {
    const g = model('shogun', 'shogun', true);
    const { position: p, swatch: s, uv } = g.attributes;
    const end = [],
      start = [];
    let shoulder = 0,
      skirt = 0,
      width = 0,
      bow = 0;
    for (let i = 0; i < p.count; i++) {
      const joint = joints[s.getX(i)],
        dye = s.getY(i),
        t = uv.getY(i);
      if (dye === steel) {
        if (t === 0) width = Math.max(width, Math.abs(p.getY(i) + p.getZ(i) * Math.tan(templePitch)));
        if (t === 0.5 && (uv.getX(i) === 0 || uv.getX(i) === 0.5)) bow += 0.5 * p.getY(i);
        if (t === 1) {
          expect(p.getZ(i)).toBeCloseTo(masterPointZ, 6);
          end.push([uv.getX(i), p.getX(i), p.getY(i)]);
        }
      } else if (dye === stroke && t === 0) {
        expect(p.getZ(i)).toBe(0);
        start.push([uv.getX(i), p.getX(i), p.getY(i)]);
      } else if (dye === iron || dye === laced) {
        if (joint === 'chest') shoulder = Math.max(shoulder, Math.abs(p.getX(i)));
        if (joint === 'hips' && Math.abs(p.getX(i)) > 1) skirt = Math.max(skirt, -p.getY(i));
      }
    }
    expect(end.length).toBeGreaterThan(4);
    expect(end).toEqual(start);
    expect(width).toBeLessThan(0.07);
    expect(bow).toBeGreaterThan(0.035);
    expect(bow).toBeLessThan(0.05);
    expect(shoulder).toBeLessThan(1.8);
    expect(skirt).toBeLessThan(0.82);
    g.dispose();
  });
  it('pitches the intact temple hilt around the palm without moving the point or boots', () => {
    const base = model('shogun', 'shogun'),
      regalia = model('shogun', 'shogun', true);
    const samples = (g: T.BufferGeometry) => {
      const { position: p, swatch: s } = g.attributes;
      const points: number[] = [];
      let tip = 0,
        extension = 0,
        guardRadius = 0,
        guardEnd = 0,
        goldVertices = 0;
      for (let i = 0; i < p.count; i++) {
        const joint = joints[s.getX(i)];
        if (joint === 'sword') tip = Math.max(tip, p.getZ(i));
        // Compare the two grips in their own frames, before the temple tilt.
        const point = new T.Vector3().fromBufferAttribute(p, i);
        if (joint === 'sword' && g === regalia) point.applyAxisAngle(new T.Vector3(1, 0, 0), -templePitch);
        if (joint === 'offhand') extension = Math.max(extension, p.getZ(i));
        // The thinner gold guard is the only new hilt geometry. Compare
        // the handle and all six wraps, including the last one under it.
        if (joint === 'sword' && s.getY(i) === 41 && ++goldVertices > 6 * 9 * 11) {
          guardRadius = Math.max(guardRadius, Math.hypot(point.x, point.y));
          guardEnd = Math.max(guardEnd, point.z);
          continue;
        }
        if ((joint === 'sword' && point.z < 0.27) || joint === 'bootR' || joint === 'bootL')
          points.push(s.getX(i), point.x, point.y, point.z);
      }
      return { points, tip, extension, guardRadius, guardEnd };
    };
    const temple = samples(regalia);
    const ref = samples(base).points;
    expect(temple.points).toHaveLength(ref.length);
    expect(temple.points.every((v, i) => Math.abs(v - ref[i]) < 1e-7)).toBe(true);
    expect(temple.guardRadius).toBeCloseTo(0.111, 3);
    expect(temple.guardEnd).toBeGreaterThan(0.154 * masterSwordScale);
    // The old bevels overhung both sockets by a few microns. Test the
    // actual contract points, not the maxima of that roughened surface.
    expect(temple.tip).toBe(Math.fround(masterPointZ));
    expect(temple.extension).toBe(1);
    // Both heel caps (+48 triangles) hide the floor through the trailing boot as the master climbs the steps.
    expect(regalia.index!.count / 3).toBeLessThan(18600);
    expect(regalia.groups).toHaveLength(0);
    expect(base.attributes.shard).toBeUndefined();
    const { shard } = regalia.attributes;
    const pieces = new Set<number>();
    const idx = regalia.index!;
    for (let i = 0; i < idx.count; i += 3) {
      const piece = shard.getX(idx.getX(i));
      // No triangle may span two moving shards, even at a shared seam.
      if (piece !== shard.getX(idx.getX(i + 1)) || piece !== shard.getX(idx.getX(i + 2)))
        throw Error(`split triangle ${i / 3}`);
      pieces.add(piece);
    }
    expect(pieces).toEqual(new Set([0, 1, 2, 3, 4, 5, 6, 7]));
    expect(regalia.attributes.normal.array.every(Number.isFinite)).toBe(true);
    base.dispose();
    regalia.dispose();
  });
  it('keeps both palms on one tsuka through three different cuts and a braced rush', () => {
    const rig = new Rig(library, 'shogun', 'shogun');
    const v: CharacterView = { ...hero(), kind: 'shogun', boss: 'shogun', height: 2.5, grounded: true };
    const { handR, handL, sword } = rig.parts;
    function sample(anim: CharacterView['anim'], comboIndex: number, animProgress: number, slash = true) {
      const animTime = anim === 'windup' ? animProgress * 0.5 : 0;
      rig.pose({ ...v, anim, comboIndex, animTime, animProgress, telegraph: slash ? 'slash' : undefined }, FIXED_DT);
      const axis = new T.Vector3().setFromMatrixColumn(sword.matrixWorld, 2).normalize();
      for (const hand of [handR, handL]) {
        const socket = hand.position.clone().applyMatrix4(hand.parent!.matrixWorld);
        const wrist = new T.Vector3().setFromMatrixPosition(hand.matrixWorld);
        expect(wrist.distanceTo(socket)).toBeLessThan(0.001);
        const palm = new T.Vector3().setFromMatrixColumn(hand.matrixWorld, 1).setLength(0.09);
        palm.add(wrist);
        const grip = new T.Vector3().setFromMatrixPosition(sword.matrixWorld);
        grip.addScaledVector(axis, hand === handR ? 0.05 : -0.104);
        expect(palm.distanceTo(grip)).toBeLessThan(0.001);
      }
      return new T.Vector3(0, 0, masterPointZ).applyMatrix4(sword.matrixWorld);
    }
    // Let the guard close and the lead shoulder advance over the real tell.
    for (let i = 0; i < 60; i++) rig.pose({ ...v, animTime: i / 60 }, FIXED_DT);
    for (let i = 0; i < 16; i++)
      rig.pose({ ...v, anim: 'windup', telegraph: 'slash', animProgress: i / 30, animTime: i / 60 }, FIXED_DT);
    const high = sample('windup', 0, 0.55);
    expect(high.y).toBeGreaterThan(2.6);
    expect(high.x).toBeLessThan(-0.7);
    for (let i = 17; i < 30; i++) sample('windup', 0, i / 30);
    // The diagonal engages off centre. The unadvanced stance must still
    // carry the full-length steel out in front without stretching a wrist.
    expect(sample('attack', 0, 0).z).toBeGreaterThan(1.9);
    expect(sample('attack', 0, 0.5).y).toBeLessThan(0.8);
    expect(sample('attack', 1, 0.32).y).toBeGreaterThan(2.25);
    const start = sample('attack', 1, 0.65);
    const end = sample('attack', 2, 1, false);
    // A shoulder-to-hip cut spends its reach on the diagonal, not
    // just lateral travel. The point starts behind his shoulder.
    const angle = Math.atan2(start.y - end.y, end.x - start.x) * 180 / Math.PI;
    expect(angle).toBeGreaterThan(40);
    expect(angle).toBeLessThan(50);
    expect(start.distanceTo(end)).toBeGreaterThan(3);
    expect(start.z).toBeLessThan(-0.2);
    expect(end.y).toBeLessThan(0.5);
    const rush = sample('rush', 0, 0.5, false);
    expect(rush.x).toBeLessThan(-1.2);
    expect(rush.z).toBeLessThan(0.65);
    expect(rush.y).toBeGreaterThan(1.5);
    rig.dispose();
  });
  it('does not play the first cut backwards on repeated 144 Hz redraws during hit-stop', () => {
    const rig = new Rig(library, 'shogun', 'shogun');
    const v: CharacterView = { ...hero(), kind: 'shogun', boss: 'shogun', height: 2.5, grounded: true, telegraph: 'slash' };
    const { sword } = rig.parts;
    const frame = 1 / 144;
    let last: T.Vector3 | undefined;
    for (let f = -72; f <= 24; f++) {
      // A4: a hit gives seven 0.1x simulation steps, *not* seven
      // displayed frames. Include the switch back to full speed.
      const tick = Math.floor(f * 60 / 144);
      const elapsed = (Math.min(tick, 7) * 0.1 + Math.max(0, tick - 7)) / 60;
      v.anim = tick < 0 ? 'windup' : 'attack';
      v.animTime = tick < 0 ? (tick + 30) / 60 : elapsed;
      v.animProgress = tick < 0 ? v.animTime / 0.5 : elapsed / 0.35;
      rig.pose(v, frame, frame, v.animTime);
      if (tick < 0) continue;
      const tip = new T.Vector3(0, 0, masterPointZ).applyMatrix4(sword.matrixWorld);
      const edge = new T.Vector3().setFromMatrixColumn(sword.matrixWorld, 1).normalize();
      if (last) {
        const motion = tip.clone().sub(last);
        expect(motion.dot(edge)).toBeGreaterThanOrEqual(-1e-6);
        if (tick <= 7) expect(motion.length()).toBeLessThan(0.05);
      }
      last = tip;
    }
    rig.dispose();
  });
  // Use fixed 60 Hz snapshots, including duplicated and missed ticks.
  it.each([30, 60, 144])('carries edge forward and slices off a planted foot after a charge at %i Hz', (hz) => {
    for (const heavy of [false, true]) {
      const rig = heavy ? new Rig(library, 'ninja', 'heavy') : new Rig(library, 'shogun', 'shogun');
      const v: CharacterView = heavy ? { ...hero(), kind: 'ninja', ninjaClass: 'heavy', height: 2.05 }
        : { ...hero(), kind: 'shogun', boss: 'shogun', height: 2.5, stance: 'guard' };
      const { sword, footR, footL } = rig.parts;
      const tip = () => new T.Vector3(0, heavy ? -0.122 : 0, heavy ? 1.059 : 1.059 * 1.85).applyMatrix4(sword.matrixWorld);
      const heel = () => new T.Vector3().setFromMatrixPosition((heavy ? footL : footR).matrixWorld);
      const duration = heavy ? 15 : 12;
      const prev = new T.Vector3();
      let touched = false;
      let support: T.Vector3 | undefined;
      for (let frame = -hz * 2; frame * 60 / hz < duration; frame++) {
        const tick = Math.floor(frame * 60 / hz) + 1;
        const tell = tick > -48 && tick <= -12;
        v.anim = tick <= -48 ? 'idle' : tell ? 'windup' : tick <= 0 ? (heavy ? 'thrust' : 'rush') : (heavy ? 'attack' : 'sweep');
        v.telegraph = tell ? (heavy ? 'thrust' : 'rush') : undefined;
        v.animTime = (tick <= -48 ? 0 : tell ? tick + 48 : tick <= 0 ? tick + 12 : tick) / 60;
        v.animProgress = v.animTime * 60 / (tell ? 36 : tick <= 0 ? 12 : duration);
        v.pos.z = Math.max(-12, Math.min(0, tick)) * (heavy ? 4.1 / 12 : 40 / 60);
        rig.pose(v, 1 / hz);
        const point = tip();
        const edge = new T.Vector3().setFromMatrixColumn(sword.matrixWorld, 1).normalize();
        if (tick > -12 && tick <= 0) {
          expect(edge.z).toBeGreaterThan(0.93);
          expect(Math.abs(new T.Vector3().setFromMatrixColumn(sword.matrixWorld, 2).normalize().z)).toBeLessThan(0.3);
        }
        if (tick > 0) {
          if (tick === 1) expect(point.x).toBeLessThan(-1);
          if (tick > 9) expect(point.x).toBeGreaterThan(1);
          // The steel crosses the target centre, not a zero-width line:
          // 30 Hz may show the hit exactly and skip the next sim tick.
          if (tick === 5) {
            expect(Math.abs(point.x)).toBeLessThan(0.5);
            if (heavy) expect(Math.hypot(point.x, point.z)).toBeCloseTo(2.65, 1);
          }
          if (prev.x < -0.05 && point.x >= -0.05) {
            expect(Math.abs(tick - 5)).toBeLessThanOrEqual(1);
            expect(edge.dot(point.clone().sub(prev).normalize())).toBeGreaterThan(0.8);
            expect(heel().y).toBeLessThan(0.065);
            touched = true;
          }
          if (tick >= 6) {
            support ??= heel();
            expect(heel().distanceTo(support)).toBeLessThan(0.012);
          }
          rig.pose(v, 0);
          expect(tip().distanceTo(point)).toBeLessThan(0.001);
        }
        prev.copy(point);
      }
      expect(touched).toBe(true);
      rig.dispose();
    }
  });
  // Sight along the actual mesh (+Y is the bevel, +Z the point). A tip
  // travelling the right arc on the flat or spine is still a failed cut.
  it.each([30, 60, 144])('drives the temple katana edge-first at %i Hz', (hz) => {
    for (const armourCracked of [false, true]) {
      for (const move of ['chain', 'counter', 'rise', 'step', 'rush', 'dash'] as const) {
        const rig = new Rig(library, 'shogun', 'shogun');
        const { handR, handL, sword, bootR, bootL } = rig.parts;
        const actor: CharacterView = {
          ...hero(), kind: 'shogun', boss: 'shogun', height: 2.5, stance: 'guard', armourCracked,
        };
        const tell = { chain: 30, counter: 21, rise: 24, step: 27, rush: 36, dash: 30 }[move];
        const chain = move === 'chain' || move === 'dash';
        const hits = chain ? [0, 21, 57] : [0];
        const end = chain ? 73 : 8;
        let last = new T.Vector3();
        let lastTick = -100, checked = 0;
        let minForward = 1, maxGap = 0;
        let chamberYaw = 0;
        const held = new T.Vector3();
        const leftElbow = new T.Vector3();
        const boots = [new T.Vector3(), new T.Vector3()];
        const pre = move === 'dash' ? 28 : move === 'step' ? 17 : 0;
        for (let f = -Math.ceil((tell + pre + 54) * hz / 60); f < (end + 22) * hz / 60; f++) {
          const tick = Math.floor(f * 60 / hz);
          const v = { ...actor };
          const wind = tick + tell;
          if (wind >= -pre && wind < 0) {
            if (move === 'step') {
              v.anim = 'shadowStep';
              v.animProgress = (wind + pre + 1) / (pre + 1);
              v.animTime = (wind + pre) / 60;
            } else {
              v.footwork = wind < -13 ? 'dashTell' : 'dashIn';
              v.footworkT = wind < -13 ? (wind + pre) / 15 : (wind + 13) / 13;
            }
          } else if (wind >= 0 && tick < 0) {
            v.anim = move === 'step' ? 'shadowStep' : 'windup';
            v.telegraph = move === 'rush' ? 'rush' : move === 'step' ? 'leap' : 'slash';
            v.animTime = wind / 60;
            v.animProgress = wind / tell;
          } else if (tick >= 0 && tick < end) {
            v.anim = move === 'rush' ? 'rush' : 'attack';
            v.animTime = tick / 60;
            if (chain && tick < 57) v.telegraph = 'slash';
            v.comboIndex = !chain || tick < 21 || tick >= 65 ? 0 : tick < 57 ? 1 : 2;
            v.animProgress = !chain ? tick / 15 : tick < 21 ? tick / 21 : tick < 57 ? (tick - 21) / 36
              : tick < 65 ? (tick - 57) / 7.2 : (tick - 65) / 54;
          } else if (tick >= end) {
            v.anim = 'recover';
            v.animTime = (tick - end) / 60;
            v.animProgress = (tick - end) / 32;
          }
          rig.pose(v, 1 / hz);
          const axis = new T.Vector3().setFromMatrixColumn(sword.matrixWorld, 2).normalize();
          const edge = new T.Vector3().setFromMatrixColumn(sword.matrixWorld, 1).normalize();
          const tip = new T.Vector3(0, 0, masterPointZ).applyMatrix4(sword.matrixWorld);
          if (wind >= -pre) {
            // Only the new diagonal winds behind the shoulder and wraps
            // behind the hip. All other strikes still stay in front.
            if (move !== 'step' && !(chain && tick >= 35)) minForward = Math.min(minForward, axis.z);
            else if (axis.z < 0) {
              expect(Math.abs(axis.x)).toBeGreaterThan(0.4);
              expect(Math.abs(axis.y)).toBeGreaterThan(0.4);
            }
            for (const hand of [handR, handL]) {
              const wrist = new T.Vector3().setFromMatrixPosition(hand.matrixWorld);
              const palm = new T.Vector3().setFromMatrixColumn(hand.matrixWorld, 1).setLength(0.09).add(wrist);
              const grip = new T.Vector3().setFromMatrixPosition(sword.matrixWorld);
              grip.addScaledVector(axis, hand === handR ? 0.05 : -0.104);
              const socket = hand.position.clone().applyMatrix4(hand.parent!.matrixWorld);
              maxGap = Math.max(maxGap, palm.distanceTo(grip), wrist.distanceTo(socket));
            }
          }
          if (move === 'step' && wind >= -pre && tick < end) {
            for (const [i, boot] of [bootR, bootL].entries()) {
              const drift = new T.Vector3().setFromMatrixPosition(boot.matrixWorld).distanceTo(boots[i]);
              expect(drift).toBeLessThan(0.008);
            }
          }
          if (chain && tick >= 35 && tick <= 43) {
            // Ticks 64–72 in the A4 chain: complete the wrist roll at
            // the apex, before lowering into the final cut's load.
            expect(edge.y).toBeLessThan(0);
            const delta = tip.clone().sub(last);
            if (delta.y < -0.01) expect(delta.dot(edge)).toBeGreaterThan(0);
          }
          if (chain || move === 'step') {
            const relative = tick - (chain ? 57 : 0);
            if (relative >= -12 && relative <= 6) {
              // This fails even for a steep cut if it passes straight
              // through +Z as a chest-high poke on the way down.
              expect(axis.z).toBeLessThan(Math.SQRT1_2);
            }
            if (relative >= -13 && relative <= -11) chamberYaw = rig.scene.rotation.y;
            const elbow = new T.Vector3().setFromMatrixPosition(handL.parent!.matrixWorld);
            if (relative >= -10 && relative <= -2) {
              // Crossing the old elbow pole flipped the whole forearm in one frame.
              expect(elbow.distanceTo(leftElbow) * hz).toBeLessThan(24);
            }
            leftElbow.copy(elbow);
            // A 30 Hz replay visits odd relative ticks on the third cut.
            const loadTick = hz === 30 && chain ? -13 : -12;
            const finishTick = hz === 30 && chain ? 7 : 6;
            if (relative === finishTick) held.copy(tip);
            if (relative > finishTick && relative <= 9) expect(tip.distanceTo(held)).toBeLessThan(0.06);
            if (relative === loadTick || relative === finishTick) {
              const grip = new T.Vector3().setFromMatrixPosition(sword.matrixWorld);
              if (relative < 0) {
                expect(grip.x).toBeLessThan(-0.3);
                expect(grip.y).toBeGreaterThan(1.85);
                expect(grip.z).toBeLessThan(0.2);
                expect(tip.z).toBeLessThan(-0.2);
                for (const hand of [handR, handL]) {
                  const elbow = new T.Vector3().setFromMatrixPosition(hand.parent!.matrixWorld);
                  const arm = new T.Vector3().setFromMatrixPosition(hand.parent!.parent!.matrixWorld).sub(elbow);
                  const forearm = new T.Vector3().setFromMatrixPosition(hand.matrixWorld).sub(elbow);
                  expect(arm.angleTo(forearm), move).toBeLessThan(2.65);
                }
              } else {
                expect(rig.scene.rotation.y - chamberYaw).toBeGreaterThan(Math.PI / 3);
                expect(grip.x).toBeGreaterThan(0.48);
                expect(grip.y).toBeLessThan(1.22);
                expect(tip.x).toBeGreaterThan(1.18);
                expect(tip.y).toBeLessThan(0.55);
                expect(axis.z).toBeLessThan(-0.15);
              }
            }
          }
          if (hits.some((t) => lastTick < t && t <= tick)) {
            checked++;
            if (move === 'rush') {
              expect(edge.z).toBeGreaterThan(0.98);
              expect(Math.abs(axis.z)).toBeLessThan(0.1);
              for (const [i, boot] of [bootR, bootL].entries())
                expect(new T.Vector3().setFromMatrixPosition(boot.matrixWorld).distanceTo(boots[i])).toBeLessThan(0.08);
            } else {
              const delta = tip.clone().sub(last);
              expect(delta.length() * hz, move).toBeGreaterThan(6);
              expect(delta.normalize().dot(edge), move).toBeGreaterThan(0.8);
              expect(Math.abs(axis.dot(delta)), move).toBeLessThan(0.55);
              if (move === 'counter') expect(Math.abs(axis.x)).toBeLessThan(0.01);
              if (move === 'rise') {
                expect(tip.y).toBeCloseTo(2.6, 1);
                expect(tip.x).toBeLessThan(-0.95);
              }
            }
            const joints = [sword, handR, handL, handR.parent!, handL.parent!, bootL, bootR];
            const before = joints.map((joint) => joint.matrixWorld.clone());
            rig.pose({ ...v }, 0);
            for (const [i, joint] of joints.entries()) expect(joint.matrixWorld.equals(before[i])).toBe(true);
          }
          boots[0].setFromMatrixPosition(bootR.matrixWorld);
          boots[1].setFromMatrixPosition(bootL.matrixWorld);
          last = tip;
          lastTick = tick;
        }
        expect(checked).toBe(hits.length);
        expect(minForward, move).toBeGreaterThan(0);
        expect(maxGap, move).toBeLessThan(0.001);
        rig.dispose();
      }
    }
  });
  it('shatters once per life, including late joins and two actors sharing one wardrobe', async () => {
    const renderer = new InkCharacterRenderer(),
      scene = new T.Scene();
    renderer.init(scene);
    await renderer.ready;
    const v: CharacterView = { ...hero(), kind: 'shogun', boss: 'shogun', height: 2.5, stance: 'guard' };
    const late = { ...v, id: 2, armourCracked: true };
    let frame = 0;
    const sample = (anim: CharacterView['anim'], animProgress: number, armourCracked = true) => {
      renderer.sync([{ ...v, anim, animProgress, armourCracked }, late], FIXED_DT, frame++ * FIXED_DT);
    };
    sample('stagger', 0.7, false);
    const [a, b] = scene.children.filter((o) => o.name === 'shogun');
    const coat = (o: T.Object3D, i = 0) => o.children[i] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
    const time = coat(a).material.uniforms.fractureTime;
    expect(time.value).toBe(-1);
    expect(coat(a, 1).material.uniforms.fractureTime).toBe(time);
    expect(coat(a).geometry).toBe(coat(b).geometry);
    expect(coat(b).material.uniforms.fractureTime.value).toBe(2.5);
    sample('stagger', 0);
    expect(time.value).toBe(0);
    // Keep a deliberately different clip length: the VFX clock starts on
    // the flag edge, not at an inferred fraction of a generic poise break.
    for (let i = 1; i <= 12; i++) {
      sample('stagger', (i * FIXED_DT) / 1.8);
      expect(time.value).toBeCloseTo(i * FIXED_DT, 6);
    }
    expect(time.value).toBeCloseTo(0.2);
    sample('alerted', 0);
    sample('stagger', 0.04);
    expect(time.value).toBe(2.5);
    sample('idle', 0, false);
    expect(time.value).toBe(-1);
    sample('stagger', 0.02);
    expect(time.value).toBe(0);
    for (let i = 0; i < 3; i++) sample('stagger', 0.04);
    expect(time.value).toBeCloseTo(0.05);
    renderer.dispose();
  });
  it.each(['idle', 'attack', 'rush'] as const)(
    'carries the hilt from %s through the break, roar and cracked guard',
    (entry) => {
      const rig = new Rig(library, 'shogun', 'shogun');
      const v: CharacterView = {
        ...hero(),
        kind: 'shogun',
        boss: 'shogun',
        height: 2.5,
        stance: 'guard',
        awareness: 'alert',
      };
      const { handL, handR, sword, bootL } = rig.parts;
      const position = (o: T.Object3D) => new T.Vector3().setFromMatrixPosition(o.matrixWorld);
      const pose = (anim: CharacterView['anim'], frames: number, armourCracked = false) => {
        for (let i = 0; i < frames; i++) {
          const tracked = [handL, handR, handL.parent!, handR.parent!, sword];
          const before = tracked.map(position);
          rig.pose(
            {
              ...v,
              anim,
              animProgress: i / frames,
              animTime: i / 60,
              armourCracked,
              telegraph: anim === 'windup' || anim === 'attack' ? (entry === 'rush' ? 'rush' : 'slash') : undefined,
            },
            FIXED_DT,
          );
          if (!armourCracked) continue;
          if (i === 0)
            for (const [j, o] of tracked.entries()) expect(position(o).distanceTo(before[j])).toBeLessThan(0.012);
          if (anim === 'stagger' && i === 65) expect(position(bootL.parent!.parent!).y).toBeLessThan(0.11);
          const axis = new T.Vector3().setFromMatrixColumn(sword.matrixWorld, 2).normalize();
          for (const hand of [handL, handR]) {
            const wrist = position(hand);
            expect(wrist.distanceTo(hand.position.clone().applyMatrix4(hand.parent!.matrixWorld))).toBeLessThan(0.001);
            // A free hand needs time to close; a cut already holds the hilt.
            if (entry === 'idle' && anim === 'stagger' && i < 12) continue;
            const palm = wrist.add(new T.Vector3().setFromMatrixColumn(hand.matrixWorld, 1).setLength(0.09));
            expect(palm.distanceTo(position(sword).addScaledVector(axis, hand === handR ? 0.05 : -0.104))).toBeLessThan(
              0.001,
            );
          }
        }
      };
      pose('idle', 60);
      if (entry !== 'idle') {
        pose('windup', 30);
        pose(entry, 6);
      }
      pose('stagger', 150, true);
      pose('alerted', 72, true);
      pose('idle', 60, true);
      rig.dispose();
    },
  );
  it('drives line and fan gestures from castT even on a first-frame release, without extending the katana', () => {
    const v: CharacterView = {
      ...hero(),
      kind: 'shogun',
      boss: 'shogun',
      height: 2.5,
      anim: 'levitate',
      grounded: false,
    };
    const sample = (
      castPattern: CharacterView['castPattern'],
      castPhase: CharacterView['castPhase'],
      castT: number,
    ) => {
      const rig = new Rig(library, 'shogun', 'shogun');
      rig.pose({ ...v, castPattern, castPhase, castT }, FIXED_DT);
      const steel = new T.Vector3().setFromMatrixColumn(rig.parts.sword.matrixWorld, 2).multiplyScalar(masterPointZ);
      expect(steel.length()).toBeCloseTo(castPattern === 'bolts' ? 0 : 0.975 * masterBlade, 5);
      rig.dispose();
      return steel;
    };
    expect(sample('line', 'charge', 0.75).y).toBeGreaterThan(0.9);
    const down = sample('line', 'release', 0);
    expect(down.y).toBeLessThan(-0.7);
    expect(down.x).toBeCloseTo(0);
    expect(sample('line', 'release', 0.99).distanceTo(down)).toBeLessThan(0.001);
    expect(sample('fan', 'charge', 0.75).x).toBeLessThan(-0.9);
    expect(sample('fan', 'release', 0).z).toBeGreaterThan(1);
    expect(sample('fan', 'release', 0.85).x).toBeGreaterThan(0.9);
    sample('bolts', 'release', 0.5);
  });
  it('dyes only the ambush phantom, sharing its scarf dye and keeping its phase, rig and blade', async () => {
    const renderer = new InkCharacterRenderer(),
      scene = new T.Scene();
    renderer.init(scene);
    await renderer.ready;
    const v: CharacterView = { ...hero(), kind: 'ninja', ninjaClass: 'phantom', snowAssassin: true };
    const sync = () =>
      renderer.sync([v, { ...v, id: 2, snowAssassin: undefined }, { ...v, id: 3, summonedBy: 0 }], FIXED_DT, 0);
    sync();
    const roots = scene.children.filter((o) => o.name === 'ninja');
    const mesh = (i: number) => roots[i].children[0] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
    const dye = mesh(0).material.uniforms.snowAssassin;
    expect(roots.map((_, i) => mesh(i).material.uniforms.snowAssassin.value)).toEqual([1, 0, 0]);
    expect(mesh(0).geometry).toBe(mesh(1).geometry);
    const parts = (i: number) => {
      const list: T.Mesh<T.BufferGeometry, T.ShaderMaterial>[] = [];
      const u = mesh(i).material.uniforms;
      scene.traverse((o) => {
        if (o instanceof T.Mesh && o.material.uniforms?.presence === u.presence) {
          expect(o.material.uniforms.snowAssassin).toBe(u.snowAssassin);
          list.push(o);
        }
      });
      return list;
    };
    const before = parts(0);
    expect(before.some((o) => 'SILK' in o.material.defines)).toBe(true);
    expect(before.length).toBe(parts(1).length);
    for (const presence of [0.5, 0, 0.8, 1]) {
      v.anim = presence === 1 ? 'leapStrike' : 'portal';
      v.presence = presence;
      sync();
      expect(roots[0].visible).toBe(presence !== 0);
      expect(mesh(0).material.uniforms.presence.value).toBe(presence);
      expect(dye.value).toBe(1);
    }
    const tips = scene.userData.weaponTips;
    expect(tips.get(v.id).tip.distanceTo(tips.get(2).tip)).toBeLessThan(1e-6);
    v.snowAssassin = undefined;
    sync();
    expect(dye.value).toBe(0);
    const after = parts(0);
    expect(after).toHaveLength(before.length);
    after.forEach((o, i) => expect(o).toBe(before[i]));
    renderer.dispose();
  });
  it('forms a white attacker’s shoulders by 0.2 s without advancing the portal, vanish or escorts', async () => {
    const scene = new T.Scene(), renderer = new InkCharacterRenderer();
    renderer.init(scene);
    await renderer.ready;
    const v: CharacterView = {
      ...hero(), kind: 'ninja', ninjaClass: 'phantom', snowAssassin: true, anim: 'portal', telegraph: 'leap',
    };
    const sample = (presence: number, patch: Partial<CharacterView> = {}) => {
      renderer.sync([{ ...v, presence, invulnerable: presence < 0.5, ...patch }], FIXED_DT, presence / 2);
      const actor = renderer['actors'].get(v.id)!;
      const u = (actor.root.children[0] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>).material.uniforms;
      expect(actor.root.visible).toBe(presence > 0);
      expect(u.presence.value).toBe(presence);
      expect(actor.scarf!.mesh.material.uniforms.snowArrival).toBe(u.snowArrival);
      expect(u.fade.value).toBe(presence < 0.5 && !u.snowArrival.value ? 0.66 : 1);
      return u.snowArrival.value as number;
    };
    try {
      expect(sample(0)).toBe(0);
      expect(sample(0.2)).toBeCloseTo(0.4);
      for (const p of [0.4, 0.8, 1]) expect(p + sample(p)).toBeCloseTo(1);
      expect(sample(0.4, { telegraph: undefined })).toBe(0); // same portal clip on the way out
      expect(sample(0.4, { snowAssassin: undefined })).toBe(0);
      expect(sample(0.4, { summonedBy: 0 })).toBe(0);
      expect(sample(0.4, { anim: 'windup' })).toBe(0);
      expect(sample(0, { shadow: true })).toBe(0);
    } finally {
      renderer.dispose();
    }
  });
  it('distinguishes the two summoned echoes and clears a cut tell on the first vanish frame', async () => {
    const renderer = new InkCharacterRenderer(),
      scene = new T.Scene();
    renderer.init(scene);
    await renderer.ready;
    const v: CharacterView = {
      ...hero(),
      kind: 'ninja',
      ninjaClass: 'phantom',
      anim: 'windup',
      telegraph: 'slash',
      summonedBy: 0,
    };
    const sync = () => renderer.sync([v, { ...v, id: 2 }, { ...v, id: 3, summonedBy: undefined }], FIXED_DT, 0);
    sync();
    const roots = scene.children.filter((o) => o.name === 'ninja');
    const coat = (i: number) => (roots[i].children[0] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>).material.uniforms;
    expect(roots.map((_, i) => coat(i).echo.value)).toEqual([1, 1, 0]);
    for (let i = 0; i < 30; i++) {
      v.animProgress = i / 30;
      sync();
      expect(coat(0).charge.value).toBeGreaterThan(0.5);
      expect(coat(2).charge.value).toBe(0);
    }
    v.anim = 'portal';
    v.telegraph = undefined;
    for (let i = 0; i <= 21; i++) {
      v.presence = 1 - i / 21;
      sync();
      expect(coat(0).charge.value).toBe(0);
      expect(coat(0).presence.value).toBe(v.presence);
      expect(roots[0].visible).toBe(i !== 21);
    }
    v.summonedBy = undefined;
    v.presence = 1;
    sync();
    expect(coat(0).echo.value).toBe(0);
    renderer.dispose();
  });
  it('respawns a same-ID temple Shogun with his plates at rest', async () => {
    const renderer = new InkCharacterRenderer();
    const events = new EventBus<GameEvents>();
    renderer.init(new T.Scene());
    renderer.attach(events);
    await renderer.ready;
    const master: CharacterView = { ...hero(), kind: 'shogun', boss: 'shogun', height: 2.5, stance: 'guard' };
    try {
      for (let i = 0; i < 60; i++) {
        const t = i * FIXED_DT;
        const walk = { ...master, animTime: t, pos: { x: 0, y: 0, z: 1.6 * t }, vel: { x: 0, y: 0, z: 1.6 } };
        renderer.sync([{ ...walk, anim: 'walk' }], FIXED_DT, t);
      }
      const old = renderer['actors'].get(master.id)!.rig;
      events.emit('playerRespawn', { pos: master.pos });
      renderer.sync([master, { ...master, id: 2 }], FIXED_DT, 1);
      const replacement = renderer['actors'].get(master.id)!.rig;
      const fresh = renderer['actors'].get(2)!.rig;
      expect(replacement === old).toBe(false);
      for (const joint of armourSockets)
        expect(replacement.parts[joint].matrixWorld.equals(fresh.parts[joint].matrixWorld), joint).toBe(true);
    } finally {
      renderer.dispose();
    }
  });
  it('isolates the temple mask, aura and cloth from the valley boss through vanish and actor reuse', async () => {
    const renderer = new InkCharacterRenderer(),
      scene = new T.Scene();
    renderer.init(scene);
    await renderer.ready;
    const valley: CharacterView = { ...hero(), kind: 'shogun', height: BODY_SIZE.shogun.height };
    const master: CharacterView = { ...valley, id: 2, boss: 'shogun', height: 2.5, stance: 'guard' };
    const coat = (i: number) =>
      scene.children.filter((o) => o.name === 'shogun')[i].children[0] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
    renderer.sync([valley, master], FIXED_DT, 0);
    const legacy = coat(0),
      temple = coat(1);
    expect(legacy.material.defines.TEMPLE).toBeUndefined();
    expect(legacy.geometry).not.toBe(temple.geometry);
    const { omen, charge, presence } = temple.material.uniforms;
    expect(omen.value.y).toBeGreaterThan(0);
    renderer.sync([{ ...master, anim: 'rush' }, valley], FIXED_DT, 0.1);
    expect(omen.value.z).toBe(0);
    renderer.sync([{ ...master, enragedT: 8 }, valley], FIXED_DT, 0.2);
    expect(omen.value.z).toBe(1);
    renderer.sync([{ ...master, anim: 'stagger', exposed: true }, valley], FIXED_DT, 0.3);
    expect(omen.value.z).toBe(0);
    renderer.sync(
      [{ ...master, anim: 'levitate', castPattern: 'fan', castPhase: 'release', castT: 0 }, valley],
      FIXED_DT,
      0.4,
    );
    expect(charge.value).toBe(1);
    renderer.sync([{ ...master, anim: 'fall', grounded: false }, valley], FIXED_DT, 0.5);
    expect(charge.value).toBe(0);
    master.anim = 'levitate';
    master.telegraph = 'fire';
    master.charge = 1;
    renderer.sync([valley, master], FIXED_DT, 1);
    expect(charge.value).toBe(1);
    master.anim = 'shadowStep';
    master.telegraph = undefined;
    master.presence = 0.4;
    renderer.sync([valley, master], FIXED_DT, 2);
    expect(presence.value).toBe(0.4);
    expect(charge.value).toBe(0);
    expect(legacy.material.uniforms.presence.value).toBe(1);
    master.presence = 0;
    renderer.sync([valley, master], FIXED_DT, 3);
    expect(temple.parent!.visible).toBe(false);
    renderer.sync([valley, { ...valley, id: master.id }], FIXED_DT, 4);
    expect(coat(1).geometry).toBe(legacy.geometry);
    expect(coat(1).material.uniforms.omen).toBeUndefined();
    renderer.dispose();
  });
  it('separates the player’s dry brush eyes, lifting and splitting the outer ends', () => {
    const g = model('player');
    const { position, swatch, uv } = g.attributes;
    for (const side of [-1, 1]) {
      let roots = 0, tips = 0;
      const middle = new T.Box3();
      for (let i = 0; i < position.count; i++) {
        if (joints[swatch.getX(i)] !== 'hood' || swatch.getY(i) !== 4) continue;
        const x = side * position.getX(i);
        if (x <= 0) continue;
        expect(x).toBeGreaterThan(.045);
        if (x < .09) {
          expect(position.getY(i)).toBeLessThan(.104);
          roots++;
        }
        if (x > .19 && uv.getX(i) === 0 && uv.getY(i) === 1) {
          expect(position.getY(i)).toBeGreaterThan(.109);
          tips++;
        }
        if (x > .11 && x < .14) middle.expandByPoint(new T.Vector3().fromBufferAttribute(position, i));
      }
      expect(roots).toBeGreaterThan(0);
      expect(tips).toBeGreaterThanOrEqual(2);
      expect(middle.getSize(new T.Vector3()).y).toBeGreaterThan(.035);
    }
    g.dispose();
  });
  it.each(['blade', 'archer', 'phantom'] as const)('paints two separate eyes and a black wrap on the %s', (role) => {
    const g = model('ninja', role);
    const { position, swatch } = g.attributes;
    const eyes = [new T.Box3(), new T.Box3()];
    const p = new T.Vector3();
    const neck = new Set<number>();
    for (let i = 0; i < position.count; i++) {
      const joint = joints[swatch.getX(i)], pigment = swatch.getY(i);
      if (joint === 'neck') neck.add(pigment);
      if (joint !== 'hood' || pigment !== (role === 'phantom' ? 18 : 4)) continue;
      p.fromBufferAttribute(position, i);
      eyes[p.x > 0 ? 1 : 0].expandByPoint(p);
    }
    expect(neck).toEqual(new Set([0, 8]));
    for (const eye of eyes) {
      expect(eye.getSize(p).x).toBeGreaterThan(.1);
      expect(eye.min.z).toBeGreaterThan(.29);
    }
    expect(eyes[1].min.x - eyes[0].max.x).toBeGreaterThan(.05);
    g.dispose();
  });
  it.each(['heavy', 'shogun'] as const)(
    'keeps one level, tapered eye cut on the head of the %s',
    (role) => {
      const kind = role === 'shogun' ? role : 'ninja';
      const g = model(kind, role === 'shogun' ? undefined : role);
      const { position, swatch, uv } = g.attributes;
      const sections = new Map<number, T.Box3>();
      const p = new T.Vector3();
      for (let i = 0; i < position.count; i++) {
        if (swatch.getZ(i) >= 0) continue;
        expect(joints[swatch.getX(i)]).toBe('hood');
        const t = uv.getY(i),
          box = sections.get(t) ?? new T.Box3();
        sections.set(t, box.expandByPoint(p.fromBufferAttribute(position, i)));
      }
      const centre = sections.get(0.5)!;
      const height = centre.getCenter(p).y;
      expect(height).toBeGreaterThan(role === 'heavy' ? 0 : 0.06);
      const thickness = centre.getSize(p).y;
      expect(thickness).toBeLessThan(0.065);
      for (const [t, box] of sections) {
        expect(box.getCenter(p).y).toBeCloseTo(height, 5);
        if (t === 0 || t === 1) expect(box.getSize(p).y).toBeLessThan(thickness * 0.1);
      }
      g.dispose();
    },
  );
  it.each(['player', 'ninja', 'shogun'] as const)('fits the neutral %s skin into the collision box', (kind) => {
    const v = hero(),
      r = new Rig(library, kind),
      g = model(kind);
    v.kind = kind;
    const { height, radius } = BODY_SIZE[kind];
    v.height = height;
    const box = new T.Box3();
    for (let i = 0; i < 16; i++) {
      v.animTime = i * 0.155;
      r.pose(v, 1 / 60);
      samples(r, g, (p, j) => {
        if (j !== 'neck' && j !== 'sword' && j !== 'sash') box.expandByPoint(p);
      });
      const p = new T.Vector3();
      for (let j = 0; j < library.skin.attributes.position.count; j++)
        box.expandByPoint(r.body.getVertexPosition(j, p));
    }
    for (const axis of ['x', 'z'] as const)
      expect.soft(Math.max(-box.min[axis], box.max[axis]), `${kind} ${axis}`).toBeLessThanOrEqual(radius);
    expect.soft(box.min.y).toBeCloseTo(0, 1);
    expect.soft(box.max.y).toBeLessThanOrEqual(height);
  });
  it.each(['idle', 'walk', 'sweep', 'slam', 'thrust'] as const)(
    'keeps the Shogun inside the contact cylinder during %s',
    (anim) => {
      const { radius, height } = BODY_SIZE.shogun;
      const rig = new Rig(library, 'shogun');
      const armour = model('shogun');
      const v: CharacterView = { ...hero(), kind: 'shogun', anim, height };
      if (anim === 'walk') v.vel.z = 2;
      // A box permits diagonal corners up to sqrt(2) * radius. Test radial
      // distance over the whole cycle, including the collar, crest and hands.
      const p = new T.Vector3();
      let plates = 0,
        body = 0,
        crown = 0;
      for (let i = 0; i <= 24; i++) {
        v.animProgress = i / 24;
        v.animTime = i / 8;
        rig.pose(v, 1 / 8);
        samples(rig, armour, (point, joint) => {
          if (joint === 'sword') return;
          plates = Math.max(plates, Math.hypot(point.x, point.z));
          crown = Math.max(crown, point.y);
        });
        for (let j = 0; j < library.skin.attributes.position.count; j++) {
          rig.body.getVertexPosition(j, p);
          body = Math.max(body, Math.hypot(p.x, p.z));
        }
      }
      const edge = radius + (anim === 'idle' || anim === 'walk' ? 0 : 0.05);
      expect(plates).toBeLessThanOrEqual(edge);
      expect(body).toBeLessThanOrEqual(edge);
      if (anim === 'idle' || anim === 'walk') expect(crown).toBeGreaterThan(height * 0.85);
      rig.dispose();
      armour.dispose();
    },
  );
  it.each([15, 30, 60, 120, 240])(
    'plants Shogun boots through a direction sweep, braking and wrapped pivots at %i Hz',
    (hz) => {
      for (const boss of [undefined, 'shogun'] as const) {
        const rig = new Rig(library, 'shogun', boss);
        const v: CharacterView = { ...hero(), kind: 'shogun', boss, height: boss ? 2 : BODY_SIZE.shogun.height };
        const toes = [rig.parts.footL, rig.parts.footR],
          previous = [new T.Vector3(), new T.Vector3()];
        const p = new T.Vector3();
        let contacts = 0,
          slip = 0,
          steps = 0,
          pivots = 0,
          high = 0,
          lowestSole = Infinity,
          highestSupport = -Infinity,
          unsupported = 0;
        for (let i = 0; i < 9 * hz; i++) {
          const t = i / hz;
          // Keep the facing fixed while travel goes all the way around the
          // compass. Stop, pivot in place past pi, then peel off diagonally.
          const angle = 1.9 * (t - 1),
            walk = t >= 1 && t < 4.75,
            pivot = t >= 5 && t < 6.5,
            peel = t >= 7 && t < 8;
          v.vel.x = walk ? 2.6 * Math.sin(angle) : peel ? -2.3 : 0;
          v.vel.z = walk ? 2.6 * Math.cos(angle) : peel ? -1.3 : 0;
          v.pos.x += v.vel.x / hz;
          v.pos.z += v.vel.z / hz;
          v.yaw += (pivot ? 2.6 : peel ? -2.6 : 0) / hz;
          if (v.yaw > Math.PI) v.yaw -= 2 * Math.PI;
          v.anim = walk || peel ? 'walk' : 'idle';
          rig.pose(v, 1 / hz);
          for (let j = 0; j < 2; j++) {
            p.setFromMatrixPosition(toes[j].matrixWorld).applyAxisAngle(T.Object3D.DEFAULT_UP, rig.yaw).add(v.pos);
            const last = previous[j];
            if (i && last.y < 0.046) {
              if (p.y < 0.046) {
                slip = Math.max(slip, Math.hypot(p.x - last.x, p.z - last.z));
                contacts++;
              } else if (pivot) pivots++;
              else steps++;
            }
            high = Math.max(high, p.y);
            last.copy(p);
          }
          if (Math.min(previous[0].y, previous[1].y) >= 0.046) unsupported++;
          let floor = Infinity;
          for (const j of library.sole) floor = Math.min(floor, rig.body.getVertexPosition(j, p).y);
          lowestSole = Math.min(lowestSole, floor);
          highestSupport = Math.max(highestSupport, floor);
        }
        expect(contacts).toBeGreaterThan(hz * 8);
        expect(steps).toBeGreaterThan(12);
        expect(pivots).toBeGreaterThanOrEqual(3);
        expect(unsupported).toBe(0);
        expect(lowestSole).toBeGreaterThan(0);
        expect(highestSupport).toBeLessThan(0.01);
        expect(high).toBeLessThan(0.21);
        expect(slip).toBeLessThan(0.003);
        for (const toe of previous) expect(toe.y).toBeLessThan(0.046);
        rig.dispose();
      }
    },
  );

  it.each([15, 60])('carries displayed boss shoes across takeoff, slash windup and recovery at %i Hz', (hz) => {
    for (const boss of [undefined, 'shogun'] as const) {
      const r = new Rig(library, 'shogun', boss);
      const v: CharacterView = {
        ...hero(),
        kind: 'shogun',
        boss,
        telegraph: 'slash',
        height: boss ? 2 : BODY_SIZE.shogun.height,
      };
      const feet = [r.parts.footL, r.parts.footR];
      const orientation = () =>
        feet.map((foot) => {
          // Read displayed matrices directly: updating the hierarchy would
          // discard the final reach fit before we can measure the handoff.
          const q = new T.Quaternion();
          foot.matrixWorld.decompose(new T.Vector3(), q, new T.Vector3());
          return q.normalize().premultiply(new T.Quaternion().setFromAxisAngle(T.Object3D.DEFAULT_UP, r.yaw));
        });
      const frame = (anim: CharacterView['anim'], i: number, n: number) => {
        v.anim = anim;
        v.animTime = i / hz;
        // First display sample need not be the first simulation tick.
        v.animProgress = (i + 0.5) / n;
        if (anim === 'windup') v.yaw += 1.1 / hz;
        v.vel.x = anim === 'walk' ? 2.6 : 0;
        v.pos.x += v.vel.x / hz;
        r.pose(v, 1 / hz);
        return feet.map((foot) =>
          new T.Vector3()
            .setFromMatrixPosition(foot.matrixWorld)
            .applyAxisAngle(T.Object3D.DEFAULT_UP, r.yaw)
            .add(v.pos),
        );
      };
      let prev = frame('idle', 0, 1);
      let support = 0;
      const anchor = new T.Vector3();
      for (const [anim, seconds] of [
        ['walk', 0.47],
        ['windup', 0.6],
        ['attack', 0.3],
        ['recover', 0.5],
        ['idle', 1],
      ] as const) {
        const count = Math.round(seconds * hz);
        if (anim === 'windup') {
          support = prev[0].y < prev[1].y ? 0 : 1;
          anchor.copy(prev[support]);
        }
        const before = orientation();
        for (let i = 0; i < count; i++) {
          const now = frame(anim, i, count);
          if (!i && (anim === 'walk' || anim === 'windup' || anim === 'idle')) {
            const after = orientation();
            for (let j = 0; j < 2; j++) {
              expect(now[j].distanceTo(prev[j]), `${boss} ${anim} foot ${j}`).toBeLessThan(0.003);
              if (anim !== 'walk') expect(after[j].angleTo(before[j])).toBeLessThan(0.015);
            }
          }
          if (anim === 'walk' && i === 1 && hz === 15) expect(Math.max(now[0].y, now[1].y)).toBeGreaterThan(0.06);
          if (anim === 'windup' && i / hz < 0.12) expect(now[support].distanceTo(anchor)).toBeLessThan(0.003);
          if (anim === 'idle' && i > 0)
            expect(Math.min(now[0].distanceTo(prev[0]), now[1].distanceTo(prev[1]))).toBeLessThan(0.003);
          prev = now;
        }
      }
      for (const p of prev) expect(p.y).toBeLessThan(0.046);
      r.dispose();
    }
  });

  it('carries both boots into a second slam even when the one-tick idle is not displayed', () => {
    // Courtyard: player at (0, 0, 2), then 2 m ahead during recovery.
    // Sampling at 15 Hz, offset two, skips the idle between the two slams.
    for (const boss of [undefined, 'shogun'] as const) {
      const r = new Rig(library, 'shogun', boss);
      const v: CharacterView = {
        ...hero(),
        kind: 'shogun',
        boss,
        height: boss ? 2 : BODY_SIZE.shogun.height,
        pos: { x: 0, y: 0.001, z: 5 },
        yaw: -Math.PI,
      };
      const shoes = [r.parts.footL, r.parts.footR];
      const anchors = [new T.Vector3(), new T.Vector3()];
      const p = new T.Vector3();
      const tip = new T.Vector3();
      for (let tick = 58; tick <= 202; tick += 4) {
        v.anim = tick < 63 ? 'slam' : tick < 172 ? 'recover' : 'windup';
        v.telegraph = v.anim === 'windup' ? 'slam' : undefined;
        v.animTime = (tick - (tick < 63 ? 55 : tick < 172 ? 63 : 172)) * FIXED_DT;
        v.animProgress = v.animTime / (tick < 63 ? 0.12 : tick < 172 ? 1.8 : 0.9);
        r.pose(v, 4 * FIXED_DT);
        let support = Infinity,
          lift = 0;
        for (let i = 0; i < 2; i++) {
          p.setFromMatrixPosition(shoes[i].matrixWorld).applyAxisAngle(T.Object3D.DEFAULT_UP, r.yaw).add(v.pos);
          if (tick === 170) anchors[i].copy(p);
          const travel = p.distanceTo(anchors[i]);
          if (tick === 174) expect(travel, `${boss} boot ${i}`).toBeLessThan(0.003);
          support = Math.min(support, travel);
          lift = Math.max(lift, p.y - anchors[i].y);
        }
        if (!boss || boss === 'shogun') {
          p.set(0, 0.22, 1.96).applyMatrix4(r.parts.sword.matrixWorld);
          if (tick === 170) tip.copy(p);
          if (tick === 174) expect(p.distanceTo(tip)).toBeLessThan(0.18);
        }
        if (tick >= 174) {
          let sole = Infinity;
          for (const j of library.sole) sole = Math.min(sole, r.body.getVertexPosition(j, p).y);
          expect(sole, `${boss} tick ${tick}`).toBeLessThan(0.025);
        }
        if (tick > 174 && tick <= 186) {
          expect(support).toBeLessThan(0.003);
          expect(lift).toBeGreaterThan(0.02);
        }
      }
      r.dispose();
    }
  });

  it.each([1, 4])('grounds each sweep recovery step (sampling every %i sim ticks)', (interval) => {
    // Replay the CharacterViews from the flat courtyard, player (3, 0, 0.5).
    // Tick 145 is idle: 60 Hz sees it, 15 Hz goes directly into walk at 148.
    for (const boss of [undefined, 'shogun'] as const) {
      const r = new Rig(library, 'shogun', boss);
      const v: CharacterView = {
        ...hero(),
        kind: 'shogun',
        boss,
        height: boss ? 2 : BODY_SIZE.shogun.height,
        yaw: 2.5214518821826575,
      };
      const toes = [r.parts.footL, r.parts.footR];
      const prev = [new T.Vector3(), new T.Vector3()];
      const p = new T.Vector3();
      const lifted = [false, false],
        landed = [false, false];
      const soles = [library.contacts.foot_l, library.contacts.foot_r].map((indices) =>
        library.sole.filter((j) => indices.includes(j)),
      );
      let peak = 0,
        lowest = Infinity,
        highest = -Infinity,
        drift = 0;
      for (let tick = 84; tick <= 200; tick += interval) {
        v.anim = tick < 91 ? 'sweep' : tick < 145 ? 'recover' : tick === 145 ? 'idle' : 'walk';
        v.animTime = (tick < 91 ? tick - 81 : tick < 145 ? tick - 91 : tick - 145) * FIXED_DT;
        v.animProgress = tick < 91 ? v.animTime / 0.16 : tick < 145 ? v.animTime / 0.9 : 0;
        const speed = tick > 145 ? 2.6 : 0;
        v.vel.x = speed * Math.sin(v.yaw);
        v.vel.z = speed * Math.cos(v.yaw);
        v.pos.x = 0.7951676338379384 + v.vel.x * v.animTime;
        v.pos.y = 0.001;
        v.pos.z = 3.5874749249818016 + v.vel.z * v.animTime;
        r.pose(v, interval * FIXED_DT);
        let floor = Infinity,
          supportMotion = Infinity;
        for (let i = 0; i < 2; i++) {
          let sole = Infinity;
          for (const j of soles[i]) sole = Math.min(sole, r.body.getVertexPosition(j, p).y);
          floor = Math.min(floor, sole);
          p.setFromMatrixPosition(toes[i].matrixWorld).applyAxisAngle(T.Object3D.DEFAULT_UP, r.yaw).add(v.pos);
          const jump = p.distanceTo(prev[i]);
          if (tick > 144 && tick <= 144 + interval) expect(jump).toBeLessThan(0.003);
          if (tick >= 145) {
            if (sole < 0.01) supportMotion = Math.min(supportMotion, jump);
            if (sole > 0.06) lifted[i] = true;
            if (lifted[i] && sole < 0.01) landed[i] = true;
          }
          if (tick >= 108) peak = Math.max(peak, jump);
          prev[i].copy(p);
        }
        if (tick >= 145) drift = Math.max(drift, supportMotion);
        if (tick >= 108) {
          lowest = Math.min(lowest, floor);
          highest = Math.max(highest, floor);
        }
      }
      expect(landed).toEqual([true, true]);
      const limit = interval === 4 ? (boss ? 0.45 : 0.4) : 0.15;
      expect(peak, `${boss} peak step`).toBeLessThan(limit);
      expect(lowest, `${boss} sole clearance`).toBeGreaterThan(0);
      expect(highest, `${boss} sole height`).toBeLessThan(0.01);
      expect(drift, `${boss} planted drift`).toBeLessThan(0.003);
      r.dispose();
    }
  });

  it('breathes in guard and leads a turn with the head, then shoulders and hips', () => {
    const rig = new Rig(library, 'shogun', 'shogun');
    const v: CharacterView = { ...hero(), kind: 'shogun', boss: 'shogun', height: 2 };
    const blade = new T.Box3(),
      head = new T.Box3(),
      p = new T.Vector3();
    // Combat guard follows the opening salute on the first stride.
    rig.pose({ ...v, anim: 'walk' }, FIXED_DT);
    for (let i = 0; i < 180; i++) {
      rig.pose(v, 1 / 60);
      blade.expandByPoint(p.set(0, 0.22, 1.96).applyMatrix4(rig.parts.sword.matrixWorld));
      head.expandByPoint(p.setFromMatrixPosition(rig.parts.hood.matrixWorld));
    }
    expect(head.max.y - head.min.y).toBeGreaterThan(0.01);
    expect(blade.max.y - blade.min.y).toBeGreaterThan(0.05);
    expect(blade.max.y - blade.min.y).toBeLessThan(0.26);
    const joints = [rig.parts.hips, rig.parts.chest, rig.parts.hood];
    const start = joints.map((j) => j.getWorldQuaternion(new T.Quaternion()).invert());
    for (let i = 0; i < 7; i++) {
      v.yaw += 2.6 / 60;
      rig.pose(v, 1 / 60);
    }
    const turns = joints.map((j, i) => {
      const q = j.getWorldQuaternion(new T.Quaternion()).multiply(start[i]);
      p.set(0, 0, 1).applyQuaternion(q);
      return Math.atan2(p.x, p.z);
    });
    expect(turns[0]).toBeLessThan(-0.06);
    expect(turns[1]).toBeGreaterThan(turns[0] + 0.07);
    expect(turns[2]).toBeGreaterThan(turns[1] + 0.04);
    rig.dispose();
  });

  it('carries the displayed sword between guard, windup and recovery', () => {
    for (const boss of [undefined, 'shogun'] as const) {
      const r = new Rig(library, 'shogun', boss),
        v: CharacterView = {
          ...hero(),
          kind: 'shogun',
          boss,
          telegraph: 'slash',
          height: boss ? 2 : BODY_SIZE.shogun.height,
        };
      const tip = new T.Vector3(),
        now = new T.Vector3();
      for (const anim of ['walk', 'windup', 'attack', 'recover', 'idle'] as const) {
        v.anim = anim;
        for (let i = 0; i < 32; i++) {
          v.vel.z = anim === 'walk' ? 2.6 : 0;
          v.pos.z += v.vel.z / 60;
          v.animTime = i / 60;
          v.animProgress = i / 32;
          r.pose(v, 1 / 60);
          now.set(0, 0.22, 1.96).applyMatrix4(r.parts.sword.matrixWorld);
          if (i === 0 && (anim === 'windup' || anim === 'idle')) expect(now.distanceTo(tip)).toBeLessThan(0.18);
          tip.copy(now);
        }
      }
      r.dispose();
    }
  });

  it('keeps the Shogun scarf above a player at rear contact through slam and recovery', () => {
    const { radius, height } = BODY_SIZE.shogun;
    const player = BODY_SIZE.player;
    const rig = new Rig(library, 'shogun');
    const brush = brushTexture();
    const scarf = new Scarf(washes(brush), false, true);
    const v: CharacterView = { ...hero(), kind: 'shogun', height, telegraph: 'slam' };
    const rear = -(radius + player.radius);
    const halfWidth = scarf.mesh.material.uniforms.width.value;
    const spline = scarf.mesh.geometry.attributes.position;
    const anchor = new T.Vector3(),
      sample = new T.Vector3();
    let time = 0;
    for (const [anim, duration] of [
      ['windup', 0.9],
      ['slam', 0.12],
      ['recover', 1.3],
    ] as const) {
      v.anim = anim;
      let clearance = Infinity;
      for (let i = 0; i * FIXED_DT < duration; i++) {
        v.animTime = i * FIXED_DT;
        v.animProgress = v.animTime / duration;
        rig.pose(v, FIXED_DT);
        anchor.set(0, 0, -0.52).applyMatrix4(rig.parts.neck.matrixWorld);
        time += FIXED_DT;
        scarf.update(v, anchor, 0, FIXED_DT, time);
        expect(scarf.points.at(-1)!.y).toBeGreaterThan(player.height + halfWidth);
        // The shader expands the camera-facing strip on both sides of each
        // spline point. Allow the full half-width in both axes for any view.
        for (let j = 0; j < spline.count; j += 2) {
          sample.fromBufferAttribute(spline, j).add(scarf.mesh.position);
          if (Math.hypot(sample.x, sample.z - rear) <= player.radius + halfWidth)
            clearance = Math.min(clearance, sample.y - halfWidth - player.height);
        }
      }
      expect.soft(clearance, anim).toBeGreaterThanOrEqual(0);
      expect.soft(Number.isFinite(clearance), anim).toBe(true);
    }
    rig.dispose();
    scarf.dispose();
    brush.dispose();
  });
  it.each(['wallRun', 'climb', 'wallRunUp', 'wallCling'] as const)(
    'plants %s contact surfaces on both wall sides',
    (anim) => {
      const v = hero(),
        r = new Rig(library, 'player'),
        g = model('player');
      v.anim = anim;
      v.grounded = false;
      v.vel.z = 10;
      for (const side of [-1, 1])
        for (let i = 0; i < 12; i++) {
          v.yaw = side * 1.3;
          v.animTime = i / 15;
          v.climbDir = { x: 0.6 * side, y: 0.8 };
          const normal = new T.Vector3().copy(rightFromYaw(v.yaw + 0.032)).multiplyScalar(side);
          v.wallNormal = normal;
          r.pose(v, 1 / 30);
          let maximum = -Infinity;
          const axis = normal.clone().applyAxisAngle(T.Object3D.DEFAULT_UP, -r.yaw).negate();
          const p = new T.Vector3();
          const support = (indices: number[]) => {
            let m = -Infinity;
            for (const index of indices) m = Math.max(m, r.body.getVertexPosition(index, p).dot(axis));
            return m;
          };
          samples(r, g, (p, j) => {
            if (j !== 'sash') maximum = Math.max(maximum, -p.dot(normal));
          });
          const c = library.contacts;
          const contacts =
            anim === 'wallRun'
              ? [Math.max(support(c.foot_r), support(c.foot_l)), support(side < 0 ? c.hand_r : c.hand_l)]
              : anim === 'wallCling'
                ? [support(c.foot_l), support(c.foot_r), support(c.hand_r)]
                : Object.values(c).map(support);
          if (anim === 'wallCling') expect(support(c.hand_l)).toBeLessThan(0.15);
          expect(maximum).toBeLessThanOrEqual(BODY_SIZE.player.radius + 0.01);
          for (const reach of contacts)
            expect(Math.abs(BODY_SIZE.player.radius - reach), `${anim} ${side} ${i}: ${reach}`).toBeLessThan(0.01);
        }
    },
  );
  it('loads on the wall, kicks the low foot out and turns away after wallNormal clears', () => {
    const v = hero(),
      r = new Rig(library, 'player');
    v.anim = 'wallCling';
    v.wallNormal = { x: 0, y: 0, z: 1 };
    v.grounded = false;
    r.pose(v, FIXED_DT);
    const height = r.parts.hips.matrixWorld.elements[13];
    v.animTime = 0.35;
    r.pose(v, FIXED_DT);
    expect(r.parts.hips.matrixWorld.elements[13]).toBeLessThan(height - 0.08);
    v.wallNormal = null;
    v.anim = 'wallJump';
    for (let i = 0; i <= 15; i++) {
      v.animTime = i * FIXED_DT;
      v.yaw = i <= 6 ? -0.001 : 0.001;
      const previous = r.yaw;
      r.pose(v, FIXED_DT);
      expect(Math.abs(r.yaw - previous)).toBeLessThan(0.5);
      if (i === 0) expect(Math.cos(r.yaw)).toBeCloseTo(-1);
      if (i === 3) expect(r.parts.footR.matrixWorld.elements[14]).toBeGreaterThan(0.46);
    }
    expect(Math.cos(r.yaw)).toBeCloseTo(1);
    r.dispose();
  });
  it.each([
    [0.15, 0.25],
    [0.6, 0.55],
  ])('leads a %s s dive with the blade and recovers in %s s', (dive, recovery) => {
    const v = hero(),
      r = new Rig(library, 'player'),
      g = model('player');
    const point = new T.Vector3(),
      impact = new T.Vector3();
    v.anim = 'fall';
    v.grounded = false;
    r.pose(v, FIXED_DT);
    for (const anim of ['dropAttack', 'dropLand'] as const) {
      v.anim = anim;
      v.grounded = anim === 'dropLand';
      const frames = Math.round((v.grounded ? recovery : dive) / FIXED_DT);
      for (let i = 0; i <= frames; i++) {
        v.animTime = i * FIXED_DT;
        v.animProgress = i / frames;
        r.pose(v, FIXED_DT);
        const blade = r.parts.sword.matrixWorld;
        point.set(0, -0.122, 1.059).applyMatrix4(blade);
        expect(r.drawn).toBe(true);
        if (!v.grounded) {
          expect(blade.elements[13] - point.y).toBeGreaterThan(0.65);
          if (i === frames) impact.copy(point);
        } else {
          let minimum = Infinity;
          samples(r, g, (p, j) => {
            if (j === 'sword') minimum = Math.min(minimum, p.y);
          });
          expect(minimum).toBeGreaterThan(0);
          if (i === 0) {
            expect(point.distanceTo(impact)).toBeLessThan(0.001);
            expect(point.y).toBeLessThan(0.035);
            expect(r.parts.hips.matrixWorld.elements[13]).toBeLessThan(0.5);
          }
        }
      }
    }
    expect(r.parts.hips.matrixWorld.elements[13]).toBeGreaterThan(0.75);
    expect(point.y).toBeGreaterThan(0.74);
    g.dispose();
    r.dispose();
  });
  it('keeps every blade vertex above the floor throughout recovery, slam, and all swipes', () => {
    const v = hero();
    for (const kind of ['player', 'shogun'] as const) {
      const g = model(kind),
        r = new Rig(library, kind);
      v.kind = kind;
      for (const a of kind === 'player' ? (['swipe'] as const) : (['recover', 'slam', 'attack', 'sweep'] as const))
        for (const height of kind === 'player' ? [1.7, 1.05] : [2.9])
          for (const combo of [0, 1, 2]) {
            v.height = height;
            v.anim = a;
            v.comboIndex = combo;
            let lowest = Infinity;
            for (let i = 0; i <= 25; i++) {
              v.animProgress = i / 25;
              r.pose(v, 1 / 60);
              samples(r, g, (p, j) => {
                if (j === 'sword') lowest = Math.min(lowest, p.y);
              });
            }
            expect.soft(lowest, `${a} ${height} ${combo}`).toBeGreaterThan(0);
          }
    }
  });
  it.each([30, 60, 144])('keeps cloth trailing and attached across turns and teleport at %i Hz', (hz) => {
    const v = hero(),
      scarf = new Scarf(washes(brushTexture()), true, false);
    const neck = new T.Vector3(0, 1, 0);
    for (let i = 0; i < hz * 2; i++) {
      v.vel.z = i < hz ? 10 : -10;
      neck.z += v.vel.z / hz;
      scarf.update(v, neck, i < hz ? 0 : Math.PI, 1 / hz, i / hz);
      expect(scarf.points[0].distanceTo(neck)).toBeLessThan(0.0001);
      expect(scarf.points.every((p) => p.y > 0.09 && p.distanceTo(neck) < 3.1)).toBe(true);
      if (i === hz - 1) expect(scarf.points.at(-1)!.z).toBeLessThan(neck.z - 2.1);
    }
    expect(scarf.points.at(-1)!.z).toBeGreaterThan(neck.z + 2.1);
    neck.x = 200;
    scarf.update(v, neck, 0, 15, 3);
    expect(scarf.points.every((p) => p.distanceTo(neck) < 3.1)).toBe(true);
    const old = scarf.points.map((p) => p.clone());
    scarf.update(v, neck, 0, 0, 3);
    expect(scarf.points).toEqual(old);
  });
  it('publishes the duration of each shipped clip in the correct UAL file', async () => {
    const fs = await import('node:' + 'fs/promises');
    expect(durations).toEqual(JSON.parse(await fs.readFile('public/models/clips.json', 'utf8')));
  });
  it('ships every named UAL clip, including both sides of wall runs and jumps', () => {
    // The selectors use capitalized UAL literals, lowercase action names and one capitalized bone (Head).
    // Match whole strings: Jump_Start, for example, is not a reference to NinjaJump_Start or vice versa.
    const selectors = import.meta.glob<string>(
      ['./pose.ts', './contacts.ts', './fall.ts', './wandererPose.ts', './library.ts', '../../poc/world-art/swatch.ts'],
      { query: '?raw', import: 'default', eager: true },
    );
    const required = new Set<string>();
    for (const source of Object.values(selectors)) {
      for (const [, name] of source.matchAll(/['"`]([A-Z][a-z]\w*[a-zA-Z0-9])['"`]/g)) {
        if (name !== 'Head') required.add(name);
      }
    }
    // Ask the actual selector for the names built at runtime rather than duplicating its templates.
    const rig = new Rig(library, 'player');
    for (const anim of ['wallRun', 'wallJump'] as const) {
      for (const right of [false, true]) required.add(rig['choose']({ ...hero(), anim }, right));
    }
    rig.dispose();
    expect([...required].sort()).toEqual([...library.clips.keys()].sort());
    expect(library.clips.size).toBe(53);
  });
  it('shares UAL tracks but isolates mixers, skinning, and progress on concurrent strikes', () => {
    const a = new Rig(library, 'player'),
      b = new Rig(library, 'ninja');
    expect(a.body.skeleton).not.toBe(b.body.skeleton);
    expect(a.body.skeleton.bones[0]).not.toBe(b.body.skeleton.bones[0]);
    expect(a.mixer).not.toBe(b.mixer);
    const v = hero();
    v.anim = 'swipe';
    v.animTime = 500;
    v.animProgress = 0.38;
    a.pose(v, 0);
    const first = a.parts.handR.matrixWorld.clone();
    for (const [comboIndex, suffix] of ['A', 'B', 'C'].entries()) {
      b.pose({ ...v, comboIndex, animProgress: 0.92 }, 0);
      const clip = library.clips.get('Sword_Light_' + suffix)!;
      const recovery = b.mixer.existingAction(clip)!.time / clip.duration;
      expect(recovery).toBeGreaterThan(0.9);
      expect(recovery).toBeLessThan(1);
      expect(a.parts.handR.matrixWorld.equals(first)).toBe(true);
    }
    a.dispose();
    b.dispose();
  });
  it('puts the fastest forward sword sweep on the first damaging tick of the live combo and aerial', () => {
    const r = new Rig(library, 'player'),
      v = hero();
    r.pose(v, FIXED_DT);
    // Successive buffered attacks cancel recovery on tick 10. Sample the
    // rendered blade with the incoming locomotion/attack fade still enabled.
    for (const [anim, comboIndex, duration, tick, frames] of [
      ['swipe', 0, 0.3, 4, 10],
      ['swipe', 1, 0.32, 4, 10],
      ['swipe', 2, 0.5, 8, 18],
      ['airSwipe', 0, 0.3, 3, 12],
    ] as const) {
      const prev = new T.Vector3(),
        distances: number[] = [];
      for (let i = 0; i < frames; i++) {
        const animTime = i * FIXED_DT;
        r.pose({ ...v, anim, comboIndex, animTime, animProgress: animTime / duration }, FIXED_DT);
        const tip = new T.Vector3(0, -0.122, 1.059).applyMatrix4(r.parts.sword.matrixWorld);
        distances.push(i ? tip.distanceTo(prev) : 0);
        if (i === tick) expect(tip.z).toBeGreaterThan(0.7);
        prev.copy(tip);
      }
      expect(distances.indexOf(Math.max(...distances)), `${anim} ${comboIndex}`).toBe(tick);
    }
    r.dispose();
  });
  it('uses matching windup, first active and recovery frames, including enemy throw and fallback', () => {
    for (const [kind, telegraph, anim, name, contact] of [
      ['ninja', 'slash', 'attack', 'Sword_Heavy_A', 0.65],
      ['ninja', 'throw', 'throw', 'OverhandThrow', 0.22],
      ['shogun', 'sweep', 'sweep', 'Sword_Heavy_A', 0.65],
      ['shogun', 'slam', 'slam', 'Sword_GroundPound', 0.263],
      ['shogun', 'thrust', 'thrust', 'Sword_Dash', 0.203],
      ['shogun', 'slash', 'attack', 'Sword_UpperCut', 0.31],
      ['shogun', undefined, 'slam', 'Sword_GroundPound', 0.263],
    ] as const) {
      const r = new Rig(library, kind),
        v = { ...hero(), kind, height: BODY_SIZE[kind].height };
      const clip = library.clips.get(name)!;
      r.pose({ ...v, anim: 'windup', telegraph, animProgress: 1 }, FIXED_DT);
      if (telegraph) expect(r.mixer.existingAction(clip)?.time).toBeCloseTo(contact * clip.duration);
      expect(r.drawn).toBe(telegraph !== 'throw');
      r.pose({ ...v, anim }, FIXED_DT);
      const action = r.mixer.existingAction(clip)!;
      expect(action.time).toBeCloseTo(contact * clip.duration);
      if (anim !== 'throw') {
        r.pose({ ...v, anim, animProgress: 1 }, FIXED_DT);
        const end = action.time;
        r.pose({ ...v, anim: 'recover' }, FIXED_DT);
        expect(action.time).toBeCloseTo(end);
        expect(end).toBeGreaterThan(contact * clip.duration);
      }
      r.dispose();
    }
  });
  it.each([30, 60, 144])('swings opposite the knee at a jog but trails both arms quietly at a sprint at %i Hz', (hz) => {
    const rig = new Rig(library, 'player');
    const v = hero();
    const dt = 1 / hz;
    for (const anim of ['run', 'sprint', 'waterSkim'] as const) {
      v.anim = anim;
      v.vel.z = anim === 'run' ? 8.5 : 12.5;
      const bounds = { L: new T.Box3(), R: new T.Box3() };
      const point = (o: T.Object3D) => new T.Vector3().setFromMatrixPosition(o.matrixWorld);
      const behind = { L: false, R: false }, ahead = { L: false, R: false };
      for (let i = 0; i < hz * 2; i++) {
        v.pos.z += dt * v.vel.z;
        v.animTime = i * dt;
        rig.pose(v, dt);
        if (i < hz / 2) continue;
        for (const side of ['L', 'R'] as const) {
          const wrist = point(rig.parts[`hand${side}`]);
          const elbow = point(rig.parts[`arm${side}`]);
          const shoulder = point(rig.parts[`upper${side}`]);
          const bend = elbow.clone().sub(shoulder).angleTo(wrist.clone().sub(elbow));
          if (anim === 'run') {
            const lead = wrist.z - shoulder.z;
            const knee = point(rig.parts[`shin${side}`]).z - point(rig.parts[side === 'L' ? 'shinR' : 'shinL']).z;
            if (lead > 0.1 && bend > 1.5 && knee < -0.4) ahead[side] = true;
            if (lead < -0.2 && bend < 1.1 && knee > 0.4) behind[side] = true;
            if (side === 'L') {
              // Sample the length of the sheath, not just the guard.
              const sleeve = new T.Line3(elbow, wrist);
              for (const t of [0, 0.25, 0.5, 0.75, 1]) {
                const p = new T.Vector3(0.167 + 0.053 * t, 0.106 - 0.341 * t, 0.185 - 0.803 * t)
                  .applyMatrix4(rig.parts.sash.matrixWorld);
                expect(sleeve.closestPointToPoint(p, true, new T.Vector3()).distanceTo(p)).toBeGreaterThan(0.09);
              }
            }
          } else if (anim === 'sprint') {
            const hip = point(rig.parts.hips);
            expect(bend).toBeLessThan(0.08);
            expect(Math.abs(wrist.x - hip.x)).toBeGreaterThan(0.175);
            expect(wrist.y - hip.y).toBeGreaterThan(0.22);
            expect(wrist.z).toBeLessThan(hip.z - 0.02);
            if (side === 'L') {
              const other = point(rig.parts.handR);
              const rightArm = other.clone().sub(point(rig.parts.upperR));
              expect(rightArm.angleTo(wrist.clone().sub(shoulder))).toBeLessThan(0.33);
              expect(Math.abs(wrist.y - other.y)).toBeLessThan(0.04);
            }
          }
          bounds[side].expandByPoint(wrist.sub(shoulder));
        }
      }
      for (const side of ['L', 'R'] as const) {
        const box = bounds[side];
        const span = box.getSize(new T.Vector3());
        if (anim === 'run') {
          expect(ahead[side] && behind[side]).toBe(true);
          // The compact run leads by 12–13 cm and trails by 28 cm.
          expect(box.max.z).toBeGreaterThan(0.1);
          expect(box.max.z).toBeLessThan(0.14);
          expect(span.z).toBeGreaterThan(0.38);
          expect(span.z).toBeLessThan(0.42);
        } else if (anim === 'sprint') {
          // Measured from the rolling shoulder over a whole stride. The
          // wrist springs lightly without resuming the normal run's swing.
          expect(span.y).toBeGreaterThan(0.06);
          expect(span.y).toBeLessThan(0.08);
          expect(span.z).toBeLessThan(0.02);
          expect(-box.max.z).toBeGreaterThan(0.46);
        } else {
          expect(span.y).toBeGreaterThan(0.22);
          expect(span.y).toBeLessThan(0.29);
        }
      }
      if (anim === 'sprint') {
        // Bank hard each way. The wrists still trail together on the bend.
        for (let i = 0; i < 2 * hz; i++) {
          v.yaw += (i < hz ? 3.5 : -3.5) * dt;
          v.vel.x = 12.5 * Math.sin(v.yaw);
          v.vel.z = 12.5 * Math.cos(v.yaw);
          v.pos.x += dt * v.vel.x;
          v.pos.z += dt * v.vel.z;
          v.animTime += dt;
          rig.pose(v, dt);
          expect(Math.abs(point(rig.parts.handL).y - point(rig.parts.handR).y)).toBeLessThan(0.05);
        }
      }
    }
    rig.dispose();
  });
  it.each(['sprint', 'swipe', 'chargeWindup', 'throw', 'dodge'] as const)(
    'carries either extreme of the displayed jog into %s', next => {
      for (const start of [0, 0.15, 0.3, 0.45]) {
        const rig = new Rig(library, 'player'), v = hero();
        v.anim = 'run';
        v.vel.z = 8.5;
        for (let i = 0; i < 24; i++) {
          v.animTime = start + i * FIXED_DT;
          v.pos.z += v.vel.z * FIXED_DT;
          rig.pose(v, FIXED_DT);
        }
        // Remove the motor's instant crouch-height squeeze on the roll.
        const wrist = (side: 'L' | 'R') => rig.scene.worldToLocal(
          new T.Vector3().setFromMatrixPosition(rig.parts[`hand${side}`].matrixWorld),
        ).multiplyScalar(rig.scene.scale.x);
        const left = wrist('L'), right = wrist('R');
        v.anim = next;
        v.animTime = v.animProgress = 0;
        if (next === 'dodge') v.height = CROUCH_HEIGHT;
        if (next === 'swipe' || next === 'chargeWindup') v.vel.z = 0;
        if (next === 'sprint') v.vel.z = 12.5;
        v.pos.z += v.vel.z * FIXED_DT;
        rig.pose(v, FIXED_DT);
        const limit = next === 'dodge' ? 0.24 : 0.14;
        expect(left.distanceTo(wrist('L'))).toBeLessThan(limit);
        expect(right.distanceTo(wrist('R'))).toBeLessThan(limit);
        rig.dispose();
      }
    },
  );
  it('keeps the sprint lean and stance foot with hands trailing behind the hips', () => {
    const v = hero(),
      rig = new Rig(library, 'player');
    const sample = (anim: 'sprint' | 'run', speed: number) => {
      v.anim = anim;
      v.vel.z = speed;
      let pitch = 0,
        span = 0,
        planted = 0,
        drift = 0;
      const foot = rig.parts.footL.matrixWorld.elements;
      for (let i = 0; i < 70; i++) {
        v.animTime = i * FIXED_DT;
        const lastZ = foot[14],
          lastY = foot[13];
        rig.pose(v, FIXED_DT);
        if (i < 10) continue;
        const hip = rig.parts.hips.matrixWorld.elements,
          head = rig.parts.hood.matrixWorld.elements;
        pitch += Math.atan2(head[14] - hip[14], head[13] - hip[13]);
        span = Math.max(span, Math.abs(foot[14] - rig.parts.footR.matrixWorld.elements[14]));
        if (anim === 'sprint') {
          for (const side of ['L', 'R'] as const) {
            const hand = rig.parts[`hand${side}`].matrixWorld.elements[14];
            expect(hand).toBeLessThan(hip[14]);
          }
          if (foot[13] < 0.01 && lastY < 0.01) {
            planted++;
            drift += Math.abs(foot[14] - lastZ + speed * FIXED_DT);
          }
        }
      }
      return { pitch: pitch / 60, span, planted, drift };
    };
    const jog = sample('run', 8.5),
      sprint = sample('sprint', 12.5);
    expect(sprint.pitch - jog.pitch).toBeGreaterThan(0.32);
    expect(sprint.span).toBeGreaterThan(1.3);
    expect(sprint.planted).toBeGreaterThan(3);
    expect(sprint.drift / sprint.planted).toBeLessThan(0.025);
    rig.dispose();
  });
  it('banks into either turn, springs upright under braking and interrupts a hard landing roll for a strike', () => {
    const rig = new Rig(library, 'player'),
      v = hero();
    v.anim = 'sprint';
    const tilt = (axis: number) => {
      const h = rig.parts.hood.matrixWorld.elements,
        p = rig.parts.hips.matrixWorld.elements;
      return Math.atan2(h[axis] - p[axis], h[13] - p[13]);
    };
    for (const sign of [-1, 1]) {
      for (let i = 0; i < 24; i++) {
        v.yaw = sign * i * 0.065;
        v.vel.x = Math.sin(v.yaw) * 12.5;
        v.vel.z = Math.cos(v.yaw) * 12.5;
        rig.pose(v, FIXED_DT);
      }
      expect(tilt(12) * sign).toBeGreaterThan(0.15);
    }
    v.vel.x = v.vel.z = 0;
    v.anim = 'skid';
    for (let i = 0; i < 6; i++) rig.pose(v, FIXED_DT);
    expect(tilt(14)).toBeLessThan(0.65);
    v.anim = 'fall';
    v.grounded = false;
    v.vel.z = 12;
    v.vel.y = -21;
    rig.pose(v, FIXED_DT);
    v.anim = 'land';
    v.grounded = true;
    v.vel.y = 0;
    rig.pose(v, FIXED_DT);
    expect(rig.motion!.rolling).toBe(true);
    v.anim = 'sprint';
    for (let i = 0; i < 12; i++) rig.pose(v, FIXED_DT);
    expect(rig.parts.hood.matrixWorld.elements[13]).toBeLessThan(0.5);
    v.anim = 'swipe';
    rig.pose(v, FIXED_DT);
    expect(rig.motion!.rolling).toBe(false);
    rig.dispose();
  });
  it.each([0, 1, 4, 8, 12, 16, 20, 24])('continues the visual landing roll when dodging on tick %i', (tick) => {
    const r = new Rig(library, 'player'),
      v = hero();
    v.anim = 'fall';
    v.grounded = false;
    v.vel.z = 12;
    v.vel.y = -21;
    r.pose(v, FIXED_DT);
    v.anim = 'land';
    v.grounded = true;
    v.vel.y = 0;
    r.pose(v, FIXED_DT);
    v.anim = 'sprint';
    for (let i = 0; i < tick; i++) r.pose(v, FIXED_DT);
    const phase = r.motion!.rollPhase;
    const hood = r.parts.hood.matrixWorld.clone(),
      toe = r.parts.footR.matrixWorld.clone();
    v.anim = 'dodge';
    v.height = 1.05;
    v.animProgress = 0.04;
    r.pose(v, FIXED_DT);
    expect(r.motion!.dodgePhase(0.04)).toBeCloseTo(phase, 6);
    const pos = (m: T.Matrix4) => new T.Vector3().setFromMatrixPosition(m);
    expect(pos(hood).distanceTo(pos(r.parts.hood.matrixWorld))).toBeLessThan(0.01);
    expect(pos(toe).distanceTo(pos(r.parts.footR.matrixWorld))).toBeLessThan(0.01);
    expect(r.motion!.dodgePhase(0.5)).toBeGreaterThan(phase);
    expect(r.motion!.dodgePhase(1)).toBeCloseTo(0.74);
    for (let i = 2; i <= 24; i++) {
      v.animProgress = i / 24;
      r.pose(v, FIXED_DT);
      expect(pos(r.parts.hood.matrixWorld).y).toBeGreaterThanOrEqual(0.18);
      expect(pos(r.parts.hips.matrixWorld).y).toBeGreaterThanOrEqual(0.1);
    }
    r.dispose();
  });
  it.each(['left', 'right', 'acceleration', 'braking', 'skid'])(
    'locks both toe plants and releases on lift: %s',
    (mode) => {
      const rig = new Rig(library, 'player'),
        v = hero(),
        up = new T.Vector3(0, 1, 0);
      const prev = [new T.Vector3(), new T.Vector3()],
        samples = [0, 0],
        lifts = [0, 0];
      v.anim = 'sprint';
      for (let i = 0; i < 56; i++) {
        // Four-tick quarter turns, timed to land on opposite feet.
        const t = i - (mode === 'right' ? 14 : 27);
        v.yaw =
          ((mode === 'left' ? 1 : mode === 'right' ? -1 : 0) * Math.max(0, Math.min(1, (t + 1) / 4)) * Math.PI) / 2;
        if (mode === 'skid' && t >= 0) v.anim = 'skid';
        const speed =
          v.anim === 'skid'
            ? 0
            : mode === 'braking'
              ? Math.max(6, 13 - i * 0.12)
              : mode === 'acceleration'
                ? Math.min(12.5, 6 + i * 0.15)
                : 12.5;
        v.vel.x = speed * Math.sin(v.yaw);
        v.vel.z = speed * Math.cos(v.yaw);
        v.pos.x += v.vel.x * FIXED_DT;
        v.pos.z += v.vel.z * FIXED_DT;
        v.animTime = (v.anim === 'skid' ? t : i) * FIXED_DT;
        rig.pose(v, FIXED_DT);
        for (let j = 0; j < 2; j++) {
          const toe = new T.Vector3()
            .setFromMatrixPosition((j ? rig.parts.footR : rig.parts.footL).matrixWorld)
            .applyAxisAngle(up, v.yaw)
            .add(v.pos);
          const last = prev[j];
          if (i > 2 && last.y < 0.017 && toe.y < 0.017) {
            samples[j]++;
            expect(Math.hypot(toe.x - last.x, toe.z - last.z)).toBeLessThan(0.003);
          }
          if (toe.y > 0.12 && toe.distanceTo(last) > 0.1) lifts[j]++;
          last.copy(toe);
        }
      }
      expect(Math.min(...samples)).toBeGreaterThan(3);
      expect(Math.min(...lifts)).toBeGreaterThan(6);
      rig.dispose();
    },
  );
  it.each(['swipe', 'airSwipe', 'chargeWindup', 'chargeSpin', 'throw', 'assassinate', 'dropLand', 'run'] as const)(
    'grounds %s through travel, braking and a facing change',
    (anim) => {
      const v = hero(),
        rig = new Rig(library, 'player');
      const previous = [new T.Vector3(), new T.Vector3()],
        samples = [0, 0],
        lifts = [0, 0];
      const toe = new T.Vector3();
      const lateral = anim === 'run' || anim === 'chargeWindup';
      const speed = lateral ? 3.825 : anim === 'swipe' ? 9 : anim === 'chargeSpin' ? 8 : 3;
      for (let i = -3; i < 45; i++) {
        if (i >= 0) {
          v.anim = anim;
          v.targetId = lateral ? 900 : null;
          v.grounded = anim !== 'airSwipe' || i >= 5;
          if (anim === 'assassinate') v.height = i < 4 ? 1.05 : 1.7;
          const start = anim === 'swipe' ? (i < 15 ? 0 : i < 31 ? 15 : 31) : 0;
          v.comboIndex = start === 0 ? 0 : start === 15 ? 1 : 2;
          v.animTime = (i - start) * FIXED_DT;
          v.animProgress = Math.min(1, v.animTime / (anim === 'swipe' ? 0.3 : 0.55));
          v.yaw = lateral ? -0.017 * i : 0;
          // Integrated 3.6 m target: 8 ticks at 9 m/s on the first swipe,
          // shorter steps on the chained hits. Include render alpha .35.
          const velocity =
            anim === 'swipe'
              ? i < 8
                ? 9
                : i >= 15 && i < 19
                  ? 2.86
                  : i >= 31 && i < 39
                    ? 0.95
                    : 0
              : i < 30
                ? speed
                : 0;
          const axis = lateral ? 'x' : 'z';
          v.pos[axis] += (0.35 * velocity + 0.65 * v.vel[axis]) * FIXED_DT;
          v.vel[axis] = velocity;
        }
        rig.pose(v, FIXED_DT);
        for (let j = 0; j < 2; j++) {
          const last = previous[j];
          toe
            .setFromMatrixPosition((j ? rig.parts.footR : rig.parts.footL).matrixWorld)
            .applyAxisAngle(T.Object3D.DEFAULT_UP, rig.yaw)
            .add(v.pos);
          if (i >= 0 && (anim !== 'airSwipe' || i > 5)) {
            const h = Math.max(toe.y, last.y);
            if (h < 0.017) samples[j]++;
            if (h < 0.03)
              expect(Math.hypot(toe.x - last.x, toe.z - last.z), `frame ${i}, foot ${j}`).toBeLessThan(0.003);
            if (toe.y > 0.06 && last.y <= 0.06) lifts[j]++;
            if (anim === 'swipe' && i === 0) expect(j ? toe.y : -toe.y).toBeLessThan(j ? 0.03 : -0.05);
          }
          last.copy(toe);
        }
      }
      expect(Math.min(...samples)).toBeGreaterThan(2);
      expect(Math.min(...lifts)).toBeGreaterThanOrEqual(anim === 'chargeWindup' ? 2 : 1);
      // Half a second of locked lateral travel fits two long steps plus
      // an entry transfer, not a running-in-place cycle on each foot.
      if (anim === 'run') expect(lifts[0] + lifts[1]).toBeLessThanOrEqual(4);
      rig.dispose();
    },
  );
  it.each(['walk', 'run'] as const)(
    'uses the free %s cycle with a selected target unless actually strafing',
    (anim) => {
      const v = hero(),
        free = new Rig(library, 'player'),
        locked = new Rig(library, 'player');
      const speed = anim === 'walk' ? 2.5 : 8.5;
      v.anim = anim;
      for (let i = 0; i < 100; i++) {
        v.yaw = 1.7 + 0.02 * i;
        v.animTime = i * FIXED_DT;
        v.vel.x = speed * Math.sin(v.yaw);
        v.vel.z = speed * Math.cos(v.yaw);
        v.pos.x += v.vel.x * FIXED_DT;
        v.pos.z += v.vel.z * FIXED_DT;
        free.pose(v, FIXED_DT);
        locked.pose({ ...v, targetId: 32 }, FIXED_DT);
        for (const j of ['footL', 'footR', 'hips', 'handR'] as const)
          expect(locked.parts[j].matrixWorld.equals(free.parts[j].matrixWorld)).toBe(true);
      }
      v.yaw += Math.PI;
      locked.pose({ ...v, targetId: 32 }, FIXED_DT);
      expect(locked.mixer.existingAction(library.clips.get('Sword_Idle')!)?.isScheduled()).toBe(true);
      free.dispose();
      locked.dispose();
    },
  );
  it('holds both support shoes through five seconds of wide steps around a lock', () => {
    const rig = new Rig(library, 'player'),
      v = hero();
    const last = [new T.Vector3(), new T.Vector3()];
    const lifts = [0, 0],
      supports = [0, 0];
    v.targetId = 900;
    for (let i = -4; i < 300; i++) {
      if (i >= 0) {
        v.anim = 'run';
        v.animTime = i * FIXED_DT;
        v.yaw = (i * FIXED_DT * 6.5) / 4.5;
        v.vel.x = -6.5 * Math.cos(v.yaw);
        v.vel.z = 6.5 * Math.sin(v.yaw);
        v.pos.x += v.vel.x * FIXED_DT;
        v.pos.z += v.vel.z * FIXED_DT;
      }
      rig.pose(v, FIXED_DT);
      for (const [j, foot] of [rig.parts.footL, rig.parts.footR].entries()) {
        const toe = new T.Vector3()
          .setFromMatrixPosition(foot.matrixWorld)
          .applyAxisAngle(T.Object3D.DEFAULT_UP, rig.yaw)
          .add(v.pos);
        const q = last[j];
        if (i >= 0 && q.y <= 0.03) {
          if (toe.y > 0.03) lifts[j]++;
          else {
            expect(Math.hypot(toe.x - q.x, toe.z - q.z)).toBeLessThan(0.003);
            supports[j]++;
          }
        }
        q.copy(toe);
      }
    }
    expect(Math.min(...supports)).toBeGreaterThan(55);
    expect(Math.min(...lifts)).toBeGreaterThanOrEqual(13);
    expect(Math.max(...lifts)).toBeLessThanOrEqual(17);
    rig.dispose();
  });
  // Recorded game.html?test=1, alpha .35. Attack ticks 0/15/31 for the
  // combos; otherwise hold attack, walk from tick 20 and run out of spin.
  // Replay the recorded motor speeds, not the current combat tuning.
  it.each([
    { range: 3, sample: 1, release: 0 },
    { range: 3.6, sample: 1, release: 0 },
    { range: 3.6, sample: 4, release: 0 },
    { range: 28, sample: 1, release: 55 },
    { range: 28, sample: 1, release: 62 },
    { range: 28, sample: 1, release: 63 },
    { range: 28, sample: 1, release: 70 },
  ])(
    'keeps steps reachable with $range m target, render stride $sample and release $release',
    ({ range, sample, release }) => {
      const v = hero(),
        rig = new Rig(library, 'player');
      const prev = [new T.Vector3(), new T.Vector3()];
      const second =
        range === 3 ? [6.5122, 7.0753, 7.7263, 8.4979, 9, 9, 9, 9] : [4.9901, 5.5531, 6.2042, 6.9758, 7.9228, 9];
      const first = range === 3 ? 5 : 8;
      const stepsPerHit = [0, 0, 0];
      let lifts = 0,
        contacts = 0;
      for (let i = -8; i <= (release ? release + 73 : 60); i++) {
        const start = release
          ? i < 18
            ? 0
            : i < release
              ? 18
              : i < release + 33
                ? release
                : release + 33
          : i < 15
            ? 0
            : i < 31
              ? 15
              : 31;
        const t = i - start;
        let speed = 0;
        if (i < 0) v.animTime = (8 + i) * FIXED_DT;
        else if (!release) {
          v.anim = 'swipe';
          v.comboIndex = start === 0 ? 0 : start === 15 ? 1 : 2;
          const hit = start === 0 ? first : start === 15 ? second.length : 8;
          v.animTime = (t - Math.max(0, Math.min(3, t - hit)) * 0.9) * FIXED_DT;
          v.animProgress = v.animTime / [0.3, 0.32, 0.5][v.comboIndex];
          if (t < hit)
            speed =
              start === 0
                ? first === 5
                  ? 50 / 7
                  : 9
                : start === 15
                  ? second[t]
                  : range === 3
                    ? 2.5359
                    : t === 0
                      ? 4.2945
                      : 4.4311;
        } else {
          v.anim = i < 18 ? 'swipe' : i < release ? 'chargeWindup' : i < release + 33 ? 'chargeSpin' : 'run';
          v.animTime = t * FIXED_DT;
          v.charge = v.anim === 'chargeWindup' ? Math.min(1, t / 42) : 0;
          v.animProgress = start === 0 ? t / 18 : start === 18 ? v.charge : t / 33;
          speed =
            start === 0
              ? Math.max(0, 9 - (Math.max(0, i - 8) * 7) / 6)
              : start === 18
                ? Math.min(3.825, Math.max(0, i - 19))
                : start === release
                  ? Math.max(3.825, 8 - (Math.max(0, t - 14) * 7) / 6)
                  : Math.min(8.5, 4.825 + t);
        }
        v.pos.z += (0.35 * speed + 0.65 * v.vel.z) * FIXED_DT;
        v.vel.z = speed;
        if ((i + 1) % sample) continue;
        rig.pose(v, sample * FIXED_DT);
        for (const [j, foot] of [rig.parts.footL, rig.parts.footR].entries()) {
          const p = new T.Vector3()
            .setFromMatrixPosition(foot.matrixWorld)
            .applyAxisAngle(T.Object3D.DEFAULT_UP, rig.yaw)
            .add(v.pos);
          const q = prev[j];
          if (i >= 0) {
            if (v.anim === 'run') {
              if (t === 0) {
                // Preserve the lead shoe's forward arc, not just the other
                // shoe's anchor. A fresh run clip starts on the wrong leg.
                expect(p.z - q.z).toBeGreaterThan(-0.003);
                expect(Math.abs(p.x - q.x)).toBeLessThan(0.035);
              }
              expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeLessThan(0.41);
            } else expect(p.y).toBeLessThan(0.2);
            expect(Math.abs(p.y - q.y)).toBeLessThan(0.17);
            if (p.y < 0.03 && q.y < 0.03) {
              contacts++;
              expect(Math.hypot(p.x - q.x, p.z - q.z), `foot ${j} tick ${i}`).toBeLessThan(0.003);
            }
            // Count the full arc, not only lifts that jump 30 mm in one frame.
            if (p.y > 0.06 && q.y <= 0.06) lifts++;
            if (p.y > 0.03 && q.y <= 0.03 && v.anim === 'swipe') stepsPerHit[v.comboIndex]++;
            if (sample === 4 && i === 3) expect(p.y).toBeGreaterThan(0.06);
          }
          q.copy(p);
        }
      }
      expect(contacts).toBeGreaterThan(2);
      expect(lifts).toBeGreaterThan(1);
      if (!release && sample === 1) expect(Math.max(...stepsPerHit)).toBeLessThanOrEqual(2);
      rig.dispose();
    },
  );
  it('lets the travelling scarf fall and settle under a fully drawn blade', () => {
    const brush = brushTexture();
    const scarf = new Scarf(washes(brush), true, false);
    const v = hero();
    v.anim = 'chargeWindup';
    v.vel.z = 1.15;
    const neck = new T.Vector3(0, 1.4, 0);
    let low = Infinity,
      high = -Infinity;
    for (let i = 0; i < 360; i++) {
      v.charge = v.animProgress = Math.min(i / 42, 1);
      v.pos.z = neck.z = v.vel.z * i * FIXED_DT;
      scarf.update(v, neck, 0, FIXED_DT, i * FIXED_DT);
      if (i < 120) continue;
      const height = scarf.points.at(-1)!.y;
      low = Math.min(low, height);
      high = Math.max(high, height);
    }
    expect(low).toBeGreaterThan(0.1);
    expect(high).toBeLessThan(neck.y);
    expect(high - low).toBeLessThan(0.15);
    scarf.dispose();
    brush.dispose();
  });
  it.each([0.9, 1, 1.1, 1.15, 1.2, 1.4])(
    'takes deliberate steps at %s m/s without restarting the full draw',
    (speed) => {
      const r = new Rig(library, 'player'),
        v = hero();
      v.anim = 'chargeWindup';
      v.vel.z = speed;
      v.charge = v.animProgress = 1;
      const last = [new T.Vector3(), new T.Vector3()];
      const start = new T.Vector3();
      let low = Infinity,
        high = -Infinity;
      let lifts = 0,
        air = 0,
        frames = 0;
      for (let i = 0; i < 120; i++) {
        v.pos.z = speed * i * FIXED_DT;
        v.animTime = 1 + i * FIXED_DT;
        r.pose(v, FIXED_DT);
        const tip = new T.Vector3(0, -0.122, 1.059).applyMatrix4(r.parts.sword.matrixWorld);
        // Weight compresses into the knee, but no sword travel relative
        // to the torso and no cycling of the arms or the blade.
        high = Math.max(high, tip.y);
        low = Math.min(low, tip.y);
        tip.sub(new T.Vector3().setFromMatrixPosition(r.parts.chest.matrixWorld));
        if (i === 0) start.copy(tip);
        expect(tip.z).toBeLessThan(-0.8);
        expect(tip.distanceTo(start)).toBeLessThan(0.001);
        let up = 0;
        for (let j = 0; j < 2; j++) {
          const p = new T.Vector3().setFromMatrixPosition((j ? r.parts.footR : r.parts.footL).matrixWorld).add(v.pos),
            q = last[j];
          expect(p.y).toBeLessThan(0.16);
          if (p.y > 0.03) {
            up++;
            if (q.y <= 0.03) lifts++;
          } else if (i && q.y <= 0.03) expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeLessThan(0.003);
          q.copy(p);
        }
        expect(up).toBeLessThan(2);
        air = up ? air + 1 : 0;
        frames = Math.max(air, frames);
      }
      expect(high - low).toBeGreaterThan(0.02);
      expect(high - low).toBeLessThan(0.045);
      expect(lifts).toBeGreaterThanOrEqual(3);
      expect(lifts).toBeLessThanOrEqual(4);
      expect(frames).toBeGreaterThanOrEqual(18);
      r.dispose();
    },
  );
  it('lifts unreachable point-blank rush anchors at 15 Hz across sprint phases and render offsets', () => {
    const r = new Rig(library, 'player'),
      v = hero(),
      dt = 1 / 15;
    let contacts = 0,
      releases = 0,
      slip = 0;
    for (let stride = 0; stride < 24; stride++)
      for (let offset = 0; offset <= 8; offset++) {
        const last = [new T.Vector3(), new T.Vector3()];
        for (let i = -6; i < 10; i++) {
          v.anim = i < 0 ? 'sprint' : 'sprintAttack';
          v.animTime = i * dt + (i < 0 ? 0.5 + stride / 45 : 0);
          v.animProgress = i < 0 ? 0 : v.animTime / 0.62;
          v.pos.z = i < 0 ? (i + 1 - offset / 8) * 12.5 * dt : 0;
          v.vel.z = i < 0 ? 12.5 : 0;
          v.plantAt = i < 0 ? undefined : 0;
          r.pose(v, dt);
          for (let j = 0; j < 2; j++) {
            const prev = last[j],
              toe = new T.Vector3().setFromMatrixPosition((j ? r.parts.footR : r.parts.footL).matrixWorld).add(v.pos);
            if (i >= 0 && prev.y < 0.03) {
              if (toe.y < 0.03) {
                slip = Math.max(slip, Math.hypot(toe.x - prev.x, toe.z - prev.z));
                if (!i) contacts++;
              } else if (!i) releases++;
            }
            prev.copy(toe);
          }
        }
      }
    expect(contacts).toBeGreaterThan(0);
    expect(releases).toBeGreaterThan(0);
    expect(slip).toBeLessThan(0.003);
    r.dispose();
  });

  it.each([30, 60, 120])('locks both momentum cuts through the plant and stand at %i Hz', (hz) => {
    for (const distance of [2.8, 0.4, 0, -1]) {
      const low = distance < 0;
      const r = new Rig(library, 'player'),
        v = hero();
      const dt = 1 / hz,
        total = low ? 0.63 : 0.62,
        coast = low ? 0.072 : 0.16;
      v.yaw = 1.08;
      const f = new T.Vector3(Math.sin(v.yaw), 0, Math.cos(v.yaw));
      const last = [new T.Vector3(), new T.Vector3()];
      let maxSlip = 0,
        planted = 0,
        reach = 0;
      for (let i = -Math.floor(0.25 * hz); i < (total + 0.1) * hz; i++) {
        const t = i * dt,
          u = Math.max(0, Math.min(1, t / coast));
        const z = t < 0 ? 12.5 * t : low ? 0.396 * u * (2 - u) : (distance * (5 * u - u ** 5)) / 4;
        v.anim = t < 0 ? (low ? 'slide' : 'sprint') : t >= total ? 'idle' : low ? 'slideAttack' : 'sprintAttack';
        v.animTime = t < 0 ? 0.5 + t : t >= total ? t - total : t;
        v.animProgress = t < 0 || t >= total ? 0 : t / total;
        v.height = low && t < 0 ? 0.85 : 1.7;
        v.plantAt = t < 0 || t >= total ? undefined : distance === 0 ? 0 : coast / total;
        v.pos = f.clone().multiplyScalar(z);
        v.vel = f.clone().multiplyScalar(t < 0 ? 12.5 : low ? 11 * (1 - u) : (distance / coast) * 1.25 * (1 - u ** 4));
        r.pose(v, dt);
        const feet = [r.parts.footL, r.parts.footR];
        for (let j = 0; j < 2; j++) {
          const toe = new T.Vector3()
            .setFromMatrixPosition(feet[j].matrixWorld)
            .applyAxisAngle(T.Object3D.DEFAULT_UP, v.yaw)
            .add(v.pos);
          if (i >= 0 && toe.y < 0.03 && last[j].y < 0.03) {
            maxSlip = Math.max(maxSlip, Math.hypot(toe.x - last[j].x, toe.z - last[j].z));
            planted++;
          }
          last[j].copy(toe);
        }
        if (t >= (low ? 0.06 : 0.1) && t < (low ? 0.18 : 0.2)) {
          const tip = new T.Vector3(0, -0.122, 1.059).applyMatrix4(r.parts.sword.matrixWorld);
          expect(tip.y).toBeGreaterThan(0.05);
          if (low) {
            expect(tip.y).toBeLessThan(0.55);
            expect(r.parts.hood.matrixWorld.elements[13]).toBeLessThan(0.8);
          }
          reach = Math.max(reach, tip.z);
          const held = r.parts.sword.matrixWorld.clone();
          r.pose(v, 0);
          expect(r.parts.sword.matrixWorld.elements).toEqual(held.elements);
        }
      }
      expect(maxSlip).toBeLessThan(0.003);
      expect(planted).toBeGreaterThan(0.46 * hz);
      expect(reach).toBeGreaterThan(low ? 1 : 1.45);
      r.dispose();
    }
  });

  it.each(['blade', 'archer', 'phantom', 'bandit'] as const)(
    'sweeps the %s off both feet, then kips up from the floor',
    (role) => {
      const r = new Rig(library, 'ninja', role),
        v = hero();
      v.kind = 'ninja';
      v.ninjaClass = role;
      r.pose(v, FIXED_DT);
      let boots = 0;
      for (let i = 0; i <= 66; i++) {
        v.anim = i < 42 ? 'knockdown' : 'getUp';
        v.animTime = (i < 42 ? i : i - 42) * FIXED_DT;
        v.animProgress = v.animTime / (i < 42 ? 0.7 : 0.4);
        r.pose(v, FIXED_DT);
        const { hood, footL, footR, bow } = r.parts;
        const crown = hood.matrixWorld.elements[13];
        if (i < 20) boots = Math.max(boots, Math.min(footL.matrixWorld.elements[13], footR.matrixWorld.elements[13]));
        if (i >= 30 && i <= 51) {
          expect(crown).toBeLessThan(0.28);
          if (role === 'archer')
            expect(bow.matrixWorld.elements[13] - Math.abs(0.685 * bow.matrixWorld.elements[5])).toBeGreaterThan(-0.02);
        }
        if (i === 66) expect(crown).toBeGreaterThan(1.3);
      }
      expect(boots).toBeGreaterThan(0.55);
      r.dispose();
    },
  );

  it.each(['blade', 'archer', 'phantom', 'bandit'] as const)(
    'supports the full downed %s costume through recovery along and across slopes',
    (role) => {
      const g = model('ninja', role),
        r = new Rig(library, 'ninja', role, g),
        v = hero();
      v.kind = 'ninja';
      v.ninjaClass = role;
      v.pos.y = 3;
      for (const yaw of [0, Math.PI, Math.PI / 2, -Math.PI / 2])
        for (const slope of [0, 0.25]) {
          v.yaw = yaw;
          const sampler = vi.fn(() => ({ y: 3, normal: new T.Vector3(0, 1, -slope).normalize() }));
          r.groundSampler = sampler;
          v.anim = 'idle';
          r.pose(v, FIXED_DT);
          for (let tick = 0; tick < 67; tick++) {
            v.anim = tick < 42 ? 'knockdown' : 'getUp';
            v.animTime = (tick < 42 ? tick : tick - 42) / 60;
            v.animProgress = v.animTime / (tick < 42 ? 0.7 : 0.4);
            r.pose(v, FIXED_DT);
            let lowest = Infinity;
            samples(r, g, (point, joint) => {
              const m = r.parts[joint].matrixWorld.elements;
              if (m[0] || m[1] || m[2]) lowest = Math.min(lowest, point.y - slope * point.z);
            });
            expect(lowest).toBeGreaterThanOrEqual(-0.001);
            if (role === 'archer') {
              const grip = new T.Vector3(0, 0.069, 0).applyMatrix4(r.parts.handL.matrixWorld);
              const handle = new T.Vector3().setFromMatrixPosition(r.parts.bow.matrixWorld);
              expect(grip.distanceTo(handle)).toBeLessThan(0.001);
            }
            if (tick >= 32 && tick <= 41) expect(lowest).toBeLessThan(0.025);
          }
          expect(sampler).toHaveBeenCalledTimes(2);
        }
      r.dispose();
      g.dispose();
    },
  );

  it.each([15, 30])('starts the wrist and weapon blend on the displayed frame at %i Hz', (hz) => {
    const dt = 1 / hz;
    for (const attack of ['sprintAttack', 'slideAttack', 'berserk'] as const) {
      const r = new Rig(library, 'player'),
        v = hero();
      const low = attack === 'slideAttack';
      const { handL, handR, sword } = r.parts;
      const last = [handL, handR, sword].map(() => new T.Matrix4());
      for (let tick = -5; tick <= 2; tick++) {
        v.anim = tick < 0 ? (low ? 'slide' : attack === 'berserk' ? 'idle' : 'sprint') : tick === 2 ? 'hurt' : attack;
        v.animTime = (tick < 0 ? tick + 6 : tick % 2) * dt;
        v.animProgress = tick === 1 ? dt / 0.62 : 0;
        v.height = low && tick < 0 ? 0.85 : 1.7;
        v.vel.z = tick < 0 && attack !== 'berserk' ? 12.5 : 0;
        v.pos.z = tick * dt * v.vel.z;
        r.pose(v, dt);
        for (const [i, part] of [handL, handR, sword].entries()) {
          if (tick === 0 || tick === 2) {
            for (const [k, x] of part.matrixWorld.elements.entries()) expect(x).toBeCloseTo(last[i].elements[k], 5);
          }
          last[i].copy(part.matrixWorld);
        }
      }
      r.dispose();
    }
  });

  it.each([15, 30, 60, 120, 240])('anchors the five strokes through travel, braking and recovery at %i Hz', (hz) => {
    const dt = 1 / hz;
    for (const interrupt of [false, true])
      for (const [anim, duration, travel, end] of [
        ['heavyAttack', 0.8, 1.6, 0.23],
        ['launcher', 0.62, 1.2, 0.15],
        ['lunge', 0.38, 2.4, 0.13],
        ['lunge', 0.38, 3.2, 0.13],
        ['backSlash', 0.36, -2.2, 0.34],
        ['wideSlash', 0.46, 0.8, 0.16],
        ['wideSlash', 0.46, -0.8, 0.16],
      ] as const) {
        const r = new Rig(library, 'player'),
          v = hero();
        const { handR, handL, sword } = r.parts;
        const spine = r.scene.getObjectByName('spine_01')!;
        const feet = [r.scene.getObjectByName('ball_l')!, r.scene.getObjectByName('ball_r')!];
        const prev = [new T.Vector3(), new T.Vector3()],
          wrists = [new T.Vector3(), new T.Vector3()],
          tip = new T.Vector3();
        const start = anim === 'backSlash' ? 0.14 : 0;
        const hip = new T.Vector3();
        let slip = 0,
          plants = 0,
          flight = 0,
          handStep = 0,
          tipStep = 0,
          hipStep = 0,
          grip = 0,
          high = 0,
          low = 10,
          reach = 0,
          left = 0,
          right = 0;
        // Catch the retreat in midair, and the other attacks on both plants.
        const cut = interrupt ? (anim === 'backSlash' ? 0.23 : end + 0.055) : duration;
        for (let i = -5; i * dt < cut + 0.23; i++) {
          const t = i * dt,
            active = i >= 0 && t < cut;
          v.anim = active ? anim : interrupt && t >= cut ? 'hurt' : 'idle';
          v.animTime = active ? t : t < 0 ? t + 1 : t - cut;
          v.animProgress = active ? t / duration : v.anim === 'hurt' ? v.animTime / 0.34 : 0;
          v.plantAt = active ? end / duration : undefined;
          const phase = Math.max(0, Math.min(1, (t - start) / (end - start)));
          if (v.anim !== 'hurt') v.pos[anim === 'wideSlash' ? 'x' : 'z'] = travel * phase * (2 - phase);
          r.pose(v, dt);
          const pelvis = new T.Vector3().setFromMatrixPosition(r.parts.hips.matrixWorld);
          if (i >= 0) hipStep = Math.max(hipStep, hip.distanceTo(pelvis));
          hip.copy(pelvis);
          const link = new T.Vector3()
            .setFromMatrixPosition(spine.matrixWorld)
            .distanceTo(new T.Vector3().setFromMatrixPosition(spine.parent!.matrixWorld));
          expect(link).toBeCloseTo(0.124, 3);
          for (let j = 0; j < 2; j++) {
            const point = new T.Vector3().setFromMatrixPosition(feet[j].matrixWorld).add(v.pos),
              old = prev[j];
            if (i >= 0 && point.y < 0.03 && old.y < 0.03) {
              plants++;
              slip = Math.max(slip, Math.hypot(old.x - point.x, old.z - point.z));
            }
            old.copy(point);
            const hand = new T.Vector3().setFromMatrixPosition((j ? handR : handL).matrixWorld);
            if (i >= 0) handStep = Math.max(handStep, hand.distanceTo(wrists[j]));
            wrists[j].copy(hand);
          }
          if (active) flight = Math.max(flight, Math.min(prev[0].y, prev[1].y));
          const next = new T.Vector3(0, -0.122, 1.059).applyMatrix4(sword.matrixWorld);
          // An active wide cut can cover more than a metre between slow
          // renders. Check its speed, and still cap every draw/recovery step.
          if (anim === 'wideSlash' && active && v.animProgress <= 0.75) {
            expect(next.distanceTo(tip)).toBeLessThan(42 / hz);
          } else if (i >= 0) tipStep = Math.max(tipStep, next.distanceTo(tip));
          tip.copy(next);
          if (active && i >= 3) {
            const bearing = Math.atan2(sword.matrixWorld.elements[8], sword.matrixWorld.elements[10]);
            left = Math.min(left, bearing);
            right = Math.max(right, bearing);
            reach = Math.max(reach, tip.z);
            high = Math.max(high, tip.y);
            low = Math.min(low, tip.y);
            // Allow the free hand to close from idle during the 90 ms draw.
            if (anim === 'heavyAttack' && t >= 0.1)
              grip = Math.max(grip, wrists[0].distanceTo(new T.Vector3(0, 0, -0.197).applyMatrix4(sword.matrixWorld)));
          }
        }
        expect(plants).toBeGreaterThan(2);
        expect(slip).toBeLessThan(0.003);
        expect(hipStep).toBeLessThan(Math.min(0.18, 6 / hz));
        expect(handStep).toBeLessThan(Math.min(0.23, 14 / hz));
        expect(tipStep).toBeLessThan(Math.min(0.8, 42 / hz));
        if (interrupt) {
          r.dispose();
          continue;
        }
        if (anim === 'lunge' || anim === 'backSlash') expect(flight).toBeGreaterThan(0.075);
        if (anim === 'heavyAttack') expect(grip).toBeLessThan(0.015);
        if (hz >= 60) {
          if (anim === 'heavyAttack' || anim === 'launcher') {
            expect(high).toBeGreaterThan(2.4);
            expect(low).toBeLessThan(0.42);
          }
          if (anim === 'lunge') expect(reach).toBeGreaterThan(1.6);
          if (anim === 'wideSlash') expect(right - left).toBeGreaterThan(3.7);
        }
        r.dispose();
      }
  });

  function backSlashExit(v: CharacterView, t: number, exit: 'idle' | 'walk') {
    const u = Math.max(0, Math.min(1, (t - 0.14) / 0.2));
    v.anim = t < 0.36 ? 'backSlash' : exit;
    v.animTime = t < 0.36 ? t : t - 0.36;
    v.animProgress = t < 0.36 ? t / 0.36 : 0;
    v.plantAt = t < 0.36 ? 0.34 / 0.36 : undefined;
    v.vel.z = t >= 0.36 && exit === 'walk' ? 1.2 : 0;
    v.pos.z = -2.2 * u * (2 - u) + v.vel.z * (t - 0.36);
  }

  it('releases the back-slash support shoe continuously across the toe-off hold', () => {
    const sample = (dt: number) => {
      const r = new Rig(library, 'player'),
        v = hero();
      r.pose(v, 1 / 15);
      for (let i = 0; i <= 10; i++) {
        backSlashExit(v, i / 15, 'walk');
        r.pose(v, 1 / 15);
      }
      backSlashExit(v, 10 / 15 + dt, 'walk');
      r.pose(v, dt);
      const toe = new T.Vector3().setFromMatrixPosition(r.parts.footR.matrixWorld).add(v.pos);
      r.dispose();
      return toe;
    };
    // Sample the same toe-off 0.1 ms apart, straddling 12% of the 140 ms step.
    const before = sample(0.01675),
      after = sample(0.01685);
    expect(after.y).toBeGreaterThan(before.y);
    expect(after.distanceTo(before)).toBeLessThan(0.001);
  });

  it.each(['idle', 'walk'] as const)('lands a skipped 340 ms back-slash plant into %s at 15 Hz', (exit) => {
    const r = new Rig(library, 'player'),
      v = hero();
    const feet = [r.parts.footR, r.parts.footL];
    const support = new T.Vector3(),
      point = new T.Vector3();
    const soles = [library.contacts.foot_r, library.contacts.foot_l].map((foot) =>
      library.sole.filter((j) => foot.includes(j)),
    );
    r.pose(v, 1 / 15);
    for (let i = 0; i < 13; i++) {
      backSlashExit(v, i / 15, exit);
      r.pose(v, 1 / 15);
      for (const foot of feet) {
        const h = foot.matrixWorld.elements[13];
        if (i === 5) expect(h).toBeGreaterThan(0.04);
        if (i === 7 || (i >= 8 && exit === 'idle')) expect(h).toBeLessThan(0.02);
      }
      if (exit === 'walk' && i >= 7) {
        expect(Math.min(...feet.map((f) => f.matrixWorld.elements[13])), `support frame ${i}`).toBeLessThan(0.03);
        point.setFromMatrixPosition(feet[0].matrixWorld).add(v.pos);
        if (i === 7) support.copy(point);
        if (i === 8 || i === 9) {
          expect(point.distanceTo(support)).toBeLessThan(0.001);
          expect(feet[1].matrixWorld.elements[13]).toBeGreaterThan(0.03);
        }
        const heights = soles.map((indices) => Math.min(...indices.map((j) => r.body.getVertexPosition(j, point).y)));
        expect(Math.min(...heights), `skinned floor frame ${i}`).toBeGreaterThanOrEqual(-0.001);
        // The left shoe takes the weight at frame 10, not one sample later.
        expect(heights[i < 10 ? 0 : 1], `planted sole frame ${i}`).toBeLessThan(0.003);
        if (i >= 10) expect(feet[1].matrixWorld.elements[13]).toBeLessThan(0.03);
      }
    }
    r.dispose();
  });

  it.each([15, 30])('shows the signed wide cut and resamples its tip arc on offset %i Hz frames', (hz) => {
    const map = brushTexture();
    for (const offset of [0, 0.15, 0.4, 0.65, 0.85, 0.99]) {
      const r = new Rig(library, 'player'),
        v = hero(),
        root = new T.Group(),
        trail = new Traces(map, false);
      r.pose(v, 1 / hz);
      v.anim = 'wideSlash';
      let low = Infinity,
        high = -Infinity,
        swept = 0,
        last = -Infinity;
      for (let i = 0; (i + offset) / hz < 0.46 * 0.75; i++) {
        v.animTime = (i + offset) / hz;
        v.animProgress = v.animTime / 0.46;
        r.pose(v, 1 / hz);
        trail.update(v, r, root, v.animTime);
        const m = r.parts.sword.matrixWorld.elements;
        if (Math.hypot(m[8], m[10]) < 1e-6) continue;
        const yaw = Math.atan2(m[8], m[10]);
        expect(yaw).toBeGreaterThanOrEqual(last - 1e-6);
        low = Math.min(low, yaw);
        high = Math.max(high, yaw);
        last = yaw;
        const t = trail.mesh.geometry.attributes.tangent;
        for (let j = t.count - 4; j >= t.count - 16; j -= 2) {
          if (Math.hypot(t.getX(j), t.getZ(j)) < 1e-6) continue;
          const angle = Math.atan2(t.getX(j), t.getZ(j));
          if (angle > low + 0.06 && angle < yaw - 0.06) swept++;
          if (Math.hypot(t.getX(j + 2), t.getZ(j + 2)) > 1e-6)
            expect(Math.abs(Math.atan2(t.getX(j + 2), t.getZ(j + 2)) - angle)).toBeLessThan(0.58);
        }
      }
      expect(((high - low) * 180) / Math.PI).toBeCloseTo(220, 1);
      expect(swept).toBeGreaterThan(5);
      trail.dispose();
      r.dispose();
    }
    map.dispose();
  });

  it.each([33, 42])('clears a %i degree uphill plane on approach and throughout get-up', (degrees) => {
    const g = model('ninja', 'blade'),
      r = new Rig(library, 'ninja', 'blade', g),
      v = hero();
    const grade = Math.tan((degrees * Math.PI) / 180);
    const skin = new T.Vector3();
    let beforeApex = 0;
    const sample = vi.fn((_x: number, z: number) => ({
      y: z * grade,
      normal: new T.Vector3(0, 1, -grade).normalize(),
    }));
    r.groundSampler = sample;
    v.kind = 'ninja';
    v.ninjaClass = 'blade';
    v.anim = 'launched';
    v.grounded = false;
    v.vel.y = 9.5;
    v.vel.z = 5;
    let rising = 0,
      descent = 0;
    for (let i = 1; rising <= 24 && i <= 90; i++) {
      if (v.anim === 'launched') {
        v.pos.z += v.vel.z / 60;
        v.vel.y -= 32 / 60;
        v.pos.y += v.vel.y / 60;
        v.animTime = i / 60;
        if (v.pos.y <= grade * v.pos.z) {
          v.anim = 'getUp';
          v.grounded = true;
          v.vel.y = v.vel.z = 0;
          v.pos.y = grade * v.pos.z;
        }
      }
      if (v.anim === 'getUp') {
        v.animProgress = rising / 24;
        v.animTime = rising++ / 60;
      }
      r.pose(v, 1 / 60);
      if (v.vel.y > grade * v.vel.z) continue;
      if (v.vel.y > 0) beforeApex++;
      if (!v.grounded) descent++;
      let clearance = Infinity;
      samples(r, g, (point, joint) => {
        const m = r.parts[joint].matrixWorld.elements;
        if (m[0] || m[1] || m[2]) clearance = Math.min(clearance, v.pos.y + point.y - grade * (point.z + v.pos.z));
      });
      expect(clearance, `costume frame ${i}`).toBeGreaterThanOrEqual(-0.001);
      let body = Infinity;
      for (let j = 0; j < library.skin.attributes.position.count; j++) {
        r.body.getVertexPosition(j, skin);
        body = Math.min(body, v.pos.y + skin.y - grade * (skin.z + v.pos.z));
      }
      expect(body, `skinned frame ${i}`).toBeGreaterThanOrEqual(-0.001);
    }
    expect(beforeApex).toBeGreaterThan(0);
    expect(descent).toBeGreaterThan(2);
    expect(rising).toBe(25);
    expect(sample).toHaveBeenCalledTimes(2);
    g.dispose();
    r.dispose();
  });

  it.each(['blade', 'phantom', 'archer', 'bandit'] as const)(
    'carries a launched %s through three juggle hits to a fitted rise',
    (role) => {
      const g = model('ninja', role),
        r = new Rig(library, 'ninja', role, g),
        v = hero();
      v.kind = 'ninja';
      v.ninjaClass = role;
      v.yaw = Math.PI / 2;
      const sampler = vi.fn(() => ({ y: 3, normal: new T.Vector3(0, 1, -0.25).normalize() }));
      r.groundSampler = sampler;
      v.pos.y = 3;
      r.pose(v, FIXED_DT);
      v.grounded = false;
      v.anim = 'launched';
      v.vel.y = 9.5;
      let peak = 0;
      for (let tick = 0; tick < 100; tick++) {
        if (tick === 19) v.vel.y = 5;
        if (tick === 30) v.vel.y = 3;
        if (tick === 41) v.vel.y = 1.8;
        v.pos.y += (v.vel.y - 16 * FIXED_DT) * FIXED_DT;
        v.vel.y -= 32 * FIXED_DT;
        if (v.pos.y <= 3) break;
        v.animTime = tick * FIXED_DT;
        r.pose(v, FIXED_DT);
        peak = Math.max(peak, r.parts.footL.matrixWorld.elements[13] - r.parts.hips.matrixWorld.elements[13]);
      }
      expect(peak).toBeGreaterThan(0.42);
      const before = new T.Vector3().setFromMatrixPosition(r.parts.hood.matrixWorld);
      v.anim = 'getUp';
      v.grounded = true;
      v.pos.y = 3;
      v.vel.y = 0;
      for (let tick = 0; tick <= 24; tick++) {
        v.animTime = tick * FIXED_DT;
        v.animProgress = tick / 24;
        r.pose(v, FIXED_DT);
        if (!tick)
          expect(new T.Vector3().setFromMatrixPosition(r.parts.hood.matrixWorld).distanceTo(before)).toBeLessThan(0.09);
        let floor = Infinity;
        samples(r, g, (point, joint) => {
          const m = r.parts[joint].matrixWorld.elements;
          if (m[0] || m[1] || m[2]) floor = Math.min(floor, point.y - 0.25 * point.z);
        });
        expect(floor).toBeGreaterThanOrEqual(-0.001);
      }
      expect(sampler).toHaveBeenCalledTimes(2);
      expect(r.parts.hood.matrixWorld.elements[13]).toBeGreaterThan(1.3);
      r.dispose();
      g.dispose();
    },
  );

  it.each([15, 30])('keeps the sprint torso connected and spreads the draw and hurt recovery at %i Hz', (hz) => {
    const dt = 1 / hz;
    for (const phase of [0, 0.1, 0.27, 0.43])
      for (const cut of [2, 4, 7]) {
        const r = new Rig(library, 'player'),
          v = hero();
        const spine = r.scene.getObjectByName('spine_01')!;
        const { handL, handR, sword } = r.parts;
        const prev = [handL, handR, sword, sword].map(() => new T.Vector3());
        let draw = 0,
          recovery = 0;
        for (let tick = -5; tick < cut + 7; tick++) {
          const hurt = tick >= cut;
          v.anim = tick < 0 ? 'sprint' : hurt ? 'hurt' : 'sprintAttack';
          v.animTime = tick < 0 ? (tick + 6) * dt + phase : (hurt ? tick - cut : tick) * dt;
          v.animProgress = tick < 0 ? 0 : Math.min(1, v.animTime / (hurt ? 0.34 : 0.62));
          v.vel.z = tick < 0 ? 12.5 : 0;
          v.pos.z = tick * dt * v.vel.z;
          r.pose(v, dt);
          const base = new T.Vector3().setFromMatrixPosition(spine.matrixWorld);
          const pelvis = new T.Vector3().setFromMatrixPosition(spine.parent!.matrixWorld);
          expect(base.distanceTo(pelvis)).toBeCloseTo(0.124, 3);
          // Measure in actor space, not after subtracting pelvis motion: a
          // disconnected shoulder frame must not conceal a one-frame catch-up.
          for (const [i, part] of [handL, handR, sword, sword].entries()) {
            const point = i === 3 ? new T.Vector3(0, -0.122, 1.059) : new T.Vector3();
            point.applyMatrix4(part.matrixWorld);
            const step = point.distanceTo(prev[i]);
            if (tick >= 0) {
              expect(step).toBeLessThan(i === 3 ? 0.76 : i === 2 ? 0.28 : 0.23);
              if (i === 1 && step > 0.01) {
                if (hurt) recovery++;
                else draw++;
              }
            }
            prev[i].copy(point);
          }
        }
        expect(draw).toBeGreaterThanOrEqual(Math.min(cut - 1, 3));
        expect(recovery).toBeGreaterThanOrEqual(3);
        r.dispose();
      }
  });

  it.each(['sprintAttack', 'slideAttack', 'berserk'] as const)(
    'blends both wrists and the held prop through %s entry, exit and interruption at 240 Hz',
    (anim) => {
      const low = anim === 'slideAttack',
        dt = 1 / 240;
      const duration = low ? 0.63 : anim === 'berserk' ? 0.5 : 0.62;
      for (const end of [15, 41, Math.ceil(duration / dt)]) {
        const r = new Rig(library, 'player'),
          v = hero();
        const prev = [new T.Vector3(), new T.Vector3()],
          oldTip = new T.Vector3();
        let worst = 0,
          edge = 0,
          jump = 0;
        for (let i = -40; i < end + 30; i++) {
          v.anim = i < 0 ? (low ? 'slide' : anim === 'berserk' ? 'idle' : 'sprint') : i < end ? anim : 'idle';
          v.animTime = (i < 0 ? i + 73 : i < end ? i : i - end) * dt;
          v.animProgress = v.anim === anim ? v.animTime / duration : 0;
          v.height = i < 0 && low ? 0.85 : 1.7;
          v.berserk = anim === 'berserk' && i >= 0;
          v.vel.z = i < 0 && anim !== 'berserk' ? 12.5 : 0;
          v.pos.z = i * dt * v.vel.z;
          r.pose(v, dt);
          for (let j = 0; j < 2; j++) {
            const wrist = new T.Vector3().setFromMatrixPosition((j ? r.parts.handR : r.parts.handL).matrixWorld);
            const d = wrist.distanceTo(prev[j]);
            if (i >= 0) worst = Math.max(worst, d);
            if (i === 0 || i === end) edge = Math.max(edge, d);
            prev[j].copy(wrist);
          }
          const tip = new T.Vector3(0, -0.122, 1.059).applyMatrix4(r.parts.sword.matrixWorld);
          if (i >= 0) jump = Math.max(jump, tip.distanceTo(oldTip));
          oldTip.copy(tip);
        }
        expect(edge).toBeLessThan(0.05);
        expect(worst).toBeLessThan(0.15);
        expect(jump).toBeLessThan(0.25);
        r.dispose();
      }
    },
  );

  it.each([14, 70])('eases all five panels out of a slide interrupted at tick %i of 240 Hz', (tick) => {
    const r = new Rig(library, 'player'),
      v = hero();
    const { hips, thighL, thighR, armL, armR } = r.parts;
    const panels = [hips, thighL, thighR, armL, armR];
    const last = panels.map(() => 0);
    for (let i = -1; i <= 36; i++) {
      v.anim = i < 0 ? 'slideAttack' : 'hurt';
      v.animTime = (i < 0 ? tick : i) / 240;
      v.animProgress = v.animTime / (i < 0 ? 0.63 : 0.3);
      r.pose(v, 1 / 240);
      for (const [j, part] of panels.entries()) {
        const size = new T.Vector3().setFromMatrixColumn(part.matrixWorld, 0).length() / part.scale.x;
        if (i === 0) expect(size).toBeCloseTo(last[j], 5);
        if (i > 0) {
          expect(size).toBeGreaterThanOrEqual(last[j] - 0.00001);
          expect(size - last[j]).toBeLessThan(0.045);
        }
        if (i === 36) expect(size).toBeCloseTo(0.901, 4);
        last[j] = size;
      }
    }
    r.dispose();
  });

  it('reveals hip, thigh and arm panels together after slide IK', () => {
    const r = new Rig(library, 'player'),
      v = hero();
    v.anim = 'slideAttack';
    const { hips, thighL, thighR, armL, armR } = r.parts;
    const panels = [hips, thighL, thighR, armL, armR];
    const last = panels.map(() => 0);
    for (let i = 0; i <= 150; i++) {
      v.animProgress = i / 150;
      v.animTime = v.animProgress * 0.63;
      r.pose(v, 1 / 240);
      for (const [j, part] of panels.entries()) {
        const size = new T.Vector3().setFromMatrixColumn(part.matrixWorld, 0).length() / part.scale.x;
        expect(Math.abs(size - last[j])).toBeLessThan(0.025);
        last[j] = size;
        if (i < 42) expect(size).toBeCloseTo(0, 5);
        if (i === 65) expect(size).toBeGreaterThan(0.1);
        if (i === 65) expect(size).toBeLessThan(0.7);
        if (i > 105) expect(size).toBeCloseTo(0.901, 4);
      }
    }
    r.dispose();
  });

  it('crosses then flings both fists wide on Berserk activation without drawing a sword', () => {
    const r = new Rig(library, 'player'),
      v = hero();
    v.anim = 'berserk';
    v.berserk = true;
    const span = (p: number) => {
      v.animProgress = p;
      r.pose(v, FIXED_DT);
      expect(r.parts.sword.matrixWorld.elements[10]).toBe(0);
      return r.parts.handL.matrixWorld.elements[12] - r.parts.handR.matrixWorld.elements[12];
    };
    expect(span(0.23)).toBeLessThan(0.05);
    expect(span(0.52)).toBeGreaterThan(1.25);
    r.dispose();
  });

  it.each([18, 31, 45, 52, 59, 66])('starts the spin on the held frame, mid-stride release tick %i', (tick) => {
    const r = new Rig(library, 'player'),
      v = hero();
    v.anim = 'chargeWindup';
    v.vel.z = 1.4;
    for (let i = 0; i < tick; i++) {
      v.pos.z += 1.4 * FIXED_DT;
      v.animTime = i * FIXED_DT;
      v.charge = v.animProgress = Math.min(i / 42, 1);
      r.pose(v, FIXED_DT);
    }
    const blade = r.parts.sword.matrixWorld.clone();
    const feet = [r.parts.footL, r.parts.footR];
    const last = feet.map((f) => new T.Vector3().setFromMatrixPosition(f.matrixWorld).add(v.pos));
    const start = v.pos.z;
    v.anim = 'chargeSpin';
    v.plantAt = 0.18;
    v.vel.z = 0;
    for (let i = 0; i <= 12; i++) {
      v.animTime = i * FIXED_DT;
      v.animProgress = i / 33;
      v.pos.z = start + 0.63 * (1 - (1 - Math.min(i / 6, 1)) ** 2);
      r.pose(v, FIXED_DT);
      if (!i) {
        const m = r.parts.sword.matrixWorld;
        expect(Math.abs(m.elements[13] - blade.elements[13])).toBeLessThan(0.013);
        for (let k = 0; k < 16; k++) if (k !== 13) expect(m.elements[k]).toBeCloseTo(blade.elements[k], 6);
      }
      for (const [j, f] of feet.entries()) {
        const p = new T.Vector3().setFromMatrixPosition(f.matrixWorld).add(v.pos),
          q = last[j];
        const travel = Math.hypot(p.x - q.x, p.z - q.z);
        if (!i) expect(travel).toBeLessThan(0.15);
        if (Math.max(p.y, q.y) < 0.03) expect(travel).toBeLessThan(0.003);
        q.copy(p);
      }
    }
    expect(r.parts.sword.matrixWorld.equals(blade)).toBe(false);
    r.dispose();
  });
  it('releases an unreachable support even if a hitch skipped the whole plant window', () => {
    const rig = new Rig(library, 'player'),
      v = hero();
    rig.pose(v, FIXED_DT * 4);
    v.anim = 'swipe';
    v.plantAt = 0.133;
    v.pos.z = 0.55;
    const previous = new T.Vector3();
    for (const i of [3, 7, 11, 15]) {
      v.animProgress = i / 18;
      v.animTime = i / 60;
      rig.pose(v, FIXED_DT * 4);
      const toe = new T.Vector3().setFromMatrixPosition(rig.parts.footR.matrixWorld);
      if (i === 3) {
        expect(toe.y).toBeGreaterThan(0.03);
        expect(toe.y).toBeLessThan(0.17);
      } else {
        expect(toe.y).toBeLessThan(0.03);
        if (i > 7) expect(Math.hypot(toe.x - previous.x, toe.z - previous.z)).toBeLessThan(0.003);
      }
      previous.copy(toe);
    }
    rig.dispose();
  });
  it.each([0.133, 0.187])('lands the lead foot on the supplied swipe deadline %s', (plantAt) => {
    const rig = new Rig(library, 'player'),
      v = hero();
    rig.pose(v, FIXED_DT);
    v.anim = 'swipe';
    v.plantAt = plantAt;
    for (let i = 0; i < 8; i++) {
      v.animProgress = i / 18;
      v.animTime = i / 60;
      const t = Math.min(1, (i + 1) / (plantAt * 18));
      v.pos.z = 0.55 * (2 * t - t * t);
      rig.pose(v, FIXED_DT);
      const h = new T.Vector3().setFromMatrixPosition(rig.parts.footL.matrixWorld).y;
      if (v.animProgress < plantAt) expect(h).toBeGreaterThan(0.03);
      else expect(h).toBeLessThan(0.03);
    }
    rig.dispose();
  });
  it.each([0.35, 1])('preserves toe XZ on the current W + Shift → S pivot at render alpha %s', (alpha) => {
    // Current flat-ground motor trace (f0c9784). Same 90 tick input as below,
    // now accelerating into sprint at 18 m/s² and turning at a faster rate.
    const rig = new Rig(library, 'player'),
      v = hero();
    const toe = new T.Vector3(),
      previous = new T.Vector3();
    let z = 0;
    for (let i = 0; i <= 106; i++) {
      const start = i < 4 ? 0 : i < 11 ? 4 : i < 90 ? 11 : i < 103 ? 90 : i < 106 ? 103 : 106;
      v.anim = start === 90 ? 'skid' : start === 11 ? 'sprint' : start === 4 || start === 106 ? 'run' : 'walk';
      v.animTime = (i - start) * FIXED_DT;
      v.vel.z = i < 11 ? Math.min(8.5, i + 1) : i < 90 ? Math.min(12.5, 8.5 + 0.3 * (i - 10)) : 11.5 - (i - 90);
      v.pos.z = z + alpha * v.vel.z * FIXED_DT;
      z += v.vel.z * FIXED_DT;
      v.yaw = [-0.73535781, -1.2985892, -1.72998408, -2.06040165][i - 103] ?? 0;
      rig.pose(v, FIXED_DT);
      previous.copy(toe);
      toe.setFromMatrixPosition(rig.parts.footL.matrixWorld).applyAxisAngle(T.Object3D.DEFAULT_UP, v.yaw).add(v.pos);
      if (i >= 97 && i <= 103) expect(Math.hypot(toe.x - previous.x, toe.z - previous.z)).toBeLessThan(0.001);
      if (i >= 103) expect(toe.y).toBeLessThan(0.17);
    }
    rig.dispose();
  });
  it('keeps the rear toe planted through the W + Shift → S motor reversal, then steps into run', () => {
    // Recorded from player/testkit.rig({ x: -15, y: 0, z: 0 }) at 60 Hz.
    // 90 ticks forward + held dodge, then back with dodge released. Store
    // the view trace as speed ramps and clip boundaries, not a mechanics import.
    const rig = new Rig(library, 'player'),
      v = hero();
    v.pos.x = -15;
    const up = new T.Vector3(0, 1, 0);
    const toes: T.Vector3[][] = [];
    const yaw = [
      -0.4376, -0.81424, -1.13842, -1.41745, -1.65761, -1.86432, -2.04223, -2.19536, -2.32717, -2.44061, -2.53825,
      -2.62229, -2.69463, -2.75688, -2.81047, -2.85659,
    ];
    const phases: [CharacterView['anim'], number, number][] = [
      ['walk', 0, 4],
      ['run', 4, 11],
      ['sprint', 11, 90],
      ['skid', 90, 103],
      ['walk', 103, 106],
      ['run', 106, 110],
      ['sprint', 110, 119],
    ];
    for (const [anim, start, end] of phases) {
      for (let i = start; i < end; i++) {
        v.anim = anim;
        v.animTime = (i - start) * FIXED_DT;
        v.vel.z = i < 11 ? Math.min(8.5, i + 1) : i < 90 ? Math.min(12.5, i - 1.5) : Math.max(-12.5, 11.5 - (i - 90));
        v.pos.z += v.vel.z * FIXED_DT;
        v.yaw = yaw[i - 103] ?? 0;
        rig.pose(v, FIXED_DT);
        if (i >= 90)
          toes.push(
            [rig.parts.footL, rig.parts.footR].map((foot) =>
              new T.Vector3().setFromMatrixPosition(foot.matrixWorld).applyAxisAngle(up, v.yaw).add(v.pos),
            ),
          );
      }
    }
    // Skid settles with the left shoe behind the hips. It supports the
    // pivot through two walk frames, even as yaw changes by 47 degrees.
    for (let i = 7; i <= 14; i++) {
      expect(toes[i][0].y).toBeLessThan(0.032);
      expect(toes[i][0].distanceTo(toes[i - 1][0])).toBeLessThan(0.003);
    }
    for (let i = 8; i <= 13; i++) {
      const a = toes[i - 1][1],
        b = toes[i][1];
      expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(0.003);
    }
    expect(toes[13][1].y).toBeGreaterThan(0.05);
    for (const side of [0, 1]) {
      expect(toes[16][side].y).toBeGreaterThan(0.09);
      for (let i = 13; i < toes.length; i++) {
        const a = toes[i - 1][side],
          b = toes[i][side];
        expect(b.y).toBeGreaterThan(0);
        if (a.y < 0.032 && b.y < 0.032) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(0.003);
      }
    }
    expect(toes[24][0].distanceTo(toes[23][0])).toBeLessThan(0.003);
    rig.dispose();
  });
  it.each(['slide', 'sprintAttack', 'jump', 'wallRun', 'swipe'] as const)('carries the sprint arms into %s', (next) => {
    const rig = new Rig(library, 'player');
    const v = hero();
    v.anim = 'sprint';
    v.vel.z = 12.5;
    for (let i = 0; i < 40; i++) {
      v.pos.z += v.vel.z * FIXED_DT;
      v.animTime = i * FIXED_DT;
      rig.pose(v, FIXED_DT);
    }
    // Compare in rig space to remove the slide's whole-body compression.
    const relative = (side: 'L' | 'R') => {
      const p = (o: T.Object3D) => rig.scene.worldToLocal(new T.Vector3().setFromMatrixPosition(o.matrixWorld));
      return p(rig.parts[`hand${side}`]).sub(p(rig.parts[`upper${side}`]));
    };
    const left = relative('L'),
      right = relative('R');
    v.anim = next;
    v.animTime = v.animProgress = 0;
    v.grounded = next === 'slide' || next === 'sprintAttack' || next === 'swipe';
    if (next === 'swipe') v.vel.z = 0;
    if (next === 'slide') v.height = 0.85;
    if (next === 'jump') v.vel.y = 10;
    if (next === 'wallRun') v.wallNormal = { x: -1, y: 0, z: 0 };
    v.pos.z += v.vel.z * FIXED_DT;
    rig.pose(v, FIXED_DT);
    const max = next === 'wallRun' ? 0.18 : 0.1;
    expect(relative('L').distanceTo(left)).toBeLessThan(max);
    expect(relative('R').distanceTo(right)).toBeLessThan(max);
    rig.dispose();
  });
  it.each(['skid', 'throw'] as const)('blends sprint offsets into %s without dropping the hand or hood', (next) => {
    const r = new Rig(library, 'player'),
      v = hero();
    v.anim = 'sprint';
    v.vel.z = 12.5;
    for (let i = 0; i < 27; i++) {
      v.animTime = i * FIXED_DT;
      r.pose(v, FIXED_DT);
    }
    const point = (x: T.Object3D) => new T.Vector3().setFromMatrixPosition(x.matrixWorld);
    const head = point(r.parts.hood),
      hand = point(r.parts.handL);
    v.anim = next;
    v.animProgress = v.animTime = 0;
    if (next === 'skid') v.vel.z = 0;
    r.pose(v, FIXED_DT);
    expect(head.distanceTo(point(r.parts.hood))).toBeLessThan(0.07);
    expect(hand.distanceTo(point(r.parts.handL))).toBeLessThan(next === 'throw' ? 0.06 : 0.17);
    r.dispose();
  });
  it.each(['throw', 'cast'] as const)(
    'keeps both feet on the uninterrupted sprint cycle throughout a moving %s',
    (anim) => {
      const v = hero(),
        run = new Rig(library, 'player'),
        thrower = new Rig(library, 'player');
      v.anim = 'sprint';
      v.vel.z = 12.5;
      for (let i = -10; i <= 42; i++) {
        v.animTime = (i + 10) * FIXED_DT;
        run.pose(v, FIXED_DT);
        const throwing = i >= 0 && i < 27;
        thrower.pose(
          throwing ? { ...v, anim, aim: { x: 0.6, y: 0, z: 0.8 }, animProgress: i / 27, animTime: i * FIXED_DT } : v,
          FIXED_DT,
        );
        for (const joint of ['hips', 'footL', 'footR'] as const)
          expect(thrower.parts[joint].matrixWorld.equals(run.parts[joint].matrixWorld)).toBe(true);
        expect(thrower.yaw).toBe(run.yaw);
        if (anim === 'throw' && i === 6) {
          const dir = new T.Vector3()
            .setFromMatrixPosition(thrower.parts.handR.matrixWorld)
            .sub(new T.Vector3().setFromMatrixPosition(thrower.parts.upperR.matrixWorld))
            .normalize();
          expect(dir.dot({ x: 0.6, y: 0, z: 0.8 })).toBeCloseTo(1);
        }
        // Fire gathers first, then meets the bolt (not a shoulder ray).
        // With no event bus the first non-cast view supplies the release.
        if (anim === 'cast' && i >= 22 && i <= 27) {
          const palm = new T.Vector3(0, 0.085, 0).applyMatrix4(thrower.parts.handR.matrixWorld);
          expect(palm.distanceTo(new T.Vector3(0.24, v.height * 0.6, 0.32))).toBeLessThan(0.002);
        }
        if (i < 0 || i >= (anim === 'throw' ? 27 : 40))
          expect(thrower.parts.handR.matrixWorld.equals(run.parts.handR.matrixWorld)).toBe(true);
      }
      thrower.dispose();
      run.dispose();
    },
  );
  it.each([30, 60, 144])('keeps a moving lateral fold at idle and walking speed at %i Hz', (hz) => {
    const brush = brushTexture(),
      scarf = new Scarf(washes(brush), true, false),
      v = hero(),
      neck = new T.Vector3(0, 1.42, 0);
    for (const speed of [0, 1.26]) {
      v.vel.z = speed;
      let low = Infinity,
        high = -Infinity;
      for (let i = 0; i < 3 * hz; i++) {
        neck.z += speed / hz;
        scarf.update(v, neck, 0, 1 / hz, i / hz);
        if (i < hz) continue;
        const tip = scarf.points.at(-1)!;
        // The opening wind blows to +X, not the old fixed -X shoulder.
        expect(tip.x).toBeGreaterThan(1);
        expect(tip.z).toBeLessThan(neck.z - 1);
        const fold = scarf.points[13].y - (neck.y + tip.y) / 2;
        low = Math.min(low, fold);
        high = Math.max(high, fold);
      }
      expect(high - low).toBeGreaterThan(0.24);
    }
    scarf.dispose();
    brush.dispose();
  });
  it.each(['player', 'ninja'] as const)('follows the world wind and gusts on the %s scarf', (kind) => {
    const brush = brushTexture(), scarf = new Scarf(washes(brush), kind === 'player', false);
    const v: CharacterView = { ...hero(), kind };
    const neck = new T.Vector3(0, 1.42, 0);
    const sample = (t: number, yaw: number) => {
      for (let i = 90; i >= 0; i--) scarf.update(v, neck, yaw, FIXED_DT, t - i * FIXED_DT);
      return scarf.points.at(-1)!.clone().sub(neck);
    };
    for (const [time, yaw] of [[4, 0], [64, -0.5], [124, 0], [480, 0], [960, 2.8]]) {
      const air = windAt(time);
      const tip = sample(time, yaw);
      const agreement = (air.x * tip.x + air.z * tip.z) / (air.speed * Math.hypot(tip.x, tip.z));
      expect(agreement).toBeGreaterThan(0.999);
    }
    const calm = sample(64, 0), gust = sample(6, 0);
    expect(Math.hypot(gust.x, gust.z)).toBeGreaterThan(Math.hypot(calm.x, calm.z) + 0.12);
    // Direct tailwind spills behind the shoulder. A sudden turn to attack
    // must not draw the standing fold across the weapon even for one tick.
    const air = windAt(6), yaw = Math.atan2(air.x, air.z);
    const front = new T.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    expect(sample(6, yaw).dot(front)).toBeLessThan(-0.3);
    if (kind === 'ninja') {
      sample(6, yaw + Math.PI);
      v.telegraph = 'shoot';
      scarf.update(v, neck, yaw, FIXED_DT, 6 + FIXED_DT);
      expect(Math.max(...scarf.points.map((p) => p.dot(front)))).toBeLessThan(0.001);
    }
    scarf.dispose();
    brush.dispose();
  });
  it.each([30, 60, 144])('opens the sprint stroke to the chase camera and away from either wall at %i Hz', (hz) => {
    const brush = brushTexture();
    const v = hero();
    const neck = new T.Vector3(0, 1.42, 0);
    v.vel.z = 12.5;
    for (const side of [0, -1, 1]) {
      const scarf = new Scarf(washes(brush), true, false);
      const rig = new Rig(library, 'player');
      v.anim = side ? 'wallRun' : 'sprint';
      v.grounded = !side;
      v.wallNormal = side ? { x: side, y: 0, z: 0 } : null;
      for (let i = 0; i < 2 * hz; i++) {
        v.animTime = i / hz;
        v.pos.z += v.vel.z / hz;
        rig.pose(v, 1 / hz);
        neck.set(0, 0, -0.24).applyMatrix4(rig.parts.neck.matrixWorld).add(v.pos);
        scarf.update(v, neck, 0, 1 / hz, v.animTime);
        if (i < hz) continue;
        // Measure the solid stroke before the dry, fragment-discarded tip.
        const stroke = scarf.points[22];
        expect((stroke.x - neck.x) * (side || -1)).toBeGreaterThan(side ? 0.5 : 0.65);
        expect(neck.z - scarf.points.at(-1)!.z).toBeGreaterThan(side ? 2.2 : 2.45);
      }
      rig.dispose();
      scarf.dispose();
    }
    brush.dispose();
  });
  it('constrains the entire scarf ribbon while sprinting along either wall', () => {
    const brush = brushTexture(),
      scarf = new Scarf(washes(brush), true, false),
      v = hero();
    v.anim = 'wallRun';
    v.grounded = false;
    v.vel.z = 12.5;
    for (const side of [-1, 1]) {
      v.wallNormal = { x: side, y: 0, z: 0 };
      for (let i = 0; i < 60; i++) {
        v.pos.z += v.vel.z * FIXED_DT;
        scarf.update(v, new T.Vector3(0, 1, v.pos.z), 0, FIXED_DT, i * FIXED_DT);
        const pos = scarf.mesh.geometry.attributes.position;
        for (let k = 0; k < pos.count; k += 2)
          if (side * pos.getX(k) < -BODY_SIZE.player.radius + 0.106 - 1e-6)
            throw Error(`scarf crossed wall on tick ${i}`);
      }
    }
    scarf.dispose();
    brush.dispose();
  });
  it('keeps the swim hood, shoulders and scarf at the surface while feet stay submerged', () => {
    const r = new Rig(library, 'player'),
      brush = brushTexture(),
      scarf = new Scarf(washes(brush), true, false);
    const v = hero();
    v.anim = 'swim';
    v.grounded = false;
    v.pos.y = -0.45;
    v.vel.z = 3.5;
    for (let i = 0; i < 120; i++) {
      v.animTime = i * FIXED_DT;
      v.pos.z += v.vel.z * FIXED_DT;
      r.pose(v, FIXED_DT);
      const height = (name: Joint) => r.parts[name].matrixWorld.elements[13] + v.pos.y;
      expect(height('hood')).toBeGreaterThan(0.1);
      expect(Math.max(height('upperR'), height('upperL'))).toBeGreaterThan(0);
      expect(height('bootL')).toBeLessThan(0);
      const neck = new T.Vector3(0, 0, -0.24).applyMatrix4(r.parts.neck.matrixWorld).add(v.pos);
      scarf.update(v, neck, 0, FIXED_DT, v.animTime);
      const tip = scarf.points.at(-1)!;
      expect(tip.y).toBeGreaterThan(0);
      expect(tip.y).toBeLessThan(0.21);
    }
    scarf.dispose();
    brush.dispose();
    r.dispose();
  });
  it('leans into a water skim without changing sprint feet or carrying lean back onto land', () => {
    const r = new Rig(library, 'player'),
      v = hero();
    v.anim = 'sprint';
    v.vel.z = 12;
    v.animTime = 0.3;
    r.pose(v, 0);
    const dry = r.parts.hood.matrixWorld.clone(),
      foot = r.parts.footR.matrixWorld.clone();
    r.pose({ ...v, anim: 'waterSkim' }, 0);
    expect(r.parts.hood.matrixWorld.elements[14]).toBeGreaterThan(dry.elements[14] + 0.02);
    expect(r.parts.footR.matrixWorld.equals(foot)).toBe(true);
    r.pose(v, 0);
    expect(r.parts.hood.matrixWorld.equals(dry)).toBe(true);
    r.dispose();
  });
  it('scrubs the Shogun phase roar without accumulating or leaking additive bone rotations', () => {
    const r = new Rig(library, 'shogun');
    const v = hero();
    v.kind = 'shogun';
    v.height = BODY_SIZE.shogun.height;
    r.pose(v, 0);
    const rest = r.parts.hood.matrixWorld.clone();
    v.anim = 'alerted';
    v.animProgress = 0.58;
    r.pose(v, 0);
    const roar = r.parts.hood.matrixWorld.clone();
    expect(roar.equals(rest)).toBe(false);
    r.pose(v, 0);
    expect(r.parts.hood.matrixWorld.equals(roar)).toBe(true);
    v.anim = 'idle';
    r.pose(v, 0);
    expect(r.parts.hood.matrixWorld.equals(rest)).toBe(true);
    r.dispose();
  });
  it('keeps a fluttering tail extended, with short-lived toe strikes on both sprint and pursuit gaits', () => {
    for (const kind of ['player', 'ninja'] as const) {
      const v = hero();
      v.kind = kind;
      v.anim = kind === 'player' ? 'sprint' : 'run';
      v.vel.z = kind === 'player' ? 12.5 : 7.5;
      const rig = new Rig(library, kind),
        root = new T.Group(),
        dust = new ToeInk();
      const map = brushTexture(),
        cloth = new Scarf(washes(map), kind === 'player', false);
      const neck = new T.Vector3();
      let bursts = 0,
        min = Infinity,
        max = -Infinity;
      for (let i = 0; i < 120; i++) {
        const t = i * FIXED_DT;
        v.animTime = t;
        v.pos.z += v.vel.z * FIXED_DT;
        root.position.copy(v.pos);
        rig.pose(v, FIXED_DT);
        const visible = dust.mesh.visible;
        dust.update(v, rig, root, t);
        if (!visible && dust.mesh.visible) bursts++;
        neck.setFromMatrixPosition(rig.parts.neck.matrixWorld).add(root.position);
        cloth.update(v, neck, 0, FIXED_DT, t);
        if (i < 30) continue;
        const tip = cloth.points[cloth.points.length - 1];
        expect(neck.z - tip.z).toBeGreaterThan(kind === 'player' ? 2.45 : 1.95);
        min = Math.min(min, tip.y);
        max = Math.max(max, tip.y);
      }
      expect(max - min).toBeGreaterThan(0.08);
      expect(bursts).toBeGreaterThan(4);
      expect(rig.motion!.intensity).toBeCloseTo(kind === 'player' ? 1 : 0.74);
      v.hidden = true;
      dust.update(v, rig, root, 2);
      expect(dust.mesh.visible).toBe(false);
      cloth.dispose();
      map.dispose();
      dust.dispose();
      rig.dispose();
    }
  });
  it('aims the ordinary ninja’s untagged slash exactly like an explicit blade', () => {
    const live = new Rig(library, 'ninja', 'blade'), explicit = new Rig(library, 'ninja', 'blade');
    const v: CharacterView = { ...hero(), kind: 'ninja', anim: 'attack', awareness: 'alert' };
    for (let tick = 0; tick < 8; tick++) {
      v.animTime = tick * FIXED_DT;
      v.animProgress = v.animTime / 0.12;
      live.pose(v, FIXED_DT);
      explicit.pose({ ...v, ninjaClass: 'blade' }, FIXED_DT);
      expect(live.parts.sword.matrixWorld.elements).toEqual(explicit.parts.sword.matrixWorld.elements);
    }
    live.dispose();
    explicit.dispose();
  });
  it('keeps the untagged valley Shogun’s sweep on the outer ribbon line', () => {
    const brush = brushTexture(), traces = new Traces(brush, false), rig = new Rig(library, 'shogun');
    const v: CharacterView = { ...hero(), kind: 'shogun', anim: 'sweep', height: 2.9 };
    rig.pose(v, FIXED_DT);
    traces.update(v, rig, new T.Group(), FIXED_DT);
    const line = new T.Vector3(0, 0.122 * 1.85, 1.059 * 1.85).applyMatrix4(rig.parts.sword.matrixWorld);
    const { position } = traces.mesh.geometry.attributes;
    expect(new T.Vector3().fromBufferAttribute(position, position.count - 1).distanceTo(line)).toBeLessThan(1e-5);
    traces.dispose();
    brush.dispose();
    rig.dispose();
  });
  it('does not bridge adjacent swipes with stale brush history', () => {
    const brush = brushTexture(),
      traces = new Traces(brush, false),
      r = new Rig(library, 'player'),
      root = new T.Group();
    const v = hero();
    v.anim = 'swipe';
    let t = 0;
    const sample = (progress: number, combo: number) => {
      v.animProgress = progress;
      v.comboIndex = combo;
      r.pose(v, 1 / 60);
      traces.update(v, r, root, (t += 1 / 60));
      const tangent = traces.mesh.geometry.attributes.tangent;
      return tangent.array.some((x) => Math.abs(x) > 1e-5);
    };
    expect(sample(0.27, 0)).toBe(false);
    expect(sample(0.32, 0)).toBe(true);
    expect(sample(0.38, 1)).toBe(false);
    expect(sample(0.42, 1)).toBe(true);
    expect(sample(0.01, 1)).toBe(false);
    traces.dispose();
    brush.dispose();
    r.dispose();
  });
  it('aligns the climb to the wall and throws along world aim', () => {
    const r = new Rig(library, 'player'),
      v = hero();
    v.anim = 'climb';
    v.wallNormal = { x: 1, y: 0, z: 0 };
    r.pose(v, 0.016);
    expect(Math.sin(r.yaw)).toBeCloseTo(-1);
    v.anim = 'throw';
    v.aim = { x: 0.6, y: 0.8, z: 0 };
    v.animProgress = 0.56;
    r.pose(v, 0.016);
    const hand = new T.Vector3().setFromMatrixPosition(r.parts.handR.matrixWorld);
    const start = new T.Vector3().setFromMatrixPosition(r.parts.upperR.matrixWorld);
    expect(
      hand
        .sub(start)
        .normalize()
        .applyAxisAngle(new T.Vector3(0, 1, 0), r.yaw)
        .dot(v.aim),
    ).toBeCloseTo(1);
  });
  it('lowers neck and crown while keeping feet planted for low actions', () => {
    const r = new Rig(library, 'player'),
      v = hero();
    v.height = CROUCH_HEIGHT;
    const { position, swatch } = model('player').attributes;
    const point = new T.Vector3();
    for (const a of ['crouch', 'slide', 'sneak', 'throw', 'hurt', 'idle'] as const) {
      v.anim = a;
      r.pose(v, 0.016);
      let top = -Infinity,
        crown = -Infinity,
        bottom = Infinity,
        lowest = 0;
      for (let i = 0; i < position.count; i++) {
        const joint = swatch.getX(i);
        const y = point.fromBufferAttribute(position, i).applyMatrix4(r.matrices[joint]).y;
        if (joints[joint] === 'hood' && swatch.getY(i) === 0) crown = Math.max(crown, y);
        else top = Math.max(top, y);
        if (y < bottom) {
          lowest = joint;
          bottom = y;
        }
      }
      expect.soft(top, a).toBeLessThanOrEqual(v.height);
      // Only the loose cloth of the deeper hood (#841) rises above the crouch box, reaching 1.071 m.
      expect.soft(crown, `${a} hood cloth`).toBeLessThanOrEqual(1.08);
      expect.soft(bottom, `${a} joint ${lowest}`).toBeGreaterThanOrEqual(-0.015);
      const sole = Math.min(...library.sole.map((j) => r.body.getVertexPosition(j, point).y));
      expect.soft(Math.abs(sole), a).toBeLessThan(0.045);
    }
  });
  it.each([
    [0, 1, 'handR', 'footL'],
    [0, -1, 'handL', 'footR'],
    [1, 0, 'handL', 'footR'],
    [-1, 0, 'handR', 'footL'],
  ] as const)('anchors opposite contacts while travelling (%s, %s) and stops at idle', (x, y, hand, foot) => {
    const r = new Rig(library, 'player'),
      v = hero();
    v.anim = 'climb';
    v.grounded = false;
    v.wallNormal = { x: 0, y: 0, z: -1 };
    v.vel = { x, y, z: 0 };
    v.climbDir = { x: -x, y };
    const at = (key: typeof hand | typeof foot) =>
      new T.Vector3().setFromMatrixPosition(r.parts[key].matrixWorld).add(v.pos);
    r.pose(v, 0);
    const wrist = at(hand),
      toe = at(foot);
    for (let i = 1; i <= 12; i++) {
      const d = ((y ? 0.53 : 0.36) * i) / 12;
      v.pos.x = x * d;
      v.pos.y = y * d;
      v.animTime += 0.38;
      r.pose(v, 1 / 60);
      expect(at(hand).distanceTo(wrist)).toBeLessThan(0.025);
      expect(at(foot).distanceTo(toe)).toBeLessThan(0.025);
    }
    // Stick still held against a blocked face: zero velocity must win.
    v.vel.x = v.vel.y = 0;
    for (let i = 0; i < 10; i++) r.pose(v, 1 / 60);
    const idle = at(hand);
    v.animTime += 17;
    r.pose(v, 1 / 60);
    expect(at(hand).distanceTo(idle)).toBeLessThan(1e-6);
    r.dispose();
  });
  it('keeps distance phase through repeated poses and extends off the face during a leap', () => {
    const v = hero(),
      r = new Rig(library, 'player');
    v.anim = 'climb';
    v.vel.y = 4.2;
    v.grounded = false;
    r.pose(v, 0);
    v.pos.y = 0.22;
    r.pose(v, 1 / 60);
    const ref = r.parts.handL.matrixWorld.clone();
    v.animTime = 33;
    r.pose(v, 1 / 60);
    expect(r.parts.handL.matrixWorld.elements).toEqual(ref.elements);
    v.vel.y = 10;
    v.pos.y += 0.15;
    r.pose(v, 1 / 60);
    const low = r.parts.hips.matrixWorld.elements[13];
    v.vel.y = 7;
    v.pos.y += 0.56;
    r.pose(v, 1 / 60);
    expect(r.parts.hips.matrixWorld.elements[13] - low).toBeGreaterThan(0.18);
    expect(r.parts.hips.matrixWorld.elements[14]).toBeLessThan(0);
    r.dispose();
  });
  it.each([-1, 1])('keeps a hand on the lip while shimmying sideways (%i)', (sign) => {
    const r = new Rig(library, 'player'),
      v = hero();
    v.anim = 'shimmy';
    v.grounded = false;
    v.wallNormal = { x: 0, y: 0, z: -1 };
    v.vel.x = 1.8 * sign;
    v.climbDir = { x: sign, y: 0 };
    const planted = sign > 0 ? r.parts.handL : r.parts.handR,
      free = sign > 0 ? r.parts.handR : r.parts.handL;
    for (let i = 0; i < 12; i++) {
      v.pos.x = i * v.vel.x * FIXED_DT;
      r.pose(v, FIXED_DT);
      const p = planted.matrixWorld.elements;
      expect(Math.abs(p[13] - 1.735)).toBeLessThan(0.016);
      expect(Math.abs(p[12] + v.pos.x - 0.435 * sign)).toBeLessThan(0.012);
      if (i === 6) expect(free.matrixWorld.elements[14]).toBeLessThan(p[14] - 0.05);
    }
    r.dispose();
  });
  it('holds the ledge with both hands as the torso comes up', () => {
    const r = new Rig(library, 'player'),
      v = hero();
    v.anim = 'ledgeHang';
    v.grounded = false;
    v.wallNormal = { x: 0, y: 0, z: -1 };
    r.pose(v, 0);
    const low = r.parts.hood.matrixWorld.elements[13];
    v.anim = 'mantle';
    for (let i = 0; i <= 7; i++) {
      const p = (v.animProgress = i / 20);
      v.pos.y = p * p * (3 - 2 * p) * 2.64;
      r.pose(v, 1 / 60);
      for (const hand of [r.parts.handL, r.parts.handR])
        expect(Math.abs(hand.matrixWorld.elements[13] + v.pos.y - 1.735)).toBeLessThan(0.025);
    }
    expect(r.parts.hood.matrixWorld.elements[13] + v.pos.y - low).toBeGreaterThan(0.45);
    r.dispose();
  });
  it('reserves bow clips for a shoot telegraph, draw and release; throws with the bow in the off hand', () => {
    const r = new Rig(library, 'ninja');
    const v: CharacterView = {
      ...hero(),
      kind: 'ninja',
      ninjaClass: 'archer',
      anim: 'windup',
      animProgress: 0.9,
      aim: { x: 0, y: 0, z: 1 },
    };
    const active = (name: string) => r.mixer.existingAction(library.clips.get(name)!)?.isScheduled();
    v.telegraph = 'shoot' as CharacterView['telegraph'];
    r.pose(v, 0);
    expect(active('Bow_Aim_Neutral')).toBe(true);
    expect(r.parts.arrow.matrixWorld.determinant()).toBeGreaterThan(0.8);
    expect(Math.abs(r.parts.bow.matrixWorld.elements[4])).toBeGreaterThan(0.2);
    v.anim = 'bowRelease';
    r.pose(v, FIXED_DT);
    expect(active('Bow_Shoot')).toBe(true);
    v.anim = 'recover';
    r.pose(v, FIXED_DT);
    expect(active('Idle_Loop')).toBe(true);
    v.anim = 'windup';
    v.telegraph = 'throw';
    r.pose(v, FIXED_DT);
    expect(active('OverhandThrow')).toBe(true);
    v.anim = 'throw';
    v.animProgress = 0;
    r.pose(v, FIXED_DT);
    expect(active('OverhandThrow')).toBe(true);
    expect(active('Bow_Shoot')).toBe(false);
    expect(r.parts.arrow.matrixWorld.determinant()).toBe(0);
    const grip = new T.Vector3(0, 0.069, 0).applyMatrix4(r.parts.handL.matrixWorld);
    expect(grip.distanceTo(new T.Vector3().setFromMatrixPosition(r.parts.bow.matrixWorld))).toBeLessThan(1e-5);
    expect(new T.Vector3().setFromMatrixPosition(r.parts.topString.matrixWorld).distanceTo(grip)).toBeLessThan(0.21);
    r.dispose();
  });
  it('holds the archery draw at aim pitch and releases the arrow with the string', () => {
    const r = new Rig(library, 'ninja'),
      v = hero();
    v.kind = 'ninja';
    v.ninjaClass = 'archer';
    v.anim = 'bowDraw';
    const heights = [];
    for (const y of [-0.55, 0, 0.55]) {
      v.aim = { x: 0, y, z: Math.sqrt(1 - y * y) };
      v.animProgress = 0.71;
      r.pose(v, 0);
      const drawn = r.parts.handL.matrixWorld.clone();
      heights.push(drawn.elements[13]);
      v.animProgress = 1;
      r.pose(v, 0);
      expect(r.parts.handL.matrixWorld.elements).toEqual(drawn.elements);
      expect(r.parts.arrow.matrixWorld.determinant()).toBeGreaterThan(0.8);
      expect(r.parts.topString.matrixWorld.elements[14]).toBeLessThan(r.parts.bow.matrixWorld.elements[14] - 0.48);
      expect(r.drawn).toBe(false);
    }
    expect(heights[2] - heights[1]).toBeGreaterThan(0.25);
    expect(heights[1] - heights[0]).toBeGreaterThan(0.25);
    v.anim = 'bowRelease';
    v.animProgress = 0.4;
    r.pose(v, 1 / 60);
    expect(r.parts.arrow.matrixWorld.determinant()).toBe(0);
    for (const a of ['recover', 'windup', 'throw', 'recover', 'idle'] as const) {
      v.anim = a;
      v.comboIndex = 1;
      r.pose(v, 1 / 60);
    }
    r.dispose();
  });
  it('respawns a same-ID knight with a fresh skirt, stride and interrupted step', async () => {
    const renderer = new InkCharacterRenderer(), events = new EventBus<GameEvents>();
    renderer.init(new T.Scene());
    renderer.attach(events);
    await renderer.ready;
    const post: CharacterView = { ...hero(), id: 41, kind: 'ninja', ninjaClass: 'heavy', height: 2.05, guard: 'deflect' };
    const walking: CharacterView = { ...post, anim: 'walk', vel: { x: 0, y: 0, z: 3.6 }, pos: { ...post.pos } };
    try {
      for (let i = 0; i < 72; i++) {
        walking.animTime = i * FIXED_DT;
        walking.pos.z += walking.vel.z * FIXED_DT;
        renderer.sync([walking], FIXED_DT, walking.animTime);
      }
      renderer.sync([{ ...walking, anim: 'stagger', animTime: 0, vel: post.vel }], FIXED_DT, 1.2);
      const old = renderer['actors'].get(post.id)!.rig;
      events.emit('playerRespawn', { pos: post.pos });
      renderer.sync([post, { ...post, id: 42 }], FIXED_DT, 1.22);
      const replacement = renderer['actors'].get(post.id)!.rig;
      const fresh = renderer['actors'].get(42)!.rig;
      expect(replacement === old).toBe(false);
      for (const joint of ['hips', 'footL', 'footR', 'bow', 'arrow', 'topString', 'bottomString', 'sash'] as const)
        expect(replacement.parts[joint].matrixWorld.equals(fresh.parts[joint].matrixWorld), joint).toBe(true);
      expect(replacement.heavy!.stomp).toBe(fresh.heavy!.stomp);
    } finally {
      renderer.dispose();
    }
  });
  it('caches a front-only cuirass separately from the legacy heavy on reused IDs', async () => {
    const renderer = new InkCharacterRenderer(),
      scene = new T.Scene();
    renderer.init(scene);
    await renderer.ready;
    const v: CharacterView = { ...hero(), kind: 'ninja', ninjaClass: 'heavy', height: 2.05 };
    function shape(guard: CharacterView['guard']) {
      v.guard = guard;
      renderer.sync([v], FIXED_DT, 1);
      return (scene.getObjectByName('ninja')!.children[0] as T.Mesh).geometry;
    }
    const legacy = shape(undefined),
      bib = shape('deflect');
    expect(bib).not.toBe(legacy);
    for (const level of ['heavy', 'light', 'open', 'deflect'] as const) expect(shape(level)).toBe(bib);
    expect(shape(undefined)).toBe(legacy);
    const { position, swatch } = bib.attributes;
    let rims = 0,
      cloth = 0;
    for (let i = 0; i < position.count; ++i) {
      if (joints[swatch.getX(i)] !== 'chest' || Math.abs(position.getX(i)) > 0.14) continue;
      const dye = swatch.getY(i);
      if (position.getZ(i) > 0.18 && (dye === 2 || dye === 5)) ++rims;
      if (position.getZ(i) < -0.16) {
        expect([0, 3, 8]).toContain(dye);
        ++cloth;
      }
    }
    expect(rims).toBeGreaterThan(10);
    expect(cloth).toBeGreaterThan(10);
    renderer.dispose();
  });
  it('shoulders the nodachi unless a live player is near and in the guarded cone', async () => {
    const renderer = new InkCharacterRenderer();
    renderer.init(new T.Scene());
    await renderer.ready;
    const v: CharacterView = {
      ...hero(), id: 2, kind: 'ninja', ninjaClass: 'heavy', height: 2.05, guard: 'deflect', guardArcDeg: 55, yaw: 2.9,
    };
    const player = hero();
    let time = 0;
    function stance(deg: number, distance: number) {
      const yaw = v.yaw + deg * Math.PI / 180;
      player.pos.x = distance * Math.sin(yaw);
      player.pos.z = distance * Math.cos(yaw);
      for (let i = 0; i < 20; i++) renderer.sync([v, player], FIXED_DT, time += FIXED_DT);
      const blade = renderer['actors'].get(2)!.rig.parts.sword.matrixWorld;
      return new T.Vector3(0, -0.122, 1.059).applyMatrix4(blade);
    }
    expect(stance(0, 7).z).toBeLessThan(0);
    expect(stance(-56, 2).z).toBeLessThan(0);
    expect(stance(-54, 2).x).toBeGreaterThan(0.4);
    const across = stance(54, 2);
    expect(across.x).toBeGreaterThan(0.8);
    expect(across.z).toBeLessThan(0.95);
    expect(stance(56, 2).z).toBeLessThan(0);
    v.guardArcDeg = 25;
    expect(stance(30, 2).z).toBeLessThan(0);
    player.hp = 0;
    expect(stance(0, 2).z).toBeLessThan(0);
    v.guard = 'heavy';
    v.animProgress = 0.4;
    v.anim = 'sweep';
    stance(0, 2);
    const trail = renderer['actors'].get(2)!['traces']!.mesh;
    expect(trail.visible).toBe(true);
    v.anim = 'slam';
    stance(0, 2);
    expect(trail.visible).toBe(false); // No vertical ink hook on the cleave.
    renderer.dispose();
  });
  it.each([30, 60, 144])('plants one heavy boot through walks and crossing pivots at %i Hz', (hz) => {
    const r = new Rig(library, 'ninja', 'heavy');
    const v: CharacterView = { ...hero(), kind: 'ninja', ninjaClass: 'heavy', height: 2.05, guard: 'deflect', anim: 'walk' };
    const toes = [r.parts.footL, r.parts.footR];
    const last = toes.map(() => new T.Vector3());
    const lift = [0, 0];
    let crossing = false;
    for (let i = 0; i < 2 * hz; ++i) {
      v.animTime = i / hz;
      v.pos.z = Math.min(1, v.animTime) * 3.2;
      v.yaw = Math.max(0, v.animTime - 1) * 4.5;
      r.pose(v, 1 / hz);
      let support = Infinity;
      for (const [j, toe] of toes.entries()) {
        const p = new T.Vector3().setFromMatrixPosition(toe.matrixWorld);
        if (i > hz && p.y > 0.1 && (j ? -p.x : p.x) < 0.05) crossing = true;
        if (i > hz) lift[j] = Math.max(lift[j], p.y);
        p.applyAxisAngle(T.Object3D.DEFAULT_UP, r.yaw).add(v.pos);
        if (i && p.y < 0.025) support = Math.min(support, p.distanceTo(last[j]));
        if (i) expect(p.distanceTo(last[j]) * hz).toBeLessThan(13);
        last[j].copy(p);
      }
      if (i) expect(support).toBeLessThan(0.001);
    }
    expect(Math.min(...lift)).toBeGreaterThan(0.14);
    expect(crossing).toBe(true);
    r.dispose();
  });
  it.each(['start', 'brake', 'turn', 'slam', 'sweep', 'thrust', 'slash', 'stagger', 'dead'] as const)(
    'keeps knight hips and boot heights continuous into %s', (event) => {
      const r = new Rig(library, 'ninja', 'heavy');
      const v: CharacterView = { ...hero(), kind: 'ninja', ninjaClass: 'heavy', guard: 'deflect', height: 2.05 };
      const at = (p: T.Object3D) => new T.Vector3().setFromMatrixPosition(p.matrixWorld).applyAxisAngle(T.Object3D.DEFAULT_UP, r.yaw);
      const enter = event === 'start' ? 5 : event === 'stagger' || event === 'dead' ? 95 : 75;
      let hip = new T.Vector3(), feet: T.Vector3[] = [], jump = 0, lift = 0;
      for (let i = 0; i < enter + (event === 'start' ? 43 : event === 'turn' ? 36 : 24); i++) {
        const k = i - enter, t = k * FIXED_DT;
        v.anim = i < 5 ? 'idle' : 'walk';
        v.animTime = i * FIXED_DT;
        let speed = i < 5 ? 0 : 3.6;
        if (k >= 0) {
          if (event === 'start') speed *= Math.min(1, (k + 1) / 16);
          else if (event === 'turn') v.yaw = Math.min(Math.PI, 6 * t);
          else if (event === 'brake') { speed = 0; v.anim = 'idle'; }
          else if (event === 'stagger' || event === 'dead') {
            v.anim = event; v.animProgress = k / 28; v.animTime = t;
            v.guard = 'heavy'; speed = -Math.max(0, 3 - k / 4);
            if (event === 'dead') v.hp = 0;
          } else {
            v.anim = 'windup'; v.telegraph = event; v.guard = 'heavy'; v.animTime = t;
            v.animProgress = t / (event === 'slam' ? 0.8 : event === 'sweep' ? 0.7 : 0.6);
            speed = !k || event === 'thrust' ? 0 : event === 'slash' ? 1 / 0.6 : 1 / 0.65;
          }
        }
        v.pos.z += (v.vel.z = speed) * FIXED_DT;
        r.pose(v, FIXED_DT);
        const next = at(r.parts.hips), pair = [at(r.parts.footL), at(r.parts.footR)];
        if (k >= 0) {
          jump = Math.max(jump, next.distanceTo(hip));
          lift = Math.max(lift, ...pair.map((p, j) => Math.abs(p.y - feet[j].y)));
        }
        hip = next; feet = pair;
      }
      expect(jump).toBeLessThanOrEqual(0.04);
      expect(lift).toBeLessThanOrEqual(0.06);
      r.dispose();
    },
  );
  it('lands an interrupted knight stride from every phase of a double step', () => {
    const up = T.Object3D.DEFAULT_UP;
    const previous = [new T.Vector3(), new T.Vector3(), new T.Vector3()];
    const now = new T.Vector3();
    let hip = 0, boot = 0;
    for (const cue of ['idle', 'stagger', 'slam', 'sweep', 'thrust', 'slash'] as const) {
      // Both foot leads, including the lifted hold and the final drop.
      for (let start = 66; start < 116; start++) {
        const r = new Rig(library, 'ninja', 'heavy');
        const v: CharacterView = { ...hero(), kind: 'ninja', ninjaClass: 'heavy', height: 2.05, guard: 'deflect' };
        const parts = [r.parts.hips, r.parts.footL, r.parts.footR];
        for (let i = 0; i < start + 17; i++) {
          const k = i - start;
          v.anim = i < 5 ? 'idle' : 'walk';
          v.animTime = i / 60;
          v.vel.z = i < 5 ? 0 : 3.6;
          if (k >= 0) {
            v.anim = cue === 'idle' || cue === 'stagger' ? cue : 'windup';
            v.animTime = k / 60;
            v.vel.z = 0;
            if (cue !== 'idle') {
              v.guard = 'heavy';
              if (cue === 'stagger') {
                v.animProgress = k / 28;
                v.vel.z = -Math.max(0, 3 - k / 4);
              } else {
                v.telegraph = cue;
                v.animProgress = k / (cue === 'slam' ? 48 : cue === 'sweep' ? 42 : 36);
                if (k && cue !== 'thrust') v.vel.z = 1 / (cue === 'slash' ? .6 : .65);
              }
            }
          }
          v.pos.z += v.vel.z / 60;
          r.pose(v, FIXED_DT);
          for (let j = 0; j < parts.length; j++) {
            now.setFromMatrixPosition(parts[j].matrixWorld).applyAxisAngle(up, r.yaw);
            if (k >= 0) {
              if (!j) hip = Math.max(hip, now.distanceTo(previous[j]));
              else boot = Math.max(boot, Math.abs(now.y - previous[j].y));
            }
            previous[j].copy(now);
          }
        }
        r.dispose();
      }
    }
    expect(hip).toBeLessThanOrEqual(.04);
    expect(boot).toBeLessThanOrEqual(.06);
  }, 30000);
  it.each(['stairs', 'uphill'] as const)('keeps knight footfalls continuous on %s', (terrain) => {
    const r = new Rig(library, 'ninja', 'heavy');
    const v: CharacterView = { ...hero(), kind: 'ninja', ninjaClass: 'heavy', height: 2.05, guard: 'deflect' };
    const floor = (z: number) => terrain === 'stairs' ? 0.2 * Math.floor(z / 0.6) : 0.344 * z;
    const normal = new T.Vector3(0, 1, terrain === 'stairs' ? 0 : -0.344).normalize();
    r.groundSampler = (_, z) => ({ y: floor(z), normal });
    const parts = [r.parts.hips, r.parts.footL, r.parts.footR];
    let last: number[] = [], contacts = 0;
    for (let i = 0; i < 150; i++) {
      v.anim = i < 5 ? 'idle' : 'walk';
      v.animTime = i / 60;
      v.pos.z += (v.vel.z = i < 5 ? 0 : 3.6) / 60;
      v.pos.y = floor(v.pos.z);
      r.pose(v, FIXED_DT);
      // Include the actual root step; local compensation must not count as a jump.
      const y = parts.map(part => part.matrixWorld.elements[13] + v.pos.y);
      if (i) y.forEach((h, j) => expect(Math.abs(h - last[j])).toBeLessThanOrEqual(j ? 0.06 : 0.04));
      last = y;
      if (r.heavy!.stomp) {
        const toe = parts[r.heavy!.stomp < 0 ? 1 : 2].matrixWorld.elements;
        expect(Math.abs(toe[13] + v.pos.y - floor(toe[14] + v.pos.z))).toBeLessThan(0.034);
        contacts++;
      }
    }
    expect(contacts).toBeGreaterThan(4);
    r.dispose();
  });
  it.each([30, 60, 144])('plants heavy toes on a 19° cross-slope at %i Hz', (hz) => {
    const r = new Rig(library, 'ninja', 'heavy');
    const v: CharacterView = { ...hero(), kind: 'ninja', ninjaClass: 'heavy', height: 2.05, anim: 'walk', yaw: 0.55 };
    const normal = new T.Vector3(0, 1, -0.35).normalize();
    let calls = 0;
    r.groundSampler = (_, z) => {
      ++calls;
      return { y: z * 0.35, normal };
    };
    for (let i = 0; i < hz * 2; i++) {
      const z = Math.cos(v.yaw) * i * 3.2 / hz;
      v.pos = { x: Math.sin(v.yaw) * i * 3.2 / hz, y: 0.35 * z, z };
      r.pose(v, 1 / hz);
      let support = Infinity;
      for (const toe of [r.parts.footL, r.parts.footR]) {
        const p = new T.Vector3().setFromMatrixPosition(toe.matrixWorld).applyAxisAngle(T.Object3D.DEFAULT_UP, r.yaw);
        support = Math.min(support, p.add(v.pos).dot(normal));
      }
      expect(support).toBeGreaterThan(-0.002);
      expect(support).toBeLessThan(0.02);
    }
    expect(calls).toBeLessThan(65); // cached across a plant, not two queries per display frame
    r.dispose();
  });
  // A bevel facing into the cut is still backwards if it's on the inside
  // of the curve. Check the rendered belly against the guard-to-tip chord.
  it.each(['heavy', 'blade', 'phantom', 'wanderer', 'hollowRonin'] as const)(
    'bows the %s sword out toward its cutting edge', (variant) => {
      const mesh = model(variant === 'hollowRonin' ? 'shogun' : 'ninja', variant);
      const { position, swatch } = mesh.attributes;
      let back = Infinity, front = -Infinity;
      let firstLow = Infinity, firstHigh = -Infinity, tip = Infinity;
      for (let i = 0; i < position.count; i++) {
        if (swatch.getX(i) !== joints.indexOf('sword')) continue;
        const z = position.getZ(i);
        if (z > 1.05) tip = Math.min(tip, position.getY(i));
        if (Math.abs(z - 0.25) < 0.024) {
          firstLow = Math.min(firstLow, position.getY(i));
          firstHigh = Math.max(firstHigh, position.getY(i));
        }
        if (Math.abs(z - 0.607) > 0.06) continue;
        const y = position.getY(i) + 0.122 * (z - 0.154) / 0.905;
        back = Math.min(y, back);
        front = Math.max(y, front);
      }
      // The first ring stays on the hilt axis, not 3 cm above it.
      expect(Math.abs((firstLow + firstHigh) / 2)).toBeLessThan(0.009);
      expect(tip).toBeCloseTo(-0.122, 2);
      expect((front + back) / 2).toBeGreaterThan(0.025);
      mesh.dispose();
    },
  );
  it.each([
    ['heavy', 'slam', 'slam', 7.2], ['heavy', 'sweep', 'sweep', 8.4], ['heavy', 'thrust', 'attack', 15],
    ['blade', 'slash', 'attack', 15], ['phantom', 'leap', 'attack', 15],
    ['wanderer', 'slash', 'attack', 15], ['wanderer', 'rush', 'rush', 24],
    ['lieutenant', 'slash', 'attack', 7.2], ['lieutenant', 'sweep', 'attack', 9],
    ['wisp', 'rush', 'attack', 16], ['hollowRonin', 'thrust', 'attack', 15],
  ] as const)('%s leads with the cutting edge at peak speed after %s', (variant, tell, cut, ticks) => {
    const v: CharacterView = variant === 'hollowRonin'
      ? { ...hero(), kind: 'shogun', boss: variant, height: 2 }
      : { ...hero(), kind: 'ninja', ninjaClass: variant === 'blade' ? undefined : variant, height: variant === 'heavy' ? 2.05 : 1.7 };
    const rig = new Rig(library, v.kind, variant);
    const point = variant === 'lieutenant' ? new T.Vector3(0, 0.29, 1.101)
      : variant === 'wisp' ? new T.Vector3(0, -0.059, 1.064) : new T.Vector3(0, -0.122, 1.059);
    let speed = 0, alignment = 0;
    const prior = new T.Vector3();
    for (let i = -48; i < ticks; i++) {
      const charging = tell === 'thrust' && i >= -12;
      v.anim = i >= 0 ? cut : charging ? 'thrust' : 'windup';
      v.telegraph = v.anim === 'windup' ? tell : undefined;
      v.comboIndex = variant === 'lieutenant' && tell === 'sweep' ? 1 : 0;
      v.attackPhase = i < 0 ? 'startup' : 'active';
      v.animTime = (i >= 0 ? i : charging ? i + 12 : i + 48) / 60;
      v.animProgress = v.animTime * 60 / (i >= 0 ? ticks : charging ? 12 : 48);
      rig.pose(v, FIXED_DT);
      const blade = rig.parts.sword.matrixWorld;
      const tip = point.clone().applyMatrix4(blade);
      const velocity = tip.clone().sub(prior);
      // Compare successive frames of the cut, not the release from its tell.
      if (i > 0 && velocity.length() > speed) {
        speed = velocity.length();
        alignment = new T.Vector3().setFromMatrixColumn(blade, 1).normalize().dot(velocity.normalize());
      }
      prior.copy(tip);
    }
    expect(speed).toBeGreaterThan(0.05);
    expect(alignment).toBeGreaterThan(0.8);
    rig.dispose();
  });
  it.each(['sweep', 'slam'] as const)('leads with the edge through a fixed 60 Hz %s rendered at 144 Hz', (anim) => {
    const r = new Rig(library, 'ninja', 'heavy');
    const v: CharacterView = { ...hero(), kind: 'ninja', ninjaClass: 'heavy', height: 2.05 };
    const tell = anim === 'sweep' ? 42 : 48, live = anim === 'sweep' ? 0.14 : 0.12;
    const prior = new T.Vector3();
    for (let i = 0; ; i++) {
      // Only the root gets interpolated by the game; two or three
      // consecutive display frames share exactly the same action clock.
      const tick = Math.floor(i * 60 / 144);
      if (tick >= tell + 60 * live) break;
      const loading = tick < tell;
      v.anim = loading ? 'windup' : anim;
      v.telegraph = loading ? anim : undefined;
      v.animTime = loading ? tick / 60 : (tick - tell) / 60;
      v.animProgress = loading ? tick / tell : v.animTime / live;
      r.pose(v, 1 / 144);
      const sword = r.parts.sword.matrixWorld;
      const tip = new T.Vector3(0, -0.122, 1.059).applyMatrix4(sword);
      if (!loading) {
        const velocity = tip.clone().sub(prior);
        const edge = new T.Vector3(0, 1, 0).transformDirection(sword);
        expect(velocity.length()).toBeLessThan(v.animProgress === 0 ? 0.31 : 0.39);
        if (v.animProgress < 0.5) {
          expect(velocity.length()).toBeGreaterThan(0.05);
          expect(edge.dot(velocity.normalize())).toBeGreaterThan(0.96);
        }
        r.pose(v, 0); // paused game keeps the exact last displayed pose
        expect(new T.Vector3(0, -0.122, 1.059).applyMatrix4(sword).distanceTo(tip)).toBeLessThan(1e-5);
      }
      prior.copy(tip);
    }
    r.dispose();
  });
  it.each([30, 60, 144])('drives both fists through the heavy contact volumes at %i Hz', (hz) => {
    for (const [anim, kind, tell, active, recovery, step] of [
      ['sweep', 'sweep', 0.7, 0.14, 1, 0.65],
      ['slam', 'slam', 0.8, 0.12, 1.3, 0.8],
      ['thrust', 'thrust', 0.6, 0.2, 1.1, 0],
      ['shove', 'slash', 0.6, 0.1, 0.6, 1],
    ] as const) {
      const r = new Rig(library, 'ninja', 'heavy');
      const v: CharacterView = { ...hero(), kind: 'ninja', ninjaClass: 'heavy', height: 2.05, guard: 'deflect' };
      const { sword, handR, handL } = r.parts;
      const point = (z: number, y = 0) => new T.Vector3(0, y, z).applyMatrix4(sword.matrixWorld);
      const joints = [handR, handL, handR.parent!, handL.parent!];
      const ankles = [r.parts.footR.parent!, r.parts.footL.parent!];
      const lastFoot = ankles.map(() => new T.Vector3());
      const last = joints.map(() => new T.Vector3());
      const rotation = joints.map(() => new T.Quaternion());
      let prior: CharacterView['anim'] | undefined;
      let maxReach = 0, minAngle = 90, maxAngle = -90;
      function frame(a: CharacterView['anim'], p: number, z: number) {
        v.anim = a;
        v.pos.z = z;
        v.animProgress = p;
        v.animTime += 1 / hz;
        v.guard = a === 'idle' ? 'deflect' : a === 'recover' ? 'light' : 'heavy';
        v.telegraph = a === 'windup' ? kind : undefined;
        r.pose(v, 1 / hz);
        for (const [i, joint] of joints.entries()) {
          const q = joint.getWorldQuaternion(new T.Quaternion());
          const at = new T.Vector3().setFromMatrixPosition(joint.matrixWorld);
          if (i < 2) {
            const palm = new T.Vector3(0, 0.074, 0).applyMatrix4(joint.matrixWorld);
            expect(palm.distanceTo(point(i ? -0.098 : 0.045))).toBeLessThan(0.002);
          }
          if (prior && prior !== a) {
            // The first live sample is still cutting; a recovery or
            // interruption must instead inherit the displayed hilt.
            expect(at.distanceTo(last[i])).toBeLessThan(a === anim ? 10 / hz : 0.065);
            expect(q.angleTo(rotation[i])).toBeLessThan(i < 2 ? 0.13 : 0.65);
          }
          last[i].copy(at);
          rotation[i].copy(q);
        }
        if (anim === 'thrust') {
          for (const [i, foot] of ankles.entries()) {
            const p = new T.Vector3().setFromMatrixPosition(foot.matrixWorld);
            const hip = new T.Vector3().setFromMatrixPosition(foot.parent!.parent!.matrixWorld);
            expect(p.distanceTo(hip)).toBeLessThan(0.914);
            if (prior) expect(p.distanceTo(lastFoot[i]) * hz).toBeLessThan(9);
            lastFoot[i].copy(p);
          }
        }
        prior = a;
        if (a !== anim) return;
        const tip = point(1.059, -0.122);
        const end = anim === 'shove' ? point(-0.266) : tip;
        maxReach = Math.max(maxReach, Math.hypot(end.x, end.z));
        const deg = Math.atan2(end.x, end.z) * 180 / Math.PI;
        minAngle = Math.min(minAngle, deg);
        maxAngle = Math.max(maxAngle, deg);
        expect(end.y).toBeGreaterThan(0);
        if (anim === 'thrust') {
          // The moving part of the charge is a two-handed chamber, not
          // the old spear-shaped hit volume. Test the actual bevel.
          const edge = new T.Vector3().setFromMatrixColumn(sword.matrixWorld, 1).normalize();
          expect(edge.z).toBeGreaterThan(0.93);
          expect(tip.x).toBeLessThan(-1.8);
          expect(tip.z).toBeLessThan(0.5);
          expect(tip.y).toBeLessThan(2);
          return;
        }
        expect(end.y).toBeLessThan(1.8);
        if (anim === 'shove') expect(tip.z).toBeLessThan(0);
        if (anim === 'slam') expect(Math.abs(end.x)).toBeLessThan(0.1);
      }
      frame('idle', 0, -step);
      for (let i = 0; i < hz * tell; ++i) {
        const p = i / (hz * tell);
        frame('windup', p, -step * (1 - Math.min(1, p / (anim === 'shove' ? 1 : 0.65))));
      }
      const distance = anim === 'thrust' ? 4.1 : 0;
      for (let i = 0; i < hz * active; ++i) frame(anim, i / (hz * active), distance * i / (hz * active));
      for (let i = 0; i < hz * recovery; ++i) frame('recover', i / (hz * recovery), distance);
      frame('idle', 0, distance);
      const reach = { sweep: 2.55, slam: 2.6, thrust: 2.15, shove: 1.37 }[anim];
      expect(maxReach).toBeLessThanOrEqual(reach);
      expect(maxReach).toBeGreaterThan(reach - 0.09);
      const arc = anim === 'sweep' ? 85 : anim === 'shove' ? 30 : anim === 'thrust' ? 95 : 5;
      expect(Math.max(Math.abs(minAngle), Math.abs(maxAngle))).toBeLessThan(arc);
      if (anim === 'sweep') expect(maxAngle - minAngle).toBeGreaterThan(150);
      r.dispose();
    }
  });
  it.each([30, 60, 144])('keeps a two-hand guard, then leads with the pommel at %i Hz', (hz) => {
    const rig = new Rig(library, 'ninja', 'heavy');
    const v: CharacterView = {
      ...hero(),
      kind: 'ninja',
      ninjaClass: 'heavy',
      height: 2.05,
      guard: 'deflect',
      guardArcDeg: 55,
    };
    const { sword, handL, handR, offhand } = rig.parts;
    const point = (z: number, y = 0) => new T.Vector3(0, y, z).applyMatrix4(sword.matrixWorld);
    const pose = (a: CharacterView['anim'], p: number) => {
      v.anim = a;
      v.animProgress = p;
      v.animTime += 1 / hz;
      rig.pose(v, 1 / hz);
      expect(new T.Vector3(0, 0.074, 0).applyMatrix4(handR.matrixWorld).distanceTo(point(0.045))).toBeLessThan(0.008);
      const left = new T.Vector3(0, 0.074, 0).applyMatrix4(handL.matrixWorld);
      expect(left.distanceTo(new T.Vector3().setFromMatrixPosition(offhand.matrixWorld))).toBeLessThan(0.001);
      if (!v.guardBroken) expect(left.distanceTo(point(-0.098))).toBeLessThan(0.008);
      return point(1.059, -0.122);
    };
    for (let i = 0; i < hz; i++) {
      v.yaw = (2 * i) / hz;
      v.vel.x = 1.8;
      const tip = pose('walk', 0);
      expect(tip.z).toBeLessThan(0.5); // nobody in front: steel trails over the shoulder
      expect(tip.y).toBeGreaterThan(1.75);
    }
    v.vel.x = 0;
    v.guard = 'heavy';
    v.telegraph = 'slash';
    for (let i = 0; i < hz * 0.4; i++) {
      const p = i / (hz * 0.4);
      const tip = pose('windup', p);
      if (p >= 0.52 && p < 0.7) expect(tip.y).toBeGreaterThan(2.25);
    }
    v.telegraph = undefined;
    const strike = pose('shove', 0);
    const butt = point(-0.266);
    expect(butt.y).toBeGreaterThan(1.4);
    expect(butt.z).toBeGreaterThan(1.05);
    expect(strike.z).toBeLessThan(0);
    v.guard = 'light';
    expect(pose('recover', 0).distanceTo(strike)).toBeLessThan(0.02);
    expect(pose('recover', 0.5).y).toBeLessThan(0.55);
    expect(pose('recover', 1).y).toBeGreaterThan(1.75);
    v.guard = 'open';
    const buckle = pose('stagger', 0.35);
    const buckleHips = rig.parts.hips.matrixWorld.elements[13];
    v.guard = 'deflect';
    pose('idle', 0);
    const rear = rig['nodes'].foot_r.matrixWorld.elements;
    const lead = rig['nodes'].foot_l.matrixWorld.elements;
    const startZ = rear[14],
      ground = rear[13],
      plantedZ = lead[14],
      headZ = rig.parts.hood.matrixWorld.elements[14];
    v.guard = 'open';
    v.guardBroken = true;
    pose('stagger', 0.085);
    expect(rear[13] - ground).toBeGreaterThan(0.13);
    const broken = pose('stagger', 0.35);
    expect(headZ - rig.parts.hood.matrixWorld.elements[14]).toBeGreaterThan(0.55);
    expect(startZ - rear[14]).toBeGreaterThan(0.35);
    expect(rear[13]).toBeCloseTo(ground, 3);
    expect(lead[14]).toBeCloseTo(plantedZ, 3);
    expect(broken.z).toBeLessThan(buckle.z - 1);
    expect(broken.y).toBeLessThan(0.25);
    expect(rig.parts.hips.matrixWorld.elements[13]).toBeGreaterThan(buckleHips + 0.12);
    expect(new T.Vector3().setFromMatrixPosition(offhand.matrixWorld).distanceTo(point(-0.098))).toBeGreaterThan(0.9);
    rig.dispose();
  });
  it.each([30, 60, 144])('carries interrupted cleave and thrust into the next pose at %i Hz', (hz) => {
    for (const sweep of [true, false]) {
      const rig = new Rig(library, 'ninja', 'heavy');
      const v: CharacterView = { ...hero(), kind: 'ninja', ninjaClass: 'heavy', height: 2.05, guard: 'heavy' };
      const { sword, handL } = rig.parts;
      const point = (z: number, y = 0) => new T.Vector3(0, y, z).applyMatrix4(sword.matrixWorld);
      function frame(anim: CharacterView['anim'], progress: number) {
        v.anim = anim;
        v.animProgress = progress;
        v.animTime += 1 / hz;
        rig.pose(v, 1 / hz);
        expect(new T.Vector3(0, 0.074, 0).applyMatrix4(handL.matrixWorld).distanceTo(point(-0.098))).toBeLessThan(
          0.008,
        );
        return sweep ? point(1.059, -0.122) : point(-0.266);
      }
      let last = frame(sweep ? 'slam' : 'thrust', sweep ? 0.91 : 0.08);
      if (sweep) {
        v.guard = 'light';
        last = frame('recover', 0.42);
      }
      v.guard = sweep ? 'open' : 'light';
      const duration = sweep ? 0.6 : 1.1;
      const start = last;
      let max = 0;
      for (let i = 0; i <= Math.ceil(hz * duration * 0.4); i++) {
        const next = frame(sweep ? 'stagger' : 'recover', i / (hz * duration));
        const distance = next.distanceTo(last);
        if (i === 0) expect(distance).toBeLessThan(0.005);
        max = Math.max(max, distance);
        last = next;
      }
      expect(last.distanceTo(start)).toBeGreaterThan(sweep ? 0.45 : 0.18);
      expect(max * hz).toBeLessThan(sweep ? 6 : 3);
      rig.dispose();
    }
  });
  it.each([30, 60, 144])('rebounds the player blade during the 250 ms recoil at %i Hz', (hz) => {
    const rig = new Rig(library, 'player');
    const v = hero();
    const blade = rig.parts.sword.matrixWorld;
    const tip = () => new T.Vector3(0, -0.122, 1.059).applyMatrix4(blade);
    for (let i = 0; i <= 6; i++) {
      v.anim = 'swipe';
      v.animTime = i / 60;
      v.animProgress = i / 23;
      v.attackPhase = i < 5 ? 'startup' : 'active';
      rig.pose(v, FIXED_DT);
    }
    const contact = tip();
    v.anim = 'recoil';
    v.attackPhase = undefined;
    let rise = 0,
      retreat = 0;
    for (let i = 0; i < hz / 4; i++) {
      v.animTime = i / hz;
      v.animProgress = 4 * v.animTime;
      rig.pose(v, 1 / hz);
      const p = tip();
      if (!i) expect(contact.distanceTo(p)).toBeLessThan(0.02);
      rise = Math.max(rise, p.y - contact.y);
      retreat = Math.max(retreat, contact.z - p.z);
      expect(blade.determinant()).toBeGreaterThan(0.01);
      rig.pose(v, 0);
      expect(tip().distanceTo(p)).toBe(0);
    }
    expect(rise).toBeGreaterThan(0.45);
    expect(retreat).toBeGreaterThan(0.5);
    rig.dispose();
  });
  it.each(['slam', 'sweep', 'thrust', 'slash'] as const)(
    'locks both fists to the heavy %s, holds the tell, then recoils',
    (telegraph) => {
      const r = new Rig(library, 'ninja', 'heavy');
      const v: CharacterView = { ...hero(), kind: 'ninja', ninjaClass: 'heavy', height: 2.05 };
      const sword = r.parts.sword.matrixWorld;
      const tip = () => new T.Vector3(0, -0.122, 1.059).applyMatrix4(sword);
      const checkGrip = () => {
        const root = new T.Vector3(0, 0, 0.154).applyMatrix4(sword);
        expect(root.distanceTo(tip())).toBeCloseTo(1.5, 2);
        for (const [hand, z] of [
          [r.parts.handR, 0.045],
          [r.parts.handL, -0.098],
        ] as const) {
          const palm = new T.Vector3(0, 0.074, 0).applyMatrix4(hand.matrixWorld);
          expect(palm.distanceTo(new T.Vector3(0, 0, z).applyMatrix4(sword))).toBeLessThan(0.008);
        }
        expect(tip().y).toBeGreaterThan(0);
      };
      r.pose(v, 0);
      checkGrip();
      const neutral = tip();
      expect(r.parts.footL.matrixWorld.elements[12] - r.parts.footR.matrixWorld.elements[12]).toBeGreaterThan(0.5);
      v.anim = 'windup';
      v.telegraph = telegraph;
      v.animProgress = 0.53;
      r.pose(v, FIXED_DT);
      const held = tip();
      for (let i = 0; i <= 12; i++) {
        v.animTime += FIXED_DT;
        v.animProgress = 0.53 + (0.17 * i) / 12;
        r.pose(v, FIXED_DT);
        checkGrip();
        expect(held.distanceTo(tip())).toBeLessThan(0.001);
      }
      for (let i = 1; i <= 30; i++) {
        v.animProgress = 0.7 + 0.01 * i;
        r.pose(v, FIXED_DT);
        checkGrip();
      }
      const contact = tip();
      if (telegraph === 'sweep') {
        expect(contact.x).toBeLessThan(-1.6); // sweep the wedge during the active frames
      } else if (telegraph === 'slam') {
        expect(Math.abs(contact.x)).toBeLessThan(0.25);
        expect(contact.z).toBeGreaterThan(2);
        expect(contact.y).toBeLessThan(1.65);
      }
      v.anim = telegraph === 'slash' ? 'shove' : telegraph;
      v.telegraph = undefined;
      for (let i = 0; i <= 20; i++) {
        v.animProgress = i / 20;
        r.pose(v, FIXED_DT);
        checkGrip();
        if (!i) expect(contact.distanceTo(tip())).toBeLessThan(0.001);
        if (telegraph === 'sweep' && i === 10) {
          expect(Math.abs(tip().x)).toBeLessThan(0.25);
          expect(tip().z).toBeGreaterThan(2);
          expect(tip().y).toBeLessThan(1.65);
        }
      }
      const end = tip();
      if (telegraph === 'slam') {
        expect(held.y).toBeGreaterThan(3);
        expect(end.y).toBeLessThan(0.18);
      } else if (telegraph === 'sweep') {
        expect(held.x).toBeLessThan(-1.6);
        expect(held.y).toBeGreaterThan(2.2);
        expect(end.x).toBeGreaterThan(1.6);
        expect(end.y).toBeCloseTo(1.2, 0);
      } else if (telegraph === 'thrust') {
        expect(held.x).toBeLessThan(-1.8);
        expect(end.x).toBeLessThan(-1.8);
        expect(end.z).toBeLessThan(0.5);
      } else expect(held.distanceTo(end)).toBeGreaterThan(0.25);
      v.anim = 'recover';
      v.animProgress = 0;
      r.pose(v, FIXED_DT);
      expect(end.distanceTo(tip())).toBeLessThan(0.001);
      v.animProgress = 1;
      r.pose(v, FIXED_DT);
      expect(neutral.distanceTo(tip())).toBeLessThan(0.001);
      for (const anim of ['walk', 'alerted', 'stagger'] as const) {
        v.anim = anim;
        v.vel.z = anim === 'walk' ? 3.2 : 0;
        for (let i = 0; i <= 45; i++) {
          v.animProgress = i / 45;
          v.animTime = i / 60;
          r.pose(v, FIXED_DT);
          checkGrip();
        }
      }
      v.anim = 'dead';
      r.pose(v, FIXED_DT);
      expect(sword.determinant()).toBe(0);
      r.dispose();
    },
  );
  it('rests with ankles crossed and katana beside the hip, then takes it up as the seat lifts', () => {
    const r = new Rig(library, 'ninja'),
      v: CharacterView = { ...hero(), kind: 'ninja', anim: 'sit' };
    r.pose(v, 0);
    const resting = r.parts.sword.matrixWorld.clone(),
      hood = r.parts.hood.matrixWorld;
    expect(hood.elements[13]).toBeLessThan(0.82);
    expect(r.parts.footL.matrixWorld.elements[12]).toBeLessThan(r.parts.footR.matrixWorld.elements[12]);
    expect(resting.elements[13]).toBeLessThan(0.09);
    v.animTime = 0.72;
    r.pose(v, FIXED_DT);
    expect(resting.elements[12]).toBeCloseTo(r.parts.sword.matrixWorld.elements[12], 5);
    v.anim = 'standUp';
    for (let i = 0; i <= 42; i++) {
      v.animProgress = i / 42;
      r.pose(v, FIXED_DT);
      const blade = r.parts.sword.matrixWorld;
      expect(new T.Vector3(0, -0.122, 1.059).applyMatrix4(blade).y).toBeGreaterThan(0.03);
      if (i >= 12)
        expect(
          new T.Vector3()
            .setFromMatrixPosition(blade)
            .distanceTo(new T.Vector3().setFromMatrixPosition(r.parts.handR.matrixWorld)),
        ).toBeLessThan(0.11);
    }
    expect(hood.elements[13]).toBeGreaterThan(1.4);
    expect(r.parts.sword.matrixWorld.elements[13]).toBeGreaterThan(0.67);
    r.dispose();
  });
  it.each([false, true])(
    'follows the closest hearth in world space (named: %s) and goes dark out of range',
    async (named) => {
      const renderer = new InkCharacterRenderer();
      const scene = new T.Scene();
      const group = new T.Group();
      group.position.x = 1;
      const lamp = new T.PointLight(0xff8034, 8, 5);
      lamp.position.set(1, 0.7, 0);
      const other = new T.PointLight(0xffffff, 8, 5);
      other.position.x = named ? 0 : 3;
      if (named) lamp.name = 'hearth-light';
      group.add(other, lamp);
      scene.add(group);
      renderer.init(scene);
      await renderer.ready;
      const v: CharacterView = {
        ...hero(),
        kind: 'ninja',
        ninjaClass: 'bandit',
        anim: 'sit',
        pos: { x: 0, y: 0, z: 0 },
      };
      renderer.sync([v], FIXED_DT, 1);
      const coat = scene.getObjectByName('ninja')!.children[0] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
      const light: T.Vector4 = coat.material.uniforms.hearth.value;
      expect(light.x).toBe(2);
      expect(light.w).toBeCloseTo(0.84);
      lamp.intensity = 4;
      renderer.sync([v], FIXED_DT, 2);
      expect(light.w).toBeCloseTo(0.42);
      // The nearest usable fallback must survive init, even if it was visited
      // before the named lamp. No new traversal when the hearth goes dark.
      other.position.set(1.5, 0.7, 0);
      lamp.intensity = 0;
      renderer.sync([v], FIXED_DT, 3);
      expect(light.x).toBe(2.5);
      expect(light.w).toBeCloseTo(0.75);
      lamp.intensity = 8;
      lamp.position.z = 10;
      renderer.sync([v], FIXED_DT, 4);
      expect(light.w).toBeCloseTo(0.75);
      lamp.position.z = 0;
      renderer.sync([v], FIXED_DT, 5);
      expect(light.x).toBe(2);
      expect(light.w).toBeCloseTo(0.84);
      group.position.z = 10;
      renderer.sync([v], FIXED_DT, 6);
      expect(light.w).toBe(0);
      renderer.dispose();
    },
  );
  it('keeps the bandit kit and untinted skin from camp sit through combat on a reused blade ID', async () => {
    const renderer = new InkCharacterRenderer(),
      scene = new T.Scene();
    renderer.init(scene);
    await renderer.ready;
    const v: CharacterView = { ...hero(), kind: 'ninja', ninjaClass: 'blade', anim: 'sit' };
    renderer.sync([v], FIXED_DT, 0);
    const blade = scene.getObjectByName('ninja')!;
    const kit = model('ninja', 'bandit');
    // The King's rope, bronze and fur must fit the original grunt batch.
    expect(kit.index!.count / 3).toBeLessThan(8718);
    const { swatch } = kit.attributes;
    const pigments = new Set<number>();
    for (let i = 0; i < swatch.count; i++) pigments.add(swatch.getY(i));
    expect([...pigments]).toEqual(expect.arrayContaining([11, 20, 21]));
    v.ninjaClass = 'bandit';
    for (const anim of ['sit', 'standUp', 'run', 'swipe'] as const) {
      v.anim = anim;
      renderer.sync([v], FIXED_DT, 1);
      const root = scene.getObjectByName('ninja')!;
      expect(root).not.toBe(blade);
      // Coat and skin with their hulls, plus the trail during a swipe.
      const draws = root.children.filter((o) => o instanceof T.Mesh && o.visible);
      expect(draws).toHaveLength(anim === 'swipe' ? 5 : 4);
      const coat = root.children[0] as T.Mesh;
      expect(coat.geometry.attributes.swatch.array).toEqual(kit.attributes.swatch.array);
      const skin = root.children.find((o) => o instanceof T.SkinnedMesh && !o.material.defines.HULL) as T.SkinnedMesh<
        T.BufferGeometry,
        T.ShaderMaterial
      >;
      expect(skin.material.defines.SKIN_TINT).toBe('0.0');
    }
    kit.dispose();
    renderer.dispose();
  });
  it.each(['idle', 'climb', 'wallRun', 'fall', 'heavyAttack', 'slide', 'dodge'] as const)(
    'inherits the last displayed %s pose on the fatal tick',
    (anim) => {
      const r = new Rig(library, 'player');
      const v = hero();
      v.anim = anim;
      v.yaw = 0.74;
      if (anim === 'dodge' || anim === 'slide') v.height = 0.83;
      v.grounded = anim !== 'fall' && anim !== 'wallRun' && anim !== 'climb';
      v.pos.y = v.grounded ? 0 : 2;
      if (anim === 'wallRun' || anim === 'climb') {
        v.wallNormal = { x: 0, y: 0, z: -1 };
        v.climbDir = { x: 0.6, y: 0.8 };
      }
      let calls = 0;
      const sample = { normal: new T.Vector3(-Math.tan(Math.PI / 9), 1, 0).normalize(), y: 0 };
      r.groundSampler = () => {
        calls++;
        return sample;
      };
      for (let i = 0; i < 16; i++) {
        v.animTime = i / 60;
        v.animProgress = i / 32;
        r.pose(v, FIXED_DT);
      }
      const points = () =>
        [r.parts.hood, r.parts.handR, r.parts.handL, r.parts.footR, r.parts.footL, r.parts.hips].map((o) =>
          new T.Vector3().setFromMatrixPosition(o.matrixWorld).applyAxisAngle(T.Object3D.DEFAULT_UP, r.yaw),
        );
      const prev = points();
      const yaw = r.yaw;
      v.wallNormal = null;
      v.climbDir = null;
      v.anim = 'dead';
      v.animProgress = 0;
      v.animTime = FIXED_DT;
      r.pose(v, FIXED_DT);
      expect(r.yaw).toBeCloseTo(yaw, 6);
      points().forEach((p, i) => expect(p.distanceTo(prev[i]), `joint ${i}`).toBeLessThan(0.0001));
      for (let i = 2; i < 16; i++) {
        v.animTime = i / 60;
        v.pos.z += 0.2;
        r.pose(v, FIXED_DT);
      }
      expect(calls).toBe(1);
      r.dispose();
    },
  );
  it('follows a lethal knockback off a 3 m ledge with the rendered skin, not the old roof', () => {
    const r = new Rig(library, 'player');
    const v = hero();
    const p = new T.Vector3();
    const vertices = [...new Set(r.body.geometry.index!.array)];
    let calls = 0;
    const sample = { y: 3, normal: T.Object3D.DEFAULT_UP };
    r.groundSampler = () => {
      calls++;
      sample.y = calls === 1 ? 3 : 0;
      return sample;
    };
    v.pos.y = 3;
    r.pose(v, FIXED_DT);
    v.anim = 'dead';
    v.vel.x = 5;
    for (let i = 0; i <= 48; i++) {
      v.animTime = i * FIXED_DT;
      v.grounded = i < 10 || i >= 47;
      v.pos.x += v.vel.x * FIXED_DT;
      v.pos.y = i < 10 ? 3 : i >= 47 ? 0 : 3 - 2.995 * ((i - 9) / 37) ** 2;
      r.pose(v, FIXED_DT);
      let low = Infinity;
      for (const j of vertices) low = Math.min(low, v.pos.y + r.body.getVertexPosition(j, p).y);
      expect(low, `tick ${i}`).toBeCloseTo(v.pos.y + 0.005, i < 9 ? 1 : 4);
      expect(calls).toBe(i < 47 ? 1 : 2);
    }
    r.dispose();
  });
  it.each([0, 20])('crumples along the fatal impulse, then holds ground contact on a %i° slope', (degrees) => {
    const g = model('player');
    const r = new Rig(library, 'player', undefined, g);
    const grade = Math.tan((degrees * Math.PI) / 180);
    const normal = new T.Vector3(-grade, 1, 0).normalize();
    const up = T.Object3D.DEFAULT_UP;
    r.groundSampler = (x) => ({ y: 2 + grade * x, normal });
    const p = new T.Vector3();
    const indices = [...new Set(r.body.geometry.index!.array)];
    for (const sign of [-1, 1]) {
      const v = hero();
      v.yaw = Math.PI / 2;
      v.pos.y = 2;
      r.pose(v, 0);
      v.anim = 'dead';
      // A wall cancelled the root impulse before the first render. Use
      // the lethal direction even if velocity is reversed at that point.
      Object.assign(v, { deathDir: { x: sign, y: 0, z: 0 } });
      v.vel.x = -4 * sign;
      const rest = new T.Vector3();
      for (let i = 0; i <= 26; i++) {
        v.animTime = i === 26 ? 4 : i / 15;
        r.pose(v, 1 / 15);
        v.vel.x = 0;
        const local = normal.clone().applyAxisAngle(up, -r.yaw);
        let floor = Infinity,
          peak = -Infinity;
        for (const index of indices) {
          const h = r.body.getVertexPosition(index, p).dot(local);
          floor = Math.min(floor, h);
          peak = Math.max(peak, h);
        }
        // The incoming pose has no ground correction yet. Complete its
        // handoff over 135ms, then enforce the settled skin clearance.
        if (v.animTime >= 0.135) expect(floor).toBeCloseTo(0.005, 4);
        samples(r, g, (point, j) => {
          if (j !== 'sash' && j !== 'sword') floor = Math.min(floor, point.dot(normal));
        });
        if (v.animTime >= 0.135) expect(floor).toBeGreaterThan(0.003);
        const head = p.setFromMatrixPosition(r.parts.hood.matrixWorld).applyAxisAngle(up, r.yaw);
        if (i === 3) expect(sign * head.x).toBeGreaterThan(0.18);
        if (i === 24) {
          expect(sign * head.x).toBeGreaterThan(1);
          expect(head.dot(normal)).toBeLessThan(0.22);
          expect(peak).toBeLessThan(0.45);
          rest.copy(head);
        }
        if (i > 24) expect(head.distanceTo(rest)).toBeLessThan(1e-6);
      }
    }
    r.dispose();
    g.dispose();
  });

  it('retains the player and trailing silk after the enemy corpse timeout', async () => {
    const renderer = new InkCharacterRenderer(),
      scene = new T.Scene();
    renderer.init(scene);
    await renderer.ready;
    const v = hero();
    const normal = new T.Vector3(-Math.tan(Math.PI / 9), 1, 0).normalize();
    renderer.setGroundSampler(() => ({ y: 0, normal }));
    v.yaw = Math.PI / 2;
    v.anim = 'dead';
    v.presence = 0;
    v.vel.x = 4;
    const tail = new T.Vector3();
    for (let i = 0; i <= 32; i++) {
      v.animTime = i === 32 ? 4 : i / 20;
      renderer.sync([v, { ...v, id: 2, kind: 'ninja', presence: 1 }], 0.05, v.animTime);
      v.vel.x = 0;
      const silk = scene.children.find((o) => o instanceof T.Mesh && o.material.uniforms?.unfurl) as T.Mesh;
      expect(silk.visible).toBe(true);
      const position = silk.geometry.attributes.position;
      const point = new T.Vector3();
      let min = Infinity;
      for (let j = 0; j < position.count; j++)
        min = Math.min(min, point.fromBufferAttribute(position, j).add(silk.position).dot(normal));
      expect(min).toBeGreaterThan(0.027);
      if (i === 22) tail.copy(point);
      if (i === 30) expect(point.distanceTo(tail)).toBeGreaterThan(0.04);
    }
    expect(scene.getObjectByName('player')!.visible).toBe(true);
    expect(scene.getObjectByName('ninja')!.visible).toBe(false);
    renderer.dispose();
  });

  it('prewarms the thrown iron and the five live Phase passes without leaking a visible prop or ghost', async () => {
    const scene = new T.Scene(),
      renderer = new InkCharacterRenderer(),
      v = hero();
    renderer.init(scene);
    await renderer.ready;
    expect(renderer.warmVariants()).toHaveLength(0);
    renderer.sync([v], FIXED_DT, 0);
    const iron = scene.getObjectByName('cleaver-warm') as T.Mesh;
    expect(iron.visible).toBe(false);
    expect(iron.parent).toBe(scene.getObjectByName('player'));
    expect(scene.children).toHaveLength(2);
    const variants = renderer.warmVariants();
    expect(variants).toHaveLength(1);
    const layers: T.ShaderMaterial[] = [];
    scene.traverse((o) => {
      if (o instanceof T.Mesh && o.visible && o.material.uniforms?.ghost) layers.push(o.material);
    });
    expect(layers).toHaveLength(5);
    const state = () => layers.map((m) => [m.transparent, m.depthWrite, m.uniforms.ghost.value]);
    const initial = state();
    variants[0].apply();
    const warm = state();
    expect(warm.every(([transparent, depth, ghost]) => transparent && !depth && ghost === 1)).toBe(true);
    variants[0].restore();
    expect(state()).toEqual(initial);
    renderer.sync([{ ...v, phased: true, presence: 0.25 }], FIXED_DT, FIXED_DT);
    expect(state()).toEqual(warm);
    renderer.syncProjectiles(
      [
        {
          kind: 'cleaver',
          id: 7,
          owner: 'enemy',
          pos: new T.Vector3(),
          vel: new T.Vector3(1, 0, 0),
          spin: 0,
          stuck: false,
        },
      ],
      FIXED_DT,
      0.1,
    );
    const thrown = scene.children.at(-1)!.children[0] as T.Mesh;
    expect(thrown.material).toBe(iron.material);
    expect(thrown.geometry).toBe(iron.geometry);
    expect(iron.visible).toBe(false);
    renderer.dispose();
    expect(scene.children).toHaveLength(0);
  });

  it('paints only the Hidden player and keeps the five existing layers through Phase and cover changes', async () => {
    const scene = new T.Scene(), renderer = new InkCharacterRenderer();
    renderer.init(scene);
    await renderer.ready;
    const v = { ...hero(), hidden: true };
    const enemy: CharacterView = { ...v, kind: 'ninja', id: 9, ninjaClass: 'phantom', snowAssassin: true };
    let t = 0;
    const sample = (change: Partial<CharacterView>, dt = FIXED_DT, advance = dt) => {
      renderer.sync([{ ...v, ...change }, enemy], dt, (t += advance));
      const player = renderer['actors'].get(v.id)!;
      const snow = renderer['actors'].get(enemy.id)!;
      expect(snow.scarf!.mesh.material.uniforms.stealth.value).toBe(0);
      return player.scarf!.mesh.material.uniforms;
    };
    try {
      const { stealth: ink, fade, ghost } = sample({}, 0.15);
      expect(ink.value).toBe(1);
      const layers: T.Mesh[] = [];
      scene.traverseVisible((o) => {
        if (o instanceof T.Mesh && o.material.uniforms?.stealth === ink) layers.push(o);
      });
      expect(layers).toHaveLength(5);
      // The scarf's effective pixel coverage is ordered coverage times
      // source alpha. It must not dip towards 48% as Phase wears off.
      sample({ phased: true, presence: 0.25 });
      expect(ink.value).toBe(0);
      let covered = 0.34;
      for (let i = 1; i <= 12; i++) {
        sample({});
        expect(ink.value).toBeCloseTo(Math.min(1, i / 9));
        const next = fade.value * (1 - 0.66 * ghost.value);
        expect(next).toBeGreaterThanOrEqual(covered - 1e-6);
        expect(next - covered).toBeLessThan(0.09);
        covered = next;
      }
      expect(covered).toBeCloseTo(1);
      sample({ hidden: false }, 0.075);
      expect(ink.value).toBeCloseTo(0.5);
      sample({});
      expect(ink.value).toBeCloseTo(0.5 + 1 / 9);

      // The terminal spawn step omits presence. Even a second render of
      // that step must stay unpainted, whether or not cover follows.
      for (const hidden of [false, true]) {
        // On respawn the previous body was solid. A double sim step can
        // skip zero entirely, so the renderer sees an apparent blink.
        sample({ anim: 'dead', hidden: false });
        for (const presence of [hidden ? 0 : 0.045, 0.45, 0.95, undefined]) {
          sample({ presence });
          expect(ink.value).toBe(0);
          expect(scene.getObjectByName('player')!.visible).toBe(presence !== 0);
        }
        sample({}, FIXED_DT / 2, 0);
        expect(ink.value).toBe(0);
        for (let i = 1; i <= 9; i++) {
          sample({ hidden });
          expect(ink.value).toBeCloseTo(hidden ? i / 9 : 0);
          expect(fade.value).toBeCloseTo(hidden ? 0.48 + 0.52 * i / 9 : 1);
        }
      }

      // Berserk wins immediately, including main's normal Hidden mask.
      for (const hidden of [true, false, true]) {
        sample({ hidden, berserk: true, invulnerable: true });
        expect(ink.value).toBe(0);
        expect(fade.value).toBe(hidden ? 0.48 : 1);
      }
      // Leave two frames into the handover. Dye reverses to zero in two
      // more frames, but pixel recovery must continue for all nine.
      for (let i = 1; i <= 10; i++) {
        expect(sample({ hidden: i <= 2 }).stealth).toBe(ink);
        expect(ink.value).toBeCloseTo(Math.max(0, Math.min(i, 4 - i)) / 9);
        expect(fade.value).toBeCloseTo(Math.min(1, 0.48 + 0.52 * i / 9));
      }
      for (const mesh of layers) expect(mesh.visible && mesh.parent !== null).toBe(true);
    } finally {
      renderer.dispose();
    }
  });
  it.each(['first frame', 'from full presence'])(
    'holds Phase without a portal (%s), then fades back in 200 ms',
    async (entry) => {
      const renderer = new InkCharacterRenderer(),
        scene = new T.Scene(),
        v = hero();
      renderer.init(scene);
      await renderer.ready;
      if (entry === 'from full presence') renderer.sync([v], FIXED_DT, -FIXED_DT);
      v.presence = 0.25;
      v.phased = v.invulnerable = true;
      renderer.sync([v], FIXED_DT, 0);
      const ribbons = scene
        .getObjectByName('player')!
        .children.find((o) => o instanceof T.Mesh && o.material.uniforms?.ghost && !o.material.uniforms.sockets)!;
      expect(ribbons.visible).toBe(false);
      const layers: T.ShaderMaterial[] = [];
      scene.traverse((o) => {
        if (o instanceof T.Mesh && o.material.uniforms?.ghost && o.visible) layers.push(o.material);
      });
      expect(layers).toHaveLength(5);
      // Skin and costume cannot share a program key, even for their outlines.
      expect(new Set(layers).size).toBe(5);
      expect(layers.find((m) => m.uniforms.unfurl)?.uniforms.unfurl.value).toBe(1);
      const { fade, ghost, presence } = layers[0].uniforms;
      for (const m of layers) {
        expect(m.uniforms.fade).toBe(fade);
        expect(m.uniforms.ghost).toBe(ghost);
        expect(m.transparent && m.depthTest && !m.depthWrite).toBe(true);
      }
      expect(presence.value).toBe(1);
      expect(ghost.value).toBe(1);
      expect(fade.value).toBe(1);
      v.phased = undefined;
      v.presence = 1;
      renderer.sync([v], 0, 0.1);
      expect(ghost.value).toBe(1);
      renderer.sync([v], 0.1, 0.2);
      expect(ghost.value).toBeCloseTo(0.5);
      expect(fade.value).toBeCloseTo(0.83);
      v.hidden = true;
      renderer.sync([v], 0.1, 0.3);
      expect(fade.value).toBe(1); // recover the dodge stipple while entering cover
      expect(ghost.value).toBe(0);
      expect(ribbons.visible).toBe(false);
      for (const m of layers) expect(!m.transparent && m.depthWrite).toBe(true);
      v.hidden = false;
      v.berserk = true;
      renderer.sync([v], FIXED_DT, 0.32);
      expect(fade.value).toBe(1);
      v.anim = 'shadowStep';
      v.presence = 0.52;
      renderer.sync([v], FIXED_DT, 0.34);
      expect(presence.value).toBe(0.52);
      expect(ribbons.visible).toBe(true);
      v.anim = 'idle';
      renderer.sync([v], FIXED_DT, 0.36);
      expect(ribbons.visible).toBe(false);
      for (const p of [1, 0.74, 0.28, 0, 0.12, 0.75, 1]) {
        v.presence = p;
        renderer.sync([v], FIXED_DT, 0.4);
        expect(presence.value).toBe(p);
        expect(ribbons.visible).toBe(p > 0 && p < 1);
      }
      renderer.dispose();
    },
  );
  it.each(['idle', 'run', 'sprint'] as const)(
    'leans and whips the Berserk scarf without moving the %s feet',
    (anim) => {
      const v = hero(),
        calm = new Rig(library, 'player'),
        rage = new Rig(library, 'player');
      v.anim = anim;
      v.vel.z = anim === 'run' ? 8.5 : anim === 'sprint' ? 12.5 : 0;
      const map = brushTexture(),
        silks = [new Scarf(washes(map), true, false), new Scarf(washes(map), true, false)];
      const neck = new T.Vector3(0, 1.45, 0),
        last = [0, 0],
        travel = [0, 0];
      for (let i = 0; i < 120; i++) {
        v.pos.z = neck.z = i * v.vel.z * FIXED_DT;
        v.animTime = i * FIXED_DT;
        for (let j = 0; j < 2; j++) {
          v.berserk = !!j;
          (j ? rage : calm).pose(v, FIXED_DT);
          silks[j].update(v, neck, 0, FIXED_DT, v.animTime);
          const y = silks[j].points.at(-1)!.y;
          if (i >= 30) travel[j] += Math.abs(y - last[j]);
          last[j] = y;
        }
        if (i >= 30) {
          for (const foot of ['footL', 'footR'] as const) {
            const position = (r: Rig) => new T.Vector3().setFromMatrixPosition(r.parts[foot].matrixWorld);
            expect(position(rage).distanceTo(position(calm))).toBeLessThan(0.003);
          }
        }
      }
      expect(rage.parts.hood.matrixWorld.elements[14] - calm.parts.hood.matrixWorld.elements[14]).toBeGreaterThan(
        0.045,
      );
      expect(travel[1]).toBeGreaterThan(travel[0] * 1.2);
      for (const s of silks) s.dispose();
      map.dispose();
      calm.dispose();
      rage.dispose();
    },
  );
  it.each([0, 2])('cancels Berserk on the first frame, %i ticks into the idle-to-run blend', (delay) => {
    const v = hero(),
      calm = new Rig(library, 'player'),
      rage = new Rig(library, 'player');
    const map = brushTexture(),
      silk = new Scarf(washes(map), true, false);
    const neck = new T.Vector3(0, 1.45, 0);
    for (let i = -40; i < delay; i++) {
      v.anim = i < 0 ? 'idle' : 'run';
      v.vel.z = i < 0 ? 0 : 8;
      v.berserk = false;
      calm.pose(v, FIXED_DT);
      v.berserk = true;
      rage.pose(v, FIXED_DT);
      silk.update(v, neck, 0, FIXED_DT, (i + 40) * FIXED_DT);
    }
    expect(silk['rage']).toBeGreaterThan(0.99);
    const tip = silk.points.at(-1)!.clone();
    v.anim = 'run';
    v.vel.z = 8;
    v.berserk = false;
    calm.pose(v, FIXED_DT);
    rage.pose(v, FIXED_DT);
    silk.update(v, neck, 0, FIXED_DT, (delay + 40) * FIXED_DT);
    expect(rage.motion!['rage']).toBe(0);
    expect(silk['rage']).toBe(0);
    expect(silk.points.at(-1)!.distanceTo(tip)).toBeLessThan(0.3);
    for (const part of ['hood', 'neck'] as const) {
      expect(rage.parts[part].matrixWorld.elements).toEqual(calm.parts[part].matrixWorld.elements);
    }
    silk.dispose();
    map.dispose();
    calm.dispose();
    rage.dispose();
  });
  it('aims a grounded Fire cast without lifting the player into the aerial spell pose', () => {
    const v = hero(),
      rig = new Rig(library, 'player');
    v.anim = 'cast';
    v.aim = { x: 1, y: 0, z: 0 };
    v.animProgress = 0.4;
    rig.pose(v, FIXED_DT);
    expect(rig.yaw).toBeCloseTo(Math.PI / 2);
    expect(rig.parts.handR.matrixWorld.elements[14]).toBeGreaterThan(0.32);
    for (const foot of [rig.parts.footL, rig.parts.footR]) expect(foot.matrixWorld.elements[13]).toBeLessThan(0.05);
    expect(rig.drawn).toBe(false);
    rig.dispose();
  });
  it('dissolves the player before revealing the scarf from knot to tip on start and respawn', async () => {
    const renderer = new InkCharacterRenderer(),
      scene = new T.Scene(),
      v = hero();
    renderer.init(scene);
    await renderer.ready;
    for (const p of [0, 0.45, 0.62, 0.8, 0.92, 1, 0, 0.81, undefined]) {
      v.presence = p;
      renderer.sync([v], FIXED_DT, 0);
      const root = scene.getObjectByName('player')!,
        silk = scene.children.find((o) => o !== root) as T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
      expect(root.visible).toBe(p !== 0);
      expect(silk.visible).toBe((p ?? 1) > 0.62);
      const { presence, unfurl } = silk.material.uniforms;
      expect(presence.value).toBe(Math.min(1, (p ?? 1) / 0.8));
      if ((p ?? 1) === 1) expect(unfurl.value).toBe(1);
      else if (p! > 0.62) {
        expect(unfurl.value).toBeGreaterThan(0);
        expect(unfurl.value).toBeLessThan(1);
      } else expect(unfurl.value).toBe(0);
    }
    renderer.dispose();
  });
  it('crouches in the portal before lunging with the sword', () => {
    const v = hero(),
      r = new Rig(library, 'ninja');
    v.kind = 'ninja';
    v.ninjaClass = 'phantom';
    r.pose(v, 0);
    const standing = r.parts.hood.matrixWorld.elements[13];
    v.anim = 'portal';
    r.pose(v, 0);
    expect(r.drawn).toBe(false);
    expect(r.parts.hood.matrixWorld.elements[13]).toBeLessThan(standing - 0.2);
    v.anim = 'leapStrike';
    v.animProgress = 0.85;
    r.pose(v, 0);
    expect(r.drawn).toBe(true);
    expect(r.parts.sword.matrixWorld.determinant()).toBeGreaterThan(0.1);
    r.dispose();
  });
  it('dissolves costume, skin and scarf together and swaps class on a reused ID', async () => {
    const renderer = new InkCharacterRenderer(),
      scene = new T.Scene(),
      v = hero();
    renderer.init(scene);
    await renderer.ready;
    v.kind = 'ninja';
    v.ninjaClass = 'phantom';
    for (const p of [1, 0.53, 0, 0.27, 1]) {
      v.presence = p;
      renderer.sync([v], 1 / 60, 1 - p);
      expect(scene.children.every((c) => c.visible === p > 0)).toBe(true);
      scene.traverse((o) => {
        if (o instanceof T.Mesh && o.material.uniforms?.presence) expect(o.material.uniforms.presence.value).toBe(p);
      });
    }
    const phantom = scene.getObjectByName('ninja');
    v.ninjaClass = 'archer';
    renderer.sync([v], 1 / 60, 2);
    expect(scene.getObjectByName('ninja')).not.toBe(phantom);
    for (const [anim, animProgress, tension] of [
      ['bowDraw', 0.45, 0],
      ['bowDraw', 0.93, 1],
      ['bowRelease', 0, 0],
      ['throw', 0.91, 0],
    ] as const) {
      renderer.sync([{ ...v, anim, animProgress }], FIXED_DT, 2);
      const gear = scene.getObjectByName('ninja')!.children[0] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
      expect(gear.material.uniforms.tension.value).toBe(tension);
    }
    expect(scene.children.length).toBe(2);
    renderer.dispose();
  });
  it.each([
    ['banditKing', 2.6, 0.8],
    ['dragonEmpress', 1.8, 0.4],
    ['hollowRonin', 1.85, 0.4],
    ['shogun', 2, 0.45],
  ] as const)('fits the named %s, excluding loose cloth and weapons', (boss, height, radius) => {
    const r = new Rig(library, 'shogun', boss),
      g = model('shogun', boss);
    const box = new T.Box3();
    let torso = 0,
      sode = 0;
    const v: CharacterView = { ...hero(), kind: 'shogun', boss, height };
    for (let i = 0; i < 12; i++) {
      v.animTime = i * 0.134;
      r.pose(v, FIXED_DT);
      samples(r, g, (p, j, dye) => {
        if (j === 'offhand' || j === 'sword') return;
        box.expandByPoint(p);
        // The torn reed brim is costume overhang, not the skull.
        if (boss === 'hollowRonin' && (dye === 35 || dye === 36)) return;
        // Bound the hanging shoulder wings separately from the solid cuirass.
        if (boss === 'shogun' && j === 'chest' && (dye === shellInk || dye === shellGold)) {
          sode = Math.max(sode, Math.hypot(p.x, p.z));
          return;
        }
        if (j === 'hood' || (j === 'chest' && boss !== 'hollowRonin')) torso = Math.max(torso, Math.hypot(p.x, p.z));
      });
    }
    expect(box.max.y).toBeLessThan(height + 0.025);
    expect(box.max.y).toBeGreaterThan(height * (boss === 'hollowRonin' ? 0.79 : 0.92));
    expect(torso).toBeLessThan(radius + 0.055);
    if (boss === 'shogun') {
      expect(sode).toBeGreaterThan(0.58);
      expect(sode).toBeLessThan(0.65);
    }
    g.dispose();
    r.dispose();
  });
  it('frames a low, wide Hollow Ronin with three head widths of torn reeds', () => {
    const r = new Rig(library, 'shogun', 'hollowRonin'),
      g = model('shogun', 'hollowRonin');
    const v: CharacterView = { ...hero(), kind: 'shogun', boss: 'hollowRonin', height: 1.85 };
    r.pose(v, FIXED_DT);
    const brim = new T.Box3(),
      skull = new T.Box3();
    samples(r, g, (p, j, dye) => {
      if (j !== 'hood') return;
      if (dye === 35 || dye === 36) brim.expandByPoint(p);
      if (dye === 3) skull.expandByPoint(p);
    });
    const ratio = (brim.max.x - brim.min.x) / (skull.max.x - skull.min.x);
    expect(ratio).toBeGreaterThan(2.5);
    expect(ratio).toBeLessThan(3.2);
    expect(r.parts.hips.matrixWorld.elements[13]).toBeLessThan(0.56);
    expect(r.parts.footL.matrixWorld.elements[12] - r.parts.footR.matrixWorld.elements[12]).toBeGreaterThan(1.09);
    g.dispose();
    r.dispose();
  });
  it('keeps the Empress open palms and sweeping cuffs registered through ascent and release', () => {
    const r = new Rig(library, 'shogun', 'dragonEmpress'),
      g = model('shogun', 'dragonEmpress');
    const v: CharacterView = { ...hero(), kind: 'shogun', boss: 'dragonEmpress', height: 1.8 };
    const hands = [
      ['sword', 'handR'],
      ['offhand', 'handL'],
    ] as const;
    for (const [weapon] of hands) {
      const swatch = g.attributes.swatch;
      let fingers = 0;
      for (let i = 0; i < swatch.count; i++)
        if (joints[swatch.getX(i)] === weapon && g.attributes.position.getZ(i) > 0.16) fingers++;
      expect(fingers).toBeGreaterThan(30);
    }
    for (const a of ['idle', 'walk', 'levitate', 'cast', 'fall', 'recover'] as const) {
      v.anim = a;
      v.grounded = a === 'idle' || a === 'walk' || a === 'recover';
      for (let i = 0; i <= 12; i++) {
        v.animProgress = i / 12;
        v.animTime = i * FIXED_DT;
        r.pose(v, FIXED_DT);
        for (const [weapon, hand] of hands) {
          const m = r.parts[weapon].matrixWorld;
          expect(m.determinant()).toBeGreaterThan(0.25);
          const grip = new T.Vector3().setFromMatrixPosition(m);
          const wrist = new T.Vector3().setFromMatrixPosition(r.parts[hand].matrixWorld);
          expect(grip.distanceTo(wrist)).toBeCloseTo(0.059 * 0.871, 4);
          expect(Math.sign(m.elements[8])).toBe(weapon === 'sword' ? -1 : 1);
        }
      }
    }
    g.dispose();
    r.dispose();
  });
  it.each([
    [2.5, 162],
    [2.5, 137],
    [2.5, 103],
    [1.35, 162],
    [1.35, 103],
  ])('keeps Empress palms continuous with a %f m rise, descent starting at tick %i', (rise, drop) => {
    const rig = new Rig(library, 'shogun', 'dragonEmpress');
    const v: CharacterView = {
      ...hero(),
      kind: 'shogun',
      boss: 'dragonEmpress',
      height: 1.8,
      grounded: false,
      anim: 'levitate',
      telegraph: 'fire',
    };
    const silk = rig.silks!;
    const palm = new T.Vector3(),
      cuff = new T.Vector3();
    // Tick 103 interrupts six ticks into release; 137 breaks the recharge.
    const broken = drop !== 162,
      land = drop + (broken ? 27 : 18);
    for (let i = 0; i <= land; i++) {
      const rising = i < 24,
        charging = i < 96 || (i >= 117 && i < 141);
      v.grounded = i === land;
      v.anim = v.grounded
        ? broken
          ? 'stagger'
          : 'recover'
        : i >= drop
          ? broken
            ? 'fall'
            : 'levitate'
          : charging
            ? 'levitate'
            : 'cast';
      const start = v.grounded ? land : i >= drop ? drop : i >= 141 ? 141 : i >= 117 ? 117 : i >= 96 ? 96 : 0;
      v.animTime = (i - start) / 60;
      v.telegraph = charging && i < drop ? 'fire' : undefined;
      v.charge = v.telegraph ? (i < 96 ? Math.max(0, (i - 24) / 72) : (i - 117) / 24) : 0;
      const descent = Math.max(0, (i - drop) / (land - drop));
      v.animProgress = v.grounded ? 0 : i >= drop ? descent : rising ? i / 24 : charging ? v.charge : v.animTime / 0.35;
      v.vel.y = rising ? 5 * rise * (1 - i / 24) : v.grounded ? 0 : (-120 * rise * descent) / (land - drop);
      const height = (v.pos.y = 7 + rise * (1 - (rising ? 1 - i / 24 : descent) ** 2));
      rig.pose(v, FIXED_DT);
      expect(v.pos.y).toBe(height);
      if (i >= 24 && i <= drop) expect(silk.lift).toBeCloseTo(1, 5);
      if (!broken && i === drop + 9) expect(silk.lift).toBeCloseTo(0.5, 5);
      if (!v.grounded) expect(rig.parts.bootL.matrixWorld.determinant()).toBe(0);
      const nextPalm = new T.Vector3(0, 0.035, 0.06).applyMatrix4(rig.parts.sword.matrixWorld);
      const nextCuff = new T.Vector3().setFromMatrixPosition(rig.parts.upperL.matrixWorld);
      if (i === 24 || (i >= 117 && i <= 141) || i >= drop) {
        expect(nextPalm.distanceTo(palm), `palm tick ${i}`).toBeLessThan(0.055);
        expect(nextCuff.distanceTo(cuff), `cuff tick ${i}`).toBeLessThan(0.065);
      }
      if (i === 103 && drop === i) expect(silk.arc).toBeGreaterThan(0.95);
      if ((i === 117 && drop > i) || (!broken && i === drop)) expect(silk.sweep).toBe(1);
      if (v.telegraph === 'fire')
        expect(nextPalm.distanceTo(new T.Vector3(-0.407, 1.549, 0.368)), `dragon at tick ${i}`).toBeLessThan(0.003);
      palm.copy(nextPalm);
      cuff.copy(nextCuff);
    }
    expect(silk.lift).toBeCloseTo(0, 5);
    expect(silk.wind).toBeGreaterThan(0);
    rig.dispose();
  });
  it.each([30, 60, 144])(
    'keeps the Empress offering palm fixed, then folds through a refused landing at %i Hz',
    (hz) => {
      const r = new Rig(library, 'shogun', 'dragonEmpress');
      const v: CharacterView = { ...hero(), kind: 'shogun', boss: 'dragonEmpress', height: 1.8, grounded: false };
      const mark = new T.Vector3(-0.407, 1.549, 0.368),
        last = new T.Vector3();
      let peak = 0,
        low = Infinity,
        high = -Infinity,
        bowed = Infinity;
      // The court refused the first touchdown at the water's edge. The next
      // view freezes, rises at dash speed with progress zero, then moves across.
      for (let f = 0; f <= hz * 4; f++) {
        const tick = Math.floor((60 * f) / hz);
        const held = tick < 90,
          drop = tick < 110,
          retry = tick < 137;
        v.anim = held ? 'levitate' : drop ? 'fall' : retry ? 'levitate' : 'stagger';
        v.animTime = (tick - (held ? 0 : drop ? 90 : retry ? 110 : 137)) / 60;
        v.telegraph = held ? 'fire' : undefined;
        v.animProgress = held ? tick / 90 : retry ? 0 : Math.min(1, v.animTime / 1.5);
        v.grounded = !retry;
        v.vel.y = held || v.grounded ? 0 : drop ? -14 : tick === 110 ? 0 : tick < 116 ? 30 : tick < 120 ? 0 : -8;
        r.pose(v, 1 / hz);
        const y = r.parts.hood.matrixWorld.elements[13];
        if (held) {
          const palm = new T.Vector3(0, 0.035, 0.06).applyMatrix4(r.parts.sword.matrixWorld);
          expect(palm.distanceTo(mark)).toBeLessThan(0.01);
          low = Math.min(low, y);
          high = Math.max(high, y);
        }
        if (v.grounded) bowed = Math.min(bowed, y);
        const free = new T.Vector3(0, 0.035, 0.06).applyMatrix4(r.parts.offhand.matrixWorld);
        if (f) peak = Math.max(peak, free.distanceTo(last));
        last.copy(free);
      }
      expect(peak).toBeLessThan(0.065 * Math.max(1, 60 / hz));
      expect(high - low).toBeGreaterThan(0.08);
      expect(bowed).toBeLessThan(1.12);
      expect(r.parts.hood.matrixWorld.elements[13]).toBeGreaterThan(1.4);
      r.dispose();
    },
  );
  it.each([30, 60, 144])('carries the Empress silks beyond a grounded dash and pillar hop at %i Hz', (hz) => {
    const r = new Rig(library, 'shogun', 'dragonEmpress');
    const v: CharacterView = { ...hero(), kind: 'shogun', boss: 'dragonEmpress', height: 1.8 };
    for (const anim of ['dodge', 'jump'] as const) {
      const duration = anim === 'jump' ? 33 : 18;
      let reach = 0,
        dip = Infinity,
        stream = 0,
        tail = 0;
      for (let f = 0; f < hz * 1.4; f++) {
        const tick = Math.floor((60 * f) / hz);
        const moving = tick < duration;
        v.anim = moving ? anim : 'idle';
        v.animTime = (moving ? tick : tick - duration) / 60;
        v.animProgress = moving ? tick / duration : 0;
        v.vel.x = moving && anim === 'jump' ? 7 : 0;
        v.vel.z = moving && anim === 'dodge' ? 30 : 0;
        r.pose(v, 1 / hz);
        if (moving) {
          reach = Math.max(reach, r.parts.hood.matrixWorld.elements[14]);
          stream = Math.max(stream, Math.abs(r.parts.sash.matrixWorld.elements[8]));
        } else {
          if (tick < duration + 5) tail = Math.max(tail, r.silks!.wind);
          dip = Math.min(dip, r.parts.hips.matrixWorld.elements[13]);
          expect(r.parts.bootL.matrixWorld.elements[13]).toBeCloseTo(0.012, 3);
        }
      }
      if (anim === 'dodge') expect(reach).toBeGreaterThan(0.2);
      else expect(stream).toBeGreaterThan(0.38);
      expect(dip).toBeLessThan(anim === 'jump' ? 0.8 : 0.85);
      expect(tail).toBeGreaterThan(0.33);
      expect(r.silks!.wind).toBeLessThan(0.01);
      expect(r.parts.hips.matrixWorld.elements[13]).toBeGreaterThan(0.86);
    }
    r.dispose();
  });
  it.each(['glide', 'break'])('settles Empress sleeves across a short capped %s', (mode) => {
    const rig = new Rig(library, 'shogun', 'dragonEmpress');
    const v: CharacterView = { ...hero(), kind: 'shogun', boss: 'dragonEmpress', height: 1.8 };
    const glide = mode === 'glide';
    const drop = glide ? 125 : 103; // eight hover samples or a break six ticks into release
    const land = drop + (glide ? 18 : 14);
    let palm = new T.Vector3(),
      cuff = new T.Vector3();
    for (let i = 0; i <= land + 24; i++) {
      v.grounded = i >= land;
      v.anim = v.grounded
        ? glide
          ? 'recover'
          : 'stagger'
        : i >= drop && !glide
          ? 'fall'
          : i >= 96 && i < 117
            ? 'cast'
            : 'levitate';
      const start = v.grounded ? land : glide && i >= 117 ? 117 : i >= drop ? drop : i >= 96 ? 96 : 0;
      v.animTime = (i - start) / 60;
      const d = Math.max(0, Math.min(1, (i - drop + (glide ? 1 : 0)) / (land - drop)));
      v.animProgress = v.grounded ? v.animTime / 1.5 : v.anim === 'cast' ? (i - 96) / 21 : i < 24 ? i / 24 : d;
      v.pos.y = 7 + 1.35 * (1 - (i < 24 ? 1 - i / 24 : d) ** 2);
      v.vel.y = i < 24 ? 5 : v.grounded ? 0 : -5 * d;
      rig.pose(v, FIXED_DT);
      const hand = new T.Vector3(0, 0.035, 0.06).applyMatrix4(rig.parts.sword.matrixWorld);
      const sleeve = new T.Vector3().setFromMatrixPosition(rig.parts.upperL.matrixWorld);
      if (i >= drop) {
        expect(hand.distanceTo(palm), `palm ${i}`).toBeLessThan(0.055);
        expect(sleeve.distanceTo(cuff), `cuff ${i}`).toBeLessThan(0.065);
      }
      if (glide && i === drop) expect(rig.silks!.sweep).toBeCloseTo(0.62, 2);
      if (!glide && i === land) expect(rig.silks!.arc).toBeGreaterThan(0.35);
      palm = hand;
      cuff = sleeve;
    }
    expect(rig.silks!.lift + rig.silks!.arc + rig.silks!.sweep).toBe(0);
    rig.dispose();
  });
  it.each(['stagger', 'dead', 'idle', 'walk', 'run', 'fall'] as const)('eases the interrupted King rush into %s on game time', (anim) => {
    const r = new Rig(library, 'shogun', 'banditKing');
    const v: CharacterView = { ...hero(), kind: 'shogun', boss: 'banditKing', height: 2.6, anim: 'windup', telegraph: 'rush' };
    const head = () => new T.Vector3().setFromMatrixPosition(r.parts.hood.matrixWorld);
    let time = 0;
    for (let i = 0; i <= 18; i++) {
      v.animProgress = i / 42;
      v.animTime = i * FIXED_DT;
      r.pose(v, FIXED_DT, FIXED_DT, time += FIXED_DT);
    }
    const low = head();
    v.anim = anim;
    v.telegraph = undefined;
    v.grounded = anim !== 'fall';
    v.vel.z = anim === 'walk' ? 1 : anim === 'run' ? 4 : 0;
    if (anim === 'dead') v.hp = 0;
    let last = low;
    // Three redraws during hit-stop, then quarter speed and normal time.
    for (let i = 0; i < 20; i++) {
      const step = i < 3 ? 0 : i < 11 ? FIXED_DT / 4 : FIXED_DT;
      v.animTime = i ? v.animTime + step : 0;
      v.animProgress = v.animTime / 2;
      v.pos.z += step * v.vel.z;
      r.pose(v, FIXED_DT, FIXED_DT, time += step);
      const now = head();
      expect(now.distanceTo(last), `sample ${i}`).toBeLessThan(i < 3 ? 0.025 : i < 11 ? 0.08 : 0.21);
      if (i === 10) expect(now.distanceTo(low)).toBeLessThan(0.4);
      if (i === 16 && anim !== 'dead') expect(now.y).toBeGreaterThan(low.y + 0.38);
      last = now;
    }
    r.dispose();
  });
  it('gives the enraged King white eyes only in stagger and rush recovery', async () => {
    const renderer = new InkCharacterRenderer(), scene = new T.Scene();
    renderer.init(scene);
    await renderer.ready;
    const v: CharacterView = { ...hero(), kind: 'shogun', boss: 'banditKing', height: 2.6, hp: 1, maxHp: 10 };
    let t = 0;
    const eyes = (anim: CharacterView['anim'], red: number) => {
      v.anim = anim;
      renderer.sync([v], FIXED_DT, t += FIXED_DT);
      const coat = scene.getObjectByName('shogun')!.children[0] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
      expect(coat.material.uniforms.fury.value, anim).toBe(red);
    };
    try {
      eyes('idle', 1);
      eyes('rush', 1);
      eyes('recover', 0);
      eyes('recover', 0);
      eyes('attack', 1);
      eyes('recover', 1);
      eyes('stagger', 0);
      eyes('idle', 1);
    } finally {
      renderer.dispose();
    }
  });
  it.each([0, 13, 20])('loads the King’s rush by a quarter after %i running ticks', (steps) => {
    const r = new Rig(library, 'shogun', 'banditKing');
    const v: CharacterView = { ...hero(), kind: 'shogun', boss: 'banditKing', height: 2.6 };
    const { hood, upperL, upperR, footL, footR, sword, offhand } = r.parts;
    const at = (o: T.Object3D) => new T.Vector3().setFromMatrixPosition(o.matrixWorld);
    const shoulders = () => at(upperL).lerp(at(upperR), 0.5);
    for (let i = 0; i < 12; i++) r.pose(v, FIXED_DT);
    const gaze = () => new T.Vector3().setFromMatrixColumn(hood.matrixWorld, 2).normalize();
    const face = at(hood), shoulder = shoulders(), forward = gaze();
    // Idle and both sides of a running stride, including a trailing lead boot.
    v.anim = 'run';
    v.vel.z = 4.2;
    for (let i = 1; i <= steps; i++) {
      v.pos.z += v.vel.z * FIXED_DT;
      v.animTime = i * FIXED_DT;
      r.pose(v, FIXED_DT);
    }
    let previous = at(hood);
    v.vel.z = 0;
    v.anim = 'windup';
    v.telegraph = 'rush';
    for (let i = 0; i <= 21; i++) {
      v.animProgress = i / 42;
      v.animTime = i * FIXED_DT;
      r.pose(v, FIXED_DT);
      const head = at(hood);
      expect(head.distanceTo(previous)).toBeLessThan(0.19);
      previous = head;
      if (i < 11) continue; // first 60 Hz sample at or beyond 25% of 0.7 s
      expect(head.y).toBeLessThan(face.y - 0.35);
      expect(head.z).toBeGreaterThan(face.z + 0.27);
      expect(gaze().dot(forward)).toBeGreaterThan(0.96); // brim stays up as he bows
      expect(shoulders().y).toBeLessThan(shoulder.y - 0.25);
      expect(shoulders().z).toBeGreaterThan(shoulder.z + 0.19);
      expect(at(footL).z - at(footR).z).toBeGreaterThan(0.15);
      for (const blade of [sword, offhand]) {
        const tip = new T.Vector3(0, 0.259, 1.035).applyMatrix4(blade.matrixWorld);
        expect(tip.y).toBeGreaterThan(0);
        expect(tip.y).toBeLessThan(shoulders().y);
        expect(tip.z).toBeLessThan(-0.6);
      }
    }
    r.dispose();
  });
  it('holds a wide King stance, alternates flurry hands and loads both blades for the chop', () => {
    const r = new Rig(library, 'shogun', 'banditKing');
    const v: CharacterView = { ...hero(), kind: 'shogun', boss: 'banditKing', height: 2.6 };
    const { handL, handR, footL, footR, sword, offhand } = r.parts;
    r.pose(v, FIXED_DT);
    // At rest both cleavers hang low. Only the tell raises an edge.
    for (const hand of [handR, handL]) expect(hand.matrixWorld.elements[13]).toBeLessThan(1.1);
    for (const blade of [sword, offhand]) expect(blade.matrixWorld.elements[9]).toBeLessThan(-0.35);
    expect(footL.matrixWorld.elements[12] - footR.matrixWorld.elements[12]).toBeGreaterThan(0.86);
    const anchor = new T.Vector3().setFromMatrixPosition(footL.matrixWorld);
    for (let i = 0; i < 3; i++) {
      v.anim = 'attack';
      v.comboIndex = i;
      v.animProgress = 0;
      v.attackPhase = 'active';
      r.pose(v, FIXED_DT);
      const cleaver = i === 1 ? offhand : sword;
      const hit = new T.Vector3(0, 0.068, 0.54).applyMatrix4(cleaver.matrixWorld);
      expect(hit.z).toBeGreaterThan(1.16);
      expect(hit.y).toBeLessThan(1.3);
      expect(cleaver.matrixWorld.elements[10]).toBeGreaterThan(0.94);
      v.animProgress = 0.85;
      r.pose(v, FIXED_DT);
      expect(new T.Vector3(0, 0.068, 0.54).applyMatrix4(cleaver.matrixWorld).distanceTo(hit)).toBeGreaterThan(0.23);
      expect(new T.Vector3().setFromMatrixPosition(footL.matrixWorld).distanceTo(anchor)).toBeLessThan(0.003);
    }
    v.anim = 'slam';
    v.grounded = false;
    v.animProgress = 0.34;
    r.pose(v, FIXED_DT);
    expect(sword.matrixWorld.elements[9]).toBeGreaterThan(0.95);
    expect(offhand.matrixWorld.elements[9]).toBeGreaterThan(0.95);
    v.anim = 'rush';
    v.animTime = 0.28; // trailing guard, after the opening clash
    v.grounded = true;
    r.pose(v, FIXED_DT);
    expect(sword.matrixWorld.elements[10]).toBeLessThan(-0.75);
    expect(offhand.matrixWorld.elements[10]).toBeLessThan(-0.75);
    r.dispose();
  });
  it.each([0, 0.3, -0.3])('carries the leading plant out of wind-up into rush on grade %f', (grade) => {
    const r = new Rig(library, 'shogun', 'banditKing');
    const v: CharacterView = { ...hero(), kind: 'shogun', boss: 'banditKing', height: 2.6, yaw: 0 };
    r.groundSampler = (x) => ({ y: x * grade, normal: new T.Vector3(-grade, 1, 0).normalize() });
    const world = (toe: T.Object3D) => new T.Vector3().setFromMatrixPosition(toe.matrixWorld).add(v.pos);
    const gap = (p: T.Vector3) => p.y - grade * p.x;
    const { footL, footR } = r.parts;
    for (let i = 0; i < 12; i++) r.pose(v, FIXED_DT);
    for (const toe of [footL, footR]) expect(gap(world(toe))).toBeCloseTo(0.023, 4);
    v.anim = 'windup';
    v.telegraph = 'rush';
    for (let i = 0; i < 42; i++) {
      v.animTime = i / 60;
      v.animProgress = i / 42;
      r.pose(v, FIXED_DT);
    }
    const support = world(footL);
    v.anim = 'rush';
    v.telegraph = undefined;
    let last = world(footR),
      contacts = 0;
    for (let i = 0; i < 35; i++) {
      v.animTime = i / 60;
      v.animProgress = i / 49;
      v.pos.z += 17 / 60;
      r.pose(v, FIXED_DT);
      const left = world(footL),
        right = world(footR);
      if (i === 0) {
        expect(left.distanceTo(support)).toBeLessThan(0.003);
        expect(gap(right)).toBeGreaterThan(0.06);
      }
      if (gap(right) < 0.03 && gap(last) < 0.03) {
        expect(right.distanceTo(last)).toBeLessThan(0.003);
        contacts++;
      }
      expect(Math.min(gap(right), gap(left))).toBeGreaterThan(0.022);
      last = right;
    }
    expect(contacts).toBeGreaterThan(4);
    r.dispose();
  });
  it.each([0, 0.3, -0.3])('lands the King’s rendered boots and cleavers on cross-grade %f', (grade) => {
    const g = model('shogun', 'banditKing'),
      r = new Rig(library, 'shogun', 'banditKing', g);
    const v: CharacterView = {
      ...hero(),
      kind: 'shogun',
      boss: 'banditKing',
      height: 2.6,
      yaw: Math.PI / 2,
      pos: { x: 0, y: 0, z: 0 },
    };
    const normal = new T.Vector3(0, 1, -grade).normalize();
    r.groundSampler = (_, z) => ({ y: z * grade, normal });
    const { position, swatch } = g.attributes;
    const vertices: number[] = [];
    for (let i = 0; i < position.count; i++)
      if (['bootR', 'bootL', 'sword', 'offhand'].includes(joints[swatch.getX(i)])) vertices.push(i);
    const point = new T.Vector3(),
      up = normal.clone().applyAxisAngle(new T.Vector3(0, 1, 0), -v.yaw);
    // Camp: three 0.7 m step-ins, then the six-metre chop, hurl, and ram into the wall.
    function play(a: CharacterView['anim'], ticks: number, hint?: CharacterView['telegraph'], step = 0) {
      v.anim = a;
      v.telegraph = hint;
      v.grounded = a !== 'slam';
      for (let tick = 0; tick < ticks; tick++) {
        v.animProgress = tick / ticks;
        v.animTime = tick * FIXED_DT;
        r.pose(v, FIXED_DT);
        v.pos.x += step / ticks;
        if (!v.grounded) continue;
        let boot = Infinity,
          edge = Infinity;
        for (const j of vertices) {
          const index = swatch.getX(j),
            m = r.matrices[index];
          if (m.elements[0] === 0 && m.elements[1] === 0 && m.elements[2] === 0) continue; // released cleaver
          const h = point.fromBufferAttribute(position, j).applyMatrix4(m).dot(up);
          if (joints[index] === 'sword' || joints[index] === 'offhand') edge = Math.min(edge, h);
          else boot = Math.min(boot, h);
        }
        expect(edge, `${a} edge ${tick}`).toBeGreaterThan(0);
        expect(boot, `${a} soles ${tick}`).toBeGreaterThan(0);
        if (a !== 'rush') expect(boot, `${a} support ${tick}`).toBeLessThan(0.005);
      }
    }
    for (let i = 0; i < 3; i++) {
      v.comboIndex = i;
      play('windup', i ? 20 : 30, 'slash');
      play('attack', 6, undefined, 0.7);
    }
    play('recover', 54);
    play('windup', 48, 'slam');
    play('slam', 36, undefined, 6);
    play('recover', 60);
    play('windup', 36, 'throw');
    play('throw', 15);
    play('recover', 30);
    play('windup', 42, 'rush');
    play('rush', 49, undefined, 13.6);
    play('stagger', 96);
    r.dispose();
    g.dispose();
  });
  it.each([30, 60, 144])('paces the King by distance and turns into a crossing pursuit at %i Hz', (hz) => {
    const up = new T.Vector3(0, 1, 0);
    for (const [anim, speed, expected] of [
      ['walk', 1.2, 1.58],
      ['walk', 3.4, 2.71], // last steps into striking range
      ['run', 6, 3.26],
      ['run', 9, 3.58], // beyond the camp pursuit threshold
      ['sprint', 9, 3.58],
      ['rush', 17, 5],
    ] as const) {
      const r = new Rig(library, 'shogun', 'banditKing');
      const crossing = anim !== 'rush';
      const v: CharacterView = {
        ...hero(),
        kind: 'shogun',
        boss: 'banditKing',
        height: 2.6,
        yaw: 0,
        grounded: true,
        anim,
        pos: { x: 0, y: 0, z: 0 },
        vel: { x: crossing ? speed : 0, y: 0, z: crossing ? 0 : speed },
      };
      const { handR, handL, footL, footR, sword, offhand } = r.parts;
      const prior = [new T.Vector3(), new T.Vector3()];
      let min = Infinity,
        max = -Infinity,
        inside = Infinity,
        contacts = 0,
        slide = 0,
        steps = 0,
        high = -Infinity;
      r.pose({ ...v, anim: 'idle', vel: { x: 0, y: 0, z: 0 } }, 1 / hz);
      for (let i = 0; i < 4 * hz; i++) {
        v.pos.x = (v.vel.x * i) / hz;
        v.pos.z = (v.vel.z * i) / hz;
        v.animTime = i / hz;
        r.pose(v, 1 / hz);
        if (i < hz) continue;
        for (const [j, toe] of [footL, footR].entries()) {
          const p = new T.Vector3().setFromMatrixPosition(toe.matrixWorld).applyAxisAngle(up, r.yaw).add(v.pos);
          if (anim === 'rush' && i > hz) {
            // Bounding the *requested* arc doesn't catch an unreachable
            // ankle being hoisted to hip height by planted-foot IK.
            expect(p.y).toBeLessThan(0.44);
            expect(Math.abs(p.y - prior[j].y) * hz).toBeLessThan(4.6);
          }
          if (p.y > 0.25) inside = Math.min(inside, (j ? -1 : 1) * toe.matrixWorld.elements[12]);
          // The sole rests at 23 mm. A 29 mm sample is already in flight:
          // the ankle may shorten its horizontal arc to preserve toe lift.
          if (i > hz && p.y < 0.02301) {
            if (prior[j].y < 0.02301) {
              slide = Math.max(slide, Math.hypot(p.x - prior[j].x, p.z - prior[j].z));
              contacts++;
            } else steps++;
          }
          prior[j].copy(p);
        }
        const pump = handR.matrixWorld.elements[14] - handL.matrixWorld.elements[14];
        min = Math.min(min, pump);
        max = Math.max(max, pump);
        high = Math.max(high, sword.matrixWorld.elements[9], offhand.matrixWorld.elements[9]);
      }
      expect(Math.sin(r.yaw)).toBeCloseTo(crossing ? 1 : 0);
      expect(Math.abs(steps - expected * 3), `${anim} ${speed} m/s`).toBeLessThanOrEqual(1.1);
      // The charge has a flight phase; at 30 Hz each of its 15 steps
      // has just two planted samples, i.e. one consecutive contact pair.
      expect(contacts).toBeGreaterThanOrEqual(crossing ? hz : steps);
      expect(slide).toBeLessThan(0.001);
      if (crossing) {
        expect(high).toBeLessThan(0);
        expect(max - min).toBeGreaterThan(speed > 3 ? 1.5 : 0.48);
        if (speed > 3) expect(inside).toBeLessThan(0); // swing boot crosses the travel centreline
        v.anim = 'windup';
        v.telegraph = 'slam';
        v.vel.x = 0;
        for (let tick = 0; tick <= hz; tick++) {
          v.animProgress = tick / hz;
          r.pose(v, 1 / hz);
        }
        expect(r.yaw).toBeCloseTo(v.yaw);
        for (const toe of [footL, footR]) expect(toe.matrixWorld.elements[13]).toBeCloseTo(0.023, 3);
        expect(sword.matrixWorld.elements[9]).toBeGreaterThan(0.8);
        expect(offhand.matrixWorld.elements[9]).toBeGreaterThan(0.8);
      }
      r.dispose();
    }
  });
  it('releases the King’s trailing boot on its first millimetres of lift during acceleration', () => {
    const r = new Rig(library, 'shogun', 'banditKing');
    const v: CharacterView = { ...hero(), kind: 'shogun', boss: 'banditKing', height: 2.6, targetId: 1 };
    r.pose(v, FIXED_DT);
    const toe = () => r.parts.footL.matrixWorld.elements[13];
    for (let i = 0; i < 13; i++) {
      v.anim = 'walk';
      v.vel.z = Math.min(5, 0.5 * (i + 1));
      v.pos.z += v.vel.z * FIXED_DT;
      r.pose(v, FIXED_DT);
    }
    expect(toe()).toBeCloseTo(0.023, 4);
    v.pos.z += v.vel.z * FIXED_DT;
    r.pose(v, FIXED_DT);
    // First airborne sample is 6.83 mm up, not a planted solve at 28 cm.
    expect(toe()).toBeCloseTo(0.02983, 4);
    v.pos.z += v.vel.z * FIXED_DT;
    r.pose(v, FIXED_DT);
    expect(toe()).toBeGreaterThan(0.03);
    expect(toe()).toBeLessThan(0.12);
    r.dispose();
  });
  it('turns with the engaged King from crossing travel through the pivot and first locked flurry frame', () => {
    const r = new Rig(library, 'shogun', 'banditKing');
    const v: CharacterView = { ...hero(), kind: 'shogun', boss: 'banditKing', height: 2.6, targetId: 1 };
    const goal = 2.13;
    for (let i = 0; i < 20; i++) {
      v.pos.x += 3.4 * FIXED_DT;
      r.pose({ ...v, anim: 'walk', vel: { x: 3.4, y: 0, z: 0 } }, FIXED_DT);
    }
    for (let i = 0; i < 9; i++) {
      const last = r.yaw;
      v.yaw += 12 * FIXED_DT;
      r.pose({ ...v, lookYaw: goal, turnDir: -1 }, FIXED_DT);
      expect(r.yaw - last).toBeCloseTo(12 * FIXED_DT);
    }
    const last = r.yaw;
    v.yaw += 2.4 * FIXED_DT;
    r.pose({ ...v, anim: 'windup', telegraph: 'slash', comboIndex: 0 }, FIXED_DT);
    expect(r.yaw - last).toBeCloseTo(2.4 * FIXED_DT);
    expect(r.yaw).toBeCloseTo(v.yaw);
    expect(r.parts.sword.matrixWorld.elements[9]).toBeGreaterThan(0.3);
    r.dispose();
  });
  it('aims the King and raises the correct cleaver on the first flurry warning after crossing', () => {
    const r = new Rig(library, 'shogun', 'banditKing');
    const v: CharacterView = { ...hero(), kind: 'shogun', boss: 'banditKing', height: 2.6 };
    for (const comboIndex of [0, 1, 2]) {
      const speed = comboIndex === 1 ? -3.4 : 3.4;
      for (let i = 0; i < 30; i++) {
        v.pos.x += speed * FIXED_DT;
        r.pose({ ...v, anim: 'walk', vel: { x: speed, y: 0, z: 0 } }, FIXED_DT);
      }
      expect(Math.abs(r.yaw)).toBeGreaterThan(1.4);
      const { sword, offhand } = r.parts;
      const active = comboIndex === 1 ? offhand : sword;
      expect(active.matrixWorld.elements[9]).toBeLessThan(0);
      r.pose(
        { ...v, anim: 'windup', telegraph: 'slash', telegraphCommitted: true, attackPhase: 'startup', comboIndex },
        FIXED_DT,
      );
      expect(r.yaw).toBeCloseTo(v.yaw);
      expect(active.matrixWorld.elements[9]).toBeGreaterThan(0.3);
      expect((active === sword ? offhand : sword).matrixWorld.elements[9]).toBeLessThan(0);
    }
    r.dispose();
  });
  it('pivots the King over a support foot at creep speed and carries the hips through a single walking tick', () => {
    const r = new Rig(library, 'shogun', 'banditKing');
    const v: CharacterView = { ...hero(), kind: 'shogun', boss: 'banditKing', height: 2.6 };
    const { hips, footL, footR, sword, offhand } = r.parts;
    const up = new T.Vector3(0, 1, 0);
    const world = (node: T.Object3D) =>
      new T.Vector3().setFromMatrixPosition(node.matrixWorld).applyAxisAngle(up, r.yaw).add(v.pos);
    let raised = 0;
    r.pose(v, FIXED_DT);
    for (let i = 0; i < 8; i++) {
      const l = world(footL),
        right = world(footR);
      v.pos.x += 0.45 * FIXED_DT;
      v.yaw += 12 * FIXED_DT;
      r.pose({ ...v, vel: { x: 0.45, y: 0, z: 0 } }, FIXED_DT);
      expect(r.yaw).toBeCloseTo(v.yaw);
      expect(Math.min(l.distanceTo(world(footL)), right.distanceTo(world(footR)))).toBeLessThan(0.003);
      raised = Math.max(raised, world(footL).y, world(footR).y);
      expect(Math.max(sword.matrixWorld.elements[9], offhand.matrixWorld.elements[9])).toBeLessThan(0);
    }
    expect(raised).toBeGreaterThan(0.1);
    // An interrupted close: the guard is still replanting when the motor
    // briefly publishes walk, then commits to a slash on the next frame.
    const before = world(hips);
    v.pos.x += 0.009;
    r.pose({ ...v, anim: 'walk', vel: { x: 0.54, y: 0, z: 0 } }, FIXED_DT);
    const walk = world(hips);
    r.pose({ ...v, anim: 'windup', telegraph: 'slash' }, FIXED_DT);
    expect(before.distanceTo(walk)).toBeLessThan(0.1);
    expect(walk.distanceTo(world(hips))).toBeLessThan(0.1);
    r.dispose();
  });
  it('holds the Bandit King’s moving contacts around a curved 17 m/s charge', () => {
    const r = new Rig(library, 'shogun', 'banditKing');
    const v: CharacterView = { ...hero(), kind: 'shogun', boss: 'banditKing', height: 2.6, anim: 'rush' };
    const up = new T.Vector3(0, 1, 0),
      last = [new T.Vector3(), new T.Vector3()],
      plants = [0, 0];
    for (let i = 0; i < 49; i++) {
      v.yaw += 0.01;
      v.animProgress = i / 49;
      v.pos.x += 17 * FIXED_DT * Math.sin(v.yaw);
      v.pos.z += 17 * FIXED_DT * Math.cos(v.yaw);
      r.pose(v, FIXED_DT);
      for (const [j, toe] of [r.parts.footL, r.parts.footR].entries()) {
        const p = new T.Vector3().setFromMatrixPosition(toe.matrixWorld).applyAxisAngle(up, r.yaw).add(v.pos);
        if (i && p.y < 0.03 && last[j].y < 0.03) {
          expect(last[j].distanceTo(p)).toBeLessThan(0.001);
          plants[j]++;
        }
        last[j].copy(p);
      }
    }
    expect(Math.min(...plants)).toBeGreaterThan(5);
    r.dispose();
  });
  it('keeps King fur rooted and inextensible through turns, charge, hacks, landing and rage', () => {
    const r = new Rig(library, 'shogun', 'banditKing'),
      fur = new Pelt();
    const v: CharacterView = { ...hero(), kind: 'shogun', boss: 'banditKing', height: 2.6 };
    const pos = fur.geometry.getAttribute('position').array;
    let stretch = 0,
      frame = 0;
    const root = new T.Vector3(),
      tip = new T.Vector3();
    for (const a of ['idle', 'walk', 'rush', 'attack', 'slam', 'recover', 'idle'] as const) {
      v.anim = a;
      v.grounded = a !== 'slam';
      if (a === 'idle' && frame) v.hp = 0.2 * v.maxHp;
      for (let j = 0; j < 24; j++) {
        v.animProgress = j / 24;
        v.animTime = j * FIXED_DT;
        if (a === 'walk') v.yaw += 0.08;
        r.pose(v, FIXED_DT);
        fur.update(r, v, FIXED_DT, frame++ * FIXED_DT);
        root.setFromMatrixPosition(r.parts.neck.matrixWorld);
        root.z -= 0.095;
        for (const lock of fur.locks) {
          const nodes = lock.nodes;
          stretch = Math.max(stretch, tip.subVectors(nodes[0].p, nodes[0].rest).distanceTo(root));
          for (let i = 1; i < nodes.length; i++)
            stretch = Math.max(stretch, Math.abs(nodes[i].p.distanceTo(nodes[i - 1].p) - nodes[i].length));
        }
      }
    }
    expect(stretch).toBeLessThan(1e-6);
    expect(fur.geometry.getAttribute('position').array).toBe(pos);
    expect(pos.every(Number.isFinite)).toBe(true);
    const frozen = pos.slice();
    fur.update(r, v, 0, frame * FIXED_DT);
    expect(pos).toEqual(frozen);
    fur.geometry.dispose();
    r.dispose();
  });
  it('samples the visible striking hand in world space from the costume shader and jab skeleton', async () => {
    const renderer = new InkCharacterRenderer(),
      scene = new T.Scene(),
      events = new EventBus<GameEvents>();
    renderer.init(scene);
    await renderer.ready;
    renderer.attach(events);
    const tips = scene.userData.weaponTips;
    const v: CharacterView = {
      ...hero(),
      id: 27,
      kind: 'ninja',
      anim: 'attack',
      animTime: 0.08,
      animProgress: 0.48,
      yaw: -1.38,
      pos: { x: -11, y: 3, z: 7 },
    };
    const check = (costume: Partial<CharacterView>, joint: Joint, y: number, z: number) => {
      const view = { ...v, ...costume };
      renderer.sync([view], FIXED_DT, 8);
      const root = scene.getObjectByName(view.kind)!;
      const sockets = (root.children[0] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>).material.uniforms.sockets.value;
      const expected = (key: Joint, y = 0, z = 0) =>
        root.localToWorld(new T.Vector3(0, y, z).applyMatrix4(sockets[joints.indexOf(key)]));
      const { grip, tip, time, weapon } = tips.get(v.id);
      expect(time).toBe(8);
      expect(weapon).toBe(joint === 'offhand' ? 1 : 0);
      expect(grip.distanceTo(expected(view.boss === 'hollowRonin' ? 'arrow' : joint))).toBeLessThan(1e-6);
      expect(tip.distanceTo(expected(joint, y, z))).toBeLessThan(1e-6);
    };
    check({}, 'sword', -0.122, 1.059);
    check({ ninjaClass: 'phantom' }, 'sword', -0.122, 1.059);
    check({ ninjaClass: 'wisp' }, 'sword', -0.059, 1.064);
    check({ ninjaClass: 'bandit' }, 'sword', 0.292, 1.106);
    check({ ninjaClass: 'heavy', guard: 'heavy', height: 2.05 }, 'sword', -0.122, 1.059);
    const boss = { kind: 'shogun', height: 2.5 } as const;
    check({ ...boss, boss: 'shogun' }, 'sword', 0, masterPointZ);
    check({ ...boss, boss: 'hollowRonin', anim: 'thrust' }, 'sword', -0.122, 1.059);
    check({ ...boss, boss: 'banditKing' }, 'sword', 0.259, 1.035);
    check({ ...boss, boss: 'banditKing', comboIndex: 1 }, 'offhand', 0.259, 1.035);
    check({ ...boss, boss: 'banditKing', comboIndex: 2 }, 'sword', 0.259, 1.035);
    const empress = { ...boss, boss: 'dragonEmpress' } as const;
    check({ ...empress, anim: 'windup' }, 'sword', 0.049, 0.208);
    // The first impact already advertises the next telegraph. The second
    // enters recovery, where the view has reset comboIndex to zero.
    for (const comboIndex of [0, 1]) {
      events.emit('swipe', {
        ownerId: v.id,
        pos: v.pos,
        dir: { x: 0, y: 0, z: 1 },
        planeNormal: { x: 0, y: 1, z: 0 },
        radius: 2,
        arc: 2,
        comboIndex,
        air: false,
      });
      if (!comboIndex) check({ ...empress, anim: 'windup', comboIndex: 1 }, 'sword', 0.049, 0.208);
      check(
        { ...empress, anim: comboIndex ? 'recover' : 'attack', comboIndex: 1 - comboIndex },
        comboIndex ? 'offhand' : 'sword',
        0.049,
        0.208,
      );
    }
    check({ ...empress, anim: 'windup' }, 'sword', 0.049, 0.208);
    renderer.sync([{ ...v, ninjaClass: 'archer' }], FIXED_DT, 9);
    expect(tips.get(v.id).weapon).toBe(0);
    const archer = scene.getObjectByName('ninja')!;
    const skin = archer.getObjectByProperty('isSkinnedMesh', true) as T.SkinnedMesh;
    const bone = (name: string) =>
      archer.localToWorld(new T.Vector3().setFromMatrixPosition(skin.skeleton.getBoneByName(name)!.matrixWorld));
    expect(tips.get(v.id).grip.distanceTo(bone('hand_r'))).toBeLessThan(1e-6);
    expect(tips.get(v.id).tip.distanceTo(bone('middle_02_r'))).toBeLessThan(1e-6);
    renderer.sync([{ ...v, ninjaClass: 'archer', anim: 'bowDraw' }], FIXED_DT, 10);
    expect(tips.size).toBe(0);
    renderer.dispose();
  });

  it('recycles independent enemy tips and clears them on hide, replacement, retirement and disposal', async () => {
    const renderer = new InkCharacterRenderer(),
      scene = new T.Scene();
    renderer.init(scene);
    await renderer.ready;
    const v: CharacterView = { ...hero(), kind: 'ninja', id: 2, anim: 'attack' };
    const other = { ...v, id: 3 };
    renderer.sync([hero(), v, other], FIXED_DT, 1);
    const tips = scene.userData.weaponTips;
    expect(tips.size).toBe(2);
    const socket = tips.get(v.id),
      { grip, tip } = socket;
    expect(tip).not.toBe(tips.get(other.id).tip);
    const initial = tip.clone();
    renderer.sync(
      [
        { ...v, pos: { x: 4, y: 0, z: 2 } },
        { ...other, presence: 0 },
      ],
      FIXED_DT,
      2,
    );
    expect(tips.size).toBe(1);
    expect(tips.get(v.id)).toBe(socket);
    expect(socket.time).toBe(2);
    expect(socket.grip).toBe(grip);
    expect(socket.tip).toBe(tip);
    expect(initial.distanceTo(tip)).toBeGreaterThan(3);
    renderer.sync([{ ...hero(), id: v.id }, other], FIXED_DT, 3);
    expect(tips.has(v.id)).toBe(false);
    renderer.sync([], 0, 3);
    expect(tips.size).toBe(0);
    renderer.sync([v], FIXED_DT, 4);
    expect(scene.userData.weaponTips).toBe(tips);
    expect(tips.has(v.id)).toBe(true);
    renderer.dispose();
    expect(tips.size).toBe(0);
    expect(scene.userData.weaponTips).toBeUndefined();
  });

  it('passes the King’s held blade centre and orientation into the projectile', async () => {
    const renderer = new InkCharacterRenderer(),
      scene = new T.Scene();
    renderer.init(scene);
    await renderer.ready;
    const v: CharacterView = {
      ...hero(),
      kind: 'shogun',
      boss: 'banditKing',
      height: 2.6,
      anim: 'windup',
      telegraph: 'throw',
      yaw: 0.8,
    };
    for (let i = 0; i < 42; i++) {
      v.animTime = i * FIXED_DT;
      v.animProgress = i / 42;
      renderer.sync([v], FIXED_DT, v.animTime);
    }
    const obj = scene.getObjectByName('shogun')!;
    const mat = (obj.children[0] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>).material;
    const held = new T.Matrix4().multiplyMatrices(
      new T.Matrix4().makeRotationY(v.yaw),
      mat.uniforms.sockets.value[joints.indexOf('sword')],
    );
    const vel = new T.Vector3(Math.sin(v.yaw), 0, Math.cos(v.yaw)),
      pos = vel.clone().multiplyScalar(0.9);
    pos.y = 2;
    expect(new T.Vector3(0, 0.068, 0.54).applyMatrix4(held).distanceTo(pos)).toBeLessThan(0.04);
    v.anim = 'throw';
    v.telegraph = undefined;
    v.animTime = v.animProgress = 0;
    renderer.sync([v], FIXED_DT, 0.7);
    pos.addScaledVector(vel, 20 * FIXED_DT);
    renderer.syncProjectiles(
      [{ kind: 'cleaver', id: 2, owner: 'enemy', vel, pos, spin: 0, stuck: false }],
      FIXED_DT,
      0.7,
    );
    const axe = scene.children[scene.children.length - 1].children[0];
    const turn = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().extractRotation(held));
    expect(turn.angleTo(axe.getWorldQuaternion(new T.Quaternion()))).toBeLessThan(0.001);
    expect(
      axe.getWorldPosition(new T.Vector3()).distanceTo(new T.Vector3(0, 0.068, 0.54).applyMatrix4(held)),
    ).toBeLessThan(0.001);
    pos.addScaledVector(vel, 2.4);
    renderer.syncProjectiles(
      [{ kind: 'cleaver', id: 2, owner: 'enemy', vel, pos, spin: 0, stuck: false }],
      FIXED_DT,
      0.82,
    );
    expect(axe.getWorldPosition(new T.Vector3()).distanceTo(pos)).toBeLessThan(0.001);
    renderer.dispose();
  });
  it('keeps both cleavers in their own hands and releases only the thrown one', () => {
    const r = new Rig(library, 'shogun', 'banditKing');
    const v: CharacterView = { ...hero(), kind: 'shogun', boss: 'banditKing', height: 2.6 };
    for (const a of ['idle', 'windup', 'rush', 'attack', 'jump', 'slam', 'throw'] as const) {
      v.anim = a;
      v.telegraph = a === 'windup' ? 'rush' : undefined;
      for (let i = 0; i <= 8; i++) {
        v.animProgress = i / 8;
        r.pose(v, FIXED_DT);
        for (const [weapon, hand] of [
          ['sword', 'handR'],
          ['offhand', 'handL'],
        ] as const) {
          const m = r.parts[weapon].matrixWorld;
          if (a === 'throw' && weapon === 'sword') expect(m.determinant()).toBe(0);
          else
            expect(
              new T.Vector3()
                .setFromMatrixPosition(m)
                .distanceTo(new T.Vector3().setFromMatrixPosition(r.parts[hand].matrixWorld)),
            ).toBeCloseTo(0.06, 2);
        }
      }
    }
    r.dispose();
  });
  it.each(['player', 'dragonEmpress', 'shogun'] as const)(
    'raises both hands for %s fire and leaves height to mechanics',
    (role) => {
      const boss = role === 'player' ? undefined : role;
      const kind = boss ? 'shogun' : 'player';
      const r = new Rig(library, kind, boss);
      const v: CharacterView = {
        ...hero(),
        kind,
        boss,
        anim: 'levitate',
        grounded: false,
        height: role === 'shogun' ? 2 : 1.8,
        animTime: 1.35,
        animProgress: 0.85,
      };
      for (let i = 0; i < 16; i++) r.pose(v, FIXED_DT);
      const wrist = r.parts.handL.matrixWorld.elements,
        y = wrist[13];
      expect(Math.min(y, r.parts.handR.matrixWorld.elements[13])).toBeGreaterThan(1.25);
      expect(Math.abs(r.parts.footL.matrixWorld.elements[13] - r.parts.footR.matrixWorld.elements[13])).toBeGreaterThan(
        0.14,
      );
      if (role === 'dragonEmpress') {
        const palm = new T.Vector3(0, 0.035, 0.06).applyMatrix4(r.parts.sword.matrixWorld);
        expect(palm.distanceTo(new T.Vector3(-0.407, 1.549, 0.368))).toBeLessThan(0.025);
        v.animProgress = 0;
        r.pose(v, FIXED_DT);
        expect(new T.Vector3(0, 0.035, 0.06).applyMatrix4(r.parts.sword.matrixWorld).distanceTo(palm)).toBeLessThan(
          0.01,
        );
        expect(r.silks!.lift).toBe(1);
      }
      const z = wrist[14];
      v.pos.y = 2.5;
      r.pose(v, FIXED_DT);
      expect(wrist[13]).toBeCloseTo(y, 4);
      v.anim = 'cast';
      v.animProgress = 0.43;
      r.pose(v, FIXED_DT);
      expect(wrist[14]).toBeGreaterThan(z + 0.06);
      expect(v.pos.y).toBe(2.5);
      expect(r.parts.sword.matrixWorld.determinant() > 0).toBe(role === 'dragonEmpress');
      r.dispose();
    },
  );
  it('keeps the Ronin in a wide low guard, then draws clear of the sheath on the iai dash', () => {
    const rig = new Rig(library, 'shogun', 'hollowRonin');
    const v: CharacterView = { ...hero(), kind: 'shogun', boss: 'hollowRonin', height: 1.85 };
    const { footL, footR, sword, handR } = rig.parts;
    const tip = () => new T.Vector3(0, -0.122, 1.059).applyMatrix4(sword.matrixWorld);
    rig.pose(v, FIXED_DT);
    expect(footL.matrixWorld.elements[12] - footR.matrixWorld.elements[12]).toBeGreaterThan(0.74);
    expect(tip().y).toBeGreaterThan(0);
    expect(tip().y).toBeLessThan(handR.matrixWorld.elements[13]);
    v.anim = 'windup';
    v.telegraph = 'rush';
    v.animProgress = 0.65;
    rig.pose(v, FIXED_DT);
    const atHip = tip();
    expect(sword.matrixWorld.determinant()).toBe(0);
    v.anim = 'thrust';
    v.telegraph = undefined;
    v.animProgress = 0.71;
    rig.pose(v, FIXED_DT);
    expect(tip().distanceTo(atHip)).toBeGreaterThan(1);
    expect(
      new T.Vector3()
        .setFromMatrixPosition(handR.matrixWorld)
        .distanceTo(new T.Vector3().setFromMatrixPosition(sword.matrixWorld)),
    ).toBeLessThan(0.061);
    rig.dispose();
  });
  it('keeps the armoured Heavy and the temple scabbard separate when a spawn ID is reused', async () => {
    const renderer = new InkCharacterRenderer(),
      scene = new T.Scene();
    renderer.init(scene);
    await renderer.ready;
    const costume = (v: CharacterView) => {
      renderer.sync([v], FIXED_DT, 0);
      return (scene.getObjectByName(v.kind)!.children[0] as T.Mesh).geometry;
    };
    const heavy: CharacterView = { ...hero(), kind: 'ninja', ninjaClass: 'heavy', height: 2.05, guard: 'heavy' };
    const master: CharacterView = { ...hero(), kind: 'shogun', boss: 'shogun', height: 2.5 };
    const iron = costume(heavy);
    expect(costume({ ...heavy, guard: undefined })).not.toBe(iron);
    const temple = costume(master);
    expect(temple).not.toBe(iron);
    expect(costume({ ...master, height: 2 })).not.toBe(temple);
    expect(costume(master)).toBe(temple);
    expect(costume(heavy)).toBe(iron);
    renderer.dispose();
  });
  it('re-dyes the same Ronin under the portal, never on the outgoing half-health flash', async () => {
    const renderer = new InkCharacterRenderer(),
      scene = new T.Scene();
    renderer.init(scene);
    await renderer.ready;
    const v: CharacterView = { ...hero(), kind: 'shogun', boss: 'hollowRonin', height: 1.85 };
    renderer.sync([v], FIXED_DT, 0);
    const root = scene.getObjectByName('shogun')!;
    const mesh = root.children[0] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
    const { geometry, material } = mesh;
    const { secondHalf, spectral } = material.uniforms;
    const hull = root.children[1] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
    expect(hull.material.uniforms.secondHalf).toBe(secondHalf);
    expect(secondHalf.value).toBe(0);
    v.anim = 'portal';
    v.secondHalf = true;
    for (let i = 0; i <= 60; i++) {
      v.presence = Math.max(0, 1 - i / 18, (i - 54) / 6);
      renderer.sync([v], FIXED_DT, (i + 1) * FIXED_DT);
      expect(root.visible).toBe(v.presence > 0);
      expect(secondHalf.value).toBe(i < 18 ? 0 : 1);
    }
    v.anim = 'attack';
    v.exposed = true;
    renderer.sync([v], FIXED_DT, 1.1);
    expect(secondHalf.value).toBe(1);
    expect(spectral.value).toBe(0);
    expect(scene.getObjectByName('shogun')).toBe(root);
    expect(mesh.geometry).toBe(geometry);
    expect(mesh.material).toBe(material);
    v.secondHalf = undefined;
    renderer.sync([v], FIXED_DT, 1.2);
    expect(secondHalf.value).toBe(0);
    // At low cadence the first rising sample can follow a fading one.
    v.secondHalf = true;
    v.presence = 0.18;
    renderer.sync([v], FIXED_DT, 1.3);
    expect(secondHalf.value).toBe(0);
    v.presence = 0.4;
    renderer.sync([v], FIXED_DT, 2);
    expect(secondHalf.value).toBe(1);
    renderer.dispose();
  });
  it('changes boss on recycled IDs, turns the exposed Ronin solid and restores the portal', async () => {
    const renderer = new InkCharacterRenderer(),
      scene = new T.Scene();
    renderer.init(scene);
    await renderer.ready;
    const v: CharacterView = { ...hero(), kind: 'shogun', height: 1.85 };
    let previous;
    for (const boss of [undefined, 'shogun', 'banditKing', 'dragonEmpress', 'hollowRonin'] as const) {
      v.boss = boss;
      renderer.sync([v], FIXED_DT, 0);
      const o = scene.getObjectByName('shogun')!;
      expect(o).not.toBe(previous);
      previous = o;
    }
    v.anim = 'shadowStep';
    for (const p of [1, 0.42, 0, 0.22, 1]) {
      v.presence = p;
      v.exposed = p === 1;
      renderer.sync([v], FIXED_DT, p);
      expect(scene.children.every((o) => o.visible === p > 0)).toBe(true);
      const root = scene.getObjectByName('shogun')!;
      const m = (root.children[0] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>).material;
      expect(m.uniforms.spectral.value).toBe(v.exposed ? 0 : 1);
      expect(m.uniforms.presence.value).toBe(p);
    }
    renderer.dispose();
  });
  it('removes stale IDs, handles kind changes, and disposes all scene objects', async () => {
    const renderer = new InkCharacterRenderer(),
      scene = new T.Scene(),
      v = hero();
    renderer.init(scene);
    await renderer.ready;
    renderer.sync([v, { ...v, id: 2, kind: 'shogun' }], 0.016, 0);
    renderer.sync([{ ...v, kind: 'ninja' }], 0.016, 0.016);
    expect(scene.children.length).toBe(2);
    expect(scene.getObjectByName('ninja')).toBeDefined();
    const star = {
      id: 3,
      kind: 'shuriken' as const,
      owner: 'player' as const,
      pos: v.pos,
      vel: v.vel,
      spin: 4,
      stuck: false,
    };
    renderer.syncProjectiles([star], 0, 0);
    const shape = scene.children[2].children[0] as T.Mesh;
    const { geometry, material } = shape;
    renderer.syncProjectiles([{ ...star, kind: 'kunai', owner: 'enemy', stuck: true }], 0, 0);
    expect(shape.geometry).not.toBe(geometry);
    expect(shape.material).not.toBe(material);
    renderer.syncProjectiles(
      [{ ...star, kind: 'arrow', owner: 'enemy', vel: { x: 0.0006, y: -0.0008, z: 0 }, stuck: true }],
      0,
      0,
    );
    const direction = shape.getWorldDirection(new T.Vector3());
    expect(direction.distanceTo(new T.Vector3(0.6, -0.8, 0))).toBeLessThan(1e-6);
    expect(shape.rotation.z).toBe(0);
    shape.geometry.computeBoundingBox();
    expect(shape.geometry.boundingBox!.min.z).toBeLessThan(-0.85);
    expect(shape.geometry.boundingBox!.max.z).toBeCloseTo(0, 1);
    expect(scene.children[2].children[1].visible).toBe(false);
    expect(scene.children.length).toBe(3);
    renderer.syncProjectiles([{ ...star, kind: 'cleaver' }], 0, 0);
    expect(shape.rotation.x).toBe(star.spin);
    expect(shape.geometry.getAttribute('color')).toBeDefined();
    // Combat currently advances spin only for stars. Even a zero-spin
    // cleaver approaching along the camera axis must show a broad face.
    const axe = { ...star, kind: 'cleaver' as const, owner: 'enemy' as const, spin: 0, vel: { x: 0, y: 0, z: 20 } };
    const edge = shape.geometry;
    let turn = shape.rotation.x;
    for (let tick = 1; tick <= 12; tick++) {
      renderer.syncProjectiles([axe], FIXED_DT, tick * FIXED_DT);
      expect(shape.geometry).toBe(edge);
      expect(shape.rotation.x).not.toBe(turn);
      turn = shape.rotation.x;
      shape.updateWorldMatrix(true, false);
      const silhouette = new T.Box3().setFromObject(shape, true).getSize(new T.Vector3());
      expect(Math.max(silhouette.x, silhouette.y)).toBeGreaterThan(0.67);
    }
    renderer.syncProjectiles([{ ...star, kind: 'fireBolt' }], 0, 0);
    expect(scene.children.length).toBe(2);
    renderer.syncProjectiles([], 0, 0);
    expect(scene.children.length).toBe(2);
    renderer.dispose();
    expect(scene.children.length).toBe(0);
  });
});
