import fs from 'node:fs';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '..');
export const CONFIG_PATH = path.join(ROOT, 'config.json');

function isFile(p) {
  try {
    return Boolean(p) && fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

function isDir(p) {
  try {
    return Boolean(p) && fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function detectInstallDir() {
  const fromEnv = process.env.ROCKETBOT_HOME || process.env.ROCKETBOT_INSTALL_DIR;
  if (fromEnv && isDir(fromEnv)) return path.resolve(fromEnv);
  if (process.env.ROCKETBOT_EXE && isFile(process.env.ROCKETBOT_EXE)) {
    return path.dirname(path.resolve(process.env.ROCKETBOT_EXE));
  }
  const standard = process.platform === 'win32' ? 'C:\\Rocketbot' : null;
  if (standard && isDir(standard)) return standard;
  return null;
}

function detectExe(installDir) {
  if (process.env.ROCKETBOT_EXE) return path.resolve(process.env.ROCKETBOT_EXE);
  if (installDir) {
    const exeName = process.platform === 'win32' ? 'rocketbot.exe' : 'rocketbot';
    const cand = path.join(installDir, exeName);
    if (isFile(cand)) return cand;
  }
  return null;
}

function envRoots() {
  const raw = [process.env.ROCKETBOT_PROJECTS, process.env.ROCKETDEBUG_WORKSPACE]
    .filter(Boolean)
    .join(path.delimiter);
  if (!raw) return [];
  return raw
    .split(path.delimiter)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => path.resolve(s));
}

function resolveMaybeRelative(value) {
  if (!value) return null;
  return path.isAbsolute(value) ? value : path.resolve(ROOT, value);
}

export const DEFAULTS = {
  installDir: null,
  rocketbotExe: null,
  defaultProject: null,
  projects: [],
  projectRoots: [],
  catalogPath: null,
  docsIndex: path.join(ROOT, 'data', 'docs', 'index.jsonl'),
  backupsDir: path.join(ROOT, 'backups'),
  maxMapCommands: 400
};

export function loadConfig() {
  let user = {};
  if (fs.existsSync(CONFIG_PATH)) {
    try {
      user = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    } catch (err) {
      throw new Error(`config.json invalido: ${err.message}`);
    }
  }
  const merged = { ...DEFAULTS, ...user };
  const installDir = resolveMaybeRelative(merged.installDir) || detectInstallDir();
  const rocketbotExe = resolveMaybeRelative(merged.rocketbotExe) || detectExe(installDir);
  const defaultProject = resolveMaybeRelative(
    process.env.ROCKETBOT_DEFAULT_PROJECT || process.env.ROCKETBOT_DB || merged.defaultProject
  );
  const docsIndex = resolveMaybeRelative(process.env.ROCKETBOT_DOCS_INDEX || merged.docsIndex) || DEFAULTS.docsIndex;
  const backupsDir = resolveMaybeRelative(process.env.ROCKETBOT_BACKUPS_DIR || merged.backupsDir) || DEFAULTS.backupsDir;
  const catalogPath = resolveMaybeRelative(process.env.ROCKETBOT_CATALOG || merged.catalogPath);
  const projects = (Array.isArray(merged.projects) ? merged.projects : [])
    .filter((p) => p && p.path)
    .map((p) => ({ ...p, path: resolveMaybeRelative(p.path) }));
  const projectRoots = [
    ...(Array.isArray(merged.projectRoots) ? merged.projectRoots.map(resolveMaybeRelative).filter(Boolean) : []),
    ...envRoots()
  ];
  return {
    ...merged,
    installDir,
    rocketbotExe,
    defaultProject,
    projects,
    projectRoots,
    catalogPath,
    docsIndex,
    backupsDir
  };
}

export function saveConfig(patch) {
  let user = {};
  if (fs.existsSync(CONFIG_PATH)) {
    try {
      user = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    } catch {
      user = {};
    }
  }
  const next = { ...user, ...patch };
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(next, null, 2) + '\n', 'utf8');
  return loadConfig();
}

function listDbFilesInDir(dir) {
  try {
    return fs
      .readdirSync(dir)
      .filter((f) => f.toLowerCase().endsWith('.db') && !f.toLowerCase().includes('.bak'))
      .map((f) => path.join(dir, f))
      .filter((p) => isFile(p));
  } catch {
    return [];
  }
}

export function resolveProject(explicit, cfg = loadConfig()) {
  if (explicit) {
    const abs = path.resolve(String(explicit));
    if (isFile(abs)) {
      if (abs.toLowerCase().endsWith('.db')) {
        return { path: abs, dir: path.dirname(abs), dbPath: abs, source: 'argumento' };
      }
      throw new Error(`El archivo indicado no es una base de datos .db de Rocketbot: ${abs}`);
    }
    if (isDir(abs)) {
      const std = path.join(abs, 'robot.db');
      if (isFile(std)) {
        return { path: abs, dir: abs, dbPath: std, source: 'argumento' };
      }
      const dbs = listDbFilesInDir(abs);
      if (dbs.length === 1) {
        return { path: dbs[0], dir: abs, dbPath: dbs[0], source: 'argumento' };
      }
      if (dbs.length > 1) {
        throw new Error(
          `La carpeta "${abs}" no tiene robot.db pero contiene varios .db:\n` +
            dbs.map((d) => `  - ${d}`).join('\n') +
            '\nIndica la ruta exacta al archivo .db.'
        );
      }
      throw new Error(`La carpeta "${abs}" no contiene robot.db ni ningun archivo .db.`);
    }
    throw new Error(`No existe el proyecto o archivo .db indicado: ${abs}`);
  }

  const candidates = [];
  if (cfg.defaultProject) candidates.push(cfg.defaultProject);
  for (const p of cfg.projects) if (p && p.path) candidates.push(p.path);

  for (const cand of candidates) {
    const abs = path.resolve(cand);
    if (isFile(abs) && abs.toLowerCase().endsWith('.db')) {
      return { path: abs, dir: path.dirname(abs), dbPath: abs, source: 'config' };
    }
    if (isDir(abs)) {
      const std = path.join(abs, 'robot.db');
      if (isFile(std)) return { path: abs, dir: abs, dbPath: std, source: 'config' };
      const dbs = listDbFilesInDir(abs);
      if (dbs.length === 1) return { path: dbs[0], dir: abs, dbPath: dbs[0], source: 'config' };
    }
  }

  let dir = process.cwd();
  for (let i = 0; i < 8; i++) {
    const std = path.join(dir, 'robot.db');
    if (isFile(std)) return { path: dir, dir, dbPath: std, source: 'cwd' };
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }

  const demoDb = path.join(ROOT, 'demo', 'robot.db');
  if (isFile(demoDb)) {
    return { path: path.dirname(demoDb), dir: path.dirname(demoDb), dbPath: demoDb, source: 'demo' };
  }

  const known = candidates.filter(Boolean).map((c) => `  - ${c}`).join('\n');
  throw new Error(
    'No encontre un proyecto Rocketbot (carpeta con robot.db o archivo .db).\n' +
      `Indica la ruta en el parametro project o registra el proyecto en ${CONFIG_PATH}.\n` +
      (known ? `Rutas registradas que no existen:\n${known}\n` : '')
  );
}

export function discoverProjects(extraRoots = []) {
  const cfg = loadConfig();
  const seen = new Set();
  const found = [];

  function addDb(dbPath, label, source) {
    const abs = path.resolve(dbPath);
    const key = process.platform === 'win32' ? abs.toLowerCase() : abs;
    if (seen.has(key) || !isFile(abs)) return;
    seen.add(key);
    let size = 0;
    let mtime = null;
    try {
      const st = fs.statSync(abs);
      size = st.size;
      mtime = st.mtime.toISOString();
    } catch {
      size = 0;
    }
    found.push({
      label: label || path.basename(path.dirname(abs)) + '/' + path.basename(abs),
      path: path.basename(abs).toLowerCase() === 'robot.db' ? path.dirname(abs) : abs,
      dbPath: abs,
      dir: path.dirname(abs),
      size,
      mtime,
      source
    });
  }

  if (cfg.defaultProject) {
    try {
      const r = resolveProject(cfg.defaultProject, cfg);
      addDb(r.dbPath, 'default', 'default');
    } catch {
      void 0;
    }
  }
  for (const p of cfg.projects) {
    if (!p?.path) continue;
    try {
      const r = resolveProject(p.path, cfg);
      addDb(r.dbPath, p.name || path.basename(p.path), 'config');
    } catch {
      void 0;
    }
  }

  const roots = [
    ...cfg.projectRoots,
    process.cwd(),
    path.join(ROOT, 'demo'),
    path.join(ROOT, 'fixtures'),
    ...extraRoots
  ].filter((r) => r && isDir(r));

  for (const root of roots) {
    const walk = (dir, depth) => {
      if (depth > 2) return;
      let entries = [];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        if (e.isDirectory()) {
          if (/^(node_modules|\.git|target|dist|backups?|artifacts?)$/i.test(e.name)) continue;
          walk(path.join(dir, e.name), depth + 1);
        } else if (e.name.toLowerCase().endsWith('.db') && !/\.bak|before-restore|problems\.db$/i.test(e.name)) {
          const full = path.join(dir, e.name);
          const rel = path.relative(root, full).replace(/\\/g, '/');
          addDb(full, rel, 'workspace');
        }
      }
    };
    walk(root, 0);
  }

  return found;
}

export function projectInfo(dirOrDb) {
  const abs = path.resolve(dirOrDb);
  const dbPath = isFile(abs) && abs.toLowerCase().endsWith('.db') ? abs : path.join(abs, 'robot.db');
  const dir = isFile(abs) ? path.dirname(abs) : abs;
  let size = 0;
  try {
    size = fs.statSync(dbPath).size;
  } catch {
    size = 0;
  }
  return { path: dir, dir, db: dbPath, dbSize: size };
}
