// Perf POC: the REAL integrated game (src/game/main.ts), instrumented from outside, with a live frame-time / per-system
// budget overlay. `?run=1` drives a scripted camera run along the level's route (player on rails at running speed,
// camera follow + look-around) and publishes a report on `window.__perf` for src/perf/bench.mjs.
//   pages/perf.html                         play the valley with the overlay
//   pages/perf.html?level=ascent            the ascent (where the game build supports it)
//   pages/perf.html?run=1[&speed=9][&look=1] the scripted benchmark run
import { pocOverlay } from '../../core/canvas';
import type { RoutePoint } from '../../world';
import { MAIN_ROUTE } from '../../world';
import { instrument, type Driver } from '../../perf/instrument';
import { PerfOverlay } from '../../perf/overlay';
import { Probe } from '../../perf/probe';
import { buildReport, framesCsv, type PerfReport } from '../../perf/report';
import { Rail, lookAround, type RailPoint } from '../../perf/route';

const q = new URLSearchParams(location.search);
const scripted = q.has('run');
const speed = Number(q.get('speed') ?? 9);
const look = Number(q.get('look') ?? 1);
const tail = Number(q.get('tail') ?? 2); // seconds held at the route's end

const probe = new Probe();
const cap = instrument(probe);
const perf = {
  probe,
  cap,
  done: false,
  error: '' as string,
  report: null as PerfReport | null,
  load: {} as Record<string, number>,
  csv: () => '',
  gpu: '',
};
(window as unknown as { __perf: typeof perf }).__perf = perf;

const overlay = q.get('overlay') === '0' ? null : new PerfOverlay(probe);
let overlayFrame = 0;
const driver: Driver = {
  afterFrame() {
    // the scripted run redraws the overlay at 10 Hz so the probe measures the game, not the overlay
    if (overlay && (!scripted || overlayFrame++ % 6 === 0)) overlay.update();
  },
};
cap.driver = driver;
cap.onDriverError = (e) => {
  perf.error = String((e as Error)?.stack ?? e);
  perf.done = true;
};

pocOverlay('River Ninja — performance probe', [
  'The real game, instrumented: frame time + CPU per system (sim/player, AI, physics, characters, world, VFX, HUD, scene render, post) and GPU time per pass',
  'Graph (bottom left): stacked CPU bars per system, black line = frame time, guides at 16.7 / 33 / 50 ms, red ticks = hitches',
  'Play as normal: W A S D · Space · Shift · left click · E · Q — see the game\'s pause sheet (Tab)',
  '<b>?run=1</b> scripted run along the route (camera follow + look-around) · <b>&speed=</b>m/s · <b>&look=0</b> no look-around · <b>?level=ascent</b>',
  'Headless benchmark: <code>node src/perf/bench.mjs</code> (ANGLE Metal, 1920×1080)',
]);

async function routeFor(level: string): Promise<RailPoint[]> {
  if (level === 'ascent') {
    // the ascent lives on rn/world until it lands: resolve it at build time when present
    const mods = import.meta.glob('../../world/ascent/route.ts');
    const load = mods['../../world/ascent/route.ts'];
    if (load) return ((await load()) as { ASCENT_ROUTE: RoutePoint[] }).ASCENT_ROUTE.map((p) => ({ x: p.x, z: p.z, note: p.note }));
    throw new Error('no ascent route in this build');
  }
  return MAIN_ROUTE.map((p) => ({ x: p.x, z: p.z, note: p.note }));
}

function gpuName(): string {
  const gl = cap.renderer?.getContext();
  if (!gl) return '';
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
}

void (async () => {
  const nav = performance.timeOrigin;
  void nav;
  const t0 = performance.now();
  await import('../../game/main');
  cap.bootedAt = performance.now();
  perf.load.moduleStartMs = t0;
  perf.load.bootedMs = cap.bootedAt;
  perf.gpu = gpuName();
  const sim = cap.sim;
  if (!sim) throw new Error('perf: the game never created a Sim');
  await new Promise<void>((res) => sim.events.on('playerSpawn', (e) => e.reason === 'start' && res()));
  cap.spawnAt = performance.now();
  perf.load.firstFrameMs = cap.firstFrameAt;
  perf.load.interactiveMs = cap.spawnAt;
  probe.note('spawn (interactive)');
  if (!scripted) return;

  const levelName = q.get('level') === 'ascent' ? 'ascent' : 'valley';
  const rail = new Rail(await routeFor(levelName));
  cap.invulnerable = true;
  const player = cap.player!;
  const startFrame = probe.frame;
  const allocStart = probe.allocMB;
  const whereByFrame: { frame: number; where: string }[] = [];
  let s = 0;
  let y = player.pos.y;
  let lastSeg = -1;
  let held = 0;
  let finished = false;
  let simT = 0;
  driver.beforeStep = (sm, dt) => {
    if (finished) return;
    simT += dt;
    s = Math.min(rail.length, s + speed * dt);
    if (s >= rail.length) held += dt;
    const p = rail.sample(s);
    if (p.seg !== lastSeg) {
      lastSeg = p.seg;
      const note = rail.pts[p.seg].note;
      if (note) {
        probe.where = note;
        probe.note(`enter ${note}`);
        whereByFrame.push({ frame: probe.frame, where: note });
      }
    }
    y = sm.physics.groundHeight(p.x, p.z, y + 2.5).y;
    const moving = s < rail.length;
    player.pos.x = p.x;
    player.pos.y = y;
    player.pos.z = p.z;
    player.vel.x = moving ? Math.sin(p.yaw) * speed : 0;
    player.vel.y = 0;
    player.vel.z = moving ? Math.cos(p.yaw) * speed : 0;
    // the real player exposes yaw as a getter over its motor body
    const body = (player as unknown as { body?: { yaw?: number } }).body;
    if (body && typeof body.yaw === 'number') body.yaw = p.yaw;
    if (held >= tail) finished = true;
  };
  driver.beforeFollow = (cam) => {
    const p = rail.sample(s);
    const l = lookAround(simT, look);
    cam.yaw = p.yaw + l.yaw;
    cam.pitch = l.pitch;
    return { autoYaw: null };
  };
  await new Promise<void>((res) => {
    const check = () => (finished ? res() : requestAnimationFrame(check));
    check();
  });
  const end = probe.frame;
  const where = (f: number) => {
    let w = 'start';
    for (const e of whereByFrame) if (e.frame <= f) w = e.where;
    return w;
  };
  const report = buildReport(probe, startFrame, end, `${levelName} run @ ${speed} m/s, ${innerWidth}×${innerHeight}×${devicePixelRatio}`, where);
  report.heap.allocMBps = (probe.allocMB - allocStart) / Math.max(0.001, report.durationS);
  perf.report = report;
  perf.csv = () => framesCsv(probe, startFrame, end);
  perf.done = true;
})().catch((e) => {
  perf.error = String(e?.stack ?? e);
  perf.done = true;
  console.error(e);
});
