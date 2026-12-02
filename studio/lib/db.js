import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const BOTS_SQL =
  "SELECT id, name, data, COALESCE(description, '') AS description, " +
  "COALESCE(version, '') AS version, COALESCE(father, '') AS father, " +
  "COALESCE(data_type, '') AS data_type, COALESCE(created_at, '') AS created_at, length(data) AS size FROM bots";

const BOTS_SCHEMA = `
CREATE TABLE IF NOT EXISTS bots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT,
  data TEXT,
  description TEXT,
  version TEXT,
  father TEXT,
  data_type TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
`;

export function dbPathFor(projectOrDb) {
  const abs = path.resolve(String(projectOrDb));
  if (abs.toLowerCase().endsWith('.db')) return abs;
  try {
    if (fs.statSync(abs).isFile()) return abs;
  } catch {
    void 0;
  }
  return path.join(abs, 'robot.db');
}

export function projectDirFor(projectOrDb) {
  const dbPath = dbPathFor(projectOrDb);
  return path.dirname(dbPath);
}

function open(projectOrDb, readOnly) {
  const file = dbPathFor(projectOrDb);
  if (!fs.existsSync(file)) throw new Error(`No existe ${file}`);
  return new DatabaseSync(file, { readOnly });
}

export function decodeRobot(data) {
  if (data === null || data === undefined) return null;
  const raw = String(data).trim();
  if (!raw) return null;
  if (raw.startsWith('{')) {
    try {
      return JSON.parse(raw);
    } catch {
      void 0;
    }
  }
  try {
    const text = Buffer.from(raw, 'base64').toString('utf8');
    return JSON.parse(text);
  } catch {
    try {
      return JSON.parse(Buffer.from(raw, 'base64').toString('latin1'));
    } catch {
      throw new Error('No pude decodificar el robot (ni base64-json ni json plano)');
    }
  }
}

export function encodeRobot(project) {
  return Buffer.from(JSON.stringify(project), 'utf8').toString('base64');
}

export function listRobots(projectOrDb) {
  const db = open(projectOrDb, true);
  try {
    const rows = db.prepare(BOTS_SQL + ' ORDER BY id').all();
    const counts = new Map();
    for (const r of rows) {
      const k = String(r.name || '').toLowerCase();
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    return rows.map((row) => {
      const dupCount = counts.get(String(row.name || '').toLowerCase()) || 1;
      return {
        id: row.id,
        name: row.name,
        description: row.description,
        version: row.version,
        father: row.father,
        dataType: row.data_type,
        createdAt: row.created_at,
        size: row.size,
        duplicateCount: dupCount,
        isDuplicate: dupCount > 1
      };
    });
  } finally {
    db.close();
  }
}

export function readRobotById(projectOrDb, id) {
  const db = open(projectOrDb, true);
  try {
    const row = db.prepare(BOTS_SQL + ' WHERE id = ? LIMIT 1').get(Number(id));
    if (!row) return null;
    const project = decodeRobot(row.data);
    return { ...row, project };
  } finally {
    db.close();
  }
}

export function readRobot(projectOrDb, nameOrId) {
  const db = open(projectOrDb, true);
  try {
    const raw = String(nameOrId);
    let row = null;
    if (/^\d+$/.test(raw)) {
      row = db.prepare(BOTS_SQL + ' WHERE id = ? LIMIT 1').get(Number(raw));
    }
    if (!row) {
      row = db
        .prepare(BOTS_SQL + ' WHERE name = ? COLLATE NOCASE ORDER BY id DESC LIMIT 1')
        .get(raw);
    }
    if (!row) return null;
    const project = decodeRobot(row.data);
    return { ...row, project };
  } finally {
    db.close();
  }
}

export function readProject(projectOrDb, { includeData = true } = {}) {
  const db = open(projectOrDb, true);
  try {
    const rows = db.prepare(BOTS_SQL + ' ORDER BY id').all();
    return rows.map((row) => {
      const robot = {
        id: row.id,
        name: row.name,
        description: row.description,
        version: row.version,
        father: row.father,
        dataType: row.data_type,
        createdAt: row.created_at,
        size: row.size
      };
      if (includeData) {
        try {
          robot.project = decodeRobot(row.data);
        } catch (err) {
          robot.decodeError = err.message;
        }
      }
      return robot;
    });
  } finally {
    db.close();
  }
}

export function backupDb(projectOrDb, backupsDir, label = 'auto') {
  fs.mkdirSync(backupsDir, { recursive: true });
  const src = dbPathFor(projectOrDb);
  const base = path.basename(src, '.db').replace(/[^a-zA-Z0-9_-]/g, '_');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dest = path.join(backupsDir, `${base}-${label}-${stamp}.db`);
  fs.copyFileSync(src, dest);
  return dest;
}

export function writeRobot(projectOrDb, name, project, { apply = false, backupsDir, label = 'patch', rowId = null } = {}) {
  if (!apply) throw new Error('writeRobot requiere apply=true');
  const encoded = encodeRobot(project);
  const backup = backupDb(projectOrDb, backupsDir, label);
  const db = new DatabaseSync(dbPathFor(projectOrDb));
  try {
    db.exec('BEGIN');
    let info;
    if (rowId !== null && rowId !== undefined) {
      info = db
        .prepare('UPDATE bots SET data = ?, description = COALESCE(?, description) WHERE id = ?')
        .run(encoded, project?.project?.profile?.description ?? null, Number(rowId));
    } else {
      info = db
        .prepare('UPDATE bots SET data = ?, description = COALESCE(?, description) WHERE name = ? COLLATE NOCASE')
        .run(encoded, project?.project?.profile?.description ?? null, String(name));
    }
    if (Number(info.changes) === 0) throw new Error(`Robot no encontrado: ${rowId ?? name}`);
    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      void 0;
    }
    throw err;
  } finally {
    db.close();
  }
  return { backup, bytes: encoded.length };
}

