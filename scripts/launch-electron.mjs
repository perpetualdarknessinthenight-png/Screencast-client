import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

if (process.argv.includes('--prod')) {
  process.env.NODE_ENV = 'production';
}

const PORT = process.env.PORT || '3000';
const BASE_URL = `http://localhost:${PORT}`;

function isHealthy() {
  return new Promise((resolve) => {
    const req = http.get(`${BASE_URL}/api/health`, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.setTimeout(500, () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function waitForServer(timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await isHealthy()) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

function resolveServerCommand() {
  const bundledServer = path.join(rootDir, 'dist-server', 'server.cjs');
  if (process.argv.includes('--prod') && fs.existsSync(bundledServer)) {
    return { cmd: process.execPath, args: [bundledServer] };
  }
  const tsxCli = path.join(rootDir, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  if (fs.existsSync(tsxCli)) {
    return { cmd: process.execPath, args: [tsxCli, 'server.ts'] };
  }
  const tsxBin = path.join(
    rootDir,
    'node_modules',
    '.bin',
    process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
  );
  return { cmd: tsxBin, args: ['server.ts'] };
}

function resolveElectronPath() {
  try {
    const resolved = require('electron');
    if (typeof resolved === 'string' && resolved.length > 0) {
      return resolved;
    }
  } catch {
    // Fallback below if package export isn't directly resolvable
  }
  return path.join(
    rootDir,
    'node_modules',
    '.bin',
    process.platform === 'win32' ? 'electron.cmd' : 'electron'
  );
}

async function main() {
  const tsx = resolveServerCommand();
  const electronBin = resolveElectronPath();

  let serverProc = null;
  if (!(await isHealthy())) {
    serverProc = spawn(tsx.cmd, tsx.args, {
      cwd: rootDir,
      env: { ...process.env, PORT },
      stdio: 'inherit',
      shell: process.platform === 'win32' && /\.(cmd|bat)$/i.test(tsx.cmd),
    });
    const ready = await waitForServer();
    if (!ready) {
      console.error('No se pudo iniciar el puente ScreenCast en el puerto', PORT);
      serverProc.kill();
      process.exit(1);
    }
  }

  const electronProc = spawn(electronBin, ['.'], {
    cwd: rootDir,
    env: { ...process.env, ELECTRON_START_URL: BASE_URL },
    stdio: 'inherit',
    shell: process.platform === 'win32' && /\.(cmd|bat)$/i.test(electronBin),
  });

  const cleanup = () => {
    if (serverProc && !serverProc.killed) serverProc.kill();
  };

  electronProc.on('exit', (code) => {
    cleanup();
    process.exit(code ?? 0);
  });

  process.on('SIGINT', () => {
    electronProc.kill('SIGINT');
    cleanup();
  });
  process.on('SIGTERM', () => {
    electronProc.kill('SIGTERM');
    cleanup();
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
