import { defineConfig } from 'vite';

// GitHub Pages serves this repo at /pokewar-art-test/ from the docs/ folder on main
// ("Deploy from a branch"), so the build goes to docs/ and uses relative paths.
// Old hashed files are kept (emptyOutDir: false): browsers may cache index.html for up to
// 10 minutes, and a cached page must still find the script files it points to.
export default defineConfig({
  base: './',
  build: { target: ['es2020', 'safari14', 'chrome87'], outDir: 'docs', emptyOutDir: false, chunkSizeWarningLimit: 1500 },
});
