import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  VOICE_CACHE_NAME,
  VOICE_MANIFEST_CACHE_NAME,
  warmCoreBanterVoices,
} from './voiceCacheWarmer';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('warmCoreBanterVoices offline safety and cache isolation', () => {
  it('stores manifest in its own cache separate from audio clips', async () => {
    const stores = new Map<string, Map<string, Response>>();
    const makeCache = (name: string) => {
      let store = stores.get(name);
      if (!store) {
        store = new Map<string, Response>();
        stores.set(name, store);
      }
      return {
        match: vi.fn(async (url: string) => store!.get(url)),
        put: vi.fn(async (url: string, res: Response) => {
          store!.set(url, res);
        }),
      };
    };

    vi.stubGlobal('navigator', { onLine: true });
    vi.stubGlobal('caches', { open: vi.fn(async (name: string) => makeCache(name)) });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('manifest.json')) {
          return new Response(
            JSON.stringify({
              entries: [
                {
                  lineId: 'zorp_game_start_01',
                  characterId: 'zorp',
                  event: 'game_start',
                  tier: 'family',
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response('ogg-bytes', { status: 200 });
      }),
    );

    await warmCoreBanterVoices(['zorp']);
    expect(stores.get(VOICE_MANIFEST_CACHE_NAME)?.has('/assets/audio/voices/manifest.json')).toBe(
      true,
    );
    expect(stores.get(VOICE_CACHE_NAME)?.has('/assets/audio/voices/manifest.json')).toBe(false);
    expect(
      stores.get(VOICE_CACHE_NAME)?.has('/assets/audio/voices/zorp/zorp_game_start_01.ogg'),
    ).toBe(true);
  });

  it('fails gracefully with zero unhandled rejections when offline or storage throws', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    await expect(warmCoreBanterVoices()).resolves.toBeUndefined();

    vi.stubGlobal('navigator', { onLine: true });
    vi.stubGlobal('caches', { open: vi.fn(async () => Promise.reject(new Error('quota'))) });
    await expect(warmCoreBanterVoices()).resolves.toBeUndefined();

    vi.stubGlobal('caches', {
      open: vi.fn(async () => ({
        match: vi.fn(async () => undefined),
        put: vi.fn(async () => undefined),
      })),
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new Error('network down'))),
    );
    await expect(warmCoreBanterVoices()).resolves.toBeUndefined();
  });
});
