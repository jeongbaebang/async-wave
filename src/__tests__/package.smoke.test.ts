import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, test } from 'vitest';

const rootDir = path.resolve(import.meta.dirname, '../..');
const require = createRequire(import.meta.url);

describe('빌드 패키지 호환성 스모크 테스트', () => {
  test('ESM 번들(dist/index.mjs)이 정상 동작한다', async () => {
    const esmUrl = new URL('../../dist/index.mjs', import.meta.url).href;
    const mod = (await import(esmUrl)) as typeof import('../index');

    expect(typeof mod.asyncWave).toBe('function');
    const result = await mod.asyncWave([10, (n) => n + 5]);
    expect(result).toBe(15);
  });

  test('CJS 번들(dist/index.cjs)이 정상 동작한다', async () => {
    const cjsPath = path.join(rootDir, 'dist/index.cjs');
    const mod = require(cjsPath) as typeof import('../index');

    expect(typeof mod.asyncWave).toBe('function');
    const result = await mod.asyncWave([10, (n) => n * 2]);
    expect(result).toBe(20);
  });

  test('UMD 번들(dist/index.umd.js)이 전역 함수 asyncWave를 노출한다', async () => {
    const umdPath = path.join(rootDir, 'dist/index.umd.js');
    const umdCode = readFileSync(umdPath, 'utf8');

    const context = vm.createContext({ Promise });
    vm.runInContext(umdCode, context);

    const fn = context.asyncWave as typeof import('../index').asyncWave;
    expect(typeof fn).toBe('function');

    const result = await fn([10, (n) => n + 1]);
    expect(result).toBe(11);
  });
});
