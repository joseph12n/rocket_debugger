import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from './config.js';

let cache = null;

export function catalogPath() {
  const cfg = loadConfig();
  if (cfg.catalogPath && fs.existsSync(cfg.catalogPath)) return cfg.catalogPath;
  if (cfg.installDir) {
    const candidates = [
      path.join(cfg.installDir, 'languages', 'command_list_tree_es.json'),
      path.join(cfg.installDir, 'languages', 'command_list_tree_en.json')
    ];
    for (const c of candidates) if (fs.existsSync(c)) return c;
  }
  return null;
}

function walk(node, groupTitle, out) {
  const title = node.title || '';
  const children = Array.isArray(node.children) ? node.children : null;
  if (children && children.length) {
    for (const child of children) walk(child, title || groupTitle, out);
    return;
  }
  out.push({
    group: groupTitle || node.group || '',
    title,
    name: node.name || '',
    father: node.father || '',
    description: node.description || '',
    longDescription: node.long_description || '',
    params: Array.isArray(node.params) ? node.params : [],
    returns: Array.isArray(node.return) ? node.return : [],
    options: Array.isArray(node.options) ? node.options : [],
    video: node.video || '',
    tooltip: node.tooltip || ''
  });
}

export function loadCatalog({ refresh = false } = {}) {
  if (cache && !refresh) return cache;
  const file = catalogPath();
  if (!file) {
    cache = { language: 'es', file: null, commands: [], commandLines: [], missing: true };
    return cache;
  }
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const out = [];
  for (const node of data.commands || []) walk(node, node.title, out);
  const seen = new Set();
  const commands = out.filter((c) => {
    const key = `${c.title}|${c.name}|${c.params.map((p) => p.name).join(',')}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  cache = { language: data.language || 'es', file, commands, commandLines: data.command_lines || [], missing: false };
  return cache;
}

function score(haystack, terms) {
  const text = haystack.toLowerCase();
  let total = 0;
  for (const term of terms) {
    if (!term) continue;
    let idx = text.indexOf(term);
    if (idx < 0) {
      total -= 2;
      continue;
    }
    let hits = 0;
    while (idx >= 0 && hits < 12) {
      total += 3;
      hits++;
      idx = text.indexOf(term, idx + term.length);
    }
  }
  return total;
}

export function searchCatalog(query, { limit = 8, group = null } = {}) {
  const { commands } = loadCatalog();
  const terms = String(query || '')
    .toLowerCase()
    .split(/[^a-z0-9_áéíóúñü]+/i)
    .filter((t) => t.length > 1);
  const pools = group ? commands.filter((c) => c.group.toLowerCase().includes(group.toLowerCase())) : commands;
  const scored = pools
    .map((c) => ({
      c,
      s:
        score(c.title, terms) * 2 +
        score(c.name, terms) +
        score(c.description, terms) +
        score(c.params.map((p) => `${p.name} ${p.description}`).join(' '), terms) +
        (terms.length && terms.every((t) => `${c.title} ${c.description} ${c.longDescription}`.toLowerCase().includes(t)) ? 8 : 0)
    }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, limit);
  return scored.map(({ c, s }) => ({ score: s, ...c }));
}

export function commandInfo(query) {
  const { commands, missing } = loadCatalog();
  if (missing) return { missing: true, query };
  const q = String(query || '').toLowerCase().trim();
  const exact = commands.filter(
    (c) => c.title.toLowerCase() === q || c.name.toLowerCase() === q || `${c.group}.${c.name}`.toLowerCase() === q
  );
  if (exact.length) {
    return exact.sort((a, b) => b.params.length - a.params.length || b.longDescription.length - a.longDescription.length)[0];
  }
  const partial = commands.filter(
    (c) => c.title.toLowerCase().includes(q) || c.name.toLowerCase().includes(q)
  );
  if (partial.length === 1) return partial[0];
  if (partial.length > 1) {
    partial.sort((a, b) => b.params.length - a.params.length);
    return { ambiguous: partial.slice(0, 12).map((c) => ({ title: c.title, name: c.name, group: c.group, params: c.params.length })) };
  }
  return { notFound: true, query };
}

export function renderCommand(c) {
  if (c.missing) {
    return 'Catalogo de comandos no disponible: configura ROCKETBOT_HOME o installDir en studio/config.json.';
  }
  if (c.notFound) return `No encontre el comando "${c.query}". Prueba con rb_search_commands.`;
  if (c.ambiguous) {
    return (
      `Varios comandos coinciden (${c.ambiguous.length}):\n` +
      c.ambiguous.map((x) => `  - ${x.group} · ${x.title} (${x.name})`).join('\n')
    );
  }
  const out = [];
  out.push(`${c.group} · ${c.title} (${c.name})`);
  if (c.description) out.push(`\n${c.description}`);
  if (c.params.length) {
    out.push('\nParametros:');
    for (const p of c.params) {
      const req = p.required ? 'requerido' : 'opcional';
      out.push(`  - ${p.name} (${p.var_type || 'str'}, ${req}): ${p.description || ''}${p.default !== null && p.default !== undefined ? ` [default: ${JSON.stringify(p.default)}]` : ''}`);
    }
  }
  if (c.returns.length) {
    out.push('\nRetorna:');
    for (const r of c.returns) out.push(`  - ${r.name || ''}: ${r.description || ''}`);
  }
  if (c.options.length) out.push(`\nOpciones: ${c.options.join(', ')}`);
  if (c.longDescription) out.push(`\n${c.longDescription.slice(0, 3000)}`);
  if (c.video) out.push(`\nVideo: https://www.youtube.com/watch?v=${c.video}`);
  return out.join('\n');
}

export function catalogSummary() {
  const { commands, language, missing } = loadCatalog();
  const groups = new Map();
  for (const c of commands) groups.set(c.group || '(sin grupo)', (groups.get(c.group || '(sin grupo)') || 0) + 1);
  return {
    language,
    missing: Boolean(missing),
    total: commands.length,
    groups: [...groups.entries()].sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count }))
  };
}
