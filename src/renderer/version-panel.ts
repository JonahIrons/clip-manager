import { ipcFailureCodeOf, type IpcFailureCode, type IpcResponse } from '../shared/ipc-contract';

/**
 * The parts of the version panel that are not React: the three states the
 * call can be in, and the wording for a failed one.
 *
 * Kept out of the component so the failure wording can be tested as a plain
 * function, without a DOM.
 */

/** The three versions the main process reports. */
export type AppVersions = IpcResponse<'app:versions'>;

/**
 * Every state the panel can be in. A discriminated union rather than
 * separate `isLoading` and `error` flags, so "loaded with no versions" and
 * "failed while also holding versions" are not states the panel can reach.
 */
export type VersionsState =
  | { readonly status: 'loading' }
  | { readonly status: 'loaded'; readonly versions: AppVersions }
  | { readonly status: 'failed'; readonly reason: string };

/**
 * What each typed failure means for this particular call, in the user's
 * terms. Exhaustive over the failure codes, so a code added to the contract
 * is a compile error here rather than a panel that says nothing useful.
 */
const REASON_BY_CODE: Record<IpcFailureCode, string> = {
  'invalid-request': 'the main process rejected the request',
  'handler-failed': 'the main process could not read its versions',
  'malformed-response': 'the reply did not come from the versions handler',
};

/**
 * Why the call failed, as a sentence to show in the panel.
 *
 * The code is read with `ipcFailureCodeOf` rather than by inspecting the
 * thrown value here, because that is the one function that knows how a
 * failure code survives the crossing into the renderer. A value carrying no
 * code did not come from a failed call — the likeliest cause is the bridge
 * itself being absent — so it is reported as such rather than as a stack.
 */
export const describeVersionsFailure = (cause: unknown): string => {
  const code = ipcFailureCodeOf(cause);
  if (code === null) {
    return 'the bridge to the main process is unavailable';
  }
  return `${REASON_BY_CODE[code]} (${code})`;
};
