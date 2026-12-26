// The display for measuring on a real phone: open the game with ?stats=1 in the address. Without it this file is never
// loaded (statsOn.ts). It shows what a picture costs, lets him draw the 3D picture coarser ("Size"), and copies a short summary.
//
// How to read it: is the picture time much longer than the work, and does it fall with a smaller size, then the graphics
// chip is the brake. Does it stay, then the processor is.
import type { LoopHooks } from '../../core/loop';
import { browserName, MeterLog, PARTS } from './meterLog';

/** What the display needs of the game, by shape only: it changes nothing in it but the drawing size. */
export interface Metered {
  stage: {
    renderer: { getContext(): unknown; setPixelRatio(v: number): void; setSize(w: number, h: number, style: boolean): void };
    width: number;
    height: number;
    dpr: number;
    onResize(fn: () => void): void;
  };
  post: { setSize(w: number, h: number, dpr: number): void } | null;
  chars: object;
  world: object;
  vfx: object | null;
  hud: object | null;
  /** 30 even pictures a second (paceOn.ts): is it on, and switch it */
  pacing: { readonly on: boolean; set(on: boolean): void };
  /** his speed over the ground, m/s */
  speed: () => number;
  /** where he stands */
  at: () => { readonly x: number; readonly z: number };
  /** false while it loads, in the pause menu and on the end screen: those pictures are not counted */
  playing: () => boolean;
}

const SIZES = [null, 1.5, 1.25, 1] as const;
/** m/s from which on he counts as running */
const RUNS = 4;

type Fn = (...a: unknown[]) => unknown;

