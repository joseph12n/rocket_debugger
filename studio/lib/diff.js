const TELEMETRY_KEYS = new Set(['time', 'extra', 'execute_debugg', 'screenshot', 'img', 'message']);

function normalizeCommand(cmd, ignoreTelemetry) {
  const out = {};
  for (const [k, v] of Object.entries(cmd || {})) {
    if (k === 'children' || k === 'else') continue;
    if (ignoreTelemetry && TELEMETRY_KEYS.has(k)) continue;
    out[k] = v;
  }
  return out;
}

function flattenCommands(arr, prefix = '', out = []) {
  for (let i = 0; i < (arr || []).length; i++) {
    const c = arr[i];
    const pathKey = prefix ? `${prefix}.${i + 1}` : `${i + 1}`;
    out.push({ pathKey, node: c });
    if (Array.isArray(c.children) && c.children.length) flattenCommands(c.children, pathKey, out);
    if (Array.isArray(c.else) && c.else.length) flattenCommands(c.else, `${pathKey}.else`, out);
  }
  return out;
}

function stableJson(v) {
  if (v === null || v === undefined || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(stableJson).join(',') + ']';
  const keys = Object.keys(v).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + stableJson(v[k])).join(',') + '}';
}

export function diffRobots(robotA, robotB, { ignoreTelemetry = true, ignoreVarData = false } = {}) {
  const pA = robotA?.project || {};
  const pB = robotB?.project || {};
  const diffs = [];

  const profKeys = new Set([...Object.keys(pA.profile || {}), ...Object.keys(pB.profile || {})]);
  for (const k of profKeys) {
    const a = pA.profile?.[k];
    const b = pB.profile?.[k];
    if (stableJson(a) !== stableJson(b)) {
      diffs.push({ scope: 'profile', path: `profile.${k}`, before: a, after: b });
    }
  }

  const modA = (pA.modules || []).map((m) => `${m.name}@${m.version || ''}`).sort();
  const modB = (pB.modules || []).map((m) => `${m.name}@${m.version || ''}`).sort();
  if (stableJson(modA) !== stableJson(modB)) {
    diffs.push({ scope: 'modules', path: 'project.modules', before: modA, after: modB });
  }

  const varsA = new Map((pA.vars || []).map((v) => [v.name, v]));
  const varsB = new Map((pB.vars || []).map((v) => [v.name, v]));
  const allVarNames = new Set([...varsA.keys(), ...varsB.keys()]);
  for (const name of [...allVarNames].sort()) {
    const a = varsA.get(name);
    const b = varsB.get(name);
    if (!a) {
      diffs.push({ scope: 'var', path: `vars.${name}`, before: '(ausente)', after: { type: b.type, data: b.data, defaultValue: b.defaultValue } });
      continue;
    }
    if (!b) {
      diffs.push({ scope: 'var', path: `vars.${name}`, before: { type: a.type, data: a.data, defaultValue: a.defaultValue }, after: '(eliminada)' });
      continue;
    }
    const keys = ['type', 'category', 'defaultValue', 'constant', 'disabled', ...(ignoreVarData ? [] : ['data'])];
    for (const k of keys) {
      if (stableJson(a[k]) !== stableJson(b[k])) {
        diffs.push({ scope: 'var', path: `vars.${name}.${k}`, before: a[k], after: b[k] });
      }
    }
  }

  const flatA = flattenCommands(pA.commands || []);
  const flatB = flattenCommands(pB.commands || []);
  const mapA = new Map(flatA.map((x) => [x.pathKey, x.node]));
  const mapB = new Map(flatB.map((x) => [x.pathKey, x.node]));
  const allKeys = [...new Set([...mapA.keys(), ...mapB.keys()])];

  for (const key of allKeys) {
    const a = mapA.get(key);
    const b = mapB.get(key);
    if (!a) {
      diffs.push({ scope: 'command', path: `cmd[${key}]`, before: '(ausente)', after: `${b.father} (${b.description || ''})` });
      continue;
    }
    if (!b) {
      diffs.push({ scope: 'command', path: `cmd[${key}]`, before: `${a.father} (${a.description || ''})`, after: '(eliminado)' });
      continue;
    }
    const normA = normalizeCommand(a, ignoreTelemetry);
    const normB = normalizeCommand(b, ignoreTelemetry);
    const fields = new Set([...Object.keys(normA), ...Object.keys(normB)]);
    for (const f of fields) {
      if (f === 'id') continue;
      if (stableJson(normA[f]) !== stableJson(normB[f])) {
        diffs.push({ scope: 'command', path: `cmd[${key}].${f}`, before: normA[f], after: normB[f] });
      }
    }
  }

  return {
    identical: diffs.length === 0,
    totalDiffs: diffs.length,
    counts: {
      profile: diffs.filter((d) => d.scope === 'profile').length,
      modules: diffs.filter((d) => d.scope === 'modules').length,
      var: diffs.filter((d) => d.scope === 'var').length,
      command: diffs.filter((d) => d.scope === 'command').length
    },
    diffs
  };
}

export function renderDiff(res, labelA, labelB, { limit = 80 } = {}) {
  if (res.identical) {
    return `IDENTICOS (0 diferencias) entre ${labelA} y ${labelB}.`;
  }
  const lines = [
    `DIFERENCIAS (${res.totalDiffs}) entre ${labelA} y ${labelB}:`,
    `  profile: ${res.counts.profile} · modules: ${res.counts.modules} · vars: ${res.counts.var} · commands: ${res.counts.command}`,
    ''
  ];
  for (const d of res.diffs.slice(0, limit)) {
    lines.push(`  [${d.scope}] ${d.path}: ${JSON.stringify(d.before)} -> ${JSON.stringify(d.after)}`);
  }
  if (res.diffs.length > limit) lines.push(`  … ${res.diffs.length - limit} diferencias mas.`);
  return lines.join('\n');
}
