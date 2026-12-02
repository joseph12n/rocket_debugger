import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SERVER_NAME,
  SERVER_VERSION,
  WEB_SAFE_TOOLS,
  appHtmlPath,
  dispatchTool
} from './handlers.js';

const MAX_BODY_BYTES = 256 * 1024;
const DEFAULT_PORT = 8766;

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...extraHeaders
  });
  res.end(body);
}

function sendHtml(res, status, html) {
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': Buffer.byteLength(html),
    'Cache-Control': 'no-store'
  });
  res.end(html);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Cuerpo demasiado grande'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8').trim();
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(Object.assign(new Error('JSON invalido'), { status: 400 }));
      }
    });
    req.on('error', (err) => reject(Object.assign(err, { status: 400 })));
  });
}

export function createWebServer() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = url.pathname;

    if (pathname === '/health') {
      if (req.method !== 'GET') {
        sendJson(res, 405, { error: 'Metodo no permitido' }, { Allow: 'GET' });
        return;
      }
      sendJson(res, 200, {
        ok: true,
        name: SERVER_NAME,
        version: SERVER_VERSION,
        appReady: fs.existsSync(appHtmlPath())
      });
      return;
    }

    if (pathname === '/' || pathname === '/index.html') {
      if (req.method !== 'GET') {
        sendJson(res, 405, { error: 'Metodo no permitido' }, { Allow: 'GET' });
        return;
      }
      const htmlFile = appHtmlPath();
      if (!fs.existsSync(htmlFile)) {
        sendJson(res, 503, {
          error: `Visualizador no compilado (${htmlFile}). Ejecuta: npm run build:app`
        });
        return;
      }
      sendHtml(res, 200, fs.readFileSync(htmlFile, 'utf8'));
      return;
    }

    if (pathname === '/api/tool') {
      if (req.method !== 'POST') {
        sendJson(res, 405, { error: 'Metodo no permitido' }, { Allow: 'POST' });
        return;
      }
      let payload;
      try {
        payload = await readJsonBody(req);
      } catch (err) {
        sendJson(res, err.status || 400, { error: err.message });
        return;
      }
      const name = String(payload?.name || '');
      if (!WEB_SAFE_TOOLS.has(name)) {
        sendJson(res, 403, { error: `Herramienta no habilitada en modo web: ${name}` });
        return;
      }
      const result = await dispatchTool(name, payload?.arguments || {});
      sendJson(res, result.isError ? 400 : 200, result);
      return;
    }

    sendJson(res, 404, { error: `Ruta desconocida: ${pathname}` });
  });
}

export function startWebServer({ port = DEFAULT_PORT, host = '127.0.0.1' } = {}) {
  if (host !== '127.0.0.1' && host !== '::1' && host !== 'localhost') {
    throw new Error(`El visualizador web solo escucha en loopback, no en ${host}`);
  }
  const server = createWebServer();
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      const addr = server.address();
      const actualPort = typeof addr === 'object' && addr ? addr.port : port;
      resolve({ server, host, port: actualPort, url: `http://${host}:${actualPort}` });
    });
  });
}

function parsePortArg(argv) {
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '--port' && i + 1 < argv.length) return Number(argv[i + 1]);
    if (token.startsWith('--port=')) return Number(token.slice(7));
  }
  if (process.env.ROCKETBOT_STUDIO_PORT) return Number(process.env.ROCKETBOT_STUDIO_PORT);
  return DEFAULT_PORT;
}

const isEntrypoint = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isEntrypoint) {
  const port = parsePortArg(process.argv.slice(2));
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    process.stderr.write(`Puerto invalido: ${port}\n`);
    process.exit(2);
  }
  startWebServer({ port })
    .then(({ url }) => {
      process.stderr.write(`[rb-web] ${SERVER_NAME} v${SERVER_VERSION} | ${url}\n`);
    })
    .catch((err) => {
      process.stderr.write(`[rb-web] No pude escuchar en 127.0.0.1:${port}: ${err.message}\n`);
      process.exit(1);
    });
}
