import type { IpcMainInvokeEvent } from 'electron';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { IpcResponse, IpcResult } from '../../shared/ipc-contract';
import { registerIpcHandlers } from './handlers';

/**
 * The real `registerIpcHandlers`, with only `ipcMain` and `app` substituted,
 * so a test reaches a handler the same way a renderer does: through the
 * registrar, past the real boundary validator.
 *
 * Narrow on purpose — the broad IPC suite is its own sub-task. What is
 * checked here is the versions handler: that it answers a call carrying no
 * payload, that the values it reports come from the main process rather than
 * from the test, and that it rejects a call carrying a payload.
 */

/** What the stubbed `app.getVersion()` reports: not any real version. */
const STUBBED_APP_VERSION = '9.9.9-test';

const { listeners } = vi.hoisted(() => ({
  listeners: new Map<string, (event: IpcMainInvokeEvent, ...args: unknown[]) => Promise<unknown>>(),
}));

vi.mock('electron', () => ({
  ipcMain: {
    handle: (
      channel: string,
      listener: (event: IpcMainInvokeEvent, ...args: unknown[]) => Promise<unknown>,
    ): void => {
      listeners.set(channel, listener);
    },
  },
  app: {
    getVersion: (): string => STUBBED_APP_VERSION,
  },
}));

beforeAll(() => {
  // Startup registers every handler once, and throws if a declared channel
  // has none, so this call also covers the completeness check.
  registerIpcHandlers();
});

const callVersions = async (
  ...args: unknown[]
): Promise<IpcResult<IpcResponse<'app:versions'>>> => {
  const listener = listeners.get('app:versions');
  if (listener === undefined) {
    throw new Error('no handler was registered for "app:versions"');
  }
  const reply = await listener({} as IpcMainInvokeEvent, ...args);
  return reply as IpcResult<IpcResponse<'app:versions'>>;
};

describe('the app:versions handler', () => {
  it('reports the app version Electron knows and the runtime versions of this process', async () => {
    const reply = await callVersions(undefined);

    expect(reply.ok).toBe(true);
    if (!reply.ok) {
      throw new Error(`the call failed: ${reply.error.code}`);
    }
    expect(reply.value.app).toBe(STUBBED_APP_VERSION);
    expect(reply.value.node).toBe(process.versions.node);
    // `process.versions.electron` is absent outside Electron, which is where
    // this test runs, so the assertion is that the field carries a usable
    // string rather than that it carries a version number.
    expect(reply.value.electron.length).toBeGreaterThan(0);
  });

  it('answers a call that carried no request argument at all', async () => {
    const reply = await callVersions();

    expect(reply.ok).toBe(true);
  });

  it.each([
    ['an empty object', {}],
    ['a populated object', { message: 'ping' }],
    ['a string', 'versions'],
    ['null', null],
  ])('rejects a call carrying %s as its payload', async (_case, payload) => {
    const reply = await callVersions(payload);

    expect(reply.ok).toBe(false);
    if (reply.ok) {
      throw new Error('a payload was accepted by a channel that takes none');
    }
    expect(reply.error.code).toBe('invalid-request');
  });
});
