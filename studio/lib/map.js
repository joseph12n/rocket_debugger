import path from 'node:path';

export const TYPE_LABELS = {
  trycatch: 'Try / Catch',
  module: 'Modulo',
  execRocketBotDB: 'Llamar robot',
  execScriptPython: 'Python',
  setVar: 'Asignar variable',
  set_multiple_vars: 'Asignar varias variables',
  evaluateIf: 'Si',
  evaluatewhile: 'Mientras',
  for: 'Para cada',
  last_status: 'last_status',
  get_process: 'Buscar proceso',
  kill_process: 'Matar proceso',
  savedatafile: 'Guardar archivo',
  readdatafile: 'Leer archivo',
  stop_all: 'Detener todo',
  log_message: 'Mensaje de log',
  wait: 'Esperar',
  readxlsx: 'Abrir Excel',
  getrows: 'Contar filas',
  getcell: 'Leer celdas',
  setcell: 'Escribir celda',
  savexlsx: 'Guardar Excel',
  openbrowser: 'Abrir navegador',
  killdriver: 'Cerrar navegador',
  waitforobject: 'Esperar objeto web',
  sendkey_web: 'Escribir en web',
  clickWeb: 'Click web',
  textObject: 'Extraer texto web',
  getAttribute: 'Atributo web',
  executeJS: 'Ejecutar JS',
  screenshot: 'Captura',
  sendmail: 'Enviar correo',
  getmail: 'Leer correo',
  connectdb: 'Conectar DB',
  executedb: 'Ejecutar consulta',
  selectdb: 'Consultar DB',
  runcmd: 'Ejecutar comando',
  msgbox: 'Mensaje',
  inputbox: 'Pedir dato',
  execRocketBot: 'Llamar robot externo',
  uploadFileWeb: 'Subir archivo web',
  downloadFileWeb: 'Descargar archivo web'
};

const RISKY_GROUPS = new Set(['web', 'xlsx', 'email', 'db', 'file', 'desktop', 'windows', 'system']);

