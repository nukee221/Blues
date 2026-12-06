import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
      'server-only': path.resolve(__dirname, 'test/server-only-stub.ts'),
    },
  },
  esbuild: { jsx: 'automatic' },
  test: { environment: 'node', env: { WEATHER_FAKE: '1' }, include: ['test/**/*.test.{ts,tsx}'], exclude: ['test/integration/**', 'node_modules/**'] },
});
