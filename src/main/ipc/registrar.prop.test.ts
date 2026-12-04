import type { IpcMainInvokeEvent } from 'electron';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { IpcResult } from '../../shared/ipc-contract';
import { createIpcRegistrar, type IpcHandlerHost } from './registrar';

/**
 * Boundary validation is a safety property, so it is checked over generated
 * payloads rather than only the handful of malformed shapes a table lists.
 * The validators and the envelope are the real ones; only `ipcMain` is
 * substituted, so a generated payload travels the same path a renderer's
 * would.
 */

const ECHO_MESSAGE_MAX_LENGTH = 1024;

interface Harness {
  call: (payload: unknown) => Promise<IpcResult<{ message: string; receivedAtIso: string }>>;
  handled: () => readonly unknown[];
}

const harness = (): Harness => {
  const handled: unknown[] = [];
  let listener: ((event: IpcMainInvokeEvent, ...args: unknown[]) => Promise<unknown>) | undefined;

  const host: IpcHandlerHost = {
    handle: (_channel, registered): void => {
      listener = registered;
    },
  };

  createIpcRegistrar(host).registerHandler('app:echo', (request) => {
    handled.push(request);
    return { message: request.message, receivedAtIso: '2025-01-01T00:00:00.000Z' };
  });

  return {
    call: async (payload) => {
      if (listener === undefined) {
        throw new Error('the registrar registered no listener');
      }
      const reply = await listener({} as IpcMainInvokeEvent, payload);
      return reply as IpcResult<{ message: string; receivedAtIso: string }>;
    },
    handled: () => handled,
  };
};

/** Exactly the shape `app:echo` declares, and nothing wider. */
const isConformingEchoPayload = (value: unknown): boolean => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const keys = Object.keys(value);
  if (keys.length !== 1 || keys[0] !== 'message') {
    return false;
  }
  const { message } = value as { message: unknown };
  return (
    typeof message === 'string' && message.length >= 1 && message.length <= ECHO_MESSAGE_MAX_LENGTH
  );
};

describe('IPC boundary validation', () => {
  it('passes every conforming payload through unchanged', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.string({ minLength: 1, maxLength: ECHO_MESSAGE_MAX_LENGTH }),
        async (message) => {
          const { call, handled } = harness();

          const reply = await call({ message });

          expect(handled()).toEqual([{ message }]);
          expect(reply.ok).toBe(true);
          if (!reply.ok) {
            throw new Error(`a conforming payload was rejected: ${reply.error.code}`);
          }
          expect(reply.value.message).toBe(message);
        },
      ),
    );
  });

  it('rejects every non-conforming payload before the handler runs', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.anything().filter((value) => !isConformingEchoPayload(value)),
        async (payload) => {
          const { call, handled } = harness();

          const reply = await call(payload);

          expect(handled()).toEqual([]);
          expect(reply.ok).toBe(false);
          if (reply.ok) {
            throw new Error('a non-conforming payload reached the handler');
          }
          expect(reply.error.code).toBe('invalid-request');
        },
      ),
    );
  });
});
