/// <reference types="vitest/config" />
import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig, type Plugin, type PreviewServer, type ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { routeApi } from './api/_lib/router.ts';

/**
 * Serves the same /api routes that Vercel runs in production (prices, Google token exchange), so
 * `npm run dev` and `npm run preview` work without the Vercel CLI.
 */
function localApi(): Plugin {
  const mount = (server: ViteDevServer | PreviewServer) => {
    const answer = async (req: IncomingMessage, res: ServerResponse) => {
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
      const chunks: Buffer[] = [];
      if (req.method === 'POST') for await (const c of req) chunks.push(c as Buffer);
      const response = await routeApi(new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined }));
      res.statusCode = response.status;
      response.headers.forEach((v, k) => res.setHeader(k, v));
      res.end(Buffer.from(await response.arrayBuffer()));
    };
    server.middlewares.use((req, res, next) => {
      if (req.url?.startsWith('/api/')) answer(req, res).catch(next);
      else next();
    });
  };
  return { name: 'finora-local-api', configureServer: mount, configurePreviewServer: mount };
}

export default defineConfig({
  plugins: [
    react(),
    localApi(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['icons/favicon-64.png', 'icons/apple-touch-icon.png'],
      manifest: {
        name: 'Finora — private money tracker',
        short_name: 'Finora',
        description: 'Track investments, tax, loans and spending without signing up. Your data is encrypted and stays on your own device.',
        id: '/',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#0b0b12',
        theme_color: '#7466F1',
        categories: ['finance', 'productivity'],
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Precache everything, including pdf.js and SheetJS, so imports work offline.
        // Of the fonts, only the two alphabets Finora uses: latin-ext has the ₹ sign.
        globPatterns: ['**/*.{js,mjs,css,html,png,svg,webmanifest}', '**/*-{latin,latin-ext}-wght-normal-*.woff2'],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        navigateFallback: 'index.html',
        // Real pages and API routes must reach the network, not the app shell.
        navigateFallbackDenylist: [/^\/privacy\.html$/, /^\/api\//],
        cleanupOutdatedCaches: true,
        // Price responses are cached by the app itself; the service worker never stores them.
        runtimeCaching: [],
      },
    }),
  ],
  // Shown in Settings, because an installed app can keep running an older build.
  define: { __BUILD_ID__: JSON.stringify(new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC') },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1500,
  },
  test: {
    environment: 'node',
    env: { TZ: 'Asia/Kolkata' },
    include: ['src/**/*.test.ts', 'api/**/*.test.ts', 'tools/**/*.test.ts'],
  },
});
