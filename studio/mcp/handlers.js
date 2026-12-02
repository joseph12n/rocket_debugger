import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { loadConfig, resolveProject, discoverProjects, CONFIG_PATH, ROOT } from '../lib/config.js';
import {
  listRobots,
  readRobot,
  readRobotById,
  readProject,
  dbStats,
  dbPathFor,
  createProjectDb,
  createRobot,
  cloneRobot,
  renameRobot,
  deleteRobot,
  deleteRobotRow,
  dedupeRobots
} from '../lib/db.js';
import { buildRobotModel, renderRobot, linearize } from '../lib/map.js';
import { lintRobots, summarizeFindings } from '../lib/lint.js';
import { LINT_GUIDES } from '../lib/lint-guide.js';
import { readLogs, renderLogs } from '../lib/logs.js';
import { runRobot, stopRobot, isRunning, runDoctor } from '../lib/run.js';
import { planPatch, applyPatch, restoreBackup, locateCommand } from '../lib/patch.js';
import { searchCatalog, commandInfo, renderCommand, catalogSummary } from '../lib/catalog.js';
import { searchDocs, docsStats, clearDocsCache } from '../lib/docs.js';
import { listInstalledModules, inspectModule, searchModuleCommands, renderModuleDetail } from '../lib/modules.js';
import { studioStatus, studioCommands } from '../lib/studio.js';
import { diffRobots, renderDiff } from '../lib/diff.js';

export const SERVER_NAME = 'rocket-debugger-studio';
export const SERVER_VERSION = '0.2.0';
export const APP_URI = 'ui://rocketbot/app.html';
export const APP_MIME = 'text/html;profile=mcp-app';

export const WEB_SAFE_TOOLS = new Set([
  'rb_app_bootstrap',
  'rb_app_project',
  'rb_app_robot',
  'rb_app_command_detail',
  'rb_app_search',
  'rb_app_plan_patch'
]);

export function appHtmlPath() {
  return process.env.ROCKETBOT_APP_HTML || path.join(ROOT, 'app', 'dist', 'index.html');
}

function normSlash(value) {
  return String(value || '').replace(/\\/g, '/').toLowerCase();
}

function projectArg(args) {
  const cfg = loadConfig();
  const raw = args?.project;
  if (raw) {
    try {
      return resolveProject(raw, cfg).dbPath;
    } catch (directErr) {
      const needle = normSlash(raw);
      const discovered = discoverProjects();
      const matched = discovered.find((p) => {
        const label = normSlash(p.label);
        const full = normSlash(p.dbPath);
        return label === needle || full === needle || full.endsWith('/' + needle) || full.endsWith(needle);
      });
      if (matched) return matched.dbPath;
      throw directErr;
    }
  }
  return resolveProject(null, cfg).dbPath;
}

function loadModels(projectOrDb, { includeData = true } = {}) {
  const rows = readProject(projectOrDb, { includeData });
  return rows.map((row) => ({
    row,
    model: row.project ? buildRobotModel(row) : null
  }));
}

export function textResult(text, extra = {}) {
  return { content: [{ type: 'text', text: String(text) }], ...extra };
}

export function errorResult(message, extra = {}) {
  return { content: [{ type: 'text', text: String(message) }], isError: true, ...extra };
}

function resolveRobotRow(projectOrDb, robotArg, rowId) {
  if (rowId !== undefined && rowId !== null) return readRobotById(projectOrDb, rowId);
  return readRobot(projectOrDb, robotArg);
}

function toolDoctor(args) {
  let dbPath = null;
  try {
    dbPath = projectArg(args);
  } catch {
    dbPath = null;
  }
  const doctor = runDoctor(dbPath || null);
  const cat = catalogSummary();
  const docs = docsStats();
  const mods = listInstalledModules();
  const appExists = fs.existsSync(appHtmlPath());
  const lines = ['DOCTOR ROCKETBOT', ''];
  for (const c of doctor.checks) lines.push(`${c.ok ? 'OK  ' : 'FALLA'} ${c.name}: ${c.detail}`);
  lines.push('');
  lines.push(
    cat.missing
      ? 'Catalogo de comandos nativos: no configurado (opcional: define ROCKETBOT_HOME)'
      : `Catalogo de comandos nativos: ${cat.total} comandos en ${cat.groups.length} grupos`
  );
  lines.push(`Modulos externos instalados: ${mods.length} (${mods.map((m) => `${m.name}@${m.version || '?'}`).join(', ') || 'ninguno'})`);
  lines.push(
    docs.missing
      ? `Indice de documentacion: no generado (ejecuta npm run docs:crawl para poblar ${docs.file})`
      : `Indice de documentacion: ${docs.docs} articulos`
  );
  lines.push(`MCP App / Web UI (${APP_URI}): ${appExists ? 'lista' : 'falta compilar (' + appHtmlPath() + ')'}`);
  lines.push(`Ejecucion activa (lanzada por rb): ${isRunning() ? 'si' : 'no'}`);
  lines.push(`Config: ${CONFIG_PATH}`);
  if (dbPath) {
    const stats = dbStats(dbPath);
    const dupNote = stats.duplicates > 0 ? ` · ADVERTENCIA: ${stats.duplicates} fila(s) duplicada(s)` : '';
    lines.push(`Proyecto: ${dbPath} (${stats.robots} filas / ${stats.uniqueRobots} unicos, ${Math.round(stats.size / 1024)} KB${dupNote})`);
  }
  return textResult(lines.join('\n'));
}

function toolDiscoverProjects(args) {
  const extraRoots = Array.isArray(args.roots) ? args.roots : [];
  const projects = discoverProjects(extraRoots);
  const lines = [`Proyectos Rocketbot encontrados (${projects.length}):`, ''];
  for (const p of projects) {
    let statsStr = '';
    try {
      const st = dbStats(p.dbPath);
      statsStr = ` · ${st.robots} robots${st.duplicates ? ` (${st.duplicates} dup)` : ''}`;
    } catch {
      statsStr = '';
    }
    lines.push(`- [${p.source}] ${p.dbPath} (${Math.round(p.size / 1024)} KB${statsStr})`);
  }
  return textResult(lines.join('\n'), { structuredContent: { projects } });
}

function toolListRobots(args) {
  const dbPath = projectArg(args);
  const robots = listRobots(dbPath);
  const lines = [`Proyecto: ${dbPath}`, `Robots (filas): ${robots.length}`, ''];
  for (const r of robots) {
    const dup = r.isDuplicate ? ` [DUPLICADO x${r.duplicateCount}]` : '';
    lines.push(
      `- [#${r.id}] ${r.name}${dup}${r.description ? ` — ${r.description.slice(0, 110)}` : ''}` +
        `${r.version ? ` (v${r.version})` : ''} · ${Math.round((r.size || 0) / 1024)} KB`
    );
  }
  if (!robots.length) lines.push('(sin robots)');
  return textResult(lines.join('\n'));
}

function toolProjectInit(args) {
  const dbPath = projectArg(args);
  const depth = args.depth ?? 8;
  const maxRobots = args.maxRobots ?? 12;
  const models = loadModels(dbPath).filter((m) => m.model).map((m) => m.model);
  if (!models.length) return textResult(`El proyecto ${dbPath} no tiene robots legibles.`);

  const lint = lintRobots(models);
  const modules = new Map();
  const subrobotCalls = new Set();
  let totalCommands = 0;

  for (const m of models) {
    totalCommands += m.stats.commands;
    for (const mod of m.modules) modules.set(mod.name, mod.version || '');
    for (const s of m.subRobots) subrobotCalls.add(s);
  }

  const stats = dbStats(dbPath);
  const lines = [];
  lines.push('CONTEXTO DEL PROYECTO ROCKETBOT');
  lines.push(`ruta: ${dbPath}`);
  lines.push(
    `robots: ${models.length} (${stats.uniqueRobots} unicos${stats.duplicates ? `, ${stats.duplicates} duplicados` : ''}) · comandos: ${totalCommands} · subrobots referenciados: ${subrobotCalls.size}`
  );
  if (modules.size) lines.push(`modulos declarados: ${[...modules.entries()].map(([n, v]) => `${n}@${v}`).join(', ')}`);
  lines.push('');
  lines.push('MAPA DE FLUJOS');
  lines.push('='.repeat(60));
  const shown = models.slice(0, maxRobots);
  for (const model of shown) {
    lines.push('');
    lines.push(renderRobot(model, { maxDepth: depth }));
  }
  if (models.length > shown.length) {
    lines.push(`\n… ${models.length - shown.length} robots mas (usa rb_read_robot para el detalle).`);
  }
  lines.push('');
  lines.push('SALUD DEL FLUJO (lint)');
  lines.push('='.repeat(60));
  lines.push(summarizeFindings(lint, { limit: 30 }));
  lines.push('');
  lines.push('SIGUIENTE PASO');
  lines.push('- Lee un robot concreto con rb_read_robot(robot) o inspecciona un comando con rb_inspect_command.');
  lines.push('- Corrige hallazgos con rb_plan_patch (dry-run) y aplica con rb_apply_patch(confirm=true).');
  lines.push('- Abre la vista interactiva con rb_open_app.');
  return textResult(lines.join('\n'));
}

