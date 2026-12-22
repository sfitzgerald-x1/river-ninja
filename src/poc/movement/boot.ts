// pages/movement.html: ?demo=spin opens the air-spin demo (?demo=spin&picture=1 its picture); anything else the movement page.
const spin = new URLSearchParams(location.search).get('demo') === 'spin';
void (spin ? import('./spinPage') : import('./main'));
