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

function extractFrontmatterField(frontmatter: string, key: string): string {
  const lines = frontmatter.split(/\r?\n/);
  const keyPrefix = `${key}:`;
  const startIndex = lines.findIndex((line) => line.startsWith(keyPrefix));
  if (startIndex === -1) return '';

  const firstValue = lines[startIndex].slice(keyPrefix.length).trim();
  if (
    firstValue &&
    firstValue !== '>-' &&
    firstValue !== '>' &&
    firstValue !== '|'
  ) {
    return firstValue.replace(/^['"]|['"]$/g, '');
  }

  const blockLines: string[] = [];
  for (let i = startIndex + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (!/^\s+/.test(line)) break;
    blockLines.push(line.trim());
  }
  return blockLines.join(' ').trim();
}

describe('AI 에이전트 문서 및 패키지 메타데이터 검증', () => {
  test('package.json files에 llms.txt와 skills가 포함되고 context7.json은 제외된다', () => {
    const pkgRaw = readFileSync(path.join(rootDir, 'package.json'), 'utf8');
    const pkg = JSON.parse(pkgRaw) as { files?: string[] };

    expect(Array.isArray(pkg.files)).toBe(true);
    expect(pkg.files).toContain('llms.txt');
    expect(pkg.files).toContain('skills');
    expect(pkg.files).not.toContain('context7.json');
  });

  test('context7.json이 공식 스키마 제약을 준수한다', () => {
    const raw = readFileSync(path.join(rootDir, 'context7.json'), 'utf8');
    const config = JSON.parse(raw) as {
      $schema?: string;
      projectTitle?: string;
      description?: string;
      excludeFolders?: string[];
      excludeFiles?: string[];
      rules?: string[];
    };

    expect(config.$schema).toBe('https://context7.com/schema/context7.json');
    expect(config.projectTitle).toBe('async-wave');
    expect(typeof config.description).toBe('string');
    expect(config.description?.length).toBeGreaterThanOrEqual(10);
    expect(config.description?.length).toBeLessThanOrEqual(500);

    expect(config.excludeFolders).toContain('docs/v1');
    expect(config.excludeFiles).toContain('README-KR.md');
    for (const fileName of config.excludeFiles ?? []) {
      expect(fileName).toMatch(/^[^/\\]+$/);
    }

    expect(Array.isArray(config.rules)).toBe(true);
    expect(config.rules?.length).toBeGreaterThan(0);
    for (const rule of config.rules ?? []) {
      expect(rule.length).toBeGreaterThanOrEqual(1);
      expect(rule.length).toBeLessThanOrEqual(255);
    }
  });

  test('llms.txt가 llmstxt.org 기본 구조를 준수한다', () => {
    const content = readFileSync(path.join(rootDir, 'llms.txt'), 'utf8');

    expect(content.startsWith('# async-wave\n')).toBe(true);
    expect(content).toMatch(/^> .+/m);
    expect(content).toContain('\n## Docs\n');
    expect(content).toMatch(/- \[.+?\]\(https:\/\/.+?\)/m);
  });

  test('skills/async-wave/SKILL.md가 Agent Skills frontmatter 규격을 준수한다', () => {
    const content = readFileSync(
      path.join(rootDir, 'skills/async-wave/SKILL.md'),
      'utf8',
    );
    const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);

    expect(match).not.toBeNull();
    const frontmatter = match?.[1] ?? '';
    const name = extractFrontmatterField(frontmatter, 'name');
    const description = extractFrontmatterField(frontmatter, 'description');

    expect(name).toBe('async-wave');
    expect(name).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(name.length).toBeLessThanOrEqual(64);

    expect(description.length).toBeGreaterThan(0);
    expect(description.length).toBeLessThanOrEqual(1024);
  });
});
