import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// In development the UI is served by Vite on :5173 and the backend (started by
// Electron) listens on 127.0.0.1:3847. The proxy keeps API and WebSocket calls
// same-origin, so the backend never needs permissive CORS headers.
const BACKEND = 'http://127.0.0.1:3847';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    strictPort: true,
    host: 'localhost',
    proxy: {
      '/api': { target: BACKEND, changeOrigin: true },
      '/vendor': { target: BACKEND, changeOrigin: true },
      '/artifact-frame': { target: BACKEND, changeOrigin: true },
      '/ws': { target: BACKEND.replace('http', 'ws'), ws: true, changeOrigin: true },
    },
  },
});
