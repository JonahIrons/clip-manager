import type { IpcMainInvokeEvent } from 'electron';
import {
  IPC_CHANNELS,
  isIpcChannel,
  type IpcChannel,
  type IpcFailure,
  type IpcRequest,
  type IpcResponse,
  type IpcResult,
} from '../../shared/ipc-contract';
import { REQUEST_VALIDATORS } from './request-validators';

/**
 * The main-process half of the typed IPC helper.
 *
 * `registerHandler` is generic over the channel registry, so the channel name
 * decides the request type the handler receives and the response type it must
 * return. A name the registry does not declare is a compile error.
 *
 * Around every handler it puts the two things a boundary owes the rest of the
 * main process: the inbound payload is validated before the handler body runs,
 * and nothing the handler throws escapes as a bare rejection.
 */

/** A handler for one channel. */
export type IpcHandler<C extends IpcChannel> = (
  request: IpcRequest<C>,
  event: IpcMainInvokeEvent,
) => Promise<IpcResponse<C>> | IpcResponse<C>;

/**
 * The slice of `ipcMain` the registrar uses. Narrowing it to this interface
 * keeps the registrar independent of a live Electron process, so its
 * behaviour is exercised against the real validators rather than a mock of
 * itself.
 */
export interface IpcHandlerHost {
  handle(
    channel: string,
    listener: (event: IpcMainInvokeEvent, ...args: unknown[]) => Promise<unknown>,
  ): void;
}

export interface IpcRegistrar {
  /** Registers the one handler for `channel`. */
  registerHandler<C extends IpcChannel>(channel: C, handler: IpcHandler<C>): void;
  /** Channels declared by the registry that no handler has claimed yet. */
  unhandledChannels(): readonly IpcChannel[];
}

const failure = (code: IpcFailure['code'], message: string): IpcResult<never> => ({
  ok: false,
  error: { code, message },
});

export const createIpcRegistrar = (host: IpcHandlerHost): IpcRegistrar => {
  const claimed = new Set<IpcChannel>();

  const registerHandler = <C extends IpcChannel>(channel: C, handler: IpcHandler<C>): void => {
    // The type already rules this out; the runtime check catches a caller
    // reaching this from untyped code.
    if (!isIpcChannel(channel)) {
      throw new Error(`ipc: "${String(channel)}" is not a declared channel`);
    }
    // A second handler for a channel would silently replace the first in
    // `ipcMain`, leaving whichever module happened to load last in charge.
    if (claimed.has(channel)) {
      throw new Error(`ipc: a handler for "${channel}" is already registered`);
    }
    claimed.add(channel);

    const validateRequest = REQUEST_VALIDATORS[channel];

    host.handle(channel, async (event, ...args): Promise<IpcResult<IpcResponse<C>>> => {
      // One request argument per call, decided here rather than by the
      // caller, so a handler can never be reached with a different arity.
      if (args.length > 1) {
        return failure('invalid-request', `${channel}: expected one request argument`);
      }

      const validated = validateRequest(args[0]);
      if (!validated.ok) {
        return failure('invalid-request', `${channel}: ${validated.reason}`);
      }

      try {
        return { ok: true, value: await handler(validated.value, event) };
      } catch (cause) {
        // The cause stays in the main process log. The renderer is told
        // which call failed and nothing else: a message or a stack from
        // here would describe main-process internals.
        console.error(`[ipc] handler for "${channel}" failed`, cause);
        return failure('handler-failed', `${channel}: the handler failed`);
      }
    });
  };

  return {
    registerHandler,
    unhandledChannels: () => IPC_CHANNELS.filter((channel) => !claimed.has(channel)),
  };
};
