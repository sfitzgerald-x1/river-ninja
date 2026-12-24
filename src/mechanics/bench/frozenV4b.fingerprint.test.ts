// FROZEN PLAYERS KIT v4b ('stretch players v4b, 2026-12-24', frozen at d2715f08):
// These players are what every fight is counted with; nobody edits them.
// Whoever changes one makes a new version beside it (e.g. v5) and counts every fight anew.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const HERE = dirname(fileURLToPath(import.meta.url));

/** Byte-for-byte SHA-256 fingerprints of the frozen v4b kit (from commit d2715f08). */
export const FROZEN_V4B_SHA256 = {
  'stretchPlayersV4.testkit.ts': '7ccf262dd15ad1288e64cd2cd00c7c07d6fb5af70474c4891b931274966aa349',
  'standardPlayers.copy.testkit.ts': 'a016764b0ef12059f0de7d862335bcc5ebeecca620665c8117a663862711c2d1',
} as const;

describe('frozen players v4b kit fingerprint', () => {
  for (const [file, want] of Object.entries(FROZEN_V4B_SHA256)) {
    it(`${file} is unchanged byte for byte`, () => {
      const got = createHash('sha256').update(readFileSync(join(HERE, file))).digest('hex');
      expect(got, `${file} changed — frozen players are never edited; add a new version (v5) beside v4b and recount every fight`).toBe(want);
    });
  }
});
