import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { loadConfig } from './config.js';
import { dbPathFor, projectDirFor } from './db.js';
import { readLogs } from './logs.js';

let currentRun = null;

function resolveExe(exeOverride) {
  const cfg = loadConfig();
  const exe = exeOverride || cfg.rocketbotExe;
  if (!exe || !fs.existsSync(exe)) {
    throw new Error(`No encuentro rocketbot.exe (${exe || 'sin ruta'}). Configura ROCKETBOT_EXE o rocketbotExe en studio/config.json.`);
  }
  return exe;
}

function killTree(pid) {
  if (!pid) return;
  try {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    } else {
      process.kill(pid, 'SIGTERM');
    }
  } catch {
    void 0;
  }
}

export function isRunning() {
  return Boolean(currentRun && currentRun.child && currentRun.child.exitCode === null);
}

export function runRobot(projectOrDb, robot, options = {}) {
  const { timeoutSec = 180, noDebug = true, exe = null, extraArgs = [] } = options;
  if (isRunning()) {
    throw new Error(`Ya hay un robot en ejecucion (${currentRun.robot}, pid ${currentRun.child.pid}). Usa rb_stop_robot.`);
  }
  const exePath = resolveExe(exe);
  const dbPath = dbPathFor(projectOrDb);
  const projectDir = projectDirFor(projectOrDb);
  if (!fs.existsSync(dbPath)) throw new Error(`No existe ${dbPath}`);

  const args = [`-start=${robot}`, `-db=${dbPath}`];
  if (noDebug) args.push('--no-debug');
  const logDir = path.join(projectDir, 'logs');
  args.push(`--log=${logDir}`);
  args.push(...extraArgs);

  const startedAt = Date.now();
  const stdout = [];
  const stderr = [];

  return new Promise((resolve) => {
    let settled = false;
    let timedOut = false;
    let child;
    try {
      child = spawn(exePath, args, {
        cwd: projectDir,
        windowsHide: false,
        stdio: ['ignore', 'pipe', 'pipe']
      });
    } catch (err) {
      resolve({ ok: false, error: `No pude lanzar rocketbot.exe: ${err.message}`, args, exe: exePath });
      return;
    }

    currentRun = { child, robot, startedAt, projectDir, dbPath, args, exe: exePath };

    child.stdout.on('data', (chunk) => {
      if (stdout.join('').length < 64 * 1024) stdout.push(chunk.toString('utf8'));
    });
    child.stderr.on('data', (chunk) => {
      if (stderr.join('').length < 64 * 1024) stderr.push(chunk.toString('utf8'));
    });

    const timer = setTimeout(() => {
      if (settled) return;
      timedOut = true;
      killTree(child.pid);
    }, Math.max(5, timeoutSec) * 1000);

    function finish(code, signal) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const durationMs = Date.now() - startedAt;
      let logs = null;
      try {
        logs = readLogs(projectOrDb, { tail: 80, robot });
      } catch (err) {
        logs = { error: err.message, entries: [], errorLines: [], files: [] };
      }
      currentRun = null;
      resolve({
        ok: !timedOut && (code === 0 || code === null),
        robot,
        exitCode: code,
        signal: signal || null,
        timedOut: Boolean(timedOut),
        durationMs,
        command: `"${exePath}" ${args.join(' ')}`,
        stdoutTail: stdout.join('').slice(-6000),
        stderrTail: stderr.join('').slice(-6000),
        logFiles: logs.files,
        logErrors: logs.errorLines,
        logTail: logs.entries.slice(-40)
      });
    }

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      currentRun = null;
      resolve({ ok: false, robot, error: err.message, command: `"${exePath}" ${args.join(' ')}` });
    });
    child.on('exit', (code, signal) => finish(code, signal));
    child.on('close', (code, signal) => finish(code, signal));
  });
}

export function stopRobot({ force = false } = {}) {
  if (!currentRun) {
    if (force && process.platform === 'win32') {
      const res = spawnSync('taskkill', ['/IM', 'rocketbot.exe', '/T', '/F'], { encoding: 'utf8', windowsHide: true });
      return { stopped: res.status === 0, output: (res.stdout || res.stderr || '').trim(), forced: true };
    }
    return { stopped: false, message: 'No hay ejecucion activa lanzada por rb.' };
  }
  const pid = currentRun.child.pid;
  const robot = currentRun.robot;
  killTree(pid);
  const out = { stopped: true, pid, robot, message: 'Proceso terminado (arbol completo).' };
  if (force && process.platform === 'win32') {
    spawnSync('taskkill', ['/IM', 'rocketbot.exe', '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    out.forced = true;
  }
  return out;
}

export function runDoctor(projectOrDb) {
  const cfg = loadConfig();
  const checks = [];
  const exe = cfg.rocketbotExe;
  checks.push({
    name: 'rocketbot.exe',
    ok: Boolean(exe && fs.existsSync(exe)),
    detail: exe || 'no configurado (opcional: define ROCKETBOT_HOME o ROCKETBOT_EXE)'
  });
  const ini = cfg.installDir ? path.join(cfg.installDir, 'rocketbot.ini') : null;
  if (ini && fs.existsSync(ini)) {
    const text = fs.readFileSync(ini, 'utf8');
    const port = /\[server\][^[]*?port\s*=\s*(\d+)/is.exec(text);
    checks.push({ name: 'rocketbot.ini', ok: true, detail: `puerto configurado: ${port ? port[1] : 'desconocido'}` });
  }
  if (projectOrDb) {
    const dbPath = dbPathFor(projectOrDb);
    checks.push({
      name: 'proyecto',
      ok: fs.existsSync(dbPath),
      detail: dbPath
    });
  }
  try {
    const res = spawnSync(process.execPath, ['--version'], { encoding: 'utf8', windowsHide: true });
    checks.push({ name: 'node', ok: res.status === 0, detail: (res.stdout || '').trim() });
  } catch (err) {
    checks.push({ name: 'node', ok: false, detail: err.message });
  }
  return { checks, config: { installDir: cfg.installDir, defaultProject: cfg.defaultProject, projects: cfg.projects } };
}
