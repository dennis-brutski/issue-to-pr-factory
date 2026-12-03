import { fileURLToPath, URL } from 'node:url';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vitest/config';

// In dev, /api goes to the running factory. Open the factory's printed link once first: its cookie is per host, not per port.
const port = process.env.COCKPIT_PORT ?? '7777';

export default defineConfig({
  plugins: [vue()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { proxy: { '/api': `http://127.0.0.1:${port}` } },
  test: { environment: 'happy-dom' },
});