export function emptyProject(name, description = '') {
  const titulo = { en: name, es: name, pr: name };
  const descripcion = { en: description, es: description, pr: description };
  return {
    project: {
      commands: [],
      ifs: [],
      modules: [],
      profile: {
        log_destination: 'base_path',
        deactivate_log: false,
        name: String(name),
        description: String(description)
      },
      vars: [],
      expose: { title: titulo, description: descripcion, form: [] }
    }
  };
}

export function createProjectDb(targetPath, { overwrite = false, initialRobot = null, description = '' } = {}) {
  const dbPath = dbPathFor(targetPath);
  if (fs.existsSync(dbPath) && !overwrite) {
    throw new Error(`Ya existe ${dbPath}. Usa overwrite=true o elige otra ruta.`);
  }
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  if (fs.existsSync(dbPath) && overwrite) fs.unlinkSync(dbPath);
  const db = new DatabaseSync(dbPath);
  try {
    db.exec(BOTS_SCHEMA);
    if (initialRobot) {
      const proj = emptyProject(initialRobot, description);
      const encoded = encodeRobot(proj);
      db.prepare(
        'INSERT INTO bots (name, data, description, version, father, data_type) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(String(initialRobot), encoded, String(description || ''), '', '', '');
    }
  } finally {
    db.close();
  }
  return { dbPath, dir: path.dirname(dbPath), initialRobot: initialRobot || null };
}

export function createRobot(projectOrDb, name, { description = '', project, backupsDir, label = 'create' } = {}) {
  const backup = backupDb(projectOrDb, backupsDir, label);
  const db = new DatabaseSync(dbPathFor(projectOrDb));
  try {
    const exists = db.prepare('SELECT id FROM bots WHERE name = ? COLLATE NOCASE').get(String(name));
    if (exists) throw new Error(`Ya existe un robot llamado ${name}`);
    const proj = project || emptyProject(name, description);
    if (proj?.project?.profile) {
      proj.project.profile.name = String(name);
      if (description) proj.project.profile.description = String(description);
    }
    const encoded = encodeRobot(proj);
    db.exec('BEGIN');
    const info = db
      .prepare('INSERT INTO bots (name, data, description, version, father, data_type) VALUES (?, ?, ?, ?, ?, ?)')
      .run(String(name), encoded, String(description || ''), '', '', '');
    db.exec('COMMIT');
    return { robot: String(name), id: Number(info.lastInsertRowid), backup, bytes: encoded.length };
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      void 0;
    }
    throw err;
  } finally {
    db.close();
  }
}

export function cloneRobot(
  sourceProjectOrDb,
  sourceNameOrId,
  newName,
  { targetProjectOrDb = null, description = null, backupsDir, label = 'clone' } = {}
) {
  const row = readRobot(sourceProjectOrDb, sourceNameOrId);
  if (!row) throw new Error(`Robot origen no encontrado: ${sourceNameOrId}`);
  const cloned = JSON.parse(JSON.stringify(row.project));
  if (cloned?.project) {
    cloned.project.profile = cloned.project.profile || {};
    cloned.project.profile.name = String(newName);
    if (description !== null && description !== undefined) {
      cloned.project.profile.description = String(description);
    }
  }
  const dest = targetProjectOrDb || sourceProjectOrDb;
  const finalDesc = description !== null && description !== undefined ? description : row.description || '';
  return createRobot(dest, newName, {
    description: finalDesc,
    project: cloned,
    backupsDir,
    label
  });
}

