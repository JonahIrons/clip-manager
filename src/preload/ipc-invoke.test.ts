import { describe, expect, it } from 'vitest';
import { ipcFailureCodeOf, type IpcResult } from '../shared/ipc-contract';
import { createInvoke } from './ipc-invoke';

/** An `ipcRenderer` stand-in that replies with whatever a test hands it. */
const invokerReplying = (reply: unknown): ReturnType<typeof createInvoke> =>
  createInvoke({ invoke: () => Promise.resolve(reply) });

describe('the preload-side invoke', () => {
  it('resolves with the response payload inside a successful result', async () => {
    const response = { message: 'ping', receivedAtIso: '2025-01-01T00:00:00.000Z' };
    const invoke = invokerReplying({ ok: true, value: response } satisfies IpcResult<
      typeof response
    >);

    await expect(invoke('app:echo', { message: 'ping' })).resolves.toEqual(response);
  });

  it('throws the failure the main process reported rather than resolving', async () => {
    const invoke = invokerReplying({
      ok: false,
      error: {
        code: 'invalid-request',
        message: 'app:echo: property "message": expected a string',
      },
    });

    const caught = await invoke('app:echo', { message: 'ping' }).catch((error: unknown) => error);

    expect(ipcFailureCodeOf(caught)).toBe('invalid-request');
  });

  it('treats a reply that is not a result as a malformed response', async () => {
    const invoke = invokerReplying({ message: 'ping' });

    const caught = await invoke('app:echo', { message: 'ping' }).catch((error: unknown) => error);

    expect(ipcFailureCodeOf(caught)).toBe('malformed-response');
  });

  it('still recovers the failure code when the context bridge drops the property', async () => {
    const invoke = invokerReplying({
      ok: false,
      error: { code: 'handler-failed', message: 'app:echo: the handler failed' },
    });

    const caught = await invoke('app:echo', { message: 'ping' }).catch((error: unknown) => error);

    // What the renderer receives is a clone, which may carry only the name,
    // the message, and the stack.
    const cloned = { name: (caught as Error).name, message: (caught as Error).message };

    expect(ipcFailureCodeOf(cloned)).toBe('handler-failed');
  });
});
