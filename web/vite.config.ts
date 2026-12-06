import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

/** Serve the app screens (/verify, /shop) from app.html, the same rewrite vercel.json does in production. */
const appRoutes = (): Plugin => ({
  name: 'gadgetpass-app-routes',
  configureServer(server) {
    server.middlewares.use((req, _res, next) => {
      const path = (req.url ?? '').split('?')[0];
      if (path === '/verify' || path === '/shop') req.url = '/app.html';
      next();
    });
  },
  configurePreviewServer(server) {
    server.middlewares.use((req, _res, next) => {
      const path = (req.url ?? '').split('?')[0];
      if (path === '/verify' || path === '/shop') req.url = '/app.html';
      next();
    });
  },
});

export default defineConfig({
  plugins: [react(), appRoutes()],
  server: { port: 5173, host: '127.0.0.1' },
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
    rollupOptions: { input: { main: resolve(import.meta.dirname, 'index.html'), app: resolve(import.meta.dirname, 'app.html') } },
  },
});
