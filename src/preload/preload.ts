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
  },
};

contextBridge.exposeInMainWorld(CLIP_MANAGER_BRIDGE_KEY, clipManager);
