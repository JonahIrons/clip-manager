import type { ClipManagerNamespace } from './clip-manager-api';

/**
 * The one channel registry. Main, preload, and renderer all import this
 * declaration, so there is exactly one place a channel's name, its request
 * payload type, and its response payload type are written down.
 *
 * Adding a method to the bridge is adding an entry here. Nothing else in the
 * IPC machinery is per-channel: `registerHandler` in the main process and
 * `invoke` in the preload are both generic over this interface, so a channel
 * that is not declared here cannot be registered and cannot be called — that
 * is a type error, not a runtime failure.
 *
 * Channel names follow `namespace:method`, with the namespace drawn from
 * `CLIP_MANAGER_NAMESPACES`; the method name becomes the method on that
 * namespace of the renderer's `clipManager` object.
 */
export interface IpcContract {
  /**
   * Diagnostic request/response channel. It gives the registry a real entry
   * to type-check, validate, and test against while the namespaces are still
   * being filled in, and it is the smallest possible exercise of the whole
   * spine: renderer to preload to main and back.
   */
  'app:echo': {
    request: { message: string };
    response: { message: string; receivedAtIso: string };
  };

  /**
   * The versions of the app and of the runtimes it is built on, as three
   * separate fields. The renderer composes the display text, so no formatting
   * decision is made in the main process.
   *
   * The request is `void`: there is nothing to ask for beyond the call
   * itself. A `void` request makes the bridge method callable as
   * `app.versions()` with no argument, and the main process still validates
   * the payload — against a validator that accepts only `undefined`, so a
   * renderer that sends anything is rejected at the boundary.
   */
  'app:versions': {
    request: void;
    response: { app: string; electron: string; node: string };
  };
}

/** A declared channel name. Any other string is not a channel. */
export type IpcChannel = keyof IpcContract & string;

/** The request payload a channel accepts. */
export type IpcRequest<C extends IpcChannel> = IpcContract[C]['request'];

/** The response payload a channel resolves with. */
export type IpcResponse<C extends IpcChannel> = IpcContract[C]['response'];

/** The method part of a channel name, which is also the bridge method name. */
export type IpcChannelMethod<C extends IpcChannel> = C extends `${string}:${infer M}` ? M : never;

/** Every channel belonging to one namespace. */
export type IpcChannelsIn<N extends ClipManagerNamespace> = Extract<IpcChannel, `${N}:${string}`>;

/**
 * Fails to compile if a channel above is named anything other than
 * `<known namespace>:<method>`, so the registry cannot drift from the
 * namespaces the bridge exposes.
 */
type AssertChannelNaming<C extends `${ClipManagerNamespace}:${string}`> = C;
export type _IpcChannelNamesAreNamespaced = AssertChannelNaming<IpcChannel>;

/**
 * The runtime list of channels. `satisfies` makes it a compile error to add a
 * channel to the contract without listing it here, or to list one that the
 * contract does not declare.
 */
const CHANNEL_PRESENCE = {
  'app:echo': true,
  'app:versions': true,
} satisfies Record<IpcChannel, true>;

export const IPC_CHANNELS: readonly IpcChannel[] = Object.keys(CHANNEL_PRESENCE) as IpcChannel[];

/** True when `value` is a declared channel name. */
export const isIpcChannel = (value: unknown): value is IpcChannel =>
  typeof value === 'string' && (IPC_CHANNELS as readonly string[]).includes(value);

/**
 * Why a call failed, as a value the caller can branch on.
 *
 * - `invalid-request`: boundary validation in the main process rejected the
 *   payload. The handler never ran.
 * - `handler-failed`: the handler itself threw. The main process logs the
 *   cause; the renderer is told only that the call failed.
 * - `malformed-response`: the reply did not match the result envelope, which
 *   means an unregistered or foreign channel answered.
 */
export type IpcFailureCode = 'invalid-request' | 'handler-failed' | 'malformed-response';

export interface IpcFailure {
  readonly code: IpcFailureCode;
  readonly message: string;
}

/**
 * What a main-process handler always resolves with.
 *
 * Handlers resolve with a failure rather than rejecting, because a rejection
 * crossing `ipcMain.handle` arrives in the renderer as a reworded error with
 * the main process's stack appended to it: an untyped failure that also leaks
 * internals. The envelope keeps the failure typed and the stack in main.
 */
export type IpcResult<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: IpcFailure };

/** Marks an `IpcCallError` so the renderer can recognize one after cloning. */
export const IPC_CALL_ERROR_NAME = 'IpcCallError';

/** The error the preload throws when a call fails. */
export class IpcCallError extends Error {
  public readonly code: IpcFailureCode;

  public constructor(code: IpcFailureCode, message: string) {
    // The code is in the message as well as on the error, because the context
    // bridge clones an error across contexts and is not guaranteed to carry a
    // custom property with it.
    super(`[${code}] ${message}`);
    this.name = IPC_CALL_ERROR_NAME;
    this.code = code;
  }
}

export const IPC_FAILURE_CODES: readonly IpcFailureCode[] = [
  'invalid-request',
  'handler-failed',
  'malformed-response',
];

/** True when `value` is one of the declared failure codes. */
export const isIpcFailureCode = (value: unknown): value is IpcFailureCode =>
  typeof value === 'string' && (IPC_FAILURE_CODES as readonly string[]).includes(value);

/**
 * The failure code of a caught value, or null if it did not come from a
 * failed IPC call. Reads the `code` property when it survived the crossing
 * into the renderer and falls back to the prefix in the message when it did
 * not.
 */
export const ipcFailureCodeOf = (value: unknown): IpcFailureCode | null => {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  const candidate = (value as { code?: unknown }).code;
  if (isIpcFailureCode(candidate)) {
    return candidate;
  }

  const message = (value as { message?: unknown }).message;
  if (typeof message !== 'string') {
    return null;
  }
  return IPC_FAILURE_CODES.find((code) => message.startsWith(`[${code}] `)) ?? null;
};
