import { describe, expect, it, vi } from 'vitest';
import { CLIP_MANAGER_NAMESPACES, type ClipManagerApi } from '../shared/clip-manager-api';

/**
 * A stand-in `contextBridge` that records what the preload hands the
 * renderer. Recorded in a plain array rather than a spy so the record cannot
 * be cleared between tests.
 */
const { exposures, calls } = vi.hoisted(() => ({
  exposures: [] as Array<{ key: string; api: unknown }>,
  calls: [] as Array<{ channel: string; request: unknown }>,
}));

vi.mock('electron', () => ({
  contextBridge: {
    exposeInMainWorld: (key: string, api: unknown): void => {
      exposures.push({ key, api });
    },
  },
  // Stands in for the real `ipcRenderer`, recording the channel the preload
  // chose and replying with the result envelope a handler would.
  ipcRenderer: {
    invoke: (channel: string, request: unknown): Promise<unknown> => {
      calls.push({ channel, request });
      return Promise.resolve({ ok: true, value: { echoed: request } });
    },
  },
}));

/** Loads the preload once and returns the single surface it exposed. */
const loadBridge = async (): Promise<{ key: string; api: unknown }> => {
  await import('./preload');

  expect(exposures).toHaveLength(1);
  const exposed = exposures[0];
  if (exposed === undefined) {
    throw new Error('the preload exposed nothing to the renderer');
  }
  return exposed;
};

/** Every key the exposed object carries, at every depth. */
const collectKeys = (value: unknown, found: Set<string> = new Set()): Set<string> => {
  if (typeof value !== 'object' || value === null) {
    return found;
  }
  for (const [key, nested] of Object.entries(value)) {
    found.add(key);
    collectKeys(nested, found);
  }
  return found;
};

describe('the clipManager bridge', () => {
  it('exposes exactly one object on the renderer window', async () => {
    const { key } = await loadBridge();

    expect(key).toBe('clipManager');
  });

  it('exposes exactly the namespaces the design specifies', async () => {
    const { api } = await loadBridge();

    expect(Object.keys(api as object).sort()).toEqual([...CLIP_MANAGER_NAMESPACES].sort());
  });

  it('exposes no escape hatch anywhere in the surface', async () => {
    const { api } = await loadBridge();
    const keys = collectKeys(api);

    // An `invoke`, `send`, or `on` taking a renderer-supplied channel would
    // make every IPC channel reachable, which defeats the narrow surface.
    for (const forbidden of [
      'ipcRenderer',
      'ipcMain',
      'webFrame',
      'invoke',
      'send',
      'sendSync',
      'postMessage',
      'on',
      'require',
      'process',
      'child_process',
      'fs',
      'shell',
      'exec',
      'spawn',
      'eval',
    ]) {
      expect(keys, `bridge must not expose "${forbidden}"`).not.toContain(forbidden);
    }
  });

  it('decides the channel in the preload rather than taking one from the renderer', async () => {
    const { api } = await loadBridge();
    const { app } = api as ClipManagerApi;

    await app.echo({ message: 'ping' });

    // The renderer passed a payload, never a channel name.
    expect(calls).toContainEqual({ channel: 'app:echo', request: { message: 'ping' } });
  });
});
