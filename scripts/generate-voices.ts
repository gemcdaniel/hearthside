/**
 * Batch voice-clip generator for Hearthside's 8-character CPU cast (D74).
 *
 * Reads `assets/audio/voices/manifest.json` (exported via
 * `go run ./engine/cards/cmd/export-banter-manifest`) and synthesizes native
 * Opus `.ogg` clips via the Google Cloud Text-to-Speech REST API using
 * Chirp 3: HD voices (`OGG_OPUS`), with zero external dependencies.
 *
 * Usage:
 *   GOOGLE_TTS_API_KEY=... bun run scripts/generate-voices.ts
 *   GOOGLE_TTS_ACCESS_TOKEN=$(gcloud auth print-access-token) bun run scripts/generate-voices.ts
 *   bun run scripts/generate-voices.ts --character zorp --tier family --limit 2
 *   bun run scripts/generate-voices.ts --dry-run --limit 10
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const TTS_ENDPOINT = 'https://texttospeech.googleapis.com/v1/text:synthesize';
const MAX_CONCURRENCY = 4;
const MAX_RETRIES = 3;
const BASE_BACKOFF_MS = 600;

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

interface CharacterVoiceConfig {
  readonly name: string;
  readonly speakingRate: number;
}

export const CHARACTER_VOICES: Readonly<Record<string, CharacterVoiceConfig>> = {
  zorp: { name: 'en-US-Chirp3-HD-Puck', speakingRate: 1.03 },
  pip: { name: 'en-US-Chirp3-HD-Zephyr', speakingRate: 1.05 },
  aurelia: { name: 'en-GB-Chirp3-HD-Aoede', speakingRate: 1.0 },
  barnaby: { name: 'en-GB-Chirp3-HD-Orus', speakingRate: 0.97 },
  nana_ruth: { name: 'en-US-Chirp3-HD-Gacrux', speakingRate: 0.91 },
  leo: { name: 'en-US-Chirp3-HD-Fenrir', speakingRate: 1.02 },
  captain_sal: { name: 'en-AU-Chirp3-HD-Charon', speakingRate: 0.96 },
  maya: { name: 'en-US-Chirp3-HD-Kore', speakingRate: 1.04 },
};

const DEFAULT_VOICE: CharacterVoiceConfig = {
  name: 'en-US-Chirp3-HD-Puck',
  speakingRate: 1.0,
};

const SPOKEN_REPLACEMENTS: readonly [RegExp, string][] = [
  [/\bhmph\b/gi, 'Hmm'],
  [/\bpfft+\b/gi, 'Pah'],
  [/\bgrr+\b/gi, 'Ugh'],
  [/\btsk\b/gi, 'Tch'],
  [/\bshh+\b/gi, 'Shush'],
  [/\bzzz+\b/gi, '...'],
  [/\bbw(?:a?ha)+\b/gi, 'Ha ha ha'],
  [/\bmu(?:a?ha)+\b/gi, 'Ha ha ha'],
  [/\bmeh\b/gi, 'Meh.'],
  [/\buh-oh\b/gi, 'Uh oh'],
];

/**
 * Normalizes vowel-less comic interjections and repeated punctuation for TTS
 * without mutating manifest text or UI captions.
 */
