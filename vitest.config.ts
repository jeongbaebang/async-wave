import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    clearMocks: true,
    include: [
      'src/__tests__/**/*.spec.ts',
      'src/__tests__/**/*.spec.tsx',
      'src/__tests__/**/*.test.ts',
    ],
    typecheck: {
      enabled: false,
      include: ['src/__tests__/**/*.test-d.ts'],
    },
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts', 'src/**/*.tsx'],
      exclude: ['src/__tests__/**'],
    },
  },
});
