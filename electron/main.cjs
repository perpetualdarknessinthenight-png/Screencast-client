const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const START_URL = process.env.ELECTRON_START_URL || 'http://localhost:3000';
const START_PORT = (() => {
  try {
    return new URL(START_URL).port || '3000';
  } catch {
    return '3000';
  }
})();

let mainWindow = null;
let embeddedServerProc = null;
let embeddedServerStarted = false;

function checkHealth(url) {
  return new Promise((resolve) => {
    const req = http.get(`${url}/api/health`, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.setTimeout(700, () => {
      req.destroy();
      resolve(false);
    });
  });
}

function getAppRootDir() {
  return app.isPackaged ? app.getAppPath() : path.resolve(__dirname, '..');
}

function resolveBundledServerPath(rootDir) {
  const candidates = [
    path.join(rootDir, 'dist-server', 'server.cjs'),
    path.join(process.resourcesPath || rootDir, 'app.asar.unpacked', 'dist-server', 'server.cjs'),
    path.join(process.resourcesPath || rootDir, 'dist-server', 'server.cjs'),
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

async function waitForHealth(timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await checkHealth(START_URL)) return true;
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
}

async function ensureBridgeServer() {
  if (await checkHealth(START_URL)) return true;

  const rootDir = getAppRootDir();
  const bundledServerPath = resolveBundledServerPath(rootDir);

  // Preferred path for packaged .exe and production builds: run server in-process.
  // Eliminates cmd.exe / tsx / ENOENT errors inside app.asar on Windows.
  if (bundledServerPath && !embeddedServerStarted) {
    embeddedServerStarted = true;
    process.env.PORT = process.env.PORT || START_PORT;
    process.env.NODE_ENV = 'production';
    process.env.ELECTRON_PACKAGED = '1';
    process.env.SCREENCAST_APP_ROOT = rootDir;
    process.env.SCREENCAST_DIST_PATH = path.join(rootDir, 'dist');

    try {
      require(bundledServerPath);
      return await waitForHealth(8000);
    } catch (err) {
      console.error('No se pudo iniciar el servidor embebido:', err);
      return false;
    }
  }

  // Development fallback only (never spawn cmd.exe / tsx inside a packaged app)
  if (!app.isPackaged) {
    const tsxCli = path.join(rootDir, 'node_modules', 'tsx', 'dist', 'cli.mjs');
    const serverTs = path.join(rootDir, 'server.ts');
    if (fs.existsSync(tsxCli) && fs.existsSync(serverTs)) {
      try {
        embeddedServerProc = spawn(process.execPath, [tsxCli, serverTs], {
          cwd: rootDir,
          env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', PORT: START_PORT },
          stdio: 'ignore',
          shell: false,
        });
        embeddedServerProc.on('error', (err) => {
          console.error('Error iniciando servidor de desarrollo:', err);
        });
        return await waitForHealth(10000);
      } catch (err) {
        console.error('No se pudo lanzar tsx en desarrollo:', err);
      }
    }
  }

  return false;
}

function createMainWindow(serverReady) {
  const rootDir = getAppRootDir();
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 880,
    minWidth: 1024,
    minHeight: 700,
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: '#04070F',
    autoHideMenuBar: true,
    hasShadow: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const distIndex = path.join(rootDir, 'dist', 'index.html');
  if (serverReady) {
    mainWindow.loadURL(START_URL).catch(() => {
      if (fs.existsSync(distIndex)) {
        mainWindow.loadFile(distIndex);
      }
    });
  } else if (fs.existsSync(distIndex)) {
    mainWindow.loadFile(distIndex);
  } else {
    mainWindow.loadURL(START_URL);
  }

  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send('window:maximized-changed', true);
  });
  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send('window:maximized-changed', false);
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

ipcMain.on('window:minimize', () => {
  mainWindow?.minimize();
});

ipcMain.on('window:maximize', () => {
  if (!mainWindow) return;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
});

ipcMain.on('window:close', () => {
  mainWindow?.close();
});

ipcMain.handle('window:toggle-always-on-top', () => {
  if (!mainWindow) return false;
  const next = !mainWindow.isAlwaysOnTop();
  mainWindow.setAlwaysOnTop(next);
  return next;
});

ipcMain.handle('window:get-state', () => {
  return {
    isMaximized: mainWindow?.isMaximized() ?? false,
    isAlwaysOnTop: mainWindow?.isAlwaysOnTop() ?? false,
    platform: process.platform,
  };
});

app.whenReady().then(async () => {
  const serverReady = await ensureBridgeServer();
  createMainWindow(serverReady);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow(serverReady);
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('will-quit', () => {
  if (embeddedServerProc && !embeddedServerProc.killed) {
    embeddedServerProc.kill();
    embeddedServerProc = null;
  }
});
