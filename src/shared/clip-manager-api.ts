/**
 * The shape of the one object the renderer is given.
 *
 * `clipManager` is the entire capability surface of the renderer: if a method
 * is not on this object, the renderer cannot do it. There is deliberately no
 * `ipcRenderer`, no `invoke(channel, ...args)`, and no `require`, so a bug in
 * a React component can reach only the operations listed here.
 *
 * The namespaces come from the design's IPC surface. Their methods, the
 * channel registry behind them, and the typed request/response helper are
 * added in sub-task 1.3; the namespaces are declared here so the bridge, the
 * renderer's `window` typing, and the hardening tests all agree on one shape.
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
 * A namespace that has no methods yet. Sub-task 1.3 replaces each alias below
 * with the real method signatures taken from the channel registry.
 */
type Unpopulated = Record<never, never>;

export type LibraryApi = Unpopulated;
export type ScanApi = Unpopulated;
export type ClipsApi = Unpopulated;
export type MediaApi = Unpopulated;
export type OrganizeApi = Unpopulated;
export type AppApi = Unpopulated;

export interface ClipManagerApi {
  readonly library: LibraryApi;
  readonly scan: ScanApi;
  readonly clips: ClipsApi;
  readonly media: MediaApi;
  readonly organize: OrganizeApi;
  readonly app: AppApi;
}
