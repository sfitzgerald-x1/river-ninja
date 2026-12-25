// ?stats=1 shows the phone display (meter.ts), on the public site too: it only shows numbers and sets how finely the
// picture is drawn, so it is not one of the debug parameters (game/debugGate.ts). It stays for the visit, for the game
// starts itself anew without it in the address (New run); ?stats=0 or closing the tab ends it.
const KEY = 'rn-stats';

export function statsOn(search: string, visit: () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = () => sessionStorage): boolean {
  const asked = new URLSearchParams(search).get('stats');
  try {
    if (asked === '1') visit().setItem(KEY, '1');
    else if (asked !== null) visit().removeItem(KEY);
    return visit().getItem(KEY) === '1';
  } catch {
    return asked === '1'; // (a browser that keeps nothing)
  }
}
