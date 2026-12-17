import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, test } from 'vitest';

const rootDir = path.resolve(import.meta.dirname, '../..');
const require = createRequire(import.meta.url);

function ReactSubpathProbe({
  useRunner,
}: {
  useRunner: typeof import('../react').useWaveRunner;
}) {
  const { isRunning } = useRunner({ mode: 'latest' });
  return createElement('span', null, isRunning ? 'busy' : 'idle');
}

describe('빌드 패키지 호환성 스모크 테스트 (v3)', () => {
  test('react.*를 제외한 모든 dist .{mjs,cjs} 파일에 use client와 react 임포트 오염이 없다', () => {
    const distDir = path.join(rootDir, 'dist');
    const coreFiles = readdirSync(distDir).filter(
      (name) => /\.(m|c)js$/.test(name) && !name.startsWith('react.'),
    );

    expect(coreFiles).toContain('index.mjs');
    expect(coreFiles).toContain('index.cjs');

    for (const fileName of coreFiles) {
      const code = readFileSync(path.join(distDir, fileName), 'utf8');
      expect(code, `${fileName} must not contain use client`).not.toContain(
        'use client',
      );
      expect(code, `${fileName} must not import react`).not.toMatch(
        /(?:from\s+|require\()['"]react['"]/,
      );
    }
  });

  test('Node 서브프로세스에서 package.json#exports self-referencing(ESM/CJS/package.json)이 정상 해석된다', () => {
    const esmOutput = execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `
          import * as mod from 'async-wave';
          const keys = Object.keys(mod).sort();
          const out = await mod.asyncWave(async (s) => {
            const a = await s.step('init', () => 10);
            return s.step('add', () => a + 5);
          });
          const runner = mod.createWaveRunner({ mode: 'drop' });
          const rOut = await runner.run(() => 'ok');
          console.log(JSON.stringify({ keys, out, rOut }));
        `,
      ],
      { cwd: rootDir, encoding: 'utf8' },
    );

    expect(JSON.parse(esmOutput.trim())).toEqual({
      keys: ['asyncWave', 'createWaveRunner'],
      out: { status: 'ok', data: 15 },
      rOut: { status: 'ok', data: 'ok' },
    });

    const cjsOutput = execFileSync(
      process.execPath,
      [
        '-e',
        `
          const mod = require('async-wave');
          const pkg = require('async-wave/package.json');
          const keys = Object.keys(mod).sort();
          mod.asyncWave(() => 20).then((out) => {
            console.log(JSON.stringify({ keys, out, version: pkg.version }));
          });
        `,
      ],
      { cwd: rootDir, encoding: 'utf8' },
    );

    expect(JSON.parse(cjsOutput.trim())).toEqual({
      keys: ['asyncWave', 'createWaveRunner'],
      out: { status: 'ok', data: 20 },
      version: '3.0.0',
    });
  });

  test('react가 설치되지 않은 격리 환경에서도 코어 async-wave(ESM/CJS)가 정상 동작한다', () => {
    const tempDir = path.join(
      os.tmpdir(),
      `async-wave-no-react-${process.pid}-${Date.now()}`,
    );
    const pkgNodeModules = path.join(tempDir, 'node_modules');
    const pkgLinkDir = path.join(pkgNodeModules, 'async-wave');

    mkdirSync(pkgLinkDir, { recursive: true });
    symlinkSync(
      path.join(rootDir, 'package.json'),
      path.join(pkgLinkDir, 'package.json'),
    );
    symlinkSync(path.join(rootDir, 'dist'), path.join(pkgLinkDir, 'dist'));

    try {
      const output = execFileSync(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          `
            import { createRequire } from 'node:module';
            import { asyncWave, createWaveRunner } from 'async-wave';
            const req = createRequire(import.meta.url);
            let reactFound = true;
            try { req.resolve('react'); } catch { reactFound = false; }
            const esmRes = await asyncWave(() => 'esm-no-react');
            const cjsMod = req('async-wave');
            const cjsRes = await cjsMod.createWaveRunner({ mode: 'latest' }).run(() => 'cjs-no-react');
            console.log(JSON.stringify({ reactFound, esmRes, cjsRes }));
          `,
        ],
        { cwd: tempDir, encoding: 'utf8' },
      );

      expect(JSON.parse(output.trim())).toEqual({
        reactFound: false,
        esmRes: { status: 'ok', data: 'esm-no-react' },
        cjsRes: { status: 'ok', data: 'cjs-no-react' },
      });
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  test('React 서브패스 번들(dist/react.{mjs,cjs}) 최상단에 use client가 있고 .d.{mts,cts}에는 오염이 없으며 SSR이 동작한다', async () => {
    const reactMjs = readFileSync(path.join(rootDir, 'dist/react.mjs'), 'utf8');
    const reactCjs = readFileSync(path.join(rootDir, 'dist/react.cjs'), 'utf8');
    const reactDmts = readFileSync(
      path.join(rootDir, 'dist/react.d.mts'),
      'utf8',
    );
    const reactDcts = readFileSync(
      path.join(rootDir, 'dist/react.d.cts'),
      'utf8',
    );

    expect(reactMjs.startsWith("'use client';")).toBe(true);
    expect(reactCjs.startsWith("'use client';")).toBe(true);
    expect(reactDmts).not.toContain('use client');
    expect(reactDcts).not.toContain('use client');

    const esmReactUrl = new URL('../../dist/react.mjs', import.meta.url).href;
    const esmReact = (await import(esmReactUrl)) as typeof import('../react');
    expect(typeof esmReact.useWaveRunner).toBe('function');

    const cjsReact = require(
      path.join(rootDir, 'dist/react.cjs'),
    ) as typeof import('../react');
    expect(typeof cjsReact.useWaveRunner).toBe('function');

    expect(
      renderToString(
        createElement(ReactSubpathProbe, { useRunner: esmReact.useWaveRunner }),
      ),
    ).toBe('<span>idle</span>');
    expect(
      renderToString(
        createElement(ReactSubpathProbe, { useRunner: cjsReact.useWaveRunner }),
      ),
    ).toBe('<span>idle</span>');
  });

  test('UMD 번들이 제거되었고 package.json이 v3 계약을 준수한다', () => {
    expect(existsSync(path.join(rootDir, 'dist/index.umd.js'))).toBe(false);

    const pkgRaw = readFileSync(path.join(rootDir, 'package.json'), 'utf8');
    const pkg = JSON.parse(pkgRaw) as {
      version?: string;
      engines?: { node?: string };
      unpkg?: string;
      jsdelivr?: string;
      exports?: Record<string, unknown>;
      peerDependencies?: Record<string, string>;
      peerDependenciesMeta?: Record<string, { optional?: boolean }>;
      devDependencies?: Record<string, string>;
    };

    expect(pkg.version).toBe('3.0.0');
    expect(pkg.engines?.node).toBe('>=22');
    expect(pkg.unpkg).toBeUndefined();
    expect(pkg.jsdelivr).toBeUndefined();
    expect(pkg.exports?.['.']).toBeDefined();
    expect(pkg.exports?.['./react']).toBeDefined();
    expect(pkg.exports?.['./package.json']).toBe('./package.json');
    expect(pkg.peerDependencies?.react).toBe('^18.0.0 || ^19.0.0');
    expect(pkg.peerDependenciesMeta?.react?.optional).toBe(true);
    for (const [dep, range] of Object.entries(pkg.devDependencies ?? {})) {
      expect(range, `${dep} should not float on "latest"`).not.toBe('latest');
    }
  });
});
