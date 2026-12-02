import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT_DIR = path.join(ROOT, 'data', 'docs');
const OUT = path.join(OUT_DIR, 'index.jsonl');
const META = path.join(OUT_DIR, 'meta.json');

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .map((a) => a.replace(/^--/, '').split('='))
);
const CONCURRENCY = Number(args.concurrency || 4);
const LIMIT = Number(args.limit || 0);

const SITEMAPS = [
  'https://docs.rocketbot.com/post-sitemap.xml',
  'https://docs.rocketbot.com/page-sitemap.xml'
];

function decodeEntities(text) {
  return text
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&laquo;|&raquo;|&ldquo;|&rdquo;/g, '"')
    .replace(/&mdash;/g, '—')
    .replace(/&ndash;/g, '–');
}

function htmlToText(html) {
  const main = /<main[\s\S]*?<\/main>/i.exec(html) || /<article[\s\S]*?<\/article>/i.exec(html);
  let body = main ? main[0] : html;
  body = body
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<footer[\s\S]*?<\/footer>/gi, ' ')
    .replace(/<aside[\s\S]*?<\/aside>/gi, ' ')
    .replace(/<form[\s\S]*?<\/form>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|tr|section|blockquote|pre)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<[^>]+>/g, ' ');
  body = decodeEntities(body);
  const lines = body
    .split('\n')
    .map((l) => l.replace(/[ \t\u00a0]+/g, ' ').trim())
    .filter((l) => l.length > 0 && !/^(Skip to content|Categorias|Categories Select Category)/i.test(l));
  return lines.join('\n').replace(/\n{3,}/g, '\n\n');
}

function extractTitle(html, url) {
  const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
  if (h1) return decodeEntities(h1[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
  const t = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  if (t) return decodeEntities(t[1]).replace(/\s*-\s*Rocketbot Docs\s*$/i, '').trim();
  return url.split('/').filter(Boolean).pop() || url;
}

async function fetchText(url, attempt = 0) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(30000), headers: { 'user-agent': 'rocket-debugger-docs/0.2' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } catch (err) {
    if (attempt < 2) {
      await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
      return fetchText(url, attempt + 1);
    }
    throw err;
  }
}

async function collectUrls() {
  const urls = new Set();
  for (const sitemap of SITEMAPS) {
    const xml = await fetchText(sitemap);
    for (const m of xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?([^<\]]+?)(?:\]\]>)?\s*<\/loc>/g)) {
      const url = m[1].trim();
      if (/^https:\/\/docs\.rocketbot\.com\/\d{4}\//.test(url)) urls.add(url);
    }
  }
  return [...urls];
}

async function pool(items, worker, concurrency) {
  const results = new Array(items.length);
  let next = 0;
  async function run() {
    while (next < items.length) {
      const i = next++;
      results[i] = await worker(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: concurrency }, run));
  return results;
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  process.stdout.write('Leyendo sitemaps...\n');
  let urls = await collectUrls();
  if (LIMIT) urls = urls.slice(0, LIMIT);
  process.stdout.write(`${urls.length} articulos por indexar\n`);

  const started = Date.now();
  let done = 0;
  const docs = await pool(
    urls,
    async (url) => {
      try {
        const html = await fetchText(url);
        const text = htmlToText(html);
        done++;
        if (done % 25 === 0) process.stdout.write(`${done}/${urls.length} (${Math.round((Date.now() - started) / 1000)}s)\n`);
        if (text.length < 120) return null;
        return { url, title: extractTitle(html, url), category: '', text };
      } catch (err) {
        process.stderr.write(`FALLA ${url}: ${err.message}\n`);
        return null;
      }
    },
    CONCURRENCY
  );

  const valid = docs.filter(Boolean);
  const tmp = OUT + '.tmp';
  const fd = fs.openSync(tmp, 'w');
  for (const doc of valid) fs.writeSync(fd, JSON.stringify(doc) + '\n');
  fs.closeSync(fd);
  fs.renameSync(tmp, OUT);
  fs.writeFileSync(
    META,
    JSON.stringify({ generatedAt: new Date().toISOString(), urls: urls.length, indexed: valid.length, seconds: Math.round((Date.now() - started) / 1000) }, null, 2)
  );
  process.stdout.write(`Listo: ${valid.length}/${urls.length} articulos en ${OUT}\n`);
}

main().catch((err) => {
  process.stderr.write(`Error: ${err.stack || err.message}\n`);
  process.exit(1);
});
