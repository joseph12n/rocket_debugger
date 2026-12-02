import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables
} from '@modelcontextprotocol/ext-apps';

const app = new App({ name: 'Rocketbot Studio Inspector', version: '0.2.0' }, {});
const VALID_TABS = new Set(['flow', 'vars', 'lint', 'modules', 'docs', 'logs']);
const SEVERITY_RANK = { error: 0, warn: 1, info: 2 };

const state = {
  mode: 'web',
  connected: false,
  caps: {},
  loading: true,
  error: null,
  toast: null,
  tab: 'flow',
  projects: [],
  selectedProject: null,
  projectData: null,
  selectedRobot: null,
  selectedRowId: null,
  robotData: null,
  selectedCommand: null,
  selectedCommandRobot: null,
  commandDetail: null,
  pendingLine: null,
  inboxUrl: null,
  flowFilter: '',
  varFilter: '',
  lintSeverity: 'all',
  lintScope: 'all',
  selectedLintRule: null,
  lintPromptKey: null,
  lintPromptText: '',
  promptDrawer: null,
  subrobotCache: {},
  expandedSubrobots: {},
  navHistory: [],
  modules: [],
  catalog: null,
  searchQuery: '',
  searchResults: null,
  docsQuery: '',
  docsResults: null
};

let toastTimer = null;
function showToast(msg) {
  state.toast = msg;
  render();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    state.toast = null;
    render();
  }, 2600);
}

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normSlash(value) {
  return String(value || '').replace(/\\/g, '/').toLowerCase();
}

function findRobotMeta(name) {
  const needle = String(name || '').toLowerCase();
  return (state.projectData?.robots || []).find((r) => String(r.name || '').toLowerCase() === needle) || null;
}

function guideFor(rule) {
  const guides = state.projectData?.lint?.guides || {};
  return (
    guides[rule] || {
      title: rule,
      why: 'Hallazgo detectado por el analisis estatico del flujo.',
      pattern: 'Revisar el comando o bloque afectado y validar manejo de errores.',
      solution: 'Inspecciona el nodo afectado y aplica el ajuste minimo con rb_plan_patch.'
    }
  );
}

function readUrlParams() {
  if (typeof window === 'undefined' || !window.location) return {};
  try {
    const params = new URLSearchParams(window.location.search);
    const tab = params.get('tab');
    return {
      project: params.get('project') || params.get('db') || null,
      robot: params.get('robot') || null,
      line: params.get('line') || null,
      tab: tab && VALID_TABS.has(tab) ? tab : null,
      inbox: params.get('inbox') || null
    };
  } catch {
    return {};
  }
}

function syncUrl() {
  if (state.mode !== 'web' || typeof window === 'undefined' || !window.history?.replaceState) return;
  try {
    const url = new URL(window.location.href);
    if (state.selectedProject) url.searchParams.set('project', state.selectedProject);
    else url.searchParams.delete('project');
    url.searchParams.delete('db');
    if (state.selectedRobot) url.searchParams.set('robot', state.selectedRobot);
    else url.searchParams.delete('robot');
    if (state.tab && state.tab !== 'flow') url.searchParams.set('tab', state.tab);
    else url.searchParams.delete('tab');
    if (state.selectedCommand?.line) url.searchParams.set('line', state.selectedCommand.line);
    else url.searchParams.delete('line');
    window.history.replaceState(null, '', url.pathname + url.search);
  } catch {
    void 0;
  }
}

async function callTool(name, args = {}) {
  let res;
  if (state.mode === 'mcp') {
    res = await app.callServerTool({ name, arguments: args });
  } else {
    const response = await fetch('/api/tool', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      cache: 'no-store',
      body: JSON.stringify({ name, arguments: args })
    });
    res = await response.json();
    if (!response.ok && !res?.isError) {
      throw new Error(res?.error || `HTTP ${response.status}`);
    }
  }
  if (res?.isError) {
    const txt = res.content?.map((c) => c.text).join('\n') || 'Error en herramienta';
    throw new Error(txt);
  }
  return res?.structuredContent ?? null;
}

function matchProjectOption(requested) {
  if (!requested) return null;
  const needle = normSlash(requested);
  const hit = state.projects.find((p) => {
    const label = normSlash(p.label);
    const full = normSlash(p.dbPath);
    return full === needle || label === needle || full.endsWith('/' + needle) || full.endsWith(needle);
  });
  return hit ? hit.dbPath : requested;
}

function findCommandInTree(arr, predicate) {
  for (const n of arr || []) {
    if (predicate(n)) return n;
    const child = findCommandInTree(n.children, predicate);
    if (child) return child;
    const alt = findCommandInTree(n.elseBranch, predicate);
    if (alt) return alt;
  }
  return null;
}

async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      showToast('Prompt copiado al portapapeles');
      return;
    }
  } catch {
    void 0;
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  document.body.appendChild(ta);
  ta.select();
  document.execCommand('copy');
  ta.remove();
  showToast('Prompt copiado al portapapeles');
}

function downloadMarkdown(filename, text) {
  const safeName = String(filename || 'rocketbot-debug.md').replace(/[^a-zA-Z0-9._-]/g, '_');
  const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeName.endsWith('.md') ? safeName : `${safeName}.md`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast(`Descargado ${a.download}`);
}

function buildRulePrompt(group) {
  const guide = guideFor(group.rule);
  const lines = [
    `# Correccion de hallazgo [${group.rule}]`,
    '',
    `- Proyecto: \`${state.selectedProject || ''}\``,
    `- Regla: \`${group.rule}\` (${group.severity.toUpperCase()}, ${group.items.length} ocurrencia/s)`,
    `- Robots afectados: ${group.robots.join(', ')}`,
    '',
    '## Evidencia detectada'
  ];
  for (const item of group.items.slice(0, 25)) {
    const loc = item.line ? ` linea ${item.line}` : '';
    const cid = item.commandId ? ` (id=${item.commandId})` : '';
    lines.push(`- \`${item.robot}\`${loc}${cid}: ${item.message}`);
  }
  if (group.items.length > 25) {
    lines.push(`- ... y ${group.items.length - 25} ocurrencias adicionales.`);
  }
  lines.push(
    '',
    '## Por que puede fallar',
    guide.why,
    '',
    '## Posible solucion',
    guide.solution,
    '',
    '### Estructura esperada',
    '```text',
    guide.pattern,
    '```',
    '',
    '## Pasos para resolver',
    '1. Inspecciona los comandos afectados con `rb_inspect_command` o `rb_read_robot`.',
    '2. Genera el parche minimo con `rb_plan_patch` y muestra el diff exacto.',
    '3. Espera confirmacion antes de escribir con `rb_apply_patch(confirm=true)`.',
    '4. Valida con `rb_lint` que el hallazgo desaparezca sin introducir nuevos errores.'
  );
  return lines.join('\n');
}

function buildSingleFindingPrompt(f) {
  const guide = guideFor(f.rule);
  const loc = f.line ? `linea ${f.line}` : 'nivel robot';
  return [
    `# Correccion puntual: ${f.robot} (${loc})`,
    '',
    `- Proyecto: \`${state.selectedProject || ''}\``,
    `- Robot: \`${f.robot}\``,
    `- Ubicacion: ${loc}${f.commandId ? ` · id=\`${f.commandId}\`` : ''}`,
    `- Regla: \`${f.rule}\` (${f.severity.toUpperCase()})`,
    `- Detalle: ${f.message}`,
    '',
    '## Causa probable',
    guide.why,
    '',
    '## Posible solucion',
    f.fix || guide.solution,
    '',
    '### Estructura esperada',
    '```text',
    guide.pattern,
    '```',
    '',
    '## Pasos para resolver',
    '1. Inspecciona el nodo exacto con `rb_inspect_command`.',
    '2. Propone el parche minimo con `rb_plan_patch` (dry-run).',
    '3. Aplica solo tras confirmacion con `rb_apply_patch(confirm=true)` y valida con `rb_lint`.'
  ].join('\n');
}

