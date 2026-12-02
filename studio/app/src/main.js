import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables
} from '@modelcontextprotocol/ext-apps';

const app = new App({ name: 'Rocketbot Studio Inspector', version: '0.2.0' }, {});
const VALID_TABS = new Set(['flow', 'vars', 'lint', 'modules', 'docs', 'logs']);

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
  commandDetail: null,
  pendingLine: null,
  inboxUrl: null,
  flowFilter: '',
  varFilter: '',
  lintSeverity: 'all',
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
  state.commandDetail = null;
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
  state.commandDetail = null;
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
      if (cmd) await inspectCmd(cmd);
    }
  } catch (err) {
    state.error = err.message;
  }
  render();
}

async function inspectCmd(cmd) {
  state.selectedCommand = cmd;
  state.commandDetail = null;
  syncUrl();
  render();
  try {
    const args = {
      project: state.selectedProject,
      robot: state.selectedRobot,
      commandId: cmd.id || undefined,
      line: cmd.line || undefined
    };
    if (state.selectedRowId !== null) args.rowId = Number(state.selectedRowId);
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
    const hay = `${n.line} ${n.father} ${n.moduleName} ${n.module} ${n.description} ${n.commandPreview}`.toLowerCase();
    if (hay.includes(needle) || kids.length || elses.length) {
      out.push({ ...n, children: kids, elseBranch: elses });
    }
  }
  return out;
}

