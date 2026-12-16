import { defineConfig } from 'vitest/config';

// Ports are fixed so the dev preview, the browser gate and any second checkout
// never guess: dev 5317, built preview 4317 (the browser gate serves the build).
export default defineConfig({
  base: './',
  // The dev server reloads the page when an HTML file under the project changes. Captures, traces and
  // scratch files are not part of the game, and one run of the browser gate writes hundreds of them:
  // watched, each one reloaded the game in every open tab, which then raised the island again.
  server: { host: '127.0.0.1', port: 5317, strictPort: true, watch: { ignored: ['**/output/**', '**/tmp/**', '**/dist/**', '**/docs/**'] } },
  preview: { host: '127.0.0.1', port: 4317, strictPort: true },
  worker: { format: 'es' },
  build: {
    target: 'es2023',
    sourcemap: true,
    // The physics chunk carries Rapier's WebAssembly inline (4.4 MB, 1.7 MB gzipped). It is loaded on
    // its own while the island generates, so the limit is set just above it: anything else that grows
    // this large should still warn.
    chunkSizeWarningLimit: 4700,
  },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    // Simulation soak tests run whole in-game seasons; they are still unit
    // tests, so the budget is generous rather than split into a second lane.
    testTimeout: 60_000,
  },
});
