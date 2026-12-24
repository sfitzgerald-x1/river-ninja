// FROZEN PLAYERS KIT v4b ('stretch players v4b, 2026-12-24', frozen at d2715f08):
// These players are what every fight is counted with; nobody edits them.
// Whoever changes one makes a new version beside it (e.g. v5) and counts every fight anew.
import { describe, expect, it } from 'vitest';
import standardPlayersCopyText from './standardPlayers.copy.testkit.ts?raw';
import stretchPlayersV4Text from './stretchPlayersV4.testkit.ts?raw';

/** Byte-for-byte SHA-256 fingerprints of the frozen v4b kit (from commit d2715f08). */
export const FROZEN_V4B_SHA256 = {
  'stretchPlayersV4.testkit.ts': '7ccf262dd15ad1288e64cd2cd00c7c07d6fb5af70474c4891b931274966aa349',
  'standardPlayers.copy.testkit.ts': 'a016764b0ef12059f0de7d862335bcc5ebeecca620665c8117a663862711c2d1',
} as const;

const RAW: Readonly<Record<keyof typeof FROZEN_V4B_SHA256, string>> = {
  'stretchPlayersV4.testkit.ts': stretchPlayersV4Text,
  'standardPlayers.copy.testkit.ts': standardPlayersCopyText,
};

async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

describe('frozen players v4b kit fingerprint', () => {
  for (const [file, want] of Object.entries(FROZEN_V4B_SHA256) as [keyof typeof FROZEN_V4B_SHA256, string][]) {
    it(`${file} is unchanged byte for byte`, async () => {
      const got = await sha256Hex(RAW[file]);
      expect(got, `${file} changed — frozen players are never edited; add a new version (v5) beside v4b and recount every fight`).toBe(want);
    });
  }
});
