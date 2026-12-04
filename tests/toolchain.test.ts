import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = path.resolve(import.meta.dirname, '..');

const readRepoFile = (relativePath: string): string =>
  readFileSync(path.join(repoRoot, relativePath), 'utf8');

interface SemanticVersion {
  major: number;
  minor: number;
  patch: number;
}

const parseVersion = (raw: string): SemanticVersion => {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(raw.trim());
  if (!match) {
    throw new Error(`Not a complete version: "${raw}"`);
  }
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
  };
};

const compareVersions = (left: SemanticVersion, right: SemanticVersion): number =>
  left.major - right.major || left.minor - right.minor || left.patch - right.patch;

describe('toolchain pins', () => {
  it('pins the same Node line in .nvmrc as the engines floor allows', () => {
    const nvmrc = parseVersion(readRepoFile('.nvmrc'));

    const packageJson = JSON.parse(readRepoFile('package.json')) as {
      engines?: { node?: string };
    };
    const engines = packageJson.engines?.node;
    expect(engines, 'package.json must pin an engines.node range').toBeDefined();

    const floorMatch = /^>=\s*(\d+\.\d+\.\d+)$/.exec(engines ?? '');
    expect(floorMatch, `engines.node must be a ">=x.y.z" floor, got "${engines}"`).not.toBeNull();

    const floor = parseVersion(floorMatch?.[1] ?? '');
    expect(compareVersions(nvmrc, floor)).toBeGreaterThanOrEqual(0);
  });

  it('pins Electron to an exact version so native rebuilds are reproducible', () => {
    const packageJson = JSON.parse(readRepoFile('package.json')) as {
      devDependencies?: Record<string, string>;
    };
    const electron = packageJson.devDependencies?.electron;

    expect(electron, 'electron must be a devDependency').toBeDefined();
    expect(electron).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('does not ignore the spec directory', () => {
    const gitignore = readRepoFile('.gitignore');
    const ignoresKiro = gitignore
      .split(/\r?\n/)
      .map((line) => line.trim())
      .some((line) => line === '.kiro' || line === '.kiro/');

    expect(ignoresKiro).toBe(false);
  });
});
