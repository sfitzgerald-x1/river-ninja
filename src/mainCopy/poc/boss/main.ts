// POC page pages/boss.html: two scenes. DEFAULT: THE SHOGUN, REDESIGNED — the run's final boss in the temple hall
// (./master). `?scene=legacy`: the legacy brute in the old fort (./legacy). T switches scenes.
const scene = new URLSearchParams(location.search).get('scene');
if (scene === 'legacy') void import('./legacy');
else void import('./master');