function toolReadRobot(args) {
  const dbPath = projectArg(args);
  const row = resolveRobotRow(dbPath, args.robot, args.rowId);
  if (!row) {
    const names = listRobots(dbPath).map((r) => `${r.name}(#${r.id})`);
    return errorResult(`No existe el robot "${args.robot ?? args.rowId}" en ${dbPath}. Disponibles: ${names.join(', ') || '(ninguno)'}`);
  }
  const model = buildRobotModel(row);
  const depth = args.depth ?? 12;
  const lines = [`Proyecto: ${dbPath} · Fila #${row.id}`, renderRobot(model, { maxDepth: depth, descriptions: true })];

  if (args.includeVars !== false && model.vars.length) {
    lines.push('');
    lines.push('VARIABLES');
    const rawVars = new Map((row.project?.project?.vars || []).map((v) => [v.name, v]));
    for (const v of model.vars) {
      const rv = rawVars.get(v.name) || {};
      const flags = [rv.constant ? 'CONST' : '', rv.disabled ? 'DISABLED' : ''].filter(Boolean).join(',');
      const dataStr = args.includeVarData && rv.data !== undefined && rv.data !== '' ? ` · data=${JSON.stringify(rv.data).slice(0, 60)}` : '';
      lines.push(
        `  {${v.name}} · ${v.type || 'string'} · ${v.category || 'sin categoria'}` +
          `${flags ? ` · [${flags}]` : ''}` +
          `${v.used ? '' : ' · NO USADA'}` +
          `${v.defaultValue !== '' && v.defaultValue !== undefined ? ` · default=${JSON.stringify(v.defaultValue).slice(0, 60)}` : ''}` +
          dataStr
      );
    }
  }
  if (model.modules.length) {
    lines.push('');
    lines.push(`MODULOS DECLARADOS: ${model.modules.map((m) => `${m.name}@${m.version || ''}`).join(', ')}`);
  }
  if (model.subRobots.length) {
    lines.push('');
    lines.push(`SUBROBOTS LLAMADOS: ${model.subRobots.join(', ')}`);
  }
  if (model.stats.commands > 0) {
    const flat = linearize(model);
    const risky = flat.filter((n) => n.risky);
    if (risky.length) {
      lines.push('');
      lines.push(`COMANDOS SIN MANEJO DE ERROR (${risky.length}):`);
      for (const n of risky.slice(0, 15)) lines.push(`  [${n.line}] ${n.title} (${n.group}) id=${n.id}`);
    }
  }
  return textResult(lines.join('\n'));
}

function toolInspectCommand(args) {
  const dbPath = projectArg(args);
  const row = resolveRobotRow(dbPath, args.robot, args.rowId);
  if (!row) return errorResult(`No existe el robot "${args.robot ?? args.rowId}" en ${dbPath}`);
  const proj = row.project?.project || {};

  if (args.section) {
    const sectionMap = {
      profile: proj.profile || {},
      modules: proj.modules || [],
      vars: proj.vars || [],
      expose: proj.expose || {},
      summary: {
        id: row.id,
        name: row.name,
        commandsCount: (proj.commands || []).length,
        varsCount: (proj.vars || []).length,
        modulesCount: (proj.modules || []).length,
        profile: proj.profile || {}
      }
    };
    if (!Object.prototype.hasOwnProperty.call(sectionMap, args.section)) {
      return errorResult(`Seccion invalida: ${args.section}. Usa: profile, modules, vars, expose, summary.`);
    }
    return textResult(JSON.stringify(sectionMap[args.section], null, 2));
  }

  if (!args.commandId && !args.line) {
    return errorResult('Indica commandId, line o section (profile|modules|vars|expose|summary).');
  }

  const target = args.commandId || args.line;
  const hit = locateCommand(proj.commands || [], target);
  if (!hit) return errorResult(`Comando no encontrado: ${target} en ${row.name}`);

  const node = { ...hit.node };
  if (!args.includeChildren) {
    node.children = Array.isArray(node.children) ? `[${node.children.length} comandos hijos]` : [];
    node.else = Array.isArray(node.else) ? `[${node.else.length} comandos else]` : [];
  }
  let parsedCommand = null;
  if (typeof hit.node.command === 'string' && hit.node.command.trim().startsWith('{')) {
    try {
      parsedCommand = JSON.parse(hit.node.command);
    } catch {
      parsedCommand = null;
    }
  }
  const out = { robot: row.name, rowId: row.id, indexInArray: hit.idx, node, ...(parsedCommand ? { parsedCommand } : {}) };
  return textResult(JSON.stringify(out, null, 2));
}

function toolSearch(args) {
  const dbPath = projectArg(args);
  const q = String(args.query || '').toLowerCase().trim();
  if (!q) return errorResult('Falta query');
  const limit = args.limit ?? 30;
  const models = loadModels(dbPath).filter((m) => m.model).map((m) => m.model);
  const hits = [];
  for (const model of models) {
    for (const node of linearize(model)) {
      const haystack = [node.title, node.detail, node.description, node.command, node.group, node.id]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (haystack.includes(q)) {
        hits.push({ robot: model.name, line: node.line, id: node.id, title: node.title, description: node.description, group: node.group });
      }
    }
    for (const v of model.vars) {
      if (v.name.toLowerCase().includes(q)) hits.push({ robot: model.name, line: null, id: null, title: `variable {${v.name}}`, description: v.category });
    }
  }
  const lines = [`Proyecto: ${dbPath}`, `Busqueda "${args.query}": ${hits.length} coincidencias`, ''];
  for (const h of hits.slice(0, limit)) {
    lines.push(`${h.robot}${h.line ? ` [${h.line}]` : ''} · ${h.title}${h.id ? ` (id=${h.id})` : ''}${h.description ? ` — ${h.description.slice(0, 90)}` : ''}`);
  }
  if (hits.length > limit) lines.push(`… ${hits.length - limit} mas`);
  return textResult(lines.join('\n'));
}

function toolLint(args) {
  const dbPath = projectArg(args);
  const models = loadModels(dbPath).filter((m) => m.model).map((m) => m.model);
  const result = lintRobots(models);
  let findings = result.findings;
  if (args.robot) findings = findings.filter((f) => f.robot.toLowerCase() === String(args.robot).toLowerCase());
  if (args.severity) findings = findings.filter((f) => f.severity === args.severity);
  if (args.rule) findings = findings.filter((f) => f.rule === args.rule);
  const filtered = { ...result, findings };
  const lines = [`Proyecto: ${dbPath}`, summarizeFindings(filtered, { limit: args.limit ?? 60 })];
  if (args.json) lines.push('', JSON.stringify(findings, null, 2));
  return textResult(lines.join('\n'));
}

function toolDiffRobots(args) {
  const dbA = projectArg({ project: args.projectA || args.project });
  const dbB = projectArg({ project: args.projectB || args.projectA || args.project });
  const rowA = resolveRobotRow(dbA, args.robotA, args.rowIdA);
  const rowB = resolveRobotRow(dbB, args.robotB || args.robotA, args.rowIdB);
  if (!rowA) return errorResult(`No existe robot A ("${args.robotA ?? args.rowIdA}") en ${dbA}`);
  if (!rowB) return errorResult(`No existe robot B ("${args.robotB ?? args.robotA ?? args.rowIdB}") en ${dbB}`);
  const res = diffRobots(rowA.project, rowB.project, {
    ignoreTelemetry: args.ignoreTelemetry !== false,
    ignoreVarData: Boolean(args.ignoreVarData)
  });
  const labelA = `${path.basename(dbA)}:${rowA.name}#${rowA.id}`;
  const labelB = `${path.basename(dbB)}:${rowB.name}#${rowB.id}`;
  return textResult(renderDiff(res, labelA, labelB, { limit: args.limit ?? 80 }));
}

