import { abilityButtons, type Button } from './gestures';

// Brush silhouettes on a broken ink seal. Unequal stroke weights keep the marks
// legible even over fine branches, without filters or a per-frame canvas pass.
const marks: Record<Button, string> = {
  ability1: 'M10 24 Q24 23 36 18 L29 26 31 29 21 36 24 30Z M17 42 Q28 35 37 23 L34 20 53 15 45 37 43 30 Q32 41 14 47Z M27 48 L44 37 38 45Z',
  ability2: 'M31 9 Q46 19 40 32 Q45 29 47 23 C56 39 46 53 34 53 Q41 46 32 32 Q31 41 26 43 Q23 47 28 53 C13 49 10 35 19 24 L20 33 Q32 22 31 9Z',
  ability3: 'M41 11 Q18 29 40 42 Q46 45 53 39 C42 58 12 51 15 31 Q17 14 41 11Z M44 16 L46 23 54 26 46 28 42 36 40 29 33 26 41 24Z',
  jump: 'M14 33 Q24 22 31 12 L35 14 Q39 22 51 31 L46 30 47 33 Q37 29 32 23 Q27 29 14 33 M19 44 Q28 35 31 29 L35 30 Q38 36 46 41 L42 41 44 44 33 38 Q27 43 19 44 M29 49 L32 43 35 46 30 53Z',
  dodge: 'M11 26 Q27 26 36 23 L29 17 Q41 19 52 28 L31 46 33 42 27 44 38 32 Q20 33 15 30 L30 29Z M10 38 Q21 34 30 35 L25 39 17 39 21 38Z',
  throw: 'M34 10 Q35 21 40 26 L53 32 Q42 34 38 40 L31 53 Q31 42 24 38 L11 31 Q23 31 27 24Z M36 32 A4 4 0 1 0 28 32 A4 4 0 1 0 36 32',
  sneak: 'M10 23 Q33 41 54 22 L47 33 51 39 44 36 41 38 42 45 36 40 29 40 24 46 23 39 20 37 13 41 17 33Z',
  lock: 'M12 32 Q12 15 29 13 L26 17 Q20 19 17 28Z M35 12 Q51 14 52 30 L48 26 Q46 19 37 17Z M52 35 Q49 52 34 51 L38 47 Q45 44 48 37Z M29 52 Q13 51 12 35 L17 38 Q19 45 27 47Z M32 23 L39 32 32 41 25 32Z',
  interact: 'M22 37 Q40 20 51 12 Q47 23 29 41 L35 47 32 50 25 44 17 53 11 47 20 39 14 32 16 29Z M15 14 L18 20 24 22 18 24 15 30 13 24 7 22 13 20Z',
};

export const ring = `<path fill="currentColor" d="M41 4C18 -2 1 16 3 35S27 68 47 57Q59 50 60 37L61 41Q63 18 46 9L49 12Q58 19 57 32C57 48 44 58 30 57C12 56 4 39 9 24Q15 4 41 5Z"/>
  <path fill="currentColor" opacity=".8" d="M14 14Q35 -4 54 15Q42 4 25 10L28 8Z M4 47Q15 64 37 62Q13 66 4 47 M59 19L63 34 62 24Z"/>`;

export function seal(action: Button, angle: number) {
  const ability = abilityButtons.some(b => action === b);
  return `<svg aria-hidden="true" viewBox="${ability ? '-3 -3 70 70' : '0 0 64 64'}">
    <circle cx="32" cy="32" r="28" fill="currentColor" fill-opacity=".72" stroke="#fff9e8" stroke-opacity=".75" stroke-width="2.6"/>
    <g transform="rotate(${angle} 32 32)">${ring}</g>
    <path class="mark" fill="#fff9e8" fill-rule="evenodd" d="${marks[action]}"/>
    ${ability ? '<circle class="progress" cx="32" cy="32" r="29" transform="rotate(-90 32 32)" fill="none" pathLength="100" stroke-dasharray="100" stroke-width="4"/>' : ''}
  </svg>`;
}
