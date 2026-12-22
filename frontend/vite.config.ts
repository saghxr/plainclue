/// <reference types="vitest/config" />
import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'

/**
 * Content-Security-Policy for the production build. The session token lives in
 * localStorage, so limiting where scripts load from and where data can be sent
 * matters. Dev is skipped because Vite's HMR client needs inline scripts.
 */
function contentSecurityPolicy(apiBaseUrl: string): Plugin {
  const connectSources = ["'self'"]
  if (/^https?:\/\//i.test(apiBaseUrl)) connectSources.push(new URL(apiBaseUrl).origin)

  const policy = [
    "default-src 'self'",
    "script-src 'self'",
    // Radix and sonner set inline styles at runtime.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self' data:",
    `connect-src ${connectSources.join(' ')}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ')

  return {
    name: 'plainclue:csp',
    apply: 'build',
    transformIndexHtml: () => [
      {
        tag: 'meta',
        attrs: { 'http-equiv': 'Content-Security-Policy', content: policy },
        injectTo: 'head-prepend',
      },
    ],
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, import.meta.dirname, '')

  // Dev/preview forward /api to the FastAPI backend, so the browser stays same-origin.
  const proxy = {
    '/api': { target: env.API_PROXY_TARGET || 'http://127.0.0.1:8000', changeOrigin: false },
  }
  // Extra Host headers to accept, e.g. ".example.dev" for a tunnelled preview.
  const allowedHosts = (env.ALLOWED_HOSTS ?? '')
    .split(',')
    .map((host) => host.trim())
    .filter(Boolean)

  return {
    plugins: [react(), tailwindcss(), contentSecurityPolicy(env.VITE_API_BASE_URL ?? '')],
    resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
    build: {
      rolldownOptions: {
        output: {
          // Framework code changes rarely, so give it its own long-cached chunk.
          codeSplitting: {
            groups: [
              {
                name: 'react',
                test: /node_modules[\\/](react|react-dom|scheduler|react-router)[\\/]/,
              },
            ],
          },
        },
      },
    },
    server: { port: 5173, proxy, allowedHosts },
    preview: { port: 4173, proxy, allowedHosts },
    test: {
      environment: 'jsdom',
      setupFiles: ['./src/test/setup.ts'],
      include: ['src/**/*.test.{ts,tsx}'],
      restoreMocks: true,
    },
  }
})