function toolLogs(args) {
  const dbPath = projectArg(args);
  const result = readLogs(dbPath, {
    tail: args.tail ?? 120,
    robot: args.robot || null,
    includeStudioLogs: args.includeStudioLogs !== false
  });
  return textResult(renderLogs(result, { lines: args.tail ?? 40 }));
}

async function toolRun(args) {
  const dbPath = projectArg(args);
  const timeoutSec = Math.max(5, Math.min(Number(args.timeoutSec ?? 180), 900));
  const robot = args.robot;
  const exists = listRobots(dbPath).some((r) => r.name.toLowerCase() === String(robot).toLowerCase());
  if (!exists) return errorResult(`No existe el robot "${robot}" en ${dbPath}`);
  const result = await runRobot(dbPath, robot, {
    timeoutSec,
    noDebug: args.noDebug !== false,
    extraArgs: Array.isArray(args.extraArgs) ? args.extraArgs : []
  });
  const lines = [];
  lines.push(`Ejecucion de "${robot}" (${dbPath}): ${result.ok ? 'OK' : 'FALLO'}${result.timedOut ? ' (timeout)' : ''}`);
  lines.push(`exit=${result.exitCode} · ${result.durationMs} ms`);
  if (result.command) lines.push(`comando: ${result.command}`);
  if (result.error) lines.push(`error: ${result.error}`);
  if (result.stderrTail) lines.push('', 'STDERR (cola):', result.stderrTail.slice(-2500));
  if (result.stdoutTail) lines.push('', 'STDOUT (cola):', result.stdoutTail.slice(-1500));
  if (result.logErrors && result.logErrors.length) {
    lines.push('', 'ERRORES EN LOGS:');
    for (const e of result.logErrors.slice(-15)) lines.push(`  [${e.file}] ${e.text}`);
  }
  if (result.timedOut) lines.push('\nEl proceso siguio vivo y fue terminado por timeout.');
  return textResult(lines.join('\n'));
}

function toolStop(args) {
  const res = stopRobot({ force: Boolean(args.force) });
  return textResult(JSON.stringify(res, null, 2));
}

function toolPlanPatch(args) {
  const dbPath = projectArg(args);
  const row = resolveRobotRow(dbPath, args.robot, args.rowId);
  if (!row) return errorResult(`No existe el robot "${args.robot ?? args.rowId}" en ${dbPath}`);
  const plan = planPatch(row.project, args.operations || []);
  const lines = [`Plan de cambios para ${row.name} (#${row.id}) en ${dbPath} (sin escribir nada):`, ''];
  for (const c of plan.changes) {
    lines.push(`  ${c.path}: ${JSON.stringify(c.before)} -> ${JSON.stringify(c.after)}`);
  }
  if (!plan.changes.length) lines.push('  (sin cambios)');
  if (Object.keys(plan.createdIds).length) {
    lines.push('', `tempIds planificados: ${JSON.stringify(plan.createdIds)}`);
  }
  lines.push('', 'Si el usuario aprueba, llama rb_apply_patch con las mismas operations y confirm=true.');
  return textResult(lines.join('\n'));
}

function toolApplyPatch(args) {
  const dbPath = projectArg(args);
  const row = resolveRobotRow(dbPath, args.robot, args.rowId);
  if (!row) return errorResult(`No existe el robot "${args.robot ?? args.rowId}" en ${dbPath}`);
  const cfg = loadConfig();
  const label = `patch-${path.basename(path.dirname(dbPath))}`;
  if (!args.confirm) {
    const plan = planPatch(row.project, args.operations || []);
    return textResult(
      [
        'ESCRITURA BLOQUEADA: falta confirmacion explicita.',
        '',
        `Cambios propuestos para ${row.name} (#${row.id}) en ${dbPath}:`,
        ...plan.changes.map((c) => `  ${c.path}: ${JSON.stringify(c.before)} -> ${JSON.stringify(c.after)}`),
        '',
        'Muestra este diff al usuario. Si lo aprueba, repite rb_apply_patch con confirm=true.',
        `(Se guardara un backup en ${cfg.backupsDir} antes de escribir.)`
      ].join('\n')
    );
  }
  const res = applyPatch(dbPath, row, args.operations || [], {
    confirm: true,
    backupsDir: cfg.backupsDir,
    label
  });
  const lines = [
    `Cambios aplicados a ${res.robot} (#${res.rowId}) en ${dbPath}:`,
    ...res.changes.map((c) => `  ${c.path}: ${JSON.stringify(c.before)} -> ${JSON.stringify(c.after)}`),
    ...(Object.keys(res.createdIds).length ? ['', `createdIds: ${JSON.stringify(res.createdIds)}`] : []),
    '',
    `backup: ${res.backup}`,
    'Verifica con rb_read_robot y rb_lint.'
  ];
  return textResult(lines.join('\n'));
}

function toolCreateProject(args) {
  const target = dbPathFor(args.path);
  if (!args.confirm) {
    return textResult(
      `ESCRITURA BLOQUEADA: falta confirm=true.\nSe crearia un proyecto Rocketbot en ${target}${args.initialRobot ? ` con robot inicial "${args.initialRobot}"` : ''}.`
    );
  }
  const res = createProjectDb(target, {
    overwrite: Boolean(args.overwrite),
    initialRobot: args.initialRobot || null,
    description: args.description || ''
  });
  return textResult(`Proyecto creado: ${res.dbPath}${res.initialRobot ? ` (robot inicial: ${res.initialRobot})` : ''}`);
}

function toolCloneRobot(args) {
  const srcDb = projectArg({ project: args.project });
  const dstDb = args.targetProject ? projectArg({ project: args.targetProject }) : srcDb;
  if (!args.confirm) {
    return textResult(
      `ESCRITURA BLOQUEADA: falta confirm=true.\nSe clonaria "${args.sourceRobot}" desde ${srcDb} hacia ${dstDb} como "${args.newName}".`
    );
  }
  const cfg = loadConfig();
  const res = cloneRobot(srcDb, args.sourceRobot, args.newName, {
    targetProjectOrDb: dstDb,
    description: args.description,
    backupsDir: cfg.backupsDir,
    label: `clone-${path.basename(path.dirname(dstDb))}`
  });
  return textResult(`Robot clonado: ${res.robot} (#${res.id}, ${res.bytes} bytes) en ${dstDb}\nbackup: ${res.backup}`);
}

function toolRenameRobot(args) {
  const dbPath = projectArg(args);
  if (!args.confirm) {
    return textResult(
      `ESCRITURA BLOQUEADA: falta confirm=true.\nSe renombraria "${args.robot ?? '#' + args.rowId}" a "${args.newName}" en ${dbPath}.`
    );
  }
  const cfg = loadConfig();
  const res = renameRobot(dbPath, args.robot, args.newName, {
    rowId: args.rowId ?? null,
    backupsDir: cfg.backupsDir,
    label: `rename-${path.basename(path.dirname(dbPath))}`
  });
  return textResult(`Robot renombrado (#${res.id}): ${res.from} -> ${res.to}\nbackup: ${res.backup}`);
}

function toolDeleteRobotRow(args) {
  const dbPath = projectArg(args);
  const existing = readRobotById(dbPath, args.rowId);
  if (!existing) return errorResult(`No existe fila con id=${args.rowId} en ${dbPath}`);
  if (!args.confirm) {
    return textResult(
      `ESCRITURA BLOQUEADA: falta confirm=true.\nSe borraria SOLO la fila #${existing.id} ("${existing.name}") en ${dbPath}.`
    );
  }
  const cfg = loadConfig();
  const res = deleteRobotRow(dbPath, args.rowId, {
    backupsDir: cfg.backupsDir,
    label: `delrow-${path.basename(path.dirname(dbPath))}`
  });
  return textResult(`Fila borrada: #${res.id} ("${res.robot}") en ${dbPath}\nbackup: ${res.backup}`);
}

