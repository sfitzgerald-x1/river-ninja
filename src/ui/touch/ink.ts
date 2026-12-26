import { abilityButtons, type Button } from './gestures';

// Brush silhouettes on a broken ink seal. Unequal stroke weights keep the marks
// legible even over fine branches, without filters or a per-frame canvas pass.
const marks = {
  ability1: 'M12 11 Q17 19 25 21 L32 16 39 21 Q47 19 52 11 L48 28 54 26 49 41 43 38 41 48 32 54 23 48 21 38 15 41 10 26 16 28Z M17 27 Q20 38 30 34Z M47 27 Q44 38 34 34Z M25 40 L30 45 32 41 34 45 39 40 37 47 27 47Z',
  ability2: 'M34 7 C32 18 51 19 49 34 Q47 44 36 46 Q42 38 32 29 Q32 34 27 37 Q23 41 28 46 C14 43 11 31 19 21 L20 29 Q30 22 25 14 L31 18Z M41 9 L52 18 49 23Z',
  ability3: 'M8 32 Q20 16 35 19 L30 24 Q23 24 16 32 L21 37 17 41Z M56 32 Q44 48 29 45 L34 40 Q41 40 48 32 L43 27 47 23Z M12 51 L46 12 53 12 19 52Z',
  jump: 'M14 33 Q24 22 31 12 L35 14 Q39 22 51 31 L46 30 47 33 Q37 29 32 23 Q27 29 14 33 M19 44 Q28 35 31 29 L35 30 Q38 36 46 41 L42 41 44 44 33 38 Q27 43 19 44 M29 49 L32 43 35 46 30 53Z',
  heavy: 'M10 13 L16 9 25 19 32 13 36 17 30 24 Q42 34 54 50 L45 47 48 52 Q33 44 21 32 L15 38 11 34 20 24Z M36 23 Q49 30 54 42 L43 31Z M20 37 L38 53 24 46Z',
  sprint: 'M8 13L18 13 36 31 18 50 8 50 23 31Z M29 13L39 13 57 31 39 50 29 50 44 31Z M5 27L16 29 9 34 3 33Z',
  dodge: 'M11 26 Q27 26 36 23 L29 17 Q41 19 52 28 L31 46 33 42 27 44 38 32 Q20 33 15 30 L30 29Z M10 38 Q21 34 30 35 L25 39 17 39 21 38Z',
  throw: 'M39 8 Q31 13 25 22 L26 25 Q14 23 8 25 Q13 33 22 39 L25 38 Q23 50 25 56 Q33 51 39 42 L38 39 Q50 41 56 39 Q51 31 42 25 L39 26 Q41 14 39 8Z M37 32 A5 5 0 1 0 27 32 A5 5 0 1 0 37 32',
  sneak: 'M10 23 Q33 41 54 22 L47 33 51 39 44 36 41 38 42 45 36 40 29 40 24 46 23 39 20 37 13 41 17 33Z',
  drink: 'M32 8 Q40 17.5 40 22 A8 8 0 0 1 24 22 Q24 17.5 32 8Z',
  lock: 'M12 32 Q12 15 29 13 L26 17 Q20 19 17 28Z M35 12 Q51 14 52 30 L48 26 Q46 19 37 17Z M52 35 Q49 52 34 51 L38 47 Q45 44 48 37Z M29 52 Q13 51 12 35 L17 38 Q19 45 27 47Z M32 23 L39 32 32 41 25 32Z',
};