export function mountMeter(game: Metered): { watch(h: LoopHooks): LoopHooks } {
  const log = new MeterLog(), { stage } = game;
  const parts = PARTS.map(() => 0);
  let frame = 0, fresh = true, paced = false;
  let work = 0, steps = 0, last = 0, choice = 0, running = false, played = false, touched = -Infinity;
  // (only listens: the game's own touch layer sees every finger as before)
  window.addEventListener('touchmove', () => { touched = performance.now(); }, { capture: true, passive: true });
  const size = () => Math.min(SIZES[choice] ?? stage.dpr, stage.dpr);

  /** Add what `target[name]` takes to a part. A call inside another timed one is counted once. */
  let inside = false;
  const time = (target: object | null, name: string, part: (typeof PARTS)[number]) => {
    const t = target as Record<string, unknown> | null, was = t?.[name], k = PARTS.indexOf(part);
    if (!t || typeof was !== 'function') return;
    t[name] = function (this: unknown, ...a: unknown[]) {
      if (inside) return (was as Fn).apply(this, a);
      inside = true;
      const t0 = performance.now();
      try {
        return (was as Fn).apply(this, a);
      } finally {
        parts[k] += performance.now() - t0;
        inside = false;
      }
    };
  };
  time(game.chars, 'sync', 'figures');
  time(game.chars, 'syncProjectiles', 'figures');
  time(game.world, 'update', 'world');
  time(game.vfx, 'update', 'effects');
  time(game.vfx, 'drawScreen', 'effects');
  time(game.hud, 'update', 'HUD');
  time(game.hud, 'draw', 'HUD');
  const gpu = chip(stage.renderer.getContext() as WebGL2RenderingContext, (ms, tag) => log.addGpu(ms, tag.size, tag.running, tag.paced));
  time(game.post, 'render', 'drawing');
  if (game.post) {
    const p = game.post as unknown as Record<string, Fn>, draw = p.render;
    p.render = function (this: unknown, ...a: unknown[]) {
      gpu.begin({ size: size(), running, paced });
      try {
        return draw.apply(this, a);
      } finally {
        gpu.end();
      }
    };
  }

  const resize = () => {
    const d = size();
    stage.renderer.setPixelRatio(d);
    stage.renderer.setSize(stage.width, stage.height, false);
    game.post?.setSize(stage.width, stage.height, d);
  };
  stage.onResize(() => { if (choice) resize(); }); // (added after the game's own: a turned phone keeps the chosen size)

  listen(log);
  const warmth = heat();

  // --- the panel
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;left:50%;top:max(4px,env(safe-area-inset-top));transform:translateX(-50%);z-index:40;pointer-events:none;' +
    'font:11px/1.35 ui-monospace,Menlo,monospace;color:#f2eee4;background:rgba(15,15,15,.72);border-radius:6px;padding:4px 8px;white-space:pre;text-align:left';
  const out = document.createElement('div'), row = document.createElement('div');
  row.style.cssText = 'display:flex;gap:6px;margin-top:3px;width:max-content;pointer-events:auto';
  const button = (label: string, press: (b: HTMLButtonElement) => void) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.style.cssText = 'font:inherit;color:inherit;background:rgba(255,255,255,.16);border:0;border-radius:4px;padding:7px 10px;touch-action:manipulation';
    for (const t of ['touchstart', 'touchend', 'pointerdown', 'pointerup', 'mousedown'] as const) b.addEventListener(t, (e) => e.stopPropagation());
    b.addEventListener('click', (e) => { e.stopPropagation(); press(b); });
    row.append(b);
    return b;
  };
  const sizeLabel = () => `Size ${size().toFixed(2)}`;
  const sizer = button(sizeLabel(), (b) => {
    // (a size this screen does not reach is skipped)
    do choice = (choice + 1) % SIZES.length; while (choice && SIZES[choice]! >= stage.dpr);
    resize();
    b.textContent = sizeLabel();
  });
  stage.onResize(() => { sizer.textContent = sizeLabel(); });
  const paceLabel = () => (game.pacing.on ? 'Pace 30' : 'Pace off');
  button(paceLabel(), (b) => {
    game.pacing.set(!game.pacing.on);
    b.textContent = paceLabel();
  });
  button('Copy', (b) => {
    const text = log.text([...about(stage, size()), warmth()]);
    void copy(text).then((ok) => {
      b.textContent = ok ? 'Copied' : 'Copy';
      if (!ok) show(text);
      else setTimeout(() => (b.textContent = 'Copy'), 1500);
    });
  });
  box.append(out, row);
  document.body.append(box);

  let shown = 0;
  // A picture stands until the next one is DRAWN, not until the screen's next tick: paced, the loop lets ticks go by.
  const open = () => {
    if (!fresh) return;
    fresh = false;
    if (last > 0 && played) log.add({ at: frame, ms: frame - last, work, steps, parts: parts.slice(), running, finger: performance.now() - touched < 100, size: size(), paced, x: game.at().x, z: game.at().z });
    last = frame;
    work = steps = 0;
    parts.fill(0);
    played = game.playing();
    running = game.speed() > RUNS;
    paced = game.pacing.on;
  };
  // (asked for before the loop asks: at each tick this runs first)
  const tick = (now: number) => {
    requestAnimationFrame(tick);
    frame = now;
    gpu.collect();
    if (now - shown < 500) return;
    shown = now;
    const n = log.now();
    out.textContent = `picture ${n.ms.toFixed(1)} ms   worst in 10 s ${n.worst.toFixed(0)}\nwork ${n.work.toFixed(1)} ms   ${n.steps.toFixed(1)} steps\n` +
      // (two short lines: beside it the HUD, the fullscreen and the menu button stay free)
      [0, 3].map((k) => PARTS.slice(k, k + 3).map((p, i) => `${p} ${n.parts[k + i].toFixed(1)}`).join('  ')).join('\n');
  };
  requestAnimationFrame(tick);

  return {
    watch: (h) => ({
      step(dt) {
        open();
        const t0 = performance.now();
        inside = true;
        try {
          h.step(dt);
        } finally {
          inside = false;
          const d = performance.now() - t0;
          work += d;
          parts[0] += d;
          steps++;
        }
      },
      render(alpha, frameDt) {
        open();
        const t0 = performance.now();
        try {
          h.render(alpha, frameDt);
        } finally {
          fresh = true;
          work += performance.now() - t0;
        }
      },
    }),
  };
}

/** "Long animation frames", by the shape the browser gives them (not in TypeScript's own list yet). */
interface LongFrame { startTime: number; duration: number; styleAndLayoutStart: number; scripts: { invoker: string; duration: number }[] }
let cleaner: FinalizationRegistry<number> | null = null; // (kept here: a registry nobody holds is thrown away itself)

/** What the browser tells of its own accord about a long picture. It gives the memory in use only as a rough, seldom renewed number on a
 *  public page, but a thing nobody holds any more is reported once a big clean-up has taken it: so that is how we learn of one. */
