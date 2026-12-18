// Full-window hi-DPI canvas helper + POC page shell. Owned by the captain.

export interface CanvasHandle {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  /** CSS pixel size. */
  width: number;
  height: number;
  dpr: number;
  onResize(fn: (w: number, h: number) => void): void;
}

/** Create (or adopt `#game`) a canvas that fills its parent and tracks devicePixelRatio. */
export function createCanvas(parent: HTMLElement = document.body): CanvasHandle {
  let canvas = document.getElementById('game') as HTMLCanvasElement | null;
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.id = 'game';
    parent.appendChild(canvas);
  }
  canvas.tabIndex = 0;
  const ctx = canvas.getContext('2d', { alpha: false })!;
  const listeners: ((w: number, h: number) => void)[] = [];
  const handle: CanvasHandle = {
    canvas,
    ctx,
    width: 0,
    height: 0,
    dpr: 1,
    onResize: (fn) => {
      listeners.push(fn);
      fn(handle.width, handle.height);
    },
  };
  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas!.clientWidth || window.innerWidth;
    const h = canvas!.clientHeight || window.innerHeight;
    canvas!.width = Math.round(w * dpr);
    canvas!.height = Math.round(h * dpr);
    handle.width = w;
    handle.height = h;
    handle.dpr = dpr;
    for (const fn of listeners) fn(w, h);
  };
  window.addEventListener('resize', resize);
  resize();
  canvas.focus();
  return handle;
}

/** Reset to screen space (CSS pixels) for HUD / background drawing. */
export function screenSpace(ctx: CanvasRenderingContext2D, dpr: number): void {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

/**
 * Standard POC overlay: a title + controls help panel in the top-left corner, toggled with H.
 * Every POC page should call this so the user knows how to play it.
 */
export function pocOverlay(title: string, lines: string[]): HTMLElement {
  const el = document.createElement('div');
  el.className = 'poc-overlay';
  el.innerHTML = `<h1>${title}</h1><ul>${lines.map((l) => `<li>${l}</li>`).join('')}</ul><p class="hint">H: hide/show this panel · <a href="../index.html">all builds</a></p>`;
  document.body.appendChild(el);
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyH') el.classList.toggle('hidden');
  });
  return el;
}
