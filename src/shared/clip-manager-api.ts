import type { IpcChannelMethod, IpcChannelsIn, IpcRequest, IpcResponse } from './ipc-contract';

/**
 * The shape of the one object the renderer is given.
 *
 * `clipManager` is the entire capability surface of the renderer: if a method
 * is not on this object, the renderer cannot do it. There is deliberately no
 * `ipcRenderer`, no `invoke(channel, ...args)`, and no `require`, so a bug in
 * a React component can reach only the operations listed here.
 *
 * The namespaces come from the design's IPC surface, and their methods are
 * derived from the channel registry in `ipc-contract.ts`, so the bridge, the
 * renderer's `window` typing, and the main-process handlers all follow one
 * declaration. A namespace whose channels are not written yet simply has no
 * methods.
 */

/** The single property added to the renderer's `window`. */
export const CLIP_MANAGER_BRIDGE_KEY = 'clipManager';

/**
 * Every namespace the design specifies, in the order it lists them. The
 * bridge exposes exactly these and nothing else.
 */
export const CLIP_MANAGER_NAMESPACES = [
  'library',
  'scan',
  'clips',
  'media',
  'organize',
  'app',
] as const;

export type ClipManagerNamespace = (typeof CLIP_MANAGER_NAMESPACES)[number];

/**
 * Every method of one namespace, derived from the channel registry: one
 * method per channel in that namespace, named after the channel's method
 * part, taking that channel's request payload and resolving with its
 * response payload.
 *
 * Derived rather than hand-written so a namespace cannot declare a method
 * with no channel behind it, or a channel that no method reaches. A namespace
 * with no channels yet derives to an object with no methods.
 */
export type NamespaceApi<N extends ClipManagerNamespace> = {
  readonly [C in IpcChannelsIn<N> as IpcChannelMethod<C>]: (
    request: IpcRequest<C>,
  ) => Promise<IpcResponse<C>>;
};

export type LibraryApi = NamespaceApi<'library'>;
export type ScanApi = NamespaceApi<'scan'>;
export type ClipsApi = NamespaceApi<'clips'>;
export type MediaApi = NamespaceApi<'media'>;
export type OrganizeApi = NamespaceApi<'organize'>;
export type AppApi = NamespaceApi<'app'>;

export interface ClipManagerApi {
  readonly library: LibraryApi;
  readonly scan: ScanApi;
  readonly clips: ClipsApi;
  readonly media: MediaApi;
  readonly organize: OrganizeApi;
  readonly app: AppApi;
}
