import fs from 'node:fs';
import { loadConfig } from './config.js';

let cache = null;

const STOPWORDS = new Set(
  ('de la el los las un una unos unas y o que en con por para del al es son como se su sus lo le les ' +
    'the a an and or of to in for on with is are as at by this that from be it its not you your we our ' +
    'como cuando donde porque sobre entre tambien puede pueden hacer usa usar usando desde hasta mas menos')
    .split(/\s+/)
);

export function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function tokenize(text) {
  return normalize(text)
    .split(/[^a-z0-9_]+/)
    .filter((t) => t.length > 2 && !STOPWORDS.has(t));
}

export function docsIndexPath() {
  const cfg = loadConfig();
  return cfg.docsIndex;
}

export function loadDocs() {
  if (cache) return cache;
  const file = docsIndexPath();
  if (!file || !fs.existsSync(file)) {
    cache = { docs: [], stats: { docs: 0, missing: true, file } };
    return cache;
  }
  const docs = [];
  const df = new Map();
  let totalLength = 0;
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  for (const line of lines) {
    if (!line.trim()) continue;
    let doc;
    try {
      doc = JSON.parse(line);
    } catch {
      continue;
    }
    const text = [doc.title, doc.category, doc.text].filter(Boolean).join('\n');
    const tokens = tokenize(text);
    const freq = new Map();
    for (const t of tokens) freq.set(t, (freq.get(t) || 0) + 1);
    totalLength += tokens.length;
    for (const t of freq.keys()) df.set(t, (df.get(t) || 0) + 1);
    docs.push({ ...doc, _tokens: tokens.length, _freq: freq, _text: normalize(text) });
  }
  cache = {
    docs,
    df,
    avgdl: docs.length ? totalLength / docs.length : 0,
    stats: { docs: docs.length, file, missing: false }
  };
  return cache;
}

export function searchDocs(query, { limit = 6 } = {}) {
  const { docs, df, avgdl, stats } = loadDocs();
  if (stats.missing) {
    return { results: [], missing: true, file: stats.file };
  }
  const terms = tokenize(query);
  if (!terms.length) return { results: [], terms };
  const N = docs.length;
  const k1 = 1.2;
  const b = 0.75;
  const scored = [];
  for (const doc of docs) {
    let score = 0;
    for (const term of terms) {
      const tf = doc._freq.get(term);
      if (!tf) continue;
      const n = df.get(term) || 0;
      const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
      score += (idf * (tf * (k1 + 1))) / (tf + k1 * (1 - b + (b * doc._tokens) / (avgdl || 1)));
    }
    if (score > 0) scored.push({ score, doc });
  }
  scored.sort((a, b2) => b2.score - a.score);
  const results = scored.slice(0, limit).map(({ score, doc }) => {
    const plain = String(doc.text || '').replace(/\s+/g, ' ');
    const norm = normalize(plain);
    let idx = -1;
    for (const term of terms) {
      idx = norm.indexOf(term);
      if (idx >= 0) break;
    }
    const start = Math.max(0, idx - 180);
    const snippet = (idx >= 0 ? plain.slice(start, start + 520) : plain.slice(0, 400)).trim();
    return {
      score: Number(score.toFixed(2)),
      url: doc.url,
      title: doc.title,
      category: doc.category || '',
      snippet
    };
  });
  return { results, terms, total: scored.length, docs: stats.docs };
}

export function clearDocsCache() {
  cache = null;
}

export function docsStats() {
  const { stats } = loadDocs();
  return stats;
}
