import { defineConfig } from 'vite';

// GitHub Pages serves this repo at /pokewar-art-test/ from the docs/ folder on main
// ("Deploy from a branch"), so the build goes to docs/ and uses relative paths.
export default defineConfig({
  base: './',
  build: { target: ['es2020', 'safari14', 'chrome87'], outDir: 'docs', emptyOutDir: true, chunkSizeWarningLimit: 1500 },
});
