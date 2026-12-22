// Debug gate (user: "let's make sure the ` debug menu isnt active in what we deploy on cloudflare, same with the url
// params"). The backquote section menu and every debug / test URL parameter work only in a dev server (`vite`, which is
// what the user runs locally) or in a build made with VITE_DEBUG=1 (test builds). The deployed site (site.yml builds
// without it) ignores them: ?debug, ?at, ?yaw, ?skip, ?bosshp, ?test and ?powercard do nothing there.
// Not gated: ?seed (share links keep it), ?level (the level the link names), ?newrun (the pause screen's New run).

/** URL parameters that only debug and test builds honour. */
export const DEBUG_PARAMS = ['debug', 'at', 'yaw', 'skip', 'bosshp', 'test', 'powercard', 'kills'] as const;

/** True in the dev server and in builds made with VITE_DEBUG=1; false in the deployed site. */
export function debugAllowed(env: { DEV?: boolean; VITE_DEBUG?: string } = import.meta.env as { DEV?: boolean; VITE_DEBUG?: string }): boolean {
  return !!env.DEV || env.VITE_DEBUG === '1';
}

/** The page's query with every debug parameter removed when debug is not allowed (unchanged otherwise). */
export function gatedParams(search: string, allowed: boolean = debugAllowed()): URLSearchParams {
  const q = new URLSearchParams(search);
  if (!allowed) for (const k of DEBUG_PARAMS) q.delete(k);
  return q;
}

/** `location.search` as the game should read it. */
export function gatedSearch(): string {
  if (typeof location === 'undefined') return '';
  const q = gatedParams(location.search);
  const s = q.toString();
  return s ? `?${s}` : '';
}
