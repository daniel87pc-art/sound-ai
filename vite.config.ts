import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: { outDir: 'dist/client', emptyOutDir: true },
  // AI Studio previews the app through its own host name; HMR can be turned off there.
  server: { allowedHosts: true, hmr: process.env.DISABLE_HMR !== 'true' },
});
