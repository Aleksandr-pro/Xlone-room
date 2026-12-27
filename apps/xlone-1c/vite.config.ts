import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    host: '0.0.0.0',
    port: 5175,
    allowedHosts: true,
  },
  preview: {
    host: '0.0.0.0',
    port: 4175,
    allowedHosts: true,
  },
  build: {
    target: 'es2022',
    minify: 'esbuild',
    cssMinify: true,
    sourcemap: false,
  },
});
