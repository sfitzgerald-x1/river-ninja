const pad = (v: number) => String(v).padStart(2, '0');
export function clock(seconds: number, precise = false) {
  const ticks = Math.round(seconds * 1000);
  return `${pad(Math.floor(ticks / 60000))}:${pad(Math.floor(ticks / 1000) % 60)}` +
    (precise ? `.${String(ticks % 1000).padStart(3, '0')}` : '');
}

/** "N deaths", the same words on the running HUD and the end screens. */
export const deathsLabel = (n: number) => `${n} ${n === 1 ? 'death' : 'deaths'}`;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** A clear time as m:ss.s. */
export function clearTime(seconds: number) {
  const tenths = Math.round(seconds * 10), m = Math.floor(tenths / 600), sec = (tenths % 600) / 10;
  return `${m}:${sec < 10 ? '0' : ''}${sec.toFixed(1)}`;
}
/** A short date ("Dec 20"). */
export function shortDate(at: number) { const d = new Date(at); return `${MONTHS[d.getMonth()]} ${d.getDate()}`; }
