import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from './config.js';

function pickLang(val, preferred = 'es') {
  if (!val) return '';
  if (typeof val === 'string') return val;
  if (typeof val === 'object') {
    return val[preferred] || val.es || val.en || val.pr || Object.values(val).find((v) => typeof v === 'string') || '';
  }
  return '';
}

function scanBinaryWarnings(moduleDir) {
  const warnings = [];
  const libsDir = path.join(moduleDir, 'libs');
  if (!fs.existsSync(libsDir)) return warnings;
  const walk = (dir, depth) => {
    if (depth > 3) return;
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        walk(full, depth + 1);
      } else if (/\.(pyd|dll)$/i.test(e.name)) {
        const m = /(?:cp|pywintypes|pythoncom|python)(3[5-9])\b/i.exec(e.name);
        if (m) {
          warnings.push(`Binario compilado para Python ${m[1][0]}.${m[1][1]} (${e.name}); Studio usa Python 3.10.`);
        }
      }
    }
  };
  walk(libsDir, 0);
  return [...new Set(warnings)];
}

function parseCommand(child, moduleName) {
  const es = child.es || {};
  const en = child.en || {};
  const inputs = Array.isArray(child.form?.inputs)
    ? child.form.inputs.map((inp) => ({
        id: inp.id || '',
        type: inp.type || 'input',
        title: pickLang(inp.title),
        description: pickLang(inp.description),
        placeholder: pickLang(inp.placeholder),
        help: pickLang(inp.help),
        options: Array.isArray(inp.options)
          ? inp.options.map((o) => (typeof o === 'object' ? { title: pickLang(o.title), value: o.value } : o))
          : undefined
      }))
    : [];
  return {
    moduleName: child.module_name || moduleName,
    module: child.module || '',
    father: child.father || 'module',
    group: child.group || 'scripts',
    title: es.title || en.title || child.module || '',
    titleEn: en.title || '',
    description: es.description || en.description || '',
    visible: child.visible !== false,
    inputs
  };
}

export function modulesDir() {
  const cfg = loadConfig();
  return cfg.installDir ? path.join(cfg.installDir, 'modules') : null;
}

export function listInstalledModules() {
  const dir = modulesDir();
  if (!dir || !fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const modules = [];

  for (const e of entries) {
    if (!e.isDirectory()) continue;
    if (e.name.toLowerCase() === 'libs' || e.name.startsWith('__')) continue;
    const modPath = path.join(dir, e.name);
    const pkgPath = path.join(modPath, 'package.json');
    const initPath = path.join(modPath, '__init__.py');
    let pkg = null;
    if (fs.existsSync(pkgPath)) {
      try {
        pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      } catch {
        pkg = null;
      }
    }
    const name = pkg?.name || e.name;
    const commands = Array.isArray(pkg?.children) ? pkg.children.map((c) => parseCommand(c, name)) : [];
    const binaryWarnings = scanBinaryWarnings(modPath);

    modules.push({
      folder: e.name,
      name,
      path: modPath,
      version: pkg?.version || '',
      author: pkg?.author || '',
      license: pkg?.license || '',
      title: pickLang(pkg?.title) || name,
      description: pickLang(pkg?.description_lang) || pkg?.description || '',
      dependencies: pkg?.dependencies || {},
      platforms: {
        windows: pkg?.windows !== false,
        linux: Boolean(pkg?.linux),
        mac: Boolean(pkg?.mac),
        docker: Boolean(pkg?.docker)
      },
      hasInitPy: fs.existsSync(initPath),
      hasPackageJson: Boolean(pkg),
      commandCount: commands.length,
      commands,
      warnings: binaryWarnings
    });
  }

  return modules.sort((a, b) => a.name.localeCompare(b.name));
}

export function inspectModule(name) {
  const needle = String(name || '').toLowerCase().trim();
  const mods = listInstalledModules();
  return (
    mods.find((m) => m.name.toLowerCase() === needle || m.folder.toLowerCase() === needle) ||
    mods.find((m) => m.name.toLowerCase().includes(needle) || m.title.toLowerCase().includes(needle)) ||
    null
  );
}

export function searchModuleCommands(query, { module = null, limit = 15 } = {}) {
  const q = String(query || '').toLowerCase().trim();
  const mods = listInstalledModules();
  const hits = [];
  for (const m of mods) {
    if (module && m.name.toLowerCase() !== String(module).toLowerCase() && m.folder.toLowerCase() !== String(module).toLowerCase()) {
      continue;
    }
    for (const c of m.commands) {
      const hay = [
        m.name,
        m.title,
        c.module,
        c.title,
        c.titleEn,
        c.description,
        ...c.inputs.map((i) => `${i.id} ${i.title} ${i.description}`)
      ]
        .join(' ')
        .toLowerCase();
      if (!q || hay.includes(q)) {
        hits.push({
          moduleName: m.name,
          moduleVersion: m.version,
          command: c.module,
          title: c.title,
          description: c.description,
          inputs: c.inputs
        });
      }
    }
  }
  return hits.slice(0, limit);
}

export function renderModuleDetail(mod) {
  if (!mod) return 'Modulo no encontrado.';
  const lines = [];
  lines.push(`MODULO ${mod.name} (v${mod.version || '?'}) — ${mod.title}`);
  if (mod.description) lines.push(mod.description);
  lines.push(`Ruta: ${mod.path}`);
  if (mod.author) lines.push(`Autor: ${mod.author} · Licencia: ${mod.license || 'n/a'}`);
  const deps = Object.entries(mod.dependencies || {});
  if (deps.length) lines.push(`Dependencias: ${deps.map(([k, v]) => `${k}@${v}`).join(', ')}`);
  if (mod.warnings.length) {
    lines.push('ADVERTENCIAS:');
    for (const w of mod.warnings) lines.push(`  ! ${w}`);
  }
  lines.push('');
  lines.push(`Comandos (${mod.commands.length}):`);
  for (const c of mod.commands) {
    lines.push(`\n- ${c.module} — ${c.title}`);
    if (c.description) lines.push(`  ${c.description}`);
    if (c.inputs.length) {
      lines.push('  Parametros (payload JSON):');
      for (const inp of c.inputs) {
        const opts = inp.options?.length ? ` opciones=[${inp.options.map((o) => o.value ?? o).join(', ')}]` : '';
        lines.push(`    - ${inp.id} (${inp.type}): ${inp.title || inp.description}${opts}`);
      }
    }
  }
  return lines.join('\n');
}
