import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { resolveProject } from '../lib/config.js';
import {
  readProject,
  readRobot,
  listRobots,
  createProjectDb,
  createRobot,
  cloneRobot,
  renameRobot,
  deleteRobotRow,
  dedupeRobots
} from '../lib/db.js';
import { planPatch, applyPatch } from '../lib/patch.js';
import { buildRobotModel, renderRobot } from '../lib/map.js';
import { lintRobots } from '../lib/lint.js';
import { diffRobots } from '../lib/diff.js';
import { startWebServer } from '../mcp/web.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const DEMO = path.join(ROOT, 'demo');

let passed = 0;
function ok(name, fn) {
  const done = () => {
    passed++;
    process.stdout.write(`ok   ${name}\n`);
  };
  const fail = (err) => {
    process.stdout.write(`FALLA ${name}: ${err.message}\n`);
    process.exitCode = 1;
  };
  try {
    const result = fn();
    if (result && typeof result.then === 'function') return result.then(done, fail);
    done();
  } catch (err) {
    fail(err);
  }
}

ok('demo tiene 4 robots', () => {
  const rows = readProject(DEMO);
  assert.equal(rows.length, 4);
  assert.deepEqual(
    rows.map((r) => r.name).sort(),
    ['leer_datos', 'main', 'notificar', 'procesar_filas']
  );
});

ok('resolveProject soporta .db directo y falla si no existe', () => {
  const r = resolveProject(path.join(DEMO, 'robot.db'));
  assert.equal(r.dbPath, path.join(DEMO, 'robot.db'));
  assert.throws(() => resolveProject(path.join(os.tmpdir(), 'inexistente-rb-99999.db')));
});

const models = readProject(DEMO).map((r) => buildRobotModel(r));

ok('mapa de main incluye subrobots y try/catch', () => {
  const main = models.find((m) => m.name === 'main');
  assert.equal(main.stats.trycatch, 1);
  assert.ok(main.subRobots.includes('leer_datos'));
  assert.ok(main.subRobots.includes('generar_reporte'));
  const text = renderRobot(main);
  assert.match(text, /Try \/ Catch/);
  assert.match(text, /Llamar robot "leer_datos"/);
});

ok('lint detecta problemas sembrados', () => {
  const result = lintRobots(models);
  const rules = new Set(result.findings.map((f) => f.rule));
  for (const expected of ['missing-subrobot', 'empty-trycatch', 'catch-without-log', 'hardcoded-secret', 'fixed-wait', 'unused-variable']) {
    assert.ok(rules.has(expected), `falta ${expected}: ${[...rules].join(', ')}`);
  }
  assert.ok(result.counts.error >= 3);
});

ok('parser soporta el fixture marketbot (10 robots)', () => {
  const rows = readProject(path.join(ROOT, 'fixtures', 'marketbot'));
  assert.equal(rows.length, 10);
  const realModels = rows.map((r) => buildRobotModel(r));
  const result = lintRobots(realModels);
  assert.equal(result.robots, 10);
  const text = renderRobot(realModels[0]);
  assert.match(text, /Try \/ Catch/);
  assert.match(text, /Llamar robot/);
});

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-selftest-'));
const tmpDb = path.join(tmpDir, 'custom_bot.db');
const tmpBackups = path.join(tmpDir, 'backups');

