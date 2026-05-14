const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require('electron');
const { spawn } = require('child_process');
const path = require('path');
const http = require('http');
const fs = require('fs');
const { createHash } = require('crypto');

const SERVER_PORT = Number(process.env.PORT || 3000);
const SERVER_URL = `http://localhost:${SERVER_PORT}`;
const SERVER_START_TIMEOUT_MS = 30000;

let mainWindow = null;
let serverProcess = null;
let ownsServerProcess = false;
let isQuitting = false;
let packagedServerLoaded = false;

const STATEMENT_PROVIDERS = {
  wealthsimple: {
    name: 'Wealthsimple',
    url: 'https://my.wealthsimple.com/app/settings/documents',
  },
  td: {
    name: 'TD EasyWeb',
    url: 'https://easyweb.td.com/',
  },
};

function sanitizeFileName(fileName) {
  return String(fileName || 'statement-download')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180) || 'statement-download';
}

function uniqueDownloadPath(folderPath, fileName) {
  const parsed = path.parse(sanitizeFileName(fileName));
  let candidate = path.join(folderPath, `${parsed.name}${parsed.ext}`);
  let counter = 2;
  while (fs.existsSync(candidate)) {
    candidate = path.join(folderPath, `${parsed.name} (${counter})${parsed.ext}`);
    counter += 1;
  }
  return candidate;
}

function hashFile(filePath) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

async function findDuplicateByHash(folderPath, filePath, fileHash) {
  const entries = await fs.promises.readdir(folderPath, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const candidate = path.join(folderPath, entry.name);
    if (candidate === filePath) continue;
    try {
      const stat = await fs.promises.stat(candidate);
      const current = await fs.promises.stat(filePath);
      if (stat.size !== current.size) continue;
      const candidateHash = await hashFile(candidate);
      if (candidateHash === fileHash) return candidate;
    } catch {
      // Ignore unreadable files. Download completion still matters.
    }
  }
  return null;
}

function emitStatementDownload(event) {
  mainWindow?.webContents.send('statements:download-event', event);
}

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
        'GET RICH',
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
    title: 'GET RICH',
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

  mainWindow.webContents.on('context-menu', (event, params) => {
    const selectionText = String(params.selectionText || '').trim();
    const template = [
      {
        label: 'Copy / 复制',
        role: 'copy',
        enabled: Boolean(selectionText) || params.isEditable,
      },
      {
        label: 'Select All / 全选',
        role: 'selectAll',
      },
      ...(selectionText ? [
        { type: 'separator' },
        {
          label: 'Ask Jin Xiaobao / 问金小宝',
          click: () => {
            mainWindow?.webContents.send('assistant:ask-selection', selectionText.slice(0, 4000));
          },
        },
      ] : []),
    ];
    Menu.buildFromTemplate(template).popup({ window: mainWindow || undefined });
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
      'GET RICH',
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

ipcMain.handle('link:open-external', async (_event, inputUrl) => {
  try {
    const url = new URL(String(inputUrl || ''));
    if (url.protocol !== 'https:') {
      return { ok: false, error: 'Only https links can be opened.' };
    }
    await shell.openExternal(url.toString());
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Invalid URL.' };
  }
});

ipcMain.handle('statements:open-portal', async (_event, input) => {
  const providerId = String(input?.provider || '');
  const provider = STATEMENT_PROVIDERS[providerId];
  if (!provider) {
    return { ok: false, error: 'Unsupported statement provider.' };
  }

  const destinationFolder = String(input?.destinationFolder || '').trim();
  if (!destinationFolder) {
    return { ok: false, error: 'Choose a download folder first.' };
  }

  try {
    await fs.promises.mkdir(destinationFolder, { recursive: true });
    const stat = await fs.promises.stat(destinationFolder);
    if (!stat.isDirectory()) {
      return { ok: false, error: 'Download destination is not a folder.' };
    }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Failed to prepare download folder.' };
  }

  const portalWindow = new BrowserWindow({
    width: 1220,
    height: 900,
    minWidth: 980,
    minHeight: 720,
    title: `${provider.name} Statements - GET RICH`,
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      nativeWindowOpen: true,
      sandbox: true,
    },
  });

  portalWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'https:') return { action: 'deny' };
      return { action: 'allow' };
    } catch {
      return { action: 'deny' };
    }
  });

  const session = portalWindow.webContents.session;
  const downloadHandler = (event, item) => {
    const originalFileName = item.getFilename();
    const savePath = uniqueDownloadPath(destinationFolder, originalFileName);
    item.setSavePath(savePath);
    emitStatementDownload({
      provider: providerId,
      status: 'started',
      fileName: path.basename(savePath),
      savePath,
      destinationFolder,
      totalBytes: item.getTotalBytes(),
    });

    item.on('updated', (_event, state) => {
      emitStatementDownload({
        provider: providerId,
        status: state === 'interrupted' ? 'interrupted' : 'progress',
        fileName: path.basename(savePath),
        savePath,
        destinationFolder,
        receivedBytes: item.getReceivedBytes(),
        totalBytes: item.getTotalBytes(),
      });
    });

    item.once('done', async (_event, state) => {
      const payload = {
        provider: providerId,
        status: state === 'completed' ? 'completed' : 'failed',
        fileName: path.basename(savePath),
        savePath,
        destinationFolder,
        receivedBytes: item.getReceivedBytes(),
        totalBytes: item.getTotalBytes(),
      };
      if (state === 'completed') {
        try {
          const fileHash = await hashFile(savePath);
          const duplicateOf = await findDuplicateByHash(destinationFolder, savePath, fileHash);
          Object.assign(payload, {
            sha256: fileHash,
            duplicate: Boolean(duplicateOf),
            duplicateOf,
          });
        } catch (error) {
          Object.assign(payload, {
            duplicate: false,
            error: error instanceof Error ? error.message : 'Failed to check duplicate file.',
          });
        }
      }
      emitStatementDownload(payload);
    });
  };

  session.on('will-download', downloadHandler);
  portalWindow.once('closed', () => {
    session.removeListener('will-download', downloadHandler);
  });

  await portalWindow.loadURL(provider.url);
  return { ok: true, provider: providerId, url: provider.url, destinationFolder };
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