function renderTreeNodes(nodes, isRoot = false) {
  if (!nodes || !nodes.length) return '';
  return `<div class="${isRoot ? 'tree-root' : 'tree-node'}">${nodes
    .map((n) => {
      const sel = state.selectedCommand && state.selectedCommand.id === n.id ? 'selected' : '';
      const label = n.father === 'module' && n.moduleName ? `${n.moduleName}.${n.module}` : n.father;
      const flags = [
        n.stop_onerror ? '<span class="badge error">stop</span>' : '',
        n.run_onerror ? '<span class="badge warn">onerr</span>' : ''
      ].join('');
      return `
        <div class="cmd-row ${sel}" data-cmd-id="${esc(n.id)}" data-cmd-line="${esc(n.line)}">
          <span class="cmd-line">[${esc(n.line)}]</span>
          <span class="cmd-father">${esc(label)}</span>
          <span class="cmd-desc">${esc(n.description || n.commandPreview || '')}</span>
          ${flags}
        </div>
        ${n.children?.length ? renderTreeNodes(n.children, false) : ''}
        ${
          n.elseBranch?.length
            ? `<div class="else-label">ELSE [${esc(n.line)}]</div>${renderTreeNodes(n.elseBranch, false)}`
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

  const detailHtml = state.selectedCommand
    ? `
      <div class="card">
        <div class="card-header">
          <span class="card-title">Comando [${esc(state.selectedCommand.line)}] ${esc(state.selectedCommand.father)}</span>
          <span class="badge mono">${esc(state.selectedCommand.id.slice(0, 8))}</span>
        </div>
        <div class="muted">Grupo: ${esc(state.selectedCommand.group)} · run_when: ${esc(state.selectedCommand.run_when)}</div>
        <div class="row-actions">
          ${canCtx ? '<button class="small" id="btn-attach-cmd">Adjuntar al contexto</button>' : ''}
          ${canMsg ? '<button class="small primary" id="btn-ask-cmd">Revisar con agente</button>' : ''}
        </div>
        <pre>${esc(JSON.stringify(state.commandDetail || state.selectedCommand, null, 2))}</pre>
      </div>
    `
    : '<div class="card"><div class="empty">Haz clic en cualquier comando del arbol para ver su JSON exacto.</div></div>';

  return `
    <div class="toolbar">
      <input type="search" id="flow-filter" placeholder="Filtrar comandos, lineas o descripciones..." value="${esc(state.flowFilter)}" style="flex:1;min-width:200px" />
      <span class="badge">${r.stats?.commands ?? 0} comandos</span>
      <span class="badge">${r.vars?.length ?? 0} variables</span>
      <span class="badge">${r.modules?.length ?? 0} modulos declarados</span>
      ${r.subRobots?.length ? `<span class="badge info">subrobots: ${esc(r.subRobots.join(', '))}</span>` : ''}
    </div>
    <div class="split">
      <div class="card">
        <div class="card-header">
          <span class="card-title">${esc(r.name)} (#${esc(r.rowId)})</span>
          <span class="muted">${esc(r.profile?.description || 'Sin descripcion')}</span>
        </div>
        ${filtered.length ? renderTreeNodes(filtered, true) : '<div class="empty">Sin comandos coincidentes.</div>'}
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
  const findings = (lint.findings || []).filter(
    (f) => state.lintSeverity === 'all' || f.severity === state.lintSeverity
  );
  const canMsg = Boolean(state.caps?.message);
  return `
    <div class="toolbar">
      <span class="badge ${lint.counts?.error ? 'error' : 'ok'}">Salud: ${lint.score ?? '?'}/100</span>
      <span class="badge error">${lint.counts?.error ?? 0} errores</span>
      <span class="badge warn">${lint.counts?.warn ?? 0} avisos</span>
      <span class="badge info">${lint.counts?.info ?? 0} info</span>
      <div class="spacer"></div>
      <select id="lint-sev">
        <option value="all" ${state.lintSeverity === 'all' ? 'selected' : ''}>Todas las severidades</option>
        <option value="error" ${state.lintSeverity === 'error' ? 'selected' : ''}>Solo errores</option>
        <option value="warn" ${state.lintSeverity === 'warn' ? 'selected' : ''}>Solo avisos</option>
        <option value="info" ${state.lintSeverity === 'info' ? 'selected' : ''}>Solo info</option>
      </select>
    </div>
    <div class="card">
      ${
        findings.length
          ? findings
              .map(
                (f, i) => `
            <div class="doc-item">
              <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
                <span class="badge ${f.severity === 'error' ? 'error' : f.severity === 'warn' ? 'warn' : 'info'}">${esc(f.severity)}</span>
                <span class="mono">${esc(f.robot)}${f.line ? ` [${esc(f.line)}]` : ''}</span>
                <span class="badge">${esc(f.rule)}</span>
                ${canMsg ? `<button class="small" data-fix-idx="${i}">Pedir fix</button>` : ''}
              </div>
              <div style="margin-top:4px">${esc(f.message)}</div>
              ${f.fix ? `<div class="muted">Sugerencia: ${esc(f.fix)}</div>` : ''}
            </div>`
              )
              .join('')
          : '<div class="empty">Sin hallazgos para este filtro.</div>'
      }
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
      ${state.toast ? `<div class="toast">${esc(state.toast)}</div>` : ''}
    </div>
  `;

  bindEvents();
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
      if (hit) loadRobot(state.selectedProject, hit.name, hit.id);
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
  const lintSev = document.getElementById('lint-sev');
  if (lintSev) {
    lintSev.onchange = () => {
      state.lintSeverity = lintSev.value;
      render();
    };
  }
  document.querySelectorAll('.cmd-row').forEach((el) => {
    el.onclick = () => {
      const id = el.dataset.cmdId;
      const line = el.dataset.cmdLine;
      const cmd = findCommandInTree(state.robotData?.tree || [], (n) => n.id === id && n.line === line);
      if (cmd) inspectCmd(cmd);
    };
  });
  const btnAttachCmd = document.getElementById('btn-attach-cmd');
  if (btnAttachCmd) {
    btnAttachCmd.onclick = () => {
      attachContext(
        `Comando seleccionado en ${state.selectedRobot} (${state.selectedProject}):\n${JSON.stringify(state.commandDetail || state.selectedCommand, null, 2)}`
      );
    };
  }
  const btnAskCmd = document.getElementById('btn-ask-cmd');
  if (btnAskCmd) {
    btnAskCmd.onclick = () => {
      const c = state.selectedCommand;
      sendToChat(
        `Revisa el comando [${c.line}] (${c.father}, id=${c.id}) del robot ${state.selectedRobot} en ${state.selectedProject} y dime si tiene algun riesgo o mejora posible.`
      );
    };
  }
  document.querySelectorAll('[data-fix-idx]').forEach((btn) => {
    btn.onclick = () => {
      const findings = (state.projectData?.lint?.findings || []).filter(
        (f) => state.lintSeverity === 'all' || f.severity === state.lintSeverity
      );
      const f = findings[Number(btn.dataset.fixIdx)];
      if (!f) return;
      sendToChat(
        `Planifica un parche (rb_plan_patch) para resolver el hallazgo de lint [${f.rule}] en ${f.robot}${f.line ? ` linea ${f.line}` : ''} del proyecto ${state.selectedProject}: ${f.message}`
      );
    };
  });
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