function short(text, max = 90) {
  if (text === null || text === undefined) return '';
  const s = String(text).replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

export function parseJsonCommand(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('{')) return null;
  try {
    const value = JSON.parse(trimmed);
    return value && typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
}

export function varsIn(text) {
  const found = new Set();
  if (typeof text !== 'string') return found;
  const re = /\{([A-Za-z_][A-Za-z0-9_ .\-]{0,60})\}/g;
  let m;
  while ((m = re.exec(text))) found.add(m[1]);
  const re2 = /%([A-Za-z_][A-Za-z0-9_]{0,60})%/g;
  while ((m = re2.exec(text))) found.add(m[1]);
  return found;
}

function paramSummary(params, skip = []) {
  if (!params) return '';
  const parts = [];
  for (const [k, v] of Object.entries(params)) {
    if (skip.includes(k) || v === '' || v === null || v === undefined) continue;
    const val = typeof v === 'object' ? JSON.stringify(v) : String(v);
    parts.push(`${k}=${short(val, 40)}`);
  }
  return parts.join(', ');
}

export function describeCommand(node) {
  const type = node.father || 'desconocido';
  const raw = node.command === undefined || node.command === null ? '' : String(node.command);
  const json = parseJsonCommand(raw);
  const label = TYPE_LABELS[type] || type;
  switch (type) {
    case 'module': {
      const moduleName = json?.module_name || '';
      const commandName = json?.module || node.module || '';
      const params = json ? { ...json } : null;
      if (params) {
        delete params.module_name;
        delete params.module;
      }
      const summary = paramSummary(params);
      return {
        kind: 'module',
        title: moduleName ? `${moduleName}.${commandName}` : commandName || label,
        detail: summary,
        params,
        moduleName
      };
    }
    case 'execRocketBotDB':
      return { kind: 'subrobot', title: `Llamar robot "${raw}"`, detail: '', subRobot: raw };
    case 'execScriptPython': {
      const lines = raw.split('\n').length;
      const first = raw.split('\n').find((l) => l.trim() && !l.trim().startsWith('#')) || '';
      return { kind: 'python', title: `Python (${lines} linea${lines === 1 ? '' : 's'})`, detail: short(first, 80) };
    }
    case 'setVar':
      return { kind: 'setvar', title: `${node.var ? '{' + node.var + '}' : 'setVar'} = ${short(raw, 70)}`, detail: '' };
    case 'set_multiple_vars':
      return { kind: 'setvar', title: 'Asignar varias variables', detail: short(raw, 80) };
    case 'evaluateIf':
      return { kind: 'cond', title: `Si ${short(raw, 100)}`, detail: '' };
    case 'evaluatewhile':
      return { kind: 'loop', title: `Mientras ${short(raw, 100)}`, detail: '' };
    case 'for': {
      const iterable = json?.iterable ? json.iterable : raw;
      return { kind: 'loop', title: `Para cada ${short(iterable, 60)}${node.var ? ' como ' + node.var : ''}`, detail: '' };
    }
    case 'trycatch':
      return { kind: 'block', title: 'Try / Catch', detail: '' };
    case 'wait':
      return { kind: 'wait', title: `Esperar ${short(raw, 20)} s`, detail: '' };
    case 'log_message':
      return { kind: 'log', title: `Log ${node.option ? '[' + node.option + ']' : ''}`, detail: short(raw, 80) };
    case 'last_status':
      return { kind: 'status', title: `last_status = ${short(raw, 30)}`, detail: '' };
    case 'savedatafile':
      return { kind: 'file', title: 'Guardar archivo', detail: short(json?.file_name || raw, 70) };
    case 'readxlsx':
      return { kind: 'excel', title: 'Abrir Excel', detail: short(json?.file_path || raw, 70) };
    case 'getrows':
      return { kind: 'excel', title: `Contar filas -> ${node.var || json?.variable || ''}`, detail: short(raw, 30) };
    case 'getcell':
      return { kind: 'excel', title: `Leer rango ${short(raw, 30)} -> ${node.getvar || ''}`, detail: '' };
    case 'setcell':
      return { kind: 'excel', title: `Escribir celda ${short(raw, 40)}`, detail: '' };
    case 'savexlsx':
      return { kind: 'excel', title: 'Guardar Excel', detail: short(json?.path || '', 60) };
    case 'openbrowser':
      return { kind: 'web', title: `Abrir navegador (${node.option || 'chrome'})`, detail: short(json?.url || '', 70) };
    case 'killdriver':
      return { kind: 'web', title: 'Cerrar navegador', detail: '' };
    case 'waitforobject':
      return {
        kind: 'web',
        title: `Esperar ${short(json?.object || raw, 40)} (${node.option || 'id'})`,
        detail: json?.wait_time ? `timeout ${json.wait_time}s` : ''
      };
    case 'sendkey_web':
      return {
        kind: 'web',
        title: `Escribir en ${short(json?.data || raw, 40)} (${node.option || 'id'})`,
        detail: json?.text ? `texto=${short(json.text, 50)}` : ''
      };
    case 'clickWeb':
      return { kind: 'web', title: `Click en ${short(raw, 50)} (${node.option || 'id'})`, detail: '' };
    case 'textObject':
      return {
        kind: 'web',
        title: `Extraer texto ${short(raw, 40)} -> ${node.getvar || ''}`,
        detail: ''
      };
    case 'get_process':
      return { kind: 'system', title: 'Buscar proceso', detail: short(json ? `${json.condition}=${json.value} -> ${json.variable}` : raw, 70) };
    case 'kill_process':
      return { kind: 'system', title: `Matar proceso ${short(raw, 40)}`, detail: '' };
    case 'stop_all':
      return { kind: 'flow', title: 'Detener todo', detail: '' };
    default: {
      const summary = json ? paramSummary(json) : '';
      return { kind: 'other', title: label, detail: summary || short(raw, 80) };
    }
  }
}

function collectVars(text, out) {
  for (const v of varsIn(text)) out.add(v);
}

export function buildRobotModel(robotRow) {
  const project = robotRow.project || {};
  const proj = project.project || {};
  const profile = proj.profile || {};
  const vars = Array.isArray(proj.vars) ? proj.vars : [];
  const modules = Array.isArray(proj.modules) ? proj.modules : [];
  const rawCommands = Array.isArray(proj.commands) ? proj.commands : [];

  const stats = { commands: 0, modules: 0, subRobots: 0, trycatch: 0, maxDepth: 0, pythonLines: 0 };
  const subRobots = new Set();
  const usedVars = new Set();
  const moduleNames = new Set();
  const groups = new Set();
  const commandIndex = new Map();

  function walk(list, depth, parent) {
    const nodes = [];
    for (const node of Array.isArray(list) ? list : []) {
      const desc = describeCommand(node);
      stats.commands++;
      stats.maxDepth = Math.max(stats.maxDepth, depth);
      if (desc.kind === 'module') stats.modules++;
      if (desc.kind === 'subrobot') stats.subRobots++;
      if (node.father === 'trycatch') stats.trycatch++;
      if (desc.kind === 'python') stats.pythonLines += String(node.command || '').split('\n').length;
      if (desc.subRobot) subRobots.add(desc.subRobot);
      if (desc.moduleName) moduleNames.add(desc.moduleName);
      if (node.group) groups.add(node.group);
      collectVars(node.command, usedVars);
      collectVars(node.description, usedVars);
      if (node.var) usedVars.add(node.var);
      if (node.getvar) usedVars.add(node.getvar);

      const flags = {
        stopOnError: node.stop_onerror === true,
        runOnError: node.run_onerror === true,
        stopRobotOnError: node.stop_robot_onerror === true,
        onErrorRobot: node.run_onerror_robot || '',
        runWhen: node.run_when === undefined ? '' : String(node.run_when)
      };

      const model = {
        id: node.id,
        parentId: parent?.id || null,
        line: node.line === undefined ? null : String(node.line),
        depth,
        type: node.father,
        group: node.group || '',
        title: desc.title,
        detail: desc.detail || '',
        description: node.description || '',
        flags,
        risky: RISKY_GROUPS.has(node.group || '') && !flags.stopOnError && !flags.onErrorRobot,
        vars: [...varsIn(node.command)].concat(node.var ? [node.var] : [], node.getvar ? [node.getvar] : []),
        params: desc.params || null,
        subRobot: desc.subRobot || null,
        command: node.command === undefined ? '' : String(node.command)
      };
      if (model.id) commandIndex.set(model.id, model);
      const children = walk(node.children, depth + 1, node);
      const elseBlock = walk(node.else, depth + 1, node);
      if (children.length) model.children = children;
      if (elseBlock.length) model.else = elseBlock;
      if (model.id) commandIndex.set(model.id, model);
      nodes.push(model);
    }
    return nodes;
  }

  const tree = walk(rawCommands, 0, null);

  const declared = vars.map((v) => ({
    name: v.name,
    type: v.type || '',
    category: v.category || '',
    defaultValue: v.defaultValue ?? v.data ?? '',
    disabled: v.disabled === true,
    used: usedVars.has(v.name),
    exposed: Boolean(proj.expose && Object.keys(proj.expose).length && String(v.name).startsWith('expose')) || undefined
  }));

  return {
    name: robotRow.name,
    description: robotRow.description || profile.description || '',
    profile: {
      name: profile.name || robotRow.name,
      description: profile.description || '',
      logDestination: profile.log_destination || '',
      deactivateLog: profile.deactivate_log === true,
      logPath: profile.log_path || ''
    },
    modules: modules.map((m) => ({
      name: m.name,
      version: m.version || '',
      status: m.status || '',
      lastVersion: m.last_version || ''
    })),
    vars: declared,
    usedVars: [...usedVars],
    stats,
    subRobots: [...subRobots],
    moduleNames: [...moduleNames],
    groups: [...groups],
    expose: proj.expose || null,
    tree,
    commandIndex
  };
}

function truncate(text, max) {
  if (!text) return '';
  const s = String(text).replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

function nodeLabel(node, opts) {
  const lineTag = node.line ? `[${node.line}] ` : '';
  const flags = [];
  if (node.flags.stopOnError) flags.push('stop-on-error');
  if (node.flags.onErrorRobot) flags.push(`on-error→${node.flags.onErrorRobot}`);
  if (node.flags.runWhen && node.flags.runWhen !== 'True') flags.push(`when=${truncate(node.flags.runWhen, 20)}`);
  const flagText = flags.length ? ` {${flags.join(', ')}}` : '';
  const detail = node.detail ? ` — ${node.detail}` : '';
  const desc = opts.descriptions && node.description ? ` · ${truncate(node.description, opts.descriptionLen || 60)}` : '';
  return `${lineTag}${node.title}${detail}${desc}${flagText}`;
}

function renderChildren(node, out, opts, prefix) {
  const children = node.children || [];
  const elseBlock = node.else || [];
  const hasElse = elseBlock.length > 0;
  const total = children.length + elseBlock.length;
  if (opts.maxDepth !== undefined && node.depth + 1 > opts.maxDepth) {
    if (total) out.push(`${prefix}└─ … (${total} comandos ocultos por depth)`);
    return;
  }
  children.forEach((child, i) => {
    renderNode(child, out, opts, prefix, i === children.length - 1 && !hasElse, false);
  });
  if (hasElse) {
    out.push(`${prefix}└─ ${node.type === 'trycatch' ? 'catch' : 'else'}`);
    elseBlock.forEach((child, i) => {
      renderNode(child, out, opts, prefix + '   ', i === elseBlock.length - 1, false);
    });
  }
}

function renderNode(node, out, opts, prefix, isLast, isRoot) {
  if (isRoot) {
    out.push(nodeLabel(node, opts));
    renderChildren(node, out, opts, '   ');
    return;
  }
  out.push(`${prefix}${isLast ? '└─ ' : '├─ '}${nodeLabel(node, opts)}`);
  renderChildren(node, out, opts, prefix + (isLast ? '   ' : '│  '));
}

export function renderRobot(model, opts = {}) {
  const options = { descriptions: opts.descriptions ?? true, maxDepth: opts.maxDepth, descriptionLen: 70 };
  const out = [];
  const headParts = [`${model.name}`];
  if (model.description) headParts.push(`"${truncate(model.description, 120)}"`);
  out.push(headParts.join(' — '));
  const mods = model.modules.map((m) => `${m.name}@${m.version}${m.status && m.status !== 'Installed' ? `(${m.status})` : ''}`);
  out.push(
    `   ${model.stats.commands} comandos · ${model.stats.modules} comandos de modulo · ` +
      `${model.subRobots.length} subrobots · ${model.vars.length} variables · ` +
      `${model.stats.trycatch} try/catch` + (mods.length ? ` · declarados: ${mods.join(', ')}` : '')
  );
  for (let i = 0; i < model.tree.length; i++) {
    renderNode(model.tree[i], out, options, '', i === model.tree.length - 1, true);
  }
  if (!model.tree.length) out.push('   (robot vacio)');
  return out.join('\n');
}

export function linearize(model) {
  const list = [];
  function walk(nodes, depth) {
    for (const n of nodes) {
      list.push({ ...n, depth });
      if (n.children) walk(n.children, depth + 1);
      if (n.else) walk(n.else, depth + 1);
    }
  }
  walk(model.tree, 0);
  return list;
}

export function findCommand(tree, id) {
  for (const node of tree) {
    if (node.id === id) return node;
    const hit = findCommand(node.children || [], id) || findCommand(node.else || [], id);
    if (hit) return hit;
  }
  return null;
}

export function projectSummary(projectDir, robots) {
  const totalBytes = robots.reduce((a, r) => a + (r.size || 0), 0);
  return {
    project: projectDir,
    robots: robots.length,
    robotNames: robots.map((r) => r.name),
    dataBytes: totalBytes,
    db: path.join(projectDir, 'robot.db')
  };
}
