import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { Scene } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { createCombatKit } from '../../mechanics/combat';
import { createPlayer } from '../../mechanics/player';
import { graveyard } from '../../mechanics/ronin/testkit';
import { InkCharacterRenderer } from '../../render/characters';
import { forestScarf } from '../../render/ink/forest';
import { CaneMotion } from '../../render/world/caneMotion';

const renderer = new InkCharacterRenderer(), scene = new Scene();
beforeAll(async () => {
  const fs = await import('node:' + 'fs/promises');
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(async url => {
    const bytes = await fs.readFile('public' + url);
    return new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '');
  });
  renderer.init(scene);
  await renderer.ready;
});
afterAll(() => { renderer.dispose(); vi.restoreAllMocks(); });

// Same order as the game. The real cloth can trail the player on launch,
// vanish briefly, or reappear fully formed inside the destination stand.
it.each([1,2])('clears live cloth and the player on every %i-tick render including a Phase jump', stride => {
  const sim = new Sim(graveyard()), { combat } = createCombatKit();
  combat.grantAbility!('phase');
  const player = createPlayer({ spawn: {x:0,y:0,z:-11}, yaw:0, combat });
  sim.add(player);
  renderer.sync([],0,0);
  renderer.attach(sim.events, () => sim.time + FIXED_DT);
  const roots = [];
  for (let z=-16; z<=26; z++) for (let x=-5; x<=5; x++) roots.push(x,0,z,.37);
  const field = new CaneMotion(new Float32Array(roots));
  let shown=0, gap=0, margin=Infinity;
  const seen = new Set<string>();
  for (let tick=0; tick<102; tick++) {
    const press = tick===72 ? ['ability3'] as const : tick===26 ? ['dodge'] as const : [];
    sim.step(scriptedInput(tick<25?['forward']:['forward','sprint'],[...press]),FIXED_DT);
    if (tick%stride) continue;
    const v=player.view(), dt=FIXED_DT*stride;
    // Also exercise slow locomotion, which the keyboard otherwise skips.
    if (tick<25) v.anim='walk';
    renderer.sync([v],dt,sim.time);
    const scarf = forestScarf.get(scene);
    field.update(v,scarf,dt);
    seen.add(v.anim);
    if (scarf) shown++; else if(tick>=72) gap++;
    const data=field.offset.array;
    for (let i=0;i<data.length;i+=4) {
      const x=roots[i]+data[i],z=roots[i+2]+data[i+1];
      // Includes maximum natural lean, knee bow, shaft thickness and both
      // sprays. Check the moving cloth itself, not a synthetic straight tail.
      const width=.12+1.1*data[i+3]+Math.max(.115,data[i+2]);
      margin=Math.min(margin,Math.hypot(x-v.pos.x,z-v.pos.z)-width-.5);
      if (!scarf || Math.abs(z-scarf.points[0].z)>8) continue;
      for (const p of scarf.points) margin=Math.min(margin,Math.hypot(x-p.x,z-p.z)-width-scarf.halfWidth);
    }
  }
  expect(margin).toBeGreaterThan(.09);
  expect(shown).toBeGreaterThan(40);
  expect(gap).toBeGreaterThan(0);
  for(const anim of ['walk','sprint','dodge']) expect([...seen]).toContain(anim);
});
