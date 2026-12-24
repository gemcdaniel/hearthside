/**
 * Batch voice-clip generator template for Hearthside's 8-character CPU cast (D74).
 *
 * Reads `assets/audio/voices/manifest.json` (exported via
 * `go run ./engine/cards/cmd/export-banter-manifest`) and supports pluggable
 * local/offline TTS rendering into `assets/audio/voices/{characterId}/{lineId}.ogg`.
 *
 * Usage:
 *   bun run scripts/generate-voices.ts --dry-run
 *   bun run scripts/generate-voices.ts --character zorp --tier family --dry-run
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

interface VoiceManifestEntry {
  readonly lineId: string;
  readonly characterId: string;
  readonly event: string;
  readonly tier: 'family' | 'adult';
  readonly text: string;
  readonly durationMs: number;
  readonly voiceProfile: {
    readonly voiceHint: string;
    readonly pitch: number;
    readonly rate: number;
  };
}

interface VoiceManifest {
  readonly version: number;
  readonly entries: readonly VoiceManifestEntry[];
}

function getArg(name: string): string | undefined {
  const idx = process.argv.indexOf(name);
  if (idx === -1 || idx + 1 >= process.argv.length) {
    return undefined;
  }
  return process.argv[idx + 1];
}

const dryRun = process.argv.includes('--dry-run');
const charFilter = getArg('--character');
const tierFilter = getArg('--tier');
const manifestPath = resolve('assets/audio/voices/manifest.json');

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as VoiceManifest;
const filtered = manifest.entries.filter((entry) => {
  if (charFilter && entry.characterId !== charFilter) {
    return false;
  }
  if (tierFilter && entry.tier !== tierFilter) {
    return false;
  }
  return true;
});

console.log(
  `Voice manifest v${manifest.version}: ${filtered.length}/${manifest.entries.length} entries selected (dryRun=${dryRun})`,
);
for (const entry of filtered.slice(0, 12)) {
  const target = `assets/audio/voices/${entry.characterId}/${entry.lineId}.ogg`;
  console.log(
    `  [${entry.tier}] ${entry.characterId} (${entry.voiceProfile.voiceHint}, pitch=${entry.voiceProfile.pitch}, rate=${entry.voiceProfile.rate}) -> ${target}`,
  );
}
if (filtered.length > 12) {
  console.log(`  ... and ${filtered.length - 12} more entries.`);
}
if (!dryRun) {
  console.log(
    'No local TTS provider configured. Pass --dry-run to inspect, or plug your licensed TTS engine into scripts/generate-voices.ts.',
  );
}
