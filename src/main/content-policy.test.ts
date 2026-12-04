import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { isInternalNavigation, isLocalResource, type AppOrigin } from './content-policy';

const devServer: AppOrigin = { kind: 'dev-server', url: 'http://localhost:5173/' };

const indexPath = path.join(
  path.sep === '\\' ? 'C:\\app\\resources' : '/app/resources',
  'renderer',
  'main_window',
  'index.html',
);
const bundled: AppOrigin = { kind: 'bundled-file', indexPath };
const indexUrl = pathToFileURL(indexPath).href;

describe('isInternalNavigation, development', () => {
  it('allows the dev server, on any path and with any hash', () => {
    expect(isInternalNavigation('http://localhost:5173/', devServer)).toBe(true);
    expect(isInternalNavigation('http://localhost:5173/index.html#/stats', devServer)).toBe(true);
  });

  it('refuses another port, another host, and a lookalike host', () => {
    expect(isInternalNavigation('http://localhost:5174/', devServer)).toBe(false);
    expect(isInternalNavigation('http://127.0.0.1:5173/', devServer)).toBe(false);
    expect(isInternalNavigation('http://localhost.evil.test:5173/', devServer)).toBe(false);
  });

  it('refuses remote content and local files', () => {
    expect(isInternalNavigation('https://example.test/', devServer)).toBe(false);
    expect(isInternalNavigation(indexUrl, devServer)).toBe(false);
  });
});

describe('isInternalNavigation, production', () => {
  it('allows the bundled index file, including with a hash route', () => {
    expect(isInternalNavigation(indexUrl, bundled)).toBe(true);
    expect(isInternalNavigation(`${indexUrl}#/player/7`, bundled)).toBe(true);
  });

  it('refuses any other file, including a traversal to a sibling', () => {
    const sibling = pathToFileURL(path.join(path.dirname(indexPath), 'other.html')).href;
    const traversal = pathToFileURL(
      path.join(path.dirname(indexPath), '..', '..', 'index.html'),
    ).href;

    expect(isInternalNavigation(sibling, bundled)).toBe(false);
    expect(isInternalNavigation(traversal, bundled)).toBe(false);
  });

  it('refuses remote content and the dev server', () => {
    expect(isInternalNavigation('https://example.test/', bundled)).toBe(false);
    expect(isInternalNavigation('http://localhost:5173/', bundled)).toBe(false);
  });
});

describe('isInternalNavigation, malformed input', () => {
  it('refuses anything that is not a URL', () => {
    for (const target of ['', 'not a url', 'javascript:alert(1)', '//example.test']) {
      expect(isInternalNavigation(target, bundled)).toBe(false);
      expect(isInternalNavigation(target, devServer)).toBe(false);
    }
  });
});

describe('isLocalResource', () => {
  it('allows schemes that cannot reach the network', () => {
    for (const target of [indexUrl, 'data:text/plain,x', 'blob:abc', 'about:blank']) {
      expect(isLocalResource(target, bundled)).toBe(true);
    }
  });

  it('allows the dev server over http and its hot-reload socket', () => {
    expect(isLocalResource('http://localhost:5173/@vite/client', devServer)).toBe(true);
    expect(isLocalResource('ws://localhost:5173/?token=abc', devServer)).toBe(true);
  });

  it('refuses the dev server in production', () => {
    expect(isLocalResource('http://localhost:5173/@vite/client', bundled)).toBe(false);
  });

  it('refuses every remote host in both modes', () => {
    for (const target of [
      'https://example.test/script.js',
      'http://example.test/pixel.gif',
      'wss://example.test/socket',
    ]) {
      expect(isLocalResource(target, devServer)).toBe(false);
      expect(isLocalResource(target, bundled)).toBe(false);
    }
  });
});
