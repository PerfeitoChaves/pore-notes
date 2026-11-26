// Electron main process: runs the built pore. web app (dist/) as a Windows desktop app.
//
// The app is served from a custom `app://pore/` origin instead of file://. That keeps the
// absolute paths Vite emits (/assets/...) working and gives IndexedDB, Web Locks and
// BroadcastChannel a stable, secure origin. Notes live in the app's own profile under
// %APPDATA%, separate from any browser.

const { app, BrowserWindow, net, protocol, shell } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const APP_ORIGIN = 'app://pore';
const DIST_DIR = path.join(__dirname, '..', 'dist');
// For `npm run desktop:dev`: load the Vite dev server instead of the built files.
const DEV_SERVER_URL = process.env.PORE_DEV_SERVER_URL;

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
  },
]);

// One running instance: a second launch focuses the existing window. Inside a window, the
// app's own one-tab guard still applies.
const isPrimaryInstance = app.requestSingleInstanceLock();
if (!isPrimaryInstance) app.quit();

let mainWindow = null;

function isAppUrl(url) {
  return url.startsWith(`${APP_ORIGIN}/`) || (DEV_SERVER_URL && url.startsWith(DEV_SERVER_URL));
}

function openExternally(url) {
  if (/^https?:\/\//i.test(url) || /^mailto:/i.test(url)) void shell.openExternal(url);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 480,
    minHeight: 480,
    title: 'pore.',
    icon: path.join(DIST_DIR, 'icon-512.png'),
    backgroundColor: '#ffffff',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: true,
    },
  });
  mainWindow.setMenuBarVisibility(false);
  mainWindow.once('ready-to-show', () => mainWindow.show());

  // Links in notes open in the system browser, never inside the app window.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    openExternally(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (isAppUrl(url)) return;
    event.preventDefault();
    openExternally(url);
  });

  void mainWindow.loadURL(DEV_SERVER_URL || `${APP_ORIGIN}/`);
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.on('second-instance', () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
});

app.whenReady().then(() => {
  if (!isPrimaryInstance) return;
  protocol.handle('app', (request) => {
    const { pathname } = new URL(request.url);
    const relative = decodeURIComponent(pathname).replace(/^\/+/, '') || 'index.html';
    const filePath = path.normalize(path.join(DIST_DIR, relative));
    // Never serve anything outside dist/.
    if (!filePath.startsWith(DIST_DIR + path.sep)) {
      return new Response('Not found', { status: 404 });
    }
    return net.fetch(pathToFileURL(filePath).toString());
  });

  createWindow();
});

app.on('window-all-closed', () => {
  app.quit();
});
