// Computers start in the new look (the user, 25 Dec); phones keep Today. `look=today` still opens the old one.
const desktopDefault = true;
export function chooseLook(q: URLSearchParams, touchFirst: boolean) {
  const mode = q.get('look');
  return mode === 'aaa' || (!touchFirst && mode === null && desktopDefault);
}

// A cold Today page has no LUT or grading shader. Change only the next load
// of this URL: no live compilation, automatic reload, or lost checkpoint.
export function phoneChoice(parent: HTMLElement, active: boolean) {
  const button = document.createElement('button');
  button.type = 'button';
  button.style.cssText = 'height:44px;min-width:68px;background:none;border:0;border-left:1px solid #15120f44;font:bold 14px Georgia,serif;color:inherit;touch-action:manipulation';
  const note = document.createElement('small');
  note.style.cssText = 'display:block;font:11px Georgia,serif';
  let next = active;
  function show() {
    button.textContent = next ? 'Low' : 'Today';
    note.textContent = next !== active ? 'on reload' : 'look';
    button.append(note);
    button.setAttribute('aria-label', `Low · grading only on next load`);
    button.setAttribute('aria-pressed', String(next));
  }
  button.addEventListener('click', () => {
    const url = new URL(location.href);
    url.searchParams.set('look', next ? 'today' : 'aaa');
    url.searchParams.delete('fx');
    url.searchParams.delete('tier');
    history.replaceState(history.state, '', url);
    next = !next;
    show();
  });
  show();
  parent.append(button);
}
