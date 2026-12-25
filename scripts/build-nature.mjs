// node scripts/build-nature.mjs [directory containing extracted Quaternius glTF files]
// Run offline after npm install. No runtime dependency on the source kit.
import { mkdir, writeFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { Document, NodeIO, Logger } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, mergeDocuments, meshopt, prune, simplifyPrimitive, unpartition, weld } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const src = process.argv[2] ?? '../river-ninja-assets/nature';
const out = 'public/nature';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder': MeshoptEncoder});
await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready, mkdir(out, { recursive: true })]);
const log = new Logger(Logger.Verbosity.WARN);
const library = new Document().setLogger(log);
const textures = new Map();
const smooth = x => (x = Math.max(0, Math.min(1, x)), x * x * (3 - 2 * x));

// Art-directed offsets at the first crotch, as fractions of total tree height.
// The originals include windswept/leaning trees. Recenter the lower stem instead
// of translating individual branches, then preserve the whole fork silhouette.
const offsets = {
  Pine: [[0,-.04],[0,-.04],[0,-.035],[0,-.04],[.01,-.04]],
  GiantPine: [[0,.01],[-.02,0],[.02,0]],
  // Slots only (see stub): the game grows its own sakura in these five.
  CherryBlossom: [null,null,null,null,null],
  CommonTree: [[0,.04],[.01,.05],[0,.03]],
  TwistedTree: [[.1,-.08],[-.04,0],[0,-.05]],
};

async function image(texture, leaf) {
  const uri = texture.getURI();
  if (!textures.has(uri)) {
    const pixels = sharp(texture.getImage()).resize(leaf ? 256 : 512).greyscale();
    // Keep the artist's cutout; use a luminous neutral wash so the shader
    // can vary pigment without retaining the kit's saturated green or violet.
    const bytes = leaf ? await sharp(texture.getImage()).resize(256).ensureAlpha().linear([0,0,0,1],[255,255,255,0]).png({ palette: true }).toBuffer()
      : await pixels.normalize().linear(.68,76).jpeg({ quality: 78 }).toBuffer();
    textures.set(uri, bytes);
  }
  texture.setImage(textures.get(uri)).setMimeType(leaf ? 'image/png' : 'image/jpeg').setURI('');
}

// nature.ts swaps the cherries' geometry for sprig() on load, but still reads
// their node names, primitive order and bark / blossom materials. Ship one
// triangle per primitive. Its proportions differ by variant and primitive:
// dedup() merges identical meshes whatever their names, and quantizing
// cancels a mere difference in size.
function stub(doc, mesh, index) {
  const buffer = doc.getRoot().listBuffers()[0];
  const accessor = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  for (const [i, p] of mesh.listPrimitives().entries()) {
    const width = .1*index + .05*i;
    for (const semantic of p.listSemantics()) p.setAttribute(semantic, null);
    p.setAttribute('POSITION', accessor('VEC3', new Float32Array([0,0,0, width,0,0, 0,1,0])))
      .setAttribute('TEXCOORD_0', accessor('VEC2', new Float32Array([0,0, 1,0, 0,1])))
      .setIndices(accessor('SCALAR', new Uint16Array([0,1,2])));
  }
}

async function add(species, index, center) {
  const name = `${species}_${index}`;
  const doc = await io.read(join(src, `${name}.gltf`));
  doc.setLogger(log);
  const node = doc.getRoot().listNodes()[0], mesh = node.getMesh();
  node.setName(name); mesh.setName(name);
  if (!center) stub(doc, mesh, index);
  const [dx,dz] = center ?? [0,0];
  const height = Math.max(...mesh.listPrimitives().map(p => p.getAttribute('POSITION').getMax([])[1]));
  const pine = species.endsWith('Pine');
  const spread = species === 'Pine' ? .98 : species === 'GiantPine' ? .87 : .88;
  for (const p of mesh.listPrimitives()) {
    const mat = p.getMaterial(), leaf = mat.getName().startsWith('Leaves');
    mat.setNormalTexture(null).setAlphaMode(leaf ? 'MASK' : 'OPAQUE');
    await image(mat.getBaseColorTexture(), leaf);
    p.setAttribute('COLOR_0', null);
    // The loader reconstructs smooth normals after the fork deformation.
    p.setAttribute('NORMAL', null);
    if (!center) continue;
    const xyz = p.getAttribute('POSITION').getArray();
    for (let i = 0; i < xyz.length; i+=3) {
      const t = xyz[i+1]/height;
      const drift = leaf ? 1 : smooth((t-.09) / .285);
      const x = xyz[i]/height - dx * drift, z = xyz[i+2]/height - dz * drift;
      // Hide the kit root flare inside the collision-fitted bole. Lift low
      // branches clear of the walking lane, keeping their original pitch above.
      const s = spread * (.12 + .88 * smooth(t / (pine ? .19 : .31)));
      const lift = pine ? .33 : .42;
      const y = lift + t*(1-lift);
      // Keep the lower graft buried inside the smallest bole, even for a
      // windswept tree. Release the artist's limbs at the crown junction.
      const graft = Math.min(s, .016 / Math.max(.001, Math.hypot(x,z)));
      // Do not pinch the ends of a hanging spray into the graft. Those
      // vertices belong to the canopy even when they droop below the fork.
      const branch = smooth((Math.hypot(x,z) - .11) / .11);
      const radius = leaf ? spread : graft + (s-graft) * Math.max(branch, smooth((y-.46)/.18));
      xyz[i] = x*radius; xyz[i+1] = y; xyz[i+2] = z*radius;
    }
  }
  await doc.transform(prune(), weld());
  for (const p of mesh.listPrimitives()) {
    // Simplifying could collapse a stub's only triangle.
    if (center && p.getMaterial().getAlphaMode() !== 'MASK') {
      simplifyPrimitive(p, { simplifier: MeshoptSimplifier, ratio: .42, error: .0018 });
    }
  }
  mergeDocuments(library, doc);
}
for (const [species, variants] of Object.entries(offsets)) {
  for (const [i, center] of variants.entries()) await add(species, i+1, center);
}
const scenes = library.getRoot().listScenes();
for (const scene of scenes.slice(1)) {
  for (const node of scene.listChildren()) scenes[0].addChild(node);
  scene.dispose();
}
library.getRoot().setDefaultScene(scenes[0]);
await library.transform(unpartition(), prune(), dedup(), meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizePosition: 14 }));
const file = join(out, 'forest.glb');
await io.write(file, library);
await writeFile(join(out,'CREDITS.txt'), `River Ninja — forest\nQuaternius, Stylized Nature MegaKit (CC0 1.0)\nPine 1–5, Giant Pine 1–3, Cherry Blossom 1–5, Common Tree 1–3, Twisted Tree 1–3.\nSource: https://github.com/tilakpatell/tilakverse-assets/tree/HEAD/quaternius/stylized-nature-megakit/glTF\nAdapted: collision fitting, ink tints, texture resampling and mesh compression.\n\nModels by @Quaternius · https://quaternius.com\nLicense: CC0 1.0 Universal · https://creativecommons.org/publicdomain/zero/1.0/\n`);
console.log(file, library.getRoot().listMeshes().length, 'models,', library.getRoot().listTextures().length, 'textures,', (await stat(file)).size, 'bytes');
