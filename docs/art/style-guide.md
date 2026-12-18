# River Ninja · ink in three dimensions

Design for a moving third-person camera. Use ink wash for palette and surface finish, never as a substitute for depth. Check each scene from both sides at eye height, in motion and from high above. A tree should reveal new branches as you circle it; ridges should slide past each other.

* **Paper and pigment.** Start from `core/palette.ts`: warm #f2eee4, paper white #fffaf4, blue-grey #5d7b9b, deep blue #34506e, charcoal #3b3b3e. Lanterns can echo the #f08a4b sun. Use the darkest #151515 for brush tips, contact edges and the hero. No palette edit needed.
* **Distance.** Keep the sky to atmospheric colour and a warm sun. Sculpt near ridges in the collision heightfield. Far peaks use fixed world geometry outside the terrain, never painted backdrops. Overlap cool mountain silhouettes with warm foreground breaks. Ease contrast and line weight out through fog.
* **Forms.** The sun casts shadows across the path and water. Give tree forks, needles, grass and canes real volume even at low detail. Use instanced models in two detail tiers; use grass decor with `tag: 'bush'` for a woody shrub. Two or three matte washes, broken at the terminator, are enough to turn a form. Texture belongs in world space; only the final paper fibres belong on the lens. Taper and split brush marks, vary density, leave holes. Pick out river flow with a few tapering lengthwise blue-grey strokes on an open pale wash.
* **Traversal.** Match the collision box, especially the flat cap. Separate pale tops from ink-dark edges, notch scalable faces with light dry strokes, and keep overhangs small. Grass describes a hide volume, not a solid. Leave the bottom centre of the chase view quiet. Check against the T overlay in motion and with post off.
* **Cast.** The player is the blackest connected mass with the brightest vermilion scarf (#d11a14); alternate a sliver of warm paper against dark surroundings. Enemies use #c8231c / #7c0f0b, black scarves. The shogun alone owns #e3b21c / #9a7108 plate and the crescent. Reserve eye-white, gold and red flashes for signals. Avoid filling red architecture near combat.

## Inspect the integrated valley

`pages/world-art.html?valley=spawn` uses `buildRiverValley()` without dressing the range. Use **G / V** to cycle `spawn`, `village`, `river`, `bridge`, `terraces`, `trunks`, `bamboo`, `canes`, `fort`, `gate`, `gorge`, `falls`, `plateau`; **Q** frames `vista`. Each name works as the `valley` query value. The chase stops use `ThirdPersonCamera` (6.5 m subject to actual obstructions), a static player scale sample and no simulation. **Tab** toggles door visuals (on revisions without `Fort.gate`, add `&door` to preview using the first entrance as a fixture); **T** shows nearby solid bounds, including closed doors. **X** shows the guide. Add `&stats` for full-frame Three draw calls and triangles (including shadow and post passes) and the last 12 animation-frame intervals. This measures browser cadence, not GPU time. Use `game.html` for live mechanics and characters.

Terrain follows the contract's five paint values. Contact, gate tracks and petal catchments share one level-space map. Keep scuffs small and irregular near the player; paths stay warmer than fields. `Fort.gate` is the exact closed door extent; call `world.setGateClosed(fortId, closed)` from `GameEvents.gate`, never from a guess at boss state. The two leaves take 0.25 s to slide, reversible during travel. `GateController` alone handles collision.

At `?valley=trunks` and `?valley=canes`, press **T** to inspect tree pairing. An upright `trunk` solid supplies the bark directly from its box. Matching pine, blossom or bamboo decor at its X/Z adds only the crown, never a second scaled trunk. Keep this centre shared when moving trees. Width and height come from the solid; yaw and scale apply to the branches. A horizontal fallen log remains independent. Unpaired trees are scenery, not obstacles.

## Shared API · `src/render/ink`

```ts
import { createInkMaterial, InkPost } from '../ink';
const cloth = createInkMaterial({color: '#343741', shadowColor: '#080810', bands: 3, strength: 1.2, scale: 1.17});
body.material = cloth; // THREE.SkinnedMesh, InstancedMesh or Mesh
body.castShadow = body.receiveShadow = true;
```

* `createInkMaterial` returns a matte `MeshLambertMaterial`. Three selects skinning automatically from the object. We read the bind-pose position before the bone transform so the brushwork sticks to cloth. Keep the original skeleton, bind matrices and weights; no separate skin flag. In `pages/world-art.html`, compare the same UAL sprint pose with **Z** (bridge close-up), **1** (grove) and **2** (path). The latter use the core chase camera at its default 6.5 m, 60° FOV. Hold **B** to play the clip at half speed. These are material samples with a fixed scarf swatch, not the live character renderer. `scale` is pressure tiles per model unit; use finer strokes on cloth than foliage. `vertexColors`, `side` and `flatShading` are optional. Create variants with the factory rather than cloning (Three does not copy shader hooks). Dispose materials when done.
* Custom GLSL: register `Object.assign(material.uniforms, inkUniforms(material, strength, bands))` once and include the `inkWash` string in the fragment shader. Call `loadInk(restPosition * scale, base, shade, light, rim)` with linear colours and 0…1 light and grazing-angle weights. For terrain use fixed world position; on animated geometry pass the original position through a varying. Do not dispose the shared ink map separately.
* One `InkPost` per stage. Register `stage.onResize((w,h,dpr) => post.setSize(w,h,dpr))`, call `post.render(renderer,scene,camera,time)` instead of the main render, then draw HUD/screen effects. It owns the depth-derived creases, pressure, bleed and paper grain; no override material. Scene and composite are capped at 1920×1080 and upscaled for denser displays. Call `post.dispose()` on teardown.
