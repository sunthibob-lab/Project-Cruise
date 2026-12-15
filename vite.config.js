import { defineConfig } from 'vite';

export default defineConfig({
  server: { host: true, port: 5173 },
  build: {
    target: 'es2022',
    // Rapier ships its WASM inlined in the compat build, so the vendor chunk is large by design.
    chunkSizeWarningLimit: 4000,
  },
});
