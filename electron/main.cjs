const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const { spawn } = require('child_process');
const path = require('path');
const http = require('http');
const fs = require('fs');

const SERVER_PORT = Number(process.env.PORT || 3000);
const SERVER_URL = `http://localhost:${SERVER_PORT}`;
const SERVER_START_TIMEOUT_MS = 30000;

let mainWindow = null;
let serverProcess = null;
let ownsServerProcess = false;
let isQuitting = false;
let packagedServerLoaded = false;

function logStartupError(error) {
  try {
    const logPath = path.join(app.getPath('userData'), 'startup-error.log');
    const message = error && error.stack ? error.stack : String(error);
    fs.writeFileSync(logPath, `${new Date().toISOString()}\n${message}\n`, 'utf8');
  } catch {
    // Ignore logging failures; the dialog below is still the primary user signal.
  }
}

function isServerReady() {
  return new Promise((resolve) => {
    const request = http.get(SERVER_URL, (response) => {
      response.resume();
      resolve(response.statusCode >= 200 && response.statusCode < 500);
    });

    request.on('error', () => resolve(false));
    request.setTimeout(2000, () => {
      request.destroy();
      resolve(false);
    });
  });
}

async function waitForServer() {
  const startedAt = Date.now();

  while (Date.now() - startedAt < SERVER_START_TIMEOUT_MS) {
    if (await isServerReady()) {
      return;
    }

    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  throw new Error(`Local server did not start within ${SERVER_START_TIMEOUT_MS / 1000} seconds.`);
}

function startLocalServer() {
  if (serverProcess) {
    return;
  }

  const isPackaged = app.isPackaged;
  const appPath = app.getAppPath();
  const env = {
    ...process.env,
    PORT: String(SERVER_PORT),
    NODE_ENV: isPackaged ? 'production' : (process.env.NODE_ENV || 'development'),
    APP_ENV_DIR: isPackaged
      ? (process.env.PORTABLE_EXECUTABLE_DIR || path.dirname(process.execPath))
      : appPath,
    APP_DIST_DIR: isPackaged ? path.join(appPath, 'dist') : path.join(appPath, 'dist'),
    APP_DATA_DIR: app.getPath('userData'),
    WEALTHSIMPLE_SESSION_FILE: path.join(app.getPath('userData'), 'wealthsimple-session.json'),
    ELECTRON_RUN: 'true',
  };

  if (isPackaged) {
    if (packagedServerLoaded) {
      return;
    }

    Object.assign(process.env, env);
    const packagedServerPath = path.join(appPath, 'build', 'server.cjs');
    require(packagedServerPath);
    packagedServerLoaded = true;
    return;
  } else {
    const tsxCliPath = path.join(appPath, 'node_modules', 'tsx', 'dist', 'cli.mjs');
    const serverEntryPath = path.join(appPath, 'server.ts');

    serverProcess = spawn('node', [tsxCliPath, serverEntryPath], {
      cwd: appPath,
      env,
      stdio: 'inherit',
      windowsHide: true,
    });
  }
  ownsServerProcess = true;

  serverProcess.on('exit', (code) => {
    if (code !== 0 && !isQuitting) {
      dialog.showErrorBox(
        'Dividend Dashboard',
        `The local server stopped unexpectedly with exit code ${code ?? 'unknown'}.`
      );
    }
    serverProcess = null;
    ownsServerProcess = false;
  });
}

function stopLocalServer() {
  if (app.isPackaged) {
    return;
  }

  if (!serverProcess || !ownsServerProcess) {
    return;
  }

  serverProcess.kill();
  serverProcess = null;
  ownsServerProcess = false;
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 980,
    minWidth: 1180,
    minHeight: 760,
    backgroundColor: '#f1f5f9',
    title: 'Dividend Dashboard',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      nativeWindowOpen: true,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });

  mainWindow.webContents.setWindowOpenHandler(() => {
    return {
      action: 'allow',
      overrideBrowserWindowOptions: {
        width: 520,
        height: 720,
        autoHideMenuBar: true,
        webPreferences: {
          contextIsolation: true,
          nodeIntegration: false,
          nativeWindowOpen: true,
        },
      },
    };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.loadURL(SERVER_URL);
}

async function bootstrap() {
  try {
    const alreadyRunning = await isServerReady();
    if (!alreadyRunning) {
      startLocalServer();
      await waitForServer();
    }

    createMainWindow();
  } catch (error) {
    logStartupError(error);
    stopLocalServer();
    dialog.showErrorBox(
      'Dividend Dashboard',
      error instanceof Error ? error.message : 'Failed to start the local application server.'
    );
    app.quit();
  }
}

app.on('ready', bootstrap);

ipcMain.handle('dialog:select-folder', async () => {
  const result = await dialog.showOpenDialog(mainWindow || undefined, {
    title: 'Select statement folder',
    properties: ['openDirectory'],
  });
  if (result.canceled) return null;
  return result.filePaths[0] || null;
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createMainWindow();
  }
});

app.on('before-quit', () => {
  isQuitting = true;
  stopLocalServer();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