export function toSpokenText(rawText: string): string {
  let out = rawText;
  for (const [pattern, replacement] of SPOKEN_REPLACEMENTS) {
    out = out.replace(pattern, replacement);
  }
  out = out
    .replace(/\.{4,}/g, '...')
    .replace(/(?:\.\.\.\s*){2,}/g, '... ')
    .replace(/(?<!\.)\.{2}(?!\.)/g, '.')
    .replace(/([!?])\1+/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  return out;
}

function languageCodeFromVoiceName(voiceName: string): string {
  const parts = voiceName.split('-');
  if (parts.length >= 2 && parts[0] && parts[1]) {
    return `${parts[0]}-${parts[1]}`;
  }
  return 'en-US';
}

function printHelp(): void {
  console.log(`Usage: bun run scripts/generate-voices.ts [options]

Synthesizes Opus .ogg voice clips for Hearthside's 8 CPU characters using the
Google Cloud Text-to-Speech REST API (Chirp 3: HD voices, native OGG_OPUS).

Environment variables (one required unless --dry-run is set):
  GOOGLE_TTS_API_KEY       Google Cloud API key (sent via X-Goog-Api-Key)
  GOOGLE_TTS_ACCESS_TOKEN  OAuth2 bearer token fallback (e.g. gcloud auth print-access-token)

Options:
  --help                   Show this help message and exit
  --dry-run                List selected entries, voices, and spokenText transforms
  --force                  Overwrite existing non-empty .ogg files
  --character <id>         Filter to a single character (e.g. zorp, pip, aurelia, barnaby,
                           nana_ruth, leo, captain_sal, maya)
  --tier <family|adult>    Filter by banter tier
  --limit <n>              Cap the number of selected clips (handy for sampling)`);
}

function getArg(name: string): string | undefined {
  const idx = process.argv.indexOf(name);
  if (idx === -1 || idx + 1 >= process.argv.length) {
    return undefined;
  }
  return process.argv[idx + 1];
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function resolveVoiceParams(entry: VoiceManifestEntry): {
  readonly voiceName: string;
  readonly languageCode: string;
  readonly speakingRate: number;
} {
  const cfg = CHARACTER_VOICES[entry.characterId] ?? DEFAULT_VOICE;
  const speakingRate = Number(clamp(cfg.speakingRate, 0.88, 1.06).toFixed(2));
  return {
    voiceName: cfg.name,
    languageCode: languageCodeFromVoiceName(cfg.name),
    speakingRate,
  };
}

function isNonEmptyFile(filePath: string): boolean {
  if (!existsSync(filePath)) {
    return false;
  }
  try {
    return statSync(filePath).size > 0;
  } catch {
    return false;
  }
}

async function sleep(ms: number): Promise<void> {
  await new Promise((r) => setTimeout(r, ms));
}

interface SynthAuth {
  readonly apiKey?: string;
  readonly accessToken?: string;
}

async function synthesizeClip(entry: VoiceManifestEntry, auth: SynthAuth): Promise<Buffer> {
  const params = resolveVoiceParams(entry);
  const spokenText = toSpokenText(entry.text);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (auth.apiKey) {
    headers['X-Goog-Api-Key'] = auth.apiKey;
  } else if (auth.accessToken) {
    headers['Authorization'] = `Bearer ${auth.accessToken}`;
  }

  const body = JSON.stringify({
    input: { text: spokenText },
    voice: {
      languageCode: params.languageCode,
      name: params.voiceName,
    },
    audioConfig: {
      audioEncoding: 'OGG_OPUS',
      speakingRate: params.speakingRate,
    },
  });

  let lastErr: Error | null = null;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    try {
      const res = await fetch(TTS_ENDPOINT, {
        method: 'POST',
        headers,
        body,
      });

      if (res.status === 429 || res.status >= 500) {
        const errText = await res.text().catch(() => '');
        lastErr = new Error(`HTTP ${res.status} from Google TTS: ${errText.slice(0, 200)}`);
        if (attempt < MAX_RETRIES) {
          await sleep(BASE_BACKOFF_MS * 2 ** attempt);
          continue;
        }
        throw lastErr;
      }

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`HTTP ${res.status} from Google TTS: ${errText.slice(0, 300)}`);
      }

      const payload = (await res.json()) as { audioContent?: string };
      if (!payload.audioContent) {
        throw new Error('Google TTS response missing audioContent');
      }
      return Buffer.from(payload.audioContent, 'base64');
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err));
      if (attempt < MAX_RETRIES) {
        await sleep(BASE_BACKOFF_MS * 2 ** attempt);
        continue;
      }
      throw lastErr;
    }
  }
  throw lastErr ?? new Error('Unknown synthesis failure');
}

