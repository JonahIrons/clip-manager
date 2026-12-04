import type { Session, WebContents } from 'electron';
import { isInternalNavigation, isLocalResource, type AppOrigin } from './content-policy';

/**
 * Runtime hardening of the Electron shell: what a renderer may navigate to,
 * what it may open, what it may load, and what it may ask permission for.
 *
 * The window options in `window-options.ts` close off Node and the
 * filesystem; the handlers here close off everything a renderer can still
 * try to reach over the network or the window manager.
 */

/** Refusals are loud, so a blocked action is diagnosable rather than silent. */
const refuse = (what: string, target: string): void => {
  console.warn(`[security] blocked ${what}: ${target}`);
};

/**
 * Permissions the renderer may be granted. The app needs none today: playing
 * a local file requires no permission, and the app has no camera, microphone,
 * geolocation, or notification feature. A later task that needs one (for
 * example fullscreen playback) adds it here deliberately.
 */
const ALLOWED_PERMISSIONS: readonly string[] = [];

const isAllowedPermission = (permission: string): boolean =>
  ALLOWED_PERMISSIONS.includes(permission);

/**
 * Applies the navigation and window-creation policy to a set of web contents.
 * Registered for every web contents the process creates, so a window added
 * later cannot be created unhardened by omission.
 */
export const hardenWebContents = (contents: WebContents, origin: AppOrigin): void => {
  // No new windows and no popups. Nothing in this app opens a second window,
  // and an external link would be remote content by definition.
  contents.setWindowOpenHandler(({ url }) => {
    refuse('window open', url);
    return { action: 'deny' };
  });

  contents.on('will-navigate', (event, url) => {
    if (isInternalNavigation(url, origin)) {
      return;
    }
    event.preventDefault();
    refuse('navigation', url);
  });

  // Sub-frames and redirects are navigations too, and neither is covered by
  // `will-navigate` alone.
  contents.on('will-frame-navigate', (details) => {
    if (isInternalNavigation(details.url, origin)) {
      return;
    }
    details.preventDefault();
    refuse('frame navigation', details.url);
  });

  contents.on('will-redirect', (details) => {
    if (isInternalNavigation(details.url, origin)) {
      return;
    }
    details.preventDefault();
    refuse('redirect', details.url);
  });

  // `webviewTag: false` already removes the element; this refuses the attach
  // outright if a future window is ever created with the tag enabled.
  contents.on('will-attach-webview', (event) => {
    event.preventDefault();
    refuse('webview attach', contents.getURL());
  });
};

/**
 * Applies the permission and content-loading policy to a session.
 *
 * Cancelling non-local requests is what enforces "loads no remote content" at
 * runtime: with it in place a renderer cannot fetch a remote script, load a
 * remote image, or call out to a remote host, whatever the page markup says.
 */
export const hardenSession = (session: Session, origin: AppOrigin): void => {
  session.setPermissionRequestHandler((_contents, permission, callback) => {
    const allowed = isAllowedPermission(permission);
    if (!allowed) {
      refuse('permission request', permission);
    }
    callback(allowed);
  });

  session.setPermissionCheckHandler((_contents, permission) => isAllowedPermission(permission));

  // No USB, HID, or serial device is ever handed to the renderer.
  session.setDevicePermissionHandler(() => false);

  session.webRequest.onBeforeRequest((details, callback) => {
    if (isLocalResource(details.url, origin)) {
      callback({});
      return;
    }
    refuse('remote request', details.url);
    callback({ cancel: true });
  });
};