export function renameRobot(projectOrDb, oldNameOrId, newName, { rowId = null, backupsDir, label = 'rename' } = {}) {
  const row = rowId !== null && rowId !== undefined ? readRobotById(projectOrDb, rowId) : readRobot(projectOrDb, oldNameOrId);
  if (!row) throw new Error(`Robot no encontrado: ${rowId ?? oldNameOrId}`);
  const backup = backupDb(projectOrDb, backupsDir, label);
  const db = new DatabaseSync(dbPathFor(projectOrDb));
  try {
    const conflict = db
      .prepare('SELECT id FROM bots WHERE name = ? COLLATE NOCASE AND id != ?')
      .get(String(newName), row.id);
    if (conflict) throw new Error(`Ya existe otro robot llamado "${newName}" (id ${conflict.id})`);
    const updated = JSON.parse(JSON.stringify(row.project));
    if (updated?.project) {
      updated.project.profile = updated.project.profile || {};
      updated.project.profile.name = String(newName);
    }
    const encoded = encodeRobot(updated);
    db.exec('BEGIN');
    db.prepare('UPDATE bots SET name = ?, data = ? WHERE id = ?').run(String(newName), encoded, row.id);
    db.exec('COMMIT');
    return { id: row.id, from: row.name, to: String(newName), backup };
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      void 0;
    }
    throw err;
  } finally {
    db.close();
  }
}

export function deleteRobot(projectOrDb, name, { backupsDir, label = 'delete' } = {}) {
  const backup = backupDb(projectOrDb, backupsDir, label);
  const db = new DatabaseSync(dbPathFor(projectOrDb));
  try {
    db.exec('BEGIN');
    const info = db.prepare('DELETE FROM bots WHERE name = ? COLLATE NOCASE').run(String(name));
    if (Number(info.changes) === 0) throw new Error(`Robot no encontrado: ${name}`);
    db.exec('COMMIT');
    return { robot: String(name), deleted: Number(info.changes), backup };
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      void 0;
    }
    throw err;
  } finally {
    db.close();
  }
}

export function deleteRobotRow(projectOrDb, rowId, { backupsDir, label = 'delete-row' } = {}) {
  const existing = readRobotById(projectOrDb, rowId);
  if (!existing) throw new Error(`No existe fila con id=${rowId}`);
  const backup = backupDb(projectOrDb, backupsDir, label);
  const db = new DatabaseSync(dbPathFor(projectOrDb));
  try {
    db.exec('BEGIN');
    const info = db.prepare('DELETE FROM bots WHERE id = ?').run(Number(rowId));
    db.exec('COMMIT');
    return { id: Number(rowId), robot: existing.name, deleted: Number(info.changes), backup };
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      void 0;
    }
    throw err;
  } finally {
    db.close();
  }
}

export function dedupeRobots(projectOrDb, { keep = 'latest', confirm = false, backupsDir, label = 'dedupe' } = {}) {
  const rows = listRobots(projectOrDb);
  const byName = new Map();
  for (const r of rows) {
    const k = String(r.name || '').toLowerCase();
    if (!byName.has(k)) byName.set(k, []);
    byName.get(k).push(r);
  }
  const toDelete = [];
  const kept = [];
  for (const [, group] of byName.entries()) {
    if (group.length <= 1) continue;
    const sorted = [...group].sort((a, b) => a.id - b.id);
    const keeper = keep === 'oldest' ? sorted[0] : sorted[sorted.length - 1];
    kept.push(keeper);
    for (const item of sorted) {
      if (item.id !== keeper.id) toDelete.push(item);
    }
  }
  if (!confirm || toDelete.length === 0) {
    return { dryRun: !confirm, totalDuplicates: toDelete.length, kept, toDelete, deleted: 0, backup: null };
  }
  const backup = backupDb(projectOrDb, backupsDir, label);
  const db = new DatabaseSync(dbPathFor(projectOrDb));
  try {
    db.exec('BEGIN');
    const stmt = db.prepare('DELETE FROM bots WHERE id = ?');
    for (const item of toDelete) stmt.run(item.id);
    db.exec('COMMIT');
    return { dryRun: false, totalDuplicates: toDelete.length, kept, toDelete, deleted: toDelete.length, backup };
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      void 0;
    }
    throw err;
  } finally {
    db.close();
  }
}

export function dbStats(projectOrDb) {
  const dbPath = dbPathFor(projectOrDb);
  const db = open(projectOrDb, true);
  try {
    const count = db.prepare('SELECT COUNT(*) AS n FROM bots').get();
    const distinct = db.prepare('SELECT COUNT(DISTINCT LOWER(name)) AS n FROM bots').get();
    return {
      robots: count.n,
      uniqueRobots: distinct.n,
      duplicates: count.n - distinct.n,
      db: dbPath,
      size: fs.statSync(dbPath).size
    };
  } finally {
    db.close();
  }
}
