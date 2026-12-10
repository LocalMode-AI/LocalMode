/**
 * @file import-specifier.mjs
 * @description Converts an absolute filesystem path into a specifier that dynamic import() accepts on every
 * platform. Node's ESM loader rejects a Windows path such as C:\x\y.js (its drive letter reads as a URL scheme),
 * so a resolved path must become a file:// URL before it is imported.
 */
import { pathToFileURL } from 'node:url';

/**
 * @param {string} absolutePath - Absolute path of the module, as require.resolve() returns it.
 * @param {{ windows?: boolean }} [options] - Path syntax to read; defaults to the running platform's.
 * @returns {string} The file:// URL of the module.
 * @example
 * const { injectManifest } = await import(toImportSpecifier(require.resolve('@serwist/build')));
 */
export function toImportSpecifier(absolutePath, options = {}) {
  const windows = options.windows ?? process.platform === 'win32';
  return pathToFileURL(absolutePath, { windows }).href;
}
