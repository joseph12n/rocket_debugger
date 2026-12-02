import fs from 'node:fs';
import path from 'node:path';
import { loadConfig, resolveProject, CONFIG_PATH } from '../lib/config.js';
import { listRobots, readRobot, readProject } from '../lib/db.js';
import { buildRobotModel, renderRobot } from '../lib/map.js';
import { lintRobots, summarizeFindings } from '../lib/lint.js';
import { readLogs, renderLogs } from '../lib/logs.js';
import { runRobot, stopRobot, isRunning, runDoctor } from '../lib/run.js';
import { planPatch, applyPatch } from '../lib/patch.js';
import { searchCatalog, commandInfo, renderCommand, catalogSummary } from '../lib/catalog.js';
import { searchDocs, docsStats } from '../lib/docs.js';
import { startWebServer } from '../mcp/web.js';

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const [key, inline] = token.slice(2).split('=');
      if (inline !== undefined) args[key] = inline;
      else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) args[key] = argv[++i];
      else args[key] = true;
    } else {
      args._.push(token);
    }
  }
  return args;
}

function fail(message) {
  process.stderr.write(`\n${message}\n`);
  process.exit(1);
}

function projectOf(args) {
  try {
    return resolveProject(args.project);
  } catch (err) {
    fail(err.message);
  }
}

function modelsOf(projectDir, filter) {
  const rows = readProject(projectDir, { includeData: true }).filter((r) => r.project);
  const models = rows.map((row) => buildRobotModel(row));
  return filter ? models.filter((m) => m.name.toLowerCase() === String(filter).toLowerCase()) : models;
}

const USAGE = `rb — CLI y servidor MCP/Web de Rocketbot Studio Inspector

Uso:
  rb doctor [--project <ruta>]
  rb list [--project <ruta>]
  rb init [--project <ruta>] [--depth 8] [--max-robots 12]
  rb map <robot> [--project <ruta>] [--depth 12] [--no-desc]
  rb lint [--project <ruta>] [--robot <nombre>] [--severity error|warn|info] [--json]
  rb logs [--project <ruta>] [--robot <nombre>] [--tail 120]
  rb run <robot> [--project <ruta>] [--timeout 180]
  rb stop [--force]
  rb search <texto> [--project <ruta>]
  rb commands [texto] [--group web]
  rb command <titulo|name>
  rb docs <texto>
  rb patch <robot> --file <ops.json> [--apply --confirm]
  rb backups
  rb mcp
  rb web [--port 8766]

Proyecto: carpeta con robot.db o ruta directa a un .db.
`;