function toolDedupeRobots(args) {
  const dbPath = projectArg(args);
  const keep = args.keep === 'oldest' ? 'oldest' : 'latest';
  const cfg = loadConfig();
  const res = dedupeRobots(dbPath, {
    keep,
    confirm: Boolean(args.confirm),
    backupsDir: cfg.backupsDir,
    label: `dedupe-${path.basename(path.dirname(dbPath))}`
  });
  if (res.totalDuplicates === 0) return textResult(`Sin duplicados en ${dbPath}.`);
  const lines = [
    res.dryRun
      ? `DRY-RUN deduplicacion en ${dbPath} (keep=${keep}, falta confirm=true):`
      : `Duplicados eliminados en ${dbPath} (keep=${keep}):`,
    '',
    `Conservar (${res.kept.length}): ${res.kept.map((r) => `${r.name}#${r.id}`).join(', ')}`,
    `${res.dryRun ? 'A eliminar' : 'Eliminados'} (${res.toDelete.length}): ${res.toDelete.map((r) => `${r.name}#${r.id}`).join(', ')}`
  ];
  if (res.backup) lines.push('', `backup: ${res.backup}`);
  return textResult(lines.join('\n'));
}

function toolListBackups(args) {
  const cfg = loadConfig();
  const backupsDir = cfg.backupsDir;
  if (!fs.existsSync(backupsDir)) return textResult(`Sin backups en ${backupsDir}`);
  const files = fs
    .readdirSync(backupsDir)
    .filter((f) => f.endsWith('.db'))
    .map((f) => {
      const st = fs.statSync(path.join(backupsDir, f));
      return { file: f, path: path.join(backupsDir, f), size: st.size, mtime: st.mtime.toISOString() };
    })
    .sort((a, b) => (a.mtime < b.mtime ? 1 : -1));
  const lines = [`Backups (${files.length}) en ${backupsDir}:`];
  for (const f of files.slice(0, args.limit ?? 20)) lines.push(`  ${f.mtime} · ${Math.round(f.size / 1024)} KB · ${f.path}`);
  return textResult(lines.join('\n'));
}

function toolRestoreBackup(args) {
  const dbPath = projectArg(args);
  if (!args.backup) return errorResult('Falta backup (ruta absoluta)');
  const res = restoreBackup(dbPath, args.backup, { confirm: Boolean(args.confirm) });
  return textResult(
    args.confirm
      ? `Restaurado ${res.restored} -> ${res.target}\ncopia del estado anterior: ${res.safetyCopy}`
      : `ESCRITURA BLOQUEADA: confirma para restaurar ${args.backup} sobre ${dbPath}.`
  );
}

function toolSearchCommands(args) {
  const results = searchCatalog(args.query, { limit: args.limit ?? 8, group: args.group || null });
  const modResults = args.includeModules !== false ? searchModuleCommands(args.query, { limit: args.limit ?? 6 }) : [];
  if (!results.length && !modResults.length) return textResult(`Sin resultados para "${args.query}".`);
  const lines = [`Comandos nativos (${results.length}) para "${args.query}":`, ''];
  for (const c of results) {
    lines.push(`${c.group} · ${c.title} (${c.name})`);
    if (c.description) lines.push(`   ${c.description.slice(0, 160)}`);
    if (c.params.length) lines.push(`   params: ${c.params.map((p) => p.name).join(', ')}`);
  }
  if (modResults.length) {
    lines.push('', `Comandos de modulos instalados (${modResults.length}):`, '');
    for (const m of modResults) {
      lines.push(`[modulo ${m.moduleName}] ${m.title} (${m.command})`);
      if (m.description) lines.push(`   ${m.description.slice(0, 160)}`);
      if (m.inputs.length) lines.push(`   inputs: ${m.inputs.map((i) => i.id).join(', ')}`);
    }
  }
  lines.push('', 'Usa rb_command("<titulo o name>") o rb_modules(module="<nombre>") para el detalle completo.');
  return textResult(lines.join('\n'));
}

function toolCommand(args) {
  return textResult(renderCommand(commandInfo(args.name)));
}

function toolCatalog() {
  const cat = catalogSummary();
  const mods = listInstalledModules();
  const lines = [
    cat.missing
      ? 'Catalogo nativo no disponible: define ROCKETBOT_HOME o installDir en studio/config.json.'
      : `Catalogo de comandos nativos Rocketbot (${cat.language}): ${cat.total} comandos`,
    ''
  ];
  for (const g of cat.groups) lines.push(`  ${g.name}: ${g.count}`);
  if (mods.length) {
    lines.push('', `Modulos externos instalados (${mods.length}):`);
    for (const m of mods) lines.push(`  ${m.name} (v${m.version || '?'}): ${m.commandCount} comandos`);
  }
  return textResult(lines.join('\n'));
}

function toolModules(args) {
  if (args.module) {
    const mod = inspectModule(args.module);
    if (!mod) {
      const avail = listInstalledModules().map((m) => m.name).join(', ');
      return errorResult(`Modulo "${args.module}" no encontrado. Instalados: ${avail || '(ninguno)'}`);
    }
    return textResult(renderModuleDetail(mod));
  }
  const mods = listInstalledModules();
  const lines = [`Modulos instalados en Rocketbot Studio (${mods.length}):`, ''];
  for (const m of mods) {
    const warn = m.warnings.length ? ` · [! ${m.warnings.length} aviso(s) binario]` : '';
    lines.push(`- ${m.name} (v${m.version || '?'}) · ${m.commandCount} comandos — ${m.description.slice(0, 110)}${warn}`);
  }
  if (!mods.length) lines.push('(ninguno detectado; define ROCKETBOT_HOME si tienes Studio instalado)');
  lines.push('', 'Usa rb_modules(module="<nombre>") para ver todos sus comandos y parametros JSON.');
  return textResult(lines.join('\n'));
}

function toolSearchModuleCommands(args) {
  const hits = searchModuleCommands(args.query || '', { module: args.module || null, limit: args.limit ?? 15 });
  if (!hits.length) return textResult(`Sin comandos de modulos para "${args.query || ''}".`);
  const lines = [`Comandos de modulos (${hits.length}):`, ''];
  for (const h of hits) {
    lines.push(`- ${h.moduleName}.${h.command} — ${h.title}`);
    if (h.description) lines.push(`  ${h.description.slice(0, 150)}`);
    if (h.inputs.length) lines.push(`  inputs: ${h.inputs.map((i) => `${i.id}(${i.type})`).join(', ')}`);
  }
  return textResult(lines.join('\n'));
}

async function toolStudioStatus(args) {
  const st = await studioStatus({ port: args.port || null });
  return textResult(JSON.stringify(st, null, 2));
}

async function toolStudioCommands(args) {
  try {
    const res = await studioCommands({
      port: args.port || null,
      lang: args.lang || 'es',
      query: args.query || '',
      limit: args.limit ?? 15,
      includeRaw: Boolean(args.includeRaw)
    });
    return textResult(JSON.stringify(res, null, 2));
  } catch (err) {
    return errorResult(`No se pudo consultar Studio local: ${err.message}. Asegurate de tener rocketbot.exe abierto.`);
  }
}

function toolDocsSearch(args) {
  const res = searchDocs(args.query, { limit: args.limit ?? 6 });
  if (res.missing) {
    return textResult(
      `El indice de documentacion aun no existe (${res.file}).\nUsa rb_docs_refresh o npm run docs:crawl.`
    );
  }
  if (!res.results.length) return textResult(`Sin resultados en la documentacion para "${args.query}".`);
  const lines = [`Documentacion (${res.total} coincidencias, ${res.docs} articulos indexados):`, ''];
  for (const r of res.results) {
    lines.push(`## ${r.title}${r.category ? ` (${r.category})` : ''}`);
    lines.push(r.url);
    lines.push(r.snippet.replace(/\n/g, ' '));
    lines.push('');
  }
  return textResult(lines.join('\n'));
}

async function toolDocsRefresh(args) {
  const script = path.join(ROOT, 'tools', 'docs-crawl.js');
  const cliArgs = [script];
  if (args.limit) cliArgs.push(`--limit=${Number(args.limit)}`);
  if (args.concurrency) cliArgs.push(`--concurrency=${Number(args.concurrency)}`);
  return new Promise((resolve) => {
    const child = spawn(process.execPath, cliArgs, { cwd: ROOT, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill();
      resolve(errorResult(`Timeout refrescando docs.\n${out}\n${err}`));
    }, 300000);
    child.stdout.on('data', (c) => (out += c.toString('utf8')));
    child.stderr.on('data', (c) => (err += c.toString('utf8')));
    child.on('close', (code) => {
      clearTimeout(timer);
      clearDocsCache();
      if (code === 0) resolve(textResult(`Indice de docs actualizado:\n${out.trim()}`));
      else resolve(errorResult(`docs-crawl fallo (code=${code}):\n${out}\n${err}`));
    });
  });
}

