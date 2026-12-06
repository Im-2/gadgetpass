import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

// A fully static site: two real files (index.html, app.html) and assets. No server routes or rewrites.
// App pages use hash routes (app.html#/shop). `base: './'` keeps every asset link relative, so the build works
// from any host or folder (DeWEB, a gateway sub-domain, Vercel).
export default defineConfig({
  base: './',
  plugins: [react()],
  server: { port: 5173, host: '127.0.0.1' },
  optimizeDeps: { include: ['jspdf', 'qrcode-generator', 'viem', 'viem/accounts'] },
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
    rollupOptions: { input: { main: resolve(import.meta.dirname, 'index.html'), app: resolve(import.meta.dirname, 'app.html') } },
  },
});
