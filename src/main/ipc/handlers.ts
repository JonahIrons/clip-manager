import { app, ipcMain } from 'electron';
import { createIpcRegistrar } from './registrar';

/**
 * Stands in for a runtime version Node did not report. Inside Electron it is
 * never used: the main process always knows its own Electron and Node
 * versions. It exists because `process.versions.electron` is absent when this
 * module is loaded by plain Node, which is what a unit test does, and
 * reporting a string the renderer can display beats handing it `undefined`
 * through a field the contract types as a string.
 */
const UNKNOWN_VERSION = 'unknown';

/**
 * Every main-process IPC handler, registered in one place.
 *
 * Called once during startup, before any renderer can issue a call. Later
 * tasks add their handlers here (or in a module this one calls), and the
 * completeness check at the end means a channel added to the registry with no
 * handler behind it fails loudly at startup rather than as a pending promise
 * in the renderer.
 */
export const registerIpcHandlers = (): void => {
  const { registerHandler, unhandledChannels } = createIpcRegistrar(ipcMain);

  // Diagnostic: proves the spine end to end without touching the filesystem,
  // the database, or the user's media.
  registerHandler('app:echo', ({ message }) => ({
    message,
    receivedAtIso: new Date().toISOString(),
  }));

  // The app version comes from Electron rather than from an import of
  // `package.json`, so a packaged build reports the version in its own
  // metadata instead of whatever was bundled at compile time. The runtime
  // versions come from `process.versions`, which is the only place that knows
  // what this process is actually running on.
  registerHandler('app:versions', () => ({
    app: app.getVersion(),
    electron: process.versions.electron ?? UNKNOWN_VERSION,
    node: process.versions.node ?? UNKNOWN_VERSION,
  }));

  const unhandled = unhandledChannels();
  if (unhandled.length > 0) {
    throw new Error(`ipc: no handler registered for ${unhandled.join(', ')}`);
  }
};