function buildRobotLintPrompt(robotName, findings) {
  const groups = groupFindings(findings);
  const subrobots = state.robotData?.subRobots || [];
  const lines = [
    `# Diagnostico y correccion de lint — ${robotName}`,
    '',
    `- Proyecto: \`${state.selectedProject || ''}\``,
    `- Robot: \`${robotName}\`${state.selectedRowId !== null ? ` (#${state.selectedRowId})` : ''}`,
    `- Hallazgos en alcance: ${findings.length} (${groups.length} reglas distintas)`
  ];
  if (subrobots.length) lines.push(`- Subrobots invocados: ${subrobots.join(', ')}`);
  lines.push('');

  if (!groups.length) {
    lines.push('Sin hallazgos de lint en este alcance.');
  } else {
    lines.push('## Hallazgos agrupados por prioridad');
    for (const g of groups) {
      const guide = guideFor(g.rule);
      lines.push('', `### [${g.severity.toUpperCase()}] ${guide.title} (\`${g.rule}\` · x${g.items.length})`);
      lines.push(`- Causa: ${guide.why}`);
      lines.push(`- Posible solucion: ${guide.solution}`);
      lines.push('- Ubicaciones:');
      for (const item of g.items.slice(0, 12)) {
        const loc = item.line ? `L${item.line}` : 'robot';
        const cid = item.commandId ? ` (${item.commandId.slice(0, 8)})` : '';
        lines.push(`  - ${item.robot} [${loc}]${cid}: ${item.message}`);
      }
      if (g.items.length > 12) lines.push(`  - ... y ${g.items.length - 12} mas`);
    }
  }

  lines.push(
    '',
    '## Pasos para resolver',
    '1. Prioriza errores bloqueantes antes que avisos o mejoras de higiene.',
    '2. Lee el contexto necesario con `rb_read_robot` y `rb_inspect_command`.',
    '3. Planifica los cambios minimos por bloques con `rb_plan_patch` y muestra el diff.',
    '4. Aplica unicamente con `rb_apply_patch(confirm=true)` y verifica con `rb_lint`.'
  );
  return lines.join('\n');
}

function buildCommandPrompt(robotName, cmd, detail) {
  const node = detail?.node || cmd;
  return [
    `# Revision de comando [${cmd.line}] en ${robotName}`,
    '',
    `- Proyecto: \`${state.selectedProject || ''}\``,
    `- Robot: \`${robotName}\``,
    `- Comando: \`${cmd.father}\` · linea \`${cmd.line}\` · id=\`${cmd.id}\``,
    `- Grupo: ${cmd.group || 'n/a'} · run_when: ${cmd.run_when ?? 'True'}`,
    '',
    '## Nodo actual',
    '```json',
    JSON.stringify(detail?.parsedCommand ? { node, parsedCommand: detail.parsedCommand } : node, null, 2),
    '```',
    '',
    '## Objetivo',
    '1. Identifica riesgos de fallo, parametros faltantes o manejo de error ausente en este comando.',
    '2. Si requiere ajuste, propone el cambio exacto con `rb_plan_patch` (sin escribir sin confirmacion).'
  ].join('\n');
}

function groupFindings(findings) {
  const byRule = new Map();
  for (const f of findings || []) {
    let entry = byRule.get(f.rule);
    if (!entry) {
      entry = { rule: f.rule, severity: f.severity, items: [], robots: new Set() };
      byRule.set(f.rule, entry);
    }
    if ((SEVERITY_RANK[f.severity] ?? 9) < (SEVERITY_RANK[entry.severity] ?? 9)) {
      entry.severity = f.severity;
    }
    entry.items.push(f);
    entry.robots.add(f.robot);
  }
  return [...byRule.values()]
    .map((g) => ({ ...g, robots: [...g.robots] }))
    .sort((a, b) => (SEVERITY_RANK[a.severity] ?? 9) - (SEVERITY_RANK[b.severity] ?? 9) || b.items.length - a.items.length);
}

function visibleLintFindings() {
  const all = state.projectData?.lint?.findings || [];
  return all.filter((f) => {
    if (state.lintScope === 'robot' && state.selectedRobot) {
      if (String(f.robot || '').toLowerCase() !== String(state.selectedRobot).toLowerCase()) return false;
    }
    if (state.lintSeverity !== 'all' && f.severity !== state.lintSeverity) return false;
    return true;
  });
}

async function ensureSubrobotLoaded(subName) {
  const key = String(subName || '').toLowerCase();
  const existing = state.subrobotCache[key];
  if (existing && (existing.loading || existing.data)) return;
  const meta = findRobotMeta(subName);
  if (!meta) {
    state.subrobotCache[key] = { loading: false, error: `El subrobot "${subName}" no existe en este .db.`, data: null };
    render();
    return;
  }
  state.subrobotCache[key] = { loading: true, error: null, data: null };
  render();
  try {
    const data = await callTool('rb_app_robot', {
      project: state.selectedProject,
      robot: meta.name,
      rowId: meta.id
    });
    state.subrobotCache[key] = { loading: false, error: null, data };
  } catch (err) {
    state.subrobotCache[key] = { loading: false, error: err.message, data: null };
  }
  render();
}

async function toggleSubrobotInline(expandKey, subName) {
  if (state.expandedSubrobots[expandKey]) {
    delete state.expandedSubrobots[expandKey];
    render();
    return;
  }
  state.expandedSubrobots[expandKey] = true;
  render();
  await ensureSubrobotLoaded(subName);
}

async function expandAllSubrobots() {
  const r = state.robotData;
  if (!r) return;
  const toLoad = [];
  const walk = (nodes, owner) => {
    for (const n of nodes || []) {
      if (n.subRobot && findRobotMeta(n.subRobot)) {
        const key = `${owner}:${n.id}`;
        state.expandedSubrobots[key] = true;
        toLoad.push(n.subRobot);
      }
      walk(n.children, owner);
      walk(n.elseBranch, owner);
    }
  };
  walk(r.tree || [], r.name);
  render();
  for (const name of new Set(toLoad)) {
    await ensureSubrobotLoaded(name);
  }
}

function collapseAllSubrobots() {
  state.expandedSubrobots = {};
  render();
}

async function openSubrobotView(subName) {
  const meta = findRobotMeta(subName);
  if (!meta) {
    showToast(`Subrobot "${subName}" no existe en este .db`);
    return;
  }
  if (state.selectedRobot && state.selectedRobot.toLowerCase() !== meta.name.toLowerCase()) {
    state.navHistory = [...state.navHistory.slice(-10), { robot: state.selectedRobot, rowId: state.selectedRowId }];
  }
  state.tab = 'flow';
  await loadRobot(state.selectedProject, meta.name, meta.id);
}

async function jumpToFinding(robotName, line) {
  const meta = findRobotMeta(robotName);
  state.tab = 'flow';
  state.pendingLine = line || null;
  if (meta && (state.selectedRobot?.toLowerCase() !== meta.name.toLowerCase() || state.selectedRowId !== meta.id)) {
    if (state.selectedRobot) {
      state.navHistory = [...state.navHistory.slice(-10), { robot: state.selectedRobot, rowId: state.selectedRowId }];
    }
    await loadRobot(state.selectedProject, meta.name, meta.id);
    return;
  }
  if (line && state.robotData) {
    state.pendingLine = null;
    const cmd = findCommandInTree(state.robotData.tree || [], (n) => String(n.line) === String(line));
    if (cmd) {
      await inspectCmd(cmd, state.robotData.name, state.robotData.rowId);
      return;
    }
  }
  syncUrl();
  render();
}

function openPromptDrawer(title, filename, text) {
  state.promptDrawer = { title, filename, text, defaultText: text };
  render();
}

async function loadBootstrap() {
  const data = await callTool('rb_app_bootstrap', {});
  if (data) {
    state.projects = data.projects || [];
    state.modules = data.modules || [];
    state.catalog = data.catalog || null;
    if (!state.inboxUrl && data.inboxUrl) state.inboxUrl = data.inboxUrl;
  }
}

async function loadProject(dbPath, preferredRobot = null) {
  if (!dbPath) {
    state.projectData = null;
    state.robotData = null;
    state.loading = false;
    render();
    return;
  }
  state.loading = true;
  state.error = null;
  state.selectedProject = matchProjectOption(dbPath);
  state.selectedCommand = null;
  state.selectedCommandRobot = null;
  state.commandDetail = null;
  state.subrobotCache = {};
  state.expandedSubrobots = {};
  state.navHistory = [];
  state.selectedLintRule = null;
  state.lintPromptKey = null;
  state.promptDrawer = null;
  render();
  try {
    const data = await callTool('rb_app_project', { project: state.selectedProject });
    state.projectData = data;
    if (data?.dbPath) state.selectedProject = data.dbPath;
    if (data?.dbPath && !state.projects.some((p) => normSlash(p.dbPath) === normSlash(data.dbPath))) {
      state.projects = [{ label: data.dbPath, dbPath: data.dbPath, source: 'manual' }, ...state.projects];
    }
    const robots = data?.robots || [];
    const hit =
      (preferredRobot && robots.find((r) => r.name.toLowerCase() === String(preferredRobot).toLowerCase())) ||
      robots[0] ||
      null;
    state.selectedRobot = hit?.name || null;
    state.selectedRowId = hit?.id ?? null;
    if (hit) {
      await loadRobot(state.selectedProject, hit.name, hit.id);
    } else {
      state.robotData = null;
      syncUrl();
    }
  } catch (err) {
    state.error = err.message;
  } finally {
    state.loading = false;
    render();
  }
}

async function loadRobot(dbPath, robotName, rowId = null) {
  if (!dbPath || !robotName) return;
  state.selectedRobot = robotName;
  state.selectedRowId = rowId;
  state.selectedCommand = null;
  state.selectedCommandRobot = null;
  state.commandDetail = null;
  state.expandedSubrobots = {};
  render();
  try {
    const args = { project: dbPath, robot: robotName };
    if (rowId !== null && rowId !== undefined) args.rowId = Number(rowId);
    state.robotData = await callTool('rb_app_robot', args);
    syncUrl();
    if (state.pendingLine) {
      const targetLine = state.pendingLine;
      state.pendingLine = null;
      const cmd = findCommandInTree(state.robotData?.tree || [], (n) => String(n.line) === String(targetLine));
      if (cmd) await inspectCmd(cmd, state.robotData.name, state.robotData.rowId);
    }
  } catch (err) {
    state.error = err.message;
  }
  render();
}

async function inspectCmd(cmd, ownerRobot = state.selectedRobot, ownerRowId = state.selectedRowId) {
  state.selectedCommand = cmd;
  state.selectedCommandRobot = ownerRobot;
  state.commandDetail = null;
  syncUrl();
  render();
  try {
    const args = {
      project: state.selectedProject,
      robot: ownerRobot,
      commandId: cmd.id || undefined,
      line: cmd.line || undefined
    };
    if (ownerRowId !== null && ownerRowId !== undefined) args.rowId = Number(ownerRowId);
    state.commandDetail = await callTool('rb_app_command_detail', args);
  } catch (err) {
    showToast(`Error: ${err.message}`);
  }
  render();
}

async function runCatalogSearch(query) {
  state.searchQuery = query;
  render();
  try {
    state.searchResults = await callTool('rb_app_search', { query, kind: 'commands' });
  } catch (err) {
    showToast(`Error buscando comandos: ${err.message}`);
  }
  render();
}

async function runDocsSearch(query) {
  state.docsQuery = query;
  if (!query.trim()) {
    state.docsResults = null;
    render();
    return;
  }
  render();
  try {
    state.docsResults = await callTool('rb_app_search', { query, kind: 'docs' });
  } catch (err) {
    showToast(`Error buscando docs: ${err.message}`);
  }
  render();
}

async function sendToChat(text) {
  if (!state.caps?.message) return;
  try {
    await app.sendMessage({ role: 'user', content: [{ type: 'text', text }] });
    showToast('Enviado a la conversacion');
  } catch (err) {
    showToast(`No se pudo enviar: ${err.message}`);
  }
}

async function attachContext(text) {
  if (!state.caps?.updateModelContext) return;
  try {
    await app.updateModelContext({ content: [{ type: 'text', text }] });
    showToast('Contexto adjuntado al proximo mensaje');
  } catch (err) {
    showToast(`Error adjuntando contexto: ${err.message}`);
  }
}

function openExternalLink(url) {
  if (!url) return;
  if (state.mode === 'mcp' && state.caps?.openLinks) {
    app.openLink({ url });
  } else {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

function filterTree(nodes, q) {
  if (!q) return nodes;
  const needle = q.toLowerCase();
  const out = [];
  for (const n of nodes || []) {
    const kids = filterTree(n.children || [], q);
    const elses = filterTree(n.elseBranch || [], q);
    const hay = `${n.line} ${n.father} ${n.moduleName} ${n.module} ${n.subRobot || ''} ${n.description} ${n.commandPreview}`.toLowerCase();
    if (hay.includes(needle) || kids.length || elses.length) {
      out.push({ ...n, children: kids, elseBranch: elses });
    }
  }
  return out;
}

function renderSubrobotBlock(expandKey, subName, visited) {
  const lower = String(subName || '').toLowerCase();
  if (visited.has(lower)) {
    return `<div class="subrobot-inline"><div class="muted">Llamada recursiva a ${esc(subName)} (omitida para evitar bucle).</div></div>`;
  }
  const entry = state.subrobotCache[lower];
  if (!entry || entry.loading) {
    return `<div class="subrobot-inline"><div class="muted">Cargando subrobot ${esc(subName)}...</div></div>`;
  }
  if (entry.error || !entry.data) {
    return `<div class="subrobot-inline"><span class="badge error">${esc(entry.error || 'No se pudo cargar el subrobot')}</span></div>`;
  }
  const sub = entry.data;
  const nextVisited = new Set(visited);
  nextVisited.add(lower);
  const subTree = filterTree(sub.tree || [], state.flowFilter);
  return `
    <div class="subrobot-inline">
      <div class="subrobot-inline-header">
        <span class="badge info">subrobot</span>
        <strong>${esc(sub.name)}</strong>
        <span class="muted">#${esc(sub.rowId)} · ${sub.stats?.commands ?? 0} comandos · ${sub.vars?.length ?? 0} vars</span>
        <div class="spacer"></div>
        <button class="small" data-open-sub="${esc(sub.name)}">Abrir solo</button>
        <button class="small" data-toggle-sub="${esc(expandKey)}" data-sub-name="${esc(sub.name)}">Ocultar</button>
      </div>
      ${subTree.length ? renderTreeNodes(subTree, false, sub.name, nextVisited) : '<div class="muted">Sin comandos en este subrobot.</div>'}
    </div>
  `;
}

function renderTreeNodes(nodes, isRoot = false, ownerRobot = state.selectedRobot, visited = new Set([String(state.selectedRobot || '').toLowerCase()])) {
  if (!nodes || !nodes.length) return '';
  return `<div class="${isRoot ? 'tree-root' : 'tree-node'}">${nodes
    .map((n) => {
      const sel = state.selectedCommand && state.selectedCommand.id === n.id && state.selectedCommandRobot === ownerRobot ? 'selected' : '';
      const label = n.father === 'module' && n.moduleName ? `${n.moduleName}.${n.module}` : n.father;
      const flags = [
        n.stop_onerror ? '<span class="badge error">stop</span>' : '',
        n.run_onerror ? '<span class="badge warn">onerr</span>' : ''
      ].join('');
      const expandKey = `${ownerRobot}:${n.id}`;
      const isExpanded = Boolean(state.expandedSubrobots[expandKey]);
      let subControls = '';
      if (n.subRobot) {
        const meta = findRobotMeta(n.subRobot);
        if (meta) {
          subControls = `
            <button class="small sub-btn" data-toggle-sub="${esc(expandKey)}" data-sub-name="${esc(meta.name)}">${isExpanded ? '▼ Ocultar' : `▶ Desplegar (${meta.commandCount ?? '?'})`}</button>
            <button class="small sub-btn" data-open-sub="${esc(meta.name)}">Abrir</button>
          `;
        } else {
          subControls = `<span class="badge error">subrobot inexistente: ${esc(n.subRobot)}</span>`;
        }
      }
      return `
        <div class="cmd-row ${sel}" data-cmd-id="${esc(n.id)}" data-cmd-line="${esc(n.line)}" data-cmd-robot="${esc(ownerRobot)}">
          <span class="cmd-line">[${esc(n.line)}]</span>
          <span class="cmd-father">${esc(label)}</span>
          <span class="cmd-desc">${esc(n.description || n.commandPreview || '')}</span>
          ${subControls}
          ${flags}
        </div>
        ${n.subRobot && isExpanded ? renderSubrobotBlock(expandKey, n.subRobot, visited) : ''}
        ${n.children?.length ? renderTreeNodes(n.children, false, ownerRobot, visited) : ''}
        ${
          n.elseBranch?.length
            ? `<div class="else-label">ELSE [${esc(n.line)}]</div>${renderTreeNodes(n.elseBranch, false, ownerRobot, visited)}`
            : ''
        }
      `;
    })
    .join('')}</div>`;
}

function renderFlowTab() {
  const r = state.robotData;
  if (!r) return '<div class="empty">Selecciona un proyecto y un robot para inspeccionar su flujo.</div>';
  const filtered = filterTree(r.tree || [], state.flowFilter);
  const canMsg = Boolean(state.caps?.message);
  const canCtx = Boolean(state.caps?.updateModelContext);
  const robotFindings = (state.projectData?.lint?.findings || []).filter(
    (f) => String(f.robot || '').toLowerCase() === String(r.name || '').toLowerCase()
  );
  const hasExpanded = Object.keys(state.expandedSubrobots).length > 0;
  const lastNav = state.navHistory[state.navHistory.length - 1] || null;
  const ownerName = state.selectedCommandRobot || r.name;

  const detailHtml = state.selectedCommand
    ? `
      <div class="card">
        <div class="card-header">
          <span class="card-title">Comando [${esc(state.selectedCommand.line)}] ${esc(state.selectedCommand.father)}</span>
          <span class="badge mono">${esc(ownerName)} · ${esc(state.selectedCommand.id.slice(0, 8))}</span>
        </div>
        <div class="muted">Grupo: ${esc(state.selectedCommand.group)} · run_when: ${esc(state.selectedCommand.run_when)}</div>
        <div class="row-actions">
          <button class="small primary" id="btn-cmd-prompt">Prompt del comando (.md)</button>
          ${canCtx ? '<button class="small" id="btn-attach-cmd">Adjuntar al contexto</button>' : ''}
          ${canMsg ? '<button class="small" id="btn-ask-cmd">Revisar con agente</button>' : ''}
        </div>
        <pre>${esc(JSON.stringify(state.commandDetail || state.selectedCommand, null, 2))}</pre>
      </div>
    `
    : '<div class="card"><div class="empty">Haz clic en cualquier comando del arbol (o dentro de un subrobot desplegado) para ver su JSON exacto.</div></div>';

  const subPills = (r.subRobots || [])
    .map((name) => {
      const meta = findRobotMeta(name);
      if (meta) {
        return `<button class="pill-btn info" data-open-sub="${esc(meta.name)}" title="Abrir subrobot ${esc(meta.name)}">${esc(meta.name)} (${meta.commandCount ?? '?'})</button>`;
      }
      return `<span class="badge error" title="No existe en el .db">${esc(name)} (falta)</span>`;
    })
    .join('');

  return `
    <div class="toolbar">
      ${lastNav ? `<button id="btn-nav-back" class="small">← Volver a ${esc(lastNav.robot)}</button>` : ''}
      <input type="search" id="flow-filter" placeholder="Filtrar comandos, subrobots, lineas o descripciones..." value="${esc(state.flowFilter)}" style="flex:1;min-width:200px" />
      <span class="badge">${r.stats?.commands ?? 0} comandos</span>
      <span class="badge">${r.vars?.length ?? 0} variables</span>
      <span class="badge">${r.modules?.length ?? 0} modulos</span>
      ${
        r.subRobots?.length
          ? `<button class="small" id="btn-toggle-all-subs">${hasExpanded ? 'Colapsar subrobots' : 'Desplegar subrobots'}</button>`
          : ''
      }
      <button class="small primary" id="btn-robot-lint-prompt">Prompt Lint (.md · ${robotFindings.length})</button>
    </div>
    ${subPills ? `<div class="subbar"><span class="muted">Subrobots:</span> ${subPills}</div>` : ''}
    <div class="split">
      <div class="card">
        <div class="card-header">
          <span class="card-title">${esc(r.name)} (#${esc(r.rowId)})</span>
          <span class="muted">${esc(r.profile?.description || 'Sin descripcion')}</span>
        </div>
        ${filtered.length ? renderTreeNodes(filtered, true, r.name) : '<div class="empty">Sin comandos coincidentes.</div>'}
      </div>
      <div>${detailHtml}</div>
    </div>
  `;
}

function renderVarsTab() {
  const r = state.robotData;
  if (!r) return '<div class="empty">Selecciona un robot para ver sus variables.</div>';
  const q = state.varFilter.toLowerCase();
  const vars = (r.vars || []).filter(
    (v) => !q || `${v.name} ${v.category} ${v.type} ${v.data} ${v.defaultValue}`.toLowerCase().includes(q)
  );
  return `
    <div class="toolbar">
      <input type="search" id="var-filter" placeholder="Filtrar variables..." value="${esc(state.varFilter)}" style="flex:1;min-width:200px" />
      <span class="badge">${vars.length} / ${(r.vars || []).length} variables</span>
    </div>
    <div class="card" style="overflow-x:auto">
      <table>
        <thead>
          <tr>
            <th>Variable</th>
            <th>Tipo / Cat</th>
            <th>data (runtime)</th>
            <th>defaultValue</th>
            <th>Estado</th>
          </tr>
        </thead>
        <tbody>
          ${
            vars.length
              ? vars
                  .map(
                    (v) => `
                <tr>
                  <td class="mono">{${esc(v.name)}}</td>
                  <td>${esc(v.type)} ${v.category ? `<span class="muted">· ${esc(v.category)}</span>` : ''}</td>
                  <td class="mono">${esc(String(v.data).slice(0, 70))}</td>
                  <td class="mono">${esc(String(v.defaultValue).slice(0, 70))}</td>
                  <td>
                    ${v.used ? '<span class="badge ok">usada</span>' : '<span class="badge warn">sin usar</span>'}
                    ${v.constant ? '<span class="badge error">CONST</span>' : ''}
                    ${v.disabled ? '<span class="badge error">DISABLED</span>' : ''}
                  </td>
                </tr>`
                  )
                  .join('')
              : '<tr><td colspan="5" class="empty">Sin variables.</td></tr>'
          }
        </tbody>
      </table>
    </div>
  `;
}

function renderLintTab() {
  const lint = state.projectData?.lint;
  if (!lint) return '<div class="empty">Sin datos de lint.</div>';
  const findings = visibleLintFindings();
  const groups = groupFindings(findings);
  const canMsg = Boolean(state.caps?.message);

  let activeGroup = groups.find((g) => g.rule === state.selectedLintRule) || groups[0] || null;
  if (activeGroup) {
    state.selectedLintRule = activeGroup.rule;
    const promptKey = `${state.selectedProject}|${state.lintScope}|${state.selectedRobot}|${state.lintSeverity}|${activeGroup.rule}|${activeGroup.items.length}`;
    if (state.lintPromptKey !== promptKey) {
      state.lintPromptKey = promptKey;
      state.lintPromptText = buildRulePrompt(activeGroup);
    }
  } else {
    state.selectedLintRule = null;
  }

  const allCount = (lint.findings || []).length;
  const robotCount = (lint.findings || []).filter(
    (f) => String(f.robot || '').toLowerCase() === String(state.selectedRobot || '').toLowerCase()
  ).length;

  const detailHtml = activeGroup
    ? (() => {
        const guide = guideFor(activeGroup.rule);
        const sevClass = activeGroup.severity === 'error' ? 'error' : activeGroup.severity === 'warn' ? 'warn' : 'info';
        return `
          <div class="card">
            <div class="card-header">
              <div>
                <span class="badge ${sevClass}">${esc(activeGroup.severity)}</span>
                <span class="card-title" style="margin-left:6px">${esc(guide.title)}</span>
              </div>
              <span class="badge mono">${esc(activeGroup.rule)} · x${activeGroup.items.length}</span>
            </div>

            <div class="diag-section">
              <div class="diag-label">Por que puede fallar</div>
              <div>${esc(guide.why)}</div>
            </div>

            <div class="diag-section">
              <div class="diag-label">Como queda un flujo bien estructurado</div>
              <pre>${esc(guide.pattern)}</pre>
            </div>

            <div class="diag-section">
              <div class="diag-label">Ocurrencias (${activeGroup.items.length})</div>
              <div class="occ-list">
                ${activeGroup.items
                  .map(
                    (f, idx) => `
                  <div class="occ-row">
                    <div class="occ-main">
                      <span class="mono"><strong>${esc(f.robot)}</strong>${f.line ? ` [${esc(f.line)}]` : ''}</span>
                      <span class="muted">${esc(f.message)}</span>
                    </div>
                    <div class="occ-actions">
                      <button class="small" data-jump-robot="${esc(f.robot)}" data-jump-line="${esc(f.line || '')}">Ir al flujo</button>
                      <button class="small" data-occ-prompt="${idx}">Prompt</button>
                    </div>
                  </div>`
                  )
                  .join('')}
              </div>
            </div>

            <div class="diag-section">
              <div class="card-header" style="margin-bottom:4px">
                <span class="diag-label" style="margin:0">Prompt editable para agente (directo)</span>
                <div class="row-actions" style="margin:0">
                  <button class="small" id="btn-reset-rule-prompt">Restaurar</button>
                  <button class="small" id="btn-copy-rule-prompt">Copiar</button>
                  <button class="small primary" id="btn-dl-rule-prompt">Descargar .md</button>
                  ${canMsg ? '<button class="small primary" id="btn-send-rule-prompt">Enviar al agente</button>' : ''}
                </div>
              </div>
              <textarea id="lint-prompt-editor" class="prompt-box" rows="12">${esc(state.lintPromptText)}</textarea>
            </div>
          </div>
        `;
      })()
    : '<div class="card"><div class="empty">Sin hallazgos para este filtro.</div></div>';

  return `
    <div class="toolbar">
      <span class="badge ${lint.counts?.error ? 'error' : 'ok'}">Salud: ${lint.score ?? '?'}/100</span>
      <span class="badge error">${lint.counts?.error ?? 0} errores</span>
      <span class="badge warn">${lint.counts?.warn ?? 0} avisos</span>
      <span class="badge info">${lint.counts?.info ?? 0} info</span>
      <div class="seg">
        <button class="small ${state.lintScope === 'all' ? 'primary' : ''}" data-lint-scope="all">Proyecto (${allCount})</button>
        ${
          state.selectedRobot
            ? `<button class="small ${state.lintScope === 'robot' ? 'primary' : ''}" data-lint-scope="robot">Solo ${esc(state.selectedRobot)} (${robotCount})</button>`
            : ''
        }
      </div>
      <select id="lint-sev">
        <option value="all" ${state.lintSeverity === 'all' ? 'selected' : ''}>Todas las severidades</option>
        <option value="error" ${state.lintSeverity === 'error' ? 'selected' : ''}>Solo errores</option>
        <option value="warn" ${state.lintSeverity === 'warn' ? 'selected' : ''}>Solo avisos</option>
        <option value="info" ${state.lintSeverity === 'info' ? 'selected' : ''}>Solo info</option>
      </select>
      <div class="spacer"></div>
      <button class="small primary" id="btn-export-all-lint">Prompt consolidado (.md)</button>
    </div>
    <div class="split lint-split">
      <div class="card">
        <div class="card-header">
          <span class="card-title">Reglas detectadas (${groups.length})</span>
          <span class="muted">${findings.length} ocurrencias agrupadas</span>
        </div>
        ${
          groups.length
            ? groups
                .map((g) => {
                  const guide = guideFor(g.rule);
                  const active = activeGroup && activeGroup.rule === g.rule ? 'selected' : '';
                  const sevClass = g.severity === 'error' ? 'error' : g.severity === 'warn' ? 'warn' : 'info';
                  return `
                  <div class="rule-row ${active}" data-lint-rule="${esc(g.rule)}">
                    <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
                      <span class="badge ${sevClass}">${esc(g.severity)}</span>
                      <strong>${esc(guide.title)}</strong>
                      <div class="spacer"></div>
                      <span class="badge mono">x${g.items.length}</span>
                    </div>
                    <div class="muted" style="margin-top:3px">
                      <span class="mono">${esc(g.rule)}</span> · ${esc(g.robots.slice(0, 4).join(', '))}${g.robots.length > 4 ? ` +${g.robots.length - 4}` : ''}
                    </div>
                  </div>`;
                })
                .join('')
            : '<div class="empty">Sin hallazgos para este filtro.</div>'
        }
      </div>
      <div>${detailHtml}</div>
    </div>
  `;
}

function renderModulesTab() {
  const mods = state.modules || [];
  const res = state.searchResults;
  return `
    <div class="toolbar">
      <input type="search" id="cmd-search-input" placeholder="Buscar en comandos nativos y modulos instalados (ej. sftp, excel, xml, gmail)..." value="${esc(state.searchQuery)}" style="flex:1;min-width:220px" />
      <button class="primary" id="cmd-search-btn">Buscar</button>
    </div>
    ${
      res
        ? `
      <div class="card">
        <div class="card-header">
          <span class="card-title">Resultados para "${esc(state.searchQuery)}"</span>
          <span class="badge">${(res.commands?.length || 0) + (res.moduleCommands?.length || 0)} coincidencias</span>
        </div>
        ${(res.commands || [])
          .map(
            (c) => `
          <div class="doc-item">
            <div><span class="badge info">${esc(c.group)}</span> <strong>${esc(c.title)}</strong> <span class="mono muted">(${esc(c.name)})</span></div>
            <div class="muted">${esc(c.description || '')}</div>
            ${c.params?.length ? `<div class="mono muted">params: ${esc(c.params.map((p) => p.name).join(', '))}</div>` : ''}
          </div>`
          )
          .join('')}
        ${(res.moduleCommands || [])
          .map(
            (m) => `
          <div class="doc-item">
            <div><span class="badge ok">modulo ${esc(m.moduleName)}</span> <strong>${esc(m.title)}</strong> <span class="mono muted">(${esc(m.command)})</span></div>
            <div class="muted">${esc(m.description || '')}</div>
            ${m.inputs?.length ? `<div class="mono muted">inputs: ${esc(m.inputs.map((i) => `${i.id}:${i.type}`).join(', '))}</div>` : ''}
          </div>`
          )
          .join('')}
      </div>
    `
        : ''
    }
    <div class="card">
      <div class="card-header">
        <span class="card-title">Modulos externos instalados en Studio (${mods.length})</span>
        <span class="muted">Catalogo nativo: ${state.catalog?.missing ? 'no configurado' : `${state.catalog?.total ?? 0} comandos`}</span>
      </div>
      ${
        mods.length
          ? mods
              .map(
                (m) => `
        <details class="doc-item">
          <summary style="cursor:pointer">
            <strong>${esc(m.name)}</strong> <span class="muted">v${esc(m.version || '?')} · ${m.commandCount} comandos</span>
            ${m.warnings?.length ? `<span class="badge error">${m.warnings.length} aviso binario</span>` : ''}
          </summary>
          <div class="muted" style="margin:6px 0">${esc(m.description)}</div>
          ${(m.warnings || []).map((w) => `<div class="badge error" style="margin-bottom:6px">${esc(w)}</div>`).join('')}
          ${(m.commands || [])
            .map(
              (c) => `
            <div style="padding:4px 0 4px 10px;border-left:2px solid var(--color-border-primary,#2a2f3d);margin:4px 0">
              <div class="mono"><strong>${esc(c.module)}</strong> — ${esc(c.title)}</div>
              <div class="muted">${esc(c.inputs.map((i) => `${i.id} (${i.type})`).join(', '))}</div>
            </div>`
            )
            .join('')}
        </details>`
              )
              .join('')
          : '<div class="empty">Sin modulos detectados. Configura ROCKETBOT_HOME si tienes Rocketbot Studio instalado.</div>'
      }
    </div>
  `;
}

function renderDocsTab() {
  const res = state.docsResults;
  return `
    <div class="toolbar">
      <input type="search" id="docs-search-input" placeholder="Buscar en los articulos locales de docs.rocketbot.com..." value="${esc(state.docsQuery)}" style="flex:1;min-width:220px" />
      <button class="primary" id="docs-search-btn">Buscar docs</button>
    </div>
    <div class="card">
      ${
        !res
          ? '<div class="empty">Escribe un tema (ej. selenium, excel, variables, orquestador, try catch, modulos) para buscar en docs.rocketbot.com. Si aun no tienes el indice local, ejecuta npm run docs:crawl.</div>'
          : res.docs?.length
          ? `
            <div class="muted" style="margin-bottom:8px">${res.docsTotal} coincidencias encontradas</div>
            ${res.docs
              .map(
                (d) => `
              <div class="doc-item">
                <button class="link-btn" data-doc-url="${esc(d.url)}">${esc(d.title)}</button>
                <div class="muted mono" style="font-size:11px">${esc(d.url)}</div>
                <div style="margin-top:4px">${esc(d.snippet)}</div>
              </div>`
              )
              .join('')}
          `
          : '<div class="empty">Sin articulos coincidentes (o falta generar el indice con npm run docs:crawl).</div>'
      }
    </div>
  `;
}

function renderLogsTab() {
  const logs = state.projectData?.logs;
  const backups = state.projectData?.backups || [];
  return `
    <div class="split">
      <div class="card">
        <div class="card-header">
          <span class="card-title">Logs recientes (${logs?.files?.length ?? 0} archivos)</span>
          <span class="badge ${logs?.errorLines?.length ? 'error' : 'ok'}">${logs?.errorLines?.length ?? 0} errores</span>
        </div>
        ${(logs?.files || [])
          .slice(0, 6)
          .map((f) => `<div class="muted mono">${esc(f.file)} · ${f.lines} l · ${f.errors} err</div>`)
          .join('')}
        <pre>${esc(
          (logs?.errorLines?.length ? logs.errorLines : logs?.entries || [])
            .map((e) => `[${e.file}] ${e.text}`)
            .join('\n') || 'Sin logs disponibles.'
        )}</pre>
      </div>
      <div class="card">
        <div class="card-header">
          <span class="card-title">Backups recientes (${backups.length})</span>
        </div>
        ${
          backups.length
            ? backups
                .map(
                  (b) => `
              <div class="doc-item">
                <div class="mono" style="font-size:11.5px">${esc(b.file)}</div>
                <div class="muted">${Math.round(b.size / 1024)} KB · ${esc(b.mtime)}</div>
              </div>`
                )
                .join('')
            : '<div class="empty">Sin backups aun.</div>'
        }
      </div>
    </div>
  `;
}

function renderPromptDrawer() {
  const d = state.promptDrawer;
  if (!d) return '';
  const canMsg = Boolean(state.caps?.message);
  return `
    <div class="modal-backdrop" id="prompt-backdrop">
      <div class="modal-card">
        <div class="card-header">
          <span class="card-title">${esc(d.title)}</span>
          <button class="small" id="btn-close-drawer">Cerrar</button>
        </div>
        <div class="muted" style="margin-bottom:8px">Edita el prompt libremente antes de copiarlo o descargarlo como Markdown.</div>
        <textarea id="drawer-prompt-editor" class="prompt-box" rows="18">${esc(d.text)}</textarea>
        <div class="row-actions">
          <button class="small" id="btn-drawer-reset">Restaurar</button>
          <button class="small" id="btn-drawer-copy">Copiar</button>
          <button class="small primary" id="btn-drawer-download">Descargar .md</button>
          ${canMsg ? '<button class="small primary" id="btn-drawer-send">Enviar al agente</button>' : ''}
        </div>
      </div>
    </div>
  `;
}

function render() {
  const root = document.getElementById('app');
  if (!root) return;

  const robots = state.projectData?.robots || [];
  const stats = state.projectData?.stats;
  const lint = state.projectData?.lint;
  const canCtx = Boolean(state.caps?.updateModelContext);

  const tabs = [
    { id: 'flow', label: 'Flujo' },
    { id: 'vars', label: `Variables (${state.robotData?.vars?.length ?? 0})` },
    { id: 'lint', label: `Lint (${lint?.counts?.error ?? 0}E / ${lint?.counts?.warn ?? 0}W)` },
    { id: 'modules', label: `Modulos y Catalogo (${state.modules.length})` },
    { id: 'docs', label: 'Docs Rocketbot' },
    { id: 'logs', label: 'Logs y Backups' }
  ];

  let bodyHtml = '';
  if (state.loading) {
    bodyHtml = '<div class="empty">Cargando proyecto Rocketbot...</div>';
  } else if (state.error) {
    bodyHtml = `<div class="card"><span class="badge error">Error</span><pre>${esc(state.error)}</pre></div>`;
  } else {
    switch (state.tab) {
      case 'flow':
        bodyHtml = renderFlowTab();
        break;
      case 'vars':
        bodyHtml = renderVarsTab();
        break;
      case 'lint':
        bodyHtml = renderLintTab();
        break;
      case 'modules':
        bodyHtml = renderModulesTab();
        break;
      case 'docs':
        bodyHtml = renderDocsTab();
        break;
      case 'logs':
        bodyHtml = renderLogsTab();
        break;
    }
  }

  root.innerHTML = `
    <div class="shell">
      <div class="topbar">
        <div class="brand">
          <span class="brand-dot"></span> Rocketbot Studio
          <span class="badge">${state.mode === 'mcp' ? 'MCP App' : 'Web'}</span>
        </div>
        <select id="sel-project" title="Proyecto (.db)">
          ${
            state.projects.length
              ? state.projects
                  .map(
                    (p) =>
                      `<option value="${esc(p.dbPath)}" ${normSlash(p.dbPath) === normSlash(state.selectedProject) ? 'selected' : ''}>${esc(p.label)}</option>`
                  )
                  .join('')
              : `<option value="${esc(state.selectedProject || '')}">${esc(state.selectedProject || '(sin proyectos)')}</option>`
          }
        </select>
        <select id="sel-robot" title="Robot">
          ${robots
            .map(
              (r) =>
                `<option value="${esc(r.id)}" ${r.id === state.selectedRowId ? 'selected' : ''}>${esc(r.name)} (#${r.id})${r.isDuplicate ? ' [DUP]' : ''}</option>`
            )
            .join('')}
        </select>
        ${stats?.duplicates ? `<span class="badge error">${stats.duplicates} dup</span>` : ''}
        ${lint ? `<span class="badge ${lint.counts?.error ? 'error' : 'ok'}">${lint.score}/100</span>` : ''}
        <div class="spacer"></div>
        ${state.inboxUrl ? `<a class="btn-link" href="${esc(state.inboxUrl)}">Bandeja</a>` : ''}
        <button id="btn-open-path" title="Abrir una ruta directa a robot.db">Abrir .db</button>
        ${canCtx && state.robotData ? '<button id="btn-attach-robot" title="Adjuntar resumen del robot actual">Adjuntar robot</button>' : ''}
        <button id="btn-reload">Recargar</button>
      </div>
      <div class="tabs">
        ${tabs
          .map((t) => `<button class="tab ${state.tab === t.id ? 'active' : ''}" data-tab="${t.id}">${esc(t.label)}</button>`)
          .join('')}
      </div>
      <div class="content">${bodyHtml}</div>
      ${renderPromptDrawer()}
      ${state.toast ? `<div class="toast">${esc(state.toast)}</div>` : ''}
    </div>
  `;

  bindEvents();
}

function findTreeForRobot(robotName) {
  if (state.robotData && String(state.robotData.name || '').toLowerCase() === String(robotName || '').toLowerCase()) {
    return { tree: state.robotData.tree || [], rowId: state.robotData.rowId };
  }
  const cached = state.subrobotCache[String(robotName || '').toLowerCase()]?.data;
  if (cached) return { tree: cached.tree || [], rowId: cached.rowId };
  return { tree: [], rowId: null };
}

function bindEvents() {
  const selProj = document.getElementById('sel-project');
  if (selProj) {
    selProj.onchange = () => loadProject(selProj.value);
  }
  const selRob = document.getElementById('sel-robot');
  if (selRob) {
    selRob.onchange = () => {
      const id = Number(selRob.value);
      const hit = (state.projectData?.robots || []).find((r) => r.id === id);
      if (hit) {
        state.navHistory = [];
        loadRobot(state.selectedProject, hit.name, hit.id);
      }
    };
  }
  const btnOpenPath = document.getElementById('btn-open-path');
  if (btnOpenPath) {
    btnOpenPath.onclick = () => {
      const entered = window.prompt('Ruta a la carpeta del proyecto o al archivo .db:', state.selectedProject || '');
      if (entered && entered.trim()) loadProject(entered.trim());
    };
  }
  const btnReload = document.getElementById('btn-reload');
  if (btnReload) {
    btnReload.onclick = async () => {
      await loadBootstrap();
      await loadProject(state.selectedProject, state.selectedRobot);
      showToast('Actualizado');
    };
  }
  const btnAttachRobot = document.getElementById('btn-attach-robot');
  if (btnAttachRobot) {
    btnAttachRobot.onclick = () => {
      const r = state.robotData;
      attachContext(
        `Contexto seleccionado en Rocketbot Studio Inspector:\nProyecto: ${state.selectedProject}\nRobot: ${r.name} (#${r.rowId})\nComandos: ${r.stats?.commands}\nVariables: ${(r.vars || []).map((v) => v.name).join(', ')}\nModulos declarados: ${(r.modules || []).map((m) => m.name).join(', ') || '(ninguno)'}`
      );
    };
  }
  document.querySelectorAll('.tab').forEach((el) => {
    el.onclick = () => {
      state.tab = el.dataset.tab;
      syncUrl();
      render();
    };
  });
  const btnNavBack = document.getElementById('btn-nav-back');
  if (btnNavBack) {
    btnNavBack.onclick = () => {
      const prev = state.navHistory.pop();
      if (prev) loadRobot(state.selectedProject, prev.robot, prev.rowId);
    };
  }
  const btnToggleAllSubs = document.getElementById('btn-toggle-all-subs');
  if (btnToggleAllSubs) {
    btnToggleAllSubs.onclick = () => {
      if (Object.keys(state.expandedSubrobots).length > 0) collapseAllSubrobots();
      else expandAllSubrobots();
    };
  }
  const btnRobotLintPrompt = document.getElementById('btn-robot-lint-prompt');
  if (btnRobotLintPrompt) {
    btnRobotLintPrompt.onclick = () => {
      const r = state.robotData;
      if (!r) return;
      const robotFindings = (state.projectData?.lint?.findings || []).filter(
        (f) => String(f.robot || '').toLowerCase() === String(r.name || '').toLowerCase()
      );
      openPromptDrawer(
        `Prompt Lint · ${r.name}`,
        `${r.name}-lint.md`,
        buildRobotLintPrompt(r.name, robotFindings)
      );
    };
  }
  const flowFilter = document.getElementById('flow-filter');
  if (flowFilter) {
    flowFilter.oninput = (e) => {
      state.flowFilter = e.target.value;
      render();
      const inp = document.getElementById('flow-filter');
      if (inp) {
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
    };
  }
  const varFilter = document.getElementById('var-filter');
  if (varFilter) {
    varFilter.oninput = (e) => {
      state.varFilter = e.target.value;
      render();
      const inp = document.getElementById('var-filter');
      if (inp) {
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
    };
  }
  document.querySelectorAll('[data-toggle-sub]').forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      toggleSubrobotInline(btn.dataset.toggleSub, btn.dataset.subName);
    };
  });
  document.querySelectorAll('[data-open-sub]').forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      openSubrobotView(btn.dataset.openSub);
    };
  });
  document.querySelectorAll('.cmd-row').forEach((el) => {
    el.onclick = () => {
      const id = el.dataset.cmdId;
      const line = el.dataset.cmdLine;
      const owner = el.dataset.cmdRobot || state.selectedRobot;
      const { tree, rowId } = findTreeForRobot(owner);
      const cmd = findCommandInTree(tree, (n) => n.id === id && n.line === line);
      if (cmd) inspectCmd(cmd, owner, rowId);
    };
  });
  const btnCmdPrompt = document.getElementById('btn-cmd-prompt');
  if (btnCmdPrompt) {
    btnCmdPrompt.onclick = () => {
      const c = state.selectedCommand;
      if (!c) return;
      const owner = state.selectedCommandRobot || state.selectedRobot || 'robot';
      openPromptDrawer(
        `Prompt comando [${c.line}] · ${owner}`,
        `${owner}-L${String(c.line).replace(/[^a-zA-Z0-9_-]/g, '_')}.md`,
        buildCommandPrompt(owner, c, state.commandDetail)
      );
    };
  }
  const btnAttachCmd = document.getElementById('btn-attach-cmd');
  if (btnAttachCmd) {
    btnAttachCmd.onclick = () => {
      attachContext(
        `Comando seleccionado en ${state.selectedCommandRobot || state.selectedRobot} (${state.selectedProject}):\n${JSON.stringify(state.commandDetail || state.selectedCommand, null, 2)}`
      );
    };
  }
  const btnAskCmd = document.getElementById('btn-ask-cmd');
  if (btnAskCmd) {
    btnAskCmd.onclick = () => {
      const c = state.selectedCommand;
      const owner = state.selectedCommandRobot || state.selectedRobot;
      sendToChat(buildCommandPrompt(owner, c, state.commandDetail));
    };
  }
  const lintSev = document.getElementById('lint-sev');
  if (lintSev) {
    lintSev.onchange = () => {
      state.lintSeverity = lintSev.value;
      state.lintPromptKey = null;
      render();
    };
  }
  document.querySelectorAll('[data-lint-scope]').forEach((btn) => {
    btn.onclick = () => {
      state.lintScope = btn.dataset.lintScope;
      state.lintPromptKey = null;
      render();
    };
  });
  document.querySelectorAll('[data-lint-rule]').forEach((el) => {
    el.onclick = () => {
      state.selectedLintRule = el.dataset.lintRule;
      state.lintPromptKey = null;
      render();
    };
  });
  document.querySelectorAll('[data-jump-robot]').forEach((btn) => {
    btn.onclick = () => jumpToFinding(btn.dataset.jumpRobot, btn.dataset.jumpLine || null);
  });
  document.querySelectorAll('[data-occ-prompt]').forEach((btn) => {
    btn.onclick = () => {
      const groups = groupFindings(visibleLintFindings());
      const active = groups.find((g) => g.rule === state.selectedLintRule) || groups[0];
      const item = active?.items?.[Number(btn.dataset.occPrompt)];
      if (!item) return;
      openPromptDrawer(
        `Prompt puntual · ${item.robot}${item.line ? ` [${item.line}]` : ''}`,
        `${item.robot}-${item.rule}.md`,
        buildSingleFindingPrompt(item)
      );
    };
  });
  const btnExportAllLint = document.getElementById('btn-export-all-lint');
  if (btnExportAllLint) {
    btnExportAllLint.onclick = () => {
      const list = visibleLintFindings();
      const label = state.lintScope === 'robot' && state.selectedRobot ? state.selectedRobot : 'proyecto';
      openPromptDrawer(
        `Prompt Lint consolidado · ${label}`,
        `${label}-lint.md`,
        buildRobotLintPrompt(label, list)
      );
    };
  }
  const lintEditor = document.getElementById('lint-prompt-editor');
  if (lintEditor) {
    lintEditor.oninput = (e) => {
      state.lintPromptText = e.target.value;
    };
  }
  const btnResetRulePrompt = document.getElementById('btn-reset-rule-prompt');
  if (btnResetRulePrompt) {
    btnResetRulePrompt.onclick = () => {
      state.lintPromptKey = null;
      render();
    };
  }
  const btnCopyRulePrompt = document.getElementById('btn-copy-rule-prompt');
  if (btnCopyRulePrompt) {
    btnCopyRulePrompt.onclick = () => copyText(state.lintPromptText);
  }
  const btnDlRulePrompt = document.getElementById('btn-dl-rule-prompt');
  if (btnDlRulePrompt) {
    btnDlRulePrompt.onclick = () => downloadMarkdown(`lint-${state.selectedLintRule || 'prompt'}.md`, state.lintPromptText);
  }
  const btnSendRulePrompt = document.getElementById('btn-send-rule-prompt');
  if (btnSendRulePrompt) {
    btnSendRulePrompt.onclick = () => sendToChat(state.lintPromptText);
  }
  const drawerEditor = document.getElementById('drawer-prompt-editor');
  if (drawerEditor) {
    drawerEditor.oninput = (e) => {
      if (state.promptDrawer) state.promptDrawer.text = e.target.value;
    };
  }
  const btnCloseDrawer = document.getElementById('btn-close-drawer');
  if (btnCloseDrawer) {
    btnCloseDrawer.onclick = () => {
      state.promptDrawer = null;
      render();
    };
  }
  const promptBackdrop = document.getElementById('prompt-backdrop');
  if (promptBackdrop) {
    promptBackdrop.onclick = (e) => {
      if (e.target === promptBackdrop) {
        state.promptDrawer = null;
        render();
      }
    };
  }
  const btnDrawerReset = document.getElementById('btn-drawer-reset');
  if (btnDrawerReset) {
    btnDrawerReset.onclick = () => {
      if (!state.promptDrawer) return;
      state.promptDrawer.text = state.promptDrawer.defaultText;
      render();
    };
  }
  const btnDrawerCopy = document.getElementById('btn-drawer-copy');
  if (btnDrawerCopy) {
    btnDrawerCopy.onclick = () => {
      if (state.promptDrawer) copyText(state.promptDrawer.text);
    };
  }
  const btnDrawerDownload = document.getElementById('btn-drawer-download');
  if (btnDrawerDownload) {
    btnDrawerDownload.onclick = () => {
      if (state.promptDrawer) downloadMarkdown(state.promptDrawer.filename, state.promptDrawer.text);
    };
  }
  const btnDrawerSend = document.getElementById('btn-drawer-send');
  if (btnDrawerSend) {
    btnDrawerSend.onclick = () => {
      if (state.promptDrawer) sendToChat(state.promptDrawer.text);
    };
  }
  const cmdSearchBtn = document.getElementById('cmd-search-btn');
  const cmdSearchInp = document.getElementById('cmd-search-input');
  if (cmdSearchBtn && cmdSearchInp) {
    cmdSearchBtn.onclick = () => runCatalogSearch(cmdSearchInp.value);
    cmdSearchInp.onkeydown = (e) => {
      if (e.key === 'Enter') runCatalogSearch(cmdSearchInp.value);
    };
  }
  const docsSearchBtn = document.getElementById('docs-search-btn');
  const docsSearchInp = document.getElementById('docs-search-input');
  if (docsSearchBtn && docsSearchInp) {
    docsSearchBtn.onclick = () => runDocsSearch(docsSearchInp.value);
    docsSearchInp.onkeydown = (e) => {
      if (e.key === 'Enter') runDocsSearch(docsSearchInp.value);
    };
  }
  document.querySelectorAll('[data-doc-url]').forEach((btn) => {
    btn.onclick = () => openExternalLink(btn.dataset.docUrl);
  });
}

