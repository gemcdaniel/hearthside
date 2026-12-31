import react from '@vitejs/plugin-react';
import {
  cpSync,
  createReadStream,
  existsSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { extname, resolve, sep } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { APP_DISPLAY_NAME } from '../../packages/game-core/src/config';

const VOICE_ASSETS_SRC = resolve(import.meta.dirname, '../../assets/audio/voices');
const VOICE_URL_PREFIX = '/assets/audio/voices/';
const PRIVACY_HTML_SRC = resolve(import.meta.dirname, 'public/privacy/index.html');

function escapeHtmlAttr(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function buildContactTokens(email: string | undefined): {
  readonly inlineHtml: string;
  readonly boxRowHtml: string;
} {
  const clean = email?.trim() ?? '';
  if (!clean) {
    return {
      inlineHtml: 'your server administrator',
      boxRowHtml:
        '<br /><strong>Privacy &amp; Data Deletion Contact:</strong> Contact your server administrator.',
    };
  }
  const escaped = escapeHtmlAttr(clean);
  const subject = encodeURIComponent(`${APP_DISPLAY_NAME} Data Deletion Request`);
  const mailto = `mailto:${escapeHtmlAttr(clean)}?subject=${subject}`;
  return {
    inlineHtml: `<a class="pp-link" href="${mailto}">${escaped}</a>`,
    boxRowHtml: `<br /><strong>Privacy &amp; Data Deletion Contact:</strong> <a class="pp-link" href="${mailto}">${escaped}</a>`,
  };
}

function renderPrivacyHtmlForRequest(raw: string, hostHeader: string | undefined): string {
  const rawUrl =
    process.env['VITE_APP_PUBLIC_URL']?.trim().replace(/\/+$/, '') ||
    (hostHeader ? `http://${hostHeader}` : 'http://localhost:5173');
  const safeUrl = escapeHtmlAttr(rawUrl);
  const contact = buildContactTokens(process.env['VITE_PRIVACY_CONTACT_EMAIL']);
  return raw
    .replaceAll('%APP_DISPLAY_NAME%', escapeHtmlAttr(APP_DISPLAY_NAME))
    .replaceAll('%APP_PUBLIC_URL%', safeUrl)
    .replaceAll('%PRIVACY_CONTACT_HTML%', contact.inlineHtml)
    .replaceAll('%PRIVACY_CONTACT_BOX_ROW%', contact.boxRowHtml);
}

function renderPrivacyHtmlForBuild(raw: string): string {
  let out = raw.replaceAll('%APP_DISPLAY_NAME%', escapeHtmlAttr(APP_DISPLAY_NAME));
  const envUrl = process.env['VITE_APP_PUBLIC_URL']?.trim().replace(/\/+$/, '');
  if (envUrl) {
    out = out.replaceAll('%APP_PUBLIC_URL%', escapeHtmlAttr(envUrl));
  }
  const envEmail = process.env['VITE_PRIVACY_CONTACT_EMAIL']?.trim();
  if (envEmail) {
    const contact = buildContactTokens(envEmail);
    out = out
      .replaceAll('%PRIVACY_CONTACT_HTML%', contact.inlineHtml)
      .replaceAll('%PRIVACY_CONTACT_BOX_ROW%', contact.boxRowHtml);
  }
  // Leave unset placeholders intact so the Go server substitutes runtime env vars.
  return out;
}

function serveAndTransformPrivacyPage(): Plugin {
  let outDir = resolve(import.meta.dirname, 'dist');
  const attachMiddleware = (middlewares: {
    use: (
      handler: (
        req: {
          method?: string;
          url?: string;
          headers?: Record<string, string | string[] | undefined>;
        },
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
      if (rawUrl !== '/privacy' && rawUrl !== '/privacy/') {
        next();
        return;
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        next();
        return;
      }
      if (!existsSync(PRIVACY_HTML_SRC)) {
        res.statusCode = 404;
        res.end('Not Found');
        return;
      }
      const rawHost = req.headers?.host;
      const host = Array.isArray(rawHost) ? rawHost[0] : rawHost;
      const html = renderPrivacyHtmlForRequest(readFileSync(PRIVACY_HTML_SRC, 'utf8'), host);
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Content-Length', Buffer.byteLength(html, 'utf8'));
      res.end(req.method === 'HEAD' ? undefined : html);
    });
  };

  return {
    name: 'serve-and-transform-privacy-page',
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
      const distPrivacy = resolve(outDir, 'privacy/index.html');
      if (!existsSync(distPrivacy)) {
        return;
      }
      writeFileSync(
        distPrivacy,
        renderPrivacyHtmlForBuild(readFileSync(distPrivacy, 'utf8')),
        'utf8',
      );
    },
  };
}

function serveAndCopyVoiceAssets(): Plugin {
  let outDir = resolve(import.meta.dirname, 'dist');
  const attachMiddleware = (middlewares: {
    use: (
      handler: (
        req: {
          method?: string;
          url?: string;
          headers?: Record<string, string | string[] | undefined>;
        },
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
      let rel: string;
      try {
        rel = decodeURIComponent(rawUrl.slice(VOICE_URL_PREFIX.length));
      } catch {
        res.statusCode = 400;
        res.end('Bad Request');
        return;
      }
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
            : ext === '.wav'
              ? 'audio/wav'
              : ext === '.json'
                ? 'application/json; charset=utf-8'
                : 'application/octet-stream';
      const totalSize = statSync(fullPath).size;
      res.setHeader('Content-Type', contentType);
      res.setHeader('Accept-Ranges', 'bytes');

      const rawRange = req.headers?.range;
      const rangeHeader = Array.isArray(rawRange) ? rawRange[0] : rawRange;
      if (rangeHeader && rangeHeader.startsWith('bytes=')) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
        if (match && (match[1] || match[2])) {
          const start = match[1] ? Number(match[1]) : Math.max(0, totalSize - Number(match[2]));
          const end =
            match[1] && match[2] ? Math.min(Number(match[2]), totalSize - 1) : totalSize - 1;
          if (
            Number.isFinite(start) &&
            Number.isFinite(end) &&
            start >= 0 &&
            start <= end &&
            start < totalSize
          ) {
            res.statusCode = 206;
            res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
            res.setHeader('Content-Length', end - start + 1);
            if (req.method === 'HEAD') {
              res.end();
              return;
            }
            createReadStream(fullPath, { start, end }).pipe(
              res as unknown as NodeJS.WritableStream,
            );
            return;
          }
          res.statusCode = 416;
          res.setHeader('Content-Range', `bytes */${totalSize}`);
          res.end();
          return;
        }
      }

      res.setHeader('Content-Length', totalSize);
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
    serveAndTransformPrivacyPage(),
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
        navigateFallbackDenylist: [/^\/api\//, /^\/assets\/audio\//, /^\/privacy(\/|$)/],
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            urlPattern: ({ sameOrigin, url }) => sameOrigin && url.pathname.startsWith('/api/'),
            handler: 'NetworkOnly',
          },
          {
            urlPattern: ({ sameOrigin, url }) =>
              sameOrigin && /^\/assets\/audio\/.*\.(ogg|mp3|wav)$/i.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'hearthside-character-voices',
              rangeRequests: true,
              expiration: {
                maxEntries: 512,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
              cacheableResponse: {
                statuses: [200],
              },
            },
          },
          {
            urlPattern: ({ sameOrigin, url }) =>
              sameOrigin && url.pathname === '/assets/audio/voices/manifest.json',
            handler: 'CacheFirst',
            options: {
              cacheName: 'hearthside-character-voices-manifest',
              expiration: {
                maxEntries: 4,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
              cacheableResponse: {
                statuses: [200],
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
