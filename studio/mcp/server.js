import readline from 'node:readline';
import {
  SERVER_NAME,
  SERVER_VERSION,
  TOOLS,
  RESOURCES,
  dispatchTool,
  handleResourceRead
} from './handlers.js';

function send(message) {
  process.stdout.write(JSON.stringify(message) + '\n');
}

function sendResult(id, result) {
  send({ jsonrpc: '2.0', id, result });
}

function sendError(id, code, message, data) {
  send({ jsonrpc: '2.0', id, error: { code, message, ...(data ? { data } : {}) } });
}

async function handle(message) {
  const { id, method, params } = message || {};
  if (method === 'initialize') {
    const requested = params?.protocolVersion;
    sendResult(id, {
      protocolVersion: typeof requested === 'string' && /\d{4}-\d{2}-\d{2}/.test(requested) ? requested : '2025-06-18',
      capabilities: {
        tools: { listChanged: false },
        resources: { listChanged: false }
      },
      serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
      instructions:
        'Servidor completo de Rocketbot Studio (MCP + MCP App). Soporta carpetas con robot.db y archivos .db directos. ' +
        'Empieza con rb_doctor, rb_discover_projects o rb_project_init. Usa rb_open_app para la vista interactiva. ' +
        'Para modificar usa rb_plan_patch (dry-run) y solo rb_apply_patch(confirm=true) tras aprobacion explicita del usuario.'
    });
    return;
  }
  if (!method) return;
  if (method.startsWith('notifications/')) return;

  switch (method) {
    case 'ping':
      sendResult(id, {});
      return;
    case 'tools/list':
      sendResult(id, { tools: TOOLS });
      return;
    case 'tools/call':
      sendResult(id, await dispatchTool(params?.name, params?.arguments || {}));
      return;
    case 'prompts/list':
      sendResult(id, { prompts: [] });
      return;
    case 'resources/list':
      sendResult(id, { resources: RESOURCES });
      return;
    case 'resources/read':
      try {
        sendResult(id, handleResourceRead(params));
      } catch (err) {
        sendError(id, err.code || -32603, err.message);
      }
      return;
    case 'resources/templates/list':
      sendResult(id, { resourceTemplates: [] });
      return;
    default:
      sendError(id, -32601, `Metodo no soportado: ${method}`);
  }
}

let inFlight = 0;

async function runMessage(message) {
  inFlight++;
  try {
    await handle(message);
  } catch (err) {
    process.stderr.write(`[rb-mcp] ${err.stack}\n`);
    if (message && message.id !== undefined) sendError(message.id, -32603, err.message);
  } finally {
    inFlight--;
  }
}

function main() {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let message;
    try {
      message = JSON.parse(trimmed);
    } catch (err) {
      sendError(null, -32700, `JSON invalido: ${err.message}`);
      return;
    }
    if (Array.isArray(message)) {
      for (const m of message) runMessage(m);
    } else {
      runMessage(message);
    }
  });
  process.stdin.on('end', () => {
    const check = () => {
      if (inFlight === 0) {
        process.stdout.end();
      } else {
        setTimeout(check, 20);
      }
    };
    check();
  });
  process.stderr.write(`[rb-mcp] ${SERVER_NAME} v${SERVER_VERSION} listo (${TOOLS.length} herramientas, 1 MCP App)\n`);
}

main();