try {
  ok('CRUD completo sobre .db suelto', () => {
    createProjectDb(tmpDb, { initialRobot: 'bot_a', description: 'Inicial' });
    createRobot(tmpDb, 'bot_b', { description: 'Segundo', backupsDir: tmpBackups });
    cloneRobot(tmpDb, 'bot_a', 'bot_a_clone', { backupsDir: tmpBackups });
    renameRobot(tmpDb, 'bot_a_clone', 'bot_c', { backupsDir: tmpBackups });
    const list1 = listRobots(tmpDb);
    assert.deepEqual(
      list1.map((r) => r.name),
      ['bot_a', 'bot_b', 'bot_c']
    );
    const delRes = deleteRobotRow(tmpDb, list1[2].id, { backupsDir: tmpBackups });
    assert.equal(delRes.deleted, 1);
    const ded = dedupeRobots(tmpDb, { confirm: false });
    assert.equal(ded.totalDuplicates, 0);
  });

  ok('patch completo con tempId, padre+hijo, variables, modules y diff', () => {
    const rowBefore = readRobot(tmpDb, 'bot_a');
    const ops = [
      { op: 'add-variable', name: 'url', data: 'https://example.com', defaultValue: 'https://example.com', type: 'string', category: 'cfg' },
      { op: 'update-variable', name: 'url', data: 'https://docs.rocketbot.com', constant: false, disabled: false },
      { op: 'add-module', name: 'sftp_', version: '1.8.0' },
      { op: 'set-profile', description: 'Bot actualizado' },
      { op: 'insert-command', tempId: 'tc1', father: 'trycatch', group: 'logic', description: 'Bloque principal' },
      { op: 'insert-command', tempId: 'sv1', parentId: '@tc1', father: 'setVar', group: 'system', command: '1', var: 'url', description: 'Set URL' },
      { op: 'insert-module', parentId: '@tc1', description: 'Conectar SFTP', command: { module_name: 'sftp_', module: 'conn_sftp', server_: '127.0.0.1' } },
      { op: 'update-command', commandId: '@sv1', fields: { command: '2', description: 'Set URL v2' } }
    ];
    const plan = planPatch(rowBefore.project, ops);
    assert.ok(plan.createdIds.tc1 && plan.createdIds.sv1);
    const applied = applyPatch(tmpDb, rowBefore, ops, { confirm: true, backupsDir: tmpBackups });
    assert.ok(fs.existsSync(applied.backup));

    const rowAfter = readRobot(tmpDb, 'bot_a');
    const cmds = rowAfter.project.project.commands;
    assert.equal(cmds.length, 1);
    assert.equal(cmds[0].line, 1);
    assert.equal(cmds[0].children.length, 2);
    assert.equal(cmds[0].children[0].line, '1.1');
    assert.equal(cmds[0].children[1].line, '1.2');
    assert.equal(cmds[0].children[0].description, 'Set URL v2');
    assert.equal(rowAfter.project.project.modules[0].name, 'sftp_');

    const diff = diffRobots(rowBefore.project, rowAfter.project);
    assert.equal(diff.identical, false);
    assert.ok(diff.counts.var >= 1 && diff.counts.command >= 1 && diff.counts.modules >= 1);
  });
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

function mcpSession(messages, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(ROOT, 'mcp', 'server.js')], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true
    });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`timeout MCP. stderr: ${err}\nstdout: ${out}`));
    }, timeoutMs);
    child.stdout.on('data', (c) => (out += c.toString('utf8')));
    child.stderr.on('data', (c) => (err += c.toString('utf8')));
    for (const m of messages) child.stdin.write(JSON.stringify(m) + '\n');
    child.stdin.end();
    child.on('close', () => {
      clearTimeout(timer);
      resolve(
        out
          .split('\n')
          .filter(Boolean)
          .map((l) => JSON.parse(l))
      );
    });
    child.on('error', reject);
  });
}

const responses = await mcpSession([
  { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'selftest', version: '1' } } },
  { jsonrpc: '2.0', method: 'notifications/initialized' },
  { jsonrpc: '2.0', id: 2, method: 'tools/list' },
  { jsonrpc: '2.0', id: 3, method: 'resources/list' },
  { jsonrpc: '2.0', id: 4, method: 'resources/read', params: { uri: 'ui://rocketbot/app.html' } },
  { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'rb_list_robots', arguments: { project: DEMO } } },
  { jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'rb_lint', arguments: { project: DEMO } } },
  { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'rb_open_app', arguments: { project: DEMO } } },
  { jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'rb_inspect_command', arguments: { project: DEMO, robot: 'main', line: '1' } } },
  { jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'rb_app_project', arguments: { project: DEMO } } },
  { jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name: 'rb_doctor', arguments: { project: DEMO } } }
]);

