import { contextBridge, ipcRenderer } from 'electron';
import { CLIP_MANAGER_BRIDGE_KEY, type ClipManagerApi } from '../shared/clip-manager-api';
import { createInvoke } from './ipc-invoke';

/**
 * Preload script. It runs before the renderer loads and is the only place
 * allowed to bridge main-process capability into the renderer.
 *
 * Exactly one object crosses the bridge. `ipcRenderer` is never exposed and
 * there is no generic `invoke(channel, ...args)`: every method below closes
 * over its own channel name, so the renderer picks a method and the channel
 * is decided here. A namespace with no channels in the registry yet has no
 * methods.
 */
const invoke = createInvoke(ipcRenderer);

const clipManager: ClipManagerApi = {
  library: {},
  scan: {},
  clips: {},
  media: {},
  organize: {},
  app: {
    echo: (request) => invoke('app:echo', request),
    // `app:versions` declares a `void` request, so the renderer calls
    // `app.versions()` with no argument and the `undefined` below is what
    // crosses to the main process for its no-payload validator to accept.
    versions: () => invoke('app:versions', undefined),
  },
};

contextBridge.exposeInMainWorld(CLIP_MANAGER_BRIDGE_KEY, clipManager);
