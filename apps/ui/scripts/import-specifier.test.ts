import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { toImportSpecifier } from './import-specifier.mjs';

describe('toImportSpecifier()', () => {
  it('turns a Windows absolute path into a file URL the ESM loader accepts', () => {
    expect(toImportSpecifier('C:\\lm\\node_modules\\@serwist\\build\\dist\\index.js', { windows: true })).toBe(
      'file:///C:/lm/node_modules/@serwist/build/dist/index.js',
    );
  });

  it('turns a POSIX absolute path into a file URL', () => {
    expect(toImportSpecifier('/repo/node_modules/@serwist/build/dist/index.js', { windows: false })).toBe(
      'file:///repo/node_modules/@serwist/build/dist/index.js',
    );
  });

  it('gives a specifier that dynamic import() loads on this platform', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'import-specifier-'));
    try {
      const file = path.join(dir, 'mod with space.mjs');
      writeFileSync(file, 'export const answer = 42;\n');
      const mod = await import(toImportSpecifier(file));
      expect(mod.answer).toBe(42);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('build-sw.mjs', () => {
  it('imports the resolved @serwist/build path through toImportSpecifier, never as a bare filesystem path', () => {
    const source = readFileSync(path.join(__dirname, 'build-sw.mjs'), 'utf8');
    expect(source).toMatch(/await import\(toImportSpecifier\(buildPath\)\)/);
    expect(source).not.toMatch(/await import\(buildPath\)/);
  });
});
