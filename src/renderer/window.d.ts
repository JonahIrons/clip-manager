import type { ClipManagerApi } from '../shared/clip-manager-api';

/**
 * The renderer's view of the bridge. `clipManager` is the only property the
 * preload adds to `window`, and it is the renderer's entire capability
 * surface: there is no `require`, no `process`, and no `ipcRenderer`.
 */
declare global {
  interface Window {
    readonly clipManager: ClipManagerApi;
  }
}