function compactTree(nodes, depth = 0, maxDepth = 10) {
  if (!Array.isArray(nodes) || depth > maxDepth) return [];
  return nodes.map((n) => {
    let parsedCmd = null;
    if (typeof n.command === 'string' && n.command.trim().startsWith('{')) {
      try {
        parsedCmd = JSON.parse(n.command);
      } catch {
        parsedCmd = null;
      }
    }
    return {
      id: n.id || '',
      line: String(n.line ?? ''),
      father: n.father || '',
      group: n.group || '',
      module: n.module || parsedCmd?.module || '',
      moduleName: parsedCmd?.module_name || '',
      subRobot: n.father === 'execRocketBotDB' && typeof n.command === 'string' ? n.command.trim() : '',
      description: n.description || '',
      commandPreview: typeof n.command === 'string' ? n.command.slice(0, 180) : '',
      stop_onerror: Boolean(n.stop_onerror),
      run_onerror: Boolean(n.run_onerror),
      run_when: n.run_when ?? 'True',
      var: n.var || '',
      getvar: n.getvar || '',
      children: compactTree(n.children || [], depth + 1, maxDepth),
      elseBranch: compactTree(n.else || [], depth + 1, maxDepth)
    };
  });
}

function toolOpenApp(args) {
  const projects = discoverProjects();
  let selectedDb = null;
  if (args.project) {
    try {
      selectedDb = projectArg(args);
    } catch {
      selectedDb = null;
    }
  }
  if (!selectedDb && projects.length) {
    selectedDb = projects[0].dbPath;
  }

  let initialRobots = [];
  if (selectedDb) {
    try {
      initialRobots = listRobots(selectedDb).map((r) => ({
        id: r.id,
        name: r.name,
        description: r.description,
        size: r.size,
        isDuplicate: r.isDuplicate,
        duplicateCount: r.duplicateCount
      }));
    } catch {
      initialRobots = [];
    }
  }

  const selectedRobot = args.robot || (initialRobots[0]?.name ?? null);
  const tab = args.tab || 'flow';
  const structuredContent = {
    selectedProject: selectedDb,
    selectedRobot,
    tab,
    projects: projects.slice(0, 30),
    robots: initialRobots,
    stats: {
      catalogCommands: catalogSummary().total,
      installedModules: listInstalledModules().length,
      docsIndexed: docsStats().docs || 0
    }
  };
  return textResult(
    `Rocketbot Studio Inspector abierto (${selectedDb || 'sin proyecto'}, robot: ${selectedRobot || 'ninguno'}, ${initialRobots.length} robots).`,
    { structuredContent }
  );
}

function toolAppBootstrap() {
  const projects = discoverProjects();
  const mods = listInstalledModules().map((m) => ({
    name: m.name,
    version: m.version,
    title: m.title,
    description: m.description,
    commandCount: m.commandCount,
    warnings: m.warnings,
    commands: m.commands
  }));
  const cat = catalogSummary();
  const docs = docsStats();
  const inboxUrl = process.env.ROCKETDEBUG_INBOX_URL || null;
  return textResult('ok', {
    structuredContent: {
      projects,
      modules: mods,
      catalog: cat,
      docs,
      inboxUrl
    }
  });
}

function toolAppProject(args) {
  const dbPath = projectArg(args);
  const loaded = loadModels(dbPath);
  const models = loaded.filter((m) => m.model).map((m) => m.model);
  const byRowId = new Map(loaded.map((m) => [m.row.id, m.model]));
  const robots = listRobots(dbPath).map((r) => {
    const model = byRowId.get(r.id);
    return {
      ...r,
      commandCount: model?.stats?.commands ?? 0,
      subRobots: model?.subRobots ?? []
    };
  });
  const lint = lintRobots(models);
  const logs = readLogs(dbPath, { tail: 80, includeStudioLogs: true });
  const stats = dbStats(dbPath);
  const cfg = loadConfig();
  let backups = [];
  if (fs.existsSync(cfg.backupsDir)) {
    backups = fs
      .readdirSync(cfg.backupsDir)
      .filter((f) => f.endsWith('.db'))
      .map((f) => {
        const full = path.join(cfg.backupsDir, f);
        const st = fs.statSync(full);
        return { file: f, path: full, size: st.size, mtime: st.mtime.toISOString() };
      })
      .sort((a, b) => (a.mtime < b.mtime ? 1 : -1))
      .slice(0, 25);
  }
  return textResult('ok', {
    structuredContent: {
      dbPath,
      stats,
      robots,
      lint: {
        score: lint.score,
        counts: lint.counts,
        findings: lint.findings.slice(0, 400),
        guides: LINT_GUIDES
      },
      logs: {
        files: logs.files.slice(0, 12),
        errorLines: logs.errorLines.slice(-40),
        entries: logs.entries.slice(-60)
      },
      backups
    }
  });
}

function toolAppRobot(args) {
  const dbPath = projectArg(args);
  const row = resolveRobotRow(dbPath, args.robot, args.rowId);
  if (!row) return errorResult(`No existe el robot "${args.robot ?? args.rowId}"`);
  const model = buildRobotModel(row);
  const proj = row.project?.project || {};
  const usedSet = new Set(model.vars.filter((v) => v.used).map((v) => v.name));
  const vars = (proj.vars || []).map((v) => ({
    name: v.name,
    type: v.type || 'string',
    category: v.category || '',
    data: v.data ?? '',
    defaultValue: v.defaultValue ?? '',
    constant: Boolean(v.constant),
    disabled: Boolean(v.disabled),
    used: usedSet.has(v.name)
  }));
  return textResult('ok', {
    structuredContent: {
      dbPath,
      rowId: row.id,
      name: row.name,
      profile: proj.profile || {},
      modules: proj.modules || [],
      subRobots: model.subRobots,
      stats: model.stats,
      vars,
      tree: compactTree(proj.commands || [], 0, 12)
    }
  });
}

function toolAppCommandDetail(args) {
  const dbPath = projectArg(args);
  const row = resolveRobotRow(dbPath, args.robot, args.rowId);
  if (!row) return errorResult(`No existe el robot "${args.robot ?? args.rowId}"`);
  const hit = locateCommand(row.project?.project?.commands || [], args.commandId || args.line);
  if (!hit) return errorResult(`Comando no encontrado: ${args.commandId || args.line}`);
  const node = { ...hit.node };
  node.children = Array.isArray(node.children) ? `[${node.children.length} hijos]` : [];
  node.else = Array.isArray(node.else) ? `[${node.else.length} else]` : [];
  let parsedCommand = null;
  if (typeof hit.node.command === 'string' && hit.node.command.trim().startsWith('{')) {
    try {
      parsedCommand = JSON.parse(hit.node.command);
    } catch {
      parsedCommand = null;
    }
  }
  return textResult('ok', { structuredContent: { node, parsedCommand } });
}

function toolAppSearch(args) {
  const q = String(args.query || '').trim();
  const kind = args.kind || 'all';
  const out = {};
  if (kind === 'all' || kind === 'commands') {
    out.commands = q ? searchCatalog(q, { limit: 25, group: args.group || null }) : [];
    out.moduleCommands = searchModuleCommands(q, { limit: 25 });
  }
  if (kind === 'all' || kind === 'docs') {
    const d = q ? searchDocs(q, { limit: 12 }) : { results: [], total: 0, docs: docsStats().docs || 0 };
    out.docs = d.results || [];
    out.docsTotal = d.total || 0;
  }
  return textResult('ok', { structuredContent: out });
}

function toolAppPlanPatch(args) {
  const dbPath = projectArg(args);
  const row = resolveRobotRow(dbPath, args.robot, args.rowId);
  if (!row) return errorResult(`No existe el robot "${args.robot ?? args.rowId}"`);
  const plan = planPatch(row.project, args.operations || []);
  return textResult('ok', {
    structuredContent: {
      dbPath,
      robot: row.name,
      rowId: row.id,
      changes: plan.changes,
      createdIds: plan.createdIds
    }
  });
}

const PROJ = {
  type: 'string',
  description: 'Ruta a una carpeta con robot.db O ruta directa a cualquier archivo .db de Rocketbot. Si se omite usa la configurada.'
};

