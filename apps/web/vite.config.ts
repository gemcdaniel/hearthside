import react from '@vitejs/plugin-react';
import { cpSync, createReadStream, existsSync, statSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { APP_DISPLAY_NAME } from '../../packages/game-core/src/config';

const VOICE_ASSETS_SRC = resolve(import.meta.dirname, '../../assets/audio/voices');
const VOICE_URL_PREFIX = '/assets/audio/voices/';

function serveAndCopyVoiceAssets(): Plugin {
  let outDir = resolve(import.meta.dirname, 'dist');
  const attachMiddleware = (middlewares: {
    use: (
      handler: (
        req: { method?: string; url?: string },
        res: {
          statusCode: number;
          setHeader: (name: string, value: string | number) => void;
          end: (body?: string) => void;
        },
        next: () => void,
      ) => void,
    ) => void;
  }) => {
    middlewares.use((req, res, next) => {
      const rawUrl = req.url?.split('?')[0] ?? '';
      if (!rawUrl.startsWith(VOICE_URL_PREFIX)) {
        next();
        return;
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        next();
        return;
      }
      const rel = decodeURIComponent(rawUrl.slice(VOICE_URL_PREFIX.length));
      const fullPath = resolve(VOICE_ASSETS_SRC, rel);
      if (
        !fullPath.startsWith(VOICE_ASSETS_SRC + sep) ||
        !existsSync(fullPath) ||
        statSync(fullPath).isDirectory()
      ) {
        res.statusCode = 404;
        res.end('Not Found');
        return;
      }
      const ext = extname(fullPath).toLowerCase();
      const contentType =
        ext === '.ogg'
          ? 'audio/ogg'
          : ext === '.mp3'
            ? 'audio/mpeg'
            : ext === '.json'
              ? 'application/json; charset=utf-8'
              : 'application/octet-stream';
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Length', statSync(fullPath).size);
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      createReadStream(fullPath).pipe(res as unknown as NodeJS.WritableStream);
    });
  };

  return {
    name: 'serve-and-copy-voice-assets',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    configureServer(server) {
      attachMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachMiddleware(server.middlewares);
    },
    closeBundle() {
      if (!existsSync(VOICE_ASSETS_SRC)) {
        return;
      }
      const dest = resolve(outDir, 'assets/audio/voices');
      cpSync(VOICE_ASSETS_SRC, dest, { recursive: true });
    },
  };
}

function injectAppDisplayName(): Plugin {
  return {
    name: 'inject-app-display-name',
    transformIndexHtml(html) {
      return html.replaceAll('%APP_DISPLAY_NAME%', APP_DISPLAY_NAME);
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    injectAppDisplayName(),
    serveAndCopyVoiceAssets(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: [
        'icons/icon-192.png',
        'icons/icon-512.png',
        'icons/icon-maskable-512.png',
        'offline.html',
      ],
      manifest: {
        name: APP_DISPLAY_NAME,
        short_name: APP_DISPLAY_NAME,
        description: 'Offline-first family puzzle and card games',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#f8f6f2',
        theme_color: '#1f2937',
        icons: [
          {
            src: '/icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,webp,ico,webmanifest,wasm,json,woff2}'],
        globIgnores: ['**/assets/audio/**'],
        maximumFileSizeToCacheInBytes: 10 * 1024 * 1024,
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//, /^\/assets\/audio\//],
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            urlPattern: /^\/api\/v1\/users\/[^/]+\/avatar$/,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'hearthside-user-avatars',
              expiration: {
                maxEntries: 64,
                maxAgeSeconds: 60 * 60 * 24 * 7,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
          {
            urlPattern: /^\/assets\/audio\/voices\//,
            handler: 'CacheFirst',
            options: {
              cacheName: 'hearthside-character-voices',
              expiration: {
                maxEntries: 512,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
        ],
      },
    }),
  ],
  server: {
    fs: {
      allow: ['../..'],
    },
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8080',
        changeOrigin: true,
      },
    },
  },
});