async function main(): Promise<void> {
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    printHelp();
    process.exit(0);
  }

  const dryRun = process.argv.includes('--dry-run');
  const force = process.argv.includes('--force');
  const charFilter = getArg('--character');
  const tierFilter = getArg('--tier');
  const limitRaw = getArg('--limit');

  if (tierFilter && tierFilter !== 'family' && tierFilter !== 'adult') {
    console.error(`Invalid --tier value "${tierFilter}". Expected "family" or "adult".`);
    process.exit(1);
  }

  let limit: number | undefined;
  if (limitRaw !== undefined) {
    const parsed = Number.parseInt(limitRaw, 10);
    if (!Number.isFinite(parsed) || parsed <= 0 || String(parsed) !== limitRaw) {
      console.error(`Invalid --limit value "${limitRaw}". Expected a positive integer.`);
      process.exit(1);
    }
    limit = parsed;
  }

  const apiKey = process.env['GOOGLE_TTS_API_KEY']?.trim() || undefined;
  const accessToken = process.env['GOOGLE_TTS_ACCESS_TOKEN']?.trim() || undefined;
  if (!dryRun && !apiKey && !accessToken) {
    console.error(
      [
        'Error: Missing Google Cloud Text-to-Speech credentials.',
        '',
        'Set one of the following environment variables:',
        '  export GOOGLE_TTS_API_KEY="your-api-key"',
        '  export GOOGLE_TTS_ACCESS_TOKEN="$(gcloud auth print-access-token)"',
        '',
        'Or run with --dry-run to preview entries without calling the API.',
      ].join('\n'),
    );
    process.exit(1);
  }

  const manifestPath = resolve('assets/audio/voices/manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as VoiceManifest;
  const unmappedCharacters = [
    ...new Set(
      manifest.entries
        .map((entry) => entry.characterId)
        .filter((id) => !Object.prototype.hasOwnProperty.call(CHARACTER_VOICES, id)),
    ),
  ];
  if (unmappedCharacters.length > 0) {
    console.error(
      `Error: Manifest contains unmapped characterId(s) missing from CHARACTER_VOICES: ${unmappedCharacters.join(', ')}`,
    );
    process.exit(1);
  }

  let selected = manifest.entries.filter((entry) => {
    if (charFilter && entry.characterId !== charFilter) {
      return false;
    }
    if (tierFilter && entry.tier !== tierFilter) {
      return false;
    }
    return true;
  });
  if (limit !== undefined) {
    selected = selected.slice(0, limit);
  }

  console.log(
    `Voice manifest v${manifest.version}: ${selected.length}/${manifest.entries.length} entries selected (dryRun=${dryRun}, force=${force})`,
  );

  if (dryRun) {
    let existingCount = 0;
    let pendingCount = 0;
    let spokenTransforms = 0;
    for (const entry of selected) {
      const target = `assets/audio/voices/${entry.characterId}/${entry.lineId}.ogg`;
      const exists = isNonEmptyFile(resolve(target));
      if (exists && !force) {
        existingCount += 1;
        continue;
      }
      pendingCount += 1;
      const params = resolveVoiceParams(entry);
      const spokenText = toSpokenText(entry.text);
      if (spokenText !== entry.text) {
        spokenTransforms += 1;
      }
      if (pendingCount <= 25 || limit !== undefined) {
        console.log(
          `  [${entry.tier}] ${entry.characterId} -> ${params.voiceName} (${params.languageCode}, rate=${params.speakingRate}) -> ${target}`,
        );
        if (spokenText !== entry.text) {
          console.log(`    raw:    ${entry.text}`);
          console.log(`    spoken: ${spokenText}`);
        }
      }
    }
    if (pendingCount > 25 && limit === undefined) {
      console.log(`  ... (${pendingCount - 25} more pending entries omitted)`);
    }
    console.log(
      `Dry-run summary: total=${manifest.entries.length}, selected=${selected.length}, existing_skipped=${existingCount}, new_pending=${pendingCount}, unmapped_characters=${unmappedCharacters.length}, spoken_transforms=${spokenTransforms}`,
    );
    return;
  }

  const auth: SynthAuth = { apiKey, accessToken };
  const total = selected.length;
  let nextIndex = 0;
  let generated = 0;
  let skipped = 0;
  let failed = 0;

  const manifestAssetPath = resolve('assets/manifest.json');
  const newlyGeneratedPaths: string[] = [];

  async function worker(): Promise<void> {
    while (true) {
      const idx = nextIndex;
      nextIndex += 1;
      if (idx >= total) {
        return;
      }
      const entry = selected[idx];
      if (!entry) {
        return;
      }
      const relPath = `assets/audio/voices/${entry.characterId}/${entry.lineId}.ogg`;
      const absPath = resolve(relPath);

      if (!force && isNonEmptyFile(absPath)) {
        skipped += 1;
        console.log(`[${idx + 1}/${total}] Skipped ${relPath} (exists)`);
        continue;
      }

      try {
        const audio = await synthesizeClip(entry, auth);
        mkdirSync(dirname(absPath), { recursive: true });
        writeFileSync(absPath, audio);
        newlyGeneratedPaths.push(relPath);
        generated += 1;
        console.log(`[${idx + 1}/${total}] Generated ${relPath} (${audio.byteLength} B)`);
      } catch (err) {
        failed += 1;
        const msg = err instanceof Error ? err.message : String(err);
        console.error(`[${idx + 1}/${total}] Failed ${relPath}: ${msg}`);
      }
    }
  }

  const workerCount = Math.min(MAX_CONCURRENCY, total);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  if (newlyGeneratedPaths.length > 0 && existsSync(manifestAssetPath)) {
    const assetManifest = JSON.parse(readFileSync(manifestAssetPath, 'utf8')) as {
      version: number;
      assets: Array<{
        path: string;
        source: string;
        license: string;
        attribution: string;
        tool: string;
        termsUrl: string;
      }>;
    };
    const seen = new Set(assetManifest.assets.map((a) => a.path));
    let added = 0;
    for (const relPath of newlyGeneratedPaths) {
      if (seen.has(relPath)) continue;
      seen.add(relPath);
      assetManifest.assets.push({
        path: relPath,
        source:
          'Generated via Google Cloud Text-to-Speech API (Chirp 3: HD, OGG_OPUS) from Hearthside banter manifest',
        license: 'Project-owned generated audio (Google Cloud TTS Terms of Service)',
        attribution: 'Hearthside / Google Cloud Text-to-Speech',
        tool: 'scripts/generate-voices.ts (Google Cloud TTS Chirp 3: HD)',
        termsUrl: 'https://cloud.google.com/terms/service-terms',
      });
      added += 1;
    }
    if (added > 0) {
      assetManifest.assets.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
      writeFileSync(manifestAssetPath, `${JSON.stringify(assetManifest, null, 2)}\n`);
      console.log(`Updated assets/manifest.json with ${added} new voice clip entries.`);
    }
  }

  console.log(`Done: ${generated} generated, ${skipped} skipped, ${failed} failed.`);
  if (failed > 0) {
    process.exit(1);
  }
}

if (import.meta.main) {
  void main();
}