const PATCH_OP_SCHEMA = {
  type: 'object',
  properties: {
    op: {
      type: 'string',
      enum: [
        'set-description',
        'set-flags',
        'update-command',
        'update-module-params',
        'delete-command',
        'insert-module',
        'insert-command',
        'move-command',
        'renumber-tree',
        'add-variable',
        'update-variable',
        'delete-variable',
        'set-variable-default',
        'add-module',
        'remove-module',
        'set-modules',
        'set-profile',
        'set-expose'
      ],
      description: 'Tipo de operacion de parcheo.'
    },
    commandId: { type: 'string', description: 'UUID del comando, numero de linea (ej. "12.1") o referencia "@tempId".' },
    parentId: { type: 'string', description: 'UUID, linea o "@tempId" del comando contenedor (if/for/trycatch/while).' },
    branch: { type: 'string', enum: ['children', 'else'], description: 'Rama destino dentro del contenedor.' },
    targetParentId: { type: ['string', 'null'], description: 'Para move-command: padre destino ("root"/null para raiz).' },
    targetBranch: { type: 'string', enum: ['children', 'else'], description: 'Para move-command: rama destino.' },
    tempId: { type: 'string', description: 'Alias temporal para referenciar el comando recien creado con "@alias" en ops posteriores.' },
    index: { type: 'number', description: 'Indice 0-based donde insertar.' },
    toIndex: { type: 'number', description: 'Indice 0-based destino en move-command.' },
    text: { type: 'string' },
    flags: { type: 'object', additionalProperties: true },
    fields: { type: 'object', additionalProperties: true },
    mergeCommand: { type: 'boolean' },
    params: { type: 'object', additionalProperties: true },
    father: { type: 'string' },
    group: { type: 'string' },
    command: { description: 'Payload string o JSON del comando o modulo.' },
    description: { type: 'string' },
    name: { type: 'string' },
    newName: { type: 'string' },
    value: {},
    data: {},
    defaultValue: {},
    type: { type: 'string' },
    category: { type: 'string' },
    constant: { type: 'boolean' },
    disabled: { type: 'boolean' },
    version: { type: 'string' },
    modules: { type: 'array', items: {} }
  },
  required: ['op'],
  additionalProperties: true
};

const APP_PANE_META = {
  ui: { resourceUri: APP_URI },
  'com.google.antigravity/ui': {
    entrypoints: [
      { type: 'aux_pane', title: 'Rocketbot Studio' },
      { type: 'global', title: 'Rocketbot Studio' }
    ]
  }
};

const APP_ONLY_META = {
  ui: { visibility: ['app'] }
};

