import { ipcMain } from 'electron';
import { createIpcRegistrar } from './registrar';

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

  const unhandled = unhandledChannels();
  if (unhandled.length > 0) {
    throw new Error(`ipc: no handler registered for ${unhandled.join(', ')}`);
  }
};