const byId = new Map(responses.map((r) => [r.id, r]));
ok('MCP initialize anuncia tools y resources', () => {
  assert.equal(byId.get(1).result.serverInfo.name, 'rocket-debugger-studio');
  assert.equal(byId.get(1).result.serverInfo.version, '0.2.0');
  assert.ok(byId.get(1).result.capabilities.resources);
});
ok('MCP lista 39 herramientas (33 agente + 6 app-only)', () => {
  const tools = byId.get(2).result.tools;
  assert.equal(tools.length, 39);
  const openApp = tools.find((t) => t.name === 'rb_open_app');
  assert.equal(openApp._meta.ui.resourceUri, 'ui://rocketbot/app.html');
  assert.equal(openApp._meta['com.google.antigravity/ui'].entrypoints.length, 2);
});
ok('MCP resources/list y resources/read sirven ui://rocketbot/app.html', () => {
  const list = byId.get(3).result.resources;
  assert.equal(list.length, 1);
  assert.equal(list[0].mimeType, 'text/html;profile=mcp-app');
  const read = byId.get(4).result.contents[0];
  assert.equal(read.mimeType, 'text/html;profile=mcp-app');
  assert.ok(read.text.length > 50000);
  assert.match(read.text, /Rocketbot Studio Inspector/);
});
ok('MCP rb_list_robots devuelve los 4 con id', () => {
  const text = byId.get(5).result.content[0].text;
  assert.match(text, /\[#\d+\] main/);
  assert.match(text, /procesar_filas/);
});
ok('MCP rb_lint devuelve hallazgos', () => {
  const res = byId.get(6).result;
  assert.ok(!res.isError);
  assert.match(res.content[0].text, /Salud del flujo/);
});
ok('MCP rb_open_app devuelve structuredContent valido', () => {
  const res = byId.get(7).result;
  assert.ok(!res.isError);
  assert.equal(res.structuredContent.robots.length, 4);
});
ok('MCP rb_inspect_command lee JSON exacto por linea', () => {
  const res = byId.get(8).result;
  assert.ok(!res.isError);
  const parsed = JSON.parse(res.content[0].text);
  assert.equal(parsed.robot, 'main');
  assert.ok(parsed.node.id);
});
ok('MCP rb_app_project devuelve robots con conteo, lint, guias y logs estructurados', () => {
  const res = byId.get(9).result;
  assert.ok(!res.isError);
  assert.equal(res.structuredContent.robots.length, 4);
  assert.ok(res.structuredContent.robots.some((r) => r.name === 'main' && r.commandCount > 0 && r.subRobots.includes('leer_datos')));
  assert.ok(res.structuredContent.lint.findings.length > 0);
  assert.ok(res.structuredContent.lint.guides['missing-subrobot']?.why);
  assert.ok(res.structuredContent.lint.guides['unprotected-risky-command']?.pattern);
});
ok('MCP rb_doctor funciona sin exigir Rocketbot instalado', () => {
  const res = byId.get(10).result;
  assert.ok(!res.isError);
  assert.match(res.content[0].text, /DOCTOR ROCKETBOT/);
});

const web = await startWebServer({ port: 0 });
try {
  await ok('servidor web sirve /health, / y /api/tool bloqueando escrituras', async () => {
    const h = await fetch(`${web.url}/health`);
    assert.equal(h.status, 200);
    const hJson = await h.json();
    assert.equal(hJson.ok, true);
    assert.equal(hJson.appReady, true);

    const htmlRes = await fetch(`${web.url}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.match(html, /Rocketbot Studio Inspector/);

    const projRes = await fetch(`${web.url}/api/tool`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'rb_app_project', arguments: { project: DEMO } })
    });
    assert.equal(projRes.status, 200);
    const projJson = await projRes.json();
    assert.equal(projJson.structuredContent.robots.length, 4);

    const blocked = await fetch(`${web.url}/api/tool`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'rb_apply_patch', arguments: { robot: 'main', operations: [], confirm: true } })
    });
    assert.equal(blocked.status, 403);
  });
} finally {
  await new Promise((resolve) => web.server.close(resolve));
}

process.stdout.write(`\n${passed} pruebas OK\n`);
