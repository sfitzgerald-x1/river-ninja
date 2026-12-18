// Build the runtime character animation assets from Quaternius' Universal Animation Library 1 + 2
// (CC0 1.0 — https://quaternius.com/packs/universalanimationlibrary.html).
//
//   node scripts/build-models.mjs            # downloads sources into ../river-ninja-assets/ual if missing
//
// Output (committed): public/models/ual-body.glb  — the UAL mannequin (skinned mesh + skeleton) + UAL1 clips
//                     public/models/ual-moves.glb — UAL2 clips only (same skeleton; three.js binds by bone name)
//                     public/models/LICENSE-UAL.txt
// Only the clips listed below are kept; keyframes are resampled and deduplicated.
import { NodeIO } from '@gltf-transform/core';
import { prune, dedup, resample } from '@gltf-transform/functions';
import { existsSync, mkdirSync, writeFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = process.env.UAL_SRC ?? resolve(root, '../river-ninja-assets/ual');
const OUT = join(root, 'public/models');
const BASE = 'https://raw.githubusercontent.com/tilakpatell/tilakverse-assets/HEAD/quaternius';
const SOURCES = {
  'UAL1.glb': `${BASE}/universal-animation-library/Unreal-Godot/UAL1.glb`,
  'UAL2.glb': `${BASE}/universal-animation-library-2/Unreal-Godot/UAL2.glb`,
};

/** Clips kept from each library — everything a parkour ninja, red ninjas and a shogun need. */
export const KEEP = {
  'UAL1.glb': [
    'Idle_Loop', 'Idle_LookAround_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Jog_Fwd_LeanL_Loop', 'Jog_Fwd_LeanR_Loop',
    'Sprint_Enter', 'Sprint_Loop', 'Sprint_Exit', 'Jump_Start', 'Jump_Loop', 'Jump_Land', 'BackFlip', 'Roll',
    'Dodge_Left', 'Dodge_Right', 'Crouch_Enter', 'Crouch_Idle_Loop', 'Crouch_Fwd_Loop', 'Crouch_Exit',
    'GroundSit_Idle_Loop', 'GroundSit_Exit',
    'Climb_Enter', 'Climb_Idle_Loop', 'Climb_Up_Loop', 'Climb_Down_Loop', 'Climb_Left_Loop', 'Climb_Right_Loop',
    'Climb_Exit', 'ClimbLedge', 'Swim_Fwd_Loop', 'Swim_Idle_Loop', 'Hit_Chest', 'Hit_Head', 'Hit_Stomach',
    'Death01', 'Death02', 'Kick', 'Sword_Idle', 'Sword_Attack', 'Sword_Attack_Standing', 'Turn90_L', 'Turn90_R',
  ],
  'UAL2.glb': [
    'NinjaJump_Start', 'NinjaJump_Idle_Loop', 'NinjaJump_Double', 'NinjaJump_Land', 'DoubleJump', 'JogToFlip',
    'WallRun_L_Loop', 'WallRun_R_Loop', 'WallRun_Jump_L', 'WallRun_Jump_R', 'ClimbUp_1m', 'ClimbUp_2m',
    'GetOffWall_2m', 'SafetyVault', 'StepUp', 'Slide_Start', 'Slide_Loop', 'Slide_Exit', 'KipUp',
    'Sword_Light_A', 'Sword_Light_A_Rec', 'Sword_Light_B', 'Sword_Light_B_Rec', 'Sword_Light_C', 'Sword_Light_C_Rec',
    'Sword_Light_D', 'Sword_Light_Combo', 'Sword_Regular_A', 'Sword_Regular_B', 'Sword_Regular_C',
    'Sword_Heavy_A', 'Sword_Heavy_A_Rec', 'Sword_Heavy_B', 'Sword_Heavy_C', 'Sword_Heavy_D', 'Sword_Heavy_Combo',
    'Sword_Aerial_A', 'Sword_Aerial_B', 'Sword_Aerial_Combo_Loop', 'Sword_Dash', 'Sword_GroundPound', 'Sword_UpperCut',
    'OverhandThrow', 'Hit_Knockback', 'Turn180_L', 'Turn180_R', 'Walk_Fwd_Loop',
    'Bow_Aim_Neutral', 'Bow_Aim_Up', 'Bow_Aim_Down', 'Bow_Notch', 'Bow_Shoot', 'Bow_RapidShoot_Loop',
  ],
};

async function ensureSources() {
  mkdirSync(SRC, { recursive: true });
  for (const [name, url] of Object.entries(SOURCES)) {
    const p = join(SRC, name);
    if (existsSync(p)) continue;
    console.log(`downloading ${url}`);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`download failed ${res.status} ${url}`);
    writeFileSync(p, Buffer.from(await res.arrayBuffer()));
  }
}

async function build(io, file, keep, out, keepMesh) {
  const doc = await io.read(join(SRC, file));
  const r = doc.getRoot();
  const wanted = new Set(keep);
  for (const a of r.listAnimations()) {
    if (wanted.has(a.getName())) continue;
    for (const c of a.listChannels()) c.dispose();
    for (const smp of a.listSamplers()) smp.dispose();
    a.dispose();
  }
  const dropOrphans = () => {
    for (const acc of r.listAccessors()) if (acc.listParents().every((p) => p.propertyType === 'Root' || p.isDisposed())) acc.dispose();
  };
  dropOrphans();
  const missing = keep.filter((n) => !r.listAnimations().some((a) => a.getName() === n));
  if (missing.length) throw new Error(`${file}: missing clips ${missing.join(', ')}`);
  if (!keepMesh) {
    for (const n of r.listNodes()) if (n.getMesh()) { n.getMesh().dispose(); n.setMesh(null); n.setSkin(null); }
    for (const s of r.listSkins()) s.dispose();
  }
  await doc.transform(resample({ tolerance: 1e-4 }), dedup());
  // resample leaves the original keyframe accessors orphaned (parent = Root only); drop them explicitly.
  dropOrphans();
  await doc.transform(prune({ keepLeaves: true }));
  await io.write(join(OUT, out), doc);
  const clips = r.listAnimations().map((a) => {
    let d = 0;
    for (const s of a.listSamplers()) { const t = s.getInput()?.getArray(); if (t && t.length) d = Math.max(d, t[t.length - 1]); }
    return [a.getName(), +d.toFixed(3)];
  });
  console.log(`${out}: ${(statSync(join(OUT, out)).size / 1e6).toFixed(2)} MB, ${clips.length} clips`);
  return clips;
}

await ensureSources();
mkdirSync(OUT, { recursive: true });
const io = new NodeIO();
const a = await build(io, 'UAL1.glb', KEEP['UAL1.glb'], 'ual-body.glb', true);
const b = await build(io, 'UAL2.glb', KEEP['UAL2.glb'], 'ual-moves.glb', false);
writeFileSync(join(OUT, 'clips.json'), JSON.stringify({ 'ual-body.glb': Object.fromEntries(a), 'ual-moves.glb': Object.fromEntries(b) }, null, 1) + '\n');
writeFileSync(
  join(OUT, 'LICENSE-UAL.txt'),
  'Universal Animation Library 1 & 2 by Quaternius — https://quaternius.com\n' +
    'License: CC0 1.0 Universal (Public Domain Dedication) — https://creativecommons.org/publicdomain/zero/1.0/\n' +
    'Trimmed by scripts/build-models.mjs (subset of clips, resampled).\n',
);
console.log('wrote public/models/clips.json (clip durations in seconds)');