function requireNodes(model) {
  const out = [];
  const walk = (nodes) => {
    for (const n of nodes) {
      out.push(n);
      if (n.children) walk(n.children);
      if (n.else) walk(n.else);
    }
  };
  walk(model.tree);
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const cmd = args._[0];

  switch (cmd) {
    case undefined:
    case 'help':
    case '--help':
      process.stdout.write(USAGE);
      return;
    case 'doctor': {
      const doctor = runDoctor(args.project ? projectOf(args).dbPath : null);
      for (const c of doctor.checks) process.stdout.write(`${c.ok ? 'OK   ' : 'FALLA'} ${c.name}: ${c.detail}\n`);
      const cat = catalogSummary();
      const docs = docsStats();
      process.stdout.write(`Catalogo: ${cat.missing ? 'no configurado' : `${cat.total} comandos`}\n`);
      process.stdout.write(`Docs: ${docs.missing ? 'sin indice' : `${docs.docs} articulos`}\n`);
      process.stdout.write(`Config: ${CONFIG_PATH}\n`);
      process.stdout.write(`Ejecucion activa: ${isRunning() ? 'si' : 'no'}\n`);
      return;
    }
    case 'list': {
      const p = projectOf(args);
      const robots = listRobots(p.dbPath);
      process.stdout.write(`Proyecto: ${p.dbPath} (${robots.length} robots)\n\n`);
      for (const r of robots) {
        process.stdout.write(`- [#${r.id}] ${r.name}${r.description ? ` — ${r.description.slice(0, 100)}` : ''}\n`);
      }
      return;
    }
    case 'init': {
      const p = projectOf(args);
      const models = modelsOf(p.dbPath);
      const depth = Number(args.depth || 8);
      const maxRobots = Number(args['max-robots'] || 12);
      const lint = lintRobots(models);
      process.stdout.write(`PROYECTO: ${p.dbPath}\n`);
      process.stdout.write(`${models.length} robots · ${models.reduce((a, m) => a + m.stats.commands, 0)} comandos\n\n`);
      for (const model of models.slice(0, maxRobots)) {
        process.stdout.write(renderRobot(model, { maxDepth: depth }) + '\n\n');
      }
      process.stdout.write(summarizeFindings(lint, { limit: 30 }) + '\n');
      return;
    }
    case 'map': {
      const p = projectOf(args);
      const name = args._[1];
      if (!name) fail('Falta el nombre del robot. Uso: rb map <robot>');
      const model = modelsOf(p.dbPath, name)[0];
      if (!model) fail(`No existe el robot "${name}" en ${p.dbPath}`);
      process.stdout.write(renderRobot(model, { maxDepth: Number(args.depth || 12), descriptions: !args['no-desc'] }) + '\n');
      return;
    }
    case 'lint': {
      const p = projectOf(args);
      const models = modelsOf(p.dbPath, args.robot);
      if (args.robot && !models.length) fail(`No existe el robot "${args.robot}" en ${p.dbPath}`);
      const result = lintRobots(models);
      let findings = result.findings;
      if (args.severity) findings = findings.filter((f) => f.severity === args.severity);
      if (args.json) {
        process.stdout.write(JSON.stringify({ ...result, findings }, null, 2) + '\n');
      } else {
        process.stdout.write(summarizeFindings({ ...result, findings }, { limit: Number(args.limit || 80) }) + '\n');
      }
      return;
    }
    case 'logs': {
      const p = projectOf(args);
      const result = readLogs(p.dbPath, { tail: Number(args.tail || 120), robot: args.robot || null });
      process.stdout.write(renderLogs(result, { lines: Number(args.tail || 40) }) + '\n');
      return;
    }
    case 'run': {
      const p = projectOf(args);
      const robot = args._[1];
      if (!robot) fail('Falta el nombre del robot. Uso: rb run <robot>');
      const result = await runRobot(p.dbPath, robot, { timeoutSec: Number(args.timeout || 180) });
      process.stdout.write(JSON.stringify(result, null, 2) + '\n');
      process.exit(result.ok ? 0 : 2);
      return;
    }
    case 'stop': {
      process.stdout.write(JSON.stringify(stopRobot({ force: Boolean(args.force) }), null, 2) + '\n');
      return;
    }
    case 'search': {
      const p = projectOf(args);
      const q = String(args._[1] || '').toLowerCase();
      if (!q) fail('Falta el texto a buscar.');
      for (const model of modelsOf(p.dbPath)) {
        for (const node of requireNodes(model)) {
          const hay = [node.title, node.detail, node.description, node.command, node.group].join(' ').toLowerCase();
          if (hay.includes(q)) process.stdout.write(`${model.name} [${node.line}] ${node.title}${node.description ? ` — ${node.description}` : ''}\n`);
        }
      }
      return;
    }
    case 'commands': {
      const q = args._[1];
      if (!q) {
        const cat = catalogSummary();
        process.stdout.write(`Catalogo: ${cat.missing ? 'no configurado' : `${cat.total} comandos`}\n\n`);
        for (const g of cat.groups) process.stdout.write(`  ${g.name}: ${g.count}\n`);
        return;
      }
      for (const c of searchCatalog(q, { limit: Number(args.limit || 10), group: args.group || null })) {
        process.stdout.write(`${c.group} · ${c.title} (${c.name})\n  ${c.description}\n`);
      }
      return;
    }
    case 'command': {
      const q = args._[1];
      if (!q) fail('Falta el comando. Uso: rb command "<titulo o name>"');
      process.stdout.write(renderCommand(commandInfo(q)) + '\n');
      return;
    }
    case 'docs': {
      const q = args._[1];
      if (!q) fail('Falta el texto. Uso: rb docs "<texto>"');
      const res = searchDocs(q, { limit: Number(args.limit || 6) });
      if (res.missing) {
        process.stdout.write(`Sin indice de docs (${res.file}). Genera con: npm run docs:crawl\n`);
        return;
      }
      for (const r of res.results) {
        process.stdout.write(`## ${r.title} (${r.category})\n${r.url}\n${r.snippet}\n\n`);
      }
      return;
    }
    case 'patch': {
      const p = projectOf(args);
      const robot = args._[1];
      if (!robot) fail('Falta el robot. Uso: rb patch <robot> --file ops.json [--apply --confirm]');
      const row = readRobot(p.dbPath, robot);
      if (!row) fail(`No existe el robot "${robot}"`);
      if (!args.file) fail('Falta --file con las operaciones JSON.');
      const ops = JSON.parse(fs.readFileSync(path.resolve(args.file), 'utf8').replace(/^\uFEFF/, ''));
      if (args.apply) {
        if (!args.confirm) fail('Escritura bloqueada: agrega --confirm tras revisar el diff.');
        const cfg = loadConfig();
        const res = applyPatch(p.dbPath, row, ops, {
          confirm: true,
          backupsDir: cfg.backupsDir,
          label: `cli-${path.basename(path.dirname(p.dbPath))}`
        });
        process.stdout.write(JSON.stringify(res, null, 2) + '\n');
      } else {
        const plan = planPatch(row.project, ops);
        process.stdout.write(plan.changes.map((c) => `${c.path}: ${JSON.stringify(c.before)} -> ${JSON.stringify(c.after)}`).join('\n') + '\n');
      }
      return;
    }
    case 'backups': {
      const cfg = loadConfig();
      if (!fs.existsSync(cfg.backupsDir)) {
        process.stdout.write(`Sin backups (${cfg.backupsDir})\n`);
        return;
      }
      for (const f of fs.readdirSync(cfg.backupsDir).filter((x) => x.endsWith('.db'))) {
        const st = fs.statSync(path.join(cfg.backupsDir, f));
        process.stdout.write(`${st.mtime.toISOString()} · ${Math.round(st.size / 1024)} KB · ${path.join(cfg.backupsDir, f)}\n`);
      }
      return;
    }
    case 'mcp': {
      await import('../mcp/server.js');
      return;
    }
    case 'web': {
      const port = Number(args.port || process.env.ROCKETBOT_STUDIO_PORT || 8766);
      const { url } = await startWebServer({ port });
      process.stdout.write(`Rocketbot Studio Inspector escuchando en ${url}\n`);
      return;
    }
    default:
      fail(`Comando desconocido: ${cmd}\n\n${USAGE}`);
  }
}

main().catch((err) => fail(err.stack || err.message));
