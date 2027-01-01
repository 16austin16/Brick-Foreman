// The phone page. Built into the sharing service, which serves it at /brickforeman/.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({ root: 'web/phone', base: '/brickforeman/', plugins: [react()], build: { outDir: '../../share/public/brickforeman', emptyOutDir: true, assetsInlineLimit: 0, modulePreload: { polyfill: false } } });
