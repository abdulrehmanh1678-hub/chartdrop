import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/**
 * The production page forbids every network connection, so the "your data never
 * leaves this tab" claim is enforced by the browser and not just promised.
 * It is added at build time only, because the dev server needs a websocket.
 */
const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "worker-src 'self'",
  "style-src 'self'",
  "img-src 'self' blob: data:",
  "connect-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const contentSecurityPolicy: Plugin = {
  name: 'content-security-policy',
  apply: 'build',
  transformIndexHtml: () => [
    {
      tag: 'meta',
      attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP },
      injectTo: 'head-prepend',
    },
  ],
};

export default defineConfig({
  // Relative paths let the same build work on a project page, a custom domain or a sub-folder.
  base: './',
  plugins: [react(), contentSecurityPolicy],
  build: { target: 'es2023', modulePreload: { polyfill: false } },
  worker: { format: 'es' },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.{ts,tsx}'],
    coverage: { include: ['src/**'], exclude: ['src/main.tsx', 'src/**/*.d.ts'], reporter: ['text'] },
  },
});
