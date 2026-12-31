/**
 * The browser can take the graphics chip away from a page, on a phone mostly while it is in the background, and may give it
 * back empty. Where the page has kept no copy of the scenery (oneCopy.ts) nothing can fill it again, so the page is loaded
 * anew and the run goes on from its save. By itself at most once a minute: a phone that loses it again and again would
 * otherwise reload without end. After that, and where the chip does not come back, he is asked.
 */
const PAUSE = 60_000, GRACE = 3_000, KEY = 'rn-picture-reload';

/** May the page load itself anew now? Without a storage nobody would remember the last time: then he is asked. */
export function mayReload(now = Date.now(), storage: () => Pick<Storage, 'getItem' | 'setItem'> = () => sessionStorage): boolean {
  try {
    const store = storage(), last = Number(store.getItem(KEY) ?? -Infinity);
    if (Math.abs(now - last) < PAUSE) return false;
    store.setItem(KEY, String(now));
    return store.getItem(KEY) === String(now);
  } catch {
    return false;
  }
}

function ask(): void {
  if (document.getElementById('lost-picture')) return;
  const page = document.createElement('button');
  page.id = 'lost-picture';
  page.type = 'button';
  page.style.cssText = 'position:fixed;inset:0;z-index:100;width:100%;border:0;background:#efe9dc;color:#151515;font:600 24px Georgia,serif;touch-action:manipulation';
  page.textContent = 'The picture was lost. Tap to go on from your last save.';
  page.addEventListener('click', () => location.reload());
  document.body.append(page);
  page.focus();
}

let watching = false;
export function watchPicture(): void {
  if (watching || typeof window === 'undefined') return;
  watching = true;
  // (these events do not bubble: the window hears them on their way down. A canvas outside the page is the power card's)
  const ours = (e: Event) => !!(e.target as Element | null)?.isConnected;
  let waiting: ReturnType<typeof setTimeout> | undefined;
  window.addEventListener('webglcontextlost', (e) => {
    if (!ours(e)) return;
    clearTimeout(waiting);
    waiting = setTimeout(ask, GRACE); // (it does not come back by itself)
  }, { capture: true });
  window.addEventListener('webglcontextrestored', (e) => {
    if (!ours(e)) return;
    clearTimeout(waiting);
    if (mayReload()) location.reload(); else ask();
  }, { capture: true });
}
