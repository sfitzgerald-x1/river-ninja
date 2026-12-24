import type { Brush, Ring } from './model';

export type Rival = 'blade' | 'phantom' | 'archer';
export function wearsJacket(role?: string): role is Rival {
  return role === 'blade' || role === 'phantom' || role === 'archer';
}

// Low windward fold for the squads, taller split peak for the assassin,
// and a dark, shallow hood which stays beneath the archer's straw hat.
export function rivalHood(b: Brush, role: Rival) {
  const white = role === 'phantom', bow = role === 'archer', blade = role === 'blade';
  const { sin, cos, max } = Math;
  b.joint = 'hood';
  const rise = bow ? 0 : .028, crownHeight = white ? .13 : bow ? -.09 : .026;
  // Front, half width, top, hem, fold ease. The last two rings turn
  // inside the hood; the recessed face is separate from the lining.
  const rows = [
    [-.329, .002, .094, .09, 0], [-.298, .16, .242, -.114, .44],
    [-.218, .265, .337, -.222, .9], [-.115, .326, .395, -.29, 1],
    [.014, .346, .408, -.306, 1], [.166, .344, .392, -.299, .89],
    [.297, .332, .346, -.254, .68], [.398, .309, .296, -.213, .54],
    [.452, .282, .254, -.197, .35], [.429, .263, .232, -.179, .22], [.215, .228, .181, -.155, 0],
  ];
  b.playerRows(bow ? 3 : 1, 36, rows.length, .009, (a, i) => {
    const [z, w, top, hem, ease] = rows[i];
    const x = -sin(a), y = cos(a), below = max(0, -y);
    const fold = ease * (.013 * sin(5 * a + 3 * z) + .007 * sin(8 * a - 4 * z + .65));
    const brim = max(0, (i - 4) / 5), crown = max(0, y) * ease;
    const peak = white ? .065 * crown ** 5 : blade ? .055 * x * crown : 0;
    return [
      (white ? .96 : bow ? .91 : 1.04) * x * (w + fold + .021 * crown) * (1 - .4 * below * below),
      (top + hem) * .5 + y * ((top - hem) * .5 + fold) - .033 * brim * x * x
        + rise * (1 - below) + (.016 + .73 * crownHeight) * crown + peak,
      z * (blade ? .91 : 1) + fold * .55 + brim * (.047 * y - .128 * below - .04 * x * x) + z * .31 * crown,
    ];
  });
  const black = 3, ivory = 4, amber = 2, ice = 18;
  b.oval(black, 0, .018 + rise, .113, .315, .276, .238, 0, 28);
  for (const side of [-1, 1]) {
    const stroke = (path: [number, number, number][], color = ivory) => {
      const z = color === ivory ? .364 : .372;
      const rings: Ring[] = path.map(([x, y, r]) => [side * x, y + rise, z - 1.3 * x * x, r, .003]);
      b.loft(color, rings, 6, 0, [0, 1, 0]);
    };
    if (bow) {
      stroke([[.045,.065,.001],[.088,.059,.024],[.154,.062,.019],[.221,.08,.0005]], amber);
      stroke([[.064,.067,.002],[.092,.063,.009],[.145,.065,.008],[.177,.072,.0005]]);
      stroke([[.085,.041,.001],[.133,.045,.005],[.218,.055,.001]], amber);
    } else if (white) {
      stroke([[.053,.024,.001],[.089,.028,.017],[.136,.052,.02],[.203,.123,.0005]], ice);
      stroke([[.123,.027,.001],[.167,.055,.008],[.222,.121,.0005]], ice);
      stroke([[.08,.024,.0005],[.114,.04,.007],[.167,.08,.001]]);
    } else {
      stroke([[.028,.034,.0005],[.092,.044,.023],[.123,.048,.026],[.151,.059,.014],[.171,.071,.008],[.202,.091,.0005]]);
      stroke([[.096,.034,.001],[.142,.042,.005],[.162,.05,.003],[.19,.063,.0005]]);
      stroke([[.119,.057,.001],[.147,.072,.005],[.196,.096,.0005]]);
      stroke([[.128,.052,.002],[.169,.071,.004],[.216,.081,.0005]]);
      stroke([[.081,.042,.0004],[.124,.045,.002],[.158,.061,.003],[.191,.075,.0005]], black);
    }
  }
}
