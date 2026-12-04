import type { IpcMainInvokeEvent } from 'electron';
import { describe, expect, it, vi } from 'vitest';
import type { IpcResult } from '../../shared/ipc-contract';
import { createIpcRegistrar, type IpcHandlerHost } from './registrar';

/**
 * A stand-in for `ipcMain` that keeps the registered listener so a test can
 * call it the way a renderer would. The validators, the envelope, and the
 * duplicate check are the real ones.
 */
const createHost = (): {
  host: IpcHandlerHost;
  call: (channel: string, ...args: unknown[]) => Promise<unknown>;
  channels: () => string[];
} => {
  const listeners = new Map<
    string,
    (event: IpcMainInvokeEvent, ...args: unknown[]) => Promise<unknown>
  >();

  return {
    host: {
      handle: (channel, listener): void => {
        listeners.set(channel, listener);
      },
    },
    call: async (channel, ...args) => {
      const listener = listeners.get(channel);
      if (listener === undefined) {
        throw new Error(`nothing registered for "${channel}"`);
      }
      // The event is never read by the registrar itself.
      return listener({} as IpcMainInvokeEvent, ...args);
    },
    channels: () => [...listeners.keys()],
  };
};

const asResult = (reply: unknown): IpcResult<{ message: string }> =>
  reply as IpcResult<{ message: string }>;

describe('the main-process IPC registrar', () => {
  it('validates the payload, then hands it to the handler and wraps the response', async () => {
    const { host, call } = createHost();
    const { registerHandler } = createIpcRegistrar(host);
    const seen: unknown[] = [];

    registerHandler('app:echo', (request) => {
      seen.push(request);
      return { message: request.message, receivedAtIso: '2025-01-01T00:00:00.000Z' };
    });

    const reply = asResult(await call('app:echo', { message: 'ping' }));

    expect(seen).toEqual([{ message: 'ping' }]);
    expect(reply).toEqual({
      ok: true,
      value: { message: 'ping', receivedAtIso: '2025-01-01T00:00:00.000Z' },
    });
  });

  it.each([
    ['no payload at all', undefined],
    ['a payload that is not an object', 'ping'],
    ['a null payload', null],
    ['an array', [{ message: 'ping' }]],
    ['a missing field', {}],
    ['a field of the wrong type', { message: 42 }],
    ['an empty message', { message: '' }],
    ['a message over the length bound', { message: 'x'.repeat(1025) }],
    ['an undeclared property', { message: 'ping', extra: true }],
  ])('rejects %s at the boundary without reaching the handler', async (_case, payload) => {
    const { host, call } = createHost();
    const { registerHandler } = createIpcRegistrar(host);
    const handler = vi.fn(() => ({ message: 'unreachable', receivedAtIso: '' }));

    registerHandler('app:echo', handler);
    const reply = asResult(await call('app:echo', payload));

    expect(handler).not.toHaveBeenCalled();
    expect(reply.ok).toBe(false);
    if (reply.ok) {
      throw new Error('the malformed payload was accepted');
    }
    expect(reply.error.code).toBe('invalid-request');
  });

  it('rejects a call carrying more arguments than the one request', async () => {
    const { host, call } = createHost();
    const { registerHandler } = createIpcRegistrar(host);
    const handler = vi.fn(() => ({ message: 'unreachable', receivedAtIso: '' }));

    registerHandler('app:echo', handler);
    const reply = asResult(await call('app:echo', { message: 'ping' }, { message: 'smuggled' }));

    expect(handler).not.toHaveBeenCalled();
    expect(reply.ok).toBe(false);
  });

  it('reports a thrown handler as a typed failure, leaking neither message nor stack', async () => {
    const { host, call } = createHost();
    const { registerHandler } = createIpcRegistrar(host);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    registerHandler('app:echo', () => {
      throw new Error('C:\\Users\\someone\\secret-path exploded');
    });

    const reply = asResult(await call('app:echo', { message: 'ping' }));

    expect(reply.ok).toBe(false);
    if (reply.ok) {
      throw new Error('a thrown handler produced a successful result');
    }
    expect(reply.error.code).toBe('handler-failed');
    expect(reply.error.message).not.toContain('secret-path');
    // The cause is kept, in the main process log only.
    expect(logged).toHaveBeenCalledOnce();
    logged.mockRestore();
  });

  it('refuses a second handler for the same channel', () => {
    const { host } = createHost();
    const { registerHandler } = createIpcRegistrar(host);
    const response = { message: 'ok', receivedAtIso: '' };

    registerHandler('app:echo', () => response);

    expect(() => registerHandler('app:echo', () => response)).toThrow(/already registered/);
  });

  it('reports a declared channel that no handler has claimed', () => {
    const { host } = createHost();
    const { registerHandler, unhandledChannels } = createIpcRegistrar(host);

    expect(unhandledChannels()).toContain('app:echo');

    registerHandler('app:echo', () => ({ message: 'ok', receivedAtIso: '' }));

    // Asserted per channel rather than as an empty list, so a channel added
    // to the registry by a later task does not fail this test.
    expect(unhandledChannels()).not.toContain('app:echo');
  });
});
