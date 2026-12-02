import { defineConfig } from 'vite';

// GitHub Pages serves this repo at /pokewar-art-test/
export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
});
