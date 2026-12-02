import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from './config.js';

export function getStudioPort() {
  const cfg = loadConfig();
  const ini = cfg.installDir ? path.join(cfg.installDir, 'rocketbot.ini') : null;
  if (ini && fs.existsSync(ini)) {
    try {
      const text = fs.readFileSync(ini, 'utf8');
      const m = /\[server\][^[]*?port\s*=\s*(\d+)/is.exec(text);
      if (m) return Number(m[1]);
    } catch {
      return 5000;
    }
  }
  return 5000;
}

export async function studioStatus({ port = null, timeoutMs = 2500 } = {}) {
  const p = Number(port || getStudioPort());
  const baseUrl = `http://127.0.0.1:${p}`;
  try {
    const res = await fetch(`${baseUrl}/commands/es`, { signal: AbortSignal.timeout(timeoutMs) });
    if (res.ok) {
      const text = await res.text();
      let count = null;
      try {
        const data = JSON.parse(text);
        count = Array.isArray(data) ? data.length : Array.isArray(data?.commands) ? data.commands.length : Object.keys(data || {}).length;
      } catch {
        count = null;
      }
      return { running: true, port: p, baseUrl, httpStatus: res.status, commandsPayloadSize: text.length, topLevelEntries: count };
    }
    return { running: true, port: p, baseUrl, httpStatus: res.status, note: 'Servidor responde pero /commands/es devolvio estado no 200.' };
  } catch (err) {
    return {
      running: false,
      port: p,
      baseUrl,
      error: err.message,
      hint: 'Rocketbot Studio no parece estar corriendo en este puerto. Abre rocketbot.exe para habilitar /commands/es.'
    };
  }
}

function flattenStudioTree(node, group = '', out = []) {
  if (!node) return out;
  if (Array.isArray(node)) {
    for (const item of node) flattenStudioTree(item, group, out);
    return out;
  }
  if (typeof node !== 'object') return out;
  if (Array.isArray(node.commands)) {
    flattenStudioTree(node.commands, group, out);
    return out;
  }
  const title = node.title || node.es?.title || node.en?.title || '';
  if (Array.isArray(node.children) && node.children.length) {
    for (const child of node.children) flattenStudioTree(child, title || group, out);
    return out;
  }
  out.push({
    group: group || node.group || '',
    father: node.father || '',
    name: node.name || node.module || '',
    title,
    description: node.description || node.es?.description || '',
    inputs: Array.isArray(node.form?.inputs) ? node.form.inputs : Array.isArray(node.params) ? node.params : [],
    raw: node
  });
  return out;
}

export async function studioCommands({ port = null, lang = 'es', query = '', limit = 15, includeRaw = false } = {}) {
  const p = Number(port || getStudioPort());
  const url = `http://127.0.0.1:${p}/commands/${encodeURIComponent(lang)}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`Studio respondio HTTP ${res.status} en ${url}`);
  const data = await res.json();
  const flat = flattenStudioTree(data);
  const q = String(query || '').toLowerCase().trim();
  const filtered = q
    ? flat.filter((c) =>
        [c.group, c.father, c.name, c.title, c.description, JSON.stringify(c.inputs)].join(' ').toLowerCase().includes(q)
      )
    : flat;

  return {
    port: p,
    lang,
    total: flat.length,
    matched: filtered.length,
    commands: filtered.slice(0, limit).map((c) => ({
      group: c.group,
      father: c.father,
      name: c.name,
      title: c.title,
      description: c.description,
      inputs: c.inputs,
      ...(includeRaw ? { raw: c.raw } : {})
    }))
  };
}
