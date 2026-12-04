import {
  IpcCallError,
  isIpcFailureCode,
  type IpcChannel,
  type IpcFailure,
  type IpcRequest,
  type IpcResponse,
} from '../shared/ipc-contract';

/**
 * The preload half of the typed IPC helper.
 *
 * `invoke` is generic over the channel registry: the channel name decides the
 * request type it demands and the response type it resolves with, and a name
 * the registry does not declare is a compile error.
 *
 * It is deliberately not exposed through the context bridge. Every bridge
 * method closes over its own channel name, so the renderer chooses a method,
 * never a channel, and there is no call shape that reaches an arbitrary one.
 */

/** The slice of `ipcRenderer` the helper uses. */
export interface IpcInvokeHost {
  invoke(channel: string, request: unknown): Promise<unknown>;
}

/** Calls one declared channel and resolves with its response payload. */
export type Invoke = <C extends IpcChannel>(
  channel: C,
  request: IpcRequest<C>,
) => Promise<IpcResponse<C>>;

/** Recognizes the envelope the main process replies with. */
const readFailure = (reply: unknown): IpcFailure | null => {
  if (typeof reply !== 'object' || reply === null || !('ok' in reply)) {
    return null;
  }
  const envelope = reply as { ok: unknown; value?: unknown; error?: unknown };
  if (envelope.ok === true) {
    return null;
  }
  const error = envelope.error;
  if (typeof error !== 'object' || error === null) {
    return { code: 'malformed-response', message: 'the reply carried no failure' };
  }
  const { code, message } = error as { code?: unknown; message?: unknown };
  if (!isIpcFailureCode(code)) {
    return { code: 'malformed-response', message: 'the reply carried an unknown failure code' };
  }
  return { code, message: typeof message === 'string' ? message : '' };
};

export const createInvoke = (host: IpcInvokeHost): Invoke => {
  return async <C extends IpcChannel>(
    channel: C,
    request: IpcRequest<C>,
  ): Promise<IpcResponse<C>> => {
    const reply: unknown = await host.invoke(channel, request);

    const failed = readFailure(reply);
    if (failed !== null) {
      throw new IpcCallError(failed.code, failed.message);
    }

    // A successful envelope is the only remaining shape; anything else means
    // the reply did not come from a handler this registrar wrapped.
    if (typeof reply !== 'object' || reply === null || !('value' in reply)) {
      throw new IpcCallError('malformed-response', `${channel}: the reply was not a result`);
    }

    return (reply as { value: IpcResponse<C> }).value;
  };
};
