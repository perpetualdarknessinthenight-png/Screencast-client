const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const START_URL = process.env.ELECTRON_START_URL || 'http://localhost:3000';
let mainWindow = null;
let embeddedServerProc = null;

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

async function ensureBridgeServer() {
  const alreadyUp = await checkHealth(START_URL);
  if (alreadyUp) return;

  const rootDir = path.resolve(__dirname, '..');
  const tsxBin = path.join(
    rootDir,
    'node_modules',
    '.bin',
    process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
  );

  embeddedServerProc = spawn(tsxBin, ['server.ts'], {
    cwd: rootDir,
    env: { ...process.env },
    stdio: 'ignore',
    shell: process.platform === 'win32',
  });

  for (let i = 0; i < 30; i++) {
    if (await checkHealth(START_URL)) return;
    await new Promise((r) => setTimeout(r, 250));
  }
}

function createMainWindow() {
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

  mainWindow.loadURL(START_URL);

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
  await ensureBridgeServer();
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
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
