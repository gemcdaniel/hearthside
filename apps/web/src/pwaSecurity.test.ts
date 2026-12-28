import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('PWA / Service Worker API caching policy', () => {
  const viteConfigPath = resolve(import.meta.dirname, '../vite.config.ts');
  const viteConfigSource = readFileSync(viteConfigPath, 'utf8');

  it('excludes /api/ from Workbox navigateFallback and legacy avatar cache', () => {
    expect(viteConfigSource).toMatch(/navigateFallbackDenylist:.*\\\/api\\\//);
    expect(viteConfigSource).not.toContain('hearthside-user-avatars');
  });

  it('registers NetworkOnly for same-origin /api/ routes and keeps no caching rule for /api/', () => {
    expect(viteConfigSource).toMatch(
      /urlPattern:\s*\(\{\s*sameOrigin,\s*url\s*\}\)\s*=>\s*sameOrigin\s*&&\s*url\.pathname\.startsWith\('\/api\/'\),\s*handler:\s*'NetworkOnly'/,
    );
    expect(viteConfigSource).not.toMatch(/\/api\/v1\/users\//);
  });

  it('caches /assets/audio/ clips with CacheFirst, RangeRequestsPlugin, statuses [200], and isolated manifest cache', () => {
    expect(viteConfigSource).toContain('/^\\/assets\\/audio\\/.*\\.(ogg|mp3|wav)$/i');
    expect(viteConfigSource).toContain("cacheName: 'hearthside-character-voices'");
    expect(viteConfigSource).toContain("cacheName: 'hearthside-character-voices-manifest'");
    expect(viteConfigSource).toContain('rangeRequests: true');
    expect(viteConfigSource).not.toMatch(/statuses:\s*\[0,\s*200\]/);
    expect(viteConfigSource).toMatch(/statuses:\s*\[200\]/);
  });

  it('loads Go WASM glue via module import without eval or new Function in all workers', () => {
    const repoRoot = resolve(import.meta.dirname, '../../..');
    const gamesDir = resolve(repoRoot, 'games');
    const workerPaths: string[] = [resolve(import.meta.dirname, './diagnostics/wasmWorker.ts')];

    for (const game of readdirSync(gamesDir, { withFileTypes: true })) {
      if (!game.isDirectory()) continue;
      const wasmDir = resolve(gamesDir, game.name, 'src/wasm');
      let entries: string[];
      try {
        entries = readdirSync(wasmDir);
      } catch {
        continue;
      }
      for (const entry of entries) {
        if (entry.endsWith('WasmWorker.ts')) {
          workerPaths.push(resolve(wasmDir, entry));
        }
      }
    }

    expect(workerPaths.length).toBeGreaterThanOrEqual(16);
    for (const workerPath of workerPaths) {
      const source = readFileSync(workerPath, 'utf8');
      expect(source, `${workerPath} must use dynamic import for WASM glue`).toMatch(
        /await\s+import\(/,
      );
      expect(source, `${workerPath} must not use eval()`).not.toMatch(/\beval\s*\(/);
      expect(source, `${workerPath} must not use new Function`).not.toMatch(/\bnew\s+Function\b/);
    }
  });
});