app.ontoolinput = ({ arguments: args }) => {
  if (args?.tab && VALID_TABS.has(args.tab)) state.tab = args.tab;
  state.loading = true;
  render();
};

app.ontoolresult = async (result) => {
  const sc = result?.structuredContent;
  if (sc) {
    if (sc.tab && VALID_TABS.has(sc.tab)) state.tab = sc.tab;
    if (Array.isArray(sc.projects) && sc.projects.length) state.projects = sc.projects;
    if (state.connected) {
      await loadBootstrap();
      await loadProject(sc.selectedProject || state.projects[0]?.dbPath, sc.selectedRobot || null);
    } else {
      state.selectedProject = sc.selectedProject || null;
      state.selectedRobot = sc.selectedRobot || null;
    }
  }
};

app.onhostcontextchanged = (ctx) => {
  if (ctx?.theme) applyDocumentTheme(ctx.theme);
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
};

async function tryConnectMcp() {
  if (typeof window === 'undefined' || window.parent === window) return false;
  try {
    await Promise.race([
      app.connect(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 1500))
    ]);
    return true;
  } catch {
    return false;
  }
}

async function init() {
  const urlParams = readUrlParams();
  if (urlParams.tab) state.tab = urlParams.tab;
  if (urlParams.project) state.selectedProject = urlParams.project;
  if (urlParams.robot) state.selectedRobot = urlParams.robot;
  if (urlParams.line) state.pendingLine = urlParams.line;
  if (urlParams.inbox) state.inboxUrl = urlParams.inbox;

  render();

  const mcpOk = await tryConnectMcp();
  if (mcpOk) {
    state.mode = 'mcp';
    state.connected = true;
    state.caps = app.getHostCapabilities() || {};
    const ctx = app.getHostContext();
    if (ctx?.theme) applyDocumentTheme(ctx.theme);
    if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  } else {
    state.mode = 'web';
    state.connected = true;
    state.caps = { openLinks: true };
  }

  await loadBootstrap();
  const initialProj = state.selectedProject || state.projects[0]?.dbPath || null;
  await loadProject(initialProj, state.selectedRobot);
}

init().catch((err) => {
  state.loading = false;
  state.error = err?.message || String(err);
  render();
});
