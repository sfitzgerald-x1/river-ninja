// POC page shell helpers. Owned by the captain.

/**
 * Standard POC overlay: a title + controls help panel, toggled with H.
 * Every POC page should call this so the user knows how to play it.
 */
/** Pass `signal` (an AbortController's) to remove the panel and its key listener on teardown (HMR). */
export function pocOverlay(title: string, lines: string[], corner: 'left' | 'right' = 'right', signal?: AbortSignal): HTMLElement {
  const el = document.createElement('div');
  el.className = `poc-overlay ${corner}`;
  el.innerHTML = `<h1>${title}</h1><ul>${lines.map((l) => `<li>${l}</li>`).join('')}</ul><p class="hint">H or \` : hide/show this panel · click the view to capture the mouse, Esc to release · <a href="${location.pathname.includes('/pages/') ? '../index.html' : './index.html'}">all builds</a></p>`;
  document.body.appendChild(el);
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.code === 'KeyH' || e.code === 'Backquote') el.classList.toggle('hidden');
    },
    { signal },
  );
  signal?.addEventListener('abort', () => el.remove(), { once: true });
  return el;
}
