import path from 'node:path';
import { app, BrowserWindow, session } from 'electron';
import started from 'electron-squirrel-startup';
import type { AppOrigin } from './content-policy';
import { registerIpcHandlers } from './ipc/handlers';
import { hardenSession, hardenWebContents } from './security';
import { hardenedWebPreferences } from './window-options';

// Handle creating/removing shortcuts on Windows when installing/uninstalling.
if (started) {
  app.quit();
}

// Declared as `string` by the Forge Vite environment, but absent in a
// packaged build, which is what distinguishes the two load paths.
const devServerUrl: string | undefined = MAIN_WINDOW_VITE_DEV_SERVER_URL;
const isDevelopment = devServerUrl !== undefined;

const bundledIndexPath = path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`);

/**
 * The app's own content: the local dev server in development, the bundled
 * index file in production. No remote content in either.
 */
const appOrigin: AppOrigin =
  devServerUrl === undefined
    ? { kind: 'bundled-file', indexPath: bundledIndexPath }
    : { kind: 'dev-server', url: devServerUrl };

// Registered before any window exists, so every web contents this process
// creates is hardened, including ones added by later tasks.
app.on('web-contents-created', (_event, contents) => {
  hardenWebContents(contents, appOrigin);
});

// Before `whenReady`, so no renderer can ever issue a call that arrives
// before its handler exists.
registerIpcHandlers();

const createWindow = (): void => {
  const mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    // One set of preferences for both load paths below, so the development
    // renderer and the production renderer cannot be hardened differently.
    webPreferences: hardenedWebPreferences(path.join(__dirname, 'preload.cjs')),
  });

  if (devServerUrl === undefined) {
    void mainWindow.loadFile(bundledIndexPath);
  } else {
    void mainWindow.loadURL(devServerUrl);
  }

  if (isDevelopment) {
    mainWindow.webContents.openDevTools();
  }
};

void app.whenReady().then(() => {
  hardenSession(session.defaultSession, appOrigin);
  createWindow();

  // macOS keeps the process alive with no windows; recreate one when the dock
  // icon is clicked.
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
