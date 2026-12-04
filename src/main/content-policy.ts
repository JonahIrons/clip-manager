import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Where the app's own document lives, and therefore what counts as the app's
 * own content. Development serves it from the local Vite dev server;
 * production loads it from the packaged bundle. Nothing else is the app.
 *
 * Both functions below are pure, so the policy can be tested without an
 * Electron runtime.
 */
export type AppOrigin =
  | { readonly kind: 'dev-server'; readonly url: string }
  | { readonly kind: 'bundled-file'; readonly indexPath: string };

/** Schemes that cannot reach the network, so they are never remote content. */
const LOCAL_SCHEMES: ReadonlySet<string> = new Set([
  'file:',
  'data:',
  'blob:',
  'about:',
  'devtools:',
  'chrome:',
  'chrome-extension:',
]);

/**
 * Schemes the Vite dev server answers on: plain HTTP for modules, WebSocket
 * for hot reload. Only ever paired with the dev server's own host.
 */
const DEV_SERVER_SCHEMES: ReadonlySet<string> = new Set(['http:', 'ws:']);

const parseUrl = (value: string): URL | null => {
  try {
    return new URL(value);
  } catch {
    return null;
  }
};

/** Strips query and fragment, then converts a `file:` URL to a local path. */
const fileUrlToPath = (url: URL): string | null => {
  const bare = new URL(url.href);
  bare.search = '';
  bare.hash = '';
  try {
    return fileURLToPath(bare);
  } catch {
    return null;
  }
};

const samePath = (left: string, right: string): boolean => {
  const a = path.resolve(left);
  const b = path.resolve(right);
  // exFAT and NTFS compare case-insensitively; macOS paths are compared as
  // written. Matching the platform keeps the check from being bypassable by
  // case on Windows or over-permissive on macOS.
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
};

/**
 * True only for the app's own document. Every other navigation target — a
 * remote URL, another local file, a custom scheme — is refused, so a buggy or
 * compromised renderer cannot be steered onto content the app did not author.
 */
export const isInternalNavigation = (target: string, origin: AppOrigin): boolean => {
  const parsed = parseUrl(target);
  if (parsed === null) {
    return false;
  }

  if (origin.kind === 'dev-server') {
    const expected = parseUrl(origin.url);
    if (expected === null) {
      return false;
    }
    return parsed.protocol === expected.protocol && parsed.host === expected.host;
  }

  if (parsed.protocol !== 'file:') {
    return false;
  }
  const targetPath = fileUrlToPath(parsed);
  return targetPath !== null && samePath(targetPath, origin.indexPath);
};

/**
 * True for content the renderer may load: local schemes, plus the dev server
 * in development. Everything else is cancelled before it leaves the machine,
 * which is what "loads no remote content" means at runtime rather than only
 * in configuration.
 *
 * A later task that serves media over its own scheme (the design's
 * `stream://`) adds that scheme to `LOCAL_SCHEMES` deliberately.
 */
export const isLocalResource = (target: string, origin: AppOrigin): boolean => {
  const parsed = parseUrl(target);
  if (parsed === null) {
    return false;
  }
  if (LOCAL_SCHEMES.has(parsed.protocol)) {
    return true;
  }
  if (origin.kind !== 'dev-server') {
    return false;
  }

  const expected = parseUrl(origin.url);
  if (expected === null) {
    return false;
  }
  return DEV_SERVER_SCHEMES.has(parsed.protocol) && parsed.host === expected.host;
};
