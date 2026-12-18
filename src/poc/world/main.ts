// POC: World Construction — picks the level: `?level=ascent` loads the ascent (ascent.ts), anything else the river
// valley (valley.ts).
const level = new URLSearchParams(location.search).get('level');
if (level === 'ascent') void import('./ascent');
else void import('./valley');
