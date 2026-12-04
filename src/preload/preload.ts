import { contextBridge } from 'electron';
import { CLIP_MANAGER_BRIDGE_KEY, type ClipManagerApi } from '../shared/clip-manager-api';

/**
 * Preload script. It runs before the renderer loads and is the only place
 * allowed to bridge main-process capability into the renderer.
 *
 * Exactly one object crosses the bridge. `ipcRenderer` is never exposed and
 * there is no generic `invoke(channel, ...args)`, so the renderer can call
 * only the operations the namespaces below actually declare — the channel a
 * call uses is decided here, never by the renderer.
 *
 * The namespaces are empty until sub-task 1.3 adds the channel registry and
 * the typed request/response helper that populate them.
 */
const clipManager: ClipManagerApi = {
  library: {},
  scan: {},
  clips: {},
  media: {},
  organize: {},
  app: {},
};

contextBridge.exposeInMainWorld(CLIP_MANAGER_BRIDGE_KEY, clipManager);