function listen(log: MeterLog): void {
  try {
    if (PerformanceObserver.supportedEntryTypes.includes('long-animation-frame')) {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as unknown as LongFrame[]) {
          const top = e.scripts.reduce<LongFrame['scripts'][number] | null>((a, s) => (a && a.duration >= s.duration ? a : s), null);
          const page = e.styleAndLayoutStart > 0 ? e.startTime + e.duration - e.styleAndLayoutStart : 0;
          log.addBusy({ from: e.startTime, ms: e.duration, page, script: top ? `${top.invoker} ${top.duration.toFixed(0)}` : '' });
        }
      }).observe({ type: 'long-animation-frame' });
      log.hears = true;
    }
    // (held for ten seconds first: a thing let go at once is already taken by the small clean-ups, several a second)
    const drop = () => {
      const held: object[] = [{}];
      cleaner!.register(held[0], 0);
      setTimeout(() => { held.length = 0; }, 10000);
    };
    cleaner = new FinalizationRegistry(() => { log.addCleanUp(performance.now()); drop(); });
    drop();
  } catch { /* (an older browser: the summary says "unknown") */ }
}

/** What the browser tells of the phone's own state: the battery (Chrome does), and how hard pressed the processor is (few do). No browser
 *  gives a temperature. */
function heat(): () => string {
  interface Battery { level: number; charging: boolean }
  const nav = navigator as Navigator & { getBattery?: () => Promise<Battery> }, seen: Record<string, number> = {};
  let battery: Battery | null = null, first = 0;
  void nav.getBattery?.().then((b) => { battery = b; first = b.level; }).catch(() => {});
  try {
    const Observer = (window as unknown as { PressureObserver?: new (f: (r: { state: string }[]) => void) => { observe(s: string, o: object): Promise<void> } }).PressureObserver;
    if (Observer) void new Observer((r) => { for (const { state } of r) seen[state] = (seen[state] ?? 0) + 1; }).observe('cpu', { sampleInterval: 2000 }).catch(() => {});
  } catch { /* (not told: the line says so) */ }
  return () => {
    const told = Object.entries(seen).map(([state, n]) => `${state} ${n}x`).join(', ');
    return `battery ${battery ? `${(first * 100).toFixed(0)}% -> ${(battery.level * 100).toFixed(0)}%${battery.charging ? ', charging' : ''}` : 'unknown'}, processor under pressure: ${told || 'unknown'}`;
  };
}

function about(stage: Metered['stage'], size: number): string[] {
  const gl = stage.renderer.getContext() as WebGL2RenderingContext, name = gl.getExtension('WEBGL_debug_renderer_info');
  return [
    `River Ninja, phone display: ${browserName(navigator.userAgent)}`,
    `screen ${stage.width}x${stage.height} at ${devicePixelRatio.toFixed(2)}, drawn at ${size.toFixed(2)} (${gl.drawingBufferWidth}x${gl.drawingBufferHeight})`,
    `chip ${name ? String(gl.getParameter(name.UNMASKED_RENDERER_WEBGL)) : 'unknown'}`,
    navigator.userAgent,
  ];
}

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** The browser refused the clipboard: the text in a field, marked, to be copied by hand. A tap beside it closes it. */
function show(text: string): void {
  const veil = document.createElement('div'), field = document.createElement('textarea');
  veil.style.cssText = 'position:fixed;inset:0;z-index:41;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center';
  field.style.cssText = 'width:80%;height:70%;font:12px ui-monospace,Menlo,monospace';
  field.readOnly = true;
  field.value = text;
  veil.addEventListener('click', (e) => { if (e.target === veil) veil.remove(); });
  veil.append(field);
  document.body.append(veil);
  field.focus();
  field.select();
}

interface Tag { size: number; running: boolean; paced: boolean }
/** The graphics chip's own time for a picture, where the browser gives it away (EXT_disjoint_timer_query_webgl2). */
function chip(gl: WebGL2RenderingContext, done: (ms: number, tag: Tag) => void): { begin(tag: Tag): void; end(): void; collect(): void } {
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  if (!ext) return { begin() {}, end() {}, collect() {} };
  const free = Array.from({ length: 6 }, () => gl.createQuery()!), waiting: { q: WebGLQuery; tag: Tag }[] = [];
  let open = false;
  return {
    begin(tag) {
      const q = open ? undefined : free.pop();
      if (!q) return;
      gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
      waiting.push({ q, tag });
      open = true;
    },
    end() {
      if (open) gl.endQuery(ext.TIME_ELAPSED_EXT);
      open = false;
    },
    collect() {
      const broken = gl.getParameter(ext.GPU_DISJOINT_EXT) as boolean;
      while (waiting.length && gl.getQueryParameter(waiting[0].q, gl.QUERY_RESULT_AVAILABLE)) {
        const { q, tag } = waiting.shift()!, ms = (gl.getQueryParameter(q, gl.QUERY_RESULT) as number) / 1e6;
        if (!broken && ms > 0) done(ms, tag);
        free.push(q);
      }
    },
  };
}
