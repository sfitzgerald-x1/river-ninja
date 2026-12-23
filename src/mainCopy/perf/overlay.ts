// Live perf overlay: a frame-time graph (16.7 / 33 / 50 ms guides, hitches in red) with the CPU per system stacked
// under it, plus a stats table (mean / p95 / p99 / max, hitch counts, draw calls, GPU ms). Its own small 2D canvas;
// redraws the graph every frame (a few hundred lineTo calls) and the text 4× a second.
import type { Channel, Probe } from './probe';
import { fmt, summarize } from './stats';

const STACK: { ch: Channel; color: string; label: string }[] = [
  { ch: 'player', color: '#3b6fb6', label: 'player' },
  { ch: 'ai', color: '#c8231c', label: 'AI' },
  { ch: 'chars', color: '#8a4fb0', label: 'chars' },
  { ch: 'world', color: '#2f8f5b', label: 'world' },
  { ch: 'vfx', color: '#e08a1e', label: 'VFX' },
  { ch: 'hud', color: '#7a7a7a', label: 'HUD' },
  { ch: 'scene', color: '#1d1d1d', label: 'scene' },
  { ch: 'post', color: '#b5a642', label: 'post' },
];

export class PerfOverlay {
  readonly el: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private text: HTMLPreElement;
  private lastText = 0;
  private readonly W = 420;
  private readonly H = 150;
  private readonly N = 300; // frames shown

  constructor(private probe: Probe) {
    const el = (this.el = document.createElement('div'));
    el.className = 'rn-perf';
    el.style.cssText =
      'position:fixed;left:12px;bottom:12px;z-index:50;background:#faf6edee;border:1px solid #1d1d1d33;padding:6px 8px;font:11px/1.3 ui-monospace,Menlo,monospace;color:#151515;pointer-events:none';
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.W * dpr;
    this.canvas.height = this.H * dpr;
    this.canvas.style.cssText = `width:${this.W}px;height:${this.H}px;display:block`;
    this.ctx = this.canvas.getContext('2d')!;
    this.ctx.scale(dpr, dpr);
    this.text = document.createElement('pre');
    this.text.style.cssText = 'margin:4px 0 0;white-space:pre';
    const legend = document.createElement('div');
    legend.innerHTML = STACK.map((s) => `<span style="color:${s.color}">■</span>${s.label}`).join(' ') + ' <span style="color:#c8231c">│</span>frame';
    el.append(this.canvas, legend, this.text);
    document.body.appendChild(el);
  }

  update(): void {
    const p = this.probe;
    const c = this.ctx;
    const { W, H, N } = this;
    const n = Math.min(N, p.length);
    const scale = H / 60; // 60 ms full height
    c.clearRect(0, 0, W, H);
    const bw = W / N;
    // stacked CPU per system (bars)
    for (let k = 0; k < n; k++) {
      const f = p.count - n + k;
      let y = H;
      for (const s of STACK) {
        const v = p.value(s.ch, f);
        if (v <= 0) continue;
        const h = v * scale;
        c.fillStyle = s.color;
        c.fillRect(k * bw, y - h, bw + 0.3, h);
        y -= h;
      }
    }
    // guides
    c.lineWidth = 1;
    for (const [ms, col] of [
      [16.7, '#2f8f5b'],
      [33.3, '#e08a1e'],
      [50, '#c8231c'],
    ] as const) {
      c.strokeStyle = col;
      c.globalAlpha = 0.6;
      c.beginPath();
      c.moveTo(0, H - ms * scale);
      c.lineTo(W, H - ms * scale);
      c.stroke();
    }
    c.globalAlpha = 1;
    // frame time line
    c.strokeStyle = '#151515';
    c.lineWidth = 1.2;
    c.beginPath();
    for (let k = 0; k < n; k++) {
      const v = Math.min(60, p.value('frame', p.count - n + k));
      const x = k * bw;
      if (k === 0) c.moveTo(x, H - v * scale);
      else c.lineTo(x, H - v * scale);
    }
    c.stroke();
    c.fillStyle = '#c8231c';
    for (let k = 0; k < n; k++) {
      const v = p.value('frame', p.count - n + k);
      if (v > 33.4) c.fillRect(k * bw - 1, 0, 2.5, 6);
    }
    const t = performance.now();
    if (t - this.lastText > 250 && n > 0) {
      this.lastText = t;
      this.text.textContent = this.describe(Math.min(p.length, 600));
    }
  }

  private describe(n: number): string {
    const p = this.probe;
    const from = p.count - n;
    const s = summarize(p.series('frame', from));
    const mean = (ch: Channel) => {
      let sum = 0;
      for (let f = from; f < p.count; f++) sum += p.value(ch, f);
      return sum / Math.max(1, n);
    };
    const last = p.count - 1;
    const rows = [
      `frame  mean ${fmt(s.mean)}  p95 ${fmt(s.p95)}  p99 ${fmt(s.p99)}  max ${fmt(s.max)} ms  (${fmt(s.fps, 0)} fps, last ${n})`,
      `hitches >33 ms ${s.over33}  >50 ms ${s.over50}   total since start: ${this.hitchTotal()}`,
      `cpu ${fmt(mean('cpu'), 2)}  sim ${fmt(mean('step'), 2)} (player ${fmt(mean('player'), 2)} AI ${fmt(mean('ai'), 2)} phys ${fmt(mean('physics'), 2)})`,
      `chars ${fmt(mean('chars'), 2)}  world ${fmt(mean('world'), 2)}  vfx ${fmt(mean('vfx'), 2)}  hud ${fmt(mean('hud'), 2)}`,
      `scene ${fmt(mean('scene'), 2)} (shadow ${fmt(mean('shadow'), 2)})  post ${fmt(mean('post'), 2)}   GPU ${p.gpuTiming ? `${fmt(mean('gpuScene'), 2)} + ${fmt(mean('gpuPost'), 2)}` : 'n/a'}`,
      `draws ${fmt(p.value('calls', last), 0)}  tris ${fmt(p.value('tris', last) / 1000, 0)}k  programs ${fmt(p.value('programs', last), 0)}  textures ${fmt(p.value('textures', last), 0)}  heap ${fmt(p.value('heap', last), 0)} MB`,
    ];
    return rows.join('\n');
  }

  private hitchTotal(): string {
    const p = this.probe;
    let a = 0;
    let b = 0;
    for (let k = 0; k < p.length; k++) {
      const v = p.at('frame', k);
      if (v > 33.4) a++;
      if (v > 50) b++;
    }
    return `${a} / ${b}`;
  }
}
