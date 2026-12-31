import * as T from 'three';
import { look } from '../look/state';
import {bracken} from './bracken';
import {clock,drift,fullLight} from './dawn';
import { chaseSight, GHOST_LAYER, Sight } from '../ink/sight';
import { LooseCover } from './looseCover';
import { gorgeBanks, withNib } from '../ink/nib';
import { reedBeds, riverMouths } from './confluence';
import { FindStones } from './hiddenStar';
import { tributaries } from './tributary';
import { alarmPapers } from './alarmPapers';
import { BehindHills } from './behindHills';
import { CoarseGround } from './coarseGround';
import { drinkingWells } from './drinkingWell';
import type { BattleView, CharacterView, GameEvents, Level, ProjectileView, Solid, WorldRenderer } from '../../core/contract';
import type { EventBus } from '../../core/events';
import type { Box3, Vec3 } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import { contact } from './contact';
import { groundWashes } from './groundWashes';
import { courtCourses } from './courtCoping';
import { cemetery, cemeterySolids } from './cemetery';
import { mausoleum } from './cemetery/mausoleum';
import { stoneCrossing } from './collapsedBridge';
import { isMemorial, mourners } from './cemetery/mourners';
import { GRAVEYARD, GRAVEYARD_HOLLOW as hollow, GRAVEYARD_OVAL } from '../../world/journey/mournersOn';
import { shrineFog } from './cemetery/fog';
import { WalkingPaths } from './paths';
import { bridgeBorders } from './gateBridge';
import { caneBarrier } from './forestLoop';
import { huntFloor, plantFloor, snowFloor } from './forestFloor';
import { forestCanes } from './forestCanes';
import { screenD5 } from './caveCanes';
import { winterCave } from './winterCave';
import { keepRooms } from './keepRooms';
import { gardenTunnel } from './gardenTunnel';
import { hillsideCull, hillsideEnd, looseSlope, mountainside, woodsMode } from './mountainside';
import type { BankMesh } from './hillsideWood';
import { trodden } from './trodden';
import { forestWay } from './furrow';
import { snowBanks } from './snowBanks';
import { SnowTracks } from './snowTracks';
import type { GardenSeasons } from './gardenSeasons';
import type * as GardenBundle from './gardenBundle';
import { forestReeds } from './forestReeds';
import { isCrag } from './snowCrag';
import { gateBridge, naturalRock, outcrops, rockJoints } from './forms';
import { moatCulvert } from './moatCulvert';
import { tunnelMouths, type Mouth, tunnelRoof } from './tunnelMouth';
import { escarpments } from './escarpment';
import { moatBanks } from './moatBanks';
import { moatShingle } from './moatShingle';
import { scarpShade } from './scarpShade';
import { shadowSheet } from './shadowSheet';
import { courtWash, undergrowth } from './valley';
import { dragonSeal } from './empress';
import { palaceRim } from './palaceRim';
import { firstBridge } from './firstBridge';
import { winterBridges } from './winterBridges';
import { timberBridges } from './timberBridges';
import { paperLamps } from './paperLamps';
import { Pond, stillWater } from './pond';
import { MirrorSight } from './mirrorSight';
import { Koi } from './koi';
import { cobbleBridges } from './cobbleBridge';
import { sprayWalled, waterfall } from './falls';
import { inkCaches, Waymarks } from './waymarks';
import { isPortalPost, matchingPost, portalPosts } from './portal';
import { treeSight } from './foliageFade';
import { SwingGate } from './gate';
import type { SealSeason } from './gardenSeal';
import { courtStands } from '../../world/journey/palace/courtData';
import { SealedRooms } from './sealedRoom';
import { CourtBars } from './palaceGates';
import { VillageGates } from './villageGates';
import { drawSakuraGates, gateLayout } from './sakuraGates';
import { forecourt, paving } from './forecourt';
import { drillYard } from './drillYard';
import { audienceHall } from './audienceHall';
import { kingWall } from './kingWall';
import { watchCliff, watchTower } from './watchTower';
import { watchWheel } from './watchWheel';
import { sakuraWatch } from './sakuraWatch';
import { bellMarker, FortRites } from './shrine';
import { readForest } from './nature';
import { atStandstill, moved } from '../../perf/standstill';
import { terrainBlocks } from './tiles';
import { packGround } from './packed';
import { Village, runFaces, villageDecor, villageSolid } from './village';
import { stablePieces, drawStables } from './stables';
import { forgeFire } from './forge';
import { paddies, plantRice, terraceWash } from './paddies';
import { Grove, upright } from './grove';
import { onAutumnBank } from './foliage';
import { campfireCherry, cherryCarpet } from './campfireCherry';
import { denCarpet, denMaple, watchLitter } from './denMaple';
import { denWay, pressedGrass } from './denWay';
import { STRETCH_OF } from '../../world/stretchRecord';
import { trunkBaseRadius } from '../../world/trunks';
import { Stem, StemBatches, SHADOW_LAYER } from './stems';
import { casterIndex, castWith } from './shadowCasters';
import { oneCopy, sendPictureOnce } from './oneCopy';
import { ground, inkField, riverMeshes, snowLip, washMaterial } from './pigment';
import { cutPool } from './waterline';
import { farGround } from './ground';
import { onHill } from './cragHill';
import { lowerRim } from './farRibs';
import { breakRock, toneRock } from './brokenRock';
import { mapleLeaves } from './leaves';
import { tollBanks, tollCrossing } from './toll';
import { fordShingle, litter, verge } from './verge';
import { isShoot, youngCane, mixedDrifts } from './youngCane';
import { campfires, sakuraCamp } from './campfire';
import { shogunCourt } from './shogunCourt';
import { courtFloor } from './courtFloor';
import { ambushRustle } from './rustle';
import { snowAt } from '../../core/snow';
import { createInkMaterial } from '../ink/material';
import { vineRoutes, vines } from './vines';
import { townWall } from './townWall';
import { forkBridge } from './forkBridge';
import { mountains, rearValley, skydome, mist, surveyFog } from './sky';
import { clearElevation, wetWash } from './wetWash';

type Garden=typeof GardenBundle;

/** What the court's bars and the village's gates go by (palaceGates.ts, villageGates.ts). */
/** ms the building of the world goes on before it lets the page answer once. */
const BUILD_SLICE = 24;
/** Lets clicks and pictures through. No timer: in a tab behind others one takes a second. */
const breath = () => new Promise<void>((go) => {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => { port1.close(); go(); };
  port2.postMessage(0);
});
const GATE_NEWS = ['barredGate', 'barredGateShut', 'hidingSign', 'worldReset'] as const;

export class InkWorldRenderer implements WorldRenderer {
  private root = new T.Group();
  private memorial?:ReturnType<typeof mourners>;
  private forest?: { meshes: T.InstancedMesh[]; dispose(): void };
  private readonly sight=new Sight();
  private canes?:ReturnType<typeof forestCanes>;
  private readonly loose=new LooseCover();
  private sky?: T.Mesh;
  private clouds?: ReturnType<typeof wetWash>;
  private updateFog?: ReturnType<typeof surveyFog>;
  private grove?: Grove;
  private readonly coverListeners:(()=>void)[]=[];
  private village?: Village;
  private villageGates?: VillageGates;
  private bars?: CourtBars;
  private stables: T.Mesh[] = [];
  private opening?:ReturnType<typeof drift>[];
  private slopes:{group:T.Group;bounds:T.Box3;bank:BankMesh}[]=[];
  private tracks?: SnowTracks;
  private seasons?: GardenSeasons;
  private seal?: ReturnType<Garden['gardenSeal']>;
  private gardenCues?: GardenBundle.GardenCues;
  private mapleScreens?: NonNullable<ReturnType<Garden['mapleHall']>>['paper'];
  private guardian?: ReturnType<Garden['waterGuardian']>;
  private gardenTrees?: (eye:T.Vector3,dt:number,actors?:readonly CharacterView[])=>void;
  private gardenShake?: GardenBundle.GardenShake;
  private snowBanks?: ReturnType<typeof snowBanks>;
  private hearth?: ReturnType<typeof campfires>;
  private rustle?: ReturnType<typeof ambushRustle>;
  private papers?: ReturnType<typeof alarmPapers>;
  private mistBed?: ReturnType<typeof shrineFog>;
  private leaves?: ReturnType<typeof mapleLeaves>;
  private stems?: StemBatches;
  private formMaterial: T.ShaderMaterial | null = null;
  private cover: T.Box3[] = [];
  private gates = new Map<number, SwingGate>();
  private sealed?: SealedRooms;
  private keepVisible?: (eye:T.Vector3,actors?:readonly CharacterView[])=>void;
  private gardenView?: GardenBundle.GardenView;
  private wells?: ReturnType<typeof drinkingWells>;
  private finds?: FindStones;
  private patio?: ReturnType<typeof forecourt>;
  private rites?: FortRites;
  private unbindCaches?: () => void;
  private sun?: T.DirectionalLight;
  private sunOffset = new T.Vector3();
  private animated: T.ShaderMaterial[] = [];
  private rubble: T.Mesh[] = [];
  /** The building batches no hill may hide are drawn, the others not. */
  private hills?: BehindHills;
  private valleys?: BehindHills;
  private coarse?: CoarseGround;
  /** The figures ask it (characters/index.ts), through the scene. */
  private standing?: BehindHills;
  private ponds: Pond[] = [];
  private mirrorSight?: MirrorSight;
  /** The ground tiles the ponds mirror: views into the drawn blocks. */
  private banks: T.BufferGeometry[] = [];
  private koi?: Koi;
  private renderer?: T.WebGLRenderer;
  private detailPairs: { near: T.Mesh; far: T.Mesh; bounds: T.Box3 }[] = [];
  private wheel?: ReturnType<typeof watchWheel>;
  private restore?: () => void;
  /** GPU warm-up waits for this level’s forest and hall decoration. */
  ready: Promise<void> = Promise.resolve();
  /** Defined only when courtStands(level): resolves once the lazy gardenBundle chunk is downloaded and built (retried once on failure). */
  gardenChunk?: Promise<void>;
  protected loadGarden: () => Promise<Garden> = () => import('./gardenBundle');
  private forestLoad?: AbortController;

