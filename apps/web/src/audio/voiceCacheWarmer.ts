export const VOICE_CACHE_NAME = 'hearthside-character-voices';
export const VOICE_MANIFEST_CACHE_NAME = 'hearthside-character-voices-manifest';
const VOICE_MANIFEST_URL = '/assets/audio/voices/manifest.json';
const CORE_EVENTS = new Set(['game_start', 'big_play', 'win_round', 'lose_round']);
const BATCH_SIZE = 4;

interface VoiceManifestEntry {
  readonly lineId?: string;
  readonly characterId?: string;
  readonly event?: string;
  readonly tier?: string;
}

interface VoiceManifest {
  readonly entries?: readonly VoiceManifestEntry[];
}

export function selectCoreVoiceUrls(
  manifest: VoiceManifest,
  characterIds?: readonly string[],
): string[] {
  const filterSet = characterIds && characterIds.length > 0 ? new Set(characterIds) : null;
  const urls: string[] = [];
  const seen = new Set<string>();

  for (const entry of manifest.entries ?? []) {
    if (!entry.lineId || !entry.characterId || !entry.event) {
      continue;
    }
    if (entry.tier && entry.tier !== 'family') {
      continue;
    }
    if (!CORE_EVENTS.has(entry.event) || !entry.lineId.endsWith('_01')) {
      continue;
    }
    if (filterSet && !filterSet.has(entry.characterId)) {
      continue;
    }
    const url = `/assets/audio/voices/${entry.characterId}/${entry.lineId}.ogg`;
    if (!seen.has(url)) {
      seen.add(url);
      urls.push(url);
    }
  }

  return urls;
}

/**
 * Warms Cache Storage with core family-tier banter clips so first offline matches
 * can play Chirp 3: HD character voices immediately via Workbox RangeRequestsPlugin.
 */
export async function warmCoreBanterVoices(characterIds?: readonly string[]): Promise<void> {
  if (typeof window === 'undefined' || typeof caches === 'undefined') {
    return;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }

  try {
    const [cache, manifestCache] = await Promise.all([
      caches.open(VOICE_CACHE_NAME),
      caches.open(VOICE_MANIFEST_CACHE_NAME),
    ]);
    let manifest: VoiceManifest | null = null;

    const cachedManifest = await manifestCache.match(VOICE_MANIFEST_URL);
    if (cachedManifest && cachedManifest.ok) {
      manifest = (await cachedManifest.json()) as VoiceManifest;
    } else {
      const res = await fetch(VOICE_MANIFEST_URL);
      if (!res.ok) {
        return;
      }
      await manifestCache.put(VOICE_MANIFEST_URL, res.clone());
      manifest = (await res.json()) as VoiceManifest;
    }

    if (!manifest) {
      return;
    }
    const urls = selectCoreVoiceUrls(manifest, characterIds);
    for (let i = 0; i < urls.length; i += BATCH_SIZE) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        break;
      }
      const batch = urls.slice(i, i + BATCH_SIZE);
      await Promise.all(
        batch.map(async (url) => {
          try {
            const existing = await cache.match(url);
            if (existing) {
              return;
            }
            const res = await fetch(url);
            if (res.ok) {
              await cache.put(url, res);
            }
          } catch {
            // Silently ignore individual clip failures while warming in background.
          }
        }),
      );
    }
  } catch {
    // Ignore storage quota or offline network errors cleanly.
  }
}
