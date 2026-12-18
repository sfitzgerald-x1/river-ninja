// POC: World Construction — THE ASCENT (?level=ascent). Stage 0: the route map, drawn from the layout table
// (src/world/ascent/layout.ts). The 3D level (buildAscent) joins it in stage 1.
import { pocOverlay } from '../../core/canvas';
import { ASCENT, pathLength } from '../../world/ascent/layout';
import { drawAscentMap } from './ascentMap';

const canvas = document.createElement('canvas');
canvas.style.position = 'fixed';
canvas.style.inset = '0';
document.body.appendChild(canvas);
const draw = () => drawAscentMap(canvas, window.innerWidth, window.innerHeight);
draw();
window.addEventListener('resize', draw);
const total = ASCENT.paths.reduce((a, p) => a + pathLength(p).length, 0);
pocOverlay(
  'World Construction — the ascent (route map)',
  [
    'the run, bottom to top: spawn grove → sakura camp → the Bandit King → gate stairs + shrine alley → mirror pond → the Dragon Empress → the thousand gates → the Hollow Ronin → the great stair → the Shogun',
    `${total.toFixed(0)} m of path, ${ASCENT.stops[ASCENT.stops.length - 1].y - ASCENT.stops[0].y} m of climb`,
    'north up, east to the right',
    '?level=ascent&map=1 — this map (the 3D level arrives in stage 1)',
  ],
  'left',
);
