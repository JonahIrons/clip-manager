import type { WebPreferences } from 'electron';

/**
 * The web preferences every app window is created with.
 *
 * One function, used by the development load path and the production load
 * path alike, so the two cannot drift and leave a weaker renderer in one of
 * them. Each flag below is load-bearing:
 *
 * - `contextIsolation` runs the preload in its own context, so the renderer
 *   cannot reach preload internals or patch the bridge.
 * - `sandbox` puts the renderer in the OS sandbox with no Node runtime.
 * - `nodeIntegration` (and the worker and sub-frame variants) keep `require`
 *   and the Node globals out of every frame and worker.
 * - `webSecurity` keeps the same-origin policy on; `allowRunningInsecureContent`
 *   off means no mixed content.
 * - `webviewTag` off removes the `<webview>` element, which would otherwise be
 *   a second, unhardened renderer.
 * - `experimentalFeatures` off keeps unshipped web platform surface closed.
 */
export const hardenedWebPreferences = (preloadPath: string): WebPreferences => ({
  preload: preloadPath,
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
  nodeIntegrationInWorker: false,
  nodeIntegrationInSubFrames: false,
  webSecurity: true,
  allowRunningInsecureContent: false,
  webviewTag: false,
  experimentalFeatures: false,
  spellcheck: false,
});
