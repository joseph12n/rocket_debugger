import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from './config.js';
import { projectDirFor } from './db.js';

const LOG_EXT = new Set(['.log', '.txt', '.json', '.jsonl', '.csv']);
const MAX_FILES = 40;

function walk(dir, files, depth) {
  if (depth > 3) return;
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (/^(node_modules|\.git|backups?)$/i.test(entry.name)) continue;
      walk(full, files, depth + 1);
    } else if (LOG_EXT.has(path.extname(entry.name).toLowerCase()) || /log/i.test(entry.name)) {
      try {
        const st = fs.statSync(full);
        files.push({ file: full, size: st.size, mtime: st.mtimeMs });
      } catch {
        void 0;
      }
    }
  }
}

export function findLogFiles(projectOrDb, { includeStudioLogs = true } = {}) {
  const projectDir = projectDirFor(projectOrDb);
  const roots = ['logs', 'logs_bot', 'log', 'screenshot']
    .map((r) => path.join(projectDir, r))
    .filter((p) => fs.existsSync(p));
  if (includeStudioLogs) {
    const cfg = loadConfig();
    const studioLogs = cfg.installDir ? path.join(cfg.installDir, 'logs') : null;
    if (studioLogs && fs.existsSync(studioLogs) && !roots.includes(studioLogs)) {
      roots.push(studioLogs);
    }
  }
  const files = [];
  for (const root of roots) walk(root, files, 0);
  files.sort((a, b) => b.mtime - a.mtime);
  return files.slice(0, MAX_FILES);
}

function tailLines(text, maxLines) {
  const lines = text.split(/\r?\n/);
  const slice = lines.slice(Math.max(0, lines.length - maxLines));
  return { lines: slice, total: lines.length };
}

function classify(line) {
  if (/(traceback|exception|error|fall[oa]|failed|denied|no such file|timeout|time out)/i.test(line)) return 'error';
  if (/(warn|advert|retry|deprecat)/i.test(line)) return 'warn';
  return 'info';
}

export function readLogs(projectOrDb, { tail = 120, robot = null, includeStudioLogs = true } = {}) {
  const projectDir = projectDirFor(projectOrDb);
  const files = findLogFiles(projectOrDb, { includeStudioLogs });
  const entries = [];
  const summaries = [];
  for (const f of files) {
    let text = '';
    try {
      const raw = fs.readFileSync(f.file);
      text = raw.subarray(Math.max(0, raw.length - 256 * 1024)).toString('utf8');
    } catch {
      continue;
    }
    if (robot && !new RegExp(robot.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i').test(text + ' ' + f.file)) {
      continue;
    }
    const { lines, total } = tailLines(text, tail);
    const label = f.file.toLowerCase().startsWith(projectDir.toLowerCase())
      ? path.relative(projectDir, f.file)
      : f.file;
    const parsed = [];
    for (const line of lines) {
      if (!line.trim()) continue;
      parsed.push({ file: label, level: classify(line), text: line.slice(0, 400) });
    }
    entries.push(...parsed);
    summaries.push({
      file: label,
      fullPath: f.file,
      bytes: f.size,
      lines: total,
      errors: parsed.filter((l) => l.level === 'error').length,
      mtime: new Date(f.mtime).toISOString()
    });
  }
  const errors = entries.filter((e) => e.level === 'error');
  return {
    files: summaries,
    entries: entries.slice(-tail),
    errorLines: errors.slice(-40),
    hasErrors: errors.length > 0
  };
}

export function renderLogs(result, { lines = 40 } = {}) {
  const out = [];
  if (!result.files.length) {
    return 'No encontre logs en logs/, logs_bot/, screenshot/ ni en la instalacion de Studio.';
  }
  out.push(`Archivos de log: ${result.files.length} (mas recientes primero)`);
  for (const f of result.files.slice(0, 8)) {
    out.push(`  ${f.file} · ${f.lines} lineas · ${f.errors} errores · ${f.mtime}`);
  }
  const errors = result.errorLines;
  out.push('');
  if (errors.length) {
    out.push(`Lineas con error (${errors.length}):`);
    for (const e of errors.slice(-lines)) out.push(`  [${e.file}] ${e.text}`);
  } else {
    out.push('Sin lineas de error detectadas. Ultimas lineas:');
    for (const e of result.entries.slice(-lines)) out.push(`  [${e.file}] ${e.text}`);
  }
  return out.join('\n');
}
