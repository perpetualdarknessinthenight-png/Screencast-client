import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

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

async function main() {
  const tsxBin = path.join(
    rootDir,
    'node_modules',
    '.bin',
    process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
  );
  const electronBin = path.join(
    rootDir,
    'node_modules',
    '.bin',
    process.platform === 'win32' ? 'electron.cmd' : 'electron'
  );

  let serverProc = null;
  if (!(await isHealthy())) {
    serverProc = spawn(tsxBin, ['server.ts'], {
      cwd: rootDir,
      env: { ...process.env, PORT },
      stdio: 'inherit',
      shell: process.platform === 'win32',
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
    shell: process.platform === 'win32',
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
