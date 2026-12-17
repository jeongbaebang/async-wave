import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';

const rootDir = path.resolve(import.meta.dirname, '../..');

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

describe('AI 에이전트 문서 및 패키지 메타데이터 검증 (v3)', () => {
  test('package.json files에 llms.txt와 skills가 포함되고 context7.json과 types는 제외된다', () => {
    const pkgRaw = readFileSync(path.join(rootDir, 'package.json'), 'utf8');
    const pkg = JSON.parse(pkgRaw) as { files?: string[] };

    expect(Array.isArray(pkg.files)).toBe(true);
    expect(pkg.files).toContain('llms.txt');
    expect(pkg.files).toContain('skills');
    expect(pkg.files).not.toContain('context7.json');
    expect(pkg.files).not.toContain('types');
  });

  test('context7.json이 공식 스키마 제약과 v3 규칙을 준수한다', () => {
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
    expect(config.excludeFolders).toContain('docs/v2');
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

  test('llms.txt가 llmstxt.org 구조와 v3 내용을 준수한다', () => {
    const content = readFileSync(path.join(rootDir, 'llms.txt'), 'utf8');

    expect(content.startsWith('# async-wave\n')).toBe(true);
    expect(content).toMatch(/^> .+/m);
    expect(content).toContain('Node.js >= 22');
    expect(content).toContain('async-wave/react');
    expect(content).toContain('docs/v2/README.md');
    expect(content).toContain('\n## Docs\n');
    expect(content).toContain('\n## Optional\n');
    expect(content).toMatch(/- \[.+?\]\(https:\/\/.+?\)/m);
  });

  test('skills/async-wave/SKILL.md가 Agent Skills frontmatter와 v3.0 버전을 준수한다', () => {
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
    expect(frontmatter).toContain('version: "3.0"');
  });
});