export const faces = {
  attack: { label: 'Attack', path: marks.heavy },
  heavy: { label: 'Heavy', path: marks.heavy },
  spin: { label: 'Spin', path: 'M6 36C5 18 36 2 52 23L56 14L58 32L38 31L48 27C41 14 12 22 6 36 M58 34C57 49 28 63 12 44L9 53L7 36L27 36L17 40C26 52 52 44 58 34' },
  assassinate: { label: 'Silent kill', path: 'M7 26Q32 13 57 26L52 43Q32 55 12 43Z M13 28L29 34L25 36L16 34Z M51 28L35 34L39 36L48 34Z M12 54L51 7L55 10L16 57Z' },
  backstab: { label: 'Backstab', path: 'M8 17L12 10L25 18L30 10L35 13L30 22L50 34L58 46L44 43L24 31L19 39L14 36L20 25Z M6 41L27 39L33 44Z M18 51L39 47L45 51Z' },
  finish: { label: 'Finish', path: 'M6 36L19 37L15 53L32 43L51 53L45 38L59 37L41 32L32 40L23 32Z M10 12L16 7L27 21L43 10L39 20L53 15L31 36Z' },
  plunge: { label: 'Plunge', path: 'M28 5H36V17H46V22H36V48L32 56L28 48V22H18V17H28Z M6 19L14 30L14 40Z M58 19L50 30L50 40Z' },
};
export type SwordFace = keyof typeof faces;
const words: Record<Button | 'sprint', string> = {
  sprint: 'Sprint',
  heavy: faces.attack.label, jump: 'Jump', dodge: 'Dodge', throw: 'Star', lock: 'Lock', sneak: 'Sneak',
  ability1: 'Berserk', ability2: 'Fire', ability3: 'Phase',
};

export const ring = `<path fill="currentColor" d="M41 4C18 -2 1 16 3 35S27 68 47 57Q59 50 60 37L61 41Q63 18 46 9L49 12Q58 19 57 32C57 48 44 58 30 57C12 56 4 39 9 24Q15 4 41 5Z"/>
  <path fill="currentColor" opacity=".8" d="M14 14Q35 -4 54 15Q42 4 25 10L28 8Z M4 47Q15 64 37 62Q13 66 4 47 M59 19L63 34 62 24Z"/>`;

export function seal(action: Button | 'drink' | 'sprint', angle: number) {
  // A drop above a nearly solid ground so both read over water and snow.
  if (action === 'drink') return `<svg aria-hidden="true" viewBox="0 0 64 64">
    <circle cx="32" cy="32" r="28" fill="currentColor" fill-opacity=".92" stroke="#fff9e8" stroke-opacity=".75" stroke-width="2.6"/>
    <g transform="rotate(${angle} 32 32)">${ring}</g>
    <path class="mark" fill="#cfeaf2" d="${marks.drink}"/>
    <text x="32" y="45" text-anchor="middle" fill="#fff9e8" font-family="'Iowan Old Style', Georgia, serif" font-weight="bold" font-size="16">Drink</text>
    <circle class="progress" cx="32" cy="32" r="29" transform="rotate(-90 32 32)" fill="none" pathLength="100" stroke-dasharray="100" stroke-dashoffset="100" stroke-width="5"/>
  </svg>`;
  const ability = abilityButtons.some(b => action === b);
  const sword = action === 'heavy';
  const size = sword ? 11 : action === 'ability1' ? 12 : 14;
  return `<svg aria-hidden="true" viewBox="0 0 64 64">
    <circle cx="32" cy="32" r="30" fill="currentColor" fill-opacity=".94" stroke="${sword ? '#ffda88' : '#fff9e8'}" stroke-width="1.2"/>
    <g transform="rotate(${angle} 32 32)">${ring}</g>
    <g transform="translate(12 6) scale(.625)"><path class="mark" fill="#fff9e8" fill-rule="evenodd" d="${marks[action]}"/></g>
    <text x="32" y="${sword ? 50 : 52}" text-anchor="middle" fill="#fff9e8" font-family="Georgia, serif" font-weight="bold" font-size="${size}">${words[action]}</text>
    ${ability || sword ? '<circle class="progress" cx="32" cy="32" r="30" transform="rotate(-90 32 32)" fill="none" pathLength="100" stroke-dasharray="100" stroke-dashoffset="100" stroke-width="3"/>' : ''}
    ${action === 'ability2' ? [23, 32, 41].map(x => `<circle class="pip" cx="${x}" cy="58" r="3.5"/>`).join('') : ''}
  </svg>`;
}