  /** Only while the garden's drawing is on its way. The game may already open a gate: keep each part's last cue. */
  private arriving?: { load: AbortController; cues: Map<string, () => void>; /** Once the building has begun: the rest of it in one go. */ finish?: () => void };

  /** Without the court the scene stands when this returns. With it, the drawing is downloaded first (gardenBundle.ts)
   * and the whole scene is built within `ready`, so the boot veil and the GPU warm-up wait for it. */
  init(level: Level, scene: T.Scene, renderer: T.WebGLRenderer, events?: EventBus<GameEvents>, eventTime?: () => number) {
    this.dispose();
    if (!courtStands(level)) { for (const _ of this.withHill(level, level.solids, this.buildScene(level, undefined, scene, renderer, events, eventTime))); return; }
    const load = new AbortController(), { signal } = load, cues = new Map<string, () => void>();
    // (the level as it stands at this call: the game has the garden's doors in it for no longer than that, main.ts)
    const solids = [...level.solids];
    // What the gates are told meanwhile, in order: whoever starts to listen in the late build hears it then (a gate drawn shut that stands open).
    const missed: [string, unknown][] = [];
    const deaf = GATE_NEWS.map((kind) => events?.on(kind, (e) => void missed.push([kind, e])));
    signal.addEventListener('abort', () => deaf.forEach((off) => off?.()), { once: true });
    this.arriving = { load, cues };
    // Take the world's place in the scene now, ahead of the characters and effects as ever.
    scene.add(this.root);
    const cancelled = new Promise<never>((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
    const fetchWithRetry = (): Promise<Garden> =>
      this.loadGarden().catch((err) => {
        if (signal.aborted) throw err;
        return new Promise<void>((r) => setTimeout(r, 300)).then(() => {
          signal.throwIfAborted();
          return this.loadGarden();
        });
      });
    const built: Promise<{ ready: Promise<void> }> = Promise.race([fetchWithRetry(), cancelled]).then(async gardenArt => {
      signal.throwIfAborted();
      // Whoever starts to listen in the build hears from its end on, and first what the gates were told until then.
      const late: { kind: string; heard: (e: never) => void; off?: () => void }[] = [];
      let stands = false;
      const bus = events && Object.assign(Object.create(events) as EventBus<GameEvents>, {
        on: ((kind, heard) => {
          if (stands) return events.on(kind, heard);
          const l: (typeof late)[number] = { kind, heard: heard as (e: never) => void };
          late.push(l);
          return () => { if (l.off) l.off(); else late.splice(late.indexOf(l), 1); };
        }) as EventBus<GameEvents>['on'],
      });
      // The build chains its own loads on `ready`. Give it one of its own: ours would wait for itself.
      let scenery: Promise<void> = Promise.resolve(), from = performance.now();
      const steps = this.withHill(level, solids, this.buildScene(level, gardenArt, scene, renderer, bus, eventTime));
      let done = false;
      const step = () => {
        this.ready = scenery;
        try { done = !!steps.next().done; } catch (e) { done = true; throw e; } finally { scenery = this.ready; this.ready = ready; }
      };
      if (this.arriving) this.arriving.finish = () => { while (!done) step(); };
      while (!done) {
        step();
        if (done || performance.now() - from < BUILD_SLICE) continue;
        await breath(); moved();
        signal.throwIfAborted();
        from = performance.now();
      }
      deaf.forEach((off) => off?.());
      this.arriving = undefined;
      stands = true;
      for (const l of late) l.off = events!.on(l.kind as keyof GameEvents, l.heard as never);
      for (const [kind, e] of missed) for (const l of [...late]) if (l.kind === kind) l.heard(e as never);
      for (const play of cues.values()) play();
      return { ready: scenery };
    });
    // (with the forest or its fallback, before the warm-up sends anything)
    const ready: Promise<void> = this.ready = built.then(scene => scene.ready.finally(() => {
      // (the ponds' mirrors draw some of the same shapes in scenes of their own)
      if (!signal.aborted) for (const scenery of [this.root, ...this.warmExtras().map(({ scene }) => scene)]) oneCopy(scenery, renderer);
    }));
    void ready.catch(() => {}); // (a failed forest has its own warning and fallback in buildScene)
    this.gardenChunk = built.then(() => {});
    void this.gardenChunk.catch(() => {}); // handled fatally by main.ts awaitGardenChunk()
  }

  /** Builds with these solids, and with what grows on the crag at the height its hill is drawn; the level gets its own back. */
  private *withHill(level: Level, solids: readonly Solid[], build: Generator<void, void, void>): Generator<void, void, void> {
    let drawn: Pick<Level, 'solids' | 'decor'> = onHill(level, solids);
    for (let done = false; !done;) {
      // (for one step of the building at a time: in a pause the game has the level as it is)
      const { solids: now, decor: grown } = level;
      Object.assign(level, drawn);
      try { done = !!build.next().done; } finally {
        drawn = { solids: level.solids, decor: level.decor };
        level.solids = now; level.decor = grown;
      }
      if (!done) yield;
    }
  }

  /** Now, or as soon as the scene stands. */
  private cue(part: string, play: () => void) {
    if (this.arriving) this.arriving.cues.set(part, play); else play();
  }

  /** `yield`: a place to pause, for whoever builds behind the loading screen (a click there must not wait for seconds). */
  private *buildScene(level: Level, gardenArt: Garden | undefined, scene: T.Scene, renderer: T.WebGLRenderer, events?: EventBus<GameEvents>, eventTime?: () => number): Generator<void, void, void> {
    const b = level.backdrop, prevFog = scene.fog, prevBackground = scene.background;
    const shadows = renderer.shadowMap, enabled = shadows.enabled, type = shadows.type;
    this.restore = () => {
      gorgeBanks.delete(scene);
      scene.fog = prevFog; scene.background = prevBackground;
      shadows.enabled = enabled; shadows.type = type;
    };
    scene.background = new T.Color(b.paper);
    scene.fog = new T.FogExp2('#f3f1eb', b.fog * 1.02);
    this.updateFog = surveyFog(scene.fog);
    shadows.enabled = true; shadows.type = T.PCFShadowMap;
    const sun = this.sun = new T.DirectionalLight('#fff6ea', 2.1);
    if(look) look.light=sun;
    this.sunOffset.copy(b.sunDir).normalize().multiplyScalar(100);
    sun.position.copy(this.sunOffset);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.map = shadowSheet(2048);
    Object.assign(sun.shadow.camera, { left: -34, right: 34, top: 34, bottom: -34, near: 1, far: 204 });
    sun.shadow.camera.layers.enable(SHADOW_LAYER);
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.bias = -.00036; sun.shadow.normalBias = .039;
    const field = inkField(b.seed);
    this.sky = skydome(b);
    const seasons=this.seasons=gardenArt?.gardenSeasons(level);
    const ridge=gardenArt&&seasons ? gardenArt.gardenRidge(level) : undefined;
    for(const ridge of farGround(level,field)) this.root.add(ridge);
    this.root.add(new T.HemisphereLight('#fffaf2', '#9dafc0', 1.96), sun, sun.target, this.sky, ...mountains(level,ridge));
    this.renderer=renderer;
    const terrain = new Heightfield(level.terrain);
    if (new URLSearchParams(globalThis.location?.search).get('clouds') !== '0') {
      this.clouds = wetWash(terrain, b, field);
      this.root.add(this.clouds);
      this.animated.push(this.clouds.material);
    }
    const plots=paddies(level);
    const pools=level.rivers.filter(r=>stillWater(r)&&!plots.has(r));
    this.ponds=Pond.planes(pools,field,level.rivers,terrain,level.falls,seasons&&gardenArt);
    const surfaces=this.ponds.flatMap(p=>p.strips);
    if(plots.size) {
      const surface=terraceWash(plots,field,b);
      if(surface) {
        surface.receiveShadow=true;
        this.root.add(surface);this.animated.push(surface.material);
      }
    }
    for(const pond of surfaces) this.root.add(pond.mesh);
    this.koi=new Koi(this.root,pools,terrain,level.solids,events);
    const camp = sakuraCamp(level.decor);
    const spill=surfaces.find(pond=>pond.mouth?.spill)?.mouth?.spill;
    const wash = washMaterial(field, b, true, spill, gardenArt?.gardenPigment);
    gardenArt?.bindGarden(wash,seasons);
    yield;
    const memorial=this.memorial=GRAVEYARD.on ? mourners(level,terrain,field) : undefined;
    if(memorial) {
      this.root.add(memorial.root);
      // Interpolate the survey rows at the east edge of the fighting ground.
      const {x,z,rx,rz}=GRAVEYARD_OVAL;
      wash.defines.MOURNERS=hollow.length;
      wash.uniforms.wornOval={value:new T.Vector4(x,z,rx,rz)};
      wash.uniforms.cliffRows={value:new T.Vector2(hollow[0][0],hollow[1][0]-hollow[0][0])};
      wash.uniforms.cliffEdge={value:new Float32Array(hollow.map(row=>row[1]))};
    }
    // Both layouts have a snow band. Only Journey tags the mountain leg.
    const mountainLeg = level.solids.some(s => s.leg === 4);
    if (mountainLeg) wash.defines.DRIFT_LEDGE = 1;
    if (level.paths?.some(p => p.id === 'thousand-gates-paving')) wash.defines.AUTUMN_BANK = 1;
    if (level.farTerrain?.length) wash.defines.VALLEY_RIM = 1;
    const woods=woodsMode();
    if (level.paths?.some(p=>p.id==='sakura-maze')) {
      wash.defines.SAKURA_MAZE=1;
      if(woods!=='off')wash.defines.WOODED_BANK=1;
      const wood=new T.Box2();
      for(const d of level.decor) if(d.kind==='blossom' && (d.tag==='sakura-trail'||d.tag==='sakura-wall')) {
        const {x,z}=d.pos,r=6*d.scale;
        wood.expandByPoint(new T.Vector2(x-r,z-r));
        wood.expandByPoint(new T.Vector2(x+1+r,z+r));
      }
      wash.uniforms.cherryWood={value:wood.isEmpty()?new T.Vector4(1,1,0,0):
        new T.Vector4(wood.min.x,wood.min.y,wood.max.x,wood.max.y)};
    }
    const court=level.solids.some(s=>s.tag==='palace-tower') && level.forts.find(f=>f.id===2)?.bounds;
    if(court) {
      wash.defines.DRAGON_COURT=1;
      wash.uniforms.courtCentre={value:new T.Vector3((court.min.x+court.max.x)/2,court.min.y+1,court.min.z+15)};
      wash.uniforms.courtSeal={value:dragonSeal()};
    }
    const rear=rearValley(level);
    if(rear) {
      wash.defines.REAR_VALLEY=1;
      wash.uniforms.rearValley={value:rear};
    }
    if(spill) gorgeBanks.set(scene,spill);
    if (level.solids.some(s => s.tag === 'watch-gallery')) {
      wash.defines.WATCH_BASIN=1;
      wash.uniforms.watchLitter={value:watchLitter()};
    }
    const denTree=level.decor.find(d=>d.kind==='maple' && d.tag==='den-maple');
    if(denTree) {
      wash.defines.DEN_MAPLE=1;
      wash.uniforms.denRoot={value:new T.Vector3().copy(denTree.pos)};
      wash.uniforms.denCarpet={value:denCarpet(denTree,level.decor)};
    }
    const hearthTree=level.decor.find(d=>d.kind==='blossom' && d.tag==='campfire-cherry');
    if(hearthTree) {
      wash.defines.CHERRY_FALL=1;
      wash.uniforms.cherryCarpet={value:cherryCarpet(hearthTree.seed)};
      wash.uniforms.cherryRoot={value:new T.Vector3().copy(hearthTree.pos)};
    }
    if (camp) {
      const tree=camp.tree.pos, fire=camp.fire.pos;
      wash.defines.GLADE=1;
      wash.uniforms.glade={ value: new T.Vector4(tree.x,tree.z,fire.x,fire.z) };
    }
    const crossing=gateBridge(level), solids=(crossing?.solids ?? level.solids).filter(s=>!tunnelRoof(s));

    const hunt=huntFloor(level);
    const snow=hunt && snowFloor(level,hunt);
    const paths = new WalkingPaths(level.paths,level.solids,snow);
    yield;
    const stand=hunt && plantFloor(level,hunt,terrain,paths,memorial?.tree.pos);
    const ways=level.paths ?? [];
    const lines=ways.filter(p=>p.surface==='earth' && forestWay(p.id) && snow?.trails.includes(p.id));
    const pressed=new Set(lines.map(p=>p.id));
    yield;
    const pathMap = paths.texture(level.terrain, solids, level.rivers,stand?.roots,id=>pressed.has(id));
    const way=pathMap ? denWay(level.decor) : undefined;
    Object.assign(wash.uniforms, contact(level, field, solids, way));
    if(way) wash.defines.DEN_WAY=1;
    if(stand) {
      look?.plant(renderer,stand.roots);
      wash.defines.CANE_FLOOR=1;
      const apron=new T.Box2();
      for(const h of snow && 'plots' in snow ? snow.plots : level.hunts!)
        for(const {x,z} of h.bounds) apron.expandByPoint(new T.Vector2(x,z));
      wash.uniforms.caneBounds={value:new T.Vector4(apron.min.x,apron.min.y,apron.max.x,apron.max.y)};
      if (snow && pathMap) {
        const plate = trodden(ways,snow.trails,apron);
        wash.uniforms.oldPrints={value:plate};
        if (lines.length) {
          this.snowBanks=snowBanks(lines,plate,apron,level.terrain,b.sunDir,snow);
          const lips=new T.Mesh(this.snowBanks.geometry,snowLip(field,b));
          lips.name='Snow furrows';
          lips.receiveShadow=true;
          this.root.add(lips);
        }
      }
      if(!spill) withNib(wash);
    }
    if (pathMap) {
      wash.defines.WALKING_PATHS = 1;
      wash.uniforms.pathMap = { value: pathMap };
      if (crossing) {
        wash.defines.GATE_BORDERS = 1;
        const paving = level.paths?.find(p => p.id === 'thousand-gates-paving');
        Object.assign(wash.uniforms, bridgeBorders(crossing.deck, paving));
      }
    }
    const toll=tollCrossing(level);
    if(toll) {
      wash.defines.TOLL=1;
      wash.uniforms.toll={value:new T.Vector2(toll.x,toll.z)};
    }
    const scarps = escarpments(level, paths);
    const moat=moatBanks(level.terrain,scarps.mask);
    if(moat) wash.defines.MOAT_BANKS=1;
    const cherry=level.decor.find(d=>d.kind==='blossom' && d.tag==='snow-sakura');
    yield;
    const floor = ground(level.terrain, wash, solids, pathMap ? level.rivers : undefined, moat??scarps.mask,
      mountainLeg ? ridge??cherry?.pos : undefined, crossing?.deck, gardenArt);
    if(floor.geometry.hasAttribute('ice')) {
      wash.defines.LAKE_ICE=1;
      // A negative scale keeps the ridge datum without painting an island.
      wash.uniforms.winterCherry={value:ridge ? new T.Vector3(ridge.x,ridge.z,-1)
        : cherry ? new T.Vector3(cherry.pos.x,cherry.pos.z,cherry.scale) : new T.Vector3()};
      const {paint,heights}=level.terrain;
      // Bank vertices may lie on the transition to snow. The lowest painted
      // point is the level of the ice, regardless of the garden's altitude.
      let line=Infinity;
      paint?.forEach((id,i)=>{if(id===5) line=Math.min(line,heights[i]);});
      if(ridge) line=ridge.y-1.3;
      wash.uniforms.islandY={value:new T.Vector2(line,Math.max(.1,(cherry?.pos.y??line)-line))};
    }
    yield;
    let broken=false;
    for(const _ of breakRock(level,floor.geometry)) { broken=true; yield; }
    if(broken) { lowerRim(level,floor.geometry); toneRock(wash); }
    yield;
    const audience = audienceHall(level, terrain, floor.geometry);
    yield;
    const brookMouths:Mouth[]=[];
    for(const mouth of tunnelMouths(level,wash,floor.geometry)) { brookMouths.push(mouth); yield; }
    yield;
    const underpaint=courtWash(level,floor.geometry);
    const blocks = terrainBlocks(floor, 80);
    for (const { mesh, tiles } of blocks) {
      mesh.receiveShadow = true;
      this.root.add(mesh);
      // A mirror still takes only the 80 m tiles along its own shore.
      for(const tile of tiles) {
        this.banks.push(tile.geometry);
        for(const pond of this.ponds) pond.shore(tile,true);
      }
    }
    // Bucket references first, then expand just one cell's vertices at a time.
    const batches = new Map<string, Array<(forms: Waymarks) => void>>();
    function batch(p: Vec3, draw: (forms: Waymarks) => void, detail = false) {
      const key = `${detail ? 'detail:' : ''}${Math.floor(p.x / 64)},${Math.floor(p.z / 64)}`;
      if (!batches.has(key)) batches.set(key, []);
      batches.get(key)!.push(draw);
    }
    if(gardenArt && seasons && ridge) batch(ridge,f=>f.litter(gardenArt.gardenGrass(seasons,terrain,paths),true),true);
    if(toll) {
      batch(toll.bridge.box.max,f=>f.litter(tollBanks(toll,terrain,paths)),true);
      const gate=level.forts.find(f=>f.id===1)?.gate;
      if(gate) batch(toll.bridge.box.min,f=>f.tollJambs(gate));
    }
    for(const pond of surfaces) if(pond.mouth) for(const bed of reedBeds(pond.mouth,terrain,paths)) {
      batch(bed,f=>{ f.litter(bed.blades); f.shingle(bed.chips,terrain); },true);
    }
    if(moat && surfaces.some(p=>p.mouth?.fan)) batch({x:20,y:0,z:-165},f=>{
      const {stones,blades}=moatShingle(terrain,paths);
      f.litter(stones,true);
      f.litter(blades,true);
    },true);
    for(const arch of brookMouths) { this.root.add(arch.hill,arch.film); batch(arch.at,f=>f.litter(arch.kit,true)); }
    const culvert=moatCulvert(level);
    if(culvert) batch(new T.Box3().setFromObject(culvert).min,f=>f.litter(culvert.geometry,true));
    // Keep the straight deck in the terrain contact pass above. Only its
    // timber model and rail proxies give way to the lacquered crossing.
    const fork=gateBridge({paths:level.paths,solids},'fork-footbridge');
    for(const span of [crossing,fork]) if(span)
      batch(span.deck.points[0], f=>f.streamBridge(span.deck,span.slice,terrain,span.sill));
    // The solid owns the complete contact surface. Paired decor contributes
    // branches only; changing its scale, yaw or LOD must never move the bark.
    yield;
    const town=townWall(level.solids);
    if(town) this.root.add(town.mesh);
    const summerFork=forkBridge(level.solids);
    if(summerFork) this.root.add(summerFork.mesh);
    // (what the gates' footbridge draws itself is out already; now the village's wall and bridges)
    const drawn=fork?.solids ?? solids, structures=town ? drawn.filter(s=>!town.parts.has(s)) : drawn;
    const cave = structures.filter(s => s.tag?.startsWith('winter-cave-'));
    if (cave.length) this.root.add(winterCave(cave));
    const keep = keepRooms(structures);
    if (keep) {
      this.root.add(...keep.meshes);
      this.cover.push(...keep.cover);
      this.keepVisible = keep.update;
    }
    const passage = gardenTunnel(structures, level.decor, this.sight);
    if (passage) {
      this.root.add(passage.mesh);
      this.cover.push(passage.cover);
    }
    const rest = cave.length || keep || passage ? structures.filter(s => !cave.includes(s) && !keep?.parts.has(s) && !passage?.parts.has(s)) : structures;
    const { walls, hanging } = vineRoutes(courtCourses(rest), level.zones);
    const portalSolids = walls.filter(isPortalPost), lanterns=walls.filter(s=>s.tag==='toro');
    for(const fall of level.falls??[]) batch(fall.lip,f=>f.spillBanks(fall,terrain));
    if(court) {
      const rim=palaceRim(court,terrain,paths);
      for(const face of rim.faces) batch(face,f=>f.escarpment(face,terrain));
      for(const bush of rim.clumps) batch(bush,f=>f.litter(bush.leaves,true),true);
    }
    const shade=scarpShade(scarps.faces,level.terrain);
    for(const face of scarps.faces) batch(face,f=>{
      f.escarpment(face,terrain);
      const strip=shade.get(face);
      if(strip) f.litter(strip);
    });
    if(stand) for(const bed of forestReeds(level,terrain,paths)) batch(bed,f=>f.litter(bed.blades,true),true);
    for(const patch of undergrowth(level,terrain,paths,scarps.faces,underpaint))
      batch(patch,f=>f.litter(patch.leaves,true),true);
    for(const patch of outcrops(walls)) {
      // The skirt is part of the rock silhouette even beyond detail range.
      batch(patch[0].box.min,f=>f.outcropDetail(patch,terrain,'bank'));
      batch(patch[0].box.min,f=>f.outcropDetail(patch,terrain,'chips'),true);
    }
    for(const s of runFaces(walls)) batch(s.box.min,f=>f.runCrest(s));
    const gorge=stoneCrossing(walls);
    const stable = stablePieces(walls);
    const hasVillage=walls.some(villageSolid)||level.decor.some(villageDecor);
    const crossingArt=firstBridge(walls);
    const timber=timberBridges(walls);
    const winter=winterBridges(walls,terrain,level.rivers);
    const lit=[crossingArt,...timber.spans,winter].filter(b=>b!==undefined);
    for(const {meshes,lamps} of lit) this.root.add(...meshes.filter(m=>m!==lamps));
    const lamps=paperLamps(lit.map(b=>b.lamps));
    if(lamps) this.root.add(lamps);
    const fitted=rockJoints(walls);
    const tomb=mausoleum(walls,terrain);
    if(tomb) batch(tomb.origin,tomb.draw);
    const memorials=cemeterySolids(walls);
    if(memorials) {
      const {markers,floor,lamps}=cemetery(memorials,terrain,tomb?.parts);
      markers.computeBoundingSphere();
      const center=markers.boundingSphere!.center;
      batch(center,f=>f.litter(markers,true));
      batch(center,f=>f.litter(floor,true),true);
      lamps.geometry.computeBoundingSphere();
      this.rubble.push(lamps);
      this.root.add(lamps);
    }
    if(memorials||memorial)this.mistBed=shrineFog(level,terrain,field,events,eventTime,memorial?.tree.pos??null);
    if(this.mistBed) this.root.add(this.mistBed.mesh);
    const gates = gateLayout(level, terrain);
    const crags=new Map<number,Solid[]>();
    for(const s of walls) if(isCrag(s)) {
      if(s.group===undefined) { batch(s.box.min,f=>f.snowOutcrop([s])); continue; }
      const group=crags.get(s.group);
      if(group) group.push(s); else crags.set(s.group,[s]);
    }
    for(const group of crags.values()) batch(group[0].box.min,f=>f.snowOutcrop(group));
    for(const d of level.drawn??[]) if(d.kind==='paving' && d.tag==='forecourt-patio') this.root.add(paving(d.box,field));
    const patio=this.patio=forecourt(level,events,eventTime);
    const walk=gardenArt?.cherryWalk(walls);
    const arches=cobbleBridges(walls,level.rivers);
    for(const span of arches.spans) batch(span.anchor.box.min,f=>f.litter(span.draw(),true));
    const guardian=this.guardian=gardenArt?.waterGuardian(walls,field);
    if(guardian) this.root.add(guardian.body,guardian.veil);
    const gardenDoors:Solid[]=[], mapleParts:Solid[]=[];
    let garden=false,curb=false;
    const watch=watchTower(walls);
    if(watch) for(const s of watch.cliffs) this.root.add(watchCliff(s,wash));
    const rampart = kingWall(walls, terrain);
    if (rampart) this.root.add(rampart.mesh);
    // Only the thousand gates share this opening. Keep the original solid
    // shafts (including downhill feet) and the decorative lintels together.
    const tunnel=level.decor.filter(d=>d.kind==='torii' && d.tag==='tunnel');
    const shafts=new Set<Solid>();
    for(const d of tunnel) for(const post of portalPosts(d)) {
      const shaft=matchingPost(portalSolids,post,d.scale);
      if(shaft?.tag==='torii-post') shafts.add(shaft);
    }
    if(tunnel.length) batches.set('tunnel',[f=>{
      for(const shaft of shafts) f.markProp(()=>f.solid(shaft,terrain));
      for(const gate of tunnel) f.markProp(()=>f.decor(gate,terrain,portalSolids));
    }]);
    for (const s of walls) if (!isCrag(s)&&!upright(s)&&!villageSolid(s)&&!stable?.has(s)&&!memorials?.has(s)&&!patio?.handled.has(s)&&!gates.sakura?.handled.has(s)) {
      // The great cherry's upper collider shares the bole in gardenWoods.
      if(s.tag==='cherry-walk-trunk') continue;
      const plank=walk?.get(s);
      if(gardenArt && plank) { batch(s.box.min,f=>gardenArt.drawWalk(f,plank)); continue; }
      if(shafts.has(s)) continue;
      // (the run on the gate tops: these pieces lie inside the drawn beams and only carry the player)
      if(s.tag==='torii-top'||tomb?.parts.has(s)||(memorial && isMemorial(s))||summerFork?.parts.has(s)) continue;
      if(gardenArt && (gardenArt.leafGroup(s.tag)||s.tag===gardenArt.DOOR_PARTS.shutter)) {
        gardenDoors.push(s); continue;
      }
      if(gardenArt && s.tag?.startsWith('garden-hall-')) { mapleParts.push(s); continue; }
      if(s.tag?.startsWith('garden-tree-')) { garden=true; continue; }
      // The tower tree's main silhouette goes through solid() below. Only
      // its fine sprays fall away with the other close garden detail.
      if(gardenArt && s.tag==='summer-tower-tree') {
        batch(s.box.min,f=>f.markProp(()=>f.litter(gardenArt.summerNeedles(s),true)),true);
      }
      if(gardenArt && s.tag===gardenArt.fallenTag && gardenArt.fallenPart(s).kind==='landing') {
        batch(s.box.min,f=>f.markProp(()=>f.litter(gardenArt.fallenDetail(s),true)),true);
      }
      if(gardenArt && s.tag==='garden-set-rock') {
        if(!curb) batch(s.box.min,f=>f.litter(gardenArt.gravelCurb(terrain),true));
        curb=true;
        batch(s.box.min,f=>f.litter(gardenArt.gravelStone(s),true));
        continue;
      }
      if(s.tag==='find-stone'||s.tag==='heart-well'||s.tag==='heart-well-roof') continue;
      if(arches.parts.has(s)) continue;
      if (rampart?.parts.has(s)||watch?.handled.has(s)) continue;
      if (s.tag?.startsWith('camp-watch-')) { batch(s.box.min, f=>f.litter(sakuraWatch(s))); continue; }
      const face=gorge?.faces.get(s);
      if(face!==undefined) {
        batch(s.box.min,f=>f.gorgeStone(s,face));
        continue;
      }
      if(s.tag==='forest-palisade') {
        batch(s.box.min,f=>f.litter(caneBarrier(s),true));
        continue;
      }
      if(crossingArt?.parts.has(s) || winter?.parts.has(s) || timber.parts.has(s)) continue;
      batch(s.box.min, f => f.solid(fitted.get(s)??s,terrain));
      if(s.tag==='ford-paving') {
        const chips=fordShingle(s,level.rivers,paths);
        if(chips.length) batch(s.box.min,f=>f.shingle(chips,terrain),true);
      }
      if(naturalRock(s)) continue;
      const rubble=s.tag==='rock' || s.tag==='cliff' || s.tag==='outcrop';
      // Break up long run-wall silhouettes as well, but keep the face and
      // launch clear. No loose stones on the approach or in cut corridors.
      if (rubble || (s.material==='rock' && (s.tag==='runnable'||s.tag==='grab'))) batch(s.box.min, f => {
        if(rubble) f.scree(s, terrain);
        if(s.material==='rock') f.moss(s,terrain);
      }, true);
    }
    yield;
    if(pathMap) for(const stone of paths.stones(level,terrain)) batch(stone.pos,f=>f.decor(stone,terrain),true);
    const paved=(p:Vec3)=>court && p.x>court.min.x && p.x<court.max.x && p.z>court.min.z && p.z<court.min.z+30;
    for (const d of level.decor) {
      if(d===memorial?.tree || passage?.lamps.has(d)) continue;
      if(d.kind==='pagoda' && d.tag==='garden-pagoda') continue; // carved in FindStones
      if(d.kind==='torii' && d.tag==='tunnel') continue;
      if(d.kind==='rock' && !d.tag && paved(d.pos)) continue;
      if (bellMarker(d) || villageDecor(d) || (pathMap && d.kind==='rock' && d.tag==='path-edge')) continue;
      if (d.kind==='blossom' && d.scale>=1.65) {
        const stem=walls.find(s=>upright(s) && Math.abs((s.box.min.x+s.box.max.x)/2-d.pos.x)<.002 &&
          Math.abs((s.box.min.z+s.box.max.z)/2-d.pos.z)<.002);
        const radius=stem ? Math.min(stem.box.max.x-stem.box.min.x,stem.box.max.z-stem.box.min.z)*.5 : trunkBaseRadius(d.kind,d.scale,d.seed)!;
        batch(d.pos,f=>f.cherry(d,radius,terrain,d===camp?.tree),true);
      }
      if (d.kind==='routeMarker') {
        if(d.tag==='find-beam') continue;
        if (d.scale>0 && (d.tag==='banner' || d.tag==='flags' || d.tag==='chalk')) batch(d.pos, f=>f.marker(d, walls));
        continue;
      }
      if (!['pine', 'bamboo', 'blossom', 'maple', 'grass', 'reeds', 'mist'].includes(d.kind)) {
        const byToll=toll && (d.kind==='torii' ? Math.hypot(d.pos.x-toll.bridge.box.max.x,d.pos.z-toll.z)<2 : toll.camp(d));
        batch(d.pos, f => f.markProp(()=>f.decor(d,terrain,d.tag==='brazier'?walls:d.tag==='toro'?lanterns:portalSolids,byToll),
          d,level.solids), d.kind==='rock');
      }
    }
    if (hanging.length) {
      const leaf = createInkMaterial({ color: '#ffffff', vertexColors: true, side: T.DoubleSide, scale: .83 });
      // Cull each climb separately; a visible cliff must not submit distant fort foliage.
      for (const route of hanging) {
        const near = new T.Mesh(vines([route], walls), leaf);
        const far = new T.Mesh(vines([route], walls, false), leaf);
        near.receiveShadow = near.castShadow = true;
        far.visible = false;
        const bounds = new T.Box3(new T.Vector3().copy(route.box.min), new T.Vector3().copy(route.box.max));
        this.detailPairs.push({ near, far, bounds });
        this.root.add(near, far);
      }
    }
    for (const z of level.zones) if (z.kind === 'climb' && z.tag !== 'vine') batch(z.box.min, f => f.ladder(z));
    if(way) for(let i=1;i<way.length;i++)
      batch(way[i],f=>f.litter(pressedGrass(way[i-1],way[i],terrain,paths),true),true);
    for(const patch of verge(level,paths,terrain)) batch(patch,f=>{
      f.litter(litter(patch,paths,terrain));
      if(patch.seed%3===0) f.shingle([{...patch,size:.21+.023*(patch.seed%11)}],terrain);
    },true);
    // Share the exact placement pass between the rice mesh and fallback grass.
    const crop=plantRice(level,plots);
    // The young shoots are decor, not adult spring canes. Keep their narrow
    // silhouettes and leaf drifts in the existing near-ground batches.
    const shoots=level.decor.filter(isShoot);
    for(const d of shoots) batch(d.pos,f=>f.litter(youngCane(d,terrain),true),true);
    if(shoots.length) for(const drift of mixedDrifts(level.decor,terrain,paths))
      batch(drift.pos,f=>f.litter(drift.geometry,true),true);
    const covered=new Set<Level['decor'][number]>();
    const dressBanks:((kit:Awaited<ReturnType<typeof readForest>>)=>void)[]=[];
    yield;
    const slopes=woods==='off'?[]:mountainside(level,terrain,paths,woods==='light',covered,dressBanks,field);
    yield;
    for(const stand of slopes) {
      // Leave the mesh's own visibility to terrain occlusion.
      const group=new T.Group();
      stand.geometry.computeBoundingBox();
      group.add(stand);this.root.add(group);
      this.slopes.push({group,bounds:stand.geometry.boundingBox!,bank:stand});
    }
    const planted=court||shoots.length||slopes.length?{...level,decor:level.decor.filter(d=>
      !covered.has(d) && !(slopes.length&&looseSlope(d)) && !isShoot(d) && (d.kind!=='grass'||d.tag||!paved(d.pos)))}:level;
    // The dedicated trees include their own trunks. Exclude the elder only
    // from generic planting; leave the shared well and weather cover intact.
    const forest=memorials||memorial ? {...planted,
      decor:memorial?planted.decor.filter(d=>d!==memorial.tree):planted.decor,
      solids:planted.solids.filter(s=>!memorials?.has(s) && s.box!==memorial?.body),
    } : planted;
    // (a copy has no stretch record of its own: without it the crest pines are planted by the old coordinates)
    const stretch=STRETCH_OF.get(level);
    if(stretch) STRETCH_OF.set(forest,stretch);
    yield;
    this.grove = new Grove(forest, paths, camp?.tree.pos, camp?.fire.pos, crop.cover,this.sight,events);
    if(fullLight()) {
      this.opening=[drift(terrain,level),bracken(this.grove.stems,terrain,paths,wash,level)];
      for(const brush of this.opening) this.root.add(brush.mesh);
    }
    look?.lightForest(renderer,this.grove.stems,stand?.roots);
    if(events) {
      // A short Phase step or a rescue can land inside our normal frame-motion tolerance.
      const reset=()=>this.grove?.bodyCover.reset();
      this.coverListeners.push(events.on('playerDied',reset),events.on('playerRespawn',reset),
        events.on('playerReturned',reset),events.on('playerSpawn',reset),
        events.on('abilityUsed',({id})=>{if(id==='phase') reset();}));
    }
    // Keep the den's original crown, culling anchor and pond proxy. Only the
    // straight bark instance and its root paint give way to the sculpted tree.
    const maple=this.grove.trees.find(t=>t.tag==='den-maple' && t.kind==='maple' && t.stem.collidable);
    let trunks=maple ? this.grove.stems.filter(s=>s!==maple.stem) : this.grove.stems;
    if(maple) {
      const tree=denMaple(maple,terrain);
      this.grove.fade.bindTree(tree.material);
      this.root.add(tree);
    }
    // All planted trunks have root paint. The two ancient cherries already
    // have longer strokes from Forms.cherry; don't double-paint their soil.
    for(const stem of trunks) if(stem.collidable && !stem.bamboo &&
        (stem.forked || (stem.profile && stem.bark!==2))) {
      const {min,max}=stem.box, radius=Math.min(max.x-min.x,max.z-min.z)/2;
      const center=stem.box.getCenter(new T.Vector3());
      // Root strokes are props, so they miss the ground shader's snow
      // exception. Keep the firs above the falls in their winter wash.
      const autumn=!!wash.defines.WATCH_BASIN && stem.bark===1 && onAutumnBank(center);
      batch(center,f=>f.roots(center.x,center.z,radius,stem.seed,terrain,1,autumn),true);
    }
    if (events && this.grove.canes.length) {
      // Only a court's group carries a `leash`: the forest and every other ambush keep their leaves.
      const courts=new Set(level.spawns.enemies.filter(e=>e.ambush?.leash).map(e=>e.groupId));
      this.rustle=ambushRustle(events,this.grove.canes,(id,pos)=>courts.has(id) && snowAt(level,pos.y)*(gardenArt?.gardenWeight(seasons,pos.x,pos.z,3)??1)>=.5);
      this.root.add(this.rustle.mesh,this.rustle.flecks);
    }
    if (seasons || level.decor.some(d => d.kind==='pine'||d.kind==='bamboo'||d.kind==='maple'||d.kind==='blossom')) {
      this.leaves = mapleLeaves(level, paths, camp, seasons, gardenArt);
      this.root.add(this.leaves.mesh);
    }
    const finds=this.finds=new FindStones(level,events);
    finds.queue(batch,this.root);
    const hasRites = level.forts.some(f => f.seal?.length);
    const wellMarks=level.decor.filter(d=>d.kind==='routeMarker' && d.tag==='heart-well');
    const formMaterial = this.formMaterial = watch || mapleParts.length || wellMarks.length || hasVillage || patio || batches.size || this.grove.stems.length || hasRites || level.pickups?.length || level.forts.some(f => f.gate) ? washMaterial(field, b, false, undefined, gardenArt?.gardenPigment) : null;
    const forms = new Waymarks(!!formMaterial?.defines.FROST,this.cover);
    this.papers=events && alarmPapers(level,events);
    forms.paperRanges=this.papers?.ranges;
    yield;
    const hallFloor = formMaterial ? courtFloor(level, wash, formMaterial) : undefined;
    if(formMaterial) {
      gardenArt?.bindGarden(formMaterial,seasons);
      forms.hallEaves = hallFloor;
      const maple = gardenArt?.mapleHall(mapleParts, formMaterial, this.sight);
      if (maple) {
        this.mapleScreens = maple.paper;
        this.root.add(maple.near, maple.far, maple.paper.mesh);
        this.detailPairs.push(maple);
        this.cover.push(maple.cover);
      }
      if(gardenArt && walls.some(s=>s.tag==='pagoda-stair')) {
        forms.dressTempleCourt(walls,gardenArt,gardenArt.dressGarden(level,wash,formMaterial));
        const cues=this.gardenCues=new gardenArt.GardenCues(formMaterial.uniforms.pagodaLight);
        this.root.add(...cues.panels(gardenDoors,forms,formMaterial,this.sight));
      }
      if (mountainLeg) formMaterial.defines.DRIFT_LEDGE = 1;
      formMaterial.defines.INK_SIGHT=1;
      formMaterial.uniforms.sightPass=this.sight.pass;
      formMaterial.uniforms.sightBody=this.sight.body;
      Object.assign(formMaterial.defaultAttributeValues,{sightFade:[0]});
    }
    if(watch&&formMaterial) {
      const tower=watch.mesh(formMaterial);
      castWith(tower.near,casterIndex(tower.near.geometry,this.sunOffset),this.sunOffset);
      this.root.add(tower.near,tower.far);
      this.detailPairs.push(tower);
      const axle=walls.find(s=>s.tag==='watch-axle');
      if(axle) {
        const wheel=this.wheel=watchWheel(axle,formMaterial);
        this.root.add(wheel.near,wheel.far);
        this.detailPairs.push(wheel);
      }
    }
    if(wellMarks.length) this.wells=drinkingWells(this.root,wellMarks,level.battles,formMaterial!);
    this.sight.surfaces=this.grove.bodyCover.surfaces;
    if(passage) this.sight.staticBatch(passage.mesh,passage.occluders);
    this.sight.attach(scene);
    // Three caches the current instancing and instanceColor flags per
    // material. Give each layout its own cache, sharing the live wash.
    let plainInstances: T.ShaderMaterial | undefined, tintedInstances: T.ShaderMaterial | undefined;
    const instanceWash = () => {
      const variant = formMaterial!.clone();
      variant.uniforms = formMaterial!.uniforms;
      this.grove!.fade.bindTree(variant);
      Object.assign(variant.defaultAttributeValues,{sightFade:[0]});
      return variant;
    };
    yield;
    if(hasVillage) {
      this.village=new Village(level,plainInstances ??= instanceWash(),crop.stamps,this.sight,stable);
      for(const mesh of this.village.meshes) if(mesh.instanceColor) mesh.material=tintedInstances ??= instanceWash();
      this.root.add(...this.village.meshes,...this.village.lights);
    }
    this.hearth = campfires(level.decor,field,camp,toll?.camp);
    if (this.hearth) this.root.add(this.hearth.mesh,this.hearth.lamp);
    const hall = shogunCourt(level);
    if (hall) {
      this.root.add(hall.panels);
      this.rubble.push(hall.panels);
      this.ready = hall.ready;
      if (hall.sparks) {
        this.root.add(hall.sparks);
        this.rubble.push(hall.sparks);
        this.animated.push(hall.sparks.material);
      }
    }
    if (stable) {
      const yard = drawStables(stable, floor.geometry);
      this.loose.bind(yard.meshes[0].material);
      this.stables = yard.meshes;
      this.root.add(...this.stables);
      for (const shed of stable) if (shed.tag === 'stable-shed') {
        for (const mesh of forgeFire(shed, field)) {
          this.root.add(mesh);
          this.animated.push(mesh.material);
          this.rubble.push(mesh);
        }
      }
      this.ready = Promise.all([this.ready, yard.ready]).then(() => {});
    }
    if (hasRites) this.rites = new FortRites(this.root, level, formMaterial!, () => plainInstances ??= instanceWash());
    if (level.pickups?.length) this.unbindCaches = inkCaches(this.root,level,formMaterial!,events,this.cover);
    if (gates.village) {
      this.villageGates = new VillageGates(gates.village.entry, gates.village.exit, field, eventTime, events);
      this.root.add(this.villageGates.mesh);
    }
    if (gates.court.length) {
      this.bars = new CourtBars(gates.court, field, events, eventTime, gates.sakura?.toll);
      this.root.add(this.bars.mesh);
    }
    if (gates.sakura) {
      const art = drawSakuraGates(gates.sakura.openings, rampart?.mesh.material);
      this.root.add(art.mesh);
      this.ready = Promise.all([this.ready, art.ready]).then(() => {});
    }
    const yard = drillYard(level.solids, terrain);
    if (yard) {
      if (yard.lamps) for (const material of [wash, formMaterial]) {
        if (!material) continue;
        material.defines.YARD_LAMPS = 1;
        material.uniforms.yardLamps = { value: yard.lamps };
      }
      this.root.add(yard.mesh);
      this.rubble.push(yard.mesh);
      this.ready = Promise.all([this.ready, yard.ready]).then(() => {});
    }
    if (audience) {
      this.root.add(audience.mesh);
      this.rubble.push(audience.mesh);
      this.cover.push(audience.cover);
      this.ready = Promise.all([this.ready, audience.ready]).then(() => {});
    }
    if(patio) {
      const fittings=patio.art.mesh(formMaterial!);
      fittings.receiveShadow=fittings.castShadow=true;
      this.root.add(fittings,patio.glow);
    }
    if (level.barredGates?.length) forms.wallWalkDoor = level.barredGates.find(g => g.id === 11)?.bar[0];
    forms.dressForest(walls,level.paths);
    forms.palaceCourt=walls.some(s=>s.tag==='palace-tower');
    forms.palaceCrowned=walls.some(s=>s.tag==='palace-crown');
    forms.sunkenCourt=walls.some(s=>s.tag==='ronin-terrace');
    // The instanced village bypasses Forms. Its roof courses already reach
    // over the porches; include the tile lip but not the exposed deck.
    for (const s of walls) if (s.tag==='village-roof' || s.tag==='heart-well-roof' || (s.tag==='well' && villageSolid(s))) {
      const {min,max}=s.box;
      const roof=new T.Box3(new T.Vector3().copy(min),new T.Vector3().copy(max));
      if (s.tag==='well') roof.min.y=max.y-(max.y-min.y)*.1/2.5;
      else roof.expandByVector(new T.Vector3((max.x-min.x)*.003,0,(max.z-min.z)*.003));
      this.cover.push(roof);
    }
    for (const fort of level.forts) if (fort.gate) {
      forms.gateOpenings.push(fort.gate);
      const door = new SwingGate(fort.gate, fort, formMaterial!, this.sight);
      this.gates.set(fort.id, door);
      this.root.add(...door.leaves, door.impact);
    }
    let looseWash:T.ShaderMaterial|undefined;
    // (the ground is shaped to the sills of a sloped crossing: ground.ts, `deck`)
    const sill = crossing?.deck && new T.Box2().setFromPoints(crossing.deck.points.map(p => new T.Vector2(p.x,p.z))).expandByScalar(crossing.deck.width/2+2);
    const hills = this.hills = new BehindHills(level.terrain, sill ? [sill] : []);
    if(this.ponds.length) this.mirrorSight=new MirrorSight(terrain,rampart?.panels,sill);
    yield;
    // The ground itself: whole valleys lie behind the next ridge.
    this.valleys = new BehindHills(level.terrain, [], hills);
    for (const { mesh } of blocks) this.valleys.add(mesh);
    this.coarse = new CoarseGround(blocks.map(b => b.mesh));
    // (after everybody who works on it, and after the coarse ground has its own copy)
    packGround(blocks.flatMap(b => [b.mesh.geometry, ...b.tiles.map(t => t.geometry)]));
    const standing = this.standing = new BehindHills(level.terrain, [], hills);
    scene.userData.behindHill = standing.hides.bind(standing);
    // The two heaviest single pieces beside the building batches. The furrows' shape comes from a worker.
    const elder = memorial?.root.getObjectByName('Snow elder'), lips = this.root.getObjectByName('Snow furrows');
    if (elder instanceof T.Mesh) hills.add(elder);
    if (lips instanceof T.Mesh) void this.snowBanks?.ready.then(() => hills.add(lips));
    for (const [key, draws] of batches) {
      yield;
      for (const draw of draws) draw(forms);
      batches.delete(key); // (the small pieces it was put together from: this scope outlives the building)
      const mesh = forms.mesh(formMaterial!);
      if(key==='tunnel') {
        const lacquer=formMaterial!.clone(), {chest,fringe}=this.grove.fade;
        // Use the per-piece byte for the existing dither, not a second translucent pass.
        lacquer.uniforms={...formMaterial!.uniforms,sightPass:{value:0},groveChest:chest,groveFringe:fringe};
        Object.assign(lacquer.defaultAttributeValues,{sightFade:[0]});
        withNib(lacquer);
        lacquer.uniforms.gateInkPass=lacquer.uniforms.inkPass;
        lacquer.fragmentShader=treeSight+'\nuniform bool gateInkPass;\n'+lacquer.fragmentShader.replace(/void main\s*\(\s*\)\s*\{/,`$&
          float gateCut=groveChest.w>0. && vGhost>0. ? vGhost*(1.-treeCoverage(p-cameraPosition)) : 0.;
          if(gateCut>1.-groveThreshold()) discard;`).replace('#include <colorspace_fragment>',`if(gateInkPass) gl_FragColor.a*=1.-smoothstep(0.,.5/16.,gateCut);
          $&`);
        mesh.name='Thousand gates';
        mesh.material=lacquer;
      } else if(mesh.geometry.hasAttribute('loose')) {
        if(!looseWash) {
          looseWash=formMaterial!.clone();
          looseWash.uniforms={...formMaterial!.uniforms};
          Object.assign(looseWash.defaultAttributeValues,{sightFade:[0]});
          this.loose.bind(looseWash);
        }
        mesh.material=looseWash;
      }
      const tail=finds.bind(mesh.geometry);
      // (bind empties the lists)
      const moving=[...this.papers?.ranges.values()??[]].filter(r=>r.length).map(r=>[r[0]/3,r[r.length-1]/3] as const);
      this.papers?.bind(mesh.geometry);
      this.sight.staticBatch(mesh,forms.props,key==='tunnel'?'tunnel':'prop');
      forms.props=[];
      // Write the fort and village silhouettes before shading the ground behind them.
      mesh.renderOrder = -1;
      mesh.receiveShadow = true;
      if (key.startsWith('detail:')) {
        // Ankle-height scree adds no useful distant silhouette or shadow.
        mesh.geometry.computeBoundingSphere();
        this.rubble.push(mesh);
      } else {
        mesh.castShadow = true;
        const casters=casterIndex(mesh.geometry,this.sunOffset,{tail,moving});
        castWith(mesh,casters,this.sunOffset);
        if(casters) finds.shade(mesh.geometry,casters);
        this.hills!.add(mesh);
        for(const pond of this.ponds) pond.shore(mesh);
      }
      this.root.add(mesh);
    }
    // Replace only the giant's bark instance, not its crown or camera anchor.
    const giant=this.grove.trees.find(t=>t.tag==='campfire-cherry' && t.kind==='blossom' && t.stem.collidable);
    if(giant) {
      const tree=campfireCherry(giant,terrain);
      this.grove.fade.bindTree(tree.material);
      this.root.add(tree);
      trunks=trunks.filter(s=>s!==giant.stem);
    }
    if (trunks.length) {
      this.stems = new StemBatches(trunks, formMaterial!, this.sunOffset);
      for (const mesh of this.stems.meshes) if (mesh.material === formMaterial) {
        mesh.material = mesh.instanceColor ? (tintedInstances ??= instanceWash()) : (plainInstances ??= instanceWash());
      }
      this.root.add(...this.stems.meshes);
    }
    for (const mesh of this.grove.meshes) this.root.add(mesh);
    const cover=this.grove.bodyCover;
    if(snow && stand) this.canes=forestCanes(level,snow,cave.length ? screenD5(stand.roots) : stand.roots,scene,this.root,this.cover,cover,this.grove.fade.fringe);
    if(memorial?.body) {
      const trunk=level.solids.find(s=>s.box===memorial.body)!;
      cover.stems.add(new Stem(trunk),memorial.tree.pos.x,memorial.tree.pos.z);
      memorial.strength=cover.strength;
      memorial.fringe=this.grove.fade.fringe;
    }
    // Forms, including the last instanced roofs, have now recorded their eaves.
    if (b.snow) {
      hallFloor?.projectSnow?.(this.cover);
      this.tracks = new SnowTracks(level,scene,pathMap,this.stables[0]?.material as T.MeshBasicMaterial | undefined,
        this.cover, audience?.bare,seasons,gardenArt);
      this.root.add(this.tracks.mesh);
    }
    if(pathMap) sendPictureOnce(pathMap); // (14 MB; the tracks have noted what they need of it)
    groundWashes(wash,this.root.children);
    const falls=level.falls??[];
    const crossings=walls.filter(s=>s.tag==='ford-paving'||(s.tag==='stepping-stone' && s.group!==2003)||
      s===gorge?.west || s===gorge?.east);
    const joins=tributaries(level);
    const courses=new Map(level.rivers.filter(r=>!stillWater(r)).map(r=>[r,
      riverMeshes(r,field,b,falls,crossings,toll,riverMouths(r,surfaces),joins.get(r))]));
    const water=[...courses.values()].flat();
    for(const {mesh,mouth} of surfaces) if(mouth) {
      cutPool(mesh.geometry,mouth.streams.flatMap(r=>courses.get(r)!.map(m=>m.geometry)));
    }
    const cascade=seasons&&walls.find(s=>s.tag==='border-cascade'&&s.slideTop);
    const spring=gardenArt&&cascade?waterfall(gardenArt.borderFall(cascade),field):[];
    // Four soft blooms suffice for the 2 m garden spill. The broad river’s
    // fifteen overlap into solid white here. Keep every fourth spray quad.
    if(spring.length) {
      const spray=spring[1].geometry;
      spray.setIndex(Array.from(spray.index!.array).filter((_,i)=>i%24<6));
    }
    for (const m of [...water,...spring,...falls.flatMap(f=>waterfall(f,field,level.rivers,terrain).slice(0,sprayWalled(f,level.solids)?1:2)), mist(level, field, toll)]) {
      m.receiveShadow = true;
      this.root.add(m); this.animated.push(m.material);
    }
    for(const item of this.root.children) if(item instanceof T.Light) item.layers.enable(GHOST_LAYER);
    if (this.root.parent !== scene) scene.add(this.root);
    const grove = this.grove;
    if(gardenArt && garden && seasons) {
      const seal=this.seal=gardenArt.gardenSeal(terrain.height(...gardenArt.GARDEN_PLAN.seal.at));
      this.root.add(seal.mesh);
      this.ready=Promise.all([this.ready,seal.ready]).then(()=>{});
    }
    if(this.snowBanks) this.ready=Promise.all([this.ready,this.snowBanks.ready]).then(()=>{});
    const shake=this.gardenShake=gardenArt && garden && events ? new gardenArt.GardenShake() : undefined;
    if(shake && events) this.coverListeners.push(events.on('hidingSign',e=>shake.push(e,eventTime?.())),events.on('worldReset',()=>shake.reset()));
    // Use the forest’s own cutouts for the 16 garden cultivars; no second fetch.
    const plant=(forest:Promise<Awaited<ReturnType<typeof readForest>>|undefined>)=>{
      if(gardenArt && garden && formMaterial) this.ready=Promise.all([this.ready,forest]).then(async ([,trees])=>{
        await breath(); // (the forest has just been put up in one go)
        if(this.grove!==grove) return;
        const steps=gardenArt.plantCourt(level,terrain,formMaterial,this.sight,grove.fade,this.root,this.rubble,seasons,trees,grove.bodyCover,shake);
        let step=steps.next(), from=performance.now();
        while(!step.done) {
          if(performance.now()-from>=BUILD_SLICE) {
            await breath(); moved();
            if(this.grove!==grove) return; // (another level meanwhile)
            from=performance.now();
          }
          step=steps.next();
        }
        this.gardenTrees=step.value;
      });
    };
    const sealed = this.sealed = new SealedRooms(level, this.gates);
    // Also after a failed load: the fallback forest is final then. Once
    // disposed the rooms are gone and a late call lists nothing.
    const view = this.gardenView = gardenArt && garden ? new gardenArt.GardenView(level) : undefined;
    const list = () => {
      const planted = { sky: this.sky, grove, stems: this.stems, village: this.village };
      sealed.list(this.root, planted);
      view?.list(this.root, planted);
    };
    if (!grove.trees.length) {
      plant(Promise.resolve(undefined));
      void this.ready.then(list, list); return;
    }
    const load = this.forestLoad = new AbortController();
    const { signal } = load;
    const arrived = atStandstill(15_000, () => load.abort(new Error('Forest stream timed out: nothing moved for 15 s')));
    const cancelled = new Promise<never>((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
    // GLTFLoader may still deliver a decoded kit after the deadline. Never
    // attach it to the fallback scene or to a subsequent level.
    // The old valley has green maples too. Only the two-bank maze needs
    // the lighter summer kit; the thickets are present on every maze seed.
    const installed = readForest(signal,b,!!cherry || !!seasons,grove.fade).then(kit => {
      if (signal.aborted) { kit.dispose(); throw signal.reason; }
      // Let only the distant autumn crowns recede behind the winter veil.
      if(memorial) for(const parts of kit.variants.values()) for(const {material} of parts)
        if(material.defines?.INK_MAPLE) material.defines.INK_WINTER_VEIL=1;
      for(const dress of dressBanks)dress(kit);
      const meshes = grove.install(kit);
      if (grove.crestMesh) this.root.add(grove.crestMesh);
      this.forest = { meshes, dispose: kit.dispose };
      this.root.add(...meshes);
      for(const pond of this.ponds) pond.forest(grove);
      return kit;
    });
    if(garden) plant(Promise.race([installed,cancelled]).catch(()=>undefined));
    const gardenReady = this.ready;
    const assets = Promise.all([installed, gardenReady]).then(() => {});
    this.ready = Promise.race([assets, cancelled]).finally(() => {
      arrived();
      if (this.forestLoad === load) this.forestLoad = undefined;
    });
    // A failed forest fetch can beat the garden chunk. List the fallback
    // crowns only once they exist, without delaying the forest deadline.
    void this.ready.then(list, garden ? () => gardenReady.then(list, list) : list);
    // Keep fallback-only callers safe without swallowing errors for warm-up.
    void this.ready.catch(err => {
      if (err?.name !== 'AbortError') console.warn('Using fallback forest:', err);
    });
  }

  weatherCover(): readonly Box3[] { return this.cover; }
  gardenSeasons() { return this.seasons; }
  snowOnSurface(x:number,y:number,z:number) { return this.tracks?.snowOnSurface(x,y,z) ?? false; }

  /** Borrow the ponds’ off-scene passes for load-time GPU warm-up. */
  warmExtras() { return this.ponds.map(p => p.warmExtra()); }

  endRun(_victory: boolean) {
    this.cue('run', () => {
      this.grove?.bodyCover.reset();
      this.loose.reset();
      for (const gate of this.gates.values()) gate.endRun();
    });
  }

  setGateClosing(fortId: number, seconds: number, at?: number) {
    this.cue(`gate ${fortId}`, () => this.gates.get(fortId)?.closing(seconds,at));
  }

  setGateClosed(fortId: number, closed: boolean) {
    this.cue(`gate ${fortId}`, () => {
      const gate = this.gates.get(fortId);
      if (gate) gate.closed = closed;
    });
  }

  setBerserkerGateOpen(open:boolean) { this.setGardenDoorOpen(1,open); }
  setGardenShutterOpen(open:boolean|'closing') { this.cue('shutter', () => this.gardenCues?.setShutterOpen(open)); }
  setGardenDoorOpen(group:1|2|3|4,open:boolean|'waiting'|'closing') { this.cue(`door ${group}`, () => this.gardenCues?.setGateOpen(open,group)); }
  setGardenSeal(season:SealSeason,strength:number) { this.cue(`season ${season}`, () => this.seal?.set(season,strength)); }
  setMapleHallOpen(open:boolean) { this.cue('maple hall', () => this.mapleScreens?.setOpen(open)); }
  setPagodaLit(lit:boolean) { this.cue('lamps', () => this.gardenCues?.setLit(lit)); }

  setBattles(list:readonly BattleView[]) {
    this.wells?.setBattles(list);
    this.memorial?.setBattles(list);
  }

  setSealOpen(fortId: number) { this.cue(`seal ${fortId}`, () => this.rites?.open(fortId)); }

  update(camera: T.PerspectiveCamera, time: number, dt: number, actors?: readonly CharacterView[], projectiles?: readonly ProjectileView[]) {
    if(this.arriving) return; // nothing stands yet
    if(look?.fx.palette) {
      look.daylight.track(camera.position);
      clock.value=time;
    }
    this.tracks?.update(camera.position,time,dt,actors);
    if(this.opening) {
      for(const brush of this.opening) {
        if(look?.enabled.value && look.daylight.weights.value.x>0) brush.update(camera);
        else brush.mesh.visible=false;
      }
    }
    look?.bodies(actors);
    this.bars?.update(time,dt);
    // The berserker's entrance freezes sim time, not the shot. A real pause zeroes dt.
    this.gardenCues?.update(dt);
    this.mapleScreens?.update(dt);
    this.guardian?.update(time,this.gardenCues?.doorProgress ?? 0);
    this.wheel?.update(time);
    if(this.finds?.any) this.finds.update(camera,time);
    this.patio?.update(time);
    this.rites?.update(dt);
    this.papers?.update(dt);
    this.memorial?.update(time,chaseSight(camera) ? actors??[] : []);
    this.mistBed?.update(camera.position,time,actors);
    for (const gate of this.gates.values()) gate.update(time);
    this.sky?.position.copy(camera.position);
    if (this.clouds) this.clouds.material.uniforms.aboveActors.value = clearElevation(camera.position, actors);
    this.updateFog?.(camera.position.y, camera.userData.overview);
    this.leaves?.update(camera.position, time, actors);
    this.hearth?.update(camera.position,time);
    look?.emitters?.sync(this.hearth?.lamp,actors,projectiles,this.root.parent?.userData.sorcererTips);
    this.village?.update(camera,time);
    this.villageGates?.update(time);
    for (const mesh of this.stables) mesh.visible = mesh.geometry.boundingSphere!.distanceToPoint(camera.position) < 250;
    let cameraReady=false;
    for(const {group,bounds,bank} of this.slopes) {
      const distance=bounds.distanceToPoint(camera.position);
      group.visible=distance<(group.visible?hillsideCull:hillsideEnd+1);
      if(group.visible&&bank.selectWindow) {
        if(!cameraReady){camera.updateMatrixWorld();cameraReady=true;}
        group.visible=bank.selectWindow(camera);
      }
    }
    const simDt=this.rustle?.update(time);
    this.hills?.update(camera.position, !!camera.userData.overview);
    this.valleys?.update(camera.position, !!camera.userData.overview);
    this.coarse?.update(camera, this.renderer?.domElement?.height ?? 1080);
    this.standing?.update(camera.position);
    for (const mesh of this.rubble) mesh.visible = mesh.geometry.boundingSphere!.distanceToPoint(camera.position) < 55;
    // Beyond the shadow receivers' range a crease is subpixel. Hysteresis
    // keeps foliage and tower detail steady near the transition radius.
    for (const { near, far, bounds } of this.detailPairs) {
      near.visible = bounds.distanceToPoint(camera.position) < (near.visible ? 58 : 52);
      far.visible = !near.visible;
    }
    if (this.grove?.update(camera, dt, actors, simDt, this.root.parent?.userData.pressed)) this.stems?.update(camera.position,camera.userData.overview);
    this.gardenShake?.restore();
    this.gardenTrees?.(camera.position,dt,actors);
    this.gardenShake?.update(time);
    this.canes?.update(camera,dt,actors);
    this.sight.update(camera,dt,actors,this.grove?.fade.fringe.value);
    this.keepVisible?.(camera.position,actors);
    // After the gates and Sight: a panel that turns see-through on this frame shows the valley on this frame.
    this.sealed?.update(camera);
    this.gardenView?.update(camera, this.sealed?.inside);
    if(!chaseSight(camera)) this.loose.reset();
    else this.loose.update(camera.position,actors,dt,this.root.parent?.userData.hiddenMark);
    if (this.sun) {
      // Snap the shadow volume in light space so static edges do not swim while running.
      const shadow = this.sun.shadow.camera, target = this.sun.target.position;
      const texel = 68 / this.sun.shadow.mapSize.x;
      target.copy(camera.position).applyMatrix4(shadow.matrixWorldInverse);
      target.x = Math.round(target.x / texel) * texel;
      target.y = Math.round(target.y / texel) * texel;
      target.applyMatrix4(shadow.matrixWorld);
      this.sun.position.copy(target).add(this.sunOffset);
    }
    for (const m of this.animated) m.uniforms.time.value = time;
    this.koi?.update(camera,dt,actors,projectiles);
    for(const pond of this.ponds) pond.update(this.renderer!,camera,time,camera.userData.overview?undefined:this.mirrorSight);
  }

  dispose() {
    // Only a whole world can be cleared away: half of one has things on the graphics chip that hang on nothing yet.
    try { this.arriving?.finish?.(); } catch { /* (a building that fails is told through `ready`) */ }
    this.arriving?.load.abort(); this.arriving = undefined;
    this.gardenView?.dispose(); this.gardenView = undefined;
    for(const off of this.coverListeners) off();
    this.coverListeners.length=0;
    this.grove?.bodyCover.reset();
    this.sealed?.dispose(); this.sealed = undefined;
    this.canes?.dispose(); this.canes=undefined;
    this.sight.dispose();
    this.loose.reset();
    this.forestLoad?.abort();
    this.forestLoad = undefined;
    this.ready = Promise.resolve();
    this.gardenChunk = undefined;
    this.root.removeFromParent();
    this.wells?.dispose(); this.wells=undefined;
    this.bars?.dispose(); this.bars = undefined;
    this.finds?.dispose(); this.finds = undefined;
    this.patio?.off?.(); this.patio = undefined;
    this.rites = undefined;
    this.villageGates?.dispose(); this.villageGates = undefined;
    this.rustle?.off(); this.rustle = undefined;
    this.papers?.dispose(); this.papers=undefined;
    this.mistBed?.off(); this.mistBed = undefined;
    this.unbindCaches?.(); this.unbindCaches = undefined;
    this.koi?.off(); this.koi=undefined;
    for(const pond of this.ponds) pond.dispose();
    this.ponds=[]; this.mirrorSight=undefined; this.renderer=undefined;
    if (this.forest) {
      for (const mesh of this.forest.meshes) { mesh.removeFromParent(); mesh.dispose(); }
      this.forest.dispose(); this.forest = undefined;
    }
    // Stables owns its atlas (and releases it with the timber material).
    if (this.tracks) this.tracks.mesh.material.uniforms.yard.value = null;
    const resources = new Set<T.Texture | T.Material | T.BufferGeometry>();
    if(this.seasons) resources.add(this.seasons.texture);
    this.seasons=undefined;
    this.gardenTrees=undefined;
    this.gardenShake=undefined;
    this.seal=undefined;
    this.gardenCues=undefined;
    this.mapleScreens=undefined;
    this.guardian=undefined;
    // The original owns the inkMap lease even if only its clones were drawn.
    if (this.formMaterial) resources.add(this.formMaterial);
    this.formMaterial = null;
    const collect=(mesh:T.Object3D)=>{
      if(!(mesh instanceof T.Mesh))return;
      resources.add(mesh.geometry); resources.add(mesh.material);
      if (mesh.customDepthMaterial) resources.add(mesh.customDepthMaterial);
      if (mesh instanceof T.InstancedMesh) mesh.dispose();
      const shader = mesh.material as T.ShaderMaterial;
      if (shader.uniforms) for (const [name, u] of Object.entries(shader.uniforms)) {
        // Ink materials reference-count the shared pressure texture separately.
        if (name !== 'inkMap' && u.value instanceof T.Texture && !u.value.isRenderTargetTexture) resources.add(u.value);
      }
    };
    this.root.children.forEach(collect);
    this.memorial?.root.traverse(collect);
    this.memorial=undefined;
    for (const view of this.banks) resources.add(view);
    this.banks = [];
    for (const item of resources) item.dispose();
    this.sun?.shadow.dispose(); this.sun = undefined; this.grove = undefined; this.stems = undefined;
    this.cover = [];
    this.keepVisible = undefined;
    this.gates.clear(); this.root.clear(); this.animated = []; this.rubble = []; this.hills = this.valleys = this.standing = undefined; this.coarse?.dispose(); this.coarse = undefined; this.opening=undefined; this.detailPairs = [];
    this.wheel=undefined;
    this.snowBanks=undefined;
    this.hearth = undefined; this.village=undefined; this.stables=[]; this.slopes=[]; this.tracks=undefined;
    this.clouds = undefined;
    this.sky = undefined; this.leaves = undefined; this.updateFog = undefined;
    this.restore?.(); this.restore = undefined;
  }
}
