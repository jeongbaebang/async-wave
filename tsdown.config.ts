import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    react: 'src/react.ts',
  },
  format: ['esm', 'cjs'],
  target: 'es2022',
  platform: 'neutral',
  fixedExtension: true,
  dts: true,
  sourcemap: true,
  clean: true,
  deps: {
    neverBundle: ['react'],
  },
  banner: ({ fileName }) =>
    fileName.startsWith('react.') ? { js: "'use client';" } : undefined,
  publint: true,
  attw: {
    profile: 'node16',
    level: 'error',
  },
});
