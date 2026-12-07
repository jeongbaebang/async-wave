import { defineConfig } from 'tsdown';

export default defineConfig([
  {
    entry: ['src/index.ts'],
    format: ['esm', 'cjs'],
    target: 'es2020',
    platform: 'neutral',
    fixedExtension: true,
    dts: true,
    sourcemap: true,
    clean: true,
  },
  {
    entry: { index: 'src/umd.ts' },
    format: ['umd'],
    globalName: 'asyncWave',
    outputOptions: {
      exports: 'default',
    },
    target: 'es2020',
    platform: 'browser',
    minify: true,
    sourcemap: true,
    dts: false,
    clean: false,
    publint: true,
    attw: true,
  },
]);
