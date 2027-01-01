/** Bundles the game server: `npm run build:server` → dist-server/main.js (start with `npm start`); mode `load`: its load test. */
import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => {
  const load = mode === 'load';
  return {
    publicDir: false as const,
    build: { ssr: load ? 'bench/game-server-load.ts' : 'server/main.ts', outDir: load ? '.test-output' : 'dist-server', target: 'node20', emptyOutDir: !load, rollupOptions: { output: { entryFileNames: load ? 'load.js' : 'main.js' } } },
  };
});