export const TOOLS = [
  {
    name: 'rb_open_app',
    title: 'Rocketbot Studio Inspector',
    description:
      'Abre la interfaz visual interactiva (MCP App) de Rocketbot Studio: arbol de flujos, variables, lint, modulos instalados, catalogo de comandos, busqueda de docs.rocketbot.com, logs y backups.',
    _meta: APP_PANE_META,
    inputSchema: {
      type: 'object',
      properties: {
        project: PROJ,
        robot: { type: 'string', description: 'Robot a abrir inicialmente (opcional).' },
        tab: { type: 'string', enum: ['flow', 'vars', 'lint', 'modules', 'docs', 'logs'], description: 'Pestana inicial (default flow).' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'rb_doctor',
    description:
      'Comprueba el entorno: rocketbot.exe, config, catalogo de comandos, modulos instalados, indice de docs, UI MCP App, proyecto y ejecucion activa.',
    inputSchema: { type: 'object', properties: { project: PROJ }, additionalProperties: false }
  },
  {
    name: 'rb_discover_projects',
    description: 'Descubre automaticamente proyectos y archivos .db de Rocketbot en config.json y el workspace.',
    inputSchema: {
      type: 'object',
      properties: {
        roots: { type: 'array', items: { type: 'string' }, description: 'Directorios adicionales donde buscar .db.' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'rb_list_robots',
    description: 'Lista todas las filas de robots en el proyecto (.db) mostrando id, nombre, alertas de duplicados, descripcion, version y tamano.',
    inputSchema: { type: 'object', properties: { project: PROJ }, additionalProperties: false }
  },
  {
    name: 'rb_project_init',
    description:
      'INIT: entrega el contexto completo del proyecto en una sola llamada: resumen, mapa jerarquico de cada robot con lineas de ejecucion, subrobots, variables, modulos y resumen del linter.',
    inputSchema: {
      type: 'object',
      properties: {
        project: PROJ,
        depth: { type: 'number', description: 'Profundidad maxima del arbol por robot (default 8).' },
        maxRobots: { type: 'number', description: 'Maximo de robots a mapear (default 12).' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'rb_read_robot',
    description:
      'Lee un robot completo: arbol de comandos con lineas, descripciones, flags, variables, modulos declarados, subrobots y comandos riesgosos. Acepta nombre o rowId.',
    inputSchema: {
      type: 'object',
      properties: {
        robot: { type: 'string', description: 'Nombre exacto del robot (o id numerico).' },
        rowId: { type: 'number', description: 'ID exacto de la fila en la tabla bots (opcional, util si hay duplicados).' },
        project: PROJ,
        depth: { type: 'number', description: 'Profundidad maxima (default 12).' },
        includeVars: { type: 'boolean', description: 'Incluir tabla de variables (default true).' },
        includeVarData: { type: 'boolean', description: 'Incluir tambien el campo data actual de cada variable (default false).' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'rb_inspect_command',
    description:
      'Inspecciona el JSON exacto de un comando (por UUID o numero de linea como "12.1") o una seccion completa del robot (profile, modules, vars, expose, summary).',
    inputSchema: {
      type: 'object',
      properties: {
        robot: { type: 'string', description: 'Nombre del robot.' },
        rowId: { type: 'number', description: 'ID de fila opcional.' },
        project: PROJ,
        commandId: { type: 'string', description: 'UUID exacto del comando.' },
        line: { type: 'string', description: 'Linea del comando (ej. "4" o "16.2").' },
        section: { type: 'string', enum: ['profile', 'modules', 'vars', 'expose', 'summary'], description: 'Seccion del proyecto a inspeccionar.' },
        includeChildren: { type: 'boolean', description: 'Incluir el JSON completo de hijos/else (default false).' }
      },
      required: ['robot'],
      additionalProperties: false
    }
  },
  {
    name: 'rb_search',
    description: 'Busca texto en comandos, IDs, descripciones, variables y modulos de todos los robots del proyecto.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Texto a buscar (case-insensitive).' },
        project: PROJ,
        limit: { type: 'number', description: 'Maximo de coincidencias (default 30).' }
      },
      required: ['query'],
      additionalProperties: false
    }
  },
  {
    name: 'rb_lint',
    description:
      'Analiza buenas practicas y riesgos del flujo: subrobots inexistentes, try/catch vacio o sin log, comandos riesgosos sin manejo de error, secretos literales, esperas fijas, variables sin usar, modulos no declarados.',
    inputSchema: {
      type: 'object',
      properties: {
        project: PROJ,
        robot: { type: 'string', description: 'Limitar a un robot.' },
        severity: { type: 'string', enum: ['error', 'warn', 'info'], description: 'Limitar a una severidad.' },
        rule: { type: 'string', description: 'Limitar a una regla (p. ej. missing-subrobot).' },
        limit: { type: 'number' },
        json: { type: 'boolean', description: 'Incluir hallazgos en JSON.' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'rb_diff_robots',
    description:
      'Compara dos robots campo a campo (profile, modules, vars y comandos) dentro del mismo .db o entre dos .db distintos. Por defecto ignora telemetria (time/extra).',
    inputSchema: {
      type: 'object',
      properties: {
        project: PROJ,
        projectA: PROJ,
        projectB: PROJ,
        robotA: { type: 'string', description: 'Nombre del robot A.' },
        robotB: { type: 'string', description: 'Nombre del robot B (default: igual que robotA).' },
        rowIdA: { type: 'number' },
        rowIdB: { type: 'number' },
        ignoreTelemetry: { type: 'boolean', description: 'Ignorar time/extra/screenshot (default true).' },
        ignoreVarData: { type: 'boolean', description: 'Ignorar el campo data de las variables (default false).' },
        limit: { type: 'number', description: 'Maximo de diferencias a mostrar (default 80).' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'rb_logs',
    description: 'Lee logs del proyecto (logs/, logs_bot/, screenshot/) y de Rocketbot Studio (<installDir>/logs).',
    inputSchema: {
      type: 'object',
      properties: {
        project: PROJ,
        robot: { type: 'string', description: 'Filtrar archivos/lineas que mencionen el robot.' },
        tail: { type: 'number', description: 'Lineas por archivo (default 120).' },
        includeStudioLogs: { type: 'boolean', description: 'Incluir logs globales de la instalacion de Studio (default true).' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'rb_run_robot',
    description:
      'Ejecuta un robot con el CLI de Rocketbot (rocketbot.exe -start=<robot> -db=<path.db> --no-debug) con timeout y captura de salida/logs.',
    inputSchema: {
      type: 'object',
      properties: {
        robot: { type: 'string' },
        project: PROJ,
        timeoutSec: { type: 'number', description: 'Timeout en segundos (5-900, default 180).' },
        noDebug: { type: 'boolean', description: 'Pasar --no-debug (default true).' },
        extraArgs: { type: 'array', items: { type: 'string' }, description: 'Argumentos CLI adicionales.' }
      },
      required: ['robot'],
      additionalProperties: false
    }
  },
  {
    name: 'rb_stop_robot',
    description: 'Detiene la ejecucion lanzada por rb. Con force=true tambien mata cualquier rocketbot.exe.',
    inputSchema: {
      type: 'object',
      properties: { force: { type: 'boolean', description: 'Matar tambien procesos no lanzados por rb.' } },
      additionalProperties: false
    }
  },
  {
    name: 'rb_plan_patch',
    description:
      'Calcula un parche sobre el .db SIN escribir. Soporta 18 operaciones (comandos nativos, modulos, variables, project.modules, profile, expose, move entre bloques, tempId y renumeracion automatica). Devuelve diff antes->despues.',
    inputSchema: {
      type: 'object',
      properties: {
        robot: { type: 'string' },
        rowId: { type: 'number', description: 'ID exacto de fila si hay duplicados.' },
        project: PROJ,
        operations: { type: 'array', description: 'Lista de operaciones.', items: PATCH_OP_SCHEMA }
      },
      required: ['robot', 'operations'],
      additionalProperties: false
    }
  },
  {
    name: 'rb_apply_patch',
    description:
      'Aplica un parche al .db con backup automatico previo. Solo escribe con confirm=true tras mostrar el diff al usuario.',
    inputSchema: {
      type: 'object',
      properties: {
        robot: { type: 'string' },
        rowId: { type: 'number', description: 'ID exacto de fila si hay duplicados.' },
        project: PROJ,
        operations: { type: 'array', items: PATCH_OP_SCHEMA },
        confirm: { type: 'boolean', description: 'Debe ser true tras aprobacion explicita del usuario.' }
      },
      required: ['robot', 'operations', 'confirm'],
      additionalProperties: false
    }
  },
  {
    name: 'rb_create_project',
    description: 'Crea un archivo .db de proyecto Rocketbot nuevo con la tabla bots (y robot inicial opcional). Requiere confirm=true.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Carpeta destino (crea robot.db dentro) o ruta directa a archivo .db.' },
        initialRobot: { type: 'string', description: 'Nombre opcional del primer robot vacio.' },
        description: { type: 'string' },
        overwrite: { type: 'boolean', description: 'Sobrescribir si ya existe (default false).' },
        confirm: { type: 'boolean' }
      },
      required: ['path', 'confirm'],
      additionalProperties: false
    }
  },
  {
    name: 'rb_create_robot',
    description: 'Crea un robot NUEVO (vacio) en el proyecto. Requiere confirm=true y crea backup automatico.',
    inputSchema: {
      type: 'object',
      properties: {
        project: PROJ,
        name: { type: 'string', description: 'Nombre del robot nuevo (sin espacios ni caracteres especiales).' },
        description: { type: 'string', description: 'Descripcion del robot.' },
        confirm: { type: 'boolean', description: 'Debe ser true.' }
      },
      required: ['name', 'confirm'],
      additionalProperties: false
    }
  },
  {
    name: 'rb_clone_robot',
    description: 'Clona un robot existente dentro del mismo .db o hacia otro .db destino. Requiere confirm=true y crea backup.',
    inputSchema: {
      type: 'object',
      properties: {
        project: PROJ,
        targetProject: PROJ,
        sourceRobot: { type: 'string', description: 'Nombre o id del robot origen.' },
        newName: { type: 'string', description: 'Nombre del robot clonado.' },
        description: { type: 'string', description: 'Descripcion nueva opcional.' },
        confirm: { type: 'boolean' }
      },
      required: ['sourceRobot', 'newName', 'confirm'],
      additionalProperties: false
    }
  },
  {
    name: 'rb_rename_robot',
    description: 'Renombra un robot (columna name y profile.name). Requiere confirm=true y crea backup.',
    inputSchema: {
      type: 'object',
      properties: {
        project: PROJ,
        robot: { type: 'string', description: 'Nombre actual del robot.' },
        rowId: { type: 'number', description: 'ID de fila exacto opcional.' },
        newName: { type: 'string', description: 'Nuevo nombre del robot.' },
        confirm: { type: 'boolean' }
      },
      required: ['newName', 'confirm'],
      additionalProperties: false
    }
  },
  {
    name: 'rb_delete_robot',
    description: 'Borra un robot por nombre (todas las filas con ese nombre). Requiere confirm=true y crea backup.',
    inputSchema: {
      type: 'object',
      properties: {
        project: PROJ,
        name: { type: 'string' },
        confirm: { type: 'boolean' }
      },
      required: ['name', 'confirm'],
      additionalProperties: false
    }
  },
  {
    name: 'rb_delete_robot_row',
    description: 'Borra EXACTAMENTE UNA fila de la tabla bots por su id numerico (seguro para quitar duplicados sin borrar la copia buena). Requiere confirm=true y crea backup.',
    inputSchema: {
      type: 'object',
      properties: {
        project: PROJ,
        rowId: { type: 'number', description: 'ID de la fila a borrar (obtenido de rb_list_robots).' },
        confirm: { type: 'boolean' }
      },
      required: ['rowId', 'confirm'],
      additionalProperties: false
    }
  },
  {
    name: 'rb_dedupe_robots',
    description: 'Detecta y limpia filas duplicadas por nombre en un .db conservando la copia mas reciente (latest) o mas antigua (oldest). Sin confirm=true solo hace dry-run.',
    inputSchema: {
      type: 'object',
      properties: {
        project: PROJ,
        keep: { type: 'string', enum: ['latest', 'oldest'], description: 'Cual copia conservar (default latest).' },
        confirm: { type: 'boolean', description: 'false/omitido = dry-run; true = aplica con backup.' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'rb_list_backups',
    description: 'Lista los backups de .db guardados por rb.',
    inputSchema: { type: 'object', properties: { limit: { type: 'number' } }, additionalProperties: false }
  },
  {
    name: 'rb_restore_backup',
    description: 'Restaura un backup sobre el .db del proyecto. Requiere confirm=true y guarda copia del estado actual.',
    inputSchema: {
      type: 'object',
      properties: { backup: { type: 'string', description: 'Ruta absoluta del backup.' }, project: PROJ, confirm: { type: 'boolean' } },
      required: ['backup', 'confirm'],
      additionalProperties: false
    }
  },
  {
    name: 'rb_search_commands',
    description: 'Busca comandos de Rocketbot en el catalogo nativo de Studio y opcionalmente en los modulos externos instalados.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        group: { type: 'string', description: 'Filtrar comandos nativos por grupo (web, excel, email...).' },
        includeModules: { type: 'boolean', description: 'Incluir comandos de modulos externos instalados (default true).' },
        limit: { type: 'number' }
      },
      required: ['query'],
      additionalProperties: false
    }
  },
  {
    name: 'rb_command',
    description: 'Ficha completa de un comando nativo de Rocketbot: parametros, tipos, requeridos, retornos, opciones, descripcion larga y video.',
    inputSchema: {
      type: 'object',
      properties: { name: { type: 'string', description: 'Titulo o name del comando.' } },
      required: ['name'],
      additionalProperties: false
    }
  },
  {
    name: 'rb_catalog',
    description: 'Resumen del catalogo de comandos nativos por grupo y lista resumida de modulos externos instalados.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'rb_modules',
    description: 'Lista todos los modulos externos instalados en Studio (<installDir>/modules) o muestra la ficha completa de un modulo con todos sus comandos, inputs JSON y advertencias de binarios Python.',
    inputSchema: {
      type: 'object',
      properties: {
        module: { type: 'string', description: 'Nombre del modulo a inspeccionar. Si se omite lista todos.' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'rb_search_module_commands',
    description: 'Busca comandos e inputs JSON dentro de los modulos externos instalados en Studio.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Texto a buscar (vacio lista todos).' },
        module: { type: 'string', description: 'Limitar a un modulo especifico.' },
        limit: { type: 'number' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'rb_studio_status',
    description: 'Verifica si el servidor local de Rocketbot Studio (puerto 5000 por defecto) esta activo y responde en /commands/es.',
    inputSchema: {
      type: 'object',
      properties: { port: { type: 'number', description: 'Puerto opcional (default: leido de rocketbot.ini).' } },
      additionalProperties: false
    }
  },
  {
    name: 'rb_studio_commands',
    description: 'Consulta en vivo /commands/<lang> de Rocketbot Studio local (cuando Studio esta abierto) para obtener formularios de comandos que no vienen en disco.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Filtro por nombre/titulo/grupo/inputs.' },
        lang: { type: 'string', enum: ['es', 'en', 'pr'], description: 'Idioma (default es).' },
        port: { type: 'number' },
        limit: { type: 'number', description: 'Maximo de resultados (default 15).' },
        includeRaw: { type: 'boolean', description: 'Incluir objeto crudo de Studio (default false).' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'rb_docs_search',
    description: 'Busca en el indice local de docs.rocketbot.com. Devuelve titulo, URL y fragmento.',
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string' }, limit: { type: 'number' } },
      required: ['query'],
      additionalProperties: false
    }
  },
  {
    name: 'rb_docs_refresh',
    description: 'Re-indexa docs.rocketbot.com desde los sitemaps oficiales en studio/data/docs/index.jsonl y refresca el cache en memoria.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: 'Limitar numero de articulos (opcional, util para prueba).' },
        concurrency: { type: 'number', description: 'Descargas concurrentes (default 4).' }
      },
      additionalProperties: false
    }
  },
  {
    name: 'rb_app_bootstrap',
    description: 'Carga proyectos descubiertos, modulos instalados y metadatos del catalogo para la MCP App y la vista web.',
    _meta: APP_ONLY_META,
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'rb_app_project',
    description: 'Carga robots, lint, logs y backups de un proyecto para la MCP App y la vista web.',
    _meta: APP_ONLY_META,
    inputSchema: { type: 'object', properties: { project: PROJ }, additionalProperties: false }
  },
  {
    name: 'rb_app_robot',
    description: 'Carga arbol de comandos, variables, modulos y perfil de un robot para la MCP App y la vista web.',
    _meta: APP_ONLY_META,
    inputSchema: {
      type: 'object',
      properties: { project: PROJ, robot: { type: 'string' }, rowId: { type: 'number' } },
      additionalProperties: false
    }
  },
  {
    name: 'rb_app_command_detail',
    description: 'Inspecciona el JSON completo de un comando para la MCP App y la vista web.',
    _meta: APP_ONLY_META,
    inputSchema: {
      type: 'object',
      properties: { project: PROJ, robot: { type: 'string' }, rowId: { type: 'number' }, commandId: { type: 'string' }, line: { type: 'string' } },
      additionalProperties: false
    }
  },
  {
    name: 'rb_app_search',
    description: 'Busca en catalogo nativo, modulos instalados y docs locales para la MCP App y la vista web.',
    _meta: APP_ONLY_META,
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string' }, kind: { type: 'string', enum: ['all', 'commands', 'docs'] }, group: { type: 'string' } },
      additionalProperties: false
    }
  },
  {
    name: 'rb_app_plan_patch',
    description: 'Previsualiza un parche sin escribir desde la MCP App y la vista web.',
    _meta: APP_ONLY_META,
    inputSchema: {
      type: 'object',
      properties: { project: PROJ, robot: { type: 'string' }, rowId: { type: 'number' }, operations: { type: 'array', items: PATCH_OP_SCHEMA } },
      required: ['robot', 'operations'],
      additionalProperties: false
    }
  }
];

export const HANDLERS = {
  rb_open_app: toolOpenApp,
  rb_doctor: toolDoctor,
  rb_discover_projects: toolDiscoverProjects,
  rb_list_robots: toolListRobots,
  rb_project_init: toolProjectInit,
  rb_read_robot: toolReadRobot,
  rb_inspect_command: toolInspectCommand,
  rb_search: toolSearch,
  rb_lint: toolLint,
  rb_diff_robots: toolDiffRobots,
  rb_logs: toolLogs,
  rb_run_robot: toolRun,
  rb_stop_robot: toolStop,
  rb_plan_patch: toolPlanPatch,
  rb_apply_patch: toolApplyPatch,
  rb_create_project: toolCreateProject,
  rb_create_robot: (args) => {
    const dbPath = projectArg(args);
    if (!args.confirm) {
      return textResult(
        `ESCRITURA BLOQUEADA: falta confirm=true.\nSe crearia el robot "${args.name}" en ${dbPath}.`
      );
    }
    const cfg = loadConfig();
    const res = createRobot(dbPath, args.name, {
      description: args.description || '',
      backupsDir: cfg.backupsDir,
      label: `create-${path.basename(path.dirname(dbPath))}`
    });
    return textResult([`Robot creado: ${res.robot} (#${res.id}, ${res.bytes} bytes) en ${dbPath}`, `backup: ${res.backup}`].join('\n'));
  },
  rb_clone_robot: toolCloneRobot,
  rb_rename_robot: toolRenameRobot,
  rb_delete_robot: (args) => {
    const dbPath = projectArg(args);
    if (!args.confirm) {
      return textResult(
        `ESCRITURA BLOQUEADA: falta confirm=true.\nSe borrarian todas las filas del robot "${args.name}" en ${dbPath}.`
      );
    }
    const cfg = loadConfig();
    const res = deleteRobot(dbPath, args.name, {
      backupsDir: cfg.backupsDir,
      label: `delete-${path.basename(path.dirname(dbPath))}`
    });
    return textResult([`Robot borrado: ${res.robot} (${res.deleted} fila/s) en ${dbPath}`, `backup: ${res.backup}`].join('\n'));
  },
  rb_delete_robot_row: toolDeleteRobotRow,
  rb_dedupe_robots: toolDedupeRobots,
  rb_list_backups: toolListBackups,
  rb_restore_backup: toolRestoreBackup,
  rb_search_commands: toolSearchCommands,
  rb_command: toolCommand,
  rb_catalog: toolCatalog,
  rb_modules: toolModules,
  rb_search_module_commands: toolSearchModuleCommands,
  rb_studio_status: toolStudioStatus,
  rb_studio_commands: toolStudioCommands,
  rb_docs_search: toolDocsSearch,
  rb_docs_refresh: toolDocsRefresh,
  rb_app_bootstrap: toolAppBootstrap,
  rb_app_project: toolAppProject,
  rb_app_robot: toolAppRobot,
  rb_app_command_detail: toolAppCommandDetail,
  rb_app_search: toolAppSearch,
  rb_app_plan_patch: toolAppPlanPatch
};

export const RESOURCES = [
  {
    uri: APP_URI,
    name: 'Rocketbot Studio Inspector',
    description: 'Interfaz visual interactiva para inspeccionar proyectos, robots, variables, lint, modulos y docs de Rocketbot.',
    mimeType: APP_MIME,
    _meta: { ui: { prefersBorder: false } }
  }
];

export function handleResourceRead(params) {
  const uri = params?.uri;
  if (uri !== APP_URI) {
    throw Object.assign(new Error(`Recurso no encontrado: ${uri}`), { code: -32002 });
  }
  const htmlFile = appHtmlPath();
  if (!fs.existsSync(htmlFile)) {
    throw Object.assign(new Error(`HTML de la MCP App no encontrado en ${htmlFile}. Ejecuta npm run build:app.`), { code: -32603 });
  }
  const html = fs.readFileSync(htmlFile, 'utf8');
  return {
    contents: [
      {
        uri: APP_URI,
        mimeType: APP_MIME,
        text: html,
        _meta: { ui: { prefersBorder: false } }
      }
    ]
  };
}

export async function dispatchTool(name, args = {}) {
  const handler = HANDLERS[name];
  if (!handler) return errorResult(`Herramienta desconocida: ${name}`);
  try {
    return await handler(args);
  } catch (err) {
    return errorResult(`${name}: ${err.message}`);
  }
}
