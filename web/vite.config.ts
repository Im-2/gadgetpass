import { defineConfig, type Connect, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

/** Serve the app screens (/verify, /shop, /app, /p/<number>) from app.html, the same rewrite vercel.json does in production. */
const isAppRoute = (path: string) => path === '/verify' || path === '/shop' || path === '/app' || path.startsWith('/app/') || path.startsWith('/p/');
const rewrite: Connect.NextHandleFunction = (req, _res, next) => {
  if (isAppRoute((req.url ?? '').split('?')[0]!)) req.url = '/app.html';
  next();
};
const appRoutes = (): Plugin => ({
  name: 'gadgetpass-app-routes',
  configureServer(server) { server.middlewares.use(rewrite); },
  configurePreviewServer(server) { server.middlewares.use(rewrite); },
});

export default defineConfig({
  plugins: [react(), appRoutes()],
  server: { port: 5173, host: '127.0.0.1' },
  optimizeDeps: { include: ['jspdf', 'qrcode-generator', 'viem', 'viem/accounts'] },
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
    rollupOptions: { input: { main: resolve(import.meta.dirname, 'index.html'), app: resolve(import.meta.dirname, 'app.html') } },
  },
});
